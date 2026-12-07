"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SERVER_ROOT = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(SERVER_ROOT, "migrations");
const HISTORY_TABLE = "eduall_database_migrations";
const LOCK_NAME = "eduall_database_migrations";
const IDEMPOTENT_ERROR_CODES = new Set([
  "ER_DUP_ENTRY",
  "ER_DUP_FIELDNAME",
  "ER_DUP_KEYNAME",
  "ER_TABLE_EXISTS_ERROR",
  "ER_DUP_INDEX",
]);
const PRIVILEGE_ERROR_CODES = new Set([
  "ER_DBACCESS_DENIED_ERROR",
  "ER_TABLEACCESS_DENIED_ERROR",
  "ER_SPECIFIC_ACCESS_DENIED_ERROR",
  "ER_ACCESS_DENIED_ERROR",
]);

function isPrivilegeError(error) {
  return PRIVILEGE_ERROR_CODES.has(error?.code)
    || /access denied|insufficient privilege|command denied|not allowed to execute/i.test(error?.message || "");
}

function checksum(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function splitSql(content) {
  const statements = [];
  let current = "";
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1];
    if (lineComment) {
      if (char === "\n") {
        lineComment = false;
        current += "\n";
      }
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (!quote && char === "-" && next === "-") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (!quote && char === "/" && next === "*") {
      blockComment = true;
      index += 1;
      continue;
    }
    if ((char === "'" || char === "`" || char === '"') && (!quote || quote === char)) {
      if (quote && next === char) {
        current += char + next;
        index += 1;
        continue;
      }
      quote = quote ? null : char;
    }
    if (char === ";" && !quote) {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

function discoverMigrations(directory = MIGRATIONS_DIR) {
  return fs.readdirSync(directory)
    .filter((name) => name.endsWith(".sql")
      && !name.endsWith(".down.sql")
      && name !== "dev-schema.generated.sql"
      && name !== "dev-supplemental.sql")
    .sort()
    .map((name) => {
      const sql = fs.readFileSync(path.join(directory, name), "utf8");
      return { name, sql, checksum: checksum(sql), statements: splitSql(sql) };
    });
}

async function query(connection, statement, params = []) {
  const [rows] = await connection.query(statement, params);
  return rows;
}

async function createHistory(connection) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS ${HISTORY_TABLE} (
      migration_name VARCHAR(255) NOT NULL PRIMARY KEY,
      migration_checksum CHAR(64) NOT NULL,
      migration_status VARCHAR(32) NOT NULL DEFAULT 'applied',
      applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      execution_ms INT UNSIGNED NOT NULL DEFAULT 0,
      details VARCHAR(500) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function preserveDevHistory(connection, migrations) {
  const [[table]] = await connection.query(
    `SELECT 1 AS present FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '_dev_migrations' LIMIT 1`
  );
  if (!table) return [];
  const rows = await query(connection, "SELECT migration_file FROM _dev_migrations");
  const known = new Map(migrations.map((migration) => [migration.name, migration]));
  const preserved = [];
  for (const row of rows) {
    const migration = known.get(row.migration_file);
    if (!migration) continue;
    await connection.query(
      `INSERT IGNORE INTO ${HISTORY_TABLE}
        (migration_name, migration_checksum, migration_status, details)
       VALUES (?, ?, 'legacy-preserved', 'Imported from legacy _dev_migrations')`,
      [migration.name, migration.checksum]
    );
    preserved.push(migration.name);
  }
  return preserved;
}

async function readHistory(connection) {
  const rows = await query(
    connection,
    `SELECT migration_name, migration_checksum, migration_status, applied_at
       FROM ${HISTORY_TABLE}`
  );
  return new Map(rows.map((row) => [row.migration_name, row]));
}

async function applyMigration(connection, migration) {
  const started = Date.now();
  let idempotentStatements = 0;
  const transactional = migration.statements.every(
    (statement) => !/^\s*(?:CREATE|ALTER|DROP|TRUNCATE|RENAME)\b/i.test(statement)
  );
  if (transactional) await connection.beginTransaction?.();
  try {
    for (const statement of migration.statements) {
      try {
        await connection.query(statement);
      } catch (error) {
        const duplicate = IDEMPOTENT_ERROR_CODES.has(error?.code)
          || /already exists|duplicate column|duplicate key name/i.test(error?.message || "");
        if (!duplicate) throw error;
        idempotentStatements += 1;
      }
    }
    await connection.query(
      `INSERT INTO ${HISTORY_TABLE}
        (migration_name, migration_checksum, migration_status, execution_ms, details)
       VALUES (?, ?, 'applied', ?, ?)`,
      [
        migration.name,
        migration.checksum,
        Date.now() - started,
        idempotentStatements ? `Skipped ${idempotentStatements} duplicate statement(s)` : null,
      ]
    );
    if (transactional) await connection.commit?.();
  } catch (error) {
    if (transactional) {
      try {
        await connection.rollback?.();
      } catch {
        // Preserve the original migration error.
      }
    }
    throw error;
  }
  return { name: migration.name, status: "applied", statements: migration.statements.length };
}

async function inspectMigrations(options = {}) {
  const connection = options.connection;
  const migrations = options.migrations || discoverMigrations(options.directory);
  await query(connection, "SELECT DATABASE() AS database_name");
  const historyTables = await query(
    connection,
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN (?, '_dev_migrations')`,
    [HISTORY_TABLE]
  );
  const available = new Set(historyTables.map((row) => row.TABLE_NAME));
  let history = new Map();
  if (available.has(HISTORY_TABLE)) history = await readHistory(connection);
  if (available.has("_dev_migrations") && history.size === 0) {
    const legacyRows = await query(connection, "SELECT migration_file FROM _dev_migrations");
    const known = new Map(migrations.map((migration) => [migration.name, migration]));
    legacyRows.forEach((row) => {
      const migration = known.get(row.migration_file);
      if (migration) history.set(migration.name, {
        migration_name: migration.name,
        migration_checksum: migration.checksum,
        migration_status: "legacy-preserved",
      });
    });
  }
  return migrations.map((migration) => {
    const applied = history.get(migration.name);
    if (!applied) return { name: migration.name, status: "pending", checksum: migration.checksum };
    if (applied.migration_checksum !== migration.checksum) {
      return {
        name: migration.name,
        status: "drift",
        checksum: migration.checksum,
        storedChecksum: applied.migration_checksum,
      };
    }
    return { name: migration.name, status: "applied", checksum: migration.checksum };
  });
}

async function inspectUniversityVersions(connection) {
  const { catalog, MODULE_CODE } = require("../university/schema/catalog");
  const tables = await query(
    connection,
    `SELECT 1 AS present FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'eduall_schema_versions' LIMIT 1`
  );
  if (!tables.length) {
    return catalog.map((step) => ({
      module: MODULE_CODE,
      version: step.version,
      step: step.stepName,
      status: "pending",
      checksum: step.checksum,
    }));
  }
  const rows = await query(
    connection,
    `SELECT ed_module_code, ed_version, ed_step_name, ed_checksum
       FROM eduall_schema_versions WHERE ed_module_code = ?`,
    [MODULE_CODE]
  );
  const applied = new Map(rows.map((row) => [Number(row.ed_version), row]));
  return catalog.map((step) => {
    const current = applied.get(step.version);
    if (!current) return {
      module: MODULE_CODE,
      version: step.version,
      step: step.stepName,
      status: "pending",
      checksum: step.checksum,
    };
    return {
      module: MODULE_CODE,
      version: step.version,
      step: step.stepName,
      status: current.ed_checksum === step.checksum && current.ed_step_name === step.stepName
        ? "applied"
        : "drift",
      checksum: step.checksum,
    };
  });
}

async function runMigrationBootstrap(options = {}) {
  const connection = options.connection;
  const dryRun = Boolean(options.dryRun);
  const migrations = options.migrations || discoverMigrations(options.directory);
  const logger = options.logger || console;
  const lockTimeout = Number(process.env.DB_MIGRATION_LOCK_TIMEOUT || 15);
  const databaseRows = await query(connection, "SELECT DATABASE() AS database_name");
  if (!databaseRows[0]?.database_name) throw new Error("Migration bootstrap requires a selected MySQL database.");

  let locked = false;
  const results = [];
  const started = Date.now();
  try {
    if (dryRun) {
      const status = await inspectMigrations({ connection, migrations });
      return {
        status: "dry-run",
        migrations: status,
        university: await inspectUniversityVersions(connection),
      };
    }

    const lockRows = await query(connection, "SELECT GET_LOCK(?, ?) AS acquired", [LOCK_NAME, lockTimeout]);
    if (Number(lockRows[0]?.acquired) !== 1) throw new Error(`Could not acquire migration lock ${LOCK_NAME}.`);
    locked = true;

    await createHistory(connection);
    await preserveDevHistory(connection, migrations);
    const history = await readHistory(connection);
    for (const migration of migrations) {
      const current = history.get(migration.name);
      if (current) {
        if (current.migration_checksum !== migration.checksum) {
          throw new Error(`Migration checksum drift for ${migration.name}; no DDL was run for this file.`);
        }
        results.push({ name: migration.name, status: current.migration_status || "already-applied" });
        continue;
      }
      results.push(await applyMigration(connection, migration));
    }

    const { bootstrapUniversitySchema } = options.universityBootstrap
      ? { bootstrapUniversitySchema: options.universityBootstrap }
      : require("../university/schema/bootstrap");
    const runner = async (_res, sql, params = [], select) => {
      const [rows] = await connection.query(sql, params);
      return rows;
    };
    const university = await bootstrapUniversitySchema({ ExecuteQuery: runner });
    const result = {
      status: "applied",
      lock: LOCK_NAME,
      durationMs: Date.now() - started,
      migrations: results,
      university,
    };
    logger.log(
      `[BOOT][DB MIGRATIONS] ready files=${results.length} ` +
      `applied=${results.filter((item) => item.status === "applied").length} ` +
      `degraded=0 durationMs=${result.durationMs}`
    );
    return result;
  } finally {
    if (locked) {
      try {
        await query(connection, "SELECT RELEASE_LOCK(?) AS released", [LOCK_NAME]);
      } catch (error) {
        logger.warn?.(`[BOOT][DB MIGRATIONS] lock release warning: ${error.message}`);
      }
    }
  }
}

module.exports = {
  HISTORY_TABLE,
  LOCK_NAME,
  discoverMigrations,
  inspectMigrations,
  inspectUniversityVersions,
  isPrivilegeError,
  runMigrationBootstrap,
  splitSql,
};
