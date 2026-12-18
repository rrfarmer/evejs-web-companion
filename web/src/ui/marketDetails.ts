// A type's market details asked for from outside the market window (marketutils.ShowMarketDetails: the regional
// market window opened on that type), as the client's skill windows ask for the Skill Injector's.
//
// Watched by the workspace, which opens the market window, and by the market window, which takes the type asked
// for (as it mounts, and while it is open) and reads its market. The workspace watches the request counter, not the
// type, as Show Info's request is watched (showInfo.ts): asking twice for the same type must still bring the window
// back to the front.

import { MARKET_ITEM_DRAG_MIME } from "./dragDrop.ts";
import { openBuyWindow } from "./buyWindow.ts";
import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";

export interface MarketDetailsTarget {
  /** The type last asked for, or null before any. */
  readonly typeID: ReadableSignal<number | null>;
  /** How many times the market details have been asked for. */
  readonly requests: ReadableSignal<number>;
  ask(typeID: number, buy?: boolean, quantity?: number): void;
  /** The type asked for and not yet taken by the market window, which takes it; null where there is none. */
  take(): { readonly typeID: number; readonly buy: boolean; readonly quantity?: number } | null;
}

export function createMarketDetailsTarget(): MarketDetailsTarget {
  const typeID = createSignal<number | null>(null);
  const requests = createSignal(0);
  let pending: ReturnType<MarketDetailsTarget["take"]> = null;
  return {
    typeID: readonlySignal(typeID),
    requests: readonlySignal(requests),
    ask(next, buy = false, quantity) {
      pending = quantity !== undefined ? { typeID: next, buy, quantity } : { typeID: next, buy };
      typeID.set(next);
      requests.update((count) => count + 1);
    },
    take() {
      const taken = pending;
      pending = null;
      return taken;
    },
  };
}

export const marketDetailsTarget: MarketDetailsTarget = createMarketDetailsTarget();

/** marketutils.ShowMarketDetails(typeID): the market window opened on the type. */
export function showMarketDetails(typeID: number): void {
  marketDetailsTarget.ask(typeID);
}

/** Drags a type out of the market, as the quickbar and the multibuy window take it. */
export function dragMarketType(event: DragEvent, typeID: number, quantity = 1): void {
  if (!event.dataTransfer) return;
  event.dataTransfer.setData(MARKET_ITEM_DRAG_MIME, JSON.stringify([{ typeID, quantity }]));
  event.dataTransfer.effectAllowed = "copy";
}

/**
 * menusvc.QuickBuy(typeID, quantity=1): marketutils.Buy, the buy window on that many (one unless told); on a page that
 * draws no such window, a buy draft in the market.
 */
export function buyMarketType(typeID: number, quantity?: number): void {
  if (openBuyWindow(typeID, { quantity })) return;
  marketDetailsTarget.ask(typeID, true, quantity !== undefined && quantity > 0 ? Math.trunc(quantity) : undefined);
}
