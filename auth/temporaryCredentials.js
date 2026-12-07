const crypto = require("node:crypto");

const TEMPORARY_CREDENTIAL_TTL_MS = 24 * 60 * 60 * 1000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";

function generateTemporaryPassword(length = 20) {
  return Array.from(
    { length },
    () => ALPHABET[crypto.randomInt(ALPHABET.length)]
  ).join("");
}

function createTemporaryCredential(now = new Date()) {
  return {
    password: generateTemporaryPassword(),
    expiresAt: new Date(now.getTime() + TEMPORARY_CREDENTIAL_TTL_MS),
    mustChange: 1,
  };
}

function isTemporaryCredentialExpired(user, now = Date.now()) {
  if (Number(user?.ed_user_account_must_change_password) !== 1) return false;
  const expiresAt = user?.ed_user_account_temporary_password_expires_at;
  return !expiresAt || new Date(expiresAt).getTime() <= now;
}

module.exports = {
  TEMPORARY_CREDENTIAL_TTL_MS,
  createTemporaryCredential,
  generateTemporaryPassword,
  isTemporaryCredentialExpired,
};
