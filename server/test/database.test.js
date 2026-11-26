import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { parseDatabaseConfig } from '../src/config/databaseConfig.js'
import { parseCloudinaryConfig } from '../src/config/cloudinaryConfig.js'
import { checkDatabaseConnection } from '../src/config/database.js'
import { runMigrations } from '../src/database/migrations.js'
import { seedDevelopmentData } from '../src/database/seedDevelopmentData.js'
import * as initialSchema from '../migrations/001_initial_schema.js'
import * as adminSessionsSchema from '../migrations/002_admin_sessions.js'
import * as productImageMetadataSchema from '../migrations/003_product_image_metadata.js'
import * as guestCheckoutSchema from '../migrations/004_guest_checkout.js'
import * as paymentOrderManagementSchema from '../migrations/005_payment_order_management.js'
import * as productImageColorsSchema from '../migrations/006_product_image_colors.js'
import * as productColorsSchema from '../migrations/007_product_colors.js'
import * as subscriptionsSchema from '../migrations/009_subscriptions.js'
import * as newsletterSchema from '../migrations/010_newsletter_subscribers.js'
import { hashPassword, verifyPassword } from '../src/utils/passwordHash.js'

function createMigrationPool() {
  const applied = new Map()
  const queries = []
  const calls = { begin: 0, commit: 0, rollback: 0, release: 0 }
  const connection = {
    async query(sql) {
      queries.push(sql)
      return [[], []]
    },
    async execute(sql, values) {
      if (sql.includes('information_schema.columns')) return [[], []]
      if (sql.startsWith('SELECT checksum')) {
        const checksum = applied.get(values[0])
        return [checksum ? [{ checksum }] : [], []]
      }
      if (sql.startsWith('INSERT INTO schema_migrations')) {
        applied.set(values[0], values[1])
      }
      return [{ affectedRows: 1 }, []]
    },
    async beginTransaction() {
      calls.begin += 1
    },
    async commit() {
      calls.commit += 1
    },
    async rollback() {
      calls.rollback += 1
    },
    release() {
      calls.release += 1
    },
  }

  return {
    applied,
    calls,
    connection,
    pool: { async getConnection() { return connection } },
    queries,
  }
}

test('database configuration is optional but partial and invalid settings are rejected', () => {
  assert.deepEqual(parseDatabaseConfig({}), { configured: false })
  assert.throws(
    () => parseDatabaseConfig({ MYSQL_HOST: '127.0.0.1' }),
    /MYSQL_PORT|MYSQL_USER|MYSQL_PASSWORD|MYSQL_DATABASE/,
  )

  const configured = parseDatabaseConfig({
    MYSQL_HOST: '127.0.0.1',
    MYSQL_PORT: '3306',
    MYSQL_USER: 'local_dev',
    MYSQL_PASSWORD: '',
    MYSQL_DATABASE: 'rivelune_dev',
  })

  assert.equal(configured.configured, true)
  assert.equal(configured.port, 3306)
  assert.equal(configured.password, '')
  assert.throws(
    () =>
      parseDatabaseConfig({
        MYSQL_HOST: '127.0.0.1',
        MYSQL_PORT: '3306',
        MYSQL_USER: 'local_dev',
        MYSQL_PASSWORD: 'placeholder',
        MYSQL_DATABASE: 'rivelune-dev; DROP DATABASE',
      }),
    /MYSQL_DATABASE/,
  )
})

test('Cloudinary configuration is optional but must be complete when supplied', () => {
  assert.equal(parseCloudinaryConfig({}), null)
  assert.deepEqual(parseCloudinaryConfig({
    CLOUDINARY_CLOUD_NAME: 'rivelune-dev',
    CLOUDINARY_API_KEY: 'test-key',
    CLOUDINARY_API_SECRET: ' test-secret ',
  }), {
    cloudName: 'rivelune-dev',
    apiKey: 'test-key',
    apiSecret: 'test-secret',
  })

  assert.throws(
    () => parseCloudinaryConfig({
      CLOUDINARY_CLOUD_NAME: 'rivelune-dev',
      CLOUDINARY_API_SECRET: 'private-test-secret',
    }),
    (error) => error.message.includes('CLOUDINARY_API_KEY') &&
      !error.message.includes('private-test-secret'),
  )
})

