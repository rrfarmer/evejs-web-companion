// Station guests are read on entry. Subsequent changes arrive with the row (station/base.py:86-97).

import test from "node:test";
import assert from "node:assert/strict";

import { decodeFlightStatus } from "../bridge/flight.ts";
import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

const PILOT = 140000001;

interface PushSource {
  onmessage: ((event: { data: string }) => void) | null;
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

/** A docked pilot online with its live channel open. `guests` is what the station's guests read answers now. */
async function docked() {
  const store = createClientStore();
  const state = { guests: [[PILOT, 1000044, 0, 0]] as number[][], fail: false, hold: null as Promise<void> | null };
  const asked: string[] = [];
  const fetchImpl = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
    const path = String(input);
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    let status = 200;
    let answer: unknown = { ok: true };
    if (path === "/api/bridge/select") {
      answer = { ok: true, character: { characterID: PILOT, characterName: "Test Pilot", stationID: 60003760, structureID: null, solarSystemID: 30000142, corporationID: 1000044 }, station: null, notifications: [] };
    } else if (path === "/api/bridge/call") {
      asked.push(`${body.service}.${body.method}`);
      if (body.service === "station" && body.method === "GetGuests" && state.fail) {
        status = 502;
        answer = { ok: false, error: "EVE_GATEWAY_UNREACHABLE", message: "The game server is unreachable." };
      } else {
        const result = body.service === "station" && body.method === "GetGuests" ? { type: "list", items: state.guests } : null;
        if (result && state.hold) await state.hold;
        answer = { ok: true, service: body.service, method: body.method, result, notifications: [] };
      }
    }
    return { ok: status >= 200 && status < 300, status, async json() { return answer; } };
  }) as unknown as typeof fetch;
  const sources: PushSource[] = [];
  const eventSource = (): PushSource => {
    const source: PushSource = { onmessage: null, onopen: null, onerror: null, close() {} };
    sources.push(source);
    return source;
  };
  const flow = createAppFlow(store, { fetch: fetchImpl, eventSource });
  await flow.selectCharacter(PILOT);
  const source = sources[0];
  assert.ok(source, "coming online opens the live channel");
  source.onopen?.();
  let sequence = 0;
  /** The server pushes a notification, and what it sets going is given time to finish. */
  const push = async (method: string, args: readonly unknown[]) => {
    sequence += 1;
    source.onmessage?.({ data: JSON.stringify({
      source: "game-port", apiVersion: 1, type: "event", cursor: { epoch: "epoch-1", sequence },
      event: { kind: "notification", notification: { kind: "client", service: null, method, args, kwargs: null } },
    }) });
    await new Promise((resolve) => setTimeout(resolve, 25));
  };
  const guestIDs = () => store.station.get().guests.map((guest) => guest.characterID);
  const guestReads = () => asked.filter((call) => call === "station.GetGuests").length;
  return { store, flow, state, push, guestIDs, guestReads };
}

const visitor = [140000003, 98000000, 99000000, 0];

test("station arrivals and departures update the current lobby without another read", async () => {
  const { store, push, guestIDs, guestReads } = await docked();
  assert.deepEqual([guestIDs(), guestReads()], [[PILOT], 1]);
  await push("OnCharNowInStation", [{ type: "list", items: visitor }]);
  await push("OnCharNowInStation", [[visitor[0], 1000044, null, null]]);
  assert.deepEqual(guestIDs(), [PILOT, 140000003]);
  assert.deepEqual(store.station.get().guests[1], {
    characterID: 140000003, corporationID: 98000000, allianceID: 99000000, warFactionID: null,
  });
  await push("OnCharNoLongerInStation", [visitor]);
  await push("OnCharNoLongerInStation", [visitor]);
  assert.deepEqual([guestIDs(), guestReads()], [[PILOT], 1]);
});

test("a late guest snapshot cannot undo a departure or drop a new visitor", async () => {
  const { flow, state, push, guestIDs, guestReads } = await docked();
  state.guests = [[PILOT, 1000044, 0, 0], visitor];
  const other = [140000004, 1000044, 0, 0];
  let release!: () => void;
  state.hold = new Promise<void>(resolve => { release = resolve; });
  const reading = flow.refreshStationPanel();
  await push("OnCharNoLongerInStation", [visitor]);
  await push("OnCharNowInStation", [other]);
  release();
  await reading;
  assert.deepEqual([guestIDs(), guestReads()], [[PILOT, 140000004], 2]);
});

test("guest notices do not query the previous station in space, at a structure or offline", async () => {
  const { store, push, guestIDs, guestReads } = await docked();
  await push("OnCharNowInSpace", [visitor]);
  await push("OnCharNowInStation", [[0, 1, 0, 0]]);
  await push("OnCharNoLongerInStation", []);
  for (const status of [decodeFlightStatus({ inSpace: true }), decodeFlightStatus({ docked: true, structureID: 1000000010000 })]) {
    store.apply({ type: "flight/status", status });
    await push("OnCharNowInStation", [visitor]);
    assert.deepEqual(guestIDs(), [PILOT]);
  }
  store.apply({ type: "character/offline" });
  await push("OnCharNowInStation", [visitor]);
  assert.equal(guestReads(), 1);
});

test("an explicit refresh that fails leaves the current guest list intact", async () => {
  const { flow, state, push, guestIDs, guestReads } = await docked();
  await push("OnCharNowInStation", [visitor]);
  state.fail = true;
  await flow.refreshStationPanel();
  assert.deepEqual([guestIDs(), guestReads()], [[PILOT, 140000003], 2]);
});
