CREATE TABLE IF NOT EXISTS eduall_security_events (
  ed_security_event_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_security_event_type VARCHAR(80) NOT NULL,
  ed_security_event_outcome VARCHAR(40) NOT NULL,
  ed_security_event_institute_code VARCHAR(100) NULL,
  ed_security_event_ip_hash CHAR(64) NULL,
  ed_security_event_user_hash CHAR(64) NULL,
  ed_security_event_metadata_json TEXT NULL,
  ed_security_event_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (ed_security_event_id),
  KEY idx_security_event_created (ed_security_event_created_at),
  KEY idx_security_event_tenant_type (
    ed_security_event_institute_code,
    ed_security_event_type,
    ed_security_event_created_at
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
