"use strict";

const platformBranding = require("../config/platformBranding");
const {
  findInstituteByCode,
  instituteAvailability,
  normalizeInstituteCode,
} = require("../auth/loginTenant");
const { loadTenantBranding } = require("../middleware/ResolveTenant");

const PUBLIC_BRANDING_FIELDS = [
  "displayName",
  "logoUrl",
  "compactLogoUrl",
  "horizontalLogoUrl",
  "faviconUrl",
  "primaryColor",
  "secondaryColor",
  "accentColor",
  "surfaceColor",
  "textColor",
  "headingFont",
  "bodyFont",
];

function publicBranding(branding) {
  return Object.fromEntries(
    PUBLIC_BRANDING_FIELDS.map((field) => [field, branding?.[field] ?? platformBranding[field]])
  );
}

function neutralResponse(res) {
  res.setHeader("Vary", "Host");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    found: false,
    status: "neutral",
    branding: publicBranding(platformBranding),
    version: 0,
  });
}

async function getPublicSchoolBranding(req, res) {
  const startedAt = Date.now();
  const code = normalizeInstituteCode(req.query?.code);
  try {
    if (!code) return neutralResponse(res);
    const institute = await findInstituteByCode(code);
    if (instituteAvailability(institute) !== "active") {
      return neutralResponse(res);
    }
    const loaded = await loadTenantBranding(institute.instituteCode);
    res.setHeader("Vary", "Host");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      found: true,
      status: "active",
      school: {
        instituteCode: institute.instituteCode,
        slug: institute.slug,
      },
      branding: publicBranding(loaded.branding),
      version: loaded.version,
    });
  } catch (error) {
    console.error("[public-school-branding]", {
      requestId: req.requestId,
      code: error.code,
      message: error.message,
    });
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      success: false,
      error: { code: "SERVICE_UNAVAILABLE", params: {} },
      errorCode: "SERVICE_UNAVAILABLE",
      msg: "Serviço temporariamente indisponível.",
      requestId: req.requestId,
    });
  } finally {
    const elapsed = Date.now() - startedAt;
    if (elapsed < 30) {
      await new Promise((resolve) => setTimeout(resolve, 30 - elapsed));
    }
  }
}

module.exports = { getPublicSchoolBranding, publicBranding };
