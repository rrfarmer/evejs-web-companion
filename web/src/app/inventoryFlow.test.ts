// The R3 Inventory & Ship controller against a faked BFF: loadInventory decodes
// the raw hangar/cargo reads into the store; move/stack/board run their BFF
// mutation then reload; failures surface through the store; a lost session
// unwinds to offline.

import test from "node:test";
import assert from "node:assert/strict";

import { createAppFlow } from "./flow.ts";
import { createClientStore } from "../store/clientStore.ts";

function packedRow(fields: Record<string, unknown>): unknown {
  return { type: "packedrow", fields };
}

function inventoryPanel(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    stationID: 60003760,
    activeShipID: 9001,
    hangar: {
      list: {
        type: "list",
        items: [
          packedRow({ itemID: 100, typeID: 34, categoryID: 4, flagID: 4, quantity: 750, singleton: 0 }),
          packedRow({ itemID: 200, typeID: 597, categoryID: 6, flagID: 4, quantity: 1, singleton: 1 }),
        ],
      },
      capacity: { type: "object", name: "util.KeyVal", args: { type: "dict", entries: [["capacity", 1000000], ["used", 7.5]] } },
      error: null,
    },
    cargo: {
      shipID: 9001,
      list: { type: "object", name: "__builtin__.set", args: [{ type: "list", items: [] }] },
      capacity: { type: "object", name: "util.KeyVal", args: { type: "dict", entries: [["capacity", 135], ["used", 0]] } },
      error: null,
    },
    ...overrides,
  };
}

interface Recorded {
  readonly path: string;
  readonly method: string;
  readonly body: Record<string, unknown>;
}

function makeFakeFetch(
  responder: (path: string, method: string, body: Record<string, unknown>) => { status: number; body: unknown },
): { fetch: typeof fetch; requests: Recorded[] } {
  const requests: Recorded[] = [];
  const fakeFetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
    const path = String(input);
    const method = (init && init.method) || "GET";
    const body = init && typeof init.body === "string" ? JSON.parse(init.body) : {};
    requests.push({ path, method, body });
    const outcome = responder(path, method, body);
    return {
      ok: outcome.status >= 200 && outcome.status < 300,
      status: outcome.status,
      async json() {
        return outcome.body;
      },
    };
  }) as unknown as typeof fetch;
  return { fetch: fakeFetch, requests };
}

test("loadInventory decodes the hangar and cargo reads into the store", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch((path) => {
    if (path === "/api/bridge/inventory") {
      return { status: 200, body: inventoryPanel() };
    }
    throw new Error(`unexpected ${path}`);
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadInventory();

  const inv = store.inventory.get();
  assert.equal(inv.loaded, true);
  assert.equal(inv.stationID, 60003760);
  assert.equal(inv.activeShipID, 9001);
  assert.equal(inv.hangar.rows.length, 2);
  assert.deepEqual(inv.hangar.capacity, { capacity: 1000000, used: 7.5 });
  assert.equal(inv.cargo.rows.length, 0);
  assert.deepEqual(inv.cargo.capacity, { capacity: 135, used: 0 });
});

test("a failed container read is surfaced without blanking the other container", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch(() => ({
    status: 200,
    body: inventoryPanel({
      cargo: { shipID: 9001, list: null, capacity: null, error: "NO_ACTIVE_SHIP" },
    }),
  }));
  const flow = createAppFlow(store, { fetch });

  await flow.loadInventory();

  const inv = store.inventory.get();
  assert.equal(inv.hangar.rows.length, 2, "hangar still shows");
  assert.equal(inv.cargo.error, "NO_ACTIVE_SHIP");
});

// (The flow's moveItem went on 2026-10-13 with the route it asked, which nothing of the page used: the page
// moves things by the transfer.)

/** A pilot docked at Jita (60003760), as the store has it once a character is chosen. */
function dockedAtJita(store: ReturnType<typeof createClientStore>): void {
  store.apply({
    type: "character/online",
    character: { characterID: 90000001, characterName: "Synthetic Pilot", stationID: 60003760, structureID: null, solarSystemID: 30000142, corporationID: 98000001 },
    station: null,
  });
}

