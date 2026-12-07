"use strict";

const { randomUUID } = require("node:crypto");

const TABLE = "eduall_university_records";

function tenant(req) {
  return String(req.tenantContext?.instituteCode
    || req.tenant?.instituteCode
    || req.user?.tenantId
    || req.session?.user?.eduall_user_session_curentinstitute
    || "").trim();
}

function actor(req) {
  return Number(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID) || null;
}

function error(status, code, message) {
  const value = new Error(message);
  value.status = status;
  value.code = code;
  return value;
}

async function query(req, sql, params, select = true) {
  if (req.educationExecuteQuery) {
    return req.educationExecuteQuery({ req }, sql, params, select);
  }
  const ExecuteQuery = require("../Functions/ExecuteQuery");
  return ExecuteQuery({ req }, sql, params, select, {
    db: "education_requirements",
    type: select ? "select" : "write",
    data: req,
  });
}

function parse(row) {
  if (!row) return null;
  let payload = row.ed_payload;
  if (typeof payload === "string") payload = JSON.parse(payload);
  return {
    ...(payload || {}),
    id: Number(row.ed_id),
    title: row.ed_title,
    status: row.ed_status,
    version: Number(row.ed_version),
  };
}

async function records(req, resource, { status, limit = 100 } = {}) {
  const institute = tenant(req);
  if (!institute) throw error(403, "TENANT_REQUIRED", "Instituição não encontrada.");
  const params = [institute, resource];
  let sql = `SELECT * FROM ${TABLE}
    WHERE ed_tenant_code=? AND ed_resource=? AND ed_is_active=1`;
  if (status) {
    sql += " AND ed_status=?";
    params.push(status);
  }
  sql += " ORDER BY ed_id DESC LIMIT ?";
  params.push(Math.min(500, Math.max(1, Number(limit) || 100)));
  return (await query(req, sql, params)).map(parse);
}

async function one(req, resource, id) {
  const rows = await query(req, `SELECT * FROM ${TABLE}
    WHERE ed_tenant_code=? AND ed_resource=? AND ed_id=? AND ed_is_active=1 LIMIT 1`,
  [tenant(req), resource, id]);
  if (!rows[0]) throw error(404, "RESOURCE_NOT_FOUND", "Registo não encontrado.");
  return parse(rows[0]);
}

async function createRecord(req, resource, payload, status = "active") {
  const title = String(payload.title || payload.name || payload.cycle || payload.periodType || resource).slice(0, 240);
  const result = await query(req, `INSERT INTO ${TABLE}
    (ed_tenant_code,ed_resource,ed_title,ed_status,ed_academic_year_id,ed_payload,ed_created_by,ed_effective_from,ed_effective_to)
    VALUES (?,?,?,?,?,?,?,?,?)`, [
    tenant(req), resource, title, status, payload.academicYearId || payload.periodId || null,
    JSON.stringify(payload), actor(req), payload.startAt || payload.validFrom || null,
    payload.endAt || payload.extraDeadlineAt || payload.validTo || null,
  ], false);
  const id = Number(result.insertId);
  await audit(req, resource, id, "create", null, payload);
  return { ...payload, id, title, status, version: 1 };
}

async function updateRecord(req, resource, id, changes, auditAction = "update") {
  const before = await one(req, resource, id);
  const next = { ...before, ...changes };
  delete next.id; delete next.version; delete next.createdAt; delete next.updatedAt;
  const result = await query(req, `UPDATE ${TABLE}
    SET ed_payload=?,ed_title=COALESCE(?,ed_title),ed_status=COALESCE(?,ed_status),
        ed_updated_by=?,ed_version=ed_version+1
    WHERE ed_tenant_code=? AND ed_resource=? AND ed_id=? AND ed_is_active=1`,
  [JSON.stringify(next), next.title || next.name || next.cycle || null,
    next.status || null, actor(req), tenant(req), resource, id], false);
  if (!Number(result.affectedRows)) throw error(409, "VERSION_CONFLICT", "O registo mudou.");
  await audit(req, resource, id, auditAction, before, next, changes.reason);
  return { ...next, id: Number(id), version: before.version + 1 };
}

async function removeRecord(req, resource, id) {
  const before = await one(req, resource, id);
  await query(req, `UPDATE ${TABLE} SET ed_is_active=0,ed_deleted_at=CURRENT_TIMESTAMP(6),
    ed_updated_by=?,ed_version=ed_version+1
    WHERE ed_tenant_code=? AND ed_resource=? AND ed_id=? AND ed_is_active=1`,
  [actor(req), tenant(req), resource, id], false);
  await audit(req, resource, id, "delete", before, null, req.get?.("X-Change-Reason"));
  return { success: true };
}

