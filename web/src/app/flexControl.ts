import type { Ask } from "../bridge/ask.ts";
import { decodeFlexSite, type FlexBoarding } from "../bridge/flex.ts";
import { unwrapBool } from "../bridge/wire.ts";
import type { FlightStatus } from "../store/types.ts";

interface ControlPort {
  read: Ask;
  write: Ask;
  guard(): () => void;
  flight(): Promise<FlightStatus>;
  refresh(): Promise<void>;
  confirmBoarding(): Promise<boolean>;
  denied(): void;
  cannotBoard(): void;
}

export type FlexExit = { kind: "eject" } | { kind: "previous" } | { kind: "ship"; shipID: number };

/** Structure control keeps the pilot in space. The pilot's old hull may leave
 * the grid or be taken by someone else while the pilot controls the structure. */
export function createFlexControl(port: ControlPort) {
  let pending = false;
  let previous: FlexBoarding | null = null;

  function observe(status: Pick<FlightStatus, "shipID" | "structureID" | "solarSystemID">) {
    if (previous && (status.shipID !== previous.site.id || status.structureID !== previous.site.id ||
        status.solarSystemID !== previous.site.solarSystemID)) previous = null;
  }

  async function board(id: number, typeID: number, inRange: () => boolean): Promise<FlexBoarding | null> {
    if (pending || !inRange()) return null;
    const current = port.guard();
    pending = true;
    try {
      const before = await port.flight();
      current();
      if (!before.inSpace || before.structureID !== null || !before.shipID || before.shipMode === "WARP") return null;
      const site = decodeFlexSite(await port.read("structureDirectory", "GetStructureInfo", [id]), id);
      current();
      if (!site || site.typeID !== typeID || site.solarSystemID !== before.solarSystemID || !inRange()) return null;
      const allowed = unwrapBool(await port.read("structureSettings", "CharacterHasSetting", [id, 17]));
      current();
      if (!allowed) { port.denied(); return null; }
      const capsule = before.shipIsCapsule || before.shipGroupID === 29;
      if (!capsule && !await port.confirmBoarding()) return null;
      current();
      const now = await port.flight();
      current();
      if (!now.inSpace || now.structureID !== null || now.shipID !== before.shipID ||
          now.solarSystemID !== site.solarSystemID || now.shipMode === "WARP" || !inRange()) return null;
      await port.write("structureControl", "BoardStructure", [id]);
      current();
      const boarding = { site, previousShipID: capsule ? null : before.shipID };
      previous = boarding;
      await port.refresh();
      current();
      return previous === boarding ? boarding : null;
    } finally {
      pending = false;
    }
  }

  async function exit(id: number, order: FlexExit, boardable: (target: number) => boolean): Promise<boolean> {
    if (pending) return false;
    const current = port.guard();
    pending = true;
    try {
      const flight = await port.flight();
      current();
      if (!flight.inSpace || flight.structureID !== id || flight.shipID !== id) return false;
      if (order.kind === "eject") {
        await port.write("structureControl", "ReleaseControl", []);
      } else {
        // Only a pilot who boarded from a capsule has a known null destination.
        // A lost reference to a ship must never turn Return into an ejection.
        const remembered = previous?.site.id === id && previous.site.solarSystemID === flight.solarSystemID
          ? previous.previousShipID : undefined;
        const target = order.kind === "ship" ? order.shipID : remembered;
        if (target === undefined || (target !== null && (!Number.isSafeInteger(target) || target <= 0 || !boardable(target)))) {
          port.cannotBoard();
          return false;
        }
        await port.write("structureControl", "EjectFromStructure", [target]);
      }
      previous = null;
      current();
      await port.refresh();
      return true;
    } finally {
      pending = false;
    }
  }

  return { board, exit, observe };
}
