"use strict";

const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mysql = require("mysql2/promise");
const {
  runMigrationBootstrap,
  inspectMigrations,
  inspectUniversityVersions,
} = require("../services/databaseMigrationBootstrap");

async function main() {
  const args = new Set(process.argv.slice(2));
  const unsupported = [...args].filter((arg) => !["--dry-run", "--status"].includes(arg));
  if (unsupported.length) throw new Error(`Opção desconhecida: ${unsupported.join(", ")}`);
  const user = process.env.DB_USER || process.env.DB_USERNAME;
  if (!process.env.DB_HOST || !process.env.DB_NAME || !user) {
    throw new Error("Credenciais reais de base de dados não estão configuradas; nenhuma DDL foi executada.");
  }
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user,
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME,
    multipleStatements: false,
  });
  try {
    const result = args.has("--status")
      ? {
          status: "status",
          migrations: await inspectMigrations({ connection }),
          university: await inspectUniversityVersions(connection),
        }
      : await runMigrationBootstrap({ connection, dryRun: args.has("--dry-run") });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`[db:migrate] ${error.code || "ERROR"}: ${error.message}`);
  process.exitCode = 1;
});
