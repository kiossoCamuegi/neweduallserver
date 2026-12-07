"use strict";

const jwt = require("jsonwebtoken");
const { requireUserTenantAccess } = require("../auth/tenantAccess");

function socketTenantAuth(io) {
  io.use(async (socket, next) => {
    const token = String(socket.handshake.auth?.accessToken || "").trim();
    if (!token) {
      return next(new Error("SOCKET_TOKEN_REQUIRED"));
    }

    try {
      const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
      const userId = Number(decoded.cr_usercode);
      const instituteCode = String(
        decoded.tenantId || decoded.cr_institutecode || ""
      ).trim();
      if (!userId || !instituteCode) {
        throw new Error("SOCKET_TENANT_CONTEXT_MISSING");
      }
      const access = await requireUserTenantAccess(userId, instituteCode);
      socket.data.auth = {
        userId,
        instituteCode: access.instituteCode,
      };
      return next();
    } catch (error) {
      return next(new Error(error.code || "SOCKET_TENANT_ACCESS_DENIED"));
    }
  });

  io.on("connection", (socket) => {
    const auth = socket.data.auth;
    if (!auth?.userId || !auth?.instituteCode) return;
    socket.join(`inst:${auth.instituteCode}`);
    socket.join(`user:${auth.userId}`);
  });
}

module.exports = socketTenantAuth;
