"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  escapeHtml,
  operationLog,
  redactSensitive,
  requireDebugToken,
  safeLogText,
} = require("../utils/safeLogging");

const serverRoot = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(serverRoot, file), "utf8");

test("sensitive financial and PII payload fields never reach serialized logs", () => {
  const payload = {
    client: {
      name: "Maria Segredo",
      email: "maria@example.test",
      fiscal_id: "123456789",
      address: "Rua Privada 10",
    },
    payment: { token: "secret-token", card_number: "4111111111111111", amount: 1250 },
    apiKey: "super-secret-api-key",
  };

  const logged = safeLogText(payload);
  for (const secret of [
    "Maria Segredo",
    "maria@example.test",
    "123456789",
    "Rua Privada 10",
    "secret-token",
    "4111111111111111",
    "super-secret-api-key",
  ]) {
    assert.doesNotMatch(logged, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(logged, /REDACTED/);
});

test("provider operation logs are allowlisted metadata", () => {
  assert.deepEqual(
    JSON.parse(operationLog("invoice.fetch.complete", { status: 200, durationMs: 42.4 })),
    { operation: "invoice.fetch.complete", status: "200", durationMs: 42 }
  );
});

test("log rendering escapes active HTML after redaction", () => {
  const raw = '<img src=x onerror="alert(1)"> maria@example.test';
  const rendered = escapeHtml(safeLogText(redactSensitive(raw)));
  assert.match(rendered, /&lt;img/);
  assert.match(rendered, /REDACTED_EMAIL/);
  assert.doesNotMatch(rendered, /<img|maria@example\.test/);
});

test("admin log access requires its own debug header", () => {
  const oldToken = process.env.DEBUG_TOKEN;
  process.env.DEBUG_TOKEN = "debug-secret";
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json() {} };
  let next = false;
  requireDebugToken({ query: { token: "debug-secret" }, get: () => undefined }, response, () => { next = true; });
  assert.equal(response.statusCode, 403);
  assert.equal(next, false);
  requireDebugToken({ get: () => "debug-secret" }, response, () => { next = true; });
  assert.equal(next, true);
  process.env.DEBUG_TOKEN = oldToken;
});

test("VENDUS and financial loggers do not serialize provider payloads or responses", () => {
  const vendus = read("Functions/VENDUS.js");
  const registryLogger = read("Controllers/logger.js");
  assert.doesNotMatch(vendus, /JSON\.stringify\((?:payload|data|response)/);
  assert.doesNotMatch(vendus, /apiKey\.substring|logPayload\([^)]*payload|sucess = /);
  assert.doesNotMatch(registryLogger, /invoiceData\.(?:number|total|id)/);
  assert.doesNotMatch(registryLogger, /console\.(?:log|warn|error)\([^)]*(?:studentName|studentCode)/s);
});

test("admin log route escapes each rendered line and has no URL token link", () => {
  const app = read("app.js");
  const route = app.slice(app.indexOf('app.get("/admin/logs"'), app.indexOf("// ================== routes/index"));
  assert.match(route, /requireDebugToken/);
  assert.match(route, /escapeHtml/);
  assert.match(route, /Cache-Control.*no-store/);
  assert.doesNotMatch(app, /admin\/logs\?token=/);
});
