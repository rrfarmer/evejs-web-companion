// The contract details window's buttons, as contractsDetailsWnd.py Init adds them (AddButton by status and party), in the
// order it adds them; BCancel (UI/Common/Close) always last. Each button's caption is the label its AddButton gives.

export type ContractButton =
  | "accept" | "acceptForCorp" | "reject" | "complete" | "delete" | "fail" | "getItems" | "getMoney" | "placeBid" | "close";

export const CONTRACT_BUTTON_LABELS: Readonly<Record<ContractButton, { label: string; own: string }>> = {
  accept: { label: "UI/Contracts/ContractsWindow/Accept", own: "Accept" },
  acceptForCorp: { label: "UI/Contracts/ContractsWindow/AcceptForCorp", own: "Accept for Corp" },
  reject: { label: "UI/Contracts/ContractsWindow/Reject", own: "Reject" },
  complete: { label: "UI/Contracts/ContractsWindow/Complete", own: "Complete" },
  delete: { label: "UI/Contracts/ContractsWindow/Delete", own: "Delete" },
  fail: { label: "UI/Contracts/ContractsWindow/Fail", own: "Fail" },
  getItems: { label: "UI/Contracts/ContractEntry/GetItems", own: "Get Items" },
  getMoney: { label: "UI/Contracts/ContractEntry/GetMoney", own: "Get Money" },
  placeBid: { label: "UI/Contracts/ContractEntry/PlaceBid", own: "Place Bid" },
  close: { label: "UI/Common/Close", own: "Close" },
};

export interface ContractButtonContract {
  readonly type: number;
  readonly status: number;
  readonly issuerID: number;
  readonly issuerCorpID: number;
  readonly forCorp: boolean;
  readonly assigneeID: number | null;
  readonly acceptorID: number | null;
  readonly dateExpired: bigint | null;
  readonly dateAccepted: bigint | null;
  readonly numDays: number;
}

export interface ContractButtonSession {
  readonly charID: number;
  readonly corpID: number;
  readonly allianceID: number | null;
  /** session.corprole & corpRoleContractManager: the page is not told the session's roles, so false. */
  readonly isContractMgr: boolean;
}

const DAY = 864_000_000_000n; // const.DAY in FILETIME units
const OUTSTANDING = 0, IN_PROGRESS = 1, FINISHED_ISSUER = 2, FINISHED_CONTRACTOR = 3, FINISHED = 4, CANCELLED = 5, REJECTED = 6;
const ITEM_EXCHANGE = 1, AUCTION = 2, COURIER = 3, LOAN = 4;

/** contractscommon.IsPlayerAllowedToRejectContract. */
export function isPlayerAllowedToRejectContract(c: ContractButtonContract, s: ContractButtonSession): boolean {
  const assigneeID = c.assigneeID;
  if (assigneeID === s.charID) return true;
  if (!s.isContractMgr) return false;
  if (assigneeID === s.corpID) return true;
  return !!s.allianceID && assigneeID === s.allianceID && c.issuerCorpID === s.corpID;
}

/** blue.os.GetWallclockTime(): now as a FILETIME. */
export function wallclockFiletime(nowMs: number = Date.now()): bigint {
  return BigInt(Math.round(nowMs + 11644473600000)) * 10000n;
}

export function contractDetailsButtons(
  c: ContractButtonContract,
  bids: readonly { readonly bidderID: number }[],
  s: ContractButtonSession,
  now: bigint,
): ContractButton[] {
  const out: ContractButton[] = [];
  const canReject = isPlayerAllowedToRejectContract(c, s);
  const isAssignedToMePersonally = c.assigneeID === s.charID;
  const isAcceptedByMe = c.acceptorID === s.charID || (c.acceptorID === s.corpID && s.isContractMgr);
  const isAcceptedByMyCorp = c.acceptorID === s.corpID;
  const isIssuedByMe = c.issuerID === s.charID || (c.issuerCorpID === s.corpID && c.forCorp && s.isContractMgr);
  const isIssuedByMePersonally = c.issuerID === s.charID;
  // The client compares the dates as they come (a None date reads as less than any number in Python 2).
  const isExpired = (c.dateExpired ?? -1n) < now;
  const isOverdue = (c.dateAccepted ?? 0n) + DAY * BigInt(c.numDays) < now;
  if (c.status === IN_PROGRESS) {
    if (isAcceptedByMe) {
      if (c.type !== LOAN) out.push("complete");
      out.push("fail");
    } else if (isIssuedByMe && isOverdue) {
      out.push("fail");
    } else if (isAcceptedByMyCorp && c.type === COURIER) {
      out.push("complete");
    }
  }
  if (c.type === AUCTION) {
    const isCancelled = c.status === CANCELLED;
    const highBidder = bids[0]?.bidderID ?? null;
    if (bids.length > 0 && isExpired && !isCancelled) {
      if (c.status !== FINISHED_ISSUER && c.status !== FINISHED && isIssuedByMe) out.push("getMoney");
      if (c.status !== FINISHED_CONTRACTOR && c.status !== FINISHED
        && (highBidder === s.charID || (highBidder === s.corpID && s.isContractMgr))) out.push("getItems");
    }
    if (isIssuedByMe && !isCancelled && (c.status === OUTSTANDING || c.status === REJECTED) && bids.length === 0) out.push("delete");
    if (!isIssuedByMePersonally && c.status === OUTSTANDING && !isExpired) {
      out.push("placeBid");
      // highBidder is the first bid's bidderID (anyone's), None without bids: `not highBidder` is true only with no bid.
      if (canReject && !highBidder) out.push("reject");
    }
  } else if (c.type === ITEM_EXCHANGE || c.type === COURIER) {
    if (isIssuedByMe && (c.status === OUTSTANDING || c.status === REJECTED)) out.push("delete");
    if (c.status === OUTSTANDING && (!isIssuedByMePersonally || isAssignedToMePersonally) && !isExpired) {
      out.push("accept");
      if (s.isContractMgr) out.push("acceptForCorp");
      if (canReject) out.push("reject");
    }
  } else if (c.type === LOAN) {
    // Anyone's outstanding or rejected loan, then the issuer's rejected one again (the client adds both).
    if (c.status === OUTSTANDING || c.status === REJECTED) out.push("delete");
    if (isIssuedByMe && c.status === REJECTED) out.push("delete");
  }
  out.push("close");
  return out;
}
