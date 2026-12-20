// What a slot of the character selection screen says of its character, worked out as the retail client does
// (eve/client/script/ui/login/charSelection/characterSlots.py): the skill in training and how far it is, where the
// character is, and which slots there are.

import { intToRoman } from "./locationsList.ts";
import { skillPointsForLevel } from "./skillSheet.ts";
import type { CharacterSummary } from "../store/types.ts";

const FILETIME_OF_1970 = 116_444_736_000_000_000n;

/** The game's clock (100 ns ticks since 1601) at a JavaScript time. */
export const gameTime = (ms: number): bigint => BigInt(Math.trunc(ms)) * 10_000n + FILETIME_OF_1970;

/** The characters as the screen lists them: the one last on first. */
export function slotsInOrder(characters: readonly CharacterSummary[]): readonly CharacterSummary[] {
  return [...characters].sort((left, right) => {
    const [a, b] = [left.logoffDate ?? 0n, right.logoffDate ?? 0n];
    return a === b ? 0 : a > b ? -1 : 1;
  });
}

export interface SlotTraining {
  readonly skillTypeID: number;
  readonly level: number;
  /** How far the skill is to the level's points, 0 to 1. */
  readonly progress: number;
  readonly timeLeft: bigint;
  /** What is left of the whole queue, where more than this skill is in it; null where it is the last. */
  readonly queueTimeLeft: bigint | null;
}

/**
 * The skill in training (SmallCharacterSlot.LoadSlot, 500 to 532), or null where none is. The progress is the
 * client's own sum: what is trained since the level began, over the points the level ends at.
 */
export function slotTraining(row: CharacterSummary, rank: number | null, now: bigint): SlotTraining | null {
  const { skillTypeID, toLevel, trainingStartTime: start, trainingEndTime: end } = row;
  if (skillTypeID === null || toLevel === null || start === null || end === null) return null;
  const left = (time: bigint): bigint => (time > now ? time - now : 0n);
  let progress = 0;
  if (row.finishSP !== null && row.finishSP > 0 && rank !== null && end > start) {
    const fromSP = skillPointsForLevel(rank, toLevel - 1);
    const elapsed = Math.min(1, Number(now - start) / Number(end - start));
    const trained = elapsed * (row.finishSP - fromSP) + ((row.trainedSP ?? fromSP) - fromSP);
    progress = Math.max(0, Math.min(1, trained / row.finishSP));
  }
  const queueEnd = row.queueEndTime;
  return {
    skillTypeID,
    level: Math.min(5, toLevel),
    progress,
    timeLeft: left(end),
    queueTimeLeft: queueEnd !== null && queueEnd !== end ? left(queueEnd) : null,
  };
}

export interface StationPlace {
  readonly celestialIndex: number | null;
  readonly orbitIndex: number | null;
}

/**
 * A station as the slot writes it, "[VI - 2] DED Testing Facilities": the planet and moon by number, and the name
 * without them. A name that does not begin with its orbit is left whole, as is one whose place is not known.
 */
export function dockedPlaceText(stationName: string, systemName: string, place: StationPlace | null): string {
  if (place === null || place.celestialIndex === null || place.celestialIndex <= 0) return stationName;
  const planet = intToRoman(place.celestialIndex);
  const moon = place.orbitIndex !== null && place.orbitIndex > 0 ? place.orbitIndex : null;
  const orbit = `${systemName} ${planet}${moon === null ? "" : ` - Moon ${moon}`} - `;
  const name = stationName.startsWith(orbit) ? stationName.slice(orbit.length) : stationName;
  return `[${planet}${moon === null ? "" : ` - ${moon}`}] ${name}`;
}

/** How many "Add Character" slots stand after the characters: the account's free ones, or one while that is not known. */
export function emptySlots(characters: number, freeSlots: number | null): number {
  if (freeSlots === null) return characters === 0 ? 1 : 0;
  return Math.max(0, freeSlots);
}

export interface PictureBounds {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * GetShipBoundingBox: the part of a ship's silhouette that is not plain black, from its pixels (RGBA, row by row).
 * The whole picture where every pixel is.
 */
export function pictureBounds(pixels: ArrayLike<number>, width: number, height: number): PictureBounds {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      // (a clear pixel draws nothing either)
      if (pixels[at + 3] === 0 || (pixels[at] === 0 && pixels[at + 1] === 0 && pixels[at + 2] === 0)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? { left: 0, top: 0, width, height } : { left, top, width: right - left + 1, height: bottom - top + 1 };
}
