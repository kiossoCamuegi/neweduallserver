"use strict";

const { DATABASE } = require("../../config/Database");
const realtime = require("../../realtime/realtime");

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function context(req) {
  const user = req.session?.user || req.user || {};
  return {
    tenant: String(req.tenant?.instituteCode || user.eduall_user_session_curentinstitute || "").trim(),
    userId: Number(user.eduall_user_session_ID || user.eduall_user_session_id || req.user?.cr_usercode),
    role: String(req.university?.role || req.tenant?.role || user.eduall_user_session_type || "").toLowerCase(),
    permissions: new Set(req.university?.permissions || []),
  };
}

function requireTeacher(ctx) {
  if (!ctx.tenant || !ctx.userId) throw fail(401, "UNAUTHENTICATED", "Sessão inválida.");
  const allowed = ["teacher", "professor", "admin", "administrator"].includes(ctx.role)
    || ["projects.manage", "teacher.projects.manage", "university.projects.manage"]
      .some((permission) => ctx.permissions.has(permission) || ctx.permissions.has("*"));
  if (!allowed) throw fail(403, "FORBIDDEN", "Não tem permissão para gerir projetos.");
}

function canAdminister(ctx) {
  return ["admin", "administrator", "superadmin"].includes(ctx.role)
    || ctx.permissions.has("*")
    || ctx.permissions.has("projects.admin");
}

function projectCode() {
  return `PRJ-${Date.now().toString(36).toUpperCase()}`;
}

function emit(ctx, event, payload) {
  realtime.emit(`inst:${ctx.tenant}`, event, {
    ...payload,
    tenant: ctx.tenant,
    version: payload.version || 1,
  });
}

async function projectById(ctx, id, connection = DATABASE) {
  const [rows] = await connection.query(
    `SELECT *
       FROM eduall_task_and_projects
      WHERE ed_task_and_project_id = ?
        AND ed_task_and_project_institute_code = ?
        AND ed_task_and_project_deleted = 0`,
    [id, ctx.tenant]
  );
  if (!rows[0]) throw fail(404, "RESOURCE_NOT_FOUND", "Projeto não encontrado.");
  return rows[0];
}

async function assertProjectAccess(ctx, id, { manage = false } = {}) {
  const project = await projectById(ctx, id);
  if (canAdminister(ctx)) return project;
  if (manage || ["teacher", "professor"].includes(ctx.role)) {
    if (Number(project.ed_task_and_project_added_by) !== ctx.userId) {
      throw fail(403, "FORBIDDEN", "Projeto fora do seu âmbito.");
    }
    return project;
  }
  const [members] = await DATABASE.query(
    `SELECT 1
       FROM eduall_tasks_and_projects_members
      WHERE ed_task_and_project_member_projectCode = ?
        AND ed_task_and_project_member_code = ?
        AND ed_task_and_project_member_institute_code = ?
        AND ed_task_and_project_member_deleted = 0
      LIMIT 1`,
    [project.ed_task_and_project_id, ctx.userId, ctx.tenant]
  );
  if (!members[0]) throw fail(403, "FORBIDDEN", "Não pertence a este projeto.");
  return project;
}

async function assertAcademicScope(ctx, input) {
  if (!input.academicYearId || !input.classId) {
    throw fail(422, "PROJECT_SCOPE_INVALID", "Ano académico e turma são obrigatórios.");
  }
  const [rows] = await DATABASE.query(
    `SELECT c.ed_class_id
       FROM eduall_class c
      WHERE c.ed_class_id = ?
        AND c.ed_class_institute_code = ?
        AND CAST(c.ed_class_year AS CHAR) = CAST(? AS CHAR)
      LIMIT 1`,
    [input.classId, ctx.tenant, input.academicYearId]
  );
  if (!rows[0]) throw fail(409, "PROJECT_SCOPE_INVALID", "Turma fora do ano académico.");
}

