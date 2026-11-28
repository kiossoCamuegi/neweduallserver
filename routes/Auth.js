const express = require("express"); 
const router = express.Router();
const passport = require("passport");
const { DATABASE } = require("../config/Database");
const jwt   = require("jsonwebtoken");
require("../Controllers/UsersSocialAuth");
const {
     requireUserTenantAccess,
     resolvePortalTenant,
} = require("../auth/tenantAccess");
const {
     setRefreshCookie,
     signTenantRefreshToken,
} = require("../auth/sessionTokens");
const { preserveOAuthReturnTo, safeReturnTo } = require("../auth/returnTo");
const URL = process.env.APP_CLIENT_URL; 

function isLoggedIn(req, res, next){
     req.user ? next() : res.sendStatus(401);
}


/* Google */

router.get("/eduallgoogleuserauthentication/signin", 
preserveOAuthReturnTo,
passport.authenticate("google_signin",{
     scope: ["email","profile"]
}));



router.get("/eduallgoogleuserauthentication/signup", 
passport.authenticate("google_signup",{
     scope: ["email","profile"]
}));

router.get("/login/success", (req, res)=>{
   if(req.user){
        res.status(200).json({
             sucess:true,
             message:"successfull",
             user:req.user,
        });
   }
});

router.get("/auth/googlesignin/callback",
 passport.authenticate("google_signin", {
      successRedirect:"/eduallgoogleauthentication/signin",
      failureRedirect:"/auth/failure"
}));


router.get("/auth/googlesignup/callback",
 passport.authenticate("google_signup", {
      successRedirect:"/eduallgoogleauthentication/signup",
      failureRedirect:"/auth/failure"
}));


router.get("/auth/failure", (req, res)=>{ 
     return res.redirect(URL+"autherror");
});

const UPDATETOKEN  = async(refreshToken , cr_usercode)=>{
     const  query = `UPDATE eduall_user_accounts SET ed_usertoken = ?  WHERE ed_user_account_deleted = 0 AND ed_user_account_id = ?`;
     const PARAMS =  [refreshToken  , cr_usercode]; 
     DATABASE.query(query, PARAMS, (err)=>{ 
        if(err)  return false;
        return true;
     }); 
 }

async function establishSocialSession(req, user, provider) {
     const tenant = req.tenant
          ? await requireUserTenantAccess(user.ed_user_account_id, req.tenant.instituteCode)
          : await resolvePortalTenant(user.ed_user_account_id);
     if (!tenant) throw new Error("TENANT_ACCESS_DENIED");

     const refreshToken = signTenantRefreshToken({
          userId: user.ed_user_account_id,
          code: user.ed_user_account_code,
          username: user.ed_user_account_name,
          email: user.ed_user_account_email,
          tenantId: tenant.instituteCode,
     });
     await DATABASE.query(
          `UPDATE eduall_user_accounts
              SET ed_usertoken = ?
            WHERE ed_user_account_deleted = 0
              AND ed_user_account_id = ?`,
          [refreshToken, user.ed_user_account_id]
     );
     await new Promise((resolve, reject) => {
          req.session.regenerate((error) => error ? reject(error) : resolve());
     });
     req.session.user = {
          eduall_user_session_refreshToken: refreshToken,
          eduall_user_session_ID: user.ed_user_account_id,
          eduall_user_session_curentinstitute: tenant.instituteCode,
          eduall_user_session_curentinstitute_type: Number(tenant.instituteType) || 0,
     };
     await new Promise((resolve, reject) => {
          req.session.save((error) => error ? reject(error) : resolve());
     });
     setRefreshCookie(res, refreshToken);
     await DATABASE.query(
          `INSERT INTO eduall_login_registers(ed_log_user, ed_log_zone, ed_log_type)
           VALUES(?,?,?)`,
          [user.ed_user_account_id, 2, provider]
     );

     const accessToken = jwt.sign({
          cr_usercode: user.ed_user_account_id,
          cr_username: user.ed_user_account_name,
          cr_useremail: user.ed_user_account_email,
          tenantId: tenant.instituteCode,
          cr_institutecode: tenant.instituteCode,
     }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: "20s" });
     return { accessToken, tenant };
}

function socialLandingUrl(req) {
     return `${req.protocol}://${req.get("host")}/newsfeed`;
}
  

