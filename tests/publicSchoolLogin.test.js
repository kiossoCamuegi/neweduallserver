"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  instituteAvailability,
  normalizeInstituteCode,
  resolveLoginTenant,
} = require("../auth/loginTenant");
const { publicBranding } = require("../Controllers/PublicSchoolBranding");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("código da escola é normalizado e a disponibilidade distingue estados", () => {
  assert.equal(normalizeInstituteCode("  DEV-ESCOLA-A  "), "DEV-ESCOLA-A");
  assert.equal(instituteAvailability(null), "not_found");
  assert.equal(instituteAvailability({
    tenantStatus: "suspended",
    instituteStatus: 1,
    instituteDeleted: 0,
    licenceActive: 1,
  }), "unavailable");
  assert.equal(instituteAvailability({
    tenantStatus: "active",
    instituteStatus: 1,
    instituteDeleted: 0,
    licenceActive: 1,
  }), "active");
});

test("branding público expõe apenas os campos visuais permitidos", () => {
  const branding = publicBranding({
    displayName: "Escola A",
    logoUrl: "/logo-a.svg",
    primaryColor: "#0B6E4F",
    instituteCode: "DEV-ESCOLA-A",
    userCount: 500,
  });
  assert.equal(branding.displayName, "Escola A");
  assert.equal(branding.logoUrl, "/logo-a.svg");
  assert.equal(branding.primaryColor, "#0B6E4F");
  assert.equal(Object.hasOwn(branding, "instituteCode"), false);
  assert.equal(Object.hasOwn(branding, "userCount"), false);
});

test("rotas públicas não dependem do tenant do Host", () => {
  const app = read("app.js");
  const brandingIndex = app.indexOf('"/public/school-branding"');
  const resolverIndex = app.indexOf("if (ResolveTenant) app.use(ResolveTenant)");
  assert.ok(brandingIndex > 0);
  assert.ok(resolverIndex > brandingIndex);
  assert.match(app, /publicBrandingLimiter/);

  const routes = read("routes/index.js");
  assert.match(routes, /router\.post\('\/login', loginIpLimiter, loginCodeLimiter, Login\)/);
});

test("resolver usa a sessão quando não há tenant explícito no Host", () => {
  const resolver = read("middleware/ResolveTenant.js");
  assert.match(resolver, /eduall_user_session_curentinstitute/);
  assert.match(resolver, /row = await findTenantByCode\(sessionInstituteCode\)/);
  assert.match(resolver, /source = row \? "session" : "session"/);
});

test("login no domínio central não reutiliza o tenant de uma sessão anterior", async () => {
  const resolution = await resolveLoginTenant({
    tenant: { source: "session", instituteCode: "DEV-ESCOLA-B" },
    session: {
      user: { eduall_user_session_curentinstitute: "DEV-ESCOLA-B" },
    },
  });
  assert.deepEqual(resolution, {
    source: "missing",
    row: null,
    availability: "not_found",
  });
});

test("contexto com cookies não é cacheável publicamente", () => {
  const context = read("Controllers/TenantContext.js");
  assert.match(context, /hasRequestCookie \? "Host, Cookie" : "Host"/);
  assert.match(context, /private, no-store/);
  assert.match(context, /sessionTenant\?\.instituteCode \|\| "anonymous"/);
});

test("migração de auditoria é idempotente e incluída no runner", () => {
  const migration = read("migrations/055_security_events.up.sql");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS eduall_security_events/);
  assert.match(read("scripts/migrateTenantFoundation.js"), /055_security_events\.up\.sql/);
});
