const { HTTPApp, SharedSocketSession, SocketCors } = require('../app');
const SOCKET_IO = require('socket.io')(HTTPApp, SocketCors);
const jwt = require("jsonwebtoken");
const { requireUserTenantAccess } = require("../auth/tenantAccess");

 
let io;
module.exports = {
  init(server) {
    const { Server } = require("socket.io");
    io = new Server(server, {
      cors: { origin: true, credentials: true }
    });
    io.use(async (socket, next) => {
      const token = String(socket.handshake.auth?.accessToken || "").trim();
      if (!token) {
        socket.data.auth = null;
        return next();
      }
      try {
        const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
        const userId = Number(decoded.cr_usercode);
        const instituteCode = String(decoded.tenantId || decoded.cr_institutecode || "");
        if (!userId || !instituteCode) {
          throw new Error("Token sem utilizador ou tenant.");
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
      const { userId, instituteCode } = socket.data.auth || {};
      if (instituteCode) socket.join(`inst:${instituteCode}`);
      if (userId) socket.join(`user:${userId}`);
      socket.on("join", () => {
        const auth = socket.data.auth;
        if (!auth?.instituteCode || !auth?.userId) return;
        socket.join(`inst:${auth.instituteCode}`);
        socket.join(`user:${auth.userId}`);
      });
      socket.on("leave", () => {
        const auth = socket.data.auth;
        if (!auth?.instituteCode || !auth?.userId) return;
        socket.leave(`inst:${auth.instituteCode}`);
        socket.leave(`user:${auth.userId}`);
      });
    });
    return io;
  },
  get() { return io; },
  to(room) { return io.to(room); },
  emitTo(room, event, data) { return io.to(room).emit(event, data); },
  SOCKET_IO
};
