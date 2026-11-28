"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const routeFile = path.join(root, "routes", "index.js");
const outputFile = path.join(root, "docs", "tenant-route-inventory.json");
const expectedFile = path.join(root, "config", "publicRoutePolicies.json");
const verifiedFile = path.join(root, "config", "verifiedRoutePolicies.json");

const publicPolicies = fs.existsSync(expectedFile)
  ? JSON.parse(fs.readFileSync(expectedFile, "utf8"))
  : {};
const verifiedPolicies = fs.existsSync(verifiedFile)
  ? JSON.parse(fs.readFileSync(verifiedFile, "utf8"))
  : {};
const { matchRoutePermission } = require("../config/routePermissionPolicies");

function routeKey(method, routePath) {
  return `${method.toUpperCase()} ${routePath}`;
}

const lines = fs.readFileSync(routeFile, "utf8").split(/\r?\n/);
const inventory = [];
const violations = [];

for (let index = 0; index < lines.length; index += 1) {
  const match = lines[index].match(/router\.(get|post|put|delete|patch)\s*\(\s*["']([^"']+)["']\s*,/);
  if (!match) continue;
  const method = match[1].toUpperCase();
  const routePath = match[2];
  const line = lines[index];
  const authenticated = line.includes("VerifyToken");
  const key = routeKey(method, routePath);
  let policy = authenticated ? "tenant-scoped" : publicPolicies[key];
  const permission = authenticated ? matchRoutePermission(method, routePath) : null;

  if (!policy || policy === "undeclared") {
    policy = "undeclared";
    violations.push(`${key} (linha ${index + 1})`);
  }
  inventory.push({
    method,
    path: routePath,
    policy,
    policyDeclared: policy !== "undeclared",
    permissionPolicy: permission,
    verifiedByTest: verifiedPolicies[key] || null,
    authenticated,
    line: index + 1,
  });
  if (authenticated && !permission) {
    violations.push(`${key} (sem política funcional)`);
  }
}

inventory.sort((left, right) => left.line - right.line);
fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, `${JSON.stringify({
  total: inventory.length,
  summary: {
    declared: inventory.filter((route) => route.policyDeclared).length,
    verifiedByTest: inventory.filter((route) => route.verifiedByTest).length,
    permissionPolicies: inventory.filter((route) => route.permissionPolicy).length,
  },
  routes: inventory,
}, null, 2)}\n`);

if (violations.length) {
  console.error(`Rotas privadas/públicas sem política declarada (${violations.length}):`);
  console.error(violations.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    `Inventário gerado: ${inventory.length} rotas, `
    + `${inventory.filter((route) => route.verifiedByTest).length} verificadas por teste.`
  );
}
