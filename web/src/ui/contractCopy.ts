// contracts.OpenCreateContract(None, contract) from the details window's history menu (contractsDetailsWnd.py
// GetHistoryMenu 405 to 425): the contract the create window copies as it opens (CreateContractWnd copyContract,
// CopyContract 160 to 221). Taken once by the create window as it mounts.
import { writable } from "svelte/store";
import type { ContractItemRow, ContractRow, CorpHangarState } from "../store/types.ts";
import { canListContractDeliveries, CONTRACT_DELIVERIES } from "../bridge/contractOffice.ts";
import { corpDivisionFlag } from "../bridge/inventoryWrites.ts";

/** itemCheckers.OfferCreateContract and sessionChecker.canTakeFromCorpDivision.
 * The item is stored under its office ID. The contract starts at the dockable location. */
export function contractStockFlag(bay: string, here: number | null | undefined,
  office: Pick<CorpHangarState, "available" | "dockedLocationID" | "divisions">, role?: string | null): number | null {
  if (!here) return null;
  if (bay === "corpDeliveries") return canListContractDeliveries(role) ? CONTRACT_DELIVERIES : null;
  if (!office.available || office.dockedLocationID !== here) return null;
  const division = office.divisions.find(d => bay === `corp:${d.division}`);
  if (!division?.canTake || division.division < 1 || division.division > 7) return null;
  return corpDivisionFlag(division.division);
}

export function copiedDivision(saved: string | null, role: string | null | undefined): number {
  const flag = Number(saved);
  if (flag === CONTRACT_DELIVERIES && canListContractDeliveries(role)) return flag;
  return Number.isInteger(flag) && flag >= 115 && flag <= 121 ? flag : 115;
}

/**
 * CreateContractWnd's window icon (default_iconNum res:/ui/Texture/WindowIcons/contracts.png; GotoPage's SetMainIcon
 * GetContractIcon: conTypeNothing on the first step, the contract type's after), as the window frame shows it - a
 * client texture path; the create window sets it as its step changes.
 */
export const createContractIcon = writable("res:/ui/Texture/WindowIcons/contracts.png");

export interface ContractCopy {
  readonly contract: ContractRow;
  readonly items: readonly ContractItemRow[];
  readonly corporateDivision?: number;
}

let pending: ContractCopy | null = null;

/**
 * carbonui Window.Open (window.py): a create window already open is only maximized and returned - the new items or copy
 * are not applied - so a request made while one is open is dropped rather than kept for the next window.
 */
let createWindowOpen = false;
export function markCreateWindowOpen(open: boolean): void {
  createWindowOpen = open;
  if (open) return;
  pending = null;
  pendingItems = null;
}

export function askContractCopy(copy: ContractCopy): void {
  if (createWindowOpen) return;
  pendingItems = null;
  pending = copy;
}

export function takeContractCopy(): ContractCopy | null {
  const taken = pending;
  pending = null;
  return taken;
}

/** menusvc QuickContract: contracts.OpenCreateContract(items) - the create window opened on these items (_SetStartVariablesInData). */
export interface ContractStartItem {
  readonly itemID: number;
  readonly stationID: number;
  readonly corporateDivision?: number;
}

let pendingItems: readonly ContractStartItem[] | null = null;

export function askContractItems(items: readonly ContractStartItem[]): void {
  if (createWindowOpen) return;
  pending = null;
  pendingItems = items;
}

export function takeContractItems(): readonly ContractStartItem[] | null {
  const taken = pendingItems;
  pendingItems = null;
  return taken;
}
