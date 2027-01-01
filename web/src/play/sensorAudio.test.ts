import assert from "node:assert/strict";
import test from "node:test";
import { sensorAudio } from "./sensorAudio.ts";
import { SensorSweep } from "./sensorSweep.ts";

function fixture() {
  const starts: { name: string; signal?: AbortSignal; cue: boolean }[] = [];
  const stops: string[] = [];
  const audio = sensorAudio(async (name, signal, options) => {
    starts.push({ name, signal, cue: !!options?.playStopCue });
  }, name => stops.push(name));
  return { audio, starts, stops };
}

test("ending the sweep stops its loop, cancels pending playback and plays the authored stop cue", () => {
  const { audio, starts, stops } = fixture();
  const sweep = new SensorSweep(audio.cue);
  const point = { x: 0, z: 1 };
  sweep.advance(0, true, true, point, point, []);
  assert.equal(starts[0]?.name, "ui_scanner_start");
  assert.equal(starts[0]?.signal?.aborted, false);
  sweep.advance(13000, true, true, point, point, []);
  sweep.reset();
  assert.equal(starts[0]?.signal?.aborted, true);
  assert.deepEqual(stops, ["ui_scanner_start"]);
  assert.deepEqual(starts.map(s => [s.name, s.cue]), [["ui_scanner_start", false], ["ui_scanner_stop", true]]);
});

test("stationary hover shares a loop, switching sites releases it and leaving releases its replacement", () => {
  const { audio, starts, stops } = fixture();
  const first = { id: "ABC-123", sound: "ui_scanner_state_signature" };
  audio.pointAt(first);
  audio.pointAt({ ...first });
  assert.equal(starts.length, 3);
  const active = starts[2]!;
  assert.equal(active.name, "ui_scanner_mouseover");
  assert.equal(active.signal?.aborted, false);
  audio.pointAt({ id: "XYZ-456", sound: "ui_scanner_state_anomaly" });
  assert.equal(active.signal?.aborted, true);
  assert.equal(starts[5]?.signal?.aborted, false);
  audio.retire(first.id);
  assert.equal(starts[5]?.signal?.aborted, false);
  audio.retire("XYZ-456");
  assert.equal(starts[5]?.signal?.aborted, true);
  audio.pointAt(null);
  assert.equal(starts[5]?.signal?.aborted, true);
  assert.equal(starts.at(-1)?.name, "ui_scanner_mouseover_stop");
  assert.deepEqual(stops, ["ui_scanner_mouseover", "ui_scanner_mouseover"]);
});
