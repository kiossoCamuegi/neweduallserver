"use strict";

const ExecuteQuery = require("../Functions/ExecuteQuery");

const TENANT_COLUMNS = Object.freeze({
  eduall_faculty: "ed_faculty_institute_code",
  eduall_fines_students: "ed_fine_student_institute_code",
  eduall_students: "ed_student_institute_code",
  eduall_employees: "ed_employee_institute_code",
  eduall_class: "ed_class_institute_code",
  eduall_fees_payments: "ed_fee_payment_institute_code",
  eduall_invoices: "ed_invoice_institute_code",
  eduall_library_books: "ed_library_book_institute_code",
});

function tenantCodeFromContext(context) {
  if (typeof context === "string") return context.trim();
  return String(
    context?.instituteCode
    || context?.tenant?.instituteCode
    || context?.session?.user?.eduall_user_session_curentinstitute
    || ""
  ).trim();
}

function referencedTenantTable(sql) {
  const normalized = String(sql || "").toLowerCase();
  return Object.entries(TENANT_COLUMNS)
    .find(([table]) => normalized.includes(table));
}

async function tenantQuery(context, res, sql, params = [], isSelect = true, audit) {
  const tenantCode = tenantCodeFromContext(context);
  if (!tenantCode) {
    const error = new Error("Contexto de tenant em falta.");
    error.status = 403;
    error.code = "TENANT_CONTEXT_REQUIRED";
    throw error;
  }

  const table = referencedTenantTable(sql);
  if (table && !sql.toLowerCase().includes(table[1].toLowerCase())) {
    const error = new Error(`Query tenant-scoped sem ${table[1]} para ${table[0]}.`);
    error.status = 500;
    error.code = "TENANT_QUERY_UNSCOPED";
    throw error;
  }

  return ExecuteQuery(res, sql, params, isSelect, audit);
}

tenantQuery.TENANT_COLUMNS = TENANT_COLUMNS;
tenantQuery.tenantCodeFromContext = tenantCodeFromContext;
tenantQuery.referencedTenantTable = referencedTenantTable;

module.exports = tenantQuery;
