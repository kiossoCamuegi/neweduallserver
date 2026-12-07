"use strict";

process.env.NODE_ENV = "test";
const test = require("node:test");
const assert = require("node:assert/strict");
const domain = require("../university/services/domain");

function context(rows = {}) {
  const calls = [];
  const req = {
    tenantContext: { instituteCode: "TENANT-A", userId: 7 },
    user: { cr_usercode: 7 },
    query: {},
    body: {},
    app: { get: () => null },
    get: () => "",
  };
  req.universityExecuteQuery = async (_res, sql, params, select) => {
    calls.push({ sql, params, select });
    if (/^SELECT \* FROM eduall_university_records/.test(sql)) return rows.select || [];
    if (/FROM eduall_university_records WHERE/.test(sql) && /SELECT COUNT/.test(sql)) return [{ total: rows.total || 0 }];
    if (/^SELECT \* FROM eduall_university_audit/.test(sql)) return rows.audit || [];
    if (/^INSERT INTO eduall_university_records/.test(sql)) return { insertId: 42, affectedRows: 1 };
    if (/^INSERT INTO eduall_university_(?:audit|outbox)/.test(sql)) return { insertId: 1, affectedRows: 1 };
    if (/^UPDATE eduall_university_records/.test(sql)) return { affectedRows: rows.affectedRows ?? 1 };
    throw new Error(`Unhandled mock SQL: ${sql}`);
  };
  return { req, calls };
}

test("extension CRUD is tenant-scoped, parameterized and audited", async () => {
  const { req, calls } = context();
  req.get = (name) => name === "Idempotency-Key" ? "idem-1" : "";
  const created = await domain.create(req, "curriculum-plans", { title: "Plano A", academicYearId: 2026 });
  assert.equal(created.data.id, 42);
  const createCall = calls.find((call) => call.sql.startsWith("INSERT INTO eduall_university_records"));
  assert.equal(createCall.params[0], "TENANT-A");
  assert.ok(createCall.params.every((value) => value === null || typeof value !== "object"));
  assert.ok(calls.some((call) => call.sql.startsWith("INSERT INTO eduall_university_audit")));
  assert.ok(calls.some((call) => call.sql.startsWith("INSERT INTO eduall_university_outbox")));
});

test("list clamps pagination and keeps tenant and year filters", async () => {
  const { req, calls } = context({ select: [], total: 0 });
  req.query = { page: "99999999", limit: "1000", q: "mat", academicYearId: "8" };
  const result = await domain.list(req, "curriculum-plans");
  assert.deepEqual(result.meta, { page: 1000000, limit: 100, total: 0, hasMore: false });
  const select = calls[0];
  assert.equal(select.params[0], "TENANT-A");
  assert.equal(select.params[1], "curriculum-plans");
  assert.ok(select.params.includes("8"));
  assert.equal(select.sql.includes("mat"), false);
});

test("optimistic update rejects stale versions and update preserves audit history", async () => {
  const row = {
    ed_id: 9, ed_resource: "academic-requests", ed_code: null, ed_title: "Pedido",
    ed_status: "submitted", ed_academic_year_id: 4, ed_payload: JSON.stringify({ title: "Pedido" }),
    ed_created_at: "2026-01-01", ed_version: 2,
  };
  const stale = context({ select: [row] });
  await assert.rejects(domain.update(stale.req, "academic-requests", 9, { version: 1 }), (error) => error.code === "VERSION_CONFLICT");
  const current = context({ select: [row] });
  current.req.get = (name) => name === "X-Change-Reason" ? "correção" : "";
  const updated = await domain.update(current.req, "academic-requests", 9, { version: 2, status: "approved" });
  assert.equal(updated.data.version, 3);
  assert.ok(current.calls.some((call) => call.sql.startsWith("UPDATE eduall_university_records")));
});

test("legacy resources are read-only through this domain API", async () => {
  const { req } = context();
  await assert.rejects(domain.create(req, "students", {}), (error) => error.code === "READ_ONLY_LEGACY_RESOURCE");
  await assert.rejects(domain.remove(req, "courses", 1), (error) => error.code === "READ_ONLY_LEGACY_RESOURCE");
});

test("extension records require a non-blank title at the API boundary", async () => {
  const { req } = context();
  await assert.rejects(
    domain.create(req, "curriculum-plans", { title: "   " }),
    (error) => error.code === "VALIDATION_REQUIRED" && error.fields?.field === "title"
  );
});
