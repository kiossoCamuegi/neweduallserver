const jwt = require("jsonwebtoken");
const { TokenExpiredError } = jwt;
const { ensureSessionRefreshToken } = require("../auth/sessionTokens");
const { requireUserTenantAccess } = require("../auth/tenantAccess");
const { authorizeRouteAccess } = require("../services/accessControl");

const VerifyToken = async (req, res, next) => {
    const token = req.session?.user?.eduall_user_session_refreshToken || null;
    const hasHostTenant = ["host", "subdomain"].includes(req.tenant?.source);
    const isLegacyAssetRequest =
        /^\/(?:images|assets|videos)(?:\/|$)/.test(req.originalUrl || "")
        || /^\/(?:images|assets|videos)(?:\/|$)/.test(req.path || "");

    if (req.isAdminRequest && !hasHostTenant && !isLegacyAssetRequest) {
        return res.status(403).json({
            success: false,
            code: "ADMIN_SUBDOMAIN_REQUIRED",
            msg: "A área administrativa exige o subdomínio da escola.",
        });
    }

    if (!token) {
        return res.status(401).json({
            success: false,
            code: "REFRESH_TOKEN_MISSING",
            msg: "A sessão expirou. Inicie sessão novamente.",
        });
    }

    try {
        let decoded;
        try {
            decoded = jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);
        } catch (error) {
            if (!(error instanceof TokenExpiredError)) throw error;
            const refreshed = await ensureSessionRefreshToken(req, res);
            decoded = refreshed.decoded;
        }
        req.user = decoded;

        const sessionUser = req.session?.user || {};
        const isAdminSession = Number(decoded.cr_usertype) === 0
            || Boolean(sessionUser.eduall_user_session_username);
        if (isAdminSession && !hasHostTenant && !isLegacyAssetRequest) {
            return res.status(403).json({
                success: false,
                code: "ADMIN_SUBDOMAIN_REQUIRED",
                msg: "A área administrativa exige o subdomínio da escola.",
            });
        }

        const sessionUserId = Number(sessionUser.eduall_user_session_ID);
        const tokenUserId = Number(decoded.cr_usercode);
        if (!sessionUserId || !tokenUserId || sessionUserId !== tokenUserId) {
            return res.status(401).json({
                success: false,
                code: "SESSION_USER_MISMATCH",
                msg: "A sessão não corresponde ao utilizador autenticado.",
            });
        }

        if (req.tenant) {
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
                    msg: "A sessão não possui um tenant válido.",
                });
            }
            req.tenantContext = await requireUserTenantAccess(sessionUserId, tokenTenant);
        }

        const authorized = await authorizeRouteAccess(req, res);
        if (!authorized) return undefined;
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
