import assert from "node:assert/strict";
import test from "node:test";
import { unixMsToFiletime } from "../bridge/activity.ts";
import { analysisCue, probeSecondsLeft, probeTimeText, probeWarning, PROBE_EXPIRED, PROBE_TIME_LEFT } from "./probePalette.ts";

test("probe lifetime follows simulation time and flashes only in the final five minutes", () => {
  const sim = 1_778_000_000_000;
  const expiry = unixMsToFiletime(sim + 301_000).toString();
  assert.equal(probeSecondsLeft(expiry, sim), 301);
  assert.equal(probeSecondsLeft(expiry, sim + 500), 300);
  assert.equal(probeSecondsLeft(expiry, sim + 302_000), 0);
  assert.deepEqual([null, 301, 300, 1, 0].map(probeWarning), [false, false, true, true, false]);
});

test("unprimed clock and missing or invalid probe expiry never report a false expiration", () => {
  for (const value of [undefined, "", "0", "134oops", "-3", "9".repeat(400)]) {
    assert.equal(probeSecondsLeft(value, 1), null);
  }
  for (const now of [0, NaN, null]) assert.equal(probeSecondsLeft("134432221234567891", now), null);
  assert.equal(probeTimeText(null, {}), "");
});

test("probe tooltip shows seconds only below an hour and respects the local labels", () => {
  assert.equal(probeTimeText(3665, {}), "1h 1m left");
  assert.equal(probeTimeText(3600, {}), "1h left");
  assert.equal(probeTimeText(3599, {}), "59m 59s left");
  assert.equal(probeTimeText(60, { [PROBE_TIME_LEFT]: "Remaining {timeLeft}" }), "Remaining 1m");
  assert.equal(probeTimeText(0, { [PROBE_EXPIRED]: "Ended" }), "Ended");
});

test("analysis audio follows the actual scan phase and stops on disconnect", () => {
  assert.equal(analysisCue("OnNewProbe"), null);
  assert.equal(analysisCue("OnProbeStateChanged"), null);
  assert.equal(analysisCue("OnSystemScanStarted"), "msg_newscan_probe_analyze_play");
  for (const method of ["OnSystemScanStopped", "OnScannerDisconnected", "OnScannerInfoRemoved"]) {
    assert.equal(analysisCue(method), "msg_newscan_probe_analyze_stop");
  }
});
