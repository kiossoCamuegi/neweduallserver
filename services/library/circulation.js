"use strict";

const { getDB } = require("../../config/Database");

class LibraryConflictError extends Error {
  constructor(message, status = 409, code = "LIBRARY_CONFLICT") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function createLoan({ institute, registeredBy, userId, bookId, exemplarId, loanDate, returnDate, renewalsAllowed = 1, notes = null, fineAmount = 0 }) {
  const db = await getDB();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [userRows] = await connection.query(
      `SELECT u.ed_user_account_id
         FROM eduall_user_accounts u
         INNER JOIN eduall_library_access la
                 ON la.ed_library_access_user_id = u.ed_user_account_id
                AND la.ed_library_access_institute_code = ?
                AND la.ed_library_access_deleted = 0
        WHERE u.ed_user_account_id = ? AND u.ed_user_account_deleted = 0
        LIMIT 1`,
      [institute, userId]
    );
    if (!userRows.length) throw new LibraryConflictError("Utilizador não encontrado nesta instituição.", 403, "LIBRARY_READER_NOT_FOUND");

    const [[loanLimitRows], [finesRows]] = await Promise.all([
      connection.query(
        `SELECT COUNT(*) AS total FROM eduall_library_loans
          WHERE ed_loan_user_id = ? AND ed_loan_institute_code = ?
            AND ed_loan_deleted = 0
            AND ed_loan_status IN ('em_curso','atrasado','renovado')`,
        [userId, institute]
      ),
      connection.query(
        `SELECT COUNT(*) AS total FROM eduall_library_fines
          WHERE ed_fine_user_id = ? AND ed_fine_institute_code = ?
            AND ed_fine_deleted = 0 AND ed_fine_paid = 0`,
        [userId, institute]
      ),
    ]);
    if (finesRows[0]?.total > 0) throw new LibraryConflictError("Regularize as multas pendentes antes de solicitar um empréstimo.");
    if (loanLimitRows[0]?.total >= 3) throw new LibraryConflictError("Foi atingido o limite de empréstimos ativos.");

    const [copies] = exemplarId
      ? await connection.query(
          `SELECT ed_exemplar_id, ed_exemplar_book_id
             FROM eduall_library_exemplares
            WHERE ed_exemplar_id = ? AND ed_exemplar_institute_code = ?
              AND ed_exemplar_deleted = 0 AND ed_exemplar_status = 'disponivel'
            LIMIT 1 FOR UPDATE`,
          [exemplarId, institute]
        )
      : await connection.query(
          `SELECT ed_exemplar_id, ed_exemplar_book_id
             FROM eduall_library_exemplares
            WHERE ed_exemplar_book_id = ? AND ed_exemplar_institute_code = ?
              AND ed_exemplar_deleted = 0 AND ed_exemplar_status = 'disponivel'
            ORDER BY ed_exemplar_id LIMIT 1 FOR UPDATE`,
          [bookId, institute]
        );
    if (!copies.length) throw new LibraryConflictError("Não existe exemplar disponível para este livro.", 409, "LIBRARY_COPY_UNAVAILABLE");

    const copyId = copies[0].ed_exemplar_id;
    const [result] = await connection.query(
      `INSERT INTO eduall_library_loans (
         ed_loan_user_id, ed_loan_exemplar_id, ed_loan_date, ed_loan_limit_date,
         ed_loan_status, ed_loan_renewals_allowed, ed_loan_renewals_count,
         ed_loan_notes, ed_loan_fine_amount, ed_loan_registered_by,
         ed_loan_institute_code
       ) VALUES (?, ?, ?, ?, 'em_curso', ?, 0, ?, ?, ?, ?)`,
      [userId, copyId, loanDate, returnDate, renewalsAllowed, notes, fineAmount, registeredBy, institute]
    );
    await connection.query(
      `UPDATE eduall_library_exemplares
          SET ed_exemplar_status = 'emprestado'
        WHERE ed_exemplar_id = ? AND ed_exemplar_institute_code = ?`,
      [copyId, institute]
    );
    await connection.commit();
    return { insertId: result.insertId, exemplarId: copyId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function returnLoan({ institute, loanId, returnNotes = null }) {
  const db = await getDB();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT ed_loan_id, ed_loan_user_id, ed_loan_exemplar_id, ed_loan_status,
              ed_loan_limit_date, ed_loan_fine_amount
         FROM eduall_library_loans
        WHERE ed_loan_id = ? AND ed_loan_institute_code = ? AND ed_loan_deleted = 0
        FOR UPDATE`,
      [loanId, institute]
    );
    if (!rows.length) throw new LibraryConflictError("Empréstimo não encontrado.", 404, "LIBRARY_LOAN_NOT_FOUND");
    if (rows[0].ed_loan_status === "devolvido") throw new LibraryConflictError("Este empréstimo já foi devolvido.");
    const loan = rows[0];
    const now = new Date();
    const returnDate = now.toISOString().slice(0, 10);
    const wasLate = returnDate > new Date(loan.ed_loan_limit_date).toISOString().slice(0, 10);
    const fineAmount = Number(loan.ed_loan_fine_amount) || 0;
    await connection.query(
      `UPDATE eduall_library_loans
          SET ed_loan_status = 'devolvido', ed_loan_return_date = NOW(),
              ed_loan_return_notes = ?, ed_loan_was_late = ?
        WHERE ed_loan_id = ? AND ed_loan_institute_code = ?`,
      [returnNotes, wasLate ? 1 : 0, loanId, institute]
    );
    await connection.query(
      `UPDATE eduall_library_exemplares SET ed_exemplar_status = 'disponivel'
        WHERE ed_exemplar_id = ? AND ed_exemplar_institute_code = ?`,
      [loan.ed_loan_exemplar_id, institute]
    );
    if (wasLate && fineAmount > 0) {
      await connection.query(
        `INSERT INTO eduall_library_fines
          (ed_fine_user_id, ed_fine_loan_id, ed_fine_amount, ed_fine_reason,
           ed_fine_status, ed_fine_paid, ed_fine_deleted, ed_fine_institute_code, ed_fine_date)
         VALUES (?, ?, ?, ?, 'pendente', 0, 0, ?, NOW())`,
        [loan.ed_loan_user_id, loanId, fineAmount, `Devolução em atraso do empréstimo EMP-${String(loanId).padStart(4, "0")}`, institute]
      );
    }
    await connection.commit();
    return { wasLate, fineAmount: wasLate ? fineAmount : 0, exemplarId: loan.ed_loan_exemplar_id };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { LibraryConflictError, createLoan, returnLoan };
