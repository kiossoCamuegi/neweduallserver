"use strict";

function authenticatedUserId(req) {
  const tokenId = Number(req?.user?.cr_usercode);
  const sessionId = Number(req?.session?.user?.eduall_user_session_ID);
  if (tokenId && sessionId && tokenId !== sessionId) return null;
  return tokenId || sessionId || null;
}

function requestedUserId(req, param = "ID") {
  const value = Number(req?.params?.[param]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function tenantCode(req) {
  return String(
    req?.tenantContext?.instituteCode
      || req?.tenant?.instituteCode
      || req?.session?.user?.eduall_user_session_curentinstitute
      || ""
  );
}

function requireSelf(req, res, param = "ID") {
  const authenticatedId = authenticatedUserId(req);
  const targetId = requestedUserId(req, param);
  if (!authenticatedId || !targetId) {
    res.status(401).json({ success: false, code: "AUTHENTICATION_REQUIRED" });
    return false;
  }
  if (authenticatedId !== targetId) {
    res.status(403).json({ success: false, code: "SELF_ACCESS_REQUIRED" });
    return false;
  }
  return true;
}

module.exports = {
  authenticatedUserId,
  requestedUserId,
  requireSelf,
  tenantCode,
};
