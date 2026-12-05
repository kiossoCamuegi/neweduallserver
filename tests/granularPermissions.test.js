"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const catalog = require("../config/accessMenuCatalog.generated.json");
const {
  permissionActionAllowed,
  permissionsToLegacyColumns,
  sanitizePermissions,
} = require("../auth/accessPermissions");
const { matchRoutePermission } = require("../config/routePermissionPolicies");

const routesSource = fs.readFileSync(
  path.resolve(__dirname, "../routes/index.js"),
  "utf8"
);

test("o catálogo cobre os menus do dashboard e não expõe Administração", () => {
  assert.ok(catalog.menus.length >= 190);
  assert.deepEqual(
    catalog.modules.map((module) => module.id).sort(),
    ["finance", "institute", "library", "pedagogy", "secretary", "settings", "transport"]
  );
  assert.equal(catalog.menus.some((menu) => menu.module === "admin"), false);
  assert.ok(catalog.menus.some((menu) => menu.module === "secretary"));
});

test("saneia permissões e garante Ver quando outra ação é concedida", () => {
  const permissions = sanitizePermissions({
    modules: {
      secretary: {
        enabled: true,
        role: "custom",
        actions: { edit: true },
        menus: {
          "/students": { edit: true },
        },
      },
    },
  });
  assert.equal(permissions.modules.secretary.enabled, true);
  assert.equal(permissions.modules.secretary.menus["/students"].view, true);
  assert.equal(permissions.modules.secretary.menus["/students"].edit, true);
  assert.equal(permissions.modules.secretary.actions.edit, true);
});

test("preserva menus novos enviados pelo catálogo automático do frontend", () => {
  const permissions = sanitizePermissions({
    modules: {
      secretary: {
        enabled: true,
        role: "custom",
        actions: { view: true, create: true },
        menus: {
          "/novo-menu-futuro": { view: true, create: true },
        },
      },
    },
  });
  assert.equal(permissions.modules.secretary.menus["/novo-menu-futuro"].view, true);
  assert.equal(permissions.modules.secretary.menus["/novo-menu-futuro"].create, true);
});

test("o backend bloqueia ações não concedidas", () => {
  const serialized = JSON.stringify(sanitizePermissions({
    modules: {
      finance: {
        enabled: true,
        actions: { view: true, edit: true },
        menus: {
          "/feespayments": { view: true, edit: true },
        },
      },
    },
  }));
  const access = { ed_user_access_permissions_json: serialized };
  assert.equal(permissionActionAllowed(access, "finance", "read"), true);
  assert.equal(permissionActionAllowed(access, "finance", "edit"), true);
  assert.equal(permissionActionAllowed(access, "finance", "delete"), false);
});

test("as rotas antigas de Administração passam para Configurações", () => {
  assert.equal(
    matchRoutePermission("GET", "/eduallinstituteuseraccounts/page/get").module,
    "settings"
  );
  assert.equal(
    matchRoutePermission("PUT", "/eduallupdatedashboardaccess/update/10").module,
    "settings"
  );
});

test("as colunas legadas são derivadas do JSON granular", () => {
  const columns = permissionsToLegacyColumns(sanitizePermissions({
    modules: {
      settings: { enabled: true, actions: { view: true } },
      finance: { enabled: false },
    },
  }));
  assert.equal(columns.ed_user_access_configuration, 1);
  assert.equal(columns.ed_user_access_finances, 0);
  assert.equal(columns.ed_user_access_administration, 0);
});

test("catálogo e atualização granular estão registados no router autenticado", () => {
  assert.match(
    routesSource,
    /router\.get\('\/api\/access-control\/catalog', VerifyToken, GetAccessMenuCatalog\)/
  );
  assert.match(
    routesSource,
    /router\.put\('\/api\/access-control\/accounts\/:id', VerifyToken, UpdateAccountPermissions\)/
  );
});
