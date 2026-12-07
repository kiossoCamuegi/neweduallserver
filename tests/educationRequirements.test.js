"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  conflicts,
  gradeWindowDecision,
  parse,
} = require("../services/educationRequirements");

test("grade window allows an in-scope teacher only while the effective deadline is open", async () => {
  const window = {
    id: 9, periodId: 1, startAt: "2000-01-01T00:00:00.000Z",
    endAt: "2999-01-01T00:00:00.000Z", scopeMode: "selected",
    scopes: [{ type: "professor", id: 7 }], alertDays: "7,3,1",
  };
  const req = {
    tenantContext: { instituteCode: "school-1" },
    educationExecuteQuery: async () => [Object.assign({}, {
      ed_id: window.id,
      ed_title: "1.º trimestre",
      ed_status: "active",
      ed_version: 1,
      ed_payload: JSON.stringify(window),
    })],
  };
  assert.equal((await gradeWindowDecision(req, { periodId: 1, teacherId: 7 })).allowed, true);
  assert.equal((await gradeWindowDecision(req, { periodId: 1, teacherId: 8 })).allowed, false);
});

test("timetable conflict detection covers teacher, room and class collisions", () => {
  const result = conflicts([
    { id: "a", weekday: 1, startTime: "08:00", endTime: "09:00", teacherId: 4, roomId: 2, classGroupId: 8 },
    { id: "b", weekday: 1, startTime: "08:30", endTime: "09:30", teacherId: 4, roomId: 2, classGroupId: 9 },
    { id: "c", weekday: 1, startTime: "08:45", endTime: "09:15", teacherId: 5, roomId: 3, classGroupId: 8 },
  ]);
  assert.deepEqual(result.map((item) => item.type).sort(), ["class", "room", "teacher"]);
});

test("generic records are deserialized without creating parallel domain tables", () => {
  assert.deepEqual(parse({
    ed_id: 2, ed_title: "Pedido", ed_status: "pending_validation", ed_version: 3,
    ed_payload: JSON.stringify({ studentName: "Ana" }),
  }), {
    studentName: "Ana", id: 2, title: "Pedido", status: "pending_validation", version: 3,
  });

  test("enrollment payment transitions waiting students to active in the same write flow", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../Controllers/ServicePayments.js"), "utf8");
    assert.match(source, /ed_student_awaiting_payment = 0,\s*ed_student_status = 1/);
    assert.match(source, /ed_student_awaiting_payment = 0,\s*ed_student_status = 1/);
  });
});
