"use strict";

const MANIFEST_VERSION = "2026-12-07.phase3.1";

const entities = Object.freeze([
  {
    name: "schools",
    table: "eduall_institutes",
    id: "ed_institute_id",
    tenant: "ed_institute_code",
    timestamp: "ed_institute_registerDate",
    deleted: "ed_institute_deleted",
    scope: "school",
    module: "settings",
    fields: [
      "ed_institute_id", "ed_institute_name", "ed_institute_country",
      "ed_institute_address", "ed_institute_email", "ed_institute_slogan",
      "ed_institute_logo", "ed_logo_urlcloudinary", "ed_institute_coverImage",
      "ed_institute_code", "ed_institute_language", "ed_institute_type",
      "ed_institute_deleted", "ed_institute_registerDate",
    ],
  },
  {
    name: "academic-years",
    table: "eduall_academic_year",
    id: "ed_academic_year_id",
    tenant: "ed_academic_year_institute_code",
    timestamp: "ed_academic_registerDate",
    deleted: "ed_academic_year_deleted",
    scope: "school",
    module: "pedagogy",
    fields: [
      "ed_academic_year_id", "ed_academic_year_title", "ed_academic_year_startDate",
      "ed_academic_year_endDate", "ed_academic_year_deleted",
      "ed_academic_registerDate", "ed_academic_year_institute_code",
    ],
  },
  {
    name: "classes",
    table: "eduall_class",
    id: "ed_class_id",
    tenant: "ed_class_institute_code",
    timestamp: "ed_class_registerDate",
    deleted: "ed_class_deleted",
    scope: "school",
    module: "pedagogy",
    fields: [
      "ed_class_id", "ed_class_title", "ed_class_code", "ed_class_course",
      "ed_class_period", "ed_class_year", "ed_class_room", "ed_class_cicle",
      "ed_class_academic_level", "ed_class_description", "ed_class_faculty",
      "ed_class_deleted", "ed_class_registerDate", "ed_class_institute_code",
    ],
  },
]);

function getManifest() {
  return {
    version: MANIFEST_VERSION,
    maxDepth: Number.parseInt(process.env.SCOPE_MAX_DEPTH || "2", 10),
    tenantFromToken: true,
    entities: entities.map(({ table, id, tenant, timestamp, deleted, ...publicEntity }) => ({
      ...publicEntity,
      idField: id,
      tenantField: tenant,
      cursorField: timestamp,
      deletedField: deleted,
    })),
  };
}

module.exports = { entities, getManifest, MANIFEST_VERSION };
