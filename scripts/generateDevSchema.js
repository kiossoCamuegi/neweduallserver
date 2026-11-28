"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const schema = JSON.parse(fs.readFileSync(path.join(root, "Controllers", "schema.json"), "utf8"));
const outputFile = path.join(root, "db", "dev-schema.generated.sql");

function quoteIdentifier(value) {
  return `\`${String(value).replace(/`/g, "``")}\``;
}

function sqlType(column) {
  const type = String(column.type || "").toLowerCase();
  const length = Number(column.maxLength);
  if (type === "varchar") return `VARCHAR(${Math.min(Math.max(length || 255, 1), 255)})`;
  if (type === "char") return `CHAR(${Math.min(Math.max(length || 1, 1), 255)})`;
  if (["tinytext", "text", "mediumtext", "longtext"].includes(type)) return type.toUpperCase();
  if (type === "tinyint") return "TINYINT";
  if (type === "smallint") return "SMALLINT";
  if (type === "mediumint") return "MEDIUMINT";
  if (type === "bigint") return "BIGINT";
  if (type === "int") return "INT";
  if (type === "decimal") return `DECIMAL(${column.numericPrecision || 15},${column.numericScale || 2})`;
  if (type === "double") return "DOUBLE";
  if (type === "float") return "FLOAT";
  if (type === "datetime") return "DATETIME";
  if (type === "timestamp") return "TIMESTAMP";
  if (type === "date") return "DATE";
  if (type === "time") return "TIME";
  if (type === "json") return "JSON";
  if (type === "blob" || type === "longblob") return type.toUpperCase();
  return "TEXT";
}

function sqlDefault(column) {
  if (column.default === null || column.default === undefined) return "";
  const value = String(column.default);
  if (/^(current_timestamp\(\)|now\(\))$/i.test(value)) return " DEFAULT CURRENT_TIMESTAMP";
  if (/^null$/i.test(value)) return "";
  if (/^'.*'$/.test(value) || /^-?\d+(?:\.\d+)?$/.test(value)) return ` DEFAULT ${value}`;
  return "";
}

const lines = [
  "-- Generated from Controllers/schema.json for isolated development only.",
  "-- Missing unique/foreign indexes are documented in docs/DEV_SCHEMA_GAPS.md.",
  "SET NAMES utf8mb4;",
  "",
];

for (const table of schema.tables || []) {
  const columns = table.columns.map((column) => {
    let definition = `  ${quoteIdentifier(column.column)} ${sqlType(column)}`;
    if (column.key === "PRI") definition += " PRIMARY KEY";
    definition += column.nullable ? " NULL" : " NOT NULL";
    if (column.key === "PRI" && String(column.extra || "").includes("auto_increment")) {
      definition += " AUTO_INCREMENT";
    }
    definition += sqlDefault(column);
    return definition;
  });
  lines.push(
    `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(table.table)} (`,
    columns.join(",\n"),
    ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
    ""
  );
}

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, `${lines.join("\n")}\n`);

const gaps = [
  "# Lacunas do schema de desenvolvimento",
  "",
  `- Foram geradas ${schema.tables?.length || 0} tabelas a partir de \`Controllers/schema.json\`.`,
  "- O ficheiro não contém definições completas de índices, unique keys, foreign keys, triggers ou views.",
  "- Os defaults foram inferidos conservadoramente; defaults textuais não suportados foram omitidos.",
  "- As migrations 028–052 devem ser aplicadas depois e continuam a ser a fonte para as estruturas recentes.",
  "- A versão exata do MariaDB/MySQL de produção não pôde ser confirmada porque o host configurado está inacessível.",
  "",
];
fs.writeFileSync(
  path.join(root, "docs", "DEV_SCHEMA_GAPS.md"),
  gaps.join("\n")
);

console.log(`Schema gerado: ${outputFile}`);
