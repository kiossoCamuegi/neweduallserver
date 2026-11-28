"use strict";

const fs = require("node:fs");
const path = require("node:path");

const envFile = process.env.TENANT_ENV_FILE || ".env";
require("dotenv").config({
  path: path.resolve(__dirname, "..", envFile),
  override: Boolean(process.env.TENANT_ENV_FILE),
});

const { DATABASE } = require("../config/Database");
const {
  CHAT_MEDIA_DIR,
  removeChatAttachmentFiles,
} = require("../hr/chatMedia");

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [absolute];
  });
}

async function main() {
  const apply = process.argv.includes("--apply");
  const hoursArgument = process.argv.find((value) => value.startsWith("--older-than-hours="));
  const olderThanHours = Math.max(1, Number(hoursArgument?.split("=")[1]) || 24);
  const dbName = String(process.env.DB_NAME || "");
  const allowedHost = ["127.0.0.1", "localhost", "::1"].includes(process.env.DB_HOST);

  if (!allowedHost) throw new Error("A limpeza só pode correr numa base local.");
  if (apply && process.env.ALLOW_CHAT_CLEANUP !== dbName) {
    throw new Error(`Defina ALLOW_CHAT_CLEANUP=${dbName} para apagar ficheiros.`);
  }

  const [rows] = await DATABASE.query(
    `SELECT ed_hr_chat_attachment_storage_key AS storageKey,
            ed_hr_chat_attachment_thumbnail_key AS thumbnailKey,
            ed_hr_chat_attachment_status AS status
       FROM eduall_hr_chat_attachments`
  );
  const referenced = new Set();
  const deleted = [];
  for (const row of rows) {
    if (row.storageKey) referenced.add(path.resolve(CHAT_MEDIA_DIR, row.storageKey));
    if (row.thumbnailKey) referenced.add(path.resolve(CHAT_MEDIA_DIR, row.thumbnailKey));
    if (row.status === "deleted") deleted.push(row);
  }

  const cutoff = Date.now() - olderThanHours * 60 * 60 * 1000;
  const files = walk(CHAT_MEDIA_DIR).filter((file) => {
    const stat = fs.statSync(file);
    return stat.mtimeMs < cutoff;
  });
  const orphanFiles = files.filter((file) => !referenced.has(path.resolve(file)));

  if (apply) {
    await removeChatAttachmentFiles(deleted);
    await Promise.all(orphanFiles.map((file) => (
      new Promise((resolve) => fs.unlink(file, () => resolve()))
    )));
  }

  console.log(JSON.stringify({
    mode: apply ? "apply" : "dry-run",
    database: dbName,
    olderThanHours,
    deletedAttachments: deleted.length,
    orphanFiles: orphanFiles.length,
    removed: apply ? deleted.length + orphanFiles.length : 0,
  }, null, 2));
  await DATABASE.end();
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
