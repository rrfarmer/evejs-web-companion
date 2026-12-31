import test from "node:test";
import assert from "node:assert/strict";
import { FittedAttributeChanges } from "./fittedAttributeChanges.ts";
import { moduleAttributeChanges } from "./shipAttributeNotifications.ts";
import type { BoundDogmaAllInfo, DogmaItemInfo } from "./boundDogma.ts";
import { moduleRangeParts } from "../play/moduleTooltip.ts";

const SHIP = 9100, OWNER = 1001, GUN = 9444;
const CHARGE = [SHIP, 28, 210] as const;
const clock = (ticks: number) => String(134431977206520000n + BigInt(ticks));
const long = (value: string | number) => ({ type: "long", value: String(value) });
const row = (key: unknown, attribute: number, value: unknown, wall = 1, owner = OWNER) =>
  ["OnModuleAttributeChange", owner, key, attribute, long(clock(400)), value, 0, long(clock(wall))];

const gun: DogmaItemInfo = {
  itemID: GUN, typeID: 484, locationID: SHIP, flagID: 27, ownerID: OWNER, groupID: 55, categoryID: 7,
  quantity: -1, stacksize: 1, customInfo: null, time: clock(0), wallclockTime: clock(0), activeEffects: null,
  attributes: [{ attributeID: 54, value: 500 }, { attributeID: 158, value: 5375 }, { attributeID: 160, value: 521.25 }],
};
const charge: DogmaItemInfo = {
  ...gun, itemID: null, ownerID: null, typeID: 210, groupID: null, categoryID: null, flagID: 28, sublocation: CHARGE,
  attributes: [{ attributeID: 37, value: 5625 }, { attributeID: 281, value: 7500 },
    { attributeID: 653, value: 255 }, { attributeID: 654, value: 30 }],
};
const info: BoundDogmaAllInfo = {
  activeShipID: SHIP, characterID: OWNER, ships: [gun, charge, { ...charge, flagID: 29, sublocation: [SHIP, 29, 210] }],
  character: null, shipModifiedCharAttributes: null, shipState: null, charBrain: null, systemWideEffectsOnShip: null,
  structureInfo: null, locationInfo: null,
};

function ranges(snapshot: BoundDogmaAllInfo) {
  const read = (item: DogmaItemInfo) => (id: number) => {
    const value = item.attributes.find(entry => entry.attributeID === id)?.value;
    return typeof value === "number" ? value : null;
  };
  const rack = {
    attr: read(snapshot.ships[0]!), chargeAttr: read(snapshot.ships[1]!),
    charge: { typeID: 210, groupID: 384, quantity: 20, name: "Light Missile" },
  };
  return [moduleRangeParts({ ...rack, groupID: 55, rangeAttributeID: 54 }),
    moduleRangeParts({ ...rack, groupID: 511, rangeAttributeID: null })];
}

function listener() {
  const changes = new FittedAttributeChanges();
  const receive = (before: BoundDogmaAllInfo, method: string, args: readonly unknown[]) =>
    changes.receive(before, moduleAttributeChanges(method, args));
  return { changes, receive };
}

test("the tooltip and range rings follow independent turret and loaded missile changes", () => {
  const { receive } = listener();
  const both = receive(info, "OnMultiEvent", [{ items: [
    [{ items: row(long(GUN), 54, { type: "real", value: 237.03125 }) }, 7],
    [row(GUN, 158, 2548.0859375), 7],
    [["OnModuleAttributeChanges", { items: [row({ items: CHARGE.map(long) }, 37, 4078.125), row(CHARGE, 281, 5437.5)] }], 8],
  ] }]);
  assert.deepEqual(ranges(info), [[500, 5375], [42187.5, 0]]);
  assert.deepEqual(ranges(both), [[237.03125, 2548.0859375], [22174.8046875, 0]]);
  assert.equal(both.ships[2], info.ships[2], "another launcher loaded with the same type");
  assert.equal(both.ships[0]!.attributes[2], gun.attributes[2], "the range script did not change tracking");
  const gunBack = receive(both, "OnModuleAttributeChanges", [[row(GUN, 54, 500, 2), row(GUN, 158, 5375, 2)]]);
  assert.deepEqual(ranges(gunBack), [[500, 5375], [22174.8046875, 0]]);
  const restored = receive(gunBack, "OnModuleAttributeChanges", [[row(CHARGE, 37, 5625, 3), row(CHARGE, 281, 7500, 3)]]);
  assert.deepEqual(ranges(restored), ranges(info));
});

test("freshness is per attribute at FILETIME precision, including an unchanged value and a late prime", () => {
  const { changes, receive } = listener();
  const direct = (state: BoundDogmaAllInfo, at: number, value: number, attr = 54) =>
    receive(state, "OnModuleAttributeChange", row(GUN, attr, value, at).slice(1));
  assert.equal(direct(info, 0, 450), info);
  assert.equal(direct(info, 2, 500), info);
  assert.equal(direct(info, 1, 200), info);
  const one = direct(info, 3, 240);
  assert.equal(direct(one, 3, 500), one);
  const two = direct(one, 1, 2020, 158);
  assert.deepEqual(ranges(two)[0], [240, 2020]);
  assert.deepEqual(ranges(changes.prime(info)!), ranges(two));
  const fresh = { ...info, ships: [{ ...gun, wallclockTime: clock(4) }, charge] };
  assert.equal(changes.prime(fresh), fresh);
  assert.equal(direct(fresh, 3, 240), fresh);
  changes.clear();
  assert.deepEqual(ranges(direct(info, 1, 125))[0], [125, 5375]);
});

