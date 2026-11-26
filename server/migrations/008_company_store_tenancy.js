export const transactional = false

const tenantTables = [
  'categories',
  'products',
  'shipping_zones',
  'shipping_rates',
  'shipping_settings',
  'orders',
  'coupons',
  'payment_settings',
  'product_reviews',
  'back_in_stock_requests',
  'customer_enquiries',
]

async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = ?
       AND column_name = ?`,
    [tableName, columnName],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function indexExists(connection, tableName, indexName) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name = ?
       AND index_name = ?`,
    [tableName, indexName],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function dropIndexIfExists(connection, tableName, indexName) {
  if (await indexExists(connection, tableName, indexName)) {
    await connection.query(`ALTER TABLE \`${tableName}\` DROP INDEX \`${indexName}\``)
  }
}

async function checkExists(connection, tableName, constraintName) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.table_constraints
     WHERE constraint_schema = DATABASE()
       AND table_name = ?
       AND constraint_name = ?
       AND constraint_type = 'CHECK'`,
    [tableName, constraintName],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function foreignKeyExists(connection, tableName, constraintName) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.referential_constraints
     WHERE constraint_schema = DATABASE()
       AND table_name = ?
       AND constraint_name = ?`,
    [tableName, constraintName],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function addTenantColumn(connection, tableName, nullable = false) {
  if (!await columnExists(connection, tableName, 'company_id')) {
    await connection.query(
      `ALTER TABLE \`${tableName}\` ADD COLUMN company_id BIGINT UNSIGNED NULL`,
    )
  }
  await connection.query(`UPDATE \`${tableName}\` SET company_id = 1 WHERE company_id IS NULL`)
  if (!nullable) {
    await connection.query(
      `ALTER TABLE \`${tableName}\` MODIFY COLUMN company_id BIGINT UNSIGNED NOT NULL`,
    )
  }
  const indexName = `idx_${tableName}_company_id`
  if (!await indexExists(connection, tableName, indexName)) {
    await connection.query(
      `ALTER TABLE \`${tableName}\` ADD KEY \`${indexName}\` (company_id)`,
    )
  }
  const foreignKeyName = `fk_${tableName}_company`
  if (!await foreignKeyExists(connection, tableName, foreignKeyName)) {
    await connection.query(
      `ALTER TABLE \`${tableName}\`
       ADD CONSTRAINT \`${foreignKeyName}\`
       FOREIGN KEY (company_id) REFERENCES companies (id)
       ON DELETE RESTRICT ON UPDATE CASCADE`,
    )
  }
}

