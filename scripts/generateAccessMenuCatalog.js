"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const routesFile = path.resolve(root, "../frontend/src/Layout/CustomRoutes.jsx");
const outputFile = path.resolve(root, "config/accessMenuCatalog.generated.json");

const MODULE_ALIASES = {
  admin: "settings",
};

const MODULE_LABELS = {
  institute: "settings.newAccount.modules.myInstitute",
  secretary: "settings.newAccount.modules.secretary",
  settings: "settings.newAccount.modules.configuration",
  finance: "settings.newAccount.modules.finances",
  pedagogy: "settings.newAccount.modules.pedagogy",
  transport: "settings.newAccount.modules.transportation",
  library: "settings.newAccount.modules.library",
  portal: "settings.newAccount.modules.portal",
};

const source = fs.readFileSync(routesFile, "utf8");
const lines = source.split(/\r?\n/);
const menus = [];
const seen = new Set();

for (const line of lines) {
  const link = line.match(/link:\s*(['"])(.*?)\1/);
  const moduleMatch = line.match(/module:\s*(['"])(.*?)\1/);
  if (!link || !moduleMatch) continue;

  const routePath = link[2].trim();
  const rawModule = moduleMatch[2].trim();
  const moduleId = MODULE_ALIASES[rawModule] || rawModule;
  if (!routePath || routePath === "/Dashboard" || rawModule === "normal" || rawModule === "student") {
    continue;
  }

  const key = `${moduleId}:${routePath}`;
  if (seen.has(key)) continue;
  seen.add(key);

  const labelKey = line.match(/label:\s*t\((['"])(.*?)\1/)?.[2] || null;
  const literalLabel = line.match(/label:\s*(['"])(.*?)\1(?:,|\s)/)?.[2] || null;
  menus.push({
    id: routePath,
    path: routePath,
    module: moduleId,
    labelKey,
    label: labelKey ? null : literalLabel,
    hidden: /hideMenu:\s*true/.test(line),
  });
}

menus.sort((left, right) => (
  left.module.localeCompare(right.module)
  || left.path.localeCompare(right.path)
));

const catalog = {
  version: 1,
  actions: ["view", "create", "edit", "delete", "export", "approve"],
  roles: {
    viewer: ["view"],
    operator: ["view", "create", "edit", "export"],
    manager: ["view", "create", "edit", "delete", "export", "approve"],
  },
  modules: Object.entries(MODULE_LABELS)
    .filter(([id]) => menus.some((menu) => menu.module === id))
    .map(([id, labelKey]) => ({
      id,
      labelKey,
    })),
  menus,
};

fs.writeFileSync(outputFile, `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`Catálogo gerado: ${menus.length} menus em ${catalog.modules.length} módulos.`);
