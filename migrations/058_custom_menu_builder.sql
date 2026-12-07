CREATE TABLE IF NOT EXISTS eduall_custom_menus (
  ed_custom_menu_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_custom_menu_uuid CHAR(36) NOT NULL,
  ed_custom_menu_institute_code VARCHAR(64) NOT NULL,
  ed_custom_menu_names_json LONGTEXT NOT NULL,
  ed_custom_menu_icon VARCHAR(80) NULL,
  ed_custom_menu_scope_type ENUM('tenant','role','group','user') NOT NULL DEFAULT 'tenant',
  ed_custom_menu_scope_value VARCHAR(128) NULL,
  ed_custom_menu_sections_json LONGTEXT NOT NULL,
  ed_custom_menu_version INT UNSIGNED NOT NULL DEFAULT 1,
  ed_custom_menu_active TINYINT(1) NOT NULL DEFAULT 1,
  ed_custom_menu_created_by BIGINT NULL,
  ed_custom_menu_updated_by BIGINT NULL,
  ed_custom_menu_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_custom_menu_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (ed_custom_menu_id),
  UNIQUE KEY uq_custom_menu_tenant_uuid_version
    (ed_custom_menu_institute_code, ed_custom_menu_uuid, ed_custom_menu_version),
  KEY ix_custom_menu_active (ed_custom_menu_institute_code, ed_custom_menu_active),
  KEY ix_custom_menu_scope (ed_custom_menu_institute_code, ed_custom_menu_scope_type, ed_custom_menu_scope_value)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_custom_menu_assignments (
  ed_custom_menu_assignment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_custom_menu_assignment_menu_id BIGINT UNSIGNED NOT NULL,
  ed_custom_menu_assignment_institute_code VARCHAR(64) NOT NULL,
  ed_custom_menu_assignment_type ENUM('tenant','role','group','user') NOT NULL,
  ed_custom_menu_assignment_value VARCHAR(128) NOT NULL,
  ed_custom_menu_assignment_active TINYINT(1) NOT NULL DEFAULT 1,
  ed_custom_menu_assignment_created_by BIGINT NULL,
  ed_custom_menu_assignment_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (ed_custom_menu_assignment_id),
  UNIQUE KEY uq_custom_menu_assignment
    (ed_custom_menu_assignment_menu_id, ed_custom_menu_assignment_institute_code,
     ed_custom_menu_assignment_type, ed_custom_menu_assignment_value),
  KEY ix_custom_menu_assignment_subject
    (ed_custom_menu_assignment_institute_code, ed_custom_menu_assignment_type,
     ed_custom_menu_assignment_value, ed_custom_menu_assignment_active),
  CONSTRAINT fk_custom_menu_assignment_menu
    FOREIGN KEY (ed_custom_menu_assignment_menu_id)
    REFERENCES eduall_custom_menus(ed_custom_menu_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
