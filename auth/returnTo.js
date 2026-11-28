"use strict";

const BLOCKED = ["/login", "/logout", "/register", "/signup", "/recover", "/forgot_password"];

function safeReturnTo(value) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(value || ""));
  } catch {
    return null;
  }
  if (
    !decoded.startsWith("/")
    || decoded.startsWith("//")
    || decoded.includes("\\")
    || decoded.length > 2048
    || /[\u0000-\u001f\u007f]|%2f|%5c/i.test(decoded)
  ) {
    return null;
  }
  const pathname = decoded.split(/[?#]/)[0];
  if (BLOCKED.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return null;
  }
  return decoded;
}

function preserveOAuthReturnTo(req, _res, next) {
  const value = safeReturnTo(req.query?.returnTo);
  if (value && req.session) {
    req.session.oauthReturnTo = value;
    return req.session.save((error) => next(error));
  }
  return next();
}

module.exports = {
  preserveOAuthReturnTo,
  safeReturnTo,
};
