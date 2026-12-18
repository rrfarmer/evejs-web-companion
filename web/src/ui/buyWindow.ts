// The market's own small window (buyThisTypeWindow.py MarketActionWindow): Buy one type, or change one of the pilot's
// orders. Asked for from the market, the inventory and the item menus; drawn once by the page that hosts it
// (BuyItemWindow.svelte).

import { createSignal, readonlySignal } from "../store/signals.ts";
import type { MarketOrderRow, MarketOwnOrderRow } from "../store/types.ts";

export interface BuyWindowAsk {
  /** A new number for each time it is asked, so that the same ask shows the window again. */
  readonly n: number;
  readonly kind: "buy";
  readonly typeID: number;
  readonly quantity: number;
  /** The sell order to buy from; the best one in range where not said. */
  readonly order: MarketOrderRow | null;
  /** Opened to set up an order (the advanced side). */
  readonly placeOrder: boolean;
  /** Opened from an order's own "buy this", which shows the simple side whatever the pilot last used. */
  readonly ignoreAdvanced: boolean;
}
export interface ModifyWindowAsk {
  readonly n: number;
  readonly kind: "modify";
  readonly order: MarketOwnOrderRow;
}
export type MarketActionAsk = BuyWindowAsk | ModifyWindowAsk;

const asked = createSignal<MarketActionAsk | null>(null);
export const marketActionAsked = readonlySignal(asked);

let hosts = 0;
let count = 0;

/** Said by the page that draws the window; answers how to take it back. */
export function hostMarketActionWindow(): () => void {
  hosts += 1;
  return () => {
    hosts -= 1;
    if (hosts === 0) asked.set(null);
  };
}

/** marketutils.Buy: the buy window on a type. False where no page draws it. */
export function openBuyWindow(
  typeID: number,
  options: { readonly quantity?: number; readonly order?: MarketOrderRow | null; readonly placeOrder?: boolean; readonly ignoreAdvanced?: boolean } = {},
): boolean {
  if (hosts === 0) return false;
  const quantity = options.quantity !== undefined && options.quantity > 0 ? Math.trunc(options.quantity) : 1;
  asked.set({ n: ++count, kind: "buy", typeID, quantity, order: options.order ?? null, placeOrder: options.placeOrder ?? false, ignoreAdvanced: options.ignoreAdvanced ?? false });
  return true;
}

/** marketutils.ModifyOrder: the window on one of the pilot's orders. False where no page draws it. */
export function openModifyWindow(order: MarketOwnOrderRow): boolean {
  if (hosts === 0) return false;
  asked.set({ n: ++count, kind: "modify", order });
  return true;
}

export function closeMarketActionWindow(): void {
  asked.set(null);
}
