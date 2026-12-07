"use strict";

const DEFAULT_LANGUAGE = "pt-PT";
const SUPPORTED_CODES = Object.freeze(["pt-PT", "en", "es", "fr"]);
const ALIASES = Object.freeze({
  pt: "pt-PT",
  "pt-br": "pt-PT",
  "pt-ao": "pt-PT",
  "pt-pt": "pt-PT",
  "en-us": "en",
  "en-gb": "en",
  en: "en",
  es: "es",
  "es-es": "es",
  "es-mx": "es",
  fr: "fr",
  "fr-fr": "fr",
  "fr-ca": "fr",
});

function normalizeLanguage(input) {
  const lower = String(input || "").trim().toLowerCase();
  if (ALIASES[lower]) return ALIASES[lower];
  const base = lower.split("-")[0];
  return ALIASES[base] || DEFAULT_LANGUAGE;
}

module.exports = { DEFAULT_LANGUAGE, SUPPORTED_CODES, normalizeLanguage };
