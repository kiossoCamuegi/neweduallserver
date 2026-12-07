"use strict";

const mysql = require("mysql2/promise");
require("dotenv").config({ path: process.env.TENANT_ENV_FILE || ".env" });

async function columnExists(connection, column) {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'eduall_user_accounts' AND COLUMN_NAME = ?
      LIMIT 1`,
    [process.env.DB_NAME, column]
  );
  return rows.length > 0;
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME,
  });

  try {
    const additions = [
      ["ed_user_account_must_change_password", "TINYINT(1) NOT NULL DEFAULT 0"],
      ["ed_user_account_temporary_password_expires_at", "DATETIME NULL"],
    ];
    for (const [column, definition] of additions) {
      if (!await columnExists(connection, column)) {
        await connection.query(
          `ALTER TABLE eduall_user_accounts ADD COLUMN \`${column}\` ${definition}`
        );
      }
    }

    // Accounts produced by the legacy default flows must be explicitly reset.
    // Expiring the old credential prevents its continued use without exposing a
    // replacement password; an authorised admin can issue a one-time random one.
    await connection.query(`
      UPDATE eduall_user_accounts u
      LEFT JOIN eduall_system_accounts s
        ON s.ed_system_account_userid = u.ed_user_account_id
       AND s.ed_system_account_deleted = 0
      SET u.ed_user_account_must_change_password = 1,
          u.ed_user_account_temporary_password_expires_at = NOW()
      WHERE u.ed_user_account_deleted = 0
        AND u.ed_user_account_temporary_password_expires_at IS NULL
        AND (
          LOWER(u.ed_user_account_email) LIKE '%@eduall.ao'
          OR s.ed_system_account_app_type IN ('library', 'hr', 'security')
        )
    `);
    console.log("Temporary credential columns installed and legacy flows invalidated.");
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
