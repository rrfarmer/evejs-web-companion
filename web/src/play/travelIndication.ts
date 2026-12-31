import { formatTemplate, locationKind, plainText } from "../bridge/clientWords.ts";

const messages = "UI/Inflight/Messages/";
const classes = "UI/Wormholes/Classes/";
const classNames = {
  Space: "space", UnknownSpace: "unknown space", DeepUnknownSpace: "deep unknown space",
  HighSecuritySpace: "high security space", LowSecuritySpace: "low security space",
  NullSecuritySpace: "null security space", TriglavianSpace: "Triglavian space",
};
export const TRAVEL_LABELS = [
  ...["Docking", "DestinationStation", "Jumping", "DestinationInSystem", "LoggerJumpingToGateInSystem",
    "JumpingThroughWormhole", "NotifyJumpingThroughWormhole", "NotifyJumpingToBeacon"].map(key => messages + key),
  ...Object.keys(classNames).map(key => classes + key),
];

export type TravelIndication =
  | { kind: "gate"; gate: number; system: number }
  | { kind: "dock"; itemID: number }
  | { kind: "wormhole"; classID: number }
  | { kind: "beacon" };

interface GateRoute {
  jumpSystemID?: number | null;
  destinationGateID?: number | null;
}

/** The first jump row describes the far gate. The local gate is only the effect target. */
export function ownJumpIndication(guids: readonly string[], ship: number, ownShip: number | null,
  start: boolean, otherTypeID: number, route?: GateRoute): TravelIndication | null {
  if (!start || ship !== ownShip || ship <= 0) return null;
  if (guids.includes("effects.JumpOut") && route?.jumpSystemID && route.destinationGateID) {
    return { kind: "gate", gate: route.destinationGateID, system: route.jumpSystemID };
  }
  if (guids.includes("effects.JumpOutWormhole")) return { kind: "wormhole", classID: otherTypeID };
  if (guids.includes("effects.JumpDriveOut") || guids.includes("effects.JumpDriveOutBO")) return { kind: "beacon" };
  return null;
}

// spaceMgr.OnSpecialFX uses the exit class, even when the exit system is hidden.
function classKey(id: number): keyof typeof classNames {
  switch (id) {
    case 1: case 2: case 3: case 4: case 13: return "UnknownSpace";
    case 5: case 6: case 12: return "DeepUnknownSpace";
    case 7: return "HighSecuritySpace";
    case 8: return "LowSecuritySpace";
    case 9: return "NullSecuritySpace";
    case 25: return "TriglavianSpace";
    default: return "Space";
  }
}

export function travelCaption(indication: TravelIndication, nameOf: (id: number) => string | null,
  templates: Readonly<Record<string, string | undefined | null>>): { header: string; sub: string; log?: string } {
  const words = (key: string, fallback: string, args: Record<string, string | number> = {}) =>
    plainText(formatTemplate(templates[messages + key] || fallback, args, { nameOf: (_, id) => nameOf(Number(id)) ?? "" })).trim();
  switch (indication.kind) {
    case "dock": {
      const { itemID } = indication;
      const name = nameOf(itemID);
      const sub = name && locationKind(itemID) === "station"
        ? words("DestinationStation", "{[location]station.name}", { station: itemID }) : name ?? "";
      return { header: words("Docking", "Docking"), sub };
    }
    case "gate": {
      const { gate, system } = indication;
      const header = words("Jumping", "Jumping");
      if (!nameOf(gate) || !nameOf(system)) return { header, sub: nameOf(system) ?? "" };
      const route = "from {[location]gate.name} to {[location]system.name}";
      return {
        header, sub: words("DestinationInSystem", route, { gate, system }),
        log: words("LoggerJumpingToGateInSystem", "Jumping " + route, { gate, system }),
      };
    }
    case "wormhole": {
      const key = classKey(indication.classID);
      const wormholeClass = plainText(templates[classes + key] || classNames[key]).trim();
      return {
        header: words("JumpingThroughWormhole", "Jumping through wormhole"),
        sub: words("NotifyJumpingThroughWormhole", "Entering {wormholeClass}", { wormholeClass }),
      };
    }
    case "beacon": return { header: words("Jumping", "Jumping"), sub: words("NotifyJumpingToBeacon", "Jumping to beacon") };
  }
}
