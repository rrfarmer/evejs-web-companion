import { test } from "node:test";
import assert from "node:assert/strict";
import { averageOrderPrice, filteredMarketOrders, marketFiltersInUse, tickerFigures, type MarketDetailFilters } from "./marketFilters.ts";
import { buyOrderInReach, marketSkillLimits, modificationFee, averageOrderBrokerRate } from "./market.ts";
import type { MarketOrderRow, MarketPriceHistoryRow } from "../store/types.ts";

test("sale quotes use the login rate, Accounting, militia and sale station, including a zero rate", () => {
  const skills = new Map([[16622, 5], [3446, 5]]);
  const amarr = marketSkillLimits(skills, 0.075, { stationID: 60008494, solarSystemID: 30002187 });
  assert.equal((300000 * amarr.salesTax).toFixed(2), "5062.50");
  assert.equal((290000 * amarr.salesTax).toFixed(2), "4893.75");
  assert.equal(amarr.brokerFee, 0.0075);
  assert.equal(marketSkillLimits(skills, 0, { stationID: 60008494 }).salesTax, 0);
  assert.equal(marketSkillLimits(skills, 0.075, { stationID: 60002569 }).salesTax, 2 * amarr.salesTax);
  for (const warFactionID of [500010, 500011, 500001, null]) {
    const limits = marketSkillLimits(skills, 0.075, { solarSystemID: 30100000, warFactionID });
    assert.equal(limits.salesTax, (warFactionID && warFactionID !== 500001 ? 1 : 2) * amarr.salesTax);
  }
});

test("the My Orders broker percentage averages base fees across orders, skipping unknown structures", () => {
  const stations = [60008494, 60008494, 60002569, 1070000000, 1070000001].map(stationID => ({ stationID }));
  assert.equal(averageOrderBrokerRate([]), 0.03);
  assert.equal(averageOrderBrokerRate(stations), 0.02);
  assert.equal(averageOrderBrokerRate(stations, 1070000000, 0), 0.015);
});

const off = { on: false, min: 0, max: 0 };
const NONE: MarketDetailFilters = { price: off, jumps: off, quantity: off, highSec: true, lowSec: true, nullSec: true, sellDeviation: off, buyDeviation: off };
const order = (orderID: string, price: number, volumeRemaining = 10, jumps = 0, solarSystemID = 1): MarketOrderRow => ({
  orderID, side: "sell", typeID: 34, stationID: 60003760, solarSystemID, regionID: 10000002, price: price.toFixed(2), volumeRemaining,
  volumeEntered: volumeRemaining, minimumVolume: 1, range: -1, jumps, durationDays: 90, issuedAt: null,
});
const security = (id: number): number | null => ({ 1: 0.9, 2: 0.3, 3: -0.4 })[id] ?? null;
const ids = (filters: Partial<MarketDetailFilters>, orders: MarketOrderRow[], side: "sell" | "buy" = "sell") =>
  filteredMarketOrders(orders, side, { ...NONE, ...filters }, security).map((row) => row.orderID);

test("with no filter on, every order is shown and nothing is said to be left out", () => {
  assert.equal(marketFiltersInUse(NONE, "sell"), false);
  assert.deepEqual(ids({}, [order("a", 1), order("b", 9, 1, 40, 3)]), ["a", "b"]);
});

test("price, quantity and jumps hold between their two numbers, and a least number at or over the most one takes the most away", () => {
  const rows = [order("a", 5, 10, 0), order("b", 50, 100, 3), order("c", 500, 1000, 30)];
  assert.deepEqual(ids({ price: { on: true, min: 10, max: 100 } }, rows), ["b"]);
  assert.deepEqual(ids({ price: { on: true, min: 10, max: 10 } }, rows), ["b", "c"]);
  assert.deepEqual(ids({ quantity: { on: true, min: 0, max: 100 } }, rows), ["a", "b"]);
  assert.deepEqual(ids({ jumps: { on: true, min: 0, max: 5 } }, rows), ["a", "b"]);
  assert.deepEqual(ids({ jumps: { on: true, min: 1, max: 5 } }, rows), ["b"]);
});

