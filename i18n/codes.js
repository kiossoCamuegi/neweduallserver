"use strict";

// Stable API codes. Translations live in the existing frontend errors namespace;
// the server reads that canonical catalog, so this list is the only server
// contract needed for both frontend and backend validation.
const SERVER_ERROR_CODES = Object.freeze([
  "GENERIC",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "SERVER_ERROR",
  "NOT_FOUND",
  "VALIDATION_ERROR",
  "VALIDATION_REQUIRED_FIELD",
  "VALIDATION_INVALID_EMAIL",
  "DUPLICATE",
  "SEM_INSTITUICAO",
  "CAMPOS_EM_FALTA",
  "SEM_DISCIPLINA_ATRIBUIDA",
  "DUPLICADO_PROFESSOR",
  "CONFLITO_OUTRO_PROFESSOR",
  "ID_INVALIDO",
  "NAO_ENCONTRADO",
  "ERRO_SERVIDOR",
  "EVALUATION_NOT_FOUND",
  "EVALUATION_PERIOD_INVALID",
  "EVALUATION_PROFESSOR_NOT_FOUND",
  "EVALUATION_VALIDATION_FAILED",
  "OPERATION_SUCCESS",
  "RATE_LIMITED",
  "SMS_FEE_OVERDUE",
]);

module.exports = { SERVER_ERROR_CODES };
