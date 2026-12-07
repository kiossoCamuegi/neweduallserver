"use strict";

const fs = require("fs");
const path = require("path");
const { SUPPORTED_CODES, normalizeLanguage } = require("./sharedLanguages");

const LOCALES_ROOT = path.resolve(
  __dirname,
  "..",
  "..",
  "frontend",
  "src",
  "i18n",
  "locales"
);
const SERVER_LOCALES_ROOT = path.resolve(__dirname, "locales");
const catalogs = new Map();

function loadErrors(locale) {
  if (!catalogs.has(locale)) {
    const filename = path.join(LOCALES_ROOT, locale, "errors.json");
    const serverFilename = path.join(SERVER_LOCALES_ROOT, locale, "server-errors.json");
    const shared = JSON.parse(fs.readFileSync(filename, "utf8"));
    const server = fs.existsSync(serverFilename)
      ? JSON.parse(fs.readFileSync(serverFilename, "utf8"))
      : {};
    catalogs.set(locale, { ...shared, ...server });
  }

  return catalogs.get(locale);
}

function inferredResponseCode(body, status) {
  if (body && typeof body.code === "string" && body.code.trim()) return body.code.trim();
  if (body && body.success === true) return "OPERATION_SUCCESS";
  const effectiveStatus = status < 300 && Number(body?.status) >= 300
    ? Number(body.status)
    : status;
  if (effectiveStatus === 401) return "UNAUTHORIZED";
  if (effectiveStatus === 403) return "FORBIDDEN";
  if (effectiveStatus === 404) return "NOT_FOUND";
  if (effectiveStatus === 409) return "DUPLICATE";
  if (effectiveStatus === 429) return "RATE_LIMITED";
  if (effectiveStatus >= 400 && effectiveStatus < 500) return "VALIDATION_ERROR";
  if (effectiveStatus >= 500) return "SERVER_ERROR";
  return "OPERATION_SUCCESS";
}

function normalizeResponsePayload(req, body, status = 200) {
  if (!body || Array.isArray(body) || typeof body !== "object") return body;
  const userMessage = typeof body.message === "string"
    ? body.message
    : typeof body.msg === "string"
      ? body.msg
      : null;
  if (userMessage == null && body.success == null && body.error == null && !body.code) return body;

  const code = inferredResponseCode(body, status);
  const params = body.params && typeof body.params === "object" && !Array.isArray(body.params)
    ? body.params
    : {};
  const message = messageFor(code, requestLanguage(req), params, userMessage || undefined);
  return {
    ...body,
    code,
    params,
    message,
    ...(body.error && typeof body.error === "object"
      ? { error: { ...body.error, code, params } }
      : {}),
  };
}

function requestLanguage(req) {
  const direct = req?.body?.language
    || req?.headers?.["x-language"]
    || req?.headers?.["x-locale"]
    || req?.query?.language;
  if (direct) return normalizeLanguage(direct);
  const accepted = String(req?.headers?.["accept-language"] || "")
    .split(",")
    .map((entry) => entry.trim().split(";")[0])
    .find(Boolean);
  return normalizeLanguage(accepted);
}

function interpolate(template, params = {}) {
  return String(template).replace(
    /\{\{\s*([^}\s]+)\s*\}\}/g,
    (token, name) => params[name] == null ? token : String(params[name])
  );
}

function messageFor(code, locale = "pt-PT", params = {}, fallback) {
  const language = normalizeLanguage(locale);
  const localized = loadErrors(language);
  const reference = loadErrors("pt-PT");
  const template = localized[code] || reference[code]
    || localized.GENERIC
    || fallback
    || "Ocorreu um erro. Tente novamente.";
  return interpolate(template, params);
}

function requestId(req) {
  return req?.id || req?.headers?.["x-request-id"] || req?.requestId || undefined;
}

function errorPayload(req, code, options = {}) {
  const params = options.params || {};
  const locale = options.locale || requestLanguage(req);
  const status = Number(options.status) || undefined;
  const message = messageFor(code, locale, params, options.fallback);
  const id = requestId(req);
  const payload = {
    ...(options.compat || {}),
    code,
    params,
    message,
    error: { code, params, ...(status ? { status } : {}) },
  };
  if (id) payload.requestId = id;
  return payload;
}

function localizedErrorResponse(res, req, status, code, options = {}) {
  const payload = errorPayload(req, code, { ...options, status });
  return res.status(status).json(payload);
}

module.exports = {
  LOCALES_ROOT,
  SUPPORTED_CODES,
  requestLanguage,
  messageFor,
  errorPayload,
  localizedErrorResponse,
  normalizeResponsePayload,
  inferredResponseCode,
  SERVER_LOCALES_ROOT,
};
