import {
  COMBAT_GROUP_LABELS, SCAN_GROUP, SITE_TYPE, SITE_TYPE_LABELS,
  type ResultWording, type ShownResult,
} from "../bridge/probeResults.ts";
import { romanLevel } from "../bridge/skills.ts";

const SCANNER = "UI/Inflight/Scanner/";
const UNKNOWN = SCANNER + "UnknownSite";
const UNKNOWN_TEXT = SCANNER + "UnknownSiteTooltip";
const TYPE_UNKNOWN = SCANNER + "UnknownType";
const LEVEL = "UI/Agents/AgentEntry/Level";
export const PROBE_INFO_LABELS = [
  UNKNOWN, UNKNOWN_TEXT, TYPE_UNKNOWN, LEVEL, ...Object.values(SITE_TYPE_LABELS).map(label => label + "Tooltip"),
];

const COMBAT_CONTACTS = new Set<number>([
  SCAN_GROUP.ships, SCAN_GROUP.drones, SCAN_GROUP.charges, SCAN_GROUP.structures, SCAN_GROUP.npcs,
  SCAN_GROUP.deployable, SCAN_GROUP.fighters, SCAN_GROUP.starBase, SCAN_GROUP.orbitals,
  SCAN_GROUP.sovereignty, SCAN_GROUP.abyssalTraces,
]);

// These are label arguments in explorationSites. Some installed translations
// describe the equipment without including the Show Info placeholder.
const EQUIPMENT: Readonly<Record<number, number>> = {
  [SITE_TYPE.data]: 22175, [SITE_TYPE.relic]: 22177, [SITE_TYPE.gas]: 25266,
};
export const PROBE_TOOL_TYPES = Object.values(EQUIPMENT);
type Result = Pick<ShownResult, "scanGroupID" | "groupID" | "typeID" | "strengthAttributeID" | "difficulty" | "archetypeID">;

export function specialCombatSite(result: Result): number | null {
  return result.strengthAttributeID === SITE_TYPE.combat && result.archetypeID !== null &&
    COMBAT_GROUP_LABELS[result.archetypeID] ? result.archetypeID : null;
}

export interface ProbeInfo {
  title: string;
  detail: string;
  level: string;
  icon: boolean;
  equipment?: { typeID: number; name: string; before: string; after: string };
}

// ScanResultTooltip reads only fields the scanner has disclosed. In particular,
// a weak signal after identification keeps its classification in result history.
export function probeResultInfo(result: Result, wording: ResultWording, descriptionID?: number | null): ProbeInfo | null {
  const { words } = wording;
  const strength = result.strengthAttributeID;
  const icon = strength !== null;
  const levelText = result.difficulty && icon ? romanLevel(result.difficulty) : "";
  const level = levelText ? words(LEVEL, { level: levelText }) ?? `Level ${levelText}` : "";
  const label = strength === null ? null : SITE_TYPE_LABELS[strength];
  if (label && strength !== null) {
    const special = specialCombatSite(result);
    const title = words(special ? COMBAT_GROUP_LABELS[special]! : label) ?? words(label) ?? "";
    const typeID = EQUIPMENT[strength];
    const name = typeID ? wording.typeName(typeID) : null;
    const args = name ? { data_analyzer: name, relic_analyzer: name, gas_harvester: name } : undefined;
    const detail = (special && descriptionID ? wording.messageText(descriptionID) : null) ?? words(label + "Tooltip", args) ?? "";
    const start = name ? detail.indexOf(name) : -1;
    if (typeID && name && start >= 0) {
      return { title, detail, level, icon, equipment: { typeID, name, before: detail.slice(0, start), after: detail.slice(start + name.length) } };
    }
    return { title, detail, level, icon };
  }
  const contact = result.scanGroupID !== null && COMBAT_CONTACTS.has(result.scanGroupID);
  if (!contact && icon) return null;
  const group = contact && result.groupID !== null ? wording.groupName(result.groupID) : null;
  const type = contact && result.typeID !== null ? wording.typeName(result.typeID) : null;
  const detail = type ?? (group ? words(TYPE_UNKNOWN) ?? "Type unknown" : words(UNKNOWN_TEXT) ?? "Requires 25% signal to identify.");
  return { title: group ?? words(UNKNOWN) ?? "Unidentified contact", detail, level, icon };
}
