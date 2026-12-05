"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const inventory = JSON.parse(
  fs.readFileSync(path.join(root, "docs", "tenant-route-inventory.json"), "utf8")
);
const output = path.join(root, "docs", "PERMISSIONS.md");

function requirement(policy) {
  if (!policy) return "SEM POLÍTICA";
  if (policy.access === "app") return `app:${policy.app}`;
  if (policy.access === "module") return `module:${policy.module}`;
  if (policy.access === "self") return "self";
  return policy.access;
}

const privateRoutes = inventory.routes
  .filter((route) => route.authenticated)
  .sort((left, right) => (
    requirement(left.permissionPolicy).localeCompare(requirement(right.permissionPolicy))
    || left.path.localeCompare(right.path)
  ));

const lines = [
  "# Matriz de permissões funcionais",
  "",
  "Gerado a partir de `tenant-route-inventory.json`.",
  "",
  "## Fonte de autorização",
  "",
  "A fonte única existente é `eduall_user_access`. Os módulos usam os campos",
  "booleanos legados (`myinstitute`, `secretary`, `finances`,",
  "`pedagogicalarea`, `transportation`, `library` e `configuration`) e a",
  "configuração granular em `ed_user_access_permissions_json`. O antigo",
  "módulo Administração foi migrado para Configurações. Apps dedicadas usam",
  "`eduall_system_accounts.ed_system_account_app_type`.",
  "",
  "As ações (`view`, `create`, `edit`, `delete`, `export`, `approve`) são",
  "classificadas por método e intenção do caminho. O backend combina o",
  "acesso ao módulo com o grant de ação gravado no JSON granular. A interface",
  "aplica adicionalmente a permissão `view` ao menu e à rota concretos.",
  "",
  `Rotas autenticadas: ${privateRoutes.length}. Sem política: ${
    privateRoutes.filter((route) => !route.permissionPolicy).length
  }.`,
  "",
  "| Método | Rota | Ação | Requisito | Verificada por teste |",
  "|---|---|---|---|---|",
];

for (const route of privateRoutes) {
  const policy = route.permissionPolicy;
  lines.push(
    `| ${route.method} | \`${route.path.replace(/\|/g, "\\|")}\` | ${
      policy?.action || "-"
    } | ${requirement(policy)} | ${route.verifiedByTest || "-"} |`
  );
}

lines.push("");
fs.writeFileSync(output, `${lines.join("\n")}\n`);
console.log(`Matriz gerada: ${privateRoutes.length} rotas privadas.`);
