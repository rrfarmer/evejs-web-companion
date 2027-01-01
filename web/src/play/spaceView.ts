// Space, drawn from the browser's own park (LivePark): every ball where the retail client draws it
// (Ballpark.drawn), described by the BFF's own overview projection (projectSpace), around a camera that
// orbits the pilot's ship as the client's does.
//
// FLOATING ORIGIN. EVE's coordinates run to hundreds of billions of metres; a float32 vertex there has
// steps of tens of kilometres. The scene's origin is the pilot's ship every frame: positions are taken
// relative to it in doubles on the CPU and only then handed to the GPU. A logarithmic depth buffer
// covers a hull at 10 m and a planet at 10^10 m in one frame.
//
// HANDEDNESS. z is mirrored going in and coming out (models are mirrored once, at extraction). The client draws
// that space right-handed (its camera, gridcheck g433/g434: view z = eye - at, x = up x z, projection [2][3] = -1,
// and its brackets sit where that projection puts them), so three's mirrored scene is the client's mirror image:
// the canvas is drawn mirrored left to right (scaleX(-1)), the image the client's. Whatever is placed on the
// screen from space, or read from the pointer into it, goes through screenCam (the camera with its screen x
// mirrored), and a horizontal orbit drag turns the other way.

import * as THREE from "three";
import { renderFlightFrame } from "./frameStats.ts";
import { watchSpaceCanvas } from "./spaceGraphics.ts";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { kindOf, projectSpace } from "virtual:destiny";
import { LivePark } from "../three/livePark.ts";
import { assetsWaiting, requestAsset } from "../three/assetRequests.ts";
import { BallFacings, type FacingBall, type FacingPark } from "../three/ballFacing.ts";
import { typeModel, setThrust, setShipSpeed, setControllerVariable, sendControllerEvent, setActivationStrength, setDirtLevel, dirtLevelFromTime, warpLightingFor } from "../three/hullModel.ts";
import { orientSpaceModel, setStaticRotation } from "./spaceModelPlacement";
import { useHullTextureRenderer } from "../three/hullAlbedo";
import type { WarpHullLighting } from "../three/warpHullLighting.ts";
import { shiftGpuParticles } from "../three/gpuParticles.ts";
import { useFarBoosters } from "../three/boosterVolumetric.ts";
import { celestialModel, systemCelestials, setPlanetEnvironment, type CelestialItem } from "../three/celestialModel.ts";
import { planetDestinations, type OrbitRow } from "./planetMenu.ts";
import { ShipHud, type HudModule } from "./shipHud.ts";
import type { RackCounts } from "./legacyHudLayout.ts";
import { singleLength } from "../space/shipSpeed.ts";
import { speedChangeText } from "./legacySpeed.ts";
import { needsHeading, SpeedOrders } from "./speedOrders.ts";
import { distanceAction, distanceMenu, type DistanceAction as DefaultDistanceKind } from "../app/movementDefaults.ts";
import { formatTemplate, plainText } from "../bridge/clientWords.ts";
import { selectedItemTimerText } from "./selectedItemTimers.ts";
import { CARGO_HOLD, SHIP_HOLDS } from "../bridge/shipHolds.ts";
/** openFunctions.GetOpenShipHoldMenus' entries in its order: [the page's bay key, label, own words]. */
const OPEN_HOLD_ENTRIES: readonly (readonly [string, string, string])[] = [["cargo", "UI/Commands/OpenCargoHold", "Open Cargohold"], ["drone", "UI/Commands/OpenDroneBay", "Open Drone Bay"], ["fighter", "UI/Commands/OpenFighterBay", "Open Fighter Bay"], ["frigateEscape", "UI/Commands/OpenFrigateEscapeBay", "Open Frigate Escape Bay"], ["shipMaintenance", "UI/Commands/OpenShipMaintenanceBay", "Open Ship Maintenance Bay"], ["fleet", "UI/Commands/OpenFleetHangar", "Open Fleet Hangar"], ["fuel", "UI/Commands/OpenFuelBay", "Open Fuel Bay"], ["ore", "UI/Commands/OpenGeneralMiningHold", "Open General Mining Hold"], ["gas", "UI/Commands/OpenGasHold", "Open Gas Hold"], ["mineral", "UI/Commands/OpenMineralHold", "Open Mineral Hold"], ["salvage", "UI/Commands/OpenSalvageHold", "Open Salvage Hold"], ["ship", "UI/Commands/OpenShipHold", "Open Ship Hold"], ["smallShip", "UI/Commands/OpenSmallShipHold", "Open Small Ship Hold"], ["mediumShip", "UI/Commands/OpenMediumShipHold", "Open Medium Ship Hold"], ["largeShip", "UI/Commands/OpenLargeShipHold", "Open Large Ship Hold"], ["industrialShip", "UI/Commands/OpenIndustrialShipHold", "Open Industrial Ship Hold"], ["ammo", "UI/Commands/OpenAmmoHold", "Open Ammo Hold"], ["commandCenter", "UI/Commands/OpenCommandCenterHold", "Open Command Center Hold"], ["planetary", "UI/PI/Common/OpenPlanetaryCommoditiesHold", "Open Planetary Commodities Hold"], ["quafe", "UI/Commands/OpenQuafeBay", "Open Quafe Bay"], ["corpse", "UI/Commands/OpenCorpseBay", "Open Corpse Bay"], ["booster", "UI/Commands/OpenBoosterBay", "Open Booster Bay"], ["subsystem", "UI/Commands/OpenSubsystemBay", "Open Subsystem Bay"], ["mobileDepot", "UI/Commands/OpenMobileDepotHold", "Open Mobile Depot Hold"], ["colony", "UI/Commands/OpenInfrastructureHold", "Open Infrastructure Hold"], ["expedition", "UI/Commands/OpenExpeditionHold", "Open Expedition Hold"]];
import { NewShipHud } from "./newShipHud.ts";
import { hudSetting, hudSettingNow } from "../store/hudSettings.ts";
import { activeTargetID, activeTargetName } from "./activeTarget.ts";
import { WarpTunnel } from "./warpTunnel.ts";
import { WormholeTransit, WORMHOLE_START_MS, WORMHOLE_MIDDLE_MS, WORMHOLE_CAMERA_RETURN_MS, WORMHOLE_STOP_MS } from "./wormholeTransit.ts";
import { TurretFx, fxGuid, mountedGraphic } from "./turretFx.ts";
import type { WarpAttempt } from "./warpAttempts.ts";
import { MountedBeams } from "./mountedBeam.ts";
import { impactOverlayOf, IMPACT_ANIMATIONS, type ImpactOverlay } from "../three/impactOverlay.ts";
import { MissileFx } from "./missileFx.ts";
import { MissileReports } from "./missileReports.ts";
import { DamageDealers } from "./damageDealers.ts";
import { ShipFx } from "./shipFx.ts";
import { isCloakEvent, type CloakSound } from "./cloakTransition.ts";
import { drawCloak, releaseCloak } from "./shipCloak.ts";
import { TetherFx } from "./tetherFx.ts";
import { tetherGraphic } from "./tetherLinks.ts";
import { MiningSurveyWave, miningWaveSounds, miningWaveTargets } from "./miningSurveyWave.ts";
import { iskAndRound, miningBracketReadout, type MiningScanTypeFacts } from "../bridge/miningScanResults.ts";
import { AsteroidModels } from "../three/asteroidModel.ts";
import type { ApiOptions } from "../app/api.ts";
import { DRIFTER_COLLECTION, DrifterCollectionExplosions } from "./drifterCollectionExplosions.ts";
import { isNonInteractableWormhole, nonInteractableWormhole, ordinaryWormhole, playWormholeActivity, updateWormholePose, WormholeAudio, WORMHOLE_COLLAPSE_MS, WORMHOLE_GROUP } from "./nonInteractableWormhole.ts";
import { setEffectShaderQuality, setSmartLightSimulationTime } from "../three/hullChildren.ts";
import { CameraShake } from "./cameraShake.ts";
import { ObservatoryEnvironment } from "./observatoryEnvironment.ts";
import { ObservatoryVortex, OBSERVATORY_VORTEX_TYPE } from "../three/observatoryVortex.ts";
import { SpaceShadowAtlas, type ShadowPlanet } from "../three/spaceShadowAtlas.ts";
import { VortexReflectionProbe, type VortexReflection } from "../three/vortexReflection.ts";
import { CameraTaskGestures, type CameraTaskEvent } from "../bridge/cameraTasks.ts";
import { initialOrbitDistance, isOwnStargateDeparture, MAX_JUMP_CAMERA_COORDINATE, setCameraDistance, setCameraPose, translateCameraPose, validCameraPosition } from "./spaceCameraPose.ts";
import { ENTRY_CAMERA_DURATION_MS, entryCameraFov, spaceEntryCamera, type EntryCameraPath } from "./spaceEntryCamera.ts";
import { explosionCameraFov, spaceExplosionCamera, type ExplosionCameraPath } from "./spaceExplosionCamera.ts";
import { gfx, setGfx, onGfx, spaceRendering, lodSettings } from "./gfxSettings.ts";
import { SpaceCamera, screenCamera, setSpaceProjection } from "./cameraCenter.ts";
import { playUiEvent, playWorldEvent, setListener, fxSoundsOf, explosionSoundsOf, pickExplosion, typeSoundsOf, playWorldLoop, playMovingWorldEvent, effectAudioScale, stopEmitter, stopUiSound, type WorldLoop } from "./uiAudio.ts";
import { broadcastRadialDomButton, buttonBit, commandForKey, combatForModifiers, isCombatCommand, labelOf, scannerControlCommand, shortcutOf, type CombatCommand } from "./shortcutKeys.ts";
import { navigationOrders } from "./navigationOrders.ts";
import { bindPointInput, pickPoint, pointAnchors, pointDestination, pointOrigin, type AimOrder, type PointSelection } from "./pointCommand.ts";
import { aimShot, sweepOffsets, type Sweep, type WeaponOrder } from "./weaponAim.ts";
import { weaponVolume } from "./weaponVolume.ts";
import { PendingMoves, tacticalOrders, type Position } from "./tacticalOrders.ts";
import { drawPointGuide, drawTacticalPaths, relativeToShip, updateTacticalMesh } from "./tacticalPaths.ts";
import { compassCircle, ModuleRangeHover, TacticalRanges } from "./tacticalRange.ts";
import { radialDelay, radialDomButton } from "./radialSettings.ts";

/** Command.GetIcon for the combat commands that have one (eveicon control_icons, read live), the 32 px art. */
const COMBAT_ICON_IDS: Readonly<Partial<Record<CombatCommand, string>>> = {
  CmdAlignToItem: "align_to", CmdApproachItem: "approach", CmdDockOrJumpOrActivateGate: "jump_to", CmdKeepItemAtRange: "keep_at_distance",
  CmdLockTargetItem: "target", CmdUnlockTargetItem: "target", CmdOpenSelectedCargoContainer: "open_cargo", CmdOrbitItem: "orbit",
  CmdShowItemInfo: "show_info", CmdToggleLookAtItem: "look_at", CmdWarpToItem: "warp_to",
};
/** LoadLightCombatCommand's commands (eveCommands: CmdGetLocationMenuForNavigation; CmdGetUiPointer is not a click's). */
const isLightCombat = (cmd: CombatCommand): boolean => cmd === "CmdGetLocationMenuForNavigation";
const combatIcon = (cmd: CombatCommand): string | null => {
  const id = COMBAT_ICON_IDS[cmd];
  return id ? `res:/UI/Texture/eveicon/control_icons/${id}_32px.png` : null;
};
import { hideLabelShortcutTooltip, hideTooltipWithin, showLabelShortcutTooltip, tooltipDue } from "./labelShortcutTooltip.ts";
// actionConst.CMD_BY_ACTIONID: each Selected Item button's command, whose shortcut its tooltip shows
const CMD_BY_ACTION: Readonly<Record<string, CombatCommand>> = { info: "CmdShowItemInfo", approach: "CmdApproachItem", align: "CmdAlignToItem", orbit: "CmdOrbitItem",
  keep: "CmdKeepItemAtRange", lock: "CmdLockTargetItem", unlock: "CmdUnlockTargetItem", look: "CmdToggleLookAtItem", track: "CmdToggleCameraTracking",
  dock: "CmdDockOrJumpOrActivateGate", jump: "CmdDockOrJumpOrActivateGate", jumpThrough: "CmdDockOrJumpOrActivateGate", activateGate: "CmdDockOrJumpOrActivateGate", enterWormhole: "CmdDockOrJumpOrActivateGate",
  warp: "CmdWarpToItem", cargo: "CmdOpenSelectedCargoContainer" };
// (a warp it cannot make comes as UI/Inflight/Submenus/WarpToWithin, which is not in CMD_BY_ACTIONID: no shortcut then)
import { buildTurrets, slotOfFlag, turretModelInfo, turretSetCount, type HullTurretData, type TurretFit, type TurretRig, type TurretSetState } from "../three/turretModel.ts";
import type { DamageEvent, MiningState, ShipWarp, SpaceSnapshot, SurveyResult, TargetingState } from "../store/types.ts";
import { WarpPlanetCrossings } from "./warpPlanetCrossings.ts";
import { SELECTED_ITEM_POINTER_BY_ACTION } from "./uiPointerCatalog.ts";
import { healthNotificationSettings, HEALTH_NOTIFICATIONS } from "../store/notifySettings.ts";
import { ShipHealthSounds } from "./shipHealthSounds.ts";
import { ALERT_ANIMATION_MS, ALERT_DURATION_MS, CAPACITOR, CapsuleWarning, HULL, activeAlertLevel, capacitorAlerting, capacitorChanged, damageStateChanged, initialShipAlertState, isLevelActive } from "../ui/shipAlert.ts";
import { LocationBanner, DEPLETION_COLORS, DEPLETION_FORMATTED_LABEL, DEPLETION_LABELS, PLANET_TYPE_LABELS, beltOriginalCounts, depletionStatus, dungeonOriginalCounts, locationNameParts, RESOURCE_HARVESTING_ARCHETYPES } from "./locationBanner.ts";
import { CYNO_INDICATION_MS, cynoHeader, shipIndication, shipStoppingText, warpProgress } from "../space/actionIndication.ts";
import { flightCaption, maneuverIndication, TemporaryCaption, WarpArrival } from "./flightCaption.ts";
import { ABYSS_POCKET_LABELS, EXPIRATION_INDICATION_MS } from "../bridge/abyssalKeys.ts";
import { pocketWarningText } from "./pocketWarning.ts";
import { ownJumpIndication, travelCaption, type TravelIndication } from "./travelIndication.ts";
import { canScoopVessel, SCOOP_VESSEL_LABEL, STORE_VESSEL_LABEL, type StorageMenu, type StorageOffer } from "../app/shipStorage.ts";
import type { FlightNow, ShipManeuver } from "../bridge/movementWrites.ts";
import { TargetBar, type TargetBarEntry } from "./targetBar.ts";
import { fleetTagMenu } from "./fleetTagMenu.ts";
import { hideCombatViewWindows } from "./combatView.ts";
import { ECM_TIME_LEFT, targetWeapons, type TargetWeapon } from "./targetWeapons.ts";
import type { ActiveJamCycle } from "../bridge/buffBar.ts";
import { TARGET_LOCKED_LABEL, targetLockDurationMs, type TargetLockRadii } from "./targetLock.ts";
import { ModuleTargetOrders } from "./moduleTargetOrders.ts";
import { ModuleLink } from "./moduleLink.ts";
import { loadDds } from "../three/ddsTexture.ts";
import { Overview, flagMarkup, targetMarkup, typeNames, type OverviewAffiliation } from "./overview.ts";
import { ContextMenu, type ContextEntry } from "./contextMenu.ts";
import { shipLabelMarkup } from "./shipLabels.ts";
import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
import { BracketRanges, overviewMisc } from "./overviewMisc.ts";
import { fmtDist as fmtDistance } from "../space/overview.ts";
import { nearestEffectSource } from "./legacyEffects.ts";
import { DScanWindow } from "./dscan.ts";
import { ScannerPanels } from "./scannerPanel.ts";
import { scanGridReady } from "./dscanState.ts";
import { SolarSystemMapWindow, MARKER_GROUPS, type MapScanResult } from "./solarSystemMap.ts";
import { probeResultTarget } from "./probeResultActions.ts";
import { Neocom, NEOCOM_POSITION_CHANGED, neocomSideOffset, type ChatRailEntry, type NeocomSkillState } from "./neocom.ts";
import { bracketIcon, bracketLabelsLeft, hasBracketData, loadBrackets } from "./brackets.ts";
import { BracketUpdates, bracketRow } from "./bracketRows.ts";
import { sensorOrders, sensorWarpTarget, siteCorners, visibleSensorLocations, type SensorLocation, type SensorMark } from "./sensorSites.ts";
import { SensorSweep } from "./sensorSweep.ts";
import { createSensorBracket, DepartingSites, showSensorBracket } from "./sensorBracket.ts";
import { SensorSky } from "./sensorSky.ts";
import { RouteSky } from "./routeSky.ts";
import { sensorAudio } from "./sensorAudio.ts";
import { sensorPreferences, type SensorPreferences } from "./sensorPreferences.ts";
import { PROXIMITY_TRAP_RANGES } from "./proximityTraps.ts";
import { probeNumber } from "../bridge/scannerWrites.ts";
import { directionalScannerSuppressed, probeScannerSuppressed, ZARZAKH } from "../bridge/systemRestrictions.ts";
import { aggressorFlagHolds, gridBracketWanted, iconAndBackgroundFlags, type BracketOverride, type OverviewRelationships, stateFlagColor } from "./overviewFilters.ts";
import { panelErrorWords } from "../bridge/refusals.ts";
import { PlayWindow, clientTexture } from "./window.ts";
import { flightPanelDefaults, flightTargetLane, selectedItemLayout, type FlightPanels } from "./actionPanelDefaults.ts";
import { legacyCaptionWidth } from "./legacyHudPosition.ts";
import { squadronOnGrid } from "./legacyFighters.ts";
import type { FighterPanel, FighterTube } from "../bridge/fighterControls.ts";
import { StanceButtons } from "./stanceButtons.ts";
import { alternateCamerasAllowed, cameraChoices, FlightCamera, flightWheelDelta, TRACK_COMMAND, type CameraMode } from "./flightCamera.ts";
import { RegisteredCamera } from "./registeredCamera.ts";
import { cameraRange, closestCameraDistance, focusRadius, lockedOrbit } from "./cameraZoomLimits.ts";
import { LOOK_AT_RANGE, lookAtAction } from "./cameraFocus.ts";
import { cameraMultiplier } from "./cameraSettings.ts";
import { DistanceZoom, orbitAngle } from "./flightCameraMotion.ts";
import { FlightCameraDrag } from "./flightCameraDrag.ts";
import { FLIGHT_KEYS, FlightSteering, steeringDirection } from "./flightSteering.ts";
import { PovInstrument } from "./povInstrument.ts";
import type { ShipStances } from "../bridge/shipStance.ts";
import { bloomFor, type Bloom } from "../three/bloom.ts";
import { DynamicExposure } from "../three/exposure.ts";
import { CombatMessage } from "./combatMessage.ts";
import { bracketListCompact, bracketListDelay } from "./radialSettings.ts";
import { RadialMenu, RADIAL_ICON, WARP_RANGES, holdToOpen, radialRanges, type RadialOption } from "./radialMenu.ts";
import { ACTION, canBoardInSpace, droneRadialOptions, keepRestricted, lockAction, movementOffers, objectMenu, radialCommand, type ObjectMenu } from "./spaceRadialActions.ts";
import { canBoardFlex } from "../bridge/flex.ts";
import { isFlexStructure } from "../bridge/structureBrowserFilters.ts";
import { METENOX_DEPOSIT_RANGE, METENOX_MATERIAL_RANGE, METENOX_TYPE_ID } from "../bridge/autoMoonMining.ts";
import { hideMetenoxBeam, updateMetenoxPresentation } from "./metenoxPresentation.ts";
import { JUMP_BRIDGE_GROUP, type JumpBridgeSlim } from "../bridge/jumpBridgePanel.ts";
import { THROUGH_PORTAL, inPortalRange, samePortalOrder, type PortalOrder } from "./fleetPortal.ts";
import { IN_WARP_HINT_LABEL } from "../bridge/gateActivation.ts";
import { TRAVEL, travelKind, travelOffer } from "./gateTravel.ts";
import type { GateVisit } from "../app/manualGateJump.ts";
import type { ZoomDirection, ZoomTarget } from "./viewZoom.ts";
import { ENTER_WORMHOLE_LABEL } from "../bridge/placeChanges.ts";
import { hasJumpPolarization, POLARIZED_LABEL, polarizationTime, type WormholePolarization } from "./wormholePolarization.ts";
import { activateCargoTarget, FITTING_SERVICE_LABEL, OPEN_CARGO_ICON, OPEN_CARGO_LABEL, SCOOP_CARGO_LABEL, selectedCargo, spaceServices } from "./containerInteraction.ts";
import { isNpcCorporation } from "../bridge/standingsReads.ts";
import { isViewedWreck, markWreckViewed, viewedWrecksFor } from "./viewedWrecks.ts";
import { locatedItemName } from "./slimItemName.ts";
import { isActiveComponent, spaceComponents, spaceComponentsNow } from "../space/deployables.ts";

export interface Entity {
  kind: string; itemID: number; typeID: number | null; groupID: number | null; categoryID: number | null; name: string | null;
  radius: number; position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number };
  shieldRatio?: number | null; armorRatio?: number | null; hullRatio?: number | null;
  isSelf: boolean; mode?: string | null; maxVelocity?: number | null; isNpc?: boolean; targetEntityID?: number | null;
  /** A wreck's: the ship type it was (its slim nameID's WreckTypeID). */
  wreckTypeID?: number;
  /** Its slim item's corporation (spaceProjection), or null. */
  corporationID?: number | null;
  ownerID?: number | null;
  controllerID?: number | null;
  droneActivity?: string | null;
  planetID?: number | null;
  characterID?: number | null;
  allianceID?: number | null;
  warFactionID?: number | null;
  securityStatus?: number | null;
  hackingSecurityState?: number;
  dunObjectID?: number | null;
  dunRotation?: readonly [number, number, number];
  poseID?: number | null;
  jumpBridge?: JumpBridgeSlim;
  jumpSystemID?: number | null;
  destinationGateID?: number | null;
  gateStatus?: GateVisit["gateStatus"];
  /** The activate space component's isActive (component_activate); absent where the thing has none. */
  componentActive?: boolean;
  /** The ball is free (ball.isFree) and moribund (ball.isMoribund); absent where not. */
  isFree?: boolean;
  isInteractive?: boolean;
  isMoribund?: boolean;
}

/** invConst.nonScoopableTypes (3698585): the jettison Cargo Container (23) and two more. */
const NON_SCOOPABLE_TYPES: ReadonlySet<number> = new Set([23, 2263, 41567]);
/** evetypes.GetIsGroupAnchorableByGroup, every group whose anchorable flag is set (3698585). */
const ANCHORABLE_GROUPS: ReadonlySet<number> = new Set([307, 311, 336, 340, 361, 363, 364, 365, 397, 404, 413, 414, 416,
  417, 418, 426, 430, 438, 439, 440, 441, 443, 444, 445, 448, 449, 471, 473, 480, 707, 709, 710, 835, 836, 837, 838, 839,
  1004, 1005, 1025, 1073, 1106, 1149, 1212, 1282, 4736]);
interface ItemAction {
  key: string;
  title: string;
  icon: string;
  disabled?: boolean;
  disabledReason?: string;
  run: () => Promise<void>;
}

/** An anomaly as the space menu lists it: its scan id, strength attribute (its group) and dungeon name. */
export interface AnomalySite { readonly targetID: string; readonly strength: number; readonly dungeonName: string; readonly position?: readonly [number, number, number] | null }

export interface JumpBridgePanelState {
  readonly bridge: JumpBridgeSlim;
  readonly shipTypeID: number | null;
  readonly near: boolean;
  jump(): Promise<void>;
  readonly allowed: boolean;
}
interface Snapshot {
  entities: Entity[];
  ship: (Entity & {
    maxVelocity: number | null; speedFraction: number | null;
    warp?: ShipWarp | null;
    capacitorRatio?: number | null;
  }) | null;
}
/** Where a radial menu was opened from, for its indicator: a bracket (or space), an overview window's entry, or neither. */
type RadialFrom = "bracket" | Overview | HTMLElement | null;
type MiningOverlayState = Pick<MiningState, "survey" | "surveyProgress" | "surveyAtMs" | "holds">;

/**
 * `onNeocom`: what a Neocom button opens. `rack`: the module rack's data and use. `windowLayer`: where the view's own
 * windows (overview, selected item, the scanner) and its radial menu go, beside the app's windows so that they stack
 * together, the one last clicked on top; the view's own root when there is none. `showInfo`: the info window for a
 * thing in space (the radial menu's Show Info).
 */
export interface SpaceViewOptions {
  /** The flight shell supplies InfoPanelLocation and the other information panels. */
  hasInfoPanels?: boolean;
  /** A full-frame secondary view owns the canvas and input while flight keeps its live feed. */
  covered?(): boolean;
  /** The star map is in front of space (its view takes CmdZoomIn / CmdZoomOut). */
  mapInFront?(): boolean;
  zoomActiveView?(direction: ZoomDirection, activeSystemMap: ZoomTarget | null): boolean;
  openAutoMoonMiner?: (structureID: number) => Promise<void>;
  openMoonMaterialBay?: (structureID: number) => Promise<void>;
  boardFlexStructure?: (structureID: number, typeID: number) => Promise<void>;
  transferMetenoxFuel?: (structureID: number, shipID: number) => Promise<void>;
  mountJumpBridge?: (host: HTMLElement, gate: Entity, state: JumpBridgePanelState) =>
    { update(state: JumpBridgePanelState): void; destroy(): void };
  jumpBridge?: (itemID: number, destinationID: number) => Promise<void>;
  bridgeShipAllowed?: (gateTypeID: number | null, shipTypeID: number | null) => boolean;
  fleetPortal?: (shipID: number, characterID: number) => { order: PortalOrder; title: string } | null;
  jumpThroughFleet?: (order: PortalOrder) => Promise<void>;
  wormholePolarization?: (itemID: number) => Promise<WormholePolarization | null>;
  onNeocom?: (id: string) => void;
  /** A rail bound to the same pilot and window groups used while docked. */
  createNeocom?: () => Neocom;
  stances?: ShipStances;
  chatRailEntries?: () => readonly ChatRailEntry[];
  /** The system the view is in, with its security, as its scene is loaded (the music's switch). */
  onSystem?: (solarSystemID: number, security: number | null) => void;
  rack?: {
    ready?(): boolean;
    changed?(): boolean;
    modules(): HudModule[];
    /** Return true when the fighter tray consumed this key without a ship activation. */
    fighterKey?(family: HudModule["family"], slot: number, active: boolean | null): boolean;
    jams?(): readonly ActiveJamCycle[];
    use(m: HudModule, targetID: number | null, override?: "repeat" | "targetPassively"): Promise<void>;
    targeting(itemID: number): Promise<"lock" | "passive" | null>;
    capacitor?(): { max: number | null; ratio: number | null };
    /** Each rack's heat over its capacity, 0..1 (the app's space snapshot: ship.rackHeat), or null. */
    heat?(): Readonly<Partial<Record<"high" | "mid" | "low", number>>> | null;
    /** Overloading: a module's (ToggleOverload) and a rack's, by its first module (OverloadRack / StopOverloadRack). */
    overload?: { module(itemID: number, on: boolean): Promise<void>; rack(activationID: number, on: boolean): Promise<void> };
    /** The new HUD's module tooltip rows (moduleButtonTooltip.UpdateToolTips), null where it has none to give. */
    tooltip?(m: HudModule): readonly import("./moduleTooltip.ts").ModuleTooltipRow[] | null;
    warning?(m: HudModule): import("./targetSafety.ts").SafetyWarning | null;
    /** tactical.FindMaxRange for the rack, brackets and tactical overlay. */
    range?(m: HudModule): import("./moduleTooltip.ts").ModuleRange;
    /**
     * capacitorFlow: the ship's peak recharge and its fit's whole drain (CapacitorSimulator, GJ a second), and what its
     * running modules drain now (_GetActiveDrain); null where not known.
     */
    capacitorFlow?(): { peak: number; maxDrain: number; drain: number } | null;
    /** The ship's slot order (slotOrder.GetSlotOrder: the 24 flags by place), and a module dropped on a place. */
    slotOrder?(): readonly number[];
    dropInventory?(flag: number, moduleID: number | null, drop: import("../bridge/rackCharges.ts").RackInventoryDrop, shift: boolean): Promise<void>;
    dropSlot?(toFlag: number, fromFlag: number, peel: boolean): Promise<void>;
    /** The ship's slots per rack (present ones), for the new HUD's empty slots. */
    slotCounts?(): RackCounts;
    /** The group-all button (GroupAllButton.Refresh): null without groupable weapons; whether CanGroupAll, and the readiness. */
    groupAll?(): { canGroup: boolean; readiness: number } | null;
    /** GroupAll (link) or UngroupAll: LinkAllWeapons / UnlinkAllModules of the ship. */
    setGroupAll?(link: boolean): Promise<void>;
  };
  /** The session's snapshot includes the acknowledged align and warp targets. */
  flightSnapshot?: () => SpaceSnapshot | null;
  /** Warp.py gets the hull type's static warpSpeedMultiplier, before fitted and pilot modifiers. */
  warpSpeedMultiplier?: (typeID: number) => number | null;
  targeting?: {
    scanResolution(shipID: number): number | null;
    typeRadii(typeID: number): Promise<TargetLockRadii>;
  };
  miningSurvey?: () => MiningOverlayState;
  miningScanFacts?: (typeID: number) => Promise<ReadonlyMap<number, MiningScanTypeFacts>>;
  onMiningGridExit?: () => void;
  indicationWords?: () => Readonly<Record<string, string | null | undefined>>;
  onWarpAttempt?: (attempt: WarpAttempt) => void;
  collapseWarning?: () => { readonly seconds: number } | null;
  windowLayer?: { element: HTMLElement; raise(el: HTMLElement): void };
  /** Non-interactive flight messages stay legible over the side panels. */
  combatLayer?: HTMLElement;
  showInfo?: (itemID: number, typeID: number | null) => void;
  /** The map browser opened on a solar system (MenuService.ShowInMapBrowser). */
  showSystemOnMap?: (solarSystemID: number) => void;
  /** An inventory group's name (evetypes.GetGroupNameByGroup), null while it is not known. */
  groupName?: (groupID: number) => string | null;
  viewPlanet?: (planetID: number) => Promise<void>;
  /** Corporations' tickers (cfg.corptickernames: POST /api/corp-tickers), by corporation id; null where none. */
  corpTickers?: (corpIDs: number[]) => Promise<Record<string, string | null>>;
  /** The reloads the server announced for the pilot's modules (OnChargeBeingLoadedToModule), by module item id. */
  reloads?: () => Readonly<Record<number, { startedAtMs: number }>>;
  /** True while the pilot is coming out of a station: the view's first sight of the ship is the undock camera's. */
  undocking?: () => boolean;
  /** Present only when character selection goes directly into space. */
  entryWarpHistory?: Promise<boolean | null>;
  recordCameraTask?: (event: CameraTaskEvent) => void;
  overviewPilotID?: number;
  /** A character's portrait (photo.GetPortrait at 64, the silhouette where the image server has none). */
  portrait?: (characterID: number) => string;
  /** A character's name (cfg.eveowners), asked for where not yet had; null until it is. */
  pilotName?: (characterID: number) => string | null;
  /** menusvc's "Pilot (<name>)" entry for a ship another pilot flies: its CharacterMenu as a submenu; null for none. */
  pilotMenu?: (characterID: number, affiliation?: { corporationID: number | null; allianceID: number | null }) => ContextEntry | null;
  /** xmppChatSvc.Invite(charID): the Selected Item portrait's chat bubble (CharIcon.OnChatButton). */
  startConversation?: (characterID: number) => void;
  /** stateSvc's selected state changed (an object selected, or none): for the panels that show it (the drone entries). */
  onSelectionChange?: (itemID: number | null, additive: boolean) => void;
  overviewNotice?: (text: string) => void;
  overviewAsk?: (dialog: string, fallback: string) => Promise<boolean>;
  overviewSay?: (dialog: string, fallback: string) => void;
  /** prompt_player_fsd_dialog('CustomNotify', {notify: text}). */
  customNotify?: (text: string) => void;
  /** AddText for a notification already shown in the HUD. */
  logNotify?: (text: string) => void;
  /** cfg.corptickernames / allianceshortnames for a ship label (asked for where not known yet). */
  ownerTickers?: (corporationID: number | null, allianceID: number | null) => { corporation: string | null; alliance: string | null };
  /** A solar system's security status (the star map's), null where not known. */
  systemSecurity?: (solarSystemID: number) => number | null;
  systemOrbits?: (solarSystemID: number) => Promise<readonly OrbitRow[] | null>;
  overviewRelationships?: (entities: readonly Entity[]) => OverviewRelationships | undefined;
  /** The overview's Tag, Corporation, Alliance, Faction and Militia words (see Overview's hooks). */
  overviewAffiliation?: (rows: readonly Entity[], columns: ReadonlySet<string>) => ((e: Entity) => OverviewAffiliation) | null;
  /**
   * A Sov Hub's menu entries (celestialCheckers): Deposit Reagents (OfferOpenSovFuelDepositWindow: an infrastructure hub,
   * the pilot in a ship in space, not warping, within transfer range - 2,500 m surface to surface) and Open Sov Hub
   * Config Window (OfferOpenSovHubConfigWindow: the hub owned by the pilot's corporation and the pilot a station
   * manager). `configurable` says the second's conditions for a hub.
   */
  sovHub?: { deposit(hubID: number): void; configure(hubID: number): void; configurable(hubID: number, corporationID: number | null): boolean };
}

/** navigation.multiTargetCmds: the combat commands a marquee runs on every object in it. */
const MULTI_TARGET_CMDS: readonly string[] = ["CmdLockTargetItem", "CmdToggleTargetItem", "CmdSelectTargetItem", "CmdUnlockTargetItem", "CmdShowItemInfo"];
/** tacticalConst (read through gridcheck): validCategories, bombGroups (the charges kept) and filterGroups. */
const TACTICAL_CATEGORIES = new Set([3, 6, 11, 2, 25, 18, 22, 23, 65, 8, 40, 46, 87]);
const TACTICAL_BOMB_GROUPS = new Set([90, 863, 864, 479, 548, 4088, 1548]);
const TACTICAL_FILTER_GROUPS = new Set([3, 4, 5, 11, 13, 16, 97, 227, 299, 305, 312, 335, 364, 368, 382, 414, 418, 445, 470, 480, 502, 519, 545, 549, 710, 840, 877, 885, 903, 934, 995, 1004, 1005, 1023, 1026, 1027, 1028, 1029, 1030, 1036, 1063, 1071, 1073, 1149, 1165, 1198, 1274, 1297, 1312, 1405, 1407, 1409, 1410, 1882, 1940, 1971, 1973, 1975, 1980, 1983, 4055, 4430, 4579, 4714, 4828]);
/** tacticalConst.is_interactable_entity: a valid category's group (a charge only a bomb's), not a filtered one. */
function isInteractableEntity(groupID: number | null, categoryID: number | null): boolean {
  if (groupID === null || categoryID === null || !TACTICAL_CATEGORIES.has(categoryID)) return false;
  if (categoryID === 8 && !TACTICAL_BOMB_GROUPS.has(groupID)) return false;
  return !TACTICAL_FILTER_GROUPS.has(groupID);
}

export interface SpaceActions {
  gotoDirection(dx: number, dy: number, dz: number): Promise<void>;
  /** flightControls.OnGotoDirection: remote park CmdSteerDirection(x, y, z), the arrow keys' steering. */
  steerDirection?(dx: number, dy: number, dz: number): Promise<void>;
  setSpeedFraction(fraction: number): Promise<void>;
  alignTo(itemID: number): Promise<void>;
  keepAtRange(itemID: number, range?: number): Promise<void>;
  jump(itemID: number): Promise<void>;
  enterWormhole?(itemID: number): Promise<void>;
  activateGate?(itemID: number, typeID: number | null): Promise<void>;
  lock(itemID: number): Promise<void>;
  unlock(itemID: number): Promise<void>;
  unlockTargets(itemIDs: readonly number[]): Promise<void>;
  /** Standalone viewer only. The game applies targeting changes through setTargets. */
  targets?(): Promise<{ targetIDs: number[]; targeterIDs: number[]; acquiringIDs?: number[] }>;
  stop(): Promise<void>;
  approach(itemID: number): Promise<void>;
  orbit(itemID: number, range?: number): Promise<void>;
  warpTo(itemID: number, range?: number): Promise<void>;
  defaultDistance?(kind: DefaultDistanceKind): number;
  setDefaultDistance?(kind: DefaultDistanceKind, metres: number): void;
  askDefaultDistance?(kind: DefaultDistanceKind): Promise<void>;
  fleetWarpEntries?(target: { kind: "item" | "moonMiningPoint"; id: number } | { kind: "scan"; id: string }): readonly ContextEntry[];
  /** movementFunctions.WarpToMiningPointPoint: a moon's mining point, `range` short of it. */
  warpToMoonMiningPoint?(moonID: number, range: number): Promise<void>;
  dock(itemID: number): Promise<void>;
  dockingAccepted?(): void;
  /** scanMgr.ConeScan(angle, range, x, y, z): the directional scanner's call, where the page can make it. */
  coneScan?(angle: number, range: number, x: number, y: number, z: number): Promise<unknown>;
  dscanHologramTypes?(ids: readonly number[]): Promise<Record<string, number>>;
  /** The install's words for a label, filled with its arguments; null where they are not had yet. */
  word?(label: string, args?: Readonly<Record<string, string | number>>): string | null;
  /** cfg.evelocations.Prime: the locations' names asked for (config.GetMultiLocationsEx). */
  primeLocations?(itemIDs: readonly number[]): void;
  /** The install's words asked for. */
  requestWords?(labels: readonly string[]): void;
  /** cfg.evelocations.Get(itemID).name where it is known; null until it is. */
  locationName?(itemID: number): string | null;
  /**
   * dungeonTracking.get_current_dungeon and sensorSuite.GetAnomaly(dungeon.instance_id): the anomaly of the dungeon the
   * pilot is in, its name (GetByMessageID(dungeonNameID)) and archetype, with the dungeon and room; null where the pilot
   * is in none, or the system's anomalies have no such site.
   */
  arrivalDungeonSite?(): Promise<{ readonly name: string; readonly systemName: string | null; readonly archetypeID: number | null; readonly dungeonID: number; readonly roomID: number | null } | null>;
  /** The pilot's active probes as the scanner has them (its operations), or none. */
  probes?(): readonly { readonly probeID: number; readonly pos: readonly [number, number, number]; readonly destination: readonly [number, number, number]; readonly scanRange: number; readonly state?: number; readonly rangeSteps?: readonly number[] | null }[];
  /** The probe scan's results shown in the session's system (the solar system map's UpdateScanResult). */
  scanResults?(): readonly MapScanResult[];
  /** scanSvc.IsSiteSelected's set: the probe results selected. */
  selectedSites?(): ReadonlySet<string>;
  /** scanSvc.SelectSite: a result marker clicked in the solar system map. */
  selectSite?(siteID: string, multiSelect: boolean): void;
  /** A probe result marker's label in the solar system map (GetLabelText, the difficulty line). */
  resultLabel?(siteID: string): string;
  /** A probe result marker's menu in the solar system map (GetScanResultMenuWithIgnore). */
  resultMenu?(siteID: string): readonly { label: string; run: () => void }[];
  probeMenu?(probeID: number): readonly (ContextEntry | null)[];
  /** The solar system map's probe move (RegisterProbeMove): each probe given its destination. */
  moveProbes?(moves: readonly { probeID: number; destination?: [number, number, number]; rangeStep?: number | undefined }[]): Promise<void>;
  /** The active ship's attribute as the client's dogma has it (GetAccurateAttributeValue); null where not had. */
  shipAttribute?(attributeID: number): number | null;
  /** menusvc.OpenCargo on a wreck or a can: flown to within reach, opened, and the inventory window shown on it. */
  openCargo?(itemID: number): Promise<void>;
  /** menusvc.Scoop: flown to within reach, then ship.Scoop(itemID). */
  scoopToCargo?(items: number | readonly number[]): Promise<void>;
  /** menusvc.RealScoopToFleetHangar: ship.ScoopToFleetHangar(objectID), flown to within reach. */
  scoopToFleetHangar?(items: number | readonly number[]): Promise<void>;
  scoopToMaintenance?(itemID: number, activeShipID: number): Promise<void>;
  canRecoverFighter?(itemID: number): boolean;
  scoopFighter?(itemID: number, flag: 5 | 155 | 158): Promise<void>;
  /** GetFleetMemberMenu's members: the fleet's in the ballpark, not the pilot, with their names and the watchlist's. */
  fleetMembersHere?(): readonly { readonly charID: number; readonly name: string; readonly watched: boolean }[];
  /** droneFunctions.Assist / Guard on these drones. */
  droneFleetOrder?(kind: "assist" | "guard", charID: number, droneIDs: readonly number[]): void;
  /** Use Fitting Service: the fitting window (CmdOpenFitting). */
  openFitting?(): void;
  cynoMenu?(shipID: number): readonly ContextEntry[];
  cloneCapable?(shipID: number): boolean;
  /** ShipModuleButton.GetMenu of a fitted module: its ammunition, its own entries (auto reload / repeat, online,
   *  overload, repair), at the pointer. */
  moduleMenu?(moduleID: number, typeID: number, x: number, y: number): void;
  /** eveCommands.CmdLogOff in space: menuFunctions.SafeLogoff, the timer started. */
  safeLogoff?(): void;
  /** Whether a safe logoff runs (celestialChecker.IsLoggingOffSafely). */
  loggingOffSafely?(): boolean;
  /** menuFunctions.SelfDestructShip / AbortSelfDestructShip of the active ship, each confirmed first. */
  selfDestructShip?(shipID: number, capsule: boolean): void;
  abortSelfDestructShip?(shipID: number): void;
  /** menuFunctions.Eject: out of the active ship into a capsule beside it (ConfirmEject first). */
  ejectFromShip?(shipID: number, onSend: () => () => void): void;
  storageMenu?(destinationID: number): Promise<StorageMenu | null>;
  openSharedBay?(offer: StorageOffer): Promise<void>;
  storeVessel?(offer: StorageOffer, onSend: () => () => void): void;
  /** menusvc.EnterPOSPassword (playerOwned.EnterShipPassword): the shield harmonic password asked for and set. */
  enterShipPassword?(): void;
  /** menuFunctions.Board of an unpiloted ship in space. */
  boardShip?(shipID: number, typeID: number | null): void;
  /** menuFunctions.SetName of a ship: the ship naming window (prompt_rename_ship) for one's own active ship. */
  renameShip?(shipID: number): void;
  /** menuFunctions.SetName: the name asked (NamePopup) for one's own thing in space, with what it is called now. */
  setName?(itemID: number, current: string): void;
  /** fleetSvc.GetCurrentFleetBroadcasts' things (the overview's Move entries with broadcasts to top). */
  currentBroadcasts?(): ReadonlySet<number>;
  effectsByShip?(): import("./overviewEffects.ts").OverviewEffects;
  /**
   * fleetSvc.GetCurrentFleetBroadcastOnItem: the broadcast on a thing now (its icon path under ui/texture and the
   * hint, fleetbr.GetBroadcastName), or null.
   */
  currentBroadcastOn?(itemID: number): { icon: string; hint: string } | null;
  /** InSpaceBracket.UpdateFleetTagAndTarget's text: the Target code, " / ", the fleet's target tag; "" for none. */
  fleetTagAndTarget?(itemID: number): string;
  /** The target ring shows the persistent tag alone, even during a numbered broadcast. */
  fleetTargetTag?(itemID: number): string;
  /** The pilot is in a fleet (session.IsPilotFleetMember). */
  inFleet?(): boolean;
  /** session.IsPilotFleetCommander: the pilot's fleet role one of fleetCmdrRoles (leader, wing or squad commander). */
  fleetCommander?(): boolean;
  /** menusvc.TagItem: the park's CmdFleetTagTarget(itemID, tag), None taking the tag off. */
  tagItem?(itemID: number, tag: string | null): void;
  /** fleetSvc.SendBroadcast_HealShield / HealArmor / HealCapacitor on the pilot's own ship. */
  broadcastHealMe?(name: "HealArmor" | "HealShield" | "HealCapacitor", shipID: number): void;
  /** fleetSvc.IsTimeRestricted(name). */
  broadcastRestricted?(name: string): boolean;
  /** The pilot's fleet's ID, or null (Michelle.HaveLootRight's fleet). */
  fleetID?(): number | null;
  /** menuFunctions.AbandonLoot (one) / AbandonAllLoot (all of its group the pilot may loot). */
  abandonLoot?(itemID: number, all: boolean): void;
  /** starmap GetDestinationPath()[0] and GetWaypoints()[0], for the route's colour on its gate or station. */
  routeNext?(): { nextSystemID: number | null; firstWaypoint: number | null };
  routeInSpace?(): readonly number[] | undefined;
  routeMap?(): Promise<import("../app/api.ts").StarMapData>;
  /** npcs.client.entitystandings.get_standing_between_npc_and_player: the pilot's standing (with its skill bonus) with the NPC owner's faction. */
  npcStanding?(ownerID: number | null): number;
  /** fleetSvc's broadcasts on a thing in space (Target, HealTarget to the bubble; WarpTo, AlignTo, JumpTo to the system). */
  broadcastOnItem?(name: "Target" | "HealTarget" | "WarpTo" | "AlignTo" | "JumpTo", itemID: number, typeID: number | null): void;
  /** Inventory opened on one of the ship's own holds (the new HUD's cargo indicator), by the bay's key. */
  openShipHold?(key: string): void;
  /** The menu's Set Destination and Add Waypoint (starmap.SetWaypoint), and Save Location... (the bookmark window). */
  setDestination?(itemID: number): void;
  addWaypoint?(itemID: number): void;
  saveLocation?(itemID: number, typeID: number | null, fallbackName?: string): void;
  /** menusvc._DroneMenu's orders for the drones: PerformPrimaryAction (Engage Target / Mine with Drone / Salvage), Return and Orbit, Return to Drone Bay, Scoop to Drone Bay. */
  droneOrder?(kind: "primary" | "orbit" | "bay" | "scoop" | "abandon", droneIDs: readonly number[]): void;
  /** The ship's holds read (fill and capacity), for the new HUD's cargo indicator. */
  loadShipHolds?(shipID: number): Promise<void>;
  /** ShipCargo().OnDropData: an inventory drag dropped on the HUD's cargo button, moved into the cargo hold. */
  dropOnCargo?(data: DataTransfer, shift: boolean): void;
  /** The legacy button opens a persistent dialog. The preview badge supplies only the hover box. */
  safetySelector?(at: DOMRect | null, button?: HTMLButtonElement): void;
  safetyLockReason?(): import("../space/crimewatch.ts").SafetyLockReason;
  /** crimewatchSvc.GetSafetyLevel: 0 none, 1 partial, 2 full; null where not known. */
  safetyLevel?(): 0 | 1 | 2 | null;
  fighterWeapons?(targetID: number): readonly TargetWeapon[];
  stopFighterWeapon?(fighterID: number, slot: number, targetID: number): void;
  /** GetBookmarkMenuForNavigation: the Locations entry of the system's bookmarks (none where none, or not read yet). */
  locationsMenu?(): (ContextEntry | null)[];
  /** home_station.get_home_station: the pilot's home station, null while not known (asked then). */
  homeStationID?(): number | null;
  /** _GetAgentMissonsMenu: the Agent Missions entry (none where no mission has a bookmark in the system). */
  missionsMenu?(): (ContextEntry | null)[];
  /** sensorSuite.GetSignatures: the system's signatures, each accurate where a probe result has it at full strength. */
  signatures?(): readonly (AnomalySite & { readonly accurate: boolean })[];
  /** BookmarkHandler / SharedBookmarkHandler: the pilot's bookmarks in the system, each at its thing's place or its own. */
  bookmarkSites?(): readonly { readonly bookmarkID: number; readonly memo: string; readonly note: string; readonly shared: boolean; readonly position: readonly [number, number, number] }[];
  /** menusvc.BookmarkMenu of one of those bookmarks. */
  bookmarkMenu?(bookmarkID: number): (ContextEntry | null)[];
  /** MissionHandler: the journal's mission bookmarks in the system, each by its key, its mission's name and place. */
  missionSites?(): readonly { readonly key: string; readonly name: string; readonly position: readonly [number, number, number] }[];
  /** A mission bookmark's menu (BookmarkMenu's moves), by its key. */
  missionMenu?(key: string): (ContextEntry | null)[];
  /** scanSvc.AlignToPosition: aligned to a point. */
  alignToPoint?(position: readonly [number, number, number]): Promise<void>;
  /** movementFunctions.GoToPoint: the ship sent to a point in the system. */
  goToPoint?(position: readonly [number, number, number]): Promise<void>;
  /** menusvc.AlignToBookmark. */
  alignToBookmark?(bookmarkID: number): Promise<void>;
  /** sensorSuite.GetAnomalies for the system the pilot is in (empty where not read yet: the read is started). */
  anomalies?(): readonly AnomalySite[];
  sensorLocations?(): readonly SensorLocation[];
  ignoreSite?(targetID: string, others: boolean): void;
  /** A site warped to by its scan id (menusvc.WarpToScanResult), at the range. */
  warpToSite?(targetID: string, range: number): Promise<void>;
  /** scanSvc.AlignToPosition: the ship aligned to the site's position. */
  alignToSite?(targetID: string): Promise<void>;
  /** The site's position saved as a location (BookmarkLocationPopup). */
  bookmarkSite?(targetID: string, name: string): void;
  /** A link followed from a play window (the overview's History: an overviewPreset link). */
  followLink?(url: string, text: string): void;
  /** The HUD health tooltip's figures for a pool (0 shield, 1 armor, 2 structure). */
  healthFacts?(index: number): { readonly hp: number; readonly max: number; readonly resists: readonly { readonly icon: string | null; readonly percent: number }[] } | null;
  /** HudLayer.IsOverloadAllowed: the character has Thermodynamics at any level (null: not known yet). */
  overloadAllowed?(): boolean | null;
  sayOverloadLocked?(): void;
  /**
   * HoldTracker.GetMyHolds (inventoryConst.GetHoldsInType): every hold the flown ship's type has, by its bay key,
   * with its capacity (the ship's bays read), for the cargo indicator's tooltip; null before it is read.
   */
  shipBays?(shipID: number): readonly { readonly key: string; readonly used: number | null; readonly capacity: number | null }[] | null;
  /** A client command run from a HUD button (ToggleProbeScanner, CmdToggleAutopilot, ...), as the page runs its shortcut. */
  runCommand?(cmd: string): void;
  cannotProbeScan?(): void;
  probePanel?(slot: HTMLElement | null): void;
  /** autoPilotSvc.GetState: whether the autopilot is on, for the new HUD's autopilot button. */
  autopilotOn?(): boolean;
  controllingStructure?(): boolean;
  fighterNavigation?(): PointSelection;
  fighterPanel?(): FighterPanel;
  releaseGunnerSeat?(structureID: number, eject?: boolean): void;
  targetBarInset?(): number;
}


/** The pilot, for the containers' loot rights in glyph (set on each space update). */
let npcStandingOf: ((ownerID: number | null) => number) | null = null;
let routeNext: { nextSystemID: number | null; firstWaypoint: number | null } = { nextSystemID: null, firstWaypoint: null };
let lootWho: { characterID: number | null; corporationID: number | null; fleetID: number | null } = { characterID: null, corporationID: null, fleetID: null };

/** bracketVarious.GROUPS_WITH_LOOTRIGHTS: wreck, cargo container, freight container. */
const GROUPS_WITH_LOOTRIGHTS: ReadonlySet<number> = new Set([186, 12, 649]);

/**
 * GetIconColor of an NPC: without the entity-standings component (no response thresholds on its slim item)
 * ICON_COLOR_NEUTRAL (white); with it, entitystandings._get_icon_color_and_hint_from_entity_standing_response on the
 * pilot's standing with the owner's faction - at or under hostile_response_threshold ICON_COLOR_BAD (1, 0.1, 0.1),
 * no friendly threshold or at or over it ICON_COLOR_GOOD (0, 0.4, 1), else neutral; a non-hostile one attacking the
 * pilot is bad.
 */
function npcHasStandings(e: Entity): boolean {
  const t = e as Entity & { hostileResponseThreshold?: number | null; friendlyResponseThreshold?: number | null };
  return (t.hostileResponseThreshold ?? null) !== null || (t.friendlyResponseThreshold ?? null) !== null;
}
function npcColour(e: Entity): string {
  const t = e as Entity & { hostileResponseThreshold?: number | null; friendlyResponseThreshold?: number | null };
  const hostile = t.hostileResponseThreshold ?? null, friendly = t.friendlyResponseThreshold ?? null;
  if (hostile === null && friendly === null) return "#ffffff";
  const standing = npcStandingOf?.(e.ownerID ?? null) ?? 0;
  const colour = hostile !== null && standing <= hostile ? "rgb(255, 26, 26)" : friendly === null || standing >= friendly ? "rgb(0, 102, 255)" : "#ffffff";
  return colour !== "rgb(255, 26, 26)" && attackingMe.has(e.itemID) ? "rgb(255, 26, 26)" : colour;
}

type LootRights = { ownerID: number | null; corpID: number | null; fleetID: number | null; abandoned: boolean };
const lootRightsField = (e: Entity): LootRights | null => (e as Entity & { lootRights?: LootRights | null }).lootRights ?? null;
/** Michelle.IsAbandoned. */
function abandonedOf(e: Entity): boolean { return lootRightsField(e)?.abandoned === true; }
/** Michelle.HaveLootRight: abandoned, or the pilot, its player corporation or its fleet named. */
function lootRightOf(e: Entity): boolean {
  const rights = lootRightsField(e);
  if (!rights) return false;
  return rights.abandoned || (lootWho.characterID !== null && rights.ownerID === lootWho.characterID)
    || (lootWho.corporationID !== null && !isNpcCorporation(lootWho.corporationID) && (rights.ownerID === lootWho.corporationID || rights.corpID === lootWho.corporationID))
    || (lootWho.fleetID !== null && rights.fleetID === lootWho.fleetID);
}

/** A CSS colour (#rrggbb or rgb(...)) with its channels multiplied. */
function attenuated(colour: string, by: number): string {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  const parts = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : (/rgb\(([^)]+)\)/.exec(colour)?.[1]?.split(",").map((x) => Number(x.trim())) ?? null);
  return parts && parts.length >= 3 ? `rgb(${parts.slice(0, 3).map((v) => Math.round(v * by)).join(", ")})` : colour;
}

/** The ships attacking the pilot (tactical's attackers), for npcColour (set on each space update). */
let attackingMe: ReadonlySet<number> = new Set();

/** A bracket glyph by kind, in the client's spirit: the shape says what it is, the colour whose. */
/** GetIconColor(slimItem, getColorHint=True): the icon's colour and its hint's label (Tooltips/Overview/...), or none. */
export function iconLook(e: Entity): { colour: string; hint: string | null; sort: number } {
  // bracketVarious.GetIconColor: OVERVIEW_NORMAL_COLOR (white) for all but the pilot's own ship (OVERVIEW_OWN_SHIP_COLOR, 0.7),
  // an NPC (its owner's standing's colour, npcColour - ICON_COLOR_BAD (1, 0.1, 0.1) 'Hostile' for the belt rats, read
  // through gridcheck), and a wreck or can: abandoned OVERVIEW_ABANDONED_CONTAINER_COLOR
  // (0.2, 0.5, 1.0), else one the pilot has no loot right to OVERVIEW_FORBIDDEN_CONTAINER_COLOR (1, 1, 0) (read through
  // gridcheck: the page pilot's jetcan yellow in the client's overview)
  const rights = (e as Entity & { lootRights?: { ownerID: number | null; corpID: number | null; fleetID: number | null; abandoned: boolean } | null }).lootRights ?? null;
  const looted = e.groupID !== null && GROUPS_WITH_LOOTRIGHTS.has(e.groupID) && rights
    ? rights.abandoned ? "abandoned"
      : (lootWho.characterID !== null && rights.ownerID === lootWho.characterID)
        || (lootWho.corporationID !== null && !isNpcCorporation(lootWho.corporationID) && (rights.ownerID === lootWho.corporationID || rights.corpID === lootWho.corporationID))
        || (lootWho.fleetID !== null && rights.fleetID === lootWho.fleetID) ? null : "forbidden"
    : null;
  // ... and OVERVIEW_AUTO_PILOT_DESTINATION_COLOR (DESTINATION_YELLOW #FFF0FF45) on the gate to the route's next system and
  // the station or structure that is the first waypoint
  const jumpTo = e.jumpSystemID ?? null;
  const onRoute = (e.groupID === 10 && jumpTo !== null && jumpTo === routeNext.nextSystemID)
    || ((e.groupID === 15 || e.categoryID === 65) && e.itemID === routeNext.firstWaypoint);
  // (and its sort value: -1 on route or forbidden, an NPC's standing class 1 hostile / 3 neutral / 5 friendly, else 0)
  if (onRoute) return { colour: "rgb(240, 255, 69)", hint: "Tooltips/Overview/StargateOnRoute", sort: -1 };
  if (e.isNpc) {
    const colour = npcColour(e);
    if (!npcHasStandings(e)) return { colour, hint: null, sort: 0 };
    return colour === "rgb(255, 26, 26)" ? { colour, hint: "Tooltips/Overview/HostileNPC", sort: 1 }
      : colour === "#ffffff" ? { colour, hint: "Tooltips/Overview/NeutralNPC", sort: 3 } : { colour, hint: null, sort: 5 };
  }
  if (e.isSelf) return { colour: "#b3b3b3", hint: null, sort: 0 };
  if (looted === "abandoned") return { colour: "rgb(51, 128, 255)", hint: "Tooltips/Overview/AbandonedContainer", sort: 0 };
  if (looted === "forbidden") return { colour: "rgb(255, 255, 0)", hint: "Tooltips/Overview/RestrictedContainer", sort: -1 };
  return { colour: "#ffffff", hint: null, sort: 0 };
}

export function glyph(e: Entity): string {
  // a viewed wreck dimmed (InSpaceBracket.SetViewState attenuation 0.55; SpaceObjectIcon's SetBrightness 0.55 gives the
  // same on these colours)
  const c = (e.groupID === 186 || e.groupID === 306) && isViewedWreck(e.itemID) ? attenuated(iconLook(e).colour, 0.55) : iconLook(e).colour;
  const icon = bracketIcon(e);
  if (icon) return `<span class="glyph bi" style="--icon:url('${icon}');--tint:${c}"></span>`;
  switch (e.kind) {
    case "ship": case "drone": case "fighter":
      return `<svg class="glyph" viewBox="0 0 16 16"><path d="M8 3 L13 12 L3 12 Z" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`;
    case "station": case "structure":
      return `<svg class="glyph" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" fill="none" stroke="${c}" stroke-width="1.5"/><rect x="6.5" y="6.5" width="3" height="3" fill="${c}"/></svg>`;
    case "stargate":
      return `<svg class="glyph" viewBox="0 0 16 16"><path d="M8 2 L14 8 L8 14 L2 8 Z" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`;
    case "planet": case "moon": case "sun":
      return `<svg class="glyph" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`;
    case "asteroid":
      return `<svg class="glyph" viewBox="0 0 16 16"><path d="M4 9 L7 4 L12 6 L12 11 L7 12 Z" fill="none" stroke="${c}" stroke-width="1.3"/></svg>`;
    default:
      return `<svg class="glyph" viewBox="0 0 16 16"><rect x="5" y="5" width="6" height="6" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`;
  }
}

export function distanceWords(m: number): string {
  if (m < 10_000) return `${Math.round(m).toLocaleString()} m`;
  if (m < 149_597_870_700 * 0.1) return `${Math.round(m / 1000).toLocaleString()} km`;
  return `${(m / 149_597_870_700).toFixed(1)} AU`;
}

/** inSpaceBracket.get_label_text: the name, then a space and FmtDist of the distance when there is one. */
export function labelText(name: string, distance: number): string {
  return distance ? `${name} ${fmtDistance(distance)}` : name;
}

/** The standalone viewer has no session. /fly uses the pilot's character settings. */
const DEFAULT_DISTANCES: Readonly<Record<DefaultDistanceKind, number>> = { WarpTo: 0, Orbit: 1000, KeepAtRange: 1000 };
export function defaultDistance(kind: DefaultDistanceKind): number {
  try {
    const v = Number(localStorage.getItem(`companion.ui.defaultDistance.${kind}`));
    return localStorage.getItem(`companion.ui.defaultDistance.${kind}`) !== null && Number.isFinite(v) ? v : DEFAULT_DISTANCES[kind];
  } catch {
    return DEFAULT_DISTANCES[kind];
  }
}
function setDefaultDistance(kind: DefaultDistanceKind, value: number): void {
  try { localStorage.setItem(`companion.ui.defaultDistance.${kind}`, String(value)); } catch { /* the default lasts the page */ }
}

/** The asteroid beam's end: a ray from the shooter to the rock's centre (damageLocatorOf). */
const surfaceRay = new THREE.Raycaster();

const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

export class SpaceView {
  readonly root = document.createElement("div");
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  private readonly graphics = watchSpaceCanvas(
    this.renderer.domElement, () => this.discardLighting(), () => this.renderer.getContext().isContextLost(),
  );
  /** Space's bloom (the space scenes' Tr2PPBloomEffect): the sun, engine flames, glow maps, weapons fire, lava. */
  private bloom: Bloom | null = null;
  private readonly observatoryEnvironment = new ObservatoryEnvironment();
  /**
   * Space's dynamic exposure: the space scenes have no post-process of their own, so the client gives them
   * res:/dx9/default/postprocess.black (dynamic exposure at its defaults, tone map method 0).
   */
  private exposure = new DynamicExposure();
  private readonly scene = new THREE.Scene();
  private readonly camera = new SpaceCamera();
  /** The camera as the mirrored canvas shows it: the same place and view, its screen x mirrored (HANDEDNESS). */
  private readonly mirrorCam = new THREE.PerspectiveCamera();
  private get screenCam(): THREE.PerspectiveCamera {
    return screenCamera(this.camera, this.mirrorCam);
  }
  private readonly controls: OrbitControls;
  private readonly flightCamera = new FlightCamera();
  private readonly registeredCamera: RegisteredCamera;
  private restoreCamera = true;
  private readonly distanceZoom = new DistanceZoom();
  private readonly cameraDrag = new FlightCameraDrag();
  private readonly attitude = new PovInstrument();
  private readonly cameraButton: HTMLButtonElement;
  private autoTracking = false;
  private readonly brackets = document.createElement("div");
  private readonly sensors: SensorPreferences;
  private readonly offSensorFilters: () => void;
  /** The sensor overlay's layer (uicore.layer.sensorSuite) and its site brackets by scan id. */
  private readonly sensorLayer = document.createElement("div");
  private readonly sensorEls = new Map<string, HTMLDivElement>();
  private readonly sensorData = new WeakMap<HTMLElement, SensorMark>();
  private readonly departingSites = new DepartingSites();
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  /** The tactical overlay's compass (its geometry by base radius and active range, its labels' places). */
  private tactical: { key: string; group: THREE.Group; ranges: TacticalRanges; labels: HTMLElement; places: { el: HTMLElement; at: THREE.Vector3 }[]; connectors: THREE.Mesh; velocity: THREE.Mesh; action: THREE.LineSegments; navBrackets: HTMLDivElement[]; maps: THREE.Texture[]; anchors: THREE.Mesh } | null = null;
  private readonly sensorSounds = sensorAudio();
  private readonly sensorSweep = new SensorSweep(this.sensorSounds.cue);
  private readonly sensorSky = new SensorSky();
  private readonly routeSky = new RouteSky();
  /** The pointer's place on the page (the sensor overlay's mouse tracking), and the site its sound is on. */
  private pointerAt: { x: number; y: number; target: EventTarget | null } | null = null;
  private readonly bracketEls = new Map<number, HTMLDivElement>();
  private readonly rangeHover = new ModuleRangeHover();
  /** The frame's overview relationships (for the tactical overlay's aggressor flags). */
  private lastRelations: OverviewRelationships | undefined;
  private readonly damageDealers = new DamageDealers();
  private biggestDamageDealers: number[] = [];

  private readonly hasDamageBracket = (id: number) => this.bracketEls.get(id)?.dataset.wanted === "1";

  private updateDamageDealers(now: number, simMs: number, enabled: boolean): void {
    const ranks = this.damageDealers.update(now, simMs, enabled, this.hasDamageBracket);
    if (!ranks) return;
    const top = ranks.map(rank => rank.id);
    for (const { id, size, opacity } of ranks) {
      const hit = this.bracketEls.get(id)?.querySelector<HTMLElement>(".t-hit");
      if (!hit) continue;
      const entering = !hit.dataset.base;
      Object.assign(hit.style, {
        display: "block", opacity: String(opacity), width: `${size}px`, height: `${size}px`,
        left: `${-size / 2}px`, top: `${-size / 2}px`,
      });
      hit.dataset.base = String(opacity);
      if (entering) hit.animate([{ opacity: 0 }, { opacity }], { duration: 200 });
    }
    for (const id of this.biggestDamageDealers) {
      if (top.includes(id)) continue;
      const hit = this.bracketEls.get(id)?.querySelector<HTMLElement>(".t-hit");
      if (hit) {
        hit.style.display = "none";
        delete hit.dataset.base;
      }
    }
    this.biggestDamageDealers = top;
  }
  private readonly moduleLink = new ModuleLink();
  private readonly bracketRanges = new BracketRanges();
  /** stateSvc.GetExclState(mouseOver): the one thing under the pointer, a bracket's or an overview row's. */
  private hoveredID: number | null = null;

  /**
   * InSpaceBracket.UpdateFlagAndBackground: the state flag at the icon's left + 9, top + 8 (9 x 9) and the bracket's
   * background (bracketBackground.png in the background colour at half its alpha, fading 0..1 over 0.75 s where it
   * blinks); drawn again only when they change.
   */
  private updateBracketFlags(el: HTMLDivElement, e: Entity, groupID: number | null, relations: OverviewRelationships | undefined): void {
    const flags = iconAndBackgroundFlags(e, groupID, relations);
    const key = `${flags.icon?.flag ?? 0}:${flags.background?.flag ?? 0}`;
    if (el.dataset.flags === key) return;
    el.dataset.flags = key;
    el.querySelector(".bracket-flag")?.remove();
    el.querySelector(".bracket-bg")?.remove();
    if (flags.icon) {
      const f = document.createElement("span");
      f.className = "bracket-flag";
      f.innerHTML = flagMarkup(flags.icon);
      el.append(f);
    }
    const bg = flags.background;
    if (bg) {
      const c = bg.backgroundColor;
      const d = document.createElement("span");
      d.className = `bracket-bg${bg.backgroundBlink ? " blink" : ""}`;
      d.style.background = `rgba(${Math.round(c[0]! * 255)},${Math.round(c[1]! * 255)},${Math.round(c[2]! * 255)},${(c[3] ?? 1) * 0.5})`;
      el.prepend(d);
    }
  }

  private actionDistance(kind: DefaultDistanceKind): number {
    return this.actions.defaultDistance?.(kind) ?? defaultDistance(kind);
  }

  private warpRange(): number {
    return this.actionDistance("WarpTo");
  }

  private keepDistance(kind: DefaultDistanceKind, metres: number): void {
    if (this.actions.setDefaultDistance) this.actions.setDefaultDistance(kind, metres);
    else setDefaultDistance(kind, metres);
  }

  /** overviewUtil.IsFleetMember: in a fleet, the thing's owner one of its members. */
  private isFleetMemberShip(id: number): boolean {
    if (!this.actions.inFleet?.()) return false;
    const owner = this.snapshot?.entities.find((x) => x.itemID === id)?.ownerID ?? null;
    return owner !== null && (this.actions.fleetMembersHere?.() ?? []).some((m) => m.charID === owner);
  }

  /** menusvc.GetFleetMemberMenu: the members' entries for `run`, as the client lays them out. */
  private fleetMemberMenu(run: (charID: number) => () => void, word: (label: string, fallback: string) => string): (ContextEntry | null)[] {
    const all = [...(this.actions.fleetMembersHere?.() ?? [])].sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0));
    const entries = (list: typeof all): ContextEntry[] => list.map((m) => ({ label: m.name, run: run(m.charID) }));
    const watched = all.filter((m) => m.watched);
    const head: (ContextEntry | null)[] = watched.length ? [{ label: word("UI/Fleet/WatchList", "Watch List"), sub: entries(watched) }, null] : [];
    if (!all.length) return [{ label: word("UI/Fleet/NoValidOptions", "No Valid Options"), disabled: "" }];
    const chunks: (typeof all)[] = [];
    for (let i = 0; i < all.length; i += 20) chunks.push(all.slice(i, i + 20));
    if (chunks.length === 1) return [...head, ...entries(chunks[0]!)];
    return [...head, ...chunks.map((c) => ({ label: `${c[0]!.name[0]} ... ${c[c.length - 1]!.name[0]}`, sub: entries(c) }))];
  }

  /**
   * CelestialChecker.IsScoopable: never a non-scoopable type; a drone or biomass always, a free structure; nothing
   * dead; a thing with a scoop component once active, if it is the pilot's own; for a freighter's pilot a freight
   * container or a free anchorable that is no container. Other ships can recover a fighter outside their roster.
   */
  private isScoopable(e: Entity, comps: ReturnType<typeof spaceComponentsNow>): boolean {
    const typeID = e.typeID ?? null;
    if (typeID !== null && NON_SCOOPABLE_TYPES.has(typeID)) return false;
    if (e.isSelf) return false;
    const group = e.groupID ?? null, category = (e as Entity & { categoryID?: number | null }).categoryID ?? null;
    if (e.isMoribund) return false;
    if (group === 14 || category === 18 || e.kind === "drone") return true;
    if (category === 65 && e.isFree) return true;
    if (typeID !== null && comps.scoop.has(typeID) && isActiveComponent(comps, typeID, e.componentActive)) {
      return e.ownerID != null && e.ownerID === this.snapshot?.ship?.ownerID;
    }
    const anchorable = group !== null && ANCHORABLE_GROUPS.has(group);
    const shipGroup = this.snapshot?.ship?.groupID ?? null;
    if (shipGroup === 513 || shipGroup === 902) {
      if (group === 649) return true;
      return anchorable && !!e.isFree && group !== 448 && group !== 340 && group !== 12;
    }
    if (category === 87) return !!this.actions.canRecoverFighter?.(e.itemID);
    if (anchorable && e.isFree) return true;
    return group === 12 || group === 649;
  }

  /**
   * InSpaceBracket.FleetBroadcast / NearIDFleetBroadcast: the broadcast on the thing as a 16 x 16 BracketSubIcon with
   * its name for a hint, placed by _UpdateFleetBroadcastIcon (on screen, not projected: 2 px left of the bracket and
   * centred on it); gone when the broadcast's 15 s are up or another takes its place.
   */
  private updateBracketBroadcast(el: HTMLDivElement, itemID: number): void {
    // UpdateFleetTagAndTarget: a BracketShadowLabel in bold at the medium size, always shown, right of the bracket by
    // the label margin and its own height above the name (_UpdateFleetTagAndTargetOffset, on screen)
    const tagText = this.actions.fleetTagAndTarget?.(itemID) ?? "";
    if ((el.dataset.fleetTag ?? "") !== tagText) {
      el.dataset.fleetTag = tagText;
      let tag = el.querySelector<HTMLElement>(".bracket-fleet-tag");
      if (!tagText) tag?.remove();
      else {
        if (!tag) { tag = document.createElement("span"); tag.className = "bracket-fleet-tag"; el.append(tag); }
        tag.textContent = tagText;
      }
    }
    const b = this.actions.currentBroadcastOn?.(itemID) ?? null;
    const key = b ? `${b.icon}|${b.hint}` : "";
    if ((el.dataset.bcast ?? "") === key) return;
    el.dataset.bcast = key;
    el.querySelector(".bracket-bcast")?.remove();
    if (!b) return;
    const img = document.createElement("img");
    img.className = "bracket-bcast";
    img.alt = "";
    img.src = `/client-res/ui/texture/${b.icon}`;
    if (b.hint) img.title = b.hint;
    el.append(img);
  }

  /**
   * bracketMgr.GetDisplayNameForBracket then get_label_text: a thing with a corporation that is not an orbital
   * (category 46) by the ship labels (GetDisplayNameWithShipLabels), anything else by its name; the distance after.
   */
  private drawBracketLabel(label: HTMLElement, e: Entity): void {
    const name = this.shipLabelName(e);
    if (name !== null) {
      const dist = this.distanceTo(e);
      const html = name + (dist ? ` ${fmtDistance(dist)}` : "");
      if (label.innerHTML !== html) label.innerHTML = html;
      return;
    }
    label.textContent = labelText(this.nameOf(e), this.distanceTo(e));
  }

  /** GetDisplayNameForBracket's ship-label branch (GetDisplayNameWithShipLabels) as HTML; null where it does not apply. */
  private shipLabelName(e: Entity): string | null {
    const category = (e as Entity & { categoryID?: number | null }).categoryID ?? null;
    const corp = (e as Entity & { corporationID?: number | null }).corporationID ?? null;
    if (!corp || category === 46) return null;
    const alliance = (e as Entity & { allianceID?: number | null }).allianceID ?? null;
    const tickers = this.options.ownerTickers?.(corp, alliance) ?? { corporation: null, alliance: null };
    return shipLabelMarkup({ typeName: (e.typeID ? this.names?.types[String(e.typeID)]?.[0] : null) ?? "", shipName: e.name ?? null,
      displayName: this.nameOf(e), corporationID: corp, allianceID: alliance, corpTicker: tickers.corporation, allianceTicker: tickers.alliance });
  }

  /**
   * InSpaceBracket.CountDown: while locking, the timer's two half rings (76 px at 0.4) sweep away the time left and the
   * label under the reticle reads it to a tenth of a second (FmtAmt showFraction 1); at the end the label says
   * UI/Inflight/Brackets/TargetLocked and blinks with the arrows (BlinkArrowsAndText) until the lock is confirmed.
   */
  private bracketCountdown(id: number, lockTimeMs: number | null, startedAt: number, lockedText: string): void {
    const el = this.bracketEls.get(id);
    if (!el) return;
    const timer = el.querySelector<HTMLElement>(".t-timer"), text = el.querySelector<HTMLElement>(".t-lock-text");
    if (!timer || !text) return;
    if (lockTimeMs === null || lockTimeMs <= 0) { timer.style.removeProperty("--left"); text.textContent = ""; return; }
    const dt = this.lockNow() - startedAt;
    const ratio = Math.max(0, (lockTimeMs - dt) / lockTimeMs);
    timer.style.setProperty("--left", `${(ratio * 360).toFixed(1)}deg`);
    el.classList.toggle("lock-done", dt > lockTimeMs);
    text.textContent = dt > lockTimeMs ? lockedText : ((lockTimeMs - dt) / 1000).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  private targetIconState(id: number) {
    const locked = this.locked.has(id);
    return {
      locked, active: id === this.activeTarget, hostile: this.targeters.has(id), attacking: this.attackers.has(id),
      fleet: this.isFleetMemberShip(id), locking: !locked && (this.lockingIDs.has(id) || this.acquiringTargets.has(id)),
    };
  }

  // PersistentInSpaceBracketTooltip, as a floating bracket's (navigation.PrepareTooltipLoad)
  private overlapTip: HTMLDivElement | null = null;
  private overlapIDs = new Set<number>();
  private overlapUpdates: BracketUpdates<Entity> | null = null;
  private overlapOpenTimer: ReturnType<typeof setTimeout> | null = null;
  private overlapCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private overlapDown: ((ev: MouseEvent) => void) | null = null;

  /** InSpaceBracket.LoadTooltipPanel after the Bracket List Delay (tooltipDelayBracket, 50 ms by default); an overlapped bracket keeps it. */
  private overlapEntered(id: number): void {
    if (this.overlapCloseTimer) { clearTimeout(this.overlapCloseTimer); this.overlapCloseTimer = null; }
    if (this.overlapTip && this.overlapIDs.has(id)) return;
    if (this.overlapOpenTimer) clearTimeout(this.overlapOpenTimer);
    this.overlapOpenTimer = setTimeout(() => { this.overlapOpenTimer = null; this.openOverlapTooltip(id); }, bracketListDelay());
  }
  private overlapLeft(): void {
    if (this.overlapOpenTimer) { clearTimeout(this.overlapOpenTimer); this.overlapOpenTimer = null; }
    if (!this.overlapTip) return;
    if (this.overlapCloseTimer) clearTimeout(this.overlapCloseTimer);
    this.overlapCloseTimer = setTimeout(() => this.closeOverlapTooltip(), 250);
  }
  private closeOverlapTooltip(): void {
    if (this.overlapOpenTimer) { clearTimeout(this.overlapOpenTimer); this.overlapOpenTimer = null; }
    this.overlapUpdates = null;
    if (this.overlapCloseTimer) { clearTimeout(this.overlapCloseTimer); this.overlapCloseTimer = null; }
    for (const id of this.overlapIDs) this.bracketEls.get(id)?.classList.remove("overlap-lit");
    for (const site of this.sensorEls.values()) site.classList.remove("overlap-lit");
    this.overlapIDs.clear();
    this.overlapTip?.remove();
    this.overlapTip = null;
    if (this.overlapDown) { document.removeEventListener("mousedown", this.overlapDown, true); this.overlapDown = null; }
  }

  /**
   * navigation.PrepareTooltipLoad and PersistentInSpaceBracketTooltip as a floating bracket has it (compact:
   * bracketmenu_floating True): bracketVarious.GetOverlaps - the bracket itself, then each other shown bracket whose
   * box meets its box, no asteroid (category 25) nor harvestable cloud (711), 15 at most, by name; one alone, none.
   * The tooltip's panel (opacity 0.8) holds a column of their 16 px icons, rows 26 high (MINENTRYHEIGHT), with the
   * selection circle on the selected; the side panel beside it their names with the distance (FmtDist) and, under
   * it, the tag and target code in bold. A row's hover lights it (0.2) and sets the thing's mouseOver; its click,
   * right-click and held button are the bracket's (the rows carry the bracket's data-id in the brackets' layer); the
   * brackets it lists are drawn brighter (opacity 2.0). A press anywhere else closes it (OnGlobalMouseDown).
   */
  private openOverlapTooltip(id: number | null, siteAnchor: HTMLElement | null = null): void {
    this.closeOverlapTooltip();
    const el = id !== null ? this.bracketEls.get(id) ?? null : siteAnchor;
    if (!el?.isConnected || el.style.display === "none" || (siteAnchor && !this.currentSite(siteAnchor))) return;
    const box = el.getBoundingClientRect();
    const entities = new Map((this.snapshot?.entities ?? []).map((e) => [e.itemID, e]));
    const self = id !== null ? entities.get(id) : undefined;
    if (id !== null && !self) return;
    const list: { id: number; el: HTMLElement; name: string }[] = id !== null && self ? [{ id, el, name: this.nameOf(self) }] : [];
    // sensorSuite.GetOverlappingSites: the overlay's sites under the cursor (within BRACKET_OVERLAP_DISTANCE 8 px of it)
    const at = this.pointerAt;
    const sites = at ? [...this.sensorEls.values()].filter((s) => {
      if (s.style.display === "none" || s.style.pointerEvents === "none") return false;
      const r = s.getBoundingClientRect();
      return Math.abs(r.left + r.width / 2 - at.x) <= 8 && Math.abs(r.top + r.height / 2 - at.y) <= 8;
    }) : [];
    for (const [other, oel] of this.bracketEls) {
      if (other === id || oel.style.display === "none") continue;
      const e = entities.get(other);
      if (!e || (e as Entity & { categoryID?: number | null }).categoryID === 25 || e.groupID === 711) continue;
      const name = this.nameOf(e);
      if (!name) continue;
      const b = oel.getBoundingClientRect();
      if (b.right <= box.left || b.left >= box.right || b.bottom <= box.top || b.top >= box.bottom) continue;
      list.push({ id: other, el: oel, name });
      if (list.length === 15) break;
    }
    // a floating bracket alone (with no site) has none
    if (list.length + sites.length <= 1) return;
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const host = this.brackets.getBoundingClientRect();
    // LoadTooltip: compact by Compact Bracket List When Not Snapped (a floating bracket, inside the layer) or When
    // Snapped (at its edge, IsFloating false); not compact a 3-column grid - the icon, the name (BracketShadowLabel,
    // 150 wide, padding 2 2 6 2) with the tag under it, the distance (EveLabelSmall, right, 4 in) - and no side panel
    const floating = box.left > host.left && box.top > host.top && box.right < host.right && box.bottom < host.bottom;
    const compact = bracketListCompact(floating);
    const tip = document.createElement("div");
    tip.className = compact ? "bracket-overlap" : "bracket-overlap wide";
    const icons = document.createElement("div");
    icons.className = "bo-icons";
    const side = document.createElement("div");
    side.className = "bo-side";
    const updates = new BracketUpdates<Entity>();
    for (const one of list) {
      const { icon, label, distance: distEl, parts, update } = bracketRow(compact);
      const symbol = document.createElement("div");
      symbol.className = "bo-symbol";
      const targets = document.createElement("span");
      symbol.append(targets);
      icon.append(symbol);
      let glyph: Element | null = null;
      let previous = "";
      updates.objects.set(one.id, entity => {
        const source = one.el.querySelector(".glyph");
        if (source !== glyph) {
          glyph = source;
          symbol.querySelector(".glyph")?.remove();
          if (source) symbol.prepend(source.cloneNode(true));
        }
        const state = targetMarkup(this.targetIconState(one.id));
        if (previous !== state) {
          previous = state;
          targets.innerHTML = state;
        }
        this.updateBracketFlags(symbol, entity, this.overview.groupOf(entity), this.lastRelations);
        for (const part of parts) part.classList.toggle("bo-hilite", this.hoveredID === one.id);
        update({
          name: this.nameOf(entity), metres: this.distanceTo(entity), selected: one.id === this.selected,
          tag: this.actions.fleetTagAndTarget?.(one.id), broadcast: this.actions.currentBroadcastOn?.(one.id),
        });
      });
      for (const part of parts) {
        part.dataset.id = String(one.id);
        part.addEventListener("mouseenter", () => { for (const p of parts) p.classList.add("bo-hilite"); void playUiEvent("ui_button_soft2_play"); this.setHovered(one.id); });
        part.addEventListener("mouseleave", () => { for (const p of parts) p.classList.remove("bo-hilite"); if (this.hoveredID === one.id) this.setHovered(null); });
        part.addEventListener("click", (ev) => {
          ev.stopPropagation();
          void playUiEvent("msg_ListEntryClick_play");
          this.select(one.id);
        });
        part.addEventListener("dblclick", (ev) => { ev.stopPropagation(); this.activateSpaceTarget(one.id); });
      }
      if (compact) { icons.append(icon); side.append(label); } else icons.append(icon, label, distEl);
      this.overlapIDs.add(one.id);
      one.el.classList.add("overlap-lit");
    }
    // SensorOverlaySiteTooltipRow: the site's inner icon (16 px) on its bracket's outer colour at 0.25, its label text
    // (GetBracketLabelText) with its distance (FmtDist, compact); its menu, click and press are the bracket's
    for (const s of sites) {
      s.classList.add("overlap-lit");
      const { icon, label, distance: distEl, parts, update } = bracketRow(compact);
      const colour = getComputedStyle(s.querySelector(".ss-outer")!).backgroundColor;
      const img = document.createElement("img");
      img.alt = "";
      icon.append(img);
      updates.sites.push(() => {
        const site = this.currentSite(s);
        const ship = this.snapshot?.ship;
        if (!site?.position || !ship) return false;
        const [x, y, z] = site.position;
        const metres = Math.hypot(x - ship.position.x, y - ship.position.y, z - ship.position.z);
        const source = (s.querySelector(".ss-inner") as HTMLImageElement).src;
        if (img.src !== source) img.src = source;
        update({ name: site.code ?? site.targetID, metres });
        return true;
      });
      for (const part of parts) {
        part.classList.add("bo-site");
        part.style.setProperty("--site", colour);
        part.addEventListener("mouseenter", () => { for (const p of parts) p.classList.add("bo-hilite"); void playUiEvent("ui_button_soft2_play"); });
        part.addEventListener("mouseleave", () => { for (const p of parts) p.classList.remove("bo-hilite"); });
        part.dataset.site = s.dataset.site!;
        this.bindSiteInput(part, s);
      }
      if (compact) { icons.append(icon); side.append(label); } else icons.append(icon, label, distEl);
    }
    if (!updates.refresh(performance.now(), this.snapshot?.entities ?? [])) { this.closeOverlapTooltip(); return; }
    this.overlapUpdates = updates;
    if (compact) tip.append(icons, side); else tip.append(icons);
    tip.addEventListener("mouseenter", () => { if (this.overlapCloseTimer) { clearTimeout(this.overlapCloseTimer); this.overlapCloseTimer = null; } });
    tip.addEventListener("mouseleave", () => this.overlapLeft());
    // GetTooltipPointer, a compact one in the open: POINT_BOTTOM_2 - the panel over the bracket, centred on it, its
    // pointer down (POINT_TOP_2 under it where the bracket is at the top edge); the side panel to the panel's right, or its
    // left where it would leave the layer (UpdateSideContainer)
    const pointer = document.createElement("img");
    pointer.className = "bo-pointer";
    pointer.alt = "";
    icons.append(pointer);
    this.brackets.append(tip);
    // a name cut at 150 fades out over its last 20 px (TOOLTIPLABELCUTOFFFADELENGTH)
    if (!compact) for (const l of icons.querySelectorAll<HTMLElement>(".bo-label")) l.classList.toggle("cut", l.scrollWidth > l.clientWidth);
    const iw = icons.offsetWidth, ih = icons.offsetHeight, sw = compact ? side.offsetWidth : 0;
    const cx = box.left - host.left + box.width / 2;
    let top = box.top - host.top - 9 - ih;
    const below = top < 0;
    if (below) top = box.bottom - host.top + 9;
    pointer.src = `/client-res/ui/texture/classes/framewithpointer/${below ? "pointer_up_02" : "pointer_down_02"}.png`;
    pointer.classList.toggle("up", below);
    const left = cx - iw / 2;
    const sideLeft = compact && bracketLabelsLeft(
      { left: host.left + left, right: host.left + left + iw, top: host.top + top, bottom: host.top + top + ih },
      sw, host, [...this.layer.querySelectorAll(".pw, .win")].map(panel => panel.getBoundingClientRect()),
    );
    tip.classList.toggle("side-left", sideLeft);
    // Keep the icon column at the pick even when the distance gains a digit.
    if (compact) side.style.minWidth = `${sw}px`;
    tip.style.left = `${Math.round(!compact ? cx : sideLeft ? left + iw : left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    this.overlapTip = tip;
    this.overlapDown = (ev: MouseEvent) => {
      const t = ev.target;
      if (t instanceof Element && (tip.contains(t) || t.closest(".eve-context-menu"))) return;
      this.closeOverlapTooltip();
    };
    document.addEventListener("mousedown", this.overlapDown, true);
  }

  targetRelationships(): OverviewRelationships | undefined {
    return this.options.overviewRelationships?.(this.snapshot?.entities ?? []) ?? this.lastRelations;
  }
  safetyCheckFailed(): void {
    this.shipHud.blinkSafety();
  }
  /** The safety selector (over the HUD badge) has the pointer, or has lost it. */
  safetySelectorHover(over: boolean): void {
    if (!(this.shipHud instanceof NewShipHud)) return;
    if (over) this.shipHud.safetyHeld(); else this.shipHud.safetyLeft();
  }

  /** stateSvc.SetState(itemID, mouseOver): the bracket shows its label (ShowLabel's mouseOver) and the overview row lights. */
  /** An object's mouseOver state from outside the view (a window's entry: MiningScanEntry.OnMouseEnter / OnMouseExit). */
  hoverObject(id: number | null): void { this.setHovered(id); }

  private setHovered(id: number | null): void {
    if (this.hoveredID === id) return;
    if (this.hoveredID !== null) this.bracketEls.get(this.hoveredID)?.classList.remove("hovered");
    this.hoveredID = id;
    if (id !== null) this.bracketEls.get(id)?.classList.add("hovered");
    this.overlapTip?.querySelectorAll<HTMLElement>("[data-id]").forEach(part => {
      part.classList.toggle("bo-hilite", Number(part.dataset.id) === id);
    });
    this.overview.setHovered(id);
    for (const o of this.extraOverviews) o.setHovered(id);
    // stateSvc's mouseOver flag goes to every listener (OnStateChange): the drone window's entries among them
    dispatchEvent(new CustomEvent("companion:space-hover", { detail: { itemID: id } }));
  }
  private makeOverview: ((instanceID: number) => Overview) | null = null;
  /** Another overview window: made, put in the layer, its rows held and right-clicked as the first's. */
  private addOverviewWindow(make: (instanceID: number) => Overview, id?: number): Overview {
    const next = id ?? Math.max(0, ...this.extraOverviews.map((o) => o.instanceID), ...this.overview.storedWindowIDs()) + 1;
    const o = make(next);
    o.window.root.classList.add("space-only-window");
    this.layer.appendChild(o.window.root);
    this.raiseOnClick(o.window.root);
    const off = this.holdOverviewRow?.(o.window.body);
    if (off) this.unhold.push(off);
    o.setSelected(this.selected);
    this.extraOverviews.push(o);
    return o;
  }
  private removeOverviewWindow(o: Overview): void {
    o.window.root.remove();
    const i = this.extraOverviews.indexOf(o);
    if (i >= 0) this.extraOverviews.splice(i, 1);
  }
  private readonly polarization = new Map<number, { timer: WormholePolarization | null }>();
  private readonly jumpBridgePanels = new Map<number, {
    host: HTMLDivElement; signature: string; update(state: JumpBridgePanelState): void; destroy(): void;
  }>();
  private readonly marks = new Map<number, THREE.Object3D>();
  private readonly markModels = new WeakMap<THREE.Object3D, {
    standIn?: THREE.Mesh<THREE.SphereGeometry, THREE.Material>;
    request?: { typeID: number; skinMaterialSetID: number | null };
  }>();
  private readonly wormholeAudio = new Map<number, WormholeAudio>();
  private readonly collapsingWormholes: { mark: THREE.Object3D; audio: WormholeAudio; until: number }[] = [];
  // Empty slots hidden, as the client's default (showEmptySlots off) has them, until the module rack knows the fit.
  // hud/client/rollout.py IsNewHudWanted: the 24.02 new HUD where its preview setting is on, else the classic ship UI.
  private neocom: Neocom | null = null;
  /** The Neocom's character sheet button portrait (ButtonCharacterIcon). */
  setHyperNetAvailable(available: boolean): void { this.neocom?.setHyperNetAvailable(available); }
  setProjectDiscoveryAvailable(available: boolean): void { this.neocom?.setProjectDiscoveryAvailable(available); }
  setBountyOfficeAvailable(available: boolean): void { this.neocom?.setBountyOfficeAvailable(available); }

  setNeocomPortrait(url: string | null, fallback: string | null = null): void { this.neocom?.setPortrait(url, fallback); }
  /** The Neocom's skills button gauges (ButtonSkills). */
  setNeocomSkills(state: NeocomSkillState, planRatio: number | null = null): void { this.neocom?.setSkills(state, planRatio); }
  setNeocomSkillsPaused(paused: boolean): void { this.neocom?.setSkillsPaused(paused); }
  /** The Neocom buttons' window indicators (ButtonIndicator). */
  setNeocomStates(states: ReadonlyMap<string, "open" | "active">): void { this.neocom?.setWindowStates(states); }
  /** neocomSvc.Blink: a Neocom button blinks (its window wants looking at), with an optional hint. */
  neocomBlink(id: string, hint = ""): void { this.neocom?.blink(id, hint); }
  /** A Neocom button's unseen items (its important state for as long as they are there), with their hint. */
  neocomUnseen(id: string, hint: string | null, count?: number): void { this.neocom?.setUnseen(id, hint, count); }
  /** The Skills tooltip's training rows (Neocom.skillTip). */
  neocomSkillTip(read: Neocom["skillTip"]): void { if (this.neocom) this.neocom.skillTip = read; }
  neocomWalletTip(read: Neocom["walletTip"]): void { if (this.neocom) this.neocom.walletTip = read; }
  neocomWalletBalanceUpdate(change: Parameters<Neocom["walletBalanceUpdate"]>[0]): void { this.neocom?.walletBalanceUpdate(change); }
  neocomSkillCompleted(): void { this.neocom?.playSkillCompletion(); }
  neocomPlanCompleted(): void { this.neocom?.playPlanCompletion(); }
  private readonly shipHud: ShipHud | NewShipHud = hudSettingNow("shipHudNew_preview")
    ? new NewShipHud()
    : new ShipHud({ effectSimNow: () => this.live.effectSimNow() });
  private readonly stanceButtons?: StanceButtons;
  private readonly targetBar = new TargetBar();
  private restoreCombatWindows: (() => void) | null = null;

  get observing(): boolean { return this.restoreCombatWindows !== null; }

  setCombatView(enabled: boolean): void {
    if (enabled === this.observing) return;
    this.legacyHud?.closePopups();
    this.radial.close();
    this.contextMenu.close();
    if (enabled) {
      const panels = Array.from(this.layer.querySelectorAll<HTMLElement>(".win, .pw"))
        .filter(panel => panel.getClientRects().length > 0);
      const info = this.layer.parentElement?.querySelector<HTMLElement>(".ip-container");
      if (info) panels.push(info);
      panels.push(this.sensorLayer);
      this.restoreCombatWindows = hideCombatViewWindows(panels);
    } else {
      this.restoreCombatWindows?.();
      this.restoreCombatWindows = null;
    }
    this.root.classList.toggle("observing", enabled);
    this.targetBar.setObserving(enabled);
  }
  /** Lock requests awaiting a response, keyed by target ID and local start time. */
  private readonly lockingIDs = new Map<number, number>();
  /** The client's state.activeTarget. Selecting a locked object makes it active. */
  private activeTarget: number | null = null;
  /** Pending locks acknowledged by the targeting flow, with the original start time where known. */
  private acquiringTargets = new Map<number, number>();
  private readonly targetLockRadii = new Map<number, TargetLockRadii | null>();
  private lockWallTime = performance.now();
  private lockSimTime = this.lockWallTime;
  private readonly moduleTargetOrders = new ModuleTargetOrders((id, waiting) => {
    this.legacyHud?.setWaitingForTarget(id, waiting);
    this.updateTargetingCursor();
  });
  private targetOrderShip: number | null = null;
  private targetOrderSystem: number | null = null;
  private readonly targetingCursor = document.createElement("div");
  private readonly modeEl: HTMLDivElement;
  private readonly selectedEl: HTMLElement;
  private readonly selectedWin: PlayWindow;
  private readonly selectedSize: ResizeObserver;
  private locked = new Set<number>();
  private targeters = new Set<number>();
  /** tactical.OnSpecialFX's attackers: each thing an offensive effect on the pilot's ship is under way from, by its
   *  effects' signatures (module, guid, start time, duration) - threatAttackingMe while any is. */
  private readonly attackers = new Map<number, Set<string>>();
  private attackersShipID: number | null = null;
  private readonly feedEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private selected: number | null = null;
  private readonly overview: Overview;
  /** The other overview windows (Move Tab To > New Window), each with its own tabs, fed as the first. */
  private readonly extraOverviews: Overview[] = [];
  private holdOverviewRow: ((el: HTMLElement) => () => void) | null = null;
  private starfieldObj!: THREE.Points;
  private readonly sunLight = new THREE.DirectionalLight(0xfff6e8, 3);
  private readonly spaceShadows = new SpaceShadowAtlas(this.renderer);
  /** From the grid toward the system's star. */
  private readonly sunDir = new THREE.Vector3(-1, 0.4, 0.6).normalize();
  private snapshot: Snapshot | null = null;
  private frameCount = 0;
  private stopped = false;
  private readonly warpTunnel = new WarpTunnel();
  private namedWarp: { shipID: number; warp: ShipWarp } | null = null;
  private warpHullLighting: WarpHullLighting | null = null;
  private readonly warpPlanets = new WarpPlanetCrossings();
  private warpHiddenBody: THREE.Object3D | null = null;
  private readonly wormholeTransit = new WormholeTransit(this.scene);
  /** Weapons fire, from the park's special effects. */
  private readonly turretFx = new TurretFx();
  private readonly mountedBeams = new MountedBeams(guid => mountedGraphic(guid, this.camera, this.graphics.lost ? null : this.renderer));
  /** Missiles in flight (missileFx.ts): their warheads flown to the target's damage locators. */
  readonly missileFx = new MissileFx();
  private readonly missileReports = new MissileReports(route => gfx().missilesEnabled && this.missileFx.inFlight(route));
  /** The ShipEffects playing (shipFx.ts): a web's vortex on its target and the like. */
  readonly shipFx = new ShipFx();
  readonly tetherFx = new TetherFx(tetherGraphic);
  private readonly miningSurvey = new MiningSurveyWave();
  private readonly miningHoldBracket = document.createElement("button");
  /** The hold's used volume at the last update, for CircularInventoryGauge.animate_full on an arrival into a full hold. */
  private miningHoldUsed: number | null = null;
  private readonly miningVolumes = new Map<number, number | null>();
  private lastMiningShip: number | null = null;
  private readonly warpArrival = new WarpArrival();
  private readonly locationBanner = new LocationBanner();
  private readonly asteroidModels = new AsteroidModels();
  private miningSurveyUsesSimClock = false;
  private readonly collectionExplosions = new DrifterCollectionExplosions(this.scene);
  /** Camera noise from nearby explosions and the pilot's warp. */
  private readonly shake = new CameraShake();
  /** The Drone Models setting the drones' models were last shown by. */
  private droneModels = true;
  /**
   * A shot landing on a ball with an impact overlay: at the damage locator facing the shooter best (the turret's
   * choice, EveTurretSet.cpp:3252-3330, roughly), its way the shooter's place less the locator's, the turret's size and
   * life (turretFx.ts).
   */
  private readonly onShot = (shooter: number, target: number, size: number, lifeTime: number): void => {
    const impact = this.marks.get(target)?.userData.impact as ImpactOverlay | undefined;
    const from = this.placeOf(shooter, this.lastOrigin);
    if (!impact || !from) return;
    const locator = impact.locatorFacing(from);
    const at = impact.locatorPosition(locator);
    impact.createImpact(locator, size, at ? from.clone().sub(at) : undefined, lifeTime);
  };
  /**
   * The defensive modules' impact animations under way (effects.ImpactEffect: Start and each Repeat set the animation
   * on for the cycle's length, Stop sets it off): by the module, its ship, its name, the cycle and when it next repeats.
   */
  private readonly impactAnimations = new Map<string, { ship: number; name: string; cycle: number; next: number; until: number }>();
  /** How many space objects the LOD quality's visibility threshold left undrawn this frame (for checks). */
  lodCulled = 0;
  /**
   * A named object under a model, looked up once and kept (again every 30 frames, and at once when the turrets are
   * refitted): getObjectByName walks the whole tree, and a station's has thousands of nodes - every frame, for every
   * ball, it cost 0.8 ms of the frame at Jita IV-4.
   */
  private readonly namedCache = new WeakMap<THREE.Object3D, { at: number; found: Map<string, THREE.Object3D | undefined> }>();
  private named(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
    let c = this.namedCache.get(root);
    if (!c || this.frameCount - c.at >= 30) { c = { at: this.frameCount, found: new Map() }; this.namedCache.set(root, c); }
    if (!c.found.has(name)) c.found.set(name, root.getObjectByName(name));
    const o = c.found.get(name);
    // (one taken out of the tree since: looked for again)
    if (o && !o.parent) { c.found.delete(name); return this.named(root, name); }
    return o;
  }
  /** How many space objects were out of the view's frustum this frame (for checks). */
  frustumCulled = 0;
  /** Each model's bounding sphere with its children, in its mark's frame (looked for again every 120 frames: children load late). */
  private readonly modelBounds = new WeakMap<THREE.Object3D, { centre: THREE.Vector3; radius: number; at: number }>();
  /** A model's bounding sphere with children, in the world now (at least its ball's radius about the ball). */
  private boundsOf(model: THREE.Object3D, mark: THREE.Object3D, ballRadius: number): THREE.Sphere {
    let b = this.modelBounds.get(model);
    if (!b || this.frameCount - b.at >= 120) {
      const was = model.visible;
      model.visible = true;
      mark.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      model.visible = was;
      const sphere = box.isEmpty() ? new THREE.Sphere(mark.position.clone(), 0) : box.getBoundingSphere(new THREE.Sphere());
      b = { centre: mark.worldToLocal(sphere.center.clone()), radius: sphere.radius / Math.max(1e-6, Math.abs(mark.getWorldScale(new THREE.Vector3()).x)), at: this.frameCount };
      this.modelBounds.set(model, b);
    }
    const centre = mark.localToWorld(b.centre.clone());
    const r = Math.max(b.radius * Math.abs(mark.getWorldScale(new THREE.Vector3()).x), ballRadius);
    return new THREE.Sphere(b.radius >= ballRadius ? centre : mark.getWorldPosition(new THREE.Vector3()), r);
  }
  /** How many drawn objects' boosters the low detail threshold left undrawn this frame (for checks). */
  lodBoostersHidden = 0;
  /** How many drawn objects' boosters were given their far effect this frame (for checks). */
  lodBoostersFar = 0;
  /** How many child meshes their minScreenSize left undrawn this frame (for checks). */
  lodChildMeshesHidden = 0;
  /**
   * EveChildMesh::UpdateVisibility for an object's size-gated child meshes (hullChildren): each drawn only where its
   * parent's LOD is at least its lowestLodVisible and its sphere's size across (GetPixelSizeAccross: radius / depth x
   * P[0][0] x width; the eye inside it: no limit) / the LOD factor is at least its minScreenSize. The list looked for
   * again every `refresh` frames (children load late; effects come and go). Returns how many it hid.
   */
  private gateChildMeshes(root: THREE.Object3D, parentLod: number, eye: THREE.Vector3, ahead: THREE.Vector3, across: number, lodFactor: number, refresh: number): number {
    let entry = this.sizeGated.get(root);
    if (!entry || this.frameCount - entry.at >= refresh) {
      const list: THREE.Object3D[] = [];
      root.traverse((o) => { if (o.name === "size-gated") list.push(o); });
      entry = { list, at: this.frameCount };
      this.sizeGated.set(root, entry);
    }
    let hidden = 0;
    const centre = new THREE.Vector3(), scale = new THREE.Vector3();
    for (const o of entry.list) {
      const sp = o.userData.sphere as number[];
      o.localToWorld(centre.set(sp[0]!, sp[1]!, sp[2]!));
      // (a mirrored parent gives a negative scale: its size the same)
      const r = sp[3]! * Math.abs(o.getWorldScale(scale).x);
      const rel = centre.sub(eye);
      const size = rel.lengthSq() < r * r ? Infinity : (r / Math.max(1e-5, rel.dot(ahead))) * across;
      const on = parentLod >= ((o.userData.lowestLod as number | undefined) ?? 0) && size / lodFactor >= (o.userData.minScreenSize as number);
      if (!on) hidden++;
      if (o.visible !== on) o.visible = on;
    }
    return hidden;
  }
  /** Each model's child meshes with a minScreenSize (found once its children are built). */
  private readonly sizeGated = new WeakMap<THREE.Object3D, { list: THREE.Object3D[]; at: number }>();
  /** The effects whose sounds are under way, by emitter (OnSpecialFX's guid, ship and module). */
  private readonly fxEmitters = new Set<string>();
  private readonly cloakAudio = new WeakMap<THREE.Object3D, { abort: AbortController; playing?: WorldLoop }>();

  private stopCloakAudio(mark: THREE.Object3D): void {
    const entry = this.cloakAudio.get(mark);
    if (!entry) return;
    this.cloakAudio.delete(mark);
    entry.abort.abort();
    entry.playing?.stop();
  }

  private moveCloakAudio(mark: THREE.Object3D, sound: CloakSound | null, radius: number): void {
    if (!sound) {
      this.cloakAudio.get(mark)?.playing?.move(mark.position);
      return;
    }
    this.stopCloakAudio(mark);
    const entry: { abort: AbortController; playing?: WorldLoop } = { abort: new AbortController() };
    this.cloakAudio.set(mark, entry);
    const { signal } = entry.abort;
    // The opening, ambience and reveal share a ship-scaled emitter. Only
    // the ambience loops, according to the individual local sound records.
    void effectAudioScale("effects.Cloak", radius).then(async scale => {
      if (signal.aborted) return;
      const playing = await playMovingWorldEvent(sound, mark.position, signal, scale);
      if (signal.aborted) playing.stop();
      else entry.playing = playing;
    });
  }

  private readonly hearFx = (name: string, args: readonly unknown[]) => {
    if (name === "OnSlimItemChange") {
      const id = Number(args[0]);
      const mark = this.wormholeAudio.has(id) ? this.marks.get(id) : undefined;
      if (mark?.children.length) updateWormholePose(mark, this.live.park.slimItems.get(id), mark.userData.ordinaryWormhole === true);
    }
    this.turretFx.hear(name, args);
    this.shipFx.hear(name, args);
    if (name === "TerminalPlayDestructionEffect") {
      const mark = this.marks.get(Number(args[0]));
      // An unspecified terminal effect defaults to EXPLOSION. Release also calls Explode for EXPLOSION_OVERRIDE.
      const effect = Number(args[1] ?? 3);
      if (effect === 2) this.targetBar.markMiningDepleted(Number(args[0]));
      // (an explosion: the target lost 'Exploding' - anim_death in the target bar)
      if (effect === 3 || effect === 1) {
        const id = Number(args[0]);
        this.targetBar.markExploded(id);
        if (this.flightCamera.mode === "orbit" && this.trackedObjective === id && !this.chasing && gfx().explosionEffectsEnabled) {
          const entity = this.snapshot?.entities.find(e => e.itemID === id);
          if (entity) this.flightCamera.orbitTracking.exploded(id, entity.position);
        }
      }
      if (mark?.userData.ordinaryWormhole && (effect === 3 || effect === 1)) mark.userData.wormholeTerminal = this.live.resets;
    }
    // a ball blown up (TerminalPlayDestructionEffect -> spaceObject.Explode): with Ship Explosions on, one of its type's
    // explosion bucket's explosions' sounds, where it was
    if (name === "TerminalPlayDestructionEffect" && gfx().explosionEffectsEnabled) {
      const id = Number(args[0]);
      const entity = this.snapshot?.entities.find((e) => e.itemID === id);
      const typeID = entity?.typeID ?? this.typeOfID.get(id) ?? null;
      if (typeID === DRIFTER_COLLECTION && Number(args[args.length - 1]) === 3) {
        const gone = this.gone.get(id);
        const position = entity?.position ?? (gone && { x: gone.x, y: gone.y, z: -gone.z });
        if (position) {
          const start = this.collectionExplosions.queue(id, position, this.live.simNow());
          if (entity && this.lookAt === id && gfx().dynamicCameraMovement && !this.gateJump) {
            this.beginExplosionCamera(entity, start);
          }
        }
      } else if (typeID) void explosionSoundsOf().then((table) => {
        for (const s of pickExplosion(table, typeID)) {
          window.setTimeout(() => {
            const at = this.placeOf(id, this.lastOrigin);
            if (at) void playWorldEvent(s.event, at, s.scale);
          }, s.time * 1000);
        }
      });
    }
    // an effect started (OnSpecialFX's start flag): its graphic's sounds, at the ship or the target, kept under the
    // effect's emitter (its guid, ship and module); stopped (the flag 0): the effect's emitter goes, and its sounds with
    // it - a looping one (a tracking computer's) would sound on for ever
    if (name === "OnSpecialFX") {
      // tactical.OnSpecialFX: an offensive effect on the pilot's ship marks its source as attacking while it lasts
      const me = this.snapshot?.ship?.itemID ?? null, shooter = Number(args[0]);
      if (me !== null && Number(args[3]) === me && (args[6] === true || Number(args[6]) === 1)) {
        const key = `${String(args[1])}|${fxGuid(args[5])}|${String(args[11] ?? "")}|${String(args[9] ?? "")}`;
        const data = this.attackers.get(shooter) ?? new Set<string>();
        if (Number(args[7]) === 1 && shooter !== me) data.add(key); else data.delete(key);
        if (data.size) this.attackers.set(shooter, data); else this.attackers.delete(shooter);
        this.bracketEls.get(shooter)?.classList.toggle("attacking-me", this.attackers.has(shooter));
      }
      const guids = fxGuid(args[5]).split(",").map((g) => g.trim()).filter(Boolean);
      const ship = Number(args[0]), target = Number(args[3]);
      const start = Number(args[7]) === 1;
      if (start && guids.includes("effects.WormholeActivity")) {
        const mark = this.marks.get(ship);
        if (mark?.userData.ordinaryWormhole) playWormholeActivity(mark, Number(mark.userData.wormholeTypeID));
      }
      const ownShip = this.live.hello?.shipID ?? null;
      if (start && ship === ownShip) {
        const route = guids.includes("effects.JumpOut") ? this.snapshot?.entities.find(e => e.itemID === target) : undefined;
        const jump = ownJumpIndication(guids, ship, ownShip, start, Number(args[4]), route);
        if (jump) this.beginTravel(jump);
      }
      if (start && (ship === ownShip || (this.lookAt !== null && ship === this.lookAt)) && guids.includes("effects.Warping")) {
        this.refocusForWarp(true);
      }
      if (!this.gateJump && start && ship === ownShip && target > 0 && guids.includes("effects.JumpOutWormhole")) {
        this.beginJumpCamera(target);
      } else if (!this.gateJump && isOwnStargateDeparture(guids, ship, start, ownShip)) this.beginJumpCamera();
      // A cloak and its module subtype share one reversible effect and one sound.
      const emitters = guids.filter(g => !isCloakEvent(g));
      const emitterOf = (g: string) => `fx:${g}:${ship}:${String(args[1])}`;
      if (!start) {
        for (const g of emitters) { this.fxEmitters.delete(emitterOf(g)); stopEmitter(emitterOf(g)); }
      } else if (emitters.length) {
        for (const g of emitters) this.fxEmitters.add(emitterOf(g));
        void fxSoundsOf().then((table) => {
          for (const g of emitters) for (const s of table[g] ?? []) {
            const id = s.at === "target" ? target : ship;
            if (!Number.isFinite(id) || id <= 0) continue;
            window.setTimeout(() => {
              // (an effect stopped before its key's time sounds no more)
              if (!this.fxEmitters.has(emitterOf(g))) return;
              const at = this.placeOf(id, this.lastOrigin);
              // the effect's emitter scaled as its class scales it, by the ball it sounds at (effectAudioScale)
              const radius = this.snapshot?.entities.find((e) => e.itemID === id)?.radius ?? null;
              if (at) void effectAudioScale(g, radius).then((scale) => playWorldEvent(s.event, at, scale, emitterOf(g)));
            }, s.time * 1000);
          }
        });
      }
    }
    if (name === "OnWormholeJumpCancel" && this.travel?.notice.kind === "wormhole") this.travel = null;
    if (name === "OnWormholeJumpCancel" && this.gateJump?.wormhole && this.gateJump.arrivedAt === null) {
      this.gateJump.arrivedAt = performance.now();
    }
    if (name === "OnSpecialFX") {
      const anim = IMPACT_ANIMATIONS[fxGuid(args[5])];
      if (anim) {
        const ship = Number(args[0]), key = `${ship}:${Number(args[1])}`;
        // GenericEffect: the trigger's duration, else the effect's 10 s
        const duration = Number(args[9]) > 0 ? Number(args[9]) : 10_000, repeat = Number(args[10]);
        const impact = this.marks.get(ship)?.userData.impact as ImpactOverlay | undefined;
        if (Number(args[7]) === 1) {
          impact?.setImpactAnimation(anim, true, duration / 1000);
          const now = performance.now();
          this.impactAnimations.set(key, { ship, name: anim, cycle: duration, next: now + duration, until: now + duration * Math.max(1, Number.isFinite(repeat) && repeat > 0 ? Math.min(repeat, 1000) : 1) });
        } else {
          const a = this.impactAnimations.get(key);
          if (a) impact?.setImpactAnimation(a.name, false, a.cycle / 1000);
          this.impactAnimations.delete(key);
        }
      }
    }
    // OnClientControllerEvent(ballID, targetID, eventName, value): to the ball's model (spaceMgr.OnClientControllerEvent
    // -> spaceObject.SetControllerVariableFromEvent: Activated sets IsTriggered to the value; any other is an event)
    if (name === "OnClientControllerEvent") {
      const [ballID, , rawName, value] = args as [unknown, unknown, unknown, unknown];
      const mark = this.marks.get(Number(ballID));
      // the name comes as the wire decoded it: a string, or a marshal buffer (as a gate's Departure does)
      const eventName = rawName === null || rawName === undefined ? "" : fxGuid(rawName);
      if (!mark || !eventName) return;
      if (eventName === "Activated") setControllerVariable(mark, "IsTriggered", Number(value ?? 0));
      else sendControllerEvent(mark, eventName);
    }
  };
  /**
   * The gate jump, drawn in our own way where the client plays its gate effect (SpaceToSpaceTransition: no fade, the
   * destination's scene swapped in during the effect): the tunnel builds from the pilot's JumpOut effect, flashes
   * as the new system's park comes (the feed's reset), and eases out.
   */
  private gateJump: {
    orderedAt: number;
    arrivedAt: number | null;
    origin: THREE.Vector3 | null;
    returning: { startedAt: number; target: THREE.Vector3 } | null;
    returned: boolean;
    wormhole: { endpoint: number; oldFov: number; aimFrom: THREE.Vector3; stopSimAt: number | null } | null;
  } | null = null;
  private seenResets = 0;
  private seenSystem: number | null = null;
  private readonly flashEl = document.createElement("div");
  private readonly radial = new RadialMenu();
  private radialTarget: number | null = null;
  private readonly contextMenu = new ContextMenu();
  /** Where the view's windows go (SpaceViewOptions.windowLayer). */
  private get layer(): HTMLElement { return this.options.windowLayer?.element ?? this.root; }
  private raiseOnClick(el: HTMLElement): void {
    const raise = this.options.windowLayer?.raise;
    if (raise) el.addEventListener("pointerdown", () => raise(el), true);
  }
  private dscan: DScanWindow | null = null;
  private dscanKey: { code: string; targeted: boolean } | null = null;
  /** eveCommands.commandMemory: each tag sequence command's next place (ResetTagSequences clears it). */
  private readonly tagMemory = new Map<string, number>();
  /** Toggled3DViewWarning while the 3D view is off (CmdToggle3DView). */
  private view3DWarning: HTMLDivElement | null = null;
  /** Where the last left press in space was (uilib.mouseTravel for the double click). */
  private lastLeftPress: { x: number; y: number } | null = null;
  private readonly steering = new FlightSteering();
  private systemMap: SolarSystemMapWindow | null = null;
  private readonly scanPanels: ScannerPanels;
  /**
   * A thing's name as the client gives it (uix.GetSlimItemName): its own name where it has one (a pilot's, a
   * station's, a celestial's), else its type's (an NPC hull, a wreck, a container, an asteroid).
   */
  /**
   * uix.GetSlimItemName (424 to 449): a ship or an NPC by its slim's name (its pilot's, else its type's), an asteroid
   * or a harvestable cloud by its type, anything else by its cfg.evelocations name where that is known and not a
   * label ('@'), else its type's. Celestials, stations and stargates carry no name in their slim item.
   */
  /** uix.GetSlimItemName of a ball in the park (a loot window's caption, invCtrl.BaseCelestialContainer.GetName), or null. */
  slimItemName(itemID: number): string | null {
    const e = this.snapshot?.entities.find((x) => x.itemID === itemID);
    return e ? this.nameOf(e) : null;
  }
  private nameOf(e: Entity): string {
    const typeName = e.typeID !== null ? this.names?.types[String(e.typeID)]?.[0] ?? null : null;
    // uix.GetSlimItemName: a ship with no pilot, or the pilot's own ship not the one flown, is its type; one a character
    // flies is that character's name (the overview's Name, the bracket's, the Selected Item's)
    if ((e.categoryID === 6 || e.kind === "ship") && !e.isNpc) {
      const pilot = e.characterID ?? null;
      if (!pilot || (pilot === this.options.overviewPilotID && !e.isSelf)) return typeName ?? e.name ?? e.kind;
      const name = this.options.pilotName?.(pilot) ?? null;
      if (name) return name;
    }
    if (e.categoryID === 6 || e.isNpc || e.kind === "ship") return e.name ?? typeName ?? e.kind;
    if (e.categoryID === 25 || e.groupID === 711) return typeName ?? e.name ?? e.kind;
    // michelle's cfg.evelocations.Hint of a wreck's nameID, UI/Inflight/WreckNameTypeID: "<the ship's type> Wreck"
    const wreckOf = e.wreckTypeID !== undefined ? this.names?.types[String(e.wreckTypeID)]?.[0] ?? null : null;
    return locatedItemName(e, this.actions.locationName?.(e.itemID) ?? null, typeName, wreckOf);
  }
  /** The ship whose holds the cargo indicator last asked for. */
  private holdsReadFor: number | null = null;
  /** The items whose cfg.evelocations rows have been asked for (cfg.evelocations.Prime, once each). */
  // (when each was asked: one still unnamed 10 s on is asked again - a lookup made as the session starts can fail, and the
  // flow forgets a failed one rather than caching it)
  private readonly locationsPrimed = new Map<number, number>();
  /** The park's celestials, stations, gates and named items primed in cfg.evelocations, as the client's brackets
   * and overview get their names (GetSlimItemName's cfg.evelocations.Get). */
  private primeEntityLocations(entities: readonly Entity[]): void {
    const wanted: number[] = [];
    const now = Date.now();
    const prime = (id: number) => {
      const askedAt = this.locationsPrimed.get(id);
      if (askedAt !== undefined && (now - askedAt < 10_000 || this.actions.locationName?.(id) != null)) return;
      this.locationsPrimed.set(id, now);
      wanted.push(id);
    };
    for (const e of entities) {
      if (e.categoryID === 6 || e.categoryID === 25 || e.isNpc || e.kind === "ship") continue;
      prime(e.itemID);
      // GetMultiLocationsEx can wait behind CmdStargateJump until the old grid
      // has gone. Include the two destination rows in the gate's first batch.
      if (e.jumpSystemID && e.destinationGateID) {
        prime(e.jumpSystemID);
        prime(e.destinationGateID);
      }
    }
    if (wanted.length > 0) this.actions.primeLocations?.(wanted);
  }
  private names: { types: Record<string, [string | null, number | null]>; groups: Record<string, [string | null, number | null]> } | null = null;
  /** A thing in the park named as the client names it (GetSlimItemName), or null where the park has it not. */
  itemName(itemID: number): string | null {
    const e = this.snapshot?.entities.find((x) => x.itemID === itemID);
    return e ? this.nameOf(e) : null;
  }
  /** Corporation tickers known (null: the corporation has none), and those being asked. */
  private readonly tickers = new Map<number, string | null>();
  private readonly tickersAsked = new Map<number, Promise<string | null>>();

  /** Share a pending ticker across target labels and combat messages. */
  corporationTicker(corp: number): Promise<string | null> {
    const pending = this.tickersAsked.get(corp);
    if (pending) return pending;
    if (!this.options.corpTickers) return Promise.resolve(null);
    const lookup = this.options.corpTickers([corp]).then(rows => {
      const ticker = rows[String(corp)] ?? null;
      this.tickers.set(corp, ticker);
      return ticker;
    }).catch(() => {
      setTimeout(() => this.tickersAsked.delete(corp), 10_000);
      return null;
    });
    this.tickersAsked.set(corp, lookup);
    return lookup;
  }

  /**
   * targetInBar.SetTargetLabel: its name (GetSlimItemName), with its corporation's ticker where its slim item has one
   * (UI/Inflight/Target/TargetLabelWithTicker "{target} [{ticker}]"); the ticker asked for once, the plain name until.
   */
  private targetLabelOf(e: Entity): string {
    const name = this.nameOf(e);
    const corp = e.corporationID ?? null;
    if (!corp) return name;
    if (!this.tickersAsked.has(corp) && this.options.corpTickers) void this.corporationTicker(corp);
    const ticker = this.tickers.get(corp);
    return ticker ? `${name} [${ticker}]` : name;
  }
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
  /** CombatKeyUnloadListener: the loaded combat command let go when its key comes up, or the window loses focus. */
  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.releaseModifierHold();
    this.steering.keyUp(e);
    if (this.options.covered?.()) { this.onBlur(); return; }
    if (this.combat && e.code === this.combat.code) {
      // OverviewWindow.OnKeyUp (the key's UI_KEYUP goes to the focus first): with the overview focused and a row
      // selected, ExecuteCombatCommand(selected, UI_KEYUP) - the loaded command run on that row, unless it already ran
      // on a click while held (combatCmdCurrentHasExecuted), when the key up only unloads it
      const { cmd, executed } = this.combat;
      const row = executed || cmd === "CmdGetLocationMenuForNavigation" ? null
        : [this.overview, ...this.extraOverviews].map((o) => o.focusedSelection()).find((id) => id !== null) ?? null;
      if (row !== null && cmd !== "CmdSelectTargetItem" && this.snapshot?.entities.some((x) => x.itemID === row)) this.runCombat(cmd, row);
      this.unloadCombat();
    }
    if (this.dscanKey?.code !== e.code) return;
    const { targeted } = this.dscanKey;
    this.dscanKey = null;
    if (!targeted) void this.dscan?.scan();
  };
  private readonly onBlur = () => { this.releaseModifierHold(); this.unloadCombat(); this.dscanKey = null; this.steering.clear(); };
  /** The modifiers held at the last press of a pointer (a modifier-only combat command is a click with them). */
  private readonly onPointer = (e: PointerEvent) => {
    if (this.options.covered?.()) { this.onBlur(); return; }
    this.clickMods = { ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, at: performance.now() };
  };
  private clickMods = { ctrl: false, shift: false, alt: false, at: 0 };
  /** The combat command loaded (LoadCombatCommand): its name and the key that holds it. */
  private combat: { cmd: CombatCommand; code: string; executed?: boolean } | null = null;
  /** bracketSettings' display override (bracketConst SHOW_DEFAULT / SHOW_NONE / SHOW_ALL): Alt+Z, Alt+Shift+Z. */
  private bracketOverride: BracketOverride = "default";
  private showSpecialBrackets = false;
  /** Warp.py's sound flags for the ship's own warp: the explosion played (hasExploded), the wind playing (hasWind). */
  private warpSound = { exploded: false, wind: false };
  private warpWind: AbortController | null = null;
  private warpPreparation: { shipID: number; abort: AbortController } | null = null;
  private readonly speedOrders = new SpeedOrders();
  /** The system the space menu's reads were last primed for. */
  private primedSystem: number | null = null;
  private shortcutIndication: { header: string; sub: string; icon?: string | null } | null = null;
  /**
   * A modifier-only combat command held (Ctrl lock, Ctrl-Shift unlock, Shift select, Alt look at): the command service
   * loads it as the modifier goes down (CheckMappedAccelerators with the modifier as the key), LoadCombatCommand freezing
   * the overviews and setting the shortcut indication after 0.3 s (a shortcut of modifiers alone); let go as any key
   * goes down or up (CombatKeyUnloadListener). The click itself is modifierCombat's.
   */
  private modHold: { cmd: CombatCommand; timer: ReturnType<typeof setTimeout> | null; shown: boolean } | null = null;
  private readonly modeCaption = document.createElement("div");
  /** IndicationMessageStandard.icon: the command's icon (Command.GetIcon), 32 x 32 left of the caption. */
  private readonly modeIcon = document.createElement("img");
  private readonly temporaryIndication = new TemporaryCaption();
  private lastCollapseWarning: { readonly seconds: number } | null = null;
  private withdrawCollapse: (() => boolean) | null = null;
  private travel: { notice: TravelIndication; logged: boolean; until: number } | null = null;
  private captionBlink: Animation | null = null;
  private readonly modeHeader = document.createElement("div");
  private readonly modeSub = document.createElement("div");
  private readonly modeProgress = document.createElement("div");
  private readonly modeProgressFill = document.createElement("div");
  private readonly alertVignette = document.createElement("div");
  private readonly alertLabel = document.createElement("div");
  private readonly capsuleWarning = new CapsuleWarning();
  private capsuleFlash: Animation | null = null;
  private alertShipID: number | null = null;
  private alertState = initialShipAlertState();
  private readonly healthSounds = new ShipHealthSounds(name => void playUiEvent(name));
  private alertSettings = healthNotificationSettings.get();
  private alertVignetteFlash: Animation | null = null;
  private nextDamageFlash = 0;
  private nextCapFlash = 0;
  private readonly unhold: (() => void)[] = [];
  /** The camera tasks' zoom gesture (trackCameraTasks), for a zoom by key. */
  private zoomGesture: ((delta: number) => void) | null = null;
  private lastFrameAt = performance.now();

  /** `onNeocom`: what a Neocom button opens; the app's play mode opens its own windows (PlayApp.svelte). */
  constructor(private readonly live: LivePark, private actions: SpaceActions, private readonly where: { system: string; security: number | null }, private readonly options: SpaceViewOptions = {}) {
    this.registeredCamera = new RegisteredCamera(options.overviewPilotID);
    this.combatMessage = new CombatMessage(options.combatLayer ?? this.root, options.overviewPilotID ?? null);
    this.sensors = sensorPreferences(options.overviewPilotID);
    this.sensors.setSystem(live.hello?.solarSystemID ?? null);
    // Release input during the settings change. A second toggle can arrive
    // before the next render, especially during the first scene load.
    this.offSensorFilters = this.sensors.subscribe(() => {
      const hideAll = this.sensors.suppressed || (!this.sensors.enabled && !this.sensorSweep.running);
      const fadeAt = this.sensors.suppressed || this.reducedMotion.matches ? undefined
        : (live.effectSimNow() ?? live.simNow()) - live.park.timeAdjusted;
      for (const [id, el] of this.sensorEls) {
        const site = this.sensorData.get(el);
        if (hideAll || !site || !this.sensors.includes(site.kind)) this.retireSite(id, el, fadeAt);
      }
    });
    useHullTextureRenderer(this.renderer);
    this.root.className = "space";
    // Toggled3DViewWarning's words, asked for up front (they show the moment the key is pressed)
    this.actions.requestWords?.(["UI/Shared/ExteriorViewDisabled", "UI/Shared/PressToRestoreView", "UI/Commands/CmdGetLocationMenuForNavigation",
      "UI/Commands/CmdGetLocationMenuForNavigationDesc", "UI/Commands/ClickTarget", ABYSS_POCKET_LABELS.collapseHeader, ABYSS_POCKET_LABELS.collapseSubject]);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.root.appendChild(this.renderer.domElement);
    // Keep the environmental warning over the scene and below the brackets, toolbar and HUD.
    const hazard = document.createElement("div");
    hazard.className = "fly-zone-vignette";
    hazard.setAttribute("aria-hidden", "true");
    this.root.append(hazard);
    this.root.appendChild(this.attitude.root);
    // HANDEDNESS: the image mirrored into the client's
    this.renderer.domElement.style.transform = "scaleX(-1)";
    this.brackets.className = "brackets";
    this.miningHoldBracket.type = "button";
    this.miningHoldBracket.className = "mining-hold-bracket";
    this.miningHoldBracket.hidden = true;
    // my_ship_bracket.OreHoldBracket's CircularInventoryGauge (32 x 32): its ten cargo_hold_segment sprites over
    // cargo_hold_bg (0.2), and the TextBody label 8 px to its right, shown on a hover
    {
      const tex = (n: string) => `url(${clientTexture(`res:/UI/Texture/Classes/Mining/${n}.png`)})`;
      const layer = (n: string, cls: string) => `<span class="${cls}" style="-webkit-mask-image:${tex(n)};mask-image:${tex(n)}"></span>`;
      this.miningHoldBracket.innerHTML = layer("cargo_hold_bg", "mh-bg") + Array.from({ length: 10 }, (_, i) => layer(`cargo_hold_segment_${i + 1}`, "mh-seg")).join("") + `<span class="mh-label"></span>`;
    }
    // (CircularInventoryGauge has no OnClick or menu of its own: it takes the mouse for its label, nothing more)
    this.miningHoldBracket.addEventListener("pointerdown", event => event.stopPropagation());
    this.miningHoldBracket.addEventListener("click", event => event.stopPropagation());
    // uilib.FindMenuHandler asks the control under the mouse alone: no GetMenu, no menu (nor the browser's)
    this.miningHoldBracket.addEventListener("contextmenu", event => { event.preventDefault(); event.stopPropagation(); });
    this.brackets.appendChild(this.miningHoldBracket);
    this.root.appendChild(this.brackets);
    this.sensorLayer.className = "sensor-overlay";
    this.root.appendChild(this.sensorLayer);
    this.targetingCursor.className = "targeting-cursor";
    this.targetingCursor.hidden = true;
    this.targetingCursor.setAttribute("aria-hidden", "true");
    this.root.appendChild(this.targetingCursor);
    const trackPointer = (e: PointerEvent) => {
      this.pointerAt = { x: e.clientX, y: e.clientY, target: e.target };
      if (this.moduleTargetOrders.size) this.updateTargetingCursor();
    };
    for (const type of ["pointermove", "pointerdown"] as const) {
      document.addEventListener(type, trackPointer, { capture: true, passive: true });
      this.unhold.push(() => document.removeEventListener(type, trackPointer, true));
    }
    this.root.insertAdjacentHTML("beforeend", `
      <div class="hud-top-left" hidden><div class="system"></div></div>
      <div class="ship-mode"></div>
      <div class="toast"></div>
      <div class="feed-status" hidden></div>`);
    this.setFallbackLocation(where.system, where.security);
    this.flashEl.className = "jump-flash";
    this.root.appendChild(this.flashEl);
    this.seenResets = live.resets;
    this.missileFx.onImpact = shot => {
      if (gfx().missilesEnabled) this.missileReports.impact(this.snapshot?.ship?.itemID ?? null, shot, performance.now());
    };
    this.seenSystem = live.hello?.solarSystemID ?? null;
    this.actions = actions;
    this.modeEl = this.root.querySelector(".ship-mode")!;
    this.root.insertBefore(this.shipHud.root, this.modeEl);
    this.cameraButton = this.shipHud.cameraButton;
    if (this.shipHud instanceof NewShipHud) {
      this.cameraButton.classList.add("flight-camera-button");
      this.cameraButton.setAttribute("aria-haspopup", "menu");
      this.cameraButton.addEventListener("click", () => this.showCameras());
      this.root.classList.add("new-hud-on");
    } else {
      const accept = options.rack?.dropInventory;
      if (accept) this.shipHud.onDropInventory = (flag, moduleID, drop, shift) =>
        void this.act(moduleID ? "Load ammunition" : "Fit module", () => accept(flag, moduleID, drop, shift));
      this.shipHud.bindSensorFilters(this.sensors);
      const legacy = this.shipHud;
      const range = options.rack?.range;
      if (range) legacy.rangeParts = m => range(m).parts;
      this.radial.onRangePreview = metres => legacy.previewRange(metres);
    }
    try { this.autoTracking = localStorage.getItem(this.trackingKey()) === "true"; } catch { /* session setting only */ }
    this.refreshCameraButton();
    if (options.stances) {
      this.stanceButtons = new StanceButtons(this.shipHud.root, options.stances, cmd => this.actions.runCommand?.(cmd));
    }
    this.shipHud.onStop = () => void this.stopShip();
    this.shipHud.onFullSpeed = () => void this.setSpeedRatio(1, "max");
    this.shipHud.onModuleMenu = (m, x, y) => this.actions.moduleMenu?.(m.itemID, m.typeID, x, y);
    this.shipHud.onShipMenu = (x, y) => { const id = this.snapshot?.ship?.itemID; if (id) dispatchEvent(new CustomEvent("companion:open-space-menu", { detail: { itemID: id, x, y, tail: [] } })); };
    this.shipHud.onModuleHover = (m) => {
      this.rangeHover.hover(m, this.live.simNow());
      this.moduleLink.hover(m?.itemID ?? null);
    };
    this.shipHud.onSetSpeed = (ratio) => void this.setSpeedRatio(ratio);
    if (this.shipHud instanceof NewShipHud) this.shipHud.onOpenHold = (key) => this.actions.openShipHold?.(key);
    this.shipHud.onDropOnCargo = (data: DataTransfer, shift = false) => this.actions.dropOnCargo?.(data, shift);
    this.shipHud.onSafetySelector = (at: DOMRect | null, button?: HTMLButtonElement) => this.actions.safetySelector?.(at, button);
    this.shipHud.healthFacts = (index) => this.actions.healthFacts?.(index) ?? null;
    this.shipHud.overloadAllowed = () => this.actions.overloadAllowed?.() ?? null;
    this.shipHud.onRackDisabled = () => this.sayDisabled();
    if (this.shipHud instanceof ShipHud) this.shipHud.onOverloadLocked = () => {
      if (this.actions.sayOverloadLocked) this.actions.sayOverloadLocked();
      else this.sayDisabled();
    };
    this.shipHud.tooltipRows = (m) => this.options.rack?.tooltip?.(m) ?? null;
    if (this.shipHud instanceof ShipHud) this.shipHud.moduleWarning = (m) => this.options.rack?.warning?.(m) ?? null;
    this.offHudTop = hudSetting("shipuialigntop").subscribe((top) => {
      this.root.classList.toggle("new-hud-top", top);
      this.shipHud.root.classList.toggle("hud-aligned-top", top);
      this.modeEl.classList.toggle("legacy-caption-top", top);
    });
    const hudWords = this.options.indicationWords;
    this.shipHud.word = (label) => { const t = hudWords?.()[label]; return typeof t === "string" && t !== "" ? plainText(t) : null; };
    this.shipHud.wordWith = (label, args) => { const t = hudWords?.()[label]; return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args as never, { nameOf: () => null } as never)) : null; };
    this.shipHud.onCommand = (cmd) => {
      const camera = cameraChoices.find(choice => choice.command === cmd);
      if (camera) this.switchCamera(camera.mode);
      else if (cmd === TRACK_COMMAND) this.toggleAutoTracking();
      else if (cmd === "CmdZoomIn" || cmd === "CmdZoomOut") this.zoomStep(cmd);
      else if (cmd === "CmdToggleSensorOverlay") this.toggleSensorOverlay();
      else if (cmd === "ReleaseControl") {
        const id = this.snapshot?.ship?.itemID;
        if (id && this.actions.controllingStructure?.()) this.actions.releaseGunnerSeat?.(id);
      } else if (cmd === "OpenDirectionalScanner" && this.dscan) this.dscan.toggle();
      else if (cmd === "CmdToggleSolarSystemMap") this.toggleSystemMap();
      else this.actions.runCommand?.(cmd);
    };
    this.shipHud.groupAll.word = (label, args) => this.actions.word?.(label, args) ?? null;
    const group = this.options.rack?.setGroupAll;
    if (group) this.shipHud.groupAll.onClick = link => {
      const sent = this.act(link ? "Group all weapons" : "Ungroup all weapons", () => group(link));
      this.refreshGroupButton();
      void sent.then(() => this.refreshGroupButton());
    };
    this.modeHeader.className = "ship-mode-header";
    this.modeSub.className = "ship-mode-detail";
    this.modeProgress.className = "ship-mode-progress";
    this.modeProgress.append(this.modeProgressFill);
    // IndicationMessageStandard.construct_caption: a LayoutGrid of the icon and the caption, 4 px apart, centred
    this.modeCaption.className = "ship-mode-caption";
    this.modeIcon.className = "ship-mode-icon";
    this.modeIcon.alt = "";
    this.modeIcon.hidden = true;
    this.modeCaption.append(this.modeIcon, this.modeHeader);
    this.modeEl.append(this.modeCaption, this.modeSub, this.modeProgress, this.locationBanner.el);
    this.alertVignette.className = "ship-hud-vignette";
    this.alertVignette.setAttribute("aria-hidden", "true");
    this.root.append(this.alertVignette);
    this.alertLabel.className = "ship-alert-label";
    this.alertLabel.setAttribute("aria-hidden", "true");
    // ShipAlertContainer follows the HUD through side drags, top alignment and map overlays.
    this.shipHud.root.append(this.alertLabel);
    // (as the eve-cs mirror has it: always on screen, 464 x 135 at the top right, its icon the client's show-info one,
    // "No object selected" while nothing is)
    // SelectedItemWnd: actionPanelDefaults' place and size (566 wide, 174 high, 16 from the right and the top), no icon
    // its window menu (GetMenuMoreOptions as a pilot has it): Minimize, then Copy (_CopyText: the name with a gate's
    // security, the distance, the security status and any timers)
    this.selectedWin = new PlayWindow({ id: "selected-item", caption: "Selected Item", left: innerWidth - 566 - 16, top: 16, width: 566, height: 174, minWidth: 256, minHeight: 92, closable: false, chrome: "small",
      menu: (button) => {
        const r = button.getBoundingClientRect();
        const text = [...this.selectedWin.body.querySelectorAll<HTMLElement>(".si-name, .si-dist, .si-sec, .si-timer")].map((el) => el.textContent ?? "").filter(Boolean).join("\n");
        const say = (label: string, own: string) => this.actions.word?.(label) ?? own;
        // the window's actions (CompactModeWindowAction - SelectedItemWnd._on_compact_mode_changed: no caption, the content up
        // into the header), then GetMenuMoreOptions: Minimize, Copy
        const on = this.selectedWin.root.classList.contains("si-compact");
        this.contextMenu.open(r.left, r.bottom, [
          ...this.selectedWin.windowActions(say, {
            label: on ? say("/Carbon/UI/Controls/Window/DisableCompactMode", "Disable compact mode") : say("/Carbon/UI/Controls/Window/EnableCompactMode", "Enable compact mode"),
            icon: on ? "res:/UI/Texture/eveicon/system_icons/uncompact_16px.png" : "res:/UI/Texture/eveicon/system_icons/compact_16px.png",
            run: () => this.setSelectedCompact(!on) }, on),
          { label: this.actions.word?.("UI/Control/EveWindow/Minimize") ?? "Minimize", icon: "res:/UI/Texture/eveicon/system_icons/minimize_16px.png", run: () => this.selectedWin.minimize() },
          { label: this.actions.word?.("UI/Generic/Copy") ?? "Copy", disabled: text ? null : "Nothing selected", run: () => void navigator.clipboard?.writeText(text).catch(() => {}) },
        ]);
      } });
    this.selectedWin.body.classList.add("si");
    try { if (localStorage.getItem("companion.ui.selectedItemCompact") === "1") this.setSelectedCompact(true); } catch { /* not compact */ }
    // the space components the menu reads (deployableTypes.json), read before the first right-click
    void spaceComponents();
    this.selectedSize = new ResizeObserver(() => this.sizeSelectedButtons());
    this.selectedSize.observe(this.selectedWin.body);
    this.selectedEl = this.selectedWin.root;
    this.root.insertBefore(this.targetBar.root, this.modeEl);
    // The non-interactive text shares the combat message layer above the side windows.
    // Only the text moves there. Gauges and slots keep their existing hit order.
    if (this.legacyHud) {
      this.modeEl.classList.add("legacy-caption");
      (options.combatLayer ?? this.legacyHud.root).append(this.modeEl);
    }
    this.targetBar.onSelect = (id) => this.select(id);
    // Weapon.ClickWeapon: the module clicked, as its slot would be (switched off)
    this.targetBar.onWeaponClick = (moduleID) => { const m = this.options.rack?.modules().find((each) => each.itemID === moduleID); if (m) void this.useRackModule(m); };
    this.targetBar.onFighterClick = (fighter, slot, target) => this.actions.stopFighterWeapon?.(fighter, slot, target);
    this.targetBar.onHover = (id, over) => {
      if (over) this.setHovered(id);
      else if (this.hoveredID === id) this.setHovered(null);
    };
    this.targetBar.onMenu = (id, x, y, menu, anchor) => {
      // GetTargetMenu has no click action. Leave the active target and any held command alone.
      const entity = this.snapshot?.entities.find(e => e.itemID === id);
      if (!entity || !this.locked.has(id) || entity.isMoribund) return;
      this.radial.close();
      this.openEntityMenu(entity, x, y, bays => this.contextEntries(entity, [], bays), menu, anchor);
    };
    this.targetBar.onUnlockAll = () => this.unlockAllTargets();
    this.targetBar.canMoveTarget = () => !this.radial.isOpen && !this.combat;
    this.selectedEl.classList.add("space-only-window");
    this.layer.appendChild(this.selectedEl);
    if (this.actions.targets) this.pollTargets();
    this.feedEl = this.root.querySelector(".feed-status")!;
    this.toastEl = this.root.querySelector(".toast")!;

    this.scene.background = new THREE.Color(0x020305);
    this.starfieldObj = this.starfield();
    this.scene.add(this.starfieldObj);
    this.scene.add(new THREE.AmbientLight(0x334455, 0.6));
    // The system's star lights the grid from where it is (aimed each frame at the sun ball, frame()).
    this.sunLight.position.copy(this.sunDir);
    this.scene.add(this.sunLight, this.sunLight.target);
    // SpaceShadowAtlas uses the renderer's depth draws for the sun's cascades.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(this.warpTunnel.object, this.turretFx.group, this.missileFx.group, this.shipFx.group, this.tetherFx.group, this.mountedBeams.group);
    this.scene.add(this.miningSurvey.group);
    live.fxListeners.add(this.hearFx);
    this.camera.position.set(-600, 250, 900);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    // Keep OrbitControls' pointer capture, touch gestures, middle button and
    // damping. A mouse can change gestures without releasing the first button.
    this.controls.mouseButtons.LEFT = this.controls.mouseButtons.RIGHT = null;
    const orbit = this.controls as unknown as { _rotateLeft(angle: number): void; _rotateUp(angle: number): void };
    const rotateLeft = orbit._rotateLeft.bind(orbit), rotateUp = orbit._rotateUp.bind(orbit);
    // Horizontal rotation on the mirrored canvas follows the pointer.
    orbit._rotateLeft = angle => rotateLeft(-orbitAngle(angle, this.renderer.domElement.clientHeight, false));
    orbit._rotateUp = angle => rotateUp(orbitAngle(angle, this.renderer.domElement.clientHeight, true, gfx().cameraInvertY));
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.minDistance = 30;
    this.controls.maxDistance = 1e6;
    this.controls.zoomSpeed = 1.2;
    const beginCameraDrag = () => {
      if (!this.acceptCameraInput()) return;
      this.distanceZoom.cancel();
      this.undockCam = null;
      if (this.trackedObjective !== null) this.trackObject(null);
      this.stopEntryCamera();
    };
    this.controls.addEventListener("start", beginCameraDrag);
    if (options.recordCameraTask) this.trackCameraTasks(options.recordCameraTask);
    void options.entryWarpHistory?.then(
      hasWarped => { this.entryWarped = hasWarped ?? true; },
      () => { this.entryWarped = true; },
    );
    const makeOverview = (instanceID: number) => new Overview({
      instanceID,
      filtersChanged: () => { if (instanceID === 0) this.dscan?.overviewFiltersChanged(); },
      nameHint: (e) => this.shipLabelName(e),
      select: (id) => this.select(id),
      activate: (id) => this.activateSpaceTarget(id),
      glyph,
      // OverviewScrollEntry.LoadIconTooltipPanel's lines after the group: HostileAction or TargetLock, the hacked hint,
      // GetIconColor's hint, and for a harvestable thing mining_util.get_volume_est_price_formatted
      iconSortValue: (e) => iconLook(e).sort,
      iconTooltipLines: (e) => {
        const word = (label: string, own: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? own;
        const threat: string[] = [], icon: string[] = [], out: string[] = [];
        // SpaceObjectIcon.UpdateSpaceObjectIcon's iconHint for a wreck: EmptyWreck or ContainsLoot
        if (e.groupID === 186) {
          const empty = (e as Entity & { isEmpty?: boolean }).isEmpty === true;
          icon.push(empty ? word("Tooltips/Overview/EmptyWreck", "Empty wreck") : word("Tooltips/Overview/ContainsLoot", "Contains loot items"));
        }
        if (this.attackers.has(e.itemID)) threat.push(word("Tooltips/Overview/HostileAction", "Hostile action"));
        else if (this.targeters.has(e.itemID)) threat.push(word("Tooltips/Overview/TargetLock", "Target lock"));
        const hint = iconLook(e).hint;
        if (hint) out.push(word(hint, hint));
        const price = (e.categoryID === 25 || e.groupID === 711) ? this.options.flightSnapshot?.()?.entities.find((x) => x.itemID === e.itemID)?.oreValuePerM3 ?? null : null;
        if (price !== null && price > 0) {
          const isk = iskAndRound(price);
          out.push(word("UI/Shared/EstimatedPricePerSquareMeter", `${isk} / m³`, { iskString: isk }));
        }
        return { threat, icon, after: out };
      },
      targetState: id => this.targetIconState(id),
      name: (e) => this.nameOf(e),
      pilotID: options.overviewPilotID,
      word: (label, args) => this.actions.word?.(label, args) ?? null,
      requestWords: (labels) => this.actions.requestWords?.(labels),
      notice: options.overviewNotice,
      ask: options.overviewAsk,
      say: options.overviewSay,
      affiliation: (rows, columns) => options.overviewAffiliation?.(rows, columns) ?? null,
      hover: (id) => this.setHovered(id),
      followLink: (url, text) => this.actions.followLink?.(url, text),
      currentBroadcasts: () => this.actions.currentBroadcasts?.() ?? new Set(),
      currentBroadcastOn: itemID => this.actions.currentBroadcastOn?.(itemID) ?? null,
      effectsByShip: this.actions.effectsByShip,
      bracketOverride: () => this.bracketOverride,
      setBracketOverride: (value) => { this.bracketOverride = value; },
      otherWindows: (from) => [this.overview, ...this.extraOverviews].filter((o) => o !== from),
      tabsEdited: (from) => {
        for (const o of [this.overview, ...this.extraOverviews]) if (o !== from) o.reloadTabs();
        for (const o of [...this.extraOverviews]) if (o.tabCount === 0) this.removeOverviewWindow(o);
      },
      // presetSvc.MoveTab: the tab out of its window into another, or a new one; a window left without tabs closes
      moveTab: (from, tab, to) => {
        const target = to === null ? this.addOverviewWindow(makeOverview) : [this.overview, ...this.extraOverviews].find((o) => o.instanceID === to);
        if (!target) return;
        const t = from.takeTab(tab);
        if (!t) return;
        target.receiveTab(t);
        if (from !== this.overview && from.tabCount === 0) this.removeOverviewWindow(from);
      },
    });
    this.makeOverview = makeOverview;
    this.overview = makeOverview(0);
    this.overview.window.root.classList.add("space-only-window");
    this.layer.appendChild(this.overview.window.root);
    this.layer.appendChild(this.moduleLink.root);
    this.targetBar.word = (label, args) => this.actions.word?.(label, args) ?? null;
    this.targetBar.onWeaponHover = (moduleID) => {
      this.shipHud.highlightModule(moduleID);
      this.moduleLink.hover(moduleID, true);
    };
    // The radial menu: held or right-clicked on a bracket, an overview row or an object in space.
    this.radial.root.classList.add("space-only-window");
    this.layer.appendChild(this.radial.root);
    this.radial.root.style.zIndex = "100000";
    for (const el of [this.selectedEl, this.overview.window.root]) this.raiseOnClick(el);
    // a held left button opens the radial menu; a right-click the context menu (menusvc's, as the client's right-click)
    // CmdOpenRadialMenu held: the radial menu at the press, with no delay (radialMenuSvc's noDelay)
    // (CmdOpenBroadcastRadialMenu held: the broadcast radial, with no delay too)
    const radialNow = () => this.combat?.cmd === "CmdOpenRadialMenu" || this.combat?.cmd === "CmdOpenBroadcastRadialMenu";
    // (the broadcast radial's own mouse button: holdToOpen's broadcast)
    const openRadialFrom = (from: () => RadialFrom) => (id: number, x: number, y: number, button: number, broadcast = false) => (button === 2 && !broadcast ? this.openContext(id, x, y)
      : broadcast || this.combat?.cmd === "CmdOpenBroadcastRadialMenu" ? this.openBroadcastRadial(id, x, y, button) : this.openRadial(id, x, y, button, from()));
    this.targetBar.onRadial = openRadialFrom(() => null);
    this.targetBar.radialNow = radialNow;
    // RadialMenu.UpdateIndicator: the clicked object's ShowRadialMenuIndicator - a bracket's (navigation's, for space,
    // is the bracket's too) or an overview entry's
    const openFromBracket = openRadialFrom(() => "bracket");
    const openFromRow = (el: HTMLElement) => openRadialFrom(() => [this.overview, ...this.extraOverviews].find((o) => o.window.body === el) ?? null);
    const rowID = (_x: number, _y: number, e: Event) => Number((e.target as HTMLElement).closest?.("[data-id]")?.getAttribute("data-id")) || null;
    // The solar system map (CmdToggleSolarSystemMap, F9; the directional scanner's map button), over the park's celestials.
    this.systemMap = new SolarSystemMapWindow({
      celestials: () => (this.snapshot?.entities ?? []).filter((e) => e.groupID !== null && (MARKER_GROUPS.has(e.groupID))),
      ego: () => this.snapshot?.ship?.position ?? null,
      word: (label) => this.actions.word?.(label) ?? null,
      markerName: (itemID) => {
        const entity = this.snapshot?.entities.find((each) => each.itemID === itemID);
        return this.actions.locationName?.(itemID) ?? (entity ? this.nameOf(entity) : "");
      },
      // GetLabelText: GetDisplayText - the location's own name (cfg.evelocations), the type's until it is known - and
      // FmtDist of its distance
      label: (itemID) => {
        const e = this.snapshot?.entities.find((each) => each.itemID === itemID);
        return e ? `${this.actions.locationName?.(itemID) ?? this.nameOf(e)} ${distanceWords(this.distanceTo(e))}` : "";
      },
      primeNames: (itemIDs) => this.actions.primeLocations?.(itemIDs),
      // the probes' places from the park where it has them (live), the scanner's read otherwise
      probes: () => (this.actions.probes?.() ?? []).map((p) => {
        const ball = this.snapshot?.entities.find((e) => e.itemID === p.probeID);
        return ball ? { ...p, pos: [ball.position.x, ball.position.y, ball.position.z] as const } : p;
      }),
      probeLabel: (probeID, distance) => {
        const probeIndex = probeNumber(probeID);
        const name = this.actions.word?.("UI/Inflight/Scanner/ProbeLabel", { probeIndex }) ?? `Probe ${probeIndex}`;
        return distance === null ? name : `${name} ${distanceWords(distance)}`;
      },
      probeMenu: id => this.actions.probeMenu?.(id) ?? [],
      moveProbes: moves => this.actions.moveProbes && this.act("Move probes", () => this.actions.moveProbes!(moves)),
      scanResults: () => this.actions.scanResults?.() ?? [],
      selectedSites: () => this.actions.selectedSites?.() ?? new Set(),
      selectSite: (siteID, multiSelect) => this.actions.selectSite?.(siteID, multiSelect),
      resultLabel: (siteID) => this.actions.resultLabel?.(siteID) ?? siteID,
      resultMenu: (siteID) => this.actions.resultMenu?.(siteID) ?? [],
      // AlignSpaceCameraToViewVector: the space camera put behind the ship along the direction, at its distance
      aimSpaceCamera: (direction) => this.aimSpaceCamera(direction),
      hologramTypes: this.actions.dscanHologramTypes,
      scanShortcutHeld: () => this.dscanKey !== null,
      closed: () => {
        this.dscan?.mapClosed();
        this.closeProbePanel("map");
      },
      scanTowards: (position) => this.scanTowards(position),
      selectMapTarget: () => this.dscan?.setCameraMode(false),
      combatClick: (itemID) => {
        const combat = this.combat?.cmd ?? this.modifierCombat();
        if (!combat) return false;
        this.runCombat(combat, itemID);
        return true;
      },
      // the scan's shape: the d-scan window's angle and range, the way the space camera looks (GetScanDirection)
      dscanCone: () => {
        if (!this.dscan?.isOpen) return null;
        const state = this.dscan.coneState();
        const d = this.camera.getWorldDirection(new THREE.Vector3());
        return { ...state, direction: { x: d.x, y: d.y, z: -d.z } };
      },
    }, this.layer);
    this.scanPanels = new ScannerPanels(this.systemMap.window, () => this.live.hello?.characterID ?? null);
    this.systemMap.window.root.classList.add("space-only-window");
    this.layer.appendChild(this.systemMap.window.root);
    this.raiseOnClick(this.systemMap.window.root);
    // The directional scanner (Alt+D, V), where the page can make the call.
    void typeNames().then((n) => { this.names = n; });
    if (this.actions.coneScan) {
      const coneScan = this.actions.coneScan.bind(this.actions);
      this.dscan = new DScanWindow({
        allowed: () => {
          if (!scanGridReady(this.live.hello, this.live.readyHull.get(), this.snapshot?.ship?.itemID ?? null)) return false;
          if (!directionalScannerSuppressed(this.live.hello?.solarSystemID ?? this.seenSystem)) return true;
          this.toast(this.actions.word?.("UI/InfoWindow/DscanDisabled") || "Directional scanning is disabled in this system.");
          return false;
        },
        scan: (angle, range, [x, y, z]) => coneScan(angle, range, x, y, z),
        direction: () => { const d = this.camera.getWorldDirection(new THREE.Vector3()); return [d.x, d.y, -d.z]; },
        known: (id) => {
          const e = this.snapshot?.entities.find((each) => each.itemID === id) ?? null;
          return { name: e?.name ?? null, distance: e ? this.distanceTo(e) : null };
        },
        typeName: (typeID) => this.names?.types[String(typeID)]?.[0] ?? null,
        groupName: (groupID) => this.names?.groups[String(groupID)]?.[0] ?? null,
        word: (label, args) => this.actions.word?.(label, args) ?? null,
        activePreset: () => this.overview?.activePreset() ?? null,
        presets: () => this.overview?.presetList() ?? [],
        characterID: () => this.live.hello?.characterID ?? null,
        maxRangeMetres: () => this.actions.shipAttribute?.(5796) ?? null,
        openMap: () => this.toggleSystemMap(),
        panels: this.scanPanels,
        showScannerMap: () => this.showScannerMap("directional"),
        raise: el => this.options.windowLayer?.raise(el),
        scanStarted: () => this.systemMap?.scanStarted(),
        scanned: (result) => this.systemMap?.scanEffect(result),
        hoverResult: (typeID) => this.systemMap?.hoverScanResult(typeID),
        combatClick: (itemID) => {
          const combat = this.combat?.cmd ?? this.modifierCombat();
          if (combat && combat !== "CmdSelectTargetItem" && this.snapshot?.entities.some((x) => x.itemID === itemID)) this.runCombat(combat, itemID);
        },
        showInfo: (itemID, typeID) => this.options.showInfo?.(itemID, typeID),
        menu: (itemID, _typeID, x, y) => dispatchEvent(new CustomEvent("companion:open-space-menu", { detail: { itemID, x, y } })),
      }, this.layer);
      this.dscan.window.root.classList.add("space-only-window");
      this.layer.appendChild(this.dscan.window.root);
      this.raiseOnClick(this.dscan.window.root);
    }
    addEventListener("keydown", this.onKey);
    // a panel's MapBtnClicked (the probe scanner's solar system map button): CmdToggleSolarSystemMap
    const toggleMap = () => this.toggleSystemMap();
    addEventListener("companion:toggle-solar-system-map", toggleMap);
    this.unhold.push(() => removeEventListener("companion:toggle-solar-system-map", toggleMap));
    // Entries for on-grid objects reuse the live menu. A destination outside
    // this snapshot falls through to the route marker's map actions.
    const radialFor = (e: Event) => {
      const d = (e as CustomEvent<{ itemID: number; x: number; y: number; entry?: HTMLElement | null;
        button?: number; broadcast?: boolean; onOpen?: (close: () => void) => void }>).detail;
      if (!d || !this.snapshot?.entities.some(item => item.itemID === d.itemID)) return;
      e.preventDefault();
      if (d.broadcast) this.openBroadcastRadial(d.itemID, d.x, d.y, d.button ?? 0);
      else this.openRadial(d.itemID, d.x, d.y, d.button ?? 0, d.entry ?? null);
      d.onOpen?.(() => { if (d.entry && this.radialMarked?.from === d.entry) this.radial.close(); });
    };
    addEventListener("companion:open-space-radial", radialFor);
    this.unhold.push(() => removeEventListener("companion:open-space-radial", radialFor));
    // and its context menu: DroneInSpaceEntry.GetMenu - the window's own entries (Move Drone) with CelestialMenu over the
    // drone, the window's merged into the drone group by menuHierarchy
    const menuFor = (ev: Event) => {
      const d = (ev as CustomEvent<{ itemID: number; itemIDs?: number[]; x: number; y: number; droneExtra?: ContextEntry[]; tail?: (ContextEntry | null)[]; beforeLogoff?: ContextEntry[] }>).detail;
      const e = d ? this.snapshot?.entities.find((x) => x.itemID === d.itemID) : null;
      if (!d || !e) return;
      this.radial.close();
      const ids = (d.itemIDs ?? [d.itemID]).filter((id) => this.snapshot?.entities.some((x) => x.itemID === id));
      this.openEntityMenu(ids.length === 1 ? e : null, d.x, d.y, bays => {
        // a window's own entries after the object's menu, a group of their own (an inventory tree entry's TreeDataInv and
        // TreeViewEntry.GetMenu: Open in new window, then a line and Close)
        let entries = ids.length > 1 ? this.mergedDroneEntries(e, ids, d.droneExtra ?? []) : this.contextEntries(e, d.droneExtra ?? [], bays);
        // a tree entry's own entries that the client sorts ahead of the ship's destructive ones (the ship's cargo entry's Open
        // in new window, before Log Off Safely / Eject / Self-Destruct), a group of their own
        if (d.beforeLogoff?.length) {
          const LAST = new Set(["UI/Inflight/SafeLogoff", "UI/Inflight/EjectFromShip", "UI/Inflight/SelfDestructShipOrPod", "UI/Inflight/AbortSelfDestruct"]);
          const at = entries.findIndex((x) => x !== null && LAST.has(x.path ?? ""));
          const cut = at < 0 ? entries.length : at > 0 && entries[at - 1] === null ? at - 1 : at;
          entries = [...entries.slice(0, cut), null, ...d.beforeLogoff, ...entries.slice(cut)];
        }
        return d.tail?.length ? [...entries, null, ...d.tail] : entries;
      });
    };
    addEventListener("companion:open-space-menu", menuFor);
    // invWindow.OnTreeViewClick / OnTreeViewMouseEnter / OnTreeViewMouseExit: an inventory tree entry of an object in the
    // ballpark (not the station docked at) sets its selected state on a click and its mouse-over state while under the mouse
    const selectFor = (ev: Event) => {
      const { itemID, watchlist, shiftKey } = (ev as CustomEvent<{ itemID: number; watchlist?: boolean; shiftKey?: boolean }>).detail;
      if (this.snapshot?.ship?.itemID !== itemID && !this.snapshot?.entities.some(e => e.itemID === itemID)) return;
      if (watchlist) {
        const command = this.combat?.cmd ?? this.modifierCombat();
        if (command === "CmdLockTargetItem" && this.locked.has(itemID)) {
          this.activeTarget = itemID;
          return;
        }
        if (command && command !== "CmdSelectTargetItem") {
          this.runCombat(command, itemID);
          return;
        }
        if (shiftKey) return;
      }
      this.setSelectedState(itemID);
    };
    const hoverFor = (ev: Event) => { const d = (ev as CustomEvent<{ itemID: number; on: boolean }>).detail; if (d.on) this.setHovered(d.itemID); else if (this.hoveredID === d.itemID) this.setHovered(null); };
    addEventListener("companion:select-space-item", selectFor);
    addEventListener("companion:hover-space-item", hoverFor);
    this.unhold.push(() => { removeEventListener("companion:select-space-item", selectFor); removeEventListener("companion:hover-space-item", hoverFor); });
    this.unhold.push(() => removeEventListener("companion:open-space-menu", menuFor));
    addEventListener("keyup", this.onKeyUp);
    addEventListener("blur", this.onBlur);
    addEventListener("pointerdown", this.onPointer, true);
    let rightDown: [number, number] | null = null;
    let pressedAt: { x: number; y: number } | null = null;
    const pickPointAt = (event: MouseEvent) => {
      pressedAt = null;
      if (this.combat) this.combat.executed = true;
      this.addMovePoint(event);
    };
    const waitingForTarget = () => this.moduleTargetOrders.waitingForClick;
    const cancelAim = () => {
      rightDown = null;
      this.cancelTargetOrder();
      this.abortMoveCommand();
    };
    // InSpaceBracket.OnClick forwards targeting and elevation picks to navigation.
    // A first Q click on a bracket can still approach that object.
    const pickOnBracket = () => !!this.moveCmd && (!!this.moveCmd.aim || this.moveCmd.state > 0);
    this.unhold.push(
      bindPointInput(this.renderer.domElement, () => !!this.moveCmd, pickPointAt, cancelAim, waitingForTarget),
      bindPointInput(this.brackets, pickOnBracket, pickPointAt, cancelAim, waitingForTarget),
      holdToOpen(this.brackets, (x, y, e) => pickOnBracket() || waitingForTarget() ? null : rowID(x, y, e), openFromBracket, true, radialNow),
      // SensorSuiteBracket.TryExpandActionMenu, including rows inside a stack of brackets.
      holdToOpen(this.root, (_x, _y, ev) => {
        if (pickOnBracket() || waitingForTarget()) return null;
        const id = (ev.target as HTMLElement).closest<HTMLElement>(".sensor-site, .bo-site")?.dataset.site;
        return id ? this.sensorEls.get(id) ?? null : null;
      }, (site, x, y, button, broadcast) => {
        if (broadcast || !this.currentSite(site)) return;
        if (button !== 2) return this.openSiteRadial(site, x, y, button);
        const menu = this.siteMenuOf(site);
        if (menu.length) {
          this.radial.close();
          this.contextMenu.open(x, y, menu);
        }
      }, true, radialNow),
      holdToOpen(this.overview.window.body, rowID, openFromRow(this.overview.window.body), true, radialNow),
      holdToOpen(this.renderer.domElement, (x, y) => this.moveCmd || waitingForTarget() ? null : this.pickAt(x, y), openFromBracket, true, radialNow),
    );
    this.holdOverviewRow = (el) => holdToOpen(el, rowID, openFromRow(el), true, radialNow);
    // the overview windows the tabs were moved to before, opened again (OverviewWindow per windowInstanceID)
    for (const id of this.overview.storedWindowIDs()) this.addOverviewWindow(this.makeOverview!, id);
    // Brackets drawn before the client's tables are here are drawn again with the client's icons.
    void loadBrackets().then(() => { this.closeOverlapTooltip(); for (const el of this.bracketEls.values()) el.remove(); this.bracketEls.clear(); });
    this.neocom = this.options.createNeocom?.() ?? new Neocom((id) => (this.options.onNeocom ? this.options.onNeocom(id) : this.toast(`${id[0]!.toUpperCase()}${id.slice(1)} is not on the play page yet.`)), this.options.chatRailEntries);
    this.root.appendChild(this.neocom.root);
    this.renderer.domElement.addEventListener("dblclick", (e) => this.doubleClick(e));
    // a right-click in space (navigation.OnMouseUp, GetMenu): the thing under it (its pick) its CelestialMenu, else the
    // space menu; a right drag is no click
    const drag = this.cameraDrag;
    this.renderer.domElement.addEventListener("pointerdown", e => {
      rightDown = e.button === 2 ? [e.clientX, e.clientY] : null;
      if (this.controls.enabled) drag.start(e);
    });
    this.renderer.domElement.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      // A right click during an effect lookup also cancels a late target
      // request. Active point and module cursors already consumed the click.
      this.cancelTargetOrder();
      const from = rightDown;
      rightDown = null;
      if (drag.usedBoth || drag.draggedRight) return;
      if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 4) return;
      // navigation.GetMenu with CmdGetLocationMenuForNavigation held (IsCombatCommandLoaded): the bookmarks' navigation
      // menu alone (GetBookmarkMenuForNavigation, includeTopLevel False), else NoLocationsFoundForMenu
      if (this.combat?.cmd === "CmdGetLocationMenuForNavigation") {
        const locations = this.actions.locationsMenu?.()[0]?.sub ?? [];
        if (locations.length) { this.radial.close(); this.contextMenu.open(e.clientX, e.clientY, locations); }
        else this.options.overviewSay?.("NoLocationsFoundForMenu", "There are no locations to show.");
        return;
      }
      const id = this.pickAt(e.clientX, e.clientY);
      if (id !== null) this.openContext(id, e.clientX, e.clientY); else this.openSpaceMenu(e.clientX, e.clientY);
    });
    // ExplosionCameraController yields to the primary camera on a left release,
    // left drag, or wheel input over the scene.
    const releaseLook = () => {
      if (this.flightCamera.mode === "orbit" && this.flightCamera.lookingAround && gfx().dynamicCameraMovement)
        this.flightCamera.resetOrbitFov();
      this.flightCamera.center();
    };
    const releaseDrag = () => { drag.stop(); releaseLook(); };
    this.renderer.domElement.addEventListener("pointerup", e => {
      releaseDrag();
      if (e.button === 0) this.endExplosionCamera();
    });
    this.renderer.domElement.addEventListener("lostpointercapture", e => {
      if (drag.continuesAfterMenu(e)) {
        try {
          this.renderer.domElement.setPointerCapture(e.pointerId);
          return;
        } catch { /* Input was released before recapture. */ }
      }
      releaseDrag();
    });
    this.renderer.domElement.addEventListener("pointercancel", releaseDrag);
    window.addEventListener("blur", releaseDrag);
    this.unhold.push(() => window.removeEventListener("blur", releaseDrag));
    this.renderer.domElement.addEventListener("pointermove", e => {
      if (e.buttons & 1) this.endExplosionCamera();
      if (!this.controls.enabled || e.pointerType !== "mouse") return;
      const mode = this.flightCamera.mode, settings = gfx();
      if ((mode === "orbit" && !(e.buttons & 2)) || (mode === "pov" && !(e.buttons & 1))) releaseLook();
      const gesture = drag.move(e, {
        mode, sensitivity: this.controls.rotateSpeed, invertY: settings.cameraInvertY,
        invertZoom: settings.invertCameraZoom, tracking: this.trackedObjective !== null && !this.chasing,
        lookingAround: this.flightCamera.lookingAround, detached: this.flightCamera.tactical.detached,
      });
      if (!gesture) return;
      if (gesture.kind !== "look" && !this.acceptCameraInput()) return;
      switch (gesture.kind) {
        case "look":
          this.flightCamera.freeLook(this.camera, gesture.x, gesture.y, this.controls.target);
          break;
        case "orbit":
          if (!this.controls.enableRotate || e.ctrlKey || e.metaKey || e.shiftKey || this.turningToTrack()) break;
          beginCameraDrag();
          rotateLeft(-gesture.x);
          rotateUp(gesture.y);
          break;
        case "pan":
          if (!this.controls.enablePan || this.snapshot?.ship?.mode === "WARP" ||
              (this.lookAt !== null && this.snapshot?.entities.some(e => e.itemID === this.lookAt && e.mode === "WARP"))) break;
          if (!this.flightCamera.tactical.drag(this.camera, this.controls, gesture.x, gesture.y)) break;
          beginCameraDrag();
          this.lookAt = this.framedLook = null;
          break;
        case "zoom":
          if (!this.controls.enableZoom) break;
          if (gesture.yaw && !this.turningToTrack()) {
            if (mode === "orbit" && this.trackedObjective !== null) this.trackObject(null);
            rotateLeft(-gesture.yaw);
          }
          if (gesture.amount) {
            this.zoomSpace(gesture.amount, e.altKey || gesture.fov, "drag");
            if (e.isTrusted) this.zoomGesture?.(gesture.amount);
          }
          break;
      }
    });
    this.renderer.domElement.addEventListener("wheel", e => {
      if (!e.deltaY) return;
      if (this.endExplosionCamera()) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (!this.controls.enabled || (!this.controls.enableZoom && this.flightCamera.mode !== "pov")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const delta = flightWheelDelta(e, gfx().invertCameraZoom);
      if (this.flightCamera.mode === "pov") {
        this.zoomFirstPerson(delta, true);
      } else {
        this.zoomSpace(delta, e.altKey || (drag.right && this.flightCamera.lookingAround), e);
        if (e.isTrusted) this.zoomGesture?.(delta);
      }
    }, { capture: true, passive: false });
    // a click in space: with a combat command loaded, on the object under it (its pick); else the selection cleared
    // navigation.CheckStartMoveCommand / OnMouseMove / OnMouseExit: the move command started with Approach held and no
    // button down, dropped by a left drag, and on leaving space before its first point
    this.renderer.domElement.addEventListener("pointermove", (e) => {
      this.movePointer = { x: e.clientX, y: e.clientY };
      if (this.combat?.cmd === "CmdApproachItem" && !this.moveCmd && !(e.buttons & 1)) this.startMoveCommand();
      // navigation.OnMouseMove: with the move command on, a left drag (IsMouseDragged: 5 px from the press) aborts it
      // and starts a marquee where the pointer is
      const from = this.lastLeftPress;
      if (this.moveCmd && (e.buttons & 1) && (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) >= 5)) {
        this.abortMoveCommand();
        this.startMarquee(e.clientX, e.clientY, true);
      }
    });
    this.renderer.domElement.addEventListener("pointerleave", () => { if (this.moveCmd?.state === 0 && !this.moveCmd.aim) this.abortMoveCommand(); });
    // baseCameraController.IsMouseDragged: a press that travelled 5 px or more is a drag, not a click
    this.renderer.domElement.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) { this.broadcastOnNothing(e); return; }
      pressedAt = { x: e.clientX, y: e.clientY };
      this.lastLeftPress = pressedAt;
      // navigation.OnMouseDown: the left button with a combat command loaded starts a marquee (the camera not orbited
      // while it is drawn: OnMouseMove passes the camera nothing with a marqueeCont)
      // navigation.TryExpandActionMenu: in a fleet with CmdOpenBroadcastRadialMenu held, a press on nothing opens the
      // broadcast radial for no object (one on an object is holdToOpen's)
      if (this.combat?.cmd === "CmdOpenBroadcastRadialMenu") {
        if (this.actions.inFleet?.() && this.pickAt(e.clientX, e.clientY) === null) this.openBroadcastRadial(null, e.clientX, e.clientY, 0);
        return;
      }
      if (!this.moveCmd && this.combat?.cmd !== "CmdOpenRadialMenu" && (this.combat || this.modifierCombat(false))) this.startMarquee(e.clientX, e.clientY);
    });
    this.renderer.domElement.addEventListener("click", (e) => {
      const from = pressedAt;
      pressedAt = null;
      if (drag.usedBoth) return;
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) >= 5) return;
      // baseCameraController.TryClickSceneObject: the model under the pointer, of no nonTargetableGroups (planet, moon,
      // asteroid belt, cosmic anomaly) - SOUND_ENTRY_SELECT, selected, and TacticalItemClicked (the loaded combat
      // command run on it); a click on nothing selects and clears nothing (OnMouseUp: ResetByFlag(multiSelected) only)
      const id = this.pickAt(e.clientX, e.clientY);
      const group = id === null ? null : this.snapshot?.entities.find((x) => x.itemID === id)?.groupID ?? null;
      if (id === null || (group !== null && [7, 8, 9, 885].includes(group))) return;
      void playUiEvent("msg_ListEntryClick_play");
      this.select(id);
    });
    const resize = () => this.resize();
    addEventListener("resize", resize);
    this.unhold.push(() => removeEventListener("resize", resize));
    const applyMotion = (settings: ReturnType<typeof gfx>) => {
      this.controls.rotateSpeed = this.controls.panSpeed = cameraMultiplier(settings.cameraSensitivity);
    };
    applyMotion(gfx());
    let center = gfx().cameraOffset;
    this.unhold.push(onGfx(settings => {
      applyMotion(settings);
      if (center === settings.cameraOffset) return;
      center = settings.cameraOffset;
      this.updateCameraCenter();
    }));
    if (this.legacyHud) {
      const move = () => {
        this.legacyHud?.placement.resize(neocomSideOffset());
        this.layoutActionPanels();
      };
      addEventListener(NEOCOM_POSITION_CHANGED, move);
      this.unhold.push(() => removeEventListener(NEOCOM_POSITION_CHANGED, move));
    }
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** SelectedItemWnd in compact mode (its caption hidden, the name row in the header, kept). */
  private setSelectedCompact(on: boolean): void {
    this.selectedWin.root.classList.toggle("si-compact", on);
    // _UpdateMinSize: 200 wide in compact mode, else default_minSize 256
    this.selectedWin.setMinWidth(on ? 200 : 256);
    try { localStorage.setItem("companion.ui.selectedItemCompact", on ? "1" : "0"); } catch { /* lasts the page */ }
  }

  /** The new HUD's top alignment followed (the indication moves with the band). */
  private offHudTop: (() => void) | null = null;

  dispose(): void {
    this.setCombatView(false);
    this.speedOrders.cancel();
    this.sensorSweep.reset();
    this.departingSites.clear();
    this.sensorSky.dispose();
    this.routeSky.dispose();
    this.sensorSounds.pointAt(null);
    this.moduleTargetOrders.clear();
    this.moduleLink.hover(null);
    this.rangeHover.clear();
    this.pointerAt = null;
    this.abortMoveCommand();
    this.pendingMoves.clear();
    this.dropTactical();
    this.closeOverlapTooltip();
    this.dscan?.syncGrid(false, true);
    this.selectedSize.disconnect();
    hideTooltipWithin(this.selectedWin.body);
    this.offHudTop?.();
    this.offSensorFilters();
    this.stanceButtons?.dispose();
    this.neocom?.dispose();
    for (const panel of this.jumpBridgePanels.values()) panel.destroy();
    this.jumpBridgePanels.clear();
    // the ambient sound let go with the view (the ship docked, the session gone)
    void this.ambient?.loop?.then((l) => l.stop());
    this.ambient = null;
    for (const audio of this.wormholeAudio.values()) audio.dispose();
    this.wormholeAudio.clear();
    this.clearWormholeCollapses();
    for (const mark of this.marks.values()) {
      releaseCloak(mark);
      this.stopCloakAudio(mark);
      (mark.userData.vortex as ObservatoryVortex | undefined)?.dispose();
      hideMetenoxBeam(mark);
    }
    this.stopped = true;
    if (this.groupWake !== null) clearTimeout(this.groupWake);
    this.clearTemporaryIndication();
    this.travel = null;
    this.modeEl.remove();
    this.renderer.setAnimationLoop(null);
    this.graphics.dispose();
    this.spaceShadows.dispose();
    this.dropReflections();
    this.bloom?.dispose();
    this.exposure.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.shipHud.dispose();
    this.alertVignetteFlash?.cancel();
    this.capsuleFlash?.cancel();
    this.targetBar.dispose();
    this.cancelWarpPreparation();
    this.releaseWarpWind(0);
    this.warpTunnel.dispose();
    this.warpHullLighting?.clear();
    this.wormholeTransit.dispose();
    this.live.fxListeners.delete(this.hearFx);
    this.turretFx.dispose();
    this.mountedBeams.dispose();
    this.tetherFx.dispose();
    this.miningSurvey.dispose();
    this.asteroidModels.dispose();
    this.collectionExplosions.clear();
    this.missileReports.reset();
    this.missileFx.reset();
    this.combatMessage.dispose();
    this.systemMap?.dispose();
    for (const off of this.unhold) off();
    // the windows in the shared layer are the view's to take away
    for (const el of [this.selectedEl, this.overview.window.root, ...this.extraOverviews.map((o) => o.window.root), this.dscan?.window.root, this.radial.root]) el?.remove();
    removeEventListener("keydown", this.onKey);
    removeEventListener("keyup", this.onKeyUp);
    removeEventListener("blur", this.onBlur);
    removeEventListener("pointerdown", this.onPointer, true);
    this.radial.close();
    this.root.remove();
  }

  private trackCameraTasks(record: (event: CameraTaskEvent) => void): void {
    const canvas = this.renderer.domElement;
    const gestures = new CameraTaskGestures(record);
    const input = new AbortController();
    const listener = { signal: input.signal };
    const active = () => this.controls.enabled && !!this.snapshot?.ship;
    canvas.addEventListener("pointerdown", event => {
      if (event.isTrusted && event.pointerType === "mouse" && event.button === 0 && active()) {
        gestures.beginOrbit(this.controls.getAzimuthalAngle());
      }
    }, listener);
    const release = (event: PointerEvent) => {
      if ((event.buttons & 1) === 0 || event.type === "pointercancel") gestures.endOrbit();
    };
    canvas.ownerDocument.addEventListener("pointerup", release, listener);
    canvas.ownerDocument.addEventListener("pointercancel", release, listener);
    window.addEventListener("blur", () => gestures.endOrbit(), listener);
    const cameraChanged = () => {
      if (active()) gestures.moveOrbit(this.controls.getAzimuthalAngle());
      else gestures.endOrbit();
    };
    this.controls.addEventListener("change", cameraChanged);
    this.zoomGesture = (delta) => { if (active()) gestures.zoom(delta); };
    this.unhold.push(() => {
      input.abort();
      this.controls.removeEventListener("change", cameraChanged);
    });
  }

  /** Only manually piloted ships start along the hull's heading. */
  private throttleHeading(ego: NonNullable<Snapshot["ship"]>): (() => Promise<void>) | null {
    if (!needsHeading(ego.mode, this.actions.autopilotOn?.())) return null;
    const holder = this.marks.get(ego.itemID);
    if (!holder) return null;
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion);
    return () => this.actions.gotoDirection(f.x, f.y, -f.z);
  }

  private async setSpeedRatio(ratio: number, source: "gauge" | "max" | "shortcut" = "gauge"): Promise<void> {
    const ego = this.snapshot?.ship;
    const full = source !== "gauge";
    if (!ego || this.actions.controllingStructure?.() || !Number.isFinite(ratio) || (!full && ego.mode === "WARP")) return;
    if (ratio <= 0) { await this.stopShip(); return; }
    const fraction = Math.min(1, ratio);
    await this.act(full ? "Full speed" : "Set speed", async () => {
      const sent = await this.speedOrders.select(fraction, ego.speedFraction, this.throttleHeading(ego),
        speed => this.actions.setSpeedFraction(speed), full);
      if (!sent) return;
      const text = speedChangeText(ego.maxVelocity === null ? null : ego.maxVelocity * fraction,
        source === "shortcut", this.shipHud.wordWith);
      if (full) {
        if (text) this.options.logNotify?.(text);
        this.showTemporaryIndication(this.actions.word?.("UI/Inflight/Messages/ShipFullSpeedHeader") ?? "Full speed", text);
      } else if (text) {
        // The quick message already writes its own notification to the Log.
        if (this.options.customNotify) this.options.customNotify(text);
        else this.toast(text);
      }
    });
  }

  private async stopShip(): Promise<void> {
    if (this.actions.controllingStructure?.()) return;
    await this.act("Stop", async () => {
      if (await this.speedOrders.stop(() => this.actions.stop())) {
        this.options.logNotify?.(this.actions.word?.("UI/Commands/ShipStopping") ?? "Ship stopping.");
        this.showTemporaryIndication(shipStoppingText(this.options.indicationWords?.() ?? {}));
      }
    });
  }

  private clearTemporaryIndication(keepJump = false): void {
    this.temporaryIndication.clear(keepJump);
    this.locationBanner.clear();
    this.captionBlink?.cancel();
  }

  private showTemporaryIndication(header: string, sub = "", sound = true, duration?: number): (() => void) | void {
    const now = performance.now();
    const withdraw = this.temporaryIndication.show({ header, sub }, now, duration);
    if (!withdraw) return;
    this.locationBanner.clear();
    this.captionBlink?.cancel();
    // A command can land between rendered frames. Swap the text before the first pulse.
    this.updateIndication(this.snapshot, now);
    if (!this.shortcutIndication) {
      // IndicationMessageBase.anim_blink_caption, two short pulses on the caption and icon.
      const dim = "drop-shadow(0 0 0 transparent)";
      const light = "drop-shadow(0 0 6px rgba(255, 255, 255, .7))";
      this.captionBlink = this.modeCaption.animate(
        { filter: [dim, light, dim, light, dim, dim], offset: [0, .1, .2, .3, .4, 1] },
        { duration: 500 },
      );
    }
    if (sound) void playUiEvent("ui_radial_select_play");
    return () => {
      if (!withdraw()) return;
      this.captionBlink?.cancel();
      this.updateIndication(this.snapshot, performance.now());
    };
  }

  private captionFor(indication: NonNullable<ReturnType<typeof shipIndication>>, snapshot: Snapshot | null) {
    return flightCaption(indication, id => {
      const entity = snapshot?.entities.find(row => row.itemID === id);
      return entity ? this.nameOf(entity) : null;
    }, this.options.indicationWords?.() ?? {});
  }

  /** Show the order straight away. Keep the ship and its telemetry authoritative. */
  indicateManeuver(order: ShipManeuver, now: FlightNow): (() => void) | void {
    if (this.stopped || !now.shipID) return;
    if (order.mode === "CYNO" && !order.preparing && !order.bridge) {
      this.temporaryIndication.afterJump(now.shipID, order.source, order.systemID,
        cynoHeader(order, this.options.indicationWords?.() ?? {}));
      return;
    }
    if (this.snapshot?.ship?.itemID !== now.shipID ||
        (now.solarSystemID !== null && now.solarSystemID !== this.live.hello?.solarSystemID)) return;
    if (order.mode === "DOCK") {
      this.beginTravel({ kind: "dock", itemID: order.itemID });
      this.actions.dockingAccepted?.();
      void playUiEvent("msg_DockingAccepted_play", undefined, { voice: true });
      return;
    }
    if (order.mode === "CYNO") {
      const header = cynoHeader(order, this.options.indicationWords?.() ?? {});
      return this.showTemporaryIndication(header, "", false, CYNO_INDICATION_MS);
    }
    const indication = maneuverIndication(order);
    if (!indication) return;
    const { header, sub } = this.captionFor(indication, this.snapshot);
    return this.showTemporaryIndication(header, sub, false);
  }

  private cancelWarpPreparation(): void {
    if (!this.warpPreparation) return;
    this.warpPreparation.abort.abort();
    this.warpPreparation = null;
    stopUiSound("warp_ship_init_play");
  }

  /** AudioService.WarpPreparation follows the local ball's alignment, launch and cancellation. */
  private updateWarpPreparation(ship: Snapshot["ship"]): void {
    const preparing = ship?.mode === "WARP" && ship.warp?.preparing;
    const current = this.warpPreparation;
    if (current && (!preparing || ship?.itemID !== current.shipID)) {
      this.cancelWarpPreparation();
      if (ship?.itemID === current.shipID) {
        if (ship.mode === "WARP") void playUiEvent("warp_ship_init_stop", undefined, { playStopCue: true });
        else void playUiEvent("warp_ship_abort_play");
      }
    }
    if (preparing && !this.warpPreparation) {
      const abort = new AbortController();
      this.warpPreparation = { shipID: ship.itemID, abort };
      void playUiEvent("warp_ship_init_play", abort.signal);
      void playUiEvent("msg_WarpDriveActive_play", abort.signal, { voice: true });
    }
  }

  private releaseWarpWind(fadeMs: number): void {
    this.warpWind?.abort();
    this.warpWind = null;
    stopUiSound("ship_warp_wind_play", fadeMs);
  }

  /** The live park owns the warp phase. The session remembers what the pilot asked it to aim at. */
  private keepWarpDestination(ship: Snapshot["ship"]): void {
    const warp = ship?.warp, point = warp?.point;
    if (!ship || !warp || !point) {
      this.namedWarp = null;
      return;
    }
    const samePoint = (candidate: ShipWarp | null | undefined) => candidate?.point?.x === point.x &&
      candidate.point.y === point.y && candidate.point.z === point.z;
    const reported = this.options.flightSnapshot?.()?.ship;
    const destination = reported?.warp;
    if (reported?.itemID === ship.itemID && reported.mode === "WARP" && destination && samePoint(destination) &&
        (destination.destinationID !== null || destination.destinationName || destination.actualPoint)) {
      this.namedWarp = { shipID: ship.itemID, warp: destination };
    }
    const named = this.namedWarp;
    if (named?.shipID === ship.itemID && samePoint(named.warp)) {
      const { destinationID, destinationName, actualPoint } = named.warp;
      ship.warp = { ...warp, destinationID, destinationName, actualPoint };
    } else this.namedWarp = null;
  }

  private beginTravel(notice: TravelIndication): void {
    if (notice.kind === "gate") this.actions.primeLocations?.([notice.system, notice.gate]);
    if (notice.kind === "dock") this.actions.primeLocations?.([notice.itemID]);
    this.locationBanner.clear();
    const now = performance.now();
    this.travel = { notice, logged: false, until: now + 20_000 };
    this.updateIndication(this.snapshot, now);
  }

  private updateIndication(snapshot: Snapshot | null, now: number): void {
    const warning = this.options.collapseWarning?.() ?? null;
    if (warning !== this.lastCollapseWarning) {
      this.lastCollapseWarning = warning;
      this.withdrawCollapse?.();
      this.withdrawCollapse = null;
      if (warning) {
        const message = pocketWarningText(warning.seconds, this.options.indicationWords?.() ?? {});
        this.locationBanner.clear();
        this.captionBlink?.cancel();
        this.withdrawCollapse = this.temporaryIndication.show(message, now, EXPIRATION_INDICATION_MS);
      }
    }
    const temporary = this.temporaryIndication.current(now);
    // A jump can complete while the shortcut or temporary caption is still up.
    // Record the named departure independently, once both location rows arrive.
    if (this.travel && now >= this.travel.until) this.travel = null;
    const travel = this.travel && travelCaption(this.travel.notice,
      id => this.actions.locationName?.(id) ?? this.itemName(id), this.options.indicationWords?.() ?? {});
    if (travel?.log && this.travel && !this.travel.logged) {
      this.travel.logged = true;
      this.options.logNotify?.(travel.log);
    }
    // The park gives the current mode. Only use the session's navigation details for that same manoeuvre.
    const live = snapshot as SpaceSnapshot | null;
    const reported = this.options.flightSnapshot?.() ?? null;
    const ship = live?.ship;
    const details = reported?.ship;
    const flight = live && ship && details && ship.itemID === details.itemID && ship.mode === details.mode && (details.alignTarget || details.warp)
      ? { ...live, ship: { ...ship, alignTarget: ship.alignTarget ?? details.alignTarget, warp: ship.warp?.point ? ship.warp : details.warp ?? ship.warp } }
      : live;
    const bannerUp = this.locationBanner.active && !this.shortcutIndication;
    let text = this.shortcutIndication ?? temporary ?? travel;
    if (!text && !bannerUp) {
      const indication = shipIndication(flight);
      if (indication) text = this.captionFor(indication, snapshot);
    }
    const header = bannerUp ? "" : text?.header ?? "", sub = bannerUp ? "" : text?.sub ?? "";
    if (this.modeHeader.textContent !== header) this.modeHeader.textContent = header;
    const icon = !bannerUp && text === this.shortcutIndication ? this.shortcutIndication?.icon ?? null : null;
    const iconSrc = icon ? clientTexture(icon) : "";
    if (this.modeIcon.getAttribute("src") !== iconSrc) { if (iconSrc) this.modeIcon.src = iconSrc; else this.modeIcon.removeAttribute("src"); }
    this.modeIcon.hidden = !iconSrc;
    if (this.modeSub.textContent !== sub) this.modeSub.textContent = sub;
    const progress = !bannerUp && !this.shortcutIndication && !temporary && !travel ? warpProgress(flight) : null;
    this.modeProgress.hidden = !progress;
    if (progress) this.modeProgressFill.style.transform = `scaleX(${progress})`;
  }

  private updateShipAlerts(ego: Snapshot["ship"], cap: number | null, now: number): void {
    if (this.alertShipID !== (ego?.itemID ?? null)) {
      this.alertShipID = ego?.itemID ?? null;
      this.alertState = initialShipAlertState();
      this.healthSounds.reset();
      this.nextDamageFlash = this.nextCapFlash = 0;
      this.alertVignetteFlash?.cancel();
      this.shipHud.cancelAlerts();
    }
    if (!ego) return;
    const settings = healthNotificationSettings.get();
    const shield = ego.shieldRatio, armor = ego.armorRatio, hull = ego.hullRatio;
    this.healthSounds.ship(shield, armor, hull, cap, settings);
    if (shield != null && armor != null && hull != null &&
        (shield !== this.alertState.oldDamage[0] || armor !== this.alertState.oldDamage[1] || hull !== this.alertState.oldDamage[2])) {
      this.alertState = damageStateChanged(this.alertState, [shield, armor, hull], now, settings);
    }
    if (cap !== null && cap !== this.alertState.oldDamage[CAPACITOR]) {
      this.alertState = capacitorChanged(this.alertState, cap, now, settings);
    }
    if (settings !== this.alertSettings) {
      const startTimes = [...this.alertState.startTimes];
      HEALTH_NOTIFICATIONS.slice(0, CAPACITOR + 1).forEach(({ name }, level) => {
        if (settings[name] !== this.alertSettings[name]) {
          startTimes[level] = isLevelActive(level, this.alertState.oldDamage[level]!, settings) ? now : null;
        }
      });
      this.alertState = { ...this.alertState, startTimes };
      this.alertSettings = settings;
    }
    const level = now >= this.nextDamageFlash ? activeAlertLevel(this.alertState, now, settings) : null;
    if (level !== null) {
      const duration = ALERT_ANIMATION_MS[level]!;
      this.nextDamageFlash = now + duration;
      this.shipHud.flashDamage(level, duration);
      this.alertVignetteFlash = this.alertVignette.animate([{ opacity: 0, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }, { opacity: level === HULL ? 1 : 0.7, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }, { opacity: 0 }], {
        // (ANIM_WAVE: a smoothstep to the peak at half the duration and another back - each segment eased, not the whole)
        duration,
      });
      void playUiEvent(["ui_warning_shield", "ui_warning_armor", "ui_warning_hull"][level]!);
    }
    if (now >= this.nextCapFlash && capacitorAlerting(this.alertState, now)) {
      this.nextCapFlash = now + ALERT_DURATION_MS;
      this.shipHud.flashCapacitor(ALERT_DURATION_MS);
      void playUiEvent("ui_warning_capacitor");
    }
  }

  private panelsHaveTubes = false;
  private effectEdge = 24;
  private targetLane?: ReturnType<typeof flightTargetLane>;
  private flightPanels: FlightPanels = {};
  layoutActionPanels(carrier = this.panelsHaveTubes, top = hudSettingNow("shipuialigntop"), effectEdge = this.effectEdge, panels = this.flightPanels) {
    if (!this.legacyHud) return;
    this.panelsHaveTubes = carrier;
    this.flightPanels = panels;
    this.effectEdge = effectEdge;
    const sides = neocomSideOffset();
    const center = innerWidth / 2 + this.legacyHud.placement.offset.get();
    this.legacyHud.root.style.setProperty("--hud-left-room", (center - sides.left) + "px");
    this.modeEl.style.setProperty("--caption-center", center + "px");
    this.modeEl.style.setProperty("--caption-width", legacyCaptionWidth(innerWidth, center, sides) + "px");
    const bounds = flightPanelDefaults({ width: innerWidth, height: innerHeight, ...sides }, top, carrier, effectEdge, panels);
    this.targetLane = flightTargetLane(innerHeight, top, carrier, bounds, panels);
    this.selectedWin.placeDefault(bounds.selected);
    this.overview.window.placeDefault(bounds.overview);
    return bounds;
  }

  private updateCameraCenter(): void {
    const center = gfx().cameraOffset;
    setSpaceProjection(this.camera, innerWidth, innerHeight, center);
    this.legacyHud?.placement.resize(neocomSideOffset(), center);
    this.layoutActionPanels();
  }

  private resize(): void {
    this.updateCameraCenter();
    this.updateZoomLimits();
    this.renderer.setSize(innerWidth, innerHeight);
    this.bloom?.setSize(innerWidth, innerHeight);
  }

  private starfield(): THREE.Points {
    const n = 4000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos.set([r * Math.cos(t), u, r * Math.sin(t)], i * 3);
      const b = 0.35 + Math.random() * 0.65;
      col.set([b, b * (0.9 + Math.random() * 0.1), b * (0.85 + Math.random() * 0.15)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
    // Far beyond anything on grid; the camera never leaves the ship by more than the zoom allows.
    stars.scale.setScalar(1e12);
    stars.frustumCulled = false;
    stars.renderOrder = -1;
    return stars;
  }

  /**
   * prompt_player_fsd_dialog('Disabled'): the message is of type audio (cfg.GetMessage, read through gridcheck: no title or
   * text, audio msg_Disabled_play) - the client only plays its sound; the page had put up the word Disabled.
   */
  sayDisabled(): void { void playUiEvent("msg_Disabled_play"); }

  private toggleSystemMap(): void {
    if (probeScannerSuppressed(this.live.hello?.solarSystemID ?? this.seenSystem)) {
      this.actions.cannotProbeScan?.();
      return;
    }
    if (this.systemMap?.isOpen) this.systemMap.toggle();
    else this.showScannerMap();
  }

  /** Reopening the host restores its palettes. An explicit scanner command
   * opens its own panel after this call, so only restore the other one here. */
  private showScannerMap(opening?: "probe" | "directional"): boolean {
    const map = this.systemMap, system = this.live.hello?.solarSystemID ?? this.seenSystem;
    if (!map || probeScannerSuppressed(system) || (opening === "directional" && directionalScannerSuppressed(system))) return false;
    if (!map.isOpen) {
      map.open();
      const state = this.scanPanels.layout;
      if (opening !== "probe" && state.probeOpen) this.openProbePanel();
      if (opening !== "directional" && state.directionalOpen && !directionalScannerSuppressed(system)) this.dscan?.open();
    }
    this.focusScannerMap();
    return true;
  }

  focusScannerMap(): void {
    const map = this.systemMap;
    if (!map?.isOpen) return;
    map.window.root.dispatchEvent(new CustomEvent("companion:restore-window"));
    this.options.windowLayer?.raise(map.window.root);
  }

  get probePanelVisible(): boolean {
    return this.scanPanels.has("probe") && !this.scanPanels.map.root.classList.contains("minimized");
  }

  get probeFiltersFocused(): boolean {
    return this.probePanelVisible && !!this.systemMap?.isActive && this.scanPanels.shortcutTarget === "probe";
  }

  /** Toggle the palette alone. Restoring a minimized map leaves both open. */
  toggleOpenProbePanel(): boolean {
    if (!this.scanPanels.has("probe")) return false;
    if (this.probePanelVisible) this.closeProbePanel("close");
    else this.focusScannerMap();
    return true;
  }

  openProbePanel(forceDock = false): boolean {
    if (!this.actions.probePanel || !(forceDock || this.scanPanels.layout.probeEmbedded)) return false;
    if (!this.showScannerMap("probe")) return false;
    if (this.scanPanels.has("probe")) return true;
    const slot = document.createElement("div");
    slot.className = "ps-map-host";
    this.scanPanels.show("probe", slot, {
      caption: this.actions.word?.("UI/Inflight/Scanner/ProbeScanner") || "Probe Scanner",
      description: this.actions.word?.("UI/Inflight/Scanner/Analyze") || "Analyze",
      floatLabel: this.actions.word?.("UI/Inflight/Scanner/OpenInWindow") || "Open in Window",
      closeLabel: this.actions.word?.("/Carbon/UI/Common/Close") || "Close",
      close: () => this.closeProbePanel("close"),
      float: () => {
        this.closeProbePanel("float");
        this.actions.runCommand?.("OpenProbeScanner");
      },
    });
    this.actions.probePanel(slot);
    return true;
  }

  private closeProbePanel(reason: "close" | "float" | "map"): void {
    if (!this.scanPanels.has("probe")) return;
    this.scanPanels.remove("probe", reason);
    this.actions.probePanel?.(null);
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("show");
    clearTimeout((this.toastEl as unknown as { t?: number }).t);
    (this.toastEl as unknown as { t?: number }).t = window.setTimeout(() => this.toastEl.classList.remove("show"), 2600);
  }

  private steeringFocused(target: Element | null) {
    if (this.options.covered?.() || this.options.mapInFront?.() || this.systemMap?.isActive) return false;
    if (!target || target === document.body || target === document.documentElement) return true;
    if (!this.root.contains(target)) return false;
    return !(target instanceof HTMLElement && target.isContentEditable)
      && !target.closest("input,textarea,select,[role=slider],[role=menu],[role=listbox],[role=dialog]");
  }

  private steerFrame(ego: Entity | null): void {
    if (!ego || !this.actions.steerDirection) {
      this.steering.reset();
      return;
    }
    if (this.steering.active && !this.steeringFocused(document.activeElement)) this.steering.clear();
    const axes = this.steering.step((ego.mode ?? "").toUpperCase(), this.live.simNow());
    if (!axes) return;
    const holder = this.marks.get(ego.itemID);
    if (!holder) return;
    const { x, y, z } = steeringDirection(holder.quaternion, axes, this.flightCamera.mode === "pov");
    void this.act("Steer", () => this.actions.steerDirection!(x, y, z));
  }

  private groupWake: ReturnType<typeof setTimeout> | null = null;

  /** Keep only the small grouping button live during its two-second wait.
   * A loaded 3D scene can leave multiple rack refreshes a second apart. */
  private refreshGroupButton(): void {
    if (this.stopped || !this.options.rack?.groupAll) return;
    const state = this.options.rack.groupAll();
    this.shipHud.groupAll.refresh(state);
    if (state && state.readiness <= 0.999 && this.groupWake === null) {
      this.groupWake = setTimeout(() => {
        this.groupWake = null;
        this.refreshGroupButton();
      }, 33);
    }
  }

  private async act(what: string, fn: () => Promise<void>): Promise<void> {
    // A refusal in the words the app gives it (bridge/refusals.ts), as the client puts its own up.
    // One the client has already said in its own way (a dialog) is not said again.
    try { await fn(); } catch (e) { if (!(e as { said?: boolean }).said) this.toast(panelErrorWords(e)); }
  }

  /**
   * The client's double click in space: navigation.OnDblClick (nothing with the move command on) ->
   * ShipOrbitCameraController.OnDblClick (nothing with the right button down or a mouse travel over 6 px) ->
   * cameraUtil.SetShipDirection: fly the way the camera looks through the cursor.
   */
  private doubleClick(e: MouseEvent): void {
    if (this.moveCmd || (e.buttons & 2)) return;
    const from = this.lastLeftPress;
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return;
    this.speedOrders.cancel();
    if (this.flightCamera.mode === "pov") {
      const heading = this.camera.getWorldDirection(new THREE.Vector3());
      void this.act("Move", () => this.actions.gotoDirection(heading.x, heading.y, -heading.z));
      return;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.screenCam);
    const d = ray.ray.direction;
    void this.act("Move", () => this.actions.gotoDirection(d.x, d.y, -d.z));
  }

  private select(itemID: number | null): boolean {
    if (this.dscanKey && itemID !== null) {
      const target = this.snapshot?.entities.find((entity) => entity.itemID === itemID);
      if (target && this.scanTowards(target.position, itemID)) return false;
    }
    // ExecuteCombatCommand: a click on an object while a combat command is loaded runs it on the object
    const combat = itemID !== null ? this.combat?.cmd ?? this.modifierCombat() : null;
    if (combat && combat !== "CmdSelectTargetItem" && itemID !== null) { this.runCombat(combat, itemID); return false; }
    this.setSelectedState(itemID);
    return true;
  }

  /** stateSvc.SetState(itemID, selected, 1): the object selected, with no click's combat command or scan run on it. */
  private setSelectedState(itemID: number | null): void {
    if (itemID !== this.selected && itemID !== null && this.autoTracking &&
        !this.combat && !this.modifierCombat() && !this.dscanKey) {
      this.trackObject(itemID);
    }
    this.selected = itemID;
    this.overlapTip?.querySelectorAll<HTMLElement>(".bo-row[data-id]").forEach(row => {
      row.classList.toggle("bo-selected", Number(row.dataset.id) === itemID);
    });
    this.options.onSelectionChange?.(itemID, this.clickMods.ctrl && performance.now() - this.clickMods.at <= 1000);
    // overviewWindow.OnScrollSelectionChange and inSpaceBracket.OnClick:
    // a selected object becomes the active target when it is already locked.
    if (itemID !== null && this.locked.has(itemID)) this.activeTarget = itemID;
    for (const [id, el] of this.bracketEls) el.classList.toggle("selected", id === itemID);
    this.overview.setSelected(itemID);
    for (const o of this.extraOverviews) o.setSelected(itemID);
    if (itemID !== null && this.moduleTargetOrders.waitingForClick) this.chooseModuleTarget(itemID);
    this.renderSelected();
  }

  selectObjectiveTarget(itemID: number): boolean {
    if (!this.snapshot?.entities.some((entity) => entity.itemID === itemID)) return false;
    return this.select(itemID);
  }

  async playMiningSurvey(results: readonly SurveyResult[], options: ApiOptions): Promise<void> {
    const snapshot = this.snapshot;
    const ship = snapshot?.ship;
    if (!snapshot || !ship || ship.mode === "WARP" || this.stopped) return;
    const liveDetails = this.options.flightSnapshot?.()?.entities ?? [];
    const valueByID = new Map(liveDetails.map(rock => [rock.itemID, rock.oreValuePerM3]));
    const rocks = snapshot.entities.map(rock => ({ ...rock, oreValuePerM3: valueByID.get(rock.itemID) }));
    const targets = miningWaveTargets(rocks, results, ship.position);
    const sounds = miningWaveSounds(targets.flatMap(rock => rock.typeID === null ? [] : [rock.typeID]), options);
    const peakValue = liveDetails.reduce((peak, rock) => Math.max(peak, rock.oreValuePerM3 ?? 0), 0);
    const simNow = this.live.effectSimNow();
    this.miningSurveyUsesSimClock = simNow !== undefined;
    await this.miningSurvey.start(ship.itemID, ship.position, simNow ?? performance.now(), targets, sounds, peakValue);
  }

  clearMiningSurvey(): void {
    this.miningSurvey.clear();
    this.targetBar.clearMiningDepartures();
  }

  private updateMiningBracket(el: HTMLElement, entity: Entity, survey: MiningOverlayState | undefined): void {
    const row = survey?.survey.find(scan => scan.itemID === entity.itemID);
    const show = this.selected === entity.itemID && (entity.categoryID === 25 || entity.groupID === 711 || !!row);
    el.classList.toggle("mining-selected", show);
    if (!show) return;
    const typeID = row?.yieldTypeID ?? entity.typeID;
    let lines: string[] = [];
    if (row && typeID !== null) {
      if (row.remainingQuantity && !this.miningVolumes.has(typeID) && this.options.miningScanFacts) {
        this.miningVolumes.set(typeID, null);
        void this.options.miningScanFacts(typeID).then(facts => this.miningVolumes.set(typeID, facts.get(typeID)?.unitVolume ?? null))
          .catch(() => {});
      }
      const value = this.options.flightSnapshot?.()?.entities.find(item => item.itemID === entity.itemID)?.oreValuePerM3 ?? null;
      lines = miningBracketReadout(row, this.locked.has(entity.itemID), value, this.miningVolumes.get(typeID) ?? null);
      const hit = survey?.surveyProgress.get(entity.itemID)?.extraction;
      if (hit && hit.criticalQuantity > 0 && Date.now() - hit.atMs < 2600) {
        lines.push(`Critical yield +${hit.criticalQuantity.toLocaleString()}`);
      }
    }
    // ExpandedBracketAsteroid (read through gridcheck on a selected Veldspar): at the bracket +118, +60, the diagonal callout
    // line (95 x 65 at -100, -46, 0.5), its grid 8 down - the type's name (TextBody 14 white, shadowed, on panel1CornerTopRight
    // at 0.2), then TextDetail 12 lines at 0.75, each "<b>label</b> value" (white, then HIGHLIGHT's e6e6e6): Distance (the
    // surface distance, FmtDist), and with a survey Value, Total value and Quantity
    let details = el.querySelector<HTMLElement>(".mining-details");
    if (!details) {
      details = document.createElement("div");
      details.className = "mining-details";
      details.innerHTML = `<img class="eb-callout" alt="" src="${clientTexture("res:/UI/Texture/classes/Bracket/callout_line_diagonal.png")}"><div class="eb-grid"><div class="eb-name"></div><div class="eb-lines"></div></div>`;
      el.appendChild(details);
    }
    const name = this.nameOf(entity);
    const nameEl = details.querySelector<HTMLElement>(".eb-name")!;
    if (nameEl.textContent !== name) nameEl.textContent = name;
    const escapeHtml = (t: string) => t.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
    const pair = (label: string, value: string) => `<b>${escapeHtml(label)}</b> <span>${escapeHtml(value)}</span>`;
    const rows = [pair(this.actions.word?.("UI/Common/Distance") ?? "Distance", fmtDistance(this.distanceTo(entity), 1))];
    for (const line of lines) {
      // ExpandedBracketAsteroid._show_critical_hit: the crit_success icon (16) and UI/Mining/CriticalHit in
      // MiningQuantityColor.CRIT_BONUS (DESTINATION_YELLOW), blinking in three times, held 2 s, faded over 0.6 s
      const crit = /^Critical yield \+([0-9,]+)$/.exec(line);
      if (crit) {
        const amount = Number(crit[1]!.replace(/,/g, ""));
        const text = this.actions.word?.("UI/Mining/CriticalHit", { amount }) ?? `Critical Success +${amount.toLocaleString()}`;
        rows.push(`<span class="eb-crit"><span class="eb-crit-icon"></span>${escapeHtml(text)}</span>`);
        continue;
      }
      const m = /^(Total Value|Value|Quantity)\s*(.*)$/.exec(line);
      rows.push(m ? pair(m[1]!, m[2]!) : escapeHtml(line));
    }
    const html = rows.map((r) => `<div class="eb-line">${r}</div>`).join("");
    const linesEl = details.querySelector<HTMLElement>(".eb-lines")!;
    if (linesEl.innerHTML !== html) linesEl.innerHTML = html;
    details.hidden = false;
  }

  private updateMiningHold(survey: MiningOverlayState | undefined, ego: Entity | null,
    width: number, height: number): void {
    const badge = this.miningHoldBracket;
    const holds = survey?.holds;
    const hold = holds?.find(hold => hold.present && hold.key === "ore") ?? holds?.find(hold => hold.present && hold.key === "cargo");
    const capacity = hold?.capacity;
    if (!ego || survey?.surveyAtMs == null || !hold || capacity?.used == null || !capacity.capacity || ego.mode === "WARP") {
      badge.hidden = true;
      return;
    }
    const { minDistance, maxDistance } = this.controls;
    const zoom = Math.pow(THREE.MathUtils.clamp((this.controls.getDistance() - minDistance) / Math.max(1, maxDistance - minDistance), 0, 1), 1 / 9);
    const opacity = Math.max(0, 1 - 30 * Math.max(0, zoom - 0.65) ** 2);
    // OreHoldBracket._update_offset: a transform on the ship's model at shapeEllipsoidCenter + (0, 0, -(zoom + 1) x
    // shapeEllipsoidRadius.z) - behind the hull, whose nose is +z in its own space; the model's origin without one
    let model: THREE.Object3D | null = null;
    this.marks.get(ego.itemID)?.traverse((o) => { if (!model && o.userData && "shapeEllipsoid" in o.userData) model = o; });
    const anchor = new THREE.Vector3();
    const ell = (model as THREE.Object3D | null)?.userData.shapeEllipsoid as { center: number[]; radius: number[] } | null | undefined;
    if (model) {
      const m = model as THREE.Object3D;
      if (ell) anchor.set(ell.center[0] ?? 0, ell.center[1] ?? 0, (ell.center[2] ?? 0) - (zoom + 1) * (ell.radius[2] ?? 0));
      m.updateWorldMatrix(true, false);
      m.localToWorld(anchor);
    }
    const p = anchor.project(this.screenCam);
    // EveProjectBracket: hidden behind the camera (dock off), centred on the projected point otherwise
    badge.hidden = opacity === 0 || p.z >= 1;
    if (badge.hidden) { this.miningHoldUsed = null; return; }
    // update_segments: segment i lit where the ratio passes i / 9, white and the last two WARNING_ORANGE, every one
    // orange when the hold is full; update_label_text: UI/Mining/MiningHoldCapacityPercentage of the hold's name
    // (GetNameForFlag) and int(ratio x 100), orange when full
    const ratio = capacity.used / capacity.capacity;
    const ORANGE = "rgb(243, 144, 88)";
    badge.querySelectorAll<HTMLElement>(".mh-seg").forEach((seg, i) => {
      const lit = ratio > i / 9 || ratio >= 1;
      const colour = ratio >= 1 ? ORANGE : lit ? (i >= 8 ? ORANGE : "#fff") : "transparent";
      if (seg.style.backgroundColor !== colour) seg.style.backgroundColor = colour;
    });
    const holdWords = this.options.indicationWords?.() ?? {};
    const def = hold.key === CARGO_HOLD.bayKey ? CARGO_HOLD : SHIP_HOLDS.find((x) => x.bayKey === hold.key);
    const t = def ? holdWords[def.label] : null;
    const name = typeof t === "string" && t !== "" ? plainText(t) : hold.label;
    const pct = Math.floor(ratio * 100);
    const text = this.actions.word?.("UI/Mining/MiningHoldCapacityPercentage", { hold_name: name, capacity: pct }) ?? `${name} ${pct}%`;
    const label = badge.querySelector<HTMLElement>(".mh-label")!;
    if (label.textContent !== text) label.textContent = text;
    label.style.color = ratio >= 1 ? ORANGE : "";
    // animate_full: an item arriving while the hold is full morphs every segment's glowBrightness 2.0 back to 0.2 over 2 s
    if (ratio >= 1 && this.miningHoldUsed !== null && capacity.used > this.miningHoldUsed) {
      badge.querySelectorAll<HTMLElement>(".mh-seg").forEach((seg) => seg.animate(
        [{ filter: "brightness(2) drop-shadow(0 0 3px currentColor)" }, { filter: "brightness(1) drop-shadow(0 0 0 transparent)" }],
        { duration: 2000, easing: "cubic-bezier(0.3333, 0, 0.6667, 1)" }));
    }
    this.miningHoldUsed = capacity.used;
    badge.style.opacity = String(opacity);
    badge.style.transform = `translate(${Math.round((p.x + 1) * width / 2 - 16)}px, ${Math.round((1 - p.y) * height / 2 - 16)}px)`;
  }

  trackObjectiveTarget(itemID: number): void {
    if (this.selected === itemID) this.trackObject(itemID);
  }

  highlightObjectiveTarget(itemID: number, on: boolean): void {
    if (on) this.highlightedObjective = itemID;
    else if (this.highlightedObjective === itemID) this.highlightedObjective = null;
  }

  canActivateObjectiveTarget(itemID: number): boolean {
    return !this.combat && !this.dscanKey && this.selected === itemID;
  }

  openObjectiveRadial(itemID: number, x: number, y: number): void {
    this.openRadial(itemID, x, y, 0);
  }

  private navigationOrders() {
    const fixed = this.actions.controllingStructure?.() ?? false;
    return navigationOrders(fixed, fixed && !!this.actions.fighterNavigation?.().ids.length);
  }

  private activateSpaceTarget(itemID: number): void {
    if (this.combat || this.dscanKey || this.modifierCombat(false)) return;
    const entity = this.snapshot?.entities.find((each) => each.itemID === itemID);
    if (!entity) return;
    const action = activateCargoTarget(entity, this.distanceTo(entity));
    const open = this.actions.openCargo;
    const { ship, maneuver } = this.navigationOrders();
    if (action === "open" && open) {
      if (!ship) return;
      if (this.objectMenuFor(entity).has(OPEN_CARGO_LABEL)) {
        void this.act("Open Cargo", () => open(itemID));
      }
    } else if (action === "align" && ship) {
      void this.act("Align To", () => this.actions.alignTo(itemID));
    } else if (action === "approach" && maneuver) {
      void this.act("Approach", () => this.actions.approach(itemID));
    }
  }

  objectiveTargetMenu(itemID: number): readonly { title: string; run: () => void }[] {
    const entity = this.snapshot?.entities.find((each) => each.itemID === itemID);
    if (!entity) return [];
    const nearby = this.distanceTo(entity) < 150_000;
    const entries = this.actionsFor(entity).filter((entry) => !entry.disabled && (entry.key !== "warp" || !nearby));
    const cargoIndex = entries.findIndex(entry => entry.key === "cargo");
    if (cargoIndex > 0) entries.unshift(...entries.splice(cargoIndex, 1));
    return entries.map(({ title, run }) => ({ title, run: () => { void this.act(title, run).then(() => this.refreshTargets()); } }));
  }

  private trackingKey(): string {
    return "flight.pilot." + (this.options.overviewPilotID ?? "guest") + ".orbitCameraAutoTracking";
  }

  private toggleAutoTracking(): void {
    this.autoTracking = !this.autoTracking;
    try { localStorage.setItem(this.trackingKey(), String(this.autoTracking)); } catch { /* session setting only */ }
    this.trackObject(this.autoTracking ? this.selected : null);
    this.refreshCameraButton();
    this.toast("Automatic camera tracking " + (this.autoTracking ? "on" : "off"));
  }

  private setFallbackLocation(name: string, security: number | null): void {
    if (this.options.hasInfoPanels) return;
    const header = this.root.querySelector<HTMLElement>(".hud-top-left")!;
    const sec = document.createElement("span");
    sec.className = "sec";
    sec.textContent = security === null ? "" : security.toFixed(1);
    header.querySelector(".system")!.replaceChildren(name, sec);
    header.hidden = false;
  }

  private refreshCameraButton(): void {
    const system = this.live.hello?.solarSystemID ?? this.seenSystem;
    const selected = this.restoreCamera
      ? this.registeredCamera.current(system, this.actions.controllingStructure?.())
      : this.flightCamera.mode;
    this.shipHud.tacticalOverlay.camera = this.gateJump?.returned === false ? "jump" : this.flightCamera.mode;
    if (this.shipHud instanceof ShipHud) {
      this.shipHud.cameraChanged(selected, this.autoTracking, system);
      return;
    }
    const active = cameraChoices.find(choice => choice.mode === this.flightCamera.mode)!;
    const button = this.cameraButton;
    button.dataset.camera = active.mode;
    button.dataset.autoTracking = String(this.autoTracking);
    button.setAttribute("aria-label", "Camera controls");
    button.title = active.name + " · Camera controls";
    const icon = button.querySelector("img");
    if (icon) {
      icon.alt = "";
      icon.width = icon.height = 16;
      icon.src = clientTexture("res:/UI/Texture/eveicon/category_icons/" + active.icon + "_camera_16px.png");
    }
  }

  private showCameras(): void {
    const rect = this.cameraButton.getBoundingClientRect();
    const system = this.live.hello?.solarSystemID ?? this.seenSystem;
    const other = alternateCamerasAllowed(system);
    const label = (text: string, cmd: string) => text + (shortcutOf(cmd) ? "   (" + shortcutOf(cmd) + ")" : "");
    this.contextMenu.open(rect.right, rect.top, [
      ...cameraChoices.map(choice => ({
        label: label(choice.name, choice.command),
        checked: this.flightCamera.mode === choice.mode,
        disabled: lockedOrbit(system) || (choice.mode !== "orbit" && !other) ? "Camera unavailable in this system" : null,
        run: () => this.switchCamera(choice.mode),
      })),
      null,
      { label: label("Automatic tracking", TRACK_COMMAND), checked: this.autoTracking,
        checkbox: true, run: () => this.toggleAutoTracking() },
    ]);
  }

  private acceptCameraInput(): boolean {
    const { transit } = this.flightCamera;
    if (transit.blocksManual(performance.now())) return false;
    transit.stop(this.camera, this.controls.target);
    return true;
  }

  private switchCamera(mode: CameraMode, reason: "select" | "temporary" | "restore" = "select"): void {
    if (this.gateJump && !this.gateJump.returned) return;
    const system = this.live.hello?.solarSystemID ?? this.seenSystem;
    if (reason === "select" && lockedOrbit(system)) return;
    if (mode !== "orbit" && !alternateCamerasAllowed(system)) return;
    this.restoreCamera = reason === "temporary";
    if (!this.restoreCamera && !this.actions.controllingStructure?.()) this.registeredCamera.activate(mode, system);
    if (reason === "restore" && mode === this.flightCamera.mode) {
      this.updateZoomLimits();
      this.refreshCameraButton();
      return;
    }
    this.endExplosionCamera();
    this.stopEntryCamera();
    if (mode === "tactical" && this.flightCamera.mode === "tactical") {
      // CmdSetCameraTactical on the active button looks back at the pilot.
      this.distanceZoom.cancel();
      this.cameraDrag.stop();
      this.focusOn(null);
      return;
    }
    this.distanceZoom.cancel();
    this.undockCam = null;
    this.trackedObjective = null;
    const previous = this.flightCamera.mode;
    const cross = previous !== mode && previous !== "pov" && mode !== "pov";
    const mark = cross && this.lookAt !== null && !this.flightCamera.tactical.detached
      ? this.marks.get(this.lookAt) : null;
    if (!mark) {
      if (mode === "orbit" && this.lookAt !== null) this.framedFor = null;
      this.lookAt = null;
    }
    this.framedLook = this.lookAt;
    this.cameraDrag.stop();
    const radius = this.zoomRadius(this.lookAt ?? this.snapshot?.ship?.itemID);
    this.flightCamera.change(mode, this.camera, this.controls, {
      focus: mark?.position,
      limits: radius === null ? undefined : this.zoomLimits(mode, radius),
      animateAt: cross && reason !== "temporary" && !this.reducedMotion.matches ? performance.now() : undefined,
    });
    this.attitude.root.hidden = mode !== "pov";
    this.refreshCameraButton();
  }

  private orbitOffsets(target: THREE.Vector3 | null, dynamic: boolean, now: number, sim: number, dt: number) {
    const { mode, orbitFraming, orbitTracking, transit } = this.flightCamera;
    if (mode !== "orbit" || this.undockCam || this.entryCam || this.explosionCam || transit.active) {
      orbitFraming.reset();
      return null;
    }
    const ball = this.lookAt === null ? this.snapshot?.ship : this.snapshot?.entities.find(e => e.itemID === this.lookAt);
    const holder = ball && this.marks.get(ball.itemID);
    const subject = ball && holder ? {
      heading: holder.quaternion,
      radius: this.zoomRadius(ball.itemID) ?? ball.radius,
      speed: Math.hypot(ball.velocity.x, ball.velocity.y, ball.velocity.z),
    } : null;
    return orbitFraming.step(this.camera, this.controls, {
      target, chase: this.chasing, subject, dynamic, reducedMotion: this.reducedMotion.matches,
      ramp: orbitTracking.ramp(sim),
    }, now, dt);
  }

  private get chasing(): boolean {
    return this.flightCamera.mode === "orbit" && this.trackedObjective !== null
      && this.trackedObjective === (this.lookAt ?? this.snapshot?.ship?.itemID);
  }

  private turningToTrack(): boolean {
    return this.flightCamera.mode === "orbit" && gfx().dynamicCameraMovement && !this.reducedMotion.matches
      && this.flightCamera.orbitTracking.turning(this.live.effectSimNow() ?? performance.now());
  }

  private trackObject(target: number | HTMLElement | null): void {
    const mode = this.flightCamera.mode;
    if (mode === "pov" || this.gateJump && !this.gateJump.returned) return;
    if (mode === "tactical") {
      const attached = this.flightCamera.tactical.detached ? null : this.lookAt ?? this.snapshot?.ship?.itemID;
      if (target === attached || target === this.trackedObjective) target = null;
    }
    if (target === this.trackedObjective) return;
    this.flightCamera.transit.stop(this.camera, this.controls.target);
    this.endExplosionCamera();
    this.stopEntryCamera();
    this.undockCam = null;
    this.distanceZoom.cancel();
    if (mode === "orbit") {
      this.flightCamera.orbitTracking.begin(this.live.effectSimNow() ?? performance.now());
      if (target !== null && this.trackedObjective === null)
        this.distanceZoom.startTracking(this.camera, this.controls);
    }
    this.trackedObjective = target;
    this.flightCamera.center();
  }

  private aimSpaceCamera(direction: THREE.Vector3): void {
    if (!this.controls.enabled || this.flightCamera.mode === "pov") return;
    this.flightCamera.transit.stop(this.camera, this.controls.target);
    const dist = this.camera.position.distanceTo(this.controls.target);
    if (setCameraDistance(this.camera.position, this.controls.target, direction.clone().negate(), dist)) this.controls.update();
  }

  highlightProbeResult(siteID: string | null): void {
    this.systemMap?.highlightProbeResult(siteID);
  }

  focusProbeResult(siteID: string): void {
    this.systemMap?.focusProbeResult(siteID);
  }

  /** A result row can issue the held D-scan command from either palette. */
  scanTowardsProbeResult(siteID: string): void {
    if (!this.dscanKey || !this.dscan?.isOpen) return;
    const position = probeResultTarget(this.actions.scanResults?.() ?? [], siteID);
    if (position) this.scanTowards(position);
  }

  /** ScanTowardsItem sends the pilot-to-target vector directly, before the camera turns. */
  private scanTowards(position: Entity["position"], target: number | HTMLElement | null = null): boolean {
    const ego = this.snapshot?.ship?.position;
    if (!this.dscanKey || !this.dscan || !ego) return false;
    const direction = new THREE.Vector3(position.x - ego.x, position.y - ego.y, position.z - ego.z);
    if (!direction.lengthSq()) return false;
    this.dscanKey.targeted = true;
    if (this.dscan.scanning) return true;
    direction.normalize();
    void this.dscan.scan([direction.x, direction.y, direction.z]);
    // A map scan steers its own cone. In space the camera keeps following the clicked ball.
    this.trackObject(this.systemMap?.isOpen ? null : target);
    direction.z *= -1;
    this.aimSpaceCamera(direction);
    return true;
  }

  private portalFor(e: Entity) {
    const ship = this.snapshot?.ship;
    if (!ship || e.isSelf || e.isMoribund || (e.categoryID !== 6 && e.kind !== "ship") ||
      !this.live.park?.validState || !this.navigationOrders().ship || !inPortalRange(ship.mode === "WARP", this.distanceTo(e))) return null;
    const pilot = e.characterID || e.ownerID;
    const bridge = pilot && this.options.fleetPortal?.(e.itemID, pilot);
    return bridge && bridge.order.passengerShipID === ship.itemID && bridge.order.originID === this.live.hello?.solarSystemID
      ? bridge : null;
  }

  private portalEntry(e: Entity): ItemAction | null {
    const jump = this.options.jumpThroughFleet;
    const bridge = jump && this.portalFor(e);
    if (!bridge || !jump) return null;
    const { title, order } = bridge;
    return {
      key: "jumpThrough", title, icon: clientTexture("res:/UI/Texture/eveicon/control_icons/jump_to_32px.png"),
      run: async () => {
        // The ship can move out of range or stop bridging with the menu open.
        const live = this.snapshot?.entities.find(x => x.itemID === order.shipID);
        if (!live || !samePortalOrder(order, this.portalFor(live)?.order ?? null)) return;
        await jump(order);
      },
    };
  }

  private wormholeEntry(e: Entity): ItemAction | null {
    const enter = this.actions.enterWormhole;
    if (!enter || e.groupID !== WORMHOLE_GROUP) return null;
    const disabled = this.snapshot?.ship?.mode === "WARP";
    return {
      key: "enterWormhole",
      title: this.actions.word?.(ENTER_WORMHOLE_LABEL) ?? "Enter Wormhole",
      icon: clientTexture("res:/UI/Texture/eveicon/control_icons/jump_to_32px.png"),
      disabled,
      disabledReason: disabled ? this.actions.word?.(IN_WARP_HINT_LABEL) ?? "You are in warp" : undefined,
      run: () => enter(e.itemID),
    };
  }

  private travelFor(e: Entity) {
    const kind = travelKind(e);
    if (!kind) return null;
    const ship = this.snapshot?.ship;
    const warping = ship?.mode === "WARP";
    const warpingToTarget = (ship?.warp?.destinationID ?? this.warpArrival.destinationID) === e.itemID;
    const offer = travelOffer(kind, e, {
      flying: !!ship && this.navigationOrders().ship &&
        (kind !== "bridge" || !!this.options.jumpBridge) && (kind !== "gate" || !!this.actions.activateGate),
      warping, warpingToTarget,
      structureState: kind === "bridge" ? this.live.park.slimItems.get(e.itemID)?.get("state") : undefined,
      shipAllowed: kind === "bridge" && !!e.jumpBridge?.targetSystemID && this.options.bridgeShipAllowed?.(e.typeID, ship?.typeID ?? null),
    });
    const action = TRAVEL[kind];
    const title = this.actions.word?.(action.path) ?? action.label;
    const reason = warping && (kind !== "bridge" || !warpingToTarget)
      ? this.actions.word?.(IN_WARP_HINT_LABEL) ?? "You are in warp" : undefined;
    return { kind, action, title, offer, reason };
  }

  /** The menu, D and the Selected Item button must all recheck the same live
   * endpoint. A structure can disconnect or change its destination mid-click. */
  private async useTravel(e: Entity, expected: keyof typeof TRAVEL): Promise<void> {
    const now = this.snapshot?.entities.find(row => row.itemID === e.itemID);
    if (!now || now.typeID !== e.typeID || now.jumpBridge?.targetSystemID !== e.jumpBridge?.targetSystemID) return;
    const travel = this.travelFor(now);
    if (travel?.kind !== expected || travel.offer !== "ready") return;
    switch (expected) {
      case "dock": return this.actions.dock(now.itemID);
      case "stargate": return this.actions.jump(now.itemID);
      case "gate": return this.actions.activateGate?.(now.itemID, now.typeID);
      case "bridge": {
        const destination = now.jumpBridge?.targetSystemID;
        if (destination) return this.options.jumpBridge?.(now.itemID, destination);
        return;
      }
    }
  }

  /**
   * The Selected Item window's actions in the client's order (inflight/selectedItemWnd.py GetActions,
   * selectedItemConst.ACTIONS_ALWAYS_VISIBLE read from the compiled module: the decompiled source prints its places):
   * Approach, or Align To when the menu offers it; Warp To Within; the thing's own (Dock for a station,
   * Jump for a stargate, Open Cargo for a container); then always Orbit, Keep at Range, Lock or Unlock, Look At and Show Info, and Set as Camera
   * Interest (camera_track).
   */
  // (each button's icon actionConst.ICON_BY_ACTIONID's eveicon at the button's size, as SelectedItemWnd._ApplyButtonSize
  // sets it - not selectedItemConst's older ICON_* paths; read live, g328)
  private actionsFor(e: Entity, available = this.objectMenuFor(e)): ItemAction[] {
    const id = e.itemID;
    const icon = (name: string) => clientTexture(`res:/UI/Texture/eveicon/control_icons/${name}_32px.png`);
    const align = available.has(ACTION.align);
    const out: ItemAction[] = [
      align
        ? { key: "align", title: "Align To", icon: icon("align_to"), run: () => this.actions.alignTo(id) }
        : { key: "approach", title: "Approach", icon: icon("approach"), run: () => this.actions.approach(id) },
      { key: "warp", title: `Warp To Within ${fmtDistance(this.warpRange())}`, icon: icon("warp_to"), run: () => this.actions.warpTo(id, this.warpRange()) },
    ];
    // a drone: Scoop to Drone Bay (selectedItemScoopToDroneBay, ICON_DRONE_RETURN 44_32_1), greyed where the menu has it not (one
    // under the pilot's control, droneCheckers.IsScoopableDrone)
    if (e.categoryID === 18) out.push({ key: "scoop", title: this.actions.word?.("UI/Drones/ScoopDroneToBay") ?? "Scoop to Drone Bay", icon: clientTexture("res:/UI/Texture/eveicon/control_icons/recall_drones_32px.png"),
      run: async () => this.currentObjectMenu(e)?.get("UI/Drones/ScoopDroneToBay")?.run?.() });
    const portal = this.portalEntry(e);
    if (portal) out.push(portal);
    else if (e.categoryID === 6 || e.isSelf) out.push({ key: "board", title: this.actions.word?.("UI/Inflight/BoardShip") ?? "Board Ship", icon: icon("board"), run: async () => this.currentObjectMenu(e)?.get(ACTION.board)?.run?.() });
    if (!e.isSelf && e.typeID && isFlexStructure(e.typeID)) out.push({
      key: "boardStructure", title: this.actions.word?.(ACTION.boardStructure) ?? "Board Structure", icon: icon("board"),
      run: async () => this.currentObjectMenu(e)?.get(ACTION.boardStructure)?.run?.(),
    });
    const travel = this.travelFor(e);
    if (travel) {
      const { kind, title, action, offer, reason } = travel;
      out.push({ key: action.key, title, icon: icon(action.icon), disabled: offer !== "ready",
        disabledReason: reason, run: () => this.useTravel(e, kind) });
    }
    const wormhole = this.wormholeEntry(e);
    if (wormhole) out.push(wormhole);
    const planet = this.planetViewEntry(e);
    if (planet) out.push(planet);
    // Selected Item keeps the mining action disabled when the local map has no point.
    if (e.groupID === 8 && this.actions.warpToMoonMiningPoint) {
      const warpPoint = this.actions.warpToMoonMiningPoint;
      out.push({ key: "moonPoint", title: "Warp to Mining Point", icon: clientTexture("res:/UI/Texture/eveicon/control_icons/warp_to_mining_point_32px.png"), run: () => warpPoint(id, this.warpRange()) });
    }
    // Containers keep their disabled slot. A deployable adds it when its bay becomes available.
    if (this.actions.openCargo && (selectedCargo(e, false) !== "hidden" || available.has(OPEN_CARGO_LABEL))) {
      out.push({ key: "cargo", title: this.actions.word?.(OPEN_CARGO_LABEL) ?? "Open Cargo", icon: clientTexture("res:/UI/Texture/eveicon/control_icons/open_cargo_32px.png"),
        run: async () => this.currentObjectMenu(e)?.get(OPEN_CARGO_LABEL)?.run?.() });
    }
    out.push(
      { key: "orbit", title: "Orbit", icon: icon("orbit"), run: () => this.actions.orbit(id, this.actionDistance("Orbit")) },
      { key: "keep", title: "Keep at Range", icon: icon("keep_at_distance"), run: () => this.actions.keepAtRange(id, this.actionDistance("KeepAtRange")) },
    );
    // ACTIONS_ALWAYS_VISIBLE: Lock Target (Unlock Target, its toggle) always shown, greyed where the menu has neither
    out.push(this.locked.has(id)
      ? { key: "unlock", title: "Unlock Target", icon: icon("target"), run: () => this.unlockTracked(id) }
      : { key: "lock", title: "Lock Target", icon: icon("target"), run: () => this.lockTracked(id) });
    out.push({ key: "look", title: "Look At", icon: icon("look_at"), run: async () => this.focusOn(id) });
    // UI/Inflight/SetAsCameraInterest: the camera tracks it (actionConst: camera_track)
    out.push({ key: "track", title: this.actions.word?.("UI/Inflight/SetAsCameraInterest") ?? "Track", icon: icon("camera_track"),
      run: async () => this.trackObject(id) });
    const showInfo = this.options.showInfo;
    if (showInfo) out.push({ key: "info", title: "Show Info", icon: icon("show_info"), run: async () => showInfo(id, e.typeID ?? null) });
    const drill = this.autoMoonMinerEntry(e);
    if (drill) out.push(drill);
    out.push(...this.metenoxEntries(e));
    // SelectedItemWnd.ReconstructButtons: a button whose entry the object's menu has not now is drawn disabled
    // (MenuHints/NoReasonGiven where no reason is known)
    const PATH: Record<string, string> = {
      approach: ACTION.approach, align: ACTION.align, warp: ACTION.warp, dock: ACTION.dock, board: ACTION.board, boardStructure: ACTION.boardStructure, cargo: OPEN_CARGO_LABEL,
      orbit: ACTION.orbit, keep: ACTION.keep, lock: ACTION.lock, unlock: ACTION.unlock,
      look: "UI/Inflight/LookAtObject", track: "UI/Inflight/SetAsCameraInterest", info: "UI/Commands/ShowInfo",
      scoop: "UI/Drones/ScoopDroneToBay", jumpThrough: THROUGH_PORTAL, moonPoint: "UI/Inflight/WarpToMoonMiningPoint",
    };
    if (travel) PATH[travel.action.key] = travel.action.path;
    // the menu's reasonsWhyNotAvailable the checkers give: IsValidForKeepAtRange (CannotKeepInRange with the group's name:
    // an asteroid, a cloud, a mining drone, a container, a station, a stargate, a wreck) and IsWithinTargettingRange
    // (NotInTargetRange: farther than the ship's maxTargetRange)
    const reasons: Record<string, string | undefined> = {};
    if (keepRestricted(e)) {
      reasons.keep = this.actions.word?.("UI/Menusvc/MenuHints/CannotKeepInRange", { groupName: this.options.groupName?.(e.groupID ?? 0) || this.names?.groups[String(e.groupID)]?.[0] || "" }) ?? undefined;
    }
    // celestialCheckers.IsInteractive (ShipAlreadyPiloted): a ship with a pilot in it cannot be boarded
    // baseCheckers IsYourShip ('UI/Menusvc/MenuHints/IsYourShip'): the movement entries, Board and Lock on the own ship;
    // celestialCheckers AlreadyLookingAtItem: Look At on the thing the camera already looks at (the own ship by default)
    if (e.isSelf) {
      const mine = this.actions.word?.("UI/Menusvc/MenuHints/IsYourShip") ?? "This is your ship";
      for (const k of ["approach", "align", "board", "orbit", "keep", "lock"]) reasons[k] = mine;
    }
    if (!this.flightCamera.tactical.detached && (this.lookAt ?? this.snapshot?.ship?.itemID) === e.itemID) reasons.look = this.actions.word?.("UI/Menusvc/MenuHints/AlreadyLookingAtItem") ?? "Looking at this item";
    if (e.categoryID === 6 && !e.isSelf && (e.isInteractive ?? !!e.characterID)) reasons.board = this.actions.word?.("UI/Menusvc/MenuHints/ShipAlreadyPiloted") ?? "There is already a pilot in this ship";
    const lockRange = this.actions.shipAttribute?.(76) ?? null;
    if (lockRange !== null && this.distanceTo(e) >= lockRange) reasons.lock = this.actions.word?.("UI/Menusvc/MenuHints/NotInTargetRange") ?? undefined;
    // IsPlanetMoonAsteroidBelt (BadGroupForAction, 'You can't do that with <group>'): a planet, moon or belt can be neither
    // orbited, kept at range nor locked - its reason before the others
    // celestialCheckers isInApproachRange / isInOrbitRange (NotInApproachRange / NotInOrbitRange: not nearer than
    // maxApproachDistance, 10,000 km) and NotInWarpRange (nearer than the 150 km a warp needs)
    const range = this.distanceTo(e);
    if (range >= 10_000_000) {
      reasons.approach = this.actions.word?.("UI/Menusvc/MenuHints/NotInApproachRange") ?? reasons.approach;
      reasons.orbit = this.actions.word?.("UI/Menusvc/MenuHints/NotInOrbitRange") ?? reasons.orbit;
    }
    if (e.groupID === 8 && !this.hasMiningPoint(e.itemID)) reasons.moonPoint = this.actions.word?.("UI/Moonmining/MoonHasNoMiningPoint") ?? reasons.moonPoint;
    // (no reason on the Warp button: its action name is 'UI/Inflight/Submenus/WarpToWithin', and the menu files
    // NotInWarpRange under 'UI/Inflight/WarpToWithinDistance' - SelectedItemWnd shows NoReasonGiven; read live, g187)
    if ([7, 8, 9].includes(e.groupID ?? -1)) {
      // (GetGroupNameByGroup: the group's own name - from the space view's name table where the page's resolver has none)
      const groupName = this.options.groupName?.(e.groupID ?? 0) || this.names?.groups[String(e.groupID)]?.[0] || "";
      const bad = this.actions.word?.("UI/Menusvc/MenuHints/BadGroupForAction", { groupName }) ?? undefined;
      if (bad) { reasons.approach = bad; reasons.orbit = bad; reasons.keep = bad; reasons.lock = bad; if (!reasons.look) reasons.look = bad; }
    }
    // SelectedItemButton._GetActionLabel: the menu entry's descriptive text (Orbit (1,000 m), Look at); a disabled
    // button's is its label path's alone (_GetDisabledMenuLabel: Warp to Within)
    const orders = this.navigationOrders();
    return out.map((a) => {
      const needsShip = a.key === "moonPoint" || a.key === "scoop" || a.key === "boardStructure" ||
        (a.key === "board" && !this.inFlexSeat());
      if (!orders.allows(CMD_BY_ACTION[a.key]) || (!orders.ship && needsShip)) {
        return { ...a, disabled: true, disabledReason: "Unavailable while controlling a structure." };
      }
      const path = PATH[a.key];
      if (!path) return a;
      const label = available.get(path)?.label;
      if (label) return { ...a, title: label };
      // _GetMenuEntryData's TOGGLE_ACTIONS: Look At not offered, the menu's Reset Camera (Look At My Ship) in its place - the
      // own ship's, and the thing the camera already looks at
      const reset = a.key === "look" ? available.get("UI/Inflight/ResetCamera")?.label : undefined;
      if (reset) return { key: a.key, icon: a.icon, title: reset, run: async () => this.focusOn(null) };
      if (a.disabled) return a;
      return { ...a, title: (a.key === "moonPoint" ? this.actions.word?.(path, { distance: fmtDistance(0) }) : this.actions.word?.(path)) ?? a.title, disabled: true, disabledReason: a.disabledReason ?? reasons[a.key] ?? this.actions.word?.("UI/Menusvc/MenuHints/NoReasonGiven") ?? "No reason given" };
    });
  }

  private servicesFor(e: Entity, flying: boolean, distance: number) {
    return spaceServices(e, spaceComponentsNow(), {
      flying, distance, ownerID: this.snapshot?.ship?.ownerID ?? null,
      warping: this.snapshot?.ship?.mode === "WARP", slim: this.live.park.slimItems.get(e.itemID),
    });
  }

  /** The label paths of an object's menu now (its entries and their submenus'). */
  private objectMenuFor(e: Entity): ObjectMenu {
    return objectMenu(this.contextEntries(e));
  }

  private currentObjectMenu(e: Entity): ObjectMenu | undefined {
    const current = this.snapshot?.entities.find(row => row.itemID === e.itemID);
    if (!current || current.typeID !== e.typeID || current.isSelf !== e.isSelf || current.jumpBridge?.targetSystemID !== e.jumpBridge?.targetSystemID) return;
    return this.objectMenuFor(current);
  }

  private planetViewEntry(entity: Entity): ItemAction | null {
    const view = this.options.viewPlanet;
    return entity.kind === "planet" && view ? {
      key: "planet", title: this.actions.word?.("UI/PI/Common/ViewInPlanetMode") ?? "View in Planet Mode",
      // actionConst ViewInPlanetMode eveicon.enter_planet_view (the live client's button: selectedItemViewInPlanetMode
      // enter_planet_view_32px, g328 - not selectedItemConst ICON_PLANET_VIEW 77_32_34, which the radial keeps)
      icon: clientTexture("res:/UI/Texture/eveicon/control_icons/enter_planet_view_32px.png"), run: () => view(entity.itemID),
    } : null;
  }

  private inFlexSeat(): boolean {
    const type = this.snapshot?.ship?.typeID;
    return !!type && isFlexStructure(type) && !!this.actions.controllingStructure?.();
  }

  canBoardStructure(id: number, typeID: number): boolean {
    const ship = this.snapshot?.ship, park = this.live.park;
    if (!ship || ship.mode === "WARP" || this.actions.controllingStructure?.() || !park.validState) return false;
    const target = this.snapshot?.entities.find(e => e.itemID === id);
    return !!target && target.categoryID === 65 && !target.isSelf && target.typeID === typeID &&
      park.ballpark.balls.has(id) && canBoardFlex(typeID, park.slimItems.get(id)?.get("state"), this.distanceTo(target));
  }

  canBoardFromStructure(id: number, shipID: number): boolean {
    const ship = this.snapshot?.ship, park = this.live.park;
    if (!ship || ship.itemID !== id || !this.inFlexSeat() || !park.validState ||
        !park.slimItems.has(shipID) || !park.ballpark.balls.has(shipID)) return false;
    const target = this.snapshot?.entities.find(e => e.itemID === shipID);
    return !!target && !target.isMoribund && canBoardInSpace(target, this.distanceTo(target), true, ship.mode === "WARP");
  }

  private metenoxEntries(entity: Entity): ItemAction[] {
    const ship = this.snapshot?.ship;
    if (entity.typeID !== METENOX_TYPE_ID || this.actions.controllingStructure?.() || !ship || ship.mode === "WARP" || ship.itemID === entity.itemID) return [];
    const distance = this.distanceTo(entity);
    const { transferMetenoxFuel, openMoonMaterialBay } = this.options;
    const entries: ItemAction[] = [];
    if (transferMetenoxFuel && distance < METENOX_DEPOSIT_RANGE) entries.push({ key: "transfer-metenox", title: "Access Hangar Transfer",
      icon: clientTexture("res:/UI/Texture/eveicon/control_icons/open_cargo_32px.png"), run: () => transferMetenoxFuel(entity.itemID, ship.itemID) });
    if (openMoonMaterialBay && distance < METENOX_MATERIAL_RANGE) entries.push({ key: "moon-material-bay", title: "Open Moon Material Bay",
      icon: clientTexture("res:/UI/Texture/eveicon/control_icons/retrieve_32px.png"), run: () => openMoonMaterialBay(entity.itemID) });
    return entries;
  }

  private autoMoonMinerEntry(entity: Entity): ItemAction | null {
    const open = this.options.openAutoMoonMiner;
    if (!open || entity.kind !== "structure" || entity.typeID !== METENOX_TYPE_ID || !(Number(entity.ownerID ?? entity.corporationID) > 0)) return null;
    return { key: "moon-drill", title: "Open Moon Drill Details",
      icon: clientTexture("res:/UI/Texture/WindowIcons/moonDrillScheduler.png"), run: () => open(entity.itemID) };
  }

  private renderSelected(): void {
    const e = this.snapshot?.entities.find((x) => x.itemID === this.selected) ?? null;
    const body = this.selectedWin.body;
    if (!e || e.isSelf) {
      if (body.getAttribute("data-sig") !== "none") {
        hideTooltipWithin(body);
        body.setAttribute("data-sig", "none");
        // SetNoContentHint(UI/Inflight/ActiveItem/NoObjectSelected): an EveCaptionMedium at (16, 18), 256 wide, SECONDARY
        const hint = this.actions.word?.("UI/Inflight/ActiveItem/NoObjectSelected") ?? "No Object Selected";
        body.innerHTML = `<div class="si-none"></div>`;
        body.querySelector(".si-none")!.textContent = hint;
      }
      return;
    }
    const dist = this.distanceTo(e);
    const cargoLabel = selectedCargo(e, false) === "hidden" ? "" : this.actions.word?.(OPEN_CARGO_LABEL) ?? "Open Cargo";
    const wormholeLabel = e.groupID === WORMHOLE_GROUP ? this.actions.word?.(ENTER_WORMHOLE_LABEL) ?? "Enter Wormhole" : "";
    const metenoxRange = e.typeID === METENOX_TYPE_ID ? `${dist < METENOX_DEPOSIT_RANGE}:${dist < METENOX_MATERIAL_RANGE}` : "";
    const gateSecurity = e.groupID === 10 ? this.options.systemSecurity?.(e.jumpSystemID ?? 0) ?? null : null;
    const available = this.objectMenuFor(e);
    const availableNow = JSON.stringify([...available].map(([path, entry]) => [path, entry.label]));
    // (the group name too: the buttons' reasons name it - CannotKeepInRange - and the names load after the page)
    const sig = `${this.options.groupName?.(e.groupID ?? 0) ?? ""}:${e.itemID}:${gateSecurity}:${availableNow}:${this.locked.has(e.itemID)}:${dist >= 150_000}:${e.jumpBridge?.targetSystemID ?? ""}:${this.snapshot?.ship?.mode === "WARP"}:${cargoLabel}:${wormholeLabel}:${metenoxRange}:${!!this.actions.controllingStructure?.()}`;
    if (body.getAttribute("data-sig") !== sig) {
      hideTooltipWithin(body);
      body.setAttribute("data-sig", sig);
      // SelectedItemWnd._UpdateSlimItem: its picture, GetSlimItemName with a stargate's destination security after it
      // (_GetJumpExtraText), the surface distance (FmtDist to one place), a pilot's security status (_GetSecurityStatusTex)
      const pilotPortrait = e.characterID && !e.isSelf && !e.isNpc ? this.options.portrait?.(e.characterID) ?? null : null;
      body.innerHTML = `<div class="si-top"><img class="si-icon" alt="">${pilotPortrait ? `<span class="si-char"><img alt="" src="${pilotPortrait}"><img class="si-chat" alt="" src="${clientTexture("res:/UI/Texture/eveicon/system_icons/chat_bubble_16px.png")}"></span>` : ""}<div class="si-labels"><div class="si-name"></div><div class="si-dist"></div><div class="si-sec"></div><div class="si-timer"></div></div></div><div class="si-actions"></div>`;
      const pic = body.querySelector(".si-icon") as HTMLImageElement;
      if (e.typeID !== null) pic.src = `/client-res/type-picture/${e.typeID}/64.png`;
      else pic.style.visibility = "hidden";
      pic.onerror = () => { pic.style.visibility = "hidden"; };
      // CharIcon: a click is Show Info, a right-click the owner's menu (GetMenuForOwner), the chat bubble Start Conversation
      const charEl = body.querySelector<HTMLElement>(".si-char");
      const pilotID = e.characterID ?? null;
      if (charEl && pilotID) {
        const affiliation = { corporationID: e.corporationID ?? null, allianceID: e.allianceID ?? null };
        const chat = charEl.querySelector<HTMLImageElement>(".si-chat")!;
        chat.title = this.actions.word?.("UI/Chat/StartConversation") ?? "Start Conversation";
        chat.addEventListener("click", (ev) => { ev.stopPropagation(); this.options.startConversation?.(pilotID); });
        charEl.addEventListener("click", () => { this.options.pilotMenu?.(pilotID, affiliation)?.sub?.find((x) => x && "info" in x && x.info)?.run?.(); });
        charEl.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const sub = this.options.pilotMenu?.(pilotID, affiliation)?.sub;
          if (sub) this.contextMenu.open(ev.clientX, ev.clientY, sub);
        });
      }
      const nameEl = body.querySelector(".si-name")!;
      nameEl.textContent = this.nameOf(e);
      const jumpSystem = e.jumpSystemID ?? null;
      const security = e.groupID === 10 && jumpSystem !== null ? this.options.systemSecurity?.(jumpSystem) ?? null : null;
      if (security !== null) {
        // eveformat.solar_system_security_status: one place, coloured by its class
        const sec = document.createElement("span");
        sec.style.color = securityStatusColor(shownSecurity(security));
        sec.textContent = shownSecurity(security).toFixed(1);
        nameEl.append(" (", sec, ")");
      }
      const pilotSec = e.characterID ? (e as Entity & { securityStatus?: number | null }).securityStatus ?? 0 : 0;
      body.querySelector(".si-sec")!.textContent = pilotSec ? `${this.actions.word?.("UI/Inflight/ActiveItem/SelectedItemSecurity", { secStatus: pilotSec.toFixed(1) }) ?? `Security Status: ${pilotSec.toFixed(1)}`}` : "";
      const row = body.querySelector(".si-actions")!;
      for (const a of this.actionsFor(e, available)) {
        const b = document.createElement("button");
        b.className = `si-act${a.key === "unlock" ? " on" : ""}`;
        // SelectedItemButton.LoadTooltipPanel: AddLabelShortcut (the action's descriptive text, its command's shortcut),
        // then the disabled hint; pointed from above (POINT_TOP_2)
        // SelectedItemButton.OnMouseEnter: an enabled button plays SOUND_BUTTON_HOVER (ui_button_soft1_play); a disabled one nothing
        b.addEventListener("mouseenter", () => { if (!a.disabledReason) void playUiEvent("ui_button_soft1_play"); });
        b.addEventListener("mouseenter", () => tooltipDue(b, () => showLabelShortcutTooltip(b, a.title, shortcutOf((a.key === "warp" && a.disabledReason ? "" : CMD_BY_ACTION[a.key]) ?? ""), a.disabledReason ? [a.disabledReason] : [], "top", true)));
        b.addEventListener("mouseleave", hideLabelShortcutTooltip);
        b.setAttribute("aria-label", a.title);
        const pointerName = SELECTED_ITEM_POINTER_BY_ACTION[a.key];
        if (pointerName) b.dataset.uiPointer = pointerName;
        b.disabled = a.disabled ?? false;
        b.innerHTML = `<img src="${a.icon}" alt="">`;
        b.addEventListener("click", () => void this.act(a.title, a.run).then(() => this.refreshTargets()));
        // SelectedItemButton.GetMenu edits the pilot's default, even if the target
        // is too close to warp to. It never issues a movement order.
        const kind = distanceAction(a.key);
        const ask = this.actions.askDefaultDistance;
        if (kind && ask) b.addEventListener("contextmenu", ev => {
          ev.preventDefault();
          ev.stopPropagation();
          hideLabelShortcutTooltip();
          this.radial.close();
          const { path, label } = distanceMenu(kind);
          const choose = () => void ask(kind).then(() => this.renderSelected());
          this.contextMenu.open(ev.clientX, ev.clientY, [{
            label: this.actions.word?.(path, { typeName: a.title }) ?? label, path, run: choose,
          }]);
        });
        row.appendChild(b);
      }
      this.sizeSelectedButtons();
    }
    body.querySelector(".si-dist")!.textContent = fmtDistance(dist, 1);
    const timer = body.querySelector(".si-timer")!;
    const timerText = selectedItemTimerText(e, this.live.park.slimItems.get(e.itemID), Date.now(), (label, args) => this.actions.word?.(label, args) ?? null);
    if (timer.textContent !== timerText) timer.textContent = timerText;
  }

  private sizeSelectedButtons(): void {
    const body = this.selectedWin.body;
    const row = body.querySelector<HTMLElement>(".si-actions");
    if (!row || !body.clientWidth || !body.clientHeight) return;
    const { small, gap, inset, above, bottom, icon, short } = selectedItemLayout(body.clientWidth, body.clientHeight, row.children.length);
    row.style.gap = gap + "px";
    row.style.padding = `${above}px ${inset}px ${bottom}px`;
    body.style.setProperty("--si-icon", icon + "px");
    body.classList.toggle("si-text-only", !icon);
    body.classList.toggle("si-short", short);
    if (row.classList.contains("small") === small && row.dataset.sized) return;
    row.dataset.sized = "1";
    row.classList.toggle("small", small);
    for (const img of row.querySelectorAll<HTMLImageElement>(".si-act img")) img.src = img.src.replace(small ? /_32px\.png$/ : /_16px\.png$/, small ? "_16px.png" : "_32px.png");
  }

  private lookAt: number | null = null;
  private trackedObjective: number | HTMLElement | null = null;
  private highlightedObjective: number | null = null;
  private framedLook: number | null = null;
  private framedFor: number | null = null;
  private entryWarped: boolean | null = null;
  private entryConsumed = false;
  private entryCam: { start: number; path: EntryCameraPath; orbitFov: number; orbitMinDistance: number } | null = null;
  private explosionCam: {
    interest: Entity["position"];
    radius: number;
    eye: THREE.Vector3;
    target: THREE.Vector3;
    orbitFov: number;
    globalStart: number | null;
    awaitingStartUntil: number;
    startedAt: number;
    path?: ExplosionCameraPath;
    returning?: { at: number; pilot: THREE.Vector3 };
  } | null = null;

  private focusOn(id: number | null, automatic = false): void {
    if (this.gateJump && !this.gateJump.returned) return;
    if (!automatic && !this.acceptCameraInput()) return;
    if (id !== null) {
      const ship = this.snapshot?.ship;
      const target = id === ship?.itemID ? ship : this.snapshot?.entities.find(e => e.itemID === id);
      const action = lookAtAction(this.flightCamera.mode, ship, target, this.lookAt);
      if (action === "ignore") return;
      if (action === "track") {
        this.flightCamera.resetOrbitFov();
        this.trackObject(id);
        return;
      }
      if (action === "ship") id = null;
    }
    if (this.flightCamera.mode === "pov") {
      if (id === null) return;
      this.switchCamera("orbit");
    }
    this.endExplosionCamera();
    this.stopEntryCamera();
    if (automatic) this.flightCamera.transit.stop(this.camera, this.controls.target);
    this.undockCam = null;
    this.distanceZoom.cancel();
    this.trackedObjective = null;
    this.flightCamera.resetOrbitFov();
    this.flightCamera.requestTacticalFocus();
    this.lookAt = id;
  }

  private refocusForWarp(starting: boolean): void {
    const tracking = this.flightCamera.mode === "tactical" && this.trackedObjective !== null;
    if (this.lookAt !== null || this.flightCamera.tactical.detached || (starting && tracking)) this.focusOn(null, true);
  }

  private beginExplosionCamera(entity: Entity, start: Promise<number | null>): void {
    if (this.flightCamera.mode !== "orbit") this.switchCamera("orbit", "temporary");
    this.flightCamera.transit.stop(this.camera, this.controls.target);
    this.stopEntryCamera();
    this.distanceZoom.cancel();
    this.undockCam = null;
    this.trackedObjective = null;
    const p = entity.position, origin = this.lastOrigin;
    const offset = new THREE.Vector3(p.x - origin.x, p.y - origin.y, origin.z - p.z);
    const cam: NonNullable<SpaceView["explosionCam"]> = {
      interest: p,
      radius: entity.radius,
      eye: this.camera.position.clone().sub(offset),
      target: this.controls.target.clone().sub(offset),
      orbitFov: this.camera.fov,
      globalStart: null,
      awaitingStartUntil: performance.now() + 5_000,
      startedAt: 0,
    };
    this.explosionCam = cam;
    this.lookAt = this.framedLook = null;
    this.controls.enabled = false;
    void start.then(globalStart => {
      if (this.explosionCam !== cam) return;
      if (globalStart === null) this.endExplosionCamera();
      else cam.globalStart = globalStart;
    });
  }

  private endExplosionCamera(): boolean {
    if (!this.explosionCam) return false;
    this.camera.fov = this.explosionCam.orbitFov;
    this.camera.updateProjectionMatrix();
    this.explosionCam = null;
    const pilot = this.snapshot?.ship;
    if (pilot) this.frameShip(pilot.radius, true);
    this.controls.enabled = !this.gateJump || this.gateJump.returned;
    return true;
  }

  private stepExplosionCamera(now: number, dt: number, ego: Snapshot["ship"]): boolean {
    const cam = this.explosionCam;
    if (!cam) return false;
    const settings = gfx();
    if (!ego || !settings.dynamicCameraMovement || !settings.explosionEffectsEnabled ||
        (cam.globalStart === null && now >= cam.awaitingStartUntil)) {
      this.endExplosionCamera();
      return false;
    }

    // Keep the cinematic camera fixed to the scene while the pilot moves the
    // Three.js origin. The path itself is centred on the exploding ball.
    const { interest, globalStart } = cam, origin = ego.position;
    const offset = new THREE.Vector3(interest.x - origin.x, interest.y - origin.y, origin.z - interest.z);
    const simNow = this.live.simNow();
    if (!cam.path && globalStart !== null) {
      cam.startedAt = simNow;
      cam.path = spaceExplosionCamera(cam.eye, cam.target, offset.clone().negate(), cam.radius, ego.radius,
        THREE.MathUtils.degToRad(this.camera.fov), globalStart - simNow) ?? undefined;
      if (!cam.path) {
        this.endExplosionCamera();
        return false;
      }
    }
    const elapsed = simNow - cam.startedAt;
    let eye = cam.eye.clone(), target = cam.target.clone();
    let returned = false;
    if (cam.path) {
      eye = cam.path.eyeAt(elapsed);
      if (elapsed >= cam.path.motionMs) {
        cam.returning ??= { at: now, pilot: offset.clone().negate() };
        const returnElapsed = now - cam.returning.at;
        target = cam.path.targetAt(cam.returning.pilot, returnElapsed);
        returned = returnElapsed >= cam.path.returnMs;
      } else {
        target.set(0, 0, 0);
      }
    }
    const valid = setCameraPose(this.camera.position, this.controls.target, eye.add(offset), target.add(offset));
    if (!valid || returned) {
      this.endExplosionCamera();
      return false;
    }
    this.camera.fov = explosionCameraFov(this.camera.fov, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.controls.target);
    return true;
  }

  private stopEntryCamera(): void {
    this.entryConsumed = true;
    if (!this.entryCam) return;
    this.camera.fov = this.entryCam.orbitFov;
    this.controls.minDistance = this.entryCam.orbitMinDistance;
    this.camera.updateProjectionMatrix();
    this.entryCam = null;
  }

  private stepEntryCamera(now: number, systemID: number | null, snapshot: Snapshot | null): void {
    if (this.lookAt !== null || !gfx().dynamicCameraMovement) { this.stopEntryCamera(); return; }
    if (!this.entryConsumed && this.entryWarped !== null && systemID !== null && snapshot?.ship) {
      const ship = snapshot.ship;
      const toView = ({ x, y, z }: Entity["position"]) => new THREE.Vector3(x, y, -z);
      const mark = this.marks.get(ship.itemID);
      // GetBallWaitForModel and GetBallRadius prefer the installed hull's
      // authored bounding sphere to the Destiny ball radius.
      if (mark?.userData.loadingModel) return;
      this.entryConsumed = true;
      const model = mark?.userData.model as THREE.Object3D | undefined;
      const bound = model?.userData.boundingSphere?.[3];
      const radius = typeof bound === "number" && Number.isFinite(bound) && bound > 0 ? bound : ship.radius * 1.1;
      const nearest = (radius + this.camera.near) * 1.5 * Math.max(1, this.camera.aspect / 1.6) + 2;
      const forward = toView(ship.velocity);
      if (!validCameraPosition(forward) || forward.lengthSq() < 1) {
        forward.set(0, 0, 1);
        if (mark) forward.applyQuaternion(mark.quaternion);
      }
      const planets = snapshot.entities.filter(e => e.kind === "planet").map(e => ({ position: toView(e.position), radius: e.radius }));
      const path = spaceEntryCamera(this.entryWarped, systemID, radius, nearest, toView(ship.position), forward, planets);
      if (path) {
        this.entryCam = { start: now, path, orbitFov: this.camera.fov, orbitMinDistance: this.controls.minDistance };
        this.controls.minDistance = nearest;
      }
    }
    const entry = this.entryCam;
    if (!entry) return;
    const elapsed = now - entry.start;
    const target = this.controls.target;
    const eye = entry.path.eyeAt(elapsed).clampLength(this.controls.minDistance, this.controls.maxDistance).add(target);
    if (setCameraPose(this.camera.position, target, eye, target)) {
      const fov = entryCameraFov(eye.distanceTo(target));
      const handoff = THREE.MathUtils.smoothstep(elapsed, ENTRY_CAMERA_DURATION_MS - 600, ENTRY_CAMERA_DURATION_MS);
      this.camera.fov = THREE.MathUtils.lerp(fov, entry.orbitFov, handoff);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(target);
    }
    if (elapsed >= ENTRY_CAMERA_DURATION_MS) this.stopEntryCamera();
  }

  /**
   * The client's undock camera (ui/camera/undockCamera.py, with its dynamic camera movement on): the eye on the ship's
   * way out, twice its radius ahead, looking back at it as it comes out of the station; then over 30 s it swings a
   * sixth of a turn round and a tenth of a half turn further down, and draws back (zoom 0.48 to 0.65 over the first
   * 24 s), until the pilot takes the camera or it is done.
   */
  private undockCam: { start: number; spherical: THREE.Spherical } | null = null;
  private startUndockCamera(ego: { velocity: { x: number; y: number; z: number }; radius: number }): void {
    const v = new THREE.Vector3(ego.velocity.x, ego.velocity.y, -ego.velocity.z);
    if (!validCameraPosition(v) || v.lengthSq() < 1e-6 || !Number.isFinite(ego.radius)) return;
    const eye = v.normalize().multiplyScalar(2 * Math.max(ego.radius, 10));
    const spherical = new THREE.Spherical().setFromVector3(eye);
    spherical.phi = Math.min(Math.PI - 0.01, spherical.phi + Math.PI / 40);
    this.undockCam = { start: performance.now(), spherical };
  }
  private stepUndockCamera(): void {
    const cam = this.undockCam;
    if (!cam) return;
    const t = (performance.now() - cam.start) / 30000;
    if (t >= 1) { this.undockCam = null; return; }
    const s = cam.spherical;
    const now = new THREE.Spherical(
      s.radius * (1 + (0.65 / 0.48 - 1) * Math.min(1, t / 0.8)),
      Math.min(Math.PI - 0.01, s.phi + (Math.PI / 10) * t),
      s.theta + (Math.PI / 3) * t,
    );
    const eye = this.controls.target.clone().add(new THREE.Vector3().setFromSpherical(now));
    setCameraPose(this.camera.position, this.controls.target, eye, this.controls.target);
  }

  private zoomRadius(id?: number, fallbackRadius?: number): number | null {
    const mark = id == null ? null : this.marks.get(id);
    const ship = this.snapshot?.ship;
    const ball = fallbackRadius ?? mark?.userData.radius ?? (id === ship?.itemID ? ship?.radius : null);
    if (typeof ball !== "number" || !Number.isFinite(ball) || ball < 0) return null;
    const model = mark?.userData.model as THREE.Object3D | undefined;
    return focusRadius(ball, model?.userData.boundingSphere?.[3] ?? model?.userData.radius);
  }

  /** Tactical zoom follows a nearby tracked ball. A planet, moon or remote
   * interest only supplies a bearing, so a wheel or HUD step has no effect. */
  private zoomFocus() {
    const id = this.trackedObjective;
    if (this.flightCamera.mode !== "tactical" || id === null) return this.controls;
    if (typeof id !== "number") {
      const site = this.currentSite(id)?.position, ship = this.snapshot?.ship?.position;
      return ship && site && Math.hypot(site[0] - ship.x, site[1] - ship.y, site[2] - ship.z) <= LOOK_AT_RANGE
        ? this.controls : null;
    }
    const target = this.snapshot?.entities.find(e => e.itemID === id);
    const action = lookAtAction("tactical", this.snapshot?.ship, target, null);
    if (action === "ignore" || action === "track") return null;
    const radius = this.zoomRadius(id);
    if (radius === null) return this.controls;
    const { minDistance, maxDistance } = this.controls;
    return {
      target: this.controls.target, maxDistance,
      minDistance: closestCameraDistance(radius, this.camera.near, this.camera.aspect, maxDistance, minDistance),
    };
  }

  private zoomLimits(mode: CameraMode, radius: number) {
    const system = this.live.hello?.solarSystemID ?? this.seenSystem;
    const maxDistance = cameraRange(system, mode);
    const minDistance = closestCameraDistance(radius, this.camera.near, this.camera.aspect, maxDistance, this.controls.minDistance);
    return { minDistance, maxDistance };
  }

  /** Recalculate without resetting zoom when the model finishes loading,
   * the viewport changes or a camera resumes in a different system. */
  private updateZoomLimits(fallbackRadius?: number): number | null {
    if (this.flightCamera.mode === "pov" || this.flightCamera.tactical.detached || this.entryCam) return null;
    const radius = this.zoomRadius(this.lookAt ?? this.snapshot?.ship?.itemID, fallbackRadius);
    if (radius === null) return null;
    Object.assign(this.controls, this.zoomLimits(this.flightCamera.mode, radius));
    return radius;
  }

  private frameShip(ball: number, keepZoom = false, focusDistance?: number): void {
    const radius = this.updateZoomLimits(ball);
    if (radius === null) return;
    this.distanceZoom.cancel();
    const { minDistance: nearest, maxDistance: farthest } = this.controls;
    const dir = this.camera.position.clone().sub(this.controls.target);
    const validDirection = validCameraPosition(dir) && dir.lengthSq() !== 0;
    const initial = keepZoom && validDirection ? focusDistance ?? dir.length() : initialOrbitDistance(radius, nearest, farthest);
    if (!validDirection) dir.set(-0.5, 0.25, 0.83);
    setCameraDistance(this.camera.position, this.controls.target, dir, THREE.MathUtils.clamp(initial, nearest, farthest));
  }

  private beginJumpCamera(wormholeEndpoint?: number): void {
    if (this.flightCamera.mode !== "orbit") this.switchCamera("orbit", "temporary");
    this.flightCamera.transit.stop(this.camera, this.controls.target);
    this.endExplosionCamera();
    this.stopEntryCamera();
    this.distanceZoom.cancel();
    const eye = this.camera.position, target = this.controls.target;
    // JumpCamera.OnActivated copies the orbit pose only when both points are valid.
    if (!setCameraPose(eye, target, eye, target, MAX_JUMP_CAMERA_COORDINATE)) {
      setCameraPose(eye, target, new THREE.Vector3(-600, 250, 900), new THREE.Vector3());
    }
    const ego = this.snapshot?.ship;
    const now = performance.now();
    this.gateJump = {
      orderedAt: now, arrivedAt: null, returning: null, returned: false,
      origin: ego ? new THREE.Vector3(ego.position.x, ego.position.y, -ego.position.z) : null,
      wormhole: wormholeEndpoint === undefined ? null : {
        endpoint: wormholeEndpoint, oldFov: this.camera.fov, aimFrom: target.clone(), stopSimAt: null,
      },
    };
    this.refreshCameraButton();
    if (wormholeEndpoint !== undefined) {
      const slim = this.live.park.slimItems.get(wormholeEndpoint);
      this.wormholeTransit.begin(now, this.reflectionSky, Number(slim?.get("nebulaType") ?? 0), Number(slim?.get("isDestTriglavian") ?? 0) !== 0);
      void playUiEvent("worldobject_wormhole_travel_play");
    }
    this.undockCam = null;
    this.controls.enabled = false;
  }

  private endJumpCamera(): void {
    if (this.travel?.notice.kind === "gate" || this.travel?.notice.kind === "wormhole") this.travel = null;
    if (this.gateJump?.wormhole) {
      this.camera.fov = this.gateJump.wormhole.oldFov;
      this.camera.updateProjectionMatrix();
      this.wormholeTransit.clear();
    }
    this.gateJump = null;
    this.refreshCameraButton();
    this.controls.enabled = true;
  }

  private clearWormholeCollapses(): void {
    for (const { mark, audio } of this.collapsingWormholes.splice(0)) {
      mark.removeFromParent();
      audio.dispose();
    }
  }

  /** JumpCamera keeps the old view still in space while the ship-relative origin moves. */
  private stepJumpCamera(now: number, ego: Snapshot["ship"], wormholeStopElapsed: number | null): boolean {
    const jump = this.gateJump;
    if (!jump || jump.returned) return false;
    const eye = this.camera.position, target = this.controls.target;
    if (jump.arrivedAt === null && ego) {
      const p = ego.position;
      const origin = new THREE.Vector3(p.x, p.y, -p.z);
      if (validCameraPosition(origin)) {
        if (jump.origin) {
          const shift = jump.origin.clone().sub(origin);
          if (translateCameraPose(eye, target, shift, MAX_JUMP_CAMERA_COORDINATE)) jump.wormhole?.aimFrom.add(shift);
        }
        jump.origin = origin;
      }
      if (jump.wormhole) {
        const aim = this.marks.get(jump.wormhole.endpoint)?.position;
        const ease = THREE.MathUtils.smoothstep(now - jump.orderedAt, 0, WORMHOLE_START_MS);
        if (aim) setCameraPose(eye, target, eye, jump.wormhole.aimFrom.clone().lerp(aim, ease), MAX_JUMP_CAMERA_COORDINATE);
        this.camera.fov = THREE.MathUtils.lerp(jump.wormhole.oldFov, THREE.MathUtils.radToDeg(1), ease);
        this.camera.updateProjectionMatrix();
      }
    } else if (ego) {
      if (jump.wormhole && (wormholeStopElapsed === null || wormholeStopElapsed < WORMHOLE_CAMERA_RETURN_MS)) {
        this.camera.lookAt(target);
        return true;
      }
      // ShipOrbitCamera.OnActivated takes the valid outgoing direction and zoom
      // and moves back to the pilot once its new-system ball is present.
      if (!jump.returning) {
        jump.returning = { startedAt: now, target: target.clone() };
        this.lookAt = this.framedLook = null;
        this.framedFor = ego.itemID;
        this.frameShip(ego.radius, true);
        if (jump.wormhole) {
          this.camera.fov = jump.wormhole.oldFov;
          this.camera.updateProjectionMatrix();
        }
      }
      const elapsed = THREE.MathUtils.clamp((now - jump.returning.startedAt) / 700, 0, 1);
      const nextTarget = jump.returning.target.clone().multiplyScalar(1 - elapsed);
      translateCameraPose(eye, target, nextTarget.sub(target), MAX_JUMP_CAMERA_COORDINATE);
      if (elapsed === 1) {
        jump.returned = true;
        this.refreshCameraButton();
        this.controls.enabled = true;
      }
    }
    this.camera.lookAt(target);
    return true;
  }

  private activeLock(): number | null {
    return this.activeTarget !== null && this.locked.has(this.activeTarget) ? this.activeTarget : null;
  }

  /** Direct presses, a completed lock and a passive targeter all use the
   * same fitted button. Only attempts to start its effect share a guard. */
  private sendModuleOrder(m: HudModule, targetID: number | null, override?: "repeat" | "targetPassively"): Promise<void> {
    const use = () => this.options.rack!.use(m, targetID, override);
    const legacy = this.legacyHud;
    if (!legacy || m.active || m.passive || !m.online) return use();
    return legacy.activations.activate(m.itemID, use);
  }

  private useRackModule(module: HudModule, ctrlRepeat = false): void {
    const rack = this.options.rack;
    if (!rack) return;
    this.checkModuleTargetSession();
    const current = rack.modules().find((each) => each.itemID === module.itemID);
    if (!current) return;
    const input = this.legacyHud?.activations;
    if (input && !this.moduleTargetOrders.waiting(current.itemID)) {
      if (input.pending(current.itemID) || this.moduleTargetOrders.preparing(current.itemID)) return;
      if (!current.active && input.blocked(current.itemID)) return;
    }
    if (this.moduleTargetOrders.cancel(current.itemID)) return;
    // ShipModuleButton.OnClick overrides the saved repeat setting for this
    // activation only. A later OnStateChange for a newly ordered lock does
    // not carry the modifier, so it stays out of moduleTargetOrders.
    const override = ctrlRepeat ? "repeat" : undefined;
    const targetID = this.activeLock();
    if (targetID !== null || current.active || current.passive || !current.online) {
      void this.act(current.name ?? "Module", () => this.sendModuleOrder(current, targetID, override));
      return;
    }

    const resolveTargeting = this.moduleTargetOrders.prepare(current.itemID);
    const prepare = async () => {
      const mode = await rack.targeting(current.itemID).catch(() => null);
      if (this.stopped) return;
      this.checkModuleTargetSession();
      const fitted = rack.modules().find((each) => each.itemID === current.itemID);
      const target = this.activeLock();
      if (!fitted?.online || fitted.active) {
        resolveTargeting(mode, false);
        return;
      }
      if (resolveTargeting(mode, target === null) === "use") await this.sendModuleOrder(fitted, target, override);
    };
    void this.act(current.name ?? "Module", prepare);
  }

  private checkModuleTargetSession(): void {
    const shipID = this.live.hello?.shipID ?? null;
    const systemID = this.live.hello?.solarSystemID ?? null;
    if (this.targetOrderShip === shipID && this.targetOrderSystem === systemID) return;
    this.targetOrderShip = shipID;
    this.targetOrderSystem = systemID;
    this.moduleTargetOrders.clear();
    this.legacyHud?.activations.clear();
    this.lockingIDs.clear();
    this.acquiringTargets.clear();
  }

  /**
   * MarqueeCont: a rectangle from the press to the pointer, FrameThemeColored (FRAME_BORDER1_CORNER3, COLORTYPE_UIHILIGHT
   * at 0.5) over FillThemeColored (FRAME_FILLED_CORNER3 at 0.15). On the release, a press that travelled 5 px or more
   * (IsMarqueeActivated) applies it: navigation.ApplyMarqueeCommands.
   */
  private startMarquee(x0: number, y0: number, dragged = false): void {
    // a modifier-only command (Ctrl lock ...) is the press's: kept from it for the release
    const pressCombat = this.modifierCombat(false);
    const el = document.createElement("div");
    el.className = "space-marquee";
    Object.assign(el.style, { position: "fixed", left: `${x0}px`, top: `${y0}px`, width: "0", height: "0", borderRadius: "3px", pointerEvents: "none", zIndex: "5",
      border: "1px solid color-mix(in srgb, var(--theme-focus, #58A7BF) 50%, transparent)", background: "color-mix(in srgb, var(--theme-focus, #58A7BF) 15%, transparent)", boxSizing: "border-box" });
    this.root.appendChild(el);
    const rect = () => ({ left: Math.min(x0, last.x), top: Math.min(y0, last.y), right: Math.max(x0, last.x), bottom: Math.max(y0, last.y) });
    const last = { x: x0, y: y0 };
    // (a marquee a dragged move command became has travelled already: IsMarqueeActivated counts from the press)
    let travelled = dragged;
    if (dragged) this.controls.enabled = false;
    const move = (e: PointerEvent) => {
      last.x = e.clientX; last.y = e.clientY;
      if (!travelled && Math.hypot(last.x - x0, last.y - y0) >= 5) { travelled = true; this.controls.enabled = false; }
      const r = rect();
      Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
    };
    const up = (e: PointerEvent) => {
      if (e.button !== 0) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      el.remove();
      if (!travelled) return;
      this.controls.enabled = true;
      this.applyMarquee(rect(), this.combat?.cmd ?? pressCombat);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  /**
   * navigation.ApplyMarqueeCommands: the balls whose screen points lie in the rectangle (GetAllSlimItemScreenCoords, in
   * front of the camera; is_interactable_entity), nearest the camera first; the first selected; with the loaded
   * command, more than one and a multiTargetCmd - each of them with a bracket (where any has one), a lock no more
   * than GetNumAdditionalTargetsAllowed (maxLockedTargets less the targets) - else the first alone.
   */
  private applyMarquee(r: { left: number; top: number; right: number; bottom: number }, combat: CombatCommand | null): void {
    const snap = this.snapshot;
    if (!snap) return;
    const cam = this.screenCam, eye = this.camera.position;
    const p = new THREE.Vector3();
    const inside: { id: number; d: number }[] = [];
    for (const e of snap.entities) {
      const m = this.marks.get(e.itemID);
      if (!m) continue;
      m.getWorldPosition(p);
      const d = p.distanceTo(eye);
      const q = p.project(cam);
      if (q.z >= 1) continue;
      const x = ((q.x + 1) / 2) * innerWidth, y = ((1 - q.y) / 2) * innerHeight;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (!isInteractableEntity(e.groupID, e.categoryID)) continue;
      inside.push({ id: e.itemID, d });
    }
    if (!inside.length) return;
    inside.sort((a, b) => a.d - b.d);
    this.setSelectedState(inside[0]!.id);
    if (!combat) return;
    if (inside.length > 1 && MULTI_TARGET_CMDS.includes(combat)) {
      let ids = inside.map((x) => x.id);
      const bracketed = ids.filter((id) => { const b = this.bracketEls.get(id); return !!b && b.style.display !== "none"; });
      if (bracketed.length) ids = bracketed;
      if (combat === "CmdLockTargetItem") ids = ids.slice(0, Math.max(0, Math.trunc((this.actions.shipAttribute?.(192) ?? 0) - this.locked.size)));
      for (const id of ids) this.runCombat(combat, id);
    } else this.runCombat(combat, inside[0]!.id);
  }

  private cancelTargetOrder(): void {
    this.moduleTargetOrders.release(null);
  }

  /** ShipUI.OnMouseEnter hides the lines. TargetMgr still owns the order,
   * including when a selection arrives without a pointer move. */
  private updateTargetingCursor(): void {
    const point = this.pointerAt;
    const overHud = point?.target instanceof Node && this.legacyHud?.root.contains(point.target);
    const hidden = !!overHud || !this.moduleTargetOrders.waitingForClick;
    const cursor = this.targetingCursor;
    if (cursor.hidden !== hidden) cursor.hidden = hidden;
    if (hidden || !point) return;
    cursor.style.setProperty("--x", `${point.x - 1}px`);
    cursor.style.setProperty("--y", `${point.y}px`);
  }

  private chooseModuleTarget(itemID: number): void {
    const entity = this.snapshot?.entities.find((each) => each.itemID === itemID);
    // targetMgr.TryLockTarget and inventorycommon.const.nonTargetableGroups.
    if (!entity || entity.isSelf || [7, 8, 9, 885].includes(entity.groupID ?? -1)) return;
    const rack = this.options.rack!;
    const first = this.moduleTargetOrders.choose(itemID);
    if (!first) return;
    this.updateTargetingCursor();
    if (this.locked.has(itemID)) return;
    if (this.acquiringTargets.has(itemID) || this.lockingIDs.has(itemID)) return;
    if (first.mode === "passive") {
      // LockTargetPassively starts the first module with the target to let its effect create the lock.
      const module = rack.modules().find((each) => each.itemID === first.moduleID);
      this.moduleTargetOrders.cancel(first.moduleID);
      if (module?.online && !module.active) {
        void this.act(module.name ?? "Module", () => this.lockTracked(itemID, () => this.sendModuleOrder(module, itemID, "targetPassively")));
      } else this.moduleTargetOrders.release(itemID);
    } else {
      void this.act("Lock Target", () => this.lockTracked(itemID));
    }
  }

  private finishModuleTargetOrders(modules: HudModule[]): void {
    const ready = this.moduleTargetOrders.takeReady(modules, this.activeLock(), id =>
      this.locked.has(id) && !!this.snapshot?.entities.some(e => e.itemID === id));
    for (const { module, targetID } of ready) {
      void this.act(module.name ?? "Module", () => this.sendModuleOrder(module, targetID));
    }
  }

  /** Observe even acquisitions that fail between two frames. Unlocking an object and
   * locking it again must not fire a pending activation from the first attempt. */
  setTargets(t: Pick<TargetingState, "lockedTargetIDs" | "acquiringTargetIDs" | "lockedByIDs">): void {
    if (this.stopped) return;
    this.checkModuleTargetSession();
    const locked = new Set(t.lockedTargetIDs);
    const now = this.lockNow();
    const acquiring = new Map(t.acquiringTargetIDs.map(id => [
      id, this.lockingIDs.get(id) ?? this.acquiringTargets.get(id) ?? now,
    ]));
    for (const id of this.acquiringTargets.keys()) {
      if (!acquiring.has(id)) this.lockingIDs.delete(id);
    }
    this.moduleTargetOrders.reconcile(this.locked, this.acquiringTargets, locked, acquiring);
    this.locked = locked;
    this.acquiringTargets = acquiring;
    this.targeters = new Set(t.lockedByIDs);
    if (this.activeTarget !== null && !locked.has(this.activeTarget)) this.activeTarget = null;
    for (const [id, el] of this.bracketEls) {
      el.classList.toggle("locked", locked.has(id));
      el.classList.toggle("targeting-me", this.targeters.has(id));
      el.classList.toggle("attacking-me", this.attackers.has(id));
      el.classList.toggle("fleet-member", this.isFleetMemberShip(id));
    }
    this.renderSelected();
  }

  /** The standalone viewer has no targeting store. */
  private async refreshTargets(): Promise<void> {
    if (!this.actions.targets) return;
    try {
      const t = await this.actions.targets();
      this.setTargets({ lockedTargetIDs: t.targetIDs, acquiringTargetIDs: t.acquiringIDs ?? [], lockedByIDs: t.targeterIDs });
    } catch { /* the next poll tries again */ }
  }

  private pollTargets(): void {
    const tick = () => { if (this.stopped) return; void this.refreshTargets().finally(() => setTimeout(tick, 1000)); };
    tick();
  }

  /** The client's in-space combat notification (message.py CombatMessage: the lines at the top of the middle). */
  readonly combatMessage: CombatMessage;
  /** Keep hit flashes and the combat caption together. The store and log
   * still receive the authoritative damage immediately. */
  reportDamage(entry: DamageEvent): Promise<boolean> | undefined {
    const group = entry.weaponTypeID && this.names?.types[entry.weaponTypeID]?.[1];
    const category = group && this.names?.groups[group]?.[1];
    const kind = category && group && gfx().missilesEnabled ? kindOf(category, group) : null;
    const wait = this.missileReports.wait(this.snapshot?.ship?.itemID ?? null, entry, kind, performance.now());
    if (wait) void wait.then(show => { if (show && !this.stopped) this.showDamage(entry); });
    else this.showDamage(entry);
    return wait;
  }

  private showDamage(entry: DamageEvent): void {
    const attacker = this.damageDealers.record(entry, this.live.effectSimNow() ?? this.live.simNow());
    if (attacker && this.biggestDamageDealers.includes(attacker)) {
      const hit = this.bracketEls.get(attacker)?.querySelector<HTMLElement>(".t-hit");
      const base = Number(hit?.dataset.base ?? 0);
      hit?.animate([{ opacity: base + 0.05 }, { opacity: base }], { duration: 750 });
    }
    // TargetInBar.OnDamageMessage: our hit on a locked target blinks its entry (DoBlink)
    if (entry.direction === "dealt" && entry.otherPartyID !== null && entry.amount > 0) this.targetBar.blinkTarget(entry.otherPartyID);
    const own = this.snapshot?.ship?.itemID ?? null;
    if (own !== null && entry.routing) this.turretFx.damageMessage(own, entry.routing, entry.weaponTypeID ?? null, entry.quality ?? null);
  }
  /**
   * The balls' impact overlays (impactOverlay.ts): each one's damage state from the park's (michelle's, extrapolated:
   * spaceObject._OnDamageState, a missing value nought; none before the first), then its frame - its holes' debris sent
   * with the ball's velocity, the count by its diameter on the screen in pixels (the client's render priority).
   */
  private stepImpacts(dt: number): void {
    // the defensive modules' repeats (ImpactEffect.Repeat: on again for the cycle), and their end (Stop: off)
    const now = performance.now();
    for (const [key, a] of this.impactAnimations) {
      const impact = this.marks.get(a.ship)?.userData.impact as ImpactOverlay | undefined;
      if (now >= a.until) { impact?.setImpactAnimation(a.name, false, a.cycle / 1000); this.impactAnimations.delete(key); continue; }
      if (now >= a.next) { a.next += a.cycle; impact?.setImpactAnimation(a.name, true, a.cycle / 1000); }
    }
    const byID = new Map((this.snapshot?.entities ?? []).map(e => [e.itemID, e]));
    const pixelsPerRadian = innerHeight * this.camera.projectionMatrix.elements[5]! / 2;
    const camAt = this.camera.getWorldPosition(new THREE.Vector3());
    for (const [id, mark] of this.marks) {
      const impact = mark.userData.impact as ImpactOverlay | undefined;
      const e = byID.get(id);
      if (!e) continue;
      if (e.shieldRatio != null || e.armorRatio != null || e.hullRatio != null) {
        // SetImpactDamageState supplies the remaining shield fraction to the native controller.
        setControllerVariable(mark, "ShieldDamage", e.shieldRatio ?? 0);
        impact?.setDamageState(e.shieldRatio ?? 0, e.armorRatio ?? 0, e.hullRatio ?? 0);
      }
      if (!impact) continue;
      const distance = Math.max(1, mark.getWorldPosition(new THREE.Vector3()).distanceTo(camAt));
      impact.update(dt, this.scene, new THREE.Vector3(e.velocity.x, e.velocity.y, -e.velocity.z), (2 * e.radius * pixelsPerRadian) / distance);
      // the lights' flicker below 90 % hull
      setActivationStrength(mark, impact.activationStrength(performance.now() / 1000));
    }
  }
  /**
   * The missile balls (kind "missile") to the missiles' drawing: each ball's place and velocity in three's space, its
   * top speed (the ball's own: the overview's row has none for a missile), its target (the ball's followId) and its slim item's sourceShipID and launchModules (missile.py LoadModel).
   */
  private stepMissiles(origin: { x: number; y: number; z: number }, moved: THREE.Vector3, dt: number): void {
    const { ballpark, slimItems } = this.live.park;
    const balls = this.live.missileFrames.take(performance.now(), this.snapshot?.entities ?? [], ballpark.balls, slimItems)
      .map(shot => ({
        ...shot,
        position: new THREE.Vector3(shot.position.x - origin.x, shot.position.y - origin.y, -(shot.position.z - origin.z)),
        velocity: new THREE.Vector3(shot.velocity.x, shot.velocity.y, -shot.velocity.z),
      }));
    this.missileFx.onShake = (magnitude, at) => { if (gfx().cameraShakeEnabled) this.shake.shake(magnitude, at, this.camera.getWorldPosition(new THREE.Vector3())); };
    if (!balls.length && !this.missileFx.active) return;
    const byID = new Map((this.snapshot?.entities ?? []).map((e) => [e.itemID, e]));
    this.missileFx.update({
      balls, origin, shift: moved, dt, scene: this.scene, sun: this.sunDir, aspect: innerWidth / Math.max(1, innerHeight),
      camera: this.camera, width: this.renderer.domElement.width,
      muzzleOf: (ship, moduleID, shot, target) => this.muzzleOf(ship, moduleID, shot, target, origin),
      target: (id) => {
        const place = this.placeOf(id, origin);
        if (!place) return null;
        return { position: place.clone(), radius: byID.get(id)?.radius ?? this.gone.get(id)?.radius ?? 0, impact: (this.marks.get(id)?.userData.impact as ImpactOverlay | undefined) ?? null };
      },
      velocityOf: (id) => { const e = byID.get(id); return e ? new THREE.Vector3(e.velocity.x, e.velocity.y, -e.velocity.z) : null; },
    });
  }
  /**
   * A ship's turrets (turretModel.ts, turretSet.py FitTurrets): its slim item's modules (itemID, typeID, flagID: the
   * active ship's too - the same list its fitting gives), each a set at its slot; an NPC's hull with none its
   * gfxTurretID's set, one per locator group (the turret route answers a hull type with its gfxTurretID's graphic).
   * Fitted again when the slim item's list changes (OnSlimItemChange); a module with no turret graphic is passed by.
   */
  private fitTurrets(itemID: number, holder: THREE.Object3D): void {
    const model = holder.userData.model as THREE.Object3D | undefined;
    if (!model) return;
    const park = this.live.park as unknown as { slimItems?: Map<number, Map<string, unknown>> };
    const slim = park.slimItems?.get(itemID);
    const raw = slim?.get("modules") as { items?: unknown[] } | unknown[] | undefined;
    const rows = (Array.isArray(raw) ? raw : raw?.items ?? []) as unknown[];
    const modules = rows.map((r) => { const t = (Array.isArray(r) ? r : (r as { items?: unknown[] })?.items ?? []) as unknown[]; return { moduleID: Number(t[0]), typeID: Number(t[1]), flagID: Number(t[2]) }; })
      .filter((m) => m.typeID > 0);
    const signature = modules.map((m) => `${m.typeID}:${m.flagID}`).join(",") || `hull:${Number(slim?.get("typeID") ?? 0)}`;
    if (holder.userData.turretSignature === signature) return;
    holder.userData.turretSignature = signature;
    const data = model.userData as HullTurretData & { faction?: string | null; turretPrimary?: HullTurretData["primary"] };
    const hull: HullTurretData = { turretLocators: data.turretLocators ?? [], primary: data.turretPrimary ?? null };
    if (!hull.turretLocators.length) return;
    void (async () => {
      let fits: TurretFit[] = modules.map((m) => ({ typeID: m.typeID, slot: slotOfFlag(m.flagID), count: 1, moduleID: m.moduleID }));
      if (!fits.length) {
        // FitTurrets for a ship without modules: its type's gfxTurretID, a set for each locator group
        const hullType = Number(slim?.get("typeID") ?? 0);
        const info = hullType ? await turretModelInfo(hullType) : null;
        const count = info ? turretSetCount(hull, info) : 0;
        // (a drone: Drone.py FitHardpoints - the turret its group and race give it, kept as modules[droneID], so its
        // shots, its own OnSpecialFX, fire from it; the turret route answers a drone type with that turret)
        const drone = Number(slim?.get("categoryID") ?? 0) === 18;
        if (count) fits = [{ typeID: hullType, slot: -1, count: drone ? 1 : count, moduleID: drone ? itemID : null }];
      }
      const group = await buildTurrets(hull, fits, data.faction ?? null);
      if (holder.userData.model !== model || holder.userData.turretSignature !== signature) return;
      const old = model.getObjectByName("turrets");
      if (old) model.remove(old);
      if (group) model.add(group);
      this.namedCache.delete(model);
    })().catch((e) => console.warn("turrets", e));
  }
  /**
   * The turrets' aiming: each rig toward the target its module is working on (OnSpecialFX under way, turretFx.aimTarget;
   * an NPC's - its rigs have no module - any of its ship's), the tracking influence fading in and out over a second.
   */
  private stepTurrets(origin: { x: number; y: number; z: number }, dt: number): void {
    const byID = new Map((this.snapshot?.entities ?? []).map((e) => [e.itemID, e]));
    for (const [shipID, mark] of this.marks) {
      const model = mark.userData.model as THREE.Object3D | undefined;
      const group = model ? this.named(model, "turrets") : undefined;
      const sets = group?.userData.sets as { state: TurretSetState; moduleID: number | null }[] | undefined;
      if (!sets?.length) {
        delete mark.userData.activeTurretCount;
        continue;
      }
      let activeTurretCount = 0;
      // turretSet.py: online at fitting (EnterStateIdle); a warp packs them (EnterWarp / ExitWarp); a target being
      // worked on aims them (TakeAim: EnterStateTargeting), none sends them back to idle (StopShooting)
      const warping = byID.get(shipID)?.mode === "WARP";
      // turret.py OnChargeBeingLoadedToModule: the pilot's own ship's modules being loaded play Reload
      const reloads = shipID === this.snapshot?.ship?.itemID ? this.options.reloads?.() ?? null : null;
      for (const { state: set, moduleID } of sets) {
        const target = this.turretFx.aimTarget(shipID, moduleID);
        const reload = moduleID !== null ? reloads?.[moduleID] : undefined;
        if (reload && reload.startedAtMs > ((set as { reloadSeen?: number }).reloadSeen ?? 0)) {
          (set as { reloadSeen?: number }).reloadSeen = reload.startedAtMs;
          if (set.state !== "invalid") set.enterReloading();
        }
        if (set.state === "invalid") set.enterIdle();
        if (warping) set.enterDeactive();
        else if (set.state === "deactive") set.enterIdle();
        else if (set.state === "reloading" && performance.now() < set.reloadUntil) { /* the Reload plays out */ }
        else if (target !== null && (set.state === "idle" || set.state === "reloading")) set.enterTargeting();
        else if (target === null && set.state === "reloading") set.enterIdle();
        else if (target === null && (set.state === "targeting" || set.state === "firing")) set.enterIdle();
        if (set.state === "firing" || set.state === "reloading") activeTurretCount++;
        set.update(dt);
        const at = target !== null ? this.placeOf(target, origin) : null;
        for (const rig of set.rigs) rig.update(at);
      }
      mark.userData.activeTurretCount = activeTurretCount;
    }
  }
  /** A ship's module's turret set fires (a gun's shot, a launcher's missile): EnterStateFiring, by the turret facing the target. */
  private fireTurretSet(shipID: number, moduleID: number, targetID: number | null): number {
    const group = (this.marks.get(shipID)?.userData.model as THREE.Object3D | undefined)?.getObjectByName("turrets");
    const sets = (group?.userData.sets as { state: TurretSetState; moduleID: number | null }[] | undefined) ?? [];
    // the module's set; an NPC's sets (no module: FitTurrets fits them as one TurretSet under the ship's id) all fire
    const own = sets.filter((x) => x.moduleID === moduleID);
    const chosen = own.length ? own : sets.filter((x) => x.moduleID === null);
    if (!chosen.length) return 0;
    const target = targetID !== null ? this.placeOf(targetID, this.lastOrigin) : null;
    let delay = 0;
    for (const { state } of chosen) delay = this.fireSet(state, target);
    return delay;
  }
  /** EnterStateFiring of one set, by its turret whose up axis faces the target best (GetClosestTurretAndLocator). */
  private fireSet(set: TurretSetState, target: THREE.Vector3 | null): number {
    let best: TurretRig | null = null, bestDot = -Infinity;
    for (const r of set.rigs) {
      if (!target) { best ??= r; continue; }
      r.root.updateWorldMatrix(true, false);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(r.root.matrixWorld);
      const d = up.dot(target.clone().sub(new THREE.Vector3().setFromMatrixPosition(r.root.matrixWorld)).normalize());
      if (d > bestDot) { bestDot = d; best = r; }
    }
    return set.enterFiring(best);
  }
  /** A ship's module's type, from its slim item's modules (itemID, typeID, flagID); null where it is not there. */
  private moduleTypeOf(shipID: number, moduleID: number): number | null {
    const park = this.live.park as unknown as { slimItems?: Map<number, Map<string, unknown>> };
    const raw = park.slimItems?.get(shipID)?.get("modules") as { items?: unknown[] } | unknown[] | undefined;
    for (const r of (Array.isArray(raw) ? raw : raw?.items ?? []) as unknown[]) {
      const t = (Array.isArray(r) ? r : (r as { items?: unknown[] })?.items ?? []) as unknown[];
      if (Number(t[0]) === moduleID) return Number(t[1]) || null;
    }
    return null;
  }
  /**
   * A ship's firing bone for a module, in the world (EveTurretSet::GetFiringBoneWorldTransform): of the module's turret
   * rigs (an NPC's: all its rigs, its modules being the ship), the one whose up axis faces the target best
   * (GetClosestTurretAndLocator), its muzzle by the shot cycling through them (m_currentCyclingFiresPos); null where
   * the ship draws no turret for the module.
   */
  private muzzleOf(shipID: number, moduleID: number, shot: number, targetID: number | null, origin: { x: number; y: number; z: number }): THREE.Matrix4 | null {
    const group = (this.marks.get(shipID)?.userData.model as THREE.Object3D | undefined)?.getObjectByName("turrets");
    const all = (group?.userData.rigs as TurretRig[] | undefined) ?? [];
    let rigs = all.filter((r) => r.moduleID === moduleID);
    if (!rigs.length) rigs = all.filter((r) => r.moduleID === null);
    if (!rigs.length) return null;
    const target = targetID !== null ? this.placeOf(targetID, origin) : null;
    let best = rigs[0]!, bestDot = -Infinity;
    for (const r of rigs) {
      r.root.updateWorldMatrix(true, false);
      if (!target) break;
      const at = new THREE.Vector3().setFromMatrixPosition(r.root.matrixWorld);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(r.root.matrixWorld);
      const d = up.dot(target.clone().sub(at).normalize());
      if (d > bestDot) { bestDot = d; best = r; }
    }
    const muzzle = best.muzzles.length ? best.muzzles[shot % best.muzzles.length]! : best.root;
    muzzle.updateWorldMatrix(true, false);
    return muzzle.matrixWorld.clone();
  }
  /** Where a thing is drawn now, or was a moment ago before it went (blown up, out of the park). */
  private placeOf(id: number, origin: { x: number; y: number; z: number }): THREE.Vector3 | null {
    const mark = this.marks.get(id);
    if (mark) return mark.position;
    const g = this.gone.get(id);
    return g ? new THREE.Vector3(g.x - origin.x, g.y - origin.y, g.z + origin.z) : null;
  }
  private lastOrigin = { x: 0, y: 0, z: 0 };
  private readonly gone = new Map<number, { x: number; y: number; z: number; radius: number | null; at: number }>();
  /** The looked-at ship's ambient sound (Ship.CheckAmbientAudio): its ship and its loop. */
  private ambient: { id: number; loop: Promise<WorldLoop> | null } | null = null;
  /** The types of the balls seen (for a ball blown up after it has left the snapshot). */
  private readonly typeOfID = new Map<number, number>();

  private zoomFirstPerson(delta: number, wheel: boolean): void {
    const reduce = this.reducedMotion.matches;
    const moved = wheel ? this.flightCamera.wheelPOV(this.camera, delta, reduce)
      : this.flightCamera.zoomPOV(this.camera, delta, reduce);
    if (moved) void playUiEvent("ship_interior_cam_zoom_play");
  }

  private zoomSpace(delta: number, fieldOfView: boolean, gesture?: "drag" | WheelEvent): void {
    if (!fieldOfView && !this.acceptCameraInput()) return;
    this.undockCam = null;
    const free = this.flightCamera.tactical.detached && this.trackedObjective === null;
    this.stopEntryCamera();
    if (fieldOfView) {
      this.distanceZoom.cancel();
      this.flightCamera.zoomFov(this.camera, delta, this.live.hello?.solarSystemID ?? this.seenSystem);
    } else if (gesture && free) {
      if (this.snapshot?.ship?.mode === "WARP") return;
      this.distanceZoom.cancel();
      if (gesture === "drag") this.flightCamera.tactical.zoom(this.camera, delta);
      else {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.flightCamera.tactical.zoom(this.camera, delta, {
          x: gesture.clientX - rect.left, y: gesture.clientY - rect.top, width: rect.width, height: rect.height,
        });
      }
    } else {
      if (gfx().dynamicCameraMovement) this.flightCamera.resetOrbitFov();
      const focus = this.zoomFocus();
      if (focus) this.distanceZoom.add(this.camera, focus, .0005 * delta);
    }
  }

  private zoomStep(cmd: "CmdZoomIn" | "CmdZoomOut"): void {
    const direction = cmd === "CmdZoomIn" ? -1 : 1;
    const system = this.systemMap?.isActive ? this.systemMap : null;
    if (this.options.zoomActiveView?.(direction, system)) return;
    if (this.options.covered?.() || this.options.mapInFront?.()) return;
    if (system) { system.zoomStep(direction); return; }
    if (this.endExplosionCamera() || !this.controls.enabled) return;
    if (this.flightCamera.mode === "pov") { this.zoomFirstPerson(direction, false); return; }
    if (!this.controls.enableZoom) return;
    // Navigation.ZoomBy uses a fixed 0.12 step regardless of the wheel preference.
    this.zoomSpace(direction * 240, false);
    this.zoomGesture?.(direction * 240);
  }

  private toggleSensorOverlay(): void {
    if (this.sensors.toggleOverlay() && !this.sensorSweep.running) this.sensorSounds.cue("ui_scanner_stop");
  }

  /**
   * The client's in-space commands by their default shortcuts (shortcutKeys.ts commandForKey, eveCommands.py):
   * OpenDirectionalScanner (Alt+D) and CmdRefreshDirectionalScan (V); CmdActivate<Rack>PowerSlot1-8 (F1-F8, Alt+F,
   * Ctrl+F: _cmdshipui -> slotsContainer.OnF, the module at that rack and place clicked) and CmdOverload<Rack>PowerSlot
   * (with Shift: OnFKeyOverload, its overload toggled); CmdOverload<Rack>PowerRack (Ctrl+3 / 2 / 1: the rack's overload
   * button); CmdStopShip (Ctrl+Space) and CmdSetShipFullSpeed (Alt+Ctrl+Space).
   */
  private key(e: KeyboardEvent): void {
    if (this.options.covered?.()) { this.steering.clear(); return; }
    if (this.dscan?.filterShortcut(e)) return;
    const t = e.target as HTMLElement | null;
    if (!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) this.modifierHold(e);
    const cmd = commandForKey(e);
    const steer = cmd && FLIGHT_KEYS[cmd];
    const accepted = steer && !e.defaultPrevented && !e.isComposing && this.steeringFocused(t);
    this.steering.keyDown(e, accepted ? steer : undefined);
    if (cmd === null) return;
    if (steer) {
      if (accepted) e.preventDefault();
      return;
    }
    if (t && !scannerControlCommand(cmd, t) && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const camera = cameraChoices.find(choice => choice.command === cmd);
    if (camera || cmd === TRACK_COMMAND) {
      if (this.options.mapInFront?.() || this.systemMap?.isActive || e.defaultPrevented) return;
      e.preventDefault();
      if (e.repeat) return;
      if (camera) this.switchCamera(camera.mode);
      else this.toggleAutoTracking();
      return;
    }
    // ResetTagSequences: commandMemory cleared; a CmdTagItem_* outside a fleet does nothing (not loaded)
    if (cmd === "ResetTagSequences") { e.preventDefault(); this.tagMemory.clear(); return; }
    if (cmd.startsWith("CmdTagItem_") && !this.actions.inFleet?.()) { e.preventDefault(); return; }
    // CmdOpenBroadcastRadialMenu: not loaded outside a fleet
    if (cmd === "CmdOpenBroadcastRadialMenu" && !this.actions.inFleet?.()) { e.preventDefault(); return; }
    if (isCombatCommand(cmd)) {
      e.preventDefault();
      if (!this.combat && !this.dscanKey) this.loadCombat(cmd, e.code);
      return;
    }
    if (cmd === "OpenDirectionalScanner" && this.dscan) { e.preventDefault(); this.dscan.toggle(); return; }
    if (cmd === "CmdToggleSolarSystemMap" && this.systemMap) { e.preventDefault(); this.toggleSystemMap(); return; }
    if (cmd === "CmdRefreshDirectionalScan" && this.dscan) {
      e.preventDefault();
      if (e.repeat) return;
      if (!this.dscan.isOpen) this.dscan.open();
      else if (!this.combat) this.dscanKey = { code: e.code, targeted: false };
      return;
    }
    // bracketSettings: switch the space-bracket override or restore the tab's preset.
    if (cmd === "CmdToggleShowNoBrackets" || cmd === "CmdToggleShowAllBrackets") {
      e.preventDefault();
      const want = cmd === "CmdToggleShowNoBrackets" ? "none" : "all";
      this.bracketOverride = this.bracketOverride === want ? "default" : want;
      return;
    }
    if (cmd === "CmdToggleShowSpecialBrackets") {
      e.preventDefault();
      this.showSpecialBrackets = !this.showSpecialBrackets;
      return;
    }
    // targetMgr.SelectNext/PrevTarget: the active target moved along the locked targets, wrapping (FindNextTarget;
    // an active target no longer locked: the first)
    if (cmd === "CmdSelectNextTarget" || cmd === "CmdSelectPrevTarget") {
      e.preventDefault();
      const order = this.targetBar.orderedTargets().filter(id => this.locked.has(id));
      if (this.activeTarget === null || order.length === 0) return;
      const at = order.indexOf(this.activeTarget);
      const next = at < 0 ? order[0]! : cmd === "CmdSelectNextTarget" ? order[(at + 1) % order.length]! : order[(at - 1 + order.length) % order.length]!;
      this.activeTarget = next;
      this.select(next);
      return;
    }
    if (cmd === "CmdStopShip") { e.preventDefault(); void this.stopShip(); return; }
    // CmdToggleEffects (Ctrl-Alt-Shift-E) / CmdToggleEffectTurrets (Ctrl-Alt-Shift-T): gfxsettings UI_EFFECTS_ENABLED /
    // UI_TURRETS_ENABLED flipped (FxSequencer's guids enabled or disabled) and CustomNotify 'All effects - On / Off',
    // 'All Turret effects - On / Off' (the client's own English, no label)
    if (cmd === "CmdToggleEffects" || cmd === "CmdToggleEffectTurrets") {
      e.preventDefault();
      const turrets = cmd === "CmdToggleEffectTurrets";
      const on = !(turrets ? gfx().turretsEnabled : gfx().effectsEnabled);
      setGfx(turrets ? { turretsEnabled: on } : { effectsEnabled: on });
      this.options.customNotify?.(`${turrets ? "All Turret effects" : "All effects"} - ${on ? "On" : "Off"}`);
      return;
    }
    // CmdHideCursor (Alt-F9): uilib.SetCursor(UICURSOR_NONE) - the cursor hidden until the next thing under it sets its own
    if (cmd === "CmdHideCursor") {
      e.preventDefault();
      const at = this.pointerAt?.target as Element | null | undefined;
      document.documentElement.classList.add("cursor-hidden");
      const show = (ev: PointerEvent) => { if (ev.target !== at) { document.documentElement.classList.remove("cursor-hidden"); removeEventListener("pointerover", show, true); } };
      addEventListener("pointerover", show, true);
      return;
    }
    // CmdToggle3DView (Ctrl-Shift-F9): sceneManager.ToggleEnable3DView - the scene hidden (the UI stays) and, while it is
    // off, Toggled3DViewWarning: CENTERTOP 230 down, 400 wide on (0.1, 0.1, 0.1, 0.5), UI/Shared/ExteriorViewDisabled
    // (EveCaptionLarge) over UI/Shared/PressToRestoreView with the command's shortcut (EveLabelLarge), each padded 4,
    // faded out over 4 s after 20 s
    if (cmd === "CmdToggle3DView") {
      e.preventDefault();
      const off = this.renderer.domElement.style.visibility !== "hidden";
      this.renderer.domElement.style.visibility = off ? "hidden" : "";
      this.view3DWarning?.remove();
      this.view3DWarning = null;
      if (off) {
        const w = document.createElement("div");
        w.className = "view3d-warning";
        const say = (label: string, own: string, args?: Record<string, unknown>) => this.actions.word?.(label, args as never) ?? own;
        const keys = shortcutOf("CmdToggle3DView");
        const a = document.createElement("div"); a.className = "v3w-caption"; a.textContent = say("UI/Shared/ExteriorViewDisabled", "Exterior View Disabled");
        // PressToRestoreView: "Press <b>{shortcut}</b> to restore the view" - the shortcut bold
        const b = document.createElement("div"); b.className = "v3w-label";
        const restore = say("UI/Shared/PressToRestoreView", `Press ${keys} to restore the view`, { shortcut: keys });
        const at = keys ? restore.indexOf(keys) : -1;
        if (at < 0) b.textContent = restore;
        else { const strong = document.createElement("b"); strong.textContent = keys; b.append(restore.slice(0, at), strong, restore.slice(at + keys.length)); }
        w.append(a, b);
        this.root.appendChild(w);
        this.view3DWarning = w;
        w.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 4000, delay: 20000, fill: "forwards" });
      }
      return;
    }
    // CmdZoomIn / CmdZoomOut (Ctrl-Shift-A / Ctrl-Shift-Z): eveCommands._Zoom - a mouse scroll of direction x 120 (one
    // notch) simulated: the active window's CmdZoomInOut where it has one (the solar system map's), else the view's
    // ZoomBy and the in-space zoom tasks share the HUD's zoom commands.
    if (cmd === "CmdZoomIn" || cmd === "CmdZoomOut") {
      if (e.defaultPrevented) return;
      e.preventDefault();
      this.zoomStep(cmd);
      return;
    }
    if (cmd === "CmdSetShipFullSpeed") { e.preventDefault(); void this.setSpeedRatio(1, "shortcut"); return; }
    if (cmd === "CmdAccelerate" || cmd === "CmdDecelerate") {
      e.preventDefault();
      const ego = this.snapshot?.ship;
      if (!ego || this.actions.controllingStructure?.()) return;
      const up = cmd === "CmdAccelerate";
      const heading = up && this.throttleHeading(ego);
      if (heading) void this.act("Accelerate", heading);
      this.speedOrders.step(ego.speedFraction, up, fraction => {
        if (this.snapshot?.ship?.itemID !== ego.itemID || this.actions.controllingStructure?.()) return;
        void this.act("Set speed", () => this.actions.setSpeedFraction(fraction));
      });
      return;
    }
    if (cmd === "CmdToggleTacticalOverlay") {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (!e.repeat) this.shipHud.tacticalOverlay.toggle();
      return;
    }
    // CmdSetOverviewFocus (Alt-Space): uicore.registry.SetFocus of the overview window where it is open
    if (cmd === "CmdSetOverviewFocus") { e.preventDefault(); if (this.overview.window.root.style.display !== "none") this.overview.window.activate(); return; }
    // CmdPrevTab / CmdNextTab (Ctrl-Page Up / Ctrl-Page Down): _GetTabgroup - the first tab group in the active window
    // (uicore.registry.GetActive) - its SelectPrev / SelectNext, round from the last tab to the first; nothing where no tab
    // of it is selected
    if (cmd === "CmdPrevTab" || cmd === "CmdNextTab") {
      const wnd = document.querySelector<HTMLElement>(".pw.pw-active, .fly-windows .win.focused");
      const first = wnd?.querySelector<HTMLElement>(".ov-tab, [role=tab]:not([data-stack-tab])");
      const tabs = first?.parentElement ? [...first.parentElement.children].filter((t): t is HTMLElement => t instanceof HTMLElement && (t.matches(".ov-tab, [role=tab]")) && t.offsetParent !== null) : [];
      const at = tabs.findIndex((t) => t.classList.contains("active") || t.getAttribute("aria-selected") === "true");
      if (at < 0) return;
      e.preventDefault();
      tabs[(at + (cmd === "CmdNextTab" ? 1 : tabs.length - 1)) % tabs.length]!.click();
      return;
    }
    // CmdToggleSensorOverlay (Ctrl-O): sensorSuite.ToggleOverlay - the overlay shown or hidden (ui_scanner_stop)
    if (cmd === "CmdToggleSensorOverlay") {
      e.preventDefault();
      this.toggleSensorOverlay();
      return;
    }
    // CmdUnlockTargetItems: targetMgr.UnlockTargets - every locked target unlocked
    if (cmd === "CmdUnlockTargetItems") {
      e.preventDefault();
      this.unlockAllTargets();
      return;
    }
    // CmdCreateBookmark: addressbook.BookmarkCurrentLocation - in space the pilot's ship's spot (BookmarkLocationPopup on
    // the ship: its default name SpotInSolarSystem)
    if (cmd === "CmdCreateBookmark") {
      e.preventDefault();
      const ego = this.snapshot?.ship;
      if (ego) this.actions.saveLocation?.(ego.itemID, ego.typeID ?? null);
      return;
    }
    const RACKS = { High: "high", Medium: "mid", Low: "low" } as const;
    const rack = /^CmdOverload(High|Medium|Low)PowerRack$/.exec(cmd);
    if (rack) {
      e.preventDefault();
      if (!this.shipHud.toggleRackOverload(({ High: "Hi", Medium: "Med", Low: "Lo" } as const)[rack[1] as "High" | "Medium" | "Low"])) this.sayDisabled();
      return;
    }
    const slot = /^Cmd(Activate|Overload)(High|Medium|Low)PowerSlot(\d)$/.exec(cmd);
    if (!slot) return;
    e.preventDefault();
    const family = RACKS[slot[2] as "High" | "Medium" | "Low"];
    const index = Number(slot[3]) - 1;
    // hudLayer.OnF (_ActivateModuleAtPosition): the module at that place in the ship's slot order (slotOrder.GetSlotOrder)
    const order = this.options.rack?.slotOrder?.() ?? null;
    const placeFlag = order ? order[({ high: 0, mid: 1, low: 2 } as const)[family] * 8 + index] ?? null : null;
    const FLAG_BASE = { high: 27, mid: 19, low: 11 } as const;
    const m = this.options.rack?.modules().find((each) => (placeFlag !== null ? FLAG_BASE[each.family] + each.index === placeFlag : each.family === family && each.index === index)) ?? null;
    if (slot[1] === "Activate" && (e.repeat || this.options.rack?.fighterKey?.(family, index, m && !m.passive ? m.active : null))) return;
    // ModuleTray.ActivateAtPosition: an empty place is Disabled; in overload mode, so is a module with no overload effect;
    // otherwise the slot's PrimaryActivate (an offline module says ClickOffllineModule there, a winding-down one flashes)
    if (!m) { this.sayDisabled(); return; }
    if (slot[1] === "Activate") {
      if (this.shipHud instanceof NewShipHud && (m.passive || (this.shipHud.overloadModeOn && m.overloadable === false))) {
        this.sayDisabled();
        return;
      }
      if (this.shipHud.refuseIfUnavailable(m.itemID)) return;
      this.useRackModule(m);
      return;
    }
    if (this.shipHud instanceof ShipHud) {
      this.shipHud.toggleModuleOverload(m.itemID);
      return;
    }
    const overload = this.options.rack?.overload;
    if (!overload || m.overloadable === false) { this.sayDisabled(); return; }
    // ModuleController.ToggleOverload -> SetOverload: SOUND_MODULE_OVERLOAD on, SOUND_MODULE_OVERLOAD_STOP off
    void playUiEvent(m.overloaded ? "hud_module_overload_stop" : "hud_module_overload_play");
    void this.act(m.name ?? "Module", () => overload.module(m.itemID, !m.overloaded));
  }

  /**
   * Ship.LookAtMe -> CheckAmbientAudio: the ship the camera looks at (the pilot's own where it looks at nothing else)
   * has its type's ambient sound (its soundID's Wwise event) playing at it; looking at another ship stops it there
   * (shipsounds_stop) and starts that one's. A non-ship has none.
   */
  private updateAmbient(): void {
    const id = this.lookAt ?? this.snapshot?.ship?.itemID ?? null;
    const e = id === null ? null : this.snapshot?.entities.find((x) => x.itemID === id) ?? (this.snapshot?.ship?.itemID === id ? this.snapshot.ship : null);
    const want = e && (e.kind === "ship" || e.isSelf) ? e.itemID : null;
    if (this.ambient?.id !== want) {
      void this.ambient?.loop?.then((l) => l.stop());
      this.ambient = null;
      if (want !== null && e?.typeID) {
        const typeID = e.typeID;
        const entry = { id: want, loop: null as Promise<WorldLoop> | null };
        this.ambient = entry;
        void typeSoundsOf().then((table) => {
          const event = table[String(typeID)];
          const at = this.placeOf(want, this.lastOrigin);
          if (event && at && this.ambient === entry) entry.loop = playWorldLoop(event, at);
        });
      }
    }
    if (this.ambient?.loop) {
      const at = this.placeOf(this.ambient.id, this.lastOrigin);
      if (at) void this.ambient.loop.then((l) => l.move(at));
    }
  }

  /** A click's modifier-only combat command (Ctrl lock, Ctrl+Shift unlock, Alt look at), for a press just now. */
  private modifierCombat(consume = true): CombatCommand | null {
    if (performance.now() - this.clickMods.at > 1000) return null;
    // (one click, one command: the press's modifiers are used once)
    const cmd = combatForModifiers(this.clickMods);
    if (cmd && consume) this.clickMods = { ...this.clickMods, at: 0 };
    return cmd;
  }

  /**
   * LoadCombatCommand: the command held for the next click, the HUD's shortcut indication saying it (the command's name
   * and UI/Commands/ClickTarget).
   */
  private loadCombat(cmd: CombatCommand, code: string): void {
    if (!this.navigationOrders().allows(cmd)) return;
    this.releaseModifierHold();
    this.combat = { cmd, code };
    // LoadCombatCommand: sm.ScatterEvent('OnFreezeOverviewWindows') - every overview's order held while the key is down
    // (LoadLightCombatCommand, CmdGetLocationMenuForNavigation's: not)
    if (!isLightCombat(cmd)) for (const o of [this.overview, ...this.extraOverviews]) o.setFrozen(true);
    this.clearTemporaryIndication();
    this.shortcutIndication = this.combatIndication(cmd);
  }

  /**
   * The shortcut indication a loaded combat command sets: LoadCombatCommand's IndicationData(description,
   * UI/Commands/ClickTarget, icon=GetIcon()); LoadLightCombatCommand's (description, GetDetailedDescription()), no icon -
   * read live: 'Open Location Menu' / 'Right click in space to open location menu directly'.
   */
  private combatIndication(cmd: CombatCommand): { header: string; sub: string; icon: string | null } {
    const label = labelOf(cmd);
    const header = (label ? this.actions.word?.(label) : null) ?? cmd;
    if (isLightCombat(cmd)) return { header, sub: (label ? this.actions.word?.(`${label}Desc`) : null) ?? "", icon: null };
    return { header, sub: this.actions.word?.("UI/Commands/ClickTarget") ?? "", icon: combatIcon(cmd) };
  }

  /** A key down: a modifier alone pressed loads its modifier-only combat command (modHold); any other key lets it go. */
  private modifierHold(e: KeyboardEvent): void {
    const modifier = /^(Control|Alt|Shift)(Left|Right)$/.test(e.code);
    const cmd = modifier && !e.metaKey ? combatForModifiers({ ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey }) : null;
    if (cmd !== null && this.modHold?.cmd === cmd) return; // the key repeating
    this.releaseModifierHold();
    // LoadCombatCommand: in space, and not over a command already held
    if (cmd === null || this.combat) return;
    if (!isLightCombat(cmd)) for (const o of [this.overview, ...this.extraOverviews]) o.setFrozen(true);
    this.clearTemporaryIndication();
    const hold: NonNullable<SpaceView["modHold"]> = { cmd, timer: null, shown: false };
    hold.timer = setTimeout(() => {
      if (this.modHold !== hold) return;
      this.shortcutIndication = this.combatIndication(cmd);
      hold.shown = true;
    }, 300);
    this.modHold = hold;
  }

  /** _UnloadCombatCommand for a modifier hold: its indication cleared and the overviews let go. */
  private releaseModifierHold(): void {
    const hold = this.modHold;
    if (!hold) return;
    this.modHold = null;
    if (hold.timer) clearTimeout(hold.timer);
    if (this.combat) return;
    for (const o of [this.overview, ...this.extraOverviews]) o.setFrozen(false);
    if (hold.shown) this.shortcutIndication = null;
  }

  private unloadCombat(): void {
    // _CmdApproacItemUnloadCallback: the move command dropped unless its first point is set
    if (this.moveCmd && this.moveCmd.state === 0 && !this.moveCmd.aim) this.abortMoveCommand();
    // _UnloadCombatCommand: sm.ScatterEvent('OnUnfreezeOverviewWindows')
    if (this.combat) for (const o of [this.overview, ...this.extraOverviews]) o.setFrozen(false);
    this.combat = null;
    this.shortcutIndication = null;
  }

  /**
   * PositionalControl.StartMoveCommand (navigation.CheckStartMoveCommand: CmdApproachItem held, the pointer over space,
   * no button down): a controlPaths.SinglePointPath from the ship or the selected group. First pick on its plane under the
   * pointer (PICK_XZ: the pick ray met with the plane; behind the camera or beyond _MAX_PICK_DISTANCE 4,000 km, that
   * far along its direction), a click fixing it; then its height (PICK_Y: the ray met with the upright plane through
   * that direction, the length kept), a second click finishing it (_MoveSelected: GoToPoint); each click
   * msg_ComboEntryEnter_play. Drawn in COLOR_MOVE (0, 0.678, 0.933): the path (STYLE_STRONG 0.5), the range circle
   * through the point (STRONG), the dotted line along the plane and the dotted arc down to it, the faint (0.1) upright
   * line, the distance in km at the middle (ALPHA_SOLID, 20 px).
   */
  private moveCmd: { state: 0 | 1 | 2; recipients: readonly number[]; anchors: readonly number[]; planar: THREE.Vector3; dest: THREE.Vector3;
    group: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>; label: HTMLElement; aim?: AimOrder | WeaponOrder;
    volume: ReturnType<typeof weaponVolume>; sweep: Sweep | null; hull: number } | null = null;
  private movePointer: { x: number; y: number } | null = null;
  private readonly pendingMoves = new PendingMoves();

  /** PositionalControl.StartFighterAbilityTargeting uses the same horizontal and vertical picks as Move. */
  aimFighterAbility(ids: readonly number[], send: AimOrder["send"]): void {
    if (!ids.length) return;
    this.abortMoveCommand();
    this.startMoveCommand({ ids, send });
  }

  /** Modules aim from the active ship or controlled structure, independent of fighter selection. */
  aimWeapon(order: WeaponOrder): void {
    this.abortMoveCommand();
    this.movePointer = null;
    this.startMoveCommand(order);
  }

  private startMoveCommand(aim?: AimOrder | WeaponOrder): void {
    if (this.moveCmd || !this.snapshot?.ship || (!aim && !this.navigationOrders().maneuver)) return;
    const chosen = this.actions.fighterNavigation?.() ?? { ship: true, ids: [] };
    const recipients = chosen.ship && !this.actions.controllingStructure?.()
      ? [this.snapshot.ship.itemID, ...chosen.ids] : chosen.ids;
    if (!aim && !recipients.length) return;
    const weapon = aim && "weapon" in aim ? aim.weapon : null;
    const anchors = weapon ? [this.snapshot.ship.itemID] :
      pointAnchors(this.snapshot.ship.itemID, this.lookAt, this.snapshot.entities, chosen, aim && "ids" in aim ? aim.ids : undefined);
    const group = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false }));
    group.frustumCulled = false;
    group.renderOrder = 6;
    this.scene.add(group);
    const label = document.createElement("span");
    label.className = weapon ? "move-command-label weapon-aim" : "move-command-label";
    const volume = weapon ? weaponVolume(weapon) : null;
    if (volume) group.add(volume.body);
    this.brackets.append(label);
    this.moveCmd = { state: 0, volume, sweep: null, hull: weapon ? this.snapshot.ship.radius : 0,
      recipients, anchors, planar: new THREE.Vector3(), dest: new THREE.Vector3(), group, label, aim };
  }

  private abortMoveCommand(): void {
    if (!this.moveCmd) return;
    this.moveCmd.volume?.dispose();
    this.scene.remove(this.moveCmd.group);
    this.moveCmd.group.geometry.dispose();
    this.moveCmd.group.material.dispose();
    this.moveCmd.label.remove();
    this.moveCmd = null;
  }

  /** The sweep takes a third pick to choose its direction. */
  private addMovePoint(event: MouseEvent): void {
    const m = this.moveCmd;
    if (!m) return;
    if (event.detail || event.clientX || event.clientY) this.movePointer = { x: event.clientX, y: event.clientY };
    if (!this.updateMovePoint()) return;
    void playUiEvent("msg_ComboEntryEnter_play");
    if (m.state === 0) { m.state = 1; return; }
    if (m.state === 1 && m.aim && "weapon" in m.aim && m.aim.weapon.clicks === 3) {
      m.state = 2;
      return;
    }
    const ship = this.snapshot?.ship;
    this.abortMoveCommand();
    if (!ship) return;
    const aim = m.aim;
    if (aim && "weapon" in aim) {
      if (aim.valid()) void this.act("Aim weapon", () => aim.send(aimShot(m.dest, m.sweep)));
      return;
    }
    // _ConvertPositionToGlobalSpace: the point plus the ship's place
    const at = pointDestination(ship, m.group.position, m.dest);
    if (aim) { void this.act("Fighter ability", () => aim.send(at)); return; }
    // tacticalNavigation.IndicateMoveCommand: the pending move shown for 3 s (PendingMoveIndication._DelayedDestroy)
    if (this.tacticalOverlayVisible()) this.pendingMoves.indicate(m.recipients, at, this.live.simNow());
    void this.act("Move", () => this.actions.goToPoint?.(at) ?? Promise.resolve());
  }

  /** Sample on each frame and again on click. A fast click can arrive before the next frame. */
  private updateMovePoint(): boolean {
    const m = this.moveCmd, snap = this.snapshot;
    if (!m) return false;
    const origin = snap?.ship && pointOrigin(snap.ship, snap.entities, m.anchors);
    const order = m.aim && "weapon" in m.aim ? m.aim : null;
    if (!origin || (order && !order.valid())) { this.abortMoveCommand(); return false; }
    m.group.position.copy(origin);
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!this.movePointer || !rect.width || !rect.height) return false;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((this.movePointer.x - rect.left) / rect.width) * 2 - 1,
      1 - ((this.movePointer.y - rect.top) / rect.height) * 2), this.screenCam);
    if (m.state === 2) {
      const sweep = sweepOffsets(ray.ray, m.dest, m.hull);
      if (!sweep) return false;
      m.sweep = sweep;
    } else {
      const pick = pickPoint(ray.ray, origin, m.state === 0 ? null : m.planar,
        order ? order.weapon.range + m.hull : undefined, order?.weapon.fixed);
      if (!pick && order) return false;
      if (pick) {
        if (m.state === 0) m.planar.copy(pick);
        m.dest.copy(pick);
      }
    }
    if (order) m.volume?.update(m.dest, m.hull, m.sweep);
    return true;
  }

  private drawMoveCommand(w: number, h: number): void {
    const m = this.moveCmd;
    if (!m || !this.updateMovePoint()) return;
    const weapon = m.aim && "weapon" in m.aim ? m.aim.weapon : null;
    drawPointGuide(m.group.geometry, m.planar, m.dest, !!weapon, m.hull, m.sweep);
    const r = m.dest.length();
    // _UpdateDistanceText: int(distance / 1000 + 0.5) at the middle of the path
    const km = Math.max(0, Math.round((r - m.hull) / 1000));
    const stage = m.state === 0 ? (weapon?.fixed ? "Set direction" : "Set range") :
      m.state === 1 ? "Set elevation" : "Rotate sweep";
    const title = weapon ? `${stage} · ${km} km` : m.aim ? `Aim · ${km} km` : String(km);
    if (m.label.textContent !== title) m.label.textContent = title;
    const v = m.dest.clone().multiplyScalar(0.5).add(m.group.position).project(this.screenCam);
    const shown = v.z < 1;
    m.label.style.display = shown ? "" : "none";
    if (shown) {
      const x = (v.x + 1) * w / 2, y = (1 - v.y) * h / 2;
      m.label.style.transform = weapon
        ? `translate(${Math.max(110, Math.min(w - 110, x))}px, ${Math.max(44, Math.min(h - 8, y))}px)`
        : `translate(${x}px, ${y}px)`;
    }
  }

  /** The loaded command's function on the object clicked (movementFunctions / the menu's, as the page has them). */
  private runCombat(cmd: CombatCommand, id: number): void {
    // ExecuteCombatCommand: combatCmdCurrentHasExecuted; ExecuteActiveCombatCommand: ui_radial_select_play (not for
    // CmdSelectTargetItem, which never comes here)
    if (this.combat) this.combat.executed = true;
    if (!this.navigationOrders().allows(cmd)) return;
    void playUiEvent("ui_radial_select_play");
    const e = this.snapshot?.entities.find((each) => each.itemID === id) ?? null;
    const run = (title: string, fn: () => Promise<void>) => void this.act(title, fn).then(() => this.refreshTargets());
    // MakeCmdTagItem / MakeCmdTagItemFromSequence: in a fleet, TagItem(itemID, tag); a sequence's tag the next of its
    // memory (commandMemory), wrapping; CmdTagItem_None takes the tag off
    const tag = /^CmdTagItem_(\w+)$/.exec(cmd)?.[1];
    if (tag !== undefined) {
      if (!this.actions.inFleet?.()) return;
      if (tag === "None" || tag.length === 1) { this.actions.tagItem?.(id, tag === "None" ? null : tag); return; }
      const index = this.tagMemory.get(cmd) ?? 0;
      this.tagMemory.set(cmd, (index + 1) % tag.length);
      this.actions.tagItem?.(id, tag[index]!);
      return;
    }
    switch (cmd) {
      case "CmdApproachItem": run("Approach", () => this.actions.approach(id)); break;
      case "CmdOrbitItem": run("Orbit", () => this.actions.orbit(id, this.actionDistance("Orbit"))); break;
      case "CmdKeepItemAtRange": run("Keep at Range", () => this.actions.keepAtRange(id, this.actionDistance("KeepAtRange"))); break;
      case "CmdWarpToItem": run("Warp To", () => this.actions.warpTo(id, this.warpRange())); break;
      case "CmdAlignToItem": run("Align To", () => this.actions.alignTo(id)); break;
      case "CmdLockTargetItem": run("Lock Target", () => this.lockTracked(id)); break;
      case "CmdUnlockTargetItem": run("Unlock Target", () => this.unlockTracked(id)); break;
      // CmdOpenSelectedCargoContainer: menusvc.OpenCargo on the thing clicked
      case "CmdOpenSelectedCargoContainer": run("Open Cargo", () => this.actions.openCargo?.(id) ?? Promise.resolve()); break;
      // CmdGetLocationMenuForNavigation is a right-click's (navigation.GetMenu); a left click does nothing with it
      case "CmdGetLocationMenuForNavigation": break;
      // CmdOpenRadialMenu is the press's (holdToOpen); the click after it does nothing more
      case "CmdOpenRadialMenu": break;
      case "CmdOpenBroadcastRadialMenu": break;
      // targetMgr.ToggleLockTarget: unlocked where it is a target, else locked
      case "CmdToggleTargetItem": if (this.locked.has(id)) run("Unlock Target", () => this.unlockTracked(id)); else run("Lock Target", () => this.lockTracked(id)); break;
      case "CmdDockOrJumpOrActivateGate": {
        const order = e && this.travelFor(e);
        if (e && order) {
          if (order.offer === "ready") run(order.title, () => this.useTravel(e, order.kind));
        } else {
          const travel = e && (this.portalEntry(e) ?? this.wormholeEntry(e));
          if (travel && !travel.disabled) run(travel.title, travel.run);
        }
        break;
      }
      case "CmdShowItemInfo": this.options.showInfo?.(id, e?.typeID ?? null); break;
      case "CmdToggleLookAtItem": this.focusOn(id); break;
      case "CmdToggleCameraTracking": this.trackObject(id); break;
      case "CmdSelectTargetItem": break;
      // CmdSendBroadcast_Target (X): fleetSvc.SendBroadcast_Target - SendBubbleBroadcast('Target') on the thing clicked
      case "CmdSendBroadcast_Target": this.actions.broadcastOnItem?.("Target", id, e?.typeID ?? null); break;
      // CmdSendBroadcast_HealTarget: SendBroadcast_Heal_Target - SendBubbleBroadcast('HealTarget') on the thing clicked
      case "CmdSendBroadcast_HealTarget": this.actions.broadcastOnItem?.("HealTarget", id, e?.typeID ?? null); break;
      // CmdSendBroadcast_WarpToItemID / AlignToItemID: the slim item's type (none: nothing), CanAlignOrWarpToTypeID (not an
      // entity, drone, ship or fighter), then SendSystemBroadcast('WarpTo' / 'AlignTo', itemID, typeID)
      case "CmdSendBroadcast_WarpToItemID":
      case "CmdSendBroadcast_AlignToItemID": {
        const typeID = e?.typeID ?? null;
        if (typeID === null || [11, 18, 6, 87].includes(e?.categoryID ?? -1)) break;
        this.actions.broadcastOnItem?.(cmd === "CmdSendBroadcast_WarpToItemID" ? "WarpTo" : "AlignTo", id, typeID);
        break;
      }
      // CmdSendBroadcast_JumpToItemID: a stargate's only (groupStargate), SendSystemBroadcast('JumpTo', itemID, typeID)
      case "CmdSendBroadcast_JumpToItemID": if (e?.typeID != null && e.groupID === 10) this.actions.broadcastOnItem?.("JumpTo", id, e.typeID); break;
    }
  }

  /** The object in space under a point of the screen: the nearest mark the ray from the camera meets. */
  private pickAt(x: number, y: number): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), this.screenCam);
    const owner = new Map<THREE.Object3D, number>();
    for (const [id, m] of this.marks) if (!m.userData.nonPickable) owner.set(m, id);
    for (const hit of ray.intersectObjects([...owner.keys()], true)) {
      if ((hit.object as THREE.Mesh).isMesh !== true || hit.object.name === "warpTunnel") continue;
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) { const id = owner.get(o); if (id !== undefined) return id; }
    }
    return null;
  }

  /**
   * An object's radial menu, laid out as spaceRadialMenuFunctions.GetObjectsActions lays it: the type's primary action
   * at the top, then orbit, more, keep at range, lock, approach, show info and warp to, clockwise; for the pilot's own
   * ship, stop, the default orbit, more, the default keep at range, its cargo hold, show info and the default warp.
   */
  /** The object the open radial menu marks (RadialMenu.clickedObject's radial menu indicator). */
  private radialMarked: { id: number; from: Exclude<RadialFrom, null> } | null = null;

  private markRadial(mark: { id: number; from: Exclude<RadialFrom, null> } | null): void {
    const old = this.radialMarked;
    if (old?.from === "bracket") this.bracketEls.get(old.id)?.classList.remove("radial-marked");
    else if (old?.from instanceof HTMLElement) old.from.classList.remove("radial-marked-entry");
    else if (old) old.from.setRadialMarked(null);
    this.radialMarked = mark;
    // InSpaceBracket.ShowRadialMenuIndicator: radialMenuSprite, bracketHilite.png 20 x 20 centred under the icon, (0.5, 0.5,
    // 0.5, 0.5); OverviewScrollEntry's: a FillThemeColored COLORTYPE_UIHILIGHT behind the entry
    if (mark?.from === "bracket") this.bracketEls.get(mark.id)?.classList.add("radial-marked");
    // a window list entry (Generic / BaseListEntry, the drones window's DroneEntry): a Fill (1, 1, 1, 0.25) behind it
    else if (mark?.from instanceof HTMLElement) mark.from.classList.add("radial-marked-entry");
    else if (mark) mark.from.setRadialMarked(mark.id);
  }

  /**
   * RadialMenuBroadcast (spaceRadialMenuFunctions.GetObjectsActions, BROADCAST_RADIAL_MENU): at the top Broadcast:
   * Repair Target, then clockwise Need Shield (44_32_52), Need Armor (53), Need Capacitor (54), Broadcast: Target
   * (44_32_17), Align To (57), nothing, Warp To (55). The heals run for the pilot's own ship and are offered on it or
   * on nothing (IsAlwaysAvailable); the others are the object's own menu entries of those names (the broadcasts the
   * object's menu offers), missing ones greyed, and each greyed while its broadcast is held by the wait between broadcasts (forcedInactive);
   * its slices in the pilot's same-fleet flag colour at most 0.4 bright (GetBroadcastMenuColor).
   */
  /**
   * navigation.TryExpandActionMenu: in a fleet, the broadcast radial's own mouse button (GetSingleMouseBtnBroadcastRadialMenu)
   * pressed on nothing with no other button down - the broadcast radial for no object, after Radial Menu Delay
   * (radialMenuSvc.TryExpandActionMenu's expandTime; _TryExpandActionMenu: not where the pointer moved 12 px or the
   * button was let go first). Open Radial Menu With on that button is the normal radial's, not this.
   */
  private broadcastOnNothing(e: PointerEvent): void {
    const button = e.button;
    if (button !== broadcastRadialDomButton() || button === radialDomButton() || e.buttons !== buttonBit(button) || e.altKey || e.ctrlKey) return;
    if (!this.actions.inFleet?.() || this.pickAt(e.clientX, e.clientY) !== null) return;
    const x = e.clientX, y = e.clientY;
    const delay = radialDelay();
    if (!delay) { this.openBroadcastRadial(null, x, y, button); return; }
    const stop = () => { clearTimeout(timer); removeEventListener("pointermove", move); removeEventListener("mouseup", up, true); };
    const move = (m: PointerEvent) => { if (Math.hypot(m.clientX - x, m.clientY - y) > 12) stop(); };
    const up = (m: MouseEvent) => { if (m.button === button) stop(); };
    const timer = setTimeout(() => { stop(); this.openBroadcastRadial(null, x, y, button); }, delay);
    addEventListener("pointermove", move);
    addEventListener("mouseup", up, true);
  }

  private openBroadcastRadial(id: number | null, x: number, y: number, button: number): void {
    const e = id === null ? null : this.snapshot?.entities.find((each) => each.itemID === id) ?? null;
    if (id !== null && !e) return;
    const icon = (n: number) => RADIAL_ICON(`res:/UI/Texture/Icons/44_32_${n}.png`);
    const say = (label: string, own: string) => this.actions.word?.(label) ?? own;
    const shipID = this.snapshot?.ship?.itemID ?? null;
    const own = id === null || !!e?.isSelf;
    const heal = (name: "HealShield" | "HealArmor" | "HealCapacitor", own2: string, n: number): RadialOption => ({
      label: say(`UI/Fleet/FleetBroadcast/Commands/${name}`, own2), icon: icon(n), disabled: !own || shipID === null || !!this.actions.broadcastRestricted?.(name),
      run: () => { if (shipID !== null) this.actions.broadcastHealMe?.(name, shipID); } });
    const entries = e ? this.contextEntries(e) : [];
    // (forcedInactive: IsTimeRestricted of the broadcast's own name)
    const fromMenu = (path: string, own2: string, iconPath: string, name: string): RadialOption => {
      const entry = entries.find((x) => x?.path === path) ?? null;
      return { label: say(path, own2), icon: iconPath, disabled: !entry?.run || !!this.actions.broadcastRestricted?.(name), run: () => entry?.run?.() };
    };
    const options: (RadialOption | null)[] = [
      fromMenu("UI/Fleet/FleetBroadcast/Commands/BroadcastHealTarget", "Broadcast: Repair Target", RADIAL_ICON("res:/UI/Texture/eveicon/system_icons/heal_first_aid_16px.png"), "HealTarget"),
      heal("HealShield", "Need Shield", 52),
      heal("HealArmor", "Need Armor", 53),
      heal("HealCapacitor", "Need Capacitor", 54),
      fromMenu("UI/Fleet/FleetBroadcast/Commands/BroadcastTarget", "Broadcast: Target", icon(17), "Target"),
      fromMenu("UI/Fleet/FleetBroadcast/Commands/BroadcastAlignTo", "Broadcast: Align to", icon(57), "AlignTo"),
      null,
      fromMenu("UI/Fleet/FleetBroadcast/Commands/BroadcastWarpTo", "Broadcast: Warp to", icon(55), "WarpTo"),
    ];
    // GetBroadcastMenuColor: the same-fleet flag's colour as the pilot has it (GetStatePropsColorAndBlink(flagSameFleet 11):
    // the Appearance setting, else the client default (0.6, 0.15, 0.9)) with its
    // brightness (HSV value) no more than 0.4 - (0.2667, 0.0667, 0.4) read live
    const fleetColour = (stateFlagColor(11) ?? [0.6, 0.15, 0.9]).slice(0, 3);
    const value = Math.max(...fleetColour);
    const tint = value > 0.4 ? fleetColour.map((c) => (c * 0.4) / value) : fleetColour;
    this.radial.open(x, y, e ? this.nameOf(e) : "", options, button, undefined, tint);
  }

  private openRadial(id: number, x: number, y: number, button: number, from: RadialFrom = null): void {
    const e = this.snapshot?.entities.find((each) => each.itemID === id) ?? null;
    if (!e) return;
    this.select(e.isSelf ? this.selected : id);
    const icon = (n: number) => RADIAL_ICON(`res:/UI/Texture/Icons/44_32_${n}.png`);
    const run = (title: string, fn: () => Promise<void>) => () => void this.act(title, fn).then(() => this.refreshTargets());
    const showInfo: RadialOption = this.options.showInfo
      ? { label: this.actions.word?.("UI/Commands/ShowInfo") ?? "Show Info", icon: icon(24), run: () => this.options.showInfo!(id, e.typeID ?? null) }
      : { label: this.actions.word?.("UI/Commands/ShowInfo") ?? "Show Info", icon: icon(24), disabled: true };
    const say = (label: string, own: string) => this.actions.word?.(label) ?? own;
    // lookAtOption: Look At (44_32_20), or Reset Camera (resetCamera.png) on the object looked at
    // (the own ship: LookAtObject never offered, ResetCamera in its place)
    const lookAt: RadialOption = this.lookAt === id || e.isSelf
      ? { label: say("UI/Inflight/ResetCamera", "Look At My Ship"), icon: RADIAL_ICON("res:/UI/Texture/classes/RadialMenuActions/resetCamera.png"), run: () => this.focusOn(null) }
      : { label: say("UI/Inflight/LookAtObject", "Look At"), icon: icon(20), run: () => this.focusOn(id) };
    // setInterestOption (44_32_65): the camera tracks it; bookMarkOption (bookmark.png): Save Location
    const setInterest: RadialOption = { label: say("UI/Inflight/SetAsCameraInterest", "Set as Camera Interest"), icon: icon(65), run: () => this.trackObject(id) };
    const bookmark: RadialOption = { label: say("UI/Inflight/BookmarkLocation", "Save Location..."), icon: RADIAL_ICON("res:/UI/Texture/Icons/bookmark.png"), disabled: !this.actions.saveLocation, run: () => this.actions.saveLocation?.(id, e.typeID ?? null) };
    let options: (RadialOption | null)[];
    const menu = this.objectMenuFor(e);
    const command = radialCommand(menu, () => this.currentObjectMenu(e));
    const { ship, maneuver } = this.navigationOrders();
    if (e.isSelf) {
      const leave = menu.has(ACTION.boardPrevious) ? ACTION.boardPrevious : ACTION.release;
      options = [
        !ship ? (menu.has(leave)
          ? command(leave, menu.get(leave)!.label, RADIAL_ICON("res:/UI/Texture/classes/RadialMenuActions/releaseStructureControl.png")) : null)
          : e.groupID === 29 ? command(ACTION.stopPod, "Stop My Capsule", icon(38)) : command(ACTION.stop, "Stop Ship", icon(38)),
        !ship ? null : { label: this.actions.word?.("UI/Inflight/SetDefaultOrbitDistanceShort") ?? "Set Default Orbit Distance", icon: clientTexture("res:/UI/Texture/classes/RadialMenuActions/setOrbitDefault.png"), ranges: radialRanges(500, 100_000), defaultRange: this.actionDistance("Orbit"), run: (r) => this.keepDistance("Orbit", r ?? this.actionDistance("Orbit")) },
        // the own ship's second level: secondaryCategoryActions[categoryShip] (Look At, Set Interest) and
        // GetMyShipSpecialCaseSecondLevel - Save Location (menuSvc.Bookmark, alwaysAvailable) in space, not in a structure
        { label: "More", icon: "", more: ship ? [lookAt, setInterest, { ...bookmark, disabled: !this.actions.saveLocation }] : [lookAt, setInterest] },
        !ship ? null : { label: this.actions.word?.("UI/Inflight/SetDefaultKeepAtRangeDistanceShort") ?? "Set Default Keep at Range Distance", icon: clientTexture("res:/UI/Texture/classes/RadialMenuActions/setKeepRangeDefault.png"), ranges: radialRanges(50, 100_000), defaultRange: this.actionDistance("KeepAtRange"), run: (r) => this.keepDistance("KeepAtRange", r ?? this.actionDistance("KeepAtRange")) },
        command(ACTION.hold, say(ACTION.hold, "Open Cargo Hold"), icon(35)),
        null,
        showInfo,
        !ship ? null : { label: this.actions.word?.("UI/Inflight/SetDefaultWarpWithinDistanceShort") ?? "Set Default Warp To Distance", icon: clientTexture("res:/UI/Texture/classes/RadialMenuActions/setWarpDefault.png"), ranges: WARP_RANGES, defaultRange: this.warpRange(), run: (r) => this.keepDistance("WarpTo", r ?? this.warpRange()) },
      ];
    } else {
      const dist = this.distanceTo(e);
      const drill = this.autoMoonMinerEntry(e);
      const droneRadial = e.categoryID === 18 || e.kind === "drone"
        ? droneRadialOptions(e.groupID, command, lookAt, setInterest, RADIAL_ICON, say) : null;
      // secondaryCategoryActions: Look At, Save Location and Set as Camera Interest for an asteroid, station, structure,
      // starbase, sovereignty structure, celestial, orbital or deployable; Look At and Set Interest for an entity, ship
      // or fighter
      const category = (e as Entity & { categoryID?: number | null }).categoryID ?? null;
      const placed = category === null ? e.kind !== "ship" && e.kind !== "npc" : [25, 3, 65, 23, 40, 2, 46, 22].includes(category);
      const more: (RadialOption | null)[] = droneRadial ? droneRadial.more : [...(placed ? [lookAt, bookmark, setInterest] : [lookAt, setInterest]), ...this.sovHubEntries(e, dist)];
      // secondaryGroupActions[groupMoon]: two empty slots, then Warp to Moon Mining Point (warp_to_mining_point) - offered
      // celestialCheckers.OfferWarpToMoonMiningPoint uses the map's miningBeacon.position.
      if (!droneRadial && (e.kind === "moon" || e.groupID === 8)) {
        const offered = ship && this.hasMiningPoint(id) && !!this.actions.warpToMoonMiningPoint && dist >= 150_000 && this.snapshot?.ship?.mode !== "WARP";
        more.push(null, null, offered
          ? { label: this.actions.word?.("UI/Inflight/WarpToMoonMiningPoint", { distance: fmtDistance(this.warpRange()) }) ?? "Warp to Moon Mining Point", icon: RADIAL_ICON("res:/UI/Texture/eveicon/control_icons/warp_to_mining_point_16px.png"), run: run("Warp", () => this.actions.warpToMoonMiningPoint!(id, this.warpRange())) }
          : null);
      }
      if (e.typeID && isFlexStructure(e.typeID)) more.push(command(ACTION.boardStructure, say(ACTION.boardStructure, "Board Structure"), icon(40)));
      if (drill) more.push({ label: drill.title, icon: drill.icon, run: run(drill.title, drill.run) });
      for (const entry of this.metenoxEntries(e)) more.push({ label: entry.title, icon: entry.icon, run: run(entry.title, entry.run) });
      // GetObjectsSecondaryActions appends the component commands after the type's own entries.
      const services = this.servicesFor(e, ship, dist);
      if (services.scoopSlot) more.push(command(SCOOP_CARGO_LABEL, say(SCOOP_CARGO_LABEL, "Scoop to Cargo Hold"),
        RADIAL_ICON("res:/UI/Texture/Icons/scoopcargo.png")));
      if (services.fittingSlot) more.push(command(FITTING_SERVICE_LABEL, say(FITTING_SERVICE_LABEL, "Use Fitting Service"),
        RADIAL_ICON("res:/UI/Texture/classes/RadialMenuActions/useFittingService.png")));
      const wormhole = this.wormholeEntry(e);
      const planet = this.planetViewEntry(e);
      const portal = this.portalEntry(e);
      const travel = this.travelFor(e);
      const primary: RadialOption | null = droneRadial ? droneRadial.primary
        : !ship && (travel || wormhole || e.kind === "wreck" || e.kind === "container" || (e.categoryID === 6 && !this.inFlexSeat())) ? null
        : travel ? command(travel.action.path, travel.title, icon(travel.action.radial))
        : services.cargoSlot ? command(OPEN_CARGO_LABEL, say(OPEN_CARGO_LABEL, "Open Cargo"), RADIAL_ICON(OPEN_CARGO_ICON))
        : portal ? command(THROUGH_PORTAL, portal.title, icon(39))
        : wormhole ? { label: wormhole.title, icon: icon(39), disabled: wormhole.disabled, run: run(wormhole.title, wormhole.run) }
        : planet ? { label: planet.title, icon: planet.icon, run: run(planet.title, planet.run) }
        // primaryCategoryActions[categoryAsteroid]: Set Destination - never offered for a rock (FindRadialMenuOptions'
        // filterList), so an inactive option: a disabled slice with its label and setDestination.png (read live, g187)
        : (e as Entity & { categoryID?: number | null }).categoryID === 25 || e.kind === "asteroid" || e.groupID === 8 || e.groupID === 6 || e.kind === "moon" || e.kind === "sun"
          ? { label: this.actions.word?.("UI/Inflight/SetDestination") ?? "Set Destination", icon: RADIAL_ICON("res:/UI/Texture/classes/RadialMenuActions/setDestination.png"), disabled: true }
        : e.categoryID === 6 || e.kind === "ship"
          ? command(ACTION.board, say(ACTION.board, "Board Ship"), icon(40))
        : e.kind === "planet"
          ? { label: this.actions.word?.("UI/PI/Common/ViewInPlanetMode") ?? "View in Planet Mode", icon: RADIAL_ICON("res:/UI/Texture/Icons/77_32_34.png"), disabled: true }
        : null;
      const targetPath = lockAction(menu);
      const lock = targetPath === ACTION.lock
        ? command(targetPath, say(targetPath, "Lock Target"), icon(17))
        : command(targetPath, targetPath === ACTION.cancel ? "Cancel Locking Attempt" : "Unlock Target",
          RADIAL_ICON("res:/UI/Texture/classes/RadialMenuActions/untarget.png"));
      options = [
        primary,
        !maneuver ? null : command(ACTION.orbit, say(ACTION.orbit, "Orbit"), icon(21), {
          ranges: radialRanges(500, 30000), defaultRange: this.actionDistance("Orbit"),
          run: r => run("Orbit", () => this.actions.orbit(id, r))(),
        }),
        { label: "More", icon: "", more },
        !maneuver ? null : command(ACTION.keep, say(ACTION.keep, "Keep at Range"), icon(22), {
          ranges: radialRanges(500, 30000), defaultRange: this.actionDistance("KeepAtRange"),
          run: r => run("Keep at Range", () => this.actions.keepAtRange(id, r))(),
        }),
        lock,
        !maneuver ? null : menu.has(ACTION.align)
          ? command(ACTION.align, say(ACTION.align, "Align to"), icon(59))
          : command(ACTION.approach, say(ACTION.approach, "Approach"), icon(23)),
        showInfo,
        !ship ? null : command(ACTION.warp, say(ACTION.warp, "Warp to Within"), icon(18), {
          ranges: WARP_RANGES, defaultRange: this.warpRange(),
          run: r => run("Warp To", () => this.actions.warpTo(id, r))(),
        }),
      ];
    }
    this.markRadial(null);
    // RadialMenu._OnClose: the clicked object's HideRadialMenuIndicator
    this.radial.open(x, y, this.nameOf(e), options, button, () => {
      this.radialTarget = null;
      this.markRadial(null);
    });
    this.radialTarget = id;
    if (from) this.markRadial({ id, from });
  }

  /** A Sov Hub's entries (typeInfrastructureHub 32458): Deposit Reagents within transfer range, the config window for its owner's station manager. */
  private sovHubEntries(e: Entity, dist: number): RadialOption[] {
    const hub = this.options.sovHub;
    if (!hub || e.typeID !== 32458) return [];
    const word = (label: string, fallback: string) => this.actions.word?.(label) ?? fallback;
    const out: RadialOption[] = [];
    if (dist < 2500 && (this.snapshot?.ship as { mode?: string } | undefined)?.mode !== "WARP") out.push({ label: word("UI/Sovereignty/SovHub/ReagentBay/DepositReagents", "Deposit Reagents"), icon: RADIAL_ICON("res:/UI/Texture/Icons/44_32_35.png"), run: () => hub.deposit(e.itemID) });
    if (hub.configurable(e.itemID, e.corporationID ?? null)) out.push({ label: word("UI/Menusvc/OpenSovHubConfigWindow", "Open Sov Hub Config Window"), icon: RADIAL_ICON("res:/UI/Texture/Icons/44_32_7.png"), run: () => hub.configure(e.itemID) });
    return out;
  }

  /** michelle's DistanceBetween(the ship, itemID): surface to surface; null where the ball is not in the snapshot. */
  distanceToItem(itemID: number): number | null {
    const e = this.snapshot?.entities.find((x) => x.itemID === itemID);
    return e ? this.distanceTo(e) : null;
  }

  /** scanSvc checks only probes visible on the ship's current grid. */
  probeDistanceTo(itemID: number): number | null {
    if (!scanGridReady(this.live.hello, this.live.readyHull.get(), this.snapshot?.ship?.itemID ?? null)) return null;
    const probe = this.snapshot?.entities.find(e => e.itemID === itemID && !e.isMoribund);
    return probe ? this.distanceTo(probe) : null;
  }

  /** The gate's reciprocal jump and the fitted mass come from this grid.
   * A gate from an earlier park must never supply a new ship's price. */
  stargateVisit(itemID: number): GateVisit | null {
    const shipID = this.snapshot?.ship?.itemID;
    const systemID = this.live.hello?.solarSystemID;
    if (!shipID || !systemID || !scanGridReady(this.live.hello, this.live.readyHull.get(), shipID)) return null;
    const gate = this.snapshot?.entities.find(e => e.itemID === itemID && !e.isMoribund);
    if (!gate?.typeID || !gate.jumpSystemID || !gate.destinationGateID || gate.groupID !== 10) return null;
    const mass = this.live.park.ballpark.ball(shipID)?.mass;
    return { shipID, systemID, typeID: gate.typeID, gateStatus: gate.gateStatus, mass: typeof mass === "number" ? mass : 0,
      destinationGateID: gate.destinationGateID, destinationSystemID: gate.jumpSystemID };
  }

  /** The context menu open on something in space (menusvc.CelestialMenu as a right-click shows it). */
  openContext(id: number, x: number, y: number): void {
    const e = this.snapshot?.entities.find((each) => each.itemID === id) ?? null;
    if (!e) return;
    this.select(e.isSelf ? this.selected : id);
    this.radial.close();
    this.openEntityMenu(e, x, y, bays => this.contextEntries(e, [], bays));
  }

  private openEntityMenu(
    e: Entity | null, x: number, y: number, build: (bays: readonly ContextEntry[]) => readonly (ContextEntry | null)[],
    menu = this.contextMenu, anchor?: HTMLElement,
  ): void {
    const update = menu.open(x, y, build([]), anchor);
    // Resolve bay permissions only for an open, single-item menu. The menu's
    // updater drops the result if the pilot has closed or replaced it.
    if (!e || e.isSelf || (e.categoryID !== 6 && e.groupID !== 363) ||
        !this.actions.storageMenu) return;
    const grid = this.live.resets;
    void this.actions.storageMenu(e.itemID).then(menu => {
      if (!menu || this.stopped || grid !== this.live.resets) return;
      const { offer } = menu;
      if (this.snapshot?.ship?.itemID !== offer.shipID ||
          !this.snapshot.entities.some(host => host.itemID === offer.destinationID && !host.isMoribund)) return;
      const added: ContextEntry[] = [];
      const open = this.actions.openSharedBay;
      if (menu.open && open) {
        const array = offer.kind === "array";
        const path = array ? "UI/Inflight/POS/AccessPOSVessels" : "UI/Commands/OpenShipMaintenanceBay";
        const label = this.actions.word?.(path) ?? (array ? "Access Vessels" : "Open Ship Maintenance Bay");
        added.push({ path, label, run: () => void this.act(label, () => open(offer)) });
      }
      const fleet = menu.fleetHangar;
      if (fleet && open) {
        const path = "UI/Commands/OpenFleetHangar";
        const label = this.actions.word?.(path) ?? "Open Fleet Hangar";
        added.push({ path, label, run: () => void this.act(label, () => open(fleet)) });
      }
      if (menu.store && this.actions.storeVessel) added.push({
        path: STORE_VESSEL_LABEL, label: this.actions.word?.(STORE_VESSEL_LABEL) ?? "Store Vessel in Ship Maintenance Bay",
        run: () => this.actions.storeVessel?.(offer, () => this.capsuleWarning.eject(offer.shipID)),
      });
      if (added.length) update(build(added));
    }, () => {});
  }

  /**
   * navigation.GetMenu with nothing under the pointer: Look At My Ship (UI/Inflight/ResetCamera), a line, Show Solar
   * System in Map Browser, a line, then the surroundings (navigation.GetSpaceMenu's ListSurroundingsBtn.GetMenu,
   * groupByType): Show Info on the system, then Asteroid Belts, Planets, Stargates, Stations and Structures (each
   * group with things, by its name; Structures split by group past ten), each thing (ExpandTypeMenu: by its
   * celestial and orbit index, then name) warping to it on a click (WarpToItem) with its CelestialMenu under it.
   */
  openSpaceMenu(x: number, y: number): void {
    const word = (label: string, own: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? own;
    const systemID = this.seenSystem;
    const things = this.snapshot?.entities.filter((e) => !e.isSelf) ?? [];
    const iconOf = (e: Entity) => { const p = bracketIcon(e); return p ? p.replace(/^\/client-res\//, "res:/") : null; };
    const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
    const roman = (s: string) => { let n = 0; for (let i = 0; i < s.length; i++) { const v = ROMAN[s[i]!]!, nx = ROMAN[s[i + 1]!] ?? 0; n += v < nx ? -v : v; } return n; };
    // GetSolarsystemItems' celestialIndex and orbitIndex, as the names carry them ("<system> VIII - Asteroid Belt 1")
    const indices = (name: string): [number, number] => {
      const m = /\s([IVXLC]+)(?:\s|$)/.exec(name);
      const o = /(?:Moon|Asteroid Belt)\s+(\d+)/.exec(name);
      return [m ? roman(m[1]!) : 0, o ? Number(o[1]) : 0];
    };
    const PLANET_TYPES: Record<number, [string, string]> = { 2016: ["UI/PI/PlanetType/Barren", "Barren"], 2017: ["UI/PI/PlanetType/Storm", "Storm"], 2015: ["UI/PI/PlanetType/Lava", "Lava"],
      73911: ["UI/PI/PlanetType/Scorched", "Scorched"], 30889: ["UI/PI/PlanetType/Shattered", "Shattered"], 11: ["UI/PI/PlanetType/Temperate", "Temperate"], 12: ["UI/PI/PlanetType/Ice", "Ice"],
      13: ["UI/PI/PlanetType/Gas", "Gas"], 2014: ["UI/PI/PlanetType/Oceanic", "Oceanic"], 2063: ["UI/PI/PlanetType/Plasma", "Plasma"] };
    // _GetEntryName: a planet "<name> (<its type>)", a gate its name and the security of the system it jumps to
    const entryName = (e: Entity): string => {
      const name = this.nameOf(e);
      if (e.groupID === 7) { const t = PLANET_TYPES[e.typeID ?? 0]; return t ? `${name} (${word(t[0], t[1])})` : name; }
      // uix.EditStationName(name, 1): the moon's long form (LocationMoonLong and a space) as its short (LocationMoonShort)
      if (e.groupID === 15) {
        const long = word("UI/Locations/LocationMoonLong", "Moon") + " ", short = word("UI/Locations/LocationMoonShort", "M");
        return name.split(long).join(short).split(long.toLowerCase()).join(short.toLowerCase());
      }
      return name;
    };
    // _GetEntryName's colours: the home station (home_station.is_home_station) in CRYO_BLUE; a gate the security of the
    // system it jumps to in its class's colour (solar_system_security_status)
    const homeStation = this.actions.homeStationID?.() ?? null;
    const colourOf = (e: Entity): Pick<ContextEntry, "color" | "suffix"> => {
      if (e.groupID === 15 && e.itemID === homeStation) return { color: "#58A7BF" };
      if (e.groupID === 10) {
        const to = e.jumpSystemID ?? null;
        const sec = to === null ? null : this.options.systemSecurity?.(to) ?? null;
        if (sec !== null) return { suffix: { text: shownSecurity(sec).toFixed(1), color: securityStatusColor(shownSecurity(sec)) } };
      }
      return {};
    };
    const typeMenu = (list: readonly Entity[]): ContextEntry[] => list
      .map((e) => ({ e, name: entryName(e), at: indices(this.nameOf(e)) }))
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
      .map(({ e, name }) => ({ label: name, ...colourOf(e), icon: e.categoryID === 65 ? iconOf(e) : null, run: this.actions.controllingStructure?.() ? undefined : () => void this.act("Warp To", () => this.actions.warpTo(e.itemID, this.warpRange())), sub: this.contextEntries(e) }));
    const GROUPS: [number, string, string][] = [[9, "UI/Common/LocationTypes/AsteroidBelts", "Asteroid Belts"], [7, "UI/Common/LocationTypes/Planets", "Planets"],
      [10, "UI/Common/LocationTypes/Stargates", "Stargates"], [15, "UI/Common/LocationTypes/Stations", "Stations"]];
    const groups: { label: string; list: Entity[]; split: boolean }[] = GROUPS.map(([g, l, own]) => ({ label: word(l, own), list: things.filter((e) => e.groupID === g), split: false }));
    const structures = things.filter((e) => e.categoryID === 65);
    const splitStructures = structures.length > 10;
    if (!splitStructures) groups.push({ label: word("UI/Common/LocationTypes/Structures", "Structures"), list: structures, split: false });
    // as the client draws navigation.GetMenu (read through gridcheck: Look At My Ship | Show Info | Show Solar System in
    // Map Browser | Asteroid Belts .. Anomalies | Locations): its menu data's groups put Show Info before the map
    const menu: (ContextEntry | null)[] = [
      { path: "UI/Inflight/ResetCamera", label: word("UI/Inflight/ResetCamera", "Look At My Ship"), run: () => this.focusOn(null) },
      null,
      { path: "UI/Commands/ShowInfo", label: word("UI/Commands/ShowInfo", "Show Info"), info: true, disabled: systemID === null ? "" : null, run: () => { if (systemID !== null) this.options.showInfo?.(systemID, 5); } },
      null,
      { path: "UI/Inflight/ShowSystemInMapBrowser", label: word("UI/Inflight/ShowSystemInMapBrowser", "Show Solar System in Map Browser"), disabled: systemID === null ? "" : null, run: () => { if (systemID !== null) this.options.showSystemOnMap?.(systemID); } },
      null,
    ];
    for (const g of groups.filter((x) => x.list.length).sort((a, b) => a.label.localeCompare(b.label))) {
      menu.push({ label: g.label, icon: iconOf(g.list[0]!), sub: typeMenu(g.list) });
    }
    if (splitStructures) {
      // ExpandCategoryMenu: the structures by their group's name, each group's things under it
      const byGroup = new Map<number, Entity[]>();
      for (const e of structures) byGroup.set(e.groupID ?? 0, [...(byGroup.get(e.groupID ?? 0) ?? []), e]);
      const sub = [...byGroup.values()].map((list) => ({ label: this.options.groupName?.(list[0]!.groupID ?? 0) ?? list[0]!.kind, icon: iconOf(list[0]!), sub: typeMenu(list) }))
        .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
      menu.push({ label: word("UI/Common/LocationTypes/Structures", "Structures"), icon: iconOf(structures[0]!), sub });
    }
    // sensorSuite.GetAnomalies: Anomalies (AnomalySiteFilterLabel), its sites by scan group (_GetAnomaliesMenu)
    const sites = this.actions.anomalies?.() ?? [];
    if (sites.length) menu.push({ label: word("UI/Inflight/Scanner/AnomalySiteFilterLabel", "Anomalies"), icon: "res:/UI/Texture/Shared/Brackets/combatSite_16.png", sub: this.anomaliesMenu(sites) });
    // bookmarkSvc.GetBookmarkMenuForNavigation: Locations, the system's bookmarks, in a group of their own
    menu.push(null, ...(this.actions.locationsMenu?.() ?? []));
    // _GetAgentMissonsMenu: Agent Missions, the journal's mission bookmarks in the system
    menu.push(...(this.actions.missionsMenu?.() ?? []));
    this.radial.close();
    // (no line first, last or twice)
    this.contextMenu.open(x, y, menu.filter((m, i, all) => m !== null || (i > 0 && i < all.length - 1 && all[i - 1] !== null)));
  }

  /**
   * ListSurroundingsBtn._GetAnomaliesMenu: the sites by scan group (their strength attribute, in order), each group a
   * caption (get_exploration_site_name_label) and its sites by dungeon name, each "<dungeon> (<id>)" with its group's
   * icon (ICONS_BY_SCANGROUP), a click warping to it at nought (WarpToAction) and under it GetScanResultMenuWithoutIgnore:
   * Warp to Within (the default distance, and the ranges), Align to, Save Location... (BookmarkLocation).
   */
  private anomaliesMenu(sites: readonly AnomalySite[]): (ContextEntry | null)[] {
    const { ship } = this.navigationOrders();
    const word = (label: string, own: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? own;
    const GROUP: Record<number, [string, string, string]> = {
      211: ["UI/Inflight/Scanner/OreSite", "Ore Site", "res:/UI/Texture/Shared/Brackets/ore_site_16.png"],
      209: ["UI/Inflight/Scanner/GasSite", "Gas Site", "res:/UI/Texture/Shared/Brackets/harvestableCloud.png"],
      210: ["UI/Inflight/Scanner/RelicSite", "Relic Site", "res:/UI/Texture/Shared/Brackets/relic_site_16.png"],
      208: ["UI/Inflight/Scanner/DataSite", "Data Site", "res:/UI/Texture/Shared/Brackets/data_site_16.png"],
      1908: ["UI/Inflight/Scanner/Wormhole", "Wormhole", "res:/UI/Texture/Shared/Brackets/wormhole.png"],
      1136: ["UI/Inflight/Scanner/CombatSite", "Combat Site", "res:/UI/Texture/Shared/Brackets/combatSite_16.png"],
    };
    const within = (r: number) => word("UI/Inflight/WarpToWithin", `Within ${fmtDistance(r)}`, { distance: fmtDistance(r) });
    const warp = (label: string, r: number) => () => void this.act("Warp", () => this.actions.warpToSite?.(label, r) ?? Promise.resolve());
    const out: (ContextEntry | null)[] = [];
    const byStrength = new Map<number, AnomalySite[]>();
    for (const s of sites) byStrength.set(s.strength, [...(byStrength.get(s.strength) ?? []), s]);
    for (const strength of [...byStrength.keys()].sort((a, b) => a - b)) {
      const g = GROUP[strength];
      out.push({ label: g ? word(g[0], g[1]) : "", caption: true });
      for (const s of byStrength.get(strength)!.sort((a, b) => a.dungeonName.localeCompare(b.dungeonName))) {
        const d = this.warpRange();
        out.push({
          label: `${s.dungeonName} (${s.targetID})`, icon: g?.[2] ?? null, run: ship ? warp(s.targetID, d) : undefined,
          sub: [
            ...(!ship ? [] : [
              // movementFunctions.GetDefaultWarpToLabel: WarpToWithinDistance at the default
              { label: word("UI/Inflight/WarpToWithinDistance", `Warp to Within ${fmtDistance(d)}`, { distance: fmtDistance(d) }), icon: "res:/UI/Texture/eveicon/control_icons/warp_to_16px.png", run: warp(s.targetID, d) },
              { path: "UI/Inflight/Submenus/WarpToWithin", label: word("UI/Inflight/Submenus/WarpToWithin", "Warp to Within"), sub: [0, 10000, 20000, 30000, 50000, 70000, 100000].map((r) => ({ label: within(r), run: warp(s.targetID, r) })) },
            ...(this.actions.fleetWarpEntries?.({ kind: "scan", id: s.targetID }) ?? []),
              { path: "UI/Inflight/AlignTo", label: word("UI/Inflight/AlignTo", "Align to"), icon: "res:/UI/Texture/eveicon/control_icons/align_to_16px.png", run: () => void this.act("Align", () => this.actions.alignToSite?.(s.targetID) ?? Promise.resolve()) },
              null,
            ]),
            { path: "UI/Inflight/BookmarkLocation", label: word("UI/Inflight/BookmarkLocation", "Save Location..."), disabled: this.actions.bookmarkSite ? null : "", run: () => this.actions.bookmarkSite?.(s.targetID, `${s.targetID} ${s.dungeonName}`) },
          ],
        });
      }
    }
    return out;
  }

  /** overviewMenuUtil.GetToggleEntry: Add <group> to Overview, or Remove <group> from Overview where it is shown. */
  overviewToggleEntry(group: number): ContextEntry {
    const word = (label: string, own: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? own;
    const groupName = this.names?.groups[String(group)]?.[0] ?? "";
    const multi = this.overviewToggleMulti(group, groupName);
    if (multi) return multi;
    return this.overview.groupShown(group)
      ? { path: "UI/Overview/RemoveGroupFromOverview", label: word("UI/Overview/RemoveGroupFromOverview", `Remove ${groupName} from Overview`, { groupName }), run: () => this.overview.setGroupShown(group, false) }
      : { path: "UI/Overview/AddGroupToOverview", label: word("UI/Overview/AddGroupToOverview", `Add ${groupName} to Overview`, { groupName }), run: () => this.overview.setGroupShown(group, true) };
  }

  /**
   * overviewMenuUtil.GetToggleEntry with more than one overview window open (_GetActiveOverviewTabIDs: each open window's
   * selected tab): Toggle Overview Visibility for <group>, its submenu a tab each - Remove from <tab> where that tab's
   * preset shows the group (RemoveGroupIDFromPreset), else Add to <tab> (AddGroupIDToPreset). Null with one or none.
   */
  private overviewToggleMulti(group: number, groupName: string): ContextEntry | null {
    const word = (label: string, own: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? own;
    const open = [this.overview, ...this.extraOverviews].flatMap((o) => { const tabName = o.openTabName(); return tabName === null ? [] : [{ o, tabName }]; });
    if (open.length <= 1) return null;
    return {
      path: "UI/Overview/ToggleOverviewVisibilty", label: word("UI/Overview/ToggleOverviewVisibilty", `Toggle Overview Visibility for ${groupName}`, { groupName }),
      sub: open.map(({ o, tabName }) => o.groupShown(group)
        ? { path: "UI/Overview/RemoveGroupToTab", label: word("UI/Overview/RemoveGroupToTab", `Remove from ${tabName}`, { tabName }), run: () => o.setGroupShown(group, false) }
        : { path: "UI/Overview/AddGroupToTab", label: word("UI/Overview/AddGroupToTab", `Add to ${tabName}`, { tabName }), run: () => o.setGroupShown(group, true) }),
    };
  }

  /** menusvc.TryLookAt: the camera on the thing (Look at), where the ballpark has it. */
  lookAtItem(itemID: number): void {
    if (this.snapshot?.entities.some((e) => e.itemID === itemID)) this.focusOn(itemID);
  }

  private retireSite(id: string, el: HTMLElement, fadeAt?: number): void {
    if (this.trackedObjective === el) this.trackedObjective = null;
    if (el.classList.contains("overlap-lit")) this.closeOverlapTooltip();
    if (el.classList.contains("radial-marked")) this.radial.close();
    this.sensorEls.delete(id);
    this.sensorSounds.retire(id);
    const position = this.sensorData.get(el)?.position;
    if (position && fadeAt !== undefined) this.departingSites.start(id, el, position, fadeAt);
    else el.remove();
  }

  /**
   * sensorSuite's overlay (24.02): the system's anomalies as SensorSuiteBrackets in space at their places - 16 px, the
   * inner diamond (diamond2, 20 px, INNER_ICON_COLOR white 0.5) and the four outer pieces (bracket_anomaly_1..4, 22 px at
   * OUTER_BRACKET_ORIENTATIONS x 11) in SITE_COLOR_ANOMALY (82, 131, 17); over one, the label at 32 px (codeLabel: its
   * id in bold, its distance FmtDist(d, 1) after it; siteName: its dungeon under them); a double click AlignTo, a right
   * click its menu. CmdToggleSensorOverlay (Ctrl-O) shows or hides it (settings.char.ui sensorSuiteEnabled, on by default).
   */
  private drawSensorOverlay(origin: { x: number; y: number; z: number }, w: number, h: number, ready: boolean, simMs: number): void {
    const on = this.sensorOverlayOn() && this.snapshot?.ship !== null && this.snapshot?.ship !== undefined;
    // anomalies (AnomalyBracket) and signatures (SignatureBracket: SITE_COLOR_SIGNATURE, bracket_sig_accurate_N once its
    // signal strength is 1 else bracket_sig_inaccurate_N, the two CircleDots spinners at 0.15 turning 60 s and 40 s)
    // and the pilot's bookmarks in the system (BookmarkBracket: Icons/38_16_150, bracket_bookmark_N in SITE_COLOR_BOOKMARK
    // (41, 181, 191); a shared one SharedBookmarkBracket: sharedBookmarkSensorOverlay, bracket_bookmark_corp_N), the
    // label its memo with its note under it, its menu BookmarkMenu, a double click AlignToBookmark
    // and the journal's mission bookmarks (MissionBracket: SensorSuite/missions, bracket_mission_N in SITE_COLOR_MISSION
    // (0, 255, 255), the label the mission's name, its menu the bookmark's)
    const compass = this.shipHud instanceof ShipHud ? this.shipHud.compass : null;
    const sites: SensorMark[] = on || this.sensorSweep.running || (compass?.visible && this.snapshot?.ship)
      ? [...(this.actions.anomalies?.() ?? []).map((a) => ({ ...a, kind: "anomaly" as const })), ...(this.actions.signatures?.() ?? []).map((g) => ({ ...g, kind: "signature" as const })),
        ...visibleSensorLocations(this.actions.sensorLocations?.() ?? [], this.snapshot?.entities ?? []).map(location => ({ ...location, location })),
        ...(this.actions.bookmarkSites?.() ?? []).map((b) => ({ targetID: `bm:${b.bookmarkID}`, strength: 0, dungeonName: b.note, position: b.position, code: b.memo, bookmarkID: b.bookmarkID, kind: (b.shared ? "sharedBookmark" : "bookmark") as "bookmark" | "sharedBookmark" })),
        ...(this.frameCount % 60 === 0 ? (this.actions.missionsMenu?.(), []) : []),
        ...(this.actions.missionSites?.() ?? []).map((m) => ({ targetID: m.key, strength: 0, dungeonName: m.name, position: m.position, code: m.name, kind: "mission" as const }))]
      : [];
    const now = performance.now();
    const visibleSites = sites.filter(s => this.sensors.includes(s.kind));
    const ego = this.snapshot?.ship?.position ?? null;
    const direction = this.camera.getWorldDirection(new THREE.Vector3());
    const parkMs = simMs - this.live.park.timeAdjusted;
    const sweep = this.sensorSweep.advance(parkMs, ready,
      on && !this.actions.controllingStructure?.(), ego, direction, visibleSites);
    const hideSky = this.snapshot?.ship?.mode === "WARP" || document.body.classList.contains("companion-ui-hidden");
    this.sensorSky.update(this.scene, ready && ego ? this.sensorSweep.sky(hideSky) : null);
    const project = (el: HTMLElement, position: NonNullable<SensorMark["position"]>) => {
      const rel = new THREE.Vector3(position[0] - origin.x, position[1] - origin.y, -(position[2] - origin.z));
      const p = rel.clone().project(this.screenCam);
      const onScreen = p.z < 1 && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05;
      el.style.display = onScreen ? "" : "none";
      if (!onScreen) return null;
      el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
      return rel;
    };
    const reduced = this.reducedMotion.matches;
    if (!ready || reduced) this.departingSites.clear();
    else this.departingSites.update(parkMs, project);
    const seen = new Set<string>();
    for (const s of visibleSites) {
      if (!ready || (!on && !sweep)) break;
      if (!s.position) continue;
      seen.add(s.targetID);
      let el = this.sensorEls.get(s.targetID);
      if (!el) {
        this.departingSites.remove(s.targetID);
        el = createSensorBracket(s, s.location?.kind === "structure" ? bracketIcon(s.location) : null);
        const id = s.targetID;
        const hoverSound = s.kind === "signature" ? "ui_scanner_state_signature" : s.kind === "anomaly" ? "ui_scanner_state_anomaly" : null;
        el.dataset.sound = hoverSound ?? "";
        // SensorSuiteBracket.LoadTooltipPanel: PrepareTooltipLoad on it (the overlapping brackets' and sites' tooltip)
        el.addEventListener("mouseenter", () => {
          el!.classList.add("hover");
          if (this.overlapCloseTimer) { clearTimeout(this.overlapCloseTimer); this.overlapCloseTimer = null; }
          if (this.overlapTip && el!.classList.contains("overlap-lit")) return;
          if (this.overlapOpenTimer) clearTimeout(this.overlapOpenTimer);
          this.overlapOpenTimer = setTimeout(() => { this.overlapOpenTimer = null; this.openOverlapTooltip(null, el!); }, bracketListDelay());
        });
        el.addEventListener("mouseleave", () => this.overlapLeft());
        el.addEventListener("mouseleave", () => el!.classList.remove("hover"));
        this.bindSiteInput(el, el);
        this.sensorLayer.append(el);
        this.sensorEls.set(id, el);
      }
      // UpdateScanData can arrive while the map covers a marker or the camera
      // faces away. Keep its labels current without rewriting them each frame.
      const previous = this.sensorData.get(el);
      if (!previous || previous.code !== s.code) (el.querySelector(".ss-code b") as HTMLElement).textContent = s.code ?? s.targetID;
      if (previous?.dungeonName !== s.dungeonName) (el.querySelector(".ss-name") as HTMLElement).textContent = s.dungeonName;
      this.sensorData.set(el, s);
      const set = siteCorners(s.kind, s.accurate);
      if (el.dataset.set !== set) {
        el.dataset.set = set;
        el.querySelectorAll<HTMLElement>(".ss-outer").forEach((o, n) => o.style.setProperty("--tex", `url(${clientTexture(`res:/UI/Texture/classes/SensorSuite/${set}_${n + 1}.png`)})`));
      }
      showSensorBracket(el, !previous, sweep, reduced);
      const rel = project(el, s.position);
      if (!rel) continue;
      if (el.classList.contains("hover") || this.frameCount % 30 === 0) {
        (el.querySelector(".ss-code span") as HTMLElement).textContent = fmtDistance(rel.length(), 1);
      }
    }
    for (const [id, el] of this.sensorEls) {
      if (!seen.has(id)) this.retireSite(id, el, ready && !reduced ? parkMs : undefined);
    }
    if (compass?.visible) {
      compass.update(now, on, ego, direction, visibleSites, sweep);
    }
    // UpdateMouseTracking: over space, the closest pickable site within MAX_MOUSEOVER_RANGE (40 px) of the pointer with a
    // hover sound (anomalies, signatures) - as it becomes the one, its hoverSoundEvent, ui_scanner_state_difficulty_easy
    // and ui_scanner_mouseover; none left, ui_scanner_mouseover_stop (DisableMouseOverSound)
    const at = this.pointerAt;
    const overSpace = at !== null && at.target instanceof Node && (at.target === this.renderer.domElement || this.brackets.contains(at.target) || this.sensorLayer.contains(at.target));
    let closest: { id: string; d: number; sound: string } | null = null;
    if (overSpace && at) {
      for (const [id, el] of this.sensorEls) {
        if (el.style.display === "none" || el.style.pointerEvents === "none" || !el.dataset.sound) continue;
        const r = el.getBoundingClientRect();
        const dx = r.left + r.width / 2 - at.x, dy = r.top + r.height / 2 - at.y;
        const d = dx * dx + dy * dy;
        if (d < 1600 && (!closest || d < closest.d)) closest = { id, d, sound: el.dataset.sound };
      }
    }
    this.sensorSounds.pointAt(closest);
  }

  /** Resolve again on activation. A sweep, a gate or a grid change can retire a visible bracket. */
  private currentSite(el: HTMLElement): SensorMark | null {
    const site = this.sensorData.get(el);
    return site && el.style.pointerEvents !== "none" && this.sensorEls.get(site.targetID) === el ? site : null;
  }

  /** A site is a client-side ball. Hand its position or scan identity to the command,
   * never a fabricated ship/target ID. Overlap rows and direct clicks share this path. */
  private bindSiteInput(part: HTMLElement, el: HTMLElement): void {
    part.addEventListener("click", ev => {
      ev.stopPropagation();
      // Don't let key-up replay this click against a previously focused Overview row.
      if (this.combat) this.combat.executed = true;
      const site = this.currentSite(el);
      if (!site?.position) return;
      if (this.selected !== null) this.setSelectedState(null);
      const [x, y, z] = site.position;
      if (this.scanTowards({ x, y, z }, el)) return;
      const cmd = this.combat?.cmd ?? this.modifierCombat();
      if (!cmd) {
        if (this.autoTracking) this.trackObject(el);
        return;
      }
      if (!this.navigationOrders().allows(cmd)) return;
      switch (cmd) {
        case "CmdToggleCameraTracking": this.trackObject(el); break;
        case "CmdAlignToItem": this.alignSite(site); break;
        case "CmdWarpToItem": this.warpFromSite(el); break;
        // Show Info via shortcut deliberately skips site balls. Structures have a menu entry.
        default: return;
      }
      void playUiEvent("ui_radial_select_play");
    });
    part.addEventListener("dblclick", ev => {
      ev.stopPropagation();
      if (this.combat || this.dscanKey || this.moveCmd || ev.ctrlKey || ev.altKey) return;
      const site = this.currentSite(el);
      if (site) this.alignSite(site);
    });
  }

  private warpFromSite(el: HTMLElement, range = this.warpRange()): void {
    if (!this.navigationOrders().ship) return;
    // Resolve the current menu again at release, including personal and mission bookmarks.
    const warp = this.siteMenuOf(el, "bracket").find(e => e?.path === "UI/Inflight/Submenus/WarpToWithin");
    if (!warp || warp.disabled) return;
    const at = WARP_RANGES.findIndex(r => r === range);
    const pick = at >= 0 ? warp.sub?.filter((e): e is ContextEntry => e !== null)[at] : null;
    if (!pick?.disabled) (pick ?? warp).run?.();
  }

  private alignSite(site: SensorMark): void {
    if (!this.navigationOrders().ship || !site.position) return;
    const at = site.position;
    void this.act("Align", () => (site.bookmarkID !== undefined
      ? this.actions.alignToBookmark?.(site.bookmarkID) : this.actions.alignToPoint?.(at)) ?? Promise.resolve());
  }

  /** Right-click, overlap tooltips and the action wheel share these orders. */
  private siteMenuOf(el: HTMLElement, source: "menu" | "bracket" = "menu"): readonly (ContextEntry | null)[] {
    const site = this.currentSite(el);
    if (!site) return [];
    const id = site.targetID;
    if (site.kind === "mission") return this.actions.missionMenu?.(id) ?? [];
    if (site.bookmarkID !== undefined) {
      this.actions.locationsMenu?.();
      return this.actions.bookmarkMenu?.(site.bookmarkID) ?? [];
    }

    const entries: (ContextEntry | null)[] = [];
    const word = (path: string, own: string, args?: Record<string, string | number>) => this.actions.word?.(path, args) ?? own;
    const ignore: ContextEntry[] = [
      { path: "UI/Inflight/Scanner/IngoreResult", label: word("UI/Inflight/Scanner/IngoreResult", "Ignore Result"),
        run: () => { if (this.currentSite(el)) this.actions.ignoreSite?.(id, false); } },
      { path: "UI/Inflight/Scanner/IgnoreOtherResults", label: word("UI/Inflight/Scanner/IgnoreOtherResults", "Ignore Other Results"),
        run: () => { if (this.currentSite(el)) this.actions.ignoreSite?.(id, true); } },
    ];
    const location = site.location;
    if (site.kind !== "landmark") {
      entries.push({ label: word("UI/Commands/ToggleProbeScanner", "Probe Scanner"), run: () => this.actions.runCommand?.("ToggleProbeScanner") });
      if (site.kind === "structure" && this.actions.ignoreSite) entries.push(null, ...ignore);
      entries.push(null);
    }
    const here = this.snapshot?.ship?.position ?? null;
    const actions = sensorOrders(site, here, this.navigationOrders().ship);
    if (actions.warp) {
      const within = (r: number) => word("UI/Inflight/WarpToWithin", "Within " + fmtDistance(r), { distance: fmtDistance(r) });
      const warp = (range: number) => () => {
        const current = this.currentSite(el);
        if (!current || !sensorOrders(current, this.snapshot?.ship?.position ?? null, this.navigationOrders().ship).warp) return;
        const target = sensorWarpTarget(current, source);
        void this.act("Warp", () => target.kind === "item" ? this.actions.warpTo(target.id, range)
          : this.actions.warpToSite?.(target.id, range) ?? Promise.resolve());
      };
      const d = this.warpRange();
      const path = "UI/Inflight/Submenus/WarpToWithin";
      entries.push({ label: word("UI/Inflight/WarpToWithinDistance", "Warp to Within " + fmtDistance(d),
        { distance: fmtDistance(d) }), icon: "res:/UI/Texture/eveicon/control_icons/warp_to_16px.png", run: warp(d) },
        { path, label: word(path, "Warp to Within"), run: warp(d), sub: WARP_RANGES.map(r => ({ label: within(r), run: warp(r) })) },
        ...(this.actions.fleetWarpEntries?.(location ? { kind: "item", id: location.itemID } : { kind: "scan", id }) ?? []));
    }
    if (actions.align) entries.push({ path: "UI/Inflight/AlignTo", label: word("UI/Inflight/AlignTo", "Align To"),
      icon: "res:/UI/Texture/eveicon/control_icons/align_to_16px.png",
      run: () => { const current = this.currentSite(el); if (current) this.alignSite(current); } });
    if (actions.bookmark && (location ? this.actions.saveLocation : this.actions.bookmarkSite)) {
      entries.push({ path: "UI/Inflight/BookmarkLocation", label: word("UI/Inflight/BookmarkLocation", "Save Location..."),
        run: () => {
          const current = this.currentSite(el);
          if (!current) return;
          if (current.location) this.actions.saveLocation?.(current.location.itemID, current.location.typeID, current.location.code);
          else this.actions.bookmarkSite?.(id, (id + " " + current.dungeonName).trim());
        } });
    }
    if (location && this.options.showInfo) entries.push({ path: "UI/Commands/ShowInfo",
      label: word("UI/Commands/ShowInfo", "Show Info"), info: true,
      run: () => this.options.showInfo?.(location.itemID, location.typeID) });
    if (!location && this.actions.ignoreSite) entries.push(null, ...ignore);
    return entries;
  }

  /**
   * radialMenu for a site (spaceRadialMenuFunctions.GetObjectsActions with siteData): its site actions on top (a station
   * bookmark's Dock, GetBookmarkSiteActions), then GetGeneralActions - Orbit, the second level, Keep at Range, Lock
   * Target, Align to / Approach Location, Show Info, Warp to Within with its ranges - each available only where the
   * site's menu (siteData.GetMenu) has it; its name the site's (fallBackDisplayName)
   */
  private openSiteRadial(el: HTMLElement, x: number, y: number, button: number): void {
    const menu = this.siteMenuOf(el, "bracket").filter((e): e is ContextEntry => e !== null);
    if (!menu.length) return;
    const byPath = (p: string) => menu.find((e) => e.path === p) ?? null;
    const icon = (n: number) => RADIAL_ICON(`res:/UI/Texture/Icons/44_32_${n}.png`);
    const dock = byPath("UI/Inflight/DockInStation");
    const align = byPath("UI/Inflight/AlignTo") ?? byPath("UI/Inflight/ApproachLocationActionGroup");
    const info = byPath("UI/Commands/ShowInfo");
    const warp = byPath("UI/Inflight/Submenus/WarpToWithin");
    const more = [
      ["UI/Inflight/BookmarkLocation", "res:/UI/Texture/Icons/bookmark.png"],
      ["UI/Inflight/Scanner/IngoreResult", "res:/UI/Texture/classes/RadialMenuActions/ignore_results.png"],
      ["UI/Inflight/Scanner/IgnoreOtherResults", "res:/UI/Texture/classes/RadialMenuActions/ignore_others_results.png"],
    ].flatMap(([path, image]) => {
      const entry = byPath(path!);
      return entry?.run ? [{ label: entry.label, icon: RADIAL_ICON(image!), run: () => entry.run?.() }] : [];
    });
    const options: (RadialOption | null)[] = [
      dock ? { label: dock.label, icon: icon(9), run: () => dock.run?.() } : null,
      { label: "Orbit", icon: icon(21), disabled: true },
      more.length ? { label: "More", icon: "", more } : null,
      { label: "Keep at Range", icon: icon(22), disabled: true },
      { label: "Lock Target", icon: icon(17), disabled: true },
      align ? { label: align.label, icon: icon(23), run: () => align.run?.() } : { label: "Align to", icon: icon(23), disabled: true },
      info ? { label: info.label, icon: icon(24), run: () => info.run?.() } : { label: "Show Info", icon: icon(24), disabled: true },
      warp ? { label: warp.label, icon: icon(18), ranges: WARP_RANGES, defaultRange: this.warpRange(),
        disabled: !!warp.disabled, run: r => this.warpFromSite(el, r) }
        : { label: "Warp To Within", icon: icon(18), disabled: true },
    ];
    const name = el.querySelector(".ss-code b")?.textContent || el.querySelector(".ss-name")?.textContent || "";
    this.contextMenu.close();
    this.radial.open(x, y, name, options, button, () => el.classList.remove("radial-marked"));
    el.classList.add("radial-marked");
  }

  private dropTactical(): void {
    const t = this.tactical;
    if (!t) return;
    this.scene.remove(t.group);
    t.labels.remove();
    const materials = new Set<THREE.Material>();
    for (const item of t.group.children) {
      if (!(item instanceof THREE.Mesh || item instanceof THREE.Line)) continue;
      item.geometry.dispose();
      materials.add(item.material);
    }
    for (const map of t.maps) map.dispose();
    for (const material of materials) material.dispose();
    this.tactical = null;
  }

  /** OnHideUI tears down the overlay without changing either camera's setting. */
  private tacticalOverlayVisible(): boolean {
    return this.shipHud.tacticalOverlay.visible(this.observing || document.body.classList.contains("companion-ui-hidden"));
  }

  /**
   * The tactical overlay (tactical.ShowTacticalOverlay, using the current camera's preference):
   * tacticalCompass.CompassDisc about the ship in the plane - the range circles at _RANGES km beyond the ship's radius
   * (_GetActualDistanceFromKilometers) up to the first past the active range (the ship's targeting range, else 200 km),
   * _MAJOR_RANGES at white 0.33, the rest 0.125, each faded by 0.75 ((R - r) / R)^0.4 + 0.25; the sixteen straight lines
   * (each quarter: strong 0.05 - the second, north, (0.9, 0.6, 0.2, 0.25) - faint 0.015, medium 0.025, faint) from
   * _LINE_FADE_IN_START 2 km in from nothing to _LINE_FADE_IN_END 5 km, then out to R; the targeting range circle
   * (_COLOR_TARGETING_LINE (1, 0.1, 0.025, 0.5)); each circle's km at the four points (_COLOR_LABEL white 0.5).
   * And its connectors (EveTacticalOverlay.UpdateVisibility): each thing the overlay wants (its bracket shown) within
   * the active range and its fade, an arc on the sphere about the ship from it to the plane at its distance, and its
   * anchor; an aggressor's in the attack colour. The hovered module's firing range (tactical.ShowModuleRange).
   */
  private drawTactical(w: number, h: number): void {
    if (!this.tacticalOverlayVisible() || !this.snapshot?.ship) {
      this.pendingMoves.clear();
      this.dropTactical();
      return;
    }
    const base = this.snapshot!.ship!.radius ?? 0;
    const targeting = this.actions.shipAttribute?.(76) ?? 0;
    // TacticalCompass.SetTargetingRange: the active range max(150 km, 1.1 x the targeting range)
    const active = Math.max(150_000, targeting * 1.1);
    const key = `${base}:${active}`;
    if (!this.tactical || this.tactical.key !== key) {
      this.dropTactical();
      const RANGES = [5, 10, 20, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
      const MAJOR = [50, 100, 250, 500, 1000];
      const km = (r: number) => r * 1000 + base;
      let R = km(100);
      let maxKm = 100;
      for (const r of RANGES) { R = km(r); maxKm = r; if (R > active + base) break; }
      const group = new THREE.Group();
      group.renderOrder = 5;
      const material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
      for (const r of RANGES) {
        const radius = km(r);
        if (radius > R) break;
        const c = MAJOR.includes(r) ? 0.33 : 0.125;
        const a = 0.75 * Math.pow((R - radius) / R, 0.4) + 0.25;
        group.add(compassCircle(material, radius, [1, 1, 1, c * a]));
      }
      const straight = (angle: number, rgba: readonly number[]) => {
        const x = Math.cos(angle), z = -Math.sin(angle);
        const s = 2000 + base, e = 5000 + base;
        const pts = [x * s, 0, z * s, x * e, 0, z * e, x * e, 0, z * e, x * R, 0, z * R];
        const cols = [rgba[0]!, rgba[1]!, rgba[2]!, 0, ...rgba, ...rgba, ...rgba];
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
        g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 4));
        group.add(new THREE.LineSegments(g, material));
      };
      const inc = Math.PI / 2, incS = inc / 4;
      for (let i = 0; i < 4; i++) {
        const angle = i * inc;
        straight(angle, i === 1 ? [0.9, 0.6, 0.2, 0.25] : [1, 1, 1, 0.05]);
        straight(angle + incS, [1, 1, 1, 0.015]);
        straight(angle + 2 * incS, [1, 1, 1, 0.025]);
        straight(angle + 3 * incS, [1, 1, 1, 0.015]);
      }
      const ranges = new TacticalRanges(group, material, R);
      const labels = document.createElement("div");
      labels.className = "tactical-labels";
      const places: { el: HTMLElement; at: THREE.Vector3 }[] = [];
      for (const r of RANGES) {
        if (r > maxKm) break;
        const d = km(r);
        for (const at of [new THREE.Vector3(d, 0, 0), new THREE.Vector3(0, 0, -d), new THREE.Vector3(0, 0, d), new THREE.Vector3(-d, 0, 0)]) {
          const el = document.createElement("span");
          el.textContent = String(r);
          labels.append(el);
          places.push({ el, at });
        }
      }
      this.brackets.append(labels);
      // the connectors: TacticalOverlayConnector.fx's soft white strips, added
      const connectors = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
        vertexShader: "attribute float intensity; varying vec2 vUv; varying float vK; void main() { vUv = uv; vK = intensity; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "varying vec2 vUv; varying float vK; void main() { float s = clamp(1.0 - 2.0 * abs(vUv.y - 0.5), 0.0, 1.0); gl_FragColor = vec4(vec3(vK * s), 1.0); }",
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }));
      connectors.frustumCulled = false;
      group.add(connectors);
      // the velocity strips: arrow_tactical.dds (DiffuseMap, u wrapped, v clamped) added
      const arrow = new THREE.TextureLoader().load(clientTexture("res:/UI/inflight/tactical/arrow_tactical.dds"));
      arrow.flipY = false;
      arrow.wrapS = THREE.RepeatWrapping;
      arrow.wrapT = THREE.ClampToEdgeWrapping;
      const velocity = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
        map: arrow, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }));
      velocity.frustumCulled = false;
      group.add(velocity);
      // the action display's lines and its navigation point's bracket (NavigationPointBracket: selectioncircle.png, 24 px)
      const action = new THREE.LineSegments(new THREE.BufferGeometry(), material);
      action.frustumCulled = false;
      group.add(action);
      const navBracket = document.createElement("div");
      navBracket.className = "tactical-nav-point";
      const selection = `url(${clientTexture("res:/ui/texture/classes/bracket/selectioncircle.png")}) center / 24px 24px no-repeat`;
      navBracket.style.mask = selection;
      navBracket.style.webkitMask = selection;
      navBracket.style.display = "none";
      labels.append(navBracket);
      // the anchors: anchor.dds, its red channel above the plane and its green below, added
      const anchorMap = new THREE.TextureLoader().load(clientTexture("res:/UI/inflight/tactical/anchor.dds"));
      anchorMap.flipY = false;
      const anchors = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
        uniforms: { map: { value: anchorMap }, diffuse: { value: new THREE.Color(1, 1, 1) } },
        vertexShader: "attribute vec4 tint; varying vec2 vUv; varying vec4 vTint; void main() { vUv = uv; vTint = tint; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform sampler2D map; uniform vec3 diffuse; varying vec2 vUv; varying vec4 vTint; void main() { vec4 t = texture2D(map, vUv); gl_FragColor = vec4(mix(t.g, t.r, vTint.a) * vTint.rgb * diffuse, 1.0); }",
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }));
      anchors.frustumCulled = false;
      group.add(anchors);
      this.scene.add(group);
      this.tactical = { key, group, ranges, labels, places, connectors, velocity, action, navBrackets: [navBracket], maps: [arrow, anchorMap], anchors };
    }
    // the connectors, each frame: from the thing (relative to the ship) along the great circle to the plane
    const limit = active + base + Math.max(targeting * 0.25, 50_000);
    const segs: { a: THREE.Vector3; b: THREE.Vector3; ka: number; kb: number }[] = [];
    // the interest range: a hovered module's (SetFiringRange: max(optimal, optimal + falloff)), else the targeting range
    const facing = this.marks.get(this.snapshot.ship.itemID)?.quaternion;
    const interest = this.tactical.ranges.update(base, targeting, this.rangeHover.preview, facing, this.camera.position);
    const fadeLength = Math.max(targeting * 0.25, 50_000);
    const vel: { at: THREE.Vector3; v: THREE.Vector3; radius: number; blink: boolean }[] = [];
    const wantedVel = new Map<number, { at: THREE.Vector3; v: THREE.Vector3; radius: number; blink: boolean }>();
    const rates: { at: THREE.Vector3; v: THREE.Vector3; radius: number; blink: boolean; quad: 1 | 2 }[] = [];
    const anchors: { plane: THREE.Vector3; above: boolean; dist: number; radius: number }[] = [];
    // relative to the ship as the brackets are (the scene's origin)
    const origin = this.snapshot?.ship?.position ?? this.lastOrigin;
    for (const e of this.snapshot?.entities ?? []) {
      if (e.isSelf) continue;
      const el = this.bracketEls.get(e.itemID);
      // tactical.WantIt: the things the brackets' preset wants, on the screen or not; and _CheckInterest: any thing in
      // one of _interestStates (targeting, targeted, mouseOver, selected, lookingAt) whatever the preset
      const interesting = this.lockingIDs.has(e.itemID) || this.locked.has(e.itemID) || this.hoveredID === e.itemID ||
        this.selected === e.itemID || this.lookAt === e.itemID;
      if (!interesting && (!el || el.dataset.wanted !== "1")) continue;
      const p = new THREE.Vector3(e.position.x - origin.x, e.position.y - origin.y, -(e.position.z - origin.z));
      const d = p.length();
      if (d > limit || d < 1) continue;
      if (e.categoryID !== 25) wantedVel.set(e.itemID, { at: p, v: new THREE.Vector3(e.velocity.x, e.velocity.y, -e.velocity.z), radius: e.radius, blink: false });
      const flat = new THREE.Vector3(p.x, 0, p.z);
      if (flat.lengthSq() === 0) flat.x = 0.01;
      flat.setLength(d);
      anchors.push({ plane: flat.clone(), above: p.y >= 0, dist: d, radius: e.radius });
      // _aggressorStates (isAggressive): targeting and targeted by me, threatTargetsMe / threatAttackingMe (its target is
      // the ship), and the flags (outlaw, dangerous, at war, bad or horrible standing, militia enemy, allies at war,
      // suspect, criminal, limited engagement, kill right)
      const aggressive = this.locked.has(e.itemID) || this.lockingIDs.has(e.itemID) ||
        (e.targetEntityID != null && e.targetEntityID === this.snapshot?.ship?.itemID) || aggressorFlagHolds(e, e.groupID, this.lastRelations);
      // the connector's intensity (TacticalOverlayConnector.fx): LineParameters x above the plane, y below (0.3, 0.2),
      // faded past the active range (Fadeout), and the interest-reduced (_outsideInterestIntensity 0.35) beyond the
      // interest range from its radius and the ship's; its colour white whatever its aggression (that is velocity quad 1)
      const out = 1 - Math.min(1, Math.max(0, (d - (active + base)) / fadeLength));
      const reduced = interest > 0.0001 && d - e.radius - base > interest ? 1 - 0.35 : 0;
      const k = (p.y >= 0 ? 0.3 : 0.2) * out * (1 - reduced);
      // the thing's other velocity quads: 2 (its distance's change) always, 1 (its approach) where aggressive, blinking
      const ev = new THREE.Vector3(e.velocity.x, e.velocity.y, -e.velocity.z);
      rates.push({ at: p, v: ev, radius: e.radius, blink: false, quad: 2 });
      if (aggressive) rates.push({ at: p, v: ev, radius: e.radius, blink: true, quad: 1 });
      const from = p.clone().normalize(), to = flat.clone().normalize();
      const angle = from.angleTo(to);
      const steps = Math.max(1, Math.ceil(angle / 0.05));
      let prev = p.clone();
      for (let i = 1; i <= steps; i++) {
        const q = new THREE.Vector3().copy(from).lerp(to, i / steps).normalize().multiplyScalar(d);
        segs.push({ a: prev, b: q, ka: k, kb: k });
        prev = q;
      }
      // a thing wider than _minRadiusForRange (150 m): one more segment on the plane from its anchor in by its radius
      // (no nearer than the ship's), 1 to 0.75 of the intensity
      if (e.radius > 150) {
        const inner = flat.clone().setLength(Math.min(d, Math.max(d - Math.floor(e.radius), base)));
        segs.push({ a: flat.clone(), b: inner, ka: k, kb: k * 0.75 });
      }
    }
    const markers = this.drawActionDisplay(origin, 2 * (active + base + Math.max(targeting * 0.25, 50_000)), w, h);
    // RegisterNavBall: the navigation point is one of the overlay's connectors too - its arc down to the plane
    for (const at of markers) {
      const nd = at.length();
      const nf = new THREE.Vector3(at.x, 0, at.z);
      if (nd > 1 && nf.lengthSq() > 0) {
        const out = 1 - Math.min(1, Math.max(0, (nd - (active + base)) / fadeLength));
        const reduced = interest > 0.0001 && nd - base > interest ? 1 - 0.35 : 0;
        const k = (at.y >= 0 ? 0.3 : 0.2) * out * (1 - reduced);
        const from = at.clone().normalize(), to = nf.clone().normalize();
        const steps = Math.max(1, Math.ceil(from.angleTo(to) / 0.05));
        let prev = at.clone();
        for (let i = 1; i <= steps; i++) {
          const q = from.clone().lerp(to, i / steps).normalize().multiplyScalar(nd);
          segs.push({ a: prev, b: q, ka: k, kb: k });
          prev = q;
        }
      }
    }
    // _ShowDirectionTo: the selected thing a straight connector from the ship (STYLE_FAINT: COLOR_GENERIC at ALPHA_LOW 0.1)
    const chosen = this.selected === null ? null : this.snapshot?.entities.find((e) => e.itemID === this.selected && !e.isSelf) ?? null;
    if (chosen) {
      const at = new THREE.Vector3(chosen.position.x - origin.x, chosen.position.y - origin.y, -(chosen.position.z - origin.z));
      segs.push({ a: new THREE.Vector3(), b: at, ka: 0.1, kb: 0.1 });
    }
    this.drawConnectorStrips(segs, h);
    // EveTacticalOverlay's velocity quads (quad 0, TacticalOverlayVelocity.fx with tacticalOverlay.red's parameters):
    // each wanted thing's but an asteroid's (_HIDE_VELOCITY_CATEGORIES), the ship's own, and for the selected thing
    // (_ShowDirectionTo / SetInterest) the ship's velocity at it and its at the ship, both blinking
    const ship = this.snapshot?.ship;
    if (ship) {
      const own = new THREE.Vector3(ship.velocity.x, ship.velocity.y, -ship.velocity.z);
      vel.push({ at: new THREE.Vector3(), v: own, radius: base, blink: false });
      const sel = this.selected === null ? null : wantedVel.get(this.selected) ?? null;
      if (sel) {
        vel.push({ at: sel.at, v: own, radius: sel.radius, blink: true });
        vel.push({ at: new THREE.Vector3(), v: sel.v, radius: base, blink: true });
      }
    }
    for (const x of wantedVel.values()) vel.push(x);
    vel.push(...rates);
    this.drawTacticalVelocity(vel, w, h, ship ? new THREE.Vector3(ship.velocity.x, ship.velocity.y, -ship.velocity.z) : new THREE.Vector3());
    // ActionDisplay.SetMaxMoveRange(TacticalCompass.GetMaxRange()): 2 x (the active range + its fade)
    for (const at of markers) {
      const dist = at.length(), plane = new THREE.Vector3(at.x, 0, at.z);
      if (dist > 1 && plane.lengthSq() > 0) anchors.push({ plane: plane.setLength(dist), above: at.y >= 0, dist, radius: 0 });
    }
    this.drawTacticalAnchors(anchors, active + base, fadeLength, base, interest);
    for (const p of this.tactical.places) {
      const v = p.at.clone().project(this.screenCam);
      const shown = v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
      p.el.style.display = shown ? "" : "none";
      if (shown) p.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    }
  }

  /**
   * TacticalOverlayVelocity.fx's quad 0 for each velocity: from the thing's surface along its velocity (floor(radius)),
   * as long as its travel in clamp(falloffParams.w |view z|^falloffParams.x, 1, 10) seconds ((0.825, 0.0004, 0.62,
   * 0.0002)); a strip LineParameters.z 14 px wide of arrow_tactical.dds, its head at the tip and its last row along the
   * rest (u across, v from the tip in widths, v clamped); DiffuseColor0 (0, 0.6745, 0.9294) x 0.3 added; faded out
   * above 40 km/s (1 - smoothstep of (speed - 40000) x 0.000017), by the length on the screen less half the width x 0.5,
   * and a blinking one at 0.625 + 0.375 cos(8 t). Quad 1 (an aggressor's approach): from its centre toward the ship
   * (PlanePosition, the origin) by its velocity's part along the line x saturate((cos to the ship - 0.65) x 2.898551),
   * twice the quad 0 time, DiffuseColor1 (1, 0.098, 0.0235) x 0.5, shown from 0.25 px; quad 2 (the relative approach):
   * from its centre along the line by how its distance changes in a second against the ship's velocity (|p + v - root
   * velocity| - |p|) x clamp(0.0002 |view z|^0.62, 1, 5), DiffuseColor2 white x 0.498
   */
  private drawTacticalVelocity(list: { at: THREE.Vector3; v: THREE.Vector3; radius: number; blink: boolean; quad?: 0 | 1 | 2 }[], w: number, h: number, own: THREE.Vector3): void {
    const t = this.tactical!;
    const pos: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
    const cam = this.camera.position;
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const ahead = (p: THREE.Vector3) => p.clone().sub(cam).dot(camDir);
    const pxWorld = (p: THREE.Vector3) => 2 * Math.max(1e-3, ahead(p)) / (h * this.camera.projectionMatrix.elements[5]!);
    const toPx = (p: THREE.Vector3) => { const q = p.clone().project(this.screenCam); return new THREE.Vector2(((q.x + 1) / 2) * w, ((1 - q.y) / 2) * h); };
    const WIDTH = 14;
    const pulse = 0.625 + 0.375 * Math.cos(8 * (performance.now() / 1000));
    for (const x of list) {
      const quad = x.quad ?? 0;
      const speed = x.v.length();
      if (quad !== 2 && speed < 1e-3) continue;
      const depth = Math.abs(ahead(x.at));
      const scale = Math.min(10, Math.max(1, 0.0004 * Math.pow(depth, 0.825)));
      const dist = x.at.length();
      const radial = dist > 0 ? x.at.clone().divideScalar(dist) : new THREE.Vector3(1, 0, 0);
      let start: THREE.Vector3, end: THREE.Vector3;
      if (quad === 0) {
        start = x.at.clone().addScaledVector(x.v.clone().divideScalar(speed), Math.floor(x.radius));
        end = start.clone().addScaledVector(x.v, scale);
      } else if (quad === 1) {
        const approach = Math.min(1, Math.max(0, (x.v.clone().divideScalar(speed).dot(radial.clone().negate()) - 0.65) * 2.898551));
        start = x.at.clone();
        end = start.clone().addScaledVector(radial, x.v.dot(radial) * approach * 2 * scale);
      } else {
        const rate = x.at.clone().add(x.v).sub(own).length() - dist;
        start = x.at.clone();
        end = start.clone().addScaledVector(radial, rate * Math.min(5, Math.max(1, 0.0002 * Math.pow(depth, 0.62))));
      }
      if (ahead(start) <= 0 || ahead(end) <= 0) continue;
      const lenPx = toPx(start).distanceTo(toPx(end));
      const s = Math.min(1, Math.max(0, (speed - 40_000) * 0.000017));
      const shortest = quad === 1 ? 0.25 : WIDTH / 2;
      const fade = (1 - s * s * (3 - 2 * s)) * (x.blink ? pulse : 1) * Math.min(1, Math.max(0, (lenPx - shortest) * 0.5));
      const rgb = quad === 0 ? [0, 0.6745 * 0.3, 0.9294 * 0.3] : quad === 1 ? [0.5, 0.098 * 0.5, 0.0235 * 0.5] : [0.498, 0.498, 0.498];
      if (fade <= 0) continue;
      const side = end.clone().sub(start).cross(camDir).normalize();
      const first = pos.length / 3;
      for (const [p, along] of [[start, 0], [end, 1]] as const) {
        const half = (WIDTH / 2) * pxWorld(p);
        for (const [sgn, u] of [[-1, 0], [1, 1]] as const) {
          const q = p.clone().addScaledVector(side, sgn * half);
          pos.push(q.x, q.y, q.z);
          uv.push(u, ((1 - along) * lenPx) / WIDTH);
          col.push(rgb[0]! * fade, rgb[1]! * fade, rgb[2]! * fade);
        }
      }
      index.push(first, first + 1, first + 3, first, first + 3, first + 2);
    }
    updateTacticalMesh(t.velocity.geometry, pos, uv, index, "color", col);
  }

  /** A shared destination has one marker on screen and one projection onto the tactical plane. */
  private drawActionDisplay(origin: Position, maxMove: number, w: number, h: number) {
    const t = this.tactical!, snap = this.snapshot!;
    const ship = snap.ship!, now = this.live.simNow();
    const { tracks, points } = tacticalOrders(ship, snap.entities, !!this.actions.controllingStructure?.(),
      this.actions.fighterPanel?.(), this.pendingMoves, now);
    drawTacticalPaths(t.action.geometry, tracks, origin, ship.itemID, maxMove, now / 1000);

    const markers = points.map(p => relativeToShip(p, origin));
    while (t.navBrackets.length < markers.length) {
      const label = t.navBrackets[0]!.cloneNode(false) as HTMLDivElement;
      t.labels.append(label);
      t.navBrackets.push(label);
    }
    t.navBrackets.forEach((label, i) => {
      const v = markers[i]?.clone().project(this.screenCam);
      const shown = v && v.z >= -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
      label.style.display = shown ? "" : "none";
      if (shown) label.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    });
    return markers;
  }

  /**
   * EveTacticalOverlay's anchors (TacticalOverlayAnchor.fx with tacticalOverlay.red's AnchorParameters (0.875, 0.026),
   * anchor.dds, added): for each connector a quad flat on the plane where its arc ends (the thing's direction in the
   * plane at its distance), AnchorParameters.y |view z|^AnchorParameters.x across; the texture's red channel for a
   * thing above the plane, its green for one below; faded past the active range over its fade (Fadeout: 1 -
   * saturate((d - x z) / ((x + y) z - x z))) and to 1 - (1 - _outsideInterestIntensity 0.35) for a thing farther than
   * the interest range beyond its radius and the ship's (the targeting range, a hovered module's optimal + falloff)
   */
  private drawTacticalAnchors(list: { plane: THREE.Vector3; above: boolean; dist: number; radius: number }[], active: number, fade: number, base: number, interest: number): void {
    const t = this.tactical!;
    const pos: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
    const cam = this.camera.position;
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const CORNERS = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]] as const;
    for (const a of list) {
      const out = 1 - Math.min(1, Math.max(0, (a.dist - active) / fade));
      const reduced = interest > 0.0001 && a.dist - a.radius - base > interest ? 1 - 0.35 : 0;
      const k = out * (1 - reduced);
      if (k <= 0) continue;
      const size = 0.026 * Math.pow(Math.abs(a.plane.clone().sub(cam).dot(camDir)), 0.875);
      const first = pos.length / 3;
      for (const [x, z, u, v] of CORNERS) {
        pos.push(a.plane.x + x * size, a.plane.y, a.plane.z + z * size);
        uv.push(u, v);
        col.push(k, k, k, a.above ? 1 : 0);
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    // TacticalCompass.SetMoveMode: the anchors' DiffuseColor COLOR_MOVE (0, 0.678, 0.933) while the move command is on
    const diffuse = (t.anchors.material as THREE.ShaderMaterial).uniforms.diffuse!.value as THREE.Color;
    if (this.moveCmd) diffuse.setRGB(0, 0.678, 0.933, THREE.LinearSRGBColorSpace); else diffuse.setRGB(1, 1, 1, THREE.LinearSRGBColorSpace);
    updateTacticalMesh(t.anchors.geometry, pos, uv, index, "tint", col);
  }

  /**
   * TacticalOverlayConnector.fx's strips for the connectors' segments: LineParameters.z (4 px) wide, each a soft ridge
   * across (saturate((1 - 2 |v - 0.5|) / LineParameters.w)), white at the segment's intensity, added.
   */
  private drawConnectorStrips(segs: { a: THREE.Vector3; b: THREE.Vector3; ka: number; kb: number }[], h: number): void {
    const t = this.tactical!;
    const pos: number[] = [], uv: number[] = [], ks: number[] = [], index: number[] = [];
    const cam = this.camera.position;
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const ahead = (p: THREE.Vector3) => p.clone().sub(cam).dot(camDir);
    const pxWorld = (p: THREE.Vector3) => 2 * Math.max(1e-3, ahead(p)) / (h * this.camera.projectionMatrix.elements[5]!);
    const HALF = 2;
    for (const s of segs) {
      if (ahead(s.a) <= 0 && ahead(s.b) <= 0) continue;
      const side = s.b.clone().sub(s.a).cross(camDir);
      if (side.lengthSq() === 0) continue;
      side.normalize();
      const first = pos.length / 3;
      for (const [p, k] of [[s.a, s.ka], [s.b, s.kb]] as const) {
        const half = HALF * pxWorld(p);
        for (const [sgn, v] of [[-1, 0], [1, 1]] as const) {
          const q = p.clone().addScaledVector(side, sgn * half);
          pos.push(q.x, q.y, q.z);
          uv.push(0, v);
          ks.push(k);
        }
      }
      index.push(first, first + 1, first + 3, first, first + 3, first + 2);
    }
    updateTacticalMesh(t.connectors.geometry, pos, uv, index, "intensity", ks);
  }

  private sensorOverlayOn(): boolean {
    return this.sensors.enabled;
  }

  /** What the open context menu says (for checks). */
  get contextText(): string[] { return this.contextMenu.text; }

  /**
   * menusvc._CelestialMenu in the order and on the terms of the 3698585 client (CelestialChecker, measured on its
   * menus through gridcheck): Warp to Within its default ▸ (beyond minWarpDistance 150 km), Approach, Orbit ▸ and Keep at
   * Range ▸ (within maxApproachDistance 10,000 km; not a planet, moon or belt; Keep at Range not for an asteroid,
   * station, gate, container, wreck, cloud or mining drone), Align to (beyond approach range), Dock, Jump, Add as First
   * Waypoint; Look at (not a planet or moon), Track; Unlock Target or Lock Target (within the ship's targeting range,
   * not from a capsule); Show Info; Set Destination, Add Waypoint, Save Location..., View Planetary Industry; and Add/Remove
   * the group to/from the Overview.
   */
  /**
   * MergeMenus over the selected drones' CelestialMenus (read through gridcheck on two of the client's drones): the first's
   * menu without Show Info, each drone order run on them all and counted - "Engage Target (2)", "Return and Orbit (2)",
   * "Return to Drone Bay (2)", "Scoop to Cargo Hold (2)", "Abandon Drone (2)"; the movement, Add to Overview and Move
   * Drone as the first's.
   */
  private mergedDroneEntries(e: Entity, ids: readonly number[], droneExtra: readonly ContextEntry[]): (ContextEntry | null)[] {
    const n = ids.length;
    const order = (kind: "primary" | "orbit" | "bay" | "scoop" | "abandon") => () => this.actions.droneOrder?.(kind, [...ids]);
    const runs: Record<string, () => void> = {
      "UI/Drones/EngageTarget": order("primary"), "UI/Drones/MineWithDrone": order("primary"), "UI/Drones/Salvage": order("primary"),
      "UI/Drones/ReturnDroneAndOrbit": order("orbit"), "UI/Drones/ReturnDroneToBay": order("bay"), "UI/Drones/ScoopDroneToBay": order("scoop"),
      "UI/Drones/AbandonDrone": order("abandon"),
      [SCOOP_CARGO_LABEL]: () => void this.act("Scoop", () => this.actions.scoopToCargo!(ids)),
      "UI/Inflight/ScoopToFleetHangar": () => void this.act("Scoop", () => this.actions.scoopToFleetHangar!(ids)),
    };
    const merged = this.contextEntries(e, droneExtra)
      .filter((x) => x === null || x.path !== "UI/Commands/ShowInfo")
      .map((x) => (x && x.path && runs[x.path] ? { ...x, label: `${x.label} (${n})`, run: runs[x.path] } : x));
    return merged.filter((x, i, all) => x !== null || (i > 0 && i < all.length - 1 && all[i - 1] !== null));
  }

  /** Use a held command on the nearest source of an effect on the HUD. */
  combatOnNearest(itemIDs: readonly number[]): boolean {
    const command = this.combat?.cmd ?? this.modifierCombat();
    const snap = this.snapshot;
    if (!command || !snap?.ship) return false;
    const id = nearestEffectSource(command, itemIDs, snap.ship, snap.entities, this.locked, this.lockingIDs);
    if (id === null) {
      // Don't redirect the key-up fallback to an unrelated overview row.
      if (this.combat) this.combat.executed = true;
      return false;
    }
    this.runCombat(command, id);
    return true;
  }

  squadronOnGrid(shipID: number | null, tube: FighterTube): boolean {
    return !this.stopped && squadronOnGrid(shipID, tube, this.snapshot);
  }

  /** A tray command targets the clicked squadron, leaving the actors selected for navigation.
   * Consume an unavailable target too, so key-up cannot redirect the order to an overview row. */
  combatOnSquadron(shipID: number | null, tube: FighterTube): boolean {
    const command = this.combat?.cmd ?? this.modifierCombat();
    if (!command) return false;
    if (tube.squadron && this.squadronOnGrid(shipID, tube)) this.runCombat(command, tube.squadron.itemID);
    else if (this.combat) this.combat.executed = true;
    return true;
  }

  /** An object's space menu as a submenu for another window. */
  menuEntriesFor(itemID: number): (ContextEntry | null)[] | null {
    const e = this.snapshot?.entities.find((x) => x.itemID === itemID);
    return e ? this.contextEntries(e) : null;
  }

  private contextEntries(e: Entity, droneExtra: readonly ContextEntry[] = [], bays: readonly ContextEntry[] = []): (ContextEntry | null)[] {
    const { ship, maneuver } = this.navigationOrders();
    const word = (label: string, own: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? own;
    const id = e.itemID;
    const run = (title: string, fn: () => Promise<void>) => () => void this.act(title, fn).then(() => this.refreshTargets());
    const I = (name: string) => `res:/UI/Texture/eveicon/control_icons/${name}_16px.png`;
    const showInfo: ContextEntry = { path: "UI/Commands/ShowInfo", label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => this.options.showInfo?.(id, e.typeID ?? null) };
    if (e.isSelf) {
      if (!ship && this.inFlexSeat()) return [
        { path: "UI/Inflight/ResetCamera", label: word("UI/Inflight/ResetCamera", "Look At My Ship"), run: () => this.focusOn(null) },
        showInfo, null,
        { path: ACTION.boardPrevious, label: word(ACTION.boardPrevious, "Board Previous Ship"), run: () => this.actions.releaseGunnerSeat?.(id) },
        { path: ACTION.eject, label: word(ACTION.eject, "Eject"), run: () => this.actions.releaseGunnerSeat?.(id, true) },
      ];
      if (!ship) return [
        { path: "UI/Inflight/ResetCamera", label: word("UI/Inflight/ResetCamera", "Look At My Ship"), run: () => this.focusOn(null) },
        showInfo, null,
        { path: "UI/Commands/OpenCargoHold", label: word("UI/Commands/OpenCargoHold", "Open Cargo Hold"), run: () => this.actions.openShipHold?.("cargo") },
        { path: "UI/Inflight/HUDOptions/ReleaseControl", label: word("UI/Inflight/HUDOptions/ReleaseControl", "Release Control"), run: () => this.actions.releaseGunnerSeat?.(id) },
      ];
      // openFunctions.GetOpenShipHoldMenus: the active ship (not a capsule) - Open Cargohold (eveicon.inventory), then each
      // hold the ship has in the client's order; read through gridcheck on the client's Porpoise: Open Cargohold, Open
      // Drone Bay, Open Fleet Hangar, Open Fuel Bay, Open General Mining Hold
      const present = new Set<string>([
        ...(this.options.miningSurvey?.()?.holds ?? []).filter((h) => h.present).map((h) => h.key),
        ...(this.actions.shipBays?.(id) ?? []).map((b) => b.key),
      ]);
      const holds: ContextEntry[] = e.groupID === 29 ? [] : OPEN_HOLD_ENTRIES.filter(([key]) => key === "cargo" || present.has(key)).map(([key, label, own]) => ({
        path: label, label: word(label, own), ...(key === "cargo" ? { icon: "res:/UI/Texture/eveicon/system_icons/inventory_16px.png" } : {}),
        run: () => this.actions.openShipHold?.(key),
      }));
      // the rest in menuHierarchy's order (groups read through gridcheck on the client's own-ship menu): Stop My Ship and
      // Activate Autopilot (OfferActivateAutopilot: not on autopilot), Track (OfferSetAsCameraInterest: not already the
      // camera's interest) and Look At My Ship (UI/Inflight/ResetCamera); Show Info; the holds; the group's overview
      // toggle; Reconnect To Lost Drones (a drone-capable ship, not warping)
      const selfGroup = e.groupID ?? null;
      if (this.actions.cloneCapable?.(id)) {
        const path = "UI/Ship/ShipConfig/ShipConfig";
        holds.push({ path, label: word(path, "Ship Configuration"), run: () => this.actions.runCommand?.("OpenShipConfig") });
      }
      const cynos = this.actions.cynoMenu?.(id);
      if (cynos?.length) {
        const path = "UI/CapitalNavigation/CapitalNavigationWindow/OpenJumpNavigation";
        holds.push({ path, label: word(path, "Open Capital Navigation"), run: () => this.actions.runCommand?.("OpenCapitalNavigation") }, ...cynos);
      }
      const tail: (ContextEntry | null)[] = [];
      if (selfGroup !== null) tail.push(null, this.overviewToggleEntry(selfGroup));
      if (present.has("drone") && this.snapshot?.ship?.mode !== "WARP") {
        tail.push(null, { path: "UI/Commands/ReconnectToLostDrones", label: word("UI/Commands/ReconnectToLostDrones", "Reconnect To Lost Drones"), run: () => this.actions.runCommand?.("CmdReconnectToDrones") });
      }
      return [
        { path: e.groupID === 29 ? ACTION.stopPod : ACTION.stop,
          label: word(e.groupID === 29 ? "UI/Inflight/StopMyCapsule" : "UI/Inflight/StopMyShip", e.groupID === 29 ? "Stop My Capsule" : "Stop My Ship"), run: () => void this.stopShip() },
        ...(this.actions.autopilotOn?.() ? [] : [{ path: "UI/Inflight/ActivateAutopilot", label: word("UI/Inflight/ActivateAutopilot", "Activate Autopilot"), run: () => this.actions.runCommand?.("CmdToggleAutopilot") }]),
        // (one group with Track and Look At My Ship: the menu as menuDataFactory.CreateMenuDataWithEntries shows it, read
        // through gridcheck on the client's own ship - no line between Activate Autopilot and Track)
        ...(this.trackedObjective === id ? [] : [{ path: "UI/Inflight/SetAsCameraInterest", label: word("UI/Inflight/SetAsCameraInterest", "Track"), run: () => this.trackObject(id) }]),
        { path: "UI/Inflight/ResetCamera", label: word("UI/Inflight/ResetCamera", "Look At My Ship"), run: () => this.focusOn(null) },
        null,
        showInfo,
        // OfferEnterStarbasePassword (the active ship, not in a structure): its own group (17, hierarchy 5), after Show Info
        ...(this.actions.enterShipPassword ? [null, { path: "UI/Inflight/POS/EnterStarbasePassword", label: word("UI/Inflight/POS/EnterStarbasePassword", "Enter Starbase Forcefield Password"), run: () => this.actions.enterShipPassword?.() }] : []),
        // OfferPilotMenu (a ship with an owner): "Pilot (<name>)" with one's own CharacterMenu, after Show Info
        ...((): (ContextEntry | null)[] => { const p = e.characterID ? this.options.pilotMenu?.(e.characterID, { corporationID: e.corporationID ?? null, allianceID: e.allianceID ?? null }) ?? null : null; return p ? [null, p] : []; })(),
        // OfferSetName (one's own specific thing; a ship's through the ship naming window), CONFIGGROUP
        ...(this.actions.renameShip ? [null, { path: "UI/Commands/SetName", label: word("UI/Commands/SetName", "Set Name"), run: () => this.actions.renameShip?.(id) }] : []),
        ...(holds.length ? [null, ...holds] : []),
        ...tail,
        // OfferEjectFromShip (the active ship, not a capsule), DESTRUCTIVE: last
        // OfferSafeLogoff (the active ship, not warping, not already logging off), group 17 ahead of Eject: Log Off Safely
        ...(this.actions.safeLogoff && this.snapshot?.ship?.mode !== "WARP" && !this.actions.loggingOffSafely?.()
          ? [null, { path: "UI/Inflight/SafeLogoff", label: word("UI/Inflight/SafeLogoff", "Log Off Safely"), run: () => this.actions.safeLogoff?.() }] : []),
        ...(e.groupID !== 29 && this.actions.ejectFromShip ? [null, {
          path: "UI/Inflight/EjectFromShip", label: word("UI/Inflight/EjectFromShip", "Eject"),
          run: () => this.actions.ejectFromShip?.(id, () => this.capsuleWarning.eject(id)),
        }] : []),
        // OfferSelfDestructShip (not warping, not counting down: the slim item's selfDestructTime) or, counting down,
        // OfferAbortSelfDestructShip - DESTRUCTIVE, after Eject (_CelestialMenu 1652)
        ...((): ContextEntry[] => {
          const counting = this.live.park.slimItems.get(id)?.get("selfDestructTime") != null;
          if (counting && this.actions.abortSelfDestructShip) return [{ path: "UI/Inflight/AbortSelfDestruct", label: word("UI/Inflight/AbortSelfDestruct", "Abort Self-Destruct"), run: () => this.actions.abortSelfDestructShip?.(id) }];
          if (!counting && this.snapshot?.ship?.mode !== "WARP" && this.actions.selfDestructShip) return [{ path: "UI/Inflight/SelfDestructShipOrPod", label: word("UI/Inflight/SelfDestructShipOrPod", "Self-Destruct..."), run: () => this.actions.selfDestructShip?.(id, e.groupID === 29) }];
          return [];
        })(),
      ];
    }
    const group = e.groupID ?? null;
    const category = (e as Entity & { categoryID?: number | null }).categoryID ?? null;
    const dist = this.distanceTo(e);
    const warping = this.snapshot?.ship?.mode === "WARP";
    const { celestial: planetMoonBelt, approach, keep, warp, align } = movementOffers(e, dist, ship, maneuver, warping);
    const travel = this.travelFor(e);
    const dockable = travel?.kind === "dock";
    const stargate = travel?.kind === "stargate";
    const current = fmtDistance(dist);
    // movementFunctions._GetRangeMenu: the ranges, the current distance (OrbitAtCurrentRange / KeepAtCurrentRange), and
    // Set Default (SetDefaultWarpRange) - the same ranges, each made the action's default (defaultRangeUtils)
    const setDefault = (kind: DefaultDistanceKind, values: readonly number[], label: (r: number) => string): ContextEntry => ({
      label: word("UI/Inflight/Submenus/SetDefaultWarpRange", "Set Default"),
      sub: values.map(r => ({
        label: (this.actionDistance(kind) === r ? "✓ " : "") + label(r),
        run: () => this.keepDistance(kind, r),
      })),
    });
    const ranges = (kind: DefaultDistanceKind, values: readonly number[], currentLabel: string, fn: (r: number) => void): (ContextEntry | null)[] => [
      ...values.map((r) => ({ label: fmtDistance(r), run: () => fn(r) })),
      { label: word(currentLabel, `Current ${current}`, { currentDistance: current }), run: () => fn(dist) },
      null,
      setDefault(kind, values, (r) => fmtDistance(r)),
    ];
    const orbitRanges = [500, 1000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 30000];
    const warpRanges = [0, 10000, 20000, 30000, 50000, 70000, 100000];
    const within = (r: number) => word("UI/Inflight/WarpToWithin", `Within ${fmtDistance(r)}`, { distance: fmtDistance(r) });
    const out: (ContextEntry | null)[] = [];
    const board = this.options.boardFlexStructure;
    if (board && e.typeID && isFlexStructure(e.typeID) && this.canBoardStructure(id, e.typeID)) {
      const typeID = e.typeID, label = word(ACTION.boardStructure, "Board Structure");
      out.push({ path: ACTION.boardStructure, label, run: run(label, () => board(id, typeID)) });
    }
    if (this.actions.boardShip && canBoardInSpace(e, dist, ship || this.inFlexSeat(), warping)) {
      out.push({ path: ACTION.board, label: word(ACTION.board, "Board Ship"), run: () => this.actions.boardShip?.(id, e.typeID) });
    }
    // The drone's own entries (menusvc._DroneMenu) fall in menuUtil's groups as the client sorts them: Engage / Mine /
    // Salvage (ACTIONSGROUP) first; Return and Orbit, Return to Drone Bay, Scoop to Drone Bay (CHANGESGROUP) with the
    // scoops after Show Info and the overview entry; Abandon Drone (DESTRUCTIVEGROUP) last (read off the live client's
    // menu for its own idle Mining Drone I)
    const droneChanges: ContextEntry[] = [...droneExtra];
    const droneFleet: ContextEntry[] = [];
    let droneAbandon: ContextEntry | null = null;
    // CelestialChecker.OfferDroneMenu (menusvc._DroneMenu, DroneChecker's offers)
    if ((category === 18 || e.kind === "drone") && !e.isMoribund && this.actions.droneOrder) {
      const host = this.snapshot?.ship;
      const ego = this.snapshot?.entities.find(x => x.isSelf);
      const me = ego?.characterID ?? ego?.ownerID;
      const owned = me != null && e.ownerID === me;
      const hasState = e.droneActivity != null || e.controllerID != null;
      const controlled = !!host && e.controllerID === host.itemID;
      const mining = group === 101, salvage = group === 1159, unanchoring = group === 470;
      const order = (kind: "primary" | "orbit" | "bay" | "scoop" | "abandon") => () => this.actions.droneOrder?.(kind, [id]);
      if (controlled && !mining && !unanchoring && !salvage) out.push({ path: "UI/Drones/EngageTarget", label: word("UI/Drones/EngageTarget", "Engage Target"), run: order("primary") });
      if (controlled && mining) out.push({ path: "UI/Drones/MineWithDrone", label: word("UI/Drones/MineWithDrone", "Mine"), run: order("primary") });
      else if (controlled && salvage) out.push({ path: "UI/Drones/Salvage", label: word("UI/Drones/Salvage", "Salvage"), run: order("primary") });
      if (controlled && owned) droneChanges.push({ path: "UI/Drones/ReturnDroneAndOrbit", label: word("UI/Drones/ReturnDroneAndOrbit", "Return and Orbit"), run: order("orbit") });
      if (hasState && owned) droneChanges.push({ path: "UI/Drones/ReturnDroneToBay", label: word("UI/Drones/ReturnDroneToBay", "Return to Drone Bay"), run: order("bay") });
      // DroneChecker requires an in-space ship within warp distance and no state for this drone.
      if (ship && host && !hasState && dist >= 0 && dist <= 150_000) {
        droneChanges.push({ path: "UI/Drones/ScoopDroneToBay", label: word("UI/Drones/ScoopDroneToBay", "Scoop to Drone Bay"), run: order("scoop") });
      }
      // OfferDroneAssist / OfferDroneGuard: one's own drone under the active ship's control, in a fleet - each a
      // submenu of GetFleetMemberMenu (the members in the ballpark save the pilot, by name; the watchlist's first under
      // Watch List; past 20, by letters; none, No Valid Options)
      if (owned && controlled && this.actions.inFleet?.() && this.actions.droneFleetOrder) {
        const members = this.fleetMemberMenu((charID) => () => this.actions.droneFleetOrder?.("assist", charID, [id]), word);
        const guard = this.fleetMemberMenu((charID) => () => this.actions.droneFleetOrder?.("guard", charID, [id]), word);
        droneFleet.push({ path: "UI/Drones/DroneAssist", label: word("UI/Drones/DroneAssist", "Assist"), sub: members });
        droneFleet.push({ path: "UI/Drones/DroneGuard", label: word("UI/Drones/DroneGuard", "Guard"), sub: guard });
      }
      if (owned && hasState) droneAbandon = { path: "UI/Drones/AbandonDrone", label: word("UI/Drones/AbandonDrone", "Abandon Drone"), run: order("abandon") };
      // (the drone's order heads the movement group, as the client's Engage Target: no line after it)
    }
    // Orbit / KeepAtRange / WarpToMenuEntryData.GetTextDescriptive: the entry with its default distance (GetActionTextWithDistance:
    // SelectedItemActionWithDist, "Orbit (1,000 m)" on the client)
    const withDist = (label: string, d: number) => this.actions.word?.("UI/Menusvc/MenuHints/SelectedItemActionWithDist", { actionName: label, distanceString: fmtDistance(d) }) ?? label;
    // GetMoonMiningPointMenu comes before the ordinary warp to the moon.
    if (ship && group === 8 && this.actions.warpToMoonMiningPoint && !warping && dist >= 150_000 && this.hasMiningPoint(id)) {
      const d = this.warpRange();
      const toPoint = (r: number) => run("Warp", () => this.actions.warpToMoonMiningPoint!(id, r));
      out.push({ path: "UI/Inflight/MoonMiningPoint", label: word("UI/Inflight/MoonMiningPoint", "Moon Mining Point"), sub: [
        { path: "UI/Inflight/WarpToMoonMiningPoint", label: word("UI/Inflight/WarpToMoonMiningPoint", `Warp to Mining Point Within ${fmtDistance(d)}`, { distance: fmtDistance(d) }), run: toPoint(d) },
        { path: "UI/Inflight/Submenus/WarpToWithin", label: word("UI/Inflight/Submenus/WarpToWithin", "Warp to Within"),
          sub: [...warpRanges.map((r) => ({ label: within(r), run: toPoint(r) })), null, setDefault("WarpTo", warpRanges, within)] },
        ...(this.actions.fleetWarpEntries?.({ kind: "moonMiningPoint", id }) ?? []),
      ] });
    }
    if (warp) {
      const d = this.warpRange();
      out.push({
        path: "UI/Inflight/Submenus/WarpToWithin",
        label: withDist(word("UI/Inflight/Submenus/WarpToWithin", "Warp to Within"), d), icon: I("warp_to"),
        run: run("Warp", () => this.actions.warpTo(id, d)),
        sub: [...warpRanges.map((r) => ({ label: within(r), run: run("Warp", () => this.actions.warpTo(id, r)) })), null, setDefault("WarpTo", warpRanges, within)],
      });
      out.push(...(this.actions.fleetWarpEntries?.({ kind: "item", id }) ?? []));
    }
    if (approach) {
      out.push({ path: "UI/Inflight/ApproachObject", label: word("UI/Inflight/ApproachObject", "Approach"), icon: I("approach"), run: run("Approach", () => this.actions.approach(id)) });
      const orbitD = this.actionDistance("Orbit"), keepD = this.actionDistance("KeepAtRange");
      out.push({ path: "UI/Inflight/OrbitObject", label: withDist(word("UI/Inflight/OrbitObject", "Orbit"), orbitD), icon: I("orbit"), run: run("Orbit", () => this.actions.orbit(id, orbitD)),
        sub: ranges("Orbit", orbitRanges, "UI/Inflight/OrbitAtCurrentRange", (r) => void this.act("Orbit", () => this.actions.orbit(id, r))) });
      if (keep) out.push({ path: "UI/Inflight/Submenus/KeepAtRange", label: withDist(word("UI/Inflight/Submenus/KeepAtRange", "Keep at Range"), keepD), icon: I("keep_at_distance"), run: run("Keep at Range", () => this.actions.keepAtRange(id, keepD)),
        sub: ranges("KeepAtRange", orbitRanges, "UI/Inflight/KeepAtCurrentRange", (r) => void this.act("Keep at Range", () => this.actions.keepAtRange(id, r))) });
    } else if (align) {
      out.push({ path: "UI/Inflight/AlignTo", label: word("UI/Inflight/AlignTo", "Align to"), icon: I("align_to"), run: run("Align", () => this.actions.alignTo(id)) });
    }
    if (travel && travel.offer !== "hidden") {
      const { title, action, offer, reason, kind } = travel;
      out.push({ path: action.path, label: title, icon: I(action.icon),
        ...(offer === "ready" ? { run: run(title, () => this.useTravel(e, kind)) }
          : { disabled: reason ?? word("UI/Common/Unavailable", "Unavailable") }) });
    }
    // (the client's menu shows the movement entries, Look at, Track and the lock as one group)
    // OfferLookAtObject (not the thing looked at) / OfferResetCamera (isLookingAtMe): Look At My Ship on the thing the
    // camera already looks at
    if (!warping && this.lookAt === id) out.push({ path: "UI/Inflight/ResetCamera", label: word("UI/Inflight/ResetCamera", "Look At My Ship"), run: () => this.focusOn(null) });
    else if (!warping && group !== 7 && group !== 8) out.push({ path: "UI/Inflight/LookAtObject", label: word("UI/Inflight/LookAtObject", "Look at"), run: () => this.focusOn(id) });
    out.push({ path: "UI/Inflight/SetAsCameraInterest", label: word("UI/Inflight/SetAsCameraInterest", "Track"), run: () => this.trackObject(id) });
    // (OfferCancelLockTarget: a lock being made offers no Lock Target here, its Cancel Locking Attempt at the menu's end)
    const lockingNow = !this.locked.has(id) && (this.lockingIDs.has(id) || this.acquiringTargets.has(id));
    if (this.locked.has(id)) out.push({ path: "UI/Inflight/UnlockTarget", label: word("UI/Inflight/UnlockTarget", "Unlock Target"), icon: I("target"), run: run("Unlock Target", () => this.unlockTracked(id)) });
    else if (!lockingNow && !planetMoonBelt && this.snapshot?.ship?.groupID !== 29 && this.snapshot?.ship?.typeID !== 670) {
      const lockRange = this.actions.shipAttribute?.(76) ?? null;
      if (lockRange === null || dist < lockRange) out.push({ path: "UI/Inflight/LockTarget", label: word("UI/Inflight/LockTarget", "Lock Target"), icon: I("target"), run: run("Lock Target", () => this.lockTracked(id)) });
    }
    // OfferFleetTagItem (not the pilot's own ship, a planet, moon or belt; a fleet commander): Tag Item - Number ( 0 to
    // 9) and Letter ( A to J, X, Y, Z) - and Untag Item
    if (!e.isSelf && !planetMoonBelt && this.actions.inFleet?.() && this.actions.fleetCommander?.() && this.actions.tagItem) {
      out.push(null, ...fleetTagMenu(word, mark => this.actions.tagItem?.(id, mark)));
    }
    out.push(null, showInfo);
    // _CelestialMenu (2050): a ship with a pilot not the pilot's own, "Pilot (<name>)" with the CharacterMenu after Show Info, a group of its own (read through gridcheck)
    if (e.characterID && !e.isSelf && this.options.pilotMenu) { const pilot = this.options.pilotMenu(e.characterID, { corporationID: e.corporationID ?? null, allianceID: e.allianceID ?? null }); if (pilot) out.push(null, pilot); }
    out.push(null);
    if (stargate) out.push({ path: "UI/Inflight/AddFirstWaypoint", label: word("UI/Inflight/AddFirstWaypoint", "Add as First Waypoint"), run: () => this.actions.addWaypoint?.(id) });
    else if (dockable && this.actions.setDestination) {
      out.push({ path: "UI/Inflight/SetDestination", label: word("UI/Inflight/SetDestination", "Set Destination"), icon: "res:/UI/Texture/eveicon/system_icons/set_destination_16px.png", run: () => this.actions.setDestination?.(id) });
      out.push({ path: "UI/Inflight/AddWaypoint", label: word("UI/Inflight/AddWaypoint", "Add Waypoint"), run: () => this.actions.addWaypoint?.(id) });
    }
    // overviewMenuUtil: a group not shown is offered to the Overview before Save Location...; one shown is taken off at the foot
    const groupName = group !== null ? this.names?.groups[String(group)]?.[0] ?? "" : "";
    // (more than one overview open: GetToggleEntry's Toggle Overview Visibility, in Add's place - NAVIGATIONGROUP2 - and
    // nothing at the foot)
    const multiToggle = group !== null ? this.overviewToggleMulti(group, groupName) : null;
    const shownInOverview = group !== null && this.overview.groupShown(group) && !multiToggle;
    if (multiToggle) out.push(multiToggle);
    else if (group !== null && !shownInOverview) out.push({ path: "UI/Overview/AddGroupToOverview", label: word("UI/Overview/AddGroupToOverview", `Add ${groupName} to Overview`, { groupName }), run: () => this.overview.setGroupShown(group, true) });
    const comps = spaceComponentsNow();
    const services = this.servicesFor(e, ship, dist);
    const mine = e.ownerID != null && e.ownerID === this.snapshot?.ship?.ownerID;
    if (services.canFit && this.actions.openFitting) {
      out.push({ path: FITTING_SERVICE_LABEL, label: word(FITTING_SERVICE_LABEL, "Use Fitting Service"), run: () => this.actions.openFitting?.() });
    }
    // OfferBookmarkLocation: not an entity, drone, ship or fighter
    if (this.actions.saveLocation && category !== 11 && category !== 6 && category !== 18 && category !== 87) out.push({ path: "UI/Inflight/BookmarkLocation", label: word("UI/Inflight/BookmarkLocation", "Save Location..."), run: () => this.actions.saveLocation?.(id, e.typeID ?? null) });
    // OfferSetName: one's own specific thing (not a drone, fighter or biomass, not a ship: that is the ship naming
    // window), after Save Location...
    if (mine && !e.isSelf && e.kind !== "drone" && e.kind !== "fighter" && category !== 6 && category !== 18 && category !== 87 && this.actions.setName) {
      // (read through gridcheck on a pilot's own Mobile Depot: Save Location..., Set Name, Open Cargo and the scoops each a
      // group of their own, the scoops with the overview group's entry)
      out.push(null);
      out.push({ path: "UI/Commands/SetName", label: word("UI/Commands/SetName", "Set Name"), run: () => this.actions.setName?.(id, e.name ?? "") });
    }
    if (services.canOpen && this.actions.openCargo) {
      out.push(null);
      out.push({ path: OPEN_CARGO_LABEL, label: word(OPEN_CARGO_LABEL, "Open Cargo"), run: run("Open Cargo", () => this.actions.openCargo!(id)) });
    }
    // menuHierarchy places access and storage beside the other containers,
    // before scoop commands, overview removal, broadcasts and window tails.
    if (bays.length) out.push(null, ...bays);
    // (the drone group under a line of its own, after Add ... to Overview)
    // OfferScoopToCargoHold (IsScoopable) and OfferScoopToFleetHangar (the same, a ship with hasFleetHangars, 911)
    const scoops: ContextEntry[] = [];
    if (ship && this.isScoopable(e, comps)) {
      if (category === 87 && this.actions.scoopFighter) {
        const add = (flag: 5 | 155 | 158, path: string, label: string) => scoops.push({
          path, label: word(path, label), run: run("Scoop", () => this.actions.scoopFighter!(id, flag)),
        });
        add(5, "UI/Inflight/ScoopToCargoHold", "Scoop to Cargo Hold");
        if ((this.actions.shipAttribute?.(2055) ?? 0) > 0) add(158, "UI/Inflight/ScoopToFighterBay", "Scoop to Fighter Bay");
        if ((this.actions.shipAttribute?.(911) ?? 0) > 0) add(155, "UI/Inflight/ScoopToFleetHangar", "Scoop to Fleet Hangar");
      } else if (category !== 87 && this.actions.scoopToCargo) {
        scoops.push({ path: SCOOP_CARGO_LABEL, label: word(SCOOP_CARGO_LABEL, "Scoop to Cargo Hold"), run: run("Scoop", () => this.actions.scoopToCargo!(id)) });
        if ((this.actions.shipAttribute?.(911) ?? 0) > 0 && this.actions.scoopToFleetHangar) {
          scoops.push({ path: "UI/Inflight/ScoopToFleetHangar", label: word("UI/Inflight/ScoopToFleetHangar", "Scoop to Fleet Hangar"), run: run("Scoop", () => this.actions.scoopToFleetHangar!(id)) });
        }
      }
    }
    const hostID = this.snapshot?.ship?.itemID;
    if (ship && hostID && this.actions.scoopToMaintenance && canScoopVessel(e, hostID, this.actions.shipAttribute?.(907))) {
      scoops.push({ path: SCOOP_VESSEL_LABEL, label: word(SCOOP_VESSEL_LABEL, "Scoop to Ship Maintenance Bay"),
        run: run("Scoop", () => this.actions.scoopToMaintenance!(id, hostID)) });
    }
    // a drone's: its drone entries under a line of their own, after Add ... to Overview, and its scoops in that same
    // group, no line between (read through gridcheck on a pilot's own Mining Drone I: Return and Orbit, Return to Drone
    // Bay, Scoop to Cargo Hold, Scoop to Fleet Hangar together)
    if (droneChanges.length) { out.push(null, ...droneChanges, ...scoops); scoops.length = 0; }
    if (group === 7 && this.options.viewPlanet) out.push({ path: "UI/PI/Common/ViewInPlanetMode", label: word("UI/PI/Common/ViewInPlanetMode", "View Planetary Industry"), icon: I("enter_planet_view"), run: () => void this.options.viewPlanet?.(id) });
    if (group === 7) {
      const { moons, office, skyhook } = planetDestinations(id, this.snapshot?.entities ?? [], this.orbits);
      out.push(null);
      const moonLabel = word("UI/Menusvc/MoonsMenuOption", "Moons");
      out.push({ path: "UI/Menusvc/MoonsMenuOption", label: moonLabel, icon: null,
        disabled: moons === null ? "Moon orbits are unavailable for this system" : null,
        sub: moons?.length ? moons.map(({ entity, itemID, index }) => ({
          label: word("UI/Inflight/Submenus/MoonX", `Moon ${index}`, { moonNumber: index }),
          run: !ship ? undefined : run("Warp", () => this.actions.warpTo(itemID, this.warpRange())),
          ...(entity ? { sub: this.contextEntries(entity) } : {}),
        })) : [{ label: word("UI/Menusvc/PlanetHasNoMoons", "This planet has no moons"), run: () => {} }] });
      const orbital = (item: Entity | undefined, path: string, fallback: string) => {
        if (item) out.push({ path, label: word(path, fallback),
          run: !ship ? undefined : run("Warp", () => this.actions.warpTo(item.itemID, this.warpRange())), sub: this.contextEntries(item) });
      };
      orbital(office, "UI/PI/Common/CustomsOffice", "Customs Office");
      orbital(skyhook, "UI/OrbitalSkyhook/OrbitalSkyhook", "Orbital Skyhook");
    }
    // _CelestialMenu's fleet broadcasts (in the client's listing after the rest): Broadcast: Target (OfferBroadcastTarget:
    // not the pilot's own ship, within maxFleetBroadcastTargetDistance), Warp to and Align to (OfferBroadcastWarpTo: not
    // an entity, drone, ship or fighter), Jump to (a stargate), Repair Target (OfferBroadcastHealTarget)
    const broadcasts: ContextEntry[] = [];
    if (this.actions.inFleet?.() && this.actions.broadcastOnItem) {
      const B = (n: string) => `res:/UI/Texture/classes/Fleet/Broadcast/16/${n}.png`;
      const send = (name: "Target" | "HealTarget" | "WarpTo" | "AlignTo" | "JumpTo") => () => this.actions.broadcastOnItem?.(name, id, e.typeID ?? null);
      const inRange = dist < 10_000_000;
      const noWarpKind = e.kind === "ship" || e.kind === "drone" || e.kind === "npc" || e.kind === "fighter" || category === 11 || category === 6 || category === 18 || category === 87;
      if (!e.isSelf && inRange) broadcasts.push({ path: "UI/Fleet/FleetBroadcast/Commands/BroadcastTarget", label: word("UI/Fleet/FleetBroadcast/Commands/BroadcastTarget", "Broadcast: Target"), icon: B("target"), run: send("Target") });
      if (!noWarpKind) {
        broadcasts.push({ path: "UI/Fleet/FleetBroadcast/Commands/BroadcastWarpTo", label: word("UI/Fleet/FleetBroadcast/Commands/BroadcastWarpTo", "Broadcast: Warp to"), icon: B("warpTo"), run: send("WarpTo") });
        broadcasts.push({ path: "UI/Fleet/FleetBroadcast/Commands/BroadcastAlignTo", label: word("UI/Fleet/FleetBroadcast/Commands/BroadcastAlignTo", "Broadcast: Align to"), icon: B("alignTo"), run: send("AlignTo") });
      }
      if (stargate) broadcasts.push({ path: "UI/Fleet/FleetBroadcast/Commands/BroadcastJumpTo", label: word("UI/Fleet/FleetBroadcast/Commands/BroadcastJumpTo", "Broadcast: Jump to"), icon: B("jumpTo"), run: send("JumpTo") });
      if (inRange) broadcasts.push({ path: "UI/Fleet/FleetBroadcast/Commands/BroadcastHealTarget", label: word("UI/Fleet/FleetBroadcast/Commands/BroadcastHealTarget", "Broadcast: Repair Target"), icon: "res:/UI/Texture/eveicon/system_icons/heal_first_aid_16px.png", run: send("HealTarget") });
    }
    if (scoops.length && !(group !== null && shownInOverview)) out.push(null, ...scoops);
    if (group !== null && shownInOverview) out.push(null, ...scoops, { path: "UI/Overview/RemoveGroupFromOverview", label: word("UI/Overview/RemoveGroupFromOverview", `Remove ${groupName} from Overview`, { groupName }), run: () => this.overview.setGroupShown(group, false) });
    out.push(...droneFleet);
    if (broadcasts.length) out.push(null, ...broadcasts);
    const portal = this.portalEntry(e);
    if (portal) out.push(null, { path: THROUGH_PORTAL, label: portal.title, run: run(portal.title, portal.run) });
    // OfferMarkWreckNotViewed / OfferMarkWreckViewed (wrecksvc), a group of its own after the broadcasts
    if (e.kind === "wreck") {
      const seen = isViewedWreck(id);
      out.push(null, seen
        ? { path: "UI/Inflight/MarkWreckNotViewed", label: word("UI/Inflight/MarkWreckNotViewed", "Mark Wreck as Not Viewed"), run: () => markWreckViewed(id, false) }
        : { path: "UI/Inflight/MarkWreckViewed", label: word("UI/Inflight/MarkWreckViewed", "Mark Wreck as Viewed"), run: () => markWreckViewed(id, true) });
    }
    if (droneAbandon) out.push(null, droneAbandon);
    // OfferAbandonWreck (a wreck the pilot has the loot right to, not abandoned) / OfferAbandonCargo (a cargo container
    // the pilot has the loot right to): the one, and all of its group nearby (read through gridcheck on the client's own
    // wreck: ... Mark Wreck as Viewed | Abandon Wreck, Abandon All Nearby Wrecks)
    if ((e.kind === "wreck" || e.groupID === 12) && this.actions.abandonLoot && lootRightOf(e) && !(e.kind === "wreck" && abandonedOf(e))) {
      const wreck = e.kind === "wreck";
      out.push(null,
        { path: wreck ? "UI/Inflight/AbandonWreack" : "UI/Inflight/AbandonCargo", label: word(wreck ? "UI/Inflight/AbandonWreack" : "UI/Inflight/AbandonCargo", wreck ? "Abandon Wreck" : "Abandon Cargo"), run: () => this.actions.abandonLoot?.(id, false) },
        { path: wreck ? "UI/Inflight/AbandonAllWrecks" : "UI/Inflight/AbandonAllCargo", label: word(wreck ? "UI/Inflight/AbandonAllWrecks" : "UI/Inflight/AbandonAllCargo", wreck ? "Abandon All Nearby Wrecks" : "Abandon All Nearby Cargo"), run: () => this.actions.abandonLoot?.(id, true) });
    }
    // _CelestialMenu: menuEntries += [None], then CancelLockTarget (targetSvc.CancelAddTarget) while the lock is being made
    if (lockingNow) out.push(null, { path: "UI/Inflight/CancelLockTarget", label: word("UI/Inflight/CancelLockTarget", "Cancel Locking Attempt"), run: run("Cancel Locking Attempt", () => this.unlockTracked(id)) });
    // an empty group draws no line: no two lines together, none first or last
    return out.filter((x, i, all) => x !== null || (i > 0 && i < all.length - 1 && all[i - 1] !== null));
  }

  /**
   * LocationArrivalIndicationService.check_indicate_arrival on the warp's end: the thing warped to, else the nearest
   * asteroid belt within 100 km of its surface (get_closest_location_slim_item); a belt, planet, station or solar
   * system shows its banner (locationBanner.ts).
   */
  private async indicateArrival(snap: Snapshot, itemID: number | null): Promise<void> {
    if (this.travel) return;
    const fresh = this.temporaryIndication.beginArrival();
    const current = () => !this.travel && fresh();
    if (await this.indicateArrivalDungeon(snap, current) || !current()) return;
    let e = itemID === null ? null : snap.entities.find((x) => x.itemID === itemID) ?? null;
    if (!e) e = snap.entities.find((x) => x.groupID === 9 && this.distanceTo(x) <= 100_000) ?? null;
    if (!e || ![9, 7, 15, 5].includes(e.groupID ?? -1)) return;
    const word = (label: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? null;
    let text: { text: string; colored?: { from: number; to: number; color: string } } | null = null;
    if (e.groupID === 9) {
      // indicate_arrived_at_asteroid_belt: get_depletion_status_for_belt - the harvestable things here by type (asteroids,
      // harvestable clouds) against the belt's original counts - and get_formatted_depletion_status_text
      const original = await beltOriginalCounts(e.itemID);
      const now = new Map<number, number>();
      for (const x of this.snapshot?.entities ?? snap.entities) {
        if ((x.categoryID === 25 || x.groupID === 711) && x.typeID != null) now.set(x.typeID, (now.get(x.typeID) ?? 0) + 1);
      }
      const status = original ? depletionStatus(now, original) : null;
      const [label, own] = status === null ? [null, "None"] : DEPLETION_LABELS[status];
      const statusText = label ? word(label) ?? own : own;
      const full = word(DEPLETION_FORMATTED_LABEL, { color: "", status: statusText }) ?? `Depletion Status: ${statusText}`;
      const at = full.lastIndexOf(statusText);
      text = { text: full, colored: at < 0 ? undefined : { from: at, to: at + statusText.length, color: status === null ? "#fff" : DEPLETION_COLORS[status] } };
    } else if (e.groupID === 7) {
      const label = PLANET_TYPE_LABELS[e.typeID ?? -1];
      const t = label ? word(label) : null;
      text = t ? { text: t } : null;
    }
    const [title, caption] = locationNameParts(this.nameOf(e));
    if (!current()) return;
    this.clearTemporaryIndication();
    this.locationBanner.show(title, caption, text);
  }

  /**
   * _indicate_arrival_dungeon: in a dungeon that is one of the system's anomalies, the system's name over the site's
   * (the title the system's name, the caption the site's), an ore site's (a resource-harvesting archetype's) text its
   * depletion status against the dungeon room's original asteroids (get_depletion_status_for_dungeon), shown 8 s.
   */
  private async indicateArrivalDungeon(snap: Snapshot, current: () => boolean): Promise<boolean> {
    const site = await this.actions.arrivalDungeonSite?.().catch(() => null);
    if (!site || !current()) return false;
    const word = (label: string, args?: Readonly<Record<string, string | number>>) => this.actions.word?.(label, args) ?? null;
    let text: { text: string; colored?: { from: number; to: number; color: string } } | null = null;
    if (site.archetypeID !== null && RESOURCE_HARVESTING_ARCHETYPES.has(site.archetypeID)) {
      const original = await dungeonOriginalCounts(site.dungeonID, site.roomID);
      if (original) {
        const now = new Map<number, number>();
        for (const x of this.snapshot?.entities ?? snap.entities) {
          if ((x.categoryID === 25 || x.groupID === 711) && x.typeID != null) now.set(x.typeID, (now.get(x.typeID) ?? 0) + 1);
        }
        const status = depletionStatus(now, original);
        const [label, own] = DEPLETION_LABELS[status];
        const statusText = word(label) ?? own;
        const full = word(DEPLETION_FORMATTED_LABEL, { color: "", status: statusText }) ?? `Depletion Status: ${statusText}`;
        const at = full.lastIndexOf(statusText);
        text = { text: full, colored: at < 0 ? undefined : { from: at, to: at + statusText.length, color: DEPLETION_COLORS[status] } };
      }
    }
    if (!current()) return false;
    this.clearTemporaryIndication();
    this.locationBanner.show(site.systemName, site.name, text, 8000);
    return true;
  }

  /**
   * TargetInBar.OnDroneStateChange2: the active ship's drones in combat, engage, mining or salvaging whose drone state
   * targets this one (michelle.GetDroneState: one's own), counted by type - UpdateDroneHint's DroneHintLine "<type>:
   * <count>" each, joined under DroneHintLabel ("Drones").
   */
  private targetDrones(targetID: number): { hint: string } | null {
    const shipID = this.snapshot?.ship?.itemID ?? null;
    if (shipID === null) return null;
    const byType = new Map<number, number>();
    for (const x of this.snapshot?.entities ?? []) {
      if (x.controllerID !== shipID || x.targetEntityID !== targetID || x.typeID == null) continue;
      if (!["fighting", "repairing", "mining", "salvaging"].includes(x.droneActivity ?? "")) continue;
      byType.set(x.typeID, (byType.get(x.typeID) ?? 0) + 1);
    }
    if (byType.size === 0) return null;
    const lines = [...byType].map(([typeID, n]) => `${this.names?.types[String(typeID)]?.[0] ?? typeID}: ${n}`).join("\n");
    const MARK = "@@droneHintLines@@";
    const head = this.actions.word?.("UI/Inflight/Target/DroneHintLabel", { droneHintLines: MARK }) ?? `Drones\n${MARK}`;
    return { hint: head.includes(MARK) ? head.replace(MARK, lines) : `Drones\n${lines}` };
  }

  private flashCapsuleEjected(): void {
    this.alertLabel.textContent = this.actions.word?.("UI/Inflight/CapsuleEjected") ?? "Capsule Ejected";
    this.capsuleFlash?.cancel();
    this.capsuleFlash = this.alertLabel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 2000 });
  }

  /** The optional fighter tray is mounted by the in-flight desktop. Keep its gauge controls
   * and ball readings with this exact view, including when the pilot changes hulls. */
  get legacyHud(): ShipHud | null {
    return this.shipHud instanceof ShipHud ? this.shipHud : null;
  }

  /** Keep the live target elements and their timers when changing the target overlay alone. */
  fullscreenTargets(layer: HTMLElement | null): (() => void) | undefined {
    if (this.stopped) return;
    const targets = this.targetBar.root;
    this.targetBar.closeControls();
    if (!layer) {
      targets.hidden = true;
      return () => { targets.hidden = false; };
    }
    const slot = document.createComment("target list");
    targets.replaceWith(slot);
    layer.append(targets);
    return () => {
      if (!this.stopped && targets.parentNode === layer) slot.replaceWith(targets);
      else slot.remove();
    };
  }

  /** Keep the original HUD and action caption alive, including module cycles. */
  showLegacyOverlay(layer: HTMLElement): (() => void) | undefined {
    const hud = this.legacyHud;
    if (!hud || this.stopped) return;
    const slot = document.createComment("flight HUD");
    hud.root.replaceWith(slot);
    hud.root.append(this.modeEl);
    layer.append(hud.root);
    return () => {
      if (!this.stopped && this.options.combatLayer) this.options.combatLayer.append(this.modeEl);
      if (!this.stopped && hud.root.parentNode === layer) slot.replaceWith(hud.root);
      else {
        if (hud.root.parentNode === layer) hud.root.remove();
        slot.remove();
      }
    };
  }


  fighterTelemetry(itemID: number) {
    const e = this.snapshot?.entities.find(row => row.itemID === itemID);
    if (!e || !this.snapshot?.ship) return null;
    return { damageTick: this.live.park.damageSeen.get(itemID), shield: e.shieldRatio ?? null, distance: this.distanceTo(e), speed: Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z) };
  }

  private distanceTo(e: Entity): number {
    const s = this.snapshot?.ship;
    if (!s) return 0;
    return Math.max(0, Math.hypot(e.position.x - s.position.x, e.position.y - s.position.y, e.position.z - s.position.z) - e.radius - s.radius);
  }

  private sceneFor: number | null = null;
  private orbits: readonly OrbitRow[] | null = null;
  private hasMiningPoint(moonID: number): boolean {
    return this.orbits?.some(row => row.itemID === moonID && row.groupID === 8 && row.hasMiningBeacon === true) ?? false;
  }
  /** The system's filtered sky and its original local texture. */
  private sceneEnv: THREE.WebGLRenderTarget | null = null;
  private reflectionSky: THREE.Texture | null = null;
  private reflectionProbe: VortexReflectionProbe | null = null;

  private dropReflections(): void {
    this.scene.environment = null;
    this.scene.environmentRotation.set(0, Math.PI, 0);
    this.reflectionProbe?.dispose();
    this.reflectionProbe = null;
    this.sceneEnv?.dispose();
    this.sceneEnv = null;
  }

  private discardLighting(): void {
    // Unregister the old renderer’s disposal callbacks while its context is
    // still lost. Otherwise a later resize or dock deletes stale GPU objects.
    this.dropReflections();
    this.spaceShadows.releaseTargets();
    this.bloom?.dispose();
    this.bloom = null;
    this.exposure.dispose();
    this.exposure = new DynamicExposure();
    for (const mark of this.marks.values()) {
      (mark.userData.vortex as ObservatoryVortex | undefined)?.invalidateLightmap();
    }
  }

  private updateReflections(eye: THREE.Vector3, quality: number, sources: VortexReflection[]): void {
    if (this.graphics.lost) return;
    // Build from the source cube on the first drawable frame, including after
    // WebGL recovery or when readScene finished while rendering was suspended.
    if (!this.sceneEnv && this.reflectionSky) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      try {
        this.sceneEnv = pmrem.fromCubemap(this.reflectionSky as THREE.CubeTexture);
        this.scene.environment = this.sceneEnv.texture;
      } finally {
        pmrem.dispose();
      }
    }
    if (this.reflectionSky && sources.length) {
      if (this.graphics.lost) return;
      this.reflectionProbe ??= new VortexReflectionProbe(this.renderer, this.reflectionSky);
      const texture = this.reflectionProbe.update(eye, quality, sources);
      if (texture) {
        this.scene.environment = texture;
        this.scene.environmentRotation.set(0, 0, 0);
      }
    } else if (this.reflectionProbe) {
      this.reflectionProbe.dispose();
      this.reflectionProbe = null;
      this.scene.environment = this.sceneEnv?.texture ?? null;
      this.scene.environmentRotation.set(0, Math.PI, 0);
    }
  }

  /** Whether the pilot's own ship and the system's sky are drawn, or could not be read: the loading screen goes then. */
  entryReady(): boolean {
    const shipID = this.snapshot?.ship?.itemID;
    const mark = shipID === undefined ? undefined : this.marks.get(shipID);
    return !!mark && this.skyDone && mark.userData.loadingModel !== true;
  }
  private skyDone = false;

  /**
   * The system's space scene, as the client draws it: its region's nebula cube map as the background, and the
   * nebula's reflection map for what the hulls reflect (sceneManager.GetResPathForLocation, EveSpaceScene's
   * NebulaMap and envMap1ResPath). The cube maps are EVE's, looked up in a world mirrored in z, and three
   * flips x when it samples a cube texture: together a half turn about y.
   */
  private async loadScene(solarSystemID: number): Promise<void> {
    this.sceneFor = solarSystemID;
    this.skyDone = false;
    this.orbits = null;
    void this.options.systemOrbits?.(solarSystemID).then(rows => {
      if (!this.stopped && this.sceneFor === solarSystemID) this.orbits = rows;
    }).catch(() => {});
    try { await this.readScene(solarSystemID); } finally { if (this.sceneFor === solarSystemID) this.skyDone = true; }
  }

  private async readScene(solarSystemID: number): Promise<void> {
    this.reflectionSky = null;
    this.dropReflections();
    setPlanetEnvironment(null);
    const info = await (await requestAsset(`/client-assets/scene/${solarSystemID}`, true)).json() as { name?: string; security?: number; maps?: Record<string, string> | null };
    if (this.stopped || this.sceneFor !== solarSystemID) return;
    this.options.onSystem?.(solarSystemID, typeof info.security === "number" ? info.security : null);
    if (info.name) this.setFallbackLocation(info.name, info.security ?? null);
    const halfTurn = new THREE.Euler(0, Math.PI, 0);
    if (info.maps?.nebula) {
      const nebula = await loadDds(info.maps.nebula);
      if (this.stopped || this.sceneFor !== solarSystemID) return;
      this.scene.background = nebula;
      this.scene.backgroundRotation.copy(halfTurn);
      this.scene.backgroundIntensity = 1.25; // EveSpaceScene.nebulaIntensity
      this.starfieldObj.visible = false;
    }
    if (info.maps?.reflection) {
      const refl = await loadDds(info.maps.reflection);
      if (this.stopped || this.sceneFor !== solarSystemID) return;
      this.reflectionSky = refl;
      setPlanetEnvironment(refl);
      this.scene.environmentIntensity = 1.55; // EveSpaceScene.reflectionIntensity
    }
  }

  private positionJumpBridge(gate: Entity, ship: Snapshot["ship"], position: THREE.Vector3, width: number, height: number): void {
    const mount = this.options.mountJumpBridge;
    const bridge = gate.jumpBridge;
    let panel = this.jumpBridgePanels.get(gate.itemID);
    const range = this.camera.position.distanceTo(position);
    const anchor = position.clone().project(this.screenCam);
    if (!mount || !bridge || !ship || ship.mode === "WARP" || range > 600_000 || anchor.z >= 1 || Math.abs(anchor.x) > 1.05 || Math.abs(anchor.y) > 1.05) {
      if (panel) {
        panel.destroy();
        panel.host.remove();
        this.jumpBridgePanels.delete(gate.itemID);
      }
      return;
    }
    const near = range <= 150_000;
    const allowed = this.travelFor(gate)?.offer === "ready";
    const signature = `${bridge.targetSystemID}:${bridge.activationState}:${bridge.chargeTag}:${ship.typeID}:${near}:${allowed}`;
    if (panel?.signature !== signature) {
      const state = { bridge, shipTypeID: ship.typeID, near, allowed, jump: () => this.useTravel(gate, "bridge") };
      if (!panel) {
        const host = document.createElement("div");
        host.className = "jump-bridge-bracket";
        this.brackets.appendChild(host);
        panel = { host, signature, ...mount(host, gate, state) };
        this.jumpBridgePanels.set(gate.itemID, panel);
      } else {
        panel.signature = signature;
        panel.update(state);
      }
    }
    const raised = position.clone();
    raised.y += 5_500;
    raised.project(this.screenCam);
    const projected = raised.z < 1 && Math.abs(raised.x) <= 1 && Math.abs(raised.y) <= 1 ? raised : anchor;
    const x = Math.min(width - 155, Math.max(155, (projected.x + 1) * width / 2));
    const y = Math.min(height - 38, Math.max(235, (1 - projected.y) * height / 2));
    panel.host.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }

  private polarizationOf(item: Entity, simNow: number | undefined): WormholePolarization | null {
    const read = this.options.wormholePolarization;
    if (!read || !hasJumpPolarization(item.typeID)) return null;
    const entry = this.polarization.get(item.itemID);
    if (!entry) {
      const pending: { timer: WormholePolarization | null } = { timer: null };
      this.polarization.set(item.itemID, pending);
      void read(item.itemID).then(timer => {
        const simAtReply = this.live.effectSimNow();
        if (this.polarization.get(item.itemID) === pending && timer && (simAtReply === undefined || timer.expiresAt > simAtReply)) {
          pending.timer = timer;
        }
      }).catch(() => {});
      return null;
    }
    if (simNow === undefined || !entry.timer) return null;
    if (entry.timer.expiresAt > simNow) return entry.timer;
    entry.timer = null;
    void playUiEvent("bounty_open_play");
    return null;
  }

  private frame(): void {
    if (this.stopped) return;
    this.flightCamera.transit.restore(this.camera, this.controls.target);
    this.frameCount++;
    const systemID = this.live.hello?.solarSystemID ?? null;
    if (systemID && systemID !== this.sceneFor) {
      this.speedOrders.cancel();
      this.abortMoveCommand();
      this.pendingMoves.clear();
      this.radial.close();
      this.warpTunnel.setSystem(systemID);
      void this.loadScene(systemID);
    }
    this.live.frame();
    const park = this.live.park;
    let snap: Snapshot | null = null;
    if (park.validState) {
      snap = projectSpace(park, { solarSystemID: null, shipID: this.live.hello?.shipID ?? null, simTime: this.live.simNow() }) as unknown as Snapshot;
    }
    const hullChanged = snap?.ship?.itemID !== this.snapshot?.ship?.itemID;
    if (hullChanged) this.rangeHover.clear();
    if (hullChanged || (snap?.ship?.mode === "WARP" && this.snapshot?.ship?.mode !== "WARP")) {
      this.speedOrders.cancel();
      this.abortMoveCommand();
      this.pendingMoves.clear();
    }
    this.snapshot = snap;
    if (this.radialTarget !== null && !snap?.entities.some(row => row.itemID === this.radialTarget)) {
      this.radial.close();
    }
    const self = snap?.entities.find((x) => x.isSelf) ?? null;
    routeNext = this.actions.routeNext?.() ?? routeNext;
    npcStandingOf = this.actions.npcStanding ?? null;
    viewedWrecksFor(self?.characterID ?? null);
    attackingMe = new Set(this.attackers.keys());
    lootWho = { characterID: self?.characterID ?? null, corporationID: self?.corporationID ?? null, fleetID: this.actions.fleetID?.() ?? null };
    // tactical.ProcessSessionChange: a new ship ('shipid' in the change) clears every attacker
    const shipNow = snap?.ship?.itemID ?? null;
    if (shipNow !== this.attackersShipID || this.live.resets !== this.seenResets) this.steering.reset();
    if (shipNow !== this.attackersShipID) {
      if (this.attackersShipID !== null) this.radial.close();
      if (shipNow !== null && snap?.ship?.groupID !== 29) this.capsuleFlash?.cancel();
      this.attackers.clear();
      this.attackersShipID = shipNow;
    }
    if (this.capsuleWarning.observe(shipNow, snap?.ship?.groupID ?? null, snap?.ship?.groupID === 29 && !!this.actions.controllingStructure?.())) {
      this.flashCapsuleEjected();
    }
    if (snap) this.primeEntityLocations(snap.entities);
    this.checkModuleTargetSession();
    const ego = snap?.ship ?? null;
    this.keepWarpDestination(ego);
    const now = performance.now(), dt = Math.min(0.1, (now - this.lastFrameAt) / 1000);
    this.lastFrameAt = now;
    this.steerFrame(ego);
    const inMiningWarp = ego?.mode === "WARP";
    if (inMiningWarp) this.refocusForWarp(!this.warpArrival.inWarp);
    const miningShipChanged = this.lastMiningShip !== null && ego != null && this.lastMiningShip !== ego.itemID;
    if (ego) this.lastMiningShip = ego.itemID;
    const gridReset = this.live.resets !== this.seenResets;
    if (gridReset || hullChanged) {
      this.flightCamera.transit.stop(this.camera, this.controls.target);
      this.flightCamera.orbitFraming.reset();
      this.flightCamera.orbitTracking.reset();
    }
    if ((gridReset || hullChanged) && this.flightCamera.tactical.detached) this.focusOn(null);
    if (gridReset && this.seenSystem !== systemID) this.damageDealers.clear();
    if (gridReset) this.missileFx.reset();
    if (gridReset || hullChanged) this.missileReports.reset();
    else this.missileReports.step(now);
    if (gridReset || miningShipChanged || (inMiningWarp && !this.warpArrival.inWarp)) {
      this.clearMiningSurvey();
      this.options.onMiningGridExit?.();
      this.travel = null;
      this.clearTemporaryIndication(gridReset && !miningShipChanged && !inMiningWarp);
    }
    if (gridReset) this.closeOverlapTooltip();
    // keepWarpDestination has matched the session's destination to this ship and warp point.
    const arrival = this.warpArrival.observe(ego, gridReset);
    if (arrival && snap) void this.indicateArrival(snap, arrival.destinationID);
    // A new park in another system marks the arrival. Observe it before using
    // a new ego position to rebase the old camera.
    if (this.live.resets !== this.seenResets) {
      this.seenResets = this.live.resets;
      this.endExplosionCamera();
      this.collectionExplosions.clear();
      this.clearWormholeCollapses();
      this.polarization.clear();
      if (this.gateJump && systemID !== null && this.seenSystem !== null && systemID !== this.seenSystem) {
        this.gateJump.arrivedAt = now;
      }
    }
    // a new system: the space menu's reads primed (the bookmarks, the journal, the anomalies), as the client's services hold
    // them before any menu - so a first CmdGetLocationMenuForNavigation finds the bookmarks there
    const systemChanged = systemID !== null && systemID !== this.primedSystem;
    if (systemChanged) {
      this.primedSystem = systemID;
      this.sensors.setSystem(systemID);
      // A restricted destination can correct the saved camera. Activate
      // after the tunnel or entry camera releases the scene.
      this.restoreCamera = true;
      this.refreshCameraButton();
      if (directionalScannerSuppressed(systemID)) {
        this.dscanKey = null;
        this.dscan?.close();
      }
      if (systemID === ZARZAKH && this.systemMap?.isOpen) this.systemMap.close();
      this.actions.locationsMenu?.();
      this.actions.missionsMenu?.();
      this.actions.anomalies?.();
    }
    if (gridReset || systemChanged) {
      // Even a repeated code on the new grid must get its own input and reveal state.
      this.departingSites.clear();
      for (const [id, el] of this.sensorEls) this.retireSite(id, el);
      this.dscanKey = null;
      this.sensorSweep.reset();
      this.sensorSounds.pointAt(null);
    }
    const gridReady = scanGridReady(this.live.hello, this.live.readyHull.get(), shipNow);
    if (gridReady && shipNow !== null && this.options.onWarpAttempt) {
      this.live.warpAttempts.flush(shipNow, id => this.itemName(id), this.options.onWarpAttempt);
    }
    this.dscan?.syncGrid(gridReady, gridReset || systemChanged);
    const jumpHeader = this.temporaryIndication.takeJump(systemID, shipNow, gridReady && this.entryReady());
    if (jumpHeader) this.showTemporaryIndication(jumpHeader, "", false, CYNO_INDICATION_MS);
    if (systemID !== null) this.seenSystem = systemID;
    // the ship's place is the scene's origin; with no ship (blown up, the capsule not yet in the park) the last one stays
    const origin = ego ? ego.position : this.lastOrigin;
    // the world moved under the GPU particles (they live in our space, which follows the ship): by the origin's move,
    // mirrored into three's handedness
    const moved = new THREE.Vector3(-(origin.x - this.lastOrigin.x), -(origin.y - this.lastOrigin.y), origin.z - this.lastOrigin.z);
    if (moved.lengthSq() > 0) shiftGpuParticles(this.scene, moved);
    this.lastOrigin = { x: origin.x, y: origin.y, z: origin.z };
    const seen = new Set<number>();
    const tmp = new THREE.Vector3();
    const w = innerWidth, h = innerHeight;
    const survey = this.options.miningSurvey?.();
    let sun: { position: THREE.Vector3; radius: number } | null = null;
    let sunMark: THREE.Object3D | null = null;
    const settings = gfx();
    const inertia = cameraMultiplier(settings.cameraInertia);
    const asteroidLod = lodSettings(settings);
    const asteroidProjection = (this.camera.projectionMatrix.elements[0] ?? 1) * this.renderer.domElement.width;
    const rendering = spaceRendering(settings);
    const reflectClouds = settings.reflectionQuality >= 3 && settings.shaderQuality >= 2;
    const reflectionSources: VortexReflection[] = [];
    const shadowClouds: THREE.Mesh[] = [];
    const shadowPlanets: ShadowPlanet[] = [];
    const cloudVolumes: ObservatoryVortex[] = [];
    const overviewMask = this.overview.activePreset();
    const bracketMask = this.overview.activeBracketPreset();
    const bracketSimNow = this.live.effectSimNow();
    // the relationships the presets' state filters and the state flags (stateSvc.GetIconAndBackgroundFlags) are read from
    const relations = this.options.overviewRelationships?.(snap?.entities ?? []);
    this.lastRelations = relations;
    const misc = overviewMisc();
    const lockRange = ego ? this.actions.shipAttribute?.(76) ?? null : null;
    this.rangeHover.update(this.live.simNow(), this.options.rack?.range);
    const updateRanges = this.bracketRanges.update(now, misc, lockRange, this.rangeHover.bracketRange);
    for (const e of snap?.entities ?? []) {
      seen.add(e.itemID);
      if (e.typeID) this.typeOfID.set(e.itemID, e.typeID);
      // relative to the ship, in doubles, then mirrored into three's handedness
      const rel = tmp.set(e.position.x - origin.x, e.position.y - origin.y, -(e.position.z - origin.z));
      let mark = this.marks.get(e.itemID);
      if (!mark) { mark = this.markFor(e); this.marks.set(e.itemID, mark); this.scene.add(mark); }
      // (what is too small to be drawn waits with its model until those on the grid have asked for theirs)
      if (e.isSelf || !assetsWaiting() || e.radius / Math.max(1e-5, rel.distanceTo(this.camera.position)) * asteroidProjection >= asteroidLod.visibility) {
        this.updateMarkModel(mark, e);
      }
      if (e.kind === "asteroid") {
        const size = e.radius / Math.max(1e-5, rel.distanceTo(this.camera.position)) * asteroidProjection;
        this.asteroidModels.update(mark, e, bracketSimNow ?? now, size, asteroidLod.lodFactor, asteroidLod.visibility);
      }
      mark.position.copy(rel);
      this.orient(mark, e);
      if (e.typeID === METENOX_TYPE_ID) {
        const slim = park.slimItems.get(e.itemID);
        if (slim) {
          const moonID = Number(slim.get("moonID"));
          const moon = snap?.entities.find(candidate => candidate.itemID === moonID && candidate.kind === "moon");
          updateMetenoxPresentation(mark, slim, e.position, moon, settings.shaderQuality);
        } else hideMetenoxBeam(mark);
      }
      const vortex = mark.userData.vortex as ObservatoryVortex | undefined;
      if (!this.graphics.lost) vortex?.update(e.radius, settings.volumetricQuality, this.renderer, this.sunDir, rendering.shadows);
      if (reflectClouds && e.radius > 0 && vortex?.reflection) reflectionSources.push(vortex.reflection);
      if (e.radius > 0 && vortex?.mesh.visible) {
        if (rendering.shadows) shadowClouds.push(vortex.mesh);
        cloudVolumes.push(vortex);
      }
      // a drone's engines burn always (Drone.py: FitBoosters(alwaysOn=True)); a fighter's do not
      mark.userData.boostersAlwaysOn = e.kind === "drone";
      if (e.maxVelocity || mark.userData.boostersAlwaysOn) setThrust(mark, e.maxVelocity ? Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z) / e.maxVelocity : 0, this.accelOf(mark, e));
      setShipSpeed(mark, Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z), e.maxVelocity ?? 0);
      if (e.isSelf || e.kind === "ship") {
        const cloak = this.live.cloaks.sample(e.itemID, bracketSimNow ?? this.live.simNow());
        drawCloak(mark, cloak, e.isSelf);
        if (cloak) this.moveCloakAudio(mark, this.live.cloaks.takeSound(e.itemID), e.radius);
        else if (this.cloakAudio.has(mark)) this.stopCloakAudio(mark);
      }
      // the ship's warp (ship.py: EnterWarp / ExitWarp set IsWarping; on load, a ball in warp mode)
      setControllerVariable(mark, "IsWarping", e.mode === "WARP" ? 1 : 0);
      if (e.hackingSecurityState !== undefined) setControllerVariable(mark, "SecurityState", e.hackingSecurityState);
      if (this.wormholeAudio.has(e.itemID)) {
        const effect = mark.children[0];
        if (effect) {
          updateWormholePose(mark, park.slimItems.get(e.itemID), mark.userData.ordinaryWormhole === true);
          setEffectShaderQuality(effect, settings.shaderQuality);
        }
      }
      const polarization = this.polarizationOf(e, bracketSimNow);
      // a ship's turrets fitted again where its slim item's modules changed (looked at now and then)
      if ((e.kind === "ship" || e.kind === "drone") && this.frameCount % 30 === 0) this.fitTurrets(e.itemID, mark);
      if (e.kind === "sun") {
        this.sunDir.copy(rel).normalize();
        sun = { position: mark.position, radius: e.radius };
        sunMark = mark;
      } else if (rendering.shadows && (e.kind === "planet" || e.kind === "moon")) {
        shadowPlanets.push({ center: mark.position, radius: e.radius });
      }
      let el = this.bracketEls.get(e.itemID);
      const highlighted = this.highlightedObjective === e.itemID;
      const selectedOrTargeted = highlighted || this.selected === e.itemID || this.activeTarget === e.itemID ||
        this.locked.has(e.itemID) || this.lockingIDs.has(e.itemID) || this.acquiringTargets.has(e.itemID);
      const groupID = this.overview.groupOf(e);
      if (groupID === JUMP_BRIDGE_GROUP) this.positionJumpBridge(e, snap?.ship ?? null, rel, w, h);
      const wanted = gridBracketWanted(e, groupID, bracketMask, overviewMask, {
        override: this.bracketOverride,
        showSpecials: this.showSpecialBrackets,
        selectedOrTargeted,
        hasBracketData: hasBracketData(groupID === e.groupID ? e : { ...e, groupID }),
      }, relations);
      if (!wanted) {
        if (el) {
          el.classList.remove("objective-highlight");
          el.style.display = "none";
          el.dataset.wanted = "0";
        }
        continue;
      }
      const hackingState = e.hackingSecurityState?.toString() ?? "";
      if (!el) {
        el = document.createElement("div");
        el.className = "bracket";
        // AsteroidBracket.update_icon_visibility: an asteroid's icon only while it is selected
        if ((e as Entity & { categoryID?: number | null }).categoryID === 25) el.classList.add("asteroid");
        // InSpaceBracket's indicators: Hilite's selectionCircle, TargetedIndicator (outerCircle and the four TargetLines
        // across the screen; its targetingArrows while locking) and ActiveTargetIndicator (the turning spinCorners and
        // selectedTargetedItem), shown by the bracket's classes
        const drawn = glyph(e);
        el.dataset.glyph = drawn;
        el.innerHTML = `${drawn}<div class="label"></div><div class="t-ind"><span class="t-hilite"></span><span class="t-circle"></span>
          <span class="t-line t-top"></span><span class="t-line t-left"></span><span class="t-line t-right"></span><span class="t-line t-bottom"></span>
          <span class="t-hit"></span><span class="t-aggress"></span><span class="t-cantarget"></span><span class="t-locking"></span><span class="t-timer"></span><span class="t-lock-text"></span><span class="t-active-spin"></span><span class="t-active-circle"></span></div>`;
        el.dataset.hackingState = hackingState;
        const id = e.itemID;
        el.dataset.id = String(id);
        // InSpaceBracket.OnClick: PlaySound(SOUND_ENTRY_SELECT), then the selection
        el.addEventListener("click", (ev) => { ev.stopPropagation(); void playUiEvent("msg_ListEntryClick_play"); this.select(id); });
        el.addEventListener("dblclick", (ev) => { ev.stopPropagation(); this.activateSpaceTarget(id); });
        // InSpaceBracket.OnMouseEnter / OnMouseExit: stateSvc's mouseOver, which lights the overview row as well
        // (OnMouseEnter: not with the left button down; PlaySound(SOUND_ENTRY_HOVER) and the mouseOver state)
        el.addEventListener("mouseenter", (ev) => { if (ev.buttons & 1) return; void playUiEvent("ui_button_soft2_play"); this.setHovered(id); this.overlapEntered(id); });
        el.addEventListener("mouseleave", () => { if (this.hoveredID === id) this.setHovered(null); this.overlapLeft(); });
        el.classList.toggle("hovered", this.hoveredID === id);
        el.classList.toggle("locked", this.locked.has(id));
        el.classList.toggle("targeting-me", this.targeters.has(id));
        el.classList.toggle("attacking-me", this.attackers.has(id));
        el.classList.toggle("fleet-member", this.isFleetMemberShip(id));
        el.classList.toggle("selected", this.selected === id);
        this.brackets.appendChild(el);
        this.bracketEls.set(e.itemID, el);
      } else {
        // the glyph drawn again when it changes: the hacking state, or GetIconColor's colour (a can's loot right, the
        // route's gate or station)
        const drawn = glyph(e);
        if (el.dataset.glyph !== drawn) { el.firstElementChild!.outerHTML = drawn; el.dataset.glyph = drawn; }
        el.dataset.hackingState = hackingState;
      }
      el.classList.toggle("objective-highlight", highlighted);
      if (polarization && bracketSimNow !== undefined) {
        const label = el.querySelector<HTMLElement>(".label")!;
        const remaining = polarization.expiresAt - bracketSimNow;
        const text = `${this.actions.word?.(POLARIZED_LABEL) ?? "Polarized"}: ${polarizationTime(remaining)}`;
        if (label.dataset.polarization !== text) label.dataset.polarization = text;
        el.style.setProperty("--polarization-sweep", `${Math.min(1, remaining / polarization.durationMs)}turn`);
        el.classList.add("polarized-wormhole");
      } else if (el.classList.contains("polarized-wormhole")) {
        el.classList.remove("polarized-wormhole");
        el.style.removeProperty("--polarization-sweep");
        delete el.querySelector<HTMLElement>(".label")!.dataset.polarization;
      }
      // A bracket can move into view between two timer ticks. Remember its
      // range state while projected off screen and prime new or restored ones.
      if (updateRanges || el.dataset.wanted !== "1") {
        const marker = e.isSelf ? null : this.bracketRanges.marker(e.categoryID ?? null, this.distanceTo(e));
        el.classList.toggle("in-range", marker !== null);
        el.classList.toggle("in-module-range", marker === "module");
      }
      el.dataset.wanted = "1";
      const p = rel.clone().project(this.screenCam);
      const onScreen = p.z < 1 && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05;
      el.style.display = onScreen ? "" : "none";
      if (onScreen) {
        el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
        el.classList.toggle("locked", this.locked.has(e.itemID));
        el.classList.toggle("locking", (this.lockingIDs.has(e.itemID) || this.acquiringTargets.has(e.itemID)) && !this.locked.has(e.itemID));
        if (!el.classList.contains("locking")) el.classList.remove("lock-done");
        el.classList.toggle("active-target", this.activeTarget === e.itemID && this.locked.has(e.itemID));
        if (this.selected === e.itemID || el.classList.contains("mining-selected")) this.updateMiningBracket(el, e, survey);
        if (this.frameCount % 10 === 0 || highlighted || el.classList.contains("selected") || this.hoveredID === e.itemID) {
          this.drawBracketLabel(el.querySelector<HTMLElement>(".label")!, e);
        }
        // _UpdateLabelOffsets: is_left_of_bracket when x + width (16) + LABELMARGIN (6) + the label's width passes the
        // bracket layer's right edge - the label then sits at -(its width + 6), left of the bracket
        if (highlighted || el.classList.contains("selected") || this.hoveredID === e.itemID) {
          const label = el.querySelector<HTMLElement>(".label")!;
          const glyph = el.querySelector<HTMLElement>(".glyph");
          const layer = el.parentElement;
          if (glyph && layer && label.offsetWidth > 0) {
            const x = glyph.getBoundingClientRect().left - layer.getBoundingClientRect().left;
            el.classList.toggle("label-left", x + 16 + 6 + label.offsetWidth > layer.clientWidth);
          }
        } else if (el.classList.contains("label-left")) el.classList.remove("label-left");
        if (this.frameCount % 10 === 0) { this.updateBracketFlags(el, e, groupID, relations); this.updateBracketBroadcast(el, e.itemID); }
      }
    }
    this.updateMiningHold(survey, ego, w, h);
    for (const [id, el] of this.bracketEls) if (!seen.has(id)) {
      if (this.overlapIDs.has(id)) this.closeOverlapTooltip();
      el.remove();
      this.bracketEls.delete(id);
    }
    const simMs = bracketSimNow ?? this.live.simNow();
    this.updateDamageDealers(now, simMs, misc.damageIndications);
    this.drawSensorOverlay(origin, w, h, gridReady, simMs);
    if (this.overlapUpdates && (!ego || !this.overlapUpdates.refresh(now, snap?.entities ?? []))) this.closeOverlapTooltip();
    this.drawTactical(w, h);
    this.drawMoveCommand(w, h);
    for (const id of this.polarization.keys()) if (!seen.has(id)) this.polarization.delete(id);
    for (const [id, panel] of this.jumpBridgePanels) {
      if (seen.has(id)) continue;
      panel.destroy();
      panel.host.remove();
      this.jumpBridgePanels.delete(id);
    }
    if (snap) for (const o of [this.overview, ...this.extraOverviews]) o.update(snap.entities, (x) => this.distanceTo(x), relations, snap.ship);
    const jump = this.gateJump;
    let orbitTarget: THREE.Vector3 | null = null;
    let wormholeStopElapsed: number | null = null;
    if (jump?.wormhole && jump.arrivedAt !== null && now - jump.orderedAt >= WORMHOLE_MIDDLE_MS) {
      const sim = this.live.effectSimNow() ?? now;
      jump.wormhole.stopSimAt ??= sim;
      wormholeStopElapsed = sim - jump.wormhole.stopSimAt;
    }
    if (!this.stepJumpCamera(now, ego, wormholeStopElapsed) && !this.stepExplosionCamera(now, dt, ego)) {
      if (ego && this.framedFor !== ego.itemID) {
        if (this.actions.controllingStructure?.()) {
          // Frame a stationary platform from its lit side on entry. No ship
          // fly-in or subsequent tracking that would fight a manual orbit.
          this.stopEntryCamera();
          if (sun && this.sunDir.lengthSq() > 0) {
            const facing = this.sunDir.clone().add(new THREE.Vector3(-.28, .35, .12));
            setCameraDistance(this.camera.position, this.controls.target, facing, Math.max(1, ego.radius));
          }
        }
        this.framedFor = ego.itemID;
        this.frameShip(ego.radius);
        if (gfx().dynamicCameraMovement && this.options.undocking?.()) this.startUndockCamera(ego);
      }
      this.stepUndockCamera();
      this.stepEntryCamera(now, systemID, snap);
      if (this.restoreCamera && systemID !== null && ego && this.controls.enabled && !this.entryCam && !this.undockCam &&
          (!this.options.entryWarpHistory || this.entryConsumed)) {
        this.switchCamera(this.registeredCamera.current(systemID, this.actions.controllingStructure?.()), "restore");
      }
      // Keep the eye and target together as the looked-at ball moves.
      const tactical = this.flightCamera.tactical;
      const anchor = this.lookAt !== null && seen.has(this.lookAt) ? this.marks.get(this.lookAt) : undefined;
      if (this.lookAt !== null && !anchor) {
        this.flightCamera.transit.stop(this.camera, this.controls.target);
        // TacticalCamera.OnBallRemoved leaves the eye in space. Orbit returns to the pilot.
        if (this.flightCamera.mode === "tactical" && tactical.detach(this.camera, this.controls)) this.framedLook = null;
        this.lookAt = null;
      } else if (anchor && !this.flightCamera.transit.active && this.flightCamera.mode === "tactical" && anchor.position.lengthSq() > LOOK_AT_RANGE ** 2) {
        this.focusOn(null);
      }
      const looked = this.lookAt === null ? null : anchor;
      const want = looked?.position ?? new THREE.Vector3();
      const focusDistance = tactical.step(this.camera, this.controls, moved, want, dt, inertia);
      const refocus = focusDistance !== undefined || this.lookAt !== this.framedLook;
      const shift = this.flightCamera.mode === "pov" || tactical.detached ? new THREE.Vector3()
        : this.flightCamera.pivotShift(want, this.controls.target, refocus);
      const focused = shift.lengthSq() === 0
        || translateCameraPose(this.camera.position, this.controls.target, shift);
      if (focused && refocus) {
        this.framedLook = this.lookAt;
        const size = looked?.userData.radius ?? (this.lookAt === null ? ego?.radius : undefined);
        if (typeof size === "number") this.frameShip(size, this.flightCamera.mode === "tactical", focusDistance);
      }
      let interest = null;
      if (this.trackedObjective !== null) {
        const target = this.trackedObjective;
        const mark = typeof target === "number" && seen.has(target) ? this.marks.get(target) : null;
        const site = typeof target === "number" ? null : this.currentSite(target)?.position;
        let point = site ? new THREE.Vector3(site[0] - origin.x, site[1] - origin.y, origin.z - site[2]) : mark?.position;
        if (!point && typeof target === "number" && this.flightCamera.mode === "orbit" && settings.explosionEffectsEnabled &&
            !gridReset && !hullChanged) {
          // The wreck can arrive with RemoveBalls before the separate terminal event.
          const wreck = this.marks.has(target) ? snap?.entities.find(e =>
            e.groupID === 186 && Number(this.live.park.slimItems.get(e.itemID)?.get("launcherID")) === target) : undefined;
          point = this.flightCamera.orbitTracking.afterRemoval(target, origin, this.live.simNow(),
            wreck?.position, this.collectionExplosions.modelSwitchAt(target)) ?? undefined;
        }
        if (!point) {
          this.trackedObjective = null;
          this.distanceZoom.cancel();
        } else if (this.flightCamera.mode === "tactical") {
          interest = { id: target, position: point };
        } else if (this.controls.enabled && this.flightCamera.mode === "orbit") {
          orbitTarget = point;
          this.flightCamera.orbitTracking.step(this.camera.position, this.controls.target, point,
            this.chasing && mark ? mark.quaternion : null, bracketSimNow ?? now, this.reducedMotion.matches);
        }
      }
      if (refocus) tactical.tracking.reset();
      if (interest || tactical.tracking.active) {
        tactical.tracking.step(this.camera.position, this.controls.target, tactical.detached ? null : want,
          interest, bracketSimNow ?? now, inertia, this.reducedMotion.matches);
      }
    }
    const collapseTime = this.live.effectSimNow() ?? now;
    for (let i = this.collapsingWormholes.length - 1; i >= 0; i--) {
      const { mark, audio, until } = this.collapsingWormholes[i]!;
      if (collapseTime >= until) {
        mark.removeFromParent();
        audio.dispose();
        this.collapsingWormholes.splice(i, 1);
      } else mark.position.add(moved);
    }
    for (const [id, m] of this.marks) if (!seen.has(id)) {
      // where it went from, for a moment, in the system's own frame (an explosion is drawn where a ball was)
      this.gone.set(id, { x: m.position.x + origin.x, y: m.position.y + origin.y, z: m.position.z - origin.z, radius: m.userData.radius ?? null, at: performance.now() });
      const audio = this.wormholeAudio.get(id);
      if (audio && m.children.length && m.userData.wormholeTerminal === this.live.resets) {
        m.position.add(moved);
        setControllerVariable(m, "WH_State", 0);
        this.collapsingWormholes.push({ mark: m, audio, until: collapseTime + WORMHOLE_COLLAPSE_MS });
      } else {
        if (!this.collectionExplosions.holdModel(id, m)) this.scene.remove(m);
        audio?.dispose();
      }
      this.wormholeAudio.delete(id);
      (m.userData.vortex as ObservatoryVortex | undefined)?.dispose();
      hideMetenoxBeam(m);
      releaseCloak(m);
      this.stopCloakAudio(m);
      this.marks.delete(id);
    }
    this.collectionExplosions.update(origin, this.live.simNow());
    for (const [id, g] of this.gone) if (performance.now() - g.at > 5000) this.gone.delete(id);

    const capacitor = this.options.rack?.capacitor?.();
    const cap = capacitor?.ratio ?? ego?.capacitorRatio ?? null;
    this.stanceButtons?.update(ego?.itemID ?? null);
    if (!ego) this.updateShipAlerts(ego, null, simMs);
    this.updateIndication(snap, performance.now());
    if (ego) {
      const speed = singleLength(ego.velocity);
      this.shipHud.update({
        shieldRatio: ego.shieldRatio ?? null, armorRatio: ego.armorRatio ?? null, hullRatio: ego.hullRatio ?? null,
        // The capacitor from the app's session where there is one (its fitting's capacitor total, the space read's
        // ratio); a ship's own capacitor is not in the park's slim item.
        capacitorRatio: cap,
        capacitorMax: capacitor?.max ?? null,
        speed, maxSpeed: ego.maxVelocity ?? null, warping: ego.mode === "WARP",
        controllingStructure: this.actions.controllingStructure?.(),
        controllingFlex: this.inFlexSeat(),
        // the ring segments by each pool's max HP (shieldCapacity 263, armorHP 265, hp 9), the wanted speed fraction
        shieldMax: this.actions.shipAttribute?.(263) ?? null, armorMax: this.actions.shipAttribute?.(265) ?? null, hullMax: this.actions.shipAttribute?.(9) ?? null,
        desiredRatio: ego.speedFraction ?? null,
        shipID: ego.itemID,
        rackReady: this.options.rack?.ready?.(),
        // the racks' heat (the ship's heatLow / heatMed / heatHi over their capacities, as the BFF's dogma reckons
        // them: the app's space snapshot, not this view's park)
        ...(() => { const h = this.options.rack?.heat?.(); return { heatLow: h?.low, heatMed: h?.mid, heatHi: h?.high }; })(),
      });
      // Charge sampling uses wall time. Alert windows advance with simulation time.
      this.updateShipAlerts(ego, this.shipHud.capacitorShown, simMs);
      const safetyLevel = this.actions.safetyLevel?.() ?? null;
      if (this.shipHud instanceof ShipHud) this.shipHud.setSafetyLevel(safetyLevel, this.actions.safetyLockReason?.() ?? null);
      else this.shipHud.setSafetyLevel(safetyLevel);
      // the cargo indicator's holds, as the mining read keeps them: read once for each ship flown (the client's
      // HoldTracker reads the ship's holds as it loads), then kept by the item notices
      if (this.holdsReadFor !== ego.itemID) {
        this.holdsReadFor = ego.itemID;
        void this.actions.loadShipHolds?.(ego.itemID);
      }
      // the mining read's holds, and the ship's other bays from its bays read (the tracker holds every one)
      const mined = (this.options.miningSurvey?.()?.holds ?? []).filter((h) => h.present);
      const bays = (this.actions.shipBays?.(ego.itemID) ?? []).filter((b) => !mined.some((h) => h.key === b.key));
      const holds = [...mined, ...bays.map((b) => ({ key: b.key, label: b.key, present: true, capacity: { used: b.used, capacity: b.capacity } }))];
      const cargo = mined.find(h => h.key === CARGO_HOLD.bayKey && !h.error)?.capacity;
      if (cargo) this.healthSounds.cargo(cargo.capacity, cargo.used, healthNotificationSettings.get());
      // the cargo indicator names each hold as the client does (invControllers.GetNameForFlag: "Mining Hold", "Cargo Hold")
      const holdWords = this.options.indicationWords?.() ?? {};
      const holdName = (key: string, own: string) => {
        const hold = key === CARGO_HOLD.bayKey ? CARGO_HOLD : SHIP_HOLDS.find((x) => x.bayKey === key);
        const t = hold ? holdWords[hold.label] : null;
        return typeof t === "string" && t !== "" ? plainText(t) : own;
      };
      this.shipHud.setHolds(holds.map((h) => ({ key: h.key, label: holdName(h.key, h.label), used: h.capacity?.used ?? null, capacity: h.capacity?.capacity ?? null })), ego.typeID, this.options.overviewPilotID);
      this.shipHud.setAutopilot(this.actions.autopilotOn?.() ?? false);
    }
    // The warp tunnel, along the ship's way (mirrored into three's handedness as positions are), as strong as the
    // client's binding of the ship's speed makes it.
    const egoSpeed = ego ? Math.hypot(ego.velocity.x, ego.velocity.y, ego.velocity.z) : 0;
    const way = ego && egoSpeed > 0 ? new THREE.Vector3(ego.velocity.x, ego.velocity.y, -ego.velocity.z).divideScalar(egoSpeed) : new THREE.Vector3();
    const warpSpeedMultiplier = ego?.typeID ? this.options.warpSpeedMultiplier?.(ego.typeID) ?? null : null;
    const share = WarpTunnel.share(ego?.mode === "WARP", egoSpeed, warpSpeedMultiplier);
    this.updateWarpPreparation(ego);
    // Warp.py: once the warp's speed fraction passes 0.005, ship_warp_explosion_play and ship_warp_wind_play (sent as UI
    // events); at its end ship_warp_wind_stop. (The tunnel's share is that binding of the ship's speed.)
    if (ego?.mode === "WARP") {
      if (!this.warpSound.exploded && share > 0.005) {
        void playUiEvent("ship_warp_explosion_play");
        this.warpWind = new AbortController();
        void playUiEvent("ship_warp_wind_play", this.warpWind.signal);
        this.warpSound = { exploded: true, wind: true };
      } else if (this.warpSound.wind && share < 0.000001) {
        // OnWarpDecelerate plays the end layers and stops the wind with common.bnk's five-second transition.
        this.releaseWarpWind(5000);
        void playUiEvent("ship_warp_wind_end");
        this.warpSound.wind = false;
      }
    } else if (this.warpSound.exploded) {
      this.releaseWarpWind(5000);
      void playUiEvent("ship_warp_wind_stop");
      this.warpSound = { exploded: false, wind: false };
    }
    let tunnelWay = way;
    let gateShare = 0;
    let flash = 0;
    if (this.gateJump) {
      const since = now - this.gateJump.orderedAt;
      const after = this.gateJump.arrivedAt === null ? null : now - this.gateJump.arrivedAt;
      if (this.gateJump.wormhole) {
        this.wormholeTransit.update(now, wormholeStopElapsed !== null, settings.shaderQuality, this.sunDir);
        if (wormholeStopElapsed !== null && wormholeStopElapsed >= WORMHOLE_STOP_MS) this.endJumpCamera();
      } else {
        const strength = after === null ? Math.min(1, since / 1500) : Math.max(0, 1 - after / 2000);
        flash = after === null ? 0 : Math.max(0, 0.85 - after / 700);
        if (after !== null && after > 2000) this.endJumpCamera();
        gateShare = strength;
      }
      if (after === null && since > 20_000) this.endJumpCamera();
    }
    // a ship that is not moving (at a gate, or come out of one) has no way of its own: the camera's, so the tunnel eases out
    if (way.lengthSq() < 0.5) tunnelWay = this.camera.getWorldDirection(new THREE.Vector3());
    this.flashEl.style.opacity = flash.toFixed(3);
    let warp = ego?.mode === "WARP" ? ego.warp : null;
    if (ego?.mode === "WARP" && !warp?.point) warp = this.options.flightSnapshot?.()?.ship?.warp ?? null;
    const warpPoint = warp?.point ?? null;
    const multiplier = WarpTunnel.multiplier(warpSpeedMultiplier);
    const regional = this.warpTunnel.regional.update(ego && warpPoint ? {
      position: ego.position, point: warpPoint, preparing: warp?.preparing ?? true, multiplier,
    } : null, share, settings.shaderQuality);
    const legacyShare = regional ? 0 : share;
    const warpIntensity = this.warpTunnel.intensity(legacyShare);
    const crossing = this.warpPlanets.sample(ego, regional ? null : warpPoint, snap?.entities ?? [], warpIntensity, multiplier);
    const hiddenBody = crossing.body === null ? null : this.marks.get(crossing.body) ?? null;
    if (this.warpHiddenBody !== hiddenBody) {
      if (this.warpHiddenBody) this.warpHiddenBody.visible = true;
      if (hiddenBody) hiddenBody.visible = false;
      this.warpHiddenBody = hiddenBody;
    }
    const sunGlow = sunMark?.getObjectByName("sunGlow");
    if (sunGlow) sunGlow.visible = crossing.body === null;
    this.warpTunnel.update(this.camera, this.controls.target, tunnelWay, legacyShare, gateShare, now / 1000, dt, crossing);
    const ownModel = ego ? this.marks.get(ego.itemID)?.userData.model as THREE.Object3D | undefined : undefined;
    const hullLight = settings.shaderQuality === 3 && ownModel ? warpLightingFor(ownModel) : null;
    if (hullLight !== this.warpHullLighting) this.warpHullLighting?.clear();
    this.warpHullLighting = hullLight;
    if (ego?.mode === "WARP" && !regional) hullLight?.update(bracketSimNow ?? now, warpIntensity, crossing);
    else hullLight?.clear();
    this.turretFx.setResolution(innerWidth, innerHeight);
    this.turretFx.onShot = this.onShot;
    this.turretFx.onFire = (ship, moduleID, target) => { this.fireTurretSet(ship, moduleID, target); };
    // a firing's sounds, each at its key's time from the effect's start, from the shooter (TurretFX) or the target
    // (TurretImpact) - placed where they are then, in the view's frame
    this.turretFx.onSound ??= (sounds, shooter, target, startAt) => {
      for (const s of sounds) {
        const id = s.at === "target" ? target : shooter;
        if (id === null) continue;
        window.setTimeout(() => {
          const at = this.placeOf(id, this.lastOrigin);
          if (at) void playWorldEvent(s.event, at);
        }, Math.max(0, startAt - performance.now()) + s.time * 1000);
      }
    };
    this.updateAmbient();
    // the listener: the camera - its up turned over (HANDEDNESS: the canvas is shown mirrored left to right, so the
    // sounds are too: Web Audio's right is forward x up, and an equal-power pan reads left and right from it alone)
    {
      const fwd = this.camera.getWorldDirection(new THREE.Vector3());
      const up = new THREE.Vector3(0, -1, 0).applyQuaternion(this.camera.quaternion);
      setListener(this.camera.position, fwd, up);
    }
    for (const audio of this.wormholeAudio.values()) audio.move();
    this.missileFx.onLaunch = (ship, moduleID, target) => {
      const delay = this.fireTurretSet(ship, moduleID, target);
      // the launcher's firing effect (turretFx.launch): its type from the ship's slim item's modules
      const typeID = this.moduleTypeOf(ship, moduleID);
      if (typeID) this.turretFx.launch(ship, moduleID, typeID, target, delay);
      return delay;
    };
    this.turretFx.damageLocatorOf = (target, from) => {
      const mark = this.marks.get(target);
      const impact = mark?.userData.impact as ImpactOverlay | undefined;
      if (impact) return impact.locatorPosition(impact.locatorFacing(from));
      // An asteroid: the client's SOF rock carries a damage locator set over its surface (55 on a Veldspar
      // rock_01_m, read through gridcheck) and the beam ends on the one facing the shooter
      // (EveTurretTarget::GetImpactPosition, DAMAGE_LOCATOR). Use the point where the shooter's line to its centre
      // meets the drawn surface.
      const rock = mark ? this.asteroidModels.meshOf(mark) : undefined;
      if (!mark || !rock) return null;
      rock.updateWorldMatrix(true, false);
      const centre = new THREE.Vector3().setFromMatrixPosition(rock.matrixWorld);
      const dir = centre.clone().sub(from);
      const dist = dir.length();
      if (!(dist > 0)) return null;
      surfaceRay.set(from, dir.divideScalar(dist));
      surfaceRay.far = dist;
      const hit = surfaceRay.intersectObject(rock, false)[0];
      return hit ? hit.point.clone() : null;
    };
    this.turretFx.muzzleOf = (ship, moduleID, shot, target) => {
      const m = this.muzzleOf(ship, moduleID, shot, target, origin);
      return m ? new THREE.Vector3().setFromMatrixPosition(m) : null;
    };
    this.turretFx.update((id) => this.placeOf(id, origin), now, (id) => this.snapshot?.entities.find((e) => e.itemID === id)?.radius ?? this.gone.get(id)?.radius ?? null, this.camera, this.graphics.lost ? null : this.renderer);
    // the ShipEffects at their balls: the model's bounding sphere radius (GetBoundingSphereRadius: its SOF hull's),
    // else the ball's
    const effectRadiusOf = (id: number, model?: THREE.Object3D) => {
      const sphere = model?.userData.boundingSphere as number[] | null | undefined;
      return sphere?.[3] ?? this.snapshot?.entities.find((e) => e.itemID === id)?.radius ?? null;
    };
    const effectBallOf = (id: number) => {
      const position = this.placeOf(id, origin);
      if (!position) return null;
      const mark = this.marks.get(id);
      const model = mark?.userData.model as THREE.Object3D | undefined;
      const radius = effectRadiusOf(id, model);
      // its model's local box (the first level's meshes, in the model's frame), kept; its centre where the model is now
      let box = model?.userData.localBox as { min: THREE.Vector3; max: THREE.Vector3 } | undefined;
      if (model && !box) {
        const b = new THREE.Box3();
        const level = (model as THREE.LOD).levels?.[0]?.object ?? model;
        model.updateWorldMatrix(true, true);
        const toModel = model.matrixWorld.clone().invert();
        level.traverse((o) => {
          const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
          if (!(o as THREE.Mesh).isMesh || !g?.attributes?.position) return;
          if (!g.boundingBox) g.computeBoundingBox();
          b.union(g.boundingBox!.clone().applyMatrix4(toModel.clone().multiply(o.matrixWorld)));
        });
        if (!b.isEmpty()) { box = { min: b.min, max: b.max }; model.userData.localBox = box; }
      }
      const centre = box && model ? box.min.clone().add(box.max).multiplyScalar(0.5).applyMatrix4(model.matrixWorld) : null;
      // (three's scene is shifted by the view's origin as placeOf is: the centre is in the same space)
      return {
        position, radius, quaternion: mark?.quaternion ?? null, modelMatrix: model?.matrixWorld,
        box: box && centre ? { min: box.min, max: box.max, centre } : null,
        ellipsoid: model && "shapeEllipsoid" in model.userData ? (model.userData.shapeEllipsoid as { center: number[]; radius: number[] } | null) : undefined,
      };
    };
    this.shipFx.update(effectBallOf, now);
    const fxTime = this.live.effectSimNow() ?? this.live.simNow();
    const onGrid = (id: number) => this.marks.has(id) ? effectBallOf(id) : null;
    this.mountedBeams.update(this.live.mountedEffects.active, fxTime, onGrid);
    this.tetherFx.update(this.live.tethers.active, fxTime, id => {
      // Tethers follow the ball centres. Avoid measuring every mesh in a large structure for its local box.
      const mark = this.marks.get(id);
      return mark ? { position: mark.position, radius: effectRadiusOf(id, mark.userData.model) } : null;
    });
    if (settings.missilesEnabled) {
      this.missileFx.group.visible = true;
      this.stepMissiles(origin, moved, dt);
    } else {
      if (this.missileFx.group.visible) this.missileReports.reset("display");
      this.live.missileFrames.clear();
      this.missileFx.suppress(snap?.entities ?? []);
    }
    this.stepTurrets(origin, dt);
    this.stepImpacts(dt);
    // Refresh promptly on a confirmed state change. Between equipment reads
    // only the timers need advancing. Keep polling for preferences and assets.
    const rack = this.options.rack;
    const rackChanged = this.shipHud instanceof ShipHud && rack?.changed?.();
    if (rack && (hullChanged || rackChanged || this.frameCount % 3 === 0)) {
      const overload = rack.overload;
      const modules = rack.modules();
      if (rack.slotCounts) this.shipHud.setSlotCounts(rack.slotCounts());
      if (rack.slotOrder) this.shipHud.setSlotOrder(rack.slotOrder());
      if (rack.dropSlot && !this.shipHud.onDropSlot) {
        const drop = rack.dropSlot;
        this.shipHud.onDropSlot = (to, from, peel) => void this.act("Move module", () => drop(to, from, peel));
      }
      if (this.shipHud instanceof NewShipHud && rack.capacitorFlow) this.shipHud.setCapacitorFlow(rack.capacitorFlow());
      this.refreshGroupButton();
      if (this.moduleTargetOrders.size) this.finishModuleTargetOrders(modules);
      for (const m of modules) m.waitingForTarget = this.moduleTargetOrders.waiting(m.itemID);
      this.shipHud.setModules(modules, (m, ctrlRepeat?: boolean) => this.useRackModule(m, ctrlRepeat), overload ? {
        module: (m, on) => void this.act(m.name ?? "Module", () => overload.module(m.itemID, on)),
        rack: (id, on) => void this.act(on ? "Overload rack" : "Stop overloading rack", () => overload.rack(id, on)),
      } : undefined);
    } else if (rack && this.shipHud instanceof ShipHud) {
      this.shipHud.stepModuleTimers();
    }
    if (this.frameCount % 15 === 0) {
      this.renderSelected();
      const quiet = this.options.hasInfoPanels && this.live.status === "live" && !this.live.failures.length;
      this.feedEl.hidden = !!quiet;
      if (!quiet) this.feedEl.textContent = `${this.live.status} · tick ${park.currentTime % 100000} · ${snap?.entities.length ?? 0} on grid · ${this.live.items} updates${this.live.failures.length ? ` · ${this.live.failures.length} failed` : ""}`;
    }
    this.updateTargetBar();
    this.moduleLink.update(now, misc.moduleLinks, this.shipHud, this.targetBar, this.bracketEls);
    // target.GetActiveTargetID for the page's windows and shortcuts
    const active = this.activeLock();
    if (activeTargetID.get() !== active) {
      activeTargetID.set(active);
      const e = active !== null ? this.snapshot?.entities.find((x) => x.itemID === active) : undefined;
      activeTargetName.set(e ? this.nameOf(e) : null);
    }
    if (this.controls.enabled && !this.entryCam) {
      this.controls.dampingFactor = Math.min(1, 5 * inertia * dt);
      this.flightCamera.stepLook(dt, inertia);
      if (this.distanceZoom.active) {
        const focus = this.zoomFocus();
        if (focus) this.distanceZoom.step(this.camera, focus, dt, inertia);
        else this.distanceZoom.cancel();
      }
      if (ego && settings.dynamicCameraMovement && !this.gateJump && !this.undockCam && !this.explosionCam)
        this.flightCamera.aimOrbitFov(this.camera, this.controls, systemID);
      this.flightCamera.stepFov(this.camera, dt, inertia);
    }
    if (this.flightCamera.mode === "pov" && ego) {
      const holder = this.marks.get(ego.itemID);
      if (holder) {
        const model = holder.userData.model as THREE.Object3D | undefined;
        const size = model?.userData.boundingSphere?.[3] ?? model?.userData.radius;
        this.flightCamera.updatePOV(this.camera, this.controls, holder, Number.isFinite(size) && size > 0 ? size : ego.radius * 1.2);
      }
    } else if (this.controls.enabled) {
      // OrbitControls would pull a distant sight line back to its zoom limit
      // by moving the eye. The tactical position animator owns that position.
      if (this.flightCamera.tactical.tracking.active) this.camera.lookAt(this.controls.target);
      else this.controls.update();
      const framing = this.orbitOffsets(orbitTarget, settings.dynamicCameraMovement, now, bracketSimNow ?? now, dt);
      this.flightCamera.transit.render(this.camera, this.controls.target, now, framing);
    }
    // the shake: the point looked at moved across the view for this frame (the controls look at their target again next)
    const shakeSim = bracketSimNow ?? now;
    this.shake.updateWarp(settings.cameraShakeEnabled && ego?.mode === "WARP", egoSpeed, ego?.maxVelocity ?? 0, shakeSim);
    const shaken = settings.cameraShakeEnabled ? this.shake.offset(this.camera.position, this.controls.target, dt, now, shakeSim) : null;
    if (shaken) this.camera.lookAt(this.controls.target.clone().add(shaken));
    if (this.controls.enabled) this.flightCamera.updateOrbitLook(this.camera);
    // the system menu's settings (gfxSettings.ts): the turrets' and missiles' effects
    this.turretFx.group.visible = settings.turretsEnabled;
    // fxSequencer: with Effects off the ship effects (not the turrets') are disabled
    this.shipFx.group.visible = settings.effectsEnabled;
    this.mountedBeams.group.visible = settings.effectsEnabled;
    this.tetherFx.group.visible = settings.effectsEnabled;
    this.miningSurvey.group.visible = settings.effectsEnabled;
    const surveyTime = this.miningSurveyUsesSimClock ? this.live.effectSimNow() : now;
    if (surveyTime !== undefined) this.miningSurvey.update(surveyTime, ego, id => {
      const mark = this.marks.get(id);
      if (!mark) return undefined;
      const rock = this.asteroidModels.meshOf(mark);
      return rock ? { position: mark.position, visibleRadius: rock.scale.x, geometry: rock.geometry, rotation: rock.quaternion }
        : { position: mark.position, visibleRadius: mark.userData.model ? undefined : mark.userData.standInRadius };
    });
    // Drone.py IsDroneModelEnabled: a player's drone without its model (an empty ship holding its turret locator);
    // EveSpaceObject2::UpdateVisibility: a space object whose estimated size across (TriFrustum::GetPixelSizeAccrossEst:
    // its radius / its distance x P[0][0] x the viewport's width) is below the LOD quality's visibility threshold is
    // not drawn (3 / 6 / 15 px; the pilot's own ship, the celestials and the missiles not this way)
    this.droneModels = settings.droneModelsEnabled;
    const threshold = lodSettings(settings).visibility;
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const across = (this.camera.projectionMatrix.elements[0] ?? 1) * this.renderer.domElement.width;
    let culled = 0, boostersHidden = 0, boostersFar = 0, childMeshesHidden = 0, outOfView = 0;
    this.camera.updateMatrixWorld();
    if (!this.attitude.root.hidden) this.attitude.draw(this.camera, w, h, settings.colorThemeID);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const lod = lodSettings(settings), ahead = this.camera.getWorldDirection(new THREE.Vector3()), centre = new THREE.Vector3();
    for (const [id, m] of this.marks) {
      const model = m.userData.model as THREE.Object3D | undefined;
      if (!model) continue;
      const radius = Number(m.userData.radius) || 0;
      const bounds = id === ego?.itemID ? null : this.boundsOf(model, m, radius);
      const visualRadius = m.userData.useAuthoredBounds ? bounds?.radius ?? radius : radius;
      const detailCentre = m.userData.useAuthoredBounds ? bounds?.center ?? m.position : m.position;
      const pixels = bounds ? (visualRadius / Math.max(detailCentre.distanceTo(eye), 1e-5)) * across : Infinity;
      // and only where its bounding sphere with children is in the view's frustum (m_isInFrustum: an object behind the
      // camera or off to the side is not drawn at all - its children, effects and lights with it)
      const inView = bounds === null || frustum.intersectsSphere(bounds);
      const shown = inView && pixels >= threshold && (!m.userData.playerDrone || this.droneModels);
      if (!(pixels >= threshold)) culled++;
      else if (!inView) outOfView++;
      if (model.visible !== shown) model.visible = shown;
      // EveBoosterSet2Renderable::UpdateVisibility: the boosters' LOD 2 x their padded sphere's size across
      // (TriFrustum::GetPixelSizeAccross: radius / depth x P[0][0] x the width; the eye inside it: no limit) - drawn
      // above the low detail threshold, their glows with them (flareLodEnabled)
      const boosters = shown ? this.named(model, "boosters") : undefined;
      const s = boosters?.userData.boosterSphere as { x: number; y: number; z: number; r: number } | undefined;
      if (boosters && s) {
        boosters.localToWorld(centre.set(s.x, s.y, s.z));
        const r = s.r * Math.abs(boosters.getWorldScale(new THREE.Vector3()).x);
        const rel = centre.sub(eye);
        const size = rel.lengthSq() < r * r ? Infinity : (r / Math.max(1e-5, rel.dot(ahead))) * across;
        const on = 2 * size > lod.lowDetail;
        if (!on) boostersHidden++;
        if (boosters.visible !== on) boosters.visible = on;
        // and their effect: the high LOD above the medium detail threshold x 1.5, else the far one
        const flames = this.named(boosters, "booster-volumetric");
        if (flames && useFarBoosters(flames, !(2 * size > lod.mediumDetail * 1.5))) boostersFar++;
      }
      // its child meshes with a minScreenSize: each drawn where its sphere's size across (GetPixelSizeAccross) / the
      // LOD factor is at least that (EveChildMesh::UpdateVisibility; their own lowestLodVisible not extracted)
      if (shown) {
        // EveSpaceObject2::UpdateVisibility: its LOD with children by its size across - above the medium detail
        // threshold high (2), above the low one medium (1), else low (0)
        const parentLod = pixels > lod.mediumDetail ? 2 : pixels > lod.lowDetail ? 1 : 0;
        childMeshesHidden += this.gateChildMeshes(model, parentLod, eye, ahead, across, lod.lodFactor, 120);
      }
    }
    // the effects' child meshes too (missiles' explosions, ship effects): EveEffectRoot2 passes its children its LOD -
    // HIGH but where dynamicLOD (41 of 228 effect files; none of their meshes has a lowestLodVisible above low), so
    // only their minScreenSize acts (775 of the 783 meshes under the dynamic ones have one)
    childMeshesHidden += this.gateChildMeshes(this.missileFx.group, 2, eye, ahead, across, lod.lodFactor, 30);
    childMeshesHidden += this.gateChildMeshes(this.shipFx.group, 2, eye, ahead, across, lod.lodFactor, 30);
    childMeshesHidden += this.gateChildMeshes(this.tetherFx.group, 2, eye, ahead, across, lod.lodFactor, 30);
    this.lodCulled = culled;
    this.frustumCulled = outOfView;
    this.lodBoostersHidden = boostersHidden;
    this.lodBoostersFar = boostersFar;
    this.lodChildMeshesHidden = childMeshesHidden;
    this.missileFx.explosionLimit = settings.lodQuality * 30;
    if (this.graphics.lost || this.options.covered?.()) return;
    renderFlightFrame("Space", this.renderer, () => {
      this.updateReflections(eye, settings.reflectionQuality, reflectionSources);
      if (this.graphics.lost) return;
      this.sunLight.position.copy(this.sunDir);
      setSmartLightSimulationTime(this.camera, this.live.effectSimNow());
      const ambientOcclusion = settings.shaderQuality === 1 ? 0 : settings.aoQuality;
      this.spaceShadows.render(this.scene, this.camera, this.sunDir, rendering.shadows, shadowClouds, shadowPlanets, sun?.position ?? null, ambientOcclusion);
      if (this.graphics.lost) return;
      this.bloom ??= bloomFor(this.renderer, this.scene, this.camera, {
        exposure: () => this.exposure, toneMap: 0, quality: () => spaceRendering(),
        depthEffects: () => gfx().shaderQuality === 3, shadows: this.spaceShadows,
        warpBackground: {
          active: () => this.warpTunnel.hasBackgroundDistortion(),
          contains: (root) => root === this.warpTunnel.object || root === this.starfieldObj || root === this.routeSky.object ||
            ["planet", "moon", "sun"].includes(root.userData.kind),
        },
      });
      const simDt = dt * (this.options.flightSnapshot?.()?.timeDilation ?? 1);
      this.routeSky.update(this.scene, systemID, this.actions.routeInSpace?.(), this.actions.routeMap, this.renderer.domElement, simDt);
      const environment = this.observatoryEnvironment.sample(ego ? snap?.entities ?? [] : [], origin, eye, simDt, rendering.postProcess, systemID);
      let scattering = false;
      const wantsScattering = (m: THREE.Material) => m.visible && m.userData.cloudFogScattering &&
        (settings.shaderQuality > 1 || m.userData.cloudFogScatteringLow);
      if (cloudVolumes.length) this.scene.traverseVisible((object) => {
        if (scattering) return;
        const material = (object as THREE.Mesh).material;
        scattering = Array.isArray(material) ? material.some(wantsScattering) : !!material && wantsScattering(material);
      });
      const clouds = cloudVolumes.length
        ? { meshes: cloudVolumes.map((vortex) => vortex.cloudOpacityMesh(scattering)), quality: settings.volumetricQuality, scattering }
        : undefined;
      this.bloom.render(environment, crossing.body === null ? sun : null, clouds);
    }, this.graphics.painted);
  }

  private unlockAllTargets(): void {
    const targets = [...this.locked];
    if (!targets.length) return;
    for (const id of targets) this.moduleTargetOrders.release(id);
    void this.act("Unlock all targets", () => this.actions.unlockTargets(targets)).then(() => this.refreshTargets());
  }

  private unlockTracked(id: number): Promise<void> {
    // Stop the local bracket and radial timer in the same click as the survey row.
    this.lockingIDs.delete(id);
    this.moduleTargetOrders.release(id);
    this.acquiringTargets.delete(id);
    return this.actions.unlock(id);
  }

  /** Show acquisition from the request through confirmation, refusal or cancellation. */
  private async lockTracked(id: number, request = () => this.actions.lock(id)): Promise<void> {
    if (this.lockingIDs.has(id)) return;
    const startedAt = this.lockNow();
    this.lockingIDs.set(id, startedAt);
    try {
      await request();
    } finally {
      await this.refreshTargets();
      if (this.lockingIDs.get(id) === startedAt) {
        this.lockingIDs.delete(id);
        if (!this.locked.has(id) && !this.acquiringTargets.has(id)) this.moduleTargetOrders.release(id);
      }
    }
  }

  /** The client measures targeting in simulation time. */
  private lockNow(): number {
    const wallTime = performance.now();
    this.lockSimTime += (wallTime - this.lockWallTime) * (this.options.flightSnapshot?.()?.timeDilation ?? 1);
    this.lockWallTime = wallTime;
    return this.lockSimTime;
  }

  private lockTimeFor(entity: Entity | undefined, scanResolution: number | null): number | null {
    const targeting = this.options.targeting;
    if (!targeting || !entity) return null;
    const typeID = entity.typeID;
    if (typeID === null) return targetLockDurationMs(scanResolution, null, entity.radius, null);
    if (!this.targetLockRadii.has(typeID)) {
      this.targetLockRadii.set(typeID, null);
      void targeting.typeRadii(typeID).then(
        (radii) => this.targetLockRadii.set(typeID, radii),
        () => this.targetLockRadii.set(typeID, { signatureRadius: null, typeRadius: null }),
      );
    }
    const radii = this.targetLockRadii.get(typeID);
    return radii ? targetLockDurationMs(scanResolution, radii.signatureRadius, entity.radius, radii.typeRadius) : null;
  }

  /** The target bar from the locked set, in lock order; a target being locked gets its indicator on its bracket. */
  private updateTargetBar(): void {
    const byID = new Map((this.snapshot?.entities ?? []).map((e) => [e.itemID, e]));
    if (this.activeTarget !== null && !this.locked.has(this.activeTarget)) this.activeTarget = null;
    const entries: TargetBarEntry[] = [];
    const survey = this.locked.size ? this.options.miningSurvey?.() : undefined;
    const rackModules = this.locked.size ? this.options.rack?.modules() ?? [] : [];
    const jams = this.locked.size ? this.options.rack?.jams?.() ?? [] : [];
    const simNow = jams.length ? this.live.effectSimNow() : undefined;
    const now = jams.length ? Date.now() : 0;
    const shipID = this.snapshot?.ship?.itemID;
    for (const id of this.locked) {
      const e = byID.get(id);
      if (!e) continue;
      // targetMgr.OnTargetAdded: with no active target, the new one becomes it
      if (this.activeTarget === null) this.activeTarget = id;
      const miningProgress = survey?.surveyProgress.get(id);
      const remainingQuantity = miningProgress ? survey?.survey.find(row => row.itemID === id)?.remainingQuantity : null;
      const mining = miningProgress && remainingQuantity != null ? { ...miningProgress, remainingQuantity } : undefined;
      entries.push({
        // (targetInBar.SetTargetLabel: uix.GetSlimItemName - its own name, else its type's, as an NPC's)
        itemID: id, typeID: e.typeID, name: this.targetLabelOf(e), distance: this.distanceTo(e),
        // (SetTargetLabel's shipLabel: a ship whose slim item has a corporation, its type's name under the name)
        typeName: e.categoryID === 6 && e.corporationID && e.typeID !== null ? this.names?.types[String(e.typeID)]?.[0] ?? null : null,
        // SetStandingIcon (stateSvc.CheckStates(slim, 'flag')) and, for an NPC entity (category 11), SetBracketIcon
        flagHtml: (() => { const f = iconAndBackgroundFlags(e, this.overview.groupOf(e), this.lastRelations).icon; return f ? flagMarkup(f).replace(/ title="[^"]*"/, "") : null; })(),
        bracket: e.categoryID === 11 ? (() => { const url = bracketIcon(e); return url ? { url, colour: iconLook(e).colour } : null; })() : null,
        shieldRatio: e.shieldRatio ?? null, armorRatio: e.armorRatio ?? null, hullRatio: e.hullRatio ?? null,
        // (has_damage_bar: none on an asteroid, a fighter, a harvestable cloud, an orbital target)
        noDamageBar: e.categoryID === 25 || e.categoryID === 87 || e.groupID === 711 || e.groupID === 1198,
        locking: false, active: id === this.activeTarget, mining,
        hovered: this.hoveredID === id, fleetTag: this.actions.fleetTargetTag?.(id),
        weapons: [...targetWeapons(rackModules, jams, shipID, id, now, simNow,
          secondsLeft => this.actions.word?.(ECM_TIME_LEFT, { secondsLeft })), ...(this.actions.fighterWeapons?.(id) ?? [])],
        drones: this.targetDrones(id),
      });
    }
    const pending = this.lockingIDs.size ? new Map([...this.acquiringTargets, ...this.lockingIDs]) : this.acquiringTargets;
    const scanResolution = pending.size && shipID != null ? this.options.targeting?.scanResolution(shipID) ?? null : null;
    const bracketLockedText = pending.size ? this.actions.word?.(TARGET_LOCKED_LABEL) ?? "Locked" : "Locked";
    for (const [id, startedAt] of pending) {
      if (this.locked.has(id)) continue;
      const e = byID.get(id);
      this.bracketCountdown(id, this.lockTimeFor(e, scanResolution), startedAt, bracketLockedText);
      entries.push({
        itemID: id, typeID: e?.typeID ?? null, name: e ? this.targetLabelOf(e) : null, distance: e ? this.distanceTo(e) : 0,
        shieldRatio: null, armorRatio: null, hullRatio: null, locking: true, active: false,
        lockTimeMs: this.lockTimeFor(e, scanResolution),
        lockStartedAt: startedAt,
      });
    }
    const win = this.selectedWin.root.style;
    this.targetBar.setAnchor({
      left: win.left ? parseFloat(win.left) : innerWidth - 480, top: parseFloat(win.top) || 15, width: parseFloat(win.width) || 464,
      reservedTop: this.actions.targetBarInset?.() ?? 0,
      ...(!this.observing && this.selectedWin.followsDesktop && this.targetBar.root.parentElement === this.root
        ? this.targetLane : undefined),
    });
    const lockedText = pending.size ? this.actions.word?.(TARGET_LOCKED_LABEL) ?? undefined : undefined;
    this.targetBar.update(entries, this.lockNow(), lockedText, this.snapshot?.ship ? byID : undefined);
    for (const id of pending.keys()) {
      const el = this.bracketEls.get(id), ind = this.targetBar.lockingIndicator(id);
      if (el && ind && ind.parentElement !== el) el.appendChild(ind);
    }
  }

  /**
   * A ball's holder in the scene: a stand-in at once, the type's own model from the client when it has come
   * (hullModel.ts). An EVE hull's nose is +z in its own space, so -z once mirrored: the model is turned half
   * round inside the holder, and the holder's +z is pointed where the ship is going (orient).
   */
  private markFor(e: Entity): THREE.Object3D {
    const holder = new THREE.Group();
    if (e.typeID === DRIFTER_COLLECTION && gfx().explosionEffectsEnabled) this.collectionExplosions.preload();
    // a missile's ball draws nothing of its own: its warheads are drawn by missileFx
    if (e.kind === "missile") { holder.userData = { kind: e.kind, radius: e.radius }; return holder; }
    const ordinary = e.groupID === WORMHOLE_GROUP;
    if (isNonInteractableWormhole(e.typeID) || ordinary) {
      holder.userData = { kind: e.kind, radius: e.radius, nonPickable: !ordinary, ordinaryWormhole: ordinary, wormholeTypeID: e.typeID };
      const audio = new WormholeAudio(e.itemID, holder);
      this.wormholeAudio.set(e.itemID, audio);
      const slim = this.live.park.slimItems.get(e.itemID);
      if (ordinary) this.wormholeTransit.preload(Number(slim?.get("nebulaType") ?? 0));
      const load = isNonInteractableWormhole(e.typeID) ? nonInteractableWormhole(e.typeID, audio.play)
        : ordinaryWormhole(e.typeID ?? 0, Number(slim?.get("nebulaType") ?? 0), audio.play);
      void load.then((effect) => {
        if (!effect || this.stopped || this.marks.get(e.itemID) !== holder) return;
        // SpaceObject.Prepare applies the slim first and the graphic's overrides before starting controllers.
        updateWormholePose(holder, this.live.park.slimItems.get(e.itemID), ordinary);
        for (const [name, value] of Object.entries(effect.overrides)) setControllerVariable(holder, name, value);
        holder.add(effect.object);
      }).catch((error: unknown) => console.warn("Wormhole effect:", error));
      return holder;
    }
    // repository.py uses the non-interactable classes for groups 1975 and 4579.
    if (e.groupID === 1975 || e.groupID === 4579) {
      holder.userData = { kind: e.kind, radius: e.radius, nonPickable: true };
      if (e.typeID === OBSERVATORY_VORTEX_TYPE) {
        void ObservatoryVortex.load(this.sunLight, this.spaceShadows).then((vortex) => {
          if (this.stopped || this.marks.get(e.itemID) !== holder) {
            vortex.dispose();
            return;
          }
          holder.userData.vortex = vortex;
          holder.add(vortex.mesh, vortex.shadow);
        }).catch((error: unknown) => console.warn("Observatory vortex:", error));
      } else if (e.typeID && e.groupID === 1975) {
        void typeModel(e.typeID).then((model) => {
          if (model && !this.stopped && this.marks.get(e.itemID) === holder) {
            holder.userData.smartLightAttachTimeMs = this.live.effectSimNow();
            holder.add(model);
          }
        }).catch(() => { /* An authored non-interactable object can have an empty model. */ });
      }
      return holder;
    }
    if (e.kind === "asteroid") {
      holder.userData = { kind: e.kind, radius: e.radius };
      return holder;
    }
    const big = ["station", "planet", "moon", "sun", "stargate", "structure"].includes(e.kind);
    const colour = e.kind === "sun" ? 0xffd27a : e.kind === "planet" || e.kind === "moon" ? 0x5d6f80 : big ? 0x7d8a94 : 0x6f7a82;
    const standInRadius = Math.max(Math.min(e.radius, big ? e.radius : 60), 5);
    const standIn = new THREE.Mesh(new THREE.SphereGeometry(standInRadius, big ? 48 : 12, big ? 32 : 8),
      e.kind === "sun" ? new THREE.MeshBasicMaterial({ color: colour }) : new THREE.MeshStandardMaterial({ color: colour, roughness: 0.9, transparent: !e.isSelf && !["planet", "moon", "sun"].includes(e.kind), opacity: 0.35 }));
    holder.add(standIn);
    holder.userData = { kind: e.kind, radius: e.radius, standInRadius };
    const inPlace = ["planet", "moon", "sun"].includes(e.kind);
    const triggerRange = e.typeID === null ? undefined : PROXIMITY_TRAP_RANGES.get(e.typeID);
    if (triggerRange !== undefined) setControllerVariable(holder, "Blast_Scale", triggerRange);
    if (inPlace && e.typeID) {
      // (drawn only if the model cannot be read; until then its bracket shows it, as the client does)
      standIn.visible = false;
      // Each planet and moon from its own preset and height maps (the system's celestials), as the client draws it.
      const systemID = this.live.hello?.solarSystemID ?? null;
      const typeID = e.typeID;
      void (systemID ? systemCelestials(systemID) : Promise.resolve({} as Record<string, CelestialItem>))
        .then((items) => celestialModel(typeID, e.kind, e.radius, items[String(e.itemID)] ?? null, e.itemID)).then((model) => {
        if (!model) { standIn.visible = true; return; }
        if (!this.marks.has(e.itemID)) return;
        holder.remove(standIn);
        holder.add(model);
      }).catch(() => { standIn.visible = true; });
    }
    // spaceObject/repository.py loads SOF models for Large Collidable Objects
    // and Structures. The live projection classifies both as celestials.
    const collidable = e.groupID === 226 || e.groupID === 319;
    holder.userData.useAuthoredBounds = collidable && e.dunObjectID != null;
    const modelled = collidable || (!inPlace && !["celestial", "billboard"].includes(e.kind));
    if (modelled) {
      this.markModels.set(holder, { standIn });
      if (e.typeID) standIn.visible = false;
    }
    return holder;
  }

  /** The current ship slim chooses the model variant, including updates while its ball stays in the park. */
  private updateMarkModel(holder: THREE.Object3D, e: Entity): void {
    const state = this.markModels.get(holder);
    if (!e.typeID || !state) return;
    const raw = this.live.park.slimItems.get(e.itemID)?.get("skinMaterialSetID");
    const id = typeof raw === "number" || typeof raw === "bigint" ? Number(raw) : 0;
    const skinMaterialSetID = Number.isSafeInteger(id) && id > 0 ? id : null;
    if (state.request?.typeID === e.typeID && state.request.skinMaterialSetID === skinMaterialSetID) return;
    const request = state.request = { typeID: e.typeID, skinMaterialSetID };
    if (e.isSelf && !holder.userData.model) holder.userData.loadingModel = true;
    void typeModel(e.typeID, skinMaterialSetID, e.isSelf).then((model) => {
      if (!model && state.standIn) state.standIn.visible = true;
      if (!model || this.stopped || state.request !== request || this.marks.get(e.itemID) !== holder) return;
      orientSpaceModel(model, e.kind, holder.userData.useAuthoredBounds);
      const previous = holder.userData.model as THREE.Object3D | undefined;
      if (previous) {
        releaseCloak(holder);
        holder.remove(previous);
        // Material copies and clip membership belonged to the old hull.
        delete holder.userData.ownClip;
        delete holder.userData.activation;
      }
      if (state.standIn) {
        holder.remove(state.standIn);
        state.standIn.geometry.dispose();
        state.standIn.material.dispose();
        delete state.standIn;
      }
      holder.userData.smartLightAttachTimeMs = this.live.effectSimNow();
      holder.add(model);
      holder.userData.impact = impactOverlayOf(model);
      const dirtTime = this.live.park.slimItems.get(e.itemID)?.get("dirtTime");
      if (typeof dirtTime === "bigint" || typeof dirtTime === "number") setDirtLevel(holder, dirtLevelFromTime(dirtTime));
      holder.userData.spaceObject = true;
      holder.userData.model = model;
      if (holder.userData.useAuthoredBounds && this.lookAt === e.itemID) this.framedLook = null;
      else if (e.itemID === (this.lookAt ?? this.snapshot?.ship?.itemID)) this.updateZoomLimits();
      if (e.kind === "drone") { holder.userData.playerDrone = true; model.visible = gfx().droneModelsEnabled; }
      if (e.kind === "ship" || e.kind === "drone") {
        delete holder.userData.turretSignature;
        this.fitTurrets(e.itemID, holder);
      }
    }).catch((error: unknown) => {
      // The previous model stays visible, or a stand-in is drawn; the failure is said, not swallowed.
      if (state.standIn) state.standIn.visible = true;
      console.warn(`Type ${e.typeID} model:`, error);
    }).finally(() => {
      if (state.request === request) holder.userData.loadingModel = false;
    });
  }

  /**
   * A ball's acceleration (three's world, m/s^2) for its engines: its velocity's change over the time since it last
   * changed, held until the next change (the space feed moves once a second).
   */
  private accelOf(mark: THREE.Object3D, e: Entity): THREE.Vector3 {
    const ud = mark.userData;
    const v = new THREE.Vector3(e.velocity.x, e.velocity.y, -e.velocity.z);
    const now = performance.now() / 1000;
    const last = ud.accelLastVelocity as THREE.Vector3 | undefined;
    if (!last) { ud.accelLastVelocity = v; ud.accelLastTime = now; ud.accel = new THREE.Vector3(); }
    else if (!last.equals(v)) {
      const dt = Math.max(1e-3, now - (ud.accelLastTime as number));
      ud.accel = v.clone().sub(last).divideScalar(dt);
      ud.accelLastVelocity = v;
      ud.accelLastTime = now;
    }
    return ud.accel as THREE.Vector3;
  }

  /** Turn a ship's holder as the client turns its ball (ballFacing.ts); a fixed thing stands as its dungeon set it. */
  private orient(holder: THREE.Object3D, e: Entity): void {
    if (!["ship", "drone", "fighter"].includes(e.kind)) {
      setStaticRotation(holder, e.dunRotation);
      return;
    }
    const ballpark = this.live.park.ballpark;
    const ball = ballpark.ball(e.itemID);
    if (!ball?.isFree) return;
    const { yaw, pitch, roll } = this.facings.at(ball as unknown as FacingBall, ballpark as unknown as FacingPark, this.live.simNow());
    // Mirrored in z as the scene is, and half a turn more: the holder's +z is the ship's nose (markFor).
    holder.quaternion.setFromEuler(this.facingAngles.set(-pitch, -yaw, roll, "YXZ")).multiply(HALF_TURN);
  }
  private readonly facings = new BallFacings();
  private readonly facingAngles = new THREE.Euler();
}
