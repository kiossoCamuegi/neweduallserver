"use strict";

const ExecuteQuery = require("../Functions/ExecuteQuery");
const {
  TENANT_COLUMNS,
  scopeTenantSql,
} = require("./tenantSqlScope");

function tenantCodeFromContext(context) {
  if (typeof context === "string") return context.trim();
  return String(
    context?.instituteCode
    || context?.tenant?.instituteCode
    || context?.session?.user?.eduall_user_session_curentinstitute
    || ""
  ).trim();
}

function referencedTenantTable(sql) {
  const source = String(sql || "");
  return Object.entries(TENANT_COLUMNS)
    .find(([table]) => {
      const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?<![a-z0-9_])${escaped}(?![a-z0-9_])`, "i").test(source);
    });
}

async function tenantQuery(context, res, sql, params = [], isSelect = true, audit) {
  const tenantCode = tenantCodeFromContext(context);
  if (!tenantCode) {
    const error = new Error("Contexto de tenant em falta.");
    error.status = 403;
    error.code = "TENANT_CONTEXT_REQUIRED";
    throw error;
  }

  const scoped = scopeTenantSql(sql, tenantCode);
  if (referencedTenantTable(sql) && !scoped.scoped) {
    const error = new Error("Não foi possível aplicar o isolamento de tenant à query.");
    error.status = 500;
    error.code = "TENANT_QUERY_UNSCOPED";
    throw error;
  }

  return ExecuteQuery(res, scoped.sql, params, isSelect, audit);
}

tenantQuery.TENANT_COLUMNS = TENANT_COLUMNS;
tenantQuery.tenantCodeFromContext = tenantCodeFromContext;
tenantQuery.referencedTenantTable = referencedTenantTable;

module.exports = tenantQuery;
