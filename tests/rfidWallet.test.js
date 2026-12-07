"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
process.env.NODE_ENV = "test";
process.env.DB_HOST ||= "localhost";
process.env.DB_NAME ||= "test";
process.env.DB_USER ||= "test";
const wallet = require("../services/rfidWallet");

class MemoryDatabase {
  constructor() {
    this.student = { id: 7, name: "Aluno Teste", code: "A-7" };
    this.balance = 100;
    this.ledger = [];
    this.tags = new Map();
    this.walletId = 1;
    this.tail = Promise.resolve();
  }
  async getConnection() {
    const db = this;
    let releaseLock = null;
    return {
      async beginTransaction() {
        await new Promise(resolve => {
          const acquire = db.tail.then(resolve);
          db.tail = acquire.then(() => new Promise(unlock => { releaseLock = unlock; }));
        });
        this.snapshot = { balance: db.balance, ledger: db.ledger.map(row => ({ ...row })) };
      },
      async commit() { releaseLock?.(); releaseLock = null; },
      async rollback() {
        db.balance = this.snapshot.balance;
        db.ledger = this.snapshot.ledger;
        releaseLock?.(); releaseLock = null;
      },
      release() { releaseLock?.(); releaseLock = null; },
      async query(sql, params) {
        const q = sql.replace(/\s+/g, " ");
        if (q.includes("FROM eduall_payment_devices d")) {
          return [[{
            device_id: 9, device_code: "SIM-READER", institute_code: "TENANT", name: "Cantina",
            secret_digest: wallet.digest("reader-secret"), area_id: 4, fixed_amount: 25,
            service_id: 6, area_currency: "AOA", allow_offline: 0
          }]];
        }
        if (q.startsWith("UPDATE eduall_payment_devices SET last_seen_at")) return [{ affectedRows: 1 }];
        if (q.includes("FROM eduall_wallet_ledger WHERE institute_code=? AND idempotency_key=?")) {
          return [db.ledger.filter(row => row.institute_code === params[0] && row.idempotency_key === params[1])];
        }
        if (q.includes("JOIN eduall_students s ON s.ed_student_id=t.student_id")) {
          const found = db.tags.get(`${params[0]}:${params[1]}`);
          return [found ? [{ ...found, ed_student_name: db.student.name, ed_student_code: db.student.code }] : []];
        }
        if (q.includes("FROM eduall_students") && q.includes("ed_student_rfid_code")) {
          return [params[1] === "TAG-001" ? [{ student_id: db.student.id, ed_student_name: db.student.name, ed_student_code: db.student.code }] : []];
        }
        if (q.includes("INSERT INTO eduall_wallet_tags")) {
          const tag = { tag_id: 3, student_id: params[1] };
          db.tags.set(`${params[0]}:${params[2]}`, tag);
          return [{ insertId: 3 }];
        }
        if (q.includes("INSERT INTO eduall_student_balance") || q.includes("INSERT INTO eduall_wallet_accounts")) return [{ insertId: 1 }];
        if (q.includes("FROM eduall_student_balance b")) {
          return [[{ sb_balance: db.balance, sb_currency: "AOA", wallet_id: db.walletId, status: "active" }]];
        }
        if (q.startsWith("UPDATE eduall_student_balance SET")) {
          db.balance = Number(params[0]); return [{ affectedRows: 1 }];
        }
        if (q.includes("SELECT * FROM eduall_wallet_ledger")) {
          return [db.ledger.filter(row => row.institute_code === params[0] && row.transaction_id === params[1])];
        }
        if (q.startsWith("INSERT INTO eduall_wallet_ledger")) {
          db.ledger.push({
            transaction_id: params[0], institute_code: params[1], wallet_id: params[2],
            idempotency_key: params[3], student_id: params[4], tag_id: params[5],
            kind: params[9], status: "posted", amount: params[10], currency: params[11],
            balance_before: params[12], balance_after: params[13], receipt_number: params[15],
            metadata_json: params[19]
          });
          return [{ insertId: 1 }];
        }
        if (q.startsWith("UPDATE eduall_wallet_ledger SET status='reversed'")) {
          const row = db.ledger.find(item => item.transaction_id === params[1]);
          if (row) row.status = "reversed";
          return [{ affectedRows: row ? 1 : 0 }];
        }
        if (q.includes("INSERT INTO eduall_student_balance_logs")) return [{ insertId: 1 }];
        if (q.includes("INSERT IGNORE INTO eduall_wallet_offline_events")) return [{ affectedRows: 1 }];
        throw new Error(`Unexpected test query: ${q}`);
      }
    };
  }
}

