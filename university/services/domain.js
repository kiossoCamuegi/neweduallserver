"use strict";

const { randomUUID } = require("node:crypto");
const { resources } = require("../resources");
const { fail } = require("../errors");

const IDENTIFIER = /^[a-z][a-z0-9_]*$/i;
function quote(value) {
  if (!IDENTIFIER.test(value)) fail("SCHEMA_MISMATCH", 500);
  return `\`${value}\``;
}
function tenant(req) {
  const code = req.tenantContext?.instituteCode || req.tenant?.instituteCode || req.user?.tenantId;
  if (!code) fail("TENANT_REQUIRED", 403);
  return String(code);
}
function actor(req) { return Number(req.user?.cr_usercode || req.tenantContext?.userId || 0) || null; }
function definition(resource) {
  const item = resources[resource];
  if (!item) fail("RESOURCE_NOT_FOUND", 404);
  return item;
}
function clamp(value, min, max) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min;
}
async function query(req, sql, params, select) {
  const runner = req.universityExecuteQuery || require("../../Functions/ExecuteQuery");
  return runner({ req }, sql, params, select, { db: "university", type: select ? "select" : "write" });
}
function whereLegacy(item, id) {
  const deleted = item.deleted;
  const conditions = [`${quote(item.tenant)} = ?`];
  const params = [];
  if (deleted) conditions.push(deleted.endsWith("_at")
    ? `${quote(deleted)} IS NULL`
    : `COALESCE(${quote(deleted)}, 0) = 0`);
  if (id !== undefined) { conditions.push(`${quote(item.id)} = ?`); }
  return { conditions, params };
}
function serialize(row) {
  if (!row) return null;
  const payload = typeof row.ed_payload === "string" ? JSON.parse(row.ed_payload) : (row.ed_payload || {});
  return {
    id: row.ed_id,
    code: row.ed_code,
    title: row.ed_title,
    status: row.ed_status,
    academicYearId: row.ed_academic_year_id,
    version: row.ed_version,
    createdAt: row.ed_created_at,
    updatedAt: row.ed_updated_at,
    ...payload,
  };
}

async function list(req, resource) {
  const def = definition(resource);
  const page = clamp(req.query.page, 1, 1000000);
  const limit = clamp(req.query.limit, 1, 100);
  const offset = (page - 1) * limit;
  const search = String(req.query.q || "").trim().slice(0, 200);
  if (def.legacy) {
    const { table, id, tenant: tc, title } = def.legacy;
    const scope = whereLegacy(def.legacy);
    const params = [tenant(req)];
    if (search) { scope.conditions.push(`${quote(title)} LIKE ?`); params.push(`%${search}%`); }
    const from = `FROM ${quote(table)} WHERE ${scope.conditions.join(" AND ")}`;
    const rows = await query(req, `SELECT * ${from} ORDER BY ${quote(id)} DESC LIMIT ? OFFSET ?`, [...params, limit, offset], true);
    const count = await query(req, `SELECT COUNT(*) AS total ${from}`, params, true);
    return { data: rows, meta: { page, limit, total: Number(count[0]?.total || 0), hasMore: offset + rows.length < Number(count[0]?.total || 0) } };
  }
  if (def.virtual) return dashboard(req);
  const conditions = ["ed_tenant_code = ?", "ed_resource = ?", "ed_is_active = 1"];
  const params = [tenant(req), resource];
  if (req.query.academicYearId) { conditions.push("ed_academic_year_id = ?"); params.push(req.query.academicYearId); }
  if (req.query.status) { conditions.push("ed_status = ?"); params.push(String(req.query.status).slice(0, 40)); }
  if (search) { conditions.push("(ed_title LIKE ? OR ed_code LIKE ?)"); params.push(`%${search}%`, `%${search}%`); }
  const from = `FROM eduall_university_records WHERE ${conditions.join(" AND ")}`;
  const rows = await query(req, `SELECT * ${from} ORDER BY ed_id DESC LIMIT ? OFFSET ?`, [...params, limit, offset], true);
  const count = await query(req, `SELECT COUNT(*) AS total ${from}`, params, true);
  return { data: rows.map(serialize), meta: { page, limit, total: Number(count[0]?.total || 0), hasMore: offset + rows.length < Number(count[0]?.total || 0) } };
}

