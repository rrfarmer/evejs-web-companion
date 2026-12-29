import { decodeAllianceInfo } from "./allianceInfo.ts";
import type { Ask } from "./ask.ts";
import { CORPORATION_EVERMARK_MIN_DAYS as minimumDays } from "./corporationWalletCurrencies.ts";
import { isNpcCorporation } from "./ownerInfo.ts";
import { readKeyVal, unwrapLong } from "./wire.ts";

export async function allianceTenure(ask: Ask, allianceID: number, corporationID: number): Promise<number> {
  const days = unwrapLong(await ask("allianceRegistry", "GetDaysInAlliance", [allianceID, corporationID]));
  if (days === null || days < 0n || days > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Alliance membership could not be read.");
  return Number(days);
}

export async function allianceExecutor(ask: Ask, allianceID: number): Promise<number> {
  const row = decodeAllianceInfo(await ask("allianceRegistry", "GetAlliancePublicInfo", [allianceID]));
  const executor = row?.executorCorpID;
  if (!row || row.allianceID !== allianceID || !executor || executor <= 0 || isNpcCorporation(executor)) {
    throw new Error("The alliance executor could not be read.");
  }
  return executor;
}

/** PersonalDonateEMPanel checks current corporation tenure first. The pilot can
 * still donate to that corporation when the alliance or its executor is new. */
export async function personalRecipients(ask: Ask,
  pilot: { characterID: number; corporationID: number; allianceID?: number | null }, nowMs: number) {
  const { characterID, corporationID, allianceID } = pilot;
  const recipients: number[] = [];
  const result = { minimumDays, recipients };
  const info = await ask("charMgr", "GetPrivateInfoOnCorpChange", [characterID]);
  if (info == null || corporationID <= 0 || isNpcCorporation(corporationID)) return result;
  const start = unwrapLong(readKeyVal(info, "corporationDateTime"));
  const owner = unwrapLong(readKeyVal(info, "corporationID"));
  if (owner !== BigInt(corporationID) || !start || start < 0n) return result;
  const now = BigInt(Math.trunc(nowMs)) * 10000n + 116444736000000000n;
  if (now - start < BigInt(minimumDays) * 864000000000n) return result;
  recipients.push(corporationID);
  if (allianceID && await allianceTenure(ask, allianceID, corporationID) >= minimumDays) {
    const executor = await allianceExecutor(ask, allianceID);
    if (executor !== corporationID && await allianceTenure(ask, allianceID, executor) >= minimumDays) recipients.push(executor);
  }
  return result;
}
