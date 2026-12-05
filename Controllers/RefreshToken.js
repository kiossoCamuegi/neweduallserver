"use strict";

/**
 * RefreshToken.js
 * ─────────────────────────────────────────────────────────────
 * Emite um novo accessToken a partir da sessão activa.
 * Também devolve redirectTo, apps e dedidatedAppType para que o frontend
 * saiba para onde navegar sem fazer requests adicionais.
 * 
 * LÓGICA DE APP DEDICADA:
 * - Se o utilizador tem ed_system_account_app_type explícita (library, hr, security)
 *   essa app é DEDICADA e tem prioridade sobre o dashboard access
 * - Se não tem app_type dedicada, segue lógica normal (dashboard > app > denied)
 */
 
const jwt  = require("jsonwebtoken");
const CalculateRemainingDays = require("../config/CalculateRemainingDays");
const ExecuteQuery           = require("../Functions/ExecuteQuery");
const { resolveRedirectTo, INTERNAL_APPS } = require("./Users");
const { ensureSessionRefreshToken } = require("../auth/sessionTokens");
const { normalizeInstituteCode } = require("../auth/loginTenant");
const {
  requireUserTenantAccess,
  resolvePortalTenant,
} = require("../auth/tenantAccess");
const {
  ensureUserLanguageColumn,
  resolvePreferredLanguage,
} = require("../auth/userLanguage");
const { authMessage } = require("../i18n/authMessages");

const ACCESS_TTL = process.env.ACCESS_TOKEN_TTL || "15m";

// ─── SQL ─────────────────────────────────────────────────────
const SQL_USERNAME_LOOKUP = `
  SELECT *
  FROM eduall_employees
  LEFT JOIN eduall_system_accounts
    ON eduall_system_accounts.ed_system_account_employee = eduall_employees.ed_employee_id
  LEFT JOIN eduall_user_accounts
    ON eduall_user_accounts.ed_user_account_email = eduall_employees.ed_employee_email
  LEFT JOIN eduall_institutes
    ON eduall_institutes.ed_institute_code = eduall_system_accounts.ed_system_account_institute_code
  LEFT JOIN eduall_institutes_licences
    ON eduall_institutes_licences.ed_institute_licence_instituteCode = eduall_system_accounts.ed_system_account_institute_code
  WHERE eduall_user_accounts.ed_user_account_deleted    = 0
    AND eduall_employees.ed_employee_deleted             = 0
    AND eduall_system_accounts.ed_system_account_deleted = 0
    AND eduall_system_accounts.ed_system_account_name    = ?
  LIMIT 1`;

const SQL_USER_BY_REFRESH = `
  SELECT *
  FROM eduall_user_accounts
  WHERE ed_user_account_deleted = 0
    AND ed_usertoken = ?
  LIMIT 1`;

const SQL_ACCOUNT_AND_LICENCE = `
  SELECT *
  FROM eduall_system_accounts
  LEFT JOIN eduall_institutes
    ON eduall_system_accounts.ed_system_account_institute_code = eduall_institutes.ed_institute_code
  LEFT JOIN eduall_institutes_licences
    ON eduall_institutes_licences.ed_institute_licence_instituteCode = eduall_system_accounts.ed_system_account_institute_code
  WHERE eduall_system_accounts.ed_system_account_deleted = 0
    AND eduall_system_accounts.ed_system_account_userid   = ?
    AND eduall_institutes.ed_institute_code               = ?
  LIMIT 1`;

// ─── Helpers ──────────────────────────────────────────────────
const issueAccessToken = (payload) =>
  jwt.sign(payload, process.env.ACCESS_TOKEN_SECRET, { expiresIn: ACCESS_TTL });

/**
 * fetchUserAccessAndApps
 * Idêntica à do Login.js — centraliza a lógica de acessos, apps e redirectTo.
 *
 * @param {number|string} accountId    - ed_system_account_id  (conta de sistema)
 * @param {number|string} employeeId   - ed_system_account_employee
 * @param {string}        instituteCode
 * @param {string}        dedicatedAppType - ed_system_account_app_type (se existir)
 */
