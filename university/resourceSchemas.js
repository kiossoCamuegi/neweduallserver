"use strict";

const { resources } = require("./resources");

const commonFields = [
  { key: "code", label: "Código", type: "text" },
  { key: "title", label: "Nome / título", type: "text", required: true },
  { key: "status", label: "Estado", type: "select" },
  { key: "academicYearId", label: "Ano académico", type: "number" },
];

function labelFor(resource) {
  return resource
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function schemaFor(resource) {
  const definition = resources[resource];
  if (!definition) return null;
  const fields = definition.legacy
    ? [
      { key: definition.legacy.id, label: "ID", type: "number" },
      { key: definition.legacy.title, label: labelFor(resource), type: "text" },
      { key: definition.legacy.tenant, label: "Instituição", type: "text" },
    ]
    : commonFields.map((field) => ({ ...field }));
  return {
    key: resource,
    label: labelFor(resource),
    group: definition.capability.split(".")[0],
    readOnly: Boolean(definition.legacy || definition.virtual),
    fields,
    statuses: ["active", "draft", "submitted", "approved", "rejected", "published", "cancelled"],
    actions: definition.legacy || definition.virtual ? [] : ["submit", "approve", "reject", "cancel"],
  };
}

module.exports = { schemaFor };
