"use strict";

const express = require("express");
const service = require("../services/educationRequirements");

const router = express.Router();

const wrap = (handler) => async (req, res) => {
  try { await handler(req, res); }
  catch (err) {
    res.status(err.status || 500).json({
      success: false, code: err.code || "EDUCATION_REQUIREMENT_FAILED", msg: err.message,
    });
  }
};

router.get("/grade-windows/capabilities", wrap(async (req, res) => {
  const access = req.permissionContext?.access || req.tenantContext || {};
  const role = String(req.tenantContext?.role || req.user?.cr_user_type || "").toLowerCase();
  const isPrivileged = ["admin", "administrator", "superadmin"].includes(role)
    || Boolean(access.ed_user_access_pedagogicalarea);
  res.json({ data: { canManage: isPrivileged, canReopen: isPrivileged, canDecide: isPrivileged } });
}));

router.get("/grade-windows/current", wrap(async (req, res) => {
  res.json({ data: await service.gradeWindowDecision(req, {
    periodId: req.query.periodId,
    assessmentType: req.query.assessmentType,
    teacherId: req.query.teacherId,
    classId: req.query.classId,
  }) });
}));

router.get("/grade-windows/reopenings", wrap(async (req, res) => {
  res.json({ data: await service.records(req, "grade-window-reopenings", { status: req.query.status }) });
}));
router.get("/grade-windows/extraordinary-requests", wrap(async (req, res) => {
  res.json({ data: await service.records(req, "grade-extraordinary-requests", { status: req.query.status }) });
}));
router.get("/grade-windows", wrap(async (req, res) => {
  const list = await service.records(req, "grade-windows");
  const now = Date.now();
  res.json({ data: list.map((item) => {
    const end = Date.parse(item.extraDeadlineAt || item.endAt);
    const start = Date.parse(item.startAt);
    return { ...item, state: now < start ? "agendada" : now <= end ? "aberta" : "fechada" };
  }) });
}));
router.post("/grade-windows", wrap(async (req, res) => {
  service.validateWindow(req.body);
  res.status(201).json({ data: await service.createRecord(req, "grade-windows", req.body) });
}));
router.put("/grade-windows/:id", wrap(async (req, res) => {
  service.validateWindow(req.body);
  res.json({ data: await service.updateRecord(req, "grade-windows", req.params.id, req.body) });
}));
router.delete("/grade-windows/:id", wrap(async (req, res) => {
  res.json(await service.removeRecord(req, "grade-windows", req.params.id));
}));
router.post("/grade-windows/:id/reopen", wrap(async (req, res) => {
  const window = await service.one(req, "grade-windows", req.params.id);
  if (!req.body.reason || !req.body.newEndAt) throw service.error(400, "VALIDATION_REQUIRED", "Motivo e novo fim são obrigatórios.");
  const data = await service.createRecord(req, "grade-window-reopenings", {
    title: `Reabertura janela ${window.id}`, windowId: window.id, reason: req.body.reason,
    newEndAt: req.body.newEndAt, requestedBy: service.actor(req),
  }, "pendente");
  res.status(201).json({ data });
}));
router.post("/grade-windows/:id/extend", wrap(async (req, res) => {
  if (!req.body.reason || !req.body.extraDeadlineAt) throw service.error(400, "VALIDATION_REQUIRED", "Motivo e prazo são obrigatórios.");
  res.json({ data: await service.updateRecord(req, "grade-windows", req.params.id, req.body, "extend") });
}));

for (const type of [
  { path: "reopenings", resource: "grade-window-reopenings", action: "reopen" },
  { path: "extraordinary-requests", resource: "grade-extraordinary-requests", action: "extraordinary" },
]) {
  router.post(`/grade-windows/${type.path}/:id/:decision(approve|reject)`, wrap(async (req, res) => {
    const request = await service.one(req, type.resource, req.params.id);
    const approved = req.params.decision === "approve";
    const updated = await service.updateRecord(req, type.resource, req.params.id, {
      status: approved ? "aprovada" : "rejeitada", decisionNote: req.body.note,
      decidedBy: service.actor(req), decidedAt: new Date().toISOString(),
    }, type.action === "reopen" ? "reopen.decision" : "extraordinary.decision");
    if (approved && request.windowId) {
      await service.updateRecord(req, "grade-windows", request.windowId, {
        endAt: request.newEndAt, extraDeadlineAt: request.newEndAt,
        reason: request.reason, status: "active",
      }, "reopen");
    }
    res.json({ data: updated });
  }));
}

