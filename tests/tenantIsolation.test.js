"use strict";

process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const tenantQuery = require("../repositories/tenantQuery");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("helper falha sem tenant e deteta query sem filtro", () => {
  assert.equal(tenantQuery.tenantCodeFromContext({}), "");
  assert.equal(
    tenantQuery.referencedTenantTable("SELECT * FROM eduall_faculty WHERE ed_faculty_id = ?")?.[1],
    "ed_faculty_institute_code"
  );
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
});
