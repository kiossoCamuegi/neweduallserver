"use strict";

const platformBranding = require("../config/platformBranding");

function publicTenantContext(req, res) {
  const resolution = req.tenantResolution;
  if (!resolution || resolution.status === "not_found") {
    res.setHeader("Vary", "Host");
    res.setHeader("Cache-Control", "public, max-age=60, must-revalidate");
    return res.status(404).json({
      found: false,
      status: "not_found",
      branding: platformBranding,
      version: 0,
    });
  }

  const etag = `"tenant-${resolution.tenant?.instituteCode || "platform"}-${resolution.brandingVersion}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Vary", "Host");
  res.setHeader("Cache-Control", "public, max-age=60, must-revalidate");
  if (req.headers["if-none-match"] === etag) return res.status(304).end();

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
    version: resolution.brandingVersion,
  });
}

module.exports = {
  publicTenantContext,
};
