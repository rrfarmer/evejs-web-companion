import test from "node:test";
import assert from "node:assert/strict";
import { securityLevelColors } from "../bridge/starMapFilters.ts";
import { mapSecurityColour, rangeIconPath, securityMapText, securityRangeOf, securityRuleText, securityRulesWords } from "./securityRules.ts";
import { securityStatusRgb } from "../bridge/systemSecurity.ts";

test("an effective rating recolors a star, its connections and the route even if the base lies outside the filter", () => {
  const modified = new Map([[123, 0.31]]);
  const low = securityStatusRgb(0.3);
  assert.deepEqual(mapSecurityColour(123, 0.91, modified, "low_sec"), low);
  assert.deepEqual(mapSecurityColour(123, 0.91, modified), low);
  assert.equal(mapSecurityColour(123, 0.91, modified, "high_sec"), null);
  assert.deepEqual(mapSecurityColour(124, 0.91, modified, "high_sec"), securityStatusRgb(0.9));
  modified.set(123, 1);
  assert.deepEqual(mapSecurityColour(123, 0.91, modified, "safe_sec"), securityStatusRgb(1));
});

test("a zero override and a low positive override give different colors on the map", () => {
  const modified = new Map([[123, 0], [124, 0.01]]);
  assert.deepEqual(mapSecurityColour(123, 0.94, modified, "null_sec"), securityStatusRgb(0));
  assert.deepEqual(mapSecurityColour(124, 0.94, modified, "low_sec"), securityStatusRgb(0.1));
  assert.equal(mapSecurityColour(124, 0.94, modified, "null_sec"), null);
  assert.equal(mapSecurityColour(125, -1, modified, "null_sec", 500026), null);
  assert.deepEqual(mapSecurityColour(125, -1, modified, "pochven", 500026), securityStatusRgb(-1));
});

test("the location link uses the unrounded security ranges, including gaps", () => {
  for (const [value, expected] of [
    [1, "safe_sec"], [0.95, null], [0.94999, "high_sec"], [0.45, "high_sec"],
    [0.44999, "low_sec"], [0.0001, "low_sec"], [0, "null_sec"], [-1, "null_sec"], [null, null],
  ] as const) {
    const level = securityRangeOf(value, false, false);
    assert.equal(level, expected);
    if (level && value !== null) assert.equal(securityLevelColors(level, value, 0), true);
  }
});

test("Pochven and wormhole space have their own symbols and links", () => {
  const p = securityRangeOf(-1, true, true), w = securityRangeOf(-1, false, true);
  assert.equal(p, "pochven");
  assert.equal(w, "wormhole");
  assert.equal(rangeIconPath(p), "eveicon/faction_logos/triglavian_logo_16px.png");
  assert.equal(rangeIconPath(w), "eveicon/category_icons/wormholes_16px.png");
  assert.equal(rangeIconPath("high_sec"), "eveicon/category_icons/high_sec_16px.png");
  assert.equal(rangeIconPath(null), null);
});

test("the security link can move within the installed text and the highlighted rating stays separate", () => {
  const words: Record<string, string> = {
    ShowOnMap: "View {link} now", LinkText: "rules", StarterSecTagline: "<b>Safe</b>",
    StarterSecDescription: "Stay in <color={color}>1.0</color> space.<br>Safety is locked.",
  };
  const say = (key: string, own: string) => {
    assert.ok(securityRulesWords.includes(key));
    return words[key.split("/").at(-1)!] ?? own;
  };
  assert.deepEqual(securityMapText(say), { before: "View ", link: "rules", after: " now" });
  assert.deepEqual(securityRuleText("safe_sec", say), { tagline: "Safe", body: "Stay in {1.0} space.\nSafety is locked." });
  assert.equal(securityMapText((_, own) => own).link, "security rules");
});
