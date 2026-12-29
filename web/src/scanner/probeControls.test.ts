import { test } from "node:test";
import assert from "node:assert/strict";
import { AU, centerOf } from "../bridge/probeFormations.ts";
import { NO_SCANNING_HERE, PROBE_STATE, scanOf } from "../bridge/scannerWrites.ts";
import { directionalScannerSuppressed, isEmptySystem, probeScannerSuppressed, ZARZAKH } from "../bridge/systemRestrictions.ts";
import type { ScannerOperationsSnapshot, ScannerProbeOperation } from "./scannerCenter.ts";
import { centerOnShip, probeControls, probeSize, resizeFormation } from "./probeControls.ts";

const ranges = Array.from({ length: 8 }, (_, index) => AU * 0.25 * 2 ** index);
const probe = (id: number, step = 4, x = id): ScannerProbeOperation => ({
  probeID: id, typeID: 30013, destination: [x, -id, 11 + id], pos: [0, 0, 0], state: PROBE_STATE.IDLE,
  rangeSteps: ranges, rangeStep: step, scanRange: ranges[step - 1]!, expiry: "135789333333333333",
});
const ready = (probes: readonly ScannerProbeOperation[] = []): ScannerOperationsSnapshot => ({
  probes, launcher: { moduleID: 12, typeID: 17938, online: true, chargeTypeID: 30013, loadedCount: 8 - probes.length, launchCount: 8 },
  maxActiveProbes: 8, inSpace: true, solarSystemID: 30002187, shipID: 7,
});
const pair = [probe(1, 4, -4), probe(2, 5, 6)];

test("probe window, analyze and directional scanning follow different system rules", () => {
  const scan = (solarSystemID: number) => scanOf({ ...ready(pair), solarSystemID });
  for (const system of [30002187, 31000001, 33000000, 35000000, 37000000]) {
    assert.equal(directionalScannerSuppressed(system), false);
    assert.equal(probeScannerSuppressed(system), false);
    assert.ok("probes" in scan(system));
  }
  assert.equal(isEmptySystem(ZARZAKH), false);
  assert.equal(directionalScannerSuppressed(ZARZAKH), true);
  assert.equal(probeScannerSuppressed(ZARZAKH), true);
  assert.deepEqual(scan(ZARZAKH), { refusal: NO_SCANNING_HERE });
  for (const system of [32000000, 32999999, 34000000, 34999999, 36000000, 36999999]) {
    assert.equal(isEmptySystem(system), true);
    assert.equal(directionalScannerSuppressed(system), true);
    assert.equal(probeScannerSuppressed(system), false);
    if (system >= 34000000 && system < 35000000) assert.deepEqual(scan(system), { refusal: NO_SCANNING_HERE });
    else assert.ok("probes" in scan(system));
  }
});

test("launch with a loaded launcher, then analyze with the deployed probes", () => {
  const before = probeControls(ready());
  assert.equal(before.launch, true);
  assert.equal(before.unavailable, null);
  assert.equal(before.canCenter, false);
  assert.equal(before.canResize, false);
  assert.equal(before.label, "");
  const after = probeControls(ready(pair));
  assert.equal(after.launch, false);
  assert.equal(after.unavailable, null);
  assert.equal(after.canCenter, true);
  assert.equal(after.canResize, true);
  assert.equal(after.canForm, true);
  const partial = probeControls({ ...ready(pair), launcher: null });
  assert.equal(partial.canForm, false);
  assert.equal(partial.unavailable, null);
});

test("no launch when the state is missing, launcher is offline, or the ship is docked", () => {
  const r = ready();
  for (const read of [null, { ...r, inSpace: false }, { ...r, launcher: null },
    { ...r, launcher: { ...r.launcher!, online: false } }, { ...r, launcher: { ...r.launcher!, loadedCount: 7 } }]) {
    assert.ok(probeControls(read).unavailable);
    assert.equal(probeControls(read).canForm, false);
  }
});

test("scanning and returning block formation changes, including center without a launcher", () => {
  for (const read of [{ ...ready(pair), scanning: true }, ready([{ ...pair[0]!, state: PROBE_STATE.RETURNING }])]) {
    const state = probeControls(read);
    assert.equal(state.canForm, false);
    assert.equal(state.canResize, false);
    assert.equal(state.canCenter, false);
  }
  assert.deepEqual(centerOnShip([{ ...probe(4), state: PROBE_STATE.WARPING }], [10, 20, 30]), []);
});

test("the lower middle size drives the label and the slider", () => {
  assert.deepEqual(probeSize([...pair].reverse()), { step: 4, label: "2 AU" });
  assert.deepEqual(probeSize([probe(2, 2), probe(1, 1), probe(3, 8)]), { step: 2, label: "0.5 AU" });
  assert.deepEqual(probeSize([]), { step: 0, label: "" });
});

test("center on ship preserves custom offsets, range steps and original probe positions", () => {
  const before = structuredClone(pair);
  const moves = centerOnShip(pair, [22, -5, 8]);
  assert.deepEqual(moves, [{ probeID: 1, destination: [17, -4.5, 7.5] }, { probeID: 2, destination: [27, -5.5, 8.5] }]);
  assert.deepEqual(pair, before);
  assert.deepEqual(centerOnShip(pair, [NaN, 0, 0]), []);
});

test("one slider drag scales a mixed formation about its own center", () => {
  const moves = resizeFormation(pair, 6);
  assert.deepEqual(moves.map(m => m.rangeStep), [6, 7]);
  assert.deepEqual(moves.map(m => m.destination[0]), [-19, 21]);
  assert.deepEqual(centerOf(moves.map(m => m.destination)), centerOf(pair.map(p => p.destination)));
  const moved = pair.map((p, i) => ({ ...p, destination: moves[i]!.destination, rangeStep: moves[i]!.rangeStep!, scanRange: p.scanRange * 4 }));
  const scan = scanOf(ready(moved));
  assert.ok(!("refusal" in scan) && scan.probes !== null);
  assert.deepEqual(scan.probes["1"], { typeID: 30013, pos: [0, 0, 0], destination: [-19, 0.5, 10.5],
    scanRange: 8 * AU, rangeStep: 6, state: PROBE_STATE.IDLE, expiry: pair[0]!.expiry });
  assert.deepEqual(resizeFormation(moved, 4).map(m => m.destination), pair.map(p => p.destination));
});

test("a range limit stops the whole formation at its last valid increment", () => {
  assert.deepEqual(resizeFormation(pair, 8).map(m => m.rangeStep), [7, 8]);
  assert.deepEqual(resizeFormation([probe(1, 1), probe(2, 8)], 3), []);
  assert.deepEqual(resizeFormation([probe(1, 2), probe(2, 1)], 1), []);
  for (const step of [NaN, 3.5, -1, 0, 4, 9]) assert.deepEqual(resizeFormation(pair, step), []);
  assert.deepEqual(resizeFormation([{ ...probe(3), rangeSteps: [] }], 5), []);
});
