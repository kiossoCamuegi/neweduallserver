CREATE TABLE IF NOT EXISTS eduall_notification_post_watchers (
  institute_code VARCHAR(100) NOT NULL,
  post_id BIGINT NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  muted TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (institute_code, post_id, user_id),
  KEY IX_notification_watcher_user (institute_code, user_id, muted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
