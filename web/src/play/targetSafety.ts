import { isNpcOwner } from "../bridge/mail.ts";
import { HUD_TINTS } from "./hudColors.ts";
import type { DogmaEffectFacts } from "../bridge/dogma/location.ts";
import type { ModuleTooltipRow, TooltipWord } from "./moduleTooltip.ts";
import { isCharacterOwner, isNpcCorporation } from "../bridge/ownerInfo.ts";
import { securityClass, SECURITY_CLASS } from "../bridge/systemSecurity.ts";
import { atWarCanFight, combatEnemy, type OverviewRelationships } from "./overviewFilters.ts";

// crimewatch.const.targetGroupsWithSuspectPenaltyInHighSec and targetGroupsWithNoPenalties.
const suspectInHighSec = new Set([1246, 1249, 1250, 1275, 1276, 1106, 4913]);
const siphon = 1247, capsule = 29, concord = 1000125;

export interface TargetSafetyInput {
  systemID: number | null;
  security: number | null;
  safety?: number | null;
  pilotID?: number | null;
  npcFlags?: ReadonlyMap<number, SafetyWarning> | null;
  target?: {
    typeID?: number | null;
    ownerID?: number | null;
    characterID?: number | null;
    corporationID?: number | null;
    allianceID?: number | null;
    groupID?: number | null;
    categoryID?: number | null;
    securityStatus?: number | null;
    warFactionID?: number | null;
  };
  relations?: OverviewRelationships;
  friendlyFire?: { corporationID: number; allowed: boolean | null };
}

export type SafetyWarning = "criminal" | "suspect";
export type TargetSafetyResult = "starter" | SafetyWarning | { checkCorporation: number } | null;

export function safetyWarning(result: TargetSafetyResult): SafetyWarning | null {
  return result === "criminal" || result === "suspect" ? result : null;
}

export function warningColor(level: SafetyWarning): string {
  return level === "criminal" ? HUD_TINTS.unsafe : HUD_TINTS.partial;
}

export function safetyWarningRow(level: SafetyWarning, word?: TooltipWord | null): ModuleTooltipRow {
  const color = warningColor(level);
  const name = level === "criminal" ? "Criminal action" : "Suspect action";
  const warning = word?.("UI/Crimewatch/SafetyLevel/ModuleRestrictionTooltip", { color })
    || "Your safety setting prevents this action.";
  return {
    icon: "/client-res/ui/texture/crimewatch/crimewatch_suspectcriminal.png", iconSize: 16, iconTint: color,
    text: "<color=#ff" + color.slice(1) + "><b>" + name + "</b></color>\n" + warning, wrapWidth: 300,
  };
}

export type FighterSafetyInput = TargetSafetyInput & { offensive: boolean };
export function fighterSafety(input: FighterSafetyInput): TargetSafetyResult {
  return attackSafety(input, input.offensive);
}

type SafetyEffect = Pick<DogmaEffectFacts, "category" | "rangeAttributeID" | "isOffensive" | "isAssistance">;

/** crimewatchSvc.GetRequiredSafetyLevelForEffect. Only targeted effects use the active lock.
 * A ranged area weapon can be unsafe without any target. Assistance follows the recipient's flags. */
export function moduleSafety(effect: SafetyEffect | null, input: TargetSafetyInput): TargetSafetyResult {
  if (!effect?.isOffensive && !effect?.isAssistance) return null;
  const { target, security, systemID, safety, relations, pilotID } = input;
  if (effect.category === 2) {
    if (!target) return null;
    if (effect.isOffensive) return attackSafety(input, true);
    const owner = target.ownerID ?? target.characterID;
    if (!owner || owner === pilotID || !safety || security == null || securityClass(security) === SECURITY_CLASS.zero) return null;
    if (relations?.criminals?.has(owner)) return "criminal";
    return safety === 2 && relations?.suspects?.has(owner) ? "suspect" : null;
  }
  if (!effect.isOffensive || effect.rangeAttributeID == null) return null;
  if (starterSystem(systemID)) return "starter";
  return safety && security != null && securityClass(security) !== SECURITY_CLASS.zero ? "criminal" : null;
}

function starterSystem(id: number | null): boolean {
  return id !== null && id >= 30100032 && id <= 30100084;
}

/** fightersSvc.ActivateAbilitySlotsOnTarget and crimewatchSvc.CanAttackFreely.
 * Leave cases with missing relationship data to the authoritative command check. */
function attackSafety(input: TargetSafetyInput, offensive: boolean): TargetSafetyResult {
  const { target, systemID, security, safety, pilotID, relations, friendlyFire } = input;
  const owner = target?.ownerID ?? target?.characterID;
  if (!target || !owner) return null;
  const character = owner !== target.corporationID && owner !== target.allianceID &&
    isCharacterOwner(owner, id => id === target.characterID || id === pilotID ? "Character" :
      relations?.ownerGroup?.(id) ?? (target.categoryID === 18 ? "Character" : null));
  if (starterSystem(systemID) && character) return "starter";
  if (!offensive || security == null || safety == null || safety === 0 || owner === pilotID) return null;
  const band = securityClass(security);
  if (band === SECURITY_CLASS.zero) return null;
  const high = band >= SECURITY_CLASS.high, group = target.groupID ?? 0;
  if (owner === 1 || isNpcOwner(owner)) {
    if (owner === concord) return "criminal";
    if (group === 10 || group === 15) return high ? "criminal" : safety === 2 ? "suspect" : null;
    const flag = input.npcFlags?.get(target.typeID ?? -1);
    if (flag === "criminal" || (flag === "suspect" && safety === 2)) return flag;
    return null;
  }
  if (!relations || !pilotID || group === siphon ||
      relations.criminals?.has(owner) || relations.suspects?.has(owner) || relations.engagedWith?.has(owner) ||
      character && Number((target.securityStatus ?? 0).toFixed(1)) <= -5 ||
      combatEnemy(relations.warFactionID, target.warFactionID)) return null;
  const corp = relations.corporationID;
  if (corp && !isNpcCorporation(corp) && band !== SECURITY_CLASS.safe) {
    if (target.corporationID === corp || owner === corp) {
      if (friendlyFire?.corporationID !== corp) return { checkCorporation: corp };
      if (friendlyFire.allowed !== false) return null;
    }
    if (target.corporationID && atWarCanFight(target.corporationID, relations) ||
        target.allianceID && atWarCanFight(target.allianceID, relations)) return null;
    if (relations.warsReady === false && target.corporationID !== corp && owner !== corp) return null;
  }
  const required = group === capsule || high && !suspectInHighSec.has(group) ? 0 : 1;
  return safety <= required ? null : required === 0 ? "criminal" : "suspect";
}
