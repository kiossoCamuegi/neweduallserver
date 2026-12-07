"use strict";

const { randomUUID } = require("crypto");
const { getAccessMenuCatalog } = require("../auth/accessPermissions");

function getDatabase() {
  const { DATABASE } = require("../config/Database");
  if (!DATABASE) throw new Error("Database is not ready");
  return DATABASE;
}

function clearAccessCache(...args) {
  return require("./accessControl").clearAccessCache(...args);
}

const TYPES = new Set(["tenant", "role", "group", "user"]);
const catalog = getAccessMenuCatalog();
const catalogPaths = new Set((catalog.menus || []).map((item) => item.path || item.id));

function json(value, fallback) {
  if (value && typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function names(input) {
  const value = json(input, {});
  return Object.fromEntries(Object.entries(value || {}).filter(([locale, label]) =>
    /^[a-z]{2}(?:-[A-Z]{2})?$/.test(locale) && typeof label === "string" && label.trim()
  ).map(([locale, label]) => [locale, label.trim().slice(0, 120)]));
}

function sections(input) {
  const value = Array.isArray(input) ? input : json(input, []);
  if (!Array.isArray(value)) throw new Error("sections must be an array");
  const seen = new Set();
  return value.map((section, sectionIndex) => {
    const items = (Array.isArray(section.items) ? section.items : []).map((item, index) => {
      const path = String(item.path || item.id || "").split(/[?#]/)[0];
      if (!catalogPaths.has(path) || seen.has(path)) return null;
      seen.add(path);
      return {
        id: String(item.id || path).slice(0, 160),
        path,
        label: String(item.label || "").trim().slice(0, 120),
        icon: String(item.icon || "").trim().slice(0, 80),
        order: index,
      };
    }).filter(Boolean);
    return {
      id: String(section.id || `section-${sectionIndex + 1}`).slice(0, 100),
      names: names(section.names || section.name),
      icon: String(section.icon || "").trim().slice(0, 80),
      order: sectionIndex,
      items,
    };
  });
}

function normalize(input) {
  if (!Object.keys(names(input.names)).length) {
    throw new Error("At least one translated name is required");
  }
  const scopeType = TYPES.has(input.scopeType) ? input.scopeType : "tenant";
  return {
    names: names(input.names),
    icon: String(input.icon || "").trim().slice(0, 80),
    scopeType,
    scopeValue: String(input.scopeValue || "").trim().slice(0, 128),
    sections: sections(input.sections),
    active: input.active === false ? 0 : 1,
    assignments: Array.isArray(input.assignments) ? input.assignments
      .filter((item) => TYPES.has(item.type) && String(item.value || "").trim())
      .map((item) => ({ type: item.type, value: String(item.value).trim().slice(0, 128) })) : [],
  };
}

function rowToDto(row) {
  return {
    id: Number(row.ed_custom_menu_id),
    uuid: row.ed_custom_menu_uuid,
    names: json(row.ed_custom_menu_names_json, {}),
    icon: row.ed_custom_menu_icon || "",
    scopeType: row.ed_custom_menu_scope_type,
    scopeValue: row.ed_custom_menu_scope_value || "",
    sections: json(row.ed_custom_menu_sections_json, []),
    version: Number(row.ed_custom_menu_version),
    active: Number(row.ed_custom_menu_active) === 1,
    createdAt: row.ed_custom_menu_created_at,
    updatedAt: row.ed_custom_menu_updated_at,
  };
}

async function listMenus(instituteCode) {
  const DATABASE = getDatabase();
  const [rows] = await DATABASE.query(
    `SELECT * FROM eduall_custom_menus WHERE ed_custom_menu_institute_code = ?
     ORDER BY ed_custom_menu_updated_at DESC, ed_custom_menu_id DESC`,
    [instituteCode]
  );
  const [assignments] = await DATABASE.query(
    `SELECT ed_custom_menu_assignment_menu_id AS menuId,
            ed_custom_menu_assignment_type AS type,
            ed_custom_menu_assignment_value AS value
       FROM eduall_custom_menu_assignments
      WHERE ed_custom_menu_assignment_institute_code = ?
        AND ed_custom_menu_assignment_active = 1`,
    [instituteCode]
  );
  return rows.map((row) => ({
    ...rowToDto(row),
    assignments: assignments.filter((item) => Number(item.menuId) === Number(row.ed_custom_menu_id))
      .map(({ type, value }) => ({ type, value })),
  }));
}

async function saveAssignments(connection, menuId, tenant, assignments, actor) {
  await connection.query(
    "DELETE FROM eduall_custom_menu_assignments WHERE ed_custom_menu_assignment_menu_id = ? AND ed_custom_menu_assignment_institute_code = ?",
    [menuId, tenant]
  );
  for (const assignment of assignments) {
    await connection.query(
      `INSERT INTO eduall_custom_menu_assignments
       (ed_custom_menu_assignment_menu_id, ed_custom_menu_assignment_institute_code,
        ed_custom_menu_assignment_type, ed_custom_menu_assignment_value,
        ed_custom_menu_assignment_created_by)
       VALUES (?, ?, ?, ?, ?)`,
      [menuId, tenant, assignment.type, assignment.value, actor || null]
    );
  }
}

async function saveMenu({ tenant, actor, id, uuid, createVersion = false, input }) {
  const DATABASE = getDatabase();
  const value = normalize(input);
  const connection = await DATABASE.getConnection();
  try {
    await connection.beginTransaction();
    let existing = null;
    if (id) {
      const [rows] = await connection.query(
        "SELECT * FROM eduall_custom_menus WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ? FOR UPDATE",
        [id, tenant]
      );
      existing = rows[0];
      if (!existing) throw Object.assign(new Error("Menu not found"), { status: 404 });
    }
    let menuId = existing?.ed_custom_menu_id;
    const version = existing && !createVersion ? Number(existing.ed_custom_menu_version) : Number(existing?.ed_custom_menu_version || 0) + 1;
    const menuUuid = existing?.ed_custom_menu_uuid || uuid || randomUUID();
    if (!existing || createVersion) {
      const [result] = await connection.query(
        `INSERT INTO eduall_custom_menus
         (ed_custom_menu_uuid, ed_custom_menu_institute_code, ed_custom_menu_names_json,
          ed_custom_menu_icon, ed_custom_menu_scope_type, ed_custom_menu_scope_value,
          ed_custom_menu_sections_json, ed_custom_menu_version, ed_custom_menu_active,
          ed_custom_menu_created_by, ed_custom_menu_updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [menuUuid, tenant, JSON.stringify(value.names), value.icon || null, value.scopeType,
          value.scopeValue || null, JSON.stringify(value.sections), version, value.active, actor || null, actor || null]
      );
      menuId = result.insertId;
    } else {
      await connection.query(
        `UPDATE eduall_custom_menus SET
          ed_custom_menu_names_json = ?, ed_custom_menu_icon = ?,
          ed_custom_menu_scope_type = ?, ed_custom_menu_scope_value = ?,
          ed_custom_menu_sections_json = ?, ed_custom_menu_active = ?,
          ed_custom_menu_updated_by = ?, ed_custom_menu_updated_at = CURRENT_TIMESTAMP
         WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ?`,
        [JSON.stringify(value.names), value.icon || null, value.scopeType,
          value.scopeValue || null, JSON.stringify(value.sections), value.active,
          actor || null, menuId, tenant]
      );
    }
    await saveAssignments(connection, menuId, tenant, value.assignments, actor);
    await connection.commit();
    const [rows] = await DATABASE.query(
      "SELECT * FROM eduall_custom_menus WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ?",
      [menuId, tenant]
    );
    clearAccessCache();
    return rowToDto(rows[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function effectiveMenus({ tenant, userId, role = "", groups = [], previewMenu, allowedPaths }) {
  const DATABASE = getDatabase();
  if (previewMenu) {
    const [previewRows] = await DATABASE.query(
      `SELECT * FROM eduall_custom_menus
        WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ? LIMIT 1`,
      [previewMenu, tenant]
    );
    return previewRows.map(rowToDto);
  }
  const [rows] = await DATABASE.query(
    `SELECT DISTINCT m.*
       FROM eduall_custom_menus m
      WHERE m.ed_custom_menu_institute_code = ?
        AND m.ed_custom_menu_active = 1
        AND NOT EXISTS (
          SELECT 1 FROM eduall_custom_menus newer
           WHERE newer.ed_custom_menu_institute_code = m.ed_custom_menu_institute_code
             AND newer.ed_custom_menu_uuid = m.ed_custom_menu_uuid
             AND newer.ed_custom_menu_active = 1
             AND newer.ed_custom_menu_version > m.ed_custom_menu_version
        )`,
    [tenant]
  );
  const [assignments] = await DATABASE.query(
    `SELECT ed_custom_menu_assignment_menu_id AS menuId,
            ed_custom_menu_assignment_type AS type,
            ed_custom_menu_assignment_value AS value
       FROM eduall_custom_menu_assignments
      WHERE ed_custom_menu_assignment_institute_code = ?
        AND ed_custom_menu_assignment_active = 1`,
    [tenant]
  );
  const byMenu = new Map();
  assignments.forEach((item) => {
    const values = byMenu.get(Number(item.menuId)) || [];
    values.push(item);
    byMenu.set(Number(item.menuId), values);
  });
  const groupValues = new Set((Array.isArray(groups) ? groups : String(groups).split(",")).map(String));
  const result = rows.filter((row) => {
    const menuAssignments = byMenu.get(Number(row.ed_custom_menu_id)) || [];
    const legacyScope = row.ed_custom_menu_scope_type === "tenant"
      || (row.ed_custom_menu_scope_type === "user" && String(row.ed_custom_menu_scope_value) === String(userId))
      || (row.ed_custom_menu_scope_type === "role" && String(row.ed_custom_menu_scope_value) === String(role))
      || (row.ed_custom_menu_scope_type === "group" && groupValues.has(String(row.ed_custom_menu_scope_value)));
    return legacyScope || menuAssignments.some((item) =>
      item.type === "tenant"
      || (item.type === "user" && item.value === String(userId))
      || (item.type === "role" && item.value === String(role))
      || (item.type === "group" && groupValues.has(item.value))
    );
  }).map(rowToDto);
  if (!allowedPaths) return result;
  return result.map((menu) => ({
    ...menu,
    sections: menu.sections.map((section) => ({
      ...section,
      items: section.items.filter((item) => allowedPaths.has(item.path)),
    })).filter((section) => section.items.length),
  })).filter((menu) => menu.sections.length);
}

async function assignMenusToUser({ tenant, userId, menuIds = [], actor }) {
  const DATABASE = getDatabase();
  const ids = [...new Set((Array.isArray(menuIds) ? menuIds : []).map(Number).filter(Boolean))];
  if (!ids.length) return 0;
  const placeholders = ids.map(() => "?").join(",");
  const [valid] = await DATABASE.query(
    `SELECT ed_custom_menu_id FROM eduall_custom_menus
      WHERE ed_custom_menu_institute_code = ? AND ed_custom_menu_id IN (${placeholders})`,
    [tenant, ...ids]
  );
  const connection = await DATABASE.getConnection();
  try {
    await connection.beginTransaction();
    for (const row of valid) {
      await connection.query(
        `INSERT INTO eduall_custom_menu_assignments
          (ed_custom_menu_assignment_menu_id, ed_custom_menu_assignment_institute_code,
           ed_custom_menu_assignment_type, ed_custom_menu_assignment_value,
           ed_custom_menu_assignment_created_by, ed_custom_menu_assignment_active)
         VALUES (?, ?, 'user', ?, ?, 1)
         ON DUPLICATE KEY UPDATE ed_custom_menu_assignment_active = 1`,
        [row.ed_custom_menu_id, tenant, String(userId), actor || null]
      );
    }
    await connection.commit();
    clearAccessCache(userId, tenant);
    return valid.length;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  assignMenusToUser,
  catalogPaths,
  effectiveMenus,
  listMenus,
  normalize,
  rowToDto,
  saveMenu,
};
