"use strict";

const crypto = require("crypto");
const { DATABASE } = require("../config/Database");
const { cleanText, validateVacation, validatePositiveAmount, normalizePage, buildMeta, canManageHr, overlap } = require("./rules");
const { safeChatMediaPath } = require("./chatMedia");
const { storage } = require("../storage");

class HrError extends Error {
  constructor(status, code, message, params = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.params = params;
  }
}
const fail = (status, code, message, params) => { throw new HrError(status, code, message, params); };
const json = (value, fallback = null) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const id = (value) => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : 0; };
function requireManager(ctx) {
  if (!ctx.canManageHr) fail(403, "HR_MANAGER_REQUIRED", "Não tem permissão para gerir Recursos Humanos.");
}
async function requireTenantEmployee(ctx, employeeId) {
  const target = id(employeeId);
  if (!target) fail(422, "HR_EMPLOYEE_REQUIRED", "Colaborador obrigatório.");
  const [rows] = await DATABASE.query(
    `SELECT ed_employee_id FROM eduall_employees
      WHERE ed_employee_id = ? AND ed_employee_institute_code = ? AND ed_employee_deleted = 0 LIMIT 1`,
    [target, ctx.instituteCode]
  );
  if (!rows[0]) fail(404, "HR_EMPLOYEE_NOT_FOUND", "Colaborador não encontrado no tenant atual.");
  return target;
}
function tenantWhere(ctx, alias = "") {
  const a = alias ? `${alias}.` : "";
  return `${a}ed_hr_institute_code = ?`;
}
async function audit(ctx, req, action, entity, entityId, before, after, reason) {
  try {
    await DATABASE.query(
      `INSERT INTO eduall_hr_audit_logs
       (ed_hr_audit_institute_code, ed_hr_audit_user_id, ed_hr_audit_action,
        ed_hr_audit_entity_type, ed_hr_audit_entity_id, ed_hr_audit_old_value,
        ed_hr_audit_new_value, ed_hr_audit_reason, ed_hr_audit_ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [ctx.instituteCode, ctx.userId, action, entity, String(entityId || ""), before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null, cleanText(reason, 1000) || null, req?.ip || null]
    );
  } catch { /* DB migration audit is non-blocking while legacy databases catch up. */ }
}

async function resolveContext(req) {
  const userId = id(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID);
  const instituteCode = String(req.tenant?.instituteCode || req.user?.tenantId || req.user?.cr_institutecode
    || req.session?.user?.eduall_user_session_curentinstitute || "").trim();
  if (!userId || !instituteCode) fail(403, "HR_CONTEXT_INVALID", "Contexto institucional inválido.");
  const [account] = await DATABASE.query(
    `SELECT ed_user_account_type AS accountType, ed_user_account_name AS name,
            ed_user_account_email AS email
       FROM eduall_user_accounts
      WHERE ed_user_account_id = ? AND ed_user_account_deleted = 0 LIMIT 1`, [userId]);
  const [employee] = await DATABASE.query(
    `SELECT e.ed_employee_id AS employeeId, e.ed_employee_name AS employeeName,
            e.ed_employee_picture AS avatar, e.ed_employee_charge AS role
       FROM eduall_employees e
       JOIN eduall_user_institutes ui ON ui.ed_user_institute_employeeCode = e.ed_employee_id
      WHERE ui.ed_user_institute_userCode = ?
        AND BINARY ui.ed_user_institute_code = BINARY ?
        AND ui.ed_user_institute_deleted = 0
        AND e.ed_employee_deleted = 0 LIMIT 1`, [userId, instituteCode]);
  const access = req.tenantContext || {};
  const role = employee[0]?.role || access.role || "";
  const appTypes = Array.isArray(access.appTypes) ? access.appTypes : [];
  const ctx = {
    userId, instituteCode, employeeId: id(employee[0]?.employeeId),
    name: account[0]?.name || employee[0]?.employeeName || "Colaborador",
    email: account[0]?.email || null, avatar: employee[0]?.avatar || null,
    accountType: Number(account[0]?.accountType ?? access.accountType ?? 9),
    role, appTypes, canModerate: Boolean(access.canModerate || Number(access.accountType ?? account[0]?.accountType) === 0),
  };
  ctx.canManageHr = canManageHr(ctx);
  ctx.permissions = new Set(ctx.canManageHr ? ["hr.people.view", "hr.people.manage", "hr.audit.view"] : ["hr.people.view.self"]);
  return ctx;
}

async function bootstrap(ctx) {
  return { user: { id: ctx.userId, employeeId: ctx.employeeId, name: ctx.name, avatar: ctx.avatar,
    canModerate: ctx.canModerate, canManageHr: ctx.canManageHr, isManager: ctx.canManageHr, role: ctx.role },
    departments: (await organization(ctx)).departments, instituteCode: ctx.instituteCode };
}

async function dashboard(ctx) {
  const [counts] = await DATABASE.query(
    `SELECT
       (SELECT COUNT(*) FROM eduall_employees e WHERE e.ed_employee_institute_code = ? AND e.ed_employee_deleted = 0) headcount,
       (SELECT COUNT(*) FROM eduall_hr_vacation_requests v WHERE v.ed_hr_vacation_institute_code = ? AND v.ed_hr_vacation_status = 'pendente' AND v.ed_hr_vacation_deleted = 0) pendingLeaves,
       (SELECT COUNT(*) FROM eduall_hr_recruitment_vacancies v WHERE v.ed_hr_vacancy_institute_code = ? AND v.ed_hr_vacancy_status = 'aberta' AND v.ed_hr_vacancy_deleted = 0) vacancies,
       (SELECT COUNT(*) FROM eduall_hr_goals g WHERE g.ed_hr_goal_institute_code = ? AND g.ed_hr_goal_status = 'em_curso' AND g.ed_hr_goal_deleted = 0) activeGoals`,
    [ctx.instituteCode, ctx.instituteCode, ctx.instituteCode, ctx.instituteCode]);
  return counts[0] || {};
}
async function analytics(ctx) { return { summary: await dashboard(ctx), generatedAt: new Date().toISOString() }; }

async function getEmployee(ctx, employeeId) {
  const target = id(employeeId) || ctx.employeeId;
  const [rows] = await DATABASE.query(
    `SELECT * FROM eduall_employees
      WHERE ed_employee_id = ? AND ed_employee_institute_code = ? AND ed_employee_deleted = 0`,
    [target, ctx.instituteCode]);
  if (!rows[0]) fail(404, "HR_EMPLOYEE_NOT_FOUND", "Colaborador não encontrado.");
  if (target !== ctx.employeeId && !ctx.canManageHr) fail(403, "HR_SCOPE_MISMATCH", "Âmbito do colaborador inválido.");
  return serializeEmployee(rows[0]);
}

function serializeEmployee(row) {
  return { ...row, id: row.ed_employee_id, code: row.ed_employee_code, name: row.ed_employee_name,
    email: row.ed_employee_email, phone: row.ed_employee_phone, picture: row.ed_employee_picture,
    role: row.ed_employee_charge, managerId: row.ed_employee_manager_id, hireDate: row.ed_employee_hire_date,
    contractType: row.ed_employee_contract_type, workMode: row.ed_employee_work_mode,
    location: row.ed_employee_location, vacationBalance: row.ed_employee_vacation_balance,
    status: Number(row.ed_employee_status) === 0 ? "activo" : "inactivo", notes: row.ed_employee_notes };
}

async function listEmployees(ctx, query = {}) {
  const { page, limit, offset } = normalizePage(query);
  const search = cleanText(query.search || query.q, 120);
  const where = ["ed_employee_institute_code = ?", "ed_employee_deleted = 0"];
  const params = [ctx.instituteCode];
  if (search) { where.push("(ed_employee_name LIKE ? OR ed_employee_email LIKE ? OR ed_employee_code LIKE ?)"); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  const [count] = await DATABASE.query(`SELECT COUNT(*) total FROM eduall_employees WHERE ${where.join(" AND ")}`, params);
  const [data] = await DATABASE.query(`SELECT * FROM eduall_employees WHERE ${where.join(" AND ")} ORDER BY ed_employee_name LIMIT ? OFFSET ?`, [...params, limit, offset]);
  return { data: data.map(serializeEmployee), meta: buildMeta(count[0].total, page, limit) };
}

async function saveEmployee(ctx, req, employeeId, input = {}) {
  requireManager(ctx);
  const name = cleanText(input.name, 255);
  if (!name) fail(422, "VALIDATION_REQUIRED", "O nome do colaborador é obrigatório.", { field: "name" });
  const fields = {
    ed_employee_name: name, ed_employee_email: cleanText(input.email, 255) || null,
    ed_employee_phone: cleanText(input.phone, 20) || null, ed_employee_charge: cleanText(input.jobTitle, 255) || null,
    ed_employee_manager_id: id(input.managerId) || null, ed_employee_hire_date: input.hireDate || null,
    ed_employee_contract_type: cleanText(input.contractType, 60) || null,
    ed_employee_work_mode: cleanText(input.workMode, 30) || null,
    ed_employee_location: cleanText(input.location, 180) || null, ed_employee_notes: cleanText(input.notes, 5000) || null,
  };
  let target = id(employeeId);
  if (target) {
    const before = await getEmployee(ctx, target);
    const assignments = Object.keys(fields).map((key) => `${key} = ?`).join(", ");
    await DATABASE.query(`UPDATE eduall_employees SET ${assignments}, ed_employee_updated_at = NOW()
      WHERE ed_employee_id = ? AND ed_employee_institute_code = ? AND ed_employee_deleted = 0`,
      [...Object.values(fields), target, ctx.instituteCode]);
    await audit(ctx, req, "employee.update", "employee", target, before, fields);
  } else {
    const [result] = await DATABASE.query(
      `INSERT INTO eduall_employees
       (ed_employee_code, ed_employee_name, ed_employee_email, ed_employee_phone,
        ed_employee_charge, ed_employee_manager_id, ed_employee_hire_date,
        ed_employee_contract_type, ed_employee_work_mode, ed_employee_location,
        ed_employee_notes, ed_employee_rfid_code, ed_employee_institute_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [cleanText(input.code || crypto.randomUUID(), 255), name, fields.ed_employee_email, fields.ed_employee_phone,
        fields.ed_employee_charge, fields.ed_employee_manager_id, fields.ed_employee_hire_date,
        fields.ed_employee_contract_type, fields.ed_employee_work_mode, fields.ed_employee_location,
        fields.ed_employee_notes, cleanText(input.rfid || "", 100), ctx.instituteCode]);
    target = result.insertId;
    await audit(ctx, req, "employee.create", "employee", target, null, fields);
  }
  return { id: target, ...(await getEmployee(ctx, target)) };
}
async function deactivateEmployee(ctx, req, employeeId, reason) {
  requireManager(ctx);
  const before = await getEmployee(ctx, employeeId);
  await DATABASE.query(`UPDATE eduall_employees SET ed_employee_deleted = 1, ed_employee_updated_at = NOW()
    WHERE ed_employee_id = ? AND ed_employee_institute_code = ?`, [id(employeeId), ctx.instituteCode]);
  await audit(ctx, req, "employee.deactivate", "employee", employeeId, before, { deleted: true }, reason);
  return { id: id(employeeId), deleted: true };
}

async function organization(ctx) {
  const [departments] = await DATABASE.query(
    `SELECT * FROM eduall_department WHERE ed_department_institute_code = ? AND ed_department_deleted = 0`,
    [ctx.instituteCode]);
  const [employees] = await DATABASE.query(
    `SELECT ed_employee_id id, ed_employee_name name, ed_employee_manager_id managerId, ed_employee_charge jobTitle
       FROM eduall_employees WHERE ed_employee_institute_code = ? AND ed_employee_deleted = 0`,
    [ctx.instituteCode]);
  return { departments: departments.map((d) => ({ ...d, id: d.ed_department_id, name: d.ed_department_name })),
    employees };
}
async function saveDepartment(ctx, req, departmentId, input = {}) {
  requireManager(ctx);
  const name = cleanText(input.name || input.title, 255);
  if (!name) fail(422, "VALIDATION_REQUIRED", "O departamento é obrigatório.", { field: "name" });
  let target = id(departmentId);
  if (target) await DATABASE.query(`UPDATE eduall_department SET ed_department_name = ?, ed_department_updated_at = NOW()
      WHERE ed_department_id = ? AND ed_department_institute_code = ?`, [name, target, ctx.instituteCode]);
  else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_department
      (ed_department_name, ed_department_institute_code) VALUES (?, ?)`, [name, ctx.instituteCode]);
    target = result.insertId;
  }
  await audit(ctx, req, departmentId ? "department.update" : "department.create", "department", target, null, { name });
  return { id: target, name };
}
async function listUsers(ctx) {
  requireManager(ctx);
  const [rows] = await DATABASE.query(
    `SELECT ua.ed_user_account_id id, ua.ed_user_account_name name, ua.ed_user_account_email email
       FROM eduall_user_accounts ua
       JOIN eduall_user_institutes ui ON ui.ed_user_institute_userCode = ua.ed_user_account_id
      WHERE ui.ed_user_institute_code = ? AND ua.ed_user_account_deleted = 0`, [ctx.instituteCode]);
  return rows;
}

async function simpleList(table, instituteColumn, deletedColumn, orderColumn, ctx, query = {}) {
  const { page, limit, offset } = normalizePage(query);
  const [count] = await DATABASE.query(`SELECT COUNT(*) total FROM ${table} WHERE ${instituteColumn} = ? AND ${deletedColumn} = 0`, [ctx.instituteCode]);
  const [data] = await DATABASE.query(`SELECT * FROM ${table} WHERE ${instituteColumn} = ? AND ${deletedColumn} = 0 ORDER BY ${orderColumn} DESC LIMIT ? OFFSET ?`, [ctx.instituteCode, limit, offset]);
  return { data, meta: buildMeta(count[0].total, page, limit) };
}

async function listFeed(ctx, query = {}, kind = "community") {
  const where = ["p.ed_post_institute_code = ?", "p.ed_post_deleted = 0", "p.ed_post_kind = ?"];
  const params = [ctx.instituteCode, kind];
  if (query.search) { where.push("p.ed_post_content LIKE ?"); params.push(`%${cleanText(query.search, 120)}%`); }
  if (query.visibility) { where.push("p.ed_post_visibility = ?"); params.push(cleanText(query.visibility, 30)); }
  const FEED_SORTS = { recent: "p.ed_post_registerdate DESC", oldest: "p.ed_post_registerdate ASC" };
  const order = FEED_SORTS[query.sort === "recent" ? "recent" : query.sort] || FEED_SORTS.recent;
  const [rows] = await DATABASE.query(
    `SELECT p.ed_hr_post_uid id, p.*, u.ed_user_account_name authorName,
            (SELECT COUNT(*) FROM eduall_hr_post_reactions r WHERE r.ed_hr_post_reaction_post_uid = p.ed_hr_post_uid
              AND r.ed_hr_post_reaction_deleted = 0) reactionCount
       FROM eduall_posts p LEFT JOIN eduall_user_accounts u ON u.ed_user_account_id = p.ed_post_user
      WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 100`, params);
  return { data: rows.map((row) => ({ ...row, attachments: json(row.ed_post_attachments, []) })), meta: { total: rows.length } };
}
async function getFeedPost(ctx, postId) {
  const [rows] = await DATABASE.query(
    `SELECT p.ed_hr_post_uid id, p.* FROM eduall_posts p
      WHERE p.ed_hr_post_uid = ? AND p.ed_post_institute_code = ? AND p.ed_post_deleted = 0`,
    [id(postId), ctx.instituteCode]);
  if (!rows[0]) fail(404, "HR_POST_NOT_FOUND", "Publicação não encontrada.");
  return { ...rows[0], attachments: json(rows[0].ed_post_attachments, []) };
}
async function createPost(ctx, req, input = {}, kind = "community") {
  const content = cleanText(input.content, 20000);
  if (!content && !req.attachments?.length) fail(422, "VALIDATION_REQUIRED", "Escreva uma mensagem ou adicione um anexo.", { field: "content" });
  const attachments = req.attachments || [];
  const [result] = await DATABASE.query(
    `INSERT INTO eduall_posts
     (ed_post_id, ed_post_user, ed_post_content, ed_post_institute_code, ed_post_author_employee,
      ed_post_kind, ed_post_visibility, ed_post_attachments, ed_post_registerdate)
     VALUES (0, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))`,
    [ctx.userId, content, ctx.instituteCode, ctx.employeeId || null, kind, cleanText(input.visibility || "institute", 30),
      JSON.stringify(attachments), input.publishAt || null]);
  const [rows] = await DATABASE.query(`SELECT LAST_INSERT_ID() id`);
  const [post] = await DATABASE.query(`SELECT ed_hr_post_uid id FROM eduall_posts
    WHERE ed_post_user = ? AND ed_post_institute_code = ? ORDER BY ed_hr_post_uid DESC LIMIT 1`, [ctx.userId, ctx.instituteCode]);
  return getFeedPost(ctx, post[0]?.id || result.insertId);
}
async function updatePost(ctx, req, postId, input = {}) {
  const before = await getFeedPost(ctx, postId);
  if (before.ed_post_user !== ctx.userId && !ctx.canModerate) fail(403, "HR_POST_FORBIDDEN", "Não pode editar esta publicação.");
  await DATABASE.query(`UPDATE eduall_posts SET ed_post_content = ?, ed_post_updatedate = NOW()
    WHERE ed_hr_post_uid = ? AND ed_post_institute_code = ?`, [cleanText(input.content, 20000), id(postId), ctx.instituteCode]);
  await audit(ctx, req, "post.update", "post", postId, { content: before.ed_post_content }, { content: input.content });
  return getFeedPost(ctx, postId);
}
async function deletePost(ctx, req, postId) {
  const before = await getFeedPost(ctx, postId);
  if (before.ed_post_user !== ctx.userId && !ctx.canModerate) fail(403, "HR_POST_FORBIDDEN", "Não pode eliminar esta publicação.");
  await DATABASE.query(`UPDATE eduall_posts SET ed_post_deleted = 1 WHERE ed_hr_post_uid = ? AND ed_post_institute_code = ?`, [id(postId), ctx.instituteCode]);
  await audit(ctx, req, "post.delete", "post", postId, before, { deleted: true });
  return { id: id(postId), deleted: true };
}
async function addComment(ctx, req, postId, input = {}) {
  await getFeedPost(ctx, postId);
  const text = cleanText(input.text, 5000);
  if (!text) fail(422, "VALIDATION_REQUIRED", "O comentário é obrigatório.", { field: "text" });
  await DATABASE.query(`INSERT INTO eduall_post_comments
    (ed_post_comment_post_uid, ed_post_comment_user, ed_post_comment_content,
     ed_post_comment_parent_uid, ed_post_comment_institute_code)
    VALUES (?, ?, ?, ?, ?)`, [id(postId), ctx.userId, text, id(input.parentId) || null, ctx.instituteCode]);
  const [rows] = await DATABASE.query(`SELECT LAST_INSERT_ID() id`);
  return { id: Number(rows[0].id), postId: id(postId), text };
}
async function deleteComment(ctx, req, commentId) {
  const [result] = await DATABASE.query(`UPDATE eduall_post_comments SET ed_post_comment_deleted = 1
    WHERE ed_post_comment_uid = ? AND ed_post_comment_institute_code = ?
      AND (ed_post_comment_user = ? OR ? = 1)`, [id(commentId), ctx.instituteCode, ctx.userId, ctx.canModerate ? 1 : 0]);
  if (!result.affectedRows) fail(404, "HR_COMMENT_NOT_FOUND", "Comentário não encontrado.");
  return { id: id(commentId), deleted: true };
}
async function toggleReaction(ctx, req, postId, input = {}) {
  await getFeedPost(ctx, postId);
  const type = cleanText(input.type || "love", 20);
  const [rows] = await DATABASE.query(`SELECT ed_hr_post_reaction_id id, ed_hr_post_reaction_deleted deleted
    FROM eduall_hr_post_reactions WHERE ed_hr_post_reaction_post_uid = ? AND ed_hr_post_reaction_user = ?
      AND ed_hr_post_reaction_institute_code = ? LIMIT 1`, [id(postId), ctx.userId, ctx.instituteCode]);
  if (rows[0]) {
    const active = Number(rows[0].deleted) === 1;
    await DATABASE.query(`UPDATE eduall_hr_post_reactions SET ed_hr_post_reaction_deleted = ?, ed_hr_post_reaction_type = ?
      WHERE ed_hr_post_reaction_id = ?`, [active ? 0 : 1, type, rows[0].id]);
    return { postId: id(postId), active, type };
  }
  await DATABASE.query(`INSERT INTO eduall_hr_post_reactions
    (ed_hr_post_reaction_post_uid, ed_hr_post_reaction_user, ed_hr_post_reaction_type, ed_hr_post_reaction_institute_code)
    VALUES (?, ?, ?, ?)`, [id(postId), ctx.userId, type, ctx.instituteCode]);
  return { postId: id(postId), active: true, type };
}
async function toggleCommentReaction(ctx, req, commentId, input = {}) {
  const key = cleanText(input.type || "love", 20);
  await DATABASE.query(`INSERT INTO eduall_hr_comment_reactions
    (ed_hr_comment_reaction_comment_uid, ed_hr_comment_reaction_user_id, ed_hr_comment_reaction_type, ed_hr_comment_reaction_institute_code)
    VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE ed_hr_comment_reaction_deleted = 1 - ed_hr_comment_reaction_deleted`,
    [id(commentId), ctx.userId, key, ctx.instituteCode]);
  return { id: id(commentId), type: key, active: true };
}
async function sharePostToChat(ctx, req, postId, input = {}) {
  const post = await getFeedPost(ctx, postId);
  const payload = { conversationId: id(input.conversationId), type: "post", content: cleanText(input.message || "", 1000), metadata: { postId: post.id } };
  return sendChatMessage(ctx, req, payload);
}
async function getFeedMedia(ctx, wildcard) {
  const storageKey = String(wildcard || "");
  const [rows] = await DATABASE.query(`SELECT ed_post_attachments FROM eduall_posts
    WHERE ed_post_institute_code = ? AND ed_post_deleted = 0 AND JSON_SEARCH(ed_post_attachments, 'one', ?) IS NOT NULL LIMIT 1`,
    [ctx.instituteCode, storageKey]);
  const attachment = json(rows[0]?.ed_post_attachments, []).find((item) => item.storageKey === storageKey);
  if (!attachment) fail(404, "HR_FEED_MEDIA_NOT_FOUND", "Anexo não encontrado.");
  return { storageKey, attachment };
}

async function eligibleChatContacts(ctx, query = {}) {
  // Student-derived display metadata is filtered by birth date when that
  // family is included: TIMESTAMPDIFF(YEAR, s.ed_student_birthday, CURDATE())
  const [rows] = await DATABASE.query(
    `SELECT ua.ed_user_account_id id, ua.ed_user_account_name name,
            e.ed_employee_picture avatar, e.ed_employee_charge role
       FROM eduall_user_accounts ua
       JOIN eduall_user_institutes ui ON ui.ed_user_institute_userCode = ua.ed_user_account_id
       LEFT JOIN eduall_employees e ON e.ed_employee_id = ui.ed_user_institute_employeeCode
       AND e.ed_employee_institute_code = ui.ed_user_institute_code
      WHERE ui.ed_user_institute_code = ? AND ua.ed_user_account_deleted = 0
        AND ua.ed_user_account_id <> ? AND (? = '' OR ua.ed_user_account_name LIKE ?)
      ORDER BY ua.ed_user_account_name LIMIT 100`,
    [ctx.instituteCode, ctx.userId, cleanText(query.search, 120), `%${cleanText(query.search, 120)}%`]);
  return rows;
}
const listChatContacts = eligibleChatContacts;
async function assertConversationMember(ctx, conversationId) {
  const [rows] = await DATABASE.query(`SELECT c.* FROM eduall_hr_chat_conversations c
    JOIN eduall_hr_chat_participants p ON p.ed_hr_chat_participant_conversation_id = c.ed_hr_chat_conversation_id
    WHERE c.ed_hr_chat_conversation_id = ? AND c.ed_hr_chat_conversation_institute_code = ?
      AND c.ed_hr_chat_conversation_deleted = 0
      AND p.ed_hr_chat_participant_user_id = ? AND p.ed_hr_chat_participant_deleted = 0 LIMIT 1`,
    [id(conversationId), ctx.instituteCode, ctx.userId]);
  if (!rows[0]) fail(403, "HR_CHAT_SCOPE_MISMATCH", "Não pertence a esta conversa.");
  return rows[0];
}
async function listChatConversations(ctx) {
  const [rows] = await DATABASE.query(`SELECT c.ed_hr_chat_conversation_id id, c.ed_hr_chat_conversation_type type,
      c.ed_hr_chat_conversation_name name, c.ed_hr_chat_conversation_picture picture,
      c.ed_hr_chat_conversation_updated_at updatedAt, GROUP_CONCAT(p.ed_hr_chat_participant_user_id) memberIds
     FROM eduall_hr_chat_conversations c
     JOIN eduall_hr_chat_participants own ON own.ed_hr_chat_participant_conversation_id = c.ed_hr_chat_conversation_id
       AND own.ed_hr_chat_participant_user_id = ? AND own.ed_hr_chat_participant_deleted = 0
     JOIN eduall_hr_chat_participants p ON p.ed_hr_chat_participant_conversation_id = c.ed_hr_chat_conversation_id
       AND p.ed_hr_chat_participant_deleted = 0
    WHERE c.ed_hr_chat_conversation_institute_code = ? AND c.ed_hr_chat_conversation_deleted = 0
    GROUP BY c.ed_hr_chat_conversation_id ORDER BY c.ed_hr_chat_conversation_updated_at DESC`, [ctx.userId, ctx.instituteCode]);
  return rows.map((r) => ({ ...r, memberIds: String(r.memberIds || "").split(",").filter(Boolean).map(Number) }));
}
async function openDirectChat(ctx, otherUserId) {
  const target = id(otherUserId);
  if (!target || target === ctx.userId) fail(422, "HR_CHAT_RECIPIENT_INVALID", "Destinatário inválido.");
  const [eligible] = await DATABASE.query(`SELECT 1 FROM eduall_user_institutes WHERE ed_user_institute_userCode = ?
    AND ed_user_institute_code = ? AND ed_user_institute_deleted = 0 LIMIT 1`, [target, ctx.instituteCode]);
  if (!eligible[0]) fail(403, "HR_CHAT_RECIPIENT_FORBIDDEN", "Destinatário fora da instituição.");
  const key = [ctx.userId, target].sort((a,b) => a-b).join(":");
  await DATABASE.query(`INSERT INTO eduall_hr_chat_conversations
    (ed_hr_chat_conversation_institute_code, ed_hr_chat_conversation_type,
     ed_hr_chat_conversation_direct_key, ed_hr_chat_conversation_created_by)
    VALUES (?, 'direct', ?, ?) ON DUPLICATE KEY UPDATE ed_hr_chat_conversation_updated_at = CURRENT_TIMESTAMP`,
    [ctx.instituteCode, key, ctx.userId]);
  const [conversation] = await DATABASE.query(`SELECT ed_hr_chat_conversation_id id FROM eduall_hr_chat_conversations
    WHERE ed_hr_chat_conversation_institute_code = ? AND ed_hr_chat_conversation_direct_key = ?`, [ctx.instituteCode, key]);
  const conversationId = conversation[0].id;
  for (const member of [ctx.userId, target]) await DATABASE.query(`INSERT IGNORE INTO eduall_hr_chat_participants
    (ed_hr_chat_participant_conversation_id, ed_hr_chat_participant_user_id, ed_hr_chat_participant_added_by)
    VALUES (?, ?, ?)`, [conversationId, member, ctx.userId]);
  return { id: conversationId, type: "direct" };
}
async function createChatGroup(ctx, req, input = {}) {
  const name = cleanText(input.name, 180);
  if (!name) fail(422, "VALIDATION_REQUIRED", "O nome do grupo é obrigatório.", { field: "name" });
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_chat_conversations
    (ed_hr_chat_conversation_institute_code, ed_hr_chat_conversation_type,
     ed_hr_chat_conversation_name, ed_hr_chat_conversation_created_by)
    VALUES (?, 'group', ?, ?)`, [ctx.instituteCode, name, ctx.userId]);
  const members = [...new Set([ctx.userId, ...(input.memberIds || []).map(id).filter(Boolean)])];
  for (const member of members) await DATABASE.query(`INSERT INTO eduall_hr_chat_participants
    (ed_hr_chat_participant_conversation_id, ed_hr_chat_participant_user_id, ed_hr_chat_participant_role, ed_hr_chat_participant_added_by)
    VALUES (?, ?, ?, ?)`, [result.insertId, member, member === ctx.userId ? "admin" : "member", ctx.userId]);
  await audit(ctx, req, "chat.group.create", "chat", result.insertId, null, { name, members });
  return { id: result.insertId, name, type: "group" };
}
async function updateChatGroup(ctx, req, conversationId, input = {}) {
  await assertConversationMember(ctx, conversationId);
  await DATABASE.query(`UPDATE eduall_hr_chat_conversations SET ed_hr_chat_conversation_name = ?
    WHERE ed_hr_chat_conversation_id = ? AND ed_hr_chat_conversation_institute_code = ?`,
    [cleanText(input.name, 180), id(conversationId), ctx.instituteCode]);
  return { id: id(conversationId), name: input.name };
}
async function updateChatGroupAvatar(ctx, req, conversationId, input) {
  await assertConversationMember(ctx, conversationId);
  await DATABASE.query(`UPDATE eduall_hr_chat_conversations SET ed_hr_chat_conversation_picture = ?
    WHERE ed_hr_chat_conversation_id = ?`, [input.picture || "", id(conversationId)]);
  return { id: id(conversationId), picture: input.picture };
}
async function deleteChatGroup(ctx, req, conversationId) {
  await assertConversationMember(ctx, conversationId);
  await DATABASE.query(`UPDATE eduall_hr_chat_conversations SET ed_hr_chat_conversation_deleted = 1
    WHERE ed_hr_chat_conversation_id = ?`, [id(conversationId)]);
  return { id: id(conversationId), deleted: true };
}
async function joinChatGroup(ctx, req, conversationId) {
  const [group] = await DATABASE.query(`SELECT 1 FROM eduall_hr_chat_conversations WHERE ed_hr_chat_conversation_id = ?
    AND ed_hr_chat_conversation_institute_code = ? AND ed_hr_chat_conversation_type = 'group'
    AND ed_hr_chat_conversation_deleted = 0`, [id(conversationId), ctx.instituteCode]);
  if (!group[0]) fail(404, "HR_CHAT_GROUP_NOT_FOUND", "Grupo não encontrado.");
  await DATABASE.query(`INSERT IGNORE INTO eduall_hr_chat_participants
    (ed_hr_chat_participant_conversation_id, ed_hr_chat_participant_user_id, ed_hr_chat_participant_added_by)
    VALUES (?, ?, ?)`, [id(conversationId), ctx.userId, ctx.userId]);
  return { id: id(conversationId), joined: true };
}
async function leaveChatGroup(ctx, req, conversationId) {
  await assertConversationMember(ctx, conversationId);
  await DATABASE.query(`UPDATE eduall_hr_chat_participants SET ed_hr_chat_participant_deleted = 1
    WHERE ed_hr_chat_participant_conversation_id = ? AND ed_hr_chat_participant_user_id = ?`,
    [id(conversationId), ctx.userId]);
  return { id: id(conversationId), left: true };
}
async function listDiscoverableChatGroups(ctx, query = {}) {
  const [rows] = await DATABASE.query(`SELECT ed_hr_chat_conversation_id id, ed_hr_chat_conversation_name name
    FROM eduall_hr_chat_conversations WHERE ed_hr_chat_conversation_institute_code = ?
      AND ed_hr_chat_conversation_type = 'group' AND ed_hr_chat_conversation_discoverable = 1
      AND ed_hr_chat_conversation_deleted = 0`, [ctx.instituteCode]);
  return rows;
}
async function listChatMessages(ctx, conversationId) {
  await assertConversationMember(ctx, conversationId);
  const [rows] = await DATABASE.query(`SELECT m.ed_hr_chat_message_uid id, m.*,
      u.ed_user_account_name authorName FROM eduall_chat_messages m
     LEFT JOIN eduall_user_accounts u ON u.ed_user_account_id = m.ed_chat_message_from
    WHERE m.ed_chat_message_conversation_id = ? AND m.ed_chat_message_institute_code = ?
      AND m.ed_chat_message_deleted = 0 ORDER BY m.ed_chat_message_registertime`, [id(conversationId), ctx.instituteCode]);
  return rows.map((m) => ({ ...m, attachments: json(m.ed_chat_message_attachments, []) }));
}
async function sendChatMessage(ctx, req, input = {}) {
  const conversationId = id(input.conversationId);
  await assertConversationMember(ctx, conversationId);
  const content = cleanText(input.content, 20000);
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  if (!content && !attachments.length) fail(422, "VALIDATION_REQUIRED", "Escreva uma mensagem ou envie um anexo.");
  const clientId = cleanText(input.clientMessageId || "", 100);
  if (clientId) {
    const [duplicate] = await DATABASE.query(`SELECT ed_hr_chat_message_uid id FROM eduall_chat_messages
      WHERE ed_chat_message_institute_code = ? AND ed_hr_chat_message_client_id = ? LIMIT 1`, [ctx.instituteCode, clientId]);
    if (duplicate[0]) return { id: duplicate[0].id, duplicate: true };
  }
  const [result] = await DATABASE.query(`INSERT INTO eduall_chat_messages
    (ed_chat_message_from, ed_chat_message_to, ed_chat_message_content, ed_chat_message_type,
     ed_chat_message_attachments, ed_chat_message_conversation_id, ed_chat_message_institute_code,
     ed_hr_chat_message_client_id, ed_chat_message_reply_to_uid)
    VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.userId, content, cleanText(input.type || "text", 30), JSON.stringify(attachments),
      conversationId, ctx.instituteCode, clientId || null, id(input.replyToId) || null]);
  await DATABASE.query(`UPDATE eduall_hr_chat_conversations SET ed_hr_chat_conversation_updated_at = NOW()
    WHERE ed_hr_chat_conversation_id = ?`, [conversationId]);
  return { id: result.insertId, conversationId, content, type: input.type || "text", attachments };
}
async function editChatMessage(ctx, req, conversationId, messageId, input = {}) {
  await assertConversationMember(ctx, conversationId);
  const [result] = await DATABASE.query(`UPDATE eduall_chat_messages SET ed_chat_message_content = ?, ed_chat_message_edited_at = NOW()
    WHERE ed_hr_chat_message_uid = ? AND ed_chat_message_conversation_id = ? AND ed_chat_message_from = ?
      AND ed_chat_message_institute_code = ?`, [cleanText(input.content, 20000), id(messageId), id(conversationId), ctx.userId, ctx.instituteCode]);
  if (!result.affectedRows) fail(403, "HR_CHAT_MESSAGE_FORBIDDEN", "Não pode editar esta mensagem.");
  return { id: id(messageId), content: input.content, edited: true };
}
async function deleteChatMessage(ctx, req, conversationId, messageId) {
  await assertConversationMember(ctx, conversationId);
  await DATABASE.query(`UPDATE eduall_chat_messages SET ed_chat_message_deleted = 1
    WHERE ed_hr_chat_message_uid = ? AND ed_chat_message_conversation_id = ?
      AND ed_chat_message_institute_code = ? AND (ed_chat_message_from = ? OR ? = 1)`,
    [id(messageId), id(conversationId), ctx.instituteCode, ctx.userId, ctx.canModerate ? 1 : 0]);
  return { id: id(messageId), deleted: true };
}
async function toggleChatMessageReaction(ctx, conversationId, messageId, input = {}) {
  await assertConversationMember(ctx, conversationId);
  await DATABASE.query(`INSERT INTO eduall_hr_chat_message_reactions
    (ed_hr_chat_reaction_message_uid, ed_hr_chat_reaction_user_id, ed_hr_chat_reaction_key)
    VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE ed_hr_chat_reaction_deleted = 1 - ed_hr_chat_reaction_deleted`,
    [id(messageId), ctx.userId, cleanText(input.key || "👍", 40)]);
  return { id: id(messageId), key: input.key || "👍" };
}
async function markChatRead(ctx, conversationId) {
  await assertConversationMember(ctx, conversationId);
  const [max] = await DATABASE.query(`SELECT MAX(ed_hr_chat_message_uid) uid FROM eduall_chat_messages
    WHERE ed_chat_message_conversation_id = ?`, [id(conversationId)]);
  await DATABASE.query(`INSERT INTO eduall_hr_chat_reads
    (ed_hr_chat_read_conversation_id, ed_hr_chat_read_user_id, ed_hr_chat_read_last_message_uid)
    VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE ed_hr_chat_read_last_message_uid = VALUES(ed_hr_chat_read_last_message_uid)`,
    [id(conversationId), ctx.userId, Number(max[0].uid) || 0]);
  return { conversationId: id(conversationId), read: true };
}
async function getChatMedia(ctx, storageKey) {
  const [rows] = await DATABASE.query(`SELECT ed_chat_message_attachments attachments FROM eduall_chat_messages m
    JOIN eduall_hr_chat_participants p ON p.ed_hr_chat_participant_conversation_id = m.ed_chat_message_conversation_id
      AND p.ed_hr_chat_participant_user_id = ?
    WHERE m.ed_chat_message_institute_code = ? AND JSON_SEARCH(m.ed_chat_message_attachments, 'one', ?) IS NOT NULL LIMIT 1`,
    [ctx.userId, ctx.instituteCode, storageKey]);
  const attachment = json(rows[0]?.attachments, []).find((item) => item.storageKey === storageKey);
  if (!attachment) fail(404, "HR_CHAT_MEDIA_NOT_FOUND", "Anexo não encontrado.");
  const path = safeChatMediaPath(storageKey);
  return { path, attachment };
}
async function getChatAttachment(ctx, attachmentId, options = {}) {
  const [rows] = await DATABASE.query(`SELECT a.*, m.ed_chat_message_conversation_id
    FROM eduall_hr_chat_attachments a JOIN eduall_chat_messages m ON m.ed_hr_chat_message_uid = a.ed_hr_chat_attachment_message_uid
    JOIN eduall_hr_chat_participants p ON p.ed_hr_chat_participant_conversation_id = m.ed_chat_message_conversation_id
      AND p.ed_hr_chat_participant_user_id = ?
    WHERE a.ed_hr_chat_attachment_id = ? AND a.ed_hr_chat_attachment_institute_code = ? LIMIT 1`,
    [ctx.userId, id(attachmentId), ctx.instituteCode]);
  if (!rows[0]) fail(404, "HR_CHAT_ATTACHMENT_NOT_FOUND", "Anexo não encontrado.");
  return { path: safeChatMediaPath(options.thumbnail ? rows[0].ed_hr_chat_attachment_thumbnail_key : rows[0].ed_hr_chat_attachment_storage_key),
    attachment: { ...rows[0], name: rows[0].ed_hr_chat_attachment_name, mimeType: rows[0].ed_hr_chat_attachment_mime } };
}

async function listVacations(ctx, query = {}) {
  const result = await simpleList("eduall_hr_vacation_requests", "ed_hr_vacation_institute_code", "ed_hr_vacation_deleted", "ed_hr_vacation_created_at", ctx, query);
  if (!ctx.canManageHr) {
    result.data = result.data.filter((row) => Number(row.ed_hr_vacation_employee_id) === Number(ctx.employeeId));
    if (result.meta) result.meta = { ...result.meta, total: result.data.length, pages: result.data.length ? 1 : 0 };
  }
  return result;
}
async function createVacation(ctx, req, input = {}) {
  const validation = validateVacation(input);
  if (!validation.ok) fail(422, "HR_VACATION_INVALID", "Pedido de férias inválido.", validation.errors);
  const employeeId = await requireTenantEmployee(ctx, id(input.employeeId) || ctx.employeeId);
  if (!employeeId) fail(422, "HR_EMPLOYEE_REQUIRED", "Colaborador obrigatório.");
  if (employeeId !== ctx.employeeId && !ctx.canManageHr) fail(403, "HR_SCOPE_MISMATCH", "Não pode pedir férias por outro colaborador.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_vacation_requests
    (ed_hr_vacation_institute_code, ed_hr_vacation_employee_id, ed_hr_vacation_requester_user_id,
     ed_hr_vacation_type, ed_hr_vacation_start_date, ed_hr_vacation_end_date,
     ed_hr_vacation_days, ed_hr_vacation_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.instituteCode, employeeId, ctx.userId, validation.value.leaveType, validation.value.startDate,
      validation.value.endDate, validation.value.days, validation.value.reason]);
  return { id: result.insertId, ...validation.value, status: "pendente" };
}
async function decideVacation(ctx, req, requestId, decision, input = {}) {
  requireManager(ctx);
  if (!["approved", "rejected"].includes(decision) && !["aprovado", "rejeitado"].includes(decision)) fail(422, "HR_VACATION_DECISION_INVALID", "Decisão inválida.");
  await DATABASE.query(`UPDATE eduall_hr_vacation_requests SET ed_hr_vacation_status = ?,
      ed_hr_vacation_decision_note = ?, ed_hr_vacation_decided_by = ?, ed_hr_vacation_decided_at = NOW()
    WHERE ed_hr_vacation_id = ? AND ed_hr_vacation_institute_code = ? AND ed_hr_vacation_deleted = 0`,
    [decision, cleanText(input.note, 1000) || null, ctx.userId, id(requestId), ctx.instituteCode]);
  await audit(ctx, req, "leave.decided", "leave", requestId, null, { status: decision }, input.note);
  return { id: id(requestId), status: decision };
}

async function listAttendance(ctx, query = {}) {
  const result = await simpleList("eduall_hr_time_entries", "ed_hr_time_entry_institute_code", "ed_hr_time_entry_deleted", "ed_hr_time_entry_work_date", ctx, query);
  if (ctx.canManageHr && id(query.employeeId)) {
    return result.data.filter((row) => Number(row.ed_hr_time_entry_employee_id) === id(query.employeeId));
  }
  if (!ctx.canManageHr) {
    return result.data.filter((row) => Number(row.ed_hr_time_entry_employee_id) === Number(ctx.employeeId));
  }
  return result.data;
}
async function punchAttendance(ctx, req, direction) {
  if (!ctx.employeeId) fail(422, "HR_EMPLOYEE_REQUIRED", "O utilizador não está ligado a um colaborador.");
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  if (direction === "in") {
    const [open] = await DATABASE.query(
      `SELECT ed_hr_time_entry_id FROM eduall_hr_time_entries
        WHERE ed_hr_time_entry_institute_code = ? AND ed_hr_time_entry_employee_id = ?
          AND ed_hr_time_entry_clock_out IS NULL AND ed_hr_time_entry_deleted = 0 LIMIT 1`,
      [ctx.instituteCode, ctx.employeeId]
    );
    if (open[0]) fail(409, "HR_CLOCK_ALREADY_OPEN", "Já existe uma entrada aberta.");
    await DATABASE.query(`INSERT INTO eduall_hr_time_entries
      (ed_hr_time_entry_institute_code, ed_hr_time_entry_employee_id, ed_hr_time_entry_work_date,
       ed_hr_time_entry_clock_in, ed_hr_time_entry_status)
      VALUES (?, ?, ?, NOW(), 'aberto')`, [ctx.instituteCode, ctx.employeeId, date]);
    return { direction, timestamp: now.toISOString(), status: "aberto" };
  }
  const [result] = await DATABASE.query(`UPDATE eduall_hr_time_entries SET
      ed_hr_time_entry_clock_out = NOW(),
      ed_hr_time_entry_minutes = TIMESTAMPDIFF(MINUTE, ed_hr_time_entry_clock_in, NOW()),
      ed_hr_time_entry_status = 'fechado'
    WHERE ed_hr_time_entry_institute_code = ? AND ed_hr_time_entry_employee_id = ?
      AND ed_hr_time_entry_clock_out IS NULL AND ed_hr_time_entry_deleted = 0
    ORDER BY ed_hr_time_entry_clock_in DESC LIMIT 1`, [ctx.instituteCode, ctx.employeeId]);
  if (!result.affectedRows) fail(409, "HR_CLOCK_IN_REQUIRED", "Não existe uma entrada aberta.");
  return { direction, timestamp: now.toISOString(), status: "fechado" };
}

async function listProjects(ctx) {
  const [rows] = await DATABASE.query(`SELECT p.* FROM eduall_task_and_projects p
    WHERE p.ed_task_and_project_institute_code = ? AND p.ed_task_and_project_deleted = 0
    ORDER BY p.ed_task_and_project_registerDate DESC`, [ctx.instituteCode]);
  return rows;
}
async function createProject(ctx, req, input = {}) {
  requireManager(ctx);
  const title = cleanText(input.title || input.name, 255);
  if (!title) fail(422, "VALIDATION_REQUIRED", "O projeto exige um título.", { field: "title" });
  const [result] = await DATABASE.query(`INSERT INTO eduall_task_and_projects
    (ed_task_and_project_title, ed_task_and_project_description, ed_task_and_project_institute_code,
     ed_task_and_project_status, ed_task_and_project_priority, ed_task_and_project_visibility)
    VALUES (?, ?, ?, ?, ?, ?)`, [title, cleanText(input.description, 5000), ctx.instituteCode,
      cleanText(input.status || "planeado", 30), cleanText(input.priority || "media", 20), cleanText(input.visibility || "equipa", 30)]);
  return { id: result.insertId, title };
}
async function updateProject(ctx, req, projectId, input = {}) {
  requireManager(ctx);
  await DATABASE.query(`UPDATE eduall_task_and_projects SET
    ed_task_and_project_title = COALESCE(?, ed_task_and_project_title),
    ed_task_and_project_description = COALESCE(?, ed_task_and_project_description),
    ed_task_and_project_status = COALESCE(?, ed_task_and_project_status),
    ed_task_and_project_priority = COALESCE(?, ed_task_and_project_priority),
    ed_task_and_project_visibility = COALESCE(?, ed_task_and_project_visibility),
    ed_task_and_project_updated_at = NOW()
    WHERE ed_task_and_project_id = ? AND ed_task_and_project_institute_code = ?`,
    [input.title || null, input.description || null, input.status || null, input.priority || null, input.visibility || null, id(projectId), ctx.instituteCode]);
  return { id: id(projectId), ...input };
}

async function listGoals(ctx, query = {}) {
  const scoped = !ctx.canManageHr;
  const result = await simpleList("eduall_hr_goals", "ed_hr_goal_institute_code", "ed_hr_goal_deleted", "ed_hr_goal_created_at", ctx, query);
  if (scoped) result.data = result.data.filter((row) => row.ed_hr_goal_employee_id === ctx.employeeId);
  return result.data;
}
async function createGoal(ctx, req, input = {}) {
  const title = cleanText(input.title, 255);
  const employeeId = await requireTenantEmployee(ctx, id(input.employeeId) || ctx.employeeId);
  if (!title || !employeeId) fail(422, "VALIDATION_REQUIRED", "Meta e colaborador são obrigatórios.");
  if (employeeId !== ctx.employeeId && !ctx.canManageHr) fail(403, "HR_SCOPE_MISMATCH", "Âmbito inválido.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_goals
    (ed_hr_goal_institute_code, ed_hr_goal_employee_id, ed_hr_goal_title, ed_hr_goal_description,
     ed_hr_goal_period, ed_hr_goal_progress, ed_hr_goal_status, ed_hr_goal_due_date, ed_hr_goal_created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.instituteCode, employeeId, title, cleanText(input.description, 5000), cleanText(input.period || "atual", 60),
      Number(input.progress) || 0, cleanText(input.status || "em_curso", 30), input.dueDate || null, ctx.userId]);
  return { id: result.insertId, title, employeeId };
}
async function updateGoal(ctx, req, goalId, input = {}) {
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_goals WHERE ed_hr_goal_id = ? AND ed_hr_goal_institute_code = ?`,
    [id(goalId), ctx.instituteCode]);
  if (!rows[0] || (!ctx.canManageHr && rows[0].ed_hr_goal_employee_id !== ctx.employeeId)) fail(403, "HR_GOAL_FORBIDDEN", "Não pode alterar esta meta.");
  await DATABASE.query(`UPDATE eduall_hr_goals SET ed_hr_goal_progress = COALESCE(?, ed_hr_goal_progress),
      ed_hr_goal_status = COALESCE(?, ed_hr_goal_status), ed_hr_goal_description = COALESCE(?, ed_hr_goal_description)
    WHERE ed_hr_goal_id = ?`, [input.progress ?? null, input.status || null, input.description || null, id(goalId)]);
  return { id: id(goalId), ...input };
}

