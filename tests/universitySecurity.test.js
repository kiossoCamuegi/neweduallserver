"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scopeTenantSql } = require("../repositories/tenantSqlScope");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("tenant SQL scoping fails closed and preserves parameter placeholders", () => {
  const missing = scopeTenantSql("SELECT * FROM eduall_students WHERE ed_student_id = ?", "");
  assert.equal(missing.reason, "TENANT_REQUIRED");
  const scoped = scopeTenantSql(
    "UPDATE eduall_students s SET ed_student_name = ? WHERE s.ed_student_id = ?",
    "ESCOLA-A"
  );
  assert.match(scoped.sql, /s\.ed_student_institute_code = 'ESCOLA-A'/);
  assert.equal((scoped.sql.match(/\?/g) || []).length, 2);
});

test("university projects enforce project ownership on management operations", () => {
  const source = read("university/projects/service.js");
  assert.match(source, /assertProjectAccess\(ctx, req\.params\.id, \{ manage: true \}\)/);
  assert.match(source, /ed_task_and_project_added_by/);
  assert.match(source, /ed_task_and_project_member_code = \?/);
});

test("legacy websocket rejects missing authentication and does not broadcast private chat", () => {
  assert.match(read("Sockets/socketTenantAuth.js"), /SOCKET_TOKEN_REQUIRED/);
  const legacy = read("Sockets/Functions/ChatMessageSocket.js");
  assert.doesNotMatch(legacy, /socketIO\.emit/);
  assert.doesNotMatch(legacy, /SELECT \*/);
});

test("uploads are limited, allowlisted and assigned random names", () => {
  const source = read("Controllers/FilesStorage.js");
  assert.match(source, /limits:\s*\{ fileSize:/);
  assert.match(source, /fileFilter/);
  assert.match(source, /randomBytes/);
});

test("CSV export neutralizes spreadsheet formulas", () => {
  const source = read("university/services/domain.js");
  assert.ok(source.includes("/^[\\t\\r ]*[=+\\-@]/"));
  assert.ok(source.includes("text = `'${text}`"));
});
