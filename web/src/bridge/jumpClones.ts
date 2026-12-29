import { readCRowset, readKeyVal, readPackedRow, readPlainJsonField, readRowsetRows, unwrapLong, type JsonValue } from "./wire.ts";
import { filetimeToUnixMs } from "./activity.ts";
import { sessionTimeLeft, type SessionChangeSample } from "./sessionTimer.ts";

export interface JumpCloneImplant {
  readonly typeID: number;
  readonly slot?: number;
  readonly itemID?: number;
}

export interface JumpClone {
  readonly id: number;
  readonly locationID: number;
  readonly name: string;
  readonly implants: readonly number[];
  readonly implantRows?: readonly JumpCloneImplant[];
}

export interface JumpCloneState {
  readonly clones: readonly JumpClone[];
  readonly lastJumpMs: number | null;
}

export interface CloneJumpQuote {
  readonly clone: JumpClone;
  readonly origin: number;
  readonly shipID: number;
  readonly leavesShip: boolean;
  readonly price: number;
  readonly sessionChange?: SessionChangeSample;
}

export interface CloneJumpWarning {
  readonly quote: CloneJumpQuote;
  readonly message: string;
}

export type CloneJumpProgress = (step: "waiting" | "leaving" | "jumping", seconds?: number) => void;

interface CloneJumpPreparation {
  current(): boolean;
  review(): Promise<CloneJumpQuote>;
  disembark(shipID: number): Promise<number>;
  progress?: CloneJumpProgress;
  wait(ms: number): Promise<void>;
  now(): number;
}

// clonejumpsvc.UnboardShipAndCloneJump_thread waits for any existing session
// timer AND the fresh timer after LeaveShip. Revalidate the quote on each
// boundary. Neither write can be replayed by the timer.
export async function prepareCloneJump(original: CloneJumpQuote, io: CloneJumpPreparation): Promise<CloneJumpQuote> {
  let expected = original;
  const check = () => {
    if (!io.current()) throw new Error("Clone jump cancelled because the pilot session changed.");
  };
  for (;;) {
    check();
    const latest = await io.review();
    check();
    if (latest.shipID !== expected.shipID || latest.origin !== expected.origin || latest.leavesShip !== expected.leavesShip ||
        latest.price !== expected.price || latest.clone.id !== expected.clone.id ||
        latest.clone.locationID !== expected.clone.locationID) {
      throw new Error("Your ship, station, destination or jump price changed. Review the jump again.");
    }

    const sample = latest.sessionChange;
    const left = sample && sessionTimeLeft(sample, io.now());
    if (sample && left && left > 0) {
      if (!sample.rate) throw new Error("The session timer is paused. Try again when it resumes.");
      const delay = left / sample.rate;
      if (!Number.isFinite(delay)) throw new Error("The session timer is unavailable.");
      for (let seconds = Math.floor(delay / 1000) + 1; seconds > 0; seconds--) {
        io.progress?.("waiting", seconds);
        await io.wait(1000);
        check();
      }
      continue;
    }
    if (!latest.leavesShip) return latest;
    io.progress?.("leaving");
    const capsuleID = await io.disembark(latest.shipID);
    check();
    if (!Number.isSafeInteger(capsuleID) || capsuleID <= 0 || capsuleID === latest.shipID) {
      throw new Error("The pilot did not disembark into a capsule at this location.");
    }
    expected = { ...latest, shipID: capsuleID, leavesShip: false };
  }
}

export const CLONE_JUMP_COOLDOWN_ATTRIBUTE = 1921;

export function cloneJumpCooldownEnd(lastJump: number | null, hours: unknown): number | null {
  return lastJump !== null && typeof hours === "number" && Number.isFinite(hours) && hours > 0
    ? lastJump + Math.round(hours) * 3_600_000 : null;
}

export function cloneBayAvailable(serviceIDs: readonly number[] | null | undefined, structure: boolean): boolean {
  return serviceIDs?.some(id => structure ? id === 10 : [10, 11, 12, 24].includes(id)) === true;
}

