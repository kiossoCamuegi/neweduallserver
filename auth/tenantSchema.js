"use strict";

let warningShown = false;

function isTenantFoundationMissingError(error) {
  if (!error) return false;
  const sqlMessage = error.sqlMessage || error.message || "";
  if (error.code === "ER_NO_SUCH_TABLE") {
    return /eduall_institute_(domains|branding)|eduall_security_events/i.test(sqlMessage);
  }
  return error.code === "ER_BAD_FIELD_ERROR"
    && /ed_tenant_(slug|status|branding_version)/i.test(sqlMessage);
}

function warnTenantFoundationFallback() {
  if (warningShown) return;
  warningShown = true;
  console.warn(
    "[tenant-auth] Esquema multi-tenant incompleto; autenticação em modo legado. "
    + "Execute `npm run tenant:migrate` numa janela de manutenção."
  );
}

module.exports = {
  isTenantFoundationMissingError,
  warnTenantFoundationFallback,
};
