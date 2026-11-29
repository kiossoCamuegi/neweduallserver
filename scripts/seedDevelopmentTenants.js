"use strict";

const path = require("node:path");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const platformBranding = require("../config/platformBranding");

const envFile = process.env.TENANT_ENV_FILE
  ? path.resolve(process.cwd(), process.env.TENANT_ENV_FILE)
  : path.join(__dirname, "..", ".env");
require("dotenv").config({ path: envFile, override: Boolean(process.env.TENANT_ENV_FILE) });

const TENANTS = [
  {
    slug: "escola-a",
    name: "Escola A",
    code: "DEV-ESCOLA-A",
    primary: "#0B6E4F",
    secondary: "#1B998B",
    accent: "#FFB703",
    surface: "#F3FBF7",
    text: "#102A1E",
    headingFont: "Montserrat",
    bodyFont: "Poppins",
  },
  {
    slug: "escola-b",
    name: "Escola B",
    code: "DEV-ESCOLA-B",
    primary: "#7B2CBF",
    secondary: "#C77DFF",
    accent: "#F72585",
    surface: "#FBF4FF",
    text: "#271033",
    headingFont: "Poppins",
    bodyFont: "Montserrat",
  },
];

if (process.env.NODE_ENV === "production" || process.env.SEED_DEV_TENANTS !== "1") {
  console.error("Seed bloqueado. Use NODE_ENV!=production e SEED_DEV_TENANTS=1.");
  process.exit(1);
}

const dbOptions = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME,
};

const password = process.env.TENANT_SEED_PASSWORD || "EduallDemo123!";
const demoUsername = String(process.env.TENANT_DEMO_USERNAME || "").trim();
const demoPassword = process.env.TENANT_DEMO_PASSWORD || password;
const baseDomain = process.env.TENANT_BASE_DOMAIN || "edu.io";

async function upsertInstitute(connection, tenant) {
  const [existing] = await connection.query(
    "SELECT ed_institute_id, ed_institute_code FROM eduall_institutes WHERE ed_tenant_slug = ? LIMIT 1",
    [tenant.slug]
  );
  if (existing[0]) {
    return { id: existing[0].ed_institute_id, code: existing[0].ed_institute_code };
  }

  const [result] = await connection.query(
    `INSERT INTO eduall_institutes
      (ed_institute_name, ed_institute_pedagogical_director, ed_institute_phone1,
       ed_institute_phone2, ed_institute_iva_value, ed_institute_description,
       ed_institute_status, ed_institute_code, ed_institute_type,
       ed_institute_deleted, ed_institute_type1, ed_tenant_slug,
       ed_tenant_status, ed_branding_version)
     VALUES (?, 0, 0, 0, 14, ?, 1, ?, 0, 0, 0, ?, 'active', 1)`,
    [tenant.name, `Tenant de desenvolvimento ${tenant.slug}`, tenant.code, tenant.slug]
  );
  return { id: result.insertId, code: tenant.code };
}

async function upsertLicense(connection, tenant, institute) {
  const [existing] = await connection.query(
    "SELECT ed_institute_licence_id FROM eduall_institutes_licences WHERE ed_institute_licence_instituteCode = ? LIMIT 1",
    [institute.code]
  );
  if (existing[0]) return;
  await connection.query(
    `INSERT INTO eduall_institutes_licences
      (ed_institute_licence_instituteCode, ed_institute_licence_type,
       ed_institute_licence_price, ed_licence_service_payment_iva,
       ed_institute_licence_coin, ed_institute_licence_startDate,
       ed_institute_licence_endDate, ed_institute_licence_code,
       ed_institute_licence_operator)
     VALUES (?, 1, 0, 14, 0, DATE_SUB(NOW(), INTERVAL 1 DAY),
             DATE_ADD(NOW(), INTERVAL 10 YEAR), ?, 0)`,
    [institute.code, `DEV-${tenant.slug.toUpperCase()}`]
  );
}

