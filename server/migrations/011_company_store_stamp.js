export const transactional = true

export async function up(connection) {
  await connection.query(
    'ALTER TABLE companies ADD COLUMN IF NOT EXISTS stamp_url VARCHAR(2048) NULL',
  )
}
