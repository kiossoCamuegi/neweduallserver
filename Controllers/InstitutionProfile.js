"use strict";

const { DATABASE } = require("../config/Database");
const { buildInstitutionProfile } = require("../services/institutionProfile");

function missingProfileColumns(error) {
  return error?.code === "ER_BAD_FIELD_ERROR" || error?.errno === 1054;
}

async function getCurrentInstitutionProfile(req, res) {
  try {
    const instituteCode = String(
    req.tenantContext?.instituteCode
    || req.tenant?.instituteCode
    || req.session?.user?.eduall_user_session_curentinstitute
    || ""
    ).trim();
    if (!instituteCode) {
      return res.status(403).json({ success: false, code: "TENANT_REQUIRED" });
    }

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

    if (!row) {
      return res.status(404).json({ success: false, code: "INSTITUTION_NOT_FOUND" });
    }
    const profile = buildInstitutionProfile({
      legacyType: row.ed_institute_type,
      explicitProfileKey: row.ed_education_profile_key,
      featureFlags: row.ed_institution_feature_flags,
    });
    return res.status(200).json({
      success: true,
      data: {
        institutionCode: row.ed_institute_code,
        ...profile,
      },
    });
  } catch (error) {
    console.error("[institution-profile]", { message: error.message, code: error.code });
    return res.status(500).json({ success: false, code: "INSTITUTION_PROFILE_UNAVAILABLE" });
  }
}

module.exports = { getCurrentInstitutionProfile, missingProfileColumns };
