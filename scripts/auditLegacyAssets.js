"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const { IMAGE_RULES } = require("../config/legacyAssetPolicies");

require("dotenv").config({
  path: path.join(__dirname, "..", process.env.TENANT_ENV_FILE || ".env"),
});

const root = path.resolve(__dirname, "..");
const outputFile = path.join(root, "docs", "legacy-assets-audit.json");
const privateRoot = path.join(root, "uploads", "private");
const PUBLIC_IMAGE_CATEGORIES = new Set([
  "logos", "pagescovers", "pageslogos", "institute_covers", "card-assets",
]);
const apply = process.argv.includes("--apply");
const dbName = String(process.env.DB_NAME || "");
const localHosts = new Set(["127.0.0.1", "localhost", "::1"]);

if (!localHosts.has(String(process.env.DB_HOST || ""))) {
  throw new Error("A migração de assets só pode ser executada numa base local.");
}
if (apply && process.env.ALLOW_ASSET_MIGRATE !== dbName) {
  throw new Error(
    `Defina ALLOW_ASSET_MIGRATE=${dbName} para aplicar a migração de assets.`
  );
}

function tenantHash(instituteCode) {
  return crypto.createHash("sha256").update(instituteCode).digest("hex").slice(0, 8);
}

function listFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(absolute) : [absolute];
  });
}

async function findReferencedTenant(connection, rootName, relativePath) {
  const basename = path.basename(relativePath);
  const publicPath = `/${rootName}/${relativePath}`;
  const values = [publicPath, relativePath, basename, `%/${basename}`, `%${basename}`];

  if (rootName === "images") {
    const category = relativePath.split(path.sep)[0];
    if (PUBLIC_IMAGE_CATEGORIES.has(category)) {
      return { status: "public" };
    }
    if (category === "users") {
      const [rows] = await connection.query(
        `SELECT DISTINCT ui.ed_user_institute_code AS instituteCode
           FROM eduall_user_accounts ua
           INNER JOIN eduall_user_institutes ui
             ON ui.ed_user_institute_userCode = ua.ed_user_account_id
            AND ui.ed_user_institute_deleted = 0
          WHERE ${values.map((value) => (
            value.includes("%")
              ? "ua.ed_user_account_picture LIKE ?"
              : "ua.ed_user_account_picture = ?"
          )).join(" OR ")}`,
        values
      );
      if (rows.length === 1) return { status: "mapped", instituteCode: rows[0].instituteCode };
      return { status: rows.length ? "ambiguous" : "unassigned" };
    }
    const rootPrefixes = [
      ["eduallsys_file_student_picture", IMAGE_RULES.students],
      ["eduall_file_student_picture", IMAGE_RULES.students],
      ["eduallsys_file_employee_picture", IMAGE_RULES.employees],
      ["eduallsys_file_product_image", IMAGE_RULES.products],
      ["eduallsys_file_book_cover", IMAGE_RULES.books],
      ["eduallsys_file_vehicle_picture", IMAGE_RULES.vehicles],
    ];
    const rule = IMAGE_RULES[category]
      || rootPrefixes.find(([prefix]) => basename.startsWith(prefix))?.[1];
    if (!rule) return { status: "unclassified-directory" };
    const predicate = values.map((value) => (
      value.includes("%") ? `${rule.pathColumn} LIKE ?` : `${rule.pathColumn} = ?`
    )).join(" OR ");
    const [rows] = await connection.query(
      `SELECT DISTINCT ${rule.tenantColumn} AS instituteCode
         FROM ${rule.table}
        WHERE ${predicate}`,
      values
    );
    if (rows.length === 1) return { status: "mapped", instituteCode: rows[0].instituteCode };
    return { status: rows.length ? "ambiguous" : "unassigned" };
  }

  const predicate = values.map((value) => (
    value.includes("%") ? "ed_file_name LIKE ?" : "ed_file_name = ?"
  )).join(" OR ");
  const [rows] = await connection.query(
    `SELECT DISTINCT ed_file_institute_code AS instituteCode
       FROM eduall_files
      WHERE ed_file_deleted = 0
        AND (${predicate})`,
    values
  );
  if (rows.length === 1) return { status: "mapped", instituteCode: rows[0].instituteCode };
  return { status: rows.length ? "ambiguous" : "unassigned" };
}

async function main() {
  console.log(`Auditoria de assets: ${process.env.DB_HOST}/${dbName} (${apply ? "apply" : "dry-run"})`);
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: dbName,
  });

  const files = [
    ...listFiles(path.join(root, "images")).map((absolute) => ({ rootName: "images", absolute })),
    ...listFiles(path.join(root, "assets")).map((absolute) => ({ rootName: "assets", absolute })),
    ...listFiles(path.join(root, "videos")).map((absolute) => ({ rootName: "videos", absolute })),
  ];
  const results = [];

  try {
    for (const file of files) {
      const relativePath = path.relative(path.join(root, file.rootName), file.absolute);
      const match = await findReferencedTenant(connection, file.rootName, relativePath);
      const item = {
        source: `${file.rootName}/${relativePath.split(path.sep).join("/")}`,
        ...match,
      };
      if (match.status === "mapped" && apply) {
        const hash = tenantHash(match.instituteCode);
        const target = path.join(privateRoot, hash, file.rootName, relativePath);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        if (!fs.existsSync(target)) fs.copyFileSync(file.absolute, target);
        item.target = path.relative(root, target).split(path.sep).join("/");
        item.migrated = true;
      }
      results.push(item);
    }
  } finally {
    await connection.end();
  }

  const summary = results.reduce((accumulator, item) => {
    accumulator[item.status] = (accumulator[item.status] || 0) + 1;
    return accumulator;
  }, {});
  fs.writeFileSync(outputFile, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    mode: apply ? "apply" : "dry-run",
    database: dbName,
    total: results.length,
    summary,
    files: results,
  }, null, 2)}\n`);
  console.log(JSON.stringify(summary));
  console.log(`Relatório: ${path.relative(root, outputFile)}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
