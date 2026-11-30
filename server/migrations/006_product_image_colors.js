export const transactional = true

export async function up(connection) {
  await connection.query(
    'ALTER TABLE product_images ADD COLUMN IF NOT EXISTS color_name CITEXT NULL CHECK (char_length(color_name) <= 80)',
  )
}