export function checkedJumpClone(expected: JumpClone, state: JumpCloneState): JumpClone {
  const actual = state.clones.find(clone => clone.id === expected.id);
  if (!actual || actual.locationID !== expected.locationID || actual.name !== expected.name ||
      actual.implants.length !== expected.implants.length ||
      actual.implants.some((typeID, index) => typeID !== expected.implants[index] ||
        actual.implantRows?.[index]?.slot !== expected.implantRows?.[index]?.slot ||
        actual.implantRows?.[index]?.itemID !== expected.implantRows?.[index]?.itemID)) {
    throw new Error("The jump clone changed. Refresh the roster.");
  }
  return actual;
}

export function jumpCloneLocationKind(id: number): "station" | "structure" {
  return id >= 60_000_000 && id < 64_000_000 ? "station" : "structure";
}

function cloneRows(value: JsonValue | undefined): readonly Readonly<Record<string, JsonValue | undefined>>[] {
  const packed = readCRowset(value);
  if (packed !== null) return packed.map(row => ({
    jumpCloneID: readPackedRow(row, "jumpCloneID"), ownerID: readPackedRow(row, "ownerID"),
    locationID: readPackedRow(row, "locationID"), typeID: readPackedRow(row, "typeID"), cloneName: readPackedRow(row, "cloneName"),
    slot: readPackedRow(row, "slot"), itemID: readPackedRow(row, "itemID"),
  }));
  if (readPlainJsonField(value, "type") === "object" && String(readPlainJsonField(value, "name")).endsWith(".Rowset")) {
    return readRowsetRows(value);
  }
  throw new Error("The jump clone roster could not be read.");
}

export interface ShipClone {
  readonly id: number;
  readonly ownerID: number;
}

export function decodeShipClones(rows: JsonValue, shipID: number): ShipClone[] {
  return cloneRows(rows).map(row => {
    const id = Number(unwrapLong(row.jumpCloneID)), ownerID = Number(unwrapLong(row.ownerID));
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(ownerID) || ownerID <= 0 ||
        Number(unwrapLong(row.locationID)) !== shipID) throw Error("The installed clones do not match the active ship.");
    return { id, ownerID };
  });
}

export function decodeJumpClones(state: JsonValue): JumpCloneState {
  const rows = readKeyVal(state, "clones");
  const implantRows = readKeyVal(state, "implants");
  if (!rows || implantRows === undefined) throw new Error("The jump clone roster could not be read.");
  const implants = new Map<number, JumpCloneImplant[]>();
  // EveSharper represents an empty implant collection with Python None.
  for (const row of implantRows === null ? [] : cloneRows(implantRows)) {
    const id = Number(unwrapLong(row.jumpCloneID));
    const typeID = Number(unwrapLong(row.typeID));
    const itemID = Number(unwrapLong(row.itemID)), slot = Number(unwrapLong(row.slot));
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(typeID) || typeID <= 0)
      throw new Error("The jump clone's implants could not be read.");
    const installed = implants.get(id) ?? [];
    installed.push({ typeID, ...(Number.isSafeInteger(itemID) && itemID > 0 && { itemID }),
      ...(Number.isSafeInteger(slot) && slot > 0 && { slot }) });
    implants.set(id, installed);
  }
  const clones = cloneRows(rows).flatMap(row => {
    const id = Number(unwrapLong(row.jumpCloneID));
    const locationID = Number(unwrapLong(row.locationID));
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(locationID) || locationID <= 0) return [];
    const name = typeof row.cloneName === "string" ? row.cloneName : readPlainJsonField(row.cloneName, "value");
    const details = implants.get(id) ?? [];
    details.sort((a, b) => (a.slot ?? Infinity) - (b.slot ?? Infinity));
    return [{ id, locationID, name: typeof name === "string" ? name : "", implants: details.map(row => row.typeID),
      ...(details.some(row => row.slot || row.itemID) && { implantRows: details }) }];
  });
  const lastJump = unwrapLong(readKeyVal(state, "timeLastJump"));
  return { clones, lastJumpMs: lastJump && lastJump > 0n ? filetimeToUnixMs(lastJump) : null };
}
