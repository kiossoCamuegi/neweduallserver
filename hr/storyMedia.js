"use strict";

const fs = require("fs");
const path = require("path");
const multer = require("multer");
const root = () => path.resolve(process.env.HR_STORY_MEDIA_DIR || path.join(__dirname, "..", "files", "hr-stories"));
function safeStoryMediaPath(value) {
  const key = String(value || "").replace(/\\/g, "/");
  if (!key || key.startsWith("/") || key.includes("..") || path.isAbsolute(value)) return null;
  const target = path.resolve(root(), ...key.split("/"));
  return target.startsWith(root() + path.sep) ? target : null;
}
function mediaFilter(_req, file, callback) {
  const allowed = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|audio\/(mpeg|wav|ogg))$/;
  return allowed.test(file.mimetype)
    ? callback(null, true)
    : callback(Object.assign(new Error("Tipo de anexo não suportado."), { status: 415 }));
}
const uploadStoryMedia = multer({ dest: root(), limits: { files: 10, fileSize: 100 * 1024 * 1024 }, fileFilter: mediaFilter }).fields([{ name: "media", maxCount: 8 }, { name: "poster", maxCount: 8 }, { name: "music", maxCount: 1 }]);
function storyAttachments(files = {}) {
  return Object.entries(files).flatMap(([field, list]) => list.map((file) => ({ ...file, field })));
}
async function validateStoryUploadedFiles(files = []) {
  if (!files.length) throw Object.assign(new Error("Selecione um ficheiro."), { status: 422 });
  for (const file of files) {
    const bytes = fs.readFileSync(file.path);
    const validImage = /^image\//.test(file.mimetype) && (
      (file.mimetype === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8)
      || (file.mimetype === "image/png" && bytes.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71])))
      || (file.mimetype === "image/gif" && /^GIF8/.test(bytes.subarray(0, 4).toString()))
      || (file.mimetype === "image/webp" && bytes.subarray(0, 4).toString() === "RIFF")
    );
    const validMedia = !/^image\//.test(file.mimetype) && bytes.length >= 8
      && (bytes.subarray(4, 8).toString() === "ftyp"
        || bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))
        || bytes.subarray(0, 4).toString() === "RIFF"
        || bytes.subarray(0, 3).equals(Buffer.from([73, 68, 51]))
        || bytes.subarray(0, 4).toString() === "OggS");
    if (!validImage && !validMedia) throw Object.assign(new Error("Conteúdo do anexo inválido."), { status: 415 });
  }
  return true;
}
function removeUploadedFiles(files = {}) { for (const file of storyAttachments(files)) fs.rmSync(file.path, { force: true }); }
module.exports = { uploadStoryMedia, storyAttachments, validateStoryUploadedFiles, removeUploadedFiles, safeStoryMediaPath };
