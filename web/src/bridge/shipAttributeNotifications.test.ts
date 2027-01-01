// godma.OnMultiEvent_ and BroadcastFilteredGSF. The targeted shield boost
// uses EveSharper Session.PackShipEffect with a single eight-second cycle.

import test from "node:test";
import assert from "node:assert/strict";

import { multiEventShipEffects, multiEventCombatMessages } from "./shipAttributeNotifications.ts";

const long = (value: string) => ({ type: "long", value });
const moduleID = long("1990000301"), shipID = long("1990000300"), targetID = long("1990000400");
const begin = long("134387255703400000"), end = long("134387255783400000");
const env = { type: "list", items: [moduleID, 140000001, shipID, targetID, null, { type: "list", items: [] }, 6186, null] };
const start = ["OnGodmaShipEffect", moduleID, 6186, begin, 1, 1, env, begin, 8000, 0, null];
const stop = ["OnGodmaShipEffect", moduleID, 6186, end, 0, 0, env, begin, 8000, 0, null];
const attribute = ["OnModuleAttributeChange", 140000001, shipID, 18, begin, 120, 123, begin];

test("an effect's start and stop in two moments go on in order, as the notice's arguments", () => {
  const told = multiEventShipEffects([{ type: "list", items: [[stop, end], [start, begin], [attribute, begin]] }]);
  assert.deepEqual(told, [start.slice(1), stop.slice(1)]);
});

test("of one moment only the last told for an item's effect goes on", () => {
  const told = multiEventShipEffects([{ type: "list", items: [[stop, end], [start, end]] }]);
  assert.deepEqual(told, [stop.slice(1)]);
});

// godma.OnMultiEvent_ groups the notifications by timestamp and name.
test("each timestamp scatters private notices first and preserves the order of all its damage messages", () => {
  const msg = (attackerID: number, damage: number) => ["OnDamageMessage", { attackerID, damage, attackType: "otherPlayerWeapons" }];
  const t1 = long("134286286103142768"), t0 = long("134286286102830208");
  const target = ["OnTarget", "otheradd", 9002291438000172808];
  const aid = ["OnCombatMessage", "OnRemoteShieldBoostSource", { amount: 45 }];
  const told = multiEventCombatMessages([{ type: "list", items: [
    [target, t0], [msg(807, 0), t1], [aid, t1], [msg(808, 3), t1], [msg(806, 1), t0],
  ] }]);
  assert.deepEqual(told, [msg(806, 1), aid, msg(807, 0), msg(808, 3)].map(([method, ...args]) => ({ method, args })));
});
