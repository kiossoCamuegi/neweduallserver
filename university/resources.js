"use strict";

// Only pre-approved identifiers enter this registry; callers can never supply SQL identifiers.
const resources = {
  "campuses": { legacy: { table: "eduall_campuses", id: "ed_id", tenant: "ed_tenant_code", deleted: "ed_deleted_at", title: "ed_name" }, capability: "institution" },
  "faculties": { legacy: { table: "eduall_faculty", id: "ed_faculty_id", tenant: "ed_faculty_institute_code", deleted: "ed_faculty_deleted", title: "ed_faculty_title" }, capability: "academic" },
  "academic-years": { legacy: { table: "eduall_academic_year", id: "ed_academic_year_id", tenant: "ed_academic_year_institute_code", deleted: "ed_academic_year_deleted", title: "ed_academic_year_title" }, capability: "academic" },
  "students": { legacy: { table: "eduall_students", id: "ed_student_id", tenant: "ed_student_institute_code", deleted: "ed_student_deleted", title: "ed_student_name" }, capability: "students" },
  "courses": { legacy: { table: "eduall_courses", id: "ed_course_id", tenant: "ed_course_institute_code", deleted: "ed_course_deleted", title: "ed_course_title" }, capability: "academic" },
  "subjects": { legacy: { table: "eduall_subjects", id: "ed_subject_id", tenant: "ed_subject_institute_code", deleted: "ed_subject_deleted", title: "ed_subject_title" }, capability: "academic" },
  "classes": { legacy: { table: "eduall_class", id: "ed_class_id", tenant: "ed_class_institute_code", deleted: "ed_class_deleted", title: "ed_class_title" }, capability: "academic" },
  "staff": { legacy: { table: "eduall_employees", id: "ed_employee_id", tenant: "ed_employee_institute_code", deleted: "ed_employee_deleted", title: "ed_employee_name" }, capability: "hr" },
  "teacher-assignments": { legacy: { table: "eduall_teacher_subjects", id: "ed_tch_subject_id", tenant: "ed_tch_subject_institute_code", deleted: null, title: "ed_tch_subject_teacher_code" }, capability: "academic" },
  "timings": { legacy: { table: "eduall_timing", id: "ed_timing_id", tenant: "ed_timing_institute_code", deleted: "ed_timing_deleted", title: "ed_timing_day" }, capability: "academic" },
  "library": { legacy: { table: "eduall_library_books", id: "ed_library_book_id", tenant: "ed_library_book_institute_code", deleted: "ed_library_book_deleted", title: "ed_library_book_title" }, capability: "library" },
};

[
  "institution-profile", "organic-units", "departments", "governing-bodies", "semesters",
  "calendar-events", "admission-periods", "admission-offers", "applications", "applicants",
  "application-documents", "enrollments", "unit-registrations", "academic-requests",
  "equivalences", "curriculum-plans", "plan-units", "class-groups", "rooms", "resources",
  "reservations", "lessons", "attendance", "grade-schemes", "grade-windows", "grade-sheets",
  "grade-change-requests", "exams", "exam-registrations", "staff-evaluations", "workloads",
  "library-readers", "repository-items", "theses", "research-projects", "publications",
  "internships", "companies", "employability", "quality-indicators", "quality-evidence",
  "accreditation", "document-templates", "documents", "report-templates", "report-exports",
  "integrations", "api-keys", "bi-snapshots",
].forEach((name) => { resources[name] = { extension: true, capability: name.includes("finance") ? "finance" : name.includes("staff") || name === "workloads" ? "hr" : "university" }; });

resources.finance = { extension: true, capability: "finance" };
resources.approvals = { extension: true, capability: "university.approve" };
resources["executive-dashboard"] = { virtual: true, capability: "university.report" };
resources.semesters = {
  legacy: {
    table: "eduall_semester_notes",
    id: "ed_semester_note_id",
    tenant: "ed_semester_note_institute_code",
    deleted: "ed_semester_note_deleted",
    title: "ed_semester_note_semester",
  },
  capability: "academic",
};

module.exports = { resources: Object.freeze(resources) };
