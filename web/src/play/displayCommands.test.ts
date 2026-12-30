import assert from "node:assert/strict";
import test from "node:test";
import { captureScene, monitorRenderer, renderFlightFrame, type RenderCounters } from "./frameStats.ts";
import { screenshotName, setWindowed, windowModeShortcut } from "./displayCommands.ts";

function renderer(save: HTMLCanvasElement["toBlob"] = () => {}) {
  const render = { calls: 32, triangles: 9800, frame: 2, points: 4, lines: 0 };
  const memory = { textures: 17, geometries: 21 };
  return {
    info: { autoReset: true, render, memory, reset: () => { render.calls = 0; render.triangles = 0; } },
    domElement: { width: 800, height: 600, toBlob: save } as HTMLCanvasElement,
  };
}

test("the engine monitor aggregates all passes only while open and restores renderer state after errors", () => {
  const r = renderer();
  const pass = () => { r.info.render.calls++; r.info.render.triangles += 20; };
  renderFlightFrame("Hangar", r, pass);
  assert.equal(r.info.render.calls, 33);
  const samples: RenderCounters[] = [];
  const stop = monitorRenderer(sample => samples.push(sample));
  try {
    renderFlightFrame("Space", r, () => { assert.equal(r.info.autoReset, false); pass(); pass(); });
    assert.equal(r.info.autoReset, true);
    assert.deepEqual(samples, [{ calls: 2, triangles: 40, textures: 17, geometries: 21 }]);
    assert.throws(() => renderFlightFrame("Hangar", r, () => { throw Error("bad frame"); }), /bad frame/);
    assert.equal(r.info.autoReset, true);
    assert.equal(samples.length, 1);
    r.info.autoReset = false;
    renderFlightFrame("Hangar", r, pass);
    assert.equal(r.info.autoReset, false);
  } finally { stop(); }
  renderFlightFrame("Space", r, pass);
  assert.equal(samples.length, 2);
});

test("PrintScreen takes one PNG after the selected scene draws and before its buffer is discarded", async () => {
  const active = new AbortController();
  const png = new Blob(["pilot"], { type: "image/png" });
  const log: string[] = [];
  const r = renderer((done, type) => { log.push(type ?? "unknown"); done(png); });
  const screenshot = captureScene("Hangar", active.signal);
  assert.equal(await captureScene("Hangar", active.signal), null);
  renderFlightFrame("Space", r, () => log.push("space"));
  renderFlightFrame("Hangar", r, () => log.push("hangar"));
  renderFlightFrame("Hangar", r, () => log.push("later"));
  assert.deepEqual(log, ["space", "hangar", "image/png", "later"]);
  assert.equal(await screenshot, png);
  assert.equal(screenshotName(new Date(2026, 0, 22, 4, 8, 9)), "2026.01.22.04.08.09.png");
});

test("an interrupted space frame does not deliver a screenshot or partial counters", async () => {
  const png = new Blob(["recovered"], { type: "image/png" });
  let saves = 0;
  const r = renderer(done => { saves++; done(png); });
  const screenshot = captureScene("Space", new AbortController().signal);
  const draw = () => { r.info.render.calls++; };
  renderFlightFrame("Space", r, draw, () => false);
  assert.equal(saves, 0);
  const samples: RenderCounters[] = [];
  const stop = monitorRenderer(sample => samples.push(sample));
  try {
    renderFlightFrame("Space", r, draw, () => false);
    assert.equal(saves, 0);
    assert.equal(samples.length, 0);
    assert.equal(r.info.autoReset, true);
    renderFlightFrame("Space", r, draw, () => true);
    assert.equal(saves, 1);
    assert.equal(samples.length, 1);
    assert.equal(await screenshot, png);
  } finally { stop(); }
});

test("cancelling before encoding finishes cannot save the next pilot's frame", async () => {
  const active = new AbortController();
  let done: BlobCallback | undefined;
  const r = renderer(callback => { done = callback; });
  const screenshot = captureScene("Space", active.signal);
  renderFlightFrame("Space", r, () => {});
  active.abort();
  assert.equal(await screenshot, null);
  assert.equal(await captureScene("Hangar", active.signal), null);
  const next = captureScene("Hangar", new AbortController().signal);
  done?.(new Blob(["old"]));
  renderFlightFrame("Hangar", renderer(() => { throw Error("no pixels"); }), () => {});
  assert.equal(await next, null);
});

test("window mode changes throttle repeated toggles and target only the page", async () => {
  const toggle = windowModeShortcut();
  assert.deepEqual([40, 250, 2040, 2041].map(toggle), [true, false, false, true]);
  const calls: string[] = [];
  const page = {
    fullscreenElement: null as object | null,
    documentElement: { requestFullscreen: async () => { calls.push("full"); page.fullscreenElement = {}; } },
    exitFullscreen: async () => { calls.push("window"); page.fullscreenElement = null; },
  };
  for (const mode of [true, false, false, true, true]) await setWindowed(mode, page as unknown as Document);
  assert.deepEqual(calls, ["full", "window"]);
  await assert.rejects(() => setWindowed(false, { documentElement: {} } as Document), /unavailable/);
});
