import { combatReportDetails, type CombatLogReport, type CombatReportItem } from "./combatLog.ts";

const groups = [
  { name: "HighPowerSlots", icon: "8_64_11", fallback: "High Power Slots", first: 27, last: 34 },
  { name: "MediumPowerSlots", icon: "8_64_10", fallback: "Medium Power Slots", first: 19, last: 26 },
  { name: "LowPowerSlots", icon: "8_64_9", fallback: "Low Power Slots", first: 11, last: 18 },
  { name: "RigSlots", icon: "68_64_1", fallback: "Rig Slots", first: 92, last: 99 },
  { name: "SubSystemSlots", icon: "76_64_4", fallback: "Sub System Slots", first: 125, last: 132 },
  { name: "DeedSlot", icon: "40_64_16", fallback: "Quantum Core", first: 180, last: 180 },
  { name: "DroneBay", icon: "2_64_10", fallback: "Drone Bay", first: 87, last: 87 },
  { name: "CargoBay", icon: "3_64_13", fallback: "Cargo Bay", first: 5, last: 5 },
  { name: "Implants", icon: "40_64_16", fallback: "Implants", first: 89, last: 89 },
] as const;
const other = { name: "Other", icon: "3_64_13", fallback: "Other" } as const;

export const KILL_REPORT_PATH = "UI/Corporations/Wars/Killmails/";
// Native SpaceEntitySceneContext covers these destructible types and container groups.
const spacePreviewCategories = new Set([3, 18, 22, 23, 40, 65, 87]);
const spacePreviewGroups = new Set([10, 12, 340, 448, 649]);

export function isCombatReportSpacePreview(categoryID: number | null, groupID: number | null): boolean {
  return (categoryID !== null && spacePreviewCategories.has(categoryID)) || (groupID !== null && spacePreviewGroups.has(groupID));
}

export async function hasPreviewGraphic(typeID: number, signal: AbortSignal): Promise<boolean> {
  const response = await fetch("/client-assets/type-graphic/" + typeID, { signal });
  if (!response.ok) return false;
  const meta = await response.json() as { graphicID: number | null };
  return typeof meta.graphicID === "number" && meta.graphicID > 0;
}

export const KILL_REPORT_BREAKDOWN_WORDS = [
  ...groups.map(group => KILL_REPORT_PATH + group.name),
  ...["InvolvedParties", "TotalDamage", "FinalBlow", "TopDamage", "DamageDone", "FittingAndContent",
    "TotalWorth", "PendInsurance", "LPPaidOut", "BountyPaidOut", "KilledOnBehalf", "SaveFitting", "Destroyed", "Dropped"].map(key => KILL_REPORT_PATH + key),
  "UI/Corporations/Assets/NoItemsFound", "UI/Common/Unknown", "UI/Common/ISK", "UI/LPStore/AmountLP",
  "UI/Fitting/FittingWindow/SimulateShipFitting", "UI/Market/MarketQuote/BuyAll", "UI/Market/MarketQuote/CannotBeBought",
  "UI/Commands/ShowInfo", "UI/Industry/ViewInIndustry", "UI/Inventory/ItemActions/ViewTypesMarketDetails",
  "UI/Inventory/ItemActions/FindInContracts", "UI/Inventory/ItemActions/FindPersonalAssets",
  "UI/Inventory/AssetSearch/KeywordTypeExact", "UI/Compare/CompareButton",
];

export interface CombatReportItemLine {
  readonly item: CombatReportItem;
  readonly result: "destroyed" | "dropped";
  readonly quantity: number;
  readonly depth: number;
}

function itemLines(items: readonly CombatReportItem[], depth = 0): CombatReportItemLine[] {
  return items.flatMap(item => (["destroyed", "dropped"] as const).flatMap(result => {
    const quantity = item[result];
    return quantity > 0 ? [{ item, result, quantity, depth }, ...itemLines(item.contents, depth + 1)] : [];
  }));
}

function mergeFittedStacks(items: readonly CombatReportItem[]): CombatReportItem[] {
  const byType = new Map<number, CombatReportItem>();
  for (const item of items) {
    const first = byType.get(item.typeID);
    byType.set(item.typeID, first ? { ...first, destroyed: first.destroyed + item.destroyed, dropped: first.dropped + item.dropped } : item);
  }
  return [...byType.values()];
}

export type CombatReportAttacker = ReturnType<typeof combatReportDetails>["attackers"][number];

export function combatReportBreakdown(report: CombatLogReport) {
  const { attackers, itemRoots } = combatReportDetails(report);
  const final: CombatReportAttacker | null = report.finalCharacterID || report.finalCorporationID || report.finalShipTypeID ? {
    final: true, characterID: report.finalCharacterID ?? 0, corporationID: report.finalCorporationID ?? 0,
    allianceID: report.finalAllianceID ?? 0, factionID: report.finalFactionID ?? 0, shipTypeID: report.finalShipTypeID ?? 0,
    weaponTypeID: report.finalWeaponTypeID ?? 0, damage: report.finalDamageDone ?? 0, security: String(report.finalSecurityStatus ?? 0),
  } : null;
  const top = attackers[0] ?? null;
  const others = attackers.slice(1).filter(attacker => !attacker.final);
  const parties = Number(final !== null) + Number(top !== null && (final === null ||
    Boolean(top.characterID && top.characterID !== final.characterID))) + others.length;
  const lists = new Map<string, CombatReportItem[]>();
  for (const item of itemRoots) {
    const key = groups.find(group => item.flag >= group.first && item.flag <= group.last)?.name ?? other.name;
    const list = lists.get(key);
    if (list) list.push(item); else lists.set(key, [item]);
  }
  const sections = [...groups, other].flatMap((group, index) => {
    const list = lists.get(group.name);
    if (!list) return [];
    const lines = itemLines(index < 6 ? mergeFittedStacks(list) : list);
    return lines.length ? [{ name: group.name, fallback: group.fallback, icon: group.icon, lines }] : [];
  });
  return { final, top, others, parties, sections };
}
