import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import { COMBAT_NOTICE_WORDS, type CombatNotice } from "../bridge/combatNotices.ts";
import { WARP_ATTEMPT_WORDS, type WarpAttempt } from "./warpAttempts.ts";
import { nameKey, type NameKind, type NameRef, type NamesState, type WordsState } from "../store/names.ts";
import type { DamageEvent } from "../store/types.ts";

const KEYS = ["AttackHits", "AttackMiss", "AttackHitsR", "AttackMissR", "AttackHitsRD", "AttackMissRD", "AttackHitsBanked", "AttackMissBanked"];
export const COMBAT_LOG_WORDS = [
  ...COMBAT_NOTICE_WORDS,
  ...WARP_ATTEMPT_WORDS,
  ...KEYS.map(key => `dialog:${key}/body`),
  ...[1, 2, 3, 4, 5, 6].map(tier => `UI/Inflight/HitQuality${tier}`),
];

const CHANNEL_ICONS: Readonly<Record<number, string>> = {
  114: "Electromagnetic", 116: "Explosive", 117: "Kinetic", 118: "Thermal",
};

export interface CombatContact {
  /** Name when the shot arrived. The ship or weapon can be off grid by the time names resolve. */
  readonly name: string | null;
  readonly typeID: number | null;
  readonly playerCorporation: number | null;
}

export function combatNames(d: DamageEvent, contact: CombatContact): NameRef[] {
  const refs: NameRef[] = [];
  if (d.weaponTypeID) refs.push({ kind: "type", id: d.weaponTypeID });
  if (contact.typeID && (!contact.name || contact.playerCorporation)) refs.push({ kind: "type", id: contact.typeID });
  if (d.ownerID) refs.push({ kind: d.ownerKind ?? "owner", id: d.ownerID });
  const fallback = d.direction === "taken" ? d.sourceCharID : d.targetOwnerID;
  if (!contact.name && fallback) refs.push({ kind: "owner", id: fallback });
  return refs;
}

export interface CombatTextOptions {
  readonly names: NamesState["resolved"];
  readonly words: WordsState["templates"];
  readonly ticker: string | null;
  readonly fontSize: number;
  readonly show: (key: string) => boolean;
}

function logStyle(fontSize: number) {
  return {
    strongColor: "<color=0xff00ffff>", faintColor: "<color=0x77ffffff>",
    fontMarkUpStart: `<font size=${Math.max(10, fontSize - 2)}>`, fontMarkUpEnd: "</font>",
  };
}

function bracketName(caption: string): string {
  return plainText(caption).replace(/[\r\n]+/g, " ").trim();
}

/** Show Tactical Notifications controls witnesses. A participant always
 * gets the line in the Log, even with ordinary damage messages disabled. */
export function warpAttemptText({ effect, role, attacker, defender }: WarpAttempt,
  { words, fontSize, show }: Pick<CombatTextOptions, "words" | "fontSize" | "show">) {
  if (role === "Other" && !show("notifyMessagesEnabled")) return null;
  const from = bracketName(attacker), to = bracketName(defender);
  if (!from || !to) return null;
  const template = words[`dialog:On${effect}${role}/body`];
  const kind = effect === "WarpScramble" ? "scramble" : "disruption";
  const markup = template
    ? formatTemplate(template, { attacker: from, defender: to, ...logStyle(fontSize) }, { nameOf: () => "" }).trim()
    : `Warp ${kind} attempt from ${role === "Attacker" ? "you" : from} to ${role === "Defender" ? "you!" : to}`;
  return { markup, text: plainText(markup).trim() };
}

/** tactical.OnCombatMessage uses the other ship's bracket caption. It
 * supplies the module as a typed substitution, independent of Show Weapon.
 * The delivered amount belongs inside the dialog and is never a damage hit. */
