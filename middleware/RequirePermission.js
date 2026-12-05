"use strict";

const { DATABASE } = require("../config/Database");
const { permissionActionAllowed } = require("../auth/accessPermissions");

const PERMISSION_RULES = Object.freeze({
  "branding.manage": (access) => {
    const candidates = [];
    if (
      Number(access.ed_user_access_configuration) === 1
      || Number(access.ed_user_access_administration) === 1
    ) candidates.push("settings");
    if (Number(access.ed_user_access_myinstitute) === 1) {
      candidates.push("institute");
    }
    return candidates.some((moduleId) => (
      permissionActionAllowed(access, moduleId, "edit")
    ));
  },
});

function RequirePermission(permission) {
  const rule = PERMISSION_RULES[permission];
  if (!rule) throw new Error(`Permissão desconhecida: ${permission}`);

  return async function permissionMiddleware(req, res, next) {
    try {
      const userId = Number(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID);
      const instituteCode = req.tenant?.instituteCode;
      if (!userId || !instituteCode) {
        return res.status(403).json({
          success: false,
          error: { code: "TENANT_PERMISSION_DENIED", params: { permission } },
          msg: "Não tem permissão para esta operação.",
        });
      }

      const [rows] = await DATABASE.query(
        `SELECT ua.*
           FROM eduall_system_accounts sa
           INNER JOIN eduall_user_access ua
             ON ua.ed_user_access_usercode = sa.ed_system_account_id
            AND ua.ed_user_access_institute_code = sa.ed_system_account_institute_code
          WHERE sa.ed_system_account_userid = ?
            AND sa.ed_system_account_institute_code = ?
            AND sa.ed_system_account_deleted = 0
            AND COALESCE(sa.ed_system_account_app_type, '') = ''
          LIMIT 1`,
        [userId, instituteCode]
      );

      if (!rows[0] || !rule(rows[0])) {
        return res.status(403).json({
          success: false,
          error: { code: "TENANT_PERMISSION_DENIED", params: { permission } },
          msg: "Não tem permissão para esta operação.",
        });
      }
      req.permissionContext = rows[0];
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = RequirePermission;
module.exports.PERMISSION_RULES = PERMISSION_RULES;
