export const transactional = false

const columns = [
  ['storage_provider', 'VARCHAR(32) NULL'],
  ['storage_public_id', 'VARCHAR(255) NULL'],
  ['image_format', 'VARCHAR(10) NULL'],
  ['file_size_bytes', 'INT UNSIGNED NULL'],
  ['image_width', 'INT UNSIGNED NULL'],
  ['image_height', 'INT UNSIGNED NULL'],
]

async function columnExists(connection, name) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'product_images'
       AND column_name = ?`,
    [name],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function indexExists(connection) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name = 'product_images'
       AND index_name = 'idx_product_images_storage'`,
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

export async function up(connection) {
  for (const [name, definition] of columns) {
    if (!await columnExists(connection, name)) {
      await connection.query(`ALTER TABLE product_images ADD COLUMN ${name} ${definition}`)
    }
  }
  if (!await indexExists(connection)) {
    await connection.query(
      'ALTER TABLE product_images ADD KEY idx_product_images_storage (storage_provider, storage_public_id)',
    )
  }
}
