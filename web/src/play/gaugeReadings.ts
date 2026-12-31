import type { ShipHudState } from "./shipHud.ts";

const POOLS = ["Shield", "Armor", "Structure"] as const;
const ICONS = ["1_64_13", "1_64_9", "2_64_12"] as const;
export const GAUGE_LABELS = [
  ...[...POOLS, "Capacitor", "HeatStatus", "HeatStatusLow", "HeatStatusMedium", "HeatStatusHigh"].map(name => "Tooltips/Hud/" + name),
  "UI/Common/Formatting/Percentage",
];
export type GaugeKind = "health" | "heat" | "capacitor";
type Label = (path: string, args: Readonly<Record<string, number>>) => string | null;
type Fact = { readonly hp: number; readonly max: number };
const fraction = (value: number | null | undefined) => value != null && Number.isFinite(value)
  ? Math.min(1, Math.max(0, value)) : null;
const units = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** The legacy gauges use three independent pools. Damage ratios come from the live
 * ball, full values from the fitted hull. Missing readings are not full pools. */
export function gaugeReadings(
  kind: GaugeKind, state: ShipHudState,
  label: Label = () => null, facts: (index: number) => Fact | null = () => null,
) {
  const percentage = (ratio: number | null) => {
    if (ratio === null) return "—";
    const percentage = kind === "health" ? Math.round(ratio * 100) : ratio * 100;
    return label("UI/Common/Formatting/Percentage", { percentage }) ?? units.format(percentage) + "%";
  };
  if (kind === "heat") {
    const values = [state.heatLow, state.heatMed, state.heatHi];
    return { title: label("Tooltips/Hud/HeatStatus", {}) ?? "Heat Status", heat: ["Low", "Medium", "High"].map((slot, i) => {
      const value = fraction(values[i]);
      return (value === null ? null : label("Tooltips/Hud/HeatStatus" + slot, { percentage: value * 100 }))
        ?? slot + " " + percentage(value);
    }), pools: [] };
  }
  const pool = (key: string, icon: string, value: number | null, max: number | null | undefined) => {
    const ratio = fraction(value);
    const amount = ratio !== null && max != null && max > 0 && Number.isFinite(max)
      ? units.format(max * ratio) + " / " + units.format(max) : "—";
    return { name: label("Tooltips/Hud/" + key, {}) ?? key, icon, amount, percent: percentage(ratio) };
  };
  if (kind === "capacitor") {
    return { title: "", heat: [], pools: [pool("Capacitor", "1_64_1", state.capacitorRatio, state.capacitorMax)] };
  }
  const maxima = [state.shieldMax, state.armorMax, state.hullMax];
  const ratios = [state.shieldRatio, state.armorRatio, state.hullRatio];
  return { title: "", heat: [], pools: POOLS.map((key, i) =>
    pool(key, ICONS[i]!, ratios[i] ?? null, maxima[i] ?? facts(i)?.max)) };
}