test('database health checks release successful connections and log safe error codes', async () => {
  let released = 0
  const available = await checkDatabaseConnection(
    {
      async getConnection() {
        return {
          async ping() {},
          release() {
            released += 1
          },
        }
      },
    },
    { error() {} },
  )
  assert.equal(available, true)
  assert.equal(released, 1)

  const logged = []
  const unavailable = await checkDatabaseConnection(
    {
      async getConnection() {
        throw Object.assign(new Error('private connection details'), { code: 'ECONNREFUSED' })
      },
    },
    { error: (...args) => logged.push(args) },
  )
  assert.equal(unavailable, false)
  assert.deepEqual(logged[0][1], { code: 'ECONNREFUSED' })
  assert.equal(JSON.stringify(logged).includes('private connection details'), false)
  assert.equal(await checkDatabaseConnection(null), false)
})

test('the initial schema creates all requested tables with relational and exact-money types', async () => {
  const statements = []
  await initialSchema.up({
    async query(statement) {
      statements.push(statement)
    },
  })

  const tableNames = statements.map((statement) =>
    statement.match(/CREATE TABLE IF NOT EXISTS (\w+)/)?.[1],
  )
  assert.equal(tableNames.length, 21)
  for (const table of [
    'admin_users',
    'categories',
    'products',
    'product_images',
    'product_variants',
    'inventory',
    'inventory_adjustments',
    'orders',
    'order_items',
    'payments',
    'payment_receipts',
    'coupons',
    'coupon_redemptions',
    'shipping_zones',
    'shipping_rates',
    'shipping_settings',
    'product_reviews',
    'back_in_stock_requests',
    'customer_enquiries',
    'order_status_history',
    'admin_audit_logs',
  ]) {
    assert.ok(tableNames.includes(table), `missing table ${table}`)
  }
  assert.ok(statements.some((statement) => statement.includes('price DECIMAL(12,2)')))
  assert.ok(statements.some((statement) => statement.includes('quantity INT UNSIGNED')))
  assert.ok(statements.some((statement) => statement.includes('password_hash VARCHAR(255)')))
  assert.ok(statements.some((statement) => statement.includes('storage_key VARCHAR(512)')))
  assert.equal(statements.some((statement) => statement.includes('card_number')), false)
})

test('admin session migration stores revocable token hashes with an admin foreign key', async () => {
  const statements = []
  await adminSessionsSchema.up({
    async query(statement) {
      statements.push(statement)
    },
  })

  assert.equal(adminSessionsSchema.transactional, false)
  assert.equal(statements.length, 1)
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS admin_sessions/)
  assert.match(statements[0], /token_hash CHAR\(64\)/)
  assert.match(statements[0], /csrf_token_hash CHAR\(64\)/)
  assert.match(statements[0], /FOREIGN KEY \(admin_user_id\) REFERENCES admin_users \(id\)/)
  assert.match(statements[0], /expires_at DATETIME NOT NULL/)
})

test('product image metadata migration adds nullable Cloudinary fields and an index', async () => {
  const statements = []
  const columns = new Set()
  let hasIndex = false
  const connection = {
    async execute(statement, values = []) {
      if (statement.includes('information_schema.columns')) {
        return [[{ matches: Number(columns.has(values[0])) }], []]
      }
      if (statement.includes('information_schema.statistics')) {
        return [[{ matches: Number(hasIndex) }], []]
      }
      throw new Error('Unexpected image migration query.')
    },
    async query(statement) {
      statements.push(statement)
      const column = statement.match(/ADD COLUMN (\w+)/)
      if (column) columns.add(column[1])
      if (statement.includes('ADD KEY idx_product_images_storage')) hasIndex = true
    },
  }
  await productImageMetadataSchema.up(connection)
  await productImageMetadataSchema.up(connection)

  assert.equal(productImageMetadataSchema.transactional, false)
  assert.equal(statements.length, 7)
  assert.ok(statements.every((statement) => statement.startsWith('ALTER TABLE product_images')))
  assert.ok(statements.some((statement) => statement.includes('storage_provider VARCHAR(32) NULL')))
  assert.ok(statements.some((statement) => statement.includes('storage_public_id VARCHAR(255) NULL')))
  assert.ok(statements.some((statement) => statement.includes('file_size_bytes INT UNSIGNED NULL')))
  assert.ok(statements.some((statement) => statement.includes('image_width INT UNSIGNED NULL')))
  assert.ok(statements.some((statement) => statement.includes('image_height INT UNSIGNED NULL')))
})

test('guest checkout migration adds country data and a hashed idempotency table', async () => {
  const statements = []
  await guestCheckoutSchema.up({
    async execute(sql) {
      if (sql.includes('information_schema.columns')) return [[{ matches: 0 }], []]
      throw new Error('Unexpected guest checkout migration query.')
    },
    async query(sql) {
      statements.push(sql)
    },
  })

  assert.equal(guestCheckoutSchema.transactional, false)
  assert.match(statements[0], /ALTER TABLE orders ADD COLUMN delivery_country CHAR\(2\)/)
  assert.match(statements[1], /CREATE TABLE IF NOT EXISTS checkout_idempotency_keys/)
  assert.match(statements[1], /key_hash CHAR\(64\).*PRIMARY KEY/s)
  assert.match(statements[1], /request_hash CHAR\(64\)/)
  assert.match(statements[1], /FOREIGN KEY \(order_id\) REFERENCES orders \(id\)/)
})

