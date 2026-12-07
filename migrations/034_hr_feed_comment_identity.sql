-- A tabela legada de comentários também não possui chave própria.
-- Adiciona identidade e relação de resposta estáveis para as novas threads.

ALTER TABLE eduall_post_comments
  ADD COLUMN IF NOT EXISTS ed_post_comment_uid BIGINT NOT NULL AUTO_INCREMENT UNIQUE
    AFTER ed_post_comment_id,
  ADD COLUMN IF NOT EXISTS ed_post_comment_parent_uid BIGINT NULL
    AFTER ed_post_comment_parent_id;

UPDATE eduall_post_comments child
JOIN (
  SELECT ed_post_comment_id AS legacyId,
         MIN(ed_post_comment_uid) AS commentUid
    FROM eduall_post_comments
   GROUP BY ed_post_comment_id
  HAVING COUNT(*) = 1
) parent ON parent.legacyId = child.ed_post_comment_parent_id
SET child.ed_post_comment_parent_uid = parent.commentUid
WHERE child.ed_post_comment_parent_uid IS NULL;

CREATE INDEX IF NOT EXISTS idx_hr_comment_parent_uid
  ON eduall_post_comments (
    ed_post_comment_institute_code(100),
    ed_post_comment_post_uid,
    ed_post_comment_parent_uid,
    ed_post_comment_deleted
  );

SET @has_legacy_reaction_user_index = (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'eduall_hr_post_reactions'
    AND INDEX_NAME = 'uq_hr_post_reaction_user'
);
SET @drop_legacy_reaction_user_index = IF(
  @has_legacy_reaction_user_index > 0,
  'ALTER TABLE eduall_hr_post_reactions DROP INDEX uq_hr_post_reaction_user',
  'SELECT 1'
);
PREPARE drop_legacy_reaction_user_index_stmt FROM @drop_legacy_reaction_user_index;
EXECUTE drop_legacy_reaction_user_index_stmt;
DEALLOCATE PREPARE drop_legacy_reaction_user_index_stmt;

SET @has_uid_reaction_user_index = (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'eduall_hr_post_reactions'
    AND INDEX_NAME = 'uq_hr_post_reaction_post_uid_user'
);
SET @add_uid_reaction_user_index = IF(
  @has_uid_reaction_user_index = 0,
  'ALTER TABLE eduall_hr_post_reactions ADD UNIQUE KEY uq_hr_post_reaction_post_uid_user (ed_hr_post_reaction_institute_code, ed_hr_post_reaction_post_uid, ed_hr_post_reaction_user_id, ed_hr_post_reaction_deleted)',
  'SELECT 1'
);
PREPARE add_uid_reaction_user_index_stmt FROM @add_uid_reaction_user_index;
EXECUTE add_uid_reaction_user_index_stmt;
DEALLOCATE PREPARE add_uid_reaction_user_index_stmt;
