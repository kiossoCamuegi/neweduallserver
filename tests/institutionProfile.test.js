"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  PROFILE_KEYS,
  buildInstitutionProfile,
  isHigherEducationLegacyType,
  profileKeyFromLegacyType,
} = require("../services/institutionProfile");
const RequireHigherEducationInstitution = require("../middleware/RequireHigherEducationInstitution");

test("maps every documented legacy institution type without positive-number inference", () => {
  const expected = {
    0: PROFILE_KEYS.REGULAR,
    1: PROFILE_KEYS.HIGHER_EDUCATION_UNIVERSITY,
    2: PROFILE_KEYS.REGULAR,
    4: PROFILE_KEYS.REGULAR,
    5: PROFILE_KEYS.HIGHER_EDUCATION_INSTITUTE,
    6: PROFILE_KEYS.REGULAR,
    3: PROFILE_KEYS.UNCLASSIFIED,
    99: PROFILE_KEYS.UNCLASSIFIED,
  };
  Object.entries(expected).forEach(([type, key]) => {
    assert.equal(profileKeyFromLegacyType(type), key);
  });
  assert.equal(isHigherEducationLegacyType(1), true);
  assert.equal(isHigherEducationLegacyType(5), true);
  assert.equal(isHigherEducationLegacyType(2), false);
  assert.equal(isHigherEducationLegacyType(4), false);
  assert.equal(isHigherEducationLegacyType(6), false);
  assert.equal(isHigherEducationLegacyType(99), false);
});

test("legacy academy duplicate requires review while academy remains regular", () => {
  assert.equal(buildInstitutionProfile({ legacyType: 4 }).needsLegacyMappingReview, false);
  assert.equal(buildInstitutionProfile({ legacyType: 6 }).needsLegacyMappingReview, true);
});

test("higher education flags enable university modules and configured flags win", () => {
  const profile = buildInstitutionProfile({
    legacyType: 5,
    featureFlags: { research: false },
  });
  assert.equal(profile.higherEducation, true);
  assert.equal(profile.features.universityModules, true);
  assert.equal(profile.features.research, false);
  assert.equal(profile.terminology.leader, "rector");
});

test("an unknown positive type is unclassified and cannot enable sensitive modules", () => {
  const profile = buildInstitutionProfile({ legacyType: 99 });
  assert.equal(profile.educationProfileKey, PROFILE_KEYS.UNCLASSIFIED);
  assert.equal(profile.higherEducation, false);
  assert.equal(profile.features.universityModules, false);
  assert.equal(profile.needsLegacyMappingReview, true);
});

async function runProfileMiddleware(profile) {
  const req = {};
  let nextCalled = false;
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  await RequireHigherEducationInstitution({
    loadProfile: async () => profile,
  })(req, response, () => { nextCalled = true; });
  return { req, response, nextCalled };
}

test("higher-education middleware rejects regular, public-school and academy profiles", async () => {
  for (const legacyType of [0, 2, 4, 6, 99]) {
    const { response, nextCalled } = await runProfileMiddleware(
      buildInstitutionProfile({ legacyType })
    );
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.code, "HIGHER_EDUCATION_REQUIRED");
    assert.equal(nextCalled, false);
  }
});

test("higher-education middleware allows types 1 and 5 only when modules are enabled", async () => {
  for (const legacyType of [1, 5]) {
    const { req, response, nextCalled } = await runProfileMiddleware(
      buildInstitutionProfile({ legacyType })
    );
    assert.equal(response.statusCode, 200);
    assert.equal(nextCalled, true);
    assert.equal(req.institutionProfile.legacyInstituteType, legacyType);
  }

  const disabled = buildInstitutionProfile({
    legacyType: 1,
    featureFlags: { universityModules: false },
  });
  const result = await runProfileMiddleware(disabled);
  assert.equal(result.response.statusCode, 403);
});

test("higher-education middleware fails closed when institution profile loading fails", async () => {
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    await RequireHigherEducationInstitution({
      loadProfile: async () => { throw new Error("database unavailable"); },
    })({}, response, () => {});
  } finally {
    console.error = originalError;
  }
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, "INSTITUTION_PROFILE_UNAVAILABLE");
});
