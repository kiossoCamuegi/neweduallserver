"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("login usa Host ou credenciais e valida membership sem código no body", () => {
  const source = read("Controllers/Users.js");
  const login = source.slice(source.indexOf("const Login = async"), source.indexOf("const RegisterUserAccount"));
  assert.match(login, /resolveLoginTenant\(req\)/);
  assert.match(login, /let instituteCode = selectedTenant\?\.instituteCode \|\| null/);
  assert.match(login, /resolvePortalTenant/);
  assert.match(login, /SQL_USERNAME/);
  assert.match(login, /requireUserTenantAccess/);
  assert.match(login, /establishAuthenticatedSession/);
  assert.match(login, /INVALID_CREDENTIALS/);
  assert.doesNotMatch(login, /req\.body\?\.instituteCode/);
  assert.doesNotMatch(login, /TENANT_NOT_FOUND/);
});

test("refresh e socket revalidam o tenant", () => {
  assert.match(read("Controllers/RefreshToken.js"), /TENANT_SESSION_MISMATCH/);
  assert.match(read("auth/sessionTokens.js"), /REFRESH_TENANT_MISMATCH/);
  assert.match(read("realtime/realtime.js"), /SOCKET_TENANT_MISMATCH/);
  const socketAuth = read("sockets/socketTenantAuth.js");
  assert.match(socketAuth, /jwt\.verify\(token, process\.env\.ACCESS_TOKEN_SECRET\)/);
  assert.match(socketAuth, /requireUserTenantAccess/);
  assert.match(socketAuth, /socket\.join\(`inst:\$\{auth\.instituteCode\}`\)/);
  assert.doesNotMatch(read("sockets/SocketMain.js"), /payload\?\.instituteCode/);
});

test("cookie auxiliar é apenas uma dica e não existe redirect automático", () => {
  const cookie = read("auth/adminTenantCookie.js");
  assert.match(cookie, /isValidTenantSlug\(slug\)/);
  assert.match(cookie, /COOKIE_NAME = "last_admin_tenant"/);
  assert.equal(fs.existsSync(path.join(root, "middleware/AdminTenantRedirect.js")), false);
});

test("login social e refresh vinculam o token ao tenant", () => {
  const social = read("routes/Auth.js");
  const refresh = read("Controllers/RefreshToken.js");
  assert.match(social, /establishSocialSession/);
  assert.match(social, /tenantId: tenant\.instituteCode/);
  assert.match(refresh, /tenantId:\s+cr_institutecode/);
  assert.match(refresh, /requireUserTenantAccess/);
});

test("rotas autenticadas usam o tenant da sessão no domínio central", () => {
  const source = read("middleware/VerifyToken.js");
  assert.doesNotMatch(source, /ADMIN_SUBDOMAIN_REQUIRED/);
  assert.match(source, /TENANT_REQUIRED/);
  assert.match(source, /isLegacyAssetRequest/);
  assert.match(source, /req\.tenantContext = await requireUserTenantAccess/);
  assert.doesNotMatch(read("app.js"), /app\.use\(AdminTenantRedirect\)/);
});
