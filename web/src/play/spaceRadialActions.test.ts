import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, canBoardInSpace, droneRadialOptions, lockAction, movementOffers, objectMenu, radialCommand } from "./spaceRadialActions.ts";
import type { ContextEntry } from "./contextMenu.ts";

const pilot = { categoryID: 6, groupID: 25, kind: "ship", isSelf: false };
const entry = (path: string, run = (): void => {}, label = path): ContextEntry => ({ path, label, run });

test("ship occupancy, location and 6,550 m limit for Board Ship", () => {
  const available = (overrides = {}, distance = 6550, flying = true, warping = false) =>
    canBoardInSpace({ ...pilot, ...overrides }, distance, flying, warping);
  assert.equal(available({ isInteractive: false }), true);
  assert.equal(available({ characterID: 17 }), false);
  assert.equal(available({ isInteractive: true }), false);
  assert.equal(available({ isInteractive: false, characterID: 17 }), true);
  assert.equal(available({ isSelf: true }), false);
  assert.equal(available({ categoryID: 11 }), false);
  assert.equal(available({}, 6550.01), false);
  assert.equal(available({}, NaN), false);
  assert.equal(available({}, 500, false), false);
  assert.equal(available({}, 500, true, true), false);
});

test("warp starts beyond 150 km while Align To replaces Approach at 10,000 km", () => {
  const available = (distance: number) => movementOffers(pilot, distance, true, true, false);
  assert.equal(available(150_000).warp, false);
  assert.deepEqual(available(150_001), { warp: true, align: false, approach: true, keep: true, celestial: false });
  assert.equal(available(9_999_999).approach, true);
  assert.deepEqual(available(10_000_000), { warp: true, align: true, approach: false, keep: false, celestial: false });
  assert.equal(available(Infinity).align, false);
  assert.equal(available(NaN).warp, false);
  assert.equal(available(-5).approach, false);
});

test("Keep remains unavailable on stations, gates, wrecks, containers, mining drones, clouds and asteroids", () => {
  for (const groupID of [15, 10, 186, 12, 340, 448, 649, 101, 711]) {
    const offers = movementOffers({ ...pilot, groupID }, 12000, true, true, false);
    assert.equal(offers.approach, true);
    assert.equal(offers.keep, false);
  }
  assert.equal(movementOffers({ ...pilot, categoryID: 25 }, 300, true, true, false).keep, false);
  assert.equal(movementOffers({ ...pilot, kind: "asteroid", categoryID: null }, 300, true, true, false).keep, false);
  for (const groupID of [7, 8, 9]) {
    assert.deepEqual(movementOffers({ ...pilot, groupID }, 200000, true, true, false),
      { celestial: true, approach: false, keep: false, warp: true, align: true });
  }
});

test("warp suppresses movement and a gunner can maneuver only with fighters selected", () => {
  const off = { celestial: false, approach: false, keep: false, align: false, warp: false };
  assert.deepEqual(movementOffers(pilot, 500000, true, true, true), off);
  assert.deepEqual(movementOffers(pilot, 500000, false, false, false), off);
  assert.deepEqual(movementOffers(pilot, 500000, false, true, false), { ...off, approach: true, keep: true });
});

test("only enabled actions on this object or its own mining point count", () => {
  const point = entry("UI/Inflight/WarpToMoonMiningPoint");
  const warp = entry(ACTION.warp);
  const menu = objectMenu([null,
    { path: "UI/Inflight/MoonMiningPoint", label: "Point", sub: [point, entry(ACTION.warp)] },
    { label: "Moons", sub: [entry(ACTION.align)] },
    { ...entry(ACTION.board), disabled: "too far" },
    warp, entry(ACTION.warp),
  ]);
  assert.equal(menu.get(ACTION.warp), warp);
  assert.equal(menu.get(point.path!), point);
  assert.equal(menu.has(ACTION.align), false);
  assert.equal(menu.has(ACTION.board), false);
});

test("an ineligible range has no callback or module preview, an eligible range rechecks on release", () => {
  const sent: number[] = [];
  const choice = { ranges: [500, 2500], defaultRange: 1250, run: (m: number) => sent.push(m) };
  let menu = objectMenu([entry(ACTION.orbit, undefined, "Orbit (1,250 m)")]);
  const make = radialCommand(menu, () => menu);
  const keep = make(ACTION.keep, "Keep", "icon", choice);
  assert.deepEqual(keep, { label: "Keep", icon: "icon", disabled: true });
  const orbit = make(ACTION.orbit, "Orbit", "icon", choice);
  assert.equal(orbit.label, "Orbit");
  orbit.run?.();
  orbit.run?.(2500);
  menu = objectMenu([]);
  orbit.run?.(500);
  assert.deepEqual(sent, [1250, 2500]);
});