/** The hangar with a second stack of Tritanium beside the first. */
function twoStacks() {
  const panel = inventoryPanel();
  const items = [...panel.hangar.list.items, packedRow({ itemID: 101, typeID: 34, categoryID: 4, flagID: 4, quantity: 250, singleton: 0 })];
  return { ...panel, hangar: { ...panel.hangar, list: { type: "list", items } } };
}

/** The generic call's answer to a call that answers nothing. */
const ANSWERED = (body: Record<string, unknown>) => ({ status: 200, body: { ok: true, service: body.service, method: body.method, result: null, notifications: [] } });

test("Stack All is the client's StackAll on the hangar's own inventory with the hangar's flag, asked only where two stacks of a type lie there", async () => {
  const store = createClientStore();
  dockedAtJita(store);
  let panel: unknown = inventoryPanel();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path !== "/api/bridge/call") return { status: 200, body: panel };
    if (body.method === "GetSelfInvItem") return { status: 200, body: { ok: true, service: body.service, method: body.method, result: packedRow({ itemID: 60003760, typeID: 1531 }), notifications: [] } };
    if (body.method === "List") {
      // Original compiled StackAll1065-1098 reads native quantities/owners, not display singleton booleans.
      const items = (body.kwargs as { flag?: number } | null)?.flag === 36 ? [] : (panel as ReturnType<typeof inventoryPanel>).hangar.list.items.map(row => ({ ...row as object, fields: { ...(row as { fields: object }).fields, ownerID: 90000001, locationID: 60003760, ...((row as { fields: { singleton: number } }).fields.singleton ? { quantity: -1 } : {}) } }));
      return { status: 200, body: { ok: true, service: body.service, method: body.method, result: { type: "list", items }, notifications: [] } };
    }
    return ANSWERED(body);
  });
  const flow = createAppFlow(store, { fetch });
  await flow.loadInventory();

  // One stack of each type: invCache's container lists and asks nothing (invCache.py 1065 to 1093).
  await flow.stackContainer("hangar");
  assert.equal(requests.some((r) => r.path === "/api/bridge/call" && r.body.method === "StackAll"), false);

  panel = twoStacks();
  await flow.loadInventory();
  await flow.stackContainer("hangar");
  // invControllers.StackAll (382 to 388): the container's own StackAll(self.locationFlag), flagHangar for the hangar.
  const safety = { service: "invbroker", method: "List", args: [], kwargs: { flag: 36 }, pilot: true, of: "hangar" };
  assert.equal(store.inventory.get().actionError, null);
  assert.deepEqual(callsOf(requests), [
    safety,
    { service: "invbroker", method: "GetSelfInvItem", args: [], kwargs: null, pilot: true, of: "hangar" },
    { service: "invbroker", method: "List", args: [4], kwargs: null, pilot: true, of: "hangar" },
    safety, safety,
    { service: "invbroker", method: "GetSelfInvItem", args: [], kwargs: null, pilot: true, of: "hangar" },
    { service: "invbroker", method: "List", args: [4], kwargs: null, pilot: true, of: "hangar" },
    { service: "invbroker", method: "StackAll", args: [4], kwargs: null, pilot: true, confirm: true, of: "hangar" },
    safety,
  ]);
  assert.equal(requests.some((r) => r.path === "/api/bridge/inventory/stack"), false);
});

test("boardShip is the page's own call, the ship left beside the ship boarded, then reloads", async () => {
  // menuFunctions.Board (209): ship.Board(itemID, session.shipid or session.stationid), the page's own call since
  // 2026-10-14, the ship the pilot is in as its flight says.
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/call") {
      return { status: 200, body: { ok: true, service: "ship", method: "Board", result: null, notifications: [] } };
    }
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: { docked: true, inSpace: false, stationID: 60003760, shipID: 100 }, notifications: [] } };
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.boardShip(200);

  assert.deepEqual(requests.filter((r) => r.path === "/api/bridge/call").map((r) => r.body), [
    { service: "ship", method: "Board", args: [200, 100], kwargs: null, pilot: true, confirm: true },
  ]);
  assert.equal(requests.filter((r) => r.path === "/api/bridge/inventory").length, 1);
});

