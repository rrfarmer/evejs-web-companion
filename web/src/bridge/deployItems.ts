import type { InventoryPlace } from "../store/types.ts";
import { SHIP_HOLDS } from "./shipHolds.ts";
import type { FlightNow } from "./movementWrites.ts";
import type { Ask } from "./ask.ts";
import { decodeLaunched } from "./boundEntityWrites.ts";
import { readDictEntry, type JsonValue } from "./wire.ts";

export interface DeployItem {
  readonly itemID: number;
  readonly typeID: number;
}

export interface DeploymentSource {
  readonly shipID: number;
  readonly systemID: number;
  readonly hold: string;
}

const id = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/** The deploy menu belongs to items directly in the active hull. An open
 * container, station hangar or another ship cannot provide a launch stack. */
export function deploymentSource(flight: FlightNow | null, place: InventoryPlace | null): DeploymentSource | null {
  if (!flight?.inSpace || flight.structureID || !id(flight.shipID) || !id(flight.solarSystemID)) return null;
  const hold = place?.kind === "cargo" ? "cargo" :
    place?.kind === "shipBay" && SHIP_HOLDS.some(h => h.bayKey === place.bay) ? place.bay : null;
  return hold ? { shipID: flight.shipID, systemID: flight.solarSystemID, hold } : null;
}

/** A mixed drag launches only its deployables. The menu is offered only
 * when all selected items can share the action. */
export function deployableSelection(input: readonly DeployItem[], types: ReadonlyMap<number, boolean>): DeployItem[] {
  if (!Array.isArray(input)) return [];
  const accepted = new Map<number, DeployItem>();
  for (const item of input) {
    if (!id(item?.itemID) || !id(item.typeID)) return [];
    if (types.has(item.typeID)) accepted.set(item.itemID, { itemID: item.itemID, typeID: item.typeID });
  }
  return [...accepted.values()];
}

type Stack = DeployItem & { readonly quantity: number };

/** LaunchFromShip places unpackaged items first and limits a deploy action to one per stack. */
export function deploymentStacks(selection: readonly DeployItem[], contents: readonly Stack[] | null): [number, number][] {
  const present = new Map(contents?.map(row => [row.itemID, row]));
  const stacks: [number, number][] = [];
  for (const item of selection) {
    const stack = present.get(item.itemID);
    if (!stack || stack.typeID !== item.typeID || !Number.isSafeInteger(stack.quantity) || !stack.quantity) {
      throw Error("The cargo changed. Select the items again.");
    }
    if (stack.quantity < 0) stacks.unshift([item.itemID, 1]);
    else stacks.push([item.itemID, 1]);
  }
  return stacks;
}

export async function launchForSelf(act: Ask, stacks: readonly [number, number][], pilotID: number, ignoreWarning = false) {
  if (!id(pilotID) || !stacks.length) throw Error("Select cargo in your ship to launch.");
  const answer = await act("ship", "Drop", [{ type: "list", items: stacks }, pilotID, ignoreWarning]);
  // One launch can succeed for some stacks and refuse others. Consolidate
  // repeated messages by label, keeping the last set of substitution values.
  const refusals = new Map<string, { values: JsonValue; fallback: string }>();
  const decoded = decodeLaunched(answer);
  const byStack = new Map(stacks.map(([id]) => [id, decoded?.byStack.get(id) ?? []]));
  for (const pair of decoded?.refusals ?? []) {
    if (!Array.isArray(pair) || typeof pair[0] !== "string" || !pair[0]) continue;
    const values = pair[1] ?? null;
    const notify = readDictEntry(values, "notify");
    const fallback = typeof notify === "string" ? notify : pair[0] === "CantInHighSecSpace" ?
      "You cannot launch this in high security space." : "You cannot deploy that here.";
    refusals.set(pair[0], { values, fallback });
  }
  return { byStack, refusals };
}
