export const transactional = false

async function orderColumnExists(connection, columnName) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'orders'
       AND column_name = ?`,
    [columnName],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

export async function up(connection) {
  if (!await orderColumnExists(connection, 'estimated_delivery_minimum_days')) {
    await connection.query(
      'ALTER TABLE orders ADD COLUMN estimated_delivery_minimum_days TINYINT UNSIGNED NULL AFTER delivery_instructions',
    )
  }
  if (!await orderColumnExists(connection, 'estimated_delivery_maximum_days')) {
    await connection.query(
      'ALTER TABLE orders ADD COLUMN estimated_delivery_maximum_days TINYINT UNSIGNED NULL AFTER estimated_delivery_minimum_days',
    )
  }

  await connection.query(`CREATE TABLE IF NOT EXISTS payment_settings (
    id TINYINT UNSIGNED NOT NULL DEFAULT 1,
    easypaisa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    easypaisa_account_name VARCHAR(160) NULL,
    easypaisa_account_number VARCHAR(80) NULL,
    easypaisa_instructions VARCHAR(500) NULL,
    jazzcash_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    jazzcash_account_name VARCHAR(160) NULL,
    jazzcash_account_number VARCHAR(80) NULL,
    jazzcash_instructions VARCHAR(500) NULL,
    updated_by_admin_id BIGINT UNSIGNED NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    CONSTRAINT fk_payment_settings_admin
      FOREIGN KEY (updated_by_admin_id) REFERENCES admin_users (id)
      ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT chk_payment_settings_singleton CHECK (id = 1)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
  await connection.query('INSERT IGNORE INTO payment_settings (id) VALUES (1)')

  await connection.query(`CREATE TABLE IF NOT EXISTS payment_status_history (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    payment_id BIGINT UNSIGNED NOT NULL,
    changed_by_admin_id BIGINT UNSIGNED NULL,
    previous_status ENUM('pending', 'verified', 'failed', 'refunded') NULL,
    new_status ENUM('pending', 'verified', 'failed', 'refunded') NOT NULL,
    transaction_reference VARCHAR(120) NULL,
    note VARCHAR(500) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_payment_status_history_payment_created (payment_id, created_at),
    KEY idx_payment_status_history_admin (changed_by_admin_id),
    CONSTRAINT fk_payment_status_history_payment
      FOREIGN KEY (payment_id) REFERENCES payments (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_payment_status_history_admin
      FOREIGN KEY (changed_by_admin_id) REFERENCES admin_users (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

  await connection.query(`CREATE TABLE IF NOT EXISTS order_internal_notes (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    order_id BIGINT UNSIGNED NOT NULL,
    admin_user_id BIGINT UNSIGNED NULL,
    note VARCHAR(2000) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_order_internal_notes_order_created (order_id, created_at),
    CONSTRAINT fk_order_internal_notes_order
      FOREIGN KEY (order_id) REFERENCES orders (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_order_internal_notes_admin
      FOREIGN KEY (admin_user_id) REFERENCES admin_users (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
}