/** The generic call's answer to a ship left. */
const LEFT = { status: 200, body: { ok: true, service: "ship", method: "LeaveShip", result: null, notifications: [] } };
/** station.TryLeaveShip (248): GetShipAccess().LeaveShip(shipid), as a pilot's write the page means. */
const theLeaving = (shipID: number) => ({ service: "ship", method: "LeaveShip", args: [shipID], kwargs: null, pilot: true, confirm: true });

/** The generic call's answer to a corvette boarded. */
const BOARDED = { status: 200, body: { ok: true, service: "dogmaIM", method: "CreateNewbieShip", result: null, notifications: [] } };
/** station.CreateNewbieShip (613): sm.RemoteSvc('dogmaIM').CreateNewbieShip(shipID, locationID), as a pilot's write the page means. */
const theBoarding = (shipID: number, dockedAt: number) => ({ service: "dogmaIM", method: "CreateNewbieShip", args: [shipID, dockedAt], kwargs: null, pilot: true, confirm: true });
/** The pilot's flight: docked in a hull that is neither a capsule nor a corvette, but for what is said otherwise. */
const flightIn = (more: Record<string, unknown> = {}) => ({ status: 200, body: { ok: true, flight: { inSpace: false, docked: true, stationID: 60003760, structureID: null, solarSystemID: 30000142, shipID: 9001, shipTypeID: 648, shipGroupID: 28, shipIsCapsule: false, ...more }, notifications: [] } });
/** A stand-in BFF that answers the pilot's flight, the two swaps of its ship, and the panel. */
function swapsBff(flight: Record<string, unknown> = {}, boarded: { status: number; body: unknown } = BOARDED) {
  return makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return flightIn(flight);
    }
    if (path === "/api/bridge/call") {
      return body.method === "CreateNewbieShip" ? boarded : LEFT;
    }
    return { status: 200, body: inventoryPanel() };
  });
}
const callsOf = (requests: Recorded[]) => requests.filter((r) => r.path === "/api/bridge/call").map((r) => r.body);
const panelReads = (requests: Recorded[]) => requests.filter((r) => r.path === "/api/bridge/inventory" && r.method === "GET").length;
/** The question the pilot is asked, answered as told; and how often it was asked. */
function pilotSays(answer: boolean) {
  const asked: string[] = [];
  return { asked, sure: async () => { asked.push("sure"); return answer; } };
}

test("boardCorvette and leaveShip each make the page's own call for the ship the pilot is in; each then reloads", async () => {
  const store = createClientStore();
  const { fetch, requests } = swapsBff();
  const flow = createAppFlow(store, { fetch });

  // Load first so leaveShip can name the real active hull.
  await flow.loadInventory();
  await flow.boardCorvette(pilotSays(true).sure);
  await flow.leaveShip();

  assert.deepEqual(callsOf(requests), [theBoarding(9001, 60003760), theLeaving(9001)]);
  assert.equal(requests.some((r) => r.path === "/api/bridge/ship/board-corvette" || r.path === "/api/bridge/ship/leave"), false, "neither route is asked");
  // Each mutation reloaded the panel (plus the explicit initial load).
  assert.equal(panelReads(requests), 3);
  assert.equal(store.inventory.get().actionError, null);
});

test("the pilot is asked before a hull is left for a corvette, and a no asks the server nothing and reads nothing again", async () => {
  const store = createClientStore();
  const { fetch, requests } = swapsBff();
  const flow = createAppFlow(store, { fetch });
  const pilot = pilotSays(false);

  await flow.loadInventory();
  await flow.boardCorvette(pilot.sure);

  // station.CreateNewbieShip (608 to 611): asked unless in a capsule, and on anything but yes it returns.
  assert.deepEqual([pilot.asked, callsOf(requests), panelReads(requests)], [["sure"], [], 1]);
  // And nothing at all after the pilot's flight was read: no bay, no fitting.
  assert.deepEqual(requests.map((r) => r.path), ["/api/bridge/inventory", "/api/bridge/flight/status"]);
  assert.equal(store.inventory.get().actionError, null);
});

