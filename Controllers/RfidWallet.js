"use strict";

const crypto = require("crypto");
const { getDB } = require("../config/Database");
const { RegisterAuditAction } = require("./Auditory");
const wallet = require("../services/rfidWallet");

const tenant = req => String(req.session?.user?.eduall_user_session_curentinstitute || req.tenant?.instituteCode || "").trim();
const user = req => req.session?.user?.eduall_user_session_id || null;
const sendError = (res, error) => {
  if (error instanceof wallet.WalletError) return res.status(error.status).json({
    success: false, code: error.code, msg: error.message, ...error.details
  });
  console.error("[RFID-WALLET]", error.code || "UNEXPECTED_ERROR");
  return res.status(500).json({ success: false, code: "WALLET_INTERNAL_ERROR", msg: "Não foi possível concluir a operação." });
};
async function audit(req, description) {
  try {
    await RegisterAuditAction({ session: req.session, action: 1, form: "Pagamentos RFID", description });
  } catch (_) { /* The immutable wallet ledger remains the financial audit record. */ }
}

async function ListAreas(req, res) {
  try {
    const db = await getDB();
    const [rows] = await db.query(
      `SELECT * FROM eduall_payment_areas WHERE institute_code=? ORDER BY active DESC, name`,
      [tenant(req)]
    );
    return res.json(rows);
  } catch (error) { return sendError(res, error); }
}

async function SaveArea(req, res) {
  try {
    const { area_id: bodyAreaId, name, service_id = null, fixed_amount, currency = "AOA", active = 1 } = req.body;
    const area_id = bodyAreaId || req.params.areaId;
    if (!String(name || "").trim()) throw new wallet.WalletError("Nome da área obrigatório.", 422);
    const amount = wallet.money(fixed_amount);
    const db = await getDB();
    const values = [String(name).trim(), service_id || null, amount, String(currency).toUpperCase(), active ? 1 : 0, tenant(req)];
    if (area_id) {
      await db.query(`UPDATE eduall_payment_areas SET name=?,service_id=?,fixed_amount=?,currency=?,active=?,
        updated_at=NOW() WHERE area_id=? AND institute_code=?`, [...values.slice(0, 5), area_id, tenant(req)]);
      await audit(req, `Atualizou área de pagamento #${area_id}`);
      return res.json({ success: true, area_id: Number(area_id) });
    }
    const [result] = await db.query(
      `INSERT INTO eduall_payment_areas
        (name,service_id,fixed_amount,currency,active,institute_code,created_by)
       VALUES (?,?,?,?,?,?,?)`,
      [...values, user(req)]
    );
    await audit(req, `Criou área de pagamento ${name}`);
    return res.status(201).json({ success: true, area_id: result.insertId });
  } catch (error) { return sendError(res, error); }
}

