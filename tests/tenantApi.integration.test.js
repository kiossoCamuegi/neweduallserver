"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const mysql = require("mysql2/promise");
const sharp = require("../vendor/image-processing/node_modules/sharp");

require("dotenv").config({
  path: path.join(__dirname, "..", ".env.test"),
  override: true,
});

const port = Number(process.env.TEST_API_PORT || 7502);
const hostA = "escola-a.localhost:3000";
const hostB = "escola-b.localhost:3000";
const adminA = process.env.E2E_ADMIN_A || "escola-a-admin";
const adminB = process.env.E2E_ADMIN_B || "escola-b-admin";
const password = process.env.E2E_PASSWORD || process.env.TENANT_SEED_PASSWORD;

function request({ host, path: requestPath, method = "GET", body, cookie }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: "127.0.0.1",
      port,
      path: requestPath,
      method,
      headers: {
        Host: host,
        Accept: "application/json",
        ...(payload ? {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({
          status: res.statusCode,
          headers: res.headers,
          cookies: res.headers["set-cookie"] || [],
          text,
          json,
        });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookieHeader(response) {
  return response.cookies.map((value) => value.split(";")[0]).join("; ");
}

async function login(host, username) {
  const response = await request({
    host,
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: username,
      ed_user_account_password: password,
    },
  });
  assert.equal(response.status, 200, response.text);
  assert.ok(response.json.accessToken);
  assert.equal(Object.hasOwn(response.json, "refreshToken"), false);
  assert.equal(Object.hasOwn(response.json, "sessions"), false);
  return cookieHeader(response);
}

async function loginEmail(host, email) {
  const response = await request({
    host,
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: email,
      ed_user_account_password: password,
    },
  });
  assert.equal(response.status, 200, response.text);
  assert.ok(response.json.accessToken);
  return cookieHeader(response);
}

test("API real isola branding, sessão e IDs entre escolas", async () => {
  const root = await request({
    host: "localhost:3000",
    path: "/api/public/tenant-context",
  });
  assert.equal(root.status, 200);
  assert.equal(root.json.status, "root");
  assert.match(root.headers["cache-control"], /^public/);

  const unknown = await request({
    host: "escola-inexistente.localhost:3000",
    path: "/api/public/tenant-context",
  });
  assert.equal(unknown.status, 404);

  const publicBranding = await request({
    host: "localhost:3000",
    path: "/api/public/school-branding?code=DEV-ESCOLA-A",
  });
  assert.equal(publicBranding.status, 200);
  assert.equal(publicBranding.json.found, true);
  assert.match(publicBranding.json.branding.primaryColor, /^#[0-9a-f]{6}$/i);
  assert.equal(Object.hasOwn(publicBranding.json, "instituteCode"), false);

  const neutralBranding = await request({
    host: "escola-inexistente.localhost:3000",
    path: "/api/public/school-branding?code=CODIGO-QUE-NAO-EXISTE",
  });
  assert.equal(neutralBranding.status, 200);
  assert.equal(neutralBranding.json.found, false);
  assert.equal(neutralBranding.json.status, "neutral");

  const rateLimitCode = `RATE-BRANDING-${Date.now()}`;
  let brandingRateLimited = false;
  for (let attempt = 0; attempt < 61; attempt += 1) {
    const response = await request({
      host: "localhost:3000",
      path: `/api/public/school-branding?code=${rateLimitCode}`,
    });
    if (response.status === 429) {
      brandingRateLimited = true;
      break;
    }
  }
  assert.equal(brandingRateLimited, true);

  const loginRateUsername = `rate-login-${Date.now()}`;
  let loginRateLimited = false;
  for (let attempt = 0; attempt < 26; attempt += 1) {
    const response = await request({
      host: "localhost:3000",
      path: "/login",
      method: "POST",
      body: {
        ed_user_account_email: loginRateUsername,
        ed_user_account_password: password,
      },
    });
    if (response.status === 429) {
      loginRateLimited = true;
      break;
    }
  }
  assert.equal(loginRateLimited, true);

  const unknownUser = await request({
    host: "localhost:3000",
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: "utilizador-que-nao-existe",
      ed_user_account_password: password,
    },
  });
  const wrongPassword = await request({
    host: "localhost:3000",
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: adminA,
      ed_user_account_password: "credencial-incorreta",
    },
  });
  const crossSchoolUsername = await request({
    host: hostB,
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: adminA,
      ed_user_account_password: password,
    },
  });
  const crossSchoolEmail = await request({
    host: hostB,
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: "teacher@escola-a.test",
      ed_user_account_password: password,
    },
  });
  assert.equal(unknownUser.status, 401);
  assert.equal(wrongPassword.status, 401);
  assert.equal(crossSchoolUsername.status, 401);
  assert.equal(crossSchoolEmail.status, 401);
  assert.equal(unknownUser.json.errorCode, "INVALID_CREDENTIALS");
  assert.equal(wrongPassword.json.errorCode, "INVALID_CREDENTIALS");
  assert.equal(crossSchoolUsername.json.errorCode, "INVALID_CREDENTIALS");
  assert.equal(crossSchoolEmail.json.errorCode, "INVALID_CREDENTIALS");
  assert.equal(unknownUser.json.msg, wrongPassword.json.msg);
  assert.equal(crossSchoolUsername.json.msg, crossSchoolEmail.json.msg);
  const ignoredBodyTenant = await request({
    host: "localhost:3000",
    path: "/login",
    method: "POST",
    body: {
      instituteCode: "DEV-ESCOLA-B",
      ed_user_account_email: adminA,
      ed_user_account_password: password,
    },
  });
  assert.equal(ignoredBodyTenant.status, 200, ignoredBodyTenant.text);
  assert.ok(ignoredBodyTenant.json.accessToken);
  assert.ok(ignoredBodyTenant.json.tenantHandoffToken);
  assert.equal(ignoredBodyTenant.json.tenant.instituteCode, "DEV-ESCOLA-A");
  assert.equal(ignoredBodyTenant.json.tenant.slug, "escola-a");
  const rootCookie = cookieHeader(ignoredBodyTenant);

  const tenantHandoff = await request({
    host: hostA,
    path: "/api/auth/tenant-handoff",
    method: "POST",
    body: { token: ignoredBodyTenant.json.tenantHandoffToken },
  });
  assert.equal(tenantHandoff.status, 200, tenantHandoff.text);
  assert.ok(tenantHandoff.json.accessToken);
  const tenantHandoffCookie = cookieHeader(tenantHandoff);
  const tenantHandoffApi = await request({
    host: hostA,
    path: "/api/session/network-mode",
    cookie: tenantHandoffCookie,
  });
  assert.equal(tenantHandoffApi.status, 200, tenantHandoffApi.text);
  const replayedHandoff = await request({
    host: hostA,
    path: "/api/auth/tenant-handoff",
    method: "POST",
    body: { token: ignoredBodyTenant.json.tenantHandoffToken },
  });
  assert.equal(replayedHandoff.status, 401, replayedHandoff.text);
  assert.equal(replayedHandoff.json.errorCode, "TENANT_HANDOFF_EXPIRED");

  const contextA = await request({
    host: hostA,
    path: "/api/public/tenant-context",
  });
  const contextB = await request({
    host: hostB,
    path: "/api/public/tenant-context",
  });
  assert.equal(contextA.json.tenant.slug, "escola-a");
  assert.equal(contextB.json.tenant.slug, "escola-b");
  assert.equal(
    contextA.json.branding.primaryColor,
    publicBranding.json.branding.primaryColor
  );
  assert.notEqual(contextA.json.branding.primaryColor, contextB.json.branding.primaryColor);

  const cookieA = await login(hostA, adminA);
  const cookieB = await login(hostB, adminB);
  const unknownHostLogin = await request({
    host: "escola-inexistente.localhost:3000",
    path: "/login",
    method: "POST",
    body: {
      ed_user_account_email: adminA,
      ed_user_account_password: password,
    },
  });
  assert.equal(unknownHostLogin.status, 404, unknownHostLogin.text);
  assert.equal(unknownHostLogin.json.errorCode, "SCHOOL_NOT_FOUND");
  const rootAdminApi = await request({
    host: "localhost:3000",
    path: "/api/session/network-mode",
    cookie: rootCookie,
  });
  assert.equal(rootAdminApi.status, 403, rootAdminApi.text);
  assert.equal(rootAdminApi.json.code, "TENANT_REQUIRED");
  const sessionContext = await request({
    host: "localhost:3000",
    path: "/api/public/tenant-context",
    cookie: rootCookie,
  });
  assert.equal(sessionContext.status, 200);
  assert.equal(sessionContext.json.status, "root");
  assert.equal(sessionContext.json.tenant, null);
  assert.equal(sessionContext.json.sessionTenant, null);
  const rootTenantBranding = await request({
    host: "localhost:3000",
    path: "/api/tenant/branding",
    cookie: rootCookie,
  });
  assert.equal(rootTenantBranding.status, 403, rootTenantBranding.text);
  assert.equal(rootTenantBranding.json.code, "TENANT_REQUIRED");
  assert.match(sessionContext.headers["cache-control"], /private, no-store/);
  assert.match(sessionContext.headers.vary, /Cookie/);
  const teacherCookie = await loginEmail(
    "localhost:3000",
    "teacher@escola-a.test"
  );
  const studentCookie = await loginEmail(
    "localhost:3000",
    "student@escola-a.test"
  );

  const rootedToken = await request({
    host: "localhost:3000",
    path: "/token",
    cookie: cookieA,
  });
  assert.equal(rootedToken.status, 200, rootedToken.text);
  assert.equal(rootedToken.json.data, null);
  const tokenBodyCannotSwitch = await request({
    host: "localhost:3000",
    path: "/token?instituteCode=DEV-ESCOLA-B",
    cookie: cookieA,
  });
  assert.equal(tokenBodyCannotSwitch.status, 200, tokenBodyCannotSwitch.text);
  assert.equal(tokenBodyCannotSwitch.json.data, null);

  const brandingA = await request({
    host: hostA,
    path: "/api/tenant/branding",
    cookie: cookieA,
  });
  assert.equal(brandingA.status, 200);
  const resetBranding = await request({
    host: hostA,
    path: "/api/tenant/branding/reset",
    method: "POST",
    cookie: cookieA,
    body: {},
  });
  assert.equal(resetBranding.status, 200, resetBranding.text);
  const restoreBranding = await request({
    host: hostA,
    path: "/api/tenant/branding",
    method: "PUT",
    cookie: cookieA,
    body: brandingA.json.branding,
  });
  assert.equal(restoreBranding.status, 200, restoreBranding.text);

  const crossHost = await request({
    host: hostB,
    path: "/api/tenant/branding",
    cookie: cookieA,
  });
  assert.equal(crossHost.status, 403);

  const teacherFinance = await request({
    host: "localhost:3000",
    path: "/eduallfeepaymentsapi/get/",
    cookie: teacherCookie,
  });
  assert.equal(teacherFinance.status, 403);
  assert.doesNotMatch(teacherFinance.text, /ed_fee_payment_/);
  const studentFinance = await request({
    host: "localhost:3000",
    path: "/eduallfeepaymentsapi/get/",
    cookie: studentCookie,
  });
  assert.equal(studentFinance.status, 403);

  const adminFinance = await request({
    host: hostA,
    path: "/eduallfeepaymentsapi/get/",
    cookie: cookieA,
  });
  assert.notEqual(adminFinance.status, 403);

  const db = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  let facultyA;
  let facultyB;
  let classB;
  let studentB;
  let legacyAssetPath;
  try {
    const [a] = await db.query(
      "INSERT INTO eduall_faculty (ed_faculty_title, ed_faculty_institute_code, ed_faculty_deleted) VALUES (?, ?, 0)",
      [`API-A-${Date.now()}`, "DEV-ESCOLA-A"]
    );
    const [b] = await db.query(
      "INSERT INTO eduall_faculty (ed_faculty_title, ed_faculty_institute_code, ed_faculty_deleted) VALUES (?, ?, 0)",
      [`API-B-${Date.now()}`, "DEV-ESCOLA-B"]
    );
    facultyA = a.insertId;
    facultyB = b.insertId;
    const [classResult] = await db.query(
      `INSERT INTO eduall_class
        (ed_class_title, ed_class_code, ed_class_faculty,
         ed_class_deleted, ed_class_institute_code)
       VALUES (?, ?, ?, 0, ?)`,
      [`API-CLASS-B-${Date.now()}`, `API-CLASS-B-${Date.now()}`, facultyB, "DEV-ESCOLA-B"]
    );
    classB = classResult.insertId;
    const [studentResult] = await db.query(
      `INSERT INTO eduall_students
        (ed_student_name, ed_student_code, ed_student_class, ed_student_rfid_code,
         ed_student_type, ed_student_deleted, ed_student_institute_code)
       VALUES (?, ?, ?, ?, 0, 0, ?)`,
      [
        `API-STUDENT-B-${Date.now()}`,
        `API-STUDENT-B-${Date.now()}`,
        classB,
        `API-RFID-B-${Date.now()}`,
        "DEV-ESCOLA-B",
      ]
    );
    studentB = studentResult.insertId;
    const legacyFileName = `api-private-${Date.now()}.png`;
    legacyAssetPath = path.join(__dirname, "..", "images", "students", legacyFileName);
    fs.mkdirSync(path.dirname(legacyAssetPath), { recursive: true });
    fs.writeFileSync(legacyAssetPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await db.query(
      `UPDATE eduall_students
          SET ed_student_picture = ?
        WHERE ed_student_id = ?
          AND ed_student_institute_code = ?`,
      [`/images/students/${legacyFileName}`, studentB, "DEV-ESCOLA-B"]
    );
  } finally {
    await db.end();
  }

  const ownFaculty = await request({
    host: hostA,
    path: `/eduallgetsinglefaculty/get/${facultyA}`,
    cookie: cookieA,
  });
  assert.equal(ownFaculty.status, 200);

  const foreignRead = await request({
    host: hostA,
    path: `/eduallgetsinglefaculty/get/${facultyB}`,
    cookie: cookieA,
  });
  assert.equal(foreignRead.status, 404);
  assert.doesNotMatch(foreignRead.text, /API-B-/);

  const foreignUpdate = await request({
    host: hostA,
    path: `/eduallfacultyupdate/update/${facultyB}`,
    method: "PUT",
    cookie: cookieA,
    body: { faculty_title: "Cross-tenant update" },
  });
  assert.ok([404, 403].includes(foreignUpdate.status));

  const foreignDelete = await request({
    host: hostA,
    path: `/eduallfacultydelete/delete/${facultyB}`,
    method: "PUT",
    cookie: cookieA,
  });
  assert.ok([404, 403].includes(foreignDelete.status));

  const bStillExists = await request({
    host: hostB,
    path: `/eduallgetsinglefaculty/get/${facultyB}`,
    cookie: cookieB,
  });
  assert.equal(bStillExists.status, 200);

  for (const requestPath of [
    `/eduallsingleclassapi/get/${classB}`,
    `/eduallsinglestudentapi/get/${studentB}`,
  ]) {
    const foreign = await request({
      host: hostA,
      path: requestPath,
      cookie: cookieA,
    });
    assert.equal(foreign.status, 404, foreign.text);
    assert.doesNotMatch(foreign.text, /API-(CLASS|STUDENT)-B-/);
  }

  const ownClassB = await request({
    host: hostB,
    path: `/eduallsingleclassapi/get/${classB}`,
    cookie: cookieB,
  });
  assert.equal(ownClassB.status, 200, ownClassB.text);
  const ownStudentB = await request({
    host: hostB,
    path: `/eduallsinglestudentapi/get/${studentB}`,
    cookie: cookieB,
  });
  assert.equal(ownStudentB.status, 200, ownStudentB.text);

  const foreignClassDelete = await request({
    host: hostA,
    path: `/eduallclassdelete/delete/${classB}`,
    method: "PUT",
    cookie: cookieA,
    body: {},
  });
  assert.ok([403, 404].includes(foreignClassDelete.status));
  const foreignStudentDelete = await request({
    host: hostA,
    path: `/eduallstudentdelete/delete/${studentB}`,
    method: "PUT",
    cookie: cookieA,
    body: {},
  });
  assert.ok([403, 404].includes(foreignStudentDelete.status));

  const bClassStillExists = await request({
    host: hostB,
    path: `/eduallsingleclassapi/get/${classB}`,
    cookie: cookieB,
  });
  assert.equal(bClassStillExists.status, 200);
  const bStudentStillExists = await request({
    host: hostB,
    path: `/eduallsinglestudentapi/get/${studentB}`,
    cookie: cookieB,
  });
  assert.equal(bStudentStillExists.status, 200);

  const privateAssetUrl = `/images/students/${path.basename(legacyAssetPath)}`;
  const anonymousAsset = await request({
    host: hostA,
    path: privateAssetUrl,
  });
  assert.equal(anonymousAsset.status, 401);
  const foreignAsset = await request({
    host: hostA,
    path: privateAssetUrl,
    cookie: cookieA,
  });
  assert.ok([403, 404].includes(foreignAsset.status));
  assert.equal(foreignAsset.text, "");
  const ownAsset = await request({
    host: hostB,
    path: privateAssetUrl,
    cookie: cookieB,
  });
  assert.equal(ownAsset.status, 200);
  fs.unlinkSync(legacyAssetPath);

  const dbState = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  try {
    await dbState.query(
      "UPDATE eduall_institutes SET ed_tenant_status = 'suspended' WHERE ed_tenant_slug = 'escola-b'"
    );
    const inactive = await request({
      host: hostB,
      path: "/api/public/tenant-context",
    });
    assert.equal(inactive.status, 403);
    assert.equal(inactive.json.status, "inactive");
    const inactiveLogin = await request({
      host: hostB,
      path: "/login",
      method: "POST",
      body: {
        ed_user_account_email: adminB,
        ed_user_account_password: password,
      },
    });
    assert.equal(inactiveLogin.status, 403);
    assert.equal(inactiveLogin.json.errorCode, "SCHOOL_UNAVAILABLE");
    const inactiveBranding = await request({
      host: "localhost:3000",
      path: "/api/public/school-branding?code=DEV-ESCOLA-B",
    });
    assert.equal(inactiveBranding.status, 200);
    assert.equal(inactiveBranding.json.found, false);
    await dbState.query(
      "UPDATE eduall_institutes SET ed_tenant_status = 'active' WHERE ed_tenant_slug = 'escola-b'"
    );

    await dbState.query("RENAME TABLE eduall_institute_domains TO eduall_institute_domains_test_missing");
    const unavailable = await request({
      host: hostA,
      path: "/api/public/tenant-context",
    });
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.json.code, "TENANT_RESOLUTION_FAILED");
    await dbState.query(
      "RENAME TABLE eduall_institute_domains_test_missing TO eduall_institute_domains"
    );

    await dbState.query(
      "RENAME TABLE eduall_institute_branding TO eduall_institute_branding_test_missing"
    );
    const brandingUnavailable = await request({
      host: "localhost:3000",
      path: "/api/public/school-branding?code=DEV-ESCOLA-A",
    });
    assert.equal(brandingUnavailable.status, 503);
    assert.equal(brandingUnavailable.json.errorCode, "SERVICE_UNAVAILABLE");
  } finally {
    await dbState.query(
      "UPDATE eduall_institutes SET ed_tenant_status = 'active' WHERE ed_tenant_slug = 'escola-b'"
    ).catch(() => {});
    const [missing] = await dbState.query(
      `SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'eduall_institute_domains_test_missing'`,
      [process.env.DB_NAME]
    );
    if (Number(missing[0]?.total) > 0) {
      await dbState.query(
        "RENAME TABLE eduall_institute_domains_test_missing TO eduall_institute_domains"
      );
    }
    const [missingBranding] = await dbState.query(
      `SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'eduall_institute_branding_test_missing'`,
      [process.env.DB_NAME]
    );
    if (Number(missingBranding[0]?.total) > 0) {
      await dbState.query(
        "RENAME TABLE eduall_institute_branding_test_missing TO eduall_institute_branding"
      );
    }
    await dbState.end();
  }

  const conversationResponse = await fetch(
    "http://escola-a.localhost:7502/api/hr/chat/direct",
    {
      method: "POST",
      headers: {
        Cookie: cookieA,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ userId: 2 }),
    }
  );
  assert.equal(conversationResponse.status, 200);
  const conversation = await conversationResponse.json();
  const conversationId = conversation.data.conversationId;
  const png = await sharp({
    create: {
      width: 40,
      height: 24,
      channels: 4,
      background: { r: 20, g: 80, b: 160, alpha: 1 },
    },
  }).png().toBuffer();
  const clientMessageId = `retry-${Date.now()}`;

  async function uploadChatPng() {
    const form = new FormData();
    form.append("type", "image");
    form.append("content", "");
    form.append("clientMessageId", clientMessageId);
    form.append("media", new Blob([png], { type: "image/png" }), "retry-image.png");
    const response = await fetch(
      `http://escola-a.localhost:7502/api/hr/chat/conversations/${conversationId}/messages/media`,
      {
        method: "POST",
        headers: { Cookie: cookieA },
        body: form,
      }
    );
    return {
      status: response.status,
      body: await response.json(),
    };
  }

  const firstUpload = await uploadChatPng();
  assert.equal(firstUpload.status, 201, JSON.stringify(firstUpload.body));
  const secondUpload = await uploadChatPng();
  assert.equal(secondUpload.status, 201, JSON.stringify(secondUpload.body));
  assert.equal(secondUpload.body.data.id, firstUpload.body.data.id);
  assert.equal(secondUpload.body.data.duplicate, true);

  const attachment = firstUpload.body.data.attachments[0];
  assert.ok(attachment.databaseId);
  assert.ok(attachment.width > 0);
  assert.ok(attachment.height > 0);
  assert.match(attachment.thumbnailUrl, /\/thumbnail$/);
  const thumbnailResponse = await fetch(
    `http://escola-a.localhost:7502${attachment.thumbnailUrl}`,
    { headers: { Cookie: cookieA } }
  );
  assert.equal(thumbnailResponse.status, 200);
  assert.equal(thumbnailResponse.headers.get("content-type"), "image/webp");
  assert.equal(thumbnailResponse.headers.get("x-content-type-options"), "nosniff");

  const dbChat = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  try {
    const [messageRows] = await dbChat.query(
      `SELECT COUNT(*) AS total
         FROM eduall_chat_messages
        WHERE ed_chat_message_institute_code = ?
          AND ed_chat_message_conversation_id = ?
          AND ed_chat_message_client_id = ?`,
      ["DEV-ESCOLA-A", conversationId, clientMessageId]
    );
    assert.equal(Number(messageRows[0].total), 1);
  } finally {
    await dbChat.end();
  }

  const deleteResponse = await fetch(
    `http://escola-a.localhost:7502/api/hr/chat/conversations/${conversationId}/messages/${firstUpload.body.data.id}`,
    {
      method: "DELETE",
      headers: { Cookie: cookieA },
    }
  );
  assert.equal(deleteResponse.status, 200);
  assert.equal(
    fs.existsSync(path.join(__dirname, "..", "uploads", "hr-chat", attachment.storageKey)),
    false
  );
  assert.equal(
    fs.existsSync(path.join(__dirname, "..", "uploads", "hr-chat", attachment.thumbnailKey)),
    false
  );

  const orphanPath = path.join(
    __dirname,
    "..",
    "uploads",
    "hr-chat",
    "orphan-test.bin"
  );
  fs.writeFileSync(orphanPath, "orphan");
  const oldDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
  fs.utimesSync(orphanPath, oldDate, oldDate);
  execFileSync("node", ["scripts/cleanupHrChatOrphans.js", "--apply", "--older-than-hours=1"], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      TENANT_ENV_FILE: ".env.test",
      ALLOW_CHAT_CLEANUP: process.env.DB_NAME,
    },
  });
  assert.equal(fs.existsSync(orphanPath), false);
});
