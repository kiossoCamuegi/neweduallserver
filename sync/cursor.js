"use strict";

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeCursor(raw, defaultValue = {}) {
  if (!raw) return defaultValue;
  try {
    const parsed = JSON.parse(Buffer.from(String(raw), "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || parsed.v !== 1) {
      throw new Error("invalid cursor");
    }
    return parsed;
  } catch {
    const error = new Error("O cursor de sincronização é inválido.");
    error.status = 400;
    error.code = "SYNC_CURSOR_INVALID";
    throw error;
  }
}

function nextCursor({ entities, positions = {}, complete = true }) {
  return encodeCursor({ v: 1, entities: [...entities], positions, complete });
}

module.exports = { decodeCursor, encodeCursor, nextCursor };
