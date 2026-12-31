// ThreeJS movement writes. The caller decides when to cancel pending system navigation
// and stop autopilot. The writes check the pilot before sending. The game's ballpark receives the order on its bound
// beyonce object. A successful reply never proves arrival. Follow the ship on the live grid.
//
// Native call shapes for the offline game port (src/gamePort/retailCalls.js).
//
// * movementFunctions._Ship_GoToPoint (320–324) uses three absolute coordinates. Convert
//   positional control's drag to a system position and fence it to the measured ship and system.
//   scanSvc.AlignToPosition (459–465) instead sends three components of the difference between
//   the destination and ship positions. Double-click in free space sends a unit direction.
// * menusvc._AlignTo (2778–2793) always supplies dstID and bookmarkID by name, one set to None.
//   For Approach Location use CmdGotoBookmark with just the bookmark ID. The game-port session
//   keeps the current align target for the HUD (pilots.js, afterMovementCall).
// * ShipApproach (302) and _Ship_KeepAtRange (229) both use CmdFollowBall. Menu approach is
//   50 m. Autopilot (451–454) opens the throttle at 1.0 and sends a floating point 0.0 range.
//   _Ship_Orbit (260) truncates ranges of at least 10 m and keeps smaller values as floats.
//   Duplicate manual follows and orbits are checked against the active ballpark by followCall.
//   eveCommands.CmdStopShip (1097–1110) sends CmdStop with no arguments.
//
// Warp subject and keywords depend on how the pilot initiated the order.
//
// * movementFunctions.WarpToItem (439–455) uses minRange in metres. A default from the quantity
//   prompt (113–122) is any whole metre in bounds. GetWarpToRanges (335–344) supplies seven
//   menu choices. The autopilot's AP_WarpToDestID uses CmdWarpToStuffAutopilot(destinationID)
//   with no keywords. EveSharper's RouteRules.AutopilotWarpMeters is 10 km.
// * A sensor bracket uses its own WarpToAction. menusvc._WarpXToScanResult (1418–1428) resolves
//   the code against anomalies and structures (sensorSuiteService, 799). Send "item" with the
//   site ID if known, otherwise "scan" with the code. A solo scan warp keeps fleet=False in
//   either case. The scanner list can send minRange=None. The results menu supplies a distance.
//   Use the latest tracker state for the current system and fall back to scanMgr.GetFullState.
// * A personal "bookmark" warp includes fleet=False. A "char" warp (menusvc.WarpToMember,
//   2748) names the pilot and omits that flag. Both encode the range as a float. "launch"
//   uses the launch ID with no keywords (journal, 453). A group order includes fleet=True
//   and the commander's formation (michelle.SetFleetFormationSettings, 755–760).
// * Mission bookmarks (movementFunctions.WarpToBookmark, 410–421) go to the agent's own object.
//   WarpToLocation takes the location type and number, range, fleet flag, referring agent and
//   formation. Preserve the menu's real-valued distance and the journal's integer zero.
//   These are client call shapes. A live mission also requires support from the agent service.
//
// The client recordings used for comparison included two item aligns, six direction changes,
// 168 follows, ten throttle changes, 79 orbits, 24 stops, two item-form scan warps, a personal
// member warp and 23 agent warps (12 with integer zero and 11 with floating point zero).
// For EveSharper, see SpaceBallparkService and Ballpark.ResolveWarp for destination resolution.

import type { Ask } from "./ask.ts";
import { DEFAULT_FLEET_FORMATION, type FleetFormation } from "./fleetFormations.ts";
import type { JsonValue } from "./wire.ts";
import type { FlightStatus, MissionSpot } from "../store/types.ts";

/** A point in a solar system, in metres. */
export interface MovementPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The ship and the system a point was measured in. */
export interface MeasuredIn {
  readonly shipID: number;
  readonly solarSystemID: number;
}

