"use strict";

async function scanAttachment() {
  return {
    status: process.env.HR_ANTIVIRUS_SCANNER ? "pending" : "not_configured",
    message: process.env.HR_ANTIVIRUS_SCANNER
      ? "Scanner configurado, mas sem integração ativa."
      : "Sem scanner antivírus configurado.",
  };
}

module.exports = { scanAttachment };
