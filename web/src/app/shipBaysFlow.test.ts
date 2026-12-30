// R40 — opening a ship and reading its bays, end to end through the flow.
//
// The decoder is tested next to itself (bridge/shipBays.test.ts) and the cards
// are tested as markup (ui/inventoryCards.test.ts). What is left, and what only
// this layer can pin, is the ROUND TRIP: which URL is called, what lands in the
// store, and — the part with real logic in it — what happens when the answers
// come back out of order.
//
// The fixture is the literal body `GET /api/bridge/ship/:shipID/bays` returned
// for Farmer's Procurer on 2026-07-21.

import test from "node:test";
import assert from "node:assert/strict";
import { createClientStore } from "../store/clientStore.ts";
import { createAppFlow } from "./flow.ts";
import { createShipSharing } from "./shipSharing.ts";

const PROCURER_ID = 9988400023309;
const RUPTURE_ID = 9988400091901;
const VELDSPAR_TYPE = 1230;

function sharingGate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

const fleetKey = "FleetHangar_AllowFleetAccess", corpKey = "SMB_AllowCorpAccess";
const permissions = (fleet: boolean) => ({ type: "dict", entries: [
  [fleetKey, fleet], ["FleetHangar_AllowCorpAccess", false], ["SMB_AllowFleetAccess", false], [corpKey, false],
] });

test("the HUD and Inventory share a single settings request and a pending edit locks all four switches", async () => {
  let calls = 0;
  const writes: unknown[] = [];
  const answered = sharingGate();
  const service = createShipSharing(async (service, method, args) => {
    calls++;
    assert.deepEqual([service, method, args], ["ship", "GetShipConfiguration", [9001]]);
    return permissions(false);
  }, async (service, method, args) => {
    writes.push([service, method, args]);
    await answered.promise;
    return null;
  }, () => "pilot in Amarr", () => 9001);
  await Promise.all([service.load(9001), service.load(9001)]);
  assert.equal(calls, 1);
  const first = service.set(9001, fleetKey, true);
  assert.equal(service.state.get()?.busy, true);
  assert.equal(service.state.get()?.config?.[fleetKey], false);
  assert.equal(await service.set(9001, corpKey, true), false);
  await service.load(9001);
  answered.resolve();
  assert.ok(await first);
  assert.equal(service.state.get()?.config?.[fleetKey], true);
  assert.equal(service.state.get()?.config?.[corpKey], false);
  assert.equal(service.state.get()?.busy, false);
  assert.equal(await service.set(9001, fleetKey, true), false);
  assert.equal(await service.set(9002, fleetKey, false), false);
  assert.equal(calls, 1);
  assert.deepEqual(writes, [["ship", "ConfigureShip", [{ type: "dict", entries: [[fleetKey, true]] }]]]);
});

test("boarding, moving to a new system or changing pilot retires old ship sharing replies", async () => {
  for (const change of ["board", "system", "pilot", "reset"]) {
    let session = "pilot/Amarr", ship = 9001;
    const gate = sharingGate();
    const service = createShipSharing(async () => permissions(false), async () => {
      await gate.promise;
      return null;
    }, () => session, () => ship);
    await service.load(ship);
    const old = service.set(ship, fleetKey, true);
    if (change === "board") ship = 9002;
    if (change === "system") session = "pilot/Jita";
    if (change === "pilot") session = "other/Amarr";
    if (change === "reset") service.reset();
    service.observe();
    assert.equal(service.state.get(), null);
    await service.load(ship);
    assert.equal(await service.set(9001, fleetKey, false), false);
    gate.resolve();
    assert.equal(await old, false);
    assert.equal(service.state.get()?.shipID, ship);
    assert.equal(service.state.get()?.config?.[fleetKey], false);
    assert.equal(service.state.get()?.busy, false);
  }
});

test("a late ship configuration cannot replace another hull's flags or write its settings", async () => {
  const gate = sharingGate();
  let ship = 9001;
  const service = createShipSharing(async (_, __, args) => {
    if (args[0] === 9001) await gate.promise;
    return permissions(args[0] === 9001);
  }, async () => assert.fail("stale access edit"), () => "pilot", () => ship);
  const pending = service.load(ship);
  assert.equal(await service.set(9001, fleetKey, true), false);
  ship = 9002;
  await service.load(ship);
  gate.resolve();
  await pending;
  assert.equal(service.state.get()?.shipID, ship);
  assert.equal(service.state.get()?.config?.[fleetKey], false);
  assert.equal(await service.set(9001, fleetKey, true), false);
});

