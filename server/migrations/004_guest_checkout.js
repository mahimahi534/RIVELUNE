export const transactional = false

async function countryColumnExists(connection) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'orders'
       AND column_name = 'delivery_country'`,
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

export async function up(connection) {
  if (!await countryColumnExists(connection)) {
    await connection.query(
      "ALTER TABLE orders ADD COLUMN delivery_country CHAR(2) NOT NULL DEFAULT 'PK' AFTER delivery_city",
    )
  }

  await connection.query(`CREATE TABLE IF NOT EXISTS checkout_idempotency_keys (
    key_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    order_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (key_hash),
    UNIQUE KEY uq_checkout_idempotency_order (order_id),
    CONSTRAINT fk_checkout_idempotency_order
      FOREIGN KEY (order_id) REFERENCES orders (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
}