router.get("/eduallgoogleauthentication/signin", isLoggedIn, async (req, res) => {
     try {
          const email = req.user.emails?.[0]?.value;
          const [users] = await DATABASE.query(
               `SELECT ed_user_account_id, ed_user_account_code,
                       ed_user_account_name, ed_user_account_email
                  FROM eduall_user_accounts
                 WHERE ed_user_account_deleted = 0
                   AND ed_user_account_email = ?
                 LIMIT 1`,
               [email]
          );
          if (!users[0]) return res.redirect(`${socialLandingUrl(req).replace("/newsfeed", "")}/autherror`);
          await establishSocialSession(req, users[0], "google");
          const origin = new URL(socialLandingUrl(req)).origin;
          return res.redirect(`${origin}${safeReturnTo(req.session.oauthReturnTo) || "/newsfeed"}`);
     } catch {
          return res.redirect(`${socialLandingUrl(req).replace("/newsfeed", "")}/autherror`);
     }
});


router.get("/eduallgoogleauthentication/signup", async(req, res)=>{
       if(req.user){
          const ed_user_email =  req.user.emails[0].value
          const  query = `INSERT INTO eduall_user_accounts(ed_user_account_name ,  ed_user_account_email, ed_user_account_status,ed_user_account_code, ed_user_account_auth) VALUES(?,?,?,?,?)`; 
          const PARAMS = [req.user.displayName , ed_user_email, 1, req.user.id, "google"];   
     
           const RandomAvatarColor = ()=>{
               let colors =  ["#A2D2FF", "#CDB4DB", "#FB5607", "#FF006E", "#8D99AE", "#57CC99",
               "#22577A", "#80ED99", "#E29578", "#E56B6F", "#A663CC", "#FF9E00", "#F9C74F"];
               let x = (Math.floor(Math.random() * colors.length) + 0);
               return colors[x];
            }  

               const emailRegexp = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
               if(emailRegexp.test(ed_user_email)){  
                    const  query2 = `SELECT * FROM eduall_user_accounts WHERE ed_user_account_deleted = 0 AND ed_user_account_email = ?  `;
                    DATABASE.query(query2, [ed_user_email], (err, rows)=>{ 
                         if(err) return res.redirect(URL+"autherror"); ///return res.status(300).json({msg:"Não foi possível concluir a operação neste momento !"});
                         if(rows.length >= 1) return res.redirect(URL+"autherror"); /// return res.status(300).json({msg:"Este email já esta a ser utilizado !"});
                         RegisterData();
                    });
               }else{
                    return res.redirect(URL+"autherror");/// return res.status(300).json({msg:"O email inserido não foi validado !"});
               }
          const RegisterData = ()=>{
               DATABASE.query(query, PARAMS, (err)=>{ 
               if(err) return res.redirect(URL+"autherror"); ///return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
               try {
                    const  query2 = `SELECT * FROM eduall_user_accounts WHERE ed_user_account_deleted = 0 AND ed_user_account_email = ?  `;
                    DATABASE.query(query2, [ed_user_email], (err, rows)=>{ 
                         if(err) return res.redirect(URL+"autherror"); ///return res.status(300).json({msg:"Não foi possível concluir a operação neste momento !"});
                         if(rows.length >= 1){ 
                              const  query3 = `INSERT INTO eduall_user_account_details(ed_user_account_detUSERID, ed_user_account_detAvatarColor) VALUES(?,?)`; 
                              DATABASE.query(query3, [rows[0].ed_user_account_id, RandomAvatarColor()] , (err)=>{ 
                              if(err) {
                                   const  query3 = `DELETE FROM eduall_user_accounts WHERE ed_user_account_id = ?`; 
                                   DATABASE.query(query3, [rows[0].ed_user_account_id] , (err)=>{ 
                                        if(err) return res.redirect(URL+"autherror"); ///return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
                                        return res.redirect(URL+"autherror"); ///return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
                                   });
                              }  
                              return res.redirect(URL+"");
                         });
                         }else{ 
                              return res.redirect(URL+"autherror"); ///return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});   
                    }
                    });  
               } catch (error) {
                    return res.redirect(URL+"autherror"); /// return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
               }
          });
          } 
        
       }else{
          return res.redirect(URL+"autherror"); ///return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
       }
});





/***Facebook */


router.get("/eduallfacebookuserauthentication/signin", 
preserveOAuthReturnTo,
passport.authenticate("facebook",{
     scope: ["email","profile"]
}));



router.get("/auth/facebook/callback",
 passport.authenticate("facebook", {
      successRedirect:"/eduallfacebookauthentication/signin",
      failureRedirect:"/auth/failure"
}));


