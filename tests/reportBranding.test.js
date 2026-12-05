"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const source = fs.readFileSync(
  path.resolve(__dirname, "../Controllers/BootServer.js"),
  "utf8"
);

test("relatórios do servidor usam branding institucional", () => {
  assert.match(source, /function brandedPrintCss\(institute\)/);
  assert.match(source, /b\.primary_color/);
  assert.match(source, /printInstituteHeader\(institute\)/);
  assert.match(source, /identificationSheet/);
  assert.match(source, /Author: institute\.name/);
});
