import type { ShipHudState } from "./shipHud.ts";

export const HEALTH_POOLS = [
  { name: "Shield", icon: "1_64_13", portion: "shieldRatio", capacity: "shieldMax" },
  { name: "Armor", icon: "1_64_9", portion: "armorRatio", capacity: "armorMax" },
  { name: "Structure", icon: "2_64_12", portion: "hullRatio", capacity: "hullMax" },
] as const;
const PERCENTAGE = "UI/Common/Formatting/Percentage";
const ABSOLUTE = "UI/Inflight/GaugeAbsolute";
export const GAUGE_LABELS = [
  ...[...HEALTH_POOLS.map(pool => pool.name), "Capacitor", "HeatStatus", "HeatStatusLow", "HeatStatusMedium", "HeatStatusHigh"]
    .map(name => "Tooltips/Hud/" + name),
  PERCENTAGE, ABSOLUTE,
];
export type GaugeKind = "health" | "heat" | "capacitor";
type Label = (path: string, args: Readonly<Record<string, number>>) => string | null;
type Fact = { readonly hp: number; readonly max: number };
const fraction = (value: number | null | undefined) => value != null && Number.isFinite(value)
  ? Math.min(1, Math.max(0, value)) : null;
const units = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** ActiveShipController rounds each HP portion to hundredths. Hit points
 * still use the unrounded measurement, including when the label rounds to 100%. */
export const healthPercent = (ratio: number) => Math.round(ratio * 100);

export function healthReadout(state: ShipHudState, percent: boolean, label?: Label | null) {
  return HEALTH_POOLS.map(({ portion, capacity }) => {
    const ratio = fraction(state[portion]);
    if (ratio === null) return "—";
    const total = state[capacity];
    if (!percent && total != null && total > 0 && Number.isFinite(total)) {
      const left = ratio * total;
      return label?.(ABSOLUTE, { left, total }) ?? units.format(left) + " / " + units.format(total);
    }
    const percentage = healthPercent(ratio);
    return label?.(PERCENTAGE, { percentage }) ?? units.format(percentage) + "%";
  });
}

/** The legacy gauges use three independent pools. Damage ratios come from the live
 * ball, full values from the fitted hull. Missing readings are not full pools. */
export function gaugeReadings(
  kind: GaugeKind, state: ShipHudState,
  label: Label = () => null, facts: (index: number) => Fact | null = () => null,
) {
  const percentage = (ratio: number | null) => {
    if (ratio === null) return "—";
    const percentage = kind === "health" ? healthPercent(ratio) : ratio * 100;
    return label(PERCENTAGE, { percentage }) ?? units.format(percentage) + "%";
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
  return { title: "", heat: [], pools: HEALTH_POOLS.map(({ name, icon, portion, capacity }, i) =>
    pool(name, icon, state[portion], state[capacity] ?? facts(i)?.max)) };
}
