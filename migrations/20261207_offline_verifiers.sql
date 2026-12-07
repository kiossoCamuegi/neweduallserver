CREATE TABLE IF NOT EXISTS eduall_sync_offline_verifiers (
  user_id INT NOT NULL,
  institute_code VARCHAR(255) NOT NULL,
  verifier_json LONGTEXT NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, institute_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
