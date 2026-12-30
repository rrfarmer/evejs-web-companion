import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DirectionalScanCycle, scanFilterIndex, scanGridReady } from "./dscanState.ts";

test("a system hello without a current ship does not enable cone scans", () => {
  const hello = { solarSystemID: 30002249, shipID: 17 };
  assert.equal(scanGridReady(null, 17, 17), false);
  assert.equal(scanGridReady({ ...hello, solarSystemID: null }, 17, 17), false);
  assert.equal(scanGridReady(hello, null, 17), false);
  assert.equal(scanGridReady(hello, 17, 18), false);
  assert.equal(scanGridReady(hello, 18, 18), false);
  assert.equal(scanGridReady(hello, 17, 17), true);
});

test("docking clears D-scan without a request, valid SetState on the other side scans once", () => {
  const scan = new DirectionalScanCycle();
  assert.equal(scan.begin(10), null);
  assert.equal(scan.sync(true, true), "ready");
  const old = scan.begin(12)!;
  assert.ok(scan.current(old));
  assert.equal(scan.sync(false, true), "clear");
  assert.equal(scan.begin(14), null);
  assert.equal(scan.current(old), false);
  assert.equal(scan.sync(false, false), null);
  assert.equal(scan.sync(true, false), "ready");
  assert.equal(scan.sync(true, false), null);
  const next = scan.begin(28)!;
  scan.finish(old, 32);
  assert.ok(scan.current(next));
  assert.equal(scan.begin(40), null);
  scan.finish(next, 50);
  assert.equal(scan.begin(1549), null);
  assert.ok(scan.begin(1550));
});

test("a complete replacement between frames invalidates the previous answer and resets throttling", () => {
  const scan = new DirectionalScanCycle();
  scan.sync(true, false);
  const first = scan.begin(0)!;
  assert.equal(scan.sync(true, true), "ready");
  assert.equal(scan.current(first), false);
  const current = scan.begin(10)!;
  scan.finish(current, 40);
  assert.equal(scan.scanning(42), true);
  assert.equal(scan.sync(true, true), "ready");
  assert.equal(scan.scanning(42), false);
  assert.ok(scan.begin(43));
});

test("only unmodified scanner keys 1 through 8 outside text fields select a filter", () => {
  const key = { code: "Digit1", defaultPrevented: false, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  for (let n = 1; n <= 8; n++) assert.equal(scanFilterIndex({ ...key, code: "Digit" + n }, false), n - 1);
  for (const code of ["Digit0", "Digit9", "Numpad1", "F1"]) assert.equal(scanFilterIndex({ ...key, code }, false), null);
  for (const name of ["ctrlKey", "altKey", "shiftKey", "metaKey", "defaultPrevented"]) {
    assert.equal(scanFilterIndex({ ...key, [name]: true }, false), null);
  }
  assert.equal(scanFilterIndex(key, true), null);
});