async function audit(req, resource, id, action, before, after, reason) {
  const correlation = randomUUID();
  await query(req, `INSERT INTO eduall_university_audit
    (ed_tenant_code,ed_actor_id,ed_resource,ed_resource_id,ed_action,ed_before_json,ed_after_json,ed_reason,ed_correlation_id,ed_source)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
  [tenant(req), actor(req), resource, String(id), action,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
    reason || null, correlation, "education-api"], false);
}

function effectiveEnd(window) {
  return window.extraDeadlineAt || window.endAt;
}

function scoped(window, context) {
  if (window.scopeMode === "todos" || !window.scopes?.length) return true;
  return window.scopes.some((scope) =>
    String(scope.id) === String(context.teacherId || context.classId || context.scopeId)
    || (context.teacherId && String(scope.type) === "professor" && String(scope.id) === String(context.teacherId)));
}

async function gradeWindowDecision(req, context, bypass = false) {
  if (bypass) return { allowed: true, privileged: true };
  const windows = await records(req, "grade-windows");
  const now = Date.now();
  const matches = windows.filter((item) =>
    (!context.periodId || String(item.periodId) === String(context.periodId))
    && (!context.assessmentType || !item.assessmentType || String(item.assessmentType) === String(context.assessmentType))
    && scoped(item, context));
  const open = matches
    .filter((item) => Date.parse(item.startAt) <= now && Date.parse(effectiveEnd(item)) >= now)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
    .pop();
  if (open) {
    const warningDays = String(open.alertDays || "").split(",").map(Number).filter(Number.isFinite);
    const remainingDays = Math.ceil((Date.parse(effectiveEnd(open)) - now) / 86400000);
    return { allowed: true, window: open, remainingDays, warning: warningDays.includes(remainingDays) };
  }
  return { allowed: false, windows: matches, reason: "GRADE_WINDOW_CLOSED" };
}

function validateWindow(body) {
  if (!body.periodId || !body.startAt || !body.endAt) {
    throw error(400, "VALIDATION_REQUIRED", "Período, início e fim são obrigatórios.");
  }
  if (Date.parse(body.endAt) <= Date.parse(body.startAt)) {
    throw error(400, "VALIDATION_REQUIRED", "O fim deve ser posterior ao início.");
  }
}

function validateSlots(slots) {
  if (!Array.isArray(slots) || slots.length === 0) throw error(400, "VALIDATION_REQUIRED", "Defina os tempos.");
  for (const slot of slots) {
    if (!slot.weekday || !slot.startTime || !slot.endTime || slot.startTime >= slot.endTime) {
      throw error(400, "VALIDATION_REQUIRED", "Tempo ou intervalo inválido.");
    }
  }
}

async function saveTimetableModel(req) {
  if (!req.body?.cycle || !req.body?.shift) throw error(400, "VALIDATION_REQUIRED", "Ciclo e turno são obrigatórios.");
  validateSlots(req.body.slots);
  const slots = req.body.slots.map((slot, index) => ({ ...slot, order: index + 1 }));
  if (req.body.id) return updateRecord(req, "timetable-models", req.body.id, {
    ...req.body, slots, title: `${req.body.cycle} · ${req.body.shift}`,
  });
  return createRecord(req, "timetable-models", {
    ...req.body, slots, title: `${req.body.cycle} · ${req.body.shift}`,
  });
}

async function generateTimetable(req) {
  const model = await one(req, "timetable-models", req.body.modelId);
  const classGroupIds = Array.isArray(req.body.classGroupIds) ? req.body.classGroupIds.map(Number) : [];
  if (!classGroupIds.length) throw error(400, "VALIDATION_REQUIRED", "Selecione pelo menos uma turma.");
  const grid = model.slots.filter((slot) => !slot.isBreak);
  const preview = classGroupIds.flatMap((classGroupId) =>
    grid.map((slot) => ({
      id: randomUUID(), classGroupId, modelId: model.id,
      weekday: Number(slot.weekday), startTime: slot.startTime, endTime: slot.endTime,
      label: slot.label || "", status: "draft", subjectId: null, teacherId: null, roomId: null,
      validFrom: req.body.validFrom || null, validTo: req.body.validTo || null,
    })));
  const record = await createRecord(req, "timetables", {
    title: `Horário ${model.cycle} · ${model.shift}`,
    modelId: model.id, classGroupIds, slots: preview, status: "draft",
    restrictions: req.body.restrictions || {},
  }, "draft");
  return {
    ...record,
    inserted: preview,
    conflicts: conflicts(preview),
    dryRun: Boolean(req.body.dryRun),
  };
}

function conflicts(slots) {
  const issues = [];
  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      const a = slots[i]; const b = slots[j];
      if (a.weekday !== b.weekday || a.startTime >= b.endTime || b.startTime >= a.endTime) continue;
      if (a.teacherId && a.teacherId === b.teacherId) issues.push({ type: "teacher", slotIds: [a.id, b.id] });
      if (a.roomId && a.roomId === b.roomId) issues.push({ type: "room", slotIds: [a.id, b.id] });
      if (a.classGroupId && a.classGroupId === b.classGroupId) issues.push({ type: "class", slotIds: [a.id, b.id] });
    }
  }
  return issues;
}

module.exports = {
  actor, audit, createRecord, error, gradeWindowDecision, one, parse, query,
  records, removeRecord, saveTimetableModel, generateTimetable, conflicts,
  tenant, updateRecord, validateWindow,
};