const fetchUserAccessAndApps = async (accountId, employeeId, instituteCode, dedicatedAppType, req) => {
  // ── Acessos de dashboard ────────────────────────────────────
  let accessRow = null;
  if (accountId) {
    const rows = await ExecuteQuery(
      null,
      `SELECT * FROM eduall_user_access WHERE ed_user_access_usercode = ? LIMIT 1`,
      [accountId],
      true,
      { db: "eduall_user_access", type: "select", data: req }
    );
    accessRow = rows?.[0] ?? null;
  }

  // ── Apps atribuídas ─────────────────────────────────────────
  let apps = [];
  if (employeeId && instituteCode) {
    const appRows = await ExecuteQuery(
      null,
      `SELECT
         ed_system_account_id       AS accountId,
         ed_system_account_name     AS username,
         ed_system_account_app_type AS appType
       FROM eduall_system_accounts
       WHERE ed_system_account_employee       = ?
         AND ed_system_account_institute_code = ?
         AND ed_system_account_app_type IS NOT NULL
         AND ed_system_account_deleted        = 0`,
      [employeeId, instituteCode],
      true,
      { db: "eduall_system_accounts", type: "select", data: req }
    );

    apps = (appRows || []).map(r => ({
      accountId: r.accountId,
      username:  r.username,
      appType:   r.appType,
      appLabel:  INTERNAL_APPS[r.appType]?.label || r.appType,
      appRoute:  INTERNAL_APPS[r.appType]?.route || "/",
    }));
  }

  const appTypes   = apps.map(a => a.appType);
  const redirectTo = resolveRedirectTo(accessRow, appTypes);

  return { accessRow, apps, appTypes, redirectTo, dedicatedAppType };
};