async function upsertBranding(connection, tenant, institute) {
  await connection.query(
    `INSERT INTO eduall_institute_branding
      (institute_code, display_name, logo_url, compact_logo_url,
       horizontal_logo_url, favicon_url, primary_color, secondary_color,
       accent_color, surface_color, text_color, heading_font, body_font,
       font_urls_json, custom_css_variables_json, version)
     VALUES (?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, JSON_ARRAY(), JSON_OBJECT(), 1)
     ON DUPLICATE KEY UPDATE
       display_name = VALUES(display_name),
       favicon_url = VALUES(favicon_url),
       primary_color = VALUES(primary_color),
       secondary_color = VALUES(secondary_color),
       accent_color = VALUES(accent_color),
       surface_color = VALUES(surface_color),
       text_color = VALUES(text_color),
       heading_font = VALUES(heading_font),
       body_font = VALUES(body_font),
       version = version + 1`,
    [
      institute.code,
      tenant.name,
      platformBranding.faviconUrl,
      tenant.primary,
      tenant.secondary,
      tenant.accent,
      tenant.surface,
      tenant.text,
      tenant.headingFont,
      tenant.bodyFont,
    ]
  );
}

async function upsertDomains(connection, tenant, institute) {
  for (const host of [`${tenant.slug}.localhost`, `${tenant.slug}.${baseDomain}`]) {
    await connection.query(
      `INSERT INTO eduall_institute_domains
        (institute_code, host, is_primary, status, verified_at)
       VALUES (?, ?, ?, 'active', NOW())
       ON DUPLICATE KEY UPDATE institute_code = VALUES(institute_code), status = 'active'`,
      [institute.code, host, host.endsWith(".localhost") ? 0 : 1]
    );
  }
}

async function upsertUserAccount(connection, email, name, code) {
  const hash = await bcrypt.hash(demoPassword, 12);
  const [existing] = await connection.query(
    "SELECT ed_user_account_id FROM eduall_user_accounts WHERE ed_user_account_email = ? LIMIT 1",
    [email]
  );
  if (existing[0]) {
    await connection.query(
      `UPDATE eduall_user_accounts
          SET ed_user_account_password = ?,
              ed_user_account_status = 1,
              ed_user_account_deleted = 0
        WHERE ed_user_account_id = ?`,
      [hash, existing[0].ed_user_account_id]
    );
    return existing[0].ed_user_account_id;
  }

  const [result] = await connection.query(
    `INSERT INTO eduall_user_accounts
      (ed_user_account_code, ed_user_account_name, ed_user_account_email,
       ed_user_account_password, ed_user_account_status, ed_user_account_country)
     VALUES (?, ?, ?, ?, 1, 'ao')`,
    [code, name, email, hash]
  );
  return result.insertId;
}

async function upsertEmployee(connection, tenant, role, email) {
  const code = `${tenant.slug}-${role}`;
  const [existing] = await connection.query(
    "SELECT ed_employee_id FROM eduall_employees WHERE ed_employee_code = ? AND ed_employee_institute_code = ? LIMIT 1",
    [code, tenant.code]
  );
  if (existing[0]) return existing[0].ed_employee_id;

  const [result] = await connection.query(
    `INSERT INTO eduall_employees
      (ed_employee_code, ed_employee_name, ed_employee_email, ed_employee_rfid_code,
       ed_employee_status, ed_employee_institute_code, ed_employee_charge)
     VALUES (?, ?, ?, ?, 1, ?, ?)`,
    [code, `${tenant.name} ${role}`, email, code, tenant.code, role]
  );
  return result.insertId;
}

async function upsertMembership(connection, institute, employeeId, userId) {
  const [existing] = await connection.query(
    `SELECT ed_user_institute_id
       FROM eduall_user_institutes
      WHERE ed_user_institute_code = ?
        AND ed_user_institute_userCode = ?
        AND ed_user_institute_employeeCode = ?
      LIMIT 1`,
    [institute.code, userId, employeeId]
  );
  if (existing[0]) {
    if (Number(existing[0].ed_user_institute_employeeCode) !== Number(employeeId)) {
      await connection.query(
        "UPDATE eduall_user_institutes SET ed_user_institute_employeeCode = ? WHERE ed_user_institute_id = ?",
        [employeeId, existing[0].ed_user_institute_id]
      );
    }
    return;
  }
  await connection.query(
    `INSERT INTO eduall_user_institutes
      (ed_user_institute_code, ed_user_institute_employeeCode,
       ed_user_institute_userCode, ed_user_institute_deleted)
     VALUES (?, ?, ?, 0)`,
    [institute.code, employeeId, userId]
  );
}