test("a failed ConfigureShip re-reads the actual permission once and never repeats the edit", async () => {
  let reads = 0, writes = 0;
  const service = createShipSharing(async () => permissions(++reads > 1), async () => {
    writes++;
    throw new Error("reply lost");
  }, () => "pilot", () => 9001);
  await service.load(9001);
  await assert.rejects(service.set(9001, fleetKey, true), /reply lost/);
  assert.deepEqual([reads, writes], [2, 1]);
  assert.equal(service.state.get()?.busy, false);
  assert.equal(service.state.get()?.config?.[fleetKey], true);
});

test("a missing or malformed access flag cannot be toggled as if disabled", async () => {
  const service = createShipSharing(async () => ({
    type: "dict", entries: [[fleetKey, "off"], [corpKey, 1], ["unknown", true]],
  }), async () => assert.fail("missing grant written"), () => "pilot", () => 9001);
  await service.load(9001);
  assert.deepEqual(service.state.get()?.config, { [corpKey]: true });
  assert.equal(await service.set(9001, fleetKey, true), false);
  assert.equal(await service.set(9001, "SMB_AllowFleetAccess", true), false);
});

function baysBody(shipID: number) {
  return {
    ok: true,
    shipID,
    activeShipID: PROCURER_ID,
    bays: [
      { key: "cargo", label: "Cargo hold", present: true, capacity: { capacity: 350, used: 0 }, items: [], error: null },
      {
        key: "ore",
        label: "Ore hold",
        present: true,
        capacity: { capacity: 16000, used: 12375.2 },
        items: [
          { itemID: 9988400092033, typeID: VELDSPAR_TYPE, groupID: 462, categoryID: 25, quantity: 123752, singleton: false },
        ],
        error: null,
      },
      { key: "fleet", label: "Fleet hangar", present: false, capacity: { capacity: 0, used: 0 }, items: null, error: null },
    ],
  };
}

interface Recorded {
  readonly path: string;
}

function fakeFetch(
  responder: (path: string) => { status: number; body: unknown },
): { fetch: typeof fetch; requests: Recorded[] } {
  const requests: Recorded[] = [];
  const impl = (async (input: unknown) => {
    const path = String(input);
    requests.push({ path });
    const outcome = responder(path);
    return {
      ok: outcome.status >= 200 && outcome.status < 300,
      status: outcome.status,
      async json() {
        return outcome.body;
      },
    };
  }) as unknown as typeof fetch;
  return { fetch: impl, requests };
}

function ok(shipID: number) {
  return fakeFetch((path) => {
    if (path.startsWith("/api/bridge/ship/") && path.endsWith("/bays")) {
      return { status: 200, body: baysBody(shipID) };
    }
    return { status: 200, body: { ok: true } };
  });
}

test("opening a ship reads ITS bays, by that ship's own id", async () => {
  const store = createClientStore();
  const net = ok(PROCURER_ID);
  const flow = createAppFlow(store, { fetch: net.fetch });

  await flow.openShipBays(PROCURER_ID);

  assert.deepEqual(
    net.requests.map((r) => r.path),
    [`/api/bridge/ship/${PROCURER_ID}/bays`],
    "one read, addressed to the ship the player clicked",
  );
  const open = store.get().inventory.openShip;
  assert.equal(open?.itemID, PROCURER_ID);
  assert.equal(open?.loaded, true);
  assert.equal(open?.error, null);
  assert.equal(open?.bays.length, 3, "every bay asked about is kept, present or not");
  assert.deepEqual(
    open?.bays.filter((bay) => bay.present === true).map((bay) => bay.label),
    ["Cargo hold", "Ore hold"],
  );
  assert.equal(
    open?.bays.find((bay) => bay.key === "ore")?.capacity?.used,
    12375.2,
    "the server's own fill survives the round trip",
  );
});

test("closing the card clears the open ship without another read", async () => {
  const store = createClientStore();
  const net = ok(PROCURER_ID);
  const flow = createAppFlow(store, { fetch: net.fetch });

  await flow.openShipBays(PROCURER_ID);
  await flow.openShipBays(null);

  assert.equal(store.get().inventory.openShip, null);
  assert.equal(net.requests.length, 1, "closing asks the server nothing");
});

test("⚠ a read that FAILS leaves the ship unknown — not a ship with no bays", async () => {
  const store = createClientStore();
  const net = fakeFetch(() => ({
    status: 500,
    body: { ok: false, error: "CALL_REFUSED", message: "refused" },
  }));
  const flow = createAppFlow(store, { fetch: net.fetch });

  await flow.openShipBays(PROCURER_ID);

  const open = store.get().inventory.openShip;
  assert.equal(open?.itemID, PROCURER_ID, "the card stays on the ship the player picked");
  assert.equal(open?.loaded, true);
  assert.ok(open?.error, "and carries the reason it could not answer");
  assert.deepEqual(open?.bays, [], "with no bays claimed either way");
});

