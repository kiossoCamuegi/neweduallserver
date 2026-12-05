"use strict";

const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const { DATABASE } = require("../config/Database");
const { requireUserTenantAccess } = require("../auth/tenantAccess");
const {
  setRefreshCookie,
  signTenantRefreshToken,
} = require("../auth/sessionTokens");
const { setLastAdminTenant } = require("../auth/adminTenantCookie");
const { findInstituteByCode } = require("../auth/loginTenant");
const {
  refreshTokenHash,
  verifyTenantHandoff,
} = require("../auth/sessionHandoff");
const { authMessage, normalizeLanguage } = require("../i18n/authMessages");

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => error ? reject(error) : resolve());
  });
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
}

function hashesMatch(received, stored) {
  const left = Buffer.from(String(received || ""), "hex");
  const right = Buffer.from(String(stored || ""), "hex");
  return left.length > 0
    && left.length === right.length
    && crypto.timingSafeEqual(left, right);
}

async function TenantSessionHandoff(req, res) {
  try {
    const handoff = verifyTenantHandoff(req.body?.token);
    if (
      !["host", "subdomain"].includes(req.tenant?.source)
      || req.tenant.instituteCode !== handoff.tenantId
      || req.tenant.slug !== handoff.tenantSlug
    ) {
      return res.status(403).json({
        success: false,
        errorCode: "TENANT_HANDOFF_HOST_MISMATCH",
        msg: authMessage(req, "tenantHandoffHostMismatch"),
      });
    }

    const tenant = await requireUserTenantAccess(handoff.userId, handoff.tenantId);
    const selectedTenant = await findInstituteByCode(tenant.instituteCode);
    if (!selectedTenant || selectedTenant.slug !== handoff.tenantSlug) {
      return res.status(403).json({
        success: false,
        errorCode: "TENANT_HANDOFF_ACCESS_DENIED",
        msg: authMessage(req, "tenantHandoffAccessDenied"),
      });
    }

    const [accounts] = await DATABASE.query(
      `SELECT ed_user_account_id AS id,
              ed_user_account_code AS code,
              ed_user_account_name AS name,
              ed_user_account_email AS email,
              ed_user_account_language AS language,
              ed_usertoken AS currentToken
         FROM eduall_user_accounts
        WHERE ed_user_account_id = ?
          AND ed_user_account_deleted = 0
        LIMIT 1`,
      [handoff.userId]
    );
    const account = accounts?.[0];
    if (
      !account?.currentToken
      || !hashesMatch(
        handoff.refreshTokenHash,
        refreshTokenHash(account.currentToken)
      )
    ) {
      return res.status(401).json({
        success: false,
        errorCode: "TENANT_HANDOFF_EXPIRED",
        msg: authMessage(req, "tenantHandoffExpired"),
      });
    }

    let systemAccount = null;
    if (Number(handoff.userType) === 0) {
      const [systemAccounts] = await DATABASE.query(
        `SELECT ed_system_account_name AS username
           FROM eduall_system_accounts
          WHERE ed_system_account_userid = ?
            AND ed_system_account_institute_code = ?
            AND ed_system_account_deleted = 0
            AND COALESCE(ed_system_account_app_type, '') = ''
          LIMIT 1`,
        [account.id, tenant.instituteCode]
      );
      systemAccount = systemAccounts?.[0] || null;
      if (!systemAccount?.username) {
        return res.status(403).json({
          success: false,
          errorCode: "TENANT_HANDOFF_ACCESS_DENIED",
          msg: authMessage(req, "tenantHandoffAdminDenied"),
        });
      }
    }

    const fullcode = Number(handoff.userType) === 0
      ? `${tenant.instituteCode}-${account.code ?? account.id}`
      : null;
    const refreshToken = signTenantRefreshToken({
      userId: account.id,
      code: account.code,
      username: account.name,
      email: account.email,
      tenantId: tenant.instituteCode,
    });
    const [consumed] = await DATABASE.query(
      `UPDATE eduall_user_accounts
          SET ed_usertoken = ?
        WHERE ed_user_account_id = ?
          AND ed_usertoken = ?
          AND ed_user_account_deleted = 0`,
      [refreshToken, account.id, account.currentToken]
    );
    if (consumed.affectedRows !== 1) {
      return res.status(401).json({
        success: false,
        errorCode: "TENANT_HANDOFF_EXPIRED",
        msg: authMessage(req, "tenantHandoffExpired"),
      });
    }

    await regenerateSession(req);
    req.session.user = {
      eduall_user_session_refreshToken: refreshToken,
      eduall_user_session_ID: account.id,
      eduall_user_session_curentinstitute: tenant.instituteCode,
      eduall_user_session_curentinstitute_type: Number(tenant.instituteType) || 0,
      ...(Number(handoff.userType) === 0 ? {
        eduall_user_session_username: systemAccount.username,
        eduall_user_session_fullcode: fullcode,
      } : {}),
    };
    await saveSession(req);
    setRefreshCookie(res, refreshToken);
    if (Number(handoff.userType) === 0) {
      setLastAdminTenant(req, res, selectedTenant.slug);
    }

    const accessToken = jwt.sign(
      {
        cr_usercode: account.id,
        cr_user_largecode: account.code,
        cr_username: account.name,
        cr_useremail: account.email,
        cr_institutecode: tenant.instituteCode,
        cr_usertype: Number(handoff.userType),
        ...(fullcode ? { cr_fullcode: fullcode } : {}),
        tenantId: tenant.instituteCode,
        preferredLanguage: normalizeLanguage(account.language),
      },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: process.env.ACCESS_TOKEN_TTL || "15m" }
    );

    return res.status(200).json({
      success: true,
      accessToken,
      preferredLanguage: normalizeLanguage(account.language),
      tenant: {
        instituteCode: tenant.instituteCode,
        slug: selectedTenant.slug,
      },
    });
  } catch (error) {
    if (error.code === "TENANT_ACCESS_DENIED" || error.status === 403) {
      return res.status(403).json({
        success: false,
        errorCode: "TENANT_HANDOFF_ACCESS_DENIED",
        msg: authMessage(req, "tenantHandoffAccessDenied"),
      });
    }
    const expired = error.name === "TokenExpiredError";
    return res.status(expired ? 401 : (error.status || 401)).json({
      success: false,
      errorCode: expired ? "TENANT_HANDOFF_EXPIRED" : "TENANT_HANDOFF_INVALID",
      msg: expired
        ? authMessage(req, "tenantHandoffExpired")
        : authMessage(req, "tenantHandoffFailed"),
    });
  }
}

module.exports = TenantSessionHandoff;