export function combatNoticeText(notice: CombatNotice, bracket: string | null,
  { names, words, fontSize }: Pick<CombatTextOptions, "names" | "words" | "fontSize">) {
  const { key, amount, moduleTypeID } = notice;
  const template = words[`dialog:${key}/body`];
  const nameOf = (kind: NameKind, id: number) => names[nameKey(kind, id)] || `Type ${id}`;
  const specialObject = bracketName(bracket ?? "") || "Some object";
  const markup = template ? formatTemplate(template, {
    type: moduleTypeID, specialObject, amount: amount ?? 0,
    ...logStyle(fontSize),
  }, { nameOf }).trim() : [nameOf("type", moduleTypeID), specialObject, amount].filter(part => part !== null).join(" · ");
  return { markup, text: plainText(markup).trim() };
}

/** uilog.AddCombatMessageFromDict / AddCombatMessage. Log detail is independent of the in-space display settings. */
export function combatText(d: DamageEvent, contact: CombatContact, { names, words, ticker, fontSize, show }: CombatTextOptions) {
  const quality = d.quality ?? 0;
  const incoming = d.direction === "taken";
  const key = (quality === 0 ? "AttackMiss" : "AttackHits")
    + (d.attackType === "otherPlayer" ? "RD" : d.attackType === "otherPlayerWeapons" ? "R" : d.banked ? "Banked" : "");
  const template = words[`dialog:${key}/body`];
  const nameOf = (kind: NameKind, id: number) => names[nameKey(kind, id)] ?? "";
  const weapon = d.weaponTypeID ? nameOf("type", d.weaponTypeID) : "";
  const type = contact.typeID ? nameOf("type", contact.typeID) : "";
  const pilotID = incoming ? d.sourceCharID : d.targetOwnerID;
  const pilot = pilotID ? nameOf("owner", pilotID) : "";
  const named = d.ownerID ? nameOf(d.ownerKind ?? "owner", d.ownerID) : "";
  const objectName = contact.name || pilot || type || named || "Some object";
  // A direct turret shot can name the attacking hull, an NPC missile can name a launcher type.
  const owner = (d.ownerKind === "type" ? named : contact.name) || named || objectName;
  const band = quality >= 1 && quality <= 6 ? words[`UI/Inflight/HitQuality${quality}`] : null;
  function message(full: boolean): string {
    const extraNameText = contact.playerCorporation
      ? (ticker && (full || show("damageMessagesShowTicker")) ? `[${ticker}]` : "")
        + (type && (full || show("damageMessagesShowShip")) ? `(${type})` : "")
      : "";
    const args = {
      source: objectName, target: objectName, owner, weapon: d.weaponTypeID ?? 0, extraNameText,
      ...logStyle(fontSize),
    };
    let markup = template ? formatTemplate(template, args, { nameOf }).trim() : "";
    if (!markup) {
      const who = d.attackType === "otherPlayer" ? owner : objectName;
      markup = (quality === 0 ? (incoming ? `${who} missed you` : `You missed ${who}`) : `${incoming ? "from" : "to"} ${who}`) + extraNameText;
    }
    if (weapon && (full || show("damageMessagesShowWeapon"))) markup += ` - ${weapon}`;
    if (band && (full || show("damageMessagesShowQuality"))) markup += ` - ${band}`;
    return markup;
  }
  const damage = quality > 0 ? { amount: d.amount, color: incoming ? "#cc0000" : "#00ffff" } : null;
  const prefix = damage ? `<color=0xff${damage.color.slice(1)}><b>${Math.round(damage.amount)}</b></color> ` : "";
  const markup = prefix + message(true);
  const icons = damage ? (d.damageTypes ?? []).flatMap(id => {
    const icon = CHANNEL_ICONS[id];
    return icon ? [`res:/UI/Texture/classes/DamageTypes/${icon}.png`] : [];
  }) : [];
  return { text: plainText(markup).trim(), markup, notification: message(false), damage, icons };
}
