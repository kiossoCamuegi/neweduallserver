"use strict";

const { DATABASE } = require("../config/Database");
const { entities } = require("./scopeManifest");

function quoteIdentifier(value) {
  if (!/^[A-Za-z0-9_]+$/.test(value)) throw new Error("Invalid sync identifier");
  return `\`${value}\``;
}

function ensureEntity(name) {
  const entity = entities.find((candidate) => candidate.name === name);
  if (!entity) {
    const error = new Error("Entidade de sincronização desconhecida.");
    error.status = 400;
    error.code = "SYNC_ENTITY_UNKNOWN";
    throw error;
  }
  return entity;
}

async function pageEntity({ tenantId, entity: entityName, after, limit, incremental = false }) {
  const entity = ensureEntity(entityName);
  const clauses = [`${quoteIdentifier(entity.tenant)} = ?`];
  const params = [tenantId];
  if (incremental) {
    if (after?.timestamp) {
      clauses.push(
        `(${quoteIdentifier(entity.timestamp)} > ? OR (` +
        `${quoteIdentifier(entity.timestamp)} = ? AND ${quoteIdentifier(entity.id)} > ?))`
      );
      params.push(after.timestamp, after.timestamp, Number(after.id) || 0);
    }
  } else if (after?.id) {
    clauses.push(`${quoteIdentifier(entity.id)} > ?`);
    params.push(Number(after.id));
  }
  const select = entity.fields.map(quoteIdentifier).join(", ");
  const [rows] = await DATABASE.query(
    `SELECT ${select}
       FROM ${quoteIdentifier(entity.table)}
      WHERE ${clauses.join(" AND ")}
      ORDER BY ${incremental ? `${quoteIdentifier(entity.timestamp)}, ` : ""}${quoteIdentifier(entity.id)}
      LIMIT ?`,
    [...params, limit + 1]
  );
  return rows;
}

async function listOfflineAccounts(tenantId) {
  const [rows] = await DATABASE.query(
    `SELECT ua.ed_user_account_id AS id,
            ua.ed_user_account_name AS name,
            ua.ed_user_account_email AS email,
            ua.ed_user_account_picture AS picture,
            ua.ed_user_account_status AS active,
            sa.ed_system_account_id AS accountId,
            ua.ed_user_account_institute_code AS legacyTenant,
            xa.ed_user_access_permissions_json,
            xa.ed_user_access_configuration,
            xa.ed_user_access_administration,
            xa.ed_user_access_pedagogicalarea,
            xa.ed_user_access_finances,
            xa.ed_user_access_library,
            xa.ed_user_access_transportation,
            xa.ed_user_access_secretary,
            xa.ed_user_access_myinstitute,
            xa.ed_user_access_portal
       FROM eduall_user_accounts ua
       INNER JOIN eduall_system_accounts sa
         ON sa.ed_system_account_userid = ua.ed_user_account_id
       LEFT JOIN eduall_user_access xa
         ON xa.ed_user_access_usercode = sa.ed_system_account_id
        AND xa.ed_user_access_institute_code = sa.ed_system_account_institute_code
      WHERE sa.ed_system_account_institute_code = ?
        AND sa.ed_system_account_deleted = 0
        AND ua.ed_user_account_deleted = 0
      `,
    [tenantId]
  );
  return rows;
}

async function getVerifier(userId, tenantId) {
  const [rows] = await DATABASE.query(
    `SELECT verifier_json
       FROM eduall_sync_offline_verifiers
      WHERE user_id = ? AND institute_code = ?
      LIMIT 1`,
    [Number(userId), tenantId]
  );
  if (!rows[0]?.verifier_json) return null;
  try {
    return JSON.parse(rows[0].verifier_json);
  } catch {
    return null;
  }
}

async function saveVerifier(userId, tenantId, verifier) {
  await DATABASE.query(
    `INSERT INTO eduall_sync_offline_verifiers
       (user_id, institute_code, verifier_json, updated_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE verifier_json = VALUES(verifier_json),
                             updated_at = CURRENT_TIMESTAMP`,
    [Number(userId), tenantId, JSON.stringify(verifier)]
  );
}

async function getAccountHash(userId, tenantId) {
  const [rows] = await DATABASE.query(
    `SELECT ua.ed_user_account_password AS passwordHash
       FROM eduall_user_accounts ua
       INNER JOIN eduall_system_accounts sa
         ON sa.ed_system_account_userid = ua.ed_user_account_id
      WHERE ua.ed_user_account_id = ?
        AND sa.ed_system_account_institute_code = ?
        AND sa.ed_system_account_deleted = 0
        AND ua.ed_user_account_deleted = 0
      LIMIT 1`,
    [Number(userId), tenantId]
  );
  return rows[0]?.passwordHash || null;
}

module.exports = {
  pageEntity,
  listOfflineAccounts,
  getVerifier,
  saveVerifier,
  getAccountHash,
};