router.post("/grade-windows/extraordinary-requests", wrap(async (req, res) => {
  if (!req.body.reason) throw service.error(400, "VALIDATION_REQUIRED", "Motivo é obrigatório.");
  res.status(201).json({ data: await service.createRecord(req, "grade-extraordinary-requests", req.body, "pendente") });
}));

router.get("/timetable-models", wrap(async (req, res) => {
  res.json({ data: await service.records(req, "timetable-models") });
}));
router.post("/timetable-models", wrap(async (req, res) => {
  res.status(req.body.id ? 200 : 201).json({ data: await service.saveTimetableModel(req) });
}));
router.post("/timetable-models/:id/duplicate", wrap(async (req, res) => {
  const source = await service.one(req, "timetable-models", req.params.id);
  const payload = { ...source, ...req.body, id: undefined, title: undefined, version: undefined };
  res.status(201).json({ data: await service.createRecord(req, "timetable-models", payload) });
}));
router.delete("/timetable-models/:id", wrap(async (req, res) => {
  res.json(await service.removeRecord(req, "timetable-models", req.params.id));
}));
router.post("/timetables/generate", wrap(async (req, res) => {
  res.status(201).json({ data: await service.generateTimetable(req) });
}));
router.get("/timetables/restrictions", wrap(async (req, res) => {
  const ids = String(req.query.classGroupIds || "").split(",").filter(Boolean);
  const assigned = await service.records(req, "timetables");
  const slots = assigned.flatMap((item) => item.slots || []).filter((slot) =>
    !ids.length || ids.includes(String(slot.classGroupId)));
  res.json({ data: { conflicts: service.conflicts(slots), maxTeacherSlotsPerDay: 6, requireRoom: true } });
}));
router.post("/timetables/publish", wrap(async (req, res) => {
  const ids = new Set((req.body.slotIds || []).map(String));
  const timetables = await service.records(req, "timetables");
  const selected = timetables.filter((item) => (item.slots || []).some((slot) => ids.has(String(slot.id))));
  if (!selected.length) throw service.error(404, "RESOURCE_NOT_FOUND", "Nenhum horário para publicar.");
  const foundConflicts = service.conflicts(selected.flatMap((item) => item.slots || [])
    .filter((slot) => ids.has(String(slot.id))));
  if (foundConflicts.length) throw service.error(409, "TIMETABLE_CONFLICT", "Resolva os conflitos antes de publicar.");
  for (const item of selected) {
    await service.updateRecord(req, "timetables", item.id, {
      status: "published",
      slots: item.slots.map((slot) => ids.has(String(slot.id)) ? { ...slot, status: "published" } : slot),
    }, "publish");
  }
  res.json({ success: true, data: { published: ids.size, conflicts: [] } });
}));

router.get("/secretariats/:kind/dashboard", wrap(async (req, res) => {
  if (!["general", "pedagogical"].includes(req.params.kind)) throw service.error(404, "RESOURCE_NOT_FOUND", "Secretaria inválida.");
  const kind = req.params.kind;
  const pending = await service.records(req, kind === "general" ? "enrollment-online" : "grade-extraordinary-requests", {
    status: kind === "general" ? "pending_validation" : "pendente",
  });
  res.json({ data: {
    kind, capabilities: kind === "general"
      ? ["students", "enrollment", "documents", "guardians", "transfers"]
      : ["classes", "subjects", "teachers", "timetables", "grades", "reports"],
    pending,
  } });
}));

router.post("/enrollment-online", wrap(async (req, res) => {
  const required = ["studentName", "studentDocument", "guardianName", "contact", "academicLevel", "academicYearId"];
  const missing = required.filter((field) => !req.body?.[field]);
  if (missing.length) throw Object.assign(service.error(400, "VALIDATION_REQUIRED", "Campos obrigatórios em falta."), { fields: missing });
  if (!Array.isArray(req.body.documents) || !req.body.documents.length) throw service.error(400, "VALIDATION_REQUIRED", "Documentos obrigatórios em falta.");
  res.status(201).json({ data: await service.createRecord(req, "enrollment-online", {
    ...req.body, title: req.body.studentName,
  }, "pending_validation") });
}));
router.post("/enrollment-online/:id/:decision(validate|reject|correction|confirm)", wrap(async (req, res) => {
  const statuses = { validate: "approved", reject: "rejected", correction: "corrections_required", confirm: "awaiting_payment" };
  const item = await service.updateRecord(req, "enrollment-online", req.params.id, {
    status: statuses[req.params.decision], note: req.body.note || null,
  }, `enrollment.${req.params.decision}`);
  res.json({ data: item });
}));

module.exports = router;
