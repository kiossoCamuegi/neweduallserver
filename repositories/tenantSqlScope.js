"use strict";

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

const RESERVED_ALIASES = new Set([
  "AS", "CROSS", "DELETE", "FOR", "FROM", "GROUP", "HAVING", "INNER",
  "JOIN", "LEFT", "LIMIT", "ON", "ORDER", "OUTER", "RIGHT", "SET",
  "STRAIGHT_JOIN", "UNION", "UPDATE", "USING", "WHERE",
]);

const TABLE_PATTERN = Object.keys(TENANT_COLUMNS)
  .sort((left, right) => right.length - left.length)
  .join("|");
const RESERVED_ALIAS_PATTERN = [...RESERVED_ALIASES].join("|");

const READ_RELATION_PATTERN = new RegExp(
  `\\b(FROM|JOIN)\\s+(${TABLE_PATTERN})(?![a-z0-9_])(?:\\s+(?:AS\\s+)?((?!(?:${RESERVED_ALIAS_PATTERN})\\b)[a-z_][a-z0-9_]*))?`,
  "gi"
);

const WRITE_RELATION_PATTERN = new RegExp(
  `^\\s*((?:UPDATE|DELETE\\s+FROM)\\s+)(${TABLE_PATTERN})(?![a-z0-9_])(?:\\s+(?:AS\\s+)?([a-z_][a-z0-9_]*))?`,
  "i"
);

function sqlLiteral(value) {
  return `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

function relationAlias(candidate, fallback) {
  const alias = String(candidate || "");
  return alias && !RESERVED_ALIASES.has(alias.toUpperCase())
    ? alias
    : fallback;
}

function scopeRead(sql, tenantCode) {
  return sql.replace(READ_RELATION_PATTERN, (match, keyword, table, candidateAlias) => {
    const alias = relationAlias(candidateAlias, table);
    const tenantColumn = TENANT_COLUMNS[table.toLowerCase()];
    return `${keyword} (SELECT * FROM ${table} WHERE ${tenantColumn} = ${sqlLiteral(tenantCode)}) AS ${alias}`;
  });
}

function scopeWrite(sql, tenantCode) {
  const match = sql.match(WRITE_RELATION_PATTERN);
  if (!match) return { sql, scoped: false };

  const table = match[2].toLowerCase();
  const alias = relationAlias(match[3], table);
  const tenantColumn = TENANT_COLUMNS[table];
  const tenantCondition = `${alias}.${tenantColumn} = ${sqlLiteral(tenantCode)}`;
  const whereMatch = /\bWHERE\b/i.exec(sql);

  if (!whereMatch) {
    const tailMatch = /\b(ORDER\s+BY|LIMIT)\b/i.exec(sql);
    const insertAt = tailMatch?.index ?? sql.length;
    return {
      sql: `${sql.slice(0, insertAt).trimEnd()} WHERE ${tenantCondition}${sql.slice(insertAt)}`,
      scoped: true,
    };
  }

  const conditionStart = whereMatch.index + whereMatch[0].length;
  const tailMatch = /\b(ORDER\s+BY|LIMIT)\b/i.exec(sql.slice(conditionStart));
  const conditionEnd = tailMatch ? conditionStart + tailMatch.index : sql.length;
  const condition = sql.slice(conditionStart, conditionEnd).trim();
  const tail = sql.slice(conditionEnd);
  return {
    sql: `${sql.slice(0, whereMatch.index)}WHERE (${tenantCondition}) AND (${condition})${tail}`,
    scoped: true,
  };
}

function scopeTenantSql(sql, tenantCode) {
  const source = String(sql || "");
  const tenant = String(tenantCode || "").trim();
  if (!source || !tenant) return { sql: source, scoped: false };
  if (/^\s*(SELECT|WITH)\b/i.test(source)) {
    const scopedSql = scopeRead(source, tenant);
    return { sql: scopedSql, scoped: scopedSql !== source };
  }
  if (/^\s*(UPDATE|DELETE\s+FROM)\b/i.test(source)) {
    return scopeWrite(source, tenant);
  }
  return { sql: source, scoped: false };
}

module.exports = {
  TENANT_COLUMNS,
  scopeTenantSql,
};
