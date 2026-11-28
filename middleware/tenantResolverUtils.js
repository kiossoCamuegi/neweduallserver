"use strict";

const { domainToASCII } = require("node:url");

const RESERVED_LABELS = new Set([
  "www", "api", "admin", "auth", "app", "portal", "static", "assets",
]);

function normalizeTenantSlug(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 100);
}

function isValidTenantSlug(value) {
  const slug = String(value || "");
  return /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/.test(slug)
    && !RESERVED_LABELS.has(slug);
}

function normalizeHost(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";

  const withoutPort = raw.replace(/:\d+$/, "").replace(/\.$/, "");
  return domainToASCII(withoutPort).toLowerCase();
}

function configuredBaseDomains(env = process.env) {
  const configured = String(env.TENANT_BASE_DOMAINS || env.TENANT_BASE_DOMAIN || "")
    .split(",")
    .map(normalizeHost)
    .filter(Boolean);
  if (configured.length) return [...new Set(configured)];
  return env.NODE_ENV === "production" ? ["edu.io"] : ["localhost", "edu.io"];
}

function hostToTenantSlug(host, env = process.env) {
  const normalized = normalizeHost(host);
  if (!normalized) return null;

  for (const baseDomain of configuredBaseDomains(env)) {
    if (normalized === baseDomain) return null;
    if (!normalized.endsWith(`.${baseDomain}`)) continue;

    const prefix = normalized.slice(0, -(baseDomain.length + 1));
    if (!prefix || prefix.includes(".")) return null;
    return isValidTenantSlug(prefix) ? prefix : null;
  }
  return null;
}

function isRootOrReservedHost(host, env = process.env) {
  const normalized = normalizeHost(host);
  const bases = configuredBaseDomains(env);
  if (bases.includes(normalized)) return true;
  return bases.some((base) => {
    const suffix = `.${base}`;
    if (!normalized.endsWith(suffix)) return false;
    const prefix = normalized.slice(0, -suffix.length);
    return RESERVED_LABELS.has(prefix);
  });
}

module.exports = {
  RESERVED_LABELS,
  configuredBaseDomains,
  hostToTenantSlug,
  isRootOrReservedHost,
  isValidTenantSlug,
  normalizeHost,
  normalizeTenantSlug,
};
