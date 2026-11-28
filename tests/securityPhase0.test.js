"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const { buildCorsPolicy } = require("../config/corsOrigins");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("CORS aceita subdomínios do domínio base e rejeita origens arbitrárias", () => {
  const policy = buildCorsPolicy({
    NODE_ENV: "production",
    APP_CLIENT_URL: "https://edu.io",
    CORS_ORIGIN_PATTERNS: "edu.io",
  });

  assert.equal(policy.isAllowedOrigin("https://escola-a.edu.io"), true);
  assert.equal(policy.isAllowedOrigin("https://edu.io"), true);
  assert.equal(policy.isAllowedOrigin("http://escola-a.edu.io"), false);
  assert.equal(policy.isAllowedOrigin("https://evil.example"), false);
});

test("CORS de desenvolvimento aceita localhost e subdomínios", () => {
  const policy = buildCorsPolicy({
    NODE_ENV: "development",
    CORS_ORIGIN_PATTERNS: "localhost",
  });

  assert.equal(policy.isAllowedOrigin("http://localhost:3000"), true);
  assert.equal(policy.isAllowedOrigin("http://escola-a.localhost:3000"), true);
  assert.equal(policy.isAllowedOrigin("https://evil.example"), false);
});

test("troca de instituição valida membership e regenera a sessão", () => {
  const source = read("Controllers/GetCurrentUserData.js");
  assert.match(source, /requireUserTenantAccess/);
  assert.match(source, /req\.session\.regenerate/);
  assert.match(source, /TENANT_ACCESS_DENIED|error\.status === 403/);
});

test("respostas de login não expõem a sessão nem o refresh token", () => {
  const source = read("Controllers/Users.js");
  assert.doesNotMatch(source, /sessions:\s*req\.session/);
  assert.doesNotMatch(source, /refreshToken,\s*\n\s*extra:/);
  assert.match(source, /setRefreshCookie\(res, refreshToken\)/);
});

test("acessos de utilizador são derivados da sessão", () => {
  const source = read("Controllers/Users.js");
  const start = source.indexOf("const GetUserAccounAccess");
  const body = source.slice(start, start + 5000);
  assert.doesNotMatch(body, /req\.params\.ID/);
  assert.match(body, /req\.user\?\.cr_usercode/);
  assert.match(body, /req\.session\?\.user\?\.eduall_user_session_ID/);
});

test("sessão falha fechada em produção e não usa segredo por defeito", () => {
  const source = read("app.js");
  assert.doesNotMatch(source, /troque-este-segredo/);
  assert.match(source, /SESSION_SECRET é obrigatório em produção/);
  assert.match(source, /saveUninitialized:\s*false/);
  assert.match(source, /secure:\s*isProduction/);
  assert.match(source, /sameSite:\s*"lax"/);
});

test("endpoints que aceitavam credenciais ou diagnosticavam a base foram removidos", () => {
  const source = read("app.js");
  assert.doesNotMatch(source, /app\.post\("\/hits"/);
  assert.doesNotMatch(source, /app\.get\("\/testdb"/);
  assert.doesNotMatch(source, /req\.session\.hits/);
});

test("assets de branding são públicos e restantes imagens exigem sessão", () => {
  const source = read("app.js");
  assert.match(source, /publicImageDirs/);
  assert.match(source, /return VerifyToken\(req, res/);
  assert.match(source, /privateStaticOpts/);
});

test("credenciais Cloudinary são lidas apenas do ambiente", () => {
  const source = read("Controllers/Institutes.js");
  assert.match(source, /process\.env\.CLOUDINARY_NAME/);
  assert.doesNotMatch(source, /dqkcchd89/);
  assert.doesNotMatch(source, /12567722655778/);
});
