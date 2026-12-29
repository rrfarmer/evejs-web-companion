import type { CombatCommand } from "./shortcutKeys.ts";

// movementFunctions.GetSelectedShipAndFighters routes follow, orbit and point orders
// to squadrons too. Warp, align and gate use always require a ship.
export function navigationOrders(controllingStructure: boolean, fightersSelected: boolean) {
  const ship = !controllingStructure;
  const maneuver = ship || fightersSelected;
  return {
    ship,
    maneuver,
    allows(command: CombatCommand | undefined): boolean {
      switch (command) {
        case "CmdApproachItem":
        case "CmdOrbitItem":
        case "CmdKeepItemAtRange":
          return maneuver;
        case "CmdAlignToItem":
        case "CmdOpenSelectedCargoContainer":
        case "CmdWarpToItem":
        case "CmdDockOrJumpOrActivateGate":
          return ship;
        default:
          return true;
      }
    },
  };
}