// ─── Controller ───────────────────────────────────────────────
const RefreshToken = async (req, res) => {
  try {
    await ensureUserLanguageColumn(res, req);
    if (!["host", "subdomain"].includes(req.tenant?.source)) {
      return res.status(200).json({ data: null });
    }

    if (!req.session?.user) {
      return res.status(200).json({ data: null });
    }

    const {
      eduall_user_session_refreshToken:         sessionRefreshToken,
      eduall_user_session_username:             adminUsername,
      eduall_user_session_curentinstitute:      currentInstitute,
      eduall_user_session_curentinstitute_type: instituteType,
    } = req.session.user;

    if (!sessionRefreshToken) {
      return res.status(401).json({ msg: authMessage(req, "sessionTokenMissing") });
    }
    if (req.tenant && currentInstitute !== req.tenant.instituteCode) {
      return res.status(403).json({
        msg: authMessage(req, "schoolNotFound"),
        errorCode: "TENANT_SESSION_MISMATCH",
      });
    }
    const refreshedSession = await ensureSessionRefreshToken(req, res, {
      rotateWithinSeconds: 24 * 60 * 60,
    });
    const refreshToken = refreshedSession.token;

    // ── Sessão admin / staff ──────────────────────────────────
    if (adminUsername) {
      const row = (
        await ExecuteQuery(res, SQL_USERNAME_LOOKUP, [adminUsername], true, {
          db: "eduall_employees", type: "select", data: req,
        })
      )?.[0];

      if (!row) {
        return res.status(401).json({ msg: authMessage(req, "userNotInSession") });
      }

      if (CalculateRemainingDays(row.ed_institute_licence_startDate, row.ed_institute_licence_endDate) <= 0) {
        return res.status(403).json({ msg: authMessage(req, "licenseExpired") });
      }

      const cr_institutecode = normalizeInstituteCode(currentInstitute);
      if (!cr_institutecode) {
        return res.status(403).json({
          msg: authMessage(req, "sessionSchoolInvalid"),
          errorCode: "TENANT_SESSION_MISMATCH",
        });
      }
      try {
        await requireUserTenantAccess(row.ed_user_account_id, currentInstitute);
      } catch {
        req.session.user.eduall_user_session_curentinstitute = null;
        return res.status(403).json({
          msg: authMessage(req, "sessionSchoolAccessLost"),
          errorCode: "TENANT_ACCESS_DENIED",
        });
      }

      const pair = (
        await ExecuteQuery(res, SQL_ACCOUNT_AND_LICENCE,
          [row.ed_system_account_userid, row.ed_system_account_institute_code],
          true,
          { db: "eduall_system_accounts", type: "select", data: req }
        )
      )?.[0];

      if (!pair) {
        req.session.user.eduall_user_session_curentinstitute = null;
        return res.status(403).json({ msg: authMessage(req, "licenceValidationFailed") });
      }

      const remaining = CalculateRemainingDays(
        pair.ed_institute_licence_startDate,
        pair.ed_institute_licence_endDate
      );

      if (remaining <= 0) {
        req.session.user.eduall_user_session_curentinstitute = null;
        return res.status(403).json({ msg: authMessage(req, "licenseExpired") });
      }

      const preferredLanguage = await resolvePreferredLanguage({
        req,
        res,
        user: row,
      });

      const accessToken = issueAccessToken({
        cr_usercode:       row.ed_user_account_id,
        cr_institutecode,
        tenantId:          cr_institutecode,
        cr_user_largecode: row.ed_user_account_code,
        cr_institutetype:  instituteType,
        cr_username_id:    row.ed_system_account_id,
        cr_username:       row.ed_user_account_name,
        cr_useremail:      row.ed_user_account_email,
        cr_usertype:       0,
        userapp:row.ed_system_account_app_type,
        preferredLanguage,
      });

      const LicenceData = { ...pair, remaining };

      // ── Acessos + apps + redirectTo + dedicatedAppType ───────
      let redirectTo = "/Dashboard";
      let apps       = [];
      let dedicatedAppType = null;

      try {
        // 🔑 CHAVE: o appType da conta de sistema do utilizador
        const accountAppType = row.ed_system_account_app_type || null;
        
        const result = await fetchUserAccessAndApps(
          row.ed_system_account_id,       // accountId  (conta de sistema, igual ao Login)
          row.ed_system_account_employee, // employeeId
          row.ed_system_account_institute_code, // instituteCode
          accountAppType, // 👈 Passar o appType dedicado
          req
        );

        apps             = result.apps;
        redirectTo       = result.redirectTo ?? "/Dashboard";
        dedicatedAppType = result.dedicatedAppType; // 👈 Retornar

        console.log(`[RefreshToken] ✅ AppType dedicada: "${dedicatedAppType}"`);
      } catch (accessErr) {
        // Falha ao carregar acessos não deve bloquear o refresh
        console.warn("[RefreshToken] Aviso ao carregar acessos:", accessErr.message);
      }

      const mydata = {
        accessToken,
        LicenceData,
        redirectTo,
        cr_institutecode,
        apps,
        dedicatedAppType, // 👈 Retornar no response
        preferredLanguage,
      };
      
      return res.status(200).json(mydata);
    }

    // ── Sessão utilizador comum (email login) ─────────────────
    const user = (
      await ExecuteQuery(res, SQL_USER_BY_REFRESH, [refreshToken], true, {
        db: "eduall_user_accounts", type: "select", data: req,
      })
    )?.[0];

    if (!user) {
      return res.status(401).json({ msg: authMessage(req, "invalidCredentials") });
    }

    const tenant = currentInstitute
      ? await requireUserTenantAccess(user.ed_user_account_id, currentInstitute)
      : await resolvePortalTenant(user.ed_user_account_id);
    if (!tenant) {
      return res.status(403).json({
        msg: authMessage(req, "noAccess"),
        errorCode: "TENANT_ACCESS_DENIED",
      });
    }
    if (req.tenant && tenant.instituteCode !== req.tenant.instituteCode) {
      return res.status(403).json({
        msg: authMessage(req, "schoolNotFound"),
        errorCode: "TENANT_SESSION_MISMATCH",
      });
    }
    if (currentInstitute !== tenant.instituteCode) {
      req.session.user.eduall_user_session_curentinstitute = tenant.instituteCode;
      await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
    }

    const preferredLanguage = await resolvePreferredLanguage({
      req,
      res,
      user,
    });
    const accessToken = issueAccessToken({
      cr_usercode:       user.ed_user_account_id,
      cr_user_largecode: user.ed_user_account_code,
      cr_username:       user.ed_user_account_name,
      cr_useremail:      user.ed_user_account_email,
      cr_usertype:       1,
      tenantId:          tenant.instituteCode,
      cr_institutecode:  tenant.instituteCode,
      cr_institutetype:  Number(tenant.instituteType) || 0,
      preferredLanguage,
    });

    // Utilizador portal → destino fixo, sem apps de gestão
    return res.status(200).json({
      accessToken,
      redirectTo: "/WorkSpaces",
      apps:       [],
      dedicatedAppType: null, // Utilizador comum não tem app dedicada
      preferredLanguage,
      tenant: {
        instituteCode: tenant.instituteCode,
        slug: tenant.slug || null,
      },
    });

  } catch (err) {
    console.error("[RefreshToken]", err?.message || err);
    return res.status(500).json({ msg: authMessage(req, "serverError") });
  }
};

module.exports = RefreshToken;
