require("./Functions/ChatMessageSocket");
require("./Functions/LessonFeedbacks");
require("./Functions/ContentCommentAndReply");
require("./Functions/ContactMessages");
 
const { joinSocketRooms } = require("../Controllers/Auditory");
const { get } = require("./GetSocketIo");

const io = get(); 

io.on("connection", (socket) => {
  // O cliente deve emitir algo como:
  // socket.emit("join", { user: req.session.user })
  // OU passar apenas os IDs

  socket.on("join", () => {
    const sessionUser = {
      eduall_user_session_curentinstitute: socket.data.auth?.instituteCode,
      eduall_user_session_ID: socket.data.auth?.userId,
    };

    joinSocketRooms(io, socket, sessionUser);
  });

  socket.on("leave", () => {
    try {
      const inst = socket.data.auth?.instituteCode;
      const uid = socket.data.auth?.userId;

      if (inst) socket.leave(`inst:${inst}`);
      if (uid) socket.leave(`user:${uid}`);
    } catch (err) {
      console.error("Erro ao sair das salas:", err);
    }
  });
});
