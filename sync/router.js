"use strict";

const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { getManifest } = require("./scopeManifest");
const { pagedDownload } = require("./service");
const repository = require("./onlineRepository");
const { auditSync } = require("./audit");
const { createOfflineVerifier } = require("./offlineVerifier");
const { loadAccess } = require("../services/accessControl");
const { sanitizePermissions } = require("../auth/accessPermissions");
const { DATABASE } = require("../config/Database");
const { installManifestOperations, pushOperations } = require("../services/syncOperations");
const { entities: syncEntities } = require("./scopeManifest");

installManifestOperations(syncEntities);

const router = express.Router();
const offlineUsersLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number.parseInt(process.env.SYNC_OFFLINE_USERS_RATE_LIMIT || "12", 10),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `${req.user?.tenantId || ""}:${req.user?.cr_usercode || req.ip}`,
  handler: (req, res) => res.status(429).json({
    success: false,
    code: "RATE_LIMITED",
    msg: "Demasiados pedidos de contas offline. Tente novamente mais tarde.",
  }),
});

function tenantId(req) {
  const tenant = req.user?.tenantId || req.user?.cr_institutecode;
  if (!tenant || req.tenant?.instituteCode && req.tenant.instituteCode !== tenant) {
    const error = new Error("A sessão não possui uma escola válida.");
    error.status = 403;
    error.code = "TENANT_SESSION_MISMATCH";
    throw error;
  }
  return String(tenant);
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.use(asyncRoute(async (req, res, next) => {
  const schoolId = tenantId(req);
  const context = await loadAccess(Number(req.user?.cr_usercode), schoolId);
  req.permissionContext = { ...(req.permissionContext || {}), ...context };
  next();
}));

router.get("/scope", (req, res) => {
  tenantId(req);
  auditSync(req, "scope");
  res.json({ serverTime: new Date().toISOString(), ...getManifest() });
});

router.get("/status", (req, res) => {
  tenantId(req);
  res.json({
    schemaVersion: process.env.SYNC_SCHEMA_VERSION || "1",
    scopeVersion: getManifest().version,
    serverTime: new Date().toISOString(),
    offlineAccessDays: Number.parseInt(process.env.OFFLINE_ACCESS_DAYS || "30", 10),
    limits: {
      pageSize: 1000,
      fileBytes: Number.parseInt(process.env.MAX_FILE_BYTES || "104857600", 10),
    },
  });
});

for (const endpoint of ["bootstrap", "pull"]) {
  router.get(`/${endpoint}`, asyncRoute(async (req, res) => {
    if (endpoint === "pull" && !req.query.cursor) {
      return res.status(400).json({ success: false, code: "SYNC_CURSOR_REQUIRED" });
    }
    const response = await pagedDownload({
      repository,
      tenantId: tenantId(req),
      permissionContext: req.permissionContext,
      cursor: req.query.cursor,
      limit: req.query.limit,
      incremental: endpoint === "pull",
    });
    auditSync(req, endpoint, { rows: response.rows.length, hasMore: response.hasMore });
    return res.json(response);
  }));
}

router.get("/offline-users", offlineUsersLimiter, asyncRoute(async (req, res) => {
  const schoolId = tenantId(req);
  const accounts = await repository.listOfflineAccounts(schoolId);
  const users = await Promise.all(accounts.map(async (account) => {
    const verifier = await repository.getVerifier(account.id, schoolId);
    return {
      id: account.id,
      accountId: account.accountId,
      name: account.name,
      email: account.email,
      picture: account.picture,
      active: Number(account.active) === 1,
      locale: req.tenant?.language || "pt-PT",
      offlineVerifier: verifier,
      permissions: sanitizePermissions(account.ed_user_access_permissions_json, account),
    };
  }));

  router.post("/push", asyncRoute(async (req, res) => {
    const operations = req.body?.operations;
    if (!Array.isArray(operations) || operations.length < 1 || operations.length > 500) {
      return res.status(400).json({ success: false, code: "SYNC_OPERATIONS_INVALID", params: {} });
    }
    const schoolId = tenantId(req);
    const userId = Number(req.user?.cr_usercode);
    if (!userId) return res.status(403).json({ success: false, code: "SYNC_CONTEXT_MISSING", params: {} });
    const results = await pushOperations(DATABASE, operations, {
      schoolId,
      userId,
      request: req,
      permissions: req.permissionContext,
    });
    auditSync(req, "push", {
      operations: operations.length,
      conflicts: results.filter((result) => result.status === "conflict").length,
      rejected: results.filter((result) => result.status === "rejected").length,
    });
    return res.json({ success: true, results });
  }));
  auditSync(req, "offline-users", { users: users.length });
  res.json({
    schoolId,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + Number(process.env.OFFLINE_ACCESS_DAYS || 30) * 86400000).toISOString(),
    users,
  });
}));

router.post("/offline-users/enroll", offlineUsersLimiter, asyncRoute(async (req, res) => {
  const schoolId = tenantId(req);
  const userId = Number(req.user?.cr_usercode);
  const password = String(req.body?.password || "");
  if (!password) return res.status(400).json({ code: "PASSWORD_REQUIRED" });
  const passwordHash = await repository.getAccountHash(userId, schoolId);
  if (!passwordHash || !await bcrypt.compare(password, passwordHash)) {
    auditSync(req, "offline-verifier-enroll-denied");
    return res.status(401).json({ code: "INVALID_CREDENTIALS" });
  }
  const verifier = await createOfflineVerifier(password);
  await repository.saveVerifier(userId, schoolId, verifier);
  auditSync(req, "offline-verifier-enroll");
  res.status(201).json({ ok: true, algorithm: verifier.algorithm });
}));

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number(error.status) || 500;
  if (status >= 500) console.error("[sync]", error);
  return res.status(status).json({
    success: false,
    code: error.code || "SYNC_FAILED",
    msg: status >= 500 ? "Não foi possível concluir a sincronização." : error.message,
    requestId: req.requestId,
  });
});

module.exports = router;
