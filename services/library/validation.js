"use strict";

const toPositiveInteger = (value, field, errors) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) errors.push({ field, message: "Valor inválido." });
  return parsed;
};

const toYear = (value, field, errors) => {
  const parsed = Number(value);
  const nextYear = new Date().getFullYear() + 1;
  if (!Number.isInteger(parsed) || parsed < 1000 || parsed > nextYear) {
    errors.push({ field, message: "Ano inválido." });
  }
  return parsed;
};

function validateBookInput(body) {
  const errors = [];
  const required = [
    ["book_title", "Título"],
    ["book_type", "Tipo"],
    ["book_subject", "Assunto"],
    ["book_classification", "Classificação"],
    ["book_publisher", "Editora"],
    ["book_acquisition_date", "Data de aquisição"],
    ["book_acquisition_type", "Tipo de aquisição"],
    ["book_category", "Categoria"],
    ["book_author", "Autor"],
    ["book_rack", "Prateleira"],
  ];
  required.forEach(([field, label]) => {
    if (body[field] === undefined || body[field] === null || String(body[field]).trim() === "") {
      errors.push({ field, message: `${label} é obrigatório.` });
    }
  });
  const year = body.book_year === undefined || body.book_year === "" ? null : toYear(body.book_year, "book_year", errors);
  const pages = body.book_pages === undefined || body.book_pages === "" ? null : toPositiveInteger(body.book_pages, "book_pages", errors);
  const price = body.book_price === undefined || body.book_price === "" ? 0 : Number(body.book_price);
  if (!Number.isFinite(price) || price < 0) errors.push({ field: "book_price", message: "Preço inválido." });
  if (body.book_acquisition_date && Number.isNaN(Date.parse(body.book_acquisition_date))) {
    errors.push({ field: "book_acquisition_date", message: "Data de aquisição inválida." });
  }
  return {
    valid: errors.length === 0,
    errors,
    value: { ...body, book_year: year, book_pages: pages, book_price: price.toFixed(2) },
  };
}

function validateLoanInput(body) {
  const errors = [];
  toPositiveInteger(body.user_id, "user_id", errors);
  toPositiveInteger(body.book_id || body.exemplar_id, "book_id", errors);
  if (!body.return_date || Number.isNaN(Date.parse(body.return_date))) {
    errors.push({ field: "return_date", message: "Data de devolução inválida." });
  }
  const loanDate = body.loan_date || new Date().toISOString().slice(0, 10);
  if (Number.isNaN(Date.parse(loanDate))) errors.push({ field: "loan_date", message: "Data de empréstimo inválida." });
  if (!errors.some((item) => item.field === "return_date") && new Date(body.return_date) < new Date(loanDate)) {
    errors.push({ field: "return_date", message: "A data de devolução não pode ser anterior ao empréstimo." });
  }
  return { valid: errors.length === 0, errors };
}

module.exports = { validateBookInput, validateLoanInput };
