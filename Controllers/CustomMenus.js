"use strict";

const { DATABASE } = require("../config/Database");
const { RegisterAuditAction } = require("./Auditory");
const { effectiveMenus, listMenus, saveMenu } = require("../services/customMenus");
const { loadAccess } = require("../services/accessControl");
const { getAccessMenuCatalog, getGranularPermissions, MODULE_ACCESS_COLUMNS } = require("../auth/accessPermissions");

function context(req) {
  return {
    tenant: String(req.session?.user?.eduall_user_session_curentinstitute
      || req.tenantContext?.instituteCode || req.tenant?.instituteCode || "").trim(),
    actor: Number(req.user?.cr_usercode || req.session?.user?.eduall_user_session_ID) || null,
  };
}

function handle(res, error) {
  return res.status(error.status || 400).json({
    success: false,
    msg: error.message || "Unable to save custom menu",
  });
}

async function ListCustomMenus(req, res) {
  try {
    const { tenant } = context(req);
    return res.json({ success: true, data: await listMenus(tenant) });
  } catch (error) { return handle(res, error); }
}

async function SaveCustomMenu(req, res) {
  try {
    const { tenant, actor } = context(req);
    const menu = await saveMenu({
      tenant, actor, id: req.params.id,
      createVersion: req.body?.createVersion === true,
      input: req.body || {},
    });
    await RegisterAuditAction({
      session: req.session, action: req.params.id ? 2 : 1,
      form: "Construtor de menus",
      description: `${req.params.id ? "Atualizou" : "Criou"} o menu ${menu.uuid} v${menu.version}`,
    }).catch(() => {});
    return res.status(req.params.id ? 200 : 201).json({ success: true, data: menu });
  } catch (error) { return handle(res, error); }
}

async function CloneCustomMenu(req, res) {
  try {
    const { tenant, actor } = context(req);
    const [rows] = await DATABASE.query(
      "SELECT * FROM eduall_custom_menus WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ?",
      [req.params.id, tenant]
    );
    if (!rows[0]) return res.status(404).json({ success: false, msg: "Menu not found" });
    const source = rows[0];
    const data = await saveMenu({
      tenant, actor,
      input: {
        names: { ...JSON.parse(source.ed_custom_menu_names_json), pt: `${JSON.parse(source.ed_custom_menu_names_json).pt || "Menu"} (cópia)` },
        icon: source.ed_custom_menu_icon,
        scopeType: source.ed_custom_menu_scope_type,
        scopeValue: source.ed_custom_menu_scope_value,
        sections: JSON.parse(source.ed_custom_menu_sections_json),
        active: false,
        assignments: [],
      },
    });
    await RegisterAuditAction({
      session: req.session, action: 1, form: "Construtor de menus",
      description: `Clonou o menu ${source.ed_custom_menu_uuid}`,
    }).catch(() => {});
    return res.status(201).json({ success: true, data });
  } catch (error) { return handle(res, error); }
}

async function ToggleCustomMenu(req, res) {
  try {
    const { tenant, actor } = context(req);
    const [rows] = await DATABASE.query(
      "SELECT * FROM eduall_custom_menus WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ?",
      [req.params.id, tenant]
    );
    if (!rows[0]) return res.status(404).json({ success: false, msg: "Menu not found" });
    const active = req.body?.active === true ? 1 : 0;
    await DATABASE.query(
      `UPDATE eduall_custom_menus SET ed_custom_menu_active = ?,
       ed_custom_menu_updated_by = ?, ed_custom_menu_updated_at = CURRENT_TIMESTAMP
       WHERE ed_custom_menu_id = ? AND ed_custom_menu_institute_code = ?`,
      [active, actor, req.params.id, tenant]
    );
    await RegisterAuditAction({
      session: req.session, action: 2, form: "Construtor de menus",
      description: `${active ? "Ativou" : "Desativou"} o menu ${rows[0].ed_custom_menu_uuid} v${rows[0].ed_custom_menu_version}`,
    }).catch(() => {});
    return res.json({ success: true, active: Boolean(active) });
  } catch (error) { return handle(res, error); }
}

async function EffectiveCustomMenus(req, res) {
  try {
    const { tenant, actor } = context(req);
    const access = await loadAccess(actor, tenant);
    const catalog = getAccessMenuCatalog();
    const granular = getGranularPermissions(access?.access);
    const allowedPaths = new Set((catalog.menus || [])
      .filter((menu) => {
        const module = granular?.modules?.[menu.module === "admin" ? "settings" : menu.module];
        if (granular) return Boolean(module?.enabled && module?.menus?.[menu.id]?.view);
        const moduleId = menu.module === "admin" ? "settings" : menu.module;
        const column = MODULE_ACCESS_COLUMNS[moduleId];
        return menu.module === "normal" || Boolean(column && Number(access?.access?.[column]) === 1);
      })
      .map((menu) => menu.id));
    const menus = await effectiveMenus({
      tenant, userId: actor,
      role: req.query.role || req.session?.user?.role || "",
      groups: req.query.groups || "",
      previewMenu: req.query.preview === "1" ? req.query.id : null,
      allowedPaths,
    });
    return res.json({ success: true, data: menus });
  } catch (error) { return handle(res, error); }
}

module.exports = {
  CloneCustomMenu,
  EffectiveCustomMenus,
  ListCustomMenus,
  SaveCustomMenu,
  ToggleCustomMenu,
};
