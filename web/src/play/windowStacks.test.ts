import { test } from "node:test";
import assert from "node:assert/strict";
import { closeWindow, focusWindow, openWindow, toggleMinimize, focusedId } from "../ui/desktop.ts";
import { joinStacks, members, parseStacks, placeStack, splitStack, stackable, stackMinimum, stackRect, stackViews, stepStack } from "./windowStacks.ts";

const wins = openWindow(openWindow(openWindow([], "wallet"), "market"), "log");
const group = joinStacks([], "market", "wallet");

test("invalid, repeated and ineligible stack members cannot hide a window", () => {
  assert.deepEqual(parseStacks("!"), []);
  assert.deepEqual(parseStacks("{}"), []);
  assert.deepEqual(parseStacks('[["inventory","chat"],["wallet","market","market","bad"],["wallet","mail","inventory"],null]'),
    [["wallet", "market"], ["mail", "inventory"]]);
  assert.equal(stackable("chat"), false);
  assert.equal(stackable("fitting"), false);
  assert.equal(stackable("constructor"), false);
  assert.equal(joinStacks(group, "fitting", "market"), group);
  assert.equal(joinStacks(group, "market", "market"), group);
  assert.equal(joinStacks(group, "wallet", "market"), group);
});

test("joining two groups retains the target's order and splitting one member leaves its peers", () => {
  const first = joinStacks(group, "log", "mail");
  const combined = joinStacks(first, "log", "market");
  assert.deepEqual(combined, [["wallet", "market", "mail", "log"]]);
  assert.deepEqual(members(combined, "mail"), combined[0]);
  assert.deepEqual(splitStack(combined, "mail"), [["wallet", "market", "log"]]);
  assert.deepEqual(splitStack(group, "market"), []);
  assert.deepEqual(members(first, "log"), ["mail", "log"]);
});

test("focus chooses one visible tab, cycling uses tab order, and minimizing cannot strand a sibling", () => {
  const stacks = joinStacks(group, "log", "market");
  const top = stackViews(stacks, wins);
  assert.equal(top.get("wallet"), top.get("log"));
  assert.equal(top.get("wallet")?.active, "log");
  assert.equal(stepStack(top.get("log"), 1), "wallet");
  assert.equal(stepStack(top.get("log"), -1), "market");
  assert.equal(stepStack(undefined, 1), undefined);
  const wallet = focusWindow(wins, "wallet");
  assert.equal(stepStack(stackViews(stacks, wallet).get("wallet"), -1), "log");
  const minimized = toggleMinimize(wallet, "wallet");
  assert.equal(focusedId(minimized), "log");
  assert.deepEqual(stackViews(stacks, minimized).get("log")?.tabs, ["market", "log"]);
  const closed = closeWindow(minimized, "log");
  assert.equal(stackViews(stacks, closed).size, 0);
  assert.equal(stackViews(stacks, openWindow(closed, "wallet")).get("market")?.active, "wallet");
});

test("stack bounds honor the largest minimum, a short desktop and the tab strip", () => {
  const desktop = { w: 800, h: 580 };
  const min = stackMinimum(members(group, "wallet"), id =>
    id === "wallet" ? { w: 400, h: 530 } : { w: 740, h: 390 }, desktop);
  assert.deepEqual(min, { w: 740, h: 558 });
  const rect = stackRect({ x: 300, y: -20, w: 480, h: 1100 }, min, desktop);
  assert.deepEqual(rect, { x: 60, y: 0, w: 740, h: 580 });
  assert.deepEqual(stackMinimum(["wallet", "market"], () => ({ w: 900, h: 575 }), desktop), desktop);
  const placed = placeStack(wins, members(group, "wallet"), { ...wins[0]!, ...rect });
  assert.deepEqual(placed[1], { ...wins[1], ...rect });
  assert.equal(placed[2], wins[2]);
  assert.deepEqual(wins.map(w => w.id), placed.map(w => w.id));
});