async function listProjects(req) {
  const ctx = context(req);
  const params = [ctx.tenant];
  let where = "";
  if (req.query.academicYearId) {
    where += " AND p.ed_academic_year_id = ?";
    params.push(req.query.academicYearId);
  }
  if (req.query.classId) {
    where += " AND p.ed_class_id = ?";
    params.push(req.query.classId);
  }
  if (req.query.subjectId) {
    where += " AND p.ed_subject_id = ?";
    params.push(req.query.subjectId);
  }
  if (req.query.search) {
    where += " AND (p.ed_task_and_project_title LIKE ? OR p.ed_task_and_project_code LIKE ?)";
    params.push(`%${req.query.search}%`, `%${req.query.search}%`);
  }
  const memberScope = ["student", "parent", "guardian"].includes(ctx.role)
    ? `AND (EXISTS (
          SELECT 1 FROM eduall_tasks_and_projects_members m
           WHERE m.ed_task_and_project_member_projectCode = p.ed_task_and_project_id
             AND m.ed_task_and_project_member_institute_code = ?
             AND m.ed_task_and_project_member_code = ?
             AND m.ed_task_and_project_member_deleted = 0
        ) OR p.ed_task_and_project_added_by = ?)`
    : `AND (p.ed_task_and_project_added_by = ? OR p.ed_task_and_project_visibility IN ('institute','public'))`;
  const accessParams = ["student", "parent", "guardian"].includes(ctx.role)
    ? [ctx.tenant, ctx.userId, ctx.userId]
    : [ctx.userId];
  const [rows] = await DATABASE.query(
    `SELECT p.*,
            (SELECT COUNT(*) FROM tm_tasks t
              WHERE t.ed_project_id = p.ed_task_and_project_id AND t.deleted = 0) AS taskCount
       FROM eduall_task_and_projects p
      WHERE p.ed_task_and_project_institute_code = ?
        AND p.ed_task_and_project_deleted = 0
        ${memberScope}${where}
      ORDER BY p.ed_task_and_project_registerDate DESC`,
    [ctx.tenant, ...accessParams, ...params.slice(1)]
  );
  return rows;
}

