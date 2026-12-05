"use strict";

const { DATABASE } = require("../config/Database");
const {
  isTenantFoundationMissingError,
  warnTenantFoundationFallback,
} = require("./tenantSchema");

const INSTITUTE_BY_CODE_SQL = `
  SELECT i.ed_institute_code AS instituteCode,
         i.ed_tenant_slug AS slug,
         i.ed_tenant_status AS tenantStatus,
         i.ed_institute_status AS instituteStatus,
         i.ed_institute_deleted AS instituteDeleted,
         i.ed_institute_type AS instituteType,
         EXISTS (
           SELECT 1
             FROM eduall_institutes_licences l
            WHERE l.ed_institute_licence_instituteCode = i.ed_institute_code
              AND l.ed_institute_licence_startDate <= NOW()
              AND l.ed_institute_licence_endDate > NOW()
         ) AS licenceActive
    FROM eduall_institutes i
   WHERE i.ed_institute_code = ?
   LIMIT 1`;

const LEGACY_INSTITUTE_BY_CODE_SQL = `
  SELECT i.ed_institute_code AS instituteCode,
         NULL AS slug,
         'active' AS tenantStatus,
         i.ed_institute_status AS instituteStatus,
         i.ed_institute_deleted AS instituteDeleted,
         i.ed_institute_type AS instituteType,
         EXISTS (
           SELECT 1
             FROM eduall_institutes_licences l
            WHERE l.ed_institute_licence_instituteCode = i.ed_institute_code
              AND l.ed_institute_licence_startDate <= NOW()
              AND l.ed_institute_licence_endDate > NOW()
         ) AS licenceActive
    FROM eduall_institutes i
   WHERE i.ed_institute_code = ?
   LIMIT 1`;

function normalizeInstituteCode(value) {
  return String(value || "").trim().slice(0, 100);
}

async function findInstituteByCode(value) {
  const instituteCode = normalizeInstituteCode(value);
  if (!instituteCode) return null;
  let rows;
  try {
    [rows] = await DATABASE.query(INSTITUTE_BY_CODE_SQL, [instituteCode]);
  } catch (error) {
    if (!isTenantFoundationMissingError(error)) throw error;
    warnTenantFoundationFallback();
    [rows] = await DATABASE.query(LEGACY_INSTITUTE_BY_CODE_SQL, [instituteCode]);
  }
  return rows?.[0] || null;
}

function instituteAvailability(row) {
  if (!row) return "not_found";
  if (
    row.tenantStatus !== "active"
    || Number(row.instituteDeleted) !== 0
    || Number(row.licenceActive) !== 1
  ) {
    return "unavailable";
  }
  return "active";
}

async function resolveLoginTenant(req) {
  // A escola vem do Host quando este a identifica. No domínio central, deve
  // vir das credenciais e não de uma sessão anterior (o login roda sessão).
  const requestedHostCode = ["host", "subdomain", "query"].includes(req.tenant?.source)
    ? normalizeInstituteCode(req.tenant?.instituteCode)
    : "";
  const requestedCode = requestedHostCode;
  if (!requestedCode) {
    return {
      source: "missing",
      row: null,
      availability: "not_found",
    };
  }

  const row = await findInstituteByCode(requestedCode);
  return {
    source: req.tenant?.source || "missing",
    row,
    availability: instituteAvailability(row),
  };
}

module.exports = {
  findInstituteByCode,
  instituteAvailability,
  normalizeInstituteCode,
  resolveLoginTenant,
};
