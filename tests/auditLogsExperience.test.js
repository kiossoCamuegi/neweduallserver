"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  cleanRow,
  csvValue,
  groupRows,
  normalizeSearch,
  periodRange,
  redact,
} = require("../services/auditLogs");

test("redacts PII, credentials and connection strings", () => {
  const value = redact('email=user@example.com phone=+351 912 345 678 password="hunter2" Authorization: Bearer abc.def mysql://user:pass@host/db');
  assert.doesNotMatch(value, /user@example|912 345|hunter2|abc\.def|mysql:\/\//);
  assert.match(value, /\[REDACTED/);
});

test("normalizes simple natural language searches", () => {
  assert.deepEqual(normalizeSearch("erros de autenticação de hoje"), {
    status: "error",
    period: "today",
    terms: "autenticação",
  });
  assert.equal(normalizeSearch("operações de ontem").period, "yesterday");
});

test("builds bounded periods and cleans event details", () => {
  const now = new Date("2026-12-07T16:00:00Z");
  const range = periodRange("today", null, null, now);
  assert.equal(range.start.getHours(), 0);
  assert.equal(range.end.getTime(), now.getTime());
  const event = cleanRow({
    ed_auditory_id: 7,
    ed_auditory_action: 2,
    ed_auditory_form: "Autenticação",
    ed_auditory_description: "Atualização de token=abc123",
    ed_auditory_user_code: 44,
    ed_auditory_registerDate: "2026-12-07T15:00:00Z",
  });
  assert.equal(event.id, 7);
  assert.equal(event.actor, "Utilizador autorizado");
  assert.equal(event.status, "success");
  assert.doesNotMatch(event.description, /abc123/);
  assert.equal(event.category, "authentication");
});

test("groups related occurrences without losing event identifiers", () => {
  const rows = [
    { id: 1, origin: "Storage", status: "error", title: "Failure", description: "Timeout 504", timestamp: "2026-12-07T14:00:00Z" },
    { id: 2, origin: "Storage", status: "error", title: "Failure", description: "Timeout 503", timestamp: "2026-12-07T14:01:00Z" },
  ];
  const groups = groupRows(rows);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
  assert.deepEqual(groups[0].eventIds, [1, 2]);
});

test("protects CSV formulas and delimiters", () => {
  assert.equal(csvValue('=HYPERLINK("secret")'), '"\'=HYPERLINK(""secret"")"');
});