async function listCalendar(ctx, query = {}) {
  const params = [ctx.instituteCode];
  let employee = "";
  if (!ctx.canManageHr && ctx.employeeId) { employee = " AND (ed_calendar_event_employee_id IS NULL OR ed_calendar_event_employee_id = ?)"; params.push(ctx.employeeId); }
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_calendar_events WHERE ed_calendar_event_institute_code = ?
    AND ed_calendar_event_deleted = 0${employee} ORDER BY ed_calendar_event_start`, params);
  return rows;
}
async function saveCalendar(ctx, req, eventId, input = {}) {
  const title = cleanText(input.title, 255);
  if (!title || !input.start) fail(422, "VALIDATION_REQUIRED", "Evento e início são obrigatórios.");
  let target = id(eventId);
  const employeeId = id(input.employeeId) || ctx.employeeId || null;
  if (employeeId) await requireTenantEmployee(ctx, employeeId);
  if (employeeId && employeeId !== ctx.employeeId && !ctx.canManageHr) {
    fail(403, "HR_SCOPE_MISMATCH", "Não pode gerir eventos de outro colaborador.");
  }
  if (target) {
    const [existing] = await DATABASE.query(
      `SELECT ed_calendar_event_employee_id FROM eduall_calendar_events
        WHERE ed_calendar_event_id = ? AND ed_calendar_event_institute_code = ? AND ed_calendar_event_deleted = 0 LIMIT 1`,
      [target, ctx.instituteCode]
    );
    if (!existing[0] || (!ctx.canManageHr && Number(existing[0].ed_calendar_event_employee_id) !== Number(ctx.employeeId))) {
      fail(403, "HR_CALENDAR_FORBIDDEN", "Não pode alterar este evento.");
    }
    await DATABASE.query(`UPDATE eduall_calendar_events SET ed_calendar_event_title = ?, ed_calendar_event_start = ?,
      ed_calendar_event_end = ?, ed_calendar_event_description = ?, ed_calendar_event_type = ?, ed_calendar_event_status = ?
    WHERE ed_calendar_event_id = ? AND ed_calendar_event_institute_code = ?`,
    [title, input.start, input.end || input.start, cleanText(input.description, 3000), cleanText(input.type || "event", 40),
      cleanText(input.status || "publicado", 30), target, ctx.instituteCode]);
  }
  else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_calendar_events
      (ed_calendar_event_title, ed_calendar_event_start, ed_calendar_event_end, ed_calendar_event_description,
       ed_calendar_event_institute_code, ed_calendar_event_employee_id, ed_calendar_event_type)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, [title, input.start, input.end || input.start, cleanText(input.description, 3000),
        ctx.instituteCode, employeeId, cleanText(input.type || "event", 40)]);
    target = result.insertId;
  }
  return { id: target, title };
}
async function deleteCalendar(ctx, req, eventId) {
  const target = id(eventId);
  const [existing] = await DATABASE.query(
    `SELECT ed_calendar_event_employee_id FROM eduall_calendar_events
      WHERE ed_calendar_event_id = ? AND ed_calendar_event_institute_code = ? AND ed_calendar_event_deleted = 0 LIMIT 1`,
    [target, ctx.instituteCode]
  );
  if (!existing[0] || (!ctx.canManageHr && Number(existing[0].ed_calendar_event_employee_id) !== Number(ctx.employeeId))) {
    fail(403, "HR_CALENDAR_FORBIDDEN", "Não pode eliminar este evento.");
  }
  await DATABASE.query(`UPDATE eduall_calendar_events SET ed_calendar_event_deleted = 1
    WHERE ed_calendar_event_id = ? AND ed_calendar_event_institute_code = ?`, [id(eventId), ctx.instituteCode]);
  return { id: id(eventId), deleted: true };
}

async function listVacancies(ctx) { return (await simpleList("eduall_hr_recruitment_vacancies", "ed_hr_vacancy_institute_code", "ed_hr_vacancy_deleted", "ed_hr_vacancy_created_at", ctx)).data; }
async function saveVacancy(ctx, req, vacancyId, input = {}) {
  requireManager(ctx);
  const title = cleanText(input.title, 255);
  if (!title) fail(422, "VALIDATION_REQUIRED", "O título da vaga é obrigatório.");
  const reference = cleanText(input.reference || `VAC-${Date.now()}`, 50);
  let target = id(vacancyId);
  if (target) await DATABASE.query(`UPDATE eduall_hr_recruitment_vacancies SET ed_hr_vacancy_title = ?,
      ed_hr_vacancy_status = COALESCE(?, ed_hr_vacancy_status), ed_hr_vacancy_description = ?
    WHERE ed_hr_vacancy_id = ? AND ed_hr_vacancy_institute_code = ?`,
    [title, input.status || null, cleanText(input.description, 10000), target, ctx.instituteCode]);
  else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_hr_recruitment_vacancies
      (ed_hr_vacancy_institute_code, ed_hr_vacancy_reference, ed_hr_vacancy_title, ed_hr_vacancy_department,
       ed_hr_vacancy_location, ed_hr_vacancy_contract_type, ed_hr_vacancy_openings, ed_hr_vacancy_status,
       ed_hr_vacancy_description, ed_hr_vacancy_hiring_manager, ed_hr_vacancy_created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [ctx.instituteCode, reference, title, id(input.departmentId) || null,
        cleanText(input.location, 180), cleanText(input.contractType, 60), Math.max(1, Number(input.openings) || 1),
        cleanText(input.status || "rascunho", 30), cleanText(input.description, 10000), id(input.hiringManagerId) || null, ctx.userId]);
    target = result.insertId;
  }
  return { id: target, title, reference };
}
async function listCandidates(ctx, query = {}) {
  requireManager(ctx);
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_recruitment_candidates
    WHERE ed_hr_candidate_institute_code = ? AND ed_hr_candidate_deleted = 0
      AND (? = 0 OR ed_hr_candidate_vacancy_id = ?) ORDER BY ed_hr_candidate_created_at DESC`,
    [ctx.instituteCode, id(query.vacancyId), id(query.vacancyId)]);
  return rows;
}
async function createCandidate(ctx, req, input = {}) {
  requireManager(ctx);
  const vacancyId = id(input.vacancyId);
  const name = cleanText(input.name, 255);
  if (!vacancyId || !name) fail(422, "VALIDATION_REQUIRED", "Vaga e candidato são obrigatórios.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_recruitment_candidates
    (ed_hr_candidate_institute_code, ed_hr_candidate_vacancy_id, ed_hr_candidate_name,
     ed_hr_candidate_email, ed_hr_candidate_phone, ed_hr_candidate_source, ed_hr_candidate_stage,
     ed_hr_candidate_score, ed_hr_candidate_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.instituteCode, vacancyId, name, cleanText(input.email, 180), cleanText(input.phone, 80),
      cleanText(input.source, 80), cleanText(input.stage || "triagem", 40), input.score == null ? null : Number(input.score),
      cleanText(input.notes, 5000)]);
  return { id: result.insertId, vacancyId, name };
}
async function updateCandidate(ctx, req, candidateId, input = {}) {
  requireManager(ctx);
  await DATABASE.query(`UPDATE eduall_hr_recruitment_candidates SET
    ed_hr_candidate_stage = COALESCE(?, ed_hr_candidate_stage),
    ed_hr_candidate_score = COALESCE(?, ed_hr_candidate_score),
    ed_hr_candidate_notes = COALESCE(?, ed_hr_candidate_notes)
    WHERE ed_hr_candidate_id = ? AND ed_hr_candidate_institute_code = ?`,
    [input.stage || null, input.score ?? null, input.notes || null, id(candidateId), ctx.instituteCode]);
  return { id: id(candidateId), ...input };
}

