// What the market's order lists leave out (marketbase.MarketData, GetFilters2 and ApplyDetailFilters), and the figures of
// the price ticker (market/ticker.py TickerItem).

import { SECURITY_CLASS, securityClass } from "./systemSecurity.ts";
import type { MarketOrderRow, MarketPriceHistoryRow } from "../store/types.ts";

/** A filter between two numbers: used only where it is on. */
export interface MarketLimit {
  readonly on: boolean;
  readonly min: number;
  readonly max: number;
}
export interface MarketDetailFilters {
  readonly price: MarketLimit;
  readonly jumps: MarketLimit;
  readonly quantity: MarketLimit;
  readonly highSec: boolean;
  readonly lowSec: boolean;
  readonly nullSec: boolean;
  /** How far from the average price of its side an order may be, in percent: the sell orders' and the buy orders'. */
  readonly sellDeviation: MarketLimit;
  readonly buyDeviation: MarketLimit;
}

/** A least number at or over the most one means that there is no most one (GetFilters2). */
const most = (limit: MarketLimit): number => (limit.min >= limit.max ? Infinity : limit.max);

/** Whether any filter may leave out an order of that side: only then does the list say what it leaves out. */
export function marketFiltersInUse(filters: MarketDetailFilters, side: "sell" | "buy"): boolean {
  return filters.price.on || filters.jumps.on || filters.quantity.on || !filters.highSec || !filters.lowSec || !filters.nullSec ||
    (side === "sell" ? filters.sellDeviation : filters.buyDeviation).on;
}

/** The average price of the orders, each counted by what it has left; null for none. */
export function averageOrderPrice(orders: readonly Pick<MarketOrderRow, "price" | "volumeRemaining">[]): number | null {
  let volume = 0, sum = 0;
  for (const order of orders) {
    volume += order.volumeRemaining;
    sum += Number(order.price) * order.volumeRemaining;
  }
  return volume > 0 ? sum / volume : null;
}

/** The orders of one side that pass the filters. An order in the pilot's own system passes a least distance of nought. */
export function filteredMarketOrders(
  orders: readonly MarketOrderRow[],
  side: "sell" | "buy",
  filters: MarketDetailFilters,
  securityOf: (solarSystemID: number) => number | null,
): MarketOrderRow[] {
  if (!marketFiltersInUse(filters, side)) return [...orders];
  const deviation = side === "sell" ? filters.sellDeviation : filters.buyDeviation;
  const average = deviation.on ? averageOrderPrice(orders) : null;
  return orders.filter((order) => {
    const jumps = order.jumps === 0 ? -1 : order.jumps;
    if (filters.jumps.on && ((filters.jumps.min > 0 && jumps < filters.jumps.min) || jumps > (filters.jumps.min > filters.jumps.max ? Infinity : filters.jumps.max))) return false;
    if (filters.quantity.on && (order.volumeRemaining < filters.quantity.min || order.volumeRemaining > most(filters.quantity))) return false;
    const price = Number(order.price);
    if (filters.price.on && (price < filters.price.min || price > most(filters.price))) return false;
    if (average !== null && average > 0) {
      const apart = (price - average) / average * 100;
      if (apart < deviation.min || apart > deviation.max) return false;
    }
    const security = securityOf(order.solarSystemID);
    if (security === null) return true;
    const kind = securityClass(security);
    return kind === SECURITY_CLASS.zero ? filters.nullSec : kind === SECURITY_CLASS.low ? filters.lowSec : filters.highSec;
  });
}

export interface TickerFigures {
  /** The last day's average price. */
  readonly price: number;
  /** How much it changed over the week, as a fraction. */
  readonly change: number;
  /** The last seven days' average prices, oldest first. */
  readonly week: readonly number[];
}

/** A type's figures for the ticker; null with less than a week of history, no price, or nothing ever traded. */
export function tickerFigures(rows: readonly MarketPriceHistoryRow[]): TickerFigures | null {
  if (rows.length < 7 || rows.every((row) => row.volume === 0)) return null;
  const week = [...rows].sort((a, b) => (a.day === b.day ? 0 : (a.day ?? 0n) < (b.day ?? 0n) ? -1 : 1)).slice(-7).map((row) => Number(row.average));
  const price = week[6]!;
  if (!(price > 0) || !(week[0]! > 0)) return null;
  return { price, change: price / week[0]! - 1, week };
}
