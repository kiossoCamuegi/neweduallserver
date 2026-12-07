CREATE TABLE IF NOT EXISTS eduall_wallet_accounts (
  wallet_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_code VARCHAR(255) NOT NULL,
  student_id INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'AOA',
  status ENUM('active','suspended','closed') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wallet_student_tenant (institute_code, student_id),
  KEY idx_wallet_tenant_status (institute_code, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_wallet_tags (
  tag_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_code VARCHAR(255) NOT NULL,
  student_id INT NOT NULL,
  tag_digest CHAR(64) NOT NULL,
  tag_last4 VARCHAR(4) NOT NULL,
  status ENUM('active','blocked','lost','retired') NOT NULL DEFAULT 'active',
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retired_at DATETIME NULL,
  UNIQUE KEY uq_wallet_tag_tenant (institute_code, tag_digest),
  KEY idx_wallet_tag_student (institute_code, student_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_payment_areas (
  area_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_code VARCHAR(255) NOT NULL,
  name VARCHAR(120) NOT NULL,
  service_id INT NULL,
  fixed_amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'AOA',
  allow_offline TINYINT(1) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_payment_area_tenant (institute_code, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_payment_devices (
  device_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_code VARCHAR(255) NOT NULL,
  device_code VARCHAR(80) NOT NULL,
  name VARCHAR(120) NOT NULL,
  secret_digest CHAR(64) NOT NULL,
  area_id BIGINT UNSIGNED NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  last_seen_at DATETIME NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payment_device_code (device_code),
  KEY idx_payment_device_tenant (institute_code, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_wallet_ledger (
  transaction_id CHAR(36) PRIMARY KEY,
  institute_code VARCHAR(255) NOT NULL,
  wallet_id BIGINT UNSIGNED NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  student_id INT NOT NULL,
  tag_id BIGINT UNSIGNED NULL,
  device_id BIGINT UNSIGNED NULL,
  area_id BIGINT UNSIGNED NULL,
  service_id INT NULL,
  kind ENUM('debit','credit','reversal','adjustment') NOT NULL,
  status ENUM('posted','reversed') NOT NULL DEFAULT 'posted',
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'AOA',
  balance_before DECIMAL(12,2) NOT NULL,
  balance_after DECIMAL(12,2) NOT NULL,
  description VARCHAR(255) NULL,
  receipt_number VARCHAR(80) NULL,
  reference_transaction_id CHAR(36) NULL,
  operator_id INT NULL,
  authorization_code VARCHAR(255) NULL,
  metadata_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wallet_idempotency (institute_code, idempotency_key),
  KEY idx_wallet_ledger_wallet (institute_code, wallet_id, created_at),
  KEY idx_wallet_ledger_reference (institute_code, reference_transaction_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_wallet_offline_events (
  event_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_code VARCHAR(255) NOT NULL,
  device_id BIGINT UNSIGNED NULL,
  event_key VARCHAR(128) NOT NULL,
  tag_last4 VARCHAR(4) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  event_time DATETIME NOT NULL,
  reason VARCHAR(255) NOT NULL,
  metadata_json JSON NULL,
  disposition ENUM('queued','rejected','reviewed') NOT NULL DEFAULT 'queued',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wallet_offline_event (institute_code, event_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
