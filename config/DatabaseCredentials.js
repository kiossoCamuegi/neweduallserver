const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const user = process.env.DB_USER || process.env.DB_USERNAME;
const requiredKeys = ["DB_HOST", "DB_NAME"];
const missing = requiredKeys.filter((key) => !String(process.env[key] || "").trim());
if (!String(user || "").trim()) missing.push("DB_USER ou DB_USERNAME");

if (missing.length) {
  throw new Error(`Variáveis de base de dados em falta: ${missing.join(", ")}`);
}

const dbConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user,
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME,
};

module.exports = dbConfig;
