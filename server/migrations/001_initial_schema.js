export const transactional = false

export async function up(connection) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS admin_users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      email VARCHAR(254) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(160) NOT NULL,
      role ENUM('owner', 'admin', 'staff') NOT NULL DEFAULT 'staff',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      last_login_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_admin_users_email (email),
      KEY idx_admin_users_active_role (is_active, role)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS categories (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      parent_category_id BIGINT UNSIGNED NULL,
      name VARCHAR(120) NOT NULL,
      slug VARCHAR(150) NOT NULL,
      description TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_categories_slug (slug),
      KEY idx_categories_parent (parent_category_id),
      KEY idx_categories_active (is_active),
      CONSTRAINT fk_categories_parent
        FOREIGN KEY (parent_category_id) REFERENCES categories (id)
        ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS products (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      category_id BIGINT UNSIGNED NULL,
      name VARCHAR(180) NOT NULL,
      slug VARCHAR(200) NOT NULL,
      sku VARCHAR(80) NOT NULL,
      description TEXT NOT NULL,
      fabric VARCHAR(160) NULL,
      fit VARCHAR(160) NULL,
      pattern VARCHAR(120) NULL,
      season VARCHAR(120) NULL,
      occasion VARCHAR(160) NULL,
      care_instructions TEXT NULL,
      size_guide TEXT NULL,
      price DECIMAL(12,2) UNSIGNED NOT NULL,
      sale_price DECIMAL(12,2) UNSIGNED NULL,
      currency CHAR(3) NOT NULL DEFAULT 'PKR',
      status ENUM('draft', 'active', 'archived') NOT NULL DEFAULT 'draft',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_products_slug (slug),
      UNIQUE KEY uq_products_sku (sku),
      KEY idx_products_category_status (category_id, status),
      KEY idx_products_status_created (status, created_at),
      CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_products_sale_price
        CHECK (sale_price IS NULL OR sale_price <= price)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS product_images (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      product_id BIGINT UNSIGNED NOT NULL,
      image_url VARCHAR(2048) NOT NULL,
      alt_text VARCHAR(255) NULL,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      is_primary BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_product_images_order (product_id, sort_order),
      KEY idx_product_images_primary (product_id, is_primary),
      CONSTRAINT fk_product_images_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS product_variants (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      product_id BIGINT UNSIGNED NOT NULL,
      sku VARCHAR(100) NOT NULL,
      size_label VARCHAR(50) NOT NULL,
      color_name VARCHAR(80) NOT NULL,
      color_hex CHAR(7) NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_product_variants_sku (sku),
      UNIQUE KEY uq_product_variants_option (product_id, size_label, color_name),
      KEY idx_product_variants_product_active (product_id, is_active),
      CONSTRAINT fk_product_variants_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS inventory (
      variant_id BIGINT UNSIGNED NOT NULL,
      quantity INT UNSIGNED NOT NULL DEFAULT 0,
      low_stock_threshold INT UNSIGNED NOT NULL DEFAULT 5,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (variant_id),
      CONSTRAINT fk_inventory_variant
        FOREIGN KEY (variant_id) REFERENCES product_variants (id)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT chk_inventory_quantity CHECK (quantity >= 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS inventory_adjustments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      variant_id BIGINT UNSIGNED NOT NULL,
      admin_user_id BIGINT UNSIGNED NULL,
      quantity_delta INT NOT NULL,
      reason ENUM('restock', 'sale', 'return', 'correction', 'reservation', 'release') NOT NULL,
      reference_type VARCHAR(60) NULL,
      reference_id BIGINT UNSIGNED NULL,
      notes VARCHAR(500) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_inventory_adjustments_variant_created (variant_id, created_at),
      KEY idx_inventory_adjustments_admin (admin_user_id),
      CONSTRAINT fk_inventory_adjustments_variant
        FOREIGN KEY (variant_id) REFERENCES product_variants (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_inventory_adjustments_admin
        FOREIGN KEY (admin_user_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_inventory_adjustment_nonzero CHECK (quantity_delta <> 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS shipping_zones (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      code VARCHAR(60) NOT NULL,
      name VARCHAR(140) NOT NULL,
      description VARCHAR(500) NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_shipping_zones_code (code),
      KEY idx_shipping_zones_active (is_active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS shipping_rates (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      shipping_zone_id BIGINT UNSIGNED NOT NULL,
      city VARCHAR(120) NOT NULL,
      area VARCHAR(160) NULL,
      shipping_fee DECIMAL(12,2) UNSIGNED NOT NULL,
      free_shipping_threshold DECIMAL(12,2) UNSIGNED NULL,
      minimum_delivery_days TINYINT UNSIGNED NULL,
      maximum_delivery_days TINYINT UNSIGNED NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_shipping_rates_location (shipping_zone_id, city, area),
      KEY idx_shipping_rates_city_active (city, is_active),
      CONSTRAINT fk_shipping_rates_zone
        FOREIGN KEY (shipping_zone_id) REFERENCES shipping_zones (id)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT chk_shipping_delivery_days
        CHECK (maximum_delivery_days IS NULL OR minimum_delivery_days IS NULL OR maximum_delivery_days >= minimum_delivery_days)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS shipping_settings (
      id TINYINT UNSIGNED NOT NULL DEFAULT 1,
      currency CHAR(3) NOT NULL DEFAULT 'PKR',
      default_shipping_fee DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0.00,
      free_shipping_threshold DECIMAL(12,2) UNSIGNED NULL,
      cash_on_delivery_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by_admin_id BIGINT UNSIGNED NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      CONSTRAINT fk_shipping_settings_admin
        FOREIGN KEY (updated_by_admin_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_shipping_settings_singleton CHECK (id = 1)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS orders (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      shipping_zone_id BIGINT UNSIGNED NULL,
      order_number VARCHAR(50) NOT NULL,
      customer_name VARCHAR(160) NOT NULL,
      customer_phone VARCHAR(32) NOT NULL,
      customer_email VARCHAR(254) NULL,
      delivery_address TEXT NOT NULL,
      delivery_city VARCHAR(120) NOT NULL,
      delivery_area VARCHAR(160) NOT NULL,
      delivery_landmark VARCHAR(200) NULL,
      delivery_instructions TEXT NULL,
      status ENUM('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned') NOT NULL DEFAULT 'pending',
      currency CHAR(3) NOT NULL DEFAULT 'PKR',
      items_subtotal DECIMAL(12,2) UNSIGNED NOT NULL,
      shipping_total DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0.00,
      discount_total DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0.00,
      grand_total DECIMAL(12,2) UNSIGNED NOT NULL,
      customer_notes TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_orders_number (order_number),
      KEY idx_orders_status_created (status, created_at),
      KEY idx_orders_customer_phone_created (customer_phone, created_at),
      CONSTRAINT fk_orders_shipping_zone
        FOREIGN KEY (shipping_zone_id) REFERENCES shipping_zones (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_orders_totals CHECK (grand_total >= items_subtotal - discount_total)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      order_id BIGINT UNSIGNED NOT NULL,
      product_id BIGINT UNSIGNED NULL,
      product_variant_id BIGINT UNSIGNED NULL,
      product_name_snapshot VARCHAR(180) NOT NULL,
      product_sku_snapshot VARCHAR(100) NOT NULL,
      variant_sku_snapshot VARCHAR(120) NOT NULL,
      size_snapshot VARCHAR(50) NOT NULL,
      color_snapshot VARCHAR(80) NOT NULL,
      unit_price DECIMAL(12,2) UNSIGNED NOT NULL,
      quantity INT UNSIGNED NOT NULL,
      line_total DECIMAL(12,2) UNSIGNED NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_order_items_order (order_id),
      KEY idx_order_items_product (product_id),
      CONSTRAINT fk_order_items_order
        FOREIGN KEY (order_id) REFERENCES orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_order_items_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT fk_order_items_variant
        FOREIGN KEY (product_variant_id) REFERENCES product_variants (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_order_items_quantity CHECK (quantity > 0),
      CONSTRAINT chk_order_items_total CHECK (line_total = unit_price * quantity)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS payments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      order_id BIGINT UNSIGNED NOT NULL,
      verified_by_admin_id BIGINT UNSIGNED NULL,
      method ENUM('cod', 'easypaisa', 'jazzcash') NOT NULL,
      status ENUM('pending', 'verified', 'failed', 'refunded') NOT NULL DEFAULT 'pending',
      amount DECIMAL(12,2) UNSIGNED NOT NULL,
      transaction_reference VARCHAR(120) NULL,
      verified_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_payments_method_reference (method, transaction_reference),
      KEY idx_payments_order_status (order_id, status),
      CONSTRAINT fk_payments_order
        FOREIGN KEY (order_id) REFERENCES orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_payments_verified_admin
        FOREIGN KEY (verified_by_admin_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS payment_receipts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      payment_id BIGINT UNSIGNED NOT NULL,
      uploaded_by_admin_id BIGINT UNSIGNED NULL,
      storage_provider ENUM('private_local', 'private_object') NOT NULL,
      storage_key VARCHAR(512) NOT NULL,
      original_filename VARCHAR(255) NOT NULL,
      content_type VARCHAR(100) NOT NULL,
      size_bytes BIGINT UNSIGNED NOT NULL,
      sha256 CHAR(64) NOT NULL,
      uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_payment_receipts_storage_key (storage_key),
      KEY idx_payment_receipts_payment (payment_id),
      CONSTRAINT fk_payment_receipts_payment
        FOREIGN KEY (payment_id) REFERENCES payments (id)
        ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT fk_payment_receipts_admin
        FOREIGN KEY (uploaded_by_admin_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS coupons (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      code VARCHAR(60) NOT NULL,
      description VARCHAR(255) NULL,
      discount_type ENUM('percentage', 'fixed') NOT NULL,
      discount_value DECIMAL(12,2) UNSIGNED NOT NULL,
      maximum_discount DECIMAL(12,2) UNSIGNED NULL,
      minimum_order_amount DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0.00,
      usage_limit INT UNSIGNED NULL,
      starts_at TIMESTAMP NULL DEFAULT NULL,
      expires_at TIMESTAMP NULL DEFAULT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_coupons_code (code),
      KEY idx_coupons_active_dates (is_active, starts_at, expires_at),
      CONSTRAINT chk_coupons_percentage
        CHECK (discount_type <> 'percentage' OR discount_value <= 100.00)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS coupon_redemptions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      coupon_id BIGINT UNSIGNED NOT NULL,
      order_id BIGINT UNSIGNED NOT NULL,
      discount_amount DECIMAL(12,2) UNSIGNED NOT NULL,
      redeemed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_coupon_redemptions_coupon_order (coupon_id, order_id),
      KEY idx_coupon_redemptions_order (order_id),
      CONSTRAINT fk_coupon_redemptions_coupon
        FOREIGN KEY (coupon_id) REFERENCES coupons (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_coupon_redemptions_order
        FOREIGN KEY (order_id) REFERENCES orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS product_reviews (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      product_id BIGINT UNSIGNED NOT NULL,
      order_item_id BIGINT UNSIGNED NULL,
      reviewer_name VARCHAR(120) NOT NULL,
      rating TINYINT UNSIGNED NOT NULL,
      title VARCHAR(180) NULL,
      body TEXT NOT NULL,
      status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_product_reviews_product_status_created (product_id, status, created_at),
      UNIQUE KEY uq_product_reviews_order_item (order_item_id),
      CONSTRAINT fk_product_reviews_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_product_reviews_order_item
        FOREIGN KEY (order_item_id) REFERENCES order_items (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_product_reviews_rating CHECK (rating BETWEEN 1 AND 5)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS back_in_stock_requests (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      product_variant_id BIGINT UNSIGNED NOT NULL,
      contact_type ENUM('email', 'phone') NOT NULL,
      contact_value VARCHAR(254) NOT NULL,
      requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      notified_at TIMESTAMP NULL DEFAULT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_back_in_stock_variant_contact (product_variant_id, contact_type, contact_value),
      KEY idx_back_in_stock_pending (product_variant_id, notified_at),
      CONSTRAINT fk_back_in_stock_variant
        FOREIGN KEY (product_variant_id) REFERENCES product_variants (id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS customer_enquiries (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      customer_name VARCHAR(160) NOT NULL,
      customer_email VARCHAR(254) NULL,
      customer_phone VARCHAR(32) NULL,
      subject VARCHAR(180) NOT NULL,
      message TEXT NOT NULL,
      status ENUM('new', 'in_progress', 'resolved', 'closed') NOT NULL DEFAULT 'new',
      assigned_admin_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_customer_enquiries_status_created (status, created_at),
      KEY idx_customer_enquiries_email (customer_email),
      CONSTRAINT fk_customer_enquiries_admin
        FOREIGN KEY (assigned_admin_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT chk_customer_enquiries_contact
        CHECK (customer_email IS NOT NULL OR customer_phone IS NOT NULL)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS order_status_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      order_id BIGINT UNSIGNED NOT NULL,
      changed_by_admin_id BIGINT UNSIGNED NULL,
      previous_status ENUM('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned') NULL,
      new_status ENUM('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned') NOT NULL,
      note VARCHAR(500) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_order_status_history_order_created (order_id, created_at),
      KEY idx_order_status_history_admin (changed_by_admin_id),
      CONSTRAINT fk_order_status_history_order
        FOREIGN KEY (order_id) REFERENCES orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_order_status_history_admin
        FOREIGN KEY (changed_by_admin_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      admin_user_id BIGINT UNSIGNED NULL,
      action VARCHAR(100) NOT NULL,
      entity_type VARCHAR(100) NOT NULL,
      entity_id VARCHAR(100) NULL,
      details JSON NULL,
      ip_address VARBINARY(16) NULL,
      user_agent VARCHAR(512) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_admin_audit_logs_admin_created (admin_user_id, created_at),
      KEY idx_admin_audit_logs_entity_created (entity_type, entity_id, created_at),
      CONSTRAINT fk_admin_audit_logs_admin
        FOREIGN KEY (admin_user_id) REFERENCES admin_users (id)
        ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  ]

  for (const statement of statements) {
    await connection.query(statement)
  }
}
