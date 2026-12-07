"use strict";

const { DATABASE } = require("../config/Database");
const { cleanText, normalizePage, buildMeta } = require("./rules");

const id = (value) => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const fail = (status, code, message) => {
  const error = new Error(message); error.status = status; error.code = code; throw error;
};

async function lookups(ctx) {
  const [employees] = await DATABASE.query(`SELECT ed_employee_id id, ed_employee_name name
    FROM eduall_employees WHERE ed_employee_institute_code = ? AND ed_employee_deleted = 0 ORDER BY ed_employee_name`,
    [ctx.instituteCode]);
  const [shifts] = await DATABASE.query(`SELECT * FROM eduall_hr_shifts
    WHERE ed_hr_shift_institute_code = ? AND ed_hr_shift_deleted = 0`, [ctx.instituteCode]);
  return { employees, shifts };
}

async function timeclockSummary(ctx) {
  const [rows] = await DATABASE.query(`SELECT
      COUNT(*) totalRecords,
      SUM(CASE WHEN ed_hr_time_entry_clock_out IS NULL THEN 1 ELSE 0 END) openRecords,
      COALESCE(SUM(ed_hr_time_entry_minutes), 0) totalMinutes
    FROM eduall_hr_time_entries
    WHERE ed_hr_time_entry_institute_code = ? AND ed_hr_time_entry_deleted = 0
      AND ed_hr_time_entry_work_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`, [ctx.instituteCode]);
  return rows[0] || { totalRecords: 0, openRecords: 0, totalMinutes: 0 };
}

async function tracking(ctx) {
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_time_entries
    WHERE ed_hr_time_entry_institute_code = ? AND ed_hr_time_entry_employee_id = ?
      AND ed_hr_time_entry_deleted = 0 ORDER BY ed_hr_time_entry_clock_in DESC LIMIT 1`,
    [ctx.instituteCode, ctx.employeeId || 0]);
  return rows[0] || null;
}

async function shiftCoverage(ctx, query = {}) {
  const date = String(query.date || new Date().toISOString().slice(0, 10));
  const [rows] = await DATABASE.query(`SELECT s.*, e.ed_employee_name employeeName,
      EXISTS(SELECT 1 FROM eduall_hr_time_entries t WHERE t.ed_hr_time_entry_employee_id = s.ed_hr_shift_employee_id
        AND t.ed_hr_time_entry_work_date = s.ed_hr_shift_work_date AND t.ed_hr_time_entry_deleted = 0) present
    FROM eduall_hr_shifts s LEFT JOIN eduall_employees e ON e.ed_employee_id = s.ed_hr_shift_employee_id
    WHERE s.ed_hr_shift_institute_code = ? AND s.ed_hr_shift_work_date = ? AND s.ed_hr_shift_deleted = 0`,
    [ctx.instituteCode, date]);
  return rows;
}

async function listRecords(ctx, query = {}) {
  const { page, limit, offset } = normalizePage(query);
  const [count] = await DATABASE.query(`SELECT COUNT(*) total FROM eduall_hr_time_entries
    WHERE ed_hr_time_entry_institute_code = ? AND ed_hr_time_entry_deleted = 0`, [ctx.instituteCode]);
  const [rows] = await DATABASE.query(`SELECT t.*, e.ed_employee_name employeeName FROM eduall_hr_time_entries t
    LEFT JOIN eduall_employees e ON e.ed_employee_id = t.ed_hr_time_entry_employee_id
    WHERE t.ed_hr_time_entry_institute_code = ? AND t.ed_hr_time_entry_deleted = 0
    ORDER BY t.ed_hr_time_entry_work_date DESC, t.ed_hr_time_entry_clock_in DESC LIMIT ? OFFSET ?`,
    [ctx.instituteCode, limit, offset]);
  return { data: rows, meta: buildMeta(count[0].total, page, limit) };
}

async function createRecord(ctx, input = {}) {
  const employeeId = id(input.employeeId) || ctx.employeeId;
  const workDate = input.workDate || String(input.clockIn || "").slice(0, 10);
  if (!employeeId || !workDate || !input.clockIn) fail(422, "VALIDATION_REQUIRED", "Colaborador, data e entrada são obrigatórios.");
  const [result] = await DATABASE.query(`INSERT INTO eduall_hr_time_entries
    (ed_hr_time_entry_institute_code, ed_hr_time_entry_employee_id, ed_hr_time_entry_work_date,
     ed_hr_time_entry_clock_in, ed_hr_time_entry_clock_out, ed_hr_time_entry_minutes,
     ed_hr_time_entry_status, ed_hr_time_entry_note)
    VALUES (?, ?, ?, ?, ?, TIMESTAMPDIFF(MINUTE, ?, ?), ?, ?)`,
    [ctx.instituteCode, employeeId, workDate, input.clockIn, input.clockOut || null,
      input.clockIn, input.clockOut || input.clockIn, input.clockOut ? "fechado" : "aberto", cleanText(input.note, 500)]);
  return { id: result.insertId };
}

async function updateRecord(ctx, recordId, input = {}) {
  await DATABASE.query(`UPDATE eduall_hr_time_entries SET
      ed_hr_time_entry_clock_in = COALESCE(?, ed_hr_time_entry_clock_in),
      ed_hr_time_entry_clock_out = COALESCE(?, ed_hr_time_entry_clock_out),
      ed_hr_time_entry_note = COALESCE(?, ed_hr_time_entry_note),
      ed_hr_time_entry_updated_at = NOW()
    WHERE ed_hr_time_entry_id = ? AND ed_hr_time_entry_institute_code = ? AND ed_hr_time_entry_deleted = 0`,
    [input.clockIn || null, input.clockOut || null, input.note || null, id(recordId), ctx.instituteCode]);
  return { id: id(recordId), ...input };
}
async function duplicateRecord(ctx, recordId) {
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_time_entries
    WHERE ed_hr_time_entry_id = ? AND ed_hr_time_entry_institute_code = ?`, [id(recordId), ctx.instituteCode]);
  if (!rows[0]) fail(404, "HR_TIMECLOCK_NOT_FOUND", "Registo não encontrado.");
  return createRecord(ctx, { employeeId: rows[0].ed_hr_time_entry_employee_id, workDate: rows[0].ed_hr_time_entry_work_date,
    clockIn: rows[0].ed_hr_time_entry_clock_in, clockOut: rows[0].ed_hr_time_entry_clock_out, note: "Duplicado" });
}
async function correctRecord(ctx, recordId, input = {}) {
  if (!cleanText(input.reason, 1000)) fail(422, "VALIDATION_REQUIRED", "A justificação é obrigatória.");
  return updateRecord(ctx, recordId, { ...input, note: `${input.note || ""} | Correção: ${input.reason}`.trim() });
}
async function deleteRecord(ctx, recordId) {
  await DATABASE.query(`UPDATE eduall_hr_time_entries SET ed_hr_time_entry_deleted = 1
    WHERE ed_hr_time_entry_id = ? AND ed_hr_time_entry_institute_code = ?`, [id(recordId), ctx.instituteCode]);
  return { id: id(recordId), deleted: true };
}

