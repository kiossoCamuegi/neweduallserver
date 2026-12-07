"use strict";

const publicPolicies = require("../config/publicRoutePolicies.json");

function escapePattern(pathTemplate) {
  return pathTemplate
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) return "[^/]+";
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
}

const publicMatchers = Object.entries(publicPolicies).map(([key, policy]) => {
  const separator = key.indexOf(" ");
  const method = key.slice(0, separator).toUpperCase();
  const path = key.slice(separator + 1).replace(/\/+$/, "") || "/";
  return {
    method,
    policy,
    pattern: new RegExp(`^${escapePattern(path)}/?$`, "i"),
  };
});

function isPublicRoute(method, originalUrl) {
  const pathname = String(originalUrl || "/").split("?")[0];
  return publicMatchers.some((entry) => (
    entry.method === String(method || "GET").toUpperCase()
    && entry.pattern.test(pathname)
  ));
}

function enforceRouteAuthentication(VerifyToken) {
  return (req, res, next) => {
    if (isPublicRoute(req.method, req.originalUrl)) return next();
    return VerifyToken(req, res, next);
  };
}

module.exports = {
  enforceRouteAuthentication,
  isPublicRoute,
  publicMatchers,
};
