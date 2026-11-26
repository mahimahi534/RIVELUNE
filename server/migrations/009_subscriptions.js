export async function up(connection) {
  await connection.query(`CREATE TABLE IF NOT EXISTS subscription_plans (
    plan_key VARCHAR(40) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    monthly_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    product_limit INT UNSIGNED NULL,
    admin_limit INT UNSIGNED NULL,
    features JSON NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (plan_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
  await connection.query(
    `INSERT IGNORE INTO subscription_plans
       (plan_key, display_name, monthly_price, currency, product_limit, admin_limit, features)
     VALUES
       ('starter', 'Starter', 0.00, 'USD', 100, 2, JSON_ARRAY('catalogue', 'orders')),
       ('growth', 'Growth', 29.00, 'USD', 1000, 10, JSON_ARRAY('catalogue', 'orders', 'custom-domain')),
       ('scale', 'Scale', 99.00, 'USD', NULL, NULL, JSON_ARRAY('catalogue', 'orders', 'custom-domain', 'priority-support'))`,
  )

  await connection.query(`CREATE TABLE IF NOT EXISTS company_subscriptions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    company_id BIGINT UNSIGNED NOT NULL,
    plan_key VARCHAR(40) NOT NULL,
    status ENUM('trialing', 'active', 'past_due', 'canceled', 'suspended') NOT NULL DEFAULT 'trialing',
    trial_ends_at TIMESTAMP NULL DEFAULT NULL,
    current_period_start TIMESTAMP NULL DEFAULT NULL,
    current_period_end TIMESTAMP NULL DEFAULT NULL,
    billing_provider VARCHAR(40) NULL,
    billing_customer_id VARCHAR(191) NULL,
    billing_subscription_id VARCHAR(191) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_company_subscriptions_company (company_id),
    KEY idx_company_subscriptions_plan_status (plan_key, status),
    CONSTRAINT fk_company_subscriptions_company
      FOREIGN KEY (company_id) REFERENCES companies (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_company_subscriptions_plan
      FOREIGN KEY (plan_key) REFERENCES subscription_plans (plan_key)
      ON DELETE RESTRICT ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

  await connection.query(
    `INSERT IGNORE INTO company_subscriptions
       (company_id, plan_key, status, trial_ends_at)
     SELECT id, 'starter', 'trialing', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 14 DAY)
     FROM companies`,
  )
}