test("another pilot, hull, removed charge and invalid measurements leave the snapshot alone", () => {
  const { changes, receive } = listener();
  const other = [[row(GUN, 54, 208, 1, OWNER + 1), row([SHIP + 1, 28, 210], 37, 1),
    row([SHIP, 28, 211], 281, 1), row(CHARGE, 37, 4078.125), row(CHARGE, 805, 0),
    row([SHIP, 28, 210, 3], 281, 1), row(GUN, 160, NaN), row(GUN, 54, "bad"), row(SHIP, 54, 1),
    row(null, 281, 1), row(GUN, 805, 1), row(CHARGE, 54, 1)]];
  assert.equal(receive(info, "OnModuleAttributeChanges", other), info);
  const wrong = { ...info, ships: [{ ...gun, ownerID: OWNER + 1 }, { ...gun, locationID: SHIP + 1 }] };
  assert.equal(receive(wrong, "OnModuleAttributeChange", row(GUN, 54, 88).slice(1)), wrong);
  assert.equal(changes.prime(info), info);
});

test("tracking, explosion velocity and radius also use the server reading, including a charge with inventory fields", () => {
  const { changes, receive } = listener();
  const indexed = { ...info, ships: [gun, { ...charge, sublocation: null, itemID: 1234, categoryID: 8 }] };
  const changed = receive(indexed, "OnModuleAttributeChanges", [[
    row(GUN, 160, 375), row(CHARGE, 653, 208), row(CHARGE, 654, 42),
  ]]);
  assert.deepEqual(changed.ships.map(item => item.attributes.map(entry => entry.value)), [[500, 5375, 375], [5625, 7500, 208, 42]]);
  assert.equal(changes.prime({ ...info, ships: [] })?.ships.length, 0);
  assert.equal(changes.prime(info), info, "refitting after removal does not inherit the previous effect");
});

test("an emptied sublocation can receive changes in a later moment and the last simulated change wins a tie", () => {
  const { receive } = listener();
  const speed = (value: number, tick: number, wall: number) => {
    const change = row(CHARGE, 37, value, wall);
    change[4] = long(clock(tick));
    return change;
  };
  const heard = receive(info, "OnMultiEvent", [[
    [speed(4010, 4, 6), long(clock(2))],
    [row(CHARGE, 805, 0, 4), long(clock(1))],
    [speed(111, 3, 7), long(clock(2))],
    [row(CHARGE, 805, 20, 5), long(clock(2))],
    [speed(999, 1, 8), long(clock(1))],
  ]]);
  assert.equal(heard.ships[1]!.attributes[0]!.value, 4010);
});

test("live crystal wear follows its charge tuple without applying heat or another laser's wear", () => {
  const { receive, changes } = listener();
  const laser = { ...gun, attributes: [{ attributeID: 3, value: 2 }] };
  const crystal = (flag: number): DogmaItemInfo => ({
    ...charge, typeID: 23071, sublocation: [SHIP, flag, 23071], flagID: flag, attributes: [{ attributeID: 3, value: 0 }],
  });
  const loaded = { ...info, ships: [laser, crystal(27), crystal(28)] };
  const id = [SHIP, 27, 23071];
  const heard = receive(loaded, "OnMultiEvent", [[
    [row(id, 3, .00025, 4), long(clock(1))],
    [row(id, 3, .0005, 5), long(clock(2))],
    [row(GUN, 3, 10), long(clock(3))],
    [row([SHIP, 27, 246], 3, .9), long(clock(4))],
    [row(id, 3, .2, 6, OWNER + 1), long(clock(5))],
  ]]);
  assert.deepEqual(heard.ships.map(item => item.attributes[0]!.value), [2, .0005, 0]);
  assert.equal(receive(heard, "OnModuleAttributeChange", row(id, 3, .00025, 4).slice(1)), heard);
  assert.equal(changes.prime(loaded)?.ships[1]!.attributes[0]!.value, .0005);
  const fresh = { ...loaded, ships: [laser, { ...crystal(27), wallclockTime: clock(6) }] };
  assert.equal(changes.prime(fresh), fresh, "a fresh crystal of the same type starts clean");
});

test("a burnout clears the stack without displaying a last damage value on the next crystal", () => {
  const { receive, changes } = listener();
  const id = [SHIP, 28, 18036];
  const loaded = { ...info, ships: [{ ...charge, typeID: 18036, sublocation: [SHIP, 28, 18036] as const,
    attributes: [{ attributeID: 3, value: .99 }] }] };
  const worn = receive(loaded, "OnModuleAttributeChange", row(id, 3, .995).slice(1));
  assert.equal(worn.ships[0]!.attributes[0]!.value, .995);
  const gone = receive(worn, "OnMultiEvent", [[
    [row(id, 3, 1, 2), long(clock(2))], [row(id, 805, 0, 2), long(clock(2))],
  ]]);
  assert.equal(gone, worn);
  const replacement = { ...loaded, ships: [{ ...loaded.ships[0]!, attributes: [{ attributeID: 3, value: 0 }] }] };
  assert.equal(changes.prime(replacement), replacement);
});