test("from a capsule the pilot is asked nothing; where it is not known whether the hull is one, the pilot is asked", async () => {
  for (const [flight, questions] of [[{ shipTypeID: 670, shipGroupID: 29, shipIsCapsule: true }, []], [{ shipTypeID: null, shipGroupID: null, shipIsCapsule: null }, ["sure"]]] as const) {
    const store = createClientStore();
    const { fetch, requests } = swapsBff(flight);
    const flow = createAppFlow(store, { fetch });
    const pilot = pilotSays(true);

    await flow.boardCorvette(pilot.sure);

    assert.deepEqual([pilot.asked, callsOf(requests)], [questions, [theBoarding(9001, 60003760)]], JSON.stringify(flight));
    assert.equal(store.inventory.get().actionError, null);
  }
});

test("aboard a corvette nothing is asked of the pilot or the server, and the panel says why", async () => {
  const store = createClientStore();
  const { fetch, requests } = swapsBff({ shipTypeID: 588, shipGroupID: 237 });
  const flow = createAppFlow(store, { fetch });
  const pilot = pilotSays(true);

  await flow.boardCorvette(pilot.sure);

  // station.CreateNewbieShip (606): refused by the client itself.
  assert.deepEqual([pilot.asked, callsOf(requests)], [[], []]);
  assert.match(store.inventory.get().actionError ?? "", /already aboard a corvette/);
});

test("a pilot that is not docked boards nothing; one docked in a structure names the structure; and the ship named is the flight's", async () => {
  const flying = createClientStore();
  const inSpace = swapsBff({ inSpace: true, docked: false, stationID: null, structureID: null });
  await createAppFlow(flying, { fetch: inSpace.fetch }).boardCorvette(pilotSays(true).sure);
  assert.deepEqual(callsOf(inSpace.requests), [
    { service: "keeper", method: "GetCurrentDungeonForCharacter", args: [], kwargs: null, pilot: true },
  ]);
  assert.match(flying.inventory.get().actionError ?? "", /docked/);

  // session.stationid or session.structureid (598). And the ship is godma's own, which the flight says: the
  // panel's word for it is not asked for.
  const docked = createClientStore();
  const inStructure = swapsBff({ stationID: null, structureID: 1030000000001, shipID: 7007 });
  const flow = createAppFlow(docked, { fetch: inStructure.fetch });
  await flow.loadInventory();
  await flow.boardCorvette(pilotSays(true).sure);
  assert.deepEqual(callsOf(inStructure.requests), [theBoarding(7007, 1030000000001)]);
  assert.equal(docked.inventory.get().actionError, null);
});

test("after a swap of its ship the pilot's flight is read again: the panel goes by the hull the pilot is in now", async () => {
  const store = createClientStore();
  let hull: Record<string, unknown> = {};
  const { fetch } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return flightIn(hull);
    }
    if (path === "/api/bridge/call") {
      // The swap is done when the call is answered: the BFF watches it.
      const corvette = body.method === "CreateNewbieShip";
      hull = corvette ? { shipID: 9002, shipTypeID: 588, shipGroupID: 237 } : { shipID: 9003, shipTypeID: 670, shipGroupID: 29, shipIsCapsule: true };
      return corvette ? BOARDED : LEFT;
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.boardCorvette(pilotSays(true).sure);
  // corvetteButton.py: the lobby's button goes by the ship the session is in now.
  const aboard = store.flight.get().status;
  assert.deepEqual([aboard?.shipID, aboard?.shipGroupID, aboard?.shipIsCapsule], [9002, 237, false]);

  await flow.leaveShip();
  const after = store.flight.get().status;
  assert.deepEqual([after?.shipID, after?.shipGroupID, after?.shipIsCapsule], [9003, 29, true]);
});

test("a corvette the server refuses is said in the panel, in the page's words for that refusal", async () => {
  const store = createClientStore();
  const { fetch, requests } = swapsBff({}, { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "AlreadyInNewbieShip" } });
  const flow = createAppFlow(store, { fetch });

  await flow.boardCorvette(pilotSays(true).sure);

  assert.deepEqual(callsOf(requests), [theBoarding(9001, 60003760)]);
  // The server's word is a key (dogma Handle_CreateNewbieShip): the page has a sentence for each of its three.
  assert.equal(store.inventory.get().actionError, "You are already aboard a corvette.");
});

