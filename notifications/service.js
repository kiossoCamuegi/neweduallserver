"use strict";

const { DATABASE } = require("../config/Database");

function tenantCode(context) {
  return context?.instituteCode || context?.tenantId || null;
}

function userId(context) {
  return Number(context?.userId || context?.id || 0) || null;
}

async function listNotifications(context, query = {}) {
  const tenant = tenantCode(context);
  const user = userId(context);
  const limit = Math.max(1, Math.min(100, Number(query.limit) || 30));
  const offset = Math.max(0, Number(query.offset) || 0);
  const [rows] = await DATABASE.query(
    `SELECT id, type, title, body_text, data_json, post_id, comment_id,
            seen, read_at, created_at, updated_at
       FROM eduall_notifications
      WHERE institute_code = ? AND recipient_user_id = ? AND deleted = 0
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?`,
    [tenant, user, limit, offset]
  );
  return rows;
}

async function unreadCount(context) {
  const [rows] = await DATABASE.query(
    `SELECT COUNT(*) AS total
       FROM eduall_notifications
      WHERE institute_code = ? AND recipient_user_id = ? AND deleted = 0 AND seen = 0`,
    [tenantCode(context), userId(context)]
  );
  return Number(rows?.[0]?.total || 0);
}

async function markRead(context, ids) {
  const values = (Array.isArray(ids) ? ids : ids == null ? [] : [ids])
    .map(Number).filter(Number.isSafeInteger);
  if (!values.length) return 0;
  const placeholders = values.map(() => "?").join(",");
  const [result] = await DATABASE.query(
    `UPDATE eduall_notifications
        SET seen = 1, read_at = COALESCE(read_at, NOW())
      WHERE institute_code = ? AND recipient_user_id = ? AND deleted = 0
        AND id IN (${placeholders})`,
    [tenantCode(context), userId(context), ...values]
  );
  return result.affectedRows || 0;
}

async function markAllRead(context) {
  const [result] = await DATABASE.query(
    `UPDATE eduall_notifications
        SET seen = 1, read_at = COALESCE(read_at, NOW())
      WHERE institute_code = ? AND recipient_user_id = ? AND deleted = 0 AND seen = 0`,
    [tenantCode(context), userId(context)]
  );
  return result.affectedRows || 0;
}

async function deleteNotification(context, id) {
  const [result] = await DATABASE.query(
    `UPDATE eduall_notifications
        SET deleted = 1
      WHERE institute_code = ? AND recipient_user_id = ? AND id = ? AND deleted = 0`,
    [tenantCode(context), userId(context), Number(id)]
  );
  return result.affectedRows || 0;
}

async function mutePostWatcher(context, postId) {
  const [result] = await DATABASE.query(
    `INSERT INTO eduall_notification_post_watchers
       (institute_code, post_id, user_id, muted)
     VALUES (?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE muted = 1, updated_at = NOW()`,
    [tenantCode(context), Number(postId), userId(context)]
  );
  return Boolean(result.affectedRows);
}

async function watchPost(input = {}) {
  const { instituteCode, postId, userId } = input;
  if (!instituteCode || !postId || !userId) return false;
  const [result] = await DATABASE.query(
    `INSERT INTO eduall_notification_post_watchers
       (institute_code, post_id, user_id, muted)
     VALUES (?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE muted = 0, updated_at = NOW()`,
    [instituteCode, Number(postId), Number(userId)]
  );
  return Boolean(result.affectedRows);
}

async function handleDomainEvent(event) {
  return Boolean(event?.id && event?.instituteCode && event?.name);
}

module.exports = {
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
  deleteNotification,
  mutePostWatcher,
  watchPost,
  handleDomainEvent,
};
