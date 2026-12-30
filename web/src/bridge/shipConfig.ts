// The ship's sharing flags (shipConfigSvc): who may use the ship maintenance bay and the fleet hangar.
//
// GetShipConfiguration(shipID) returns the four current settings, each as a Bool.
//
// WRITE: ship.ConfigureShip({key: value}) - shipConfigSvc.SetShipConfig, one key at a time, on the session's own ship
// (the server takes the ship from the session, never from the caller).

import { readDictPairs, type JsonValue } from "./wire.ts";
import type { Ask } from "./ask.ts";

export type ShipConfigKey = "FleetHangar_AllowFleetAccess" | "FleetHangar_AllowCorpAccess" | "SMB_AllowFleetAccess" | "SMB_AllowCorpAccess";
export type ShipConfig = Readonly<Partial<Record<ShipConfigKey, boolean>>>;

const KEYS: readonly ShipConfigKey[] = ["FleetHangar_AllowFleetAccess", "FleetHangar_AllowCorpAccess", "SMB_AllowFleetAccess", "SMB_AllowCorpAccess"];

/** Leave missing or unrecognized values unavailable so a click cannot invert a guessed flag. */
export async function readShipConfig(ask: Ask, shipID: number): Promise<ShipConfig | null> {
  const answer = await ask("ship", "GetShipConfiguration", [shipID]);
  const pairs = readDictPairs(answer);
  if (!pairs.length) return null;
  const out: Partial<Record<ShipConfigKey, boolean>> = {};
  for (const [key, value] of pairs) {
    const name = String(key) as ShipConfigKey;
    if (KEYS.includes(name) && (typeof value === "boolean" || value === 0 || value === 1)) out[name] = value === true || value === 1;
  }
  return Object.keys(out).length ? out : null;
}

/** shipConfigSvc.SetShipConfig: ConfigureShip({key: value}) on the session's ship. */
export async function configureShip(act: Ask, key: ShipConfigKey, value: boolean): Promise<JsonValue> {
  if (!KEYS.includes(key)) throw new Error("That ship setting is not known.");
  return act("ship", "ConfigureShip", [{ type: "dict", entries: [[key, value]] }]);
}
