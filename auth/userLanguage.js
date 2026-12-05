"use strict";

const ExecuteQuery = require("../Functions/ExecuteQuery");
const {
  SUPPORTED_LANGUAGES,
  normalizeLanguage,
  requestLanguage,
} = require("../i18n/authMessages");

let columnReady = false;

async function ensureUserLanguageColumn(res, req) {
  if (columnReady) return;
  const rows = await ExecuteQuery(
    res,
    `SELECT COUNT(*) AS total
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'eduall_user_accounts'
       AND COLUMN_NAME = 'ed_user_account_language'`,
    [],
    true,
    { db: "eduall_user_accounts", type: "select", data: req }
  );
  if (Number(rows?.[0]?.total || 0) === 0) {
    await ExecuteQuery(
      res,
      `ALTER TABLE eduall_user_accounts
       ADD COLUMN ed_user_account_language VARCHAR(16) NOT NULL DEFAULT 'pt-PT'`,
      [],
      false,
      { db: "eduall_user_accounts", type: "alter", data: req }
    );
  }
  columnReady = true;
}

async function resolvePreferredLanguage({ req, res, user }) {
  await ensureUserLanguageColumn(res, req);
  const requested = requestLanguage(req);
  const explicit = req.body?.languageExplicit === true
    || req.body?.languageExplicit === 1
    || req.body?.languageExplicit === "1";
  const storedRaw = String(user?.ed_user_account_language || "").trim();
  const stored = SUPPORTED_LANGUAGES.includes(storedRaw) ? storedRaw : null;
  const preferred = explicit ? requested : (stored || requested || "pt-PT");

  if (user?.ed_user_account_id && preferred !== stored) {
    await ExecuteQuery(
      res,
      `UPDATE eduall_user_accounts
       SET ed_user_account_language = ?
       WHERE ed_user_account_id = ?
       LIMIT 1`,
      [normalizeLanguage(preferred), user.ed_user_account_id],
      false,
      { db: "eduall_user_accounts", type: "update", data: req }
    );
  }
  return normalizeLanguage(preferred);
}

module.exports = {
  ensureUserLanguageColumn,
  resolvePreferredLanguage,
};
