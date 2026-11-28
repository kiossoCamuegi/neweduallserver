CREATE TABLE IF NOT EXISTS eduall_institute_domains (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  institute_code VARCHAR(200) NOT NULL,
  host VARCHAR(255) NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
  verified_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_institute_domain_host (host),
  KEY idx_institute_domain_tenant (institute_code, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_institute_branding (
  institute_code VARCHAR(200) NOT NULL,
  display_name VARCHAR(255) NULL,
  logo_url TEXT NULL,
  compact_logo_url TEXT NULL,
  horizontal_logo_url TEXT NULL,
  favicon_url TEXT NULL,
  auth_background_url TEXT NULL,
  dashboard_background_url TEXT NULL,
  auth_illustration_url TEXT NULL,
  primary_color VARCHAR(64) NULL,
  secondary_color VARCHAR(64) NULL,
  accent_color VARCHAR(64) NULL,
  surface_color VARCHAR(64) NULL,
  text_color VARCHAR(64) NULL,
  heading_font VARCHAR(120) NULL,
  body_font VARCHAR(120) NULL,
  font_urls_json JSON NULL,
  custom_css_variables_json JSON NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (institute_code),
  KEY idx_institute_branding_version (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
