"use strict";

const express = require("express");
const VerifyToken = require("../../middleware/VerifyToken");
const service = require("./service");

const teacherProjectsRouter = express.Router();
const projectTasksRouter = express.Router();
const projectSubmissionsRouter = express.Router();
const handle = (operation) => async (req, res, next) => {
  try {
    const data = await operation(req);
    res.json({ success: true, data });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: { code: error.code, category: error.status === 403 ? "authorization" : "validation" },
        msg: error.message,
      });
    }
    return next(error);
  }
};

teacherProjectsRouter.use(VerifyToken);
teacherProjectsRouter.get("/", handle(service.listProjects));
teacherProjectsRouter.post("/", handle(service.createProject));
teacherProjectsRouter.get("/:id", handle(service.projectById));
teacherProjectsRouter.patch("/:id", handle(service.updateProject));
teacherProjectsRouter.post("/:id/groups", handle(service.createGroup));
teacherProjectsRouter.post("/:id/tasks", handle(service.createTask));
teacherProjectsRouter.get("/:id/report", handle(service.report));

projectTasksRouter.use(VerifyToken);
projectTasksRouter.patch("/:id", handle(service.updateTask));
projectTasksRouter.get("/:id", handle(service.details));
projectTasksRouter.post("/:id/comments", handle(service.addComment));
projectTasksRouter.post("/:id/assignments", handle(service.assignTask));
projectTasksRouter.post("/:id/submissions", handle(service.submitTask));
projectTasksRouter.get("/:id/history", handle(service.history));

projectSubmissionsRouter.use(VerifyToken);
projectSubmissionsRouter.post("/:id/review", handle(service.reviewSubmission));
projectSubmissionsRouter.post("/:id/approve", handle(service.approveSubmission));

module.exports = { teacherProjectsRouter, projectTasksRouter, projectSubmissionsRouter };
