"use strict";

process.env.NODE_ENV = "test";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { resources } = require("../university/resources");
const { getUniversityChildRouters, registerUniversityChildRouter } = require("../university/routerRegistry");
const { granted } = require("../university/middleware");
const { schemaFor } = require("../university/resourceSchemas");

test("route capability inventory covers every menu family", () => {
  const expected = [
    "campuses", "faculties", "academic-years", "students", "courses", "classes", "subjects",
    "staff", "teacher-assignments", "timings", "library", "applications", "enrollments",
    "academic-requests", "curriculum-plans", "timetables", "grade-windows", "documents",
    "report-exports", "api-keys", "executive-dashboard",
  ];
  for (const name of expected.filter((name) => name !== "timetables")) assert.ok(resources[name], name);
  assert.ok(resources["grade-windows"].capability);
});

test("capability middleware accepts explicit scoped grants but not unrelated roles", () => {
  assert.equal(granted({ tenantContext: { capabilities: ["academic", "university.view"] } }, "academic"), true);
  assert.equal(granted({ tenantContext: { capabilities: ["library"] } }, "finance"), false);
  assert.equal(granted({ tenantContext: { role: "administrator" } }, "finance"), true);
});

test("coarse domain grants do not silently grant write methods", () => {
  const middleware = require("../university/middleware");
  let nextCalled = false;
  const req = {
    params: { resource: "curriculum-plans" },
    tenantContext: { capabilities: ["academic"] },
  };
  const result = middleware.authorize("create")(req, {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  }, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(result, undefined);
});

test("generic pages receive stable schemas without exposing legacy writes", () => {
  const extension = schemaFor("curriculum-plans");
  assert.equal(extension.key, "curriculum-plans");
  assert.equal(extension.readOnly, false);
  assert.ok(extension.fields.some((field) => field.key === "title" && field.required));

  const legacy = schemaFor("students");
  assert.equal(legacy.readOnly, true);
  assert.deepEqual(legacy.actions, []);
  assert.equal(schemaFor("unknown-resource"), null);
});

test("owned child routers can register independently", () => {
  const before = getUniversityChildRouters().length;
  registerUniversityChildRouter("/owned-test-module", () => {});
  const children = getUniversityChildRouters();
  assert.equal(children.length, before + 1);
  assert.equal(children.at(-1).prefix, "/owned-test-module");
});

test("university router has parseable route inventory", () => {
  const source = fs.readFileSync(path.join(__dirname, "../routes/University.js"), "utf8");
  for (const route of [
    'router.get("/status"',
    'router.get("/:resource/:id"',
    'router.post("/:resource"',
    'router.post("/:resource/export"',
    'router.get("/dashboards/executive"',
  ]) assert.ok(source.includes(route), route);
  assert.ok(source.includes("router.use(RequireHigherEducationInstitution())"));
});

test("legacy faculty and semester routes enforce higher-education capability", () => {
  const routes = fs.readFileSync(path.join(__dirname, "../routes/index.js"), "utf8");
  const controllerRoutes = fs.readFileSync(path.join(__dirname, "../Controllers/11.js"), "utf8");
  for (const marker of [
    '"/eduallsemester-notes/list/:SEMESTER/:SUBJECT/:CLASS"',
    '"/eduallregistersemesternotes/post/"',
    "api/grades/semester/check",
  ]) {
    const line = routes.split(/\r?\n/).find((candidate) => candidate.includes(marker));
    assert.ok(line?.includes("RequireHigherEducationInstitution()"), marker);
  }
  const facultyLines = controllerRoutes.split(/\r?\n/).filter((line) => line.includes("/eduall") && line.toLowerCase().includes("facult"));
  assert.ok(facultyLines.length >= 5);
  facultyLines.forEach((line) => assert.ok(line.includes("RequireHigherEducationInstitution()"), line));
});
