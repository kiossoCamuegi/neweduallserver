"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  SyncOperationError,
  processOperation,
  pushOperations,
  registerSyncOperation,
} = require("../services/syncOperations");

function connection() {
  const processed = new Map();
  let commits = 0;
  let rollbacks = 0;
  return {
    processed,
    async beginTransaction() {},
    async commit() { commits += 1; },
    async rollback() { rollbacks += 1; },
    release() {},
    stats: () => ({ commits, rollbacks }),
    async query(sql, params) {
      if (sql.startsWith("SELECT resultJson")) {
        const saved = processed.get(params[0]);
        return [saved && saved.schoolId === params[1] ? [{ resultJson: saved.resultJson }] : []];
      }
      if (sql.startsWith("INSERT INTO processed_ops")) {
        processed.set(params[0], { schoolId: params[1], resultJson: params[3] });
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

test("processed operation is replayed without applying it twice", async () => {
  const conn = connection();
  let applied = 0;
  const unregister = registerSyncOperation("students", {
    authorize: async () => true,
    apply: async () => ({ status: "ok", record: { id: 7 }, applied: ++applied }),
  });
  const operation = { opId: "op-1", entity: "students", rowId: 7, type: "update" };
  const context = { schoolId: "S1", userId: 5 };
  await processOperation(conn, operation, context);
  const replay = await processOperation(conn, operation, context);
  unregister();
  assert.equal(applied, 1);
  assert.equal(replay.duplicate, true);
});

test("tenant and permission checks reject before apply", async () => {
  const conn = connection();
  let applied = 0;
  const unregister = registerSyncOperation("students", {
    authorize: async () => false,
    apply: async () => { applied += 1; },
  });
  await assert.rejects(
    processOperation(conn, { opId: "op-t", entity: "students", rowId: 1, type: "update", schoolId: "S2" },
      { schoolId: "S1", userId: 5 }),
    (error) => error.code === "TENANT_MISMATCH"
  );
  await assert.rejects(
    processOperation(conn, { opId: "op-p", entity: "students", rowId: 1, type: "update" },
      { schoolId: "S1", userId: 5 }),
    (error) => error.code === "FORBIDDEN"
  );
  unregister();
  assert.equal(applied, 0);
});

test("push keeps rejected operations isolated and continues the batch", async () => {
  const conn = connection();
  const pool = { getConnection: async () => conn };
  const unregister = registerSyncOperation("students", {
    authorize: async () => true,
    apply: async (op) => {
      if (op.rowId === 1) throw new SyncOperationError("VALIDATION_FAILED", { field: "name" });
      return { opId: op.opId, status: "ok" };
    },
  });
  const results = await pushOperations(pool, [
    { opId: "op-a", entity: "students", rowId: 1, type: "update" },
    { opId: "op-b", entity: "students", rowId: 2, type: "update" },
  ], { schoolId: "S1", userId: 5 });
  unregister();
  assert.equal(results[0].status, "rejected");
  assert.equal(results[1].status, "ok");
  assert.deepEqual(conn.stats(), { commits: 1, rollbacks: 1 });
});