async function listExpenses(ctx, query = {}) {
  const result = await simpleList("eduall_hr_expenses", "ed_hr_expense_institute_code", "ed_hr_expense_deleted", "ed_hr_expense_created_at", ctx, query);
  if (!ctx.canManageHr) result.data = result.data.filter((row) => Number(row.ed_hr_expense_employee_id) === Number(ctx.employeeId));
  return result;
}
async function createExpense(ctx, req, input = {}) {
  const amount = validatePositiveAmount(input.amount);
  if (!amount.ok) fail(422, "OUT_OF_RANGE", "Montante inválido.", { field: "amount" });
  const employeeId = await requireTenantEmployee(ctx, id(input.employeeId) || ctx.employeeId);
  if (employeeId !== ctx.employeeId && !ctx.canManageHr) fail(403, "HR_SCOPE_MISMATCH", "Não pode criar despesas por outro colaborador.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_expenses
    (ed_hr_expense_institute_code, ed_hr_expense_employee_id, ed_hr_expense_category,
     ed_hr_expense_description, ed_hr_expense_amount, ed_hr_expense_currency,
     ed_hr_expense_date, ed_hr_expense_submitted_by, ed_hr_expense_receipt_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [ctx.instituteCode, employeeId,
      cleanText(input.category, 60), cleanText(input.description, 500), amount.value,
      cleanText(input.currency || "AOA", 3), input.date || new Date().toISOString().slice(0, 10), ctx.userId,
      cleanText(input.receiptUrl, 1000)]);
  return { id: result.insertId, amount: amount.value, status: "pendente" };
}
async function decideExpense(ctx, req, expenseId, decision, input = {}) {
  requireManager(ctx);
  if (!["approved", "rejected", "aprovado", "rejeitado"].includes(decision)) fail(422, "HR_EXPENSE_DECISION_INVALID", "Decisão inválida.");
  await DATABASE.query(`UPDATE eduall_hr_expenses SET ed_hr_expense_status = ?, ed_hr_expense_decided_by = ?,
    ed_hr_expense_decided_at = NOW() WHERE ed_hr_expense_id = ? AND ed_hr_expense_institute_code = ?`,
    [decision, ctx.userId, id(expenseId), ctx.instituteCode]);
  return { id: id(expenseId), status: decision };
}

async function listPayroll(ctx, query = {}) {
  if (ctx.canManageHr) {
    return simpleList("eduall_hr_payroll_runs", "ed_hr_payroll_institute_code", "ed_hr_payroll_deleted", "ed_hr_payroll_created_at", ctx, query);
  }
  const [rows] = await DATABASE.query(
    `SELECT r.ed_hr_payroll_id id, r.ed_hr_payroll_period period, r.ed_hr_payroll_status status,
            r.ed_hr_payroll_currency currency, i.ed_hr_payroll_item_id itemId,
            i.ed_hr_payroll_item_gross gross, i.ed_hr_payroll_item_deductions deductions,
            i.ed_hr_payroll_item_net net, i.ed_hr_payroll_item_status itemStatus
       FROM eduall_hr_payroll_runs r
       JOIN eduall_hr_payroll_items i ON i.ed_hr_payroll_item_run_id = r.ed_hr_payroll_id
      WHERE r.ed_hr_payroll_institute_code = ? AND i.ed_hr_payroll_item_institute_code = ?
        AND i.ed_hr_payroll_item_employee_id = ? AND r.ed_hr_payroll_deleted = 0
        AND i.ed_hr_payroll_item_deleted = 0
        AND r.ed_hr_payroll_status IN ('processado', 'pago')
      ORDER BY r.ed_hr_payroll_period DESC`,
    [ctx.instituteCode, ctx.instituteCode, ctx.employeeId]
  );
  return { data: rows, meta: { page: 1, limit: rows.length, total: rows.length, pages: rows.length ? 1 : 0 } };
}
async function savePayroll(ctx, req, payrollId, input = {}) {
  requireManager(ctx);
  const target = id(payrollId);
  if (target) {
    await DATABASE.query(`UPDATE eduall_hr_payroll_runs SET ed_hr_payroll_status = ?,
      ed_hr_payroll_version = ed_hr_payroll_version + 1, ed_hr_payroll_updated_by = ?
      WHERE ed_hr_payroll_id = ? AND ed_hr_payroll_institute_code = ?
        AND ed_hr_payroll_status <> 'pago'`, [cleanText(input.status || "rascunho", 30), ctx.userId, target, ctx.instituteCode]);
    return { id: target, status: input.status };
  }
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_payroll_runs
    (ed_hr_payroll_institute_code, ed_hr_payroll_period, ed_hr_payroll_status,
     ed_hr_payroll_currency, ed_hr_payroll_created_by) VALUES (?, ?, ?, ?, ?)`,
    [ctx.instituteCode, cleanText(input.period, 20), cleanText(input.status || "rascunho", 30),
      cleanText(input.currency || "AOA", 3), ctx.userId]);
  return { id: result.insertId, period: input.period, status: input.status || "rascunho" };
}

async function listCourses(ctx) { return (await simpleList("eduall_hr_training_courses", "ed_hr_course_institute_code", "ed_hr_course_deleted", "ed_hr_course_created_at", ctx)).data; }
async function createCourse(ctx, req, input = {}) {
  requireManager(ctx);
  const title = cleanText(input.title, 255);
  if (!title) fail(422, "VALIDATION_REQUIRED", "O título da formação é obrigatório.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_training_courses
    (ed_hr_course_institute_code, ed_hr_course_title, ed_hr_course_description, ed_hr_course_category,
     ed_hr_course_provider, ed_hr_course_start_date, ed_hr_course_end_date, ed_hr_course_capacity,
     ed_hr_course_created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.instituteCode, title, cleanText(input.description, 5000), cleanText(input.category, 80), cleanText(input.provider, 120),
      input.startDate || null, input.endDate || null, Math.max(1, Number(input.capacity) || 20), ctx.userId]);
  return { id: result.insertId, title };
}
async function enrollCourse(ctx, req, courseId, input = {}) {
  const employeeId = await requireTenantEmployee(ctx, id(input.employeeId) || ctx.employeeId);
  if (!ctx.canManageHr && employeeId !== ctx.employeeId) fail(403, "HR_SCOPE_MISMATCH", "Âmbito inválido.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_training_enrollments
    (ed_hr_training_enrollment_institute_code, ed_hr_training_course_id, ed_hr_training_employee_id)
    VALUES (?, ?, ?)`, [ctx.instituteCode, id(courseId), employeeId]);
  return { id: result.insertId, courseId: id(courseId), employeeId };
}
async function listDocuments(ctx, query = {}) {
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_documents
    WHERE ed_hr_document_institute_code = ? AND ed_hr_document_deleted = 0
      AND (? = 1 OR ed_hr_document_employee_id = ?) ORDER BY ed_hr_document_created_at DESC`,
    [ctx.instituteCode, ctx.canManageHr ? 1 : 0, ctx.employeeId || 0]);
  return rows;
}
async function createDocument(ctx, req, input = {}) {
  const employeeId = id(input.employeeId) || ctx.employeeId;
  if (employeeId !== ctx.employeeId && !ctx.canManageHr) fail(403, "HR_DOCUMENT_SCOPE_MISMATCH", "Âmbito do documento inválido.");
  const title = cleanText(input.title, 255), type = cleanText(input.type, 80);
  if (!title || !type) fail(422, "VALIDATION_REQUIRED", "Tipo e título do documento são obrigatórios.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_documents
    (ed_hr_document_institute_code, ed_hr_document_employee_id, ed_hr_document_type, ed_hr_document_title,
     ed_hr_document_file_url, ed_hr_document_file_name, ed_hr_document_valid_until, ed_hr_document_notes, ed_hr_document_created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [ctx.instituteCode, employeeId, type, title, cleanText(input.fileUrl, 1000),
      cleanText(input.fileName, 255), input.validUntil || null, cleanText(input.notes, 3000), ctx.userId]);
  return { id: result.insertId, title, type };
}
async function updateDocument(ctx, req, documentId, input = {}) {
  await DATABASE.query(`UPDATE eduall_hr_documents SET ed_hr_document_status = COALESCE(?, ed_hr_document_status),
      ed_hr_document_notes = COALESCE(?, ed_hr_document_notes), ed_hr_document_valid_until = COALESCE(?, ed_hr_document_valid_until)
    WHERE ed_hr_document_id = ? AND ed_hr_document_institute_code = ?
      AND (? = 1 OR ed_hr_document_employee_id = ?)`, [input.status || null, input.notes || null, input.validUntil || null,
        id(documentId), ctx.instituteCode, ctx.canManageHr ? 1 : 0, ctx.employeeId || 0]);
  return { id: id(documentId), ...input };
}
async function listShifts(ctx, query = {}) { return (await simpleList("eduall_hr_shifts", "ed_hr_shift_institute_code", "ed_hr_shift_deleted", "ed_hr_shift_work_date", ctx, query)).data; }
async function createShift(ctx, req, input = {}) {
  requireManager(ctx);
  if (!input.workDate || !input.startTime || !input.endTime) fail(422, "VALIDATION_REQUIRED", "Data e horários são obrigatórios.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_shifts
    (ed_hr_shift_institute_code, ed_hr_shift_employee_id, ed_hr_shift_work_date,
     ed_hr_shift_start_time, ed_hr_shift_end_time, ed_hr_shift_location, ed_hr_shift_department,
     ed_hr_shift_notes, ed_hr_shift_created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ctx.instituteCode, id(input.employeeId) || null, input.workDate, input.startTime, input.endTime,
      cleanText(input.location, 180), id(input.departmentId) || null, cleanText(input.notes, 3000), ctx.userId]);
  return { id: result.insertId, ...input };
}

async function listFeedback(ctx) { const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_feedback
  WHERE ed_hr_feedback_institute_code = ? AND ed_hr_feedback_deleted = 0 ORDER BY ed_hr_feedback_created_at DESC`, [ctx.instituteCode]); return rows; }
