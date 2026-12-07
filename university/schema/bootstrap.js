"use strict";

const { MODULE_CODE, catalog } = require("./catalog");

const LOCK_NAME = "eduall_schema_university";
const IDENTIFIER = /^[a-z][a-z0-9_]*$/i;

function assertIdentifier(value, label) {
  if (!IDENTIFIER.test(String(value || ""))) {
    throw new Error(`Invalid ${label} in university schema catalog.`);
  }
  return `\`${value}\``;
}

async function query(res, sql, params, select, runner) {
  return runner(res, sql, params, select, {
    db: "eduall_schema_versions",
    type: select ? "select" : "ddl",
  });
}

async function tableExists(res, table, runner) {
  const rows = await query(res,
    `SELECT 1 AS present
       FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1`,
    [table], true, runner);
  return rows.length > 0;
}

async function columnExists(res, table, column, runner) {
  const rows = await query(res,
    `SELECT 1 AS present
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [table, column], true, runner);
  return rows.length > 0;
}

async function indexExists(res, table, index, runner) {
  const rows = await query(res,
    `SELECT 1 AS present
       FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [table, index], true, runner);
  return rows.length > 0;
}

async function applyOperation(res, operation, runner) {
  const table = assertIdentifier(operation.table, "table");
  if (operation.kind === "createTable") {
    if (!(await tableExists(res, operation.table, runner))) {
      await query(res, operation.sql, [], false, runner);
      return "created";
    }
    return "exists";
  }

  if (operation.kind === "addColumns") {
    if (!(await tableExists(res, operation.table, runner))) {
      throw new Error(
        `Required canonical table ${operation.table} is absent; refusing to duplicate it.`
      );
    }
    let changed = 0;
    for (const [column, definition] of operation.columns) {
      assertIdentifier(column, "column");
      if (await columnExists(res, operation.table, column, runner)) continue;
      await query(res,
        `ALTER TABLE ${table} ADD COLUMN \`${column}\` ${definition}`,
        [], false, runner);
      changed += 1;
    }
    return `columns:${changed}`;
  }

  if (operation.kind === "addIndex") {
    if (!(await tableExists(res, operation.table, runner))) {
      throw new Error(`Cannot index absent canonical table ${operation.table}.`);
    }
    assertIdentifier(operation.name, "index");
    const columns = operation.columns.map((column) => assertIdentifier(column, "index column"));
    if (await indexExists(res, operation.table, operation.name, runner)) return "exists";
    await query(res,
      `CREATE INDEX \`${operation.name}\` ON ${table} (${columns.join(", ")})`,
      [], false, runner);
    return "created";
  }

  throw new Error(`Unsupported schema operation ${operation.kind}.`);
}

async function getVersionRow(res, step, runner) {
  const rows = await query(res,
    `SELECT ed_checksum, ed_step_name
       FROM eduall_schema_versions
      WHERE ed_module_code = ? AND ed_version = ?`,
    [step.moduleCode, step.version], true, runner);
  return rows[0] || null;
}

async function bootstrapUniversitySchema(options = {}) {
  const customRunner = options.ExecuteQuery;
  const connection = customRunner
    ? null
    : await require("../../config/Database").DATABASE.getConnection();
  const runner = customRunner || (async (_res, sql, params, select) => {
    const [rows] = await connection.query(sql, params);
    return rows;
  });
  const res = options.res || {
    req: {
      session: { user: { eduall_user_session_network_mode: "online" } },
    },
  };
  const timeout = Number.isInteger(options.lockTimeoutSeconds)
    ? options.lockTimeoutSeconds
    : 30;
  let locked = false;
  const results = [];

  try {
    const database = await query(res, "SELECT DATABASE() AS database_name", [], true, runner);
    if (!database.length || !database[0].database_name) {
      throw new Error("University schema bootstrap requires an online MySQL database.");
    }

    const lockRows = await query(res, "SELECT GET_LOCK(?, ?) AS acquired", [LOCK_NAME, timeout], true, runner);
    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new Error(`Could not acquire MySQL schema lock ${LOCK_NAME}.`);
    }
    locked = true;
  } catch (error) {
    connection?.release();
    throw error;
  }

  try {
    await applyOperation(res, catalog[0].operations[0], runner);
    for (const step of catalog) {
      const current = await getVersionRow(res, step, runner);
      if (current) {
        if (current.ed_checksum !== step.checksum || current.ed_step_name !== step.stepName) {
          throw new Error(
            `Schema drift for ${step.moduleCode} v${step.version}: stored checksum does not match.`
          );
        }
        results.push({ version: step.version, step: step.stepName, status: "already-applied" });
        continue;
      }

      const changes = [];
      for (const operation of step.operations) {
        changes.push(await applyOperation(res, operation, runner));
      }
      await query(res,
        `INSERT INTO eduall_schema_versions
           (ed_module_code, ed_version, ed_step_name, ed_checksum)
         VALUES (?, ?, ?, ?)`,
        [step.moduleCode, step.version, step.stepName, step.checksum],
        false, runner);
      results.push({
        version: step.version,
        step: step.stepName,
        status: "applied",
        changes,
      });
    }
    return { module: MODULE_CODE, lock: LOCK_NAME, results };
  } finally {
    if (locked) {
      await query(res, "SELECT RELEASE_LOCK(?) AS released", [LOCK_NAME], true, runner);
    }
    connection?.release();
  }
}

module.exports = {
  bootstrapUniversitySchema,
  applyOperation,
  LOCK_NAME,
};

if (require.main === module) {
  bootstrapUniversitySchema()
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => {
      console.error(`[university:schema] ${error.message}`);
      process.exitCode = 1;
    });
}
