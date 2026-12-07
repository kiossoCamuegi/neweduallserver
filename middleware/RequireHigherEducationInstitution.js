"use strict";

const {
  buildInstitutionProfile,
} = require("../services/institutionProfile");

function missingProfileColumns(error) {
  return error?.code === "ER_BAD_FIELD_ERROR" || error?.errno === 1054;
}

function tenantInstituteCode(req) {
  return String(
    req.tenantContext?.instituteCode
    || req.tenant?.instituteCode
    || req.session?.user?.eduall_user_session_curentinstitute
    || req.user?.cr_institutecode
    || req.user?.tenantId
    || ""
  ).trim();
}

async function loadInstitutionProfile(req) {
  const { DATABASE } = require("../config/Database");
  const instituteCode = tenantInstituteCode(req);
  if (!instituteCode) return null;

  let row;
  try {
    const [rows] = await DATABASE.query(
      `SELECT ed_institute_code,
              ed_institute_type,
              ed_education_profile_key,
              ed_institution_feature_flags
         FROM eduall_institutes
        WHERE ed_institute_code = ?
          AND COALESCE(ed_institute_deleted, 0) = 0
        LIMIT 1`,
      [instituteCode]
    );
    row = rows?.[0];
  } catch (error) {
    if (!missingProfileColumns(error)) throw error;
    const [rows] = await DATABASE.query(
      `SELECT ed_institute_code, ed_institute_type
         FROM eduall_institutes
        WHERE ed_institute_code = ?
          AND COALESCE(ed_institute_deleted, 0) = 0
        LIMIT 1`,
      [instituteCode]
    );
    row = rows?.[0];
  }

  if (!row) return null;
  return {
    institutionCode: row.ed_institute_code,
    ...buildInstitutionProfile({
      legacyType: row.ed_institute_type,
      explicitProfileKey: row.ed_education_profile_key,
      featureFlags: row.ed_institution_feature_flags,
    }),
  };
}

function RequireHigherEducationInstitution(options = {}) {
  const loader = options.loadProfile || loadInstitutionProfile;
  return async (req, res, next) => {
    try {
      const profile = await loader(req);
      if (!profile) {
        return res.status(403).json({
          success: false,
          code: "INSTITUTION_PROFILE_REQUIRED",
          msg: "Não foi possível determinar o perfil da instituição.",
        });
      }
      req.institutionProfile = profile;
      if (profile.higherEducation !== true || profile.features?.universityModules !== true) {
        return res.status(403).json({
          success: false,
          code: "HIGHER_EDUCATION_REQUIRED",
          msg: "Este recurso é exclusivo do ensino superior.",
        });
      }
      return next();
    } catch (error) {
      console.error("[higher-education-profile]", {
        requestId: req.requestId,
        code: error.code,
        message: error.message,
      });
      return res.status(503).json({
        success: false,
        code: "INSTITUTION_PROFILE_UNAVAILABLE",
        msg: "Não foi possível validar o perfil da instituição.",
      });
    }
  };
}

module.exports = RequireHigherEducationInstitution;
module.exports.loadInstitutionProfile = loadInstitutionProfile;
module.exports.tenantInstituteCode = tenantInstituteCode;
