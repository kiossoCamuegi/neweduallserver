"use strict";

const platformBranding = require("../config/platformBranding");
const { readLastAdminTenant } = require("../auth/adminTenantCookie");

function authenticatedSessionTenant(req) {
  const user = req.session?.user;
  if (!user?.eduall_user_session_ID || !user?.eduall_user_session_refreshToken) {
    return null;
  }
  const instituteCode = String(
    user.eduall_user_session_curentinstitute || ""
  ).trim();
  return instituteCode ? { instituteCode } : null;
}

function publicTenantContext(req, res) {
  const resolution = req.tenantResolution;
  const sessionTenant = authenticatedSessionTenant(req);
  const hasRequestCookie = Boolean(req.headers.cookie);
  if (!resolution || resolution.status === "error") {
    res.setHeader("Vary", "Host");
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      found: false,
      status: "error",
      errorCode: resolution?.errorCode || "TENANT_RESOLUTION_FAILED",
      branding: platformBranding,
      institution: null,
      version: 0,
      sessionTenant,
      sessionTenantMismatch: false,
    });
  }
  if (resolution.status === "not_found") {
    res.setHeader("Vary", "Host");
    res.setHeader("Cache-Control", "public, max-age=60, must-revalidate");
    return res.status(404).json({
      found: false,
      status: "not_found",
      branding: platformBranding,
      institution: null,
      version: 0,
      sessionTenant,
      sessionTenantMismatch: false,
    });
  }
  if (resolution.status === "inactive") {
    res.setHeader("Vary", "Host");
    res.setHeader("Cache-Control", "no-store");
    return res.status(403).json({
      found: false,
      status: "inactive",
      branding: platformBranding,
      institution: null,
      version: 0,
      sessionTenant,
      sessionTenantMismatch: Boolean(
        sessionTenant
        && resolution.tenant
        && sessionTenant.instituteCode !== resolution.tenant.instituteCode
      ),
    });
  }

  const etag = [
    "tenant",
    resolution.tenant?.instituteCode || "platform",
    resolution.brandingVersion,
    sessionTenant?.instituteCode || "anonymous",
    req.session?.user?.eduall_user_session_ID || "0",
  ].join("-");
  res.setHeader("ETag", `"${etag}"`);
  res.setHeader("Vary", hasRequestCookie ? "Host, Cookie" : "Host");
  res.setHeader(
    "Cache-Control",
    hasRequestCookie ? "private, no-store" : "public, max-age=60, must-revalidate"
  );
  if (req.headers["if-none-match"] === `"${etag}"`) return res.status(304).end();

  return res.json({
    found: Boolean(resolution.tenant),
    status: resolution.status,
    tenant: resolution.tenant
      ? {
          instituteCode: resolution.tenant.instituteCode,
          slug: resolution.tenant.slug,
          brandingVersion: resolution.tenant.brandingVersion,
        }
      : null,
    branding: resolution.branding,
    institution: resolution.institution || null,
    version: resolution.brandingVersion,
    sessionTenant,
    sessionTenantMismatch: Boolean(
      sessionTenant
      && resolution.tenant
      && sessionTenant.instituteCode !== resolution.tenant.instituteCode
    ),
    adminHint: readLastAdminTenant(req),
  });
}

module.exports = {
  publicTenantContext,
};
