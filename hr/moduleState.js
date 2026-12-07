"use strict";

const { DATABASE } = require("../config/Database");

async function get(ctx, moduleName, key) {
  const [rows] = await DATABASE.query(
    `SELECT ed_hr_module_state_data AS value
       FROM eduall_hr_module_state
      WHERE ed_hr_module_state_institute_code = ?
        AND ed_hr_module_state_module = ?
        AND ed_hr_module_state_key = ? LIMIT 1`,
    [ctx.instituteCode, moduleName, key]
  );
  try { return rows[0] ? JSON.parse(rows[0].value) : null; } catch { return rows[0]?.value || null; }
}

async function save(ctx, moduleName, key, body) {
  const value = JSON.stringify(body?.data ?? body ?? {});
  await DATABASE.query(
    `INSERT INTO eduall_hr_module_state
      (ed_hr_module_state_institute_code, ed_hr_module_state_module,
       ed_hr_module_state_key, ed_hr_module_state_data, ed_hr_module_state_created_by,
       ed_hr_module_state_updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE ed_hr_module_state_data = VALUES(ed_hr_module_state_data),
       ed_hr_module_state_updated_by = VALUES(ed_hr_module_state_updated_by)`,
    [ctx.instituteCode, moduleName, key, value, ctx.userId, ctx.userId]
  );
  return body?.data ?? body ?? {};
}

module.exports = { get, save };