/** The pilot's flight now: in space or not, and in which ship and system where that is known. */
export interface FlightNow {
  readonly sessionChange?: import("./sessionTimer.ts").SessionChangeSample;
  readonly inSpace: boolean;
  readonly shipID: number | null;
  readonly shipGroupID?: number | null;
  readonly solarSystemID: number | null;
  readonly shipMode?: FlightStatus["shipMode"];
  readonly shipFollow?: FlightStatus["shipFollow"];
  /** The player structure the pilot is docked in or controlling, where the read says one; a station's dock says none. */
  readonly structureID?: number | null;
}

function requirePilotedShip(now: FlightNow): void {
  // eveCfg.InShipInSpace and movementFunctions._Ship_* exclude control
  // seats, including a FLEX seat on a live, undocked grid.
  if (now.structureID && now.shipID === now.structureID) throw new Error("Cannot move a ship while controlling a structure.");
  if (!now.inSpace) throw new Error("The ship is not in space; undock first.");
}

/** A site as the page's read of the scanner has it: its own number, and the label a scan result of it goes by. */
export interface SiteKnown {
  readonly siteID: number | string | null;
  readonly targetID: string | null;
}

/** The sites the client's sensor suite looks among for a scan result's own: the anomalies, then the structures. */
export interface SitesKnown {
  readonly anomalies: readonly SiteKnown[];
  readonly structures: readonly SiteKnown[];
}

/** Sites as they were read, and the system the read was of. */
export interface SitesReadIn extends SitesKnown {
  readonly solarSystemID: number | null;
}

const isAnID = (id: unknown): id is number => Number.isSafeInteger(id) && (id as number) > 0;

/** The default-distance popup accepts every whole metre in these bounds.
 * GetWarpToRanges supplies shortcuts in the menu and on the wheel. */
export const WARP_LIMITS_M = [0, 100_000] as const;
export const WARP_RANGES_M: readonly number[] = Object.freeze([0, 10000, 20000, 30000, 50000, 70000, 100000]);

function requireWarpRange(metres: number): void {
  const [minimum, maximum] = WARP_LIMITS_M;
  if (!Number.isSafeInteger(metres) || metres < minimum || metres > maximum) {
    throw new Error("Choose a whole warp distance from 0 to 100,000 metres.");
  }
}

/** const.approachRange: how far short of a thing the client's own approach stops, in metres. */
export const APPROACH_RANGE_M = 50;
/** The range a thing is kept at where none is said, in metres. */
export const KEEP_AT_RANGE_DEFAULT_M = 1000;
/** The range a thing is orbited at where none is said, in metres. */
export const ORBIT_DEFAULT_M = 1000;
/** The farthest a follow's range goes, in metres. */
const MAX_FOLLOW_RANGE_M = 1_000_000;
/** Whether this is a distance a follow can be told: a number of metres, not below nought and not beyond the farthest. */
const isARange = (range: number): boolean => range >= 0 && range <= MAX_FOLLOW_RANGE_M;

/** A validated pilot order. The live ship's mode still comes from the ballpark. */
export type LocalManeuver =
  | { readonly mode: "FOLLOW" | "ORBIT"; readonly targetID: number; readonly range: number }
  | { readonly mode: "GOTO"; readonly targetID: number | null; readonly bookmarkID: number | null };

export interface CynoManeuver {
  readonly mode: "CYNO";
  readonly bridge: boolean;
  readonly source: number;
  readonly systemID: number;
  readonly preparing: boolean;
  readonly systemName: string | null;
}
export type ShipManeuver = LocalManeuver | CynoManeuver | { readonly mode: "DOCK"; readonly itemID: number };

/** SetIndicationTextInstantly precedes the write. Withdraw only that indication on refusal. */
export type ManeuverListener = (order: ShipManeuver, now: FlightNow) => (() => void) | void;

async function sendManeuver(act: Ask, now: FlightNow, order: LocalManeuver, starting?: ManeuverListener): Promise<void> {
  // _IsAlreadyFollowingBallAtRange. Leave the zero-range autopilot throttle/follow pair intact.
  if (order.mode !== "GOTO" && (order.mode !== "FOLLOW" || order.range !== 0) &&
      order.mode === now.shipMode && order.targetID === now.shipFollow?.targetID && order.range === now.shipFollow.range) return;
  const cancel = starting?.(order, now);
  try {
    if (order.mode === "GOTO") {
      await act("beyonce", "CmdAlignTo", [], { dstID: order.targetID, bookmarkID: order.bookmarkID });
    } else {
      await act("beyonce", order.mode === "ORBIT" ? "CmdOrbit" : "CmdFollowBall", [order.targetID, order.range]);
    }
  } catch (error) {
    cancel?.();
    throw error;
  }
}

