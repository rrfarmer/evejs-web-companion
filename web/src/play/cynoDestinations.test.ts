import assert from "node:assert/strict";
import test from "node:test";
import type { Session } from "../app/sessions.ts";
import type { StarMapData } from "../app/api.ts";
import type { BoundDogmaAllInfo } from "../bridge/boundDogma.ts";
import { METRES_PER_LIGHT_YEAR as LY } from "../bridge/capitalNavigation.ts";
import type { CynoDestination, CynoOrder } from "../bridge/cynoTravel.ts";
import { fleetBeaconOffers, shipCynoOffers } from "../bridge/fleetBeaconMenu.ts";
import { createClientStore } from "../store/clientStore.ts";
import type { FlightStatus, SpaceSnapshot } from "../store/types.ts";
import { cynoDestinations, shipCynoMenu } from "./cynoDestinations.ts";

const shipID = 44, source = 30002246, system = 30002249;
const flight = { inSpace: true, solarSystemID: source, shipID, structureID: null } as FlightStatus;
const dogma = (portalShip = shipID, activeShipID = shipID) => ({
  activeShipID,
  ships: [
    { itemID: String(shipID), attributes: [{ attributeID: 861, value: 1 }, { attributeID: 3321, value: 5682 }] },
    { categoryID: 7, locationID: String(portalShip), attributes: [{ attributeID: 3318, value: 5681 }] },
  ],
}) as unknown as BoundDogmaAllInfo;
const star = (id: number, name: string, distance: number): StarMapData["systems"][number] =>
  [id, distance * LY, 0, 0, 0, 10000011, 20000001, name, 0.3];
const map: StarMapData = {
  systems: [star(source, "Home", 0), star(system, "Ruchy", 7.09), star(system + 1, "Yonder", 7.1), star(system + 2, "Alpha", 1)],
  jumps: [],
};
const station = { structureID: 1030000000005, typeID: 35840, ownerID: 98000001, solarSystemID: system, state: 1, itemName: "Bastion" };
const shipBeacon = { solarSystemID: system, beaconID: 901, typeID: 28650 };
const device = { solarSystemID: system + 1, ownerID: 55, beaconID: 997 };
const fleet = { ...createClientStore().fleet.get(), authoritativeFleetID: 88,
  jumpBeacons: { 20: shipBeacon, 30: { ...shipBeacon, typeID: 21094, beaconID: 902 }, 40: { ...shipBeacon, solarSystemID: source } },
  deployableBeacons: { 18: device, 19: { ...device, beaconID: 998 }, 20: { ...device, beaconID: 999, ownerID: 30 }, 21: { ...device, solarSystemID: source } },
};
const names = new Map([[20, "Zee"], [30, "Ace"], [55, "Bee"]]);
const view = { source, range: 7, map, fleet,
  directory: [station, { ...station, solarSystemID: system + 1, itemName: "Out" }, { ...station, solarSystemID: source, itemName: "Here" },
    { ...station, solarSystemID: system + 2, itemName: "Zed", structureID: 33 }],
  word: (_key: string, fallback: string) => fallback,
  nameOf: (_kind: string, id: number) => names.get(id) ?? String(id), choose: (_destination: CynoDestination) => {},
};

test("active ship, fitted portal, remote member and conduit eligibility are independent", () => {
  const all = { jump: true, group: true, bridge: true }, none = { jump: false, group: false, bridge: false };
  assert.deepEqual(shipCynoOffers(flight, dogma()), all);
  assert.deepEqual(shipCynoOffers(flight, dogma(55)), { ...all, bridge: false });
  assert.deepEqual(shipCynoOffers(flight, null, { 861: 1 }), { ...none, jump: true });
  assert.deepEqual(shipCynoOffers(flight, dogma(44, 55)), none);
  for (const change of [{ inSpace: false }, { structureID: 44 }, { solarSystemID: 31000001 }]) {
    assert.deepEqual(shipCynoOffers({ ...flight, ...change }, dogma()), none);
  }
  const visible = { ...flight, entities: [{ characterID: 20 }] } as unknown as SpaceSnapshot;
  assert.deepEqual(fleetBeaconOffers(10, 20, flight, visible, dogma(), shipBeacon), none);
  assert.deepEqual(fleetBeaconOffers(10, 10, flight, null, dogma(), shipBeacon), none);
  assert.deepEqual(fleetBeaconOffers(10, 20, flight, null, dogma(), shipBeacon), all);
});

