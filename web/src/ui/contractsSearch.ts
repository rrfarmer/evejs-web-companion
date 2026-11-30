// Contracts of a type asked for from outside the contracts window (menusvc's Find in Contracts: contracts.FindRelated,
// contracts.py 131 to 135, which opens the window on its Contract Search tab, idx 2, and searches; OpenSearchTab 833
// to 838).
//
// Watched as the market's details are (marketDetails.ts): by the workspace, which opens the contracts window, and by
// the window, which takes the type (as it mounts, and while it is open) and searches.

import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";

/**
 * contracts.FindRelated(typeID, groupID, categoryID, issuerID, locationID, endLocationID, contractType): one search's
 * filters, each null where it is not set; a place with its name to put in the location or drop-off field.
 */
export interface RelatedSearch {
  readonly typeID: number | null;
  readonly groupID?: number | null;
  readonly categoryID?: number | null;
  readonly issuer?: { readonly id: number; readonly name: string } | null;
  readonly location?: { readonly id: number; readonly name: string } | null;
  readonly endLocation?: { readonly id: number; readonly name: string } | null;
  /** contractType conTypeCourier: the courier search; else auctions and item exchanges (CONTYPE_AUCTIONANDITEMECHANGE). */
  readonly courier?: boolean;
  /** Not a search: ShowContract, the contract's details. */
  readonly showContractID?: number;
  /** contracts.ShowAssignedTo (OpenAvailableTab(3, 1)): the search for auctions and item exchanges available to the pilot. */
  readonly assignedToMe?: boolean;
  /** contracts.ShowContracts(status, forCorp): My Contracts with that status (0 outstanding), for the pilot or the corporation. */
  readonly myContracts?: { readonly status: "outstanding" | "attention" | "inProgress" | "bidOnBy"; readonly forCorp: boolean };
}

export interface ContractsSearchTarget {
  /** How many times a search has been asked for. */
  readonly requests: ReadableSignal<number>;
  ask(typeID: number | null): void;
  askRelated(search: RelatedSearch): void;
  /** A pending search may have no type filter. */
  take(): RelatedSearch | null;
}

export function createContractsSearchTarget(): ContractsSearchTarget {
  const requests = createSignal(0);
  let pending: RelatedSearch | null = null;
  return {
    requests: readonlySignal(requests),
    ask(typeID) {
      pending = { typeID };
      requests.update((count) => count + 1);
    },
    askRelated(search) {
      pending = search;
      requests.update((count) => count + 1);
    },
    take() {
      const taken = pending;
      pending = null;
      return taken;
    },
  };
}

export const contractsSearchTarget: ContractsSearchTarget = createContractsSearchTarget();

/** contracts.ShowContract(contractID) (contracts.py 319 to 323), as a contract link asks it: the contract's details. */
export function showContract(contractID: number): void {
  if (showContractHandler) showContractHandler(contractID);
  else contractsSearchTarget.askRelated({ typeID: null, showContractID: contractID });
}

/**
 * The play page opens ShowContract's ContractDetailsWindow on its own, without the contracts window; while it is
 * set, showContract goes to it. Returns the unset.
 */
let showContractHandler: ((contractID: number) => void) | null = null;
export function setShowContractHandler(handler: (contractID: number) => void): () => void {
  showContractHandler = handler;
  return () => { if (showContractHandler === handler) showContractHandler = null; };
}

/** contracts.ShowAssignedTo (contracts.py 287): the Contract Search for auctions and item exchanges available to me. */
export function showAssignedTo(): void {
  contractsSearchTarget.askRelated({ typeID: null, assignedToMe: true });
}

/** contracts.ShowContracts(status, forCorp) (811): My Contracts with that status. */
export function showMyContracts(status: "outstanding" | "attention" | "inProgress" | "bidOnBy", forCorp: boolean): void {
  contractsSearchTarget.askRelated({ typeID: null, myContracts: { status, forCorp } });
}

/** contracts.FindRelated(typeID, None, None, None, None, None): the contracts window searching the type. */
export function findInContracts(typeID: number | null): void {
  contractsSearchTarget.ask(typeID);
}