router.get("/eduallfacebookauthentication/signin", isLoggedIn, async (req, res) => {
     try {
          const email = req.user.emails?.[0]?.value;
          const [users] = await DATABASE.query(
               `SELECT ed_user_account_id, ed_user_account_code,
                       ed_user_account_name, ed_user_account_email
                  FROM eduall_user_accounts
                 WHERE ed_user_account_deleted = 0
                   AND ed_user_account_email = ?
                 LIMIT 1`,
               [email]
          );
          if (!users[0]) return res.redirect(`${socialLandingUrl(req).replace("/newsfeed", "")}/autherror`);
          await establishSocialSession(req, users[0], "facebook");
          const origin = new URL(socialLandingUrl(req)).origin;
          return res.redirect(`${origin}${safeReturnTo(req.session.oauthReturnTo) || "/newsfeed"}`);
     } catch {
          return res.redirect(`${socialLandingUrl(req).replace("/newsfeed", "")}/autherror`);
     }
});


router.get("/eduallfacebookauthentication/signup", isLoggedIn,  (req, res)=>{ 
     console.log(req.user);
     if(req.user){
          const ed_user_email =  req.user.emails[0].value
          const  query = `INSERT INTO eduall_user_accounts(ed_user_account_name ,  ed_user_account_email, ed_user_account_status,ed_user_account_code, ed_user_account_auth) VALUES(?,?,?,?,?)`; 
          const PARAMS = [req.user.displayName , ed_user_email, 1, req.user.id, "facebook"]; 
          const registerUserAcccount = async()=>{
               const ed_user_email =  req.user.emails[0].value
               const  query = `INSERT INTO eduall_user_accounts(ed_user_account_name ,  ed_user_account_email, ed_user_account_status) VALUES(?,?,?)`; 
               const PARAMS = [req.user.displayName , ed_user_email, 1];   
          
               const RandomAvatarColor = ()=>{
                    let colors =  ["#A2D2FF", "#CDB4DB", "#FB5607", "#FF006E", "#8D99AE", "#57CC99",
                    "#22577A", "#80ED99", "#E29578", "#E56B6F", "#A663CC", "#FF9E00", "#F9C74F"];
                    let x = (Math.floor(Math.random() * colors.length) + 0);
                    return colors[x];
               }  
     
                    const emailRegexp = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
                    if(emailRegexp.test(ed_user_email)){  
                         const  query2 = `SELECT * FROM eduall_user_accounts WHERE ed_user_account_deleted = 0 AND ed_user_account_email = ?  `;
                         DATABASE.query(query2, [ed_user_email], (err, rows)=>{ 
                              if(err) return res.status(300).json({msg:"Não foi possível concluir a operação neste momento !"});
                              if(rows.length >= 1) return res.status(300).json({msg:"Este email já esta a ser utilizado !"});
                              RegisterData();
                         });
                    }else{
                         return res.status(300).json({msg:"O email inserido não foi validado !"});
                    }
               const RegisterData = ()=>{
                    DATABASE.query(query, PARAMS, (err)=>{ 
                    if(err) return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
                    try {
                         const  query2 = `SELECT * FROM eduall_user_accounts WHERE ed_user_account_deleted = 0 AND ed_user_account_email = ?  `;
                         DATABASE.query(query2, [ed_user_email], (err, rows)=>{ 
                              if(err) return res.status(300).json({msg:"Não foi possível concluir a operação neste momento !"});
                              if(rows.length >= 1){ 
                                   const  query3 = `INSERT INTO eduall_user_account_details(ed_user_account_detUSERID, ed_user_account_detAvatarColor) VALUES(?,?)`; 
                                   DATABASE.query(query3, [rows[0].ed_user_account_id, RandomAvatarColor()] , (err)=>{ 
                                   if(err) {
                                        const  query3 = `DELETE FROM eduall_user_accounts WHERE ed_user_account_id = ?`; 
                                        DATABASE.query(query3, [rows[0].ed_user_account_id] , (err)=>{ 
                                             if(err) return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
                                             return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
                                        });
                                   }  
                                   return res.status(200).json({msg:"Conta criada com sucesso !"});  
                              });
                              }else{ 
                              return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});   
                         }
                         });  
                    } catch (error) {
                         return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
                    }
               });
               } 
          
          } 
          registerUserAcccount();
     }else{
       return res.status(500).json({msg:"Não foi possível concluir a operação neste momento !"});  
     }
      
});







module.exports =  router;
