import type { TypeMetaFacts } from "../app/api.ts";
import { formatTemplate, plainText } from "./clientWords.ts";
import { combatReportDetails, type CombatLogReport } from "./combatLog.ts";
import { shownSecurity } from "./systemSecurity.ts";
import { isShipFittingFlag } from "./fittingContents.ts";
import type { JsonValue } from "./wire.ts";
import { resolvedName, type NameRef, type NamesState, type WordsState } from "../store/names.ts";

const mailPath = "UI/Util/CommonUtils/";
const mailLabels = ["KillMail", "KillMailHeaderWithShip", "KillMailHeaderWithStructure",
  "KillMailPlayerAttacker", "KillMailPlayerAttackerWithFinalBlow", "KillMailMPCAttackerWithFinalBlow",
  "KillMailNPCAttacker", "KillMailDroppedItems", "KillMailDestroyedItems", "KillMailLostItem",
  "KillMAilLostStack", "KillMailLostStackBPC", "KillMailLostItemBPC", "KillMailItemLocation", "InContainer"];
const STRUCTURE_DEED_FLAG = 180;
const CATEGORY_BLUEPRINT = 9;
const SINGLETON_BLUEPRINT_COPY = 2;
const itemLocations = {
  cargo: "UI/Generic/Cargo", drone: "UI/Common/DroneBay", implant: "UI/Common/Implant", other: "UI/Common/Other",
};

export const COMBAT_REPORT_WORDS = [
  "UI/Common/Unknown", "UI/Common/None", ...mailLabels.map(key => mailPath + key), ...Object.values(itemLocations),
];

export function combatReportNameRefs(reports: readonly CombatLogReport[]): NameRef[] {
  const refs: NameRef[] = [];
  const add = (kind: NameRef["kind"], ...ids: (number | null)[]) => {
    for (const id of ids) if (id) refs.push({ kind, id });
  };
  for (const row of reports) {
    add("owner", row.victimCharacterID, row.victimCorporationID, row.victimAllianceID, row.victimFactionID,
      row.finalCharacterID, row.finalCorporationID, row.finalAllianceID, row.finalFactionID, row.killRightSupplied);
    add("type", row.victimShipTypeID, row.finalShipTypeID, row.finalWeaponTypeID);
    add("system", row.solarSystemID);
    add("evelocation", row.moonID);
    const { attackers, items } = combatReportDetails(row);
    for (const each of attackers) {
      add("owner", each.characterID, each.corporationID, each.allianceID, each.factionID);
      add("type", each.shipTypeID, each.weaponTypeID);
    }
    add("type", ...items.map(item => item.typeID));
  }

  return refs;
}

export function combatReportDate(row: CombatLogReport): string {
  return row.killTime === null ? "" : plainText(formatTemplate(
    "{[datetime]datetime, time=long}", { datetime: String(row.killTime) }, { nameOf: () => "" }));
}

