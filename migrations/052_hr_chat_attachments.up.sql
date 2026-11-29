CREATE TABLE IF NOT EXISTS eduall_hr_chat_attachments (
  ed_hr_chat_attachment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_hr_chat_attachment_institute_code VARCHAR(100) NOT NULL,
  ed_hr_chat_attachment_conversation_id BIGINT NOT NULL,
  ed_hr_chat_attachment_message_id BIGINT NOT NULL,
  ed_hr_chat_attachment_uploader_user_code INT NOT NULL,
  ed_hr_chat_attachment_client_id VARCHAR(64) NULL,
  ed_hr_chat_attachment_original_name VARCHAR(255) NOT NULL,
  ed_hr_chat_attachment_mime_type VARCHAR(120) NOT NULL,
  ed_hr_chat_attachment_size_bytes BIGINT UNSIGNED NOT NULL,
  ed_hr_chat_attachment_storage_key VARCHAR(500) NOT NULL,
  ed_hr_chat_attachment_sha256 CHAR(64) NOT NULL,
  ed_hr_chat_attachment_width INT UNSIGNED NULL,
  ed_hr_chat_attachment_height INT UNSIGNED NULL,
  ed_hr_chat_attachment_thumbnail_key VARCHAR(500) NULL,
  ed_hr_chat_attachment_status VARCHAR(20) NOT NULL DEFAULT 'active',
  ed_hr_chat_attachment_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_hr_chat_attachment_deleted_at DATETIME NULL,
  PRIMARY KEY (ed_hr_chat_attachment_id),
  KEY idx_hr_chat_attachment_tenant_conversation (
    ed_hr_chat_attachment_institute_code,
    ed_hr_chat_attachment_conversation_id
  ),
  KEY idx_hr_chat_attachment_message (
    ed_hr_chat_attachment_message_id,
    ed_hr_chat_attachment_status
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
