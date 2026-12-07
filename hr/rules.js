"use strict";

function cleanText(value, max = 10000) {
  return String(value || "").replace(/\u0000/g, "").trim().slice(0, max);
}

function inclusiveDays(start, end) {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return NaN;
  if (to < from) return -1;
  return Math.floor((to - from) / 86400000) + 1;
}

function validateVacation(input = {}) {
  const startDate = String(input.startDate || "");
  const endDate = String(input.endDate || "");
  const reason = cleanText(input.reason, 1000);
  const errors = {};
  if (!startDate) errors.startDate = "VALIDATION_REQUIRED";
  if (!endDate) errors.endDate = "VALIDATION_REQUIRED";
  if (!reason) errors.reason = "VALIDATION_REQUIRED";
  const days = inclusiveDays(startDate, endDate);
  if (startDate && endDate && (!Number.isFinite(days) || days < 1)) {
    errors.endDate = "DATE_ORDER";
  }
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: { startDate, endDate, reason, leaveType: cleanText(input.leaveType || "ferias", 40), days },
  };
}

function validatePositiveAmount(input) {
  const value = Number(input);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, error: "OUT_OF_RANGE" };
  }
  return { ok: true, value: Math.round((value + Number.EPSILON) * 100) / 100 };
}

function normalizePage(query = {}) {
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 25)));
  return { page, limit, offset: (page - 1) * limit };
}

function buildMeta(total, page, limit) {
  return { total: Number(total) || 0, page, limit, totalPages: Math.ceil((Number(total) || 0) / limit) };
}

function canManageHr(ctx = {}) {
  const role = String(ctx.role || "").toLowerCase();
  return Number(ctx.accountType) === 0
    || Boolean(ctx.canManageHr)
    || (ctx.appTypes || []).includes("hr")
    || /recursos humanos|\brh\b/.test(role);
}

function overlap(a, b) {
  return Date.parse(`${a.startDate}T00:00:00Z`) <= Date.parse(`${b.endDate}T00:00:00Z`)
    && Date.parse(`${b.startDate}T00:00:00Z`) <= Date.parse(`${a.endDate}T00:00:00Z`);
}

module.exports = {
  cleanText,
  inclusiveDays,
  validateVacation,
  validatePositiveAmount,
  normalizePage,
  buildMeta,
  canManageHr,
  overlap,
};
