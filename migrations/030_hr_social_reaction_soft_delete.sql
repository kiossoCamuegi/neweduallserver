-- Preserva histórico de reações removidas sem DELETE físico.
ALTER TABLE eduall_hr_post_reactions
  ADD COLUMN IF NOT EXISTS ed_hr_post_reaction_deleted TINYINT(1) NOT NULL DEFAULT 0
    AFTER ed_hr_post_reaction_created_at;

SET @has_reaction_user_index = (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'eduall_hr_post_reactions'
    AND INDEX_NAME = 'uq_hr_post_reaction_user'
);
SET @drop_reaction_user_index = IF(
  @has_reaction_user_index > 0,
  'ALTER TABLE eduall_hr_post_reactions DROP INDEX uq_hr_post_reaction_user',
  'SELECT 1'
);
PREPARE drop_reaction_user_index_stmt FROM @drop_reaction_user_index;
EXECUTE drop_reaction_user_index_stmt;
DEALLOCATE PREPARE drop_reaction_user_index_stmt;

SET @has_new_reaction_user_index = (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'eduall_hr_post_reactions'
    AND INDEX_NAME = 'uq_hr_post_reaction_user'
);
SET @add_reaction_user_index = IF(
  @has_new_reaction_user_index = 0,
  'ALTER TABLE eduall_hr_post_reactions ADD UNIQUE KEY uq_hr_post_reaction_user (ed_hr_post_reaction_institute_code, ed_hr_post_reaction_post_id, ed_hr_post_reaction_user_id, ed_hr_post_reaction_deleted)',
  'SELECT 1'
);
PREPARE add_reaction_user_index_stmt FROM @add_reaction_user_index;
EXECUTE add_reaction_user_index_stmt;
DEALLOCATE PREPARE add_reaction_user_index_stmt;