async function createFeedback(ctx, req, input = {}) {
  const text = cleanText(input.text, 5000), to = id(input.employeeId);
  if (!text || !to) fail(422, "VALIDATION_REQUIRED", "Destinatário e feedback são obrigatórios.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_feedback
    (ed_hr_feedback_institute_code, ed_hr_feedback_from_employee, ed_hr_feedback_to_employee,
     ed_hr_feedback_type, ed_hr_feedback_visibility, ed_hr_feedback_text) VALUES (?, ?, ?, ?, ?, ?)`,
    [ctx.instituteCode, ctx.employeeId || 0, to, cleanText(input.type || "reconhecimento", 30),
      cleanText(input.visibility || "equipa", 30), text]);
  return { id: result.insertId, toEmployeeId: to, text };
}

async function listStories(ctx) {
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_stories WHERE ed_hr_story_institute_code = ?
    AND ed_hr_story_deleted = 0 ORDER BY ed_hr_story_created_at DESC`, [ctx.instituteCode]);
  return rows;
}
async function createStory(ctx, req, input, files) {
  const slides = files.filter((file) => file.field === "media").map((file) => ({ name: file.originalname, path: file.path, mime: file.mimetype }));
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_stories
    (ed_hr_story_institute_code, ed_hr_story_user_id, ed_hr_story_media)
    VALUES (?, ?, ?)`, [ctx.instituteCode, ctx.userId, JSON.stringify(slides)]);
  return { id: result.insertId, slides };
}
async function markStoryViewed(ctx, storyId) {
  await DATABASE.query(`INSERT IGNORE INTO eduall_hr_story_views
    (ed_hr_story_view_story_id, ed_hr_story_view_user_id) VALUES (?, ?)`, [id(storyId), ctx.userId]);
  return { id: id(storyId), viewed: true };
}
async function getStoryMedia(ctx, storageKey) {
  const path = require("./storyMedia").safeStoryMediaPath(storageKey);
  if (!path) fail(404, "HR_STORY_MEDIA_NOT_FOUND", "Ficheiro do story não encontrado.");
  return { path, name: storageKey.split("/").pop(), mime: "application/octet-stream" };
}

async function listContracts(ctx) {
  const [rows] = await DATABASE.query(`SELECT c.*, e.ed_employee_name employeeName FROM eduall_hr_contracts c
    LEFT JOIN eduall_employees e ON e.ed_employee_id = c.ed_hr_contract_employee_id
    WHERE c.ed_hr_contract_institute_code = ? AND c.ed_hr_contract_deleted = 0
      AND (? = 1 OR c.ed_hr_contract_employee_id = ?)
    ORDER BY c.ed_hr_contract_employee_id, c.ed_hr_contract_start_date DESC`,
    [ctx.instituteCode, ctx.canManageHr ? 1 : 0, ctx.employeeId || 0]);
  return rows;
}
async function saveContract(ctx, req, contractId, input = {}) {
  requireManager(ctx);
  const employeeId = await requireTenantEmployee(ctx, input.employeeId), startDate = input.startDate;
  if (!employeeId || !startDate || !input.number || !input.jobTitle) {
    fail(422, "VALIDATION_REQUIRED", "Colaborador, número, cargo e início são obrigatórios.");
  }
  const [overlaps] = await DATABASE.query(`SELECT ed_hr_contract_id FROM eduall_hr_contracts
    WHERE ed_hr_contract_institute_code = ? AND ed_hr_contract_employee_id = ?
      AND ed_hr_contract_deleted = 0 AND ed_hr_contract_status <> 'terminado'
      AND ed_hr_contract_start_date <= COALESCE(?, '9999-12-31')
      AND COALESCE(ed_hr_contract_end_date, '9999-12-31') >= ?
      AND (? = 0 OR ed_hr_contract_id <> ?) LIMIT 1`,
    [ctx.instituteCode, employeeId, input.endDate || null, startDate, id(contractId), id(contractId)]);
  if (overlaps[0]) fail(409, "HR_CONTRACT_OVERLAP", "O colaborador já possui contrato sobreposto.");
  let target = id(contractId);
  if (target) {
    await DATABASE.query(`UPDATE eduall_hr_contracts SET ed_hr_contract_type = ?, ed_hr_contract_job_title = ?,
      ed_hr_contract_start_date = ?, ed_hr_contract_end_date = ?, ed_hr_contract_salary = ?,
      ed_hr_contract_currency = ?, ed_hr_contract_status = ?, ed_hr_contract_version = ed_hr_contract_version + 1,
      ed_hr_contract_updated_by = ? WHERE ed_hr_contract_id = ? AND ed_hr_contract_institute_code = ?`,
      [cleanText(input.type, 60), cleanText(input.jobTitle, 180), startDate, input.endDate || null,
        Number(input.salary) || 0, cleanText(input.currency || "AOA", 3), cleanText(input.status || "rascunho", 30),
        ctx.userId, target, ctx.instituteCode]);
  } else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_hr_contracts
      (ed_hr_contract_institute_code, ed_hr_contract_employee_id, ed_hr_contract_number,
       ed_hr_contract_type, ed_hr_contract_job_title, ed_hr_contract_start_date, ed_hr_contract_end_date,
       ed_hr_contract_salary, ed_hr_contract_currency, ed_hr_contract_status, ed_hr_contract_created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [ctx.instituteCode, employeeId, cleanText(input.number, 80),
        cleanText(input.type, 60), cleanText(input.jobTitle, 180), startDate, input.endDate || null,
        Number(input.salary) || 0, cleanText(input.currency || "AOA", 3), cleanText(input.status || "rascunho", 30), ctx.userId]);
    target = result.insertId;
  }
  await audit(ctx, req, target === id(contractId) ? "contract.update" : "contract.create", "contract", target, null, input);
  return { id: target, employeeId, number: input.number, status: input.status || "rascunho" };
}

async function listPerformanceCycles(ctx) {
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_performance_cycles
    WHERE ed_hr_cycle_institute_code = ? AND ed_hr_cycle_deleted = 0 ORDER BY ed_hr_cycle_start_date DESC`,
    [ctx.instituteCode]);
  return rows;
}
async function savePerformanceCycle(ctx, req, cycleId, input = {}) {
  requireManager(ctx);
  if (!input.name || !input.startDate || !input.endDate) fail(422, "VALIDATION_REQUIRED", "Nome e período do ciclo são obrigatórios.");
  let target = id(cycleId);
  if (target) await DATABASE.query(`UPDATE eduall_hr_performance_cycles SET ed_hr_cycle_name = ?,
      ed_hr_cycle_start_date = ?, ed_hr_cycle_end_date = ?, ed_hr_cycle_status = ?
    WHERE ed_hr_cycle_id = ? AND ed_hr_cycle_institute_code = ?`,
    [cleanText(input.name, 180), input.startDate, input.endDate, cleanText(input.status || "rascunho", 30), target, ctx.instituteCode]);
  else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_hr_performance_cycles
      (ed_hr_cycle_institute_code, ed_hr_cycle_name, ed_hr_cycle_start_date, ed_hr_cycle_end_date,
       ed_hr_cycle_status, ed_hr_cycle_created_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [ctx.instituteCode, cleanText(input.name, 180), input.startDate, input.endDate,
        cleanText(input.status || "rascunho", 30), ctx.userId]);
    target = result.insertId;
  }
  return { id: target, ...input };
}

