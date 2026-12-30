/** The legacy strip stays interactive when the pilot locks its state. Only a
 * missing effect or an offline module gets the disabled sprite (CheckOverload). */
type HeatModule = {
  online: boolean;
  overloadable?: boolean | null;
  overloaded?: boolean;
  bankOverloaded?: boolean | null;
};

export const HEAT_LABELS = {
  Off: "UI/Inflight/Overload/TurnOnOverload",
  On: "UI/Inflight/Overload/TurnOffOverload",
  startRack: "UI/Inflight/OverloadRack",
  stopRack: "UI/Inflight/StopOverloadingRack",
  damaged: "UI/Inflight/Overload/hintDamagedModule",
} as const;

export function slotHeatState(module: HeatModule): "On" | "Off" | "Disabled" {
  if (!module.online || !module.overloadable) return "Disabled";
  return module.overloaded ? "On" : "Off";
}

export type HeatOrder = "locked" | "disabled" | "start" | "stop";

/** ToggleOverload cancels a pending start with StopOverload. A repeated
 * request during the last hot cycle also asks the server to stop. */
export function heatOrder(state: ReturnType<typeof slotHeatState>, locked: boolean, trained: boolean | null, pending = false): HeatOrder {
  if (state === "Disabled") return "disabled";
  if (locked) return "locked";
  if (trained === false) return "disabled";
  return state === "On" || pending ? "stop" : "start";
}

/** The first fitted module identifies the rack for the server, including
 * when the module in that slot is passive. Only online overload effects
 * determine whether there is anything to switch. */
export function rackHeatControl(modules: readonly (HeatModule & { itemID: number; index: number })[]) {
  let anchor: number | null = null;
  let first = Infinity, eligible = 0, hot = 0;
  for (const m of modules) {
    if (m.index < first) { first = m.index; anchor = m.itemID; }
    const state = m.overloadable && m.bankOverloaded != null
      ? (m.bankOverloaded ? "On" : "Off") : slotHeatState(m);
    if (state !== "Disabled") eligible++;
    if (state === "On") hot++;
  }
  return { activationID: eligible ? anchor : null, active: eligible > 0 && eligible === hot };
}

/** HeatGauges.GetHeatGaugeTextureIndex uses the midpoint between each pair of textures. */
export function heatTextureIndex(v: number): number {
  return v <= 1 / 8 ? 0 : v <= 3 / 8 ? 1 : v <= 5 / 8 ? 2 : v <= 7 / 8 ? 3 : 4;
}
