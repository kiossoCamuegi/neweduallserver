const REQUIRED_DB_FIELDS = ["host", "user", "password", "database"];

function getVideosConfiguration(env = process.env) {
  const dbOptions = {
    host: env.VIDEOS_DB_HOST,
    user: env.VIDEOS_DB_USER,
    password: env.VIDEOS_DB_PASSWORD,
    database: env.VIDEOS_DB_NAME,
    port: Number(env.VIDEOS_DB_PORT || 3306),
    connectionLimit: Number(env.VIDEOS_DB_CONNECTION_LIMIT || 10),
    charset: "utf8mb4",
  };
  const errors = REQUIRED_DB_FIELDS
    .filter((field) => !dbOptions[field])
    .map((field) => `VIDEOS_DB_${field === "database" ? "NAME" : field.toUpperCase()}`);

  const sessionSecret = env.SESSION_SECRET;
  if (!sessionSecret || sessionSecret.length < 32) {
    errors.push("SESSION_SECRET (at least 32 characters)");
  }
  if (!env.APP_CLIENT_URL) errors.push("APP_CLIENT_URL");

  return { dbOptions, sessionSecret, errors };
}

module.exports = { getVideosConfiguration };
