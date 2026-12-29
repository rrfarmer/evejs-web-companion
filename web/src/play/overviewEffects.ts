import { buffSlotOf, type BuffBarState } from "../bridge/buffBar.ts";

// StateService.GetEwarTypes and GetSmartFilterProps. The Overview describes
// what the *source* is doing. The HUD names the effect on our own ship.
// Several distinct graphics share a flag and therefore a localized hint.
const EFFECTS = [
  ["warpScramblerMWD", "WarpScramblingMWD", "Warp scrambling"],
  ["warpScrambler", "WarpScrambling", "Warp disrupting"],
  ["fighterTackle", "WarpScrambling", "Fighter tackle"],
  ["focusedWarpScrambler", "WarpScramblingMWD", "Focused warp scrambling"],
  ["webify", "Webified", "Stasis webifier"],
  ["electronic", "Jamming", "Jamming"],
  ["ewRemoteSensorDamp", "SensorDamping", "Sensor damping"],
  ["ewTrackingDisrupt", "TrackingDisrupting", "Tracking disruption"],
  ["ewGuidanceDisrupt", "GuidanceDisrupting", "Guidance disruption"],
  ["ewTargetPaint", "Painting", "Target painting"],
  ["ewEnergyVampire", "EnergyLeeched", "Energy vampire"],
  ["ewEnergyNeut", "EnergyNeutralizing", "Energy neutralizer"],
  ["remoteTracking", "RemoteTracking", "Tracking support"],
  ["energyTransfer", "EnergyTransfer", "Capacitor transfer"],
  ["sensorBooster", "SensorBooster", "Sensor boosting"],
  ["eccmProjector", "ECCMProjector", "ECCM projector"],
  ["remoteHullRepair", "RemoteHullRepair", "Remote hull repair"],
  ["remoteArmorRepair", "RemoteArmorRepair", "Remote armor repair"],
  ["RemoteArmorMutadaptiveRepairer", "RemoteArmorRepair", "Remote armor repair"],
  ["shieldTransfer", "ShieldTransfer", "Shield transfer"],
] as const;

const stateLabel = (name: string) => `UI/Services/State/InflightState/${name}`;
export const OVERVIEW_EFFECT_WORDS = [...new Set(EFFECTS.map(([, name]) => stateLabel(name)))];

/** Only states with a graphic in the space view can appear on an affected squadron. */
export function effectCaption(slot: string): string | null {
  return EFFECTS.find(([name]) => name === slot)?.[2] ?? null;
}

export interface OverviewEffect {
  readonly slot: string;
  readonly icon: string;
  readonly label: string;
  readonly fallback: string;
}

export type OverviewEffects = ReadonlyMap<number, readonly OverviewEffect[]>;
type Sources = Pick<BuffBarState, "jammers" | "iconFiles">;

// OverviewWindow.GetEwarDataForNode. One 16 px icon per active graphic and
// attacking ship, regardless of how many of its modules produce that effect.
export function effectsByShip(state: Sources): OverviewEffects {
  const rows = new Map<number, OverviewEffect[]>();
  for (const [slot, label, fallback] of EFFECTS) {
    const modules = state.jammers.get(slot);
    if (!modules?.length) continue;
    const graphic = buffSlotOf(slot);
    const icon = graphic && state.iconFiles.get(graphic.iconID);
    if (!icon) continue;
    const effect = { slot, label: stateLabel(label), fallback, icon };
    for (const source of new Set(modules.map(m => m.sourceID))) {
      const row = rows.get(source);
      if (row) row.push(effect);
      else rows.set(source, [effect]);
    }
  }
  return rows;
}

// All open Overview windows share these immutable maps. Rebuild the index
// when a module changes state, a ship leaves or local icon data arrives.
export function overviewEffects(read: () => Sources): () => OverviewEffects {
  let previous: Sources | undefined;
  let rows: OverviewEffects = new Map();
  return () => {
    const state = read();
    if (previous?.jammers !== state.jammers || previous.iconFiles !== state.iconFiles) {
      rows = effectsByShip(state);
      previous = { jammers: state.jammers, iconFiles: state.iconFiles };
    }
    return rows;
  };
}
