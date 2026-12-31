import type { Ask } from "./ask.ts";
import type { DogmaTypeFacts } from "./dogma/location.ts";

export type Offset = [number, number, number];
export type Shot = { at: Offset; end?: Offset };
export type AimShape = "sphere" | "cylinder" | "slice" | "cone";
export type PointWeapon = {
  effectID: number;
  clicks: 2 | 3;
  shape: AimShape | null;
  range: number;
  fixed: boolean;
  radius: number;
};

const shapes: Record<number, AimShape> = { 1: "cylinder", 2: "slice", 3: "cone", 4: "sphere" };

/** PositionalControl._GetModuleBehavior uses the effective fitted attributes when available. */
export function pointWeapon(facts: Pick<DogmaTypeFacts, "attributes" | "defaultEffectID"> | null,
  fitted: (id: number) => number | null): PointWeapon | null {
  const attr = (id: number) => fitted(id) ?? facts?.attributes.find(([key]) => key === id)?.[1] ?? null;
  const count = attr(2269);
  if (!count) return null;
  const effectID = facts?.defaultEffectID;
  if (!effectID || (count !== 1 && count !== 2)) throw new Error("Could not read this weapon’s aiming mode.");
  const shape = shapes[attr(2429) ?? 0] ?? null;
  const range = attr(54);
  const radius = attr(shape === "sphere" ? 2279 : 2263) ?? 0;
  if (range !== null && !(Number.isFinite(range) && range > 0) || !Number.isFinite(radius) || radius < 0)
    throw new Error("Could not read this weapon’s range.");
  return { effectID, clicks: count === 2 ? 3 : 2, shape, range: range ?? 4_000_000, fixed: range !== null && !!attr(2430), radius };
}

export type AimContext = {
  pilot: number | null;
  system: number | null;
  source: number | null;
  module: number;
  type: number;
  ready: boolean;
};

export function sameAim(a: AimContext, b: AimContext): boolean {
  return a.ready && b.ready && !!a.pilot && !!a.source && !!a.system &&
    a.pilot === b.pilot && a.system === b.system && a.source === b.source &&
    a.module === b.module && a.type === b.type;
}

/** Both calls take offsets from the ship. Only the one-point form carries an effect ID. */
export async function sendWeaponAim(act: Ask, moduleID: number, weapon: PointWeapon, shot: Shot): Promise<boolean> {
  const valid = (p: Offset | undefined): p is Offset => p?.length === 3 && p.every(Number.isFinite);
  if (!valid(shot.at) || (weapon.clicks === 3 ? !valid(shot.end) : shot.end !== undefined))
    throw new Error("Choose a valid point in space.");
  const answer = shot.end
    ? await act("superWeaponMgr", "ActivateSlashModule", [moduleID, shot.at, shot.end])
    : await act("superWeaponMgr", "ActivateSinglePointTargetedModule", [moduleID, weapon.effectID, shot.at]);
  return answer === 1;
}
