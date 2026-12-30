import type { Ask } from "../bridge/ask.ts";
import { configureShip, readShipConfig, type ShipConfig, type ShipConfigKey } from "../bridge/shipConfig.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";

interface ShipSharingState {
  readonly shipID: number;
  readonly config: ShipConfig | null;
  readonly busy: boolean;
}

/** shipConfigSvc keeps the active hull's four switches together. Reads of
 * other ships' grants are intentionally separate and never update this state. */
export function createShipSharing(ask: Ask, act: Ask, scope: () => string | null, activeShip: () => number | null) {
  const state = createSignal<ShipSharingState | null>(null);
  let entry: { shipID: number; session: string; read?: Promise<void> } | null = null;
  function reset() {
    entry = null;
    state.set(null);
  }
  function valid(owner: NonNullable<typeof entry>) {
    return owner === entry && owner.session === scope() && owner.shipID === activeShip();
  }
  function observe() {
    if (entry && !valid(entry)) reset();
  }

  function load(shipID: number): Promise<void> {
    observe();
    const session = scope();
    if (!session || activeShip() !== shipID) return Promise.resolve();
    if (entry?.read) return entry.read;
    if (state.get()?.config) return Promise.resolve();
    const owner: NonNullable<typeof entry> = { session, shipID };
    entry = owner;
    state.set({ shipID, config: null, busy: true });
    owner.read = readShipConfig(ask, shipID).then(config => {
      if (valid(owner)) state.set({ shipID, config, busy: false });
    }, error => {
      if (!valid(owner)) return;
      reset();
      throw error;
    }).finally(() => { delete owner.read; });
    return owner.read;
  }

  async function set(shipID: number, key: ShipConfigKey, value: boolean): Promise<boolean> {
    observe();
    const owner = entry, before = state.get();
    if (!owner || owner.shipID !== shipID || !before?.config || before.busy ||
        typeof before.config[key] !== "boolean" || before.config[key] === value) return false;
    state.set({ ...before, busy: true });
    try {
      await configureShip(act, key, value);
    } catch (error) {
      if (!valid(owner)) return false;
      // A lost reply can leave the server ahead of us. Re-read once, without
      // repeating a write or guessing at the new permission.
      reset();
      await load(shipID).catch(() => {});
      throw error;
    }
    if (!valid(owner)) return false;
    state.set({ shipID, busy: false, config: { ...before.config, [key]: value } });
    return true;
  }
  return { state: readonlySignal(state), load, set, reset, observe };
}

export type ShipSharing = Pick<ReturnType<typeof createShipSharing>, "state" | "load" | "set">;
