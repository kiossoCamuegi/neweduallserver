"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const multer = require("multer");
const { DATABASE } = require("../config/Database");
const platformBranding = require("../config/platformBranding");
const resolveBrandingFavicon = require("../config/brandingFavicon");
const RequirePermission = require("../middleware/RequirePermission");
const { RegisterAuditAction } = require("./Auditory");
const {
  clearTenantBrandingCache,
  loadTenantBranding,
} = require("../middleware/ResolveTenant");
const { SOCKET_EVENTS } = require("../realtime/events");

const router = express.Router();
const BRANDING_ROOT = path.resolve(__dirname, "..", "uploads", "branding");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const ALLOWED_FONTS = new Set(String(
  process.env.TENANT_ALLOWED_FONTS
  || "Montserrat,Poppins,Inter,Open Sans,Roboto,Lato,Nunito,Raleway"
).split(",").map((font) => font.trim()).filter(Boolean));

const COLOR_PATTERN = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;
const IMAGE_KINDS = new Set([
  "logo", "compact-logo", "horizontal-logo", "favicon",
  "auth-background", "dashboard-background", "auth-illustration",
]);

function safeAssetUrl(value) {
  if (!value) return null;
  if (typeof value !== "string" || value.length > 2048) return null;
  const normalized = /^(?:images|assets|videos|tenant-assets)\//i.test(value)
    ? `/${value}`
    : value;
  if (
    normalized.startsWith("/")
    && !normalized.startsWith("//")
    && !normalized.includes("\\")
    && /\.(png|jpe?g|gif|webp|svg)$/i.test(normalized)
  ) {
    return normalized;
  }
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function parseColor(value) {
  if (!COLOR_PATTERN.test(String(value || ""))) return null;
  const hex = String(value).trim();
  if (hex.startsWith("#")) {
    const expanded = hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex.slice(0, 7);
    return {
      r: parseInt(expanded.slice(1, 3), 16),
      g: parseInt(expanded.slice(3, 5), 16),
      b: parseInt(expanded.slice(5, 7), 16),
    };
  }
  const match = value.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (value.toLowerCase().startsWith("rgb") && match.length >= 3) {
    return { r: match[0], g: match[1], b: match[2] };
  }
  if (value.toLowerCase().startsWith("hsl") && match.length >= 3) {
    const [h, s, l] = match;
    const saturation = s / 100;
    const lightness = l / 100;
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const section = (h % 360) / 60;
    const x = chroma * (1 - Math.abs((section % 2) - 1));
    const m = lightness - chroma / 2;
    const [r1, g1, b1] = section < 1 ? [chroma, x, 0]
      : section < 2 ? [x, chroma, 0]
        : section < 3 ? [0, chroma, x]
          : section < 4 ? [0, x, chroma]
            : section < 5 ? [x, 0, chroma]
              : [chroma, 0, x];
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255),
    };
  }
  return null;
}

