export const transactional = true

export async function up(connection) {
  await connection.query(
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_country CHAR(2) NOT NULL DEFAULT 'PK'",
  )

  await connection.query(`CREATE TABLE IF NOT EXISTS checkout_idempotency_keys (
    key_hash CHAR(64) COLLATE "C" NOT NULL,
    request_hash CHAR(64) COLLATE "C" NOT NULL,
    order_id BIGINT NOT NULL CHECK (order_id >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (key_hash),
    CONSTRAINT uq_checkout_idempotency_order UNIQUE (order_id),
    CONSTRAINT fk_checkout_idempotency_order
      FOREIGN KEY (order_id) REFERENCES orders (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`)
}
