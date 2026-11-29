"use strict";

function resolveBrandingFavicon(branding, fallback = null) {
  return (
    branding?.logoUrl
    || branding?.compactLogoUrl
    || branding?.faviconUrl
    || fallback
    || null
  );
}

module.exports = resolveBrandingFavicon;
