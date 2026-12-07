"use strict";

const fail = (status, code, message) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
};

function requireModerator(ctx) {
  if (!ctx?.canModerate) fail(403, "MODERATION_MANAGER_REQUIRED", "Só moderadores podem executar esta ação.");
}

function requireLegalEscalation(ctx) {
  if (!ctx?.canModerate) fail(403, "MODERATION_MANAGER_REQUIRED", "Só moderadores autorizados podem escalar conteúdo.");
}

module.exports = { requireModerator, requireLegalEscalation };