/**
 * What the client's menu looks to before it orders the ship about a thing: that there is a thing, that the pilot
 * is in space, and that the thing is not the pilot's own ship. Fails where the client sends nothing.
 */
async function aThingToOrderAbout(flightNow: () => Promise<FlightNow>, targetID: number, itself: string): Promise<FlightNow> {
  if (!isAnID(targetID)) {
    throw new Error("That target could not be identified.");
  }
  const now = await flightNow();
  requirePilotedShip(now);
  if (now.shipID === targetID) {
    throw new Error(itself);
  }
  return now;
}

/**
 * Sends the pilot's ship toward a point. Fails as the call fails, and before it where the point is no point, the
 * pilot is not in space, or its ship or system is not the one the point was measured in.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL. A caller sees the ship move in a later reading.
 */
export async function goToPoint(act: Ask, flightNow: () => Promise<FlightNow>, point: MovementPoint, measured: MeasuredIn): Promise<void> {
  if (![point.x, point.y, point.z].every(Number.isFinite) || !isAnID(measured.shipID) || !isAnID(measured.solarSystemID)) {
    throw new Error("Unknown movement geometry or scope.");
  }
  const now = await flightNow();
  requirePilotedShip(now);
  if (now.shipID !== measured.shipID) {
    throw new Error("The observed movement ship changed.");
  }
  if (now.solarSystemID !== measured.solarSystemID) {
    throw new Error("The measured movement system changed.");
  }
  await act("beyonce", "CmdGotoPoint", [point.x, point.y, point.z]);
}

/**
 * Turns the pilot's ship toward a place, as a probe result's Align To does: the place less the ship's own position.
 * Fails as the call fails, and before it where either is no position or the pilot is not in space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER A SHIP TURNED.
 */
export async function alignToPosition(
  act: Ask,
  flightNow: () => Promise<FlightNow>,
  place: readonly [number, number, number],
  shipPosition: readonly [number, number, number],
): Promise<void> {
  if (![...place, ...shipPosition].every(Number.isFinite)) {
    throw new Error("Unknown place or ship position.");
  }
  const now = await flightNow();
  requirePilotedShip(now);
  await act("beyonce", "CmdGotoDirection", [place[0] - shipPosition[0], place[1] - shipPosition[1], place[2] - shipPosition[2]]);
}

/**
 * Aligns the pilot's ship to a thing in space. Fails as the call fails, and before it where the client sends
 * nothing: for what is no thing, for a pilot that is not in space, and for the pilot's own ship.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER A SHIP ALIGNED. The server answers nothing whether it turned the
 * ship or not: it does not for a ship in warp or docking, nor for a thing that is not in the pilot's system.
 */
export async function alignTo(act: Ask, flightNow: () => Promise<FlightNow>, targetID: number, starting?: ManeuverListener): Promise<void> {
  const now = await aThingToOrderAbout(flightNow, targetID, "A ship cannot align to itself.");
  await sendManeuver(act, now, { mode: "GOTO", targetID, bookmarkID: null }, starting);
}

/**
 * Sends the pilot's ship to a thing, to stop `range` metres short of it: the client's own fifty where none is
 * said. A range of nought is the autopilot's approach, which opens the throttle first. Fails as a call fails, and
 * before any where the range is no distance or the client sends nothing.
 *
 * Repeated manual orders can be held back on either side of the bridge. A return does not imply arrival.
 */
