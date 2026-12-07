"use strict";

const catalog = require("../config/accessMenuCatalog.generated.json");

function executeQuery(...args) {
  return require("../Functions/ExecuteQuery")(...args);
}

const ACTIONS = new Set(catalog.actions);
const MODULES = new Map(
  catalog.modules.map((module) => [module.id, module])
);
const MENUS_BY_MODULE = catalog.menus.reduce((result, menu) => {
  const list = result.get(menu.module) || [];
  list.push(menu);
  result.set(menu.module, list);
  return result;
}, new Map());

const MODULE_ACCESS_COLUMNS = Object.freeze({
  institute: "ed_user_access_myinstitute",
  secretary: "ed_user_access_secretary",
  settings: "ed_user_access_configuration",
  finance: "ed_user_access_finances",
  pedagogy: "ed_user_access_pedagogicalarea",
  transport: "ed_user_access_transportation",
  library: "ed_user_access_library",
});

const LEGACY_SETTINGS_COLUMNS = Object.freeze([
  "ed_user_access_configuration",
  "ed_user_access_administration",
]);

let columnReady = false;

function normalizeModuleId(moduleId) {
  const normalized = String(moduleId || "").trim();
  return normalized === "admin" ? "settings" : normalized;
}

function normalizeAction(action) {
  const normalized = String(action || "").trim().toLowerCase();
  return normalized === "read" ? "view" : normalized;
}

async function ensureAccessPermissionsColumn(res, req) {
  if (columnReady) return;
  const rows = await executeQuery(
    res,
    `SELECT COUNT(*) AS total
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'eduall_user_access'
        AND COLUMN_NAME = 'ed_user_access_permissions_json'`,
    [],
    true,
    { db: "eduall_user_access", type: "select", data: req }
  );
  if (Number(rows?.[0]?.total || 0) === 0) {
    await executeQuery(
      res,
      `ALTER TABLE eduall_user_access
       ADD COLUMN ed_user_access_permissions_json LONGTEXT NULL`,
      [],
      false,
      { db: "eduall_user_access", type: "alter", data: req }
    );
  }
  columnReady = true;
}

function emptyActions() {
  return Object.fromEntries(catalog.actions.map((action) => [action, false]));
}

function normalizedActions(source) {
  return Object.fromEntries(
    catalog.actions.map((action) => [action, Boolean(source?.[action])])
  );
}

function parsePermissions(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function moduleEnabledFromLegacy(access, moduleId) {
  if (moduleId === "settings") {
    return LEGACY_SETTINGS_COLUMNS.some(
      (column) => Number(access?.[column] || 0) === 1
    );
  }
  const column = MODULE_ACCESS_COLUMNS[moduleId];
  return Boolean(column && Number(access?.[column] || 0) === 1);
}

function createLegacyPermissions(access) {
  const modules = {};
  catalog.modules.forEach((module) => {
    const enabled = moduleEnabledFromLegacy(access, module.id);
    modules[module.id] = {
      enabled,
      role: enabled ? "manager" : "custom",
      actions: Object.fromEntries(
        catalog.actions.map((action) => [action, enabled])
      ),
      menus: Object.fromEntries(
        (MENUS_BY_MODULE.get(module.id) || []).map((menu) => [
          menu.id,
          Object.fromEntries(
            catalog.actions.map((action) => [action, enabled])
          ),
        ])
      ),
    };
  });
  return { version: 1, modules };
}

function sanitizePermissions(input, access = null) {
  const source = parsePermissions(input) || createLegacyPermissions(access);
  const modules = {};
  catalog.modules.forEach((module) => {
    const raw = source.modules?.[module.id] || {};
    const actions = normalizedActions(raw.actions);
    const menus = {};
    const knownMenuIds = new Set(
      (MENUS_BY_MODULE.get(module.id) || []).map((menu) => menu.id)
    );
    Object.keys(raw.menus || {}).forEach((menuId) => {
      if (
        /^\/[a-zA-Z0-9_:/.-]{1,240}$/.test(menuId)
        && !knownMenuIds.has(menuId)
      ) {
        knownMenuIds.add(menuId);
      }
    });
    knownMenuIds.forEach((menuId) => {
      const menuActions = normalizedActions(raw.menus?.[menuId]);
      if (menuActions.view || Object.values(menuActions).some(Boolean)) {
        menuActions.view = true;
      }
      catalog.actions.forEach((action) => {
        if (menuActions[action]) actions[action] = true;
      });
      menus[menuId] = menuActions;
    });
    modules[module.id] = {
      enabled: Boolean(raw.enabled),
      role: typeof raw.role === "string" ? raw.role.slice(0, 32) : "custom",
      actions,
      menus,
    };
  });
  return { version: 1, modules };
}

function getGranularPermissions(access) {
  const parsed = parsePermissions(access?.ed_user_access_permissions_json);
  return parsed?.modules ? sanitizePermissions(parsed) : null;
}

function permissionActionAllowed(access, moduleId, action) {
  const permissions = getGranularPermissions(access);
  if (!permissions) return true;
  const normalizedModule = normalizeModuleId(moduleId);
  const modulePermissions = permissions.modules[normalizedModule];
  if (!modulePermissions?.enabled) return false;
  return Boolean(modulePermissions.actions?.[normalizeAction(action)]);
}

function permissionMenuActionAllowed(access, moduleId, menuId, action) {
  const permissions = getGranularPermissions(access);
  if (!permissions || !menuId) return true;
  const menu = permissions.modules[normalizeModuleId(moduleId)]?.menus?.[menuId];
  if (!menu) return false;
  return Boolean(menu[normalizeAction(action)]);
}

function permissionsToLegacyColumns(permissions) {
  const normalized = sanitizePermissions(permissions);
  const values = {};
  Object.entries(MODULE_ACCESS_COLUMNS).forEach(([moduleId, column]) => {
    values[column] = normalized.modules[moduleId]?.enabled ? 1 : 0;
  });
  values.ed_user_access_administration = 0;
  return values;
}

function serializePermissions(permissions, access = null) {
  return JSON.stringify(sanitizePermissions(permissions, access));
}

function getAccessMenuCatalog() {
  return catalog;
}

module.exports = {
  ACTIONS,
  MODULE_ACCESS_COLUMNS,
  ensureAccessPermissionsColumn,
  getAccessMenuCatalog,
  getGranularPermissions,
  normalizeAction,
  normalizeModuleId,
  permissionActionAllowed,
  permissionMenuActionAllowed,
  permissionsToLegacyColumns,
  sanitizePermissions,
  serializePermissions,
};
