const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  TEMPORARY_CREDENTIAL_TTL_MS,
  createTemporaryCredential,
  isTemporaryCredentialExpired,
} = require("../auth/temporaryCredentials");

test("creates unique cryptographically random per-account credentials", () => {
  const credentials = Array.from({ length: 100 }, () => createTemporaryCredential());
  assert.equal(new Set(credentials.map(({ password }) => password)).size, 100);
  for (const credential of credentials) {
    assert.ok(credential.password.length >= 20);
    assert.equal(credential.mustChange, 1);
  }
});

test("temporary credentials expire after the configured lifetime", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const credential = createTemporaryCredential(now);
  assert.equal(
    credential.expiresAt.getTime() - now.getTime(),
    TEMPORARY_CREDENTIAL_TTL_MS
  );

  assert.equal(isTemporaryCredentialExpired({
    ed_user_account_must_change_password: 1,
    ed_user_account_temporary_password_expires_at: credential.expiresAt,
  }, credential.expiresAt.getTime() - 1), false);
  assert.equal(isTemporaryCredentialExpired({
    ed_user_account_must_change_password: 1,
    ed_user_account_temporary_password_expires_at: credential.expiresAt,
  }, credential.expiresAt.getTime()), true);
});

test("regular credentials and missing temporary expiry are handled safely", () => {
  assert.equal(isTemporaryCredentialExpired({
    ed_user_account_must_change_password: 0,
  }), false);
  assert.equal(isTemporaryCredentialExpired({
    ed_user_account_must_change_password: 1,
  }), true);
});

test("account creation controllers do not retain shared legacy defaults", () => {
  const controllers = [
    "../Controllers/UserStudentAccounts.js",
    "../Controllers/AppManager.js",
  ].map((file) => fs.readFileSync(path.join(__dirname, file), "utf8"));

  assert.ok(controllers.every((source) => !source.includes("765*eduall#")));
  assert.ok(controllers.every((source) => !source.includes("123Eduallsoft@#")));
  assert.ok(controllers.every((source) => source.includes("createTemporaryCredential")));
});
