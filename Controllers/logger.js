"use strict";

const { operationLog } = require("../utils/safeLogging");

function printInvoiceAndRegistry(_studentName, _studentCode, invoiceData) {
  console.log(
    operationLog("invoice.registration.complete", {
      status: invoiceData?.status || "success",
    })
  );
}

module.exports = { printInvoiceAndRegistry };
