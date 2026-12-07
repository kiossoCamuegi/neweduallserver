const jwt = require("jsonwebtoken");
const { TokenExpiredError } = jwt;
const { ensureSessionRefreshToken } = require("../auth/sessionTokens");
const { requireUserTenantAccess } = require("../auth/tenantAccess");
const { authorizeRouteAccess } = require("../services/accessControl");
const ExecuteQuery = require("../Functions/ExecuteQuery");

const PASSWORD_CHANGE_PATHS = new Set([
    "/eduallchnagecurrentuserpassword/update",
    "/eduallchangecurrentuserpassword",
]);

async function enforceTemporaryCredentialPolicy(req, res, userId) {
    const path = String(req.path || req.originalUrl || "").split("?")[0];
    if (PASSWORD_CHANGE_PATHS.has(path)) return true;

    const rows = await ExecuteQuery(
        res,
        `SELECT ed_user_account_must_change_password,
                ed_user_account_temporary_password_expires_at
           FROM eduall_user_accounts
          WHERE ed_user_account_id = ? AND ed_user_account_deleted = 0
          LIMIT 1`,
        [userId],
        true,
        { db: "eduall_user_accounts", type: "select", data: req }
    );
    const account = rows?.[0];
    if (Number(account?.ed_user_account_must_change_password) !== 1) return true;

    const expired = !account.ed_user_account_temporary_password_expires_at
        || new Date(account.ed_user_account_temporary_password_expires_at).getTime() <= Date.now();
    res.status(403).json({
        success: false,
        code: expired ? "TEMPORARY_PASSWORD_EXPIRED" : "PASSWORD_CHANGE_REQUIRED",
        msg: expired
            ? "A credencial temporária expirou. Solicite uma nova credencial ao administrador."
            : "É necessário alterar a senha temporária antes de continuar.",
    });
    return false;
}

const VerifyToken = async (req, res, next) => {
    if (req.authorizationAuthenticated) return next();
    const authorization = String(req.get?.("authorization") || "");
    const bearerToken = /^Bearer\s+(.+)$/i.exec(authorization)?.[1] || null;
    const token = req.session?.user?.eduall_user_session_refreshToken || null;
    const hasHostTenant = ["host", "subdomain"].includes(req.tenant?.source);
    const isLegacyAssetRequest =
        /^\/(?:images|assets|videos)(?:\/|$)/.test(req.originalUrl || "")
        || /^\/(?:images|assets|videos)(?:\/|$)/.test(req.path || "");

    if (!hasHostTenant && !isLegacyAssetRequest) {
        return res.status(403).json({
            success: false,
            code: "TENANT_REQUIRED",
            msg: "É necessário aceder através do endereço de uma instituição válida.",
        });
    }

    if (!token && !bearerToken) {
        return res.status(401).json({
            success: false,
            code: "REFRESH_TOKEN_MISSING",
            msg: "A sessão expirou. Inicie sessão novamente.",
        });
    }

    try {
        let decoded;
        if (!token && bearerToken) {
            decoded = jwt.verify(bearerToken, process.env.ACCESS_TOKEN_SECRET);
            req.user = decoded;
            const bearerTenant = String(decoded.tenantId || decoded.cr_institutecode || "");
            if (
                !bearerTenant
                || hasHostTenant && bearerTenant !== req.tenant.instituteCode
            ) {
                return res.status(403).json({
                    success: false,
                    code: "TENANT_SESSION_MISMATCH",
                    msg: "O token não pertence à escola deste endereço.",
                });
            }
            req.tenantContext = await requireUserTenantAccess(
                Number(decoded.cr_usercode),
                bearerTenant
            );
            if (!await enforceTemporaryCredentialPolicy(req, res, Number(decoded.cr_usercode))) return undefined;
            const authorized = await authorizeRouteAccess(req, res);
            if (!authorized) return undefined;
            req.authorizationAuthenticated = true;
            return next();
        }
        try {
            decoded = jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);
        } catch (error) {
            if (!(error instanceof TokenExpiredError)) throw error;
            const refreshed = await ensureSessionRefreshToken(req, res);
            decoded = refreshed.decoded;
        }
        req.user = decoded;

        const sessionUser = req.session?.user || {};
        const sessionUserId = Number(sessionUser.eduall_user_session_ID);
        const tokenUserId = Number(decoded.cr_usercode);
        if (!sessionUserId || !tokenUserId || sessionUserId !== tokenUserId) {
            return res.status(401).json({
                success: false,
                code: "SESSION_USER_MISMATCH",
                msg: "A sessão não corresponde ao utilizador autenticado.",
            });
        }

        if (hasHostTenant) {
            const sessionTenant = sessionUser.eduall_user_session_curentinstitute;
            const tokenTenant = decoded.tenantId || decoded.cr_institutecode;
            if (
                sessionTenant !== req.tenant.instituteCode
                || (tokenTenant && tokenTenant !== req.tenant.instituteCode)
            ) {
                console.warn("[tenant-mismatch]", {
                    requestId: req.requestId,
                    userId: sessionUserId,
                    hostTenant: req.tenant.instituteCode,
                    tokenTenant,
                    sessionTenant,
                    path: req.originalUrl,
                });
                return res.status(403).json({
                    success: false,
                    code: "TENANT_SESSION_MISMATCH",
                    msg: "A sessão não pertence à escola deste subdomínio.",
                });
            }
            req.tenantContext = await requireUserTenantAccess(
                sessionUserId,
                req.tenant.instituteCode
            );
        } else {
            const tokenTenant = String(decoded.tenantId || decoded.cr_institutecode || "");
            const sessionTenant = sessionUser.eduall_user_session_curentinstitute;
            if (!tokenTenant || sessionTenant !== tokenTenant) {
                return res.status(403).json({
                    success: false,
                    code: "TENANT_SESSION_MISMATCH",
                    msg: "A sessão não possui uma instituição válida.",
                });
            }
            req.tenantContext = await requireUserTenantAccess(sessionUserId, tokenTenant);
        }

        if (!await enforceTemporaryCredentialPolicy(req, res, tokenUserId)) return undefined;
        const authorized = await authorizeRouteAccess(req, res);
        if (!authorized) return undefined;
        req.authorizationAuthenticated = true;
        return next();
    } catch (error) {
        if (!(error instanceof TokenExpiredError)) {
            console.error("Token verification failed:", error);
        }
        return res.status(error.status || 401).json({
            success: false,
            code: error.code || "TOKEN_INVALID",
            msg: error.code === "REFRESH_ACCOUNT_INACTIVE"
                ? error.message
                : "A sessão já não pode ser renovada. Inicie sessão novamente.",
        });
    }
};

module.exports = VerifyToken;
