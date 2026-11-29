"use strict";

const { DATABASE } = require("../config/Database");
const {
  isTenantFoundationMissingError,
  warnTenantFoundationFallback,
} = require("./tenantSchema");

function tenantAccessSql(includeTenantStatus) {
  return `
  SELECT
    ua.ed_user_account_id AS userId,
    i.ed_institute_code AS instituteCode,
    i.ed_institute_type AS instituteType
  FROM eduall_user_accounts ua
  INNER JOIN eduall_institutes i
    ON i.ed_institute_code = ?
   AND i.ed_institute_deleted = 0
   ${includeTenantStatus ? "AND i.ed_tenant_status = 'active'" : ""}
  INNER JOIN eduall_institutes_licences l
    ON l.ed_institute_licence_instituteCode = i.ed_institute_code
   AND l.ed_institute_licence_startDate <= NOW()
   AND l.ed_institute_licence_endDate > NOW()
  WHERE ua.ed_user_account_id = ?
    AND ua.ed_user_account_deleted = 0
    AND (
      BINARY ua.ed_user_account_institute_code = BINARY i.ed_institute_code
      OR EXISTS (
        SELECT 1
        FROM eduall_user_institutes ui
        WHERE ui.ed_user_institute_userCode = ua.ed_user_account_id
          AND BINARY ui.ed_user_institute_code = BINARY i.ed_institute_code
          AND ui.ed_user_institute_deleted = 0
      )
      OR EXISTS (
        SELECT 1
        FROM eduall_system_accounts sa
        WHERE sa.ed_system_account_userid = ua.ed_user_account_id
          AND BINARY sa.ed_system_account_institute_code = BINARY i.ed_institute_code
          AND sa.ed_system_account_deleted = 0
      )
    )
  LIMIT 1
`;
}

const TENANT_ACCESS_SQL = tenantAccessSql(true);
const LEGACY_TENANT_ACCESS_SQL = tenantAccessSql(false);

function listTenantAccessSql(includeTenantStatus) {
  return `
    SELECT DISTINCT
            i.ed_institute_code AS instituteCode,
            ${includeTenantStatus ? "i.ed_tenant_slug AS slug," : "NULL AS slug,"}
            i.ed_institute_name AS displayName,
            i.ed_institute_type AS instituteType
       FROM eduall_user_accounts ua
       INNER JOIN eduall_institutes i
         ON i.ed_institute_deleted = 0
        ${includeTenantStatus ? "AND i.ed_tenant_status = 'active'" : ""}
       INNER JOIN eduall_institutes_licences l
         ON l.ed_institute_licence_instituteCode = i.ed_institute_code
        AND l.ed_institute_licence_startDate <= NOW()
        AND l.ed_institute_licence_endDate > NOW()
      WHERE ua.ed_user_account_id = ?
        AND ua.ed_user_account_deleted = 0
        AND (
          BINARY ua.ed_user_account_institute_code = BINARY i.ed_institute_code
          OR EXISTS (
            SELECT 1
            FROM eduall_user_institutes ui
            WHERE ui.ed_user_institute_userCode = ua.ed_user_account_id
              AND BINARY ui.ed_user_institute_code = BINARY i.ed_institute_code
              AND ui.ed_user_institute_deleted = 0
          )
          OR EXISTS (
            SELECT 1
            FROM eduall_system_accounts sa
            WHERE sa.ed_system_account_userid = ua.ed_user_account_id
              AND BINARY sa.ed_system_account_institute_code = BINARY i.ed_institute_code
              AND sa.ed_system_account_deleted = 0
          )
        )
      ORDER BY i.ed_institute_name ASC`;
}

const LIST_TENANT_ACCESS_SQL = listTenantAccessSql(true);
const LEGACY_LIST_TENANT_ACCESS_SQL = listTenantAccessSql(false);

async function queryWithLegacyFallback(sql, legacySql, params) {
  try {
    const [rows] = await DATABASE.query(sql, params);
    return rows;
  } catch (error) {
    if (!isTenantFoundationMissingError(error)) throw error;
    warnTenantFoundationFallback();
    const [rows] = await DATABASE.query(legacySql, params);
    return rows;
  }
}

async function getUserTenantAccess(userId, instituteCode) {
  const numericUserId = Number(userId);
  const normalizedInstituteCode = String(instituteCode || "").trim();

  if (!numericUserId || !normalizedInstituteCode) return null;

  const rows = await queryWithLegacyFallback(TENANT_ACCESS_SQL, LEGACY_TENANT_ACCESS_SQL, [
    normalizedInstituteCode,
    numericUserId,
  ]);

  return rows?.[0] || null;
}

async function requireUserTenantAccess(userId, instituteCode) {
  const access = await getUserTenantAccess(userId, instituteCode);
  if (!access) {
    const error = new Error("O utilizador não tem acesso ativo a esta escola.");
    error.status = 403;
    error.code = "TENANT_ACCESS_DENIED";
    throw error;
  }
  return access;
}

async function listUserTenantAccesses(userId) {
  const numericUserId = Number(userId);
  if (!numericUserId) return [];
  const rows = await queryWithLegacyFallback(
    LIST_TENANT_ACCESS_SQL,
    LEGACY_LIST_TENANT_ACCESS_SQL,
    [numericUserId]
  );
  return rows;
}

async function resolvePortalTenant(userId, preferredInstituteCode = null) {
  if (preferredInstituteCode) {
    return requireUserTenantAccess(userId, preferredInstituteCode);
  }
  const memberships = await listUserTenantAccesses(userId);
  return memberships[0] || null;
}

module.exports = {
  getUserTenantAccess,
  listUserTenantAccesses,
  resolvePortalTenant,
  requireUserTenantAccess,
};
