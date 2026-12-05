"use strict";

const { DATABASE } = require("../config/Database");
const platformBranding = require("../config/platformBranding");
const resolveBrandingFavicon = require("../config/brandingFavicon");
const brandingCache = new Map();
const {
  hostToTenantSlug,
  isAdminRequest,
  isRootOrReservedHost,
  isValidTenantSlug,
  normalizeHost,
  normalizeTenantSlug,
} = require("./tenantResolverUtils");

function trustedRequestHost(req) {
  const trustProxy = String(process.env.TRUST_PROXY || "").toLowerCase();
  if (
    ["1", "true", "yes"].includes(trustProxy)
    && req.headers["x-forwarded-host"]
  ) {
    return normalizeHost(String(req.headers["x-forwarded-host"]).split(",")[0]);
  }
  return normalizeHost(req.hostname || req.headers.host);
}

async function findTenantByHost(host) {
  if (!host) return null;
  const [rows] = await DATABASE.query(
    `SELECT i.ed_institute_code AS instituteCode,
            i.ed_tenant_slug AS slug,
            i.ed_tenant_status AS tenantStatus,
            i.ed_branding_version AS brandingVersion,
            i.ed_institute_status AS instituteStatus,
            i.ed_institute_deleted AS instituteDeleted,
            i.ed_institute_name AS displayName,
            i.ed_institute_logo AS legacyLogoUrl,
            i.ed_logo_urlcloudinary AS cloudinaryLogoUrl,
            d.host AS domainHost,
            d.status AS domainStatus
       FROM eduall_institute_domains d
       INNER JOIN eduall_institutes i
         ON i.ed_institute_code = d.institute_code
      WHERE d.host = ?
      LIMIT 1`,
    [host]
  );
  return rows?.[0] || null;
}

async function findTenantBySlug(slug) {
  if (!slug) return null;
  const [rows] = await DATABASE.query(
    `SELECT ed_institute_code AS instituteCode,
            ed_tenant_slug AS slug,
            ed_tenant_status AS tenantStatus,
            ed_branding_version AS brandingVersion,
            ed_institute_status AS instituteStatus,
            ed_institute_deleted AS instituteDeleted,
            ed_institute_name AS displayName,
            ed_institute_logo AS legacyLogoUrl,
            ed_logo_urlcloudinary AS cloudinaryLogoUrl
       FROM eduall_institutes
      WHERE ed_tenant_slug = ?
      LIMIT 1`,
    [slug]
  );
  return rows?.[0] || null;
}