export async function approach(act: Ask, flightNow: () => Promise<FlightNow>, targetID: number, range: number | null = null, starting?: ManeuverListener): Promise<void> {
  const stopAt = range ?? APPROACH_RANGE_M;
  if (!isARange(stopAt)) {
    throw new Error("The approach range must be a distance in metres.");
  }
  const now = await aThingToOrderAbout(flightNow, targetID, "A ship cannot approach itself.");
  if (stopAt === 0) {
    await act("beyonce", "CmdSetSpeedFraction", [1]);
  }
  await sendManeuver(act, now, { mode: "FOLLOW", targetID, range: stopAt }, starting);
}

/**
 * Has the pilot's ship keep `range` metres from a thing: a thousand where none is said, and never nearer than
 * the client's approach stops. Fails as the call fails, and before it where the range is no distance or the
 * client sends nothing.
 */
export async function keepAtRange(act: Ask, flightNow: () => Promise<FlightNow>, targetID: number, range: number | null = null, starting?: ManeuverListener): Promise<void> {
  const held = range ?? KEEP_AT_RANGE_DEFAULT_M;
  if (!isARange(held)) {
    throw new Error("The range to hold must be a distance in metres.");
  }
  const now = await aThingToOrderAbout(flightNow, targetID, "A ship cannot keep at range of itself.");
  await sendManeuver(act, now, { mode: "FOLLOW", targetID, range: Math.max(APPROACH_RANGE_M, held) }, starting);
}

/**
 * Has the pilot's ship orbit a thing at `range` metres: a thousand where none is said. From ten metres the range
 * goes as a whole number, cut as the client cuts it; under that it goes as it is. Fails as the call fails, and
 * before it where the range is no distance or the client sends nothing.
 */
export async function orbit(act: Ask, flightNow: () => Promise<FlightNow>, targetID: number, range: number | null = null, starting?: ManeuverListener): Promise<void> {
  const around = range ?? ORBIT_DEFAULT_M;
  if (!isARange(around)) {
    throw new Error("The orbit range must be a distance in metres.");
  }
  const now = await aThingToOrderAbout(flightNow, targetID, "A ship cannot orbit itself.");
  await sendManeuver(act, now, { mode: "ORBIT", targetID, range: around < 10 ? around : Math.trunc(around) }, starting);
}

/**
 * Stops the pilot's ship. Fails as the call fails, and before it for a pilot that is not in space, where the
 * client's command does nothing.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER A SHIP AT REST. A ship takes its time to stop, and one in warp
 * does not stop at all.
 */
export async function stopShip(act: Ask, flightNow: () => Promise<FlightNow>): Promise<void> {
  const now = await flightNow();
  requirePilotedShip(now);
  await act("beyonce", "CmdStop", []);
}

/**
 * Warps the pilot's ship to a scan result, as the client's scanner does: to the site's own number as an item where
 * the result is of an anomaly or a structure the page has read, and by the result's label where it is not. `kept`
 * is the page's last read of the scanner; where it is of another system than the pilot is in now, or of none, the
 * sites are read first. Fails as a call fails, and before any for no label and for a pilot that is not in space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL. A ship already in warp is answered the same.
 */
export async function warpToScanResult(act: Ask, flightNow: () => Promise<FlightNow>, kept: SitesReadIn | null, readSites: () => Promise<SitesKnown>, label: string, minRange: number | null = null,
  formation?: FleetFormation): Promise<void> {
  if (minRange !== null) requireWarpRange(minRange);
  if (label === "") {
    throw new Error("A scan-site label is required.");
  }
  const now = await flightNow();
  requirePilotedShip(now);
  const sites = kept !== null && kept.solarSystemID !== null && kept.solarSystemID === now.solarSystemID ? kept : await readSites();
  const siteID = [...sites.anomalies, ...sites.structures].find((each) => each.targetID === label)?.siteID;
  await act("beyonce", "CmdWarpToStuff", isAnID(siteID) ? ["item", siteID] : ["scan", label],
    formation ? fleetWarpKeywords(minRange ?? 0, formation) : { minRange, fleet: false });
}

/** What a warp to a place of the pilot's own looks to before it is asked: that the place has a number, and that the pilot is in space. */
async function aPlaceToWarpTo(flightNow: () => Promise<FlightNow>, id: number, none: string): Promise<FlightNow> {
  if (!isAnID(id)) {
    throw new Error(none);
  }
  const now = await flightNow();
  requirePilotedShip(now);
  return now;
}

