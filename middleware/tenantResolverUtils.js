"use strict";

const { domainToASCII } = require("node:url");

const RESERVED_LABELS = new Set([
  "www", "api", "admin", "auth", "app", "portal", "static", "assets",
]);
const ROOT_LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "[::1]"]);

const ADMIN_ROUTE_PREFIXES = Object.freeze([
  "/Dashboard",
  "/dashboard",
  "/admin",
  "/students",
  "/StudentsGrid",
  "/employees",
  "/hr",
  "/libraryapp",
  "/principal-portal",
  "/monitoring_dashboard",
  "/settings",
  "/about_institute",
  "/university",
  "/feespayments",
  "/Invoicing",
  "/invoicing",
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

  let host = raw;
  if (host.startsWith("[")) {
    const closingBracket = host.indexOf("]");
    host = closingBracket > 0 ? host.slice(1, closingBracket) : host;
  } else if ((host.match(/:/g) || []).length <= 1) {
    host = host.replace(/:\d+$/, "");
  }
  host = host.replace(/\.$/, "");
  return (domainToASCII(host) || host).toLowerCase();
}

function configuredBaseDomains(env = process.env) {
  const configured = String(
    env.TENANT_BASE_DOMAINS
    || env.TENANT_BASE_DOMAIN
    || env.ROOT_HOSTS
    || env.BASE_DOMAIN
    || ""
  )
    .split(",")
    .map(normalizeHost)
    .filter(Boolean);
  if (configured.length) return [...new Set(configured)];
  return env.NODE_ENV === "production"
    ? ["edu.io", "eduall.site"]
    : ["localhost", "edu.io", "eduall.site"];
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
  if (ROOT_LOOPBACK_HOSTS.has(normalized)) return true;
  const bases = configuredBaseDomains(env);
  if (bases.includes(normalized)) return true;
  return bases.some((base) => {
    const suffix = `.${base}`;
    if (!normalized.endsWith(suffix)) return false;
    const prefix = normalized.slice(0, -suffix.length);
    return RESERVED_LABELS.has(prefix);
  });
}

function isAdminRequest(req) {
  const pathname = String(req.path || req.originalUrl || "/").split("?")[0];
  return ADMIN_ROUTE_PREFIXES.some((prefix) => (
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  ));
}

module.exports = {
  ADMIN_ROUTE_PREFIXES,
  RESERVED_LABELS,
  configuredBaseDomains,
  hostToTenantSlug,
  isAdminRequest,
  isRootOrReservedHost,
  isValidTenantSlug,
  normalizeHost,
  normalizeTenantSlug,
};