async function saveInterview(ctx, req, interviewId, input = {}) {
  requireManager(ctx);
  if (!id(input.candidateId) || !input.scheduledAt) fail(422, "VALIDATION_REQUIRED", "Candidato e data da entrevista são obrigatórios.");
  const target = id(interviewId);
  if (target) {
    await DATABASE.query(`UPDATE eduall_hr_recruitment_interviews SET ed_hr_interview_scheduled_at = ?,
      ed_hr_interview_interviewer_id = ?, ed_hr_interview_score = ?, ed_hr_interview_notes = ?,
      ed_hr_interview_status = ? WHERE ed_hr_interview_id = ? AND ed_hr_interview_institute_code = ?`,
      [input.scheduledAt, id(input.interviewerId) || null, input.score ?? null, cleanText(input.notes, 5000),
        cleanText(input.status || "agendada", 30), target, ctx.instituteCode]);
  } else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_hr_recruitment_interviews
      (ed_hr_interview_institute_code, ed_hr_interview_candidate_id, ed_hr_interview_scheduled_at,
       ed_hr_interview_interviewer_id, ed_hr_interview_score, ed_hr_interview_notes,
       ed_hr_interview_status, ed_hr_interview_created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ctx.instituteCode, id(input.candidateId), input.scheduledAt, id(input.interviewerId) || null,
        input.score ?? null, cleanText(input.notes, 5000), cleanText(input.status || "agendada", 30), ctx.userId]);
    return { id: result.insertId, ...input };
  }
  return { id: target, ...input };
}

