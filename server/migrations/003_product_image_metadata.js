export const transactional = true

const columns = [
  ['storage_provider', 'VARCHAR(32) NULL'],
  ['storage_public_id', 'VARCHAR(255) NULL'],
  ['image_format', 'VARCHAR(10) NULL'],
  ['file_size_bytes', 'BIGINT NULL CHECK (file_size_bytes >= 0)'],
  ['image_width', 'BIGINT NULL CHECK (image_width >= 0)'],
  ['image_height', 'BIGINT NULL CHECK (image_height >= 0)'],
]

export async function up(connection) {
  for (const [name, definition] of columns) {
    await connection.query(
      `ALTER TABLE product_images ADD COLUMN IF NOT EXISTS ${name} ${definition}`,
    )
  }
  await connection.query(
    'CREATE INDEX IF NOT EXISTS idx_product_images_storage ON product_images (storage_provider, storage_public_id)',
  )
}