async function RegisterDevice(req, res) {
  try {
    const { name, area_id = null } = req.body;
    if (!String(name || "").trim()) throw new wallet.WalletError("Nome do dispositivo obrigatório.", 422);
    const secret = crypto.randomBytes(24).toString("base64url");
    const code = `RFID-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const db = await getDB();
    const [result] = await db.query(
      `INSERT INTO eduall_payment_devices
        (institute_code,device_code,name,secret_digest,area_id,created_by)
       VALUES (?,?,?,?,?,?)`,
      [tenant(req), code, String(name).trim(), wallet.digest(secret), area_id || null, user(req)]
    );
    await audit(req, `Registou leitor ${code}`);
    return res.status(201).json({ success: true, device_id: result.insertId, device_code: code, device_secret: secret });
  } catch (error) { return sendError(res, error); }
}

async function ListDevices(req, res) {
  try {
    const db = await getDB();
    const [rows] = await db.query(
      `SELECT d.device_id,d.device_code,d.name,d.area_id,d.active,d.last_seen_at,a.name area_name
         FROM eduall_payment_devices d
         LEFT JOIN eduall_payment_areas a ON a.area_id=d.area_id AND a.institute_code=d.institute_code
        WHERE d.institute_code=? ORDER BY d.created_at DESC`,
      [tenant(req)]
    );
    return res.json(rows);
  } catch (error) { return sendError(res, error); }
}

async function AssignTag(req, res) {
  try {
    const { student_id, tag } = req.body;
    const normalized = wallet.normalizeTag(tag);
    if (!student_id || !normalized) throw new wallet.WalletError("Aluno e RFID obrigatórios.", 422);
    const institute = tenant(req);
    const connection = await (await getDB()).getConnection();
    try {
      await connection.beginTransaction();
      const [students] = await connection.query(
        `SELECT ed_student_id FROM eduall_students
          WHERE ed_student_id=? AND ed_student_institute_code=? AND ed_student_deleted=0 FOR UPDATE`,
        [student_id, institute]
      );
      if (!students.length) throw new wallet.WalletError("Aluno não encontrado.", 404, "STUDENT_NOT_FOUND");
      const tagDigest = wallet.digest(`${institute}:${normalized}`);
      const [existing] = await connection.query(
        `SELECT student_id FROM eduall_wallet_tags WHERE institute_code=? AND tag_digest=? AND status='active' FOR UPDATE`,
        [institute, tagDigest]
      );
      if (existing.length && Number(existing[0].student_id) !== Number(student_id)) {
        throw new wallet.WalletError("RFID já atribuído a outro aluno.", 409, "TAG_IN_USE");
      }
      const [legacyOwner] = await connection.query(
        `SELECT ed_student_id AS owner_id FROM eduall_students
          WHERE ed_student_institute_code=? AND ed_student_rfid_code=? AND ed_student_deleted=0
            AND ed_student_id<>? LIMIT 1`,
        [institute, normalized, student_id]
      );
      const [employeeOwner] = await connection.query(
        `SELECT ed_employee_id FROM eduall_employees
          WHERE ed_employee_institute_code=? AND ed_employee_rfid_code=? AND ed_employee_deleted=0 LIMIT 1`,
        [institute, normalized]
      );
      if (legacyOwner.length || employeeOwner.length) {
        throw new wallet.WalletError("RFID já está associado a outra identidade.", 409, "TAG_IN_USE");
      }
      await connection.query(
        `UPDATE eduall_wallet_tags SET status='retired',retired_at=NOW()
          WHERE institute_code=? AND student_id=? AND status='active' AND tag_digest<>?`,
        [institute, student_id, tagDigest]
      );
      await connection.query(
        `INSERT INTO eduall_wallet_tags
          (institute_code,student_id,tag_digest,tag_last4,status,created_by)
         VALUES (?,?,?,?, 'active',?)
         ON DUPLICATE KEY UPDATE student_id=VALUES(student_id),status='active',retired_at=NULL`,
        [institute, student_id, tagDigest, normalized.slice(-4), user(req)]
      );
      await connection.query(
        `UPDATE eduall_students SET ed_student_rfid_code=?
          WHERE ed_student_id=? AND ed_student_institute_code=?`,
        [normalized, student_id, institute]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    await audit(req, `Atribuiu RFID ao aluno #${student_id}`);
    return res.json({ success: true, tag_last4: normalized.slice(-4) });
  } catch (error) { return sendError(res, error); }
}

async function LookupTag(req, res) {
  try {
    const institute = tenant(req);
    const normalized = wallet.normalizeTag(req.params.tag);
    const db = await getDB();
    const [rows] = await db.query(
      `SELECT s.ed_student_id student_id,s.ed_student_name,s.ed_student_code,
              COALESCE(b.sb_balance,0) balance,COALESCE(b.sb_currency,'AOA') currency
         FROM eduall_wallet_tags t
         JOIN eduall_students s ON s.ed_student_id=t.student_id
          AND s.ed_student_institute_code=t.institute_code AND s.ed_student_deleted=0
         LEFT JOIN eduall_student_balance b ON b.sb_student_id=s.ed_student_id
          AND b.sb_institute_code=s.ed_student_institute_code
        WHERE t.institute_code=? AND t.tag_digest=? AND t.status='active' LIMIT 1`,
      [institute, wallet.digest(`${institute}:${normalized}`)]
    );
    if (!rows.length) return res.status(404).json({ success: false, code: "TAG_NOT_FOUND", msg: "RFID não associado." });
    return res.json(rows[0]);
  } catch (error) { return sendError(res, error); }
}

async function QuickPayment(req, res) {
  try {
    const result = await wallet.quickPayment({
      institute: tenant(req), rawTag: req.body.tag, amount: req.body.amount, currency: req.body.currency || "AOA",
      serviceId: req.body.service_id, areaId: req.body.area_id || null, operatorId: user(req),
      description: req.body.description, key: req.get("X-Idempotency-Key")
    });
    await audit(req, `Pagamento RFID ${result.transaction_id} (${result.duplicate ? "duplicado" : "novo"})`);
    return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result, paid_with_balance: true });
  } catch (error) { return sendError(res, error); }
}

