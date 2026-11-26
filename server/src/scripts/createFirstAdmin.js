import { emitKeypressEvents } from 'node:readline'
import { createInterface } from 'node:readline/promises'
import { hashPassword } from '../utils/passwordHash.js'
import { getDatabasePool, closeDatabasePool } from '../config/database.js'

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

async function createFirstAdmin() {
  const pool = getDatabasePool()
  if (!pool) {
    throw new Error('MySQL is not configured. Set MYSQL_* variables in server/.env first.')
  }

  const prompts = createInterface({ input: process.stdin, output: process.stdout })
  let connection
  let lockAcquired = false
  let transactionStarted = false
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
    let password = await readHidden('Password (12–72 bytes; input hidden): ')
    let confirmation = await readHidden('Confirm password (input hidden): ')
    if (Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 72) {
      throw new Error('Password must be between 12 and 72 bytes.')
    }
    if (password !== confirmation) throw new Error('Passwords do not match.')

    const passwordHash = await hashPassword(password)
    password = ''
    confirmation = ''
    connection = await pool.getConnection()
    const [lockRows] = await connection.execute(
      'SELECT GET_LOCK(?, 10) AS acquired',
      ['rivelune_first_admin_setup'],
    )
    lockAcquired = Number(lockRows[0]?.acquired) === 1
    if (!lockAcquired) throw new Error('Could not acquire the administrator setup lock. Try again.')

    await connection.beginTransaction()
    transactionStarted = true
    const [existingAdmins] = await connection.execute(
      'SELECT id FROM admin_users LIMIT 1 FOR UPDATE',
    )
    if (existingAdmins.length > 0) {
      throw new Error('An administrator already exists. This command only creates the first account.')
    }
    const [result] = await connection.execute(
      `INSERT INTO admin_users
         (company_id, email, password_hash, full_name, role, is_active)
       VALUES (1, ?, ?, ?, 'owner', TRUE)`,
      [email, passwordHash, fullName],
    )
    await connection.execute(
      `INSERT INTO admin_audit_logs
         (admin_user_id, action, entity_type, entity_id, details)
       VALUES (?, 'admin.created.initial', 'admin_user', ?, JSON_OBJECT())`,
      [result.insertId, String(result.insertId)],
    )
    await connection.commit()
    transactionStarted = false
    console.log(`Created the first RIVELUNE administrator: ${email}`)
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback()
    throw error
  } finally {
    try {
      if (connection && lockAcquired) {
        await connection.execute('SELECT RELEASE_LOCK(?)', ['rivelune_first_admin_setup'])
      }
    } finally {
      connection?.release()
      prompts.close()
      await closeDatabasePool()
    }
  }
}

createFirstAdmin().catch((error) => {
  console.error(error.message || 'Administrator setup failed.')
  process.exitCode = 1
})
