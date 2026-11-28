"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const multer = require("multer");

let sharp = null;
try {
  sharp = require("../vendor/image-processing/node_modules/sharp");
} catch {}

const CHAT_MEDIA_DIR = path.resolve(
  process.env.HR_CHAT_MEDIA_DIR || path.join(__dirname, "..", "uploads", "hr-chat")
);
fs.mkdirSync(CHAT_MEDIA_DIR, { recursive: true });

const MIME_EXTENSIONS = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["video/mp4", ".mp4"],
  ["video/webm", ".webm"],
  ["video/quicktime", ".mov"],
  ["audio/mpeg", ".mp3"],
  ["audio/mp4", ".m4a"],
  ["audio/x-m4a", ".m4a"],
  ["audio/webm", ".webm"],
  ["audio/ogg", ".ogg"],
  ["audio/wav", ".wav"],
  ["application/pdf", ".pdf"],
  ["application/msword", ".doc"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  ["application/vnd.ms-excel", ".xls"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
  ["application/vnd.ms-powerpoint", ".ppt"],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"],
  ["text/plain", ".txt"],
  ["text/csv", ".csv"],
  ["application/zip", ".zip"],
  ["application/x-zip-compressed", ".zip"],
]);
const ALLOWED_EXTENSIONS = new Set(MIME_EXTENSIONS.values());
const MEDIA_EXTENSION_TYPES = new Map([
  [".jpg", "image"], [".jpeg", "image"], [".png", "image"],
  [".webp", "image"], [".gif", "image"],
  [".mp4", "video"], [".webm", "video"], [".mov", "video"],
  [".mp3", "audio"], [".m4a", "audio"], [".ogg", "audio"], [".wav", "audio"],
]);
const EXTENSION_MIMES = new Map(
  [...MIME_EXTENSIONS.entries()].map(([mime, extension]) => [extension, mime])
);

function mediaType(mimetype) {
  const mime = normalizedMimeType(mimetype);
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

function detectedMediaType(file) {
  const fromMime = mediaType(file.mimetype);
  if (fromMime !== "file") return fromMime;
  return MEDIA_EXTENSION_TYPES.get(
    path.extname(file.originalname || "").toLowerCase()
  ) || "file";
}

function normalizedMimeType(mimetype) {
  return String(mimetype || "").split(";")[0].trim().toLowerCase();
}

const storage = multer.diskStorage({
  destination: (req, _file, callback) => {
    const tenant = String(req.hr?.instituteCode || "unknown").replace(/[^a-z0-9_-]/gi, "_");
    const conversation = String(req.params?.conversationId || req.body?.conversationId || "unassigned")
      .replace(/[^a-z0-9_-]/gi, "_");
    const destination = path.join(CHAT_MEDIA_DIR, tenant, "hr-chat", conversation);
    fs.mkdirSync(destination, { recursive: true });
    callback(null, destination);
  },
  filename: (_req, file, callback) => {
    const extension = MIME_EXTENSIONS.get(normalizedMimeType(file.mimetype))
      || path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, "");
    callback(null, `${crypto.randomUUID()}${extension}`);
  },
});

const uploadChatMedia = multer({
  storage,
  limits: {
    fileSize: 20 * 1024 * 1024,
    files: 25,
    fields: 8,
  },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    if (
      !MIME_EXTENSIONS.has(normalizedMimeType(file.mimetype)) &&
      !ALLOWED_EXTENSIONS.has(extension)
    ) {
      const error = new Error(
        "Tipo de ficheiro não permitido. Use imagens, vídeos, áudio ou documentos suportados."
      );
      error.status = 415;
      error.code = "HR_CHAT_MEDIA_TYPE_INVALID";
      return callback(error);
    }
    return callback(null, true);
  },
}).array("media", 25);

function cleanOriginalName(value) {
  return path.basename(String(value || "anexo"))
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, 180) || "anexo";
}

function attachmentsFromFiles(files = []) {
  return files.map((file) => {
    const storageKey = path.relative(CHAT_MEDIA_DIR, file.path).split(path.sep).join("/");
    const type = detectedMediaType(file);
    return {
      id: crypto.randomBytes(8).toString("hex"),
      type,
      kind: type,
      name: cleanOriginalName(file.originalname),
      mime: normalizedMimeType(file.mimetype),
      size: Number(file.size) || 0,
      storageKey,
      url: `/api/hr/chat/media/${encodeURIComponent(storageKey)}`,
    };
  });
}

