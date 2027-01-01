import { abyssalExpiryMs } from "./abyssalKeys.ts";
import { isAbyssalSystem, isVoidSystem } from "./systemRestrictions.ts";
import { readDictEntry, unwrapLong, type JsonValue } from "./wire.ts";

/** Crimewatch TimerType. A room change within a run keeps the original deadline. */
export type PocketType = 11 | 14 | 16;
export interface Pocket {
  readonly timerType: PocketType;
  readonly room: JsonValue | null;
  readonly endTime: JsonValue | null;
}

export interface PocketTimer {
  readonly timerType: PocketType;
  readonly endMs: number;
  readonly clockOffsetMs: number;
}

export function samePocketSpace(type: PocketType, system: number | null): boolean {
  return type === 16 ? isVoidSystem(system) : isAbyssalSystem(system);
}

// The bridge preserves non-text byte strings as Buffer data. Compare the
// opaque identifiers without decoding arbitrary bytes as Unicode.
function contentID(value: JsonValue | null | undefined): string | null {
  if (typeof value === "string") return "s:" + value;
  if (value && typeof value === "object" && "type" in value && value.type === "Buffer" && "data" in value && Array.isArray(value.data)) {
    return "b:" + value.data.join(",");
  }
  return null;
}

export function pocketID(room: JsonValue | null | undefined): string | null {
  return contentID(readDictEntry(room, "content_id"));
}

function withDeadline(current: Pocket | null, timerType: PocketType, endTime: JsonValue | undefined): Pocket | null {
  const end = abyssalExpiryMs(endTime);
  if (end == null || !Number.isSafeInteger(end)) return current;
  if (current?.timerType === timerType && abyssalExpiryMs(current.endTime) === end) return current;
  const room = current && (current.timerType === 16) === (timerType === 16) ? current.room : null;
  return { timerType, room, endTime: endTime! };
}

/** Shared by the held game-port session and its browser's notification stream. */
export function pocketAfter(current: Pocket | null, method: string, args: readonly JsonValue[]): Pocket | null {
  switch (method) {
    case "OnAddExpiryDurationForAbyssalContent": return withDeadline(current, 11, args[0]);
    case "OnAddExpiryDurationForAbyssalPvpContent": return withDeadline(current, 14, args[0]);
    case "OnAddExpiryDurationForVoidSpaceContent": return withDeadline(current, 16, args[0]);
    case "OnVoidSpaceEntered":
    case "OnVoidSpaceRelog":
    case "OnAbyssalLocationEntered": {
      const room = args[0];
      if (!room || typeof room !== "object" || !("type" in room) || room.type !== "dict") return current;
      const isVoid = method !== "OnAbyssalLocationEntered";
      const prior = current && (current.timerType === 16) === isVoid ? current : null;
      const oldID = pocketID(prior?.room);
      const id = pocketID(room);
      const same = prior && (oldID === null || oldID === id);
      const next: Pocket = {
        timerType: isVoid ? 16 : same ? prior.timerType : 11,
        room, endTime: same ? prior.endTime : null,
      };
      return method === "OnVoidSpaceRelog" ? withDeadline(next, 16, readDictEntry(room, "end_time")) : next;
    }
    case "OnAbyssalContentFinished":
    case "OnVoidSpaceContentFinished": {
      if (!current || (current.timerType === 16) !== (method === "OnVoidSpaceContentFinished")) return current;
      const active = pocketID(current.room);
      if (active !== null && active !== contentID(args[0])) return current;
      if (args[1] !== undefined && unwrapLong(args[1]) !== BigInt(current.timerType)) return current;
      return null;
    }
    default: return current;
  }
}
