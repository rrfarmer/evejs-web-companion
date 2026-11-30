// contracts.OpenCreateContract(None, contract) from the details window's history menu (contractsDetailsWnd.py
// GetHistoryMenu 405 to 425): the contract the create window copies as it opens (CreateContractWnd copyContract,
// CopyContract 160 to 221). Taken once by the create window as it mounts.
import type { ContractItemRow, ContractRow } from "../store/types.ts";

export interface ContractCopy {
  readonly contract: ContractRow;
  readonly items: readonly ContractItemRow[];
}

let pending: ContractCopy | null = null;

export function askContractCopy(copy: ContractCopy): void {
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
  pendingItems = items;
}

export function takeContractItems(): readonly { readonly itemID: number; readonly stationID: number }[] | null {
  const taken = pendingItems;
  pendingItems = null;
  return taken;
}