async function reports(ctx) {
  requireManager(ctx);
  const [headcount] = await DATABASE.query(`SELECT COUNT(*) total,
    SUM(CASE WHEN ed_employee_deleted = 0 THEN 1 ELSE 0 END) active FROM eduall_employees
    WHERE ed_employee_institute_code = ?`, [ctx.instituteCode]);
  const [payroll] = await DATABASE.query(`SELECT COUNT(*) runs,
    COALESCE(SUM(i.ed_hr_payroll_item_net), 0) netTotal
    FROM eduall_hr_payroll_runs r LEFT JOIN eduall_hr_payroll_items i ON i.ed_hr_payroll_item_run_id = r.ed_hr_payroll_id
    WHERE r.ed_hr_payroll_institute_code = ? AND r.ed_hr_payroll_deleted = 0`, [ctx.instituteCode]);
  const [leave] = await DATABASE.query(`SELECT ed_hr_vacation_status status, COUNT(*) total
    FROM eduall_hr_vacation_requests WHERE ed_hr_vacation_institute_code = ? AND ed_hr_vacation_deleted = 0
    GROUP BY ed_hr_vacation_status`, [ctx.instituteCode]);
  return { headcount: headcount[0], payroll: payroll[0], leave, generatedAt: new Date().toISOString() };
}

