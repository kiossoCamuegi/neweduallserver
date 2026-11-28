"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { safeReturnTo } = require("../auth/returnTo");

test("returnTo aceita apenas caminho interno", () => {
  assert.equal(safeReturnTo("/rh/ferias?mes=12#aprovacoes"), "/rh/ferias?mes=12#aprovacoes");
  for (const value of [
    "//evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "/\\evil.example",
    "%2F%2Fevil.example",
    "/login",
  ]) {
    assert.equal(safeReturnTo(value), null);
  }
});
