"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outputFile = path.join(root, "docs", "tenant-route-inventory.json");
const publicPolicies = require("../config/publicRoutePolicies.json");
const verifiedPolicies = require("../config/verifiedRoutePolicies.json");
const { isPublicRoute } = require("../auth/routeAccess");
const { matchRoutePermission } = require("../config/routePermissionPolicies");

const sources = [
  { file: "routes/index.js", object: "router", prefix: "" },
  { file: "routes/Auth.js", object: "router", prefix: "" },
  { file: "routes/HrWorkspace.js", object: "router", prefix: "/api/hr" },
  { file: "Controllers/TenantBranding.js", object: "router", prefix: "/api/tenant/branding" },
  { file: "app.js", object: "app", prefix: "" },
];
const methods = "get|post|put|delete|patch";
const inventory = [];
const violations = [];

function key(method, routePath) {
  return `${method.toUpperCase()} ${routePath}`;
}

for (const source of sources) {
  const filename = path.join(root, source.file);
  const text = fs.readFileSync(filename, "utf8");
  const expression = new RegExp(
    `${source.object}\\s*\\.\\s*(${methods})\\s*\\(\\s*([\"'])([^\"']+)\\2`,
    "g"
  );
  for (const match of text.matchAll(expression)) {
    const method = match[1].toUpperCase();
    const routePath = `${source.prefix}${match[3]}`;
    const routeKey = key(method, routePath);
    const publicPolicy = isPublicRoute(method, routePath)
      ? publicPolicies[routeKey] || "public"
      : null;
    const authenticated = !publicPolicy;
    const permission = authenticated ? matchRoutePermission(method, routePath) : null;
    const policy = publicPolicy || (permission ? "authenticated" : "undeclared");

    if (!policy || policy === "undeclared") {
      violations.push(`${routeKey} (${source.file}, sem política)`);
    }
    inventory.push({
      source: source.file,
      method,
      path: routePath,
      policy,
      policyDeclared: policy !== "undeclared",
      permissionPolicy: permission,
      verifiedByTest: verifiedPolicies[routeKey] || null,
      authenticated,
      line: text.slice(0, match.index).split(/\r?\n/).length,
    });
  }
}

const unique = new Map();
for (const route of inventory) {
  const routeKey = key(route.method, route.path);
  if (!unique.has(routeKey) || route.source === "routes/index.js") {
    unique.set(routeKey, route);
  }
}
const routes = [...unique.values()].sort((left, right) => (
  left.source.localeCompare(right.source) || left.line - right.line
));

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, `${JSON.stringify({
  total: routes.length,
  summary: {
    declared: routes.filter((route) => route.policyDeclared).length,
    verifiedByTest: routes.filter((route) => route.verifiedByTest).length,
    permissionPolicies: routes.filter((route) => route.permissionPolicy).length,
    publicPolicies: routes.filter((route) => !route.authenticated).length,
  },
  routes,
}, null, 2)}\n`);

if (violations.length) {
  console.error(`Rotas sem política declarada (${violations.length}):`);
  console.error(violations.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    `Inventário gerado: ${routes.length} rotas, `
    + `${routes.filter((route) => !route.authenticated).length} públicas.`
  );
}