async function upsertAdmin(connection, tenant, institute) {
  const email = `admin@${tenant.slug}.test`;
  const userId = await upsertUserAccount(connection, email, `${tenant.name} Admin`, `${tenant.code}-ADMIN`);
  const employeeId = await upsertEmployee(connection, { ...tenant, ...institute }, "admin", email);
  await upsertMembership(connection, institute, employeeId, userId);

  const username = `${tenant.slug}-admin`;
  const [existing] = await connection.query(
    `SELECT ed_system_account_id
       FROM eduall_system_accounts
      WHERE ed_system_account_name = ?
        AND ed_system_account_institute_code = ?
      LIMIT 1`,
    [username, institute.code]
  );
  let accountId = existing[0]?.ed_system_account_id;
  if (!accountId) {
    const [account] = await connection.query(
      `INSERT INTO eduall_system_accounts
        (ed_system_account_name, ed_system_account_employee,
         ed_system_account_userid, ed_system_account_status,
         ed_system_account_institute_code)
       VALUES (?, ?, ?, 0, ?)`,
      [username, employeeId, userId, institute.code]
    );
    accountId = account.insertId;
  }

  const [access] = await connection.query(
    "SELECT ed_user_access_id FROM eduall_user_access WHERE ed_user_access_usercode = ? LIMIT 1",
    [accountId]
  );
  if (!access[0]) {
    await connection.query(
      `INSERT INTO eduall_user_access
        (ed_user_access_usercode, ed_user_access_pedagogicalarea,
         ed_user_access_myinstitute, ed_user_access_portal,
         ed_user_access_secretary, ed_user_access_configuration,
         ed_user_access_finances, ed_user_access_administration,
         ed_user_access_library, ed_user_access_transportation,
         ed_user_access_system, ed_user_access_institute_code)
       VALUES (?, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ?)`,
      [accountId, institute.code]
    );
  }

  const [hrAccounts] = await connection.query(
    `SELECT ed_system_account_id
       FROM eduall_system_accounts
      WHERE ed_system_account_employee = ?
        AND ed_system_account_institute_code = ?
        AND ed_system_account_app_type = 'hr'
        AND ed_system_account_deleted = 0
      LIMIT 1`,
    [employeeId, institute.code]
  );
  if (!hrAccounts[0]) {
    await connection.query(
      `INSERT INTO eduall_system_accounts
        (ed_system_account_name, ed_system_account_employee,
         ed_system_account_userid, ed_system_account_status,
         ed_system_account_institute_code, ed_system_account_app_type)
       VALUES (?, ?, ?, 0, ?, 'hr')`,
      [`${tenant.slug}-hr`, employeeId, userId, institute.code]
    );
  }
}

