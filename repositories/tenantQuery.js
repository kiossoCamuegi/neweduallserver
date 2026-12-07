"use strict";

const TENANT_COLUMNS = Object.freeze({
  eduall_students: "ed_student_institute_code",
  eduall_class: "ed_class_institute_code",
  eduall_faculty: "ed_faculty_institute_code",
  eduall_fines: "ed_fine_institute_code",
  eduall_student_fines: "ed_student_fine_institute_code",
  eduall_files: "ed_file_institute_code",
  eduall_institutes: "ed_institute_code",
});

function tenantCodeFromContext(context = {}) {
  return String(
    context?.req?.tenant?.instituteCode
      || context?.tenant?.instituteCode
      || context?.req?.session?.user?.eduall_user_session_curentinstitute
      || context?.session?.user?.eduall_user_session_curentinstitute
      || context?.req?.user?.tenantId
      || context?.user?.tenantId
      || context?.req?.user?.cr_institutecode
      || context?.user?.cr_institutecode
      || ""
  ).trim();
}

function referencedTenantTable(sql) {
  for (const [table, column] of Object.entries(TENANT_COLUMNS)) {
    if (new RegExp(`\\b${table}\\b`, "i").test(sql)) return [table, column];
  }
  return null;
}

module.exports = { TENANT_COLUMNS, tenantCodeFromContext, referencedTenantTable };
