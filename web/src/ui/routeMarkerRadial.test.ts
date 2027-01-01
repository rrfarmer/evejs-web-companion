import test from "node:test";
import assert from "node:assert/strict";
import type { ContextEntry } from "../play/contextMenu.ts";
import { markerRadialOptions } from "./routeMarkerRadial.ts";

function fixture(kind: "system" | "station" | "structure", paths: string[]) {
  const calls: string[] = [];
  let entries: ContextEntry[] = paths.map(path => ({ path, label: path.split("/").pop()!, run: () => calls.push(path) }));
  const options = markerRadialOptions(kind, () => entries, () => "");
  return { options, calls, retire: () => { entries = []; } };
}

const destination = "UI/Inflight/SetDestination", info = "UI/Commands/ShowInfo", save = "UI/Inflight/BookmarkLocation";
const jump = "UI/Inflight/JumpThroughStargate", bridge = "UI/Inflight/JumpThroughJumpgate", dock = "UI/Inflight/DockInStation";

test("holding an intermediate system uses its destination, info and save actions in the original slices", () => {
  const { options: opt, calls } = fixture("system", [destination, info, save]);
  assert.equal(opt.length, 8);
  assert.ok(opt[0]!.icon.toLowerCase().includes("setdestination"));
  assert.equal(opt[2]!.more?.length, 3);
  assert.ok([1, 3, 4, 5, 7].every(i => opt[i]?.disabled && !opt[i]?.run));
  opt[0]!.run!(); opt[6]!.run!(); opt[2]!.more![1]!.run!();
  assert.deepEqual(calls, [destination, info, save]);
});

test("the final waypoint does not acquire a replacement destination or a dock command", () => {
  for (const kind of ["system", "station", "structure"] as const) {
    const { options: opt } = fixture(kind, [info, "UI/Inflight/RemoveWaypoint"]);
    assert.equal(opt[0]!.disabled, true);
    assert.equal(opt[0]!.run, undefined);
    assert.equal(opt[2]!.more?.[1]?.disabled, true);
    assert.equal(opt[2]!.more?.length, kind === "structure" ? 4 : 3);
    assert.ok(opt[6]?.run);
  }
});

test("the first available travel action follows the station and solar-system priority order", () => {
  for (const [kind, paths, winner] of [
    ["station", [destination, bridge, jump, dock], dock],
    ["system", [destination, bridge, jump, dock], jump],
    ["structure", [destination, bridge], bridge],
    ["station", [destination, info], destination],
  ] as const) {
    const { options, calls } = fixture(kind, [...paths]);
    options[0]!.run!();
    assert.deepEqual(calls, [winner]);
  }
});

test("actions resolve against the latest menu when released, including a changed waypoint", () => {
  const { options, calls, retire } = fixture("station", [destination, info, save]);
  retire();
  options[0]!.run!(); options[6]!.run!(); options[2]!.more![1]!.run!();
  assert.deepEqual(calls, []);
});