test("⚠ a late reply for a ship the player has left does NOT repaint the new one", async () => {
  // The store guard: two reads in flight, the first answering last. Without it
  // the Rupture's card would fill with the Procurer's ore hold.
  const store = createClientStore();
  let release: (() => void) | null = null;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  let call = 0;
  const impl = (async (input: unknown) => {
    const path = String(input);
    call += 1;
    if (call === 1) {
      await slow;
      return { ok: true, status: 200, async json() { return baysBody(PROCURER_ID); } };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, shipID: RUPTURE_ID, bays: [] };
      },
    };
  }) as unknown as typeof fetch;
  const flow = createAppFlow(store, { fetch: impl });

  const first = flow.openShipBays(PROCURER_ID);
  // The player moves on before the first answer lands.
  await flow.openShipBays(RUPTURE_ID);
  release!();
  await first;

  const open = store.get().inventory.openShip;
  assert.equal(open?.itemID, RUPTURE_ID, "the card is still on the ship the player chose");
  assert.deepEqual(
    open?.bays.map((bay) => bay.label),
    [],
    "the stale Procurer bays were dropped, not painted onto the Rupture",
  );
});

test("opening a DIFFERENT ship does not show the previous ship's bays meanwhile", async () => {
  const store = createClientStore();
  const net = ok(PROCURER_ID);
  const flow = createAppFlow(store, { fetch: net.fetch });

  await flow.openShipBays(PROCURER_ID);
  assert.equal(store.get().inventory.openShip?.bays.length, 3);

  // Mid-flight state for the next ship: opened, not yet answered.
  store.apply({ type: "inventory/ship-open", itemID: RUPTURE_ID, typeID: 629 });
  const open = store.get().inventory.openShip;
  assert.equal(open?.itemID, RUPTURE_ID);
  assert.equal(open?.loaded, false, "and it says so, rather than looking empty");
  assert.deepEqual(open?.bays, [], "the previous hull's bays are gone");
});

test("the HUD keeps a bay fresh while the inventory window has never opened", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = createClientStore();
  const host = 1990000525;
  const solarSystemID = 30002187;
  store.apply({ type: "character/online", station: null, character: { characterID: 140000001, characterName: "Pilot",
    stationID: null, structureID: null, solarSystemID, corporationID: 1000009 } });
  store.apply({ type: "flight/status", status: { inSpace: true, docked: false, solarSystemID, stationID: null,
    structureID: null, shipID: host, shipTypeID: 28352, shipGroupID: 883, shipMode: "STOP", shipSpeedFraction: 0, shipIsCapsule: false } });
  const moved = (place: number, flag: number, before: number, oldFlag: number) => ({
    method: "OnItemChange", args: [
      { type: "packedrow", fields: { itemID: 1990000000, locationID: place, flagID: flag, typeID: 601, categoryID: 6 } },
      { type: "dict", entries: [[3, before], [4, oldFlag]] },
    ],
  });
  let notifications: ReturnType<typeof moved>[] = [];
  let reads = 0, used = 0;
  const { fetch, requests } = fakeFetch(path => {
    if (path === `/api/bridge/ship/${host}/bays`) {
      reads++;
      return { status: 200, body: { ok: true, shipID: host, bays: [
        { key: "shipMaintenance", present: true, capacity: { capacity: 1000000, used }, items: [] },
      ] } };
    }
    if (path === "/api/bridge/call") return { status: 200, body: { ok: true, service: "ship", method: "GetShipConfiguration",
      result: { type: "dict", entries: [] }, notifications: notifications.splice(0) } };
    return { status: 200, body: { ok: true } };
  });
  const flow = createAppFlow(store, { fetch });
  const flush = async () => {
    await flow.shipConfig(host);
    t.mock.timers.tick(450);
    await new Promise<void>(done => setImmediate(done));
  };
  await flow.openShipBays(host);
  assert.equal(store.inventory.get().loaded, false);
  notifications.push(moved(host, 5, solarSystemID, 0), moved(1234, 90, 9876, 90));
  await flush();
  assert.equal(reads, 1, "cargo and another ship have separate feeds");
  used = 15000;
  notifications.push(moved(host, 90, solarSystemID, 0), moved(host, 90, host, 90));
  await flush();
  assert.equal(reads, 2, "coalesce both notices");
  assert.equal(store.inventory.get().openShip?.bays[0]?.capacity?.used, used);
  used = 0;
  notifications.push(moved(solarSystemID, 0, host, 90));
  await flush();
  assert.equal(reads, 3, "the previous location matters on launch");
  assert.equal(store.inventory.get().openShip?.bays[0]?.capacity?.used, 0);
  assert.ok(!requests.some(({ path }) => path === "/api/bridge/inventory"));
});