async function ReaderPayment(req, res) {
  try {
    const result = await wallet.readerPayment({
      institute: req.get("X-Tenant-Code") || null,
      deviceCode: req.get("X-RFID-Device-Code") || req.body.device_code,
      deviceSecret: req.get("X-RFID-Device-Secret") || req.body.device_secret,
      rawTag: req.body.tag, key: req.get("X-Idempotency-Key") || req.body.idempotency_key
    });
    return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result, paid_with_balance: true });
  } catch (error) { return sendError(res, error); }
}

async function OfflineEvent(req, res) {
  try {
    const result = await wallet.queueOffline({
      deviceCode: req.get("X-RFID-Device-Code") || req.body.device_code,
      deviceSecret: req.get("X-RFID-Device-Secret") || req.body.device_secret,
      rawTag: req.body.tag, amount: req.body.amount, eventTime: req.body.event_time,
      reason: req.body.reason, key: req.get("X-Idempotency-Key") || req.body.event_key
    });
    return res.status(202).json({ success: true, ...result });
  } catch (error) { return sendError(res, error); }
}

async function Reverse(req, res) {
  try {
    if (!String(req.body.reason || "").trim()) {
      throw new wallet.WalletError("Motivo do estorno obrigatório.", 422, "REVERSAL_REASON_REQUIRED");
    }
    const result = await wallet.reverseTransaction({
      institute: tenant(req), transactionId: req.params.transactionId, operatorId: user(req),
      approval: req.get("X-Wallet-Approval") || req.body.approval,
      description: req.body.reason, key: req.get("X-Idempotency-Key")
    });
    await audit(req, `Estorno autorizado da transação #${req.params.transactionId}: ${result.transaction_id}`);
    return res.status(201).json({ success: true, ...result });
  } catch (error) { return sendError(res, error); }
}

async function Adjust(req, res) {
  try {
    if (!String(req.body.reason || "").trim()) {
      throw new wallet.WalletError("Motivo do ajuste obrigatório.", 422, "ADJUSTMENT_REASON_REQUIRED");
    }
    const result = await wallet.adjustWallet({
      institute: tenant(req), rawTag: req.body.tag, amount: req.body.amount, currency: req.body.currency || "AOA",
      operatorId: user(req), approval: req.get("X-Wallet-Approval") || req.body.approval,
      description: req.body.reason, key: req.get("X-Idempotency-Key")
    });
    await audit(req, `Ajuste autorizado ${result.transaction_id}: ${req.body.amount}`);
    return res.status(201).json({ success: true, ...result });
  } catch (error) { return sendError(res, error); }
}

async function ListTransactions(req, res) {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const db = await getDB();
    const [rows] = await db.query(
      `SELECT l.*,t.tag_last4,s.ed_student_name,s.ed_student_code
         FROM eduall_wallet_ledger l
         LEFT JOIN eduall_wallet_tags t ON t.tag_id=l.tag_id
         LEFT JOIN eduall_students s ON s.ed_student_id=l.student_id
          AND s.ed_student_institute_code=l.institute_code
        WHERE l.institute_code=? ORDER BY l.created_at DESC LIMIT ?`,
      [tenant(req), limit]
    );
    return res.json(rows);
  } catch (error) { return sendError(res, error); }
}

async function Receipt(req, res) {
  try {
    const transaction = await wallet.getTransaction(tenant(req), req.params.transactionId);
    if (transaction.kind !== "debit") {
      throw new wallet.WalletError("O movimento não é um comprovativo de pagamento.", 409, "NOT_A_PAYMENT");
    }
    return res.json({
      success: true,
      receipt_number: transaction.receipt_number,
      transaction_id: transaction.transaction_id,
      student_id: transaction.student_id,
      amount: transaction.amount,
      currency: transaction.currency,
      payment_method: "balance",
      payment_note: "pago com saldo",
      issued_at: transaction.created_at,
      status: transaction.status
    });
  } catch (error) { return sendError(res, error); }
}

module.exports = {
  ListAreas, SaveArea, RegisterDevice, ListDevices, AssignTag, LookupTag, QuickPayment,
  ReaderPayment, OfflineEvent, Reverse, Adjust, ListTransactions, Receipt
};
