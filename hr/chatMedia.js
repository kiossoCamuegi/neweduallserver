"use strict";

const fs = require("fs");
const path = require("path");
const multer = require("multer");

const root = () => process.env.HR_CHAT_MEDIA_DIR
  ? path.resolve(process.env.HR_CHAT_MEDIA_DIR)
  : path.resolve(__dirname, "..", "files", "hr-chat");
const allowed = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4", "audio/webm", "audio/mpeg", "application/pdf"]);

function safeChatMediaPath(value) {
  const key = String(value || "").replace(/\\/g, "/");
  if (!key || key.startsWith("/") || key.includes("..") || path.isAbsolute(value)) return null;
  const absolute = path.resolve(root(), ...key.split("/"));
  return absolute.startsWith(root() + path.sep) ? absolute : null;
}

function validateUploadedChatFile(file) {
  if (!file || !allowed.has(file.mimetype)) return { ok: false, reason: "Tipo de ficheiro não permitido." };
  if (!file.path || !fs.existsSync(file.path)) return { ok: false, reason: "Ficheiro indisponível." };
  const bytes = fs.readFileSync(file.path).subarray(0, 12);
  let valid = true;
  if (file.mimetype === "image/png") valid = bytes[0] === 0x89 && bytes.subarray(1, 4).toString() === "PNG";
  else if (file.mimetype === "image/jpeg") valid = bytes[0] === 0xff && bytes[1] === 0xd8;
  else if (file.mimetype === "image/gif") valid = /^GIF8/.test(bytes.toString());
  else if (file.mimetype === "image/webp") valid = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  else if (file.mimetype === "application/pdf") valid = bytes.toString("ascii", 0, 4) === "%PDF";
  return { ok: valid, reason: valid ? "" : "A assinatura do ficheiro não corresponde ao tipo declarado." };
}

const uploadChatMedia = multer({
  dest: root(),
  limits: { fileSize: 20 * 1024 * 1024, files: 25 },
  fileFilter(_req, file, cb) { cb(allowed.has(file.mimetype) ? null : Object.assign(new Error("Tipo de ficheiro não permitido."), { status: 415 }), allowed.has(file.mimetype)); },
}).array("media", 25);

function attachmentsFromFiles(files = []) {
  return files.map((file) => ({
    id: file.filename,
    name: path.basename(file.originalname).slice(0, 180),
    mimeType: file.mimetype,
    type: file.mimetype.startsWith("image/") ? "image" : file.mimetype.startsWith("video/") ? "video" : file.mimetype.startsWith("audio/") ? "audio" : "document",
    size: file.size,
    path: file.path,
    url: `/api/hr/chat/media/${encodeURIComponent(file.filename)}`,
    storageKey: file.filename,
  }));
}
function removeChatUploadedFiles(files = []) { for (const file of files) fs.rmSync(file.path, { force: true }); }
async function createChatThumbnail(attachment) {
  const sharp = require("../vendor/image-processing/node_modules/sharp");
  const source = safeChatMediaPath(attachment.storageKey);
  if (!source || !fs.existsSync(source)) throw new Error("Imagem não encontrada.");
  const metadata = await sharp(source).metadata();
  const thumbnailKey = attachment.storageKey.replace(/\.[^.]+$/, "") + ".thumb.webp";
  const target = safeChatMediaPath(thumbnailKey);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  await sharp(source).resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toFile(target);
  return { width: metadata.width, height: metadata.height, thumbnailKey };
}
module.exports = { uploadChatMedia, validateUploadedChatFile, attachmentsFromFiles, removeChatUploadedFiles, safeChatMediaPath, createChatThumbnail };
