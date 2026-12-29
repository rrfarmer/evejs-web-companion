// The flight client calls contractProxy after the pilot confirms. Keep the
// HTTP response readers separate from the native replies used in flight.

import type { Ask } from "./ask.ts";
import { isListValue, readPlainJsonField, readRowField, unwrapLong, type JsonValue } from "./wire.ts";

/** The uniform ack every confirm-gated contract write returns. */
export interface ContractWriteAck {
  readonly ok: boolean;
  readonly applied: boolean;
}

function ackTruthy(value: JsonValue | undefined): boolean {
  return value === true;
}

/** Read the `result` field off a BFF write-ack envelope (null when absent). */
function ackResult(response: JsonValue): JsonValue | null {
  const result = readPlainJsonField(response, "result");
  return result === undefined ? null : result;
}

function positiveID(value: unknown): number {
  const id = Number(unwrapLong(value));
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

function idList(value: unknown): number[] {
  const items = isListValue(value) ? value.items : Array.isArray(value) ? value : [];
  return items.map(positiveID).filter(id => id > 0);
}

/** Decode a plain contract write ack (applied-only: PlaceBid / SplitStack / Delete*Notification / …). */
export function decodeContractWriteAck(response: JsonValue): ContractWriteAck {
  return {
    ok: ackTruthy(readPlainJsonField(response, "ok")),
    applied: ackTruthy(readPlainJsonField(response, "applied")),
  };
}

/** CreateContract ack: the handler returns a list of the new contract ids. */
export interface CreateContractAck extends ContractWriteAck {
  readonly contractIDs: number[];
}

export function decodeCreateContractAck(response: JsonValue): CreateContractAck {
  return { ...decodeContractWriteAck(response), contractIDs: idList(ackResult(response)) };
}

/**
 * A contract taken on: for the character, or for its corporation where `forCorp`. Answers the ID of the
 * contract the server says was accepted, read off the row it answers; 0 where it answered no such row, which is
 * a decline: a call that answered is not proof that anything was settled. Fails as the call fails.
 */
export async function acceptContract(act: Ask, contractID: number, forCorp: boolean): Promise<number> {
  return positiveID(readRowField(await act("contractProxy", "AcceptContract", [contractID, forCorp]), "contractID"));
}

/**
 * contracts.ContractsSvc.ForgetAuctionContract (contracts.py 852 to 855): contractProxy.DeleteContractNotification(contractID,
 * forCorp) - the finished auction leaves the requires-attention list. Its answer is not read.
 */
export async function deleteContractNotification(act: Ask, contractID: number, forCorp: boolean): Promise<void> {
  await act("contractProxy", "DeleteContractNotification", [contractID, forCorp]);
}

/** ContractEntry.Dismiss removes a notice only when the viewer's acknowledgement succeeds. */
export async function dismissContractNotice(act: Ask, contractID: number, forCorp: boolean): Promise<boolean> {
  return await act("contractProxy", "DeleteNotification", [contractID, forCorp]) === true;
}

/** EveSharper replies with None after expiry. A refusal raises a user error. */
export async function gmExpireContract(act: Ask, contractID: number): Promise<boolean> {
  const result = await act("contractProxy", "GM_ExpireContract", [contractID]);
  return result === null || result === true;
}

export async function deleteContract(act: Ask, contractID: number): Promise<boolean> {
  return (await act("contractProxy", "DeleteContract", [contractID])) === true;
}

/**
 * contracts.DeleteMultipleContracts (454 to 474): contractProxy.DeleteMultipleContracts(contractIDs), which answers the
 * tuple (deleted, failed) of contract IDs.
 */
export async function deleteMultipleContracts(act: Ask, contractIDs: readonly number[]): Promise<{ readonly deleted: readonly number[]; readonly failed: readonly number[] }> {
  const answer = await act("contractProxy", "DeleteMultipleContracts", [[...contractIDs]]);
  const parts = Array.isArray(answer) ? answer : answer && typeof answer === "object" && Array.isArray((answer as { items?: unknown }).items) ? (answer as { items: unknown[] }).items : [];
  return { deleted: idList(parts[0]), failed: idList(parts[1]) };
}

/** contracts.SplitStack (693 to 701): contractProxy.SplitStack(stationID, itemID, qty, forCorp, flag); true when it went through. */
export async function splitContractStack(act: Ask, stationID: number, itemID: number, qty: number, forCorp: boolean, flag: number): Promise<boolean> {
  const answer = await act("contractProxy", "SplitStack", [stationID, itemID, qty, forCorp, flag]);
  // ContractLoginService returns the ID of the new stack.
  return answer === true || positiveID(answer) > 0;
}

/**
 * contracts.ContractsSvc.RejectContract / CompleteContract / FailContract: contractProxy.CompleteContract(contractID, status)
 * with conStatusRejected 6, conStatusFinished 4 or conStatusFailed 7; true when it went through.
 */
export async function endContract(act: Ask, contractID: number, status: 4 | 6 | 7): Promise<boolean> {
  return (await act("contractProxy", "CompleteContract", [contractID, status])) === true;
}

/** The issuer collects the money, the winner collects the goods. */
export async function finishAuction(act: Ask, contractID: number, isIssuer: boolean): Promise<boolean> {
  return (await act("contractProxy", "FinishAuction", [contractID, isIssuer])) === true;
}

/** PlaceBid raises a user error for a bid below the minimum. */
export async function placeBid(act: Ask, contractID: number, bid: number, forCorp: boolean): Promise<boolean> {
  return (await act("contractProxy", "PlaceBid", [contractID, bid, forCorp])) === true;
}

/** Deleted and failed IDs are reported separately. */
export interface DeleteMultipleContractsAck extends ContractWriteAck {
  readonly deleted: number[];
  readonly failed: number[];
}

export function decodeDeleteMultipleContractsAck(response: JsonValue): DeleteMultipleContractsAck {
  const result = ackResult(response);
  const first = isListValue(result) ? result.items[0] : Array.isArray(result) ? result[0] : null;
  const second = isListValue(result) ? result.items[1] : Array.isArray(result) ? result[1] : null;
  return {
    ...decodeContractWriteAck(response),
    deleted: idList((first ?? null) as JsonValue | null),
    failed: idList((second ?? null) as JsonValue | null),
  };
}