function luminance(rgb) {
  const channels = [rgb.r, rgb.g, rgb.b].map((value) => {
    const channel = Math.max(0, Math.min(255, Number(value))) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const first = parseColor(foreground);
  const second = parseColor(background);
  if (!first || !second) return 0;
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

function validateBranding(body) {
  const errors = [];
  const branding = {};
  const colorFields = ["primaryColor", "secondaryColor", "accentColor", "surfaceColor", "textColor"];
  for (const field of colorFields) {
    const value = body?.[field];
    if (!parseColor(value)) errors.push(`${field} deve ser HEX, RGB ou HSL válido.`);
    else branding[field] = String(value).trim();
  }

  branding.displayName = String(body?.displayName || "").trim().slice(0, 255);
  if (branding.displayName.length < 2) errors.push("displayName é obrigatório.");

  for (const field of ["headingFont", "bodyFont"]) {
    const value = String(body?.[field] || "").trim();
    if (!ALLOWED_FONTS.has(value)) errors.push(`${field} não pertence à lista permitida.`);
    branding[field] = value;
  }

  for (const field of [
    "logoUrl", "compactLogoUrl", "horizontalLogoUrl", "faviconUrl",
    "authBackgroundUrl", "dashboardBackgroundUrl", "authIllustrationUrl",
  ]) {
    if (field === "faviconUrl" && (branding.logoUrl || branding.compactLogoUrl)) {
      branding.faviconUrl = null;
      continue;
    }
    const raw = body?.[field];
    if (!raw) branding[field] = null;
    else {
      const safe = safeAssetUrl(raw);
      if (!safe) errors.push(`${field} deve ser HTTPS ou asset interno.`);
      branding[field] = safe;
    }
  }
  if (branding.logoUrl || branding.compactLogoUrl) {
    branding.faviconUrl = null;
  }
  branding.faviconUrl = resolveBrandingFavicon(branding);

  const fontUrls = Array.isArray(body?.fontUrls) ? body.fontUrls : [];
  branding.fontUrls = fontUrls.filter(safeAssetUrl).slice(0, 8);
  if (fontUrls.length !== branding.fontUrls.length) errors.push("fontUrls contém URLs inválidas.");

  const customCssVariables = body?.customCssVariables;
  branding.customCssVariables = {};
  if (customCssVariables && typeof customCssVariables === "object") {
    for (const [key, value] of Object.entries(customCssVariables).slice(0, 20)) {
      if (!/^[a-z0-9-]+$/i.test(key)) {
        errors.push(`customCssVariables.${key} tem nome inválido.`);
      } else if (typeof value !== "string" || /[;{}]|url\s*\(/i.test(value)) {
        errors.push(`customCssVariables.${key} tem valor inválido.`);
      } else {
        branding.customCssVariables[key] = value.slice(0, 160);
      }
    }
  }

  const ratio = contrastRatio(branding.textColor, branding.surfaceColor);
  if (ratio && ratio < 4.5) errors.push(`Contraste texto/superfície insuficiente (${ratio.toFixed(2)}:1).`);

  return { branding, errors, contrastRatio: ratio };
}

async function getBranding(req, res, next) {
  try {
    const current = await loadTenantBranding(req.tenant.instituteCode);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(current);
  } catch (error) {
    return next(error);
  }
}

function schedulePostSaveNotifications({
  req,
  res,
  instituteCode,
  version,
}) {
  setImmediate(() => {
    const io = req.app?.get?.("io") || res.app?.get?.("io");
    try {
      io?.to(`inst:${instituteCode}`).emit(
        SOCKET_EVENTS.BRANDING_UPDATED,
        { instituteCode, version }
      );
    } catch (error) {
      console.warn("[tenant-branding] notificação em tempo real falhou:", error.message);
    }

    void RegisterAuditAction({
      session: req.session,
      res,
      req,
      action: 2,
      form: "Branding",
      description: `Atualizou o branding para a versão ${version}`,
    }).catch((error) => {
      console.warn("[tenant-branding] auditoria assíncrona falhou:", error.message);
    });
  });
}

async function updateBranding(req, res, next) {
  const validation = validateBranding(req.body);
  if (validation.errors.length) {
    return res.status(422).json({
      success: false,
      error: { code: "INVALID_BRANDING", params: { errors: validation.errors } },
      msg: validation.errors.join(" "),
      contrastRatio: validation.contrastRatio,
    });
  }

  const b = validation.branding;
  let connection;
  let transactionOpen = false;
  try {
    connection = await DATABASE.getConnection();
    await connection.beginTransaction();
    transactionOpen = true;
    await connection.query(
      `INSERT INTO eduall_institute_branding
        (institute_code, display_name, logo_url, compact_logo_url,
         horizontal_logo_url, favicon_url, auth_background_url,
         dashboard_background_url, auth_illustration_url, primary_color,
         secondary_color, accent_color, surface_color, text_color,
         heading_font, body_font, font_urls_json, custom_css_variables_json,
         version, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE
         display_name = VALUES(display_name),
         logo_url = VALUES(logo_url),
         compact_logo_url = VALUES(compact_logo_url),
         horizontal_logo_url = VALUES(horizontal_logo_url),
         favicon_url = VALUES(favicon_url),
         auth_background_url = VALUES(auth_background_url),
         dashboard_background_url = VALUES(dashboard_background_url),
         auth_illustration_url = VALUES(auth_illustration_url),
         primary_color = VALUES(primary_color),
         secondary_color = VALUES(secondary_color),
         accent_color = VALUES(accent_color),
         surface_color = VALUES(surface_color),
         text_color = VALUES(text_color),
         heading_font = VALUES(heading_font),
         body_font = VALUES(body_font),
         font_urls_json = VALUES(font_urls_json),
         custom_css_variables_json = VALUES(custom_css_variables_json),
         updated_by = VALUES(updated_by),
         version = version + 1`,
      [
        req.tenant.instituteCode, b.displayName, b.logoUrl, b.compactLogoUrl,
        b.horizontalLogoUrl, b.faviconUrl, b.authBackgroundUrl,
        b.dashboardBackgroundUrl, b.authIllustrationUrl, b.primaryColor,
        b.secondaryColor, b.accentColor, b.surfaceColor, b.textColor,
        b.headingFont, b.bodyFont, JSON.stringify(b.fontUrls),
        JSON.stringify(b.customCssVariables), Number(req.user.cr_usercode),
      ]
    );
    const [rows] = await connection.query(
      "SELECT version FROM eduall_institute_branding WHERE institute_code = ?",
      [req.tenant.instituteCode]
    );
    const version = Number(rows[0]?.version || 1);
    await connection.query(
      "UPDATE eduall_institutes SET ed_branding_version = ? WHERE ed_institute_code = ?",
      [version, req.tenant.instituteCode]
    );
    await connection.commit();
    transactionOpen = false;
    clearTenantBrandingCache(req.tenant.instituteCode);

    res.status(200).json({
      success: true,
      branding: b,
      version,
      contrastRatio: validation.contrastRatio,
    });
    schedulePostSaveNotifications({
      req,
      res,
      instituteCode: req.tenant.instituteCode,
      version,
    });
    return undefined;
  } catch (error) {
    if (connection && transactionOpen) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.warn("[tenant-branding] rollback falhou:", rollbackError.message);
      }
    }
    return next(error);
  } finally {
    connection?.release();
  }
}

async function resetBranding(req, res, next) {
  const previousBody = req.body;
  req.body = { ...platformBranding };
  try {
    return await updateBranding(req, res, next);
  } finally {
    req.body = previousBody;
  }
}

function detectImageType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: "png", mime: "image/png" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a") {
    return { ext: "gif", mime: "image/gif" };
  }
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

async function uploadBrandingAsset(req, res) {
  if (!req.file) {
    return res.status(400).json({ success: false, msg: "Ficheiro em falta." });
  }
  const kind = String(req.params.kind || "");
  if (!IMAGE_KINDS.has(kind)) {
    return res.status(400).json({ success: false, msg: "Tipo de asset inválido." });
  }
  const detected = detectImageType(req.file.buffer);
  if (!detected) {
    return res.status(415).json({ success: false, msg: "A imagem real não é PNG, JPEG, GIF ou WebP." });
  }

  const tenantHash = crypto.createHash("sha256").update(req.tenant.instituteCode).digest("hex").slice(0, 8);
  const tenantDir = `${req.tenant.instituteCode.replace(/[^a-z0-9_-]/gi, "_")}-${tenantHash}`;
  const filename = `${kind}-${crypto.randomUUID()}.${detected.ext}`;
  const destination = path.join(BRANDING_ROOT, tenantDir, filename);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, req.file.buffer, { mode: 0o644 });

  return res.status(201).json({
    success: true,
    url: `/tenant-assets/${tenantDir}/${filename}`,
    mimeType: detected.mime,
    sizeBytes: req.file.size,
  });
}

router.get("/", getBranding);
router.put("/", RequirePermission("branding.manage"), updateBranding);
router.post("/reset", RequirePermission("branding.manage"), resetBranding);
router.post(
  "/assets/:kind",
  RequirePermission("branding.manage"),
  upload.single("file"),
  uploadBrandingAsset
);

module.exports = router;
module.exports.BRANDING_ROOT = BRANDING_ROOT;
module.exports.contrastRatio = contrastRatio;
module.exports.detectImageType = detectImageType;
module.exports.safeAssetUrl = safeAssetUrl;
module.exports.validateBranding = validateBranding;
