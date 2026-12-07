"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateBookInput, validateLoanInput } = require("../services/library/validation");
const { TABLES, ADDITIVE_COLUMNS } = require("../services/library/schema");

const book = {
  book_title: "Arquitectura de Software",
  book_type: 1,
  book_subject: "Computação",
  book_classification: "005.1",
  book_publisher: 1,
  book_acquisition_date: "2026-12-01",
  book_acquisition_type: 1,
  book_category: 2,
  book_author: 3,
  book_rack: 4,
  book_year: 2025,
  book_pages: 320,
  book_price: "42.50",
};

test("validates and normalizes library book registration", () => {
  const result = validateBookInput(book);
  assert.equal(result.valid, true);
  assert.equal(result.value.book_price, "42.50");
});

test("returns stable field errors for invalid book data", () => {
  const result = validateBookInput({ ...book, book_year: 10, book_price: -1, book_title: "" });
  assert.equal(result.valid, false);
  assert.deepEqual(
    result.errors.map((item) => item.field),
    ["book_title", "book_year", "book_price"]
  );
});

test("validates circulation dates and selected item", () => {
  assert.equal(validateLoanInput({
    user_id: 7,
    book_id: 11,
    loan_date: "2026-12-07",
    return_date: "2026-12-21",
  }).valid, true);
  const reversed = validateLoanInput({
    user_id: 7,
    book_id: 11,
    loan_date: "2026-12-21",
    return_date: "2026-12-07",
  });
  assert.equal(reversed.valid, false);
  assert.equal(reversed.errors[0].field, "return_date");
});

test("library schema reconciliation is additive and covers canonical flows", () => {
  for (const table of [
    "eduall_library_exemplares",
    "eduall_library_loans",
    "eduall_library_reservations",
    "eduall_library_rfid_movements",
  ]) {
    assert.ok(TABLES[table], `${table} is part of the library-specific schema gate`);
  }
  assert.ok(ADDITIVE_COLUMNS.eduall_library_books.some(([name]) => name === "ed_library_book_order"));
  assert.ok(ADDITIVE_COLUMNS.eduall_library_racks.some(([name]) => name === "ed_library_rack_bookcase_id"));
});
