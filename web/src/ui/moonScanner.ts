import type { MoonProbe, MoonScan } from "../app/moonSurvey.ts";
import { SURVEY_LAUNCHER_GROUP } from "../bridge/moonSurvey.ts";
import type { FittingSlot } from "../store/types.ts";

export const SURVEY_LAUNCHER_I = 33270;
export const SURVEY_PROBES = [18626, 18635, 18637] as const;

export function surveyHeader(slots: readonly FittingSlot[], probes: readonly MoonProbe[]) {
  const launcher = slots.find(({ module }) => module?.online &&
    (module.groupID === SURVEY_LAUNCHER_GROUP || module.typeID === SURVEY_LAUNCHER_I || module.typeID === 33272))?.module;
  const active = probes[0]?.typeID ?? (launcher?.charge?.quantity ? launcher.charge.typeID : null);
  return {
    typeID: active ?? SURVEY_LAUNCHER_I, active: active !== null,
    hint: probes.length ? null : !launcher ? "NoLauncherFitted" : active ? "NoProbesLaunched" : "NoProbesInLauncher",
  } as const;
}

export type ProbeOrder = "number" | "expiryMs" | "destination";
export function sortedProbes(rows: readonly MoonProbe[], column: ProbeOrder, reverse: boolean, name: (id: number) => string) {
  const destination = (row: MoonProbe) => row.destination ? name(row.destination) : "";
  return [...rows].sort((a, b) => {
    const order = column === "destination" ? destination(a).localeCompare(destination(b)) : a[column] - b[column];
    return (reverse ? -order : order) || a.number - b.number;
  });
}

/** Wait for OnRemoveMoonProbe at zero. The local clock cannot establish the result. */
export function probeProgress(probe: MoonProbe, nowMs: number | null) {
  if (nowMs === null || !Number.isFinite(nowMs)) return { left: null, percent: 0 };
  const left = Math.max(0, probe.expiryMs - nowMs);
  return { left, percent: Math.round(Math.max(0, 1 - left / probe.delayMs) * 100) };
}

/** Mining Ledger group colours for the five moon asteroid grades. */
export function productColor(groupID: number | null | undefined): string {
  switch (groupID) {
    case 1884: return "#b7a887";
    case 1920: return "#7aaf2f";
    case 1921: return "#c6793f";
    case 1922: return "#6e9ab7";
    case 1923: return "#c64f40";
    default: return "#808080";
  }
}

export const EXPORT_HEADINGS = [
  ["UI/Common/Groups/Moon", "Moon"], ["UI/Inflight/Scanner/MoonProduct", "Moon Product"],
  ["UI/Common/Quantity", "Quantity"], ["UI/Ledger/OreTypeID", "Ore TypeID"],
  ["UI/Ledger/SolarSystemID", "SolarSystemID"], ["UI/Moonmining/PlanetID", "PlanetID"], ["UI/Moonmining/MoonID", "MoonID"],
] as const;

/** The named row for each moon is followed by indented, unrounded products. Empty moons still have a row.
 * Wait for local names and parent IDs rather than silently truncating the clipboard. */
export function surveyExport(
  scans: readonly MoonScan[], parents: ReadonlyMap<number, number>, moonName: (id: number) => string,
  typeName: (id: number) => string, word: (key: string, own: string) => string = (_, own) => own,
): string | null {
  const lines = [EXPORT_HEADINGS.map(([key, own]) => word(key, own)).join("\t")];
  for (const scan of [...scans].sort((a, b) => a.moonID - b.moonID)) {
    const name = moonName(scan.moonID) || scan.name;
    const parent = parents.get(scan.moonID);
    if (!name || (scan.products.length && !parent)) return null;
    lines.push(name);
    const items = scan.products.map(p => ({ ...p, name: typeName(p.typeID) }));
    for (const p of items.sort((a, b) => a.name.localeCompare(b.name) || a.typeID - b.typeID)) {
      if (!p.name) return null;
      const fraction = Number.isInteger(p.fraction) ? p.fraction.toFixed(1) : String(p.fraction);
      lines.push(["", p.name, fraction, p.typeID, scan.solarSystemID, parent, scan.moonID].join("\t"));
    }
  }
  return lines.join("\r\n");
}
