-- RH operational completion: extends the employee and existing HR families.
-- It intentionally does not create a second employee, project or report store.

ALTER TABLE eduall_hr_reviews
  ADD COLUMN IF NOT EXISTS ed_hr_review_cycle_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS ed_hr_review_version INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ed_hr_review_submitted_at DATETIME NULL;

CREATE TABLE IF NOT EXISTS eduall_hr_contracts (
  ed_hr_contract_id BIGINT NOT NULL AUTO_INCREMENT,
  ed_hr_contract_institute_code VARCHAR(100) NOT NULL,
  ed_hr_contract_employee_id INT NOT NULL,
  ed_hr_contract_number VARCHAR(80) NOT NULL,
  ed_hr_contract_type VARCHAR(60) NOT NULL,
  ed_hr_contract_job_title VARCHAR(180) NOT NULL,
  ed_hr_contract_start_date DATE NOT NULL,
  ed_hr_contract_end_date DATE NULL,
  ed_hr_contract_salary DECIMAL(15,2) NOT NULL,
  ed_hr_contract_currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
  ed_hr_contract_status VARCHAR(30) NOT NULL DEFAULT 'rascunho',
  ed_hr_contract_version INT NOT NULL DEFAULT 1,
  ed_hr_contract_supersedes_id BIGINT NULL,
  ed_hr_contract_created_by INT NULL,
  ed_hr_contract_updated_by INT NULL,
  ed_hr_contract_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_hr_contract_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ed_hr_contract_deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (ed_hr_contract_id),
  UNIQUE KEY uq_hr_contract_number (ed_hr_contract_institute_code, ed_hr_contract_number),
  KEY idx_hr_contract_employee_dates (ed_hr_contract_institute_code, ed_hr_contract_employee_id, ed_hr_contract_start_date, ed_hr_contract_end_date),
  CONSTRAINT fk_hr_contract_employee FOREIGN KEY (ed_hr_contract_employee_id) REFERENCES eduall_employees(ed_employee_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_hr_payroll_runs (
  ed_hr_payroll_id BIGINT NOT NULL AUTO_INCREMENT,
  ed_hr_payroll_institute_code VARCHAR(100) NOT NULL,
  ed_hr_payroll_period VARCHAR(20) NOT NULL,
  ed_hr_payroll_status VARCHAR(30) NOT NULL DEFAULT 'rascunho',
  ed_hr_payroll_currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
  ed_hr_payroll_version INT NOT NULL DEFAULT 1,
  ed_hr_payroll_created_by INT NULL,
  ed_hr_payroll_updated_by INT NULL,
  ed_hr_payroll_approved_by INT NULL,
  ed_hr_payroll_approved_at DATETIME NULL,
  ed_hr_payroll_paid_at DATETIME NULL,
  ed_hr_payroll_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_hr_payroll_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ed_hr_payroll_deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (ed_hr_payroll_id),
  UNIQUE KEY uq_hr_payroll_period (ed_hr_payroll_institute_code, ed_hr_payroll_period),
  KEY idx_hr_payroll_status (ed_hr_payroll_institute_code, ed_hr_payroll_status, ed_hr_payroll_deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_hr_payroll_items (
  ed_hr_payroll_item_id BIGINT NOT NULL AUTO_INCREMENT,
  ed_hr_payroll_item_institute_code VARCHAR(100) NOT NULL,
  ed_hr_payroll_item_run_id BIGINT NOT NULL,
  ed_hr_payroll_item_employee_id INT NOT NULL,
  ed_hr_payroll_item_gross DECIMAL(15,2) NOT NULL,
  ed_hr_payroll_item_deductions DECIMAL(15,2) NOT NULL DEFAULT 0,
  ed_hr_payroll_item_net DECIMAL(15,2) NOT NULL,
  ed_hr_payroll_item_status VARCHAR(30) NOT NULL DEFAULT 'calculado',
  ed_hr_payroll_item_version INT NOT NULL DEFAULT 1,
  ed_hr_payroll_item_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_hr_payroll_item_deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (ed_hr_payroll_item_id),
  UNIQUE KEY uq_hr_payroll_item (ed_hr_payroll_item_run_id, ed_hr_payroll_item_employee_id),
  CONSTRAINT fk_hr_payroll_run FOREIGN KEY (ed_hr_payroll_item_run_id) REFERENCES eduall_hr_payroll_runs(ed_hr_payroll_id) ON DELETE RESTRICT,
  CONSTRAINT fk_hr_payroll_employee FOREIGN KEY (ed_hr_payroll_item_employee_id) REFERENCES eduall_employees(ed_employee_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_hr_performance_cycles (
  ed_hr_cycle_id BIGINT NOT NULL AUTO_INCREMENT,
  ed_hr_cycle_institute_code VARCHAR(100) NOT NULL,
  ed_hr_cycle_name VARCHAR(180) NOT NULL,
  ed_hr_cycle_start_date DATE NOT NULL,
  ed_hr_cycle_end_date DATE NOT NULL,
  ed_hr_cycle_status VARCHAR(30) NOT NULL DEFAULT 'rascunho',
  ed_hr_cycle_created_by INT NULL,
  ed_hr_cycle_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_hr_cycle_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ed_hr_cycle_deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (ed_hr_cycle_id),
  KEY idx_hr_cycle_tenant (ed_hr_cycle_institute_code, ed_hr_cycle_status, ed_hr_cycle_deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eduall_hr_recruitment_interviews (
  ed_hr_interview_id BIGINT NOT NULL AUTO_INCREMENT,
  ed_hr_interview_institute_code VARCHAR(100) NOT NULL,
  ed_hr_interview_candidate_id BIGINT NOT NULL,
  ed_hr_interview_scheduled_at DATETIME NOT NULL,
  ed_hr_interview_interviewer_id INT NULL,
  ed_hr_interview_score DECIMAL(5,2) NULL,
  ed_hr_interview_notes TEXT NULL,
  ed_hr_interview_status VARCHAR(30) NOT NULL DEFAULT 'agendada',
  ed_hr_interview_created_by INT NULL,
  ed_hr_interview_created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ed_hr_interview_updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ed_hr_interview_deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (ed_hr_interview_id),
  KEY idx_hr_interview_candidate (ed_hr_interview_institute_code, ed_hr_interview_candidate_id, ed_hr_interview_deleted),
  CONSTRAINT fk_hr_interview_candidate FOREIGN KEY (ed_hr_interview_candidate_id) REFERENCES eduall_hr_recruitment_candidates(ed_hr_candidate_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_time_entry_open
  ON eduall_hr_time_entries (ed_hr_time_entry_institute_code, ed_hr_time_entry_employee_id, ed_hr_time_entry_work_date, ed_hr_time_entry_clock_in);
