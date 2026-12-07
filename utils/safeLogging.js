"use strict";

const crypto = require("crypto");

const SENSITIVE_KEY_PATTERN =
  /^(name|client|student|payer|recipient|items|payments|payload|body)$|password|passwd|secret|token|api[_-]?key|authorization|cookie|nif|fiscal|tax|identity[_-]?card|card[_-]?number|cvv|payment[_-]?(?:reference|receipt)|iban|email|address|phone|client_name|amount|price|total/i;

function redactSensitive(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value
      .replace(/([a-z0-9._%+-]+)@([a-z0-9.-]+\.[a-z]{2,})/gi, "[REDACTED_EMAIL]")
      .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]")
      .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[REDACTED_PAYMENT]")
      .replace(/\b\d{9,}\b/g, "[REDACTED_NUMBER]");
  }
  if (typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item, seen));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY_PATTERN.test(key) ? "[REDACTED]" : redactSensitive(item, seen),
    ])
  );
}

function safeLogText(value) {
  if (typeof value === "string") return redactSensitive(value);
  try {
    return JSON.stringify(redactSensitive(value));
  } catch {
    return "[Unserializable]";
  }
}

function operationLog(operation, { status, durationMs, operationId } = {}) {
  const entry = {
    operation: String(operation || "unknown").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 64),
  };
  if (operationId !== undefined) {
    entry.operationId = redactSensitive(String(operationId)).slice(0, 64);
  }
  if (status !== undefined) entry.status = String(status).slice(0, 32);
  if (Number.isFinite(durationMs)) entry.durationMs = Math.max(0, Math.round(durationMs));
  return JSON.stringify(entry);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function debugTokenMatches(req, expectedToken) {
  if (!expectedToken) return false;
  const supplied = req.get ? req.get("x-debug-token") : req.headers?.["x-debug-token"];
  if (typeof supplied !== "string") return false;
  const expected = Buffer.from(String(expectedToken));
  const actual = Buffer.from(supplied);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function requireDebugToken(req, res, next) {
  if (!debugTokenMatches(req, process.env.DEBUG_TOKEN)) {
    return res.status(403).json({ success: false, error: "Forbidden" });
  }
  return next();
}

module.exports = {
  escapeHtml,
  operationLog,
  redactSensitive,
  requireDebugToken,
  safeLogText,
};
