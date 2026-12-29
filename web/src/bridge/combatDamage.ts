import type { DamageEvent } from "../store/types.ts";
import { isListValue, readDictEntry, readDictPairs, unwrapBool, unwrapLong, unwrapReal } from "./wire.ts";

function positiveID(value: unknown): number | null {
  const n = Number(unwrapLong(value));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** OnDamageMessage is the same dictionary on its own and inside a stamped OnMultiEvent. */
export function decodeCombatDamage(payload: unknown, atMs: number): Omit<DamageEvent, "id"> | null {
  const read = (name: string) => readDictEntry(payload, name);
  const amount = unwrapReal(read("damage"));
  if (amount === null || amount < 0) return null;
  const attackType = read("attackType") ?? "me";
  if (attackType !== "me" && attackType !== "otherPlayer" && attackType !== "otherPlayerWeapons") return null;
  const dealt = attackType === "me";
  const sourceID = positiveID(read("source"));
  const targetID = positiveID(read("target"));
  const attackerID = positiveID(read("attackerID"));
  const owner = read("owner");
  const pair = isListValue(owner) ? owner.items : Array.isArray(owner) ? owner : [];
  const tier = unwrapLong(read("hitQuality"));
  const damageTypes: number[] = [];
  for (const [key, value] of readDictPairs(read("damageAttributes"))) {
    const attributeID = positiveID(key);
    if (attributeID && (unwrapReal(value) ?? 0) > 0 && !damageTypes.includes(attributeID)) damageTypes.push(attributeID);
  }
  return {
    direction: dealt ? "dealt" : "taken", attackType, atMs, amount,
    otherPartyID: dealt ? targetID : sourceID ?? attackerID,
    weaponTypeID: positiveID(read("weapon")), quality: tier === null ? null : Number(tier),
    banked: unwrapBool(read("isBanked")) === true,
    ownerID: positiveID(pair[1]), ownerKind: positiveID(pair[0]) === 4 ? "type" : "owner",
    attackerID, sourceCharID: positiveID(read("sourceCharID")), targetOwnerID: positiveID(read("targetOwnerID")),
    damageTypes,
    routing: {
      observed: read("observed") !== undefined,
      targetID: read("target") !== undefined ? targetID ?? 0 : null,
      hasOwner: owner !== undefined, sourceID,
    },
  };
}
