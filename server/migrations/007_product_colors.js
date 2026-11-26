export const transactional = false

async function exists(connection, table, column) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [table, column],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function indexExists(connection, table, index) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
    [table, index],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

async function foreignKeyExists(connection, table, key) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS matches
     FROM information_schema.table_constraints
     WHERE constraint_schema = DATABASE()
       AND table_name = ? AND constraint_name = ? AND constraint_type = 'FOREIGN KEY'`,
    [table, key],
  )
  return Number(rows[0]?.matches ?? 0) > 0
}

export async function up(connection) {
  await connection.query(
    `CREATE TABLE IF NOT EXISTS product_colors (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      product_id BIGINT UNSIGNED NOT NULL,
      name VARCHAR(80) NOT NULL,
      color_hex CHAR(7) NULL,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_product_colors_name (product_id, name),
      KEY idx_product_colors_product_active (product_id, is_active, sort_order),
      CONSTRAINT fk_product_colors_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  )

  const columns = [
    ['product_variants', 'color_id', 'BIGINT UNSIGNED NULL AFTER color_name'],
    ['product_images', 'color_id', 'BIGINT UNSIGNED NULL AFTER color_name'],
    ['product_images', 'color_sort_order', 'INT UNSIGNED NOT NULL DEFAULT 0 AFTER sort_order'],
    ['product_images', 'is_color_primary', 'BOOLEAN NOT NULL DEFAULT FALSE AFTER is_primary'],
    ['order_items', 'color_id_snapshot', 'BIGINT UNSIGNED NULL AFTER color_snapshot'],
    ['order_items', 'product_image_snapshot', 'VARCHAR(2048) NULL AFTER color_id_snapshot'],
  ]
  for (const [table, name, definition] of columns) {
    if (!await exists(connection, table, name)) {
      await connection.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
    }
  }

  const indexes = [
    ['product_variants', 'idx_product_variants_color', '(product_id, color_id, is_active)'],
    ['product_images', 'idx_product_images_color_gallery', '(product_id, color_id, color_sort_order)'],
    ['order_items', 'idx_order_items_color_snapshot', '(color_id_snapshot)'],
  ]
  for (const [table, name, columnsDefinition] of indexes) {
    if (!await indexExists(connection, table, name)) {
      await connection.query(`ALTER TABLE ${table} ADD KEY ${name} ${columnsDefinition}`)
    }
  }

  const foreignKeys = [
    ['product_variants', 'fk_product_variants_color', 'color_id', 'product_colors'],
    ['product_images', 'fk_product_images_color', 'color_id', 'product_colors'],
  ]
  for (const [table, name, column, referencedTable] of foreignKeys) {
    if (!await foreignKeyExists(connection, table, name)) {
      await connection.query(
        `ALTER TABLE ${table}
         ADD CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${referencedTable} (id)
         ON DELETE SET NULL ON UPDATE CASCADE`,
      )
    }
  }

  await connection.query(
    `INSERT IGNORE INTO product_colors (product_id, name, color_hex)
     SELECT source.product_id, source.color_name, MAX(source.color_hex)
     FROM (
       SELECT product_id, color_name, color_hex
       FROM product_variants
       WHERE color_name IS NOT NULL AND TRIM(color_name) <> ''
       UNION ALL
       SELECT product_id, color_name, NULL
       FROM product_images
       WHERE color_name IS NOT NULL AND TRIM(color_name) <> ''
     ) source
     GROUP BY source.product_id, source.color_name`,
  )
  await connection.query(
    `UPDATE product_variants variant
     JOIN product_colors color
       ON color.product_id = variant.product_id
      AND color.name = variant.color_name
     SET variant.color_id = color.id
     WHERE variant.color_id IS NULL`,
  )
  await connection.query(
    `UPDATE product_images image
     JOIN product_colors color
       ON color.product_id = image.product_id
      AND color.name = image.color_name
     SET image.color_id = color.id,
         image.color_sort_order = image.sort_order
     WHERE image.color_id IS NULL`,
  )
  await connection.query(
    `UPDATE product_images image
     JOIN (
       SELECT color_id, MIN(id) AS first_image_id
       FROM product_images
       WHERE color_id IS NOT NULL
       GROUP BY color_id
     ) first_image ON first_image.first_image_id = image.id
     SET image.is_color_primary = TRUE`,
  )
}
