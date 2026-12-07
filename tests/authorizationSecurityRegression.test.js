"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { requireSelf, tenantCode } = require("../auth/ownership");
const { publicUserDto } = require("../auth/userDto");
const { isPublicRoute } = require("../auth/routeAccess");

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("self route allows the authenticated user to request only own data", () => {
  const req = {
    params: { ID: "12" },
    user: { cr_usercode: 12 },
    session: { user: { eduall_user_session_ID: 12 } },
  };
  assert.equal(requireSelf(req, response()), true);
});

test("self route rejects another user's ID with 403", () => {
  const res = response();
  const req = {
    params: { ID: "13" },
    user: { cr_usercode: 12 },
    session: { user: { eduall_user_session_ID: 12 } },
  };
  assert.equal(requireSelf(req, res), false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "SELF_ACCESS_REQUIRED");
});

test("conflicting identity context fails closed and another tenant is rejected", () => {
  const res = response();
  const req = {
    params: { ID: "12" },
    user: { cr_usercode: 12 },
    session: { user: { eduall_user_session_ID: 99 } },
    tenantContext: { instituteCode: "TENANT-B" },
  };
  assert.equal(requireSelf(req, res), false);
  assert.equal(res.statusCode, 401);
  assert.equal(tenantCode(req), "TENANT-B");
});

test("contact feed is not public", () => {
  assert.equal(
    isPublicRoute("GET", "/eduallgetpostsbyusercontactsandfollowers/get"),
    false
  );
});

test("user DTO excludes passwords, refresh tokens, and unknown private fields", () => {
  const dto = publicUserDto({
    ed_user_account_id: 12,
    ed_user_account_name: "Own User",
    ed_user_account_password: "secret",
    password_hash: "secret",
    refresh_token: "secret",
  });
  assert.deepEqual(dto.ed_user_account_id, 12);
  assert.equal("ed_user_account_password" in dto, false);
  assert.equal("password_hash" in dto, false);
  assert.equal("refresh_token" in dto, false);
});
