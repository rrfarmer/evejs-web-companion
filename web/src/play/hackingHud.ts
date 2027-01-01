import type { HackBoard, HackUtility } from "../bridge/hacking.ts";

export const HACK_UTILITIES = [
  ["UtilitySelfRepair", "Self Repair", "utilSelfRepair"],
  ["UtilityKernalRot", "Kernel Rot", "utilKernalRot"],
  ["UtilitySecondaryVector", "Secondary Vector", "utilSecondVector"],
  ["UtilityPolymorphicShield", "Polymorphic Shield", "utilPolymorphShield"],
] as const;

// Kernel Rot is instantaneous and the shield counts hits, so neither has
// the pair of numeric substitutions sent for repair and secondary vector.
export function hackUtilityInfo(slot: HackUtility) {
  const entry = HACK_UTILITIES[slot.subtype];
  const args: Record<string, number> = {};
  if (!entry) return { key: "EmptyUtilitySlot", fallback: "Empty utility slot", args };
  const [label, fallback] = entry;
  if (slot.amount !== null) args.amount = slot.amount;
  if (slot.totalDuration !== null) args.turns = slot.totalDuration;
  const ready = slot.subtype === 1 || (slot.totalDuration !== null && (slot.subtype === 3 || slot.amount !== null));
  return { key: ready ? label : null, fallback, args };
}

// VirusInfo uses the first server values as a fixed reference. A repair
// can take coherence above its starting value and a suppressor reduces power.
export function hackVirusGauges(board: Pick<HackBoard, "initialVirus" | "coherence" | "strength">) {
  const initial = board.initialVirus;
  function fraction(value: number, max: number) {
    return max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  }
  return {
    coherence: fraction(board.coherence, (initial?.coherence ?? 0) * 4 / 3),
    strength: fraction(board.strength, (initial?.strength ?? 0) * 2),
    warning: !!initial && board.coherence < 50,
  };
}