test("leaveShip before the panel has loaded asks the pilot's flight which ship it is in, and names that one", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: { inSpace: false, docked: true, stationID: 60003760, solarSystemID: 30000142, shipID: 7007 }, notifications: [] } };
    }
    if (path === "/api/bridge/call") {
      return LEFT;
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.leaveShip();

  const order = requests.map((r) => r.path).filter((path) => path === "/api/bridge/flight/status" || path === "/api/bridge/call");
  // The flight before the call, for the ship to name; and again after the swap, for the hull the pilot is in now.
  assert.deepEqual(order, ["/api/bridge/flight/status", "/api/bridge/call", "/api/bridge/flight/status"]);
  assert.deepEqual(requests.find((r) => r.path === "/api/bridge/call")!.body, theLeaving(7007));
});

test("with no ship known from the panel or the flight, nothing is asked to be left, and the page says so", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/flight/status") {
      return { status: 200, body: { ok: true, flight: { inSpace: false, docked: true, stationID: 60003760, shipID: null }, notifications: [] } };
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.leaveShip();

  assert.equal(requests.some((r) => r.path === "/api/bridge/call" || r.path === "/api/bridge/ship/leave"), false);
  assert.match(String(store.inventory.get().actionError), /Which ship this is is not known yet/);
});

test("a leaving the server refuses is said in the panel, in its words", async () => {
  const store = createClientStore();
  const { fetch } = makeFakeFetch((path) => {
    if (path === "/api/bridge/call") {
      return { status: 409, body: { ok: false, error: "CALL_REFUSED", message: "A session change is already in progress." } };
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadInventory();
  await flow.leaveShip();

  assert.match(String(store.inventory.get().actionError), /A session change is already in progress/);
});

test("a refused StackAll backing read reaches the client's exception handler", async () => {
  const store = createClientStore();
  dockedAtJita(store);
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/call") {
      return { status: 403, body: { ok: false, error: "CALL_NOT_ALLOWED", message: "nope" } };
    }
    return { status: 200, body: twoStacks() };
  });
  const flow = createAppFlow(store, { fetch });
  await flow.loadInventory();
  const readsBefore = requests.filter((r) => r.path === "/api/bridge/inventory").length;

  await flow.stackContainer("hangar");

  // Original compiled invCache.StackAll1065 reads itemID before List or locking;
  // a refused backing read propagates to the caller's exception handler.
  assert.equal(
    store.inventory.get().actionError,
    "This client is not allowed to ask the game server for that.",
  );
  // The backing read refused before StackAll could scan or call its remote.
  assert.equal(requests.filter((r) => r.path === "/api/bridge/inventory").length, readsBefore);
});

test("a lost session during a mutation flips the character offline and rethrows", async () => {
  const store = createClientStore();
  store.apply({
    type: "character/online",
    character: {
      characterID: 140000003,
      characterName: "Test Three",
      stationID: 60003760,
      structureID: null,
      solarSystemID: 30000142,
      corporationID: 98000000,
    },
    station: null,
  });
  const { fetch } = makeFakeFetch(() => ({
    status: 404,
    body: { ok: false, error: "SESSION_NOT_FOUND", message: "gone" },
  }));
  const flow = createAppFlow(store, { fetch });

  await assert.rejects(() => flow.boardShip(200));
  assert.equal(store.station.get().online, null, "character flipped offline");
});

// --- Station repair shop -----------------------------------------------------
// The docked panel's "Repair ship" is a QUOTE first and a charge second, so the
// two halves are tested apart: the quote names the hull and everything fitted
// to it and reports only what the shop calls damaged; the repair posts exactly
// the ids it was given, confirmed.

function fittingPanel() {
  return {
    ok: true,
    activeShipID: 9001,
    stationID: 60003760,
    slots: { type: "list", items: [packedRow({ itemID: 5001, typeID: 3634, groupID: 53, flagID: 27 })] },
    // The hull's own slot counts (14 high / 13 mid / 12 low / 1137 rig) — without
    // them the fit has nowhere to put the module and the quote would miss it.
    shipInfo: {
      type: "dict",
      entries: [
        [
          9001,
          {
            type: "object",
            name: "util.KeyVal",
            args: {
              type: "dict",
              entries: [
                ["itemID", 9001],
                ["attributes", { type: "dict", entries: [[14, 4], [13, 2], [12, 5], [1137, 3]] }],
              ],
            },
          },
        ],
      ],
    },
    online: { type: "list", items: [5001] },
    errors: { slots: null, shipInfo: null, online: null },
  };
}