test("member, device and structure lists sort separately and only structures get the tenths range filter", () => {
  const orders: CynoDestination[] = [];
  const rows = cynoDestinations({ ...view, choose: order => orders.push(order) });
  assert.deepEqual(rows.map(row => row?.label ?? null), [
    "Ace · Ruchy · Standard", "Zee · Ruchy · Covert", "Ace · Yonder · Mobile beacon",
    "Bee · Yonder · Mobile beacon", "Bee · Yonder · Mobile beacon", null, "Zed", "Bastion",
  ]);
  rows.forEach(row => row?.run?.());
  assert.deepEqual(orders.map(order => order.kind === "member" ? order.characterID : order.kind === "mobile"
    ? [order.deployableID, order.beacon.beaconID] : order.beacon.structureID), [30, 20, [20, 999], [18, 997], [19, 998], 33, station.structureID]);
});

test("large structure lists group by first and last system initial in blocks of twenty", () => {
  const stars = Array.from({ length: 21 }, (_, i) => star(30000001 + i, String.fromCharCode(65 + i), 1));
  const directory = stars.map(([solarSystemID], i) => ({ ...station, solarSystemID, structureID: i + 1, itemName: "Test " + i })).reverse();
  const args = { ...view, fleet: { ...fleet, authoritativeFleetID: null }, map: { systems: [...stars, star(source, "Home", 0)], jumps: [] }, directory };
  const rows = cynoDestinations(args);
  assert.deepEqual(rows.map(r => [r?.label, r?.sub?.length]), [["A ... T", 20], ["U ... U", 1]]);
  assert.equal(rows[1]?.sub?.[0]?.label, "Test 20");
  assert.equal(cynoDestinations({ ...args, directory: directory.slice(1) }).length, 20);
  const empty = cynoDestinations({ ...args, directory: [] });
  assert.equal(empty[0]?.label, "No Destination");
  assert.equal(empty[0]?.run, undefined);
  const failed = cynoDestinations({ ...view, directory: null });
  assert.match(failed.at(-1)?.label ?? "", /unavailable/);
  assert.ok(failed[0]?.run);
});

test("only opening the submenu reads the directory and a hull change retires the result", async () => {
  const store = createClientStore();
  const orders: CynoOrder[] = [];
  let reads = 0;
  const pilot = { store: { ...store, dogma: { get: () => ({ allInfo: dogma() }) }, fleet: { get: () => fleet },
    fitting: { get: () => ({ activeShipID: shipID, shipAttributes: { 861: 1, 867: 7 } }) } },
    flow: { readCynoBeacons: async () => { reads++; return [station]; }, loadStarMap: async () => map,
      travelToCyno: async (order: CynoOrder) => { orders.push(order); } },
  } as unknown as Session;
  store.apply({ type: "flight/status", status: flight });
  const menu = shipCynoMenu(pilot, shipID, error => assert.fail(String(error)));
  assert.deepEqual(menu.map(row => row.label), ["Jump To", "Bridge To", "Conduit Jump To"]);
  assert.equal(reads, 0);
  for (const top of menu) {
    const targets = await top.loadSub!();
    targets.find(row => row?.label.includes("Mobile"))?.run?.();
    targets.at(-1)?.run?.();
  }
  assert.equal(reads, 3);
  assert.deepEqual(orders.map(x => [x.how, x.destination.kind, x.source, x.shipID]),
    ["jump", "bridge", "group"].flatMap(how => [[how, "mobile", source, shipID], [how, "structure", source, shipID]]));
  const pending = menu[0]!.loadSub!();
  store.apply({ type: "flight/status", status: { ...flight, shipID: 46 } });
  assert.equal((await pending).some(row => row?.run), false);
  assert.deepEqual(shipCynoMenu(pilot, shipID, error => assert.fail(String(error))), []);
});
