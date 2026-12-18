// The market's detail settings (MarketBase.DetailsSettingsMenu and ResetDetailsSettings): their keys as the client keeps
// them, their first values, and the filters they come to.

import type { MarketDetailFilters, MarketLimit } from "../bridge/marketFilters.ts";
import { marketSetting } from "./marketSettings.ts";

export type MarketLimitKey = "market_filter_price" | "market_filter_jumps" | "market_filter_quantity" | "market_filters_sellorderdev" | "market_filters_buyorderdev";

export const MARKET_LIMITS: readonly {
  readonly key: MarketLimitKey; readonly label: string; readonly hint?: string;
  readonly min: number; readonly max: number; readonly least: number; readonly decimals: number;
}[] = [
  { key: "market_filter_price", label: "UI/Market/Marketbase/Price", min: 0, max: 100_000, least: 0, decimals: 2 },
  { key: "market_filter_jumps", label: "UI/Market/Marketbase/Jumps", min: 0, max: 20, least: 0, decimals: 0 },
  { key: "market_filter_quantity", label: "UI/Common/Quantity", min: 0, max: 1000, least: 0, decimals: 0 },
  { key: "market_filters_sellorderdev", label: "UI/Market/Marketbase/SellOrdersDeviation", hint: "UI/Market/Marketbase/SellOrdersDeviationToolTip", min: 0, max: 0, least: -100, decimals: 0 },
  { key: "market_filters_buyorderdev", label: "UI/Market/Marketbase/BuyOrdersDeviation", hint: "UI/Market/Marketbase/BuyOrdersDeviationToolTip", min: 0, max: 0, least: -100, decimals: 0 },
];

export const MARKET_SWITCHES = {
  market_filter_highsec: { label: "UI/Common/HighSec", on: true },
  market_filter_lowsec: { label: "UI/Common/LowSec", on: true },
  market_filter_zerosec: { label: "UI/Common/NullSec", on: true },
  hilitemyorders: { label: "UI/Market/Marketbase/MarkMyOrders", on: true },
  autorefresh: { label: "UI/Market/Marketbase/AutoRefresh", on: true },
} as const;

/** The pilot's filters as kept. */
export function keptMarketFilters(accountID: number | null | undefined): MarketDetailFilters {
  const limit = (key: MarketLimitKey): MarketLimit => {
    const own = MARKET_LIMITS.find((each) => each.key === key)!;
    return { on: marketSetting(accountID, key, false), min: marketSetting(accountID, `minEdit_${key}`, own.min), max: marketSetting(accountID, `maxEdit_${key}`, own.max) };
  };
  return {
    price: limit("market_filter_price"), jumps: limit("market_filter_jumps"), quantity: limit("market_filter_quantity"),
    highSec: marketSetting(accountID, "market_filter_highsec", true), lowSec: marketSetting(accountID, "market_filter_lowsec", true),
    nullSec: marketSetting(accountID, "market_filter_zerosec", true),
    sellDeviation: limit("market_filters_sellorderdev"), buyDeviation: limit("market_filters_buyorderdev"),
  };
}
