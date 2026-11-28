"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const mysql = require("mysql2/promise");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const envFile = path.join(root, ".env.test");
require("dotenv").config({ path: envFile, override: true });

if (process.env.DB_NAME !== "eduall_dev") {
  throw new Error("O loader recusa qualquer DB_NAME diferente de eduall_dev.");
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd || root,
      stdio: options.stdio || "inherit",
      env: { ...process.env, ...(options.env || {}) },
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`${command} falhou (${code})`)));
  });
}

function composeArgs(...args) {
  return ["compose", "-f", path.resolve(root, "..", "docker-compose.dev.yml"), ...args];
}

async function waitForDatabase() {
  for (let attempt = 1; attempt <= 40; attempt += 1) {
    try {
      execFileSync("docker", composeArgs("exec", "-T", "db", "healthcheck.sh", "--connect", "--innodb_initialized"), {
        stdio: "ignore",
        env: process.env,
      });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  throw new Error("MariaDB local não ficou pronta a tempo.");
}

async function applySqlFile(connection, file) {
  const sql = fs.readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const statements = sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter((statement) => statement && !statement.startsWith("--"));
  let applied = 0;
  for (const statement of statements) {
    try {
      const alter = statement.match(/^ALTER\s+TABLE\s+(`?[a-zA-Z0-9_]+`?)\s+([\s\S]+)$/i);
      const additions = alter?.[2]
        .split(/,\s*(?=ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?)/i)
        .map((part) => part.trim())
        .filter(Boolean);
      if (alter && additions.length > 1) {
        for (const addition of additions) {
          await connection.query(`ALTER TABLE ${alter[1]} ${addition}`);
        }
      } else {
        await connection.query(statement);
      }
      applied += 1;
    } catch (error) {
      if (/already exists|duplicate column|duplicate key name/i.test(error.message)) continue;
      throw new Error(`${path.basename(file)}: ${error.message}\n${statement.slice(0, 240)}`);
    }
  }
  return applied;
}

async function main() {
  execFileSync("node", [path.join(__dirname, "generateDevSchema.js")], {
    cwd: root,
    stdio: "inherit",
  });
  await run("docker", composeArgs("up", "-d", "db"));
  await waitForDatabase();

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: false,
  });
  try {
    const schemaApplied = await applySqlFile(
      connection,
      path.join(root, "db", "dev-schema.generated.sql")
    );
    await applySqlFile(connection, path.join(root, "db", "dev-supplemental.sql"));
    const migrationFiles = fs.readdirSync(path.join(root, "migrations"))
      .filter((file) => file.endsWith(".sql") && !file.endsWith(".down.sql"))
      .sort();
    await connection.query(`
      CREATE TABLE IF NOT EXISTS _dev_migrations (
        migration_file VARCHAR(255) NOT NULL PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    const [[tenantTables], [migrationCount]] = await Promise.all([
      connection.query(
        `SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES
          WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'eduall_institute_domains'`,
        [process.env.DB_NAME]
      ),
      connection.query("SELECT COUNT(*) AS total FROM _dev_migrations"),
    ]);
    if (Number(tenantTables[0]?.total) > 0 && Number(migrationCount[0]?.total) === 0) {
      for (const file of migrationFiles) {
        await connection.query(
          "INSERT IGNORE INTO _dev_migrations (migration_file) VALUES (?)",
          [file]
        );
      }
    }
    const [appliedRows] = await connection.query(
      "SELECT migration_file FROM _dev_migrations"
    );
    const appliedSet = new Set(appliedRows.map((row) => row.migration_file));
    const results = [];
    for (const file of migrationFiles) {
      if (appliedSet.has(file)) {
        results.push({ file, applied: "already-applied" });
        continue;
      }
      const applied = await applySqlFile(connection, path.join(root, "migrations", file));
      await connection.query(
        "INSERT INTO _dev_migrations (migration_file) VALUES (?)",
        [file]
      );
      results.push({ file, applied });
      console.log(`[db:dev:load] ${file}: ${applied} statements`);
    }
    console.log(JSON.stringify({
      database: process.env.DB_NAME,
      host: process.env.DB_HOST,
      schemaStatements: schemaApplied,
      migrations: results,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
