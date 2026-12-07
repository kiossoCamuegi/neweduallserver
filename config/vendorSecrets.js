function configurationError(code, message) {
  const error = new Error(message);
  error.code = code;
  error.status = 503;
  return error;
}

function requireVendusCryptoConfiguration(env = process.env) {
  if (!/^[a-f0-9]{64}$/i.test(env.CRYPTO_SECRET_KEY || "")) {
    throw configurationError(
      "VENDUS_CONFIGURATION_ERROR",
      "CRYPTO_SECRET_KEY é obrigatória e deve conter 64 caracteres hexadecimais"
    );
  }
  if (!/^[a-f0-9]{32}$/i.test(env.CRYPTO_IV || "")) {
    throw configurationError(
      "VENDUS_CONFIGURATION_ERROR",
      "CRYPTO_IV é obrigatório e deve conter 32 caracteres hexadecimais"
    );
  }
  return { key: env.CRYPTO_SECRET_KEY, iv: env.CRYPTO_IV };
}

function requireFactplusApiKey(env = process.env) {
  const apiKey = env.FACTPLUS_API_KEY?.trim();
  if (!apiKey) {
    throw configurationError(
      "FACTPLUS_CONFIGURATION_ERROR",
      "FACTPLUS_API_KEY é obrigatório"
    );
  }
  return apiKey;
}

module.exports = {
  requireFactplusApiKey,
  requireVendusCryptoConfiguration,
};
