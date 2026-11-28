"use strict";

const rateLimit = require("express-rate-limit");
const { normalizeInstituteCode } = require("../auth/loginTenant");
const { auditSecurityEvent } = require("../services/securityAudit");

function rateLimitCode(value) {
  return normalizeInstituteCode(value).toLowerCase();
}

function limitHandler(code) {
  return (req, res) => {
    auditSecurityEvent({
      req,
      eventType: code,
      outcome: "blocked",
      instituteCode: rateLimitCode(req.tenant?.instituteCode)
        || rateLimitCode(req.query?.code),
    });
    return res.status(429).json({
      success: false,
      error: { code: "RATE_LIMITED", params: {} },
      errorCode: "RATE_LIMITED",
      msg: "Muitas tentativas. Tente novamente mais tarde.",
    });
  };
}

const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_IP_RATE_LIMIT || 100),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limitHandler("LOGIN_IP_RATE_LIMITED"),
});

const loginCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_CODE_RATE_LIMIT || 25),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => (
    `${req.ip}:${rateLimitCode(req.tenant?.instituteCode)
      || rateLimitCode(req.body?.ed_user_account_email)
      || "none"}`
  ),
  handler: limitHandler("LOGIN_CODE_RATE_LIMITED"),
});

const publicBrandingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.PUBLIC_BRANDING_RATE_LIMIT || 60),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => (
    `${req.ip}:${rateLimitCode(req.query?.code) || "none"}`
  ),
  handler: limitHandler("PUBLIC_BRANDING_RATE_LIMITED"),
});

module.exports = {
  loginCodeLimiter,
  loginIpLimiter,
  publicBrandingLimiter,
};
