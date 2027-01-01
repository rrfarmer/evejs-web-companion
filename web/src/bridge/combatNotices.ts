import { readDictEntry, unwrapLong, unwrapReal } from "./wire.ts";

// tactical.OnCombatMessage receives a dialog key and its substitutions. Only
// these families use the counterpart hull and module type sent by EveSharper.
const channels = {
  OnRemoteShieldBoostSource: "outgoing",
  OnRemoteShieldBoostTarget: "incoming",
  OnRemoteArmorRepairSource: "outgoing",
  OnRemoteArmorRepairTarget: "incoming",
  OnRemoteHullRepairSource: "outgoing",
  OnRemoteHullRepairTarget: "incoming",
  OnRemoteCapacitorTransmitterSource: "outgoing",
  OnRemoteCapacitorTransmitterTarget: "incoming",
  OnEnergyNosAttacker: "energy",
  OnEnergyNosDefender: "energy",
  OnEnergyNeutAttacker: "energy",
  OnEnergyNeutDefender: "energy",
  OnECMJamAttacker: "jam",
  OnECMJamDefender: "jam",
} as const;

export type CombatNoticeKey = keyof typeof channels;

export const COMBAT_NOTICE_WORDS = Object.keys(channels).map(key => `dialog:${key}/body`);

export interface CombatNotice {
  readonly key: CombatNoticeKey;
  readonly counterpartID: number;
  readonly moduleTypeID: number;
  /** Jamming has no quantity. Energy warfare can report zero GJ. */
  readonly amount: number | null;
}

export function decodeCombatNotice([name, fields]: readonly unknown[]): CombatNotice | null {
  if (typeof name !== "string" || !Object.hasOwn(channels, name)) return null;
  const key = name as CombatNoticeKey;
  const counterpartID = Number(unwrapLong(readDictEntry(fields, "specialObject")));
  const moduleTypeID = Number(unwrapLong(readDictEntry(fields, "type")));
  if (!Number.isSafeInteger(counterpartID) || counterpartID <= 0 || !Number.isSafeInteger(moduleTypeID) || moduleTypeID <= 0) return null;
  const amount = channels[key] === "jam" ? null : unwrapReal(readDictEntry(fields, "amount"));
  if (channels[key] !== "jam" && (amount === null || amount < 0)) return null;
  return { key, counterpartID, moduleTypeID, amount };
}

/** uilog.AddCombatMessage filters the entire line before the separate HUD
 * visibility check. The direction is relative to the pilot reading the log. */
export function combatNoticeShown(key: CombatNoticeKey, show: (setting: string) => boolean): boolean {
  switch (channels[key]) {
    case "incoming": return show("remoteAssistanceMessages") && show("remoteAssistanceMessagesMine");
    case "outgoing": return show("remoteAssistanceMessages") && show("remoteAssistanceMessagesOthers");
    case "energy": return show("energyWarfareMessages");
    case "jam": return true;
  }
}
