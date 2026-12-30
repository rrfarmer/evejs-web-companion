import type { FighterFigures } from "../bridge/dogma/fighters.ts";
import type { ModuleTooltipRow, TooltipWord } from "./moduleTooltip.ts";

const labels = {
  title: "UI/Inflight/ModuleRacks/TypeNameWithNumInGroup",
  damage: "UI/Inventory/Fighters/SquadronModuleTooltipWitDamage",
  dps: "UI/Inflight/ModuleRacks/Tooltips/DamagePerSecondAbility",
  range: "UI/Inflight/ModuleRacks/Range",
  falloff: "UI/Inflight/ModuleRacks/RangeWithFalloff",
  speed: "UI/Inflight/MetersPerSecond",
  scan: "UI/Inflight/ModuleRacks/Tooltips/ScanResolution",
  signature: "UI/Inflight/ModuleRacks/Tooltips/SignatureRadius",
};
export const FIGHTER_TIP_LABELS = Object.values(labels);
export const FIGHTER_TIP_ATTRIBUTES = [37, 76, 564, 552] as const;

interface SquadronFacts {
  readonly name: string;
  readonly icon: string | null;
  readonly count: number;
  readonly shortcut: string;
  readonly status: string;
  readonly figures: FighterFigures | null;
  readonly telemetry: { speed: number; shield: number | null; distance: number } | null;
  abilityName(slot: number, abilityID: number): string | null;
  attribute(id: number): { name: string | null; icon: string | null } | null;
}

/** FighterTooltip uses the same module panel as an ability, with a row for each weapon's own reach. */
export function fighterTooltipRows(f: SquadronFacts, word: TooltipWord, fmtDist: (m: number) => string): ModuleTooltipRow[] {
  const typeName = f.count > 1 ? word(labels.title, { typeName: f.name, numInGroup: f.count }) ?? f.count + "× " + f.name : f.name;
  const rows: ModuleTooltipRow[] = [{ text: "<b>" + typeName + "</b>", icon: f.icon, iconSize: 26, shortcut: f.shortcut }];
  function add(text: string, icon: string | null = null) {
    rows.push({ text, iconSize: 24, icon });
  }
  const { figures, telemetry } = f;
  const shield = telemetry?.shield;
  if (shield != null && Number.isFinite(shield) && shield < .99 && f.count > 0) {
    const damagePercentage = Math.round(100 * (1 - Math.max(0, shield)));
    const damage = word(labels.damage, { damagePercentage, numFighters: f.count - 1 })
      ?? "One fighter damaged (" + damagePercentage + "%)";
    add("<color=#ffff5555>" + damage + "</color>");
  }
  for (const attack of figures?.attacks ?? []) {
    const { slot, abilityID, dps, optimal, falloff } = attack;
    if (dps > 0) {
      const abilityName = f.abilityName(slot, abilityID) || "Ability " + (slot + 1);
      add(word(labels.dps, { abilityName, dps }) ?? abilityName + " · " + dps.toFixed(1) + " DPS", "/client-res/ui/texture/icons/drones.png");
    }
    if (optimal > 0) {
      const optimalRange = fmtDist(optimal);
      const range = falloff > 1
        ? word(labels.falloff, { optimalRange, falloffPlusOptimal: fmtDist(optimal + falloff) })
          ?? "Range " + fmtDist(optimal + falloff) + "\nOptimal " + optimalRange
        : word(labels.range, { optimalRange }) ?? "Range " + optimalRange;
      add(range, "/client-res/ui/texture/icons/22_32_15.png");
    }
  }
  if (telemetry) {
    const speed = Math.trunc(telemetry.speed);
    add((word(labels.speed, { speed }) ?? speed + " m/s") + " · " + fmtDist(telemetry.distance), f.attribute(37)?.icon ?? null);
  } else add(f.status);
  if (figures) {
    const range = f.attribute(76);
    if (figures.targeting > 0) add((range?.name || "Targeting range") + "  " + fmtDist(figures.targeting), range?.icon ?? null);
    for (const [id, activeValue, fallback, path, unit] of [
      [564, figures.resolution, "Scan resolution", labels.scan, "mm"],
      [552, figures.signature, "Signature radius", labels.signature, "m"],
    ] as const) {
      if (!(activeValue > 0)) continue;
      const attribute = f.attribute(id);
      const activeName = attribute?.name || fallback;
      add(word(path, { activeName, activeValue }) ?? activeName + "  " + activeValue.toFixed(1) + " " + unit, attribute?.icon ?? null);
    }
  }
  return rows;
}