/**
 * Warp to the pilot's bookmark with a menu preset or the pilot's custom default.
 * The client includes the fleet flag even for a solo bookmark warp.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function warpToBookmark(act: Ask, flightNow: () => Promise<FlightNow>, bookmarkID: number, range = 0,
  formation?: FleetFormation): Promise<void> {
  requireWarpRange(range);
  await aPlaceToWarpTo(flightNow, bookmarkID, "A bookmark is required.");
  await act("beyonce", "CmdWarpToStuff", ["bookmark", bookmarkID],
    formation ? fleetWarpKeywords(range, formation) : { minRange: range, fleet: false });
}

/**
 * Sends the pilot's ship to one of its bookmarks, as the bookmark's Approach Location does: by the bookmark's number
 * alone. Fails as the call fails, and before it for what is no bookmark's number and for a pilot that is not in
 * space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function approachBookmark(act: Ask, flightNow: () => Promise<FlightNow>, bookmarkID: number): Promise<void> {
  await aPlaceToWarpTo(flightNow, bookmarkID, "A bookmark is required.");
  await act("beyonce", "CmdGotoBookmark", [bookmarkID]);
}

/**
 * Aligns the pilot's ship to one of its bookmarks, as the bookmark's Align to does: the bookmark by name and no
 * thing. Fails as the call fails, and before it for what is no bookmark's number and for a pilot that is not in
 * space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER A SHIP ALIGNED.
 */
export async function alignToBookmark(act: Ask, flightNow: () => Promise<FlightNow>, bookmarkID: number, starting?: ManeuverListener): Promise<void> {
  const now = await aPlaceToWarpTo(flightNow, bookmarkID, "A bookmark is required.");
  await sendManeuver(act, now, { mode: "GOTO", targetID: null, bookmarkID }, starting);
}

/**
 * Warps the pilot's ship to one of its launches, as the journal does: by the launch's own number (not its
 * container's, which is on no grid the pilot is on), with nothing else. Fails as the call fails, and before it for
 * what is no launch's number and for a pilot that is not in space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function warpToLaunch(act: Ask, flightNow: () => Promise<FlightNow>, launchID: number): Promise<void> {
  await aPlaceToWarpTo(flightNow, launchID, "A launch is required.");
  await act("beyonce", "CmdWarpToStuff", ["launch", launchID]);
}

/** EscalationSiteJob._warp_to_location sends only the private expedition's instance ID. */
export async function warpToExpedition(act: Ask, flightNow: () => Promise<FlightNow>, instanceID: number, systemID: number): Promise<void> {
  if (!isAnID(instanceID)) throw new Error("An expedition is required.");
  const flight = await flightNow();
  requirePilotedShip(flight);
  if (flight.solarSystemID !== systemID) throw new Error("The expedition is in another solar system.");
  await act("beyonce", "CmdWarpToStuff", ["epinstance", instanceID]);
}

/** InExternalActivitySiteTask.double_click sends the started operation's activity UUID. */
export async function warpToMercenaryOperation(act: Ask, flightNow: () => Promise<FlightNow>, activityID: string, systemID: number): Promise<void> {
  const flight = await flightNow();
  requirePilotedShip(flight);
  if (flight.solarSystemID !== systemID) throw new Error("The operation is in another solar system.");
  await act("beyonce", "CmdWarpToStuff", ["externalDungeon", activityID]);
}

