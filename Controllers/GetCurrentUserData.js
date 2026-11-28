const {LocalStorage} =  require('node-localstorage');
var localStorage = new LocalStorage('./scratch'); 
const { DATABASE } = require("../config/Database");
const { requireUserTenantAccess } = require("../auth/tenantAccess");
const { RegisterAuditAction } = require("./Auditory");
const {
  setRefreshCookie,
  signTenantRefreshToken,
} = require("../auth/sessionTokens");


const UpdateCurrentUserInstitute = async (req, res) => {
  try {
    const { CODE } = req.params;
    const userId = Number(
      req.session?.user?.eduall_user_session_ID ||
      req.user?.cr_usercode
    );

    if (!CODE) {
      return res.status(400).json({ error: "CODE is required" });
    }

    const access = await requireUserTenantAccess(userId, CODE);
    const previousInstitute = req.session?.user?.eduall_user_session_curentinstitute;
    const previousSession = { ...(req.session.user || {}) };

    await new Promise((resolve, reject) => {
      req.session.regenerate((error) => error ? reject(error) : resolve());
    });

    const refreshToken = signTenantRefreshToken({
      userId: access.userId,
      code: previousSession.eduall_user_session_fullcode || req.user?.cr_code || null,
      username: previousSession.eduall_user_session_username || req.user?.cr_username || null,
      email: previousSession.eduall_user_session_email || req.user?.cr_useremail || null,
      tenantId: access.instituteCode,
    });
    await DATABASE.query(
      `UPDATE eduall_user_accounts
          SET ed_usertoken = ?
        WHERE ed_user_account_id = ?
          AND ed_user_account_deleted = 0`,
      [refreshToken, access.userId]
    );

    req.session.user = {
      ...previousSession,
      eduall_user_session_ID: access.userId,
      eduall_user_session_curentinstitute: access.instituteCode,
      eduall_user_session_curentinstitute_type: Number(access.instituteType) || 0,
      eduall_user_session_refreshToken: refreshToken,
    };
    setRefreshCookie(res, refreshToken);

    await new Promise((resolve, reject) => {
      req.session.save((error) => error ? reject(error) : resolve());
    });

    try {
      await RegisterAuditAction({
        session: req.session,
        res,
        req,
        action: 2,
        form: "Sessão",
        description: `Alterou a escola ativa de ${previousInstitute || "(nenhuma)"} para ${access.instituteCode}`,
      });
    } catch (auditError) {
      console.error("[UpdateCurrentUserInstitute] audit failed:", auditError.message);
    }

    return res.status(200).json({
      message: "ok",
      instituteCode: access.instituteCode,
      sessionRegenerated: true,
    });
  } catch (error) {
    if (error.status === 403) {
      return res.status(403).json({ error: error.message, code: error.code });
    }
    console.error("Server error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};
  


function GetCurrentUserData(e) {
    const data =  [
        localStorage.getItem("eduall_user_curent"),
        localStorage.getItem("eduall_user_curentinstitute"),
    ];
    return data[e*1];
}


 
const UpdateNetworkMode = async (req, res) => {
  try {
    const { MODE } = req.params;

    if (!MODE) {
      return res.status(400).json({ error: "MODE is required" });
    }

    const normalizedMode = String(MODE).toLowerCase();

    if (normalizedMode !== "online" && normalizedMode !== "offline") {
      return res.status(400).json({
        error: "MODE must be 'online' or 'offline'",
      });
    }

    // Garantir objeto user na sessão
    if (!req.session.user) {
      req.session.user = {};
    }

    // Guarda na sessão (é isto que o ExecuteQuery usa)
    req.session.user.eduall_user_session_network_mode = normalizedMode;

    // Opcional: guardar também em localStorage (para usares fora do req/res)
    localStorage.setItem(
      "eduall_user_session_network_mode",
      normalizedMode
    );

    req.session.save((err) => {
      if (err) {
        console.error(" Error saving session:", err);
        return res.status(500).json({ error: "Failed to save session" });
      }

      console.log(
        "NOVO MODE = ",
        req.session.user.eduall_user_session_network_mode
      );

      res.status(200).json({
        message: "ok",
        mode:req.session.user.eduall_user_session_network_mode,
      });
    });
  } catch (error) {
    console.error(" Server error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

/**
 * Helper para ler o modo atual fora do contexto do Express (sem req/res),
 * usando o mesmo localStorage que já usas para o utilizador/instituto.
 */
const GetCurrentNetworkMode = async(req,res) =>{
 try {
    res.status(200).json({
        message: "ok",
        mode:req.session.user.eduall_user_session_network_mode,
      });
 } catch (error) {
     console.error(" Server error:", error);
    res.status(500).json({ error: "Internal server error" });
 }
}
 
module.exports =  {GetCurrentUserData, UpdateCurrentUserInstitute, UpdateNetworkMode, GetCurrentNetworkMode };
