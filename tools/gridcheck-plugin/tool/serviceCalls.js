"use strict";

// The service calls in a request's body or a socket's frame: every { service, method } in it, at any depth,
// and in a text inside it that is JSON itself (the tab's socket carries a request as one).
function callsIn(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return [];
  if (typeof value === "string") {
    if (!/method/.test(value)) return [];
    try {
      return callsIn(JSON.parse(value), depth + 1);
    } catch (_error) {
      return [];
    }
  }
  if (typeof value !== "object") return [];
  if (typeof value.service === "string" && typeof value.method === "string") return [{ name: `${value.service}.${value.method}`, args: Array.isArray(value.args) ? value.args : [] }];
  return Object.values(value).flatMap((inner) => callsIn(inner, depth + 1));
}

module.exports = { callsIn };
