"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migration = fs.readFileSync(
  path.join(__dirname, "../migrations/029_university_teacher_projects.sql"), "utf8"
);
const service = fs.readFileSync(
  path.join(__dirname, "../university/projects/service.js"), "utf8"
);

test("academic projects extend canonical RH project and task tables", () => {
  assert.match(migration, /ALTER TABLE eduall_task_and_projects/);
  assert.match(migration, /ALTER TABLE tm_tasks/);
  assert.doesNotMatch(migration, /CREATE TABLE eduall_teacher_projects/i);
  assert.match(migration, /ed_academic_year_id/);
});

test("project workflows expose all required route families", () => {
  const routerSource = fs.readFileSync(
    path.join(__dirname, "../university/projects/router.js"), "utf8"
  );
  const projectRoutes = [
    'teacherProjectsRouter.post("/:id/groups"',
    'teacherProjectsRouter.post("/:id/tasks"',
    'teacherProjectsRouter.get("/:id/report"',
  ];
  const taskRoutes = [
    'projectTasksRouter.post("/:id/assignments"',
    'projectTasksRouter.post("/:id/submissions"',
    'projectTasksRouter.get("/:id/history"',
  ];
  const submissionRoutes = [
    'projectSubmissionsRouter.post("/:id/review"',
    'projectSubmissionsRouter.post("/:id/approve"',
  ];
  assert(projectRoutes.every((route) => routerSource.includes(route)));
  assert(taskRoutes.every((route) => routerSource.includes(route)));
  assert(submissionRoutes.every((route) => routerSource.includes(route)));
});

test("authorization, tenant scope, history and realtime are server enforced", () => {
  assert.match(service, /requireTeacher\(ctx\)/);
  assert.match(service, /ed_task_and_project_institute_code = \?/);
  assert.match(service, /eduall_project_history/);
  assert.match(service, /"submission:created"/);
  assert.match(service, /"comment:created"/);
  assert.match(service, /"approval:changed"/);
});