function attachmentFromStorageKey(storageKey) {
  const key = path.basename(String(storageKey || ""));
  if (!key || key !== storageKey) return null;
  const extension = path.extname(key).toLowerCase();
  const mime = EXTENSION_MIMES.get(extension) || "application/octet-stream";
  const type = MEDIA_EXTENSION_TYPES.get(extension) || "file";
  return {
    id: key,
    type,
    kind: type,
    name: key,
    mime,
    storageKey: key,
    url: `/api/hr/chat/media/${encodeURIComponent(key)}`,
  };
}

function safeChatMediaPath(storageKey) {
  const key = String(storageKey || "").replace(/\\/g, "/");
  if (
    !key
    || key.startsWith("/")
    || key.split("/").some((part) => !part || part === "." || part === "..")
  ) return null;
  const target = path.resolve(CHAT_MEDIA_DIR, key);
  if (!target.startsWith(`${CHAT_MEDIA_DIR}${path.sep}`)) return null;
  return target;
}

function validateUploadedChatFile(file) {
  if (!file?.path) return { ok: false, reason: "ficheiro temporário inválido" };
  const fd = fs.openSync(file.path, "r");
  const header = Buffer.alloc(16);
  try {
    fs.readSync(fd, header, 0, header.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const mime = normalizedMimeType(file.mimetype);
  const isPng = header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isGif = ["GIF87a", "GIF89a"].includes(header.subarray(0, 6).toString("ascii"));
  const isWebp = header.subarray(0, 4).toString("ascii") === "RIFF"
    && header.subarray(8, 12).toString("ascii") === "WEBP";
  const isPdf = header.subarray(0, 4).toString("ascii") === "%PDF";
  const isZip = header.subarray(0, 2).toString("binary") === "PK";

  if (mime.startsWith("image/") && !isPng && !isJpeg && !isGif && !isWebp) {
    return { ok: false, reason: "o conteúdo não corresponde a uma imagem válida" };
  }
  if (mime === "application/pdf" && !isPdf) {
    return { ok: false, reason: "o conteúdo não corresponde a PDF" };
  }
  if (["application/zip", "application/x-zip-compressed"].includes(mime) && !isZip) {
    return { ok: false, reason: "o conteúdo não corresponde a ZIP" };
  }
  return { ok: true };
}

function removeChatUploadedFiles(files = []) {
  for (const file of files) {
    if (file?.path) fs.unlink(file.path, () => {});
  }
}

async function createChatThumbnail(attachment) {
  if (!sharp || attachment?.type !== "image") return attachment;
  const source = safeChatMediaPath(attachment.storageKey);
  if (!source || !fs.existsSync(source)) return attachment;
  try {
    const image = sharp(source, { animated: false });
    const metadata = await image.metadata();
    const thumbnailKey = `${attachment.storageKey.replace(/\.[^.]+$/, "")}.thumb.webp`;
    const target = safeChatMediaPath(thumbnailKey);
    if (!target) return attachment;
    await image
      .rotate()
      .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(target);
    return {
      ...attachment,
      width: Number(metadata.width) || null,
      height: Number(metadata.height) || null,
      thumbnailKey,
    };
  } catch (error) {
    console.warn("[hr-chat-thumbnail]", error.message);
    return attachment;
  }
}

async function removeChatAttachmentFiles(attachments = []) {
  const keys = attachments.flatMap((attachment) => (
    typeof attachment === "string"
      ? [attachment]
      : [attachment?.storageKey, attachment?.thumbnailKey].filter(Boolean)
  ));
  await Promise.all(keys.map((key) => (
    new Promise((resolve) => {
      const target = safeChatMediaPath(key);
      if (!target || !fs.existsSync(target)) return resolve();
      return fs.unlink(target, () => resolve());
    })
  )));
}

module.exports = {
  CHAT_MEDIA_DIR,
  attachmentFromStorageKey,
  attachmentsFromFiles,
  createChatThumbnail,
  removeChatUploadedFiles,
  removeChatAttachmentFiles,
  safeChatMediaPath,
  uploadChatMedia,
  validateUploadedChatFile,
};
