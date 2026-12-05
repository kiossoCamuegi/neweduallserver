"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MESSAGES,
  normalizeLanguage,
  requestLanguage,
  authMessage,
} = require("../i18n/authMessages");

test("normaliza variantes regionais para os idiomas suportados", () => {
  assert.equal(normalizeLanguage("pt-AO"), "pt-PT");
  assert.equal(normalizeLanguage("en-US"), "en");
  assert.equal(normalizeLanguage("es-MX"), "es");
  assert.equal(normalizeLanguage("fr-CA"), "fr");
  assert.equal(normalizeLanguage("de-DE"), "pt-PT");
});

test("lê o idioma escolhido antes do cabeçalho Accept-Language", () => {
  const req = {
    body: { language: "en" },
    headers: { "accept-language": "fr-FR,fr;q=0.9" },
  };
  assert.equal(requestLanguage(req), "en");
});

test("devolve mensagens localizadas sem misturar idiomas", () => {
  const request = (language) => ({ body: { language }, headers: {} });
  assert.equal(authMessage(request("pt-PT"), "invalidCredentials"), "Credenciais inválidas.");
  assert.equal(authMessage(request("en"), "invalidCredentials"), "Invalid credentials.");
  assert.equal(authMessage(request("es"), "invalidCredentials"), "Credenciales inválidas.");
  assert.equal(authMessage(request("fr"), "invalidCredentials"), "Identifiants invalides.");
});

test("todos os idiomas têm o mesmo conjunto de mensagens", () => {
  const reference = Object.keys(MESSAGES["pt-PT"]).sort();
  for (const language of ["en", "es", "fr"]) {
    assert.deepEqual(Object.keys(MESSAGES[language]).sort(), reference);
  }
});
