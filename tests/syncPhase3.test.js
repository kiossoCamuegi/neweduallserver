"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { decodeCursor, encodeCursor } = require("../sync/cursor");
const { createOfflineVerifier, verifyOfflineVerifier } = require("../sync/offlineVerifier");
const { pagedDownload } = require("../sync/service");

test("cursor is opaque and rejects malformed values", () => {
  const cursor = encodeCursor({ v: 1, positions: { classes: { id: 10 } } });
  assert.deepEqual(decodeCursor(cursor).positions.classes, { id: 10 });
  assert.throws(() => decodeCursor("not-json"), { code: "SYNC_CURSOR_INVALID" });
});

test("offline verifier authenticates locally without exposing the password", async () => {
  const verifier = await createOfflineVerifier("secret password");
  assert.equal(verifier.algorithm, "scrypt");
  assert.equal(await verifyOfflineVerifier("secret password", verifier), true);
  assert.equal(await verifyOfflineVerifier("wrong", verifier), false);
  assert.equal(JSON.stringify(verifier).includes("secret password"), false);
});

test("bootstrap derives tenant at repository boundary and filters denied entities", async () => {
  const calls = [];
  const repository = {
    async pageEntity(call) {
      calls.push(call);
      return [{
        ed_institute_id: 4,
        ed_institute_code: call.tenantId,
        ed_institute_deleted: 0,
        ed_institute_registerDate: "2026-01-01 00:00:00",
      }, {
        ed_institute_id: 5,
        ed_institute_code: call.tenantId,
        ed_institute_deleted: 1,
        ed_institute_registerDate: "2026-01-02 00:00:00",
      }];
    },
  };
  const access = {
    ed_user_access_permissions_json: JSON.stringify({
      modules: { pedagogy: { enabled: false, actions: {}, menus: {} } },
    }),
  };
  const result = await pagedDownload({
    repository,
    tenantId: "school-from-token",
    permissionContext: { access },
    limit: 10,
  });
  assert.equal(calls.length, 1);
  assert.ok(calls.every((call) => call.tenantId === "school-from-token"));
  assert.deepEqual(result.rows.map((row) => row.id), [4, 5]);
  assert.equal(result.rows[1].deleted, true);
  assert.equal(result.rows[1].data, undefined);
});

test("pull requires stable timestamp and id position", async () => {
  const repository = {
    async pageEntity(call) {
      assert.deepEqual(call.after, { timestamp: "2026-02-01 12:00:00", id: 9 });
      assert.equal(call.incremental, true);
      return [];
    },
  };
  const cursor = encodeCursor({
    v: 1,
    positions: { schools: { timestamp: "2026-02-01 12:00:00", id: 9 } },
  });
  await pagedDownload({
    repository,
    tenantId: "school-a",
    permissionContext: { access: null },
    cursor,
    incremental: true,
  });
});