export async function up(connection) {
  await connection.query(`CREATE TABLE IF NOT EXISTS companies (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    company_name VARCHAR(180) NOT NULL,
    store_name VARCHAR(120) NOT NULL,
    subdomain VARCHAR(63) NOT NULL,
    custom_domain VARCHAR(253) NULL,
    custom_domain_token_hash CHAR(64) NULL,
    custom_domain_requested_at TIMESTAMP NULL DEFAULT NULL,
    custom_domain_verified_at TIMESTAMP NULL DEFAULT NULL,
    logo_url VARCHAR(2048) NULL,
    favicon_url VARCHAR(2048) NULL,
    tagline VARCHAR(180) NULL,
    primary_color CHAR(7) NOT NULL DEFAULT '#292621',
    secondary_color CHAR(7) NOT NULL DEFAULT '#d6d1c6',
    theme ENUM('light', 'dark', 'system') NOT NULL DEFAULT 'system',
    description TEXT NULL,
    contact_email VARCHAR(254) NULL,
    contact_phone VARCHAR(32) NULL,
    address TEXT NULL,
    city VARCHAR(120) NULL,
    country VARCHAR(120) NOT NULL DEFAULT 'Pakistan',
    currency CHAR(3) NOT NULL DEFAULT 'PKR',
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Karachi',
    setup_completed_at TIMESTAMP NULL DEFAULT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_companies_subdomain (subdomain),
    UNIQUE KEY uq_companies_custom_domain (custom_domain),
    KEY idx_companies_active (is_active)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
  await connection.query(
    `INSERT IGNORE INTO companies
       (id, company_name, store_name, subdomain, tagline, setup_completed_at)
     VALUES (1, 'RIVELUNE', 'RIVELUNE', 'rivelune',
       'Style for every side of you.', UTC_TIMESTAMP())`,
  )

  await addTenantColumn(connection, 'admin_users', true)
  await addTenantColumn(connection, 'admin_audit_logs', true)
  for (const tableName of tenantTables) await addTenantColumn(connection, tableName)

  const [defaultAdmins] = await connection.execute(
    'SELECT COUNT(*) AS count FROM admin_users WHERE company_id = 1',
  )
  if (Number(defaultAdmins[0]?.count ?? 0) > 0) {
    await connection.query(
      `ALTER TABLE admin_users
       MODIFY COLUMN role ENUM('platform_admin', 'owner', 'admin', 'staff')
       NOT NULL DEFAULT 'staff'`,
    )
  } else {
    await connection.query(
      `ALTER TABLE admin_users
       MODIFY COLUMN role ENUM('platform_admin', 'owner', 'admin', 'staff')
       NOT NULL DEFAULT 'staff'`,
    )
  }
  await connection.query(
    `UPDATE admin_users
     SET company_id = NULL
     WHERE role = 'platform_admin'`,
  )
  await connection.query(
    `UPDATE admin_audit_logs audit
     JOIN admin_users admin ON admin.id = audit.admin_user_id
     SET audit.company_id = admin.company_id
     WHERE audit.company_id IS NULL`,
  )

  for (const tableName of ['shipping_settings', 'payment_settings']) {
    if (await checkExists(connection, tableName, `chk_${tableName}_singleton`)) {
      await connection.query(
        `ALTER TABLE \`${tableName}\` DROP CHECK \`chk_${tableName}_singleton\``,
      )
    }
    if (tableName === 'shipping_settings') {
      await connection.query(
        `ALTER TABLE shipping_settings
         MODIFY COLUMN id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT`,
      )
    } else {
      await connection.query(
        `ALTER TABLE payment_settings
         MODIFY COLUMN id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT`,
      )
    }
    if (!await indexExists(connection, tableName, `uq_${tableName}_company`)) {
      await connection.query(
        `ALTER TABLE \`${tableName}\`
         ADD UNIQUE KEY \`uq_${tableName}_company\` (company_id)`,
      )
    }
  }

  const tenantUniqueIndexes = [
    ['categories', 'uq_categories_slug', 'uq_categories_company_slug', 'company_id, slug'],
    ['products', 'uq_products_slug', 'uq_products_company_slug', 'company_id, slug'],
    ['products', 'uq_products_sku', 'uq_products_company_sku', 'company_id, sku'],
    ['shipping_zones', 'uq_shipping_zones_code', 'uq_shipping_zones_company_code', 'company_id, code'],
    ['coupons', 'uq_coupons_code', 'uq_coupons_company_code', 'company_id, code'],
    ['product_variants', 'uq_product_variants_sku', 'uq_product_variants_product_sku', 'product_id, sku'],
  ]
  for (const [tableName, oldName, newName, columns] of tenantUniqueIndexes) {
    await dropIndexIfExists(connection, tableName, oldName)
    if (!await indexExists(connection, tableName, newName)) {
      await connection.query(
        `ALTER TABLE \`${tableName}\` ADD UNIQUE KEY \`${newName}\` (${columns})`,
      )
    }
  }

  await connection.query(`CREATE TABLE IF NOT EXISTS admin_invitations (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    company_id BIGINT UNSIGNED NOT NULL,
    email VARCHAR(254) NOT NULL,
    full_name VARCHAR(160) NOT NULL,
    role ENUM('owner', 'admin', 'staff') NOT NULL,
    token_hash CHAR(64) NOT NULL,
    created_by_admin_id BIGINT UNSIGNED NULL,
    expires_at TIMESTAMP NOT NULL,
    accepted_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_admin_invitations_token (token_hash),
    KEY idx_admin_invitations_company_email (company_id, email, accepted_at),
    CONSTRAINT fk_admin_invitations_company
      FOREIGN KEY (company_id) REFERENCES companies (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_admin_invitations_creator
      FOREIGN KEY (created_by_admin_id) REFERENCES admin_users (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
}
