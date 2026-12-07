"use strict";

const { randomUUID } = require("node:crypto");

class UniversityError extends Error {
  constructor(code, status = 400, fields, messageKey) {
    super(code);
    this.code = code;
    this.status = status;
    this.fields = fields;
    this.messageKey = messageKey || code;
  }
}

function fail(code, status, fields) {
  throw new UniversityError(code, status, fields);
}

function errorHandler(error, req, res) {
  const correlationId = req.correlationId || randomUUID();
  const status = Number(error.status) || 500;
  const code = status >= 500 ? "INTERNAL_ERROR" : error.code || "INVALID_REQUEST";
  if (status >= 500) console.error("[university]", { correlationId, message: error.message, code: error.code });
  return res.status(status).json({
    success: false,
    code,
    messageKey: error.messageKey || code,
    message: status >= 500 ? "Não foi possível concluir a operação." : error.message,
    fields: error.fields,
    correlationId,
  });
}

module.exports = { UniversityError, fail, errorHandler };