export async function combatReportText(
  row: CombatLogReport,
  names: NamesState,
  words: WordsState["templates"],
  typeFacts: (typeIDs: readonly number[]) => Promise<ReadonlyMap<number, TypeMetaFacts | null> | null>,
): Promise<string> {
  const name = (kind: NameRef["kind"], id: number | null) => id ? resolvedName(names.resolved, kind, id, "") : "";
  const owner = (id: number | null) => name("owner", id);
  const type = (id: number | null) => name("type", id);
  const word = (label: string, fallback: string) => plainText(words[label] || fallback);
  const unknown = word("UI/Common/Unknown", "Unknown");
  const mail = (label: string, fallback: string, values: Record<string, JsonValue>) =>
    formatTemplate(words[mailPath + label] || fallback, values, { nameOf: name, literalNumericArguments: ["security"] });
  const { attackers, items, itemRoots } = combatReportDetails(row);
  const copyTypes = [...new Set(items.filter(item => item.singleton === SINGLETON_BLUEPRINT_COPY).map(item => item.typeID))];
  const facts = copyTypes.length ? await typeFacts(copyTypes).catch(() => null) : null;
  const sec = row.solarSystemID ? names.systemSecurity[row.solarSystemID] ?? null : null;
  const header = mail(row.victimCharacterID ? "KillMailHeaderWithShip" : "KillMailHeaderWithStructure",
    (row.victimCharacterID ? "Victim: {[character]victim.name}<br>" : "") +
    "Corp: {corporation}<br>Alliance: {alliance}<br>Faction: {faction}<br>Destroyed: {[item]target.name}<br>" +
    "System: {[location]system.name}<br>Security: {security}<br>Moon: {moon}<br>Damage Taken: {damage}<br>", {
      victim: row.victimCharacterID, corporation: owner(row.victimCorporationID) || unknown,
      alliance: owner(row.victimAllianceID) || unknown, faction: owner(row.victimFactionID) || unknown,
      target: row.victimShipTypeID, system: row.solarSystemID, security: sec === null ? null : shownSecurity(sec),
      moon: name("evelocation", row.moonID) || unknown, damage: row.damageTaken ?? 0,
    });
  const none = word("UI/Common/None", "None");
  const parties = attackers.filter(each => each.characterID || each.corporationID).map(each => mail(each.characterID
    ? each.final ? "KillMailPlayerAttackerWithFinalBlow" : "KillMailPlayerAttacker"
    : each.final ? "KillMailMPCAttackerWithFinalBlow" : "KillMailNPCAttacker",
    `Name: {attacker}${each.final ? " (laid the final blow)" : ""}<br>Corp: {corporation}<br>Ship: {ship}<br>Weapon: {weapon}<br>Damage Done: {damage}<br><br>`, {
      attacker: (each.characterID ? owner(each.characterID) : type(each.shipTypeID)) || unknown,
      security: each.final && row.finalSecurityStatus !== null ? { type: "float", value: Number(each.security) || 0 } : each.security,
      corporation: owner(each.corporationID) || unknown,
      alliance: owner(each.allianceID) || none, faction: owner(each.factionID) || none,
      ship: type(each.shipTypeID) || unknown, weapon: type(each.weaponTypeID) || unknown,
      owner: owner(each.corporationID) || unknown, damage: Math.max(0, each.damage),
    })).join("");
  const itemText = (kind: "dropped" | "destroyed") => {
    const items = itemRoots.flatMap(item => {
      const own = item[kind] > 0 ? [{ item, quantity: item[kind] }] : [];
      const parentKind = item.dropped > 0 ? "dropped" : "destroyed";
      if (parentKind === kind) {
        for (const child of item.contents) {
          own.push({ item: child, quantity: child.dropped || child.destroyed });
        }
      }
      return own;
    });
    const listing = items.map(({ item, quantity }) => {
      const location = item.contained ? mail("InContainer", "In Container", {}) :
        item.flag === 5 ? word(itemLocations.cargo, "Cargo") : item.flag === 87 ? word(itemLocations.drone, "Drone Bay")
        : item.flag === 89 ? word(itemLocations.implant, "Implant") :
          isShipFittingFlag(item.flag) || item.flag === STRUCTURE_DEED_FLAG ? "" : word(itemLocations.other, "Other");
      const itemLocation = location ? mail("KillMailItemLocation", " ({itemLocation})", { itemLocation: location }) : "";
      const category = facts?.get(item.typeID)?.categoryID;
      // Keep the mail marker when metadata for an old type is unavailable.
      const blueprintCopy = item.singleton === SINGLETON_BLUEPRINT_COPY && (category === CATEGORY_BLUEPRINT || category == null);
      const label = blueprintCopy ? quantity > 1 ? "KillMailLostStackBPC" : "KillMailLostItemBPC"
        : quantity > 1 ? "KillMAilLostStack" : "KillMailLostItem";
      return (item.contained ? "<t>" : "") + mail(label, "{[item]item.name}, Qty: {quantity}{itemLocation}<br>",
        { item: item.typeID, quantity, itemLocation });
    }).join("");
    if (!listing) return "";
    return kind === "dropped" ? mail("KillMailDroppedItems", "Dropped items:<br>{droppedItems}", { droppedItems: listing })
      : mail("KillMailDestroyedItems", "Destroyed items:<br>{destroyedItems}", { destroyedItems: listing });
  };
  return mail("KillMail", "{timestamp}<br><br>{header}<br>Involved parties:<br><br>{attackers}{destroyedItems}{droppedItems}", {
    timestamp: combatReportDate(row), header, attackers: parties, destroyedItems: itemText("destroyed"), droppedItems: itemText("dropped"),
  }).replace(/[\r\n]/g, "").split(/<br\s*\/?>/i).map(line => plainText(line.replace(/<t>/gi, "   "))).join("\r\n");
}