/** The repair shop's calls, as the page's own: the quote a pilot's read, a repair a pilot's write the page means. */
const theShopsCall = (method: string, args: readonly unknown[], write: boolean) => ({ service: "repairSvc", method, args, kwargs: null, pilot: true, ...(write ? { confirm: true } : {}) });
const shopAnswers = (method: string, result: unknown) => ({ status: 200, body: { ok: true, service: "repairSvc", method, result, notifications: [] } });
const callsOfTheShop = (requests: Recorded[]) => requests.filter((r) => r.path === "/api/bridge/call" && r.body.service === "repairSvc").map((r) => r.body);
const dockedAt = (where: Record<string, unknown>) => ({ status: 200, body: { ok: true, flight: { inSpace: false, docked: true, stationID: 60003760, structureID: null, solarSystemID: 30000142, shipID: 9001, ...where }, notifications: [] } });
/** A quote in hand: a hull and a module under it, 1250 and 0.5 ISK. */
const A_QUOTE = [{
  itemID: 9001,
  repairItemIDs: [9001, 5001],
  damagedParts: 2,
  parts: [{ itemID: 9001, typeID: null, damage: 10, maxHealth: 100, cost: 1250 }, { itemID: 5001, typeID: null, damage: 1, maxHealth: 10, cost: 0.5 }],
  cost: 1250.5,
}];

test("quoteShipRepair asks the shop by the page's own call for the hull and its fitted modules, and reports only the damaged", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/fitting") {
      return { status: 200, body: fittingPanel() };
    }
    if (path === "/api/bridge/call" && body.service === "repairSvc") {
      return shopAnswers("GetRepairQuotes", {
        type: "dict",
        entries: [
          [9001, { type: "list", items: [{ type: "packedrow", fields: { cost: 1250 } }] }],
          [5001, { type: "list", items: [] }],
        ],
      });
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadInventory();
  const quote = await flow.quoteShipRepair();

  // repair.GetRepairQuotes (base_repairshop.py 63): the hull and the fitted module, as a pilot's read.
  assert.deepEqual(callsOfTheShop(requests), [theShopsCall("GetRepairQuotes", [[9001, 5001]], false)]);
  assert.equal(requests.some((r) => r.path.startsWith("/api/bridge/station/repair")), false, "neither route is asked");
  assert.deepEqual(quote, [{
    itemID: 9001,
    repairItemIDs: [9001],
    damagedParts: 1,
    parts: [{ itemID: 9001, typeID: null, damage: null, maxHealth: null, cost: 1250 }],
    cost: 1250,
  }]);
});

test("quoteShipRepair asks about the hull the session flies even where the hangar panel was never loaded", async () => {
  // Seen live 2026-11-29: a fleet companion fled to a station with its armour
  // hurt, and the quote asked the shop about its modules only. The hull id came
  // from the hangar panel's read, which a companion never makes, so the shop
  // answered nothing damaged and the ship undocked unrepaired.
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return dockedAt({});
    }
    if (path === "/api/bridge/fitting") {
      return { status: 200, body: fittingPanel() };
    }
    if (path === "/api/bridge/call" && body.service === "repairSvc") {
      return shopAnswers("GetRepairQuotes", { type: "dict", entries: [] });
    }
    return { status: 404, body: { ok: false } };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadFlightStatus();
  await flow.quoteShipRepair();

  assert.deepEqual(callsOfTheShop(requests), [theShopsCall("GetRepairQuotes", [[9001, 5001]], false)]);
});

test("quoteShipRepair asks about the hull now flown, not one the hangar panel last saw", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return dockedAt({});
    }
    if (path === "/api/bridge/fitting") {
      return { status: 200, body: fittingPanel() };
    }
    if (path === "/api/bridge/call" && body.service === "repairSvc") {
      return shopAnswers("GetRepairQuotes", { type: "dict", entries: [] });
    }
    // A hangar read from before the pilot boarded hull 9001.
    return { status: 200, body: inventoryPanel({ activeShipID: 200 }) };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadInventory();
  await flow.loadFlightStatus();
  await flow.quoteShipRepair();

  assert.deepEqual(callsOfTheShop(requests), [theShopsCall("GetRepairQuotes", [[9001, 5001]], false)]);
});

