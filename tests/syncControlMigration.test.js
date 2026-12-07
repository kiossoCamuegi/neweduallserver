const assert = require("node:assert/strict");
const test = require("node:test");
const { buildAlterPlan, isDirectTenantColumn, quoteIdentifier } = require("../scripts/migrateSyncControlColumns");

test("plans only missing additive control columns for tenant-scoped tables", () => {
  const plan = buildAlterPlan([
    { Field: "id", Key: "PRI" },
    { Field: "ed_institute_code", Key: "" },
    { Field: "version", Key: "" },
  ], new Set(), "eduall_example");

  assert.equal(plan.length, 3);
  assert.match(plan[0], /ADD COLUMN `deletedAt` DATETIME/);
  assert.match(plan[1], /ADD COLUMN `clientId` CHAR\(36\)/);
  assert.match(plan[2], /UNIQUE INDEX/);
});

test("does not infer unscoped tables unless explicitly requested", () => {
  assert.deepEqual(buildAlterPlan([{ Field: "id", Key: "PRI" }], new Set(), "global_table"), []);
  assert.equal(buildAlterPlan(
    [{ Field: "id", Key: "PRI" }],
    new Set(["global_table"]),
    "global_table"
  ).length, 4);
});

test("protects migration identifiers and recognizes supported tenant columns", () => {
  assert.equal(quoteIdentifier("eduall_students"), "`eduall_students`");
  assert.throws(() => quoteIdentifier("bad`name"), /Unsafe SQL/);
  assert.equal(isDirectTenantColumn("ed_student_institute_code"), true);
  assert.equal(isDirectTenantColumn("schoolId"), true);
  assert.equal(isDirectTenantColumn("unrelated"), false);
});
