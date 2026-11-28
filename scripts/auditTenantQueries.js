"use strict";

process.env.NODE_ENV = "test";

const fs = require("node:fs");
const path = require("node:path");
const { TENANT_COLUMNS } = require("../repositories/tenantQuery");

const controllersDir = path.resolve(__dirname, "..", "Controllers");
const output = path.resolve(__dirname, "..", "docs", "tenant-query-audit.json");
const violations = [];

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
      if (!sql.toLowerCase().includes(table)) continue;
      const hasTenantColumn = sql.toLowerCase().includes(tenantColumn.toLowerCase());
      const filtersSpecificId = /(?:_id|_code)\s*=\s*\?/i.test(sql);
      if (!hasTenantColumn && filtersSpecificId) {
        const line = source.slice(0, match.index).split(/\r?\n/).length;
        violations.push({
          file: `Controllers/${file}`,
          line,
          table,
          requiredColumn: tenantColumn,
          sql: sql.replace(/\s+/g, " ").trim().slice(0, 500),
        });
      }
    }
  }
}

fs.writeFileSync(output, `${JSON.stringify({
  total: violations.length,
  violations,
}, null, 2)}\n`);

console.log(`Auditoria de queries: ${violations.length} potenciais violações.`);
if (violations.length) process.exitCode = 1;
