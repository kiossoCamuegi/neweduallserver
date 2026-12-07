"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { normalize } = require("../services/customMenus");

test("custom menus validate translations and registry capabilities", () => {
  assert.throws(() => normalize({ names: {}, sections: [] }), /translated name/);
  const menu = normalize({
    names: { pt: " Financeiro " },
    scopeType: "role",
    scopeValue: "finance",
    sections: [{
      id: "finance",
      names: { pt: "Gestão" },
      items: [
        { path: "/DashboardFinance", label: "Resumo" },
        { path: "/not-registered" },
        { path: "/DashboardFinance" },
      ],
    }],
    assignments: [
      { type: "group", value: "finance-team" },
      { type: "invalid", value: "x" },
    ],
  });
  assert.deepEqual(menu.names, { pt: "Financeiro" });
  assert.equal(menu.sections[0].items.length, 1);
  assert.equal(menu.sections[0].items[0].order, 0);
  assert.deepEqual(menu.assignments, [{ type: "group", value: "finance-team" }]);
});
