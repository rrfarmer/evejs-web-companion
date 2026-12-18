"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");

function cookieName(setting) {
  const env = { ...process.env };
  delete env.EVEJS_SESSION_COOKIE_NAME;
  if (setting !== undefined) env.EVEJS_SESSION_COOKIE_NAME = setting;
  const config = path.join(__dirname, "..", "src", "config.js");
  return execFileSync(process.execPath, ["-e", "process.stdout.write(require(process.argv[1]).sessionCookieName)", config], { env, encoding: "utf8" });
}

test("a second companion on the same host can have its own sign-in cookie", () => {
  assert.equal(cookieName("evejs_web_v2"), "evejs_web_v2");
});

test("the sign-in cookie keeps its name where none is set, or an empty one as compose passes it", () => {
  assert.equal(cookieName(undefined), "evejs_web_poc");
  assert.equal(cookieName(""), "evejs_web_poc");
});
