export const transactional = true

export async function up(connection) {
  await connection.query(`CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash CHAR(64) COLLATE "C" NOT NULL,
    admin_user_id BIGINT NOT NULL CHECK (admin_user_id >= 0),
    csrf_token_hash CHAR(64) COLLATE "C" NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (token_hash),


    CONSTRAINT fk_admin_sessions_user
      FOREIGN KEY (admin_user_id) REFERENCES admin_users (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`)
  await connection.query("CREATE INDEX IF NOT EXISTS idx_admin_sessions_user_expiry ON admin_sessions (admin_user_id, expires_at)")
  await connection.query("CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions (expires_at)")

}
