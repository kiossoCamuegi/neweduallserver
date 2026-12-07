#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { SERVER_ERROR_CODES } = require("../i18n/codes");
const {
  LOCALES_ROOT,
  SERVER_LOCALES_ROOT,
  SUPPORTED_CODES,
} = require("../i18n/messages");

const MIGRATED_FILES = [
  "Controllers/TeacherTimings.js",
  "Controllers/TeacherSubject.js",
  "Controllers/PedagogicalEvaluationControllers.js",
];
const serverRoot = path.resolve(__dirname, "..");
const errors = [];

for (const language of SUPPORTED_CODES) {
  const shared = JSON.parse(
    fs.readFileSync(path.join(LOCALES_ROOT, language, "errors.json"), "utf8")
  );
  const server = JSON.parse(
    fs.readFileSync(path.join(SERVER_LOCALES_ROOT, language, "server-errors.json"), "utf8")
  );
  const catalog = { ...shared, ...server };
  for (const code of SERVER_ERROR_CODES) {
    if (typeof catalog[code] !== "string" || !catalog[code].trim()) {
      errors.push(`${language}/errors.json: missing server code ${code}`);
    }
  }
}

for (const relative of MIGRATED_FILES) {
  const source = fs.readFileSync(path.join(serverRoot, relative), "utf8");
  const literalResponse = /res\.status\([^)]*\)\.json\(\{\s*[^}]*?(?:message|msg|error)\s*:\s*["'][^"']+["']/g;
  const matches = source.match(literalResponse) || [];
  for (const match of matches) {
    if (!/success\s*:\s*true/.test(match)) {
      errors.push(`${relative}: literal error response: ${match}`);
    }
  }

  for (const match of source.matchAll(/sendError\([^;]+?["']([A-Z][A-Z0-9_]+)["']/g)) {
    if (!SERVER_ERROR_CODES.includes(match[1])) {
      errors.push(`${relative}: server code ${match[1]} is not catalogued`);
    }
  }
}

if (errors.length) {
  console.error("Server i18n check failed:");
  errors.forEach((error) => console.error(`- ${error}`));
  process.exit(1);
}
console.log(`Server i18n check passed: ${SERVER_ERROR_CODES.length} codes, ${MIGRATED_FILES.length} migrated modules.`);
