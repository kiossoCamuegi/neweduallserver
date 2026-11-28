"use strict";

const path = require("node:path");
const { DATABASE } = require("../config/Database");
const { IMAGE_RULES } = require("../config/legacyAssetPolicies");

const CACHE_TTL_MS = 60_000;
const accessCache = new Map();

function variants(req, relativePath) {
  const decoded = decodeURIComponent(relativePath).replace(/\\/g, "/");
  const basename = path.basename(decoded);
  const fullPath = `${req.baseUrl}/${decoded}`.replace(/\/+/g, "/");
  return {
    decoded,
    fullPath,
    values: [...new Set([
      decoded,
      fullPath,
      basename,
      `/${decoded}`,
      `%/${basename}`,
      `%${basename}`,
    ])],
  };
}

function pathPredicate(column, values) {
  return `(${values.map((value, index) => (
    value.includes("%") ? `${column} LIKE ?` : `${column} = ?`
  )).join(" OR ")})`;
}

function ownerPredicate(rule, req) {
  if (Number(req.user?.cr_usertype) !== 1) return { sql: "", params: [] };
  const userId = Number(req.user?.cr_usercode);
  if (rule.owner === "student") {
    return {
      sql: ` AND EXISTS (
        SELECT 1 FROM eduall_users_student_accounts usa
         WHERE usa.ed_user_std_account_studentCode = t.${rule.id}
           AND usa.ed_user_std_account_userCode = ?
           AND usa.ed_user_std_account_instituteCode = t.${rule.tenantColumn}
           AND usa.ed_user_std_account_deleted = 0
      )`,
      params: [userId],
    };
  }
  if (rule.owner === "employee") {
    return {
      sql: ` AND EXISTS (
        SELECT 1 FROM eduall_user_institutes ui
         WHERE ui.ed_user_institute_employeeCode = t.${rule.id}
           AND ui.ed_user_institute_userCode = ?
           AND ui.ed_user_institute_code = t.${rule.tenantColumn}
           AND ui.ed_user_institute_deleted = 0
      )`,
      params: [userId],
    };
  }
  return { sql: " AND 1 = 0", params: [] };
}

async function imageRecordBelongsToTenant(req, relativePath, instituteCode) {
  const [category] = relativePath.split("/").filter(Boolean);
  const basename = path.basename(relativePath);
  const rootPrefixRules = [
    ["eduallsys_file_student_picture", IMAGE_RULES.students],
    ["eduall_file_student_picture", IMAGE_RULES.students],
    ["eduallsys_file_employee_picture", IMAGE_RULES.employees],
    ["eduallsys_file_product_image", IMAGE_RULES.products],
    ["eduallsys_file_book_cover", IMAGE_RULES.books],
    ["eduallsys_file_vehicle_picture", IMAGE_RULES.vehicles],
  ];
  const rule = IMAGE_RULES[category]
    || rootPrefixRules.find(([prefix]) => basename.startsWith(prefix))?.[1];
  if (!rule) return false;

  const pathValues = variants(req, relativePath);
  const owner = ownerPredicate(rule, req);
  const sql = `
    SELECT 1
      FROM ${rule.table} t
     WHERE t.${rule.tenantColumn} = ?
       AND ${pathPredicate(`t.${rule.pathColumn}`, pathValues.values)}
       ${owner.sql}
     LIMIT 1`;
  const params = [instituteCode, ...pathValues.values, ...owner.params];
  const [rows] = await DATABASE.query(sql, params);
  return Boolean(rows[0]);
}

async function fileRecordBelongsToTenant(req, relativePath, instituteCode) {
  const pathValues = variants(req, relativePath);
  const [rows] = await DATABASE.query(
    `SELECT 1
       FROM eduall_files
      WHERE ed_file_institute_code = ?
        AND ed_file_deleted = 0
        AND (
          ${pathPredicate("ed_file_name", pathValues.values)}
          OR ${pathPredicate("ed_file_link", pathValues.values)}
        )
      LIMIT 1`,
    [instituteCode, ...pathValues.values, ...pathValues.values]
  );
  return Boolean(rows[0]);
}

async function userImageBelongsToTenant(req, relativePath, instituteCode) {
  const pathValues = variants(req, relativePath);
  const userId = Number(req.user?.cr_usercode);
  const selfOnly = Number(req.user?.cr_usertype) === 1;
  const [rows] = await DATABASE.query(
    `SELECT 1
       FROM eduall_user_accounts ua
      WHERE ${pathPredicate("ua.ed_user_account_picture", pathValues.values)}
        AND ua.ed_user_account_deleted = 0
        AND (
          ? = 0
          OR ua.ed_user_account_id = ?
        )
        AND (
          ua.ed_user_account_institute_code = ?
          OR EXISTS (
            SELECT 1 FROM eduall_user_institutes ui
             WHERE ui.ed_user_institute_userCode = ua.ed_user_account_id
               AND ui.ed_user_institute_code = ?
               AND ui.ed_user_institute_deleted = 0
          )
        )
      LIMIT 1`,
    [...pathValues.values, selfOnly ? 1 : 0, userId, instituteCode, instituteCode]
  );
  return Boolean(rows[0]);
}

async function isAuthorized(req) {
  const instituteCode = String(
    req.tenantContext?.instituteCode
    || req.user?.tenantId
    || req.user?.cr_institutecode
    || ""
  );
  const relativePath = String(req.path || "").replace(/^\/+/, "");
  if (!instituteCode || !relativePath || relativePath.includes("..")) return false;

  const [topLevel] = relativePath.split("/").filter(Boolean);
  if (req.baseUrl === "/images") {
    if (
      topLevel === "users"
      || /^eduallsys_file_user_account_picture/i.test(topLevel)
    ) {
      return userImageBelongsToTenant(req, relativePath, instituteCode);
    }
    return imageRecordBelongsToTenant(req, relativePath, instituteCode);
  }
  return fileRecordBelongsToTenant(req, relativePath, instituteCode);
}

function AuthorizeLegacyAsset(req, res, next) {
  const instituteCode = String(
    req.tenantContext?.instituteCode
    || req.user?.tenantId
    || req.user?.cr_institutecode
    || ""
  );
  const key = `${instituteCode}:${req.user?.cr_usercode || 0}:${req.originalUrl}`;
  const cached = accessCache.get(key);
  if (cached?.expiresAt > Date.now()) {
    if (cached.allowed) return next();
    return res.status(404).end();
  }

  return isAuthorized(req)
    .then((allowed) => {
      accessCache.set(key, { allowed, expiresAt: Date.now() + CACHE_TTL_MS });
      if (allowed) return next();
      console.warn("[asset-denied]", {
        requestId: req.requestId,
        tenantId: instituteCode,
        userId: req.user?.cr_usercode,
        path: req.originalUrl,
      });
      return res.status(404).end();
    })
    .catch(next);
}

module.exports = AuthorizeLegacyAsset;
