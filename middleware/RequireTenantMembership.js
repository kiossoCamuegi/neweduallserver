"use strict";

const { requireUserTenantAccess } = require("../auth/tenantAccess");

async function RequireTenantMembership(req, res, next) {
  try {
    if (!["host", "subdomain"].includes(req.tenant?.source)) {
      return res.status(403).json({
        success: false,
        error: { code: "TENANT_REQUIRED", params: {} },
        msg: "Esta operação exige uma sessão com uma escola válida.",
      });
    }

    const userId = Number(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID);
    const access = await requireUserTenantAccess(userId, req.tenant.instituteCode);
    const sessionTenant = req.session?.user?.eduall_user_session_curentinstitute;
    if (sessionTenant !== req.tenant.instituteCode) {
      return res.status(403).json({
        success: false,
        error: { code: "TENANT_SESSION_MISMATCH", params: {} },
        msg: "A sessão não pertence à escola deste subdomínio.",
      });
    }

    req.tenantContext = access;
    return next();
  } catch (error) {
    if (error.status === 403) {
      return res.status(403).json({
        success: false,
        error: { code: error.code || "TENANT_ACCESS_DENIED", params: {} },
        msg: error.message,
      });
    }
    return next(error);
  }
}

module.exports = RequireTenantMembership;