async function findTenantByCode(instituteCode) {
  if (!instituteCode) return null;
  const [rows] = await DATABASE.query(
    `SELECT ed_institute_code AS instituteCode,
            ed_tenant_slug AS slug,
            ed_tenant_status AS tenantStatus,
            ed_branding_version AS brandingVersion,
            ed_institute_status AS instituteStatus,
            ed_institute_deleted AS instituteDeleted,
            ed_institute_name AS displayName,
            ed_institute_logo AS legacyLogoUrl,
            ed_logo_urlcloudinary AS cloudinaryLogoUrl
       FROM eduall_institutes
      WHERE ed_institute_code = ?
      LIMIT 1`,
    [instituteCode]
  );
  return rows?.[0] || null;
}

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function publicAssetUrl(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.length > 2048) return null;
  if (/^(images|assets|uploads|tenant-assets)\//i.test(raw)) return `/${raw}`;
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return parsed.href;
    if (parsed.protocol === "http:") {
      parsed.protocol = "https:";
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

async function loadTenantBranding(instituteCode) {
  const [rows] = await DATABASE.query(
    `SELECT b.display_name,
            b.logo_url,
            b.compact_logo_url,
            b.horizontal_logo_url,
            b.favicon_url,
            b.auth_background_url,
            b.dashboard_background_url,
            b.auth_illustration_url,
            b.primary_color,
            b.secondary_color,
            b.accent_color,
            b.surface_color,
            b.text_color,
            b.heading_font,
            b.body_font,
            b.font_urls_json,
            b.custom_css_variables_json,
            b.version,
            i.ed_branding_version,
            i.ed_institute_name,
            i.ed_institute_type,
            i.ed_institute_country,
            i.ed_institute_address,
            i.ed_institute_slogan,
            i.ed_institute_phone1,
            i.ed_institute_phone2,
            i.ed_institute_email,
            i.ed_institute_website,
            i.ed_institute_state,
            i.ed_institute_logo,
            i.ed_logo_urlcloudinary
       FROM eduall_institutes i
       LEFT JOIN eduall_institute_branding b
         ON b.institute_code = i.ed_institute_code
      WHERE i.ed_institute_code = ?
        AND i.ed_institute_deleted = 0
      LIMIT 1`,
    [instituteCode]
  );
  const row = rows?.[0];
  if (!row) {
    return { branding: platformBranding, institution: null, version: 0 };
  }
  const cacheKey = `${instituteCode}:${row.version || row.ed_branding_version || 1}`;
  if (brandingCache.has(cacheKey)) return brandingCache.get(cacheKey);

  const legacyLogoUrl = publicAssetUrl(
    row.ed_logo_urlcloudinary || row.ed_institute_logo
  );
  const logoUrl = row.logo_url || legacyLogoUrl || platformBranding.logoUrl;
  const compactLogoUrl = row.compact_logo_url
    || legacyLogoUrl
    || platformBranding.compactLogoUrl;
  const result = {
    branding: {
      displayName: row.display_name
        || row.ed_institute_name
        || platformBranding.displayName,
      logoUrl,
      compactLogoUrl,
      horizontalLogoUrl: row.horizontal_logo_url || platformBranding.horizontalLogoUrl,
      faviconUrl: resolveBrandingFavicon(
        {
          logoUrl,
          compactLogoUrl,
          faviconUrl: row.favicon_url || platformBranding.faviconUrl,
        },
        platformBranding.faviconUrl
      ),
      authBackgroundUrl: row.auth_background_url || platformBranding.authBackgroundUrl,
      dashboardBackgroundUrl: row.dashboard_background_url || platformBranding.dashboardBackgroundUrl,
      authIllustrationUrl: row.auth_illustration_url || platformBranding.authIllustrationUrl,
      primaryColor: row.primary_color || platformBranding.primaryColor,
      secondaryColor: row.secondary_color || platformBranding.secondaryColor,
      accentColor: row.accent_color || platformBranding.accentColor,
      surfaceColor: row.surface_color || platformBranding.surfaceColor,
      textColor: row.text_color || platformBranding.textColor,
      headingFont: row.heading_font || platformBranding.headingFont,
      bodyFont: row.body_font || platformBranding.bodyFont,
      fontUrls: parseJson(row.font_urls_json, platformBranding.fontUrls),
      customCssVariables: parseJson(
        row.custom_css_variables_json,
        platformBranding.customCssVariables
      ),
    },
    institution: {
      name: row.ed_institute_name || null,
      typeCode: Number(row.ed_institute_type) || 0,
      country: row.ed_institute_country || null,
      address: row.ed_institute_address || null,
      state: row.ed_institute_state || null,
      slogan: row.ed_institute_slogan || null,
      phone1: row.ed_institute_phone1 || null,
      phone2: row.ed_institute_phone2 || null,
      email: row.ed_institute_email || null,
      website: row.ed_institute_website || null,
      logoUrl: legacyLogoUrl,
    },
    version: Number(row.version || row.ed_branding_version || 1),
  };
  brandingCache.set(cacheKey, result);
  if (brandingCache.size > 500) {
    const oldest = brandingCache.keys().next().value;
    brandingCache.delete(oldest);
  }
  return result;
}

function clearTenantBrandingCache(instituteCode) {
  for (const key of brandingCache.keys()) {
    if (!instituteCode || key.startsWith(`${instituteCode}:`)) {
      brandingCache.delete(key);
    }
  }
}

async function resolveTenant(req) {
  const host = trustedRequestHost(req);
  const hostSlug = hostToTenantSlug(host);
  const admin = isAdminRequest(req);
  const querySlug = process.env.NODE_ENV !== "production" && !admin
    ? normalizeTenantSlug(req.query?.tenant)
    : null;

  let row = isRootOrReservedHost(host) ? null : await findTenantByHost(host);
  let source = row ? "host" : null;
  if (!row && hostSlug) {
    row = await findTenantBySlug(hostSlug);
    source = row ? "subdomain" : "subdomain";
  }
  if (!row && querySlug && !admin && isValidTenantSlug(querySlug)) {
    row = await findTenantBySlug(querySlug);
    source = row ? "query" : "query";
  }
  if (!row && !querySlug) {
    const sessionInstituteCode = String(
      req.session?.user?.eduall_user_session_curentinstitute || ""
    ).trim();
    if (sessionInstituteCode) {
      row = await findTenantByCode(sessionInstituteCode);
      source = row ? "session" : "session";
    }
  }

  const rowExists = Boolean(row);
  const inactive = rowExists && (
    row.tenantStatus !== "active"
    || Number(row.instituteDeleted) !== 0
    || (row.domainStatus && row.domainStatus !== "active")
  );

  if (!rowExists) {
    const state = (hostSlug || querySlug) ? "not_found" : "root";
    return {
      tenant: null,
      host,
      isAdmin: admin,
      source,
      status: state,
      branding: platformBranding,
      brandingVersion: 0,
    };
  }

  if (inactive) {
    return {
      tenant: {
        instituteCode: row.instituteCode,
        slug: row.slug,
        source,
        brandingVersion: Number(row.brandingVersion || 1),
        host: row.domainHost || host,
      },
      host,
      isAdmin: admin,
      source,
      status: "inactive",
      branding: platformBranding,
      brandingVersion: 0,
    };
  }

  const branding = await loadTenantBranding(row.instituteCode);
  return {
    tenant: {
      instituteCode: row.instituteCode,
      slug: row.slug,
      source,
      brandingVersion: branding.version,
      host: row.domainHost || host,
    },
    host,
    isAdmin: admin,
    source,
    status: "active",
    branding: branding.branding,
    institution: branding.institution,
    brandingVersion: branding.version,
  };
}

async function ResolveTenant(req, _res, next) {
  try {
    const resolution = await resolveTenant(req);
    req.tenant = resolution.tenant;
    req.tenantResolution = resolution;
    req.isAdminRequest = resolution.isAdmin;
    return next();
  } catch (error) {
    console.error("[tenant-resolver]", {
      requestId: req.requestId,
      host: req.headers.host,
      message: error.message,
      code: error.code,
    });
    req.tenant = null;
    req.tenantResolution = {
      tenant: null,
      host: req.headers.host,
      isAdmin: false,
      source: "error",
      status: "error",
      errorCode: error.code || "TENANT_RESOLUTION_FAILED",
      branding: platformBranding,
      brandingVersion: 0,
    };
    req.isAdminRequest = false;
    return next();
  }
}

module.exports = ResolveTenant;
module.exports.findTenantByHost = findTenantByHost;
module.exports.findTenantBySlug = findTenantBySlug;
module.exports.findTenantByCode = findTenantByCode;
module.exports.clearTenantBrandingCache = clearTenantBrandingCache;
module.exports.isAdminRequest = isAdminRequest;
module.exports.loadTenantBranding = loadTenantBranding;
module.exports.resolveTenant = resolveTenant;
module.exports.trustedRequestHost = trustedRequestHost;
