const path = require("node:path");

const CONTROL_COLUMNS = [
  ["version", "INT UNSIGNED NOT NULL DEFAULT 1"],
  ["deletedAt", "DATETIME NULL DEFAULT NULL"],
  ["clientId", "CHAR(36) NULL DEFAULT NULL"],
];

function quoteIdentifier(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(value)) throw new Error(`Unsafe SQL identifier: ${value}`);
  return `\`${value}\``;
}

function isDirectTenantColumn(name) {
  return /institute_?code/i.test(name) || /^school_?id$/i.test(name) || /^tenant_?id$/i.test(name);
}

function buildAlterPlan(columns, requestedTables, tableName) {
  const present = new Set(columns.map((column) => column.Field));
  const tenantColumn = columns.find((column) => isDirectTenantColumn(column.Field));
  const selected = requestedTables.size === 0 || requestedTables.has(tableName);
  if (!selected || (!tenantColumn && !requestedTables.has(tableName))) return [];

  const statements = [];
  for (const [name, definition] of CONTROL_COLUMNS) {
    if (!present.has(name)) {
      statements.push(`ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${quoteIdentifier(name)} ${definition}`);
    }
  }
  if (!present.has("clientId") && columns.some((column) => column.Key === "PRI")) {
    statements.push(
      `ALTER TABLE ${quoteIdentifier(tableName)} ADD UNIQUE INDEX ` +
      `${quoteIdentifier(`uq_${tableName.slice(0, 48)}_clientId`)} (${quoteIdentifier("clientId")})`
    );
  }
  return statements;
}

async function discoverTables(connection) {
  const [rows] = await connection.query(
    `SELECT TABLE_NAME AS tableName
       FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
        AND TABLE_NAME NOT LIKE '\\_%'
      ORDER BY TABLE_NAME`
  );
  return rows.map((row) => row.tableName);
}

async function planMigration(connection, requested = []) {
  const requestedTables = new Set(requested);
  const tableNames = requested.length ? requested : await discoverTables(connection);
  const statements = [];
  for (const tableName of tableNames) {
    const [columns] = await connection.query(`SHOW COLUMNS FROM ${quoteIdentifier(tableName)}`);
    statements.push(...buildAlterPlan(columns, requestedTables, tableName));
  }
  return statements;
}

async function main() {
  const mysql = require("mysql2/promise");
  require("dotenv").config({
    path: process.env.SYNC_MIGRATION_ENV_FILE || path.join(__dirname, "..", ".env"),
  });
  const apply = process.argv.includes("--apply");
  const requested = process.argv
    .filter((arg) => arg.startsWith("--table="))
    .map((arg) => arg.slice("--table=".length))
    .filter(Boolean);
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE || process.env.DB_NAME,
  });
  try {
    const statements = await planMigration(connection, requested);
    for (const statement of statements) {
      console.log(statement);
      if (apply) await connection.query(statement);
    }
    console.log(`${statements.length} additive operation(s) ${apply ? "applied" : "planned"}.`);
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  CONTROL_COLUMNS,
  buildAlterPlan,
  discoverTables,
  isDirectTenantColumn,
  planMigration,
  quoteIdentifier,
};
