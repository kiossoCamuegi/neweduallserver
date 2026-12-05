"use strict";

const { configuredBaseDomains, isValidTenantSlug } = require("../middleware/tenantResolverUtils");

const COOKIE_NAME = "last_admin_tenant";

function cookieDomain(req) {
  if (process.env.NODE_ENV !== "production") return "localhost";
  const host = String(req.hostname || "").toLowerCase();
  return configuredBaseDomains()
    .find((domain) => host === domain || host.endsWith(`.${domain}`)) || null;
}

function setLastAdminTenant(req, res, slug) {
  if (!isValidTenantSlug(slug) || !res?.cookie) return;
  res.cookie(COOKIE_NAME, slug, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    domain: cookieDomain(req) || undefined,
    path: "/",
    maxAge: 31 * 24 * 60 * 60 * 1000,
  });
}

function clearLastAdminTenant(req, res) {
  if (!res?.clearCookie) return;
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  };
  res.clearCookie(COOKIE_NAME, options);
  const domain = cookieDomain(req);
  if (domain) res.clearCookie(COOKIE_NAME, { ...options, domain });
}

function readLastAdminTenant(req) {
  const slug = String(req.cookies?.[COOKIE_NAME] || "");
  return isValidTenantSlug(slug) ? slug : null;
}

module.exports = {
  COOKIE_NAME,
  clearLastAdminTenant,
  readLastAdminTenant,
  setLastAdminTenant,
};