async function detail(req, resource, id) {
  const def = definition(resource);
  if (def.legacy) {
    const scope = whereLegacy(def.legacy, id);
    const rows = await query(req, `SELECT * FROM ${quote(def.legacy.table)} WHERE ${scope.conditions.join(" AND ")} LIMIT 1`, [tenant(req), id], true);
    if (!rows[0]) fail("RESOURCE_NOT_FOUND", 404);
    return { data: rows[0] };
  }
  const rows = await query(req, "SELECT * FROM eduall_university_records WHERE ed_tenant_code = ? AND ed_resource = ? AND ed_id = ? AND ed_is_active = 1 LIMIT 1", [tenant(req), resource, id], true);
  if (!rows[0]) fail("RESOURCE_NOT_FOUND", 404);
  return { data: serialize(rows[0]) };
}

async function audit(req, resource, resourceId, action, before, after, reason) {
  const eventId = randomUUID();
  await query(req, `INSERT INTO eduall_university_audit
    (ed_tenant_code,ed_actor_id,ed_resource,ed_resource_id,ed_action,ed_before_json,ed_after_json,ed_reason,ed_correlation_id,ed_source)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [tenant(req), actor(req), resource, String(resourceId || ""), action,
      before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
      reason || null, eventId, "api"], false);
  await query(req, `INSERT INTO eduall_university_outbox
    (ed_tenant_code,ed_event_type,ed_payload) VALUES (?,?,?)`,
    [tenant(req), `university.${resource}.${action}`, JSON.stringify({ resource, resourceId, action, correlationId: eventId, actorId: actor(req) })], false);
  emit(req, resource, action, resourceId);
}
function emit(req, resource, action, resourceId) {
  try {
    const io = req.app?.get?.("io") || require("../../Sockets/GetSocketIo");
    const room = `inst:${tenant(req)}`;
    const emitter = io.emitTo ? io.emitTo.bind(io) : (event, payload) => io.to(room).emit(event, payload);
    if (io.emitTo) emitter(room, "university:changed", { resource, action, resourceId });
    else emitter("university:changed", { resource, action, resourceId });
  } catch (_) { /* realtime is deliberately non-blocking */ }
}

async function create(req, resource, body) {
  const def = definition(resource);
  if (def.legacy || def.virtual) fail("READ_ONLY_LEGACY_RESOURCE", 422);
  const key = String(req.get?.("Idempotency-Key") || "").slice(0, 160) || null;
  if (key) {
    const previous = await query(req, "SELECT * FROM eduall_university_records WHERE ed_tenant_code=? AND ed_resource=? AND ed_idempotency_key=? LIMIT 1", [tenant(req), resource, key], true);
    if (previous[0]) return { data: serialize(previous[0]), replayed: true };
  }
  const payload = sanitizePayload(body);
  if (!String(payload.title || payload.name || "").trim()) fail("VALIDATION_REQUIRED", 400, { field: "title" });
  payload.title = String(payload.title || payload.name).trim();
  const result = await query(req, `INSERT INTO eduall_university_records
    (ed_tenant_code,ed_resource,ed_code,ed_title,ed_status,ed_academic_year_id,ed_payload,ed_created_by,ed_idempotency_key,ed_effective_from,ed_effective_to)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [
    tenant(req), resource, payload.code || null, payload.title || payload.name || null,
    payload.status || "active", payload.academicYearId || null, JSON.stringify(payload),
    actor(req), key, payload.effectiveFrom || null, payload.effectiveTo || null,
  ], false);
  const data = { ...(payload), id: result.insertId, version: 1 };
  await audit(req, resource, result.insertId, "create", null, data);
  return { data };
}
function sanitizePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) fail("INVALID_PAYLOAD", 400);
  const payload = { ...body };
  delete payload.tenantCode; delete payload.instituteCode; delete payload.createdBy;
  delete payload.version; delete payload.id;
  return payload;
}

