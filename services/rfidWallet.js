"use strict";

const crypto = require("crypto");
const { getDB } = require("../config/Database");

class WalletError extends Error {
  constructor(message, status = 400, code = "WALLET_ERROR", details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const normalizeTag = value => String(value || "").trim().toUpperCase();
const digest = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const money = value => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 9999999.99) {
    throw new WalletError("Valor inválido.", 422, "INVALID_AMOUNT");
  }
  return Math.round(parsed * 100) / 100;
};
const idempotency = value => {
  const key = String(value || "").trim();
  if (!key || key.length > 128) throw new WalletError("X-Idempotency-Key obrigatório.", 400, "IDEMPOTENCY_REQUIRED");
  return key;
};
const safeEqual = (left, right) => {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

let databaseProvider = getDB;
async function getConnection() {
  const db = await databaseProvider();
  return db.getConnection();
}

async function ensureBalance(connection, institute, studentId, currency) {
  await connection.query(
    `INSERT INTO eduall_student_balance
       (sb_student_id, sb_institute_code, sb_currency, sb_balance)
     VALUES (?, ?, ?, 0.00)
     ON DUPLICATE KEY UPDATE sb_id=sb_id`,
    [studentId, institute, currency]
  );
  await connection.query(
    `INSERT INTO eduall_wallet_accounts (institute_code, student_id, currency)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE updated_at=updated_at`,
    [institute, studentId, currency]
  );
  const [rows] = await connection.query(
    `SELECT b.sb_balance, b.sb_currency, w.wallet_id, w.status
       FROM eduall_student_balance b
       JOIN eduall_wallet_accounts w
         ON w.student_id=b.sb_student_id AND w.institute_code=b.sb_institute_code
      WHERE b.sb_student_id=? AND b.sb_institute_code=?
      FOR UPDATE`,
    [studentId, institute]
  );
  if (!rows.length) throw new WalletError("Conta de carteira não encontrada.", 404, "WALLET_NOT_FOUND");
  if (rows[0].status !== "active") throw new WalletError("Carteira bloqueada.", 423, "WALLET_BLOCKED");
  return rows[0];
}

async function resolveTag(connection, institute, rawTag) {
  const normalized = normalizeTag(rawTag);
  if (!normalized || normalized.length > 255) throw new WalletError("RFID inválido.", 422, "INVALID_TAG");
  const tagDigest = digest(`${institute}:${normalized}`);
  const [mapped] = await connection.query(
    `SELECT t.tag_id, t.student_id, s.ed_student_name, s.ed_student_code
       FROM eduall_wallet_tags t
       JOIN eduall_students s ON s.ed_student_id=t.student_id AND s.ed_student_institute_code=t.institute_code
      WHERE t.institute_code=? AND t.tag_digest=? AND t.status='active'
        AND s.ed_student_deleted=0 LIMIT 1`,
    [institute, tagDigest]
  );
  if (mapped.length) return { ...mapped[0], tagDigest };

  const [legacy] = await connection.query(
    `SELECT ed_student_id student_id, ed_student_name, ed_student_code
       FROM eduall_students
      WHERE ed_student_institute_code=? AND ed_student_rfid_code=?
        AND ed_student_deleted=0 LIMIT 1`,
    [institute, normalized]
  );
  if (!legacy.length) throw new WalletError("RFID não associado a um aluno.", 404, "TAG_NOT_FOUND");
  const tag = legacy[0];
  const [inserted] = await connection.query(
    `INSERT INTO eduall_wallet_tags
       (institute_code, student_id, tag_digest, tag_last4, status)
     VALUES (?, ?, ?, ?, 'active')`,
    [institute, tag.student_id, tagDigest, normalized.slice(-4)]
  );
  return { ...tag, tag_id: inserted.insertId, tagDigest };
}

async function postWalletChange({ institute, rawTag, amount, kind = "debit", key, serviceId, areaId,
  deviceId, operatorId, description, currency = "AOA", referenceTransactionId = null, approval = null }) {
  const operationKey = idempotency(key);
  const absoluteAmount = money(Math.abs(amount));
  const signedDelta = kind === "debit" || (kind === "adjustment" && Number(amount) < 0)
    ? -absoluteAmount : absoluteAmount;
  const requestHash = digest(JSON.stringify({
    tag: rawTag ? normalizeTag(rawTag) : null, amount: signedDelta, currency, kind,
    areaId: areaId || null, serviceId: serviceId || null, deviceId: deviceId || null,
    referenceTransactionId: referenceTransactionId || null
  }));
  const connection = await getConnection();
  let started = false;
  try {
    await connection.beginTransaction();
    started = true;

    const [prior] = await connection.query(
      `SELECT transaction_id, wallet_id, student_id, amount, currency, kind, balance_before,
              balance_after, receipt_number, status, metadata_json
         FROM eduall_wallet_ledger WHERE institute_code=? AND idempotency_key=? LIMIT 1 FOR UPDATE`,
      [institute, operationKey]
    );
    if (prior.length) {
      let priorMetadata = {};
      try { priorMetadata = typeof prior[0].metadata_json === "string"
        ? JSON.parse(prior[0].metadata_json) : (prior[0].metadata_json || {}); } catch (_) {}
      if (priorMetadata.requestHash && priorMetadata.requestHash !== requestHash) {
        await connection.rollback();
        throw new WalletError("Chave de idempotência reutilizada com outro pedido.", 409, "IDEMPOTENCY_CONFLICT");
      }
      await connection.commit();
      return { ...prior[0], duplicate: true };
    }

    const tag = rawTag ? await resolveTag(connection, institute, rawTag) : null;
    if (!tag && !referenceTransactionId) throw new WalletError("RFID obrigatório.", 422, "TAG_REQUIRED");
    let original = null;
    let studentId = tag?.student_id;
    if (referenceTransactionId) {
      const [rows] = await connection.query(
        `SELECT * FROM eduall_wallet_ledger
          WHERE institute_code=? AND transaction_id=? FOR UPDATE`,
        [institute, referenceTransactionId]
      );
      if (!rows.length) throw new WalletError("Transação original não encontrada.", 404, "TRANSACTION_NOT_FOUND");
      original = rows[0];
      studentId = original.student_id;
      if (kind === "reversal" && original.kind !== "debit") {
        throw new WalletError("Apenas débitos podem ser estornados.", 409, "NOT_REVERSIBLE");
      }
      if (kind === "reversal" && original.status !== "posted") {
        throw new WalletError("Transação já estornada.", 409, "ALREADY_REVERSED");
      }
    }
    const wallet = await ensureBalance(connection, institute, studentId, currency);
    if (wallet.sb_currency !== currency) throw new WalletError("Moeda incompatível com a carteira.", 422, "CURRENCY_MISMATCH");
    const before = Number(wallet.sb_balance);
    const after = Math.round((before + signedDelta) * 100) / 100;
    if (after < 0) {
      throw new WalletError("Saldo insuficiente.", 422, "INSUFFICIENT_BALANCE", { balance: before, currency });
    }

    const transactionId = crypto.randomUUID();
    const receiptNumber = kind === "debit" ? `WAL-${Date.now()}-${transactionId.slice(0, 8).toUpperCase()}` : null;
    const metadata = {
      paidWithBalance: kind === "debit",
      source: deviceId ? "reader" : "operator",
      conservativePolicy: "BLOCK_ON_INSUFFICIENT_BALANCE",
      approval: approval ? "verified" : null,
      requestHash
    };
    await connection.query(
      `UPDATE eduall_student_balance SET sb_balance=?, sb_updated_at=NOW()
        WHERE sb_student_id=? AND sb_institute_code=?`,
      [after, studentId, institute]
    );
    await connection.query(
      `INSERT INTO eduall_wallet_ledger
        (transaction_id,institute_code,wallet_id,idempotency_key,student_id,tag_id,device_id,
         area_id,service_id,kind,amount,currency,balance_before,balance_after,description,
         receipt_number,reference_transaction_id,operator_id,authorization_code,metadata_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [transactionId, institute, wallet.wallet_id, operationKey, studentId, tag?.tag_id || original?.tag_id || null,
        deviceId || null, areaId || null, serviceId || null, kind, absoluteAmount, currency, before, after,
        description || null, receiptNumber, referenceTransactionId, operatorId || null, approval || null,
        JSON.stringify(metadata)]
    );
    if (original && kind === "reversal") {
      await connection.query(
        `UPDATE eduall_wallet_ledger SET status='reversed'
          WHERE institute_code=? AND transaction_id=?`,
        [institute, original.transaction_id]
      );
    }
    await connection.query(
      `INSERT INTO eduall_student_balance_logs
        (sb_log_student_id,sb_log_institute,sb_log_type,sb_log_category,sb_log_amount,
         sb_log_balance_before,sb_log_balance_after,sb_log_description,sb_log_reference,
         sb_log_user_id,sb_log_date)
       VALUES (?,?,?,?,?,?,?,?,?,?,NOW())`,
      [studentId, institute, signedDelta < 0 ? "deduct" : "deposit", "outro", absoluteAmount,
        before, after, description || `${kind} RFID`, transactionId, operatorId || null]
    );
    await connection.commit();
    return {
      transaction_id: transactionId, wallet_id: wallet.wallet_id, student_id: studentId,
      amount: absoluteAmount, currency, kind, balance_before: before, balance_after: after,
      receipt_number: receiptNumber, status: "posted", duplicate: false
    };
  } catch (error) {
    if (started) await connection.rollback();
    if (error?.code === "ER_DUP_ENTRY") {
      throw new WalletError("Idempotency key já utilizada.", 409, "IDEMPOTENCY_CONFLICT");
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function quickPayment(input) {
  return postWalletChange({ ...input, kind: "debit", areaId: input.areaId || null });
}

async function readerPayment({ institute, deviceCode, deviceSecret, rawTag, key }) {
  const connection = await getConnection();
  try {
    const [devices] = await connection.query(
      `SELECT d.*, a.fixed_amount, a.service_id, a.currency area_currency, a.allow_offline
         FROM eduall_payment_devices d
         LEFT JOIN eduall_payment_areas a ON a.area_id=d.area_id
          AND a.institute_code=d.institute_code AND a.active=1
        WHERE d.device_code=? ${institute ? "AND d.institute_code=?" : ""} AND d.active=1 LIMIT 1`,
      institute ? [deviceCode, institute] : [deviceCode]
    );
    if (!devices.length || !safeEqual(devices[0].secret_digest, digest(deviceSecret))) {
      throw new WalletError("Credenciais do leitor inválidas.", 401, "INVALID_READER");
    }
    await connection.query("UPDATE eduall_payment_devices SET last_seen_at=NOW() WHERE device_id=?", [devices[0].device_id]);
    const device = devices[0];
    if (!device.area_id || device.fixed_amount == null) {
      throw new WalletError("Leitor sem área fixa; utilize pagamento rápido.", 409, "QUICK_PAYMENT_REQUIRED");
    }
    return postWalletChange({
      institute: device.institute_code, rawTag, amount: device.fixed_amount, key, kind: "debit",
      areaId: device.area_id, deviceId: device.device_id, serviceId: device.service_id,
      currency: device.area_currency, description: `Pagamento RFID - ${device.name}`
    });
  } finally {
    connection.release();
  }
}

function verifyApproval(code) {
  const configured = process.env.RFID_REVERSAL_APPROVAL_TOKEN;
  if (!configured) throw new WalletError("Autorização de estorno não configurada.", 503, "APPROVAL_NOT_CONFIGURED");
  if (!code || !safeEqual(code, configured)) throw new WalletError("Autorização inválida.", 403, "APPROVAL_DENIED");
}

async function reverseTransaction(input) {
  verifyApproval(input.approval);
  const transaction = await getTransaction(input.institute, input.transactionId);
  return postWalletChange({
    ...input, rawTag: null, kind: "reversal", amount: transaction.amount,
    referenceTransactionId: input.transactionId, currency: transaction.currency,
    approval: digest(input.approval), description: input.description || `Estorno de ${input.transactionId}`
  });
}

async function adjustWallet(input) {
  verifyApproval(input.approval);
  const delta = Number(input.amount);
  if (!Number.isFinite(delta) || delta === 0) throw new WalletError("Ajuste inválido.", 422, "INVALID_ADJUSTMENT");
  return postWalletChange({
    ...input, rawTag: input.rawTag, kind: "adjustment",
    amount: delta, approval: digest(input.approval),
    description: input.description || "Ajuste autorizado"
  });
}

async function getTransaction(institute, transactionId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.query(
      `SELECT * FROM eduall_wallet_ledger WHERE institute_code=? AND transaction_id=? LIMIT 1`,
      [institute, transactionId]
    );
    if (!rows.length) throw new WalletError("Transação não encontrada.", 404, "TRANSACTION_NOT_FOUND");
    return rows[0];
  } finally {
    connection.release();
  }
}

async function queueOffline(input) {
  if (input.deviceCode && !input.deviceId) {
    const connection = await getConnection();
    try {
      const [rows] = await connection.query(
        `SELECT device_id,institute_code FROM eduall_payment_devices
          WHERE device_code=? AND secret_digest=? AND active=1 LIMIT 1`,
        [input.deviceCode, digest(input.deviceSecret)]
      );
      if (!rows.length) throw new WalletError("Credenciais do leitor inválidas.", 401, "INVALID_READER");
      input = { ...input, deviceId: rows[0].device_id, institute: rows[0].institute_code };
    } finally {
      connection.release();
    }
  }
  const connection = await getConnection();
  try {
    const [result] = await connection.query(
      `INSERT IGNORE INTO eduall_wallet_offline_events
        (institute_code,device_id,event_key,tag_last4,amount,event_time,reason,metadata_json,disposition)
       VALUES (?,?,?,?,?,?,? ,?,?)`,
      [input.institute, input.deviceId || null, idempotency(input.key),
        normalizeTag(input.rawTag).slice(-4), money(input.amount), input.eventTime || new Date(),
        input.reason || "Leitor offline", JSON.stringify({
          online: false, optimisticDebit: false,
          tagDigest: digest(`${input.institute}:${normalizeTag(input.rawTag)}`)
        }), "queued"]
    );
    return { accepted: Boolean(result.affectedRows), queued: Boolean(result.affectedRows),
      debited: false, disposition: result.affectedRows ? "queued" : "duplicate" };
  } finally {
    connection.release();
  }
}

module.exports = {
  WalletError, normalizeTag, digest, money, idempotency, quickPayment, readerPayment,
  reverseTransaction, adjustWallet, getTransaction, queueOffline,
  _setDatabaseProvider: provider => { databaseProvider = provider || getDB; }
};
