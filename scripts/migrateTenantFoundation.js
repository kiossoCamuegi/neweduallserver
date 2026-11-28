"use strict";

const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const mysqldump = require("mysqldump");
const platformBranding = require("../config/platformBranding");
const { normalizeTenantSlug } = require("../middleware/tenantResolverUtils");

const envFile = process.env.TENANT_ENV_FILE
  ? path.resolve(process.cwd(), process.env.TENANT_ENV_FILE)
  : path.join(__dirname, "..", ".env");
require("dotenv").config({ path: envFile, override: Boolean(process.env.TENANT_ENV_FILE) });

const serverRoot = path.resolve(__dirname, "..");
const backupDir = path.join(serverRoot, "backups");
const flags = new Set(process.argv.slice(2));
const apply = flags.has("--apply");
const rollback = flags.has("--rollback");
const dryRun = !apply && !rollback;

function connectionOptions() {
  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME,
  };
}

function assertConfiguration() {
  const missing = ["DB_HOST", "DB_NAME"].filter((key) => !process.env[key]);
  if (!(process.env.DB_USER || process.env.DB_USERNAME)) {
    missing.push("DB_USER ou DB_USERNAME");
  }
  if (missing.length) {
    throw new Error(`Configuração em falta: ${missing.join(", ")}`);
  }
  console.log(`[tenant:migrate] target host=${process.env.DB_HOST} database=${process.env.DB_NAME}`);
  if (process.env.ALLOW_TENANT_MIGRATE !== process.env.DB_NAME) {
    throw new Error(
      `Gate em falta: ALLOW_TENANT_MIGRATE deve ser exatamente "${process.env.DB_NAME}".`
    );
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("O runner recusa NODE_ENV=production.");
  }
  if (/(^|[.-])(prod|production|cpanel|live)([.-]|$)/i.test(process.env.DB_HOST || "")) {
    throw new Error(`Host recusado por parecer produção: ${process.env.DB_HOST}`);
  }
}

async function tableColumns(connection, table) {
  const [rows] = await connection.query(
    `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ?
        AND TABLE_NAME = ?`,
    [process.env.DB_NAME, table]
  );
  return new Set(rows.map((row) => row.COLUMN_NAME));
}

async function tableExists(connection, table) {
  const [rows] = await connection.query(
    `SELECT 1
       FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = ?
        AND TABLE_NAME = ?
      LIMIT 1`,
    [process.env.DB_NAME, table]
  );
  return rows.length > 0;
}

async function indexExists(connection, table, indexName) {
  const [rows] = await connection.query(
    `SELECT 1
       FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = ?
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?
      LIMIT 1`,
    [process.env.DB_NAME, table, indexName]
  );
  return rows.length > 0;
}

async function executeSqlFile(connection, file) {
  const sql = fs.readFileSync(path.join(serverRoot, "migrations", file), "utf8");
  const statements = sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter((statement) => statement && !statement.startsWith("--"));

  for (const statement of statements) {
    await connection.query(statement);
  }
}

async function archiveTable(connection, table, suffix) {
  if (!(await tableExists(connection, table))) return false;
  const backupTable = `${table}_rollback_${suffix}`;
  if (await tableExists(connection, backupTable)) return false;
  await connection.query(`RENAME TABLE \`${table}\` TO \`${backupTable}\``);
  return true;
}

