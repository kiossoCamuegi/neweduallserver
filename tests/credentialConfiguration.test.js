"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const serverRoot = path.resolve(__dirname, "..");
const projectRoot = path.resolve(serverRoot, "..");
const { getVideosConfiguration } = require("../videos/config");
const {
  requireFactplusApiKey,
  requireVendusCryptoConfiguration,
} = require("../config/vendorSecrets");

function filesUnder(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name === ".git") return [];
    const filename = path.join(root, entry.name);
    return entry.isDirectory() ? filesUnder(filename) : [filename];
  });
}

test("source and packaged server copies contain no known credential literals", () => {
  const literals = [
    ["f719", "5fc6fb249aa163e95fcd97d2f7b1"].join(""),
    ["68239c8", "1300471aeeb2e8354f279f8ba"].join(""),
    ["q!s&$", "AXo@{dc"].join(""),
    ["some", "random"].join(""),
  ];
  const roots = [
    path.join(serverRoot, "videos"),
    path.join(serverRoot, "Functions"),
    path.join(serverRoot, "Controllers"),
    path.join(serverRoot, "static"),
    path.join(projectRoot, "desktop", ".stage", "server"),
  ];

  for (const file of roots.flatMap(filesUnder)) {
    const text = fs.readFileSync(file);
    for (const literal of literals) {
      assert.equal(
        text.includes(literal),
        false,
        `${path.relative(projectRoot, file)} retains a credential literal`
      );
    }
  }
});

test("videos configuration fails closed when secrets are absent", () => {
  const result = getVideosConfiguration({});
  assert.ok(result.errors.includes("VIDEOS_DB_HOST"));
  assert.ok(result.errors.includes("VIDEOS_DB_USER"));
  assert.ok(result.errors.includes("VIDEOS_DB_PASSWORD"));
  assert.ok(result.errors.includes("VIDEOS_DB_NAME"));
  assert.ok(result.errors.some((error) => error.startsWith("SESSION_SECRET")));
  assert.ok(result.errors.includes("APP_CLIENT_URL"));
  assert.equal(result.sessionSecret, undefined);
});

test("videos configuration accepts only supplied values", () => {
  const result = getVideosConfiguration({
    VIDEOS_DB_HOST: "db.internal",
    VIDEOS_DB_USER: "service",
    VIDEOS_DB_PASSWORD: "secret-from-provider",
    VIDEOS_DB_NAME: "videos",
    SESSION_SECRET: "x".repeat(32),
    APP_CLIENT_URL: "https://app.example",
  });
  assert.deepEqual(result.errors, []);
});

test("Vendus crypto and Factplus reject missing approved secret config", () => {
  assert.throws(
    () => requireVendusCryptoConfiguration({}),
    (error) =>
      error.code === "VENDUS_CONFIGURATION_ERROR" && error.status === 503
  );
  assert.throws(
    () => requireFactplusApiKey({}),
    (error) =>
      error.code === "FACTPLUS_CONFIGURATION_ERROR" && error.status === 503
  );
});
