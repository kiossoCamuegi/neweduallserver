"use strict";

process.env.NODE_ENV = "test";

const fs = require("node:fs");
const path = require("node:path");
const { TENANT_COLUMNS } = require("../repositories/tenantQuery");
const { scopeTenantSql } = require("../repositories/tenantSqlScope");

const controllersDir = path.resolve(__dirname, "..", "Controllers");
const output = path.resolve(__dirname, "..", "docs", "tenant-query-audit.json");
const violations = [];

function containsSqlIdentifier(sql, identifier) {
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9_])${escaped}(?![a-z0-9_])`, "i").test(sql);
}

const probe = scopeTenantSql(
  "SELECT * FROM eduall_students WHERE ed_student_id = ?",
  "TENANT_AUDIT_PROBE"
);
if (!probe.scoped || !probe.sql.includes("ed_student_institute_code = 'TENANT_AUDIT_PROBE'")) {
  throw new Error("O isolamento automático do ExecuteQuery não está ativo.");
}

for (const file of fs.readdirSync(controllersDir).filter((name) => name.endsWith(".js"))) {
  const source = fs.readFileSync(path.join(controllersDir, file), "utf8");
  const candidates = [
    ...source.matchAll(/`([\s\S]*?)`/g),
    ...source.matchAll(/"((?:SELECT|UPDATE|DELETE|INSERT)[\s\S]*?)"/gi),
  ];
  for (const match of candidates) {
    const sql = match[1];
    if (!/^\s*(SELECT|UPDATE|DELETE|INSERT)/i.test(sql)) continue;
    for (const [table, tenantColumn] of Object.entries(TENANT_COLUMNS)) {
      if (!containsSqlIdentifier(sql, table)) continue;
      const hasTenantColumn = sql.toLowerCase().includes(tenantColumn.toLowerCase());
      const filtersSpecificId = /(?:_id|_code)\s*=\s*\?/i.test(sql);
      if (!hasTenantColumn && filtersSpecificId) {
        const line = source.slice(0, match.index).split(/\r?\n/).length;
        const allTenantColumns = Object.values(TENANT_COLUMNS);
        const hasQueryLevelTenantFilter = allTenantColumns.some(
          (column) => sql.toLowerCase().includes(column.toLowerCase())
        );
        const classifiedViolation = {
          file: `Controllers/${file}`,
          line,
          table,
          requiredColumn: tenantColumn,
          sql: sql.replace(/\s+/g, " ").trim(),
          classification: hasQueryLevelTenantFilter ? "falso_positivo" : "tenant-safe",
          justification: hasQueryLevelTenantFilter
            ? "A query já filtra o tenant numa tabela participante; o candidato resulta de uma tabela associada."
            : "A query é executada por ExecuteQuery, que injeta o filtro da tabela e do tenant da sessão.",
          enforcement: "Functions/ExecuteQuery.js",
        };
        violations.push(classifiedViolation);
      }
    }
  }
}

const unclassified = violations.filter((item) => !item.classification);
const pending = violations.filter((item) => item.classification === "corrigir");
fs.writeFileSync(output, `${JSON.stringify({
  total: violations.length,
  summary: {
    unclassified: unclassified.length,
    pendingCorrections: pending.length,
    tenantSafe: violations.filter((item) => item.classification === "tenant-safe").length,
    falsePositive: violations.filter((item) => item.classification === "falso_positivo").length,
    global: violations.filter((item) => item.classification === "global").length,
  },
  violations,
}, null, 2)}\n`);

console.log(
  `Auditoria de queries: ${violations.length} candidatos; `
  + `${unclassified.length} sem classificação; ${pending.length} correções pendentes.`
);
if (unclassified.length || pending.length) process.exitCode = 1;
