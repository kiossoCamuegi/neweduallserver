ALTER TABLE eduall_chat_messages
  ADD COLUMN IF NOT EXISTS ed_chat_message_client_id VARCHAR(100) NULL;

CREATE INDEX IF NOT EXISTS idx_chat_message_client_tenant
  ON eduall_chat_messages (
    ed_chat_message_institute_code,
    ed_chat_message_conversation_id,
    ed_chat_message_client_id
  );