async function withTransaction(action) {
  const connection = await DATABASE.getConnection();
  try {
    await connection.beginTransaction();
    const result = await action(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function createProject(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const body = req.body || {};
  if (!String(body.title || "").trim()) {
    throw fail(422, "REQUIRED", "Título obrigatório.");
  }
  await assertAcademicScope(ctx, body);
  return withTransaction(async (connection) => {
    const [maxRows] = await connection.query(
      "SELECT COALESCE(MAX(ed_task_and_project_id), 0) + 1 AS id FROM eduall_task_and_projects FOR UPDATE"
    );
    const id = maxRows[0].id;
    await connection.query(
      `INSERT INTO eduall_task_and_projects
       (ed_task_and_project_id, ed_task_and_project_title, ed_task_and_project_subtitle,
        ed_task_and_project_added_by, ed_task_and_project_code, ed_task_and_project_description,
        ed_task_and_project_type, ed_task_and_project_startDate, ed_task_and_project_endDate,
        ed_task_and_project_color, ed_task_and_project_institute_code, ed_task_and_project_deleted,
        ed_task_and_project_status, ed_task_and_project_priority, ed_task_and_project_visibility,
        ed_academic_year_id, ed_faculty_id, ed_course_id, ed_subject_id, ed_class_id,
        ed_project_rubric)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'planeado', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, body.title.trim(), body.subtitle || "", ctx.userId, projectCode(),
        body.description || "", 2, body.startDate || new Date().toISOString().slice(0, 10),
        body.endDate || new Date().toISOString().slice(0, 10),
        body.color || "#6051ff", ctx.tenant, body.priority || "media",
        body.visibility || "equipa", body.academicYearId, body.facultyId || null,
        body.courseId || null, body.subjectId || null, body.classId,
        body.rubric ? JSON.stringify(body.rubric) : null]
    );
    const [board] = await connection.query(
      `INSERT INTO tm_boards
        (institute_code, name, description, color, owner_id, ed_project_id, ed_academic_year_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [ctx.tenant, body.title.trim(), body.description || "", body.color || "#6051ff",
        ctx.userId, id, body.academicYearId]
    );
    await connection.query(
      `INSERT INTO eduall_project_history
       (ed_tenant_code, ed_project_id, ed_actor_id, ed_action, ed_after_json)
       VALUES (?, ?, ?, 'project.created', ?)`,
      [ctx.tenant, id, ctx.userId, JSON.stringify({ title: body.title, boardId: board.insertId })]
    );
    emit(ctx, "project:changed", { projectId: id, boardId: board.insertId, operation: "created" });
    return projectById(ctx, id, connection);
  });
}

async function updateProject(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const before = await assertProjectAccess(ctx, req.params.id, { manage: true });
  const body = req.body || {};
  const [result] = await DATABASE.query(
    `UPDATE eduall_task_and_projects
        SET ed_task_and_project_title = COALESCE(?, ed_task_and_project_title),
            ed_task_and_project_description = COALESCE(?, ed_task_and_project_description),
            ed_task_and_project_status = COALESCE(?, ed_task_and_project_status),
            ed_task_and_project_priority = COALESCE(?, ed_task_and_project_priority),
            ed_task_and_project_visibility = COALESCE(?, ed_task_and_project_visibility),
            ed_task_and_project_startDate = COALESCE(?, ed_task_and_project_startDate),
            ed_task_and_project_endDate = COALESCE(?, ed_task_and_project_endDate),
            ed_project_rubric = COALESCE(?, ed_project_rubric),
            ed_project_version = ed_project_version + 1,
            ed_task_and_project_updated_at = NOW()
      WHERE ed_task_and_project_id = ?
        AND ed_task_and_project_institute_code = ?
        AND ed_task_and_project_deleted = 0`,
    [body.title || null, body.description ?? null, body.status || null, body.priority || null,
      body.visibility || null, body.startDate || null, body.endDate || null,
      body.rubric ? JSON.stringify(body.rubric) : null, before.ed_task_and_project_id, ctx.tenant]
  );
  if (!result.affectedRows) throw fail(409, "VERSION_CONFLICT", "Projeto alterado.");
  await recordHistory(ctx, before.ed_task_and_project_id, null, null, "project.updated", before, body,
    body.reason);
  const after = await projectById(ctx, before.ed_task_and_project_id);
  emit(ctx, "project:changed", { projectId: after.ed_task_and_project_id,
    operation: "updated", version: after.ed_project_version });
  return after;
}

async function createGroup(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const project = await assertProjectAccess(ctx, req.params.id, { manage: true });
  const body = req.body || {};
  if (!String(body.name || "").trim() || !body.memberIds?.length) {
    throw fail(422, "REQUIRED", "Nome e membros são obrigatórios.");
  }
  return withTransaction(async (connection) => {
    const [[board]] = await connection.query(
      "SELECT id FROM tm_boards WHERE ed_project_id = ? AND institute_code = ? AND deleted = 0 LIMIT 1",
      [project.ed_task_and_project_id, ctx.tenant]
    );
    const [group] = await connection.query(
      `INSERT INTO tm_groups
       (board_id, name, color, position, ed_project_id, ed_group_kind, ed_leader_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [board.id, body.name.trim(), body.color || "#6051ff", body.position || 0,
        project.ed_task_and_project_id, body.kind || "team", body.leaderId || null]
    );
    for (const studentId of body.memberIds) {
      await connection.query(
        `INSERT INTO eduall_tasks_and_projects_members
         (ed_task_and_project_member_id, ed_task_and_project_member_code,
          ed_task_and_project_member_projectCode, ed_task_and_project_member_type,
          ed_task_and_project_member_deleted, ed_task_and_project_member_registerDate,
          ed_task_and_project_member_institute_code, ed_member_academic_year_id,
          ed_member_role, ed_member_group_id)
         SELECT COALESCE(MAX(ed_task_and_project_member_id), 0) + 1, ?, ?, 1, 0, 0, ?, ?, ?, ?
           FROM eduall_tasks_and_projects_members`,
        [studentId, project.ed_task_and_project_id, ctx.tenant,
          project.ed_academic_year_id, Number(studentId) === Number(body.leaderId) ? "leader" : "member",
          group.insertId]
      );
    }
    emit(ctx, "project:changed", { projectId: project.ed_task_and_project_id, groupId: group.insertId });
    return { id: group.insertId, name: body.name, memberIds: body.memberIds, leaderId: body.leaderId || null };
  });
}

async function createTask(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const project = await assertProjectAccess(ctx, req.params.id, { manage: true });
  const body = req.body || {};
  if (!String(body.title || "").trim()) throw fail(422, "REQUIRED", "Título obrigatório.");
  const [[board]] = await DATABASE.query(
    "SELECT id FROM tm_boards WHERE ed_project_id = ? AND institute_code = ? AND deleted = 0 LIMIT 1",
    [project.ed_task_and_project_id, ctx.tenant]
  );
  const [result] = await DATABASE.query(
    `INSERT INTO tm_tasks
     (group_id, board_id, title, description, status, priority, type, due_date, start_date,
      created_by_id, ed_project_id, ed_tenant_code, ed_academic_year_id,
      ed_assignment_scope, ed_phase_id, ed_is_milestone, ed_rubric)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [body.phaseId || 0, board.id, body.title.trim(), body.description || "",
      body.status || "todo", body.priority || "none", body.type || "task", body.dueDate || null,
      body.startDate || null, ctx.userId, project.ed_task_and_project_id, ctx.tenant,
      project.ed_academic_year_id, body.assignmentScope || "individual", body.phaseId || null,
      body.isMilestone ? 1 : 0, body.rubric ? JSON.stringify(body.rubric) : null]
  );
  await recordHistory(ctx, project.ed_task_and_project_id, result.insertId, null,
    "task.created", null, body);
  emit(ctx, "project:changed", { projectId: project.ed_task_and_project_id, taskId: result.insertId });
  return { id: result.insertId };
}

async function recordHistory(ctx, projectId, taskId, submissionId, action, before, after, reason) {
  await DATABASE.query(
    `INSERT INTO eduall_project_history
      (ed_tenant_code, ed_project_id, ed_task_id, ed_submission_id, ed_actor_id,
       ed_action, ed_before_json, ed_after_json, ed_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.tenant, projectId, taskId || null, submissionId || null, ctx.userId, action,
      before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason || null]
  );
}

async function taskById(ctx, id) {
  const [rows] = await DATABASE.query(
    "SELECT * FROM tm_tasks WHERE id = ? AND ed_tenant_code = ? AND deleted = 0",
    [id, ctx.tenant]
  );
  if (!rows[0]) throw fail(404, "RESOURCE_NOT_FOUND", "Tarefa não encontrada.");
  return rows[0];
}

async function taskByIdForAccess(ctx, id, { manage = false } = {}) {
  const task = await taskById(ctx, id);
  await assertProjectAccess(ctx, task.ed_project_id, { manage });
  return task;
}

async function updateTask(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const task = await taskByIdForAccess(ctx, req.params.id, { manage: true });
  const body = req.body || {};
  const status = body.status || task.status;
  const [result] = await DATABASE.query(
    `UPDATE tm_tasks
        SET title = COALESCE(?, title), description = COALESCE(?, description),
            status = ?, priority = COALESCE(?, priority), due_date = ?,
            start_date = ?, progress = COALESCE(?, progress),
            ed_task_version = ed_task_version + 1, updated_at = NOW()
      WHERE id = ? AND ed_tenant_code = ? AND deleted = 0`,
    [body.title || null, body.description || null, status, body.priority || null,
      body.dueDate ?? task.due_date, body.startDate ?? task.start_date,
      body.progress ?? null, task.id, ctx.tenant]
  );
  if (!result.affectedRows) throw fail(409, "VERSION_CONFLICT", "Tarefa alterada.");
  await recordHistory(ctx, task.ed_project_id, task.id, null, "task.updated", task, body);
  emit(ctx, "task:status", { projectId: task.ed_project_id, taskId: task.id, status });
  return taskById(ctx, task.id);
}

async function assignTask(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const task = await taskByIdForAccess(ctx, req.params.id, { manage: true });
  const assignments = req.body?.assignments || [];
  if (!assignments.length) throw fail(422, "REQUIRED", "Indique pelo menos um destinatário.");
  for (const item of assignments) {
    if (!["individual", "team", "group"].includes(item.targetType)) {
      throw fail(422, "INVALID_FORMAT", "Tipo de destinatário inválido.");
    }
    await DATABASE.query(
      `INSERT IGNORE INTO eduall_project_task_assignments
       (ed_tenant_code, ed_project_id, ed_task_id, ed_target_type, ed_target_id,
        ed_academic_year_id, ed_assigned_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [ctx.tenant, task.ed_project_id, task.id, item.targetType, item.targetId,
        task.ed_academic_year_id, ctx.userId]
    );
  }
  await recordHistory(ctx, task.ed_project_id, task.id, null, "task.assigned", null, assignments);
  emit(ctx, "task:assigned", { projectId: task.ed_project_id, taskId: task.id, assignments });
  return { assignments };
}

async function submitTask(req) {
  const ctx = context(req);
  if (!ctx.userId) throw fail(401, "UNAUTHENTICATED", "Sessão inválida.");
  const task = await taskByIdForAccess(ctx, req.params.id);
  if (["teacher", "professor"].includes(ctx.role)) {
    throw fail(403, "FORBIDDEN", "Submissões são feitas por membros do projeto.");
  }
  const body = req.body || {};
  const [versions] = await DATABASE.query(
    `SELECT COALESCE(MAX(ed_version), 0) + 1 AS version
       FROM eduall_project_submissions
      WHERE ed_tenant_code = ? AND ed_task_id = ? AND ed_submitter_id = ?`,
    [ctx.tenant, task.id, ctx.userId]
  );
  const version = versions[0].version;
  const [result] = await DATABASE.query(
    `INSERT INTO eduall_project_submissions
     (ed_tenant_code, ed_project_id, ed_task_id, ed_submitter_id, ed_target_type,
      ed_target_id, ed_academic_year_id, ed_version, ed_content, ed_attachment_ids)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.tenant, task.ed_project_id, task.id, ctx.userId, body.targetType || "individual",
      body.targetId || ctx.userId, task.ed_academic_year_id, version, body.content || null,
      body.attachmentIds ? JSON.stringify(body.attachmentIds) : null]
  );
  await recordHistory(ctx, task.ed_project_id, task.id, result.insertId, "submission.created", null,
    { version, status: "submitted" });
  emit(ctx, "submission:created", { projectId: task.ed_project_id, taskId: task.id,
    submissionId: result.insertId, version });
  return { id: result.insertId, version, status: "submitted" };
}

async function reviewSubmission(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  const status = req.body?.status || "changes_requested";
  if (!["changes_requested", "reviewed", "approved"].includes(status)) {
    throw fail(422, "INVALID_FORMAT", "Estado de revisão inválido.");
  }
  return changeSubmission(ctx, req.params.id, status, req.body);
}

async function approveSubmission(req) {
  const ctx = context(req);
  requireTeacher(ctx);
  return changeSubmission(ctx, req.params.id, req.body?.reopen ? "submitted" : "approved", req.body);
}

async function changeSubmission(ctx, id, status, body = {}) {
  const [rows] = await DATABASE.query(
    `SELECT * FROM eduall_project_submissions
      WHERE ed_id = ? AND ed_tenant_code = ? LIMIT 1`,
    [id, ctx.tenant]
  );
  if (!rows[0]) throw fail(404, "RESOURCE_NOT_FOUND", "Submissão não encontrada.");
  const previous = rows[0];
  await assertProjectAccess(ctx, previous.ed_project_id, { manage: true });
  const grade = body.grade == null ? previous.ed_grade : Number(body.grade);
  const [result] = await DATABASE.query(
    `UPDATE eduall_project_submissions
        SET ed_status = ?, ed_grade = ?, ed_rubric_result = ?,
            ed_review_note = ?, ed_reviewed_by = ?, ed_reviewed_at = NOW(),
            ed_approved_at = ${status === "approved" ? "NOW()" : "NULL"},
            ed_approved_by = ${status === "approved" ? "?" : "NULL"}
      WHERE ed_id = ? AND ed_tenant_code = ?`,
    [status, grade, body.rubricResult ? JSON.stringify(body.rubricResult) : previous.ed_rubric_result,
      body.note || previous.ed_review_note, ctx.userId,
      ...(status === "approved" ? [ctx.userId] : []), Number(id), ctx.tenant]
  );
  if (!result.affectedRows) throw fail(409, "VERSION_CONFLICT", "Submissão alterada.");
  await recordHistory(ctx, previous.ed_project_id, previous.ed_task_id, previous.ed_id,
    status === "submitted" ? "submission.reopened" : `submission.${status}`, previous,
    { status, grade, note: body.note }, body.reason);
  if (status === "approved") {
    await DATABASE.query(
      `UPDATE tm_tasks
          SET ed_published_grade = ?, ed_grade_published_at = NOW(),
              ed_task_version = ed_task_version + 1
        WHERE id = ? AND ed_tenant_code = ?`,
      [grade, previous.ed_task_id, ctx.tenant]
    );
  }
  emit(ctx, status === "submitted" ? "approval:changed" : "submission:reviewed",
    { projectId: previous.ed_project_id, taskId: previous.ed_task_id, submissionId: id, status });
  return { id: Number(id), status, grade };
}

async function history(req) {
  const ctx = context(req);
  const task = await taskByIdForAccess(ctx, req.params.id);
  const [rows] = await DATABASE.query(
    `SELECT * FROM eduall_project_history
      WHERE ed_tenant_code = ? AND ed_task_id = ?
      ORDER BY ed_created_at DESC`,
    [ctx.tenant, task.id]
  );
  return rows;
}

async function details(req) {
  const ctx = context(req);
  const task = await taskByIdForAccess(ctx, req.params.id);
  const [[assignments], [comments], [submissions], [attachments]] = await Promise.all([
    DATABASE.query(
      `SELECT * FROM eduall_project_task_assignments
        WHERE ed_tenant_code = ? AND ed_task_id = ? AND ed_deleted_at IS NULL`,
      [ctx.tenant, task.id]
    ),
    DATABASE.query(
      `SELECT * FROM tm_comments WHERE task_id = ? AND deleted = 0 ORDER BY created_at`,
      [task.id]
    ),
    DATABASE.query(
      `SELECT * FROM eduall_project_submissions
        WHERE ed_tenant_code = ? AND ed_task_id = ? ORDER BY ed_version DESC`,
      [ctx.tenant, task.id]
    ),
    DATABASE.query("SELECT * FROM tm_attachments WHERE task_id = ? ORDER BY created_at", [task.id]),
  ]);
  return { task, assignments, comments, submissions, attachments };
}

async function addComment(req) {
  const ctx = context(req);
  if (!ctx.userId || !String(req.body?.content || "").trim()) {
    throw fail(422, "REQUIRED", "Comentário obrigatório.");
  }
  const task = await taskByIdForAccess(ctx, req.params.id);
  const [result] = await DATABASE.query(
    `INSERT INTO tm_comments (task_id, parent_id, user_id, content, mentions)
     VALUES (?, ?, ?, ?, ?)`,
    [task.id, req.body.parentId || null, ctx.userId, req.body.content.trim(),
      req.body.mentions ? JSON.stringify(req.body.mentions) : null]
  );
  emit(ctx, "comment:created", { projectId: task.ed_project_id, taskId: task.id,
    commentId: result.insertId });
  return { id: result.insertId };
}

async function report(req) {
  const ctx = context(req);
  const project = await assertProjectAccess(ctx, req.params.id);
  const [[summary], [tasks], [groups], [submissions]] = await Promise.all([
    DATABASE.query(
      `SELECT COUNT(*) AS tasks, SUM(status = 'done') AS completed,
              SUM(due_date < CURDATE() AND status <> 'done') AS overdue
         FROM tm_tasks WHERE ed_project_id = ? AND ed_tenant_code = ? AND deleted = 0`,
      [project.ed_task_and_project_id, ctx.tenant]
    ),
    DATABASE.query(
      `SELECT id, title, status, priority, due_date, progress, ed_published_grade
         FROM tm_tasks WHERE ed_project_id = ? AND ed_tenant_code = ? AND deleted = 0`,
      [project.ed_task_and_project_id, ctx.tenant]
    ),
    DATABASE.query(
      `SELECT id, name, ed_group_kind, ed_leader_user_id
         FROM tm_groups WHERE ed_project_id = ? AND deleted = 0`,
      [project.ed_task_and_project_id]
    ),
    DATABASE.query(
      `SELECT ed_status AS status, COUNT(*) AS count, AVG(ed_grade) AS average
         FROM eduall_project_submissions
        WHERE ed_project_id = ? AND ed_tenant_code = ?
        GROUP BY ed_status`,
      [project.ed_task_and_project_id, ctx.tenant]
    ),
  ]);
  return { project, summary: summary[0], tasks, groups, submissions };
}

module.exports = {
  listProjects, createProject, projectById: (req) => assertProjectAccess(context(req), req.params.id),
  updateProject, createGroup, createTask, updateTask, assignTask, submitTask, reviewSubmission,
  approveSubmission, history, details, addComment, report,
};
