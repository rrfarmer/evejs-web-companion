// Which page the Market Orders window shows (marketOrdersWnd.py's tabs). The tabs are in the window's header and the page is in
// its body, so both read it here.
import { createSignal, type ReadableSignal } from "../store/signals.ts";

export type MarketOrdersPage = "orders" | "corporation" | "history";

const chosen = createSignal<MarketOrdersPage>("orders");
export const marketOrdersPage: ReadableSignal<MarketOrdersPage> = chosen;
export const showMarketOrdersPage = (page: MarketOrdersPage): void => chosen.set(page);
