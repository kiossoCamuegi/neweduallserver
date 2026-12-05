"use strict";

const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

const HANDOFF_TYPE = "tenant_session_handoff";
const HANDOFF_AUDIENCE = "eduall-tenant-session";
const HANDOFF_ISSUER = "eduall-central-login";
const HANDOFF_TTL = "60s";

function refreshTokenHash(token) {
  return crypto
    .createHmac("sha256", String(process.env.ACCESS_TOKEN_SECRET || ""))
    .update(String(token || ""))
    .digest("hex");
}

function issueTenantHandoff({ payload, refreshToken, tenantSlug }) {
  if (!payload?.cr_usercode || !payload?.tenantId || !refreshToken || !tenantSlug) {
    throw new Error("Dados insuficientes para emitir a transferência de sessão.");
  }

  return jwt.sign(
    {
      type: HANDOFF_TYPE,
      userId: Number(payload.cr_usercode),
      userType: Number(payload.cr_usertype),
      tenantId: payload.tenantId,
      tenantSlug,
      refreshTokenHash: refreshTokenHash(refreshToken),
    },
    process.env.ACCESS_TOKEN_SECRET,
    {
      expiresIn: HANDOFF_TTL,
      audience: HANDOFF_AUDIENCE,
      issuer: HANDOFF_ISSUER,
      subject: String(payload.cr_usercode),
    }
  );
}

function verifyTenantHandoff(token) {
  const decoded = jwt.verify(String(token || ""), process.env.ACCESS_TOKEN_SECRET, {
    audience: HANDOFF_AUDIENCE,
    issuer: HANDOFF_ISSUER,
  });
  if (
    decoded?.type !== HANDOFF_TYPE
    || !Number(decoded.userId)
    || !decoded.tenantId
    || !decoded.tenantSlug
    || !decoded.refreshTokenHash
  ) {
    const error = new Error("Transferência de sessão inválida.");
    error.status = 401;
    error.code = "TENANT_HANDOFF_INVALID";
    throw error;
  }
  return decoded;
}

module.exports = {
  HANDOFF_AUDIENCE,
  HANDOFF_ISSUER,
  HANDOFF_TYPE,
  issueTenantHandoff,
  refreshTokenHash,
  verifyTenantHandoff,
};
