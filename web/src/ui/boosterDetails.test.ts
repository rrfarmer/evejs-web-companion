import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { nameKey } from "../store/names.ts";

register("./svelteSsrHook.ts", import.meta.url);

const { render } = await import("svelte/server");
const { createClientStore } = await import("../store/clientStore.ts");
const { createAppFlow } = await import("../app/flow.ts");
const { default: Details } = await import("./BoosterDetails.svelte");

const store = createClientStore();
const flow = createAppFlow(store, { fetch: async () => { throw Error("unexpected request"); } });
store.apply({ type: "names/resolved", entries: {
  [nameKey("type", 28674)]: "Synth <Drop> Booster",
  [nameKey("type", 15457)]: "Standard X-Instinct Booster",
} });
const active = [
  { typeID: 28674, slot: 2, durationMs: 5400000, expiryMs: Date.now() + 3999000, remainingMs: 3999000, sideEffectIDs: [] },
  { typeID: 15457, slot: 1, durationMs: 3600000, expiryMs: Date.now() + 372000, remainingMs: 372000, sideEffectIDs: [] },
];

test("the active booster hint shows local type names and both short and hour-long clocks", () => {
  const { body } = render(Details as never, { props: { store, flow, timed: active } } as never);
  assert.match(body, /Active boosters/);
  assert.match(body, /data-booster="28674"[\s\S]*01:06:39[\s\S]*Synth &lt;Drop/);
  assert.match(body, /data-booster="15457"[\s\S]*06:12[\s\S]*Standard X-Instinct/);
  assert.doesNotMatch(body, /https?:\/\//);
});

test("augmentations sort by slot, drop expired doses and have no unplug action for consumables", () => {
  const rows = [...active, { ...active[0]!, typeID: 17, expiryMs: 1 }];
  const current = { subscribe: (read: (rows: unknown[]) => void) => { read(rows); return () => {}; } };
  const { body } = render(Details as never, { props: { store, flow: { ...flow, activeBoosters: current } } } as never);
  assert.match(body, /data-booster="15457"[\s\S]*Slot 1[\s\S]*data-booster="28674"[\s\S]*Slot 2/);
  assert.doesNotMatch(body, /data-booster="17"|Unplug/);
});