test('payment and order management migration adds private payment history and admin notes', async () => {
  const statements = []
  const columns = new Set()
  await paymentOrderManagementSchema.up({
    async execute(sql, values = []) {
      if (sql.includes('information_schema.columns')) {
        return [[{ matches: Number(columns.has(values[0])) }], []]
      }
      throw new Error('Unexpected payment and order migration query.')
    },
    async query(sql) {
      statements.push(sql)
      const match = sql.match(/ALTER TABLE orders ADD COLUMN (\w+)/)
      if (match) columns.add(match[1])
    },
  })

  assert.equal(paymentOrderManagementSchema.transactional, false)
  assert.equal(columns.has('estimated_delivery_minimum_days'), true)
  assert.equal(columns.has('estimated_delivery_maximum_days'), true)
  assert.ok(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS payment_settings')))
  assert.ok(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS payment_status_history')))
  assert.ok(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS order_internal_notes')))
  assert.ok(statements.some((sql) => sql.includes('INSERT IGNORE INTO payment_settings')))
})

test('migrations are recorded once, checksummed, and run in sorted discovery order', async () => {
  const mock = createMigrationPool()
  const logger = { info() {} }

  const firstRun = await runMigrations({ pool: mock.pool, logger })
  const secondRun = await runMigrations({ pool: mock.pool, logger })
  const createdTables = mock.queries
    .map((statement) => statement.match(/CREATE TABLE IF NOT EXISTS (\w+)/)?.[1])
    .filter(Boolean)

  assert.deepEqual(firstRun, [
    '001_initial_schema',
    '002_admin_sessions',
    '003_product_image_metadata',
    '004_guest_checkout',
    '005_payment_order_management',
    '006_product_image_colors',
    '007_product_colors',
    '008_company_store_tenancy',
    '009_subscriptions',
    '010_newsletter_subscribers',
  ])
  assert.deepEqual(secondRun, [])
  assert.equal(mock.applied.size, 10)
  assert.equal(createdTables.filter((name) => name !== 'schema_migrations').length, 32)
  assert.equal(mock.calls.release, 2)
})

test('subscription migration adds billing-ready plan and tenant subscription tables', async () => {
  const statements = []
  await subscriptionsSchema.up({
    async query(sql) {
      statements.push(sql)
    },
  })
  assert.ok(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS subscription_plans')))
  assert.ok(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS company_subscriptions')))
  assert.ok(statements.some((sql) => sql.includes('INSERT IGNORE INTO company_subscriptions')))
})

test('newsletter migration adds company-scoped unique subscriber storage', async () => {
  const statements = []
  await newsletterSchema.up({
    async query(sql) {
      statements.push(sql)
    },
  })
  const tableStatement = statements.find((sql) =>
    sql.includes('CREATE TABLE IF NOT EXISTS newsletter_subscribers'),
  )
  assert.ok(tableStatement)
  assert.match(tableStatement, /UNIQUE KEY uq_newsletter_subscribers_company_email \(company_id, email\)/)
  assert.match(tableStatement, /FOREIGN KEY \(company_id\) REFERENCES companies \(id\)/)
})

test('product image colour migration adds an optional colour association', async () => {
  const statements = []
  await productImageColorsSchema.up({
    async execute() {
      return [[{ matches: 0 }], []]
    },
    async query(sql) {
      statements.push(sql)
    },
  })
  assert.deepEqual(statements, [
    'ALTER TABLE product_images ADD COLUMN color_name VARCHAR(80) NULL AFTER alt_text',
  ])
})

test('product colour migration is additive, backfills legacy names, and is repeatable', async () => {
  const statements = []
  const columns = new Set()
  const indexes = new Set()
  const foreignKeys = new Set()
  const connection = {
    async execute(sql, values) {
      if (sql.includes('information_schema.columns')) {
        return [[{ matches: Number(columns.has(`${values[0]}.${values[1]}`)) }], []]
      }
      if (sql.includes('information_schema.statistics')) {
        return [[{ matches: Number(indexes.has(`${values[0]}.${values[1]}`)) }], []]
      }
      if (sql.includes('information_schema.table_constraints')) {
        return [[{ matches: Number(foreignKeys.has(`${values[0]}.${values[1]}`)) }], []]
      }
      throw new Error('Unexpected product colour migration query.')
    },
    async query(sql) {
      statements.push(sql)
      const createTable = sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/)
      if (createTable) return
      const column = sql.match(/ALTER TABLE (\w+) ADD COLUMN (\w+)/)
      if (column) columns.add(`${column[1]}.${column[2]}`)
      const index = sql.match(/ALTER TABLE (\w+) ADD KEY (\w+)/)
      if (index) indexes.add(`${index[1]}.${index[2]}`)
      const foreignKey = sql.match(/ALTER TABLE (\w+)\s+ADD CONSTRAINT (\w+)/)
      if (foreignKey) foreignKeys.add(`${foreignKey[1]}.${foreignKey[2]}`)
    },
  }
  await productColorsSchema.up(connection)
  const firstRunStatementCount = statements.length
  await productColorsSchema.up(connection)

  assert.equal(productColorsSchema.transactional, false)
  assert.equal(statements.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS product_colors')).length, 2)
  assert.equal(statements.length, firstRunStatementCount + 5)
  assert.ok(statements.some((sql) => sql.includes('INSERT IGNORE INTO product_colors')))
  assert.ok(statements.some((sql) => sql.includes('UPDATE product_variants variant')))
  assert.ok(statements.some((sql) => sql.includes('UPDATE product_images image')))
  assert.ok(columns.has('order_items.color_id_snapshot'))
  assert.ok(columns.has('order_items.product_image_snapshot'))
  assert.ok(indexes.has('product_images.idx_product_images_color_gallery'))
  assert.ok(foreignKeys.has('product_variants.fk_product_variants_color'))
})

test('transactional migrations roll back on failure and changed checksums are rejected', async () => {
  const mock = createMigrationPool()
  const logger = { info() {} }
  const checksum = createHash('sha256').update('migration body').digest('hex')
  const migration = {
    id: '002_test_migration',
    checksum,
    transactional: true,
    async up(connection) {
      await connection.query('INSERT INTO test_table VALUES (1)')
    },
  }

  await runMigrations({ pool: mock.pool, migrations: [migration], logger })
  assert.equal(mock.calls.begin, 1)
  assert.equal(mock.calls.commit, 1)
  await assert.rejects(
    runMigrations({
      pool: mock.pool,
      migrations: [{ ...migration, checksum: 'a'.repeat(64) }],
      logger,
    }),
    /was changed/,
  )

  const failedMock = createMigrationPool()
  await assert.rejects(
    runMigrations({
      pool: failedMock.pool,
      logger,
      migrations: [
        {
          ...migration,
          async up() {
            throw new Error('test migration failure')
          },
        },
      ],
    }),
    /test migration failure/,
  )
  assert.equal(failedMock.calls.rollback, 1)
})

test('development seed is transactional, repeatable, and blocked in production', async () => {
  const calls = { begin: 0, commit: 0, rollback: 0, release: 0 }
  const statements = []
  const connection = {
    async beginTransaction() {
      calls.begin += 1
    },
    async execute(statement, values) {
      statements.push({ statement, values })
      if (statement.startsWith('SELECT id FROM')) return [[{ id: 1 }], []]
      return [{ affectedRows: 1 }, []]
    },
    async commit() {
      calls.commit += 1
    },
    async rollback() {
      calls.rollback += 1
    },
    release() {
      calls.release += 1
    },
  }
  const pool = { async getConnection() { return connection } }
  const counts = await seedDevelopmentData({ pool, environment: 'development' })
  const secondRunCounts = await seedDevelopmentData({ pool, environment: 'development' })

  assert.deepEqual(counts, { categories: 2, products: 3, variants: 5 })
  assert.deepEqual(secondRunCounts, counts)
  assert.equal(calls.begin, 2)
  assert.equal(calls.commit, 2)
  assert.equal(calls.rollback, 0)
  assert.ok(
    statements.some(({ statement }) =>
      statement.includes('INSERT IGNORE INTO inventory'),
    ),
  )
  assert.ok(
    statements.some(({ statement }) =>
      statement.includes('ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)'),
    ),
  )

  let productionConnections = 0
  await assert.rejects(
    seedDevelopmentData({
      environment: 'production',
      pool: {
        async getConnection() {
          productionConnections += 1
        },
      },
    }),
    /disabled in production/,
  )
  assert.equal(productionConnections, 0)
})

test('password hashing utilities never store the supplied password as-is', async () => {
  const password = 'test-only-password-for-hashing'
  const passwordHash = await hashPassword(password)
  assert.notEqual(passwordHash, password)
  assert.equal(await verifyPassword(password, passwordHash), true)
  assert.equal(await verifyPassword('incorrect-test-password', passwordHash), false)
})