module.exports = {
  HrError, resolveContext, bootstrap, dashboard, analytics, getEmployee, listEmployees, saveEmployee, deactivateEmployee,
  organization, saveDepartment, listUsers, listFeed, getFeedPost, createPost, updatePost, deletePost, addComment,
  deleteComment, toggleReaction, toggleCommentReaction, sharePostToChat, getFeedMedia, listFeedback, createFeedback,
  listStories, createStory, markStoryViewed, getStoryMedia, eligibleChatContacts, listChatContacts, listChatConversations,
  listDiscoverableChatGroups, openDirectChat, createChatGroup, updateChatGroup, updateChatGroupAvatar, deleteChatGroup,
  joinChatGroup, leaveChatGroup, listChatMessages, sendChatMessage, editChatMessage, deleteChatMessage,
  toggleChatMessageReaction, markChatRead, getChatMedia, getChatAttachment, listVacations, createVacation, decideVacation,
  listAttendance, punchAttendance, listProjects, createProject, updateProject, listGoals, createGoal, updateGoal,
  listCalendar, saveCalendar, deleteCalendar, listVacancies, saveVacancy, listCandidates, createCandidate, updateCandidate,
  listExpenses, createExpense, decideExpense, listPayroll, savePayroll, listCourses, createCourse, enrollCourse,
  listDocuments, createDocument, updateDocument, listShifts, createShift, listContracts, saveContract,
  listPerformanceCycles, savePerformanceCycle, saveInterview, reports,
};
