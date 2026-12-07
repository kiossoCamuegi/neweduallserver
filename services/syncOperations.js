"use strict";

const handlers = new Map();

class SyncOperationError extends Error {
  constructor(code, params = {}, httpStatus = 422) {
    super(code);
    this.code = code;
    this.params = params;
    this.httpStatus = httpStatus;
  }
}

function registerSyncOperation(entity, handler) {
  const name = String(entity || "").trim();
  if (!name || typeof handler?.apply !== "function") throw new TypeError("Invalid sync operation handler");
  handlers.set(name, handler);
  return () => handlers.delete(name);
}

function installManifestOperations(manifestEntities) {
  const { permissionActionAllowed } = require("../auth/accessPermissions");
  for (const entity of manifestEntities) {
    registerSyncOperation(entity.name, {
      authorize: async (operation, context) => {
        if (entity.module === "settings") return true;
        const action = operation.type === "create" ? "create"
          : operation.type === "delete" ? "delete" : "edit";
        return permissionActionAllowed(context.permissions?.access, entity.module, action);
      },
      apply: async (operation, context, connection) => applyManifestOperation(
        entity, operation, context, connection
      ),
    });
  }
}

function assertIdentifier(value) {
  if (!/^[A-Za-z0-9_]+$/.test(String(value))) throw new SyncOperationError("SYNC_ENTITY_INVALID");
  return String(value);
}

async function applyManifestOperation(entity, operation, context, connection) {
  const table = assertIdentifier(entity.table);
  const id = assertIdentifier(entity.id);
  const tenant = assertIdentifier(entity.tenant);
  const fields = new Set(entity.fields.map(assertIdentifier));
  const patch = Object.fromEntries(Object.entries(operation.patch || {})
    .filter(([field]) => fields.has(field) && ![id, tenant].includes(field)));

  if (operation.type === "action") throw new SyncOperationError("SYNC_ACTION_UNSUPPORTED");
  if (operation.type === "create") {
    const values = { ...patch, [tenant]: context.schoolId };
    const columns = Object.keys(values).map(assertIdentifier);
    const [created] = await connection.query(
      `INSERT INTO \`${table}\` (${columns.map((field) => `\`${field}\``).join(",")})
       VALUES (${columns.map(() => "?").join(",")})`,
      columns.map((field) => values[field])
    );
    const [rows] = await connection.query(
      `SELECT * FROM \`${table}\` WHERE \`${id}\` = ? AND \`${tenant}\` = ? LIMIT 1`,
      [created.insertId, context.schoolId]
    );
    return {
      opId: operation.opId,
      status: "ok",
      record: rows[0],
      remapIds: { [operation.rowId]: created.insertId },
    };
  }

  const [rows] = await connection.query(
    `SELECT * FROM \`${table}\`
      WHERE \`${id}\` = ? AND \`${tenant}\` = ?
      FOR UPDATE`,
    [operation.rowId, context.schoolId]
  );
  if (!rows[0]) throw new SyncOperationError("RECORD_NOT_FOUND", {}, 404);
  if (Number(rows[0].version) !== Number(operation.baseVersion)) {
    const error = new SyncOperationError("VERSION_CONFLICT", {}, 409);
    error.remote = rows[0];
    throw error;
  }

  if (operation.type === "delete") {
    await connection.query(
      `UPDATE \`${table}\` SET \`${entity.deleted}\` = 1, version = version + 1
        WHERE \`${id}\` = ? AND \`${tenant}\` = ?`,
      [operation.rowId, context.schoolId]
    );
  } else {
    const columns = Object.keys(patch);
    if (!columns.length) throw new SyncOperationError("SYNC_PATCH_EMPTY");
    const assignments = [];
    const values = [];
    for (const field of columns) {
      const delta = patch[field];
      if (delta && typeof delta === "object" && Object.hasOwn(delta, "delta")) {
        assignments.push(`\`${field}\` = COALESCE(\`${field}\`, 0) + ?`);
        values.push(Number(delta.delta));
      } else {
        assignments.push(`\`${field}\` = ?`);
        values.push(delta);
      }
    }
    await connection.query(
      `UPDATE \`${table}\` SET ${assignments.join(",")}, version = version + 1
        WHERE \`${id}\` = ? AND \`${tenant}\` = ? AND version = ?`,
      [...values, operation.rowId, context.schoolId, operation.baseVersion]
    );
  }
  const [updated] = await connection.query(
    `SELECT * FROM \`${table}\` WHERE \`${id}\` = ? AND \`${tenant}\` = ? LIMIT 1`,
    [operation.rowId, context.schoolId]
  );
  return { opId: operation.opId, status: "ok", record: updated[0] };
}

function safeOperation(operation) {
  return operation
    && typeof operation.opId === "string"
    && typeof operation.entity === "string"
    && operation.rowId !== undefined
    && ["create", "update", "delete", "action"].includes(operation.type);
}

async function processOperation(connection, operation, context) {
  if (!safeOperation(operation)) throw new SyncOperationError("SYNC_OPERATION_INVALID");
  if (operation.schoolId && String(operation.schoolId) !== String(context.schoolId)) {
    throw new SyncOperationError("TENANT_MISMATCH", {}, 403);
  }

  const [seen] = await connection.query(
    "SELECT resultJson FROM processed_ops WHERE opId = ? AND schoolId = ?",
    [operation.opId, context.schoolId]
  );
  if (seen[0]) return { ...JSON.parse(seen[0].resultJson), duplicate: true };

  const handler = handlers.get(operation.entity);
  if (!handler) throw new SyncOperationError("SYNC_ENTITY_UNSUPPORTED");
  if (handler.authorize) {
    const allowed = await handler.authorize(operation, context, connection);
    if (!allowed) throw new SyncOperationError("FORBIDDEN", {}, 403);
  }

  const result = await handler.apply(operation, context, connection);
  await connection.query(
    "INSERT INTO processed_ops (opId, schoolId, userId, resultJson, createdAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)",
    [operation.opId, context.schoolId, context.userId, JSON.stringify(result)]
  );
  return result;
}

async function pushOperations(pool, operations, context) {
  const connection = await pool.getConnection();
  try {
    const results = [];
    for (const operation of operations) {
      await connection.beginTransaction();
      try {
        const result = await processOperation(connection, operation, context);
        await connection.commit();
        results.push(result);
      } catch (error) {
        await connection.rollback();
        if (error.httpStatus === 409 && error.remote) {
          results.push({ opId: operation.opId, status: "conflict", remote: error.remote });
        } else if (error instanceof SyncOperationError) {
          results.push({
            opId: operation?.opId,
            status: "rejected",
            error: { code: error.code, params: error.params },
          });
        } else {
          throw error;
        }
      }
    }
    return results;
  } finally {
    connection.release();
  }
}

module.exports = {
  SyncOperationError, applyManifestOperation, handlers, installManifestOperations,
  processOperation, pushOperations, registerSyncOperation,
};
