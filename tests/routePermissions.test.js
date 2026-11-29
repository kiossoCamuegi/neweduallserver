"use strict";

process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  actionFor,
  matchRoutePermission,
} = require("../config/routePermissionPolicies");

test("classifica ações funcionais por método e intenção", () => {
  assert.equal(actionFor("GET", "/eduallgetinvoices/get"), "read");
  assert.equal(actionFor("GET", "/reports/export"), "export");
  assert.equal(actionFor("POST", "/payment/approve"), "approve");
  assert.equal(actionFor("PUT", "/student/delete/1"), "delete");
});

test("rotas privadas conhecidas têm módulo declarado", () => {
  assert.equal(matchRoutePermission("GET", "/eduallfeepaymentsapi/get").module, "finance");
  assert.equal(matchRoutePermission("GET", "/eduallstudents/page/get/").module, "pedagogy");
  assert.equal(matchRoutePermission("GET", "/eduallstudents/summary/get/").module, "pedagogy");
  assert.equal(matchRoutePermission("PUT", "/eduallstudentdelete/delete/1").module, "pedagogy");
  assert.equal(matchRoutePermission("GET", "/edualllibrarybooksapi/get").module, "library");
  assert.equal(matchRoutePermission("GET", "/api/hr/bootstrap").app, "hr");
});

test("rota sem regra não recebe uma política implícita", () => {
  assert.equal(matchRoutePermission("GET", "/unmapped-private-resource"), null);
});