/**
 * Warp to an item using the selected preset or the pilot's custom distance.
 * Reject invalid targets, including the pilot's own ship, before issuing the order.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function warpToItem(act: Ask, flightNow: () => Promise<FlightNow>, targetID: number, range: number,
  formation?: FleetFormation): Promise<void> {
  requireWarpRange(range);
  await aThingToOrderAbout(flightNow, targetID, "A ship cannot warp to itself.");
  await act("beyonce", "CmdWarpToStuff", ["item", targetID],
    formation ? fleetWarpKeywords(range, formation) : { minRange: range });
}

/**
 * Warps the pilot's ship to a moon's mining point, as the client's moon menu and radial do
 * (movementFunctions._WarpToMoonMiningPoint, 484 to 494): michelle.CmdWarpToStuff(WarpSubjects.MOON_MINING_POINT
 * 'moonMiningPoint', moonID, minRange=warpRange, fleet=fleet). EveSharper resolves the point in the current
 * system. A commander can also order their group to the point via menusvc._GetWarpOptions.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function warpToMoonMiningPoint(act: Ask, flightNow: () => Promise<FlightNow>, moonID: number, range: number,
  formation?: FleetFormation): Promise<void> {
  requireWarpRange(range);
  await aThingToOrderAbout(flightNow, moonID, "A ship cannot warp to itself.");
  await act("beyonce", "CmdWarpToStuff", ["moonMiningPoint", moonID],
    formation ? fleetWarpKeywords(range, formation) : { minRange: range, fleet: false });
}

/**
 * Warps the pilot's ship to a thing as the client's autopilot does: by the autopilot's own call, with the thing
 * alone. The server stops the ship ten kilometres short. Fails as the call fails, and before it for what is no
 * thing, for a pilot that is not in space, and for the pilot's own ship.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function autopilotWarp(act: Ask, flightNow: () => Promise<FlightNow>, targetID: number): Promise<void> {
  await aThingToOrderAbout(flightNow, targetID, "A ship cannot warp to itself.");
  await act("beyonce", "CmdWarpToStuffAutopilot", [targetID]);
}

/**
 * Warp to a member of the fleet by character ID with a menu preset or custom distance.
 * The transport encodes the range as a float. This solo order omits the fleet flag.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL. The member need not be on this grid.
 */
export async function warpToFleetMember(act: Ask, flightNow: () => Promise<FlightNow>, characterID: number, range = 0): Promise<void> {
  requireWarpRange(range);
  await aPlaceToWarpTo(flightNow, characterID, "A fleet member is required.");
  await act("beyonce", "CmdWarpToStuff", ["char", characterID], { minRange: range });
}

/**
 * Warps the pilot's fleet, wing or squad to a member of it, as the fleet's menu does for a commander
 * (menusvc.WarpFleetToMember, 2753 to 2760: michelle.CmdWarpToStuff('char', charID, minRange=warpRange, fleet=True),
 * to which michelle adds the pilot's formation, SetFleetFormationSettings 755 to 760): the member's number, the range
 * chosen, fleet=True, and the pilot's skill-limited formation. Warp Fleet, Warp Wing and Warp Squad to
 * Member are the one call: which of the fleet goes with the pilot is the server's, by the pilot's command. Fails as
 * Warp to Member fails.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function warpFleetToMember(act: Ask, flightNow: () => Promise<FlightNow>, characterID: number, range = 0,
  formation: FleetFormation = DEFAULT_FLEET_FORMATION): Promise<void> {
  requireWarpRange(range);
  await aPlaceToWarpTo(flightNow, characterID, "A fleet member is required.");
  await act("beyonce", "CmdWarpToStuff", ["char", characterID], fleetWarpKeywords(range, formation));
}

function fleetWarpKeywords(minRange: number, formation: FleetFormation) {
  return { minRange, fleet: true, fleetFormationSettings: { ...formation } };
}

/** A fleet member's cyno as fleetSvc keeps it (OnFleetJumpBeaconModuleChange): its system, the beacon and its type. */
export interface MemberBeacon {
  readonly solarSystemID: number;
  readonly beaconID: number;
  readonly typeID: number | null;
}

/**
 * Jumps the pilot's ship to a fleet member's cyno, as the fleet menu's Jump To does (menusvc.JumpToMember, 2643 to 2650;
 * cynoTravelSvc.JumpToFleetModuleBeacon, 30 to 37: bp.CmdJumpToFleetModuleBeacon(charID, beaconID, solarsystemID), a
 * change of session), `group` the Conduit Jump To that takes the fleet's members in range along
 * (GroupJumpToFleetModuleBeacon, 97 to 104), and Bridge To (BridgeToFleetModuleBeacon, 57 to 63:
 * bp.CmdBridgeToFleetModuleBeacon, the same three, no change of session) where `bridge`. Fails as the call fails,
 * and before it for a member that is no character's number, a beacon the page has none of, and a ship not in space.
 *
 * ⚠ A JUMP'S CALL COMING BACK IS THE SESSION IN THE BEACON'S SYSTEM: the BFF answers once the ship is usable there.
 */
