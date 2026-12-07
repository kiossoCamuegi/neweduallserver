"use strict";

const { resources } = require("./resources");
const { errorHandler, fail } = require("./errors");

function normalize(input) {
  return String(input || "").toLowerCase().replace(/[^a-z0-9_.-]/g, "");
}
function granted(req, capability) {
  if (req.permissionContext?.policy) {
    const permission = normalize(req.permissionContext.policy.module || req.permissionContext.policy.app);
    if (permission && (normalize(capability).startsWith(permission)
      || permission === "pedagogy"
      || permission === "settings")) return true;
  }
  const access = req.tenantContext || {};
  const caps = new Set([
    ...(Array.isArray(access.capabilities) ? access.capabilities : []),
    ...(Array.isArray(access.permissions) ? access.permissions : []),
    ...(Array.isArray(req.user?.capabilities) ? req.user.capabilities : []),
  ].map(normalize));
  const admin = [access.role, access.roleName, req.user?.role, req.user?.cr_user_type]
    .some((role) => normalize(role) === "admin" || normalize(role) === "administrator" || normalize(role) === "superadmin");
  return admin || caps.has("*") || caps.has("university") || caps.has(normalize(capability)) || caps.has(`university.${normalize(capability)}`);
}
function authorize(action) {
  return (req, res, next) => {
    try {
      const resource = req.params.resource;
      const definition = resources[resource];
      if (!definition && resource) fail("RESOURCE_NOT_FOUND", 404);
      const capability = definition?.capability || "university";
      if (!granted(req, action === "approve" ? "university.approve" : capability)) fail("FORBIDDEN", 403);
      const methodCapability = action === "read" ? "view" : action;
      if (["create", "update", "delete", "approve", "export"].includes(action)
          && action !== "approve" && !granted(req, `university.${methodCapability}`)) {
        fail("FORBIDDEN", 403);
      }
      next();
    } catch (error) { errorHandler(error, req, res); }
  };
}
module.exports = { authorize, granted };
