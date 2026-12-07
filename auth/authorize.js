"use strict";

function auditDenial(req, reason, policy = {}) {
  console.warn("[authorization-denied]", {
    requestId: req.requestId || null,
    tenantId:
      req.tenantContext?.instituteCode
      || req.tenant?.instituteCode
      || req.session?.user?.eduall_user_session_curentinstitute
      || null,
    userId:
      req.user?.cr_usercode
      || req.session?.user?.eduall_user_session_ID
      || null,
    deviceId: req.get?.("x-device-id") || req.headers?.["x-device-id"] || null,
    route: `${req.method || "?"} ${req.originalUrl || req.url || "?"}`,
    reason,
    module: policy.module || policy.app || null,
    action: policy.action || null,
  });
}

function forbidden(res, moduleId = "authorization", action = "access") {
  return res.status(403).json({
    code: "FORBIDDEN",
    module: moduleId,
    action,
  });
}

function deny(req, res, policy, reason) {
  auditDenial(req, reason, policy);
  return forbidden(
    res,
    policy.module || policy.app || policy.access || "authorization",
    policy.action || "access"
  );
}

function allows(context, moduleId, action) {
  const { permissionActionAllowed } = require("./accessPermissions");
  return Boolean(
    context?.access
    && permissionActionAllowed(context.access, moduleId, action)
  );
}

function requirePermission(moduleId, action) {
  return (req, res, next) => {
    const policy = { module: moduleId, action };
    if (allows(req.permissionContext, moduleId, action)) return next();
    return deny(req, res, policy, "PERMISSION_DENIED");
  };
}

function requireAnyPermission(permissions) {
  return (req, res, next) => {
    if (permissions.some(([moduleId, action]) => (
      allows(req.permissionContext, moduleId, action)
    ))) return next();
    return deny(
      req,
      res,
      { module: permissions.map(([moduleId]) => moduleId).join("|"), action: "any" },
      "PERMISSION_DENIED"
    );
  };
}

function requireOwnerOrPermission(owner, moduleId, action) {
  return (req, res, next) => {
    const userId = Number(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID);
    const resourceOwnerId = Number(typeof owner === "function" ? owner(req) : owner);
    if (userId && resourceOwnerId === userId) return next();
    return requirePermission(moduleId, action)(req, res, next);
  };
}

module.exports = {
  auditDenial,
  deny,
  forbidden,
  requireAnyPermission,
  requireOwnerOrPermission,
  requirePermission,
};
