import { emitKeypressEvents } from 'node:readline'
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { hashPassword } from '../utils/passwordHash.js'
import { getDatabasePool, closeDatabasePool } from '../config/database.js'

// Stable PostgreSQL advisory lock key: class 0x52495645 ("RIVE"), object 1 (first-admin setup).
const FIRST_ADMIN_LOCK_CLASS = 0x52495645
const FIRST_ADMIN_LOCK_OBJECT = 1
const LOCK_ACQUISITION_TIMEOUT_MS = 10_000
const LOCK_POLL_INTERVAL_MS = 100

async function acquireFirstAdminLock(connection, timeoutMs, pollIntervalMs) {
  const deadline = Date.now() + timeoutMs
  while (true) {
    const [rows] = await connection.query(
      'SELECT pg_try_advisory_lock($1, $2) AS acquired',
      [FIRST_ADMIN_LOCK_CLASS, FIRST_ADMIN_LOCK_OBJECT],
    )
    if (rows[0]?.acquired === true) return true

    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    await new Promise((resolve) => {
      setTimeout(resolve, Math.min(pollIntervalMs, remaining))
    })
  }
}

function logCleanupErrors(logger, errors) {
  for (const error of errors) {
    try {
      logger.error('Administrator setup cleanup failed.', error)
    } catch {
      // Cleanup reporting must not replace the original setup error.
    }
  }
}

function readHidden(prompt) {
  const input = process.stdin
  const output = process.stdout
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return Promise.reject(new Error('Run this command in an interactive terminal.'))
  }

  return new Promise((resolve, reject) => {
    emitKeypressEvents(input)
    const previousRawMode = input.isRaw
    let value = ''
    output.write(prompt)
    input.setRawMode(true)
    input.resume()

    function finish(error) {
      input.removeListener('keypress', onKeypress)
      input.setRawMode(previousRawMode)
      output.write('\n')
      if (error) reject(error)
      else resolve(value)
    }

    function onKeypress(character, key = {}) {
      if (key.ctrl && key.name === 'c') {
        finish(new Error('Administrator setup cancelled.'))
      } else if (key.name === 'return' || key.name === 'enter') {
        finish()
      } else if (key.name === 'backspace') {
        value = value.slice(0, -1)
      } else if (!key.ctrl && !key.meta && character) {
        value += character
      }
    }

    input.on('keypress', onKeypress)
  })
}

export async function createFirstAdmin(options = {}) {
  const pool = options.pool === undefined ? getDatabasePool() : options.pool
  if (!pool) {
    throw new Error('PostgreSQL is not configured. Set DATABASE_URL in server/.env first.')
  }

  const prompts = options.prompts ??
    createInterface({ input: process.stdin, output: process.stdout })
  const readPassword = options.readHidden ?? readHidden
  const hashPasswordFn = options.hashPassword ?? hashPassword
  const closePool = options.closePool ?? closeDatabasePool
  const logger = options.logger ?? console
  const lockTimeoutMs = options.lockTimeoutMs ?? LOCK_ACQUISITION_TIMEOUT_MS
  const lockPollIntervalMs = options.lockPollIntervalMs ?? LOCK_POLL_INTERVAL_MS
  let connection
  let lockAcquired = false
  let transactionStarted = false
  let setupError
  const cleanupErrors = []
  try {
    const email = (await prompts.question('Administrator email: ')).trim().toLowerCase()
    const fullName = (await prompts.question('Administrator full name: ')).trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new Error('Enter a valid email address.')
    }
    if (!fullName || fullName.length > 160) {
      throw new Error('Enter a name between 1 and 160 characters.')
    }

    prompts.close()
    let password = await readPassword('Password (12–72 bytes; input hidden): ')
    let confirmation = await readPassword('Confirm password (input hidden): ')
    if (Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 72) {
      throw new Error('Password must be between 12 and 72 bytes.')
    }
    if (password !== confirmation) throw new Error('Passwords do not match.')

    const passwordHash = await hashPasswordFn(password)
    password = ''
    confirmation = ''
    connection = await pool.getConnection()
    lockAcquired = await acquireFirstAdminLock(
      connection,
      lockTimeoutMs,
      lockPollIntervalMs,
    )
    if (!lockAcquired) throw new Error('Could not acquire the administrator setup lock. Try again.')

    await connection.beginTransaction()
    transactionStarted = true
    const [existingAdmins] = await connection.query(
      'SELECT id FROM admin_users LIMIT 1 FOR UPDATE',
    )
    if (existingAdmins.length > 0) {
      throw new Error('An administrator already exists. This command only creates the first account.')
    }
    const [result] = await connection.query(
      `INSERT INTO admin_users
         (company_id, email, password_hash, full_name, role, is_active)
       VALUES (1, $1, $2, $3, 'owner', TRUE)
       RETURNING id`,
      [email, passwordHash, fullName],
    )
    if (result?.insertId === undefined || result.insertId === null) {
      throw new Error('The initial administrator could not be created.')
    }
    await connection.query(
      `INSERT INTO admin_audit_logs
         (admin_user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'admin.created.initial', 'admin_user', $2, '{}'::jsonb)`,
      [result.insertId, String(result.insertId)],
    )
    await connection.commit()
    transactionStarted = false
    logger.log(`Created the first RIVELUNE administrator: ${email}`)
  } catch (error) {
    setupError = error
    if (connection && transactionStarted) {
      try {
        await connection.rollback()
      } catch (rollbackError) {
        cleanupErrors.push(rollbackError)
      }
      transactionStarted = false
    }
    throw error
  } finally {
    if (connection && lockAcquired) {
      try {
        const [rows] = await connection.query(
          'SELECT pg_advisory_unlock($1, $2) AS released',
          [FIRST_ADMIN_LOCK_CLASS, FIRST_ADMIN_LOCK_OBJECT],
        )
        if (rows[0]?.released !== true) {
          throw new Error('The administrator setup advisory lock was not released.')
        }
      } catch (error) {
        cleanupErrors.push(error)
      }
    }
    try {
      await connection?.release()
    } catch (error) {
      cleanupErrors.push(error)
    }
    try {
      prompts.close()
    } catch (error) {
      cleanupErrors.push(error)
    }
    try {
      await closePool()
    } catch (error) {
      cleanupErrors.push(error)
    }
    if (cleanupErrors.length > 0) {
      if (setupError) logCleanupErrors(logger, cleanupErrors)
      else throw cleanupErrors[0]
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createFirstAdmin().catch((error) => {
    console.error(error.message || 'Administrator setup failed.')
    process.exitCode = 1
  })
}
