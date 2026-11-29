"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("expõe endpoints paginados e resumo para estudantes", () => {
  const routes = read("routes/index.js");
  const controller = read("Controllers/Students.js");

  assert.match(routes, /eduallstudents\/page\/get\/.*GetStudentsPage/);
  assert.match(routes, /eduallstudents\/summary\/get\/.*GetStudentsSummary/);
  assert.match(controller, /LIMIT \$\{limit\} OFFSET \$\{offset\}/);
  assert.match(controller, /Math\.min\(requestedLimit, 100\)/);
  assert.match(controller, /ed_student_enrollments: history/);
});

test("mantém compatibilidade com bases antigas sem colunas de transferência", () => {
  const controller = read("Controllers/Students.js");

  assert.match(controller, /OPTIONAL_STUDENT_COLUMNS/);
  assert.match(controller, /optionalStudentSelect\(optionalColumns\)/);
  assert.match(controller, /NULL AS ed_student_transfer_date/);
});