async function createBackup(connection) {
  fs.mkdirSync(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(backupDir, `tenant-foundation-${timestamp}.sql`);
  const tables = [];
  for (const table of [
    "eduall_institutes",
    "eduall_institute_domains",
    "eduall_institute_branding",
    "eduall_hr_chat_attachments",
    "eduall_security_events",
  ]) {
    if (await tableExists(connection, table)) tables.push(table);
  }

  await mysqldump({
    connection: {
      ...connectionOptions(),
      charset: "utf8mb4",
    },
    dump: {
      tables,
      schema: {},
      data: {},
    },
    dumpToFile: target,
  });
  fs.chmodSync(target, 0o600);
  return target;
}

async function findSlug(connection, row, used) {
  const candidates = [row.ed_institute_code, row.ed_institute_name, `tenant-${row.ed_institute_id}`];
  for (const candidate of candidates) {
    let slug = normalizeTenantSlug(candidate);
    if (!slug || slug.length < 2) continue;
    let suffix = 2;
    while (used.has(slug) || reservedSlug(slug)) {
      slug = `${normalizeTenantSlug(candidate)}-${suffix++}`;
    }
    used.add(slug);
    return slug;
  }
  throw new Error(`Não foi possível gerar slug para institute ${row.ed_institute_id}`);
}

function reservedSlug(slug) {
  return new Set(["www", "api", "admin", "auth", "app", "portal", "static", "assets"]).has(slug);
}

async function migrate(connection) {
  const columns = await tableColumns(connection, "eduall_institutes");
  if (!columns.has("ed_tenant_slug")) {
    await connection.query("ALTER TABLE eduall_institutes ADD COLUMN ed_tenant_slug VARCHAR(100) NULL AFTER ed_institute_code");
  }
  if (!columns.has("ed_tenant_status")) {
    await connection.query("ALTER TABLE eduall_institutes ADD COLUMN ed_tenant_status VARCHAR(20) NOT NULL DEFAULT 'active' AFTER ed_tenant_slug");
  }
  if (!columns.has("ed_branding_version")) {
    await connection.query("ALTER TABLE eduall_institutes ADD COLUMN ed_branding_version INT UNSIGNED NOT NULL DEFAULT 1 AFTER ed_tenant_status");
  }

  await executeSqlFile(connection, "051_multitenant_foundation.up.sql");
  await executeSqlFile(connection, "052_hr_chat_attachments.up.sql");
  await executeSqlFile(connection, "053_hr_chat_attachment_scan.up.sql");
  await executeSqlFile(connection, "054_hr_chat_client_message_id.up.sql");
  await executeSqlFile(connection, "055_security_events.up.sql");

  const [institutes] = await connection.query(
    `SELECT ed_institute_id, ed_institute_code, ed_institute_name,
            ed_tenant_slug, ed_institute_logo, ed_logo_urlcloudinary
       FROM eduall_institutes
      WHERE ed_institute_deleted = 0
      ORDER BY ed_institute_id`
  );
  const used = new Set(
    institutes.map((row) => row.ed_tenant_slug).filter(Boolean)
  );

  for (const row of institutes) {
    let slug = row.ed_tenant_slug;
    if (!slug) {
      slug = await findSlug(connection, row, used);
      await connection.query(
        "UPDATE eduall_institutes SET ed_tenant_slug = ? WHERE ed_institute_id = ?",
        [slug, row.ed_institute_id]
      );
    }

    await connection.query(
      `INSERT INTO eduall_institute_branding
        (institute_code, display_name, logo_url, favicon_url,
         primary_color, secondary_color, accent_color, surface_color, text_color,
         heading_font, body_font, font_urls_json, custom_css_variables_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, JSON_ARRAY(), JSON_OBJECT())
       ON DUPLICATE KEY UPDATE
         display_name = COALESCE(display_name, VALUES(display_name)),
         logo_url = COALESCE(logo_url, VALUES(logo_url)),
         favicon_url = COALESCE(favicon_url, VALUES(favicon_url))`,
      [
        row.ed_institute_code,
        row.ed_institute_name || row.ed_institute_code,
        row.ed_logo_urlcloudinary || row.ed_institute_logo || null,
        platformBranding.faviconUrl,
        platformBranding.primaryColor,
        platformBranding.secondaryColor,
        platformBranding.accentColor,
        platformBranding.surfaceColor,
        platformBranding.textColor,
        platformBranding.headingFont,
        platformBranding.bodyFont,
      ]
    );
  }

  if (!(await indexExists(connection, "eduall_institutes", "uq_institute_tenant_slug"))) {
    await connection.query("ALTER TABLE eduall_institutes ADD UNIQUE KEY uq_institute_tenant_slug (ed_tenant_slug)");
  }
}

async function printPlan(connection) {
  const columns = await tableColumns(connection, "eduall_institutes");
  const [counts] = await connection.query(
    "SELECT COUNT(*) AS total FROM eduall_institutes WHERE ed_institute_deleted = 0"
  );
  console.log(JSON.stringify({
    mode: rollback ? "rollback" : dryRun ? "dry-run" : "apply",
    database: process.env.DB_NAME,
    activeInstitutes: Number(counts[0]?.total || 0),
    columnsToAdd: [
      "ed_tenant_slug",
      "ed_tenant_status",
      "ed_branding_version",
    ].filter((column) => !columns.has(column)),
    tables: {
      eduall_institute_domains: await tableExists(connection, "eduall_institute_domains"),
      eduall_institute_branding: await tableExists(connection, "eduall_institute_branding"),
      eduall_hr_chat_attachments: await tableExists(connection, "eduall_hr_chat_attachments"),
      eduall_security_events: await tableExists(connection, "eduall_security_events"),
    },
  }, null, 2));
}

async function main() {
  assertConfiguration();
  const connection = await mysql.createConnection(connectionOptions());
  try {
    await printPlan(connection);
    if (dryRun) {
      console.log("Dry-run concluído. Use --apply para executar.");
      return;
    }

    const backup = await createBackup(connection);
    console.log(`Backup criado em ${backup}`);
    if (rollback) {
      await archiveTable(connection, "eduall_hr_chat_attachments", "052");
      await archiveTable(connection, "eduall_institute_branding", "051");
      await archiveTable(connection, "eduall_institute_domains", "051");
      console.log("Rollback concluído por arquivo de tabelas. Nenhum dado foi apagado.");
      return;
    }

    await migrate(connection);
    console.log("Migração multi-tenant aplicada com sucesso.");
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`Migração falhou: ${error.message}`);
  process.exitCode = 1;
});
