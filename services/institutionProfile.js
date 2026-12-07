"use strict";

const PROFILE_KEYS = Object.freeze({
  REGULAR: "REGULAR",
  HIGHER_EDUCATION_UNIVERSITY: "HIGHER_EDUCATION_UNIVERSITY",
  HIGHER_EDUCATION_INSTITUTE: "HIGHER_EDUCATION_INSTITUTE",
  UNCLASSIFIED: "UNCLASSIFIED",
});

const LEGACY_TYPES = Object.freeze({
  REGULAR: 0,
  UNIVERSITY: 1,
  PUBLIC_SCHOOL: 2,
  ACADEMY: 4,
  HIGHER_INSTITUTE: 5,
  ACADEMY_LEGACY: 6,
});

const HIGHER_EDUCATION_TYPES = new Set([
  LEGACY_TYPES.UNIVERSITY,
  LEGACY_TYPES.HIGHER_INSTITUTE,
]);

function legacyInstituteTypeKey(value) {
  const type = Number(value);
  if (!Number.isInteger(type)) return "UNCLASSIFIED";
  switch (type) {
    case 0:
      return "REGULAR";
    case 1:
      return "UNIVERSITY";
    case 2:
      return "PUBLIC_SCHOOL";
    case 4:
      return "ACADEMY";
    case 5:
      return "HIGHER_INSTITUTE";
    case 6:
      return "ACADEMY_LEGACY";
    default:
      return "UNCLASSIFIED";
  }
}

function profileKeyFromLegacyType(value) {
  const type = Number(value);
  if (type === LEGACY_TYPES.UNIVERSITY) return PROFILE_KEYS.HIGHER_EDUCATION_UNIVERSITY;
  if (type === LEGACY_TYPES.HIGHER_INSTITUTE) return PROFILE_KEYS.HIGHER_EDUCATION_INSTITUTE;
  if ([LEGACY_TYPES.REGULAR, LEGACY_TYPES.PUBLIC_SCHOOL, LEGACY_TYPES.ACADEMY, LEGACY_TYPES.ACADEMY_LEGACY].includes(type)) {
    return PROFILE_KEYS.REGULAR;
  }
  return PROFILE_KEYS.UNCLASSIFIED;
}

function isHigherEducationLegacyType(value) {
  return HIGHER_EDUCATION_TYPES.has(Number(value));
}

function isHigherEducationProfile(profileOrKey) {
  const key = typeof profileOrKey === "string"
    ? profileOrKey
    : profileOrKey?.educationProfileKey;
  return String(key || "").startsWith("HIGHER_EDUCATION_");
}

function defaultFeatureFlags(profileKey) {
  const higherEducation = isHigherEducationProfile(profileKey);
  return {
    universityModules: higherEducation,
    coursePrograms: higherEducation,
    faculties: higherEducation,
    admissions: higherEducation,
    semesters: higherEducation,
    research: higherEducation,
    accreditation: higherEducation,
    schoolCycles: !higherEducation && profileKey === PROFILE_KEYS.REGULAR,
  };
}

function normalizeFeatureFlags(raw, profileKey) {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  const defaults = defaultFeatureFlags(profileKey);
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  return Object.keys(defaults).reduce((flags, key) => {
    flags[key] = typeof value[key] === "boolean" ? value[key] : defaults[key];
    return flags;
  }, {});
}

function buildInstitutionProfile({
  legacyType = 0,
  explicitProfileKey = null,
  featureFlags = null,
} = {}) {
  const type = Number.isInteger(Number(legacyType)) ? Number(legacyType) : 0;
  const legacyKey = legacyInstituteTypeKey(type);
  const proposedKey = profileKeyFromLegacyType(type);
  const validExplicitKeys = Object.values(PROFILE_KEYS);
  const educationProfileKey = validExplicitKeys.includes(explicitProfileKey)
    ? explicitProfileKey
    : proposedKey;
  const higherEducation = isHigherEducationProfile(educationProfileKey);
  return {
    educationProfileKey,
    legacyInstituteType: type,
    legacyInstituteTypeKey: legacyKey,
    higherEducation,
    needsLegacyMappingReview:
      educationProfileKey === PROFILE_KEYS.UNCLASSIFIED
      || type === LEGACY_TYPES.ACADEMY_LEGACY,
    terminology: {
      executivePortal: higherEducation ? "rector_portal" : "director_portal",
      leader: higherEducation ? "rector" : "director",
      period: higherEducation ? "semester" : "term",
      academicUnit: higherEducation ? "faculty" : "school_cycle",
    },
    features: normalizeFeatureFlags(featureFlags, educationProfileKey),
  };
}

module.exports = {
  LEGACY_TYPES,
  PROFILE_KEYS,
  buildInstitutionProfile,
  defaultFeatureFlags,
  isHigherEducationLegacyType,
  isHigherEducationProfile,
  legacyInstituteTypeKey,
  profileKeyFromLegacyType,
};
