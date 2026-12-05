const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("pagamentos de serviços agregam itens e propinas antes do JOIN", () => {
  const source = read("Controllers/ServicePayments.js");
  assert.match(source, /item_data\.items/);
  assert.match(source, /fee_data\.fees/);
  assert.match(source, /GROUP BY spi\.ed_service_payment_code, spi\.ed_service_institute_code/);
  assert.match(source, /GROUP BY fp\.ed_fee_payment_invoiceCode, fp\.ed_fee_payment_institute_code/);
});

test("rotas usadas pelas tabelas financeiras continuam registadas", () => {
  const routes = read("routes/index.js");
  for (const route of [
    "/eduallGetAllClassesPaymentsStatus/get/",
    "/eduallGetAllClassestransportaymentsStatus/get/",
    "/eduallgetinvoices/get/",
    "/eduallgetallproductsales/get/",
    "/eduallgetservicefines/get/",
    "/eduallgetaccounts_payable_and_receivable/get/",
  ]) {
    assert.match(routes, new RegExp(route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

