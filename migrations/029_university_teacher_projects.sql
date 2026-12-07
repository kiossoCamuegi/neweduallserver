-- Extends the canonical RH project/task model for academic projects.
-- No teacher_projects shadow aggregate is introduced.

ALTER TABLE eduall_task_and_projects
  ADD COLUMN IF NOT EXISTS ed_academic_year_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_faculty_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_course_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_subject_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_class_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_project_rubric JSON NULL,
  ADD COLUMN IF NOT EXISTS ed_project_version INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ed_project_approved_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS ed_project_approved_by INT NULL;

ALTER TABLE eduall_tasks_and_projects_members
  ADD COLUMN IF NOT EXISTS ed_member_academic_year_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_member_role VARCHAR(30) NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS ed_member_group_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS ed_member_version INT NOT NULL DEFAULT 1;

ALTER TABLE tm_boards
  ADD COLUMN IF NOT EXISTS ed_project_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_academic_year_id INT NULL;

ALTER TABLE tm_groups
  ADD COLUMN IF NOT EXISTS ed_project_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_group_kind VARCHAR(20) NOT NULL DEFAULT 'phase',
  ADD COLUMN IF NOT EXISTS ed_leader_user_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_starts_at DATE NULL,
  ADD COLUMN IF NOT EXISTS ed_ends_at DATE NULL;

ALTER TABLE tm_tasks
  ADD COLUMN IF NOT EXISTS ed_project_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_tenant_code VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS ed_academic_year_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_assignment_scope VARCHAR(20) NOT NULL DEFAULT 'individual',
  ADD COLUMN IF NOT EXISTS ed_phase_id INT NULL,
  ADD COLUMN IF NOT EXISTS ed_is_milestone TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ed_rubric JSON NULL,
  ADD COLUMN IF NOT EXISTS ed_task_version INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ed_published_grade DECIMAL(7,3) NULL,
  ADD COLUMN IF NOT EXISTS ed_grade_published_at DATETIME NULL;

CREATE TABLE IF NOT EXISTS eduall_project_task_assignments (
  ed_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_tenant_code VARCHAR(100) NOT NULL,
  ed_project_id INT NOT NULL,
  ed_task_id INT NOT NULL,
  ed_target_type VARCHAR(20) NOT NULL,
  ed_target_id INT NOT NULL,
  ed_academic_year_id INT NULL,
  ed_assigned_by INT NULL,
  ed_created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ed_deleted_at DATETIME(6) NULL,
  PRIMARY KEY (ed_id),
  UNIQUE KEY UQ_project_task_target (ed_tenant_code, ed_task_id, ed_target_type, ed_target_id),
  KEY IX_project_assignment_scope (ed_tenant_code, ed_project_id, ed_target_type, ed_target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_project_submissions (
  ed_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_tenant_code VARCHAR(100) NOT NULL,
  ed_project_id INT NOT NULL,
  ed_task_id INT NOT NULL,
  ed_submitter_id INT NOT NULL,
  ed_target_type VARCHAR(20) NOT NULL,
  ed_target_id INT NULL,
  ed_academic_year_id INT NULL,
  ed_version INT NOT NULL,
  ed_content TEXT NULL,
  ed_attachment_ids JSON NULL,
  ed_status VARCHAR(24) NOT NULL DEFAULT 'submitted',
  ed_grade DECIMAL(7,3) NULL,
  ed_rubric_result JSON NULL,
  ed_review_note TEXT NULL,
  ed_reviewed_by INT NULL,
  ed_reviewed_at DATETIME NULL,
  ed_approved_at DATETIME NULL,
  ed_approved_by INT NULL,
  ed_created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (ed_id),
  UNIQUE KEY UQ_project_submission_version (ed_tenant_code, ed_task_id, ed_submitter_id, ed_version),
  KEY IX_project_submission_review (ed_tenant_code, ed_project_id, ed_status, ed_created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_project_history (
  ed_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ed_tenant_code VARCHAR(100) NOT NULL,
  ed_project_id INT NOT NULL,
  ed_task_id INT NULL,
  ed_submission_id BIGINT NULL,
  ed_actor_id INT NOT NULL,
  ed_action VARCHAR(60) NOT NULL,
  ed_before_json JSON NULL,
  ed_after_json JSON NULL,
  ed_reason TEXT NULL,
  ed_created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (ed_id),
  KEY IX_project_history (ed_tenant_code, ed_project_id, ed_created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX IF NOT EXISTS IX_university_project_scope
  ON eduall_task_and_projects (
    ed_task_and_project_institute_code(100), ed_academic_year_id,
    ed_class_id, ed_task_and_project_deleted
  );
CREATE INDEX IF NOT EXISTS IX_university_project_task
  ON tm_tasks (ed_tenant_code(100), ed_project_id, ed_academic_year_id, deleted);
CREATE INDEX IF NOT EXISTS IX_university_project_board
  ON tm_boards (institute_code, ed_project_id, deleted);
