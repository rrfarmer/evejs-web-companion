import type { FleetCenterState } from "../store/types.ts";
import type { ContextEntry } from "./contextMenu.ts";

/** TargetInBar.SetFleetTag displays just the tag. Brackets can also pass a localized target code. */
export function fleetTargetLabel(
  fleet: Pick<FleetCenterState, "availability" | "targetTags">, itemID: number, targetCode = "",
): string {
  if (fleet.availability !== "ready") return "";
  const tag = fleet.targetTags?.get(itemID) ?? "";
  return targetCode && tag ? `${targetCode} / ${tag}` : targetCode || tag;
}

// menusvc.CelestialMenu (1940) sends the single mark, or None for Untag Item.
// The leading space belongs to the menu label only.
export function fleetTagMenu(
  word: (path: string, fallback: string) => string,
  apply: (tag: string | null) => void,
): ContextEntry[] {
  const choice = (mark: string): ContextEntry => ({ label: ` ${mark}`, run: () => apply(mark) });
  const group = (path: string, label: string, marks: string): ContextEntry =>
    ({ path, label: word(path, label), sub: [...marks].map(choice) });
  const tag = "UI/Fleet/FleetSubmenus/FleetTagItem";
  const clear = "UI/Fleet/FleetSubmenus/UntagItem";
  return [
    { path: tag, label: word(tag, "Tag Item"), sub: [
      group("UI/Fleet/FleetTagNumber", "Number", "0123456789"),
      group("UI/Fleet/FleetTagLetter", "Letter", "ABCDEFGHIJXYZ"),
    ] },
    { path: clear, label: word(clear, "Untag Item"), run: () => apply(null) },
  ];
}
