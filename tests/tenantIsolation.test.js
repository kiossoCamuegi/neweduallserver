"use strict";

process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const tenantQuery = require("../repositories/tenantQuery");
const { scopeTenantSql } = require("../repositories/tenantSqlScope");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("helper falha sem tenant e deteta query sem filtro", () => {
  assert.equal(tenantQuery.tenantCodeFromContext({}), "");
  assert.equal(
    tenantQuery.referencedTenantTable("SELECT * FROM eduall_faculty WHERE ed_faculty_id = ?")?.[1],
    "ed_faculty_institute_code"
  );
});

test("executor envolve tabelas tenant em leituras e escritas por ID", () => {
  const read = scopeTenantSql(
    "SELECT s.ed_student_name, c.ed_class_title FROM eduall_students s "
      + "LEFT JOIN eduall_class c ON c.ed_class_id = s.ed_student_class "
      + "WHERE s.ed_student_id = ?",
    "DEV-ESCOLA-A"
  );
  assert.equal(read.scoped, true);
  assert.match(read.sql, /FROM \(SELECT \* FROM eduall_students WHERE ed_student_institute_code = 'DEV-ESCOLA-A'\) AS s/);
  assert.match(read.sql, /JOIN \(SELECT \* FROM eduall_class WHERE ed_class_institute_code = 'DEV-ESCOLA-A'\) AS c/);

  const write = scopeTenantSql(
    "UPDATE eduall_students s SET ed_student_class = ? WHERE s.ed_student_id = ? OR s.ed_student_code = ?",
    "DEV-ESCOLA-A"
  );
  assert.equal(write.scoped, true);
  assert.match(write.sql, /WHERE \(s\.ed_student_institute_code = 'DEV-ESCOLA-A'\) AND \(s\.ed_student_id = \? OR s\.ed_student_code = \?\)/);
});

test("controllers de maior risco filtram operações por instituto", () => {
  for (const file of ["Controllers/Faculties.js", "Controllers/FinesStudents.js"]) {
    const source = read(file);
    assert.match(source, /tenantQuery/);
    assert.match(source, /institute_code\s*=\s*\?/);
  }
});

test("inventário classifica todas as rotas", () => {
  const inventory = JSON.parse(read("docs/tenant-route-inventory.json"));
  assert.ok(inventory.total >= 900);
  assert.equal(inventory.routes.some((route) => route.policy === "undeclared"), false);
  assert.ok(inventory.summary.verifiedByTest > 0);
  assert.equal(
    inventory.routes.some((route) => route.verifiedByTest && !route.policyDeclared),
    false
  );
});

test("auditoria de queries não tem candidatos por classificar", () => {
  const audit = JSON.parse(read("docs/tenant-query-audit.json"));
  assert.equal(audit.summary.unclassified, 0);
  assert.equal(audit.summary.pendingCorrections, 0);
  assert.equal(
    audit.violations.every((item) => (
      ["tenant-safe", "corrigir", "falso_positivo", "global"].includes(item.classification)
    )),
    true
  );
});
