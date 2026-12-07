"use strict";

const ExecuteQuery = require("../Functions/ExecuteQuery");
const { authenticatedUserId, tenantCode } = require("../auth/ownership");

function context(req, res) {
  const userId = authenticatedUserId(req);
  const instituteCode = tenantCode(req);
  if (!userId || !instituteCode) {
    res.status(403).json({ success: false, code: "SESSION_SCOPE_REQUIRED" });
    return null;
  }
  return { userId, instituteCode };
}

const RegisterPublication = async (req, res) => {
  try {
    const scope = context(req, res);
    if (!scope) return;
    await ExecuteQuery(
      res,
      `INSERT INTO eduall_posts
        (ed_post_for, ed_post_user, ed_post_code, ed_post_description, ed_post_total_files)
       VALUES (?, ?, ?, ?, ?)`,
      [
        req.body.post_for,
        scope.userId,
        req.body.post_code,
        req.body.post_text,
        req.body.post_total_files,
      ],
      false,
      { db: "eduall_posts", type: "insert", data: req }
    );
    return res.status(201).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, msg: "Falha ao publicar." });
  }
};

async function listScopedFeed(req, res, ownOnly) {
  const scope = context(req, res);
  if (!scope) return;
  const rows = await ExecuteQuery(
    res,
    `SELECT
       p.ed_post_id, p.ed_post_code, p.ed_post_description,
       p.ed_post_registerdate, p.ed_post_user,
       u.ed_user_account_name, u.ed_user_account_picture
     FROM eduall_posts p
     INNER JOIN eduall_user_accounts u
       ON u.ed_user_account_id = p.ed_post_user
      AND u.ed_user_account_deleted = 0
     WHERE p.ed_post_deleted = 0
       AND EXISTS (
         SELECT 1
         FROM eduall_system_accounts sa
         WHERE sa.ed_system_account_userid = p.ed_post_user
           AND sa.ed_system_account_institute_code = ?
           AND sa.ed_system_account_deleted = 0
         UNION
         SELECT 1
         FROM eduall_users_student_accounts usa
         WHERE usa.ed_user_std_account_userCode = p.ed_post_user
           AND usa.ed_user_std_account_instituteCode = ?
           AND usa.ed_user_std_account_deleted = 0
       )
       AND (
         p.ed_post_user = ?
         ${ownOnly ? "" : `OR EXISTS (
           SELECT 1 FROM eduall_user_contacts c
           WHERE c.ed_user_contact_userCode = ?
             AND c.ed_user_contact_contactCode = p.ed_post_user
         )`}
       )
     ORDER BY p.ed_post_registerdate DESC`,
    ownOnly
      ? [scope.instituteCode, scope.instituteCode, scope.userId]
      : [scope.instituteCode, scope.instituteCode, scope.userId, scope.userId],
    true,
    { db: "eduall_posts", type: "select", data: req }
  );
  return res.status(200).json((rows || []).map((row) => ({
    post_information: {
      post_id: row.ed_post_id,
      post_code: row.ed_post_code,
      post_description: row.ed_post_description,
      post_date: row.ed_post_registerdate,
      post_user: {
        post_user_code: row.ed_post_user,
        post_user_name: row.ed_user_account_name,
        post_user_picture: row.ed_user_account_picture,
      },
    },
  })));
}

const GetPostsForCurrentUser = async (req, res) => {
  try {
    return await listScopedFeed(req, res, false);
  } catch (error) {
    return res.status(500).json({ success: false, msg: "Falha ao carregar feed." });
  }
};

const GetUserPostsByContacts = GetPostsForCurrentUser;

const GetCurrentUserPosts = async (req, res) => {
  try {
    return await listScopedFeed(req, res, true);
  } catch (error) {
    return res.status(500).json({ success: false, msg: "Falha ao carregar publicações." });
  }
};

module.exports = {
  GetPostsForCurrentUser,
  RegisterPublication,
  GetUserPostsByContacts,
  GetCurrentUserPosts,
};