const resources = new Set(["breaks", "allowances", "overtime", "absences"]);
function assertResource(resource) { if (!resources.has(resource)) fail(422, "HR_TIMECLOCK_RESOURCE_INVALID", "Recurso inválido."); }
async function documents(ctx, resource) {
  assertResource(resource);
  const [rows] = await DATABASE.query(`SELECT * FROM eduall_hr_timeclock_documents
    WHERE ed_hr_timeclock_document_institute_code = ? AND ed_hr_timeclock_document_resource = ?
      AND ed_hr_timeclock_document_deleted = 0 ORDER BY ed_hr_timeclock_document_created_at DESC`,
    [ctx.instituteCode, resource]);
  return rows;
}
async function putDocument(ctx, resource, documentId, input = {}) {
  assertResource(resource);
  if (!ctx.canManageHr) fail(403, "HR_MANAGER_REQUIRED", "Não tem permissão para gerir este recurso.");
  if (id(documentId)) await DATABASE.query(`UPDATE eduall_hr_timeclock_documents SET ed_hr_timeclock_document_data = ?
    WHERE ed_hr_timeclock_document_id = ? AND ed_hr_timeclock_document_institute_code = ?`,
    [JSON.stringify(input), id(documentId), ctx.instituteCode]);
  else {
    const [result] = await DATABASE.query(`INSERT INTO eduall_hr_timeclock_documents
      (ed_hr_timeclock_document_institute_code, ed_hr_timeclock_document_resource,
       ed_hr_timeclock_document_data, ed_hr_timeclock_document_created_by) VALUES (?, ?, ?, ?)`,
      [ctx.instituteCode, resource, JSON.stringify(input), ctx.userId]);
    documentId = result.insertId;
  }
  return { id: id(documentId), resource, data: input };
}
async function patchDocument(ctx, resource, documentId, input) { return putDocument(ctx, resource, documentId, input); }
async function deleteDocument(ctx, resource, documentId) {
  assertResource(resource);
  await DATABASE.query(`UPDATE eduall_hr_timeclock_documents SET ed_hr_timeclock_document_deleted = 1
    WHERE ed_hr_timeclock_document_id = ? AND ed_hr_timeclock_document_institute_code = ?`,
    [id(documentId), ctx.instituteCode]);
  return { id: id(documentId), deleted: true };
}

module.exports = { lookups, timeclockSummary, tracking, shiftCoverage, listRecords, createRecord,
  updateRecord, duplicateRecord, correctRecord, deleteRecord, documents, putDocument, patchDocument, deleteDocument };
