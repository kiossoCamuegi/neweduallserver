"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SERVER_ERROR_CODES } = require("../i18n/codes");
const {
  requestLanguage,
  messageFor,
  errorPayload,
  normalizeResponsePayload,
} = require("../i18n/messages");
const localizeResponses = require("../middleware/localizeResponses");

test("negotiates supported locale and falls back to pt-PT", () => {
  assert.equal(requestLanguage({ headers: { "accept-language": "fr-CA,fr;q=0.9" } }), "fr");
  assert.equal(requestLanguage({ headers: { "x-language": "de-DE" } }), "pt-PT");
});

test("server reads translated error codes from the shared frontend catalog", () => {
  assert.equal(messageFor("ID_INVALIDO", "en"), "Invalid ID.");
  assert.equal(messageFor("EVALUATION_PERIOD_INVALID", "fr"), "Période invalide.");
});

test("error payload keeps legacy fields and adds the stable contract", () => {
  const payload = errorPayload(
    { headers: { "accept-language": "en", "x-request-id": "req-1" } },
    "NOT_FOUND",
    { status: 404, fallback: "Não encontrado.", compat: { success: false, msg: "Não encontrado." } }
  );
  assert.equal(payload.code, "NOT_FOUND");
  assert.equal(payload.message, "Resource not found.");
  assert.equal(payload.msg, "Não encontrado.");
  assert.deepEqual(payload.params, {});
  assert.equal(payload.error.code, "NOT_FOUND");
  assert.equal(payload.requestId, "req-1");
});

test("all stable server codes have a Portuguese source translation", () => {
  for (const code of SERVER_ERROR_CODES) {
    assert.notEqual(messageFor(code, "pt-PT"), code);
  }
});

test("normalizes legacy literal responses without changing compatibility fields", () => {
  const payload = normalizeResponsePayload(
    { headers: { "accept-language": "en" } },
    { success: false, msg: "Mensagem legada", error: "SQL diagnostic" },
    400
  );
  assert.equal(payload.msg, "Mensagem legada");
  assert.equal(payload.error, "SQL diagnostic");
  assert.equal(payload.code, "VALIDATION_ERROR");
  assert.equal(payload.message, "Invalid data. Please check the fields.");
  assert.deepEqual(payload.params, {});
});

test("response middleware enforces the stable response contract", () => {
  let sent;
  const req = { headers: { "accept-language": "es" } };
  const res = {
    statusCode: 200,
    json(body) {
      sent = body;
      return body;
    },
  };
  localizeResponses(req, res, () => {});
  res.json({ success: true, message: "Criado!" });
  assert.equal(sent.code, "OPERATION_SUCCESS");
  assert.equal(sent.message, "Operación completada correctamente.");
  assert.equal(sent.message !== sent.params, true);
  assert.equal(sent.message.includes("Criado"), false);
});

test("response middleware normalizes plain text responses but leaves HTML alone", () => {
  const req = { headers: { "accept-language": "fr" } };
  let sent;
  const res = {
    statusCode: 200,
    json(body) { sent = body; return body; },
    send(body) { sent = body; return body; },
  };
  localizeResponses(req, res, () => {});
  res.send("Bonjour");
  assert.equal(sent.code, "OPERATION_SUCCESS");
  res.send("<main>rapport</main>");
  assert.equal(sent, "<main>rapport</main>");
});

test("literal response negotiation supports every server locale", () => {
  const expected = {
    "pt-PT": "Operação concluída com sucesso.",
    en: "Operation completed successfully.",
    es: "Operación completada correctamente.",
    fr: "Opération terminée avec succès.",
  };
  for (const [locale, message] of Object.entries(expected)) {
    const payload = normalizeResponsePayload(
      { headers: { "x-language": locale } },
      { success: true, msg: "Legacy success" },
      201
    );
    assert.equal(payload.message, message);
    assert.equal(payload.msg, "Legacy success");
  }
});