function setup() {
  const database = new MemoryDatabase();
  wallet._setDatabaseProvider(async () => database);
  return database;
}

test.afterEach(() => wallet._setDatabaseProvider(null));

test("concurrent RFID debits cannot spend the same balance twice", async () => {
  const database = setup();
  database.balance = 70;
  const results = await Promise.allSettled([
    wallet.quickPayment({ institute: "TENANT", rawTag: "TAG-001", amount: 50, currency: "AOA", key: "charge-1" }),
    wallet.quickPayment({ institute: "TENANT", rawTag: "TAG-001", amount: 50, currency: "AOA", key: "charge-2" })
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const failure = results.find(result => result.status === "rejected").reason;
  assert.equal(failure.code, "INSUFFICIENT_BALANCE");
  assert.equal(database.balance, 20);
  assert.equal(database.ledger.length, 1);
});

test("reusing an idempotency key returns the original transaction", async () => {
  const database = setup();
  const request = { institute: "TENANT", rawTag: "TAG-001", amount: 12, currency: "AOA", key: "same-request" };
  const [first, second] = await Promise.all([wallet.quickPayment(request), wallet.quickPayment(request)]);
  assert.equal(second.duplicate || first.duplicate, true);
  assert.equal(database.balance, 88);
  assert.equal(database.ledger.length, 1);
  assert.equal(first.transaction_id || second.transaction_id, database.ledger[0].transaction_id);
});

test("authorized reversal restores funds once and audits reference", async () => {
  const database = setup();
  process.env.RFID_REVERSAL_APPROVAL_TOKEN = "secure-test-approval";
  const debit = await wallet.quickPayment({
    institute: "TENANT", rawTag: "TAG-001", amount: 40, currency: "AOA", key: "debit"
  });
  const reverse = await wallet.reverseTransaction({
    institute: "TENANT", transactionId: debit.transaction_id, key: "reverse",
    approval: process.env.RFID_REVERSAL_APPROVAL_TOKEN, description: "Teste autorizado"
  });
  assert.equal(reverse.kind, "reversal");
  assert.equal(database.balance, 100);
  assert.equal(database.ledger.find(row => row.transaction_id === debit.transaction_id).status, "reversed");
  await assert.rejects(() => wallet.reverseTransaction({
    institute: "TENANT", transactionId: debit.transaction_id, key: "reverse-2",
    approval: process.env.RFID_REVERSAL_APPROVAL_TOKEN
  }), error => error.code === "ALREADY_REVERSED");
  delete process.env.RFID_REVERSAL_APPROVAL_TOKEN;
});

test("offline events are queued without changing wallet balance", async () => {
  const database = setup();
  const result = await wallet.queueOffline({
    institute: "TENANT", rawTag: "TAG-001", amount: 15, key: "offline-1", deviceId: 2
  });
  assert.equal(result.debited, false);
  assert.equal(result.queued, true);
  assert.equal(database.balance, 100);
  assert.equal(database.ledger.length, 0);
});

test("insufficient balance policy blocks by default", async () => {
  setup();
  await assert.rejects(() => wallet.quickPayment({
    institute: "TENANT", rawTag: "TAG-001", amount: 101, currency: "AOA", key: "too-much"
  }), error => error.code === "INSUFFICIENT_BALANCE");
});

test("idempotency key cannot be reused for a different payload", async () => {
  setup();
  await wallet.quickPayment({
    institute: "TENANT", rawTag: "TAG-001", amount: 10, currency: "AOA", key: "collision"
  });
  await assert.rejects(() => wallet.quickPayment({
    institute: "TENANT", rawTag: "TAG-001", amount: 11, currency: "AOA", key: "collision"
  }), error => error.code === "IDEMPOTENCY_CONFLICT");
});

test("reader simulation uses server-side fixed area amount", async () => {
  const database = setup();
  const result = await wallet.readerPayment({
    deviceCode: "SIM-READER", deviceSecret: "reader-secret",
    rawTag: "TAG-001", key: "reader-event-1"
  });
  assert.equal(result.amount, 25);
  assert.equal(result.balance_after, 75);
  assert.equal(database.balance, 75);
  assert.match(result.receipt_number, /^WAL-/);
});
