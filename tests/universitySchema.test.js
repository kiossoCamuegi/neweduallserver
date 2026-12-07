"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { catalog, reuse } = require("../university/schema/catalog");
const {
  bootstrapUniversitySchema,
  LOCK_NAME,
} = require("../university/schema/bootstrap");

function mockDatabase() {
  const tables = new Set();
  const columns = new Map();
  const indexes = new Map();
  const versions = new Map();
  const sql = [];

  const runner = async (_res, statement, params = [], isSelect) => {
    sql.push(statement);
    if (/SELECT DATABASE\(\)/i.test(statement)) return [{ database_name: "test" }];
    if (/GET_LOCK/i.test(statement)) return [{ acquired: 1 }];
    if (/RELEASE_LOCK/i.test(statement)) return [{ released: 1 }];
    if (/FROM INFORMATION_SCHEMA\.TABLES/i.test(statement)) {
      return tables.has(params[0]) ? [{ present: 1 }] : [];
    }
    if (/FROM INFORMATION_SCHEMA\.COLUMNS/i.test(statement)) {
      const present = columns.get(params[0])?.has(params[1]);
      return present ? [{ present: 1 }] : [];
    }
    if (/FROM INFORMATION_SCHEMA\.STATISTICS/i.test(statement)) {
      const present = indexes.get(params[0])?.has(params[1]);
      return present ? [{ present: 1 }] : [];
    }
    if (/^CREATE TABLE/i.test(statement)) {
      const table = statement.match(/CREATE TABLE `([^`]+)`/i)[1];
      tables.add(table);
      const set = new Set([...statement.matchAll(/`([a-z0-9_]+)`\s+(?:BIGINT|INT|VARCHAR|CHAR|JSON|DATETIME|DATE|TEXT|LONGTEXT|DECIMAL|TINYINT)/gi)]
        .map((match) => match[1]));
      columns.set(table, set);
      return { affectedRows: 0 };
    }
    if (/^ALTER TABLE/i.test(statement)) {
      const table = statement.match(/ALTER TABLE `([^`]+)`/i)[1];
      const column = statement.match(/ADD COLUMN `([^`]+)`/i)[1];
      const set = columns.get(table) || new Set();
      set.add(column);
      columns.set(table, set);
      return { affectedRows: 0 };
    }
    if (/^CREATE INDEX/i.test(statement)) {
      const [, name, table] = statement.match(/CREATE INDEX `([^`]+)` ON `([^`]+)`/i);
      const set = indexes.get(table) || new Set();
      set.add(name);
      indexes.set(table, set);
      return { affectedRows: 0 };
    }
    if (/FROM eduall_schema_versions/i.test(statement)) {
      const row = versions.get(`${params[0]}:${params[1]}`);
      return row ? [row] : [];
    }
    if (/INSERT INTO eduall_schema_versions/i.test(statement)) {
      versions.set(`${params[0]}:${params[1]}`, {
        ed_checksum: params[3],
        ed_step_name: params[2],
      });
      return { insertId: params[1], affectedRows: 1 };
    }
    assert.fail(`Unhandled ${isSelect ? "select" : "write"}: ${statement}`);
  };

  // Canonical legacy tables are prerequisites, not created by university bootstrap.
  [
    "eduall_teacher_subjects",
    "eduall_teacher_classes",
    "eduall_teacher_timings",
    "eduall_semester_notes",
    "eduall_faculty",
    "eduall_library_books",
    "eduall_library_racks",
    "eduall_institutes",
  ].forEach((table) => tables.add(table));
  columns.set("eduall_teacher_subjects", new Set(["ed_tch_subject_institute_code", "ed_tch_subject_teacher_code"]));
  columns.set("eduall_teacher_classes", new Set());
  columns.set("eduall_teacher_timings", new Set(["ed_tch_timing_institute_code", "ed_tch_timing_teacher_code"]));
  columns.set("eduall_semester_notes", new Set());
  columns.set("eduall_faculty", new Set());
  columns.set("eduall_library_books", new Set());
  columns.set("eduall_library_racks", new Set());
  columns.set("eduall_institutes", new Set(["ed_institute_code", "ed_institute_type"]));
  return { runner, sql, tables, versions };
}

test("catalog has stable versions and never creates duplicated core concepts", () => {
  assert.deepEqual(catalog.map((step) => step.version), [...catalog.keys()].map((i) => i + 1));
  assert.equal(new Set(catalog.map((step) => step.checksum)).size, catalog.length);

  const created = catalog.flatMap((step) =>
    step.operations.filter((operation) => operation.kind === "createTable")
      .map((operation) => operation.table));
  assert.equal(new Set(created).size, created.length, "catalog contains duplicate CREATE TABLE operations");
  const forbidden = [
    "eduall_students",
    "eduall_employees",
    "eduall_courses",
    "eduall_class",
    "eduall_faculty",
    "eduall_subjects",
    "eduall_teacher_subjects",
    "eduall_teacher_classes",
    "eduall_teacher_timings",
    "eduall_timing",
    "eduall_semesters",
    "eduall_university_faculties",
  ];
  forbidden.forEach((table) => assert.ok(!created.includes(table), `${table} was duplicated`));
  assert.equal(reuse.faculties, "eduall_faculty");
  assert.equal(reuse.semesters, "eduall_semester_notes");
  assert.ok(reuse.projects.includes("eduall_task_and_projects"));
});

test("bootstrap applies every version once, uses a lock, and is rerunnable", async () => {
  const db = mockDatabase();

  const first = await bootstrapUniversitySchema({ ExecuteQuery: db.runner, lockTimeoutSeconds: 2 });
  const second = await bootstrapUniversitySchema({ ExecuteQuery: db.runner, lockTimeoutSeconds: 2 });

  assert.equal(first.results.filter((result) => result.status === "applied").length, catalog.length);
  assert.ok(second.results.every((result) => result.status === "already-applied"));
  assert.equal(db.sql.filter((statement) => statement.includes(`GET_LOCK('${LOCK_NAME}'`) || statement.includes("GET_LOCK(?, ?)")).length, 2);
  assert.equal(db.sql.filter((statement) => statement.includes(`RELEASE_LOCK`)).length, 2);
  assert.equal(
    db.sql.filter((statement) => /^CREATE TABLE `eduall_library_exemplares`/i.test(statement)).length,
    1
  );
});

test("bootstrap refuses to create a missing canonical legacy table", async () => {
  const db = mockDatabase();
  db.tables.delete("eduall_faculty");
  await assert.rejects(
    bootstrapUniversitySchema({ ExecuteQuery: db.runner }),
    /refusing to duplicate/
  );
});

test("bootstrap detects version drift without executing newer DDL", async () => {
  const db = mockDatabase();
  db.versions.set("university-schema:4", {
    ed_checksum: "0".repeat(64),
    ed_step_name: "temporal-columns-on-canonical-academics",
  });
  await assert.rejects(
    bootstrapUniversitySchema({ ExecuteQuery: db.runner }),
    /Schema drift/
  );
});
