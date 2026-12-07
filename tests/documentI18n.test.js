"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  documentT,
  recipientLocale,
  isOfficialDocument,
  documentLocale,
} = require("../i18n/documents");

test("uses recipient locale with school fallback", () => {
  assert.equal(recipientLocale({ recipient: { locale: "fr-CA" }, school: { locale: "en" } }), "fr");
  assert.equal(recipientLocale({ recipient: {}, school: { locale: "es" } }), "es");
  assert.equal(recipientLocale({}), "pt-PT");
});

test("forces the legal language for official and fiscal documents", () => {
  for (const kind of ["invoice", "tax", "saft", "receipt", "contract", "declaration", "official"]) {
    assert.equal(isOfficialDocument(kind), true);
    assert.deepEqual(documentLocale({ kind, recipient: { locale: "en" } }), {
      locale: "pt-PT",
      official: true,
    });
  }
  assert.deepEqual(documentLocale({ kind: "report", recipient: { locale: "en" } }), {
    locale: "en",
    official: false,
  });
});

test("loads shared report, document and email namespaces for all locales", () => {
  for (const locale of ["pt-PT", "en", "es", "fr"]) {
    assert.notEqual(documentT(locale, "documents.student"), "documents.student");
    assert.notEqual(documentT(locale, "reports.studentReport"), "reports.studentReport");
    assert.notEqual(documentT(locale, "emails.automaticReportSubject", {
      brand: "Eduall",
      student: "Example Student",
    }), "emails.automaticReportSubject");
  }
});

test("preserves identifiers and names as interpolation values", () => {
  const name = "Ana 42/AGT-001";
  const result = documentT("fr", "emails.automaticReportSubject", {
    brand: "Eduall",
    student: name,
  });
  assert.match(result, /Ana 42\/AGT-001/);
});
