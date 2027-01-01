import type { JsonValue } from "../bridge/wire.ts";

export const PROBE_METRICS = [
  { key: "strength", label: "Strength", icon: "strength" },
  { key: "deviation", label: "Deviation", icon: "deviation" },
  { key: "duration", label: "Duration", icon: "time" },
] as const;
export type ProbeMetric = (typeof PROBE_METRICS)[number]["key"];
export interface ProbeMetricValues {
  readonly base: number;
  readonly skills: number;
  readonly modules: number;
  readonly implants: number;
  readonly boosters: number;
  readonly ship: number | null;
  readonly total: number;
}
export type ProbePerformance = Readonly<Record<ProbeMetric, ProbeMetricValues | null>>;

function isRow(row: JsonValue | undefined): row is Readonly<Record<string, JsonValue>> {
  return !!row && !Array.isArray(row) && typeof row === "object";
}

const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function readValues(row: JsonValue | undefined, duration = false): ProbeMetricValues | null {
  if (!isRow(row)) return null;
  const { base, total, skills, implants, boosters, modules, ship } = row;
  if (!valid(base) || base <= 0 || !valid(total) || total <= 0 || !valid(skills) ||
      !valid(implants) || !valid(boosters) || !valid(modules) || (!duration && !valid(ship))) return null;
  return { base, total, skills, implants, boosters, modules, ship: !duration && valid(ship) ? ship : null };
}

export function readProbePerformance(row: JsonValue | undefined): ProbePerformance | null {
  if (!isRow(row)) return null;
  const strength = readValues(row.strength);
  const deviation = readValues(row.deviation);
  const duration = readValues(row.duration, true);
  return strength || deviation || duration ? { strength, deviation, duration } : null;
}

export function probeValue(key: ProbeMetric, value: number, base = false): string {
  switch (key) {
    case "strength": return base ? String(value) : value.toFixed(1);
    case "deviation": return (base ? String(value) : value.toFixed(3)) + " AU";
    case "duration": return (base ? String(value / 1000) : (value / 1000).toFixed(0)) + "s";
  }
}

export function probePercent(value: number): string {
  const amount = Math.abs(value) < 0.005 ? 0 : value;
  return (amount > 0 ? "+" : "") + amount.toFixed(2) + "%";
}
