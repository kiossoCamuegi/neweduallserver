"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  isTenantFoundationMissingError,
} = require("../auth/tenantSchema");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("reconhece apenas erros de esquema multi-tenant em falta", () => {
  assert.equal(isTenantFoundationMissingError({
    code: "ER_BAD_FIELD_ERROR",
    sqlMessage: "Unknown column 'i.ed_tenant_status' in 'where clause'",
  }), true);
  assert.equal(isTenantFoundationMissingError({
    code: "ER_NO_SUCH_TABLE",
    sqlMessage: "Table 'eduall_institute_domains' doesn't exist",
  }), true);
  assert.equal(isTenantFoundationMissingError({
    code: "ER_BAD_FIELD_ERROR",
    sqlMessage: "Unknown column 'ed_outra_coluna' in 'where clause'",
  }), false);
  assert.equal(isTenantFoundationMissingError({ code: "ECONNREFUSED" }), false);
});

test("login mantém caminho legado quando a migração 051 ainda não foi aplicada", () => {
  const login = read("Controllers/Users.js");
  const access = read("auth/tenantAccess.js");
  const institute = read("auth/loginTenant.js");

  assert.doesNotMatch(
    login,
    /AND\s+i\.ed_tenant_status\s*=\s*'active'/
  );
  assert.match(access, /LEGACY_TENANT_ACCESS_SQL/);
  assert.match(access, /queryWithLegacyFallback/);
  assert.match(institute, /LEGACY_INSTITUTE_BY_CODE_SQL/);
  assert.match(institute, /isTenantFoundationMissingError/);
});
