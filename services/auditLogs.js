"use strict";

const SECRET_KEY = /(password|passwd|senha|secret|token|authorization|cookie|api[_-]?key|private[_-]?key)/i;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /(?<!\d)(?:\+?\d[\d ()-]{7,}\d)(?!\d)/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const CONNECTION = /(mysql|postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^\s"'<>]+/gi;

function redact(value) {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : JSON.stringify(value);
  text = text
    .replace(BEARER, "Bearer [REDACTED]")
    .replace(CONNECTION, "[REDACTED_CONNECTION]")
    .replace(EMAIL, "[REDACTED_EMAIL]")
    .replace(PHONE, "[REDACTED_PHONE]");
  return text.replace(
    /(["']?)([A-Za-z0-9_.-]*(?:password|passwd|senha|secret|token|authorization|cookie|api[_-]?key|private[_-]?key)[A-Za-z0-9_.-]*)\1\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
    "$1$2$1: [REDACTED]"
  );
}

function normalizeSearch(query) {
  let text = String(query || "").trim().slice(0, 160);
  const parsed = {};
  if (/(erros?|falhas?|problems?)/i.test(text)) parsed.status = "error";
  else if (/(avisos?|warnings?)/i.test(text)) parsed.status = "warning";
  else if (/(sucesso|conclu[ií]d[oa]s?|successful|created|updated)/i.test(text)) parsed.status = "success";
  if (/(hoje|today)/i.test(text)) parsed.period = "today";
  else if (/(ontem|yesterday)/i.test(text)) parsed.period = "yesterday";
  else if (/(última hora|ultima hora|last hour)/i.test(text)) parsed.period = "hour";
  else if (/(24 horas|24h)/i.test(text)) parsed.period = "24h";
  else if (/(7 dias|week)/i.test(text)) parsed.period = "7d";
  text = text
    .replace(/\b(erros?|falhas?|problems?|avisos?|warnings?|sucesso|conclu[ií]d[oa]s?|hoje|ontem|today|yesterday|última hora|ultima hora|last hour|logs?|de|da|do|dos|das|of|the)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  parsed.terms = text;
  return parsed;
}

function periodRange(period, from, to, now = new Date()) {
  const end = to ? new Date(to) : new Date(now);
  let start;
  if (period === "hour") start = new Date(end.getTime() - 60 * 60 * 1000);
  else if (period === "today") start = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  else if (period === "yesterday") {
    start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
    end.setHours(0, 0, 0, 0);
  } else if (period === "24h") start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
  else if (period === "7d") start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  else if (period === "30d") start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  else if (period === "custom" && from) {
    start = new Date(from);
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to))) end.setUTCDate(end.getUTCDate() + 1);
  }
  else return null;
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
}

function statusFor(row) {
  const text = `${row.ed_auditory_form || ""} ${row.ed_auditory_description || ""}`;
  if (/(erro|error|falh|fail|timeout|exception|negad|denied|inválid|invalid)/i.test(text)) return "error";
  if (Number(row.ed_auditory_action) === 3 || /(aviso|warning|lento|slow)/i.test(text)) return "warning";
  return Number(row.ed_auditory_action) === 0 ? "info" : "success";
}

function categoryFor(row) {
  const text = `${row.ed_auditory_form || ""} ${row.ed_auditory_description || ""}`;
  if (/(auth|autentica|login|sess[aã]o|password|senha)/i.test(text)) return "authentication";
  if (/(integr|api|webhook|sync)/i.test(text)) return "integrations";
  if (/(update|atualiz|alterad)/i.test(text) || Number(row.ed_auditory_action) === 2) return "updates";
  if (/(system|servidor|database|storage|ligação|connection)/i.test(text)) return "system";
  return "operations";
}

function explain(row, language = "pt-PT") {
  const action = Number(row.ed_auditory_action);
  const en = String(language).toLowerCase().startsWith("en");
  if (statusFor(row) === "error") {
    return en
      ? { title: "The operation could not be completed", summary: "The system recorded a problem while processing this operation.", next: "Try the operation again. If it continues, share the event identifier with support." }
      : { title: "Não foi possível concluir a operação", summary: "O sistema registou um problema durante o processamento desta operação.", next: "Tente novamente. Se o problema persistir, partilhe o identificador do acontecimento com o apoio técnico." };
  }
  const actionText = action === 3
    ? (en ? "Information removed" : "Informação eliminada")
    : action === 2
      ? (en ? "Information updated" : "Informação atualizada")
      : action === 1
        ? (en ? "Information created" : "Informação criada")
        : (en ? "Activity recorded" : "Atividade registada");
  return {
    title: actionText,
    summary: en ? "The operation was recorded successfully in the activity history." : "A operação foi registada com sucesso no histórico de atividade.",
    next: en ? "No action is normally required. Review the technical details if you need to investigate." : "Normalmente não é necessária qualquer ação. Consulte os detalhes técnicos se precisar de investigar.",
  };
}

function cleanRow(row, language) {
  const status = statusFor(row);
  const raw = redact(row.ed_auditory_description);
  return {
    id: Number(row.ed_auditory_id),
    title: explain(row, language).title,
    description: raw ? raw.slice(0, 240) : explain(row, language).summary,
    timestamp: row.ed_auditory_registerDate,
    origin: redact(row.ed_auditory_form || "Sistema").slice(0, 120),
    actor: "Utilizador autorizado",
    status,
    category: categoryFor(row),
    action: Number(row.ed_auditory_action) || 0,
    explanation: explain(row, language),
    technical: redact({
      actionCode: Number(row.ed_auditory_action) || 0,
      originalMessage: raw || null,
      actorReference: row.ed_auditory_user_code ? "[REDACTED]" : null,
      tenant: "[REDACTED]",
    }),
  };
}

function groupingKey(row) {
  const value = `${row.origin} ${statusFor(row)} ${row.ed_auditory_description || row.description || ""}`
    .toLowerCase()
    .replace(/\b\d+\b/g, "#")
    .replace(/[^a-zà-ÿ0-9# ]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return value.slice(0, 160);
}

function groupRows(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const key = groupingKey(row);
    const current = groups.get(key) || {
      key,
      title: row.title,
      description: row.description,
      origin: row.origin,
      status: row.status,
      count: 0,
      firstAt: row.timestamp,
      lastAt: row.timestamp,
      eventIds: [],
    };
    current.count += 1;
    if (new Date(row.timestamp) < new Date(current.firstAt)) current.firstAt = row.timestamp;
    if (new Date(row.timestamp) > new Date(current.lastAt)) current.lastAt = row.timestamp;
    current.eventIds.push(row.id);
    groups.set(key, current);
  });
  return [...groups.values()].filter((group) => group.count > 1).sort((a, b) => b.count - a.count);
}

function csvValue(value) {
  const text = redact(String(value ?? ""));
  const safe = /^[=+@-]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

module.exports = {
  SECRET_KEY,
  categoryFor,
  cleanRow,
  csvValue,
  explain,
  groupRows,
  normalizeSearch,
  periodRange,
  redact,
  statusFor,
};
