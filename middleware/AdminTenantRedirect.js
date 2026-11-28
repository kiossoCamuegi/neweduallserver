"use strict";

const { readLastAdminTenant } = require("../auth/adminTenantCookie");
const { configuredBaseDomains } = require("./tenantResolverUtils");

function removeResourceIds(pathname) {
  const segments = String(pathname || "/").split("/").filter(Boolean);
  if (segments.length < 2) return `/${segments.join("/")}`;
  const last = segments[segments.length - 1];
  if (/^\d+$/.test(last) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(last)) {
    segments.pop();
  }
  return `/${segments.join("/")}`;
}

function replaceTenantHost(req, targetSlug) {
  const hostname = String(req.hostname || "");
  const baseDomain = configuredBaseDomains()
    .find((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  if (!baseDomain) return null;
  const port = req.headers.host?.includes(":")
    ? `:${req.headers.host.split(":").pop()}`
    : "";
  return `${req.protocol}://${targetSlug}.${baseDomain}${port}`;
}

function hasValidSessionForCurrentTenant(req) {
  return Boolean(
    req.session?.user?.eduall_user_session_ID
    && req.tenant
    && req.session.user.eduall_user_session_curentinstitute === req.tenant.instituteCode
  );
}

function AdminTenantRedirect(req, res, next) {
  if (!req.isAdminRequest) return next();
  if (!req.tenant) {
    const lastTenant = readLastAdminTenant(req);
    const target = lastTenant ? replaceTenantHost(req, lastTenant) : null;
    if (target) return res.redirect(302, `${target}${removeResourceIds(req.path)}`);
    return next();
  }
  if (hasValidSessionForCurrentTenant(req)) return next();

  const lastTenant = readLastAdminTenant(req);
  if (!lastTenant || lastTenant === req.tenant.slug) return next();

  const target = replaceTenantHost(req, lastTenant);
  if (!target) return next();
  const path = removeResourceIds(req.path);
  return res.redirect(
    302,
    `${target}${path}?redirectedFrom=${encodeURIComponent(req.tenant.slug)}`
  );
}

module.exports = AdminTenantRedirect;
module.exports.hasValidSessionForCurrentTenant = hasValidSessionForCurrentTenant;
module.exports.removeResourceIds = removeResourceIds;
module.exports.replaceTenantHost = replaceTenantHost;
