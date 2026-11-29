"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("migração de produção exige comando, alvo e backup recente", () => {
  const source = read("scripts/migrateTenantFoundation.js");
  const packageJson = JSON.parse(read("package.json"));

  assert.match(source, /--allow-production/);
  assert.match(source, /ALLOW_TENANT_MIGRATE_HOST_TARGET/);
  assert.match(source, /TENANT_MIGRATION_BACKUP/);
  assert.match(source, /assertRecentFullBackup\(\)/);
  assert.match(source, /ed_institute_code VARCHAR\(255\)/);
  assert.match(source, /MAX\(CHAR_LENGTH\(ed_institute_code\)\)/);
  assert.match(source, /alignTenantTableCollations/);
  assert.match(source, /utf8mb4_general_ci/);
  assert.match(source, /backfillPrimaryDomains/);
  assert.match(source, /TENANT_PRIMARY_DOMAIN/);
  assert.match(packageJson.scripts["tenant:migrate:production"], /--allow-production/);
  assert.match(packageJson.scripts["tenant:rollback:production"], /--allow-production/);
});
