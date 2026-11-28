"use strict";

const crypto = require("node:crypto");
const { DATABASE } = require("../config/Database");

function digest(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

async function auditSecurityEvent({
  req,
  eventType,
  outcome,
  instituteCode = null,
  userIdentifier = null,
  metadata = {},
}) {
  try {
    await DATABASE.query(
      `INSERT INTO eduall_security_events (
         ed_security_event_type, ed_security_event_outcome,
         ed_security_event_institute_code, ed_security_event_ip_hash,
         ed_security_event_user_hash, ed_security_event_metadata_json,
         ed_security_event_created_at
       ) VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [
        String(eventType || "unknown").slice(0, 80),
        String(outcome || "unknown").slice(0, 40),
        instituteCode ? String(instituteCode).slice(0, 100) : null,
        digest(req?.ip || req?.socket?.remoteAddress),
        userIdentifier ? digest(userIdentifier) : null,
        JSON.stringify(metadata || {}).slice(0, 4000),
      ]
    );
  } catch (error) {
    console.warn("[security-audit]", error.code || error.message);
  }
}

module.exports = { auditSecurityEvent, digest };
