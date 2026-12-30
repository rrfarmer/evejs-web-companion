import { MOON_FRACTURE_MS, moonPullStage, sameMoonPull, type MoonRefinery, type MoonPull, type MoonSchedule } from "../bridge/moonMining.ts";
import type { FittingState, FlightStatus } from "../store/types.ts";
import { STANDUP_MOON_DRILL as MOON_DRILL_TYPE } from "../bridge/moonDrillFx.ts";
export { MOON_DRILL_TYPE };

// The pilot remains docked when taking the seat. A previous hull's
// fitting can still be in the store while the new Dogma data arrives.
export function onlineMoonDrill(
  refinery: Pick<MoonRefinery, "id" | "canControl"> | null,
  status: Pick<FlightStatus, "docked" | "shipID" | "structureID"> | null | undefined,
  fitting: Pick<FittingState, "activeShipID" | "slots"> | null | undefined,
): number | null {
  if (!refinery?.canControl || !status?.docked || status.shipID !== refinery.id || status.structureID !== refinery.id
    || fitting?.activeShipID !== refinery.id) return null;
  return fitting.slots.find(slot => slot.family === "service" && slot.present !== false &&
    slot.module?.typeID === MOON_DRILL_TYPE && slot.module.online)?.module?.itemID ?? null;
}

const icons = { idle: "stopped", pulling: "transit", ready: "ready", fracturing: "fracture" };
export function moonDrillState(
  id: number, schedule: MoonSchedule | null, now: number,
  cycle: { structureID: number; pull: MoonPull; endsAtMs: number } | null,
  inStasis: number | null = null,
) {
  const pull = schedule?.pull ?? null;
  const firing = cycle?.structureID === id && sameMoonPull(cycle.pull, pull);
  const stage = moonPullStage(pull, now, firing);
  const expired = !!pull && !firing && now >= pull.automaticAtMs;
  const checking = !schedule || expired || (stage === "ready" && inStasis !== id);
  const progress = firing ? 1 - (cycle.endsAtMs - now) / MOON_FRACTURE_MS :
    pull && stage === "pulling" ? (now - pull.startedAtMs) / (pull.readyAtMs - pull.startedAtMs) : 0;
  return {
    stage,
    icon: "/client-res/ui/texture/classes/moonmining/icon" + icons[stage] + ".png",
    progress: Math.max(0, Math.min(1, progress)),
    checking,
    action: checking ? null : stage === "idle" ? "schedule" : stage === "ready" ? "fracture" : null,
    expired,
  } as const;
}

export function drillTimeLeft(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  return [min >= 1440 && Math.floor(min / 1440) + "d", min >= 60 && Math.floor(min / 60) % 24 + "h", min % 60 + "m"]
    .filter(Boolean).join(" ");
}