test("quoteShipRepair with no hull to quote asks nothing and answers null", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path) => {
    if (path === "/api/bridge/fitting") {
      return { status: 200, body: { ...fittingPanel(), activeShipID: null, slots: { type: "list", items: [] } } };
    }
    return { status: 200, body: inventoryPanel({ activeShipID: null }) };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.loadInventory();

  assert.equal(await flow.quoteShipRepair(), null);
  assert.deepEqual(callsOfTheShop(requests), [], "nothing to quote must not reach the shop");
});

test("repairShip pays for exactly the quoted parts at the quote's cost, by the client's call for a station, then reloads", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return dockedAt({});
    }
    if (path === "/api/bridge/call" && body.service === "repairSvc") {
      return shopAnswers(String(body.method), null);
    }
    if (path === "/api/bridge/fitting") {
      return { status: 200, body: fittingPanel() };
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.repairShip(A_QUOTE);

  // repair.RepairItems (65 to 67): RepairItemsInStation(itemIDs, payment), as a pilot's write the page means.
  assert.deepEqual(callsOfTheShop(requests), [theShopsCall("RepairItemsInStation", [[9001, 5001], 1250.5], true)]);
  assert.equal(requests.some((r) => r.path.startsWith("/api/bridge/station/repair")), false, "the route is not asked");
  assert.ok(requests.some((r) => r.path === "/api/bridge/inventory" && r.method === "GET"), "the panel reloaded");
  assert.equal(store.inventory.get().actionError, null);
});

test("docked in a structure, repairShip asks the structure's own repair, with no payment", async () => {
  const store = createClientStore();
  const { fetch, requests } = makeFakeFetch((path, _method, body) => {
    if (path === "/api/bridge/flight/status") {
      return dockedAt({ stationID: null, structureID: 1030000000001 });
    }
    if (path === "/api/bridge/call" && body.service === "repairSvc") {
      return shopAnswers(String(body.method), null);
    }
    return { status: 200, body: inventoryPanel() };
  });
  const flow = createAppFlow(store, { fetch });

  await flow.repairShip(A_QUOTE);

  // repair.RepairItems (68 and 69): RepairItemsInStructure(itemIDs).
  assert.deepEqual(callsOfTheShop(requests), [theShopsCall("RepairItemsInStructure", [[9001, 5001]], true)]);
  assert.equal(store.inventory.get().actionError, null);
});

test("a refused repair surfaces the server's words instead of charging silently", async () => {
  for (const [message, words] of [
    // The handler's OWN sentence, surfaced rather than thrown.
    ["Modules must be repaired in full.", /Modules must be repaired in full\./],
    // And the one it refuses by a key: the page's sentence for it.
    ["NotEnoughMoney", /There is not enough ISK in the wallet that pays for that\./],
  ] as const) {
    const store = createClientStore();
    const { fetch } = makeFakeFetch((path, _method, body) => {
      if (path === "/api/bridge/flight/status") {
        return dockedAt({});
      }
      if (path === "/api/bridge/call" && body.service === "repairSvc") {
        return { status: 409, body: { ok: false, error: "CALL_REFUSED", message } };
      }
      return { status: 200, body: inventoryPanel() };
    });
    const flow = createAppFlow(store, { fetch });

    await flow.repairShip(A_QUOTE);

    assert.match(store.inventory.get().actionError ?? "", words, message);
  }
});

test("a repair with no price to pay, or with the pilot docked nowhere, asks the shop nothing and says why", async () => {
  for (const [quote, where, words] of [
    [[{ ...A_QUOTE[0]!, cost: null }], dockedAt({}), /did not say what that costs/],
    [A_QUOTE, dockedAt({ inSpace: true, docked: false, stationID: null, structureID: null }), /You must be docked to use the repair shop\./],
  ] as const) {
    const store = createClientStore();
    const { fetch, requests } = makeFakeFetch((path) => (path === "/api/bridge/flight/status" ? where : { status: 200, body: inventoryPanel() }));
    const flow = createAppFlow(store, { fetch });

    await flow.repairShip(quote);

    assert.deepEqual(callsOfTheShop(requests), []);
    assert.match(store.inventory.get().actionError ?? "", words);
  }
});
