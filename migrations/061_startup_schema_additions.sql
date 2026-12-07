CREATE TABLE IF NOT EXISTS eduall_department (
  ed_department_id INT NOT NULL AUTO_INCREMENT,
  ed_department_title VARCHAR(180) NOT NULL,
  ed_department_description TEXT NULL,
  ed_department_deleted TINYINT(1) NOT NULL DEFAULT 0,
  ed_department_institute_code VARCHAR(100) NULL,
  ed_department_updated_at DATETIME NULL,
  PRIMARY KEY (ed_department_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE eduall_system_accounts
  ADD COLUMN IF NOT EXISTS ed_system_account_app_type VARCHAR(40) NULL;

ALTER TABLE eduall_user_accounts
  ADD COLUMN IF NOT EXISTS ed_user_account_type VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS ed_user_account_must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ed_user_account_temporary_password_expires_at DATETIME NULL;

ALTER TABLE eduall_employees
  ADD COLUMN IF NOT EXISTS ed_employee_department INT NULL;

ALTER TABLE eduall_class
  ADD COLUMN IF NOT EXISTS ed_class_director INT NULL;

CREATE TABLE IF NOT EXISTS eduall_vendus_config (
  id INT NOT NULL AUTO_INCREMENT,
  institute_code VARCHAR(100) NOT NULL,
  api_key_encrypted TEXT NULL,
  country VARCHAR(20) NULL,
  register_id VARCHAR(100) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_vendus_tenant (institute_code, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
