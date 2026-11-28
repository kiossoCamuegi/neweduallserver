"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("login administrativo usa tenant do Host e valida membership", () => {
  const source = read("Controllers/Users.js");
  const login = source.slice(source.indexOf("const Login = async"), source.indexOf("const RegisterUserAccount"));
  assert.match(login, /req\.tenant\.instituteCode/);
  assert.match(login, /requireUserTenantAccess/);
  assert.match(login, /establishAuthenticatedSession/);
  assert.doesNotMatch(login, /req\.body\.tenant/);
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

test("redirect auxiliar usa apenas slug e remove IDs", () => {
  const cookie = read("auth/adminTenantCookie.js");
  const redirect = read("middleware/AdminTenantRedirect.js");
  assert.match(cookie, /isValidTenantSlug\(slug\)/);
  assert.match(cookie, /COOKIE_NAME = "last_admin_tenant"/);
  assert.match(redirect, /removeResourceIds\(req\.path\)/);
  assert.match(redirect, /res\.redirect\(302/);
});

test("login social e refresh vinculam o token ao tenant", () => {
  const social = read("routes/Auth.js");
  const refresh = read("Controllers/RefreshToken.js");
  assert.match(social, /establishSocialSession/);
  assert.match(social, /tenantId: tenant\.instituteCode/);
  assert.match(refresh, /tenantId:\s+cr_institutecode/);
  assert.match(refresh, /requireUserTenantAccess/);
});

test("rotas administrativas sem subdomínio são rejeitadas no servidor", () => {
  const source = read("middleware/VerifyToken.js");
  assert.match(source, /req\.isAdminRequest && !req\.tenant/);
  assert.match(source, /ADMIN_SUBDOMAIN_REQUIRED/);
});
