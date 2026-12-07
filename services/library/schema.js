"use strict";

const TABLES = {
  eduall_library_bookcases: [
    ["ed_library_bookcase_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_library_bookcase_name", "VARCHAR(255) NOT NULL"],
    ["ed_library_bookcase_color", "VARCHAR(64) NULL"],
    ["ed_library_bookcase_order", "INT NOT NULL DEFAULT 0"],
    ["ed_library_bookcase_status", "TINYINT NOT NULL DEFAULT 1"],
    ["ed_library_bookcase_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_library_bookcase_institute_code", "VARCHAR(255) NOT NULL"],
    ["ed_library_bookcase_registerDate", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
  ],
  eduall_library_exemplares: [
    ["ed_exemplar_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_exemplar_code", "VARCHAR(64) NOT NULL"],
    ["ed_exemplar_book_id", "INT NOT NULL"],
    ["ed_exemplar_barcode", "VARCHAR(191) NULL"],
    ["ed_exemplar_rfid", "VARCHAR(191) NULL"],
    ["ed_exemplar_qr_token", "VARCHAR(191) NOT NULL"],
    ["ed_exemplar_qr_image", "LONGTEXT NULL"],
    ["ed_exemplar_rack_id", "INT NULL"],
    ["ed_exemplar_condition", "VARCHAR(32) NOT NULL DEFAULT 'bom'"],
    ["ed_exemplar_acquisition_date", "DATE NULL"],
    ["ed_exemplar_acquisition_price", "DECIMAL(12,2) NULL"],
    ["ed_exemplar_notes", "TEXT NULL"],
    ["ed_exemplar_status", "VARCHAR(32) NOT NULL DEFAULT 'disponivel'"],
    ["ed_exemplar_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_exemplar_institute_code", "VARCHAR(255) NOT NULL"],
    ["ed_exemplar_registerDate", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
  ],
  eduall_library_loans: [
    ["ed_loan_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_loan_user_id", "INT NOT NULL"],
    ["ed_loan_exemplar_id", "INT NOT NULL"],
    ["ed_loan_date", "DATE NOT NULL"],
    ["ed_loan_limit_date", "DATE NOT NULL"],
    ["ed_loan_return_date", "DATETIME NULL"],
    ["ed_loan_status", "VARCHAR(32) NOT NULL DEFAULT 'em_curso'"],
    ["ed_loan_renewals_allowed", "INT NOT NULL DEFAULT 1"],
    ["ed_loan_renewals_count", "INT NOT NULL DEFAULT 0"],
    ["ed_loan_notes", "TEXT NULL"],
    ["ed_loan_return_notes", "TEXT NULL"],
    ["ed_loan_was_late", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_loan_auto_returned", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_loan_fine_amount", "DECIMAL(12,2) NOT NULL DEFAULT 0"],
    ["ed_loan_registered_by", "INT NULL"],
    ["ed_loan_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_loan_institute_code", "VARCHAR(255) NOT NULL"],
    ["ed_loan_registerDate", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
  ],
  eduall_library_reservations: [
    ["ed_reservation_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_reservation_user_id", "INT NOT NULL"],
    ["ed_reservation_book_id", "INT NOT NULL"],
    ["ed_reservation_exemplar_id", "INT NULL"],
    ["ed_reservation_date", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
    ["ed_reservation_expiry_date", "DATE NULL"],
    ["ed_reservation_status", "VARCHAR(32) NOT NULL DEFAULT 'pendente'"],
    ["ed_reservation_notes", "TEXT NULL"],
    ["ed_reservation_confirm_notes", "TEXT NULL"],
    ["ed_reservation_confirmed_at", "DATETIME NULL"],
    ["ed_reservation_registered_by", "INT NULL"],
    ["ed_reservation_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_reservation_institute_code", "VARCHAR(255) NOT NULL"],
  ],
  eduall_library_fines: [
    ["ed_fine_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_fine_user_id", "INT NOT NULL"],
    ["ed_fine_loan_id", "INT NULL"],
    ["ed_fine_amount", "DECIMAL(12,2) NOT NULL DEFAULT 0"],
    ["ed_fine_reason", "TEXT NULL"],
    ["ed_fine_status", "VARCHAR(32) NOT NULL DEFAULT 'pendente'"],
    ["ed_fine_paid", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_fine_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_fine_institute_code", "VARCHAR(255) NOT NULL"],
    ["ed_fine_date", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
  ],
  eduall_library_rfid_antennas: [
    ["ed_rfid_antenna_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_rfid_antenna_name", "VARCHAR(255) NOT NULL"],
    ["ed_rfid_antenna_zone", "VARCHAR(255) NULL"],
    ["ed_rfid_antenna_floor", "VARCHAR(255) NULL"],
    ["ed_rfid_antenna_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_rfid_antenna_institute_code", "VARCHAR(255) NOT NULL"],
  ],
  eduall_library_rfid_movements: [
    ["ed_rfid_movement_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_rfid_movement_exemplar_id", "INT NOT NULL"],
    ["ed_rfid_movement_antenna_id", "INT NULL"],
    ["ed_rfid_movement_event_type", "VARCHAR(32) NOT NULL"],
    ["ed_rfid_movement_user_id", "INT NULL"],
    ["ed_rfid_movement_auto_return", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_rfid_movement_is_anomaly", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_rfid_movement_resolved", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_rfid_movement_notes", "TEXT NULL"],
    ["ed_rfid_movement_detected_at", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
    ["ed_rfid_movement_deleted", "TINYINT NOT NULL DEFAULT 0"],
    ["ed_rfid_movement_institute_code", "VARCHAR(255) NOT NULL"],
  ],
  eduall_library_reservation_history: [
    ["ed_reservation_history_id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY"],
    ["ed_reservation_id", "INT NOT NULL"],
    ["ed_reservation_user_id", "INT NOT NULL"],
    ["ed_reservation_book_id", "INT NOT NULL"],
    ["ed_reservation_status", "VARCHAR(32) NOT NULL"],
    ["ed_reservation_history_date", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
    ["ed_reservation_institute_code", "VARCHAR(255) NOT NULL"],
  ],
};

const ADDITIVE_COLUMNS = {
  eduall_library_books: [
    ["ed_library_book_order", "INT NOT NULL DEFAULT 0"],
    ["ed_library_book_category", "INT NULL"],
  ],
  eduall_library_racks: [
    ["ed_library_rack_bookcase_id", "INT NULL"],
    ["ed_library_rack_order", "INT NOT NULL DEFAULT 0"],
  ],
};

let ready;
let checkedAt = 0;
const CHECK_INTERVAL = 10 * 60 * 1000;

async function inspectSchema(connection) {
  const [rows] = await connection.query(
    `SELECT TABLE_NAME, COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME LIKE 'eduall_library_%'`
  );
  return rows.reduce((schema, row) => {
    if (!schema[row.TABLE_NAME]) schema[row.TABLE_NAME] = new Set();
    schema[row.TABLE_NAME].add(row.COLUMN_NAME);
    return schema;
  }, {});
}

async function reconcileLibrarySchema() {
  if (ready) return ready;
  ready = (async () => {
    const { DATABASE } = require("../../config/Database");
    const connection = await DATABASE.getConnection();
    try {
      const schema = await inspectSchema(connection);
      for (const [table, columns] of Object.entries(TABLES)) {
        if (!schema[table]) {
          const definitions = columns.map(([name, type]) => `\`${name}\` ${type}`).join(", ");
          await connection.query(
            `CREATE TABLE IF NOT EXISTS \`${table}\` (${definitions})
             ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
          );
          schema[table] = new Set(columns.map(([name]) => name));
        }
        for (const [column, type] of [...(ADDITIVE_COLUMNS[table] || []), ...columns]) {
          if (!schema[table].has(column) && !/PRIMARY KEY/.test(type)) {
            await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${type}`);
            schema[table].add(column);
          }
        }
      }
      for (const [table, columns] of Object.entries(ADDITIVE_COLUMNS)) {
        if (!schema[table]) continue;
        for (const [column, type] of columns) {
          if (!schema[table].has(column)) {
            await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${type}`);
            schema[table].add(column);
          }
        }
      }
      checkedAt = Date.now();
      return Object.fromEntries(Object.entries(schema).map(([name, cols]) => [name, [...cols]]));
    } finally {
      connection.release();
    }
  })();
  try {
    return await ready;
  } catch (error) {
    ready = null;
    throw error;
  }
}

async function ensureLibrarySchema(req, res, next) {
  if (checkedAt && Date.now() - checkedAt < CHECK_INTERVAL) return next();
  try {
    await reconcileLibrarySchema();
    return next();
  } catch (error) {
    return res.status(503).json({
      success: false,
      code: "LIBRARY_SCHEMA_UNAVAILABLE",
      message: "O módulo de biblioteca não está preparado. Contacte a administração.",
    });
  }
}

module.exports = {
  TABLES,
  ADDITIVE_COLUMNS,
  inspectSchema,
  reconcileLibrarySchema,
  ensureLibrarySchema,
};
