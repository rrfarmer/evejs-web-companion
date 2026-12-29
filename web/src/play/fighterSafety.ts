import { isNpcOwner } from "../bridge/mail.ts";
import { isCharacterOwner, isNpcCorporation } from "../bridge/ownerInfo.ts";
import { securityClass, SECURITY_CLASS } from "../bridge/systemSecurity.ts";
import { atWarCanFight, combatEnemy, type OverviewRelationships } from "./overviewFilters.ts";

// crimewatch.const.targetGroupsWithSuspectPenaltyInHighSec and targetGroupsWithNoPenalties.
const suspectInHighSec = new Set([1246, 1249, 1250, 1275, 1276, 1106, 4913]);
const siphon = 1247, capsule = 29, concord = 1000125;

export interface FighterSafetyInput {
  systemID: number | null;
  security: number | null;
  safety?: number | null;
  pilotID?: number | null;
  offensive: boolean;
  target?: {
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

export type FighterSafetyResult = "starter" | "criminal" | "suspect" | { checkCorporation: number } | null;

/** fightersSvc.ActivateAbilitySlotsOnTarget and crimewatchSvc.CanAttackFreely.
 * Leave cases with missing relationship data to the authoritative command check. */
export function fighterSafety(input: FighterSafetyInput): FighterSafetyResult {
  const { target, systemID, security, safety, pilotID, relations, friendlyFire } = input;
  const owner = target?.ownerID ?? target?.characterID;
  if (!target || !owner) return null;
  const character = owner !== target.corporationID && owner !== target.allianceID &&
    isCharacterOwner(owner, id => id === target.characterID || id === pilotID ? "Character" :
      relations?.ownerGroup?.(id) ?? (target.categoryID === 18 ? "Character" : null));
  if (systemID && systemID >= 30100032 && systemID <= 30100084 && character) return "starter";
  if (!input.offensive || security == null || safety == null || safety === 0 || owner === pilotID) return null;
  const band = securityClass(security);
  if (band === SECURITY_CLASS.zero) return null;
  const high = band >= SECURITY_CLASS.high, group = target.groupID ?? 0;
  if (owner === 1 || isNpcOwner(owner)) {
    if (owner === concord) return "criminal";
    if (group === 10 || group === 15) return high ? "criminal" : safety === 2 ? "suspect" : null;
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