test("a kind of space not ticked leaves its orders out; one whose security is not known stays", () => {
  const rows = [order("high", 1, 1, 0, 1), order("low", 1, 1, 0, 2), order("null", 1, 1, 0, 3), order("unknown", 1, 1, 0, 4)];
  assert.deepEqual(ids({ lowSec: false }, rows), ["high", "null", "unknown"]);
  assert.deepEqual(ids({ highSec: false, nullSec: false }, rows), ["low", "unknown"]);
});

test("how far from the average counts each order by what it has left, and only for its own side's setting", () => {
  const rows = [order("a", 100, 98), order("b", 1000, 2)];
  assert.equal(averageOrderPrice(rows), 118);
  const near = { on: true, min: -50, max: 50 };
  assert.deepEqual(ids({ sellDeviation: near }, rows, "sell"), ["a"]);
  assert.deepEqual(ids({ sellDeviation: near }, rows, "buy"), ["a", "b"]);
  assert.equal(marketFiltersInUse({ ...NONE, sellDeviation: near }, "buy"), false);
  assert.equal(averageOrderPrice([]), null);
});

const day = (n: number, average: number, volume = 5): MarketPriceHistoryRow =>
  ({ day: BigInt(n), low: "1.00", high: "1.00", average: average.toFixed(2), volume, orders: 1 });

test("the ticker gives the last price and its change over seven days, and nothing without a week of trade", () => {
  const week = [100, 101, 102, 103, 104, 105, 110].map((price, at) => day(at + 2, price));
  const figures = tickerFigures([...week].reverse().concat(day(1, 3)))!;
  assert.equal(figures.price, 110);
  assert.ok(Math.abs(figures.change - 0.1) < 1e-9);
  assert.deepEqual(figures.week, [100, 101, 102, 103, 104, 105, 110]);
  assert.equal(tickerFigures(week.slice(1)), null);
  assert.equal(tickerFigures(week.map((row) => ({ ...row, volume: 0 }))), null);
});

test("the pilot's trade skills give how many orders, how far, and the fees", () => {
  const none = marketSkillLimits(new Map());
  assert.deepEqual([none.maxOrders, none.ask, none.bid, none.brokerFee, none.salesTax], [5, -1, -1, 0.03, 0.08]);
  const all = marketSkillLimits(new Map([3443, 3444, 16596, 18580, 16598, 16594, 3447, 16595, 3446, 16622, 16597].map((id) => [id, 5])));
  assert.equal(all.maxOrders, 305);
  assert.deepEqual([all.ask, all.bid, all.modify, all.visibility], [32767, 32767, 32767, 32767]);
  assert.ok(Math.abs(all.brokerFee - 0.015) < 1e-9);
  assert.ok(Math.abs(all.salesTax - 0.036) < 1e-9);
  assert.ok(Math.abs(all.modificationDiscount - 0.8) < 1e-9);
});

test("a new price costs its fee less the discount, the whole fee on what the total grew by, and 100 ISK at least", () => {
  assert.equal(modificationFee(1_000_000, 2_000_000, 0.03, 0.5), 60_000);
  assert.equal(modificationFee(2_000_000, 1_000_000, 0.03, 0.5), 15_000);
  assert.equal(modificationFee(10, 20, 0.03, 0.5), 100);
});

test("a buy order takes goods within its jumps, at the pilot's own station, or in the system of a pilot in space", () => {
  assert.equal(buyOrderInReach({ jumps: 3, range: 5, stationID: 1 }, 2), true);
  assert.equal(buyOrderInReach({ jumps: 0, range: -1, stationID: 1 }, 1), true);
  assert.equal(buyOrderInReach({ jumps: 0, range: -1, stationID: 1 }, 2), false);
  assert.equal(buyOrderInReach({ jumps: 0, range: -1, stationID: 1 }, null), true);
  assert.equal(buyOrderInReach({ jumps: 6, range: 5, stationID: 1 }, 1), false);
});
