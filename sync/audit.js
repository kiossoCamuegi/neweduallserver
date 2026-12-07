"use strict";

function auditSync(req, event, detail = {}) {
  console.info("[sync-audit]", {
    event,
    requestId: req.requestId || null,
    tenantId: req.user?.tenantId || req.user?.cr_institutecode || null,
    userId: Number(req.user?.cr_usercode) || null,
    deviceId: String(req.get?.("x-device-id") || "").slice(0, 128) || null,
    syncedFromDevice: true,
    ...detail,
  });
}

module.exports = { auditSync };
