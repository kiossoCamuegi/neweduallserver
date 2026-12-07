"use strict";

const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const DEFAULT_KEY_LENGTH = 32;

async function createOfflineVerifier(password, salt = crypto.randomBytes(16)) {
  const saltBytes = Buffer.isBuffer(salt) ? salt : Buffer.from(String(salt), "base64");
  const key = await scrypt(String(password), saltBytes, DEFAULT_KEY_LENGTH);
  return {
    algorithm: "scrypt",
    salt: saltBytes.toString("base64"),
    value: key.toString("base64"),
  };
}

async function verifyOfflineVerifier(password, verifier) {
  if (verifier?.algorithm !== "scrypt" || !verifier.salt || !verifier.value) return false;
  const expected = Buffer.from(verifier.value, "base64");
  const actual = await scrypt(String(password), Buffer.from(verifier.salt, "base64"), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { createOfflineVerifier, verifyOfflineVerifier };