test("an occupied ship cannot be boarded with a wheel opened while it was empty", () => {
  let orders = 0;
  const menu = objectMenu([entry(ACTION.board, () => { ++orders; }, "Board Ship")]);
  let present: typeof menu | undefined = menu;
  const board = radialCommand(menu, () => present)(ACTION.board, "Board", "icon");
  assert.equal(board.label, "Board Ship");
  board.run?.();
  present = objectMenu([]);
  board.run?.();
  present = undefined;
  board.run?.();
  assert.equal(orders, 1);
});

test("a return wheel never changes a lost FLEX seat into an ejection", () => {
  const sent: string[] = [];
  const menu = objectMenu([
    entry(ACTION.boardPrevious, () => { sent.push("previous"); }, "Board Previous Ship"),
    entry(ACTION.eject, () => { sent.push("eject"); }, "Eject"),
  ]);
  let current = menu;
  const back = radialCommand(menu, () => current)(ACTION.boardPrevious, "Board Previous Ship", "icon");
  back.run?.();
  current = objectMenu([entry(ACTION.release, () => { sent.push("release"); }, "Release Control")]);
  back.run?.();
  assert.deepEqual(sent, ["previous"]);
});

test("Cancel Locking Attempt uses the live callback and cannot change to Unlock during a drag", () => {
  let cancelled = 0, unlocked = 0;
  let menu = objectMenu([entry(ACTION.lock)]);
  assert.equal(lockAction(menu), ACTION.lock);
  menu = objectMenu([entry(ACTION.cancel, () => assert.fail("stale callback"))]);
  assert.equal(lockAction(menu), ACTION.cancel);
  const cancel = radialCommand(menu, () => menu)(lockAction(menu), "Cancel", "icon");
  menu = objectMenu([entry(ACTION.cancel, () => { cancelled++; })]);
  cancel.run?.();
  menu = objectMenu([entry(ACTION.unlock, () => { unlocked++; })]);
  assert.equal(lockAction(menu), ACTION.unlock);
  cancel.run?.();
  assert.equal(cancelled, 1);
  assert.equal(unlocked, 0);
  radialCommand(menu, () => menu)(lockAction(menu), "Unlock", "icon").run?.();
  assert.equal(unlocked, 1);
  assert.equal(lockAction(objectMenu([])), ACTION.lock);
});

test("a drone wheel keeps cargo, recall and bay recovery separate and rechecks control at release", () => {
  const used: string[] = [];
  const use = (path: string, label = path) => entry(path, () => { used.push(path); }, label);
  const cargo = "UI/Inflight/ScoopToCargoHold";
  const scoop = "UI/Drones/ScoopDroneToBay";
  const recall = "UI/Drones/ReturnDroneToBay";
  const engage = "UI/Drones/EngageTarget";
  const lost = objectMenu([use(cargo, "Load cargo"), use(scoop)]);
  const controlled = objectMenu([use(engage), use("UI/Drones/ReturnDroneAndOrbit"), use(recall), use(cargo)]);
  let current: ReturnType<typeof objectMenu> | undefined = lost;
  const wheel = (group = 100) => droneRadialOptions(group, radialCommand(current!, () => current),
    { label: "Look", icon: "" }, { label: "Track", icon: "" }, value => value, (_path, label) => label);
  const free = wheel();
  assert.equal(free.primary.disabled, true);
  assert.deepEqual(free.more.map(item => item?.label ?? null),
    ["Look", "Track", "Return and Orbit", "Load cargo", "Return to Drone Bay", null, scoop]);
  assert.equal(free.more[2]?.disabled, true);
  assert.equal(free.more[4]?.disabled, true);
  free.more[3]!.run!();
  free.more[6]!.run!();
  current = controlled;
  free.more[6]!.run!();
  const active = wheel();
  assert.equal(active.more[6]?.disabled, true);
  active.more[4]!.run!();
  active.primary.run!();
  current = undefined;
  active.primary.run!();
  active.more[3]!.run!();
  assert.deepEqual(used, [cargo, scoop, recall, engage]);
  current = objectMenu([use("UI/Drones/MineWithDrone"), use("UI/Drones/Salvage")]);
  assert.equal(wheel(101).primary.label, "UI/Drones/MineWithDrone");
  assert.equal(wheel(1159).primary.label, "UI/Drones/Salvage");
  assert.equal(wheel(101).more[3]?.disabled, true);
});
