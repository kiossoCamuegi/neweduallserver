"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { deny, forbidden } = require("../auth/authorize");
const { isPublicRoute } = require("../auth/routeAccess");

test("a allowlist pública é exata por método e aceita parâmetros registados", () => {
  assert.equal(isPublicRoute("GET", "/health?full=1"), true);
  assert.equal(isPublicRoute("GET", "/eduallgetuserimagebyuser/get/a%40b.pt"), true);
  assert.equal(isPublicRoute("POST", "/health"), false);
  assert.equal(isPublicRoute("GET", "/unlisted"), false);
});

test("uma negação usa o contrato FORBIDDEN sem detalhes internos", () => {
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  forbidden(response, "finance", "delete");
  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, {
    code: "FORBIDDEN",
    module: "finance",
    action: "delete",
  });
});

test("negações são auditadas com escola, utilizador, rota e deviceId", () => {
  const messages = [];
  const originalWarn = console.warn;
  console.warn = (...args) => messages.push(args);
  try {
    const req = {
      method: "DELETE",
      originalUrl: "/eduallfinesdelete/delete/7",
      requestId: "request-7",
      user: { cr_usercode: 9 },
      tenantContext: { instituteCode: "ESCOLA" },
      headers: { "x-device-id": "device-1" },
    };
    const res = {
      status() { return this; },
      json() { return this; },
    };
    deny(req, res, { module: "finance", action: "delete" }, "TEST_DENIAL");
    assert.equal(messages.length, 1);
    assert.equal(messages[0][0], "[authorization-denied]");
    assert.deepEqual(messages[0][1], {
      requestId: "request-7",
      tenantId: "ESCOLA",
      userId: 9,
      deviceId: "device-1",
      route: "DELETE /eduallfinesdelete/delete/7",
      reason: "TEST_DENIAL",
      module: "finance",
      action: "delete",
    });
  } finally {
    console.warn = originalWarn;
  }
});

test("o gate universal está montado antes dos routers operacionais", () => {
  const app = fs.readFileSync(path.resolve(__dirname, "../app.js"), "utf8");
  const gate = app.indexOf("enforceRouteAuthentication(VerifyToken)");
  const indexRouter = app.indexOf('app.use(routerIndex)');
  const hrRouter = app.indexOf('app.use("/api/hr"');
  assert.ok(gate > 0);
  assert.ok(gate < indexRouter);
  assert.ok(gate < hrRouter);
});
