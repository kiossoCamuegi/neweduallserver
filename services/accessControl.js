"use strict";

const { DATABASE } = require("../config/Database");
const {
  MODULE_ACCESS_COLUMNS,
  matchRoutePermission,
} = require("../config/routePermissionPolicies");
const {
  normalizeModuleId,
  permissionActionAllowed,
  permissionMenuActionAllowed,
} = require("../auth/accessPermissions");
const { auditDenial, deny } = require("../auth/authorize");

const ACCESS_CACHE_TTL_MS = Math.max(
  0,
  Number.parseInt(process.env.PERMISSIONS_CACHE_TTL_S || "60", 10) * 1000
);
const accessCache = new Map();

function cacheKey(userId, instituteCode) {
  return `${instituteCode}:${userId}`;
}

function clearAccessCache(userId, instituteCode) {
  if (userId && instituteCode) {
    accessCache.delete(cacheKey(Number(userId), instituteCode));
    return;
  }
  accessCache.clear();
}

async function loadAccess(userId, instituteCode) {
  const numericUserId = Number(userId);
  const tenant = String(instituteCode || "").trim();
  if (!numericUserId || !tenant) return null;

  const key = cacheKey(numericUserId, tenant);
  const cached = accessCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const [accessRows] = await DATABASE.query(
    `SELECT ua.*
       FROM eduall_system_accounts sa
       INNER JOIN eduall_user_access ua
         ON ua.ed_user_access_usercode = sa.ed_system_account_id
        AND ua.ed_user_access_institute_code = sa.ed_system_account_institute_code
      WHERE sa.ed_system_account_userid = ?
        AND sa.ed_system_account_institute_code = ?
        AND sa.ed_system_account_deleted = 0
        AND COALESCE(sa.ed_system_account_app_type, '') = ''
      LIMIT 1`,
    [numericUserId, tenant]
  );
  const [appRows] = await DATABASE.query(
    `SELECT DISTINCT ed_system_account_app_type AS appType
       FROM eduall_system_accounts
      WHERE ed_system_account_userid = ?
        AND ed_system_account_institute_code = ?
        AND ed_system_account_deleted = 0
        AND ed_system_account_app_type IS NOT NULL`,
    [numericUserId, tenant]
  );

  const value = {
    access: accessRows?.[0] || null,
    apps: new Set(appRows.map((row) => String(row.appType))),
  };
  accessCache.set(key, {
    value,
    expiresAt: Date.now() + ACCESS_CACHE_TTL_MS,
  });
  if (accessCache.size > 2_000) {
    accessCache.delete(accessCache.keys().next().value);
  }
  return value;
}

function permissionDenied(res, policy) {
  return require("../auth/authorize").forbidden(
    res,
    policy.module || policy.app || policy.access,
    policy.action
  );
}

async function authorizeRouteAccess(req, res) {
  const policy = matchRoutePermission(req.method, req.originalUrl || req.path);
  if (!policy) {
    const missingPolicy = { access: "authorization", action: "access" };
    return deny(req, res, missingPolicy, "ROUTE_POLICY_MISSING");
  }

  if (policy.access === "self" || policy.access === "authenticated") {
    req.permissionContext = { policy };
    return true;
  }

  const userId = Number(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID);
  const instituteCode = String(
    req.tenantContext?.instituteCode || req.tenant?.instituteCode
  );
  const context = await loadAccess(userId, instituteCode);

  if (policy.access === "app") {
    if (context?.apps?.has(policy.app)) {
      req.permissionContext = { policy, ...context };
      return true;
    }
    return deny(req, res, policy, "APP_ACCESS_DENIED");
  }

  const moduleId = normalizeModuleId(policy.module);
  const column = MODULE_ACCESS_COLUMNS[moduleId];
  const legacySettingsAccess = moduleId === "settings"
    && Number(context?.access?.ed_user_access_administration) === 1;
  const moduleAllowed = Boolean(column)
    && (Number(context?.access?.[column]) === 1 || legacySettingsAccess);
  const menuId = String(req.get?.("X-Eduall-Permission-Page") || "").trim();
  const requestedAction = String(req.get?.("X-Eduall-Permission-Action") || policy.action);
  if (
    moduleAllowed
    && permissionActionAllowed(context?.access, moduleId, requestedAction)
    && permissionMenuActionAllowed(context?.access, moduleId, menuId, requestedAction)
  ) {
    req.permissionContext = { policy, ...context };
    return true;
  }

  return deny(req, res, policy, "MODULE_ACCESS_DENIED");
}

module.exports = {
  ACCESS_CACHE_TTL_MS,
  authorizeRouteAccess,
  clearAccessCache,
  loadAccess,
};
