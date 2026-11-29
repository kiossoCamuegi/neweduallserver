"use strict";

process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  contrastRatio,
  detectImageType,
  safeAssetUrl,
  validateBranding,
} = require("../Controllers/TenantBranding");
const platformBranding = require("../config/platformBranding");
const resolveBrandingFavicon = require("../config/brandingFavicon");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("valida contraste WCAG AA", () => {
  assert.ok(contrastRatio("#000000", "#FFFFFF") >= 21);
  assert.ok(contrastRatio("#777777", "#888888") < 4.5);
});

test("rejeita cores, fontes e URLs inválidas", () => {
  const result = validateBranding({
    ...platformBranding,
    textColor: "javascript:alert(1)",
    headingFont: "Fonte Injetada",
    logoUrl: "http://evil.example/logo.svg",
  });
  assert.ok(result.errors.length >= 3);
});

test("aceita branding válido e calcula contraste", () => {
  const result = validateBranding({
    ...platformBranding,
    logoUrl: "/tenant-assets/escola-a/logo.png",
  });
  assert.deepEqual(result.errors, []);
  assert.ok(result.contrastRatio >= 4.5);
  assert.equal(result.branding.faviconUrl, "/tenant-assets/escola-a/logo.png");
});

test("small logo substitui o favicon configurado anteriormente", () => {
  assert.equal(resolveBrandingFavicon({
    logoUrl: "/tenant-assets/escola-a/small.png",
    compactLogoUrl: null,
    faviconUrl: "/favicon-antigo.ico",
  }), "/tenant-assets/escola-a/small.png");

  assert.equal(resolveBrandingFavicon({
    logoUrl: null,
    compactLogoUrl: null,
    faviconUrl: "/favicon.ico",
  }), "/favicon.ico");

  const result = validateBranding({
    ...platformBranding,
    logoUrl: "/tenant-assets/escola-a/small.png",
    faviconUrl: "http://favicon-invalido.example/icon.png",
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.branding.faviconUrl, "/tenant-assets/escola-a/small.png");
});

test("detecta tipo real por magic bytes", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(detectImageType(png)?.ext, "png");
  assert.equal(detectImageType(Buffer.from("MZ executable")), null);
});

test("assets só aceitam HTTPS ou caminho interno controlado", () => {
  assert.equal(
    safeAssetUrl("images/logos/escola.png"),
    "/images/logos/escola.png"
  );
  assert.equal(safeAssetUrl("/tenant-assets/a/logo.png"), "/tenant-assets/a/logo.png");
  assert.equal(safeAssetUrl("https://cdn.example/logo.png"), "https://cdn.example/logo.png");
  assert.equal(safeAssetUrl("javascript:alert(1)"), null);
});

test("reposição usa o request original e responde mesmo sem socket", () => {
  const source = read("Controllers/TenantBranding.js");
  assert.match(source, /const previousBody = req\.body/);
  assert.match(source, /req\.body = \{ \.\.\.platformBranding \}/);
  assert.match(source, /const io = req\.app\?\.get\?\.\("io"\) \|\| res\.app\?\.get\?\.\("io"\)/);
  assert.match(source, /void RegisterAuditAction/);
  assert.doesNotMatch(source, /await RegisterAuditAction/);
});

test("resposta do update não depende de auditoria nem de sockets", () => {
  const source = read("Controllers/TenantBranding.js");
  const responseIndex = source.indexOf("res.status(200).json");
  const notificationIndex = source.indexOf(
    "schedulePostSaveNotifications({",
    responseIndex
  );
  assert.ok(responseIndex > 0);
  assert.ok(notificationIndex > responseIndex);
});
