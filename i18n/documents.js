"use strict";

const fs = require("fs");
const path = require("path");
const { normalizeLanguage, DEFAULT_LANGUAGE } = require("./sharedLanguages");

const root = path.resolve(__dirname, "../../frontend/src/i18n/locales");
const cache = new Map();

function catalog(namespace, locale) {
  const language = normalizeLanguage(locale);
  const key = `${language}:${namespace}`;
  if (!cache.has(key)) {
    const file = path.join(root, language, `${namespace}.json`);
    cache.set(key, JSON.parse(fs.readFileSync(file, "utf8")));
  }
  return cache.get(key);
}

function interpolate(value, params = {}) {
  return String(value).replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (token, name) =>
    params[name] == null ? token : String(params[name])
  );
}

function documentT(locale, key, params = {}) {
  const [namespace, ...parts] = String(key).split(".");
  const name = parts.join(".");
  const requested = catalog(namespace, locale);
  const fallback = catalog(namespace, DEFAULT_LANGUAGE);
  return interpolate(requested[name] || fallback[name] || key, params);
}

function recipientLocale({ recipient, school, locale, legal } = {}) {
  if (legal) return DEFAULT_LANGUAGE;
  return normalizeLanguage(
    recipient?.locale ||
    recipient?.language ||
    recipient?.ed_user_locale ||
    school?.locale ||
    school?.defaultLocale ||
    locale
  );
}

function isOfficialDocument(kind) {
  return ["invoice", "tax", "saft", "receipt", "contract", "declaration", "official"].includes(
    String(kind || "").toLowerCase()
  );
}

function documentLocale(options = {}) {
  const locale = isOfficialDocument(options.kind)
    ? DEFAULT_LANGUAGE
    : recipientLocale(options);
  return { locale, official: isOfficialDocument(options.kind) };
}

module.exports = { documentT, recipientLocale, isOfficialDocument, documentLocale };