export async function toMemberBeacon(act: Ask, flightNow: () => Promise<FlightNow>, characterID: number, beacon: MemberBeacon | null, how: "jump" | "group" | "bridge"): Promise<void> {
  await aPlaceToWarpTo(flightNow, characterID, "A fleet member is required.");
  if (beacon === null || !isAnID(beacon.beaconID) || !isAnID(beacon.solarSystemID)) {
    throw new Error("That member has no cyno lit.");
  }
  const method = how === "jump" ? "CmdJumpToFleetModuleBeacon" : how === "group" ? "CmdGroupJumpToFleetModuleBeacon" : "CmdBridgeToFleetModuleBeacon";
  await act("beyonce", method, [characterID, beacon.beaconID, beacon.solarSystemID]);
}

/**
 * Warps the pilot's ship to a mission's marked spot, as the client's menu does: by asking the spot's agent, on
 * that agent's own object, with the spot's type and number as the journal has them, the range chosen (nought where
 * none is), no fleet's word, the other agent the bookmark names or none, and the pilot's formation settings.
 * The range goes as a float where the warp is the bookmark's menu's (menusvc 1481 to
 * 1483: float(defaultWarpDist), and WarpToMenu's float(ranges[i])), and as a whole number else, as the surroundings'
 * and bookmarkUtil's entries send their nought (listSurroundingsBtn 336, bookmarkUtil 38); Tranquility's recordings
 * have both. Fails as the call fails, and before it for what is no spot of a mission's and for a pilot that is not in
 * space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN OR NOT, AND NEVER AN ARRIVAL. The server answers nothing either way.
 */
export async function warpToMissionLocation(act: Ask, flightNow: () => Promise<FlightNow>,
  spot: Pick<MissionSpot, "agentID" | "locationType" | "locationNumber" | "referringAgentID">, range = 0, fromBookmarkMenu = false,
  formation: FleetFormation = DEFAULT_FLEET_FORMATION): Promise<void> {
  if (!isAnID(spot.agentID) || spot.locationType === "" || !Number.isSafeInteger(spot.locationNumber)) {
    throw new Error("That is no spot of a mission's.");
  }
  requireWarpRange(range);
  const now = await flightNow();
  requirePilotedShip(now);
  const warpRange: JsonValue = fromBookmarkMenu ? { type: "real", value: range } : range;
  await act("agentMgr", "WarpToLocation", [spot.locationType, spot.locationNumber, warpRange, false, spot.referringAgentID ?? null, { ...formation }], undefined, spot.agentID);
}

/**
 * Sends the pilot's ship to a mission's marked spot, as Approach Location does for a mission's bookmark
 * (movementFunctions.ApproachLocation, 397 to 407): GetAgentMoniker(agentID).GotoLocation(locationType,
 * locationNumber, referringAgentID), on the agent's own object, with the other agent the bookmark names or none. Fails
 * as the call fails, and
 * before it for what is no spot of a mission's and for a pilot that is not in space.
 *
 * ⚠ THE CALL COMING BACK IS AN ORDER TAKEN, NEVER AN ARRIVAL.
 */
export async function approachMissionLocation(act: Ask, flightNow: () => Promise<FlightNow>, spot: Pick<MissionSpot, "agentID" | "locationType" | "locationNumber" | "referringAgentID">): Promise<void> {
  if (!isAnID(spot.agentID) || spot.locationType === "" || !Number.isSafeInteger(spot.locationNumber)) {
    throw new Error("That is no spot of a mission's.");
  }
  const now = await flightNow();
  requirePilotedShip(now);
  await act("agentMgr", "GotoLocation", [spot.locationType, spot.locationNumber, spot.referringAgentID ?? null], undefined, spot.agentID);
}