async function update(req, resource, id, body) {
  const def = definition(resource);
  if (def.legacy || def.virtual) fail("READ_ONLY_LEGACY_RESOURCE", 422);
  const current = (await detail(req, resource, id)).data;
  const expected = Number(body.version);
  if (!expected || expected !== Number(current.version)) fail("VERSION_CONFLICT", 409);
  const payload = sanitizePayload(body);
  delete payload.version;
  const merged = { ...current, ...payload };
  delete merged.id; delete merged.createdAt; delete merged.updatedAt;
  const result = await query(req, `UPDATE eduall_university_records
    SET ed_payload=?,ed_code=?,ed_title=?,ed_status=?,ed_academic_year_id=?,ed_updated_by=?,ed_version=ed_version+1
    WHERE ed_tenant_code=? AND ed_resource=? AND ed_id=? AND ed_version=? AND ed_is_active=1`, [
    JSON.stringify(merged), merged.code || null, merged.title || merged.name || null,
    merged.status || current.status, merged.academicYearId || current.academicYearId,
    actor(req), tenant(req), resource, id, expected,
  ], false);
  if (!result.affectedRows) fail("VERSION_CONFLICT", 409);
  merged.version = expected + 1;
  merged.id = Number(id);
  await audit(req, resource, id, "update", current, merged, req.get?.("X-Change-Reason") || null);
  return { data: merged };
}
async function remove(req, resource, id) {
  if (definition(resource).legacy || definition(resource).virtual) fail("READ_ONLY_LEGACY_RESOURCE", 422);
  const current = (await detail(req, resource, id)).data;
  const expected = Number(req.body?.version || req.query.version);
  if (!expected || expected !== current.version) fail("VERSION_CONFLICT", 409);
  const result = await query(req, `UPDATE eduall_university_records SET ed_is_active=0,ed_deleted_at=CURRENT_TIMESTAMP(6),ed_version=ed_version+1
    WHERE ed_tenant_code=? AND ed_resource=? AND ed_id=? AND ed_version=? AND ed_is_active=1`,
    [tenant(req), resource, id, expected], false);
  if (!result.affectedRows) fail("VERSION_CONFLICT", 409);
  await audit(req, resource, id, "delete", current, null, req.get?.("X-Change-Reason") || null);
  return { success: true };
}
async function action(req, resource, id, actionName) {
  const allowed = new Set(["submit", "approve", "reject", "cancel", "generate", "publish", "decide", "reconcile"]);
  if (!allowed.has(actionName)) fail("INVALID_ACTION", 400);
  const body = sanitizePayload(req.body || {});
  const status = { submit: "submitted", approve: "approved", reject: "rejected", cancel: "cancelled", publish: "published", generate: "generated", decide: body.decision || "decided", reconcile: "reconciled" }[actionName];
  return update(req, resource, id, { version: body.version, status, lastAction: actionName, reason: body.reason, actionedAt: new Date().toISOString() });
}
async function dashboard(req) {
  const params = [tenant(req)];
  const rows = await query(req, `SELECT ed_resource AS resource,ed_status AS status,COUNT(*) AS total
    FROM eduall_university_records WHERE ed_tenant_code=? AND ed_is_active=1 GROUP BY ed_resource,ed_status`, params, true);
  return { data: { generatedAt: new Date().toISOString(), scope: { instituteCode: tenant(req), academicYearId: req.query.academicYearId || "all" }, metrics: rows } };
}
async function history(req, resource, id) {
  const rows = await query(req, `SELECT ed_id,ed_actor_id,ed_action,ed_before_json,ed_after_json,ed_reason,ed_created_at,ed_correlation_id
    FROM eduall_university_audit WHERE ed_tenant_code=? AND ed_resource=? AND ed_resource_id=?
    ORDER BY ed_id DESC LIMIT 100`, [tenant(req), resource, String(id)], true);
  return { data: rows };
}
function csvEscape(value) {
  let text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, "\"\"")}"`;
}
async function exportCsv(req, resource) {
  req.query = { ...req.query, page: 1, limit: 100 };
  const data = [];
  const rows = await list(req, resource);
  data.push(...rows.data);
  const columns = Array.from(new Set(data.flatMap((row) => Object.keys(row))));
  const csv = [columns.map(csvEscape).join(","), ...data.map((row) => columns.map((column) => csvEscape(row[column])).join(","))].join("\r\n");
  return `\uFEFF${csv}`;
}

module.exports = { list, detail, create, update, remove, action, history, dashboard, exportCsv, query, tenant, actor };
