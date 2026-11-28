"use strict";

module.exports = async function checkDevEnvironment(pool) {
  if (!pool || process.env.NODE_ENV === "production") return;
  try {
    const [columns] = await pool.query(
      `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'eduall_institutes'
          AND COLUMN_NAME IN ('ed_tenant_slug', 'ed_tenant_status', 'ed_branding_version')`
    );
    const [tables] = await pool.query(
      `SELECT TABLE_NAME
         FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ('eduall_institute_domains', 'eduall_institute_branding', 'eduall_hr_chat_attachments')`
    );
    let tenantTotal = 0;
    try {
      const [tenants] = await pool.query(
        `SELECT COUNT(*) AS total
           FROM eduall_institutes
          WHERE ed_institute_deleted = 0
            AND ed_tenant_status = 'active'
            AND ed_tenant_slug IS NOT NULL`
      );
      tenantTotal = Number(tenants[0]?.total || 0);
    } catch {}

    if (columns.length < 3 || tables.length < 3) {
      console.warn(
        "[DEV][tenant] Estrutura multi-tenant incompleta. Execute: npm run tenant:migrate"
      );
    }
    if (tenantTotal < 1) {
      console.warn(
        "[DEV][tenant] Nenhuma escola ativa com slug. Execute: npm run tenant:seed"
      );
    }
  } catch (error) {
    console.warn("[DEV][tenant] Não foi possível validar migrações/seed:", error.message);
  }
};
