"use strict";

const { normalizeResponsePayload } = require("../i18n/messages");

function localizeResponses(req, res, next) {
  const json = res.json.bind(res);
  const send = typeof res.send === "function" ? res.send.bind(res) : null;
  res.json = function localizedJson(body) {
    return json(normalizeResponsePayload(req, body, Number(res.statusCode) || 200));
  };
  if (send) {
    res.send = function localizedSend(body) {
      if (typeof body === "string" && !/^\s*</.test(body)) {
        return res.json({ success: Number(res.statusCode) < 400, msg: body });
      }
      return send(body);
    };
  }
  return next();
}

module.exports = localizeResponses;
