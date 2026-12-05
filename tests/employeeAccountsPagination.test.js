"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");

test("rota paginada de funcionários está registada antes das rotas dinâmicas", () => {
  const routes = fs.readFileSync(path.join(root, "routes/index.js"), "utf8");
  const pageRoute = routes.indexOf(
    'router.get("/eduallemployees/page/get", VerifyToken, GetEmployeesPage);'
  );
  const dynamicRoute = routes.indexOf(
    'router.get("/eduallsinglemployee/get/:ID", VerifyToken,  GetSingleEmployee);'
  );
  assert.notEqual(pageRoute, -1);
  assert.ok(pageRoute < dynamicRoute);
});

test("listagem de funcionários devolve paginação e identifica conta ativa", () => {
  const controller = fs.readFileSync(path.join(root, "Controllers/Employees.js"), "utf8");
  assert.match(controller, /has_active_account/);
  assert.match(controller, /totalPages:\s*Math\.max\(1, Math\.ceil\(total \/ limit\)\)/);
});

test("listagem de contas usa a instituição da sessão e devolve metadados", () => {
  const controller = fs.readFileSync(path.join(root, "Controllers/InstituteAccounts.js"), "utf8");
  assert.match(controller, /eduall_user_session_curentinstitute/);
  assert.match(controller, /data:\s*rows \|\| \[\]/);
  assert.match(controller, /totalPages:\s*Math\.max\(1, Math\.ceil\(total \/ limit\)\)/);
});