async function upsertDemoLogin(connection, tenant, institute) {
  if (!demoUsername) return;
  if (!/^[a-zA-Z0-9._-]{3,100}$/.test(demoUsername)) {
    throw new Error("TENANT_DEMO_USERNAME contém caracteres inválidos.");
  }

  const demoHash = await bcrypt.hash(demoPassword, 12);
  const demoEmail = `${demoUsername}@demo.local`;
  const [accounts] = await connection.query(
    `SELECT ed_user_account_id
       FROM eduall_user_accounts
      WHERE ed_user_account_email = ?
      LIMIT 1`,
    [demoEmail]
  );
  let userId = accounts[0]?.ed_user_account_id;
  if (userId) {
    await connection.query(
      `UPDATE eduall_user_accounts
          SET ed_user_account_password = ?,
              ed_user_account_status = 1,
              ed_user_account_deleted = 0
        WHERE ed_user_account_id = ?`,
      [demoHash, userId]
    );
  } else {
    const [account] = await connection.query(
      `INSERT INTO eduall_user_accounts
        (ed_user_account_code, ed_user_account_name, ed_user_account_email,
         ed_user_account_password, ed_user_account_status,
         ed_user_account_country, ed_user_account_deleted)
       VALUES (?, ?, ?, ?, 1, 'ao', 0)`,
      [`DEMO-${demoUsername}`, `Demo ${demoUsername}`, demoEmail, demoHash]
    );
    userId = account.insertId;
  }

  const employeeId = await upsertEmployee(
    connection,
    { ...tenant, ...institute },
    "demo-admin",
    demoEmail
  );
  await upsertMembership(connection, institute, employeeId, userId);

  const [systemAccounts] = await connection.query(
    `SELECT ed_system_account_id
       FROM eduall_system_accounts
      WHERE ed_system_account_name = ?
        AND ed_system_account_institute_code = ?
      LIMIT 1`,
    [demoUsername, institute.code]
  );
  let accountId = systemAccounts[0]?.ed_system_account_id;
  if (!accountId) {
    const [account] = await connection.query(
      `INSERT INTO eduall_system_accounts
        (ed_system_account_name, ed_system_account_employee,
         ed_system_account_userid, ed_system_account_status,
         ed_system_account_institute_code)
       VALUES (?, ?, ?, 0, ?)`,
      [demoUsername, employeeId, userId, institute.code]
    );
    accountId = account.insertId;
  } else {
    await connection.query(
      `UPDATE eduall_system_accounts
          SET ed_system_account_userid = ?,
              ed_system_account_employee = ?,
              ed_system_account_deleted = 0
        WHERE ed_system_account_id = ?`,
      [userId, employeeId, accountId]
    );
  }

  const [access] = await connection.query(
    "SELECT ed_user_access_id FROM eduall_user_access WHERE ed_user_access_usercode = ? LIMIT 1",
    [accountId]
  );
  if (!access[0]) {
    await connection.query(
      `INSERT INTO eduall_user_access
        (ed_user_access_usercode, ed_user_access_pedagogicalarea,
         ed_user_access_myinstitute, ed_user_access_portal,
         ed_user_access_secretary, ed_user_access_configuration,
         ed_user_access_finances, ed_user_access_administration,
         ed_user_access_library, ed_user_access_transportation,
         ed_user_access_system, ed_user_access_institute_code)
       VALUES (?, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ?)`,
      [accountId, institute.code]
    );
  }

  const [hrAccounts] = await connection.query(
    `SELECT ed_system_account_id
       FROM eduall_system_accounts
      WHERE ed_system_account_name = ?
        AND ed_system_account_institute_code = ?
        AND ed_system_account_app_type = 'hr'
        AND ed_system_account_deleted = 0
      LIMIT 1`,
    [`${demoUsername}-hr`, institute.code]
  );
  if (!hrAccounts[0]) {
    await connection.query(
      `INSERT INTO eduall_system_accounts
        (ed_system_account_name, ed_system_account_employee,
         ed_system_account_userid, ed_system_account_status,
         ed_system_account_institute_code, ed_system_account_app_type)
       VALUES (?, ?, ?, 0, ?, 'hr')`,
      [`${demoUsername}-hr`, employeeId, userId, institute.code]
    );
  } else {
    await connection.query(
      `UPDATE eduall_system_accounts
          SET ed_system_account_employee = ?,
              ed_system_account_userid = ?,
              ed_system_account_deleted = 0
        WHERE ed_system_account_id = ?`,
      [employeeId, userId, hrAccounts[0].ed_system_account_id]
    );
  }
}

async function upsertPortalUser(connection, tenant, institute, role) {
  const email = `${role}@${tenant.slug}.test`;
  const userId = await upsertUserAccount(
    connection,
    email,
    `${tenant.name} ${role}`,
    `${tenant.code}-${role.toUpperCase()}`
  );
  const employeeId = role === "teacher"
    ? await upsertEmployee(connection, { ...tenant, ...institute }, role, email)
    : 0;
  await upsertMembership(connection, institute, employeeId, userId);
}

async function main() {
  const connection = await mysql.createConnection(dbOptions);
  try {
    await connection.beginTransaction();
    for (const tenant of TENANTS) {
      const institute = await upsertInstitute(connection, tenant);
      const normalized = { ...tenant, code: institute.code };
      await upsertLicense(connection, normalized, institute);
      await upsertBranding(connection, normalized, institute);
      await upsertDomains(connection, normalized, institute);
      await upsertAdmin(connection, normalized, institute);
      await upsertDemoLogin(connection, normalized, institute);
      await upsertPortalUser(connection, normalized, institute, "teacher");
      await upsertPortalUser(connection, normalized, institute, "student");
    }
    await connection.commit();
    console.log("Tenants de desenvolvimento criados/atualizados: escola-a, escola-b.");
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`Seed falhou: ${error.message}`);
  process.exitCode = 1;
});
