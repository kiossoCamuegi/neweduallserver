"use strict";

const routerRegistry = require("../routerRegistry");
const { teacherProjectsRouter, projectTasksRouter, projectSubmissionsRouter } = require("./router");

routerRegistry.registerUniversityChildRouter("/teacher-projects", teacherProjectsRouter);
routerRegistry.registerUniversityChildRouter("/project-tasks", projectTasksRouter);
routerRegistry.registerUniversityChildRouter("/project-submissions", projectSubmissionsRouter);

module.exports = { teacherProjectsRouter, projectTasksRouter, projectSubmissionsRouter };
