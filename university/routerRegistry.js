"use strict";

const children = [];

function registerUniversityChildRouter(prefix, router, name = prefix) {
  if (!prefix || !router) throw new Error("University child router requires prefix and router.");
  children.push({ prefix: prefix.startsWith("/") ? prefix : `/${prefix}`, router, name });
}

function getUniversityChildRouters() {
  return [...children];
}

module.exports = { registerUniversityChildRouter, getUniversityChildRouters };
