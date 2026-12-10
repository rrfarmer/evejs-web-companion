import type { TypeMetaFacts } from "../app/api.ts";
import { assetSearchTextForType } from "../bridge/assetSearch.ts";
import { COMPARE_CATEGORIES } from "../bridge/dogmaAttributeGroups.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import { findInPersonalAssets } from "./assetsSearch.ts";
import { findInContracts } from "./contractsSearch.ts";
import { showMarketDetails } from "./marketDetails.ts";
import { showInfo } from "./showInfo.ts";
import { compareType } from "./typeCompare.ts";

const labels = {
  info: ["UI/Commands/ShowInfo", "Show Info"],
  market: ["UI/Inventory/ItemActions/ViewTypesMarketDetails", "View Market Details"],
  contracts: ["UI/Inventory/ItemActions/FindInContracts", "Find in Contracts"],
  assets: ["UI/Inventory/ItemActions/FindPersonalAssets", "Find in Personal Assets"],
  compare: ["UI/Compare/CompareButton", "Compare"],
  exact: ["UI/Inventory/AssetSearch/KeywordTypeExact", "typeexact"],
} as const;

export const TYPE_ITEM_MENU_WORDS = Object.values(labels).map(([path]) => path);

// Menusvc sends these types through CelestialMenu even without an item ID.
const celestialCategories = new Set([2, 23, 3, 6, 11, 18, 25, 22, 40, 65, 87, 46]);

export function typeItemMenuEntries(
  typeID: number, typeName: string, facts: TypeMetaFacts | null,
  say: (path: string, fallback: string) => string,
  options: { showBlueprint?: (categoryID: number) => void; infoShift?: boolean; includeAssets?: boolean } = {},
): ContextEntry[] {
  const category = facts?.categoryID ?? 0;
  const celestial = celestialCategories.has(category);
  const option = (key: keyof typeof labels, run: NonNullable<ContextEntry["run"]>): ContextEntry => {
    const [path, fallback] = labels[key];
    return { path, label: say(path, fallback), run };
  };
  const entries: ContextEntry[] = [
    { ...option("info", event => showInfo({ kind: "type", typeID }, { shift: options.infoShift ?? event?.shiftKey })), info: true },
  ];
  const { showBlueprint } = options;
  if (showBlueprint && (category === 9 || category === 34)) entries.push({
    path: "UI/Industry/ViewInIndustry", label: say("UI/Industry/ViewInIndustry", "View in Industry"),
    run: () => showBlueprint(category),
  });
  if (facts?.marketGroupID != null && (!celestial || facts.published)) {
    entries.push(option("market", () => showMarketDetails(typeID)));
  }
  if (facts?.published) {
    entries.push(option("contracts", () => findInContracts(typeID)));
    if (options.includeAssets !== false) {
      entries.push(option("assets", () => findInPersonalAssets(assetSearchTextForType(say(...labels.exact), typeName))));
    }
  }
  if (celestial ? facts?.published : COMPARE_CATEGORIES.includes(category)) {
    entries.push(option("compare", () => compareType(typeID)));
  }
  return entries;
}
