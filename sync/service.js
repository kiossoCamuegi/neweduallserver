"use strict";

const { decodeCursor, nextCursor } = require("./cursor");
const { entities, getManifest } = require("./scopeManifest");

function parseLimit(raw, fallback = 250) {
  const limit = Number.parseInt(raw, 10);
  return Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 1000) : fallback;
}

function moduleAllows(access, entity) {
  if (!access) return false;
  const raw = access.ed_user_access_permissions_json;
  if (raw) {
    try {
      const permissions = typeof raw === "string" ? JSON.parse(raw) : raw;
      const module = permissions?.modules?.[entity.module];
      return Boolean(module?.enabled && (
        module.actions?.view || module.actions?.read
      ));
    } catch {
      return false;
    }
  }
  const legacyColumn = {
    settings: ["ed_user_access_configuration", "ed_user_access_administration"],
    pedagogy: ["ed_user_access_pedagogicalarea"],
    finance: ["ed_user_access_finances"],
    transport: ["ed_user_access_transportation"],
    library: ["ed_user_access_library"],
  }[entity.module] || [];
  return legacyColumn.some((column) => Number(access[column]) === 1);
}

function allowedEntities(permissionContext) {
  return entities.filter((entity) => (
    entity.module === "settings" || moduleAllows(permissionContext?.access, entity)
  ));
}

function asDeleted(entity, row) {
  return Number(row[entity.deleted] || 0) === 1;
}

async function pagedDownload({ repository, tenantId, permissionContext, cursor, limit, incremental }) {
  const permitted = allowedEntities(permissionContext);
  const state = decodeCursor(cursor, { v: 1, positions: {} });
  const names = permitted.map((entity) => entity.name);
  const rows = [];
  const positions = { ...(state.positions || {}) };

  let remaining = parseLimit(limit);
  for (const entity of permitted) {
    if (!remaining) break;
    const page = await repository.pageEntity({
      tenantId,
      entity: entity.name,
      after: positions[entity.name] || null,
      limit: remaining,
      incremental,
    });
    const consumed = page.slice(0, remaining);
    for (const row of consumed) {
      rows.push({
        entity: entity.name,
        id: row[entity.id],
        scope: entity.scope,
        deleted: asDeleted(entity, row),
        data: asDeleted(entity, row) ? undefined : row,
      });
    }
    if (consumed.length) {
      const last = consumed[consumed.length - 1];
      positions[entity.name] = incremental
        ? { timestamp: last[entity.timestamp], id: last[entity.id] }
        : { id: last[entity.id] };
    }
    remaining -= consumed.length;
    if (page.length > consumed.length) break;
  }

  const hasMore = remaining === 0 && rows.length > 0;
  return {
    rows,
    cursor: nextCursor({ entities: names, positions, complete: !hasMore }),
    hasMore,
    serverTime: new Date().toISOString(),
    scopeVersion: getManifest().version,
  };
}

module.exports = {
  allowedEntities,
  pagedDownload,
  parseLimit,
  moduleAllows,
};
