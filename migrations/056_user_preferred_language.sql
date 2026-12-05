ALTER TABLE eduall_user_accounts
  ADD COLUMN IF NOT EXISTS ed_user_account_language VARCHAR(16) NOT NULL DEFAULT 'pt-PT';
