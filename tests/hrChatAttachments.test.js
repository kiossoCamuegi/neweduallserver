"use strict";

process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  safeChatMediaPath,
  validateUploadedChatFile,
} = require("../hr/chatMedia");

test("caminho do anexo não permite traversal", () => {
  assert.equal(safeChatMediaPath("../../etc/passwd"), null);
  assert.equal(safeChatMediaPath("/absolute/file.png"), null);
  assert.ok(safeChatMediaPath("escola-a/hr-chat/1/file.png"));
});

test("valida imagem pela assinatura real", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "eduall-chat-"));
  const image = path.join(directory, "valid.png");
  const fake = path.join(directory, "fake.png");
  fs.writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fs.writeFileSync(fake, Buffer.from("MZ executable"));
  assert.equal(validateUploadedChatFile({ path: image, mimetype: "image/png" }).ok, true);
  assert.equal(validateUploadedChatFile({ path: fake, mimetype: "image/png" }).ok, false);
  fs.rmSync(directory, { recursive: true, force: true });
});

test("rotas de anexos exigem sessão, tenant e pertença à conversa", () => {
  const routes = fs.readFileSync(path.resolve(__dirname, "../routes/HrWorkspace.js"), "utf8");
  const service = fs.readFileSync(path.resolve(__dirname, "../hr/service.js"), "utf8");
  assert.match(routes, /router\.use\(VerifyToken\)/);
  assert.match(routes, /chat\/attachments\/:id/);
  assert.match(routes, /X-Content-Type-Options", "nosniff"/);
  assert.match(service, /ed_hr_chat_participant_user_id = \?/);
});
