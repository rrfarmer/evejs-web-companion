import type { BoundDogmaAllInfo } from "../bridge/boundDogma.ts";
import type { SystemEffectSource } from "../bridge/buffBar.ts";
import { readDictPairs, readPythonSetItems, unwrapLong } from "../bridge/wire.ts";
import type { FlightStatus } from "../store/types.ts";

type Flight = Pick<FlightStatus, "inSpace" | "solarSystemID" | "shipID" | "structureID">;
type Prime = Pick<BoundDogmaAllInfo, "activeShipID" | "systemWideEffectsOnShip">;
type Change = { itemID: number; typeID: number; effectID: number; start: boolean };
type Sources = readonly SystemEffectSource[];

function id(value: unknown): number {
  const n = Number(unwrapLong(value));
  return n > 0 && Number.isSafeInteger(n) ? n : 0;
}

/** GetAllInfo keys each set of effect IDs by (sourceItemID, sourceTypeID). */
function decodeSources(raw: unknown): Sources | null {
  if (!raw || typeof raw !== "object" || !("type" in raw) || raw.type !== "dict" ||
      !("entries" in raw) || !Array.isArray(raw.entries)) return null;
  const sources: SystemEffectSource[] = [];
  for (const [key, value] of readDictPairs(raw)) {
    if (!Array.isArray(key) || key.length !== 2) continue;
    const itemID = id(key[0]), typeID = id(key[1]);
    const effectIDs = [...new Set(readPythonSetItems(value)?.map(id).filter(Boolean))];
    if (itemID && typeID && effectIDs.length && !sources.some(source => source.itemID === itemID)) {
      sources.push({ itemID, typeID, effectIDs });
    }
  }
  return sources;
}

function applyChange(before: Sources, { itemID, typeID, effectID, start }: Change): Sources {
  const source = before.find(s => s.itemID === itemID);
  if (!source) return start ? [...before, { itemID, typeID, effectIDs: [effectID] }] : before;
  if (source.typeID !== typeID || source.effectIDs.includes(effectID) === start) return before;
  const effectIDs = start ? [...source.effectIDs, effectID] : source.effectIDs.filter(n => n !== effectID);
  if (!effectIDs.length) return before.filter(s => s !== source);
  return before.map(s => s === source ? { ...source, effectIDs } : s);
}

/** One Dogma prime per location. The game port can return its cached prime
 * on subsequent reads, so an old prime must never undo live start/stop notices. */
export function createSystemWideEffects(publish: (sources: Sources) => void) {
  let seat: { shipID: number; systemID: number; changes: Map<string, Change> | null } | null = null;
  let sources: Sources = [];
  function show(next: Sources) {
    if (sources === next || (!sources.length && !next.length)) return;
    sources = next;
    publish(next);
  }

  function observe(flight: Flight | null): boolean {
    const systemID = flight?.solarSystemID, shipID = flight?.shipID;
    if (!flight?.inSpace || !shipID || !systemID || flight.structureID != null) {
      seat = null;
      show([]);
      return false;
    }
    if (seat?.systemID === systemID && seat.shipID === shipID) return false;
    seat = { systemID, shipID, changes: new Map() };
    show([]);
    return true;
  }

  function beginPrime() {
    const current = seat;
    return (info: Prime | null) => {
      if (!current || current !== seat || !current.changes || id(info?.activeShipID) !== current.shipID) return;
      const base = decodeSources(info?.systemWideEffectsOnShip);
      if (!base) return;
      const next = [...current.changes.values()].reduce(applyChange, base);
      current.changes = null;
      show(next);
    };
  }

  function notice(method: string | null, args: readonly unknown[]): boolean {
    const start = method === "OnSystemWideEffectStart";
    if (!start && method !== "OnSystemWideEffectStop") return false;
    if (!seat) return true;
    const effectID = id(args[0]), itemID = id(args[1]), typeID = id(args[2]);
    if (itemID && typeID && effectID) {
      const change = { itemID, typeID, effectID, start };
      seat.changes?.set(`${itemID}:${typeID}:${effectID}`, change);
      show(applyChange(sources, change));
    }
    return true;
  }

  return { observe, beginPrime, notice, needsPrime: () => !!seat?.changes };
}
