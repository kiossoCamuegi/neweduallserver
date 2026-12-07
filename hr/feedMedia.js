"use strict";

const fs = require("fs");
const path = require("path");
const multer = require("multer");
const { storage } = require("../storage");
const root = () => path.resolve(process.env.HR_FEED_MEDIA_DIR || path.join(__dirname, "..", "files", "hr-feed"));
function mediaFilter(_req, file, callback) {
  const allowed = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|application\/pdf)$/;
  return allowed.test(file.mimetype)
    ? callback(null, true)
    : callback(Object.assign(new Error("Tipo de anexo não suportado."), { status: 415 }));
}
const uploadFeedMedia = multer({ dest: root(), limits: { files: 6, fileSize: 30 * 1024 * 1024 }, fileFilter: mediaFilter }).array("media", 6);
function safeMediaPath(value) {
  const key = String(value || "").replace(/\\/g, "/");
  if (!key || key.startsWith("/") || key.includes("..") || path.isAbsolute(value)) return null;
  const absolute = path.resolve(root(), ...key.split("/"));
  return absolute.startsWith(root() + path.sep) ? absolute : null;
}
function removeUploadedFiles(collection) {
  const files = Array.isArray(collection) ? collection : collection ? Object.values(collection).flat() : [];
  for (const file of files) if (file?.path) fs.rmSync(file.path, { force: true });
}
async function validateUploadedFiles(files = []) {
  if ((files || []).length > 6) throw Object.assign(new Error("Demasiados anexos."), { status: 422, code: "HR_FEED_MEDIA_LIMIT" });
  for (const file of files || []) {
    const bytes = fs.readFileSync(file.path);
    const known = file.mimetype === "application/pdf" ? bytes.subarray(0, 5).toString() === "%PDF-"
      : file.mimetype === "image/png" ? bytes.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))
      : file.mimetype === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8
      : file.mimetype === "image/gif" ? /^GIF8/.test(bytes.subarray(0, 4).toString())
      : file.mimetype === "image/webp" ? bytes.subarray(0, 4).toString() === "RIFF"
      : file.mimetype.startsWith("video/") ? bytes.subarray(4, 8).toString() === "ftyp" || bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))
      : false;
    if (!known) throw Object.assign(new Error("Conteúdo do anexo inválido."), { status: 415 });
  }
  return true;
}
async function persistUploadedFeed(files = {}, metadata, ctx) {
  const flat = Array.isArray(files) ? files : Object.values(files || {}).flat();
  return Promise.all(flat.map(async (file, index) => {
    const storageKey = `${ctx.instituteCode}/hr-feed/${ctx.userId}/${Date.now()}-${index}-${path.basename(file.filename)}`;
    await storage.save(fs.readFileSync(file.path), storageKey);
    return { name: path.basename(file.originalname), mime: file.mimetype, size: file.size, storageKey, type: file.mimetype.split("/")[0] };
  }));
}
async function removeStoredAttachments(items = []) {
  await Promise.all(items.map((item) => item?.storageKey ? storage.delete(item.storageKey) : null));
}
module.exports = { uploadFeedMedia, removeUploadedFiles, removeStoredAttachments, persistUploadedFeed, validateUploadedFiles, safeMediaPath };
