export const transactional = false

export async function up(connection) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'product_images'
       AND column_name = 'color_name'`,
  )
  if (Number(rows[0]?.matches ?? 0) === 0) {
    await connection.query(
      'ALTER TABLE product_images ADD COLUMN color_name VARCHAR(80) NULL AFTER alt_text',
    )
  }
}
