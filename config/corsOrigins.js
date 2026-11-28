"use strict";

function normalizeOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function readList(value) {
  return String(value || "")
    .split(",")
    .map((item) => normalizeOrigin(item))
    .filter(Boolean);
}

function buildCorsPolicy(env = process.env) {
  const exactOrigins = new Set([
    ...readList(env.APP_CLIENT_URL),
    ...readList(env.CORS_ORIGINS),
  ]);

  const defaultPatterns = env.NODE_ENV === "production"
    ? ["edu.io"]
    : ["localhost"];

  const allowedHostSuffixes = String(
    env.CORS_ORIGIN_PATTERNS || defaultPatterns.join(",")
  )
    .split(",")
    .map((item) => item.trim().toLowerCase().replace(/^\./, ""))
    .filter(Boolean);

  function isAllowedOrigin(origin) {
    if (!origin) return true;

    const normalized = normalizeOrigin(origin);
    if (!normalized) return false;
    if (exactOrigins.has(normalized)) return true;

    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();

      if (env.NODE_ENV === "production" && parsed.protocol !== "https:") {
        return false;
      }

      return allowedHostSuffixes.some((suffix) => (
        host === suffix ||
        host.endsWith(`.${suffix}`)
      ));
    } catch {
      return false;
    }
  }

  return {
    exactOrigins: [...exactOrigins],
    allowedHostSuffixes,
    isAllowedOrigin,
  };
}

module.exports = {
  buildCorsPolicy,
  normalizeOrigin,
};
