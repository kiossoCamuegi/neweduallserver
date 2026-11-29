"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { isAdminRequest, isRootOrReservedHost } = require("../middleware/tenantResolverUtils");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("distingue pedidos administrativos de páginas públicas", () => {
  assert.equal(isAdminRequest({ path: "/admin/alunos" }), true);
  assert.equal(isAdminRequest({ path: "/Dashboard" }), true);
  assert.equal(isAdminRequest({ path: "/students/123" }), true);
  assert.equal(isAdminRequest({ path: "/login" }), false);
  assert.equal(isAdminRequest({ path: "/WorkSpaces" }), false);
});

test("reconhece loopback como host raiz", () => {
  assert.equal(isRootOrReservedHost("127.0.0.1"), true);
  assert.equal(isRootOrReservedHost("::1"), true);
  assert.equal(isRootOrReservedHost("localhost"), true);
});

test("resolver respeita Host primeiro e query apenas em desenvolvimento", () => {
  const source = read("middleware/ResolveTenant.js");
  assert.match(source, /findTenantByHost\(host\)/);
  assert.match(source, /process\.env\.NODE_ENV !== "production" && !admin/);
  assert.match(source, /isRootOrReservedHost\(host\)/);
  assert.match(source, /row\.tenantStatus !== "active"/);
  assert.match(source, /status: state/);
  assert.match(source, /status: "inactive"/);
  assert.match(source, /status: "error"/);
});

test("contexto público expõe apenas branding e nunca SELECT *", () => {
  const source = read("Controllers/TenantContext.js");
  assert.match(source, /Vary", "Host"/);
  assert.match(source, /ETag/);
  assert.match(source, /branding: resolution\.branding/);
  assert.doesNotMatch(source, /SELECT \*/);
});

