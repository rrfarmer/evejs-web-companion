import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { nameKey } from "../store/names.ts";

register("./svelteSsrHook.ts", import.meta.url);

const { render } = await import("svelte/server");
const { createClientStore } = await import("../store/clientStore.ts");
const { createAppFlow } = await import("../app/flow.ts");
const { default: Details } = await import("./EngagementDetails.svelte");

test("the engagement hint lists each pilot with a draggable identity and their own timer", () => {
  const store = createClientStore();
  const flow = createAppFlow(store, { fetch: async () => { throw Error("unexpected request while rendering"); } });
  store.apply({ type: "names/resolved", entries: {
    [nameKey("owner", 90000001)]: "Local <Wing>",
    [nameKey("character", 90000002)]: "Local Scout",
  } });
  const rows = [{ characterID: 90000001, remainingMs: null }, { characterID: 90000002, remainingMs: 18000 }];
  const { body } = render(Details as never, { props: {
    rows, store, flow, title: "2 limited engagements", time: (ms: number) => ms + "ms",
    showPilot() {}, pilotMenu() {},
  } } as never);
  assert.match(body, /2 limited engagements/);
  assert.equal(body.match(/draggable="true"/g)?.length, 2);
  assert.match(body, /data-engagement="90000001"[\s\S]*?300000ms[\s\S]*?Local &lt;Wing/);
  assert.match(body, /data-engagement="90000002"[\s\S]*?18000ms[\s\S]*?Local Scout/);
  assert.doesNotMatch(body, /https?:\/\//);
});
