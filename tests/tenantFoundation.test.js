"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  hostToTenantSlug,
  isValidTenantSlug,
  normalizeHost,
  normalizeTenantSlug,
} = require("../middleware/tenantResolverUtils");
const { removeResourceIds } = require("../middleware/AdminTenantRedirect");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const env = { NODE_ENV: "development", TENANT_BASE_DOMAINS: "localhost,edu.io" };

test("normaliza slugs sem acentos e resolve colisões de caracteres", () => {
  assert.equal(normalizeTenantSlug("Escola São João"), "escola-sao-joao");
  assert.equal(normalizeTenantSlug("  A__B  "), "a-b");
});

test("normaliza host sem porta e punycode", () => {
  assert.equal(normalizeHost("ESCOLA-A.LocalHost:3000"), "escola-a.localhost");
});

test("resolve subdomínios de tenants e rejeita labels reservados", () => {
  assert.equal(hostToTenantSlug("escola-a.localhost:3000", env), "escola-a");
  assert.equal(hostToTenantSlug("escola-b.edu.io", env), "escola-b");
  assert.equal(hostToTenantSlug("api.edu.io", env), null);
  assert.equal(hostToTenantSlug("localhost", env), null);
  assert.equal(isValidTenantSlug("www"), false);
  assert.equal(isValidTenantSlug("escola-a"), true);
});

test("migração é idempotente, reversível e não apaga colunas", () => {
  const up = read("migrations/051_multitenant_foundation.up.sql");
  const down = read("migrations/051_multitenant_foundation.down.sql");
  const runner = read("scripts/migrateTenantFoundation.js");
  assert.match(up, /CREATE TABLE IF NOT EXISTS eduall_institute_domains/);
  assert.match(up, /CREATE TABLE IF NOT EXISTS eduall_institute_branding/);
  assert.match(runner, /tableColumns\(connection, "eduall_institutes"\)/);
  assert.match(runner, /CREATE_BACKUP|createBackup/);
  assert.match(runner, /const dryRun = !apply && !rollback/);
  assert.doesNotMatch(down, /DROP TABLE/);
  assert.match(down, /Nenhum|renomeadas|mantidas/);
  assert.match(runner, /RENAME TABLE/);
});

test("seed de desenvolvimento exige opt-in e cria dois tenants distintos", () => {
  const seed = read("scripts/seedDevelopmentTenants.js");
  assert.match(seed, /SEED_DEV_TENANTS !== "1"/);
  assert.match(seed, /slug: "escola-a"/);
  assert.match(seed, /slug: "escola-b"/);
  assert.match(seed, /BEGIN|beginTransaction/);
  assert.match(seed, /rollback/);
});

test("redirect de escola remove IDs de recursos mas preserva a secção", () => {
  assert.equal(removeResourceIds("/admin/alunos/123"), "/admin/alunos");
  assert.equal(
    removeResourceIds("/admin/alunos/550e8400-e29b-41d4-a716-446655440000"),
    "/admin/alunos"
  );
  assert.equal(removeResourceIds("/students"), "/students");
});
