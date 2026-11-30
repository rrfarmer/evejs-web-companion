// contracts.OpenCreateContract(None, contract) from the details window's history menu (contractsDetailsWnd.py
// GetHistoryMenu 405 to 425): the contract the create window copies as it opens (CreateContractWnd copyContract,
// CopyContract 160 to 221). Taken once by the create window as it mounts.
import { writable } from "svelte/store";
import type { ContractItemRow, ContractRow } from "../store/types.ts";

/**
 * CreateContractWnd's window icon (default_iconNum res:/ui/Texture/WindowIcons/contracts.png; GotoPage's SetMainIcon
 * GetContractIcon: conTypeNothing on the first step, the contract type's after), as the window frame shows it - a
 * client texture path; the create window sets it as its step changes.
 */
export const createContractIcon = writable("res:/ui/Texture/WindowIcons/contracts.png");

export interface ContractCopy {
  readonly contract: ContractRow;
  readonly items: readonly ContractItemRow[];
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
  pending = copy;
}

export function takeContractCopy(): ContractCopy | null {
  const taken = pending;
  pending = null;
  return taken;
}

/** menusvc QuickContract: contracts.OpenCreateContract(items) - the create window opened on these items (_SetStartVariablesInData). */
let pendingItems: readonly { readonly itemID: number; readonly stationID: number }[] | null = null;

export function askContractItems(items: readonly { readonly itemID: number; readonly stationID: number }[]): void {
  if (createWindowOpen) return;
  pendingItems = items;
}

export function takeContractItems(): readonly { readonly itemID: number; readonly stationID: number }[] | null {
  const taken = pendingItems;
  pendingItems = null;
  return taken;
}
