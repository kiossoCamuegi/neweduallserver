"use strict";

process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const mediaDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "eduall-chat-media-"));
process.env.HR_CHAT_MEDIA_DIR = mediaDirectory;
const {
  createChatThumbnail,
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

test("gera miniatura webp e guarda dimensões da imagem", async () => {
  const sharp = require("../vendor/image-processing/node_modules/sharp");
  const storageKey = "DEV-ESCOLA-A/hr-chat/1/image.png";
  const imagePath = path.join(mediaDirectory, storageKey);
  fs.mkdirSync(path.dirname(imagePath), { recursive: true });
  await sharp({
    create: {
      width: 32,
      height: 20,
      channels: 4,
      background: { r: 20, g: 120, b: 80, alpha: 1 },
    },
  }).png().toFile(imagePath);

  const result = await createChatThumbnail({
    type: "image",
    storageKey,
  });
  assert.equal(result.width, 32);
  assert.equal(result.height, 20);
  assert.match(result.thumbnailKey, /image\.thumb\.webp$/);
  assert.equal(fs.existsSync(path.join(mediaDirectory, result.thumbnailKey)), true);
});
