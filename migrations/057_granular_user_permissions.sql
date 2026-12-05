ALTER TABLE eduall_user_access
  ADD COLUMN IF NOT EXISTS ed_user_access_permissions_json LONGTEXT NULL;

UPDATE eduall_user_access
SET ed_user_access_configuration = 1
WHERE ed_user_access_administration = 1
  AND ed_user_access_configuration = 0;

UPDATE eduall_user_access
SET ed_user_access_administration = 0
WHERE ed_user_access_administration = 1;
