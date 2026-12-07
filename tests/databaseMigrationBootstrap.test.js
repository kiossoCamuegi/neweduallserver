"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  HISTORY_TABLE,
  discoverMigrations,
  inspectMigrations,
  isPrivilegeError,
  runMigrationBootstrap,
  splitSql,
} = require("../services/databaseMigrationBootstrap");

function migration(name, sql) {
  return {
    name,
    sql,
    checksum: crypto.createHash("sha256").update(sql).digest("hex"),
    statements: splitSql(sql),
  };
}

function mockConnection({ privilegeFailure = false, legacy = [] } = {}) {
  const history = new Map();
  const executed = [];
  const writes = [];
  const connection = {
    async beginTransaction() { executed.push("BEGIN"); },
    async commit() { executed.push("COMMIT"); },
    async rollback() { executed.push("ROLLBACK"); },
    async query(sql, params = []) {
      executed.push(sql);
      if (privilegeFailure && /CREATE TABLE IF NOT EXISTS eduall_database_migrations/i.test(sql)) {
        const error = new Error("CREATE command denied to user");
        error.code = "ER_TABLEACCESS_DENIED_ERROR";
        throw error;
      }
      if (/SELECT DATABASE\(\)/i.test(sql)) return [[{ database_name: "mock" }]];
      if (/GET_LOCK/i.test(sql)) return [[{ acquired: 1 }]];
      if (/RELEASE_LOCK/i.test(sql)) return [[{ released: 1 }]];
      if (/CREATE TABLE IF NOT EXISTS eduall_database_migrations/i.test(sql)) {
        return [{ affectedRows: 0 }];
      }
      if (/INFORMATION_SCHEMA\.TABLES/i.test(sql)) {
        const tableRows = [];
        if (history !== null) tableRows.push({ TABLE_NAME: HISTORY_TABLE });
        if (legacy.length) tableRows.push({ TABLE_NAME: "_dev_migrations" });
        return [tableRows];
      }
      if (/SELECT migration_file FROM _dev_migrations/i.test(sql)) {
        return [legacy.map((migration_file) => ({ migration_file }))];
      }
      if (new RegExp(`SELECT migration_name.*FROM ${HISTORY_TABLE}`, "s").test(sql)) {
        return [[...history.values()]];
      }
      if (new RegExp(`INSERT(?: IGNORE)? INTO ${HISTORY_TABLE}`, "i").test(sql)) {
        writes.push(sql);
        history.set(params[0], {
          migration_name: params[0],
          migration_checksum: params[1],
          migration_status: params[3] || "applied",
        });
        return [{ affectedRows: 1 }];
      }
      if (/CREATE TABLE example|UPDATE example/i.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`Unhandled SQL: ${sql}`);
    },
  };
  return { connection, history, executed, writes };
}

test("discovers required production migrations and ignores rollbacks", () => {
  const files = discoverMigrations();
  const names = files.map((item) => item.name);
  assert.ok(names.includes("058_custom_menu_builder.sql"));
  assert.ok(names.includes("060_rfid_contactless_wallet.sql"));
  assert.ok(names.includes("061_startup_schema_additions.sql"));
  assert.ok(!names.some((name) => name.endsWith(".down.sql")));
});

test("SQL parser preserves strings and comments while splitting statements", () => {
  assert.deepEqual(
    splitSql("CREATE TABLE x(a TEXT DEFAULT 'a;b'); -- ignored;\nUPDATE x SET a='c;d';"),
    ["CREATE TABLE x(a TEXT DEFAULT 'a;b')", "UPDATE x SET a='c;d'"]
  );
});

test("dry run and status do not execute DDL or writes", async () => {
  const db = mockConnection({ legacy: ["001_example.sql"] });
  const migrations = [migration("001_example.sql", "CREATE TABLE example(id INT);")];
  const status = await inspectMigrations({ connection: db.connection, migrations });
  assert.equal(status[0].status, "applied");
  assert.equal(db.writes.length, 0);
  assert.ok(!db.executed.some((sql) => /^CREATE /i.test(sql)));
});

test("applies once, records checksum, and uses lock and university bootstrap", async () => {
  const db = mockConnection();
  const item = migration("001_example.sql", "CREATE TABLE example(id INT);");
  const universityCalls = [];
  const options = {
    connection: db.connection,
    migrations: [item],
    logger: { log() {}, warn() {} },
    universityBootstrap: async () => {
      universityCalls.push(true);
      return { results: [] };
    },
  };
  const first = await runMigrationBootstrap(options);
  const second = await runMigrationBootstrap(options);

  assert.equal(first.migrations[0].status, "applied");
  assert.equal(second.migrations[0].status, "applied");
  assert.equal(universityCalls.length, 2);
  assert.equal(db.executed.filter((sql) => /^CREATE TABLE example/i.test(sql)).length, 1);
  assert.ok(db.executed.filter((sql) => /GET_LOCK/i.test(sql)).length === 2);
});

test("detects privilege errors and migration drift", async () => {
  const denied = mockConnection({ privilegeFailure: true });
  assert.equal(isPrivilegeError(Object.assign(new Error("denied"), {
    code: "ER_TABLEACCESS_DENIED_ERROR",
  })), true);
  await assert.rejects(
    runMigrationBootstrap({
      connection: denied.connection,
      migrations: [],
      logger: { log() {}, warn() {} },
    }),
    /CREATE command denied/
  );

  const drifted = mockConnection();
  drifted.history.set("001_example.sql", {
    migration_name: "001_example.sql",
    migration_checksum: "0".repeat(64),
  });
  await assert.rejects(
    runMigrationBootstrap({
      connection: drifted.connection,
      migrations: [migration("001_example.sql", "CREATE TABLE example(id INT);")],
      logger: { log() {}, warn() {} },
    }),
    /checksum drift/
  );
});
