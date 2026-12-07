"use strict";

const fs = require("node:fs");
const path = require("node:path");

const target = path.join(__dirname, "..", "node_modules", "buffer-equal-constant-time", "index.js");
if (!fs.existsSync(target)) {
  console.log("[postinstall] buffer-equal-constant-time not installed; skipping");
  process.exit(0);
}

const source = fs.readFileSync(target, "utf8");
const legacy = "var origSlowBufEqual = SlowBuffer.prototype.equal;";
const compatible = `var origSlowBufEqual = typeof SlowBuffer !== "undefined" && SlowBuffer.prototype
  ? SlowBuffer.prototype.equal
  : Buffer.prototype.equals;`;

if (source.includes(compatible)) {
  console.log("[postinstall] Node 26 JWT compatibility patch already applied");
  process.exit(0);
}
if (!source.includes(legacy)) {
  throw new Error("buffer-equal-constant-time source changed; review compatibility patch");
}

fs.writeFileSync(target, source.replace(legacy, compatible));
console.log("[postinstall] Applied Node 26 JWT compatibility patch");
