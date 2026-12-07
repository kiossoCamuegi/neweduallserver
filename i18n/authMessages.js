"use strict";

const { SUPPORTED_CODES, normalizeLanguage, requestLanguage } = require("./sharedLanguages");

const MESSAGES = {
  "pt-PT": {
    invalidCredentials: "Credenciais inválidas.",
    tokenError: "Não foi possível validar a sessão. Inicie sessão novamente.",
    serverError: "Não foi possível concluir a operação.",
    unexpectedServerError: "Ocorreu um erro inesperado.",
    fieldsMissing: "Preencha todos os campos obrigatórios.",
    schoolNotFound: "Instituição não encontrada.",
    schoolUnavailable: "A instituição encontra-se indisponível.",
    licenseExpired: "A licença da instituição expirou.",
    licenceValidationFailed: "Não foi possível validar a licença.",
    noAccess: "A sua conta não possui acesso a nenhum módulo.",
    passwordWeak: "A palavra-passe não cumpre os requisitos de segurança.",
    passwordUpdated: "Palavra-passe atualizada com sucesso.",
    passwordUpdatedShort: "Palavra-passe atualizada.",
    userNotFound: "Utilizador não encontrado.",
    invalidUser: "Utilizador inválido.",
    emailInvalid: "Email inválido.",
    nameInvalid: "Nome inválido.",
    countryInvalid: "País inválido.",
    emailTaken: "O email já está registado.",
  },
  en: {
    invalidCredentials: "Invalid credentials.",
    tokenError: "The session could not be validated. Sign in again.",
    serverError: "The operation could not be completed.",
    unexpectedServerError: "An unexpected error occurred.",
    fieldsMissing: "Complete all required fields.",
    schoolNotFound: "Institution not found.",
    schoolUnavailable: "The institution is unavailable.",
    licenseExpired: "The institution license has expired.",
    licenceValidationFailed: "The license could not be validated.",
    noAccess: "Your account has no module access.",
    passwordWeak: "The password does not meet the security requirements.",
    passwordUpdated: "Password updated successfully.",
    passwordUpdatedShort: "Password updated.",
    userNotFound: "User not found.",
    invalidUser: "Invalid user.",
    emailInvalid: "Invalid email.",
    nameInvalid: "Invalid name.",
    countryInvalid: "Invalid country.",
    emailTaken: "The email is already registered.",
  },
  es: {
    invalidCredentials: "Credenciales inválidas.",
    tokenError: "No se pudo validar la sesión. Inicie sesión de nuevo.",
    serverError: "No se pudo completar la operación.",
    unexpectedServerError: "Se produjo un error inesperado.",
    fieldsMissing: "Complete todos los campos obligatorios.",
    schoolNotFound: "Institución no encontrada.",
    schoolUnavailable: "La institución no está disponible.",
    licenseExpired: "La licencia de la institución ha caducado.",
    licenceValidationFailed: "No se pudo validar la licencia.",
    noAccess: "Su cuenta no tiene acceso a ningún módulo.",
    passwordWeak: "La contraseña no cumple los requisitos de seguridad.",
    passwordUpdated: "Contraseña actualizada correctamente.",
    passwordUpdatedShort: "Contraseña actualizada.",
    userNotFound: "Usuario no encontrado.",
    invalidUser: "Usuario no válido.",
    emailInvalid: "Correo electrónico no válido.",
    nameInvalid: "Nombre no válido.",
    countryInvalid: "País no válido.",
    emailTaken: "El correo electrónico ya está registrado.",
  },
  fr: {
    invalidCredentials: "Identifiants invalides.",
    tokenError: "La session n’a pas pu être validée. Reconnectez-vous.",
    serverError: "L’opération n’a pas pu être terminée.",
    unexpectedServerError: "Une erreur inattendue s’est produite.",
    fieldsMissing: "Remplissez tous les champs obligatoires.",
    schoolNotFound: "Établissement introuvable.",
    schoolUnavailable: "L’établissement est indisponible.",
    licenseExpired: "La licence de l’établissement a expiré.",
    licenceValidationFailed: "La licence n’a pas pu être validée.",
    noAccess: "Votre compte n’a accès à aucun module.",
    passwordWeak: "Le mot de passe ne respecte pas les exigences de sécurité.",
    passwordUpdated: "Mot de passe mis à jour.",
    passwordUpdatedShort: "Mot de passe mis à jour.",
    userNotFound: "Utilisateur introuvable.",
    invalidUser: "Utilisateur non valide.",
    emailInvalid: "Adresse e-mail non valide.",
    nameInvalid: "Nom non valide.",
    countryInvalid: "Pays non valide.",
    emailTaken: "L’adresse e-mail est déjà enregistrée.",
  },
};

const baseKeys = Object.keys(MESSAGES["pt-PT"]);
for (const language of Object.keys(MESSAGES)) {
  for (const key of baseKeys) {
    if (!MESSAGES[language][key]) MESSAGES[language][key] = MESSAGES["pt-PT"][key];
  }
}

function interpolate(template, params) {
  return String(template).replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (token, key) =>
    params?.[key] == null ? token : String(params[key]));
}

function authMessage(req, key, params = {}) {
  const locale = requestLanguage(req);
  const template = MESSAGES[locale]?.[key]
    || MESSAGES["pt-PT"][key]
    || MESSAGES[locale].serverError;
  return interpolate(template, params);
}

module.exports = {
  MESSAGES,
  SUPPORTED_LANGUAGES: SUPPORTED_CODES,
  normalizeLanguage,
  requestLanguage,
  authMessage,
};
