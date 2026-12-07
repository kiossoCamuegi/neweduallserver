"use strict";

const express = require("express");
const { randomUUID } = require("node:crypto");
const VerifyToken = require("../middleware/VerifyToken");
const { authorize } = require("../university/middleware");
const { errorHandler, fail } = require("../university/errors");
const { getUniversityChildRouters } = require("../university/routerRegistry");
const service = require("../university/services/domain");
const { schemaFor } = require("../university/resourceSchemas");
const RequireHigherEducationInstitution = require("../middleware/RequireHigherEducationInstitution");

const router = express.Router();

router.use((req, res, next) => {
  req.correlationId = String(req.get?.("X-Correlation-ID") || randomUUID()).slice(0, 36);
  res.set("X-Correlation-ID", req.correlationId);
  next();
});
router.use(VerifyToken);
router.use(RequireHigherEducationInstitution());
router.use(require("./EducationRequirements"));
router.get("/status", (req, res) => res.json({
  success: true,
  data: { status: "ok", profile: "higher-education", instituteCode: service.tenant(req) },
}));
router.get("/me", (req, res) => res.json({
  success: true,
  data: { userId: service.actor(req), instituteCode: service.tenant(req), capabilities: req.tenantContext?.capabilities || [] },
}));

for (const child of getUniversityChildRouters()) router.use(child.prefix, child.router);

router.get("/dashboards/executive", authorize("read"), async (req, res) => {
  try { res.json(await service.dashboard(req)); } catch (error) { errorHandler(error, req, res); }
});
router.get("/audit-logs", authorize("read"), async (req, res) => {
  try {
    const resource = String(req.query.resource || "");
    const id = String(req.query.resourceId || "");
    if (!resource) fail("VALIDATION_REQUIRED", 400, { resource: "required" });
    res.json(await service.history(req, resource, id));
  } catch (error) { errorHandler(error, req, res); }
});

router.get("/resource-schema/:resource", authorize("read"), (req, res) => {
  const schema = schemaFor(req.params.resource);
  if (!schema) fail("RESOURCE_NOT_FOUND", 404);
  res.json({ data: schema });
});

router.get("/:resource/options", authorize("read"), async (req, res) => {
  try {
    const result = await service.list(req, req.params.resource);
    res.json({ ...result, data: result.data.map((row) => ({
      value: String(row.id ?? row[Object.keys(row).find((key) => key.endsWith("_id"))] ?? ""),
      label: row.title ?? row.name ?? row.ed_name ?? row.code ?? "",
      meta: row,
    })) });
  } catch (error) { errorHandler(error, req, res); }
});
router.get("/:resource/:id/history", authorize("read"), async (req, res) => {
  try { res.json(await service.history(req, req.params.resource, req.params.id)); }
  catch (error) { errorHandler(error, req, res); }
});
router.post("/:resource/:id/:action", authorize("approve"), async (req, res) => {
  try { res.json(await service.action(req, req.params.resource, req.params.id, req.params.action)); }
  catch (error) { errorHandler(error, req, res); }
});
router.post("/:resource/export", authorize("export"), async (req, res) => {
  try {
    const csv = await service.exportCsv(req, req.params.resource);
    res.type("text/csv; charset=utf-8")
      .attachment(`${req.params.resource}.csv`)
      .send(csv);
  } catch (error) { errorHandler(error, req, res); }
});
router.get("/:resource/:id", authorize("read"), async (req, res) => {
  try { res.json(await service.detail(req, req.params.resource, req.params.id)); }
  catch (error) { errorHandler(error, req, res); }
});
router.get("/:resource", authorize("read"), async (req, res) => {
  try { res.json(await service.list(req, req.params.resource)); }
  catch (error) { errorHandler(error, req, res); }
});
router.post("/:resource", authorize("create"), async (req, res) => {
  try { res.status(201).json(await service.create(req, req.params.resource, req.body)); }
  catch (error) { errorHandler(error, req, res); }
});
router.put("/:resource/:id", authorize("update"), async (req, res) => {
  try { res.json(await service.update(req, req.params.resource, req.params.id, req.body)); }
  catch (error) { errorHandler(error, req, res); }
});
router.delete("/:resource/:id", authorize("delete"), async (req, res) => {
  try { res.json(await service.remove(req, req.params.resource, req.params.id)); }
  catch (error) { errorHandler(error, req, res); }
});

module.exports = router;
