ALTER TABLE eduall_hr_chat_attachments
  ADD COLUMN IF NOT EXISTS ed_hr_chat_attachment_scan_status VARCHAR(30) NOT NULL DEFAULT 'not_configured',
  ADD COLUMN IF NOT EXISTS ed_hr_chat_attachment_scan_message VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS ed_hr_chat_attachment_scanned_at DATETIME NULL;
