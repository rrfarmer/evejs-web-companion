<script lang="ts">
  import type { NewEdenStoreRequest } from "../bridge/newEdenStore.ts";
  import { BROADCAST_ICONS, BROADCAST_NAME_LABELS, FleetBroadcastStates } from "../bridge/fleetBroadcasts.ts";
  import { offlineActivation, weaponTray } from "../play/weaponTray.ts";
  import { overviewEffects } from "../play/overviewEffects.ts";
  /** fleetSvc's broadcast state, fed from the history the store keeps (one per session). */
  const broadcastStates = new WeakMap<object, FleetBroadcastStates>();
  function fedBroadcasts(sess: { store: { fleet: { get(): import("../store/types.ts").FleetCenterState } } }): FleetBroadcastStates {
    let st = broadcastStates.get(sess);
    if (!st) { st = new FleetBroadcastStates(); broadcastStates.set(sess, st); }
    const fleet = sess.store.fleet.get();
    const members = fleet.fleet?.initState.value.members ?? [];
    st.feed(fleet.broadcastHistory ?? [], (charID) => members.find((m) => Number(m.charID) === charID)?.role ?? 4);
    return st;
  }
  // The play mode (/fly, branch FarmerThreeJSFun): one pilot, flown by hand, in the 3D view of space drawn from the
  // browser's own Destiny park (web/src/play), with the app's own windows over it. Everything the pilot does goes
  // through the app's session (store + Flow, app/sessions.ts) as it does in the multibox client; nothing here is a
  // bot, and no bot is mounted. Docked, the station's Undock; in space, the SpaceView with its HUD, overview and
  // brackets. The Neocom opens the app's panels (PanelHost) in client-look windows (DesktopWindow).
  import { mount, onDestroy, tick, unmount, untrack } from "svelte";
  import { createSignal } from "../store/signals.ts";
  import JumpBridgePanel from "./JumpBridgePanel.svelte";
  import { autoOpenWatchlist } from "./watchlistSettings.ts";
  import Watchlist from "./Watchlist.svelte";
  import { splitResults, resultRows, SCAN_GROUP, PROBE_RESULT_WORD_LABELS, PROBE_RESULT_LABELS, MIN_WARP_DISTANCE, isAccurate } from "../bridge/probeResults.ts";
  import { romanLevel } from "../bridge/skills.ts";
  import { shortFormInterval, shortWrittenInterval, INTERVAL_WORD_LABELS } from "../bridge/timeInterval.ts";
  import { filetimeToUnixMs } from "../bridge/activity.ts";
  import { PRECURSOR_SPOOL } from "../bridge/shipAttributeNotifications.ts";
  import { fmtDist } from "../space/overview.ts";
  import { selectedSites as probeSitesSelected, selectSite as selectProbeSite } from "../app/probeSiteSelection.ts";
  import { addGameLogLine, beginGameLog } from "./gameLog.ts";
  import GameLogActions from "./GameLogActions.svelte";
  import FleetWindowActions from "./FleetWindowActions.svelte";
  import FleetFormations from "./FleetFormations.svelte";
  import { formationInfo } from "../bridge/fleetFormations.ts";
  import { FLEET_JOB_CREATOR } from "../bridge/fleetCommand.ts";
  import DronesWindowActions from "./DronesWindowActions.svelte";
  import InventoryWindowActions from "./InventoryWindowActions.svelte";
  import ScannerWindowActions from "./ScannerWindowActions.svelte";
  import Scanner from "./Scanner.svelte";
  import { probeFilterShortcut } from "../play/probeFilterShortcuts.ts";
  import { probeMapMenu, PROBE_MENU_WORDS } from "../play/probeMapMenu.ts";
  import { isEmptySystem, probeScannerSuppressed } from "../bridge/systemRestrictions.ts";
  import { probeScannerCompact } from "./scannerWindowSettings.ts";
  const scannerCompact = probeScannerCompact;
  import { droneWindowCompact } from "./droneSettings.ts";
  import { droneWindowShouldClose } from "../play/droneWindow.ts";
  // the drones window in compact mode shows no caption (DronesWindow: SmallWindowHeader show_caption not compact)
  const dronesCompact = droneWindowCompact;
  import { combatFlag, combatFontSize, damageMessageShown } from "./combatSettings.ts";
  import type { CombatMessageIcon } from "../play/combatMessage.ts";
  import { COMBAT_LOG_WORDS, combatNames, combatNoticeText, combatText, warpAttemptText, type CombatContact } from "../play/combatText.ts";
  import { combatNoticeShown } from "../bridge/combatNotices.ts";
  import type { ActionMessage, CorporationGoal, CorporationGoals, DailyGoal, DungeonJob, EpicArcsRead, FleetMenuAction, FreelanceJob, FreelanceProject, SeparateMissionDetails, StationServiceRestriction } from "../app/flow.ts";
  import type { EpicArcView } from "../bridge/epicArcs.ts";
  import EpicArcPage from "./EpicArcPage.svelte";
  import type { DungeonOpportunityIdentity } from "../bridge/dungeonJobs.ts";
  import DungeonPage from "./DungeonPage.svelte";
  import MercenaryOperationPage from "./MercenaryOperationPage.svelte";
  import { MERCENARY_CATEGORY_LABEL, mercenaryOperationName, mercenaryOperationProfile, mercenaryOperationTags, mercenaryOpportunityKey, readMercenaryOperationTags, RELATED_MERCENARY_OPERATIONS, type RelatedMercenaryOperations } from "./mercenaryOpportunities.ts";
  import { completedMercenaryOperationID, mercenaryDenNotice, type MercenaryDenActivity } from "../bridge/mercenaryDens.ts";
  import { DUNGEON_OPPORTUNITIES, dungeonJobProfile, dungeonOpportunityKey, dungeonTitleLabels, isDungeonInBrowse, type RelatedDungeonJobs } from "./dungeonOpportunities.ts";
  import DailyGoalPage from "./DailyGoalPage.svelte";
  import CorporationGoalPage from "./CorporationGoalPage.svelte";
  import CorporationFreelanceForm from "./CorporationFreelanceForm.svelte";
  import FreelanceJobPage from "./FreelanceJobPage.svelte";
  import RelatedOpportunities from "./RelatedOpportunities.svelte";
  import { locationSolarSystems, relevanceTagType, type SystemParents } from "../bridge/jobBoardTags.ts";
  import { canContributeToCorporationGoal, CORPORATION_GOAL_NOTICES, corporationGoalProfile, corporationGoalSystem, corporationGoalTags } from "./corporationGoalOpportunities.ts";
  import { canManageFreelanceJob, closeFreelanceJob, FREELANCE_BOARD_NOTICES, FREELANCE_CLOSE_BODY, FREELANCE_CLOSE_HEADER, FREELANCE_FEATURE, freelanceJobLocations, freelanceJobProfile, freelanceJobSystem, freelanceJobTags, type FreelanceStationSystems } from "./freelanceOpportunities.ts";
  import { canClaimDailyGoal, chooseDailyRewardLocation, contributionMethodTags, DAILY_GOAL_FEATURE, DAILY_GOAL_NOTICES, dailyGoalTags, isDailyGoalInBrowse } from "./dailyGoalOpportunities.ts";
  import MissionJobPage from "./MissionJobPage.svelte";
  import { iskWords } from "../bridge/questions.ts";
  import type { Colony, DamageEvent } from "../store/types.ts";
  import { emptyPlanetSurface } from "../bridge/planetDeployment.ts";
  import { get as storeValue } from "svelte/store";
  import { createContractIcon } from "./contractCopy.ts";
  import { assetsSearchTarget } from "./assetsSearch.ts";
  import { contractsSearchTarget, setShowContractHandler, showAssignedTo, showContract, showMyContracts } from "./contractsSearch.ts";
  import Contracts from "./Contracts.svelte";
  import { marketDetailsTarget } from "./marketDetails.ts";
  import { typeCompareTarget } from "./typeCompare.ts";
  import { fittingWindowTarget } from "./fittingWindowTarget.ts";
  import { shipHoldTarget } from "./shipHold.ts";
  import { spaceComponentsNow } from "../space/deployables.ts";
  import { invAlwaysSeparate, invSidebar, inventoryControls } from "./inventoryWindowSettings.ts";
  import { primaryInventory } from "../play/containerInteraction.ts";
  import { standingWithSkillBonus } from "../bridge/agencyAgents.ts";
  import { BAY_LOCATION_LABEL, sharedBayName, reconcileTreeRead, tempKey, addTempInvLocation, removeTempInvLocation, tempInvLocations, treeShownContainer } from "./invTemp.ts";
  import { markWreckViewed } from "../play/viewedWrecks.ts";
  import { installClientHints, showLabelShortcutTooltip, hideLabelShortcutTooltip, tooltipDue } from "../play/labelShortcutTooltip.ts";
  import { CLIENT_SHORTCUTS } from "../play/clientShortcuts.ts";
  import NotificationFeed from "./NotificationFeed.svelte";
  import CrimewatchTimers from "./CrimewatchTimers.svelte";
  import { get as storeGet } from "svelte/store";
  import { isListValue, readDictPairs, readRowField, readSkillFields, unwrapLong } from "../bridge/wire.ts";
  import { trackStorage, itemChanged as badgeItemChanged, unseenItems, inventoryWindowsOpen,
    marketItemReceived, reconcileBadges } from "../play/inventoryBadging.ts";
  import { includesStandingOrder } from "../bridge/marketOrderWrites.ts";
  import { hudSetting, hudSettingNow, setHudSetting, slotOrderOf } from "../store/hudSettings.ts";
  import { HEALTH_NOTIFICATIONS } from "../store/notifySettings.ts";
  import { createSession, type Session } from "../app/sessions.ts";
  import { setSessionToken, withTokenQuery } from "../app/sessionToken.ts";
  import { bridgeDo, corpTickers, fetchTypeDogma, getDscanHologramTypes, loadJumpBridgeAttributes, loadTypeList, loadAgentPlaces, loadCharacterCreationState, loadContentTags, type CharacterCreationState } from "../app/api.ts";
  import { getCharacterSelectionData } from "../bridge/characterSelection.ts";
  import CharacterCreate from "./CharacterCreate.svelte";
  import PlayCharacterSelect from "./PlayCharacterSelect.svelte";
  import AppearanceSetup from "./AppearanceSetup.svelte";
  import { StarMap } from "../play/starMap.ts";
  import { dockedMapWindow } from "./dockedMapWindow.ts";
  import { mountStarMapFilterControls } from "../play/starMapFilterControls.ts";
  import type { StarMapColorMode } from "../bridge/starMapFilters.ts";
  import { sessionPlace } from "../bridge/sessionPlace.ts";
  import type { FleetBarBroadcast } from "../bridge/fleetBroadcasts.ts";
  import { ACADEMY_BUTTON, ACADEMY_TITLE } from "../bridge/academyShips.ts";
  import { decodeSentMail, isNpcOwner } from "../bridge/mail.ts";
  import { CONFIRM_MOVE_TO_NEWBIE_SHIP, GROUP_CORVETTE } from "../bridge/shipWrites.ts";
  import { SHIP_TREE_CAPTION } from "../bridge/shipTree.ts";
  import { FittingShipScene } from "../play/fittingScene.ts";
  import { setContext } from "svelte";
  // The app panels in this page's windows draw as the client's where they know how (Fitting.svelte's ring).
  setContext("retailChrome", true);
  let provingGroundsFilament = $state<number | null>(null);
  setContext("provingGroundsFilament", () => provingGroundsFilament);
  setContext("openProvingGroundsForFilament", (typeID: number) => {
    open("pvpFilamentEvents");
    provingGroundsFilament = typeID;
  });
  // ... and the fitting window's ship in the middle of its ring (play/fittingScene.ts), its own scene a window
  setContext("fittingShipScene", (host: HTMLElement) => new FittingShipScene(host));
  import DesktopWindow from "./DesktopWindow.svelte";
  import WindowMenuButton from "./WindowMenuButton.svelte";
  import { fittingWindowWidth } from "./fittingPanels.ts";
  import { windowActions, windowFrame, windowIcon } from "./windowFrames.ts";
  import LabelText from "./LabelText.svelte";
  import { linkFollowerOf } from "./linkFollowers.ts";
  import PanelHost from "./PanelHost.svelte";
  import PlanetMode from "./PlanetMode.svelte";
  import { zoomOverSpace, type ZoomDirection, type ZoomTarget } from "../play/viewZoom.ts";
  import CustomsOffice from "./CustomsOffice.svelte";
  import type { MoonRefinery } from "../bridge/moonMining.ts";
  import { METENOX_TYPE_ID, type AutoMoonMiner, type MoonMaterialBay } from "../bridge/autoMoonMining.ts";
  import type { FlexExit } from "../app/flexControl.ts";
  import { shipInWarp } from "../app/shipStorage.ts";
  import PlayInfoPanels from "./PlayInfoPanels.svelte";
  import FlyDronesWindow from "./FlyDronesWindow.svelte";
  import FighterControlsWindow from "./FighterControls.svelte";
  import { isFighterShortcut } from "../bridge/fighterControls.ts";
  import { FIGHTER_ATTRIBUTES, FIGHTER_TYPES, fighterTypesKey, type FighterTypes } from "../play/fighterBay.ts";
  import StructureCargoWindow from "./StructureCargo.svelte";
  import Locations from "./Locations.svelte";
  import FpsMonitor from "./FpsMonitor.svelte";
  import EngineTools from "./EngineTools.svelte";
  import { captureScene } from "../play/frameStats.ts";
  import { downloadFrame, resetViewport, setWindowed, windowModeShortcut } from "../play/displayCommands.ts";
  import CapitalNavigation from "./CapitalNavigation.svelte";
  import ShipConfiguration from "./ShipConfiguration.svelte";
  import { currentStop } from "../bridge/moduleShutdown.ts";
  import { moduleWindow } from "../bridge/moduleTiming.ts";
  import { cloneFacility } from "../bridge/shipClones.ts";
  import { CYNO_WORDS, shipCynoMenu } from "../play/cynoDestinations.ts";
  import { DISTANCE_MENU_WORDS } from "../app/movementDefaults.ts";
  import { deploymentSource } from "../bridge/deployItems.ts";
  import { availableInSystem } from "../play/systemLocations.ts";
  import FlyInventoryWindow from "./FlyInventoryWindow.svelte";
  import FilterCreationWindow from "./FilterCreationWindow.svelte";
  import type { InventoryFilter } from "../bridge/inventoryFilters.ts";
  import { resolvedName } from "../store/names.ts";
  import { showInfo } from "./showInfo.ts";
  import { focusMail, type ReaderAddress } from "./mailFocus.ts";
  import FlightMailReader from "./FlightMailReader.svelte";
  import { portraitUrl, portraitDefaultPath } from "./ownerImages.ts";
  import BuffBar from "./BuffBar.svelte";
  import { INDICATION_WORD_LABELS } from "../space/actionIndication.ts";
  import { TRAVEL_LABELS } from "../play/travelIndication.ts";
  import { SELECTED_ITEM_TIMER_LABELS } from "../play/selectedItemTimers.ts";
  import NoticeBridge from "./NoticeBridge.svelte";
  import Toasts from "./Toasts.svelte";
  import ServerQuestion from "./ServerQuestion.svelte";
  import ClientDialogs from "./ClientDialogs.svelte";
  import MarketActionWindow from "./MarketActionWindow.svelte";
  import SellItemsWindow from "./SellItemsWindow.svelte";
  import MarketWindowActions from "./MarketWindowActions.svelte";
  import MarketOrdersHeader from "./MarketOrdersHeader.svelte";
  import { closeMarketActionWindow, marketActionAsked } from "./buyWindow.ts";
  import RepairShop from "./RepairShop.svelte";
  import PointerOverlay from "./PointerOverlay.svelte";
  import SharedPointerGuide from "./SharedPointerGuide.svelte";
  import ChatInvitations from "./ChatInvitations.svelte";
  import DuelInvitations from "./DuelInvitations.svelte";
  import AbyssJumpHost from "./AbyssJumpHost.svelte";
  import DirectTradeWindows from "./DirectTradeWindows.svelte";
  import { stationOffersRepair } from "../bridge/repairShop.ts";
  import { structureHasCapability } from "../nav/dockableLocation.ts";
  import { cloneBayAvailable } from "../bridge/jumpClones.ts";
  import { requestSheetPanel, sheetActivePanel } from "./characterSheetPanels.ts";
  import FlightScanResult from "./FlightScanResult.svelte";
  import { scanGroup, scanID, scanPlacement, scanTexture, scanTitle, scanWords, type FlightScan } from "../play/flightScan.ts";
  import { miningScannerTier, miningScanInWarp } from "../bridge/miningScanResults.ts";
  import MiningScanWindowActions from "./MiningScanWindowActions.svelte";
  import FleetInvitation from "./FleetInvitation.svelte";
  import InfoWindows from "./InfoWindows.svelte";
  import AccessGroupInfoWindows from "./AccessGroupInfoWindows.svelte";
  import CalendarWindows from "./CalendarWindows.svelte";
  import ShipRestrictionsWindow from "./ShipRestrictionsWindow.svelte";
  import HackingWindow from "./HackingWindow.svelte";
  import PlayLobbyTabs from "./PlayLobbyTabs.svelte";
  import CorpLogo from "./CorpLogo.svelte";
  import SystemMenu from "./SystemMenu.svelte";
  import { commandForKey, COMBAT_WORDS, mouseButtonsAsKeys, onShortcutsChanged, scannerControlCommand, setElevatedPlayer, setJobBoardMode } from "../play/shortcutKeys.ts";
  import { hasElevatedPlayerRole } from "../bridge/gmWrites.ts";
  import { TARGET_LOCKED_LABEL } from "../play/targetLock.ts";
  import { fleetTargetLabel } from "../play/fleetTagMenu.ts";
  import { TARGET_LIST_WORDS } from "../play/targetListAnchor.ts";
  import { ECM_TIME_LEFT, targetFighterWeapons } from "../play/targetWeapons.ts";
  import type { InfoWindowHost, PreviewInfoWindow } from "./infoWindowHost.ts";
  import { showInfoRequests } from "./showInfo.ts";
  import { jobBoardRequests, openAgentMissionJob, openCorporationGoalJob, openDungeonJob, openEpicArcJob, openFreelanceJob, openMercenaryOperation, serveJobBoardRequest } from "./jobBoardRequests.ts";
  import { journalRequests } from "./journalRequests.ts";
  import { openTheatersOfWar, theatersOfWarRequests } from "./theatersOfWarRequests.ts";
  import { militiaStationFactions, relevantMilitiaPage } from "../bridge/militiaEnlistment.ts";
  import { agencyRequests, openAgencyGroup, SEASONS_GROUP_ID } from "./agencyRequests.ts";
  import { deliveryAccess, dockedInventoryCommand, type DockedInventoryTarget } from "../play/dockedInventory.ts";
  import { activeHoldCommand, holdAccess, hudBayReadings, type HoldTarget } from "../play/activeHolds.ts";
  import { dropOnShipCargo, dropOnStructureAmmo } from "../play/cargoDrop.ts";
  import { rackUnload } from "../play/rackUnload.ts";
  import { dropGaugeData } from "./fighterGaugeDrag.ts";
  import { isModularShip } from "../bridge/fittingLoad.ts";
  import { stanceCommands } from "../bridge/shipStance.ts";
  import { UNDOCK_STEPS, waitForDeparture } from "../play/undock.ts";
  import { skillPlanCareerRequests } from "./skillPlanCareerRequests.ts";
  import { skillPlanTemplateTarget } from "./skillPlanTemplate.ts";
  import { achievementRequest } from "./achievementRequests.ts";
  import { locationSearchRequests } from "./locationSearchRequests.ts";
  import { notify } from "./notices.ts";
  import { lostDroneIDs, miningDroneIDs, orderableDroneIDs, salvageDroneIDs } from "./droneFlight.ts";
  import { playUiEvent, uiAudioLog } from "../play/uiAudio.ts";
  import { nameKey } from "../store/names.ts";
  import { sendMusicEvent, securitySwitch, combatSwitch } from "../play/music.ts";
  import { gfx, onGfx, setGfx } from "../play/gfxSettings.ts";
  import { fontShadowPreferences } from "../play/fontShadow.ts";
  import { readClientFontSize, saveClientFontSize } from "../play/clientFont.ts";
  import ErrorBoundary from "./ErrorBoundary.svelte";
  import { MIN_H, MIN_W, openWindow, closeWindow, focusWindow, focusedId as frontWindow, moveWindow, placeOnDesktop, toggleMinimize, type RegisteredPlace, type WinState } from "./desktop.ts";
  import { joinStacks, members, parseStacks, placeStack, splitStack, stackable, stackMinimum, stackRect, stackViews, stepStack, type WindowStacks } from "../play/windowStacks.ts";
  import { windowFlags } from "./windowFlags.ts";
  import WindowStackTabs from "./WindowStackTabs.svelte";
  import type { WindowRect } from "./windowResize.ts";
  import { hasSecurityOffice } from "../bridge/securityOffice.ts";
  import { npcStationLpIssuers } from "../bridge/stationLpStore.ts";
  import { tabLabel, deriveDocked, type TabID } from "./tabs.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { canReceiveCorporationWealth } from "../bridge/corporationWealth.ts";
  import { decodePlexWalletNotice, PLEX_WALLET_NOTICE } from "../bridge/plexWalletNotice.ts";
  import type { WalletBalanceChange } from "../play/walletBalancePopup.ts";
  import { formatWalletCents, formatWholeIsk } from "./isk.ts";
  import { walletSetting, walletShowsCents } from "./walletSettings.ts";
  import { canClaimNow } from "../bridge/loginRewards.ts";
  import { opensRewardsOnLogin } from "./loginRewardsTrack.ts";
  import { seasonalClaimable } from "../bridge/seasonalCampaigns.ts";
  import { dronesToLaunch, watchLaunches, DRONE_DRAG_TYPE, INV_FROM_DRAG_TYPE, INV_ITEMS_DRAG_TYPE, type DroneDragPayload, type InvItemsDragPayload } from "./droneGroups.ts";
  import { DSCAN_WORDS } from "../play/dscan.ts";
  import { LivePark } from "../three/livePark.ts";
  import { SpaceView, type Entity } from "../play/spaceView.ts";
  import { sensorLocations, sensorSignatures, sensorSiteNames } from "../play/sensorSites.ts";
  import type { FlightMiningSurvey } from "../play/miningSurveyWave.ts";
  import MiningOverlayControl from "./MiningOverlayControl.svelte";
  import LegacyMoonDrill from "./LegacyMoonDrill.svelte";
  import { onlineMoonDrill } from "../play/moonDrill.ts";
  import HudSafetySelector from "./HudSafetySelector.svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { legacyModuleExtras, moduleGraphic } from "../play/legacyModuleExtras.ts";
  import { memberMenu, rankLabel, type MemberMenuPlace } from "../bridge/fleetMemberMenu.ts";
  import { fleetWarpOffers } from "../bridge/fleetWarpMenu.ts";
  import { fleetWarpCommands } from "./fleetWarpCommands.ts";
  import { fleetBeaconOffers } from "../bridge/fleetBeaconMenu.ts";
  import { fleetRosterMenu, rosterShip } from "../play/fleetRosterMenu.ts";
  import { fleetPortalOrder, THROUGH_PORTAL } from "../play/fleetPortal.ts";
  import { spaceOffersOf, subfolderNameOf, unzipMemo, type SpaceBall } from "../bridge/locationsList.ts";
  import type { ActiveBookmarks, Bookmark } from "../bridge/bookmarks.ts";
  import { safetyBadge, safetyLocks, safetyLockReason } from "../space/crimewatch.ts";
  import { controllingStructure as hasControlSeat, hasSpaceView } from "../bridge/flight.ts";
  import { pointWeapon, sameAim, sendWeaponAim, type AimContext } from "../bridge/pointWeapons.ts";
  import { OVERVIEW_WORDS, typeNames as typeData } from "../play/overview.ts";
  import { loadFirstPartySkinCatalog } from "../bridge/firstPartySkins.ts";
  import type { OverviewRelationships } from "../play/overviewFilters.ts";
  import type { OverviewAffiliation } from "../play/overview.ts";
  import { authoritativeFleetMemberCharacterIDs } from "../bridge/fleetCenter.ts";
  import { hangarGraphics, upwellHangarGraphics } from "../play/hangarRegistry.ts";
  import { friendlyFireAt, isNpcCorporation } from "../bridge/ownerInfo.ts";
  import { moduleSafety, safetyWarning, type TargetSafetyInput } from "../play/targetSafety.ts";
  import { considerNpc, NpcAttackConfirmations } from "../play/npcAttack.ts";
  import { HangarView, hangarStructureStateOf } from "../play/hangarView.ts";
  import UpwellExterior from "./UpwellExterior.svelte";
  import { dirtLevelFromTime } from "../three/hullModel.ts";
  import { COMBAT_REPORT_LABEL } from "../bridge/combatLog.ts";
  import { NEOCOM_POSITION_CHANGED, Neocom, neocomSkillState, neocomSideOffset, type ChatRailEntry } from "../play/neocom.ts";
  import { createChatUnread } from "../play/chatUnread.ts";
  import { chatWordPattern } from "../bridge/chatWordFilters.ts";
  import { clientTexture } from "../play/window.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import { raiseClientNotification } from "./clientNotifications.ts";
  import { planCompleted, planProgressAt, timeLeftShowTo, type PersonalSkillPlanEntry } from "../bridge/skillPlans.ts";
  import { OPEN_CARGO_LABEL } from "../play/containerInteraction.ts";
  import { ENTER_WORMHOLE_LABEL } from "../bridge/placeChanges.ts";
  import { POLARIZED_LABEL } from "../play/wormholePolarization.ts";
  import { ACTIVATE_GATE_LABEL, IN_WARP_HINT_LABEL } from "../bridge/gateActivation.ts";
  import { bridgeShipCheck, JUMP_USING_BRIDGE } from "../play/gateTravel.ts";
  import type { HudModule } from "../play/shipHud.ts";
  import { CRYSTAL_GROUPS, MODULE_TOOLTIP_ATTRIBUTES, MODULE_TOOLTIP_LABELS, RELOAD_TIME, reloadCountdown, moduleRange, moduleTooltipRows, waitingForCharge } from "../play/moduleTooltip.ts";
  import { cycleRamp, reactivationDial, type RackClock } from "../play/legacyTimers.ts";
  import { NewShipHud } from "../play/newShipHud.ts";
  import { LEGACY_HUD_WORDS } from "../play/legacyHudControls.ts";
  import { legacyHudInsets, moduleFlag, rackCommand, rackCounts } from "../play/legacyHudLayout.ts";
  import { commandFit, flightHudSource, watchRack } from "../play/flightHudSource.ts";
  import { sidePanelDefaults } from "../play/actionPanelDefaults.ts";
  import { WARP_SPEED_MULTIPLIER_ATTRIBUTE } from "../play/warpTunnel.ts";
  import { activeTargetID, activeTargetName } from "../play/activeTarget.ts";
  import { droneSettingsFor, setDroneSetting } from "./droneSettings.ts";
  import { CARGO_HOLD, SHIP_HOLDS } from "../bridge/shipHolds.ts";
  import DamageAlertSettings from "./DamageAlertSettings.svelte";
  import BookmarkWindow from "./BookmarkWindow.svelte";
  import { combatMovingMode } from "./combatSettings.ts";
  import { shortcutOf } from "../play/shortcutKeys.ts";
  import { LOBBY_POINTERS, STAR_MAP_POINTERS, stationPointerName, UI_POINTER_COMMAND } from "../play/uiPointer.ts";
  import type { DogmaTypeFacts } from "../bridge/dogma/location.ts";
  import { typeIconUrl } from "./typeIcons.ts";

  // Type names for the rack's tooltips (the extractor's typeNames.json, from the SDE).
  let typeNames: Record<string, [string | null, number | null]> = {};
  let groupNames: Record<string, [string | null, number | null]> = {};
  /** Each module type: whether it has an overload effect (null while it is asked). */
  const overloadable = new Map<number, boolean | null>();
  void typeData().then((n) => { if (n) { typeNames = n.types; groupNames = n.groups ?? {}; } });
  import "../play/play.css";
  import { applyClientTint } from "../play/clientTint.ts";
  import { entryLoaders, readSkyAhead } from "../play/entryLoaders.ts";
  import { BEFORE_ENTRY_LIMIT_MS, DOCKED_LIMIT_MS, entrySteps, IN_SPACE_LIMIT_MS, runEntrySteps, untilReady, waitAtMost } from "../play/flightEntry.ts";
  import SovReagentBay from "./SovReagentBay.svelte";
  import SovHubWindow from "./SovHubWindow.svelte";
  import ContactActionDialog from "./ContactActionDialog.svelte";
  import BountyOfficeWindow from "./BountyOfficeWindow.svelte";
  import NamePopup from "./NamePopup.svelte";
  import { compressItemsInSpace, compressibleTypes, HARVESTABLE_ORE_HOLDS } from "./compressInSpace.ts";
  import type { ContactAction } from "./contactAction.ts";
  import type { ContactScope, NamedAddressBook } from "../bridge/contacts.ts";
  import SafeLogoffTimer from "./SafeLogoffTimer.svelte";
  import JournalMissionPopup from "./JournalMissionPopup.svelte";
  import { windowOnMissionChange } from "../bridge/agents.ts";
  import { agentConversationIsSinglePane } from "../bridge/missionTime.ts";
  import AgentsMissions from "./AgentsMissions.svelte";
  import MapBrowser from "./MapBrowser.svelte";
  import FittedModuleRestrictions from "./FittedModuleRestrictions.svelte";
  import type { MySovHub, SovHubDetails, SovHubExtras } from "../app/flow.ts";

  // The app's navy panels in the client's greys, for as long as the play mode is up (play/clientTint.ts).
  $effect(() => applyClientTint(".fly-windows"));

  // The Neocom's buttons (play/neocom.ts) and the app panel each opens.
  const NEOCOM_TABS: Record<string, TabID> = {
    theatersOfWar: "theatersOfWar",
    achievements: "achievements", agency: "finder", jobboard: "jobBoard", journal: "journal", mail: "mail", inventory: "inventory", assets: "assets", wallet: "wallet", market: "market",
    fitting: "fitting", map: "travel", charactersheet: "characterSheet", skills: "skills", loginRewards: "loginRewards", chat: "chat", channels: "channels", shipTree: "shipTree",
    // the EVE menu's commands (play/neocom.ts EVE_MENU)
    marketorders: "marketOrders", contracts: "contracts", industry: "industry", miningScan: "miningScan", miningLedger: "miningLedger", planets: "planets", mercenaryDens: "mercenaryDens", locations: "locations",
    contacts: "contacts", fleet: "fleet", corporation: "corporation", structureBrowser: "structureBrowser", compare: "compare", log: "log", notepad: "notepad", calendar: "calendar",
    calculator: "calculator", pointerWindow: "pointerWindow", fittingmanagement: "fittingManagement",
    accessGroups: "accessGroups",
    help: "help",
    auraGuidance: "auraGuidance",
    newEdenStore: "newEdenStore",
    projectDiscovery: "projectDiscovery",
    pvpFilamentEvents: "pvpFilamentEvents",
    shipSkinr: "shipSkinr",
    hyperNet: "hyperNet",
    omegaUpsell: "omegaUpsell",
  };

  let session = $state<Session | null>(null);
  const health = $derived(session?.store.health);
  const jobBoardMode = $derived($health?.jobBoardMode ?? "full");
  $effect(() => setJobBoardMode(jobBoardMode));
  // the Pilot submenu's Add Contact / Edit Contact: the address book's contactmanagement window
  let pilotContact = $state.raw<ContactAction | null>(null);
  type GuestContactScope = Exclude<ContactScope, "contact">;
  let guestOrganizationContact = $state.raw<{
    readonly sessionID: Session["id"];
    readonly scope: GuestContactScope;
    readonly actions: readonly ContactAction[];
    readonly assertCurrent: () => void;
  } | null>(null);
  /** menuFunctions.SetName's NamePopup for a thing in space (UI/Menusvc/SetName, TypeInNewName, at most 100). */
  let namingItem = $state.raw<{ itemID: number; value: string } | null>(null);
  /** playerOwned.EnterShipPassword open (the ship menu's Enter Starbase Forcefield Password). */
  let shipPasswordAsk = $state(false);
  // the container opened from space (store.inventory.container that is a thing on the grid), for its own window
  let containerWin = $state({ id: "spaceContainer", x: 220, y: 140, w: 480, h: 360, z: 25, minimized: false });
  // a ship bay opened in a window of its own (the inventory tree's Open in new window): 600 x 450, the bay's name its caption
  // (the client keeps one per bay: windowID the bay's controller name; a second Open on a bay already open shows it)
  // Window.RegisterPositionAndSize / GetRegisteredPositionAndSize (settings.char.windows windowSizesAndPositions_1): a
  // window opened again where the pilot last left it, by its windowID, for the character
  const placeKey = (windowID: string) => `companion-play-subwin:${session?.store.station.get().online?.characterID ?? 0}:${windowID}`;
  const flightDesktopSize = () => ({ w: windowsEl?.clientWidth || innerWidth, h: windowsEl?.clientHeight || innerHeight });
  function keptPlace(windowID: string): WindowRect | null {
    try {
      const v = JSON.parse(localStorage.getItem(placeKey(windowID)) ?? "null") as Partial<RegisteredPlace> | null;
      if (!v || ![v.x, v.y, v.w, v.h].every(Number.isFinite)) return null;
      if (Number.isFinite(v.dw) && Number.isFinite(v.dh)) return placeOnDesktop(v as RegisteredPlace, flightDesktopSize());
      return v as WindowRect;
    } catch { return null; }
  }
  function keepPlace(win: { id: string; x: number; y: number; w: number; h: number }): void {
    const { w: dw, h: dh } = flightDesktopSize();
    try { localStorage.setItem(placeKey(win.id), JSON.stringify({ x: win.x, y: win.y, w: win.w, h: win.h, dw, dh })); } catch { /* this visit only */ }
  }
  type JobDetailsWindow = WindowRect & { id: string; z: number; minimized: boolean };
  type JournalPopupWindow = JobDetailsWindow & { agentID: number; fleetOwnerID?: number; serial: number };
  let journalPopups = $state<JournalPopupWindow[]>([]);
  type MailPopup = JobDetailsWindow & { address: ReaderAddress };
  let mailReaders = $state<MailPopup[]>([]);
  function showReader(reader: MailPopup) {
    if (!mailReaders.includes(reader)) return;
    reader.minimized = false;
    focusJournal(reader);
  }
  function dismissReader(popup: MailPopup) {
    mailReaders = mailReaders.filter(other => other.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  setContext("openMailReader", (flow: AppFlow, address: ReaderAddress) => {
    if (session?.flow !== flow) return;
    const id = `mail_readingWnd_${address.header.messageID}`;
    const existing = mailReaders.find(reader => reader.id === id);
    if (existing) {
      existing.address = address;
      showReader(existing);
      return;
    }
    const area = flightDesktopSize();
    const offset = (mailReaders.length % 6) * 22;
    const rect = keptPlace("mailReadingWnd") ?? { x: Math.max(0, (area.w - 528) / 2), y: 80, w: 528, h: 394 };
    const w = Math.min(area.w, Math.max(250, rect.w));
    const h = Math.min(area.h, Math.max(250, rect.h));
    mailReaders = [...mailReaders, {
      id, address, w, h, z: topZ() + 1, minimized: false,
      x: Math.max(0, Math.min(area.w - w, rect.x + offset)),
      y: Math.max(0, Math.min(area.h - h, rect.y + offset)),
    }];
    activeWinKey = id;
  });
  let journalConversations = $state<JournalPopupWindow[]>([]);
  type MissionDetailsPopup = JournalPopupWindow & {
    details: SeparateMissionDetails;
    fleetOwnerID?: number;
    missionTitle: string | null;
    missionTitleID: number | null;
    stop: () => void;
  };
  let missionDetailsPopups = $state<MissionDetailsPopup[]>([]);
  type EpicArcPopup = JobDetailsWindow & { arc: EpicArcView; arcs: EpicArcsRead["arcs"]; featureTag: EpicArcsRead["featureTag"] };
  let epicArcPopups = $state<EpicArcPopup[]>([]);
  type DungeonPopup = JobDetailsWindow & { job: DungeonJob };
  let dungeonPopups = $state<DungeonPopup[]>([]);
  type MercenaryOperationPopup = JobDetailsWindow & { operation: MercenaryDenActivity; completed: boolean; available: boolean };
  let operationPopups = $state<MercenaryOperationPopup[]>([]);
  let detachedOperations = $state.raw<readonly MercenaryDenActivity[]>([]);
  let detachedOperationTags = $state.raw<ReadonlyMap<number, readonly string[]>>(new Map());
  let detachedOperationRead: Promise<readonly MercenaryDenActivity[] | null> | null = null;
  let detachedDungeons = $state.raw<readonly DungeonJob[]>([]);
  let dungeonRelatedArcs = $state.raw<EpicArcsRead | null>(null);
  const detachedDungeonBrowse = $derived(detachedDungeons.filter(isDungeonInBrowse));
  type DailyGoalPopup = JobDetailsWindow & { goal: DailyGoal; claimFailed: boolean };
  let dailyGoalPopups = $state<DailyGoalPopup[]>([]);
  let dailyDetailGoals = $state.raw<readonly DailyGoal[]>([]);
  let dailyDetailMethods = $state.raw<ReadonlyMap<string, readonly string[]> | null>(null);
  let dailyDetailFeatureTitle = $state<number | null>(null);
  let dailyDetailMetadata: Promise<readonly [ReadonlyMap<string, readonly string[]>, number | null]> | null = null;
  let dailyDetailRead = 0;
  const dailyClaims = new Set<string>();
  const dailyClaimError = "UI/Inflight/JumpThroughError";
  type CorporationGoalPopup = JobDetailsWindow & { goal: CorporationGoal };
  let corporationGoalPopups = $state<CorporationGoalPopup[]>([]);
  let detachedCorporation = $state.raw<CorporationGoals | null>(null);
  let detachedContributionTags = $state.raw<ReadonlyMap<string, readonly string[]> | null>(null);
  let detachedOpportunityParents = $state.raw<SystemParents | null>(null);
  let detachedCorporationRead: Promise<CorporationGoals | null> | null = null;
  const detachedCorporationOwner = $derived(`${session?.id ?? ""}:${$station?.online?.characterID ?? ""}:${$station?.online?.corporationID ?? ""}`);
  let previousDetachedCorporationOwner = "";
  type FreelanceJobPopup = JobDetailsWindow & { job: FreelanceJob; notice: string };
  type DetachedFreelanceBoard = NonNullable<Awaited<ReturnType<AppFlow["freelanceBoard"]>>>;
  let freelanceJobPopups = $state<FreelanceJobPopup[]>([]);
  let freelanceDuplicate = $state<FreelanceProject | null>(null);
  let detachedFreelance = $state.raw<DetachedFreelanceBoard | null>(null);
  let detachedFreelanceRead: Promise<DetachedFreelanceBoard | null> | null = null;
  let freelanceStations = $state.raw<FreelanceStationSystems | null>(null);
  let freelanceCaptionID = $state<number | null>(null);
  let freelanceCaptionRead: Promise<number | null> | null = null;
  const missionFeatureTitle = "UI/PeopleAndPlaces/AgentMissions";
  const FITTED_RESTRICTIONS_WINDOW = "type_list_window";
  // contracts.ShowContract (contracts.py 319 to 323): ContractDetailsWindow, a window of its own (windowID
  // 'contractdetails', caption UI/Common/Contract, SetMinSize 520 x 200, one at a time) - open while a contract's details
  // are; the contracts window draws them into its body. Its close closes the details.
  const CONTRACT_DETAILS_WINDOW = "contractdetails";
  let contractDetailsWin = $state<(WindowRect & { id: string; z: number; minimized: boolean }) | null>(null);
  // Init 389 to 394: SetMinSize([520, the TOTOP / TOBOTTOM parts' heights + 110, + 160 where the item list can grow
  // (isResizable)]) - a growing item scroll and the buttons (added after) are not counted; the window is raised to it.
  let contractDetailsMinH = $state(200);
  $effect(() => {
    if (!contractDetailsWin) return;
    void contractsWindowOpen(); // the section is the contracts window's or the details window's own: found again
    let observer: ResizeObserver | null = null, frame = 0;
    const measure = (section: HTMLElement) => {
      const growing = [...section.querySelectorAll<HTMLElement>(".table-wrap:not([data-contract-fixed])")];
      const buttons = section.querySelector<HTMLElement>("[data-contract-buttons]");
      const counted = section.scrollHeight - growing.reduce((sum, el) => sum + el.offsetHeight, 0) - (buttons?.offsetHeight ?? 0);
      const minH = Math.max(200, Math.round(counted + 110 + (growing.length ? 160 : 0)));
      contractDetailsMinH = minH;
      const open = contractDetailsWin;
      if (open && open.h < minH) open.h = Math.min(flightDesktopSize().h, minH);
    };
    const find = () => {
      const section = document.querySelector<HTMLElement>("[data-contract-details-host] > section");
      if (!section) { frame = requestAnimationFrame(find); return; }
      untrack(() => measure(section));
      observer = new ResizeObserver(() => measure(section));
      observer.observe(section);
    };
    find();
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  });
  const contractsForDetails = $derived(session?.store.contracts);
  // contracts.ShowContract (contracts.py 319 to 323) opens ContractDetailsWindow alone: a contract link or notification
  // reads the contract and the details window opens, the contracts window left as it is (its own Contracts drawing the
  // details where it is open, else the details window's own details-only Contracts).
  const contractsWindowOpen = (): boolean => wins.some((w) => w.id === "contracts");
  $effect(() => {
    const current = session;
    if (!current) return;
    return setShowContractHandler((contractID) => {
      const open = contractDetailsWin;
      if (open?.minimized) { open.minimized = false; open.z = topZ() + 1; activeWinKey = open.id; }
      void current.flow.openContract(contractID).catch(() => {});
    });
  });
  $effect(() => {
    const open = ($contractsForDetails?.detail ?? null) !== null;
    untrack(() => {
      if (open && !contractDetailsWin) {
        const desktop = flightDesktopSize();
        const size = keptPlace(CONTRACT_DETAILS_WINDOW) ?? { x: Math.max(0, (desktop.w - 520) / 2 + 40), y: Math.max(0, (desktop.h - 560) / 2), w: 520, h: 560 };
        contractDetailsWin = { x: size.x, y: size.y, w: Math.min(desktop.w, Math.max(520, size.w)), h: Math.min(desktop.h, Math.max(200, size.h)),
          id: CONTRACT_DETAILS_WINDOW, z: topZ() + 1, minimized: false };
        activeWinKey = CONTRACT_DETAILS_WINDOW;
      } else if (!open && contractDetailsWin) {
        contractDetailsWin = null;
        if (activeWinKey === CONTRACT_DETAILS_WINDOW) activeWinKey = null;
      }
    });
  });
  const FITTED_RESTRICTIONS_CAPTION = "UI/Agents/Dialogue/DungeonDisallowedFittedTypesRestrictionsCaption";
  let fittedRestrictions = $state<(WindowRect & { id: string; z: number; minimized: boolean; serial: number; listID: number; nameID: number | null }) | null>(null);
  const securityStatusDetailsID = "securityStatusDetails";
  let securityStatusDetails = $state<(JobDetailsWindow & { title: string; markup: string; closeLabel: string }) | null>(null);
  const journalWords = $derived(session?.store.words);
  const journalNames = $derived(session?.store.names);
  const journalAgents = $derived(session?.store.agents);
  const JOURNAL_CAPTION = "UI/Agents/MissionJournalWithAgent";
  const CONVERSATION_CAPTION = "UI/Agents/Dialogue/AgentConversationWith";
  const CONVERSATION_AGENT_NAME = "UI/Agents/AgentEntryNameAndLevel";
  let journalOwner = "";
  $effect(() => {
    const owner = `${session?.id ?? ""}:${$station?.online?.characterID ?? ""}`;
    if (owner === journalOwner) return;
    journalOwner = owner;
    journalPopups = [];
    mailReaders = [];
    journalConversations = [];
    for (const popup of missionDetailsPopups) closeMissionDetailsPopup(popup);
    for (const popup of epicArcPopups) closeEpicArcPopup(popup);
    for (const popup of dungeonPopups) closeDungeonPopup(popup);
    for (const popup of dailyGoalPopups) closeDailyGoalPopup(popup);
    for (const popup of freelanceJobPopups) closeFreelanceJobPopup(popup);
    for (const popup of operationPopups) closeMercenaryOperationPopup(popup);
    detachedOperations = [];
    detachedOperationTags = new Map();
    detachedOperationRead = null;
    freelanceDuplicate = null;
    detachedDungeons = [];
    dungeonRelatedArcs = null;
    dailyDetailGoals = [];
    dailyDetailMethods = null;
    dailyDetailFeatureTitle = null;
    dailyDetailMetadata = null;
    fittedRestrictions = null;
    closeSecurityStatusDetails();
    closeHealthAlerts();
    mapBrowserRequest = null;
  });
  const cargoScans = $derived(session?.flow.cargoScans);
  const shipScans = $derived(session?.flow.shipScans);
  const scanResults = $derived.by(() => {
    const current = new Map<string, FlightScan>();
    for (const scan of [...($shipScans ?? []), ...($cargoScans ?? [])]) current.set(scanID(scan), scan);
    return current;
  });
  let scanFrames = $state<JobDetailsWindow[]>([]);
  const openedScans = new WeakSet<FlightScan["rows"]>();
  // A new scan of the same ship raises its window. A late lookup of slot
  // types only changes the groups, keeping the original rows and focus.
  $effect(() => {
    const current = scanResults;
    untrack(() => {
      const frames = scanFrames.filter(frame => current.has(frame.id));
      if (frames.length !== scanFrames.length) {
        if (scanFrames.some(f => f.id === activeWinKey && !current.has(f.id))) activeWinKey = null;
        scanFrames = frames;
      }
      let top = topZ();
      for (const [id, scan] of current) {
        if (openedScans.has(scan.rows)) continue;
        openedScans.add(scan.rows);
        const frame = scanFrames.find(f => f.id === id);
        if (frame) {
          frame.minimized = false;
          frame.z = ++top;
        } else {
          const rect = scanPlacement(keptPlace(id), flightDesktopSize(), scanFrames.length);
          scanFrames.push({ id, ...rect, z: ++top, minimized: false });
        }
        activeWinKey = id;
      }
    });
  });
  function scanCaption(scan: FlightScan): string {
    const name = (id: number) => resolvedName($journalNames?.resolved ?? {}, "type", id, `Type ${id}`);
    return scanTitle(scan, name, scanWords($journalWords?.templates ?? {}, name));
  }
  function closeScan(scan: FlightScan) {
    if ("groups" in scan) session?.flow.closeShipScan(scan.targetID);
    else session?.flow.closeCargoScan(scan.targetID);
  }

  function focusJournal(w: JobDetailsWindow): void {
    w.z = topZ() + 1;
    activeWinKey = w.id;
  }
  /** The market's buy window (MarketActionWindow.svelte), which is open while the market asks for it. */
  const marketActionID = "marketbuyaction";
  let marketActionZ = $state(0);
  /** The Sell Items window (SellItemsWindow.svelte), open while a sale is asked for (flow.assetSaleAsked). */
  const sellItemsID = "SellItemsWindow";
  let sellItemsZ = $state(0);
  /** The market window's caption: its region's name with it (MarketWindowActions). */
  let marketCaption = $state("");
  function closeSecurityStatusDetails(): void {
    securityStatusDetails = null;
    if (activeWinKey === securityStatusDetailsID) activeWinKey = null;
  }
  setContext("openSecurityStatusDetails", (flow: AppFlow, title: string, markup: string, closeLabel: string, shift: boolean) => {
    if (session?.flow !== flow) return;
    if (securityStatusDetails) {
      // uix.TextBox leaves the existing HybridWnd in place when Shift is held.
      if (shift) return;
      Object.assign(securityStatusDetails, { title, markup, closeLabel, minimized: false });
      focusJournal(securityStatusDetails);
      return;
    }
    const desktop = flightDesktopSize();
    const size = keptPlace(securityStatusDetailsID);
    const w = Math.min(desktop.w, Math.max(180, size?.w ?? 256));
    const h = Math.min(desktop.h, Math.max(96, size?.h ?? 128));
    securityStatusDetails = { id: securityStatusDetailsID, x: size?.x ?? (desktop.w - w) / 2,
      y: size?.y ?? (desktop.h - h) / 2, w, h, title, markup, closeLabel, z: topZ() + 1, minimized: false };
    activeWinKey = securityStatusDetailsID;
  });
  function jobDetailsFrame(id: string): JobDetailsWindow {
    const desktop = flightDesktopSize();
    const w = Math.min(730, desktop.w), h = Math.min(880, desktop.h);
    const size = keptPlace(id) ?? { x: (desktop.w - w) / 2, y: (desktop.h - h) / 2, w, h };
    return { ...size, id, w: Math.min(desktop.w, Math.max(500, size.w)), h: Math.min(desktop.h, Math.max(500, size.h)),
      z: topZ() + 1, minimized: false };
  }
  function closeJournal(w: JournalPopupWindow): void {
    journalPopups = journalPopups.filter(item => item.id !== w.id);
    if (activeWinKey === w.id) activeWinKey = null;
  }
  function toggleJournalMinimize(w: JobDetailsWindow): void {
    w.minimized = !w.minimized;
    if (!w.minimized) focusJournal(w);
    else if (activeWinKey === w.id) activeWinKey = null;
  }
  // mapViewUtil.OpenMap(interestID, starColorMode): the star map on that filter, the location in its view (the Journal's
  // incursion report buttons)
  setContext("openStarMapOn", (locationID: number, mode: StarMapColorMode) => {
    toggleStarMap(true, mode);
    showLocationOnMap(locationID, true);
  });
  setContext("openJournalMission", (flow: AppFlow, agentID: number, fleetOwnerID?: number) => {
    if (session?.flow !== flow) return;
    const existing = journalPopups.find(w => w.agentID === agentID);
    if (existing) {
      existing.minimized = false;
      existing.fleetOwnerID = fleetOwnerID;
      existing.serial++;
      focusJournal(existing);
      return;
    }
    const id = `missionJournal:${agentID}`;
    const desktop = flightDesktopSize();
    const size = keptPlace(id) ?? { x: 80 + 18 * journalPopups.length, y: 8 + 18 * journalPopups.length, w: 600, h: 800 };
    journalPopups = [...journalPopups, {
      ...size, id, agentID, fleetOwnerID, w: Math.min(desktop.w, Math.max(420, size.w)), h: Math.min(desktop.h, Math.max(400, size.h)),
      z: topZ() + 1, minimized: false, serial: 0,
    }];
    activeWinKey = id;
    flow.requestWords([JOURNAL_CAPTION]);
    flow.requestNames([{ kind: "agent", id: agentID }, { kind: "localizedAgent", id: agentID }]);
  });
  function journalAgentName(agentID: number): string {
    const names = $journalNames?.resolved ?? {};
    const localized = names["localizedAgent:" + agentID];
    return localized ? localized + "*" : resolvedName(names, "agent", agentID, "Agent");
  }
  function journalAgentHint(agentID: number): string | null {
    const names = $journalNames?.resolved ?? {};
    return names["localizedAgent:" + agentID] ? names["agent:" + agentID] ?? null : null;
  }
  function journalCaption(agentID: number): string {
    const name = journalAgentName(agentID);
    const template = $journalWords?.templates[JOURNAL_CAPTION];
    return template ? plainText(formatTemplate(template, { agentID }, { nameOf: () => name })) : `Mission Journal with ${name}`;
  }
  function openAgentDialogue(flow: AppFlow, agentID: number) {
    if (session?.flow !== flow) return;
    const existing = journalConversations.find(window => window.agentID === agentID);
    if (existing) {
      existing.minimized = false;
      focusJournal(existing);
      return;
    }
    const id = `journalConversation:${agentID}`;
    const desktop = flightDesktopSize();
    const offset = 18 * journalConversations.length;
    const size = keptPlace(id) ?? { x: Math.max(0, (desktop.w - 900) / 2 + offset), y: Math.max(0, (desktop.h - 650) / 2 + offset), w: 900, h: 650 };
    journalConversations = [...journalConversations, { ...size, id, agentID, w: Math.min(desktop.w, Math.max(835, size.w)),
      h: Math.min(desktop.h, Math.max(545, size.h)), z: topZ() + 1, minimized: false, serial: 0 }];
    activeWinKey = id;
    flow.requestNames([{ kind: "agent", id: agentID }, { kind: "localizedAgent", id: agentID }]);
    flow.requestAgentRecord(agentID);
    flow.requestWords([CONVERSATION_CAPTION, CONVERSATION_AGENT_NAME]);
  }
  setContext("openJournalConversation", openAgentDialogue);
  async function talkToAgent(agentID: number) {
    if (session) openAgentDialogue(session.flow, agentID);
  }
  function closeMissionDetailsPopup(popup: MissionDetailsPopup): void {
    popup.stop();
    missionDetailsPopups = missionDetailsPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
    popup.details.close();
  }

  async function openSeparateMissionDetails(flow: AppFlow, agentID: number, fleetOwnerID?: number): Promise<void> {
    if (session?.flow !== flow) return;
    const find = () => missionDetailsPopups.find(window => window.agentID === agentID && window.fleetOwnerID === fleetOwnerID);
    if (fleetOwnerID === undefined) {
      const existing = find();
      if (existing) {
        existing.minimized = false;
        focusJournal(existing);
        return;
      }
    }
    const details = fleetOwnerID === undefined
      ? flow.openSeparateMissionDetails(agentID)
      : await flow.openFleetMissionDetails(agentID, fleetOwnerID).catch(() => null);
    const page = details?.page.get();
    if (!details || !page || session?.flow !== flow) { details?.close(); return; }
    const existing = find();
    if (existing?.details.page.get()?.contentID === page.contentID && existing) {
      details.close();
      existing.minimized = false;
      focusJournal(existing);
      return;
    }
    if (existing) closeMissionDetailsPopup(existing);
    const key = fleetOwnerID === undefined ? agentID : `${agentID}_${fleetOwnerID}`;
    const id = `missionDetails:${key}:${page.contentID ?? ""}`;
    const popup: MissionDetailsPopup = {
      ...jobDetailsFrame(id), agentID, fleetOwnerID, serial: 0, details, stop: () => {},
      missionTitle: page.missionTitle, missionTitleID: page.missionTitleID,
    };
    popup.stop = details.page.subscribe(current => {
      if (current === null) closeMissionDetailsPopup(popup);
    });
    missionDetailsPopups = [...missionDetailsPopups, popup];
    activeWinKey = id;
    flow.requestWords([missionFeatureTitle, ...(page.missionTitleID ? [`#${page.missionTitleID}`] : [])]);
  }
  setContext("openSeparateMissionDetails", openSeparateMissionDetails);

  function closeEpicArcPopup(popup: EpicArcPopup): void {
    epicArcPopups = epicArcPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  async function openSeparateEpicArc(flow: AppFlow, arcID: number): Promise<void> {
    if (session?.flow !== flow) return;
    const id = `epicArcDetails:${arcID}`;
    const find = () => epicArcPopups.find(window => window.id === id);
    const focus = (window: EpicArcPopup) => { window.minimized = false; focusJournal(window); };
    const existing = find();
    if (existing) { focus(existing); return; }

    const result = await flow.epicArcs().catch(() => null);
    const arc = result?.arcs.find(candidate => candidate.epicArcID === arcID);
    if (!result || !arc || session?.flow !== flow) return;
    const opened = find();
    if (opened) { focus(opened); return; }
    epicArcPopups = [...epicArcPopups, { ...jobDetailsFrame(id), arc, arcs: result.arcs, featureTag: result.featureTag }];
    activeWinKey = id;
  }
  setContext("openSeparateEpicArc", openSeparateEpicArc);

  function closeDungeonPopup(popup: DungeonPopup): void {
    dungeonPopups = dungeonPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  function openSeparateDungeon(flow: AppFlow, job: DungeonJob): void {
    if (session?.flow !== flow) return;
    const id = `dungeonDetails:${dungeonOpportunityKey(job)}`;
    const existing = dungeonPopups.find(window => window.id === id);
    if (existing) {
      existing.minimized = false;
      focusJournal(existing);
      return;
    }
    dungeonPopups = [...dungeonPopups, { ...jobDetailsFrame(id), job }];
    activeWinKey = id;
  }
  setContext("openSeparateDungeon", openSeparateDungeon);

  async function followSeparateDungeon(flow: AppFlow, identity: DungeonOpportunityIdentity): Promise<void> {
    const key = dungeonOpportunityKey(identity);
    const opened = dungeonPopups.find(popup => dungeonOpportunityKey(popup.job) === key);
    if (opened) { openSeparateDungeon(flow, opened.job); return; }
    const owner = journalOwner;
    const cached = hasDetachedDungeonCards ? detachedDungeons.find(job => dungeonOpportunityKey(job) === key) : undefined;
    const job = cached ?? (await flow.dungeonJobs().catch(() => [])).find(row => dungeonOpportunityKey(row) === key);
    if (job && journalOwner === owner) openSeparateDungeon(flow, job);
  }
  setContext<() => RelatedDungeonJobs>(DUNGEON_OPPORTUNITIES, () => ({
    jobs: detachedDungeonBrowse,
    open: (job, separate) => {
      if (separate && session) openSeparateDungeon(session.flow, job);
      else openDungeonJob(job, "browse");
    },
  }));

  function dungeonCaption(job: DungeonJob): string {
    const templates = $journalWords?.templates;
    const titles = dungeonTitleLabels(job).map(id => id === null ? "" : plainText(templates?.[`#${id}`] ?? ""));
    return titles.filter(Boolean).join(" - ") || plainText(templates?.["UI/Opportunities/WindowTitle"] ?? "") || "Opportunities";
  }

  function closeMercenaryOperationPopup(popup: MercenaryOperationPopup): void {
    operationPopups = operationPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  function readDetachedOperations(flow: AppFlow): Promise<readonly MercenaryDenActivity[] | null> {
    if (detachedOperationRead) return detachedOperationRead;
    const owner = journalOwner;
    const read = flow.loadMercenaryOperations().then(operations => {
      if (session?.flow !== flow || journalOwner !== owner) return null;
      detachedOperations = operations;
      const byID = new Map(operations.map(operation => [operation.id, operation]));
      for (const popup of operationPopups) {
        const operation = byID.get(popup.operation.id);
        popup.available = !!operation;
        if (operation) popup.operation = operation;
      }
      return operations;
    }).catch(() => null).finally(() => {
      if (detachedOperationRead === read) detachedOperationRead = null;
    });
    detachedOperationRead = read;
    return read;
  }

  async function openSeparateMercenaryOperation(flow: AppFlow, operationID: string): Promise<void> {
    const owner = journalOwner;
    const id = `mercenaryOperationDetails:${operationID}`;
    const find = () => operationPopups.find(window => window.id === id);
    const focus = (popup: MercenaryOperationPopup) => { popup.minimized = false; focusJournal(popup); };
    const existing = find();
    if (existing) { focus(existing); return; }
    const cached = hasDetachedDungeonCards ? detachedOperations.find(operation => operation.id === operationID) : undefined;
    const operation = cached ?? (await readDetachedOperations(flow))?.find(row => row.id === operationID);
    if (!operation || session?.flow !== flow || journalOwner !== owner) return;
    const opened = find();
    if (opened) { focus(opened); return; }
    operationPopups = [...operationPopups, { ...jobDetailsFrame(id), operation, completed: false, available: true }];
    activeWinKey = id;
  }

  const operationWord = (label: string) => plainText($journalWords?.templates[label] ?? "");
  const operationName = (operation: MercenaryDenActivity) => mercenaryOperationName(operation, detachedOperations, operationWord);
  const operationCaption = (operation: MercenaryDenActivity) =>
    `${operationName(operation)} - ${operationWord(MERCENARY_CATEGORY_LABEL) || "Mercenary Tactical Operations"}`;
  const operationTags = (operation: MercenaryDenActivity) => mercenaryOperationTags(operation, detachedOperationTags);
  const detachedOperationEntries = $derived(detachedOperations.map(operation => ({
    operation, name: operationName(operation), tags: operationTags(operation),
  })));
  setContext<() => RelatedMercenaryOperations>(RELATED_MERCENARY_OPERATIONS, () => ({
    entries: detachedOperationEntries,
    open: openMercenaryOperation,
  }));

  function closeDailyGoalPopup(popup: DailyGoalPopup): void {
    dailyGoalPopups = dailyGoalPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  async function readDailyDetailGoals(flow: AppFlow): Promise<readonly DailyGoal[] | null> {
    if (session?.flow !== flow) return null;
    const owner = journalOwner;
    const read = ++dailyDetailRead;
    const goals = await flow.dailyGoals().catch(() => null);
    if (!goals || session?.flow !== flow || journalOwner !== owner) return null;
    if (read === dailyDetailRead) {
      dailyDetailGoals = goals;
      for (const popup of dailyGoalPopups) {
        const goal = goals.find(row => row.goalID === popup.goal.goalID);
        if (goal) popup.goal = goal;
        else closeDailyGoalPopup(popup);
      }
    }
    return goals;
  }

  function loadDailyDetailMetadata(flow: AppFlow) {
    dailyDetailMetadata ??= Promise.all([
      contributionMethodTags(flow),
      loadContentTags([DAILY_GOAL_FEATURE]).then(tags => tags[DAILY_GOAL_FEATURE]?.title ?? null, () => null),
    ]);
    return dailyDetailMetadata;
  }

  async function openSeparateDailyGoal(flow: AppFlow, goalID: string): Promise<void> {
    if (session?.flow !== flow) return;
    const owner = journalOwner;
    const id = `dailyGoalDetails:${goalID}`;
    const find = () => dailyGoalPopups.find(window => window.id === id);
    const focus = (popup: DailyGoalPopup) => { popup.minimized = false; focusJournal(popup); };
    const existing = find();
    if (existing) { focus(existing); return; }

    const [goals, [methods, featureTitle]] = await Promise.all([readDailyDetailGoals(flow), loadDailyDetailMetadata(flow)]);
    if (!goals || session?.flow !== flow || journalOwner !== owner) return;
    const goal = goals.find(row => row.goalID === goalID);
    if (!goal) return;
    const opened = find();
    if (opened) { focus(opened); return; }
    dailyDetailMethods = methods;
    dailyDetailFeatureTitle = featureTitle;
    dailyGoalPopups = [...dailyGoalPopups, { ...jobDetailsFrame(id), goal, claimFailed: false }];
    activeWinKey = id;
    flow.requestWords([dailyClaimError, "UI/DailyGoals/CardTitle", ...[goal.nameID, featureTitle].filter((id): id is number => id !== null).map(id => `#${id}`)]);
  }

  $effect(() => {
    const flow = session?.flow;
    if (!flow) return;
    const notices = flow.gatewayNotices;
    let seen = notices.get()?.n;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = notices.subscribe(notice => {
      if (!notice || notice.n === seen) return;
      seen = notice.n;
      if ((!dailyGoalPopups.length && !hasSiteRecommendations) || !DAILY_GOAL_NOTICES.has(notice.typeName)) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (dailyGoalPopups.length || hasSiteRecommendations) void readDailyDetailGoals(flow); }, 50);
    });
    return () => { clearTimeout(timer); stop(); };
  });

  async function claimDailyFromPopup(popup: DailyGoalPopup, goalID: string): Promise<void> {
    const activeSession = session;
    const flow = activeSession?.flow;
    const goal = dailyDetailGoals.find(row => row.goalID === goalID);
    if (!flow || !goal || !canClaimDailyGoal(goal, $station?.cloneGrade ?? null) || dailyClaims.has(goalID)) return;
    dailyClaims.add(goalID);
    popup.claimFailed = false;
    try {
      const destination = await chooseDailyRewardLocation(activeSession.store, flow, [goal]);
      if (destination === null || activeSession !== session) return;
      popup.claimFailed = !await flow.redeemDailyGoal(goalID, destination);
      await readDailyDetailGoals(flow);
    } finally {
      dailyClaims.delete(goalID);
    }
  }

  const dailyDetailRelated = $derived(dailyDetailGoals.filter(goal => isDailyGoalInBrowse(goal, $station?.cloneGrade ?? null))
    .map(goal => ({ goal, tags: dailyGoalTags(goal, dailyDetailMethods) })));

  function dailyGoalCaption(popup: DailyGoalPopup): string {
    const templates = $journalWords?.templates;
    const title = plainText(templates?.[`#${popup.goal.nameID}`] ?? "");
    const feature = plainText(templates?.[`#${dailyDetailFeatureTitle}`] ?? templates?.["UI/DailyGoals/CardTitle"] ?? "") || "AIR Daily Goals";
    return title ? `${title} - ${feature}` : feature;
  }

  function closeCorporationGoalPopup(popup: CorporationGoalPopup): void {
    corporationGoalPopups = corporationGoalPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  $effect(() => {
    if (previousDetachedCorporationOwner === detachedCorporationOwner) return;
    previousDetachedCorporationOwner = detachedCorporationOwner;
    for (const popup of corporationGoalPopups) closeCorporationGoalPopup(popup);
    detachedCorporationRead = null;
    detachedCorporation = null;
    detachedContributionTags = null;
    detachedOpportunityParents = null;
  });

  function readDetachedCorporation(flow: AppFlow): Promise<CorporationGoals | null> {
    if (session?.flow !== flow) return Promise.resolve(null);
    if (detachedCorporationRead) return detachedCorporationRead;
    const owner = detachedCorporationOwner;
    const read = flow.corporationGoals(null).then(result => {
      if (session?.flow !== flow || detachedCorporationOwner !== owner) return null;
      detachedCorporation = result;
      const goals = [...(result.active ?? []), ...(result.inactive ?? [])];
      for (const popup of corporationGoalPopups) {
        const goal = goals.find(row => row.goalID === popup.goal.goalID);
        if (goal) popup.goal = goal;
        else closeCorporationGoalPopup(popup);
      }
      return result;
    }).catch(() => null).finally(() => {
      if (detachedCorporationRead === read) detachedCorporationRead = null;
    });
    detachedCorporationRead = read;
    return read;
  }

  async function openSeparateCorporationGoal(flow: AppFlow, goalID: string): Promise<void> {
    if (session?.flow !== flow) return;
    const owner = detachedCorporationOwner;
    const id = `corporationGoalDetails:${goalID}`;
    const find = () => corporationGoalPopups.find(window => window.id === id);
    const focus = (popup: CorporationGoalPopup) => { popup.minimized = false; focusJournal(popup); };
    const existing = find();
    if (existing) { focus(existing); return; }
    const pick = (result: CorporationGoals | null) =>
      result?.active?.find(row => row.goalID === goalID) ?? result?.inactive?.find(row => row.goalID === goalID);
    const cached = hasDetachedRelated ? pick(detachedCorporation) : undefined;
    const goal = cached ?? pick(await readDetachedCorporation(flow));
    if (!goal || session?.flow !== flow || detachedCorporationOwner !== owner) return;
    const opened = find();
    if (opened) { focus(opened); return; }
    corporationGoalPopups = [...corporationGoalPopups, { ...jobDetailsFrame(id), goal }];
    activeWinKey = id;
  }

  const hasDetachedRelated = $derived(corporationGoalPopups.length > 0 || missionDetailsPopups.length > 0 ||
    dailyGoalPopups.length > 0 || freelanceJobPopups.length > 0 || dungeonPopups.length > 0 || operationPopups.length > 0);
  const hasDetachedDungeonCards = $derived(hasDetachedRelated || epicArcPopups.length > 0);
  const hasSiteRecommendations = $derived(dungeonPopups.length > 0 || operationPopups.length > 0);
  $effect(() => {
    const flow = session?.flow;
    if (!flow || !$station?.online?.characterID || !hasDetachedDungeonCards) return;
    flow.requestWords([MERCENARY_CATEGORY_LABEL]);
    void readDetachedOperations(flow);
    const notices = flow.gatewayNotices;
    let seen = notices.get()?.n;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const stop = notices.subscribe(notice => {
      if (!notice || seen === notice.n) return;
      seen = notice.n;
      const completedID = completedMercenaryOperationID(notice.typeName, notice.payload);
      const completed = completedID && operationPopups.find(popup => popup.operation.id === completedID);
      if (completed) completed.completed = true;
      if (!mercenaryDenNotice(notice.typeName, notice.payload)?.operations) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await detachedOperationRead;
        if (active) void readDetachedOperations(flow);
      }, 50);
    });
    return () => { active = false; clearTimeout(timer); stop(); };
  });
  const detachedOperationDungeons = $derived([...new Set([
    ...detachedOperations.map(operation => operation.dungeonID),
    ...operationPopups.map(popup => popup.operation.dungeonID),
  ])].filter(id => id > 0).sort((left, right) => left - right).join(","));
  $effect(() => {
    if (!hasDetachedDungeonCards || !detachedOperationDungeons) return;
    const ids = detachedOperationDungeons.split(",").map(Number);
    let current = true;
    void readMercenaryOperationTags(ids).then(tags => { if (current) detachedOperationTags = tags; }, () => {});
    return () => { current = false; };
  });
  $effect(() => {
    const flow = session?.flow;
    const pilot = $station?.online;
    if (!flow || !pilot || !hasDetachedDungeonCards) return;
    void $flight?.status?.solarSystemID;
    void $flight?.status?.docked;
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      void flow.dungeonJobs().then(jobs => {
        if (request !== revision) return;
        detachedDungeons = jobs;
        const current = new Map(jobs.map(job => [dungeonOpportunityKey(job), job]));
        for (const popup of dungeonPopups) {
          popup.job = current.get(dungeonOpportunityKey(popup.job)) ?? popup.job;
        }
      }, () => {});
    };
    const stop = flow.agencyAnomaliesChanged.subscribe(refresh);
    return () => { revision++; stop(); };
  });
  $effect(() => {
    const flow = session?.flow;
    if (!flow || !$station?.online?.characterID || !hasSiteRecommendations) return;
    let current = true;
    void flow.epicArcs().then(arcs => { if (current) dungeonRelatedArcs = arcs; }, () => {});
    void readDailyDetailGoals(flow);
    void loadDailyDetailMetadata(flow).then(([methods]) => { if (current) dailyDetailMethods = methods; });
    return () => { current = false; };
  });
  $effect(() => {
    const flow = session?.flow;
    const owner = detachedCorporationOwner;
    if (!flow || !$station?.online?.corporationID || !hasDetachedRelated) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!untrack(() => corporationGoalPopups.length)) void readDetachedCorporation(flow);
    if (!untrack(() => detachedContributionTags)) {
      void contributionMethodTags(flow).then(tags => { if (current && owner === detachedCorporationOwner) detachedContributionTags = tags; });
    }
    const notices = flow.gatewayNotices;
    let seen = notices.get()?.n;
    const stop = notices.subscribe(notice => {
      if (!notice || notice.n === seen) return;
      seen = notice.n;
      if (!CORPORATION_GOAL_NOTICES.has(notice.typeName)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void readDetachedCorporation(flow), 100);
    });
    return () => { current = false; clearTimeout(timer); stop(); };
  });

  const detachedOpportunitySystem = $derived($flight?.status?.solarSystemID ?? $station?.online?.solarSystemID ?? null);
  const detachedCorporationBrowse = $derived((detachedCorporation?.active ?? []).filter(canContributeToCorporationGoal));
  const detachedOpportunityLocations = $derived([
    ...detachedCorporationBrowse.flatMap(goal => goal.locations),
    ...(detachedFreelance?.browse ?? []).flatMap(job => freelanceJobLocations(job, freelanceStations)),
    ...freelanceJobPopups.flatMap(popup => freelanceJobLocations(popup.job, freelanceStations)),
  ]);
  $effect(() => {
    const flow = session?.flow;
    const owner = detachedCorporationOwner;
    if (!flow || detachedOpportunityLocations.every(id => id === detachedOpportunitySystem) || detachedOpportunityParents) return;
    let current = true;
    void flow.loadStarMap().then(map => {
      if (current && owner === detachedCorporationOwner) {
        detachedOpportunityParents = new Map(map.systems.map(row => [row[0], [row[6], row[5]] as const]));
      }
    }).catch(() => {});
    return () => { current = false; };
  });
  $effect(() => {
    if (detachedOpportunitySystem === null || !detachedOpportunityParents || !detachedOpportunityLocations.length) return;
    const systems = locationSolarSystems(detachedOpportunityLocations, detachedOpportunityParents);
    session?.flow.requestAutopilotJumps(detachedOpportunitySystem, systems.slice(0, 500));
  });
  const detachedOpportunityJumps = (id: number) => id === detachedOpportunitySystem ? 0 :
    $journalNames?.autopilotJumps[`${detachedOpportunitySystem}:${id}`] ?? null;
  const detachedGoalSystem = (goal: CorporationGoal) =>
    corporationGoalSystem(goal, detachedOpportunitySystem, detachedOpportunityParents, detachedOpportunityJumps);
  const detachedGoalTags = (goal: CorporationGoal) => corporationGoalTags(goal,
    goal.methodID ? detachedContributionTags?.get(goal.methodID) ?? [] : []);
  const detachedCorporationRelated = $derived({
    entries: detachedCorporationBrowse.map(goal => ({ goal, tags: detachedGoalTags(goal), systemID: detachedGoalSystem(goal) })),
    methods: detachedCorporation?.methods ?? {},
    open: openCorporationGoalJob,
  });

  function corporationGoalCaption(popup: CorporationGoalPopup): string {
    const id = popup.goal.methodID ? detachedCorporation?.methods[popup.goal.methodID]?.titleID : null;
    const method = id ? plainText($journalWords?.templates[`#${id}`] ?? "") : "";
    return method ? `${popup.goal.name} - ${method}` : popup.goal.name;
  }

  const freelanceScope = $derived(`${session?.id ?? ""}:${$station?.online?.characterID ?? ""}:${detachedOpportunitySystem ?? ""}`);
  let previousFreelanceScope = "";
  $effect(() => {
    if (previousFreelanceScope === freelanceScope) return;
    previousFreelanceScope = freelanceScope;
    detachedFreelanceRead = null;
    detachedFreelance = null;
  });

  function readDetachedFreelance(flow: AppFlow): Promise<DetachedFreelanceBoard | null> {
    if (session?.flow !== flow) return Promise.resolve(null);
    if (detachedFreelanceRead) return detachedFreelanceRead;
    const scope = freelanceScope;
    const read = flow.freelanceBoard().then(board => {
      if (board && session?.flow === flow && freelanceScope === scope) {
        detachedFreelance = board;
        return board;
      }
      return null;
    }).catch(() => null).finally(() => {
      if (detachedFreelanceRead === read) detachedFreelanceRead = null;
    });
    detachedFreelanceRead = read;
    return read;
  }

  $effect(() => {
    const flow = session?.flow;
    const scope = freelanceScope;
    if (!flow || !$station?.online?.characterID || !hasDetachedRelated) return;
    void readDetachedFreelance(flow);
    const notices = flow.gatewayNotices;
    let seen = notices.get()?.n;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = notices.subscribe(notice => {
      if (!notice || notice.n === seen) return;
      seen = notice.n;
      if (!FREELANCE_BOARD_NOTICES.has(notice.typeName)) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (scope === freelanceScope) void readDetachedFreelance(flow); }, 100);
    });
    return () => { clearTimeout(timer); stop(); };
  });

  $effect(() => {
    const flow = session?.flow;
    const committed = detachedFreelance?.browse.some(job => job.participation === 1 && job.project.deliveryStations.length)
      || freelanceJobPopups.some(popup => popup.job.participation === 1 && popup.job.project.deliveryStations.length);
    if (!flow || freelanceStations || !committed) return;
    let current = true;
    void loadAgentPlaces().then(places => { if (current) freelanceStations = places?.stations ?? {}; }).catch(() => {});
    return () => { current = false; };
  });
  const detachedFreelanceSystem = (job: FreelanceJob) => freelanceJobSystem(
    freelanceJobLocations(job, freelanceStations), detachedOpportunitySystem, detachedOpportunityParents, detachedOpportunityJumps,
  );
  const detachedFreelanceTags = (job: FreelanceJob) => freelanceJobTags(job,
    job.project.method ? detachedContributionTags?.get(job.project.method) ?? [] : []);
  const detachedFreelanceRelated = $derived({
    entries: (detachedFreelance?.browse ?? []).map(job => ({ job, tags: detachedFreelanceTags(job), systemID: detachedFreelanceSystem(job) })),
    open: (job: FreelanceJob, separate: boolean) => openFreelanceJob(job.project.projectID, job.corporationID, separate),
  });

  function closeFreelanceJobPopup(popup: FreelanceJobPopup): void {
    freelanceJobPopups = freelanceJobPopups.filter(window => window.id !== popup.id);
    if (activeWinKey === popup.id) activeWinKey = null;
  }

  async function openSeparateFreelanceJob(flow: AppFlow, projectID: string): Promise<void> {
    if (session?.flow !== flow) return;
    const owner = journalOwner;
    const id = `freelanceJobDetails:${projectID}`;
    const find = () => freelanceJobPopups.find(window => window.id === id);
    const focus = (popup: FreelanceJobPopup) => { popup.minimized = false; focusJournal(popup); };
    const existing = find();
    if (existing) { focus(existing); return; }
    const cached = hasDetachedRelated
      ? detachedFreelance?.browse.find(job => job.project.projectID === projectID) : undefined;
    const job = cached ?? await flow.freelanceJob(projectID).catch(() => null);
    if (!job || session?.flow !== flow || journalOwner !== owner) return;
    const opened = find();
    if (opened) { focus(opened); return; }
    freelanceJobPopups = [...freelanceJobPopups, { ...jobDetailsFrame(id), job, notice: "" }];
    activeWinKey = id;
    flow.requestWords([FREELANCE_CLOSE_HEADER, FREELANCE_CLOSE_BODY]);
    freelanceCaptionRead ??= loadContentTags([FREELANCE_FEATURE]).then(tags => tags[FREELANCE_FEATURE]?.title ?? null, () => null);
    void freelanceCaptionRead.then(title => {
      if (session?.flow !== flow || title === null) return;
      freelanceCaptionID = title;
      flow.requestWords([`#${title}`]);
    });
  }

  function freelanceJobCaption(popup: FreelanceJobPopup): string {
    const feature = plainText($journalWords?.templates[`#${freelanceCaptionID}`] ?? "") || "Freelance Projects";
    return `${popup.job.project.name} - ${feature}`;
  }

  async function closeFreelanceFromPopup(popup: FreelanceJobPopup, project: FreelanceProject): Promise<void> {
    const flow = session?.flow;
    if (!flow) return;
    const result = await closeFreelanceJob(flow, project, (label, values = {}) => plainText(formatTemplate(
      $journalWords?.templates[label] ?? "", values as never, { nameOf: () => "" },
    )));
    if (result === "cancelled") return;
    if (result !== "closed") {
      flow.requestWords([result.label]);
      popup.notice = result.label;
      return;
    }
    closeFreelanceJobPopup(popup);
    await readDetachedFreelance(flow);
  }

  $effect(() => {
    const flow = session?.flow;
    if (!flow) return;
    let request = 0;
    let seen = flow.epicArcsChanged.get();
    const stop = flow.epicArcsChanged.subscribe(next => {
      if (seen === next) return;
      seen = next;
      if (!epicArcPopups.length) return;
      const revision = ++request;
      void flow.epicArcs().then(result => {
        if (!result || request !== revision || session?.flow !== flow) return;
        for (const popup of epicArcPopups) {
          const arc = result.arcs.find(candidate => candidate.epicArcID === popup.arc.epicArcID);
          if (arc) { popup.arc = arc; popup.arcs = result.arcs; popup.featureTag = result.featureTag; }
        }
      }).catch(() => {});
    });
    return () => { request++; stop(); };
  });

  function epicArcCaption(popup: EpicArcPopup): string {
    const templates = $journalWords?.templates;
    const title = plainText(templates?.[`#${popup.arc.nameID}`] ?? "");
    const feature = plainText(templates?.[`#${popup.featureTag?.title}`] ?? "") || "Epic Arcs";
    return title ? `${title} - ${feature}` : feature;
  }

  function missionDetailsCaption(popup: MissionDetailsPopup): string {
    const templates = $journalWords?.templates;
    const title = popup.missionTitle || plainText(templates?.[`#${popup.missionTitleID}`] ?? "");
    const feature = plainText(templates?.[missionFeatureTitle] ?? "") || "Agent Missions";
    return title ? `${title} - ${feature}` : feature;
  }

  function conversationCaption(agentID: number): string {
    const name = journalAgentName(agentID);
    const templates = $journalWords?.templates;
    const level = $journalAgents?.agentRecords[agentID]?.level;
    const agentNameAndLevel = level == null ? name : formatTemplate(templates?.[CONVERSATION_AGENT_NAME] ??
      `${name} Level ${level}`, { ownerID: agentID, level }, { nameOf: () => name });
    return plainText(formatTemplate(templates?.[CONVERSATION_CAPTION] ?? "Agent Conversation - {agentNameAndLevel}",
      { agentNameAndLevel }, { nameOf: () => name }));
  }
  function closeJournalConversation(window: JournalPopupWindow): void {
    if (activeWinKey === window.id) activeWinKey = null;
    journalConversations = journalConversations.filter(popup => popup.id !== window.id);
  }
  $effect(() => {
    const pilot = session;
    if (!pilot) return;
    const changes = pilot.flow.journalMissionChanged;
    let previous = changes.get();
    return changes.subscribe(change => {
      if (!change || change === previous) return;
      previous = change;
      const popup = journalConversations.find(window => window.agentID === change.agentID);
      if (!popup) return;
      if (windowOnMissionChange(change, popup.agentID) === "close") closeJournalConversation(popup);
    });
  });
  function openFittedRestrictions(listID: number, nameID: number | null): void {
    if (!session) return;
    const id = FITTED_RESTRICTIONS_WINDOW;
    const desktop = flightDesktopSize();
    const size = fittedRestrictions ?? keptPlace(id) ?? {
      x: Math.max(0, (desktop.w - 480) / 2), y: Math.max(0, (desktop.h - 480) / 2), w: 480, h: 480,
    };
    fittedRestrictions = { x: size.x, y: size.y, w: Math.min(desktop.w, Math.max(240, size.w)),
      h: Math.min(desktop.h, Math.max(480, size.h)), id, z: topZ() + 1, minimized: false,
      serial: (fittedRestrictions?.serial ?? 0) + 1, listID, nameID };
    activeWinKey = id;
    session.flow.requestWords([FITTED_RESTRICTIONS_CAPTION]);
  }
  function closeFittedRestrictions(): void {
    fittedRestrictions = null;
    if (activeWinKey === FITTED_RESTRICTIONS_WINDOW) activeWinKey = null;
  }
  type BayWindow = { key: string; title: string; icon: string; controls: ReturnType<typeof inventoryControls>; win: JobDetailsWindow };
  let bayWindows = $state<BayWindow[]>([]);

  function closeBay(key: string) {
    bayWindows = bayWindows.filter(w => w.key !== key);
    if (activeWinKey === `bay:${key}`) activeWinKey = null;
  }

  function focusBay(bay: BayWindow) {
    bay.win.minimized = false;
    bay.win.z = topZ() + 1;
    activeWinKey = bay.win.id;
  }

  function toggleBay(key: string, title: string, icon = "cargo") {
    const existing = bayWindows.find(w => w.key === key);
    if (existing) {
      if (existing.win.minimized || obscuredByWindow(existing.win)) focusBay(existing);
      else closeBay(key);
      return;
    }
    const id = `bay:${key}`;
    const n = bayWindows.length;
    const { w, h } = flightDesktopSize();
    const height = key === "structureFighters" ? 540 : 450;
    const rect = keptPlace(id) ?? {
      x: Math.max(0, Math.min(260 + 24 * n, w - 600)), y: Math.max(0, Math.min(180 + 24 * n, h - height)),
      w: Math.min(w, 600), h: Math.min(h, height),
    };
    bayWindows = [...bayWindows, { key, title, icon, controls: inventoryControls(id), win: { id, ...rect, z: topZ() + 1, minimized: false } }];
    activeWinKey = id;
  }

  function openStructureCargo(fighters = false) {
    if (!controllingStructure || structureControlPending) return;
    if (fighters) toggleBay("structureFighters", dockedViewWord("UI/Ship/FighterBay", "Fighter Bay"), "dronebay");
    else toggleBay("structure", dockedHangarStructure?.name || moonRefinery?.name || "Structure Cargo", "structurebrowser");
  }

  async function activeHoldWindow(s: Session, target: HoldTarget) {
    const status = s.store.flight.get().status;
    const shipID = status?.shipID;
    if (!shipID) return;
    const { key, title, label, attributeID } = target;
    if (controllingStructure) {
      if (key === "cargo" || key === "fighter") openStructureCargo(key === "fighter");
      return;
    }
    let fit = s.store.fitting.get();
    if (attributeID !== null && (fit.activeShipID !== shipID || !fit.shipAttributes)) {
      await s.flow.loadFitting().catch(() => {});
      fit = s.store.fitting.get();
      if (stage !== "game" || session !== s || s.store.flight.get().status?.shipID !== shipID) return;
      if (fit.activeShipID !== shipID || !fit.shipAttributes) {
        notify({ kind: "info", title, detail: "Could not read this ship’s holds." });
        return;
      }
    }
    const access = holdAccess(target, fit.shipAttributes, isModularShip(status.shipGroupID));
    if (access === "open") {
      const text = s.store.words.get().templates[label];
      toggleBay(key, typeof text === "string" && text ? plainText(text) : title);
    } else if (access !== "unavailable") {
      s.flow.sayDialog(access, null, access === "ShipHasNoDroneBay" ? "Your ship has no drone bay." : "Your ship has no fighter bay.");
    }
  }
  function dockedWindow(target: DockedInventoryTarget) {
    if (!docked || !session || inventoryLocation === null) return;
    const { key, label, title, icon } = target;
    if ((key === "corpDeliveries" || key === "capsuleerDeliveries") &&
        !deliveryAccess(session.store.station.get().online?.corpRole)[key]) {
      notify({ kind: "info", title, detail: "Your corporation roles do not grant access to these deliveries." });
      return;
    }
    const text = session.store.words.get().templates[label];
    toggleBay(key, typeof text === "string" && text ? plainText(text) : title, icon);
  }

  $effect(() => {
    const show = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; title: string }>).detail;
      if (!d || stage !== "game") return;
      const existing = bayWindows.find(b => b.key === d.key);
      if (existing) focusBay(existing);
      else toggleBay(d.key, d.title);
    };
    window.addEventListener("companion:open-bay-window", show);
    return () => window.removeEventListener("companion:open-bay-window", show);
  });
  // FilterSvc.CreateFilter / EditFilter: FilterCreationWindow.Open (one window: an Edit closes the open one first), 450 x 250
  let filterWindow = $state<{ filter: InventoryFilter | null; n: number; win: { id: string; x: number; y: number; w: number; h: number; z: number; minimized: boolean } } | null>(null);
  $effect(() => {
    const open = (e: Event) => {
      const filter = (e as CustomEvent<{ filter: InventoryFilter | null }>).detail?.filter ?? null;
      const n = (filterWindow?.n ?? 0) + 1;
      filterWindow = { filter, n, win: filterWindow?.win ?? { id: "FilterCreationWindow", x: Math.round(innerWidth / 2 - 225), y: Math.round(innerHeight / 2 - 125), w: 450, h: 250, ...keptPlace("FilterCreationWindow"), z: 26, minimized: false } };
      filterWindow.win.minimized = false;
      activeWinKey = "FilterCreationWindow";
    };
    window.addEventListener("companion:open-filter-window", open);
    return () => window.removeEventListener("companion:open-filter-window", open);
  });
  let spaceContainer = $state.raw<{ itemID: number; title: string; windowID: string } | null>(null);
  /** Only the clicked window comes forward. A cargo drop still needs to reach
   * a depot window over the overview after its source inventory gains focus. */
  function raiseContainer() {
    containerWin.z = topZ() + 1;
    containerWin.minimized = false;
    activeWinKey = containerWin.id;
  }
  // tooltipHandler: every hint (an element's title) shown as the client's TooltipGeneric, with its delay and fades
  $effect(() => installClientHints());
  $effect(() => {
    const show = (event: Event) => {
      const character = (event as CustomEvent<{ character: number }>).detail?.character;
      if (character !== undefined && session?.store.station.get().online?.characterID === character) open("fleetBroadcastSettings");
    };
    window.addEventListener("companion:fleet-broadcast-settings", show);
    return () => window.removeEventListener("companion:fleet-broadcast-settings", show);
  });
  $effect(() => {
    const show = (event: Event) => {
      const request = (event as CustomEvent<{ characterID: number; fleetID: number }>).detail;
      if (stage === "game" && request?.characterID === chosenCharacterID && request.fleetID === bossFleetID) open("fleetJoinRequests");
    };
    window.addEventListener("companion:fleet-join-requests", show);
    return () => window.removeEventListener("companion:fleet-join-requests", show);
  });
  // ghostFittingSvc.SimulateFitting's OpenFittingWindowIfNeeded: a simulation started from elsewhere (an inventory bay's
  // Simulate Fit) shows the Fitting window
  $effect(() => {
    const show = () => open("fitting");
    window.addEventListener("companion:open-fitting", show);
    return () => window.removeEventListener("companion:open-fitting", show);
  });
  // the fitting browser's Browse button (FittingMgmt.Open)
  $effect(() => {
    const show = () => open("fittingManagement");
    window.addEventListener("companion:open-fitting-management", show);
    return () => window.removeEventListener("companion:open-fitting-management", show);
  });
  // an item menu's Reprocess (the docked Inventory's): the reprocessing window with its items
  $effect(() => {
    const take = (e: Event) => { const ids = (e as CustomEvent<{ itemIDs?: number[] }>).detail?.itemIDs; if (ids?.length) reprocessSelection(ids); };
    window.addEventListener("companion:reprocess", take);
    return () => window.removeEventListener("companion:reprocess", take);
  });
  // an item menu's Create Contract (the docked Inventory's): the contract window, its items asked for (askContractItems)
  $effect(() => {
    const show = () => open("createContract");
    window.addEventListener("companion:open-create-contract", show);
    return () => window.removeEventListener("companion:open-create-contract", show);
  });
  // an item menu's Use Blueprint (ShowInIndustryWindow): the industry window, which shows the blueprint the request names
  $effect(() => {
    const show = () => open("industry");
    window.addEventListener("companion:open-industry", show);
    return () => window.removeEventListener("companion:open-industry", show);
  });
  // an item menu's Insure (InsuranceSvc.Insure): the insurance window, which starts the Insure the request names
  $effect(() => {
    const show = () => open("insurance");
    window.addEventListener("companion:open-insurance", show);
    return () => window.removeEventListener("companion:open-insurance", show);
  });
  // the docked Inventory tree's PLEX Vault entry (TreeDataPlexVault): the Inventory window shows the vault
  $effect(() => {
    const show = () => { open("inventory"); inventoryVaultRequested = true; };
    window.addEventListener("companion:open-plex-vault", show);
    return () => window.removeEventListener("companion:open-plex-vault", show);
  });
  // the Pilot submenu's Place Bounty: openFunctions.OpenBountyOffice(charID), the owner's corporation and alliance kept
  type BountyTarget = { ownerID: number; corporationID: number | null; allianceID: number | null };
  let bountyOffice = $state.raw<{ target: BountyTarget | null } | null>(null);
  let autoMoonMiner = $state.raw<AutoMoonMiner | null>(null);
  let moonMaterialBay = $state.raw<MoonMaterialBay | null>(null);
  let moonMaterialRequest = 0;
  async function showMoonMaterialBay(structureID: number): Promise<void> {
    const pilot = session, request = ++moonMaterialRequest;
    if (!pilot || stage !== "game") return;
    try {
      const result = await pilot.flow.loadMoonMaterialBay(structureID);
      if (session !== pilot || stage !== "game" || request !== moonMaterialRequest) return;
      moonMaterialBay = result;
      open("moonMaterialBay");
    } catch (error) {
      if (session === pilot && stage === "game" && request === moonMaterialRequest && (error as { code?: string })?.code !== "SESSION_REQUEST_RETIRED") {
        notify({ kind: "danger", title: "Moon Material Bay", detail: (error as Error).message });
      }
    }
  }
  let metenoxTransfer = $state.raw<{ structureID: number; shipID: number } | null>(null);
  let metenoxControl = $state.raw<{ miner: AutoMoonMiner; previousShipID: number | null } | null>(null);
  async function transferToMetenox(structureID: number, shipID: number): Promise<void> {
    metenoxTransfer = { structureID, shipID };
    open("metenoxTransfer");
  }
  async function boardFlexStructure(structureID: number, typeID: number): Promise<void> {
    const pilot = session, scene = view;
    if (!pilot || !scene) return;
    const result = await pilot.flow.flexControl.board(structureID, typeID,
      () => session === pilot && scene === view && scene.canBoardStructure(structureID, typeID));
    if (!result || session !== pilot || result.site.typeID !== METENOX_TYPE_ID) return;
    metenoxControl = { miner: result.site, previousShipID: result.previousShipID };
    open("metenoxFuel");
  }
  async function exitFlex(structureID: number, order: FlexExit): Promise<void> {
    const pilot = session;
    if (!pilot) return;
    const left = await pilot.flow.flexControl.exit(structureID, order,
      shipID => session === pilot && view?.canBoardFromStructure(structureID, shipID) === true);
    if (!left || pilot !== session) return;
    if (metenoxControl?.miner.id === structureID) {
      metenoxControl = null;
      wins = closeWindow(wins, "metenoxFuel");
    }
  }
  async function leaveMetenox(): Promise<void> {
    if (!metenoxControl) return;
    await exitFlex(metenoxControl.miner.id, { kind: metenoxControl.previousShipID === null ? "eject" : "previous" });
  }
  function leaveFlexFromSpace(id: number, order: FlexExit): void {
    const pilot = session;
    void exitFlex(id, order).catch(reason => {
      if (session === pilot) notify({ kind: "danger", title: "Structure Control", detail: (reason as Error).message });
    });
  }
  let moonDetailsRequest = 0;
  async function showAutoMoonMiner(structureID: number): Promise<void> {
    const pilot = session, request = ++moonDetailsRequest;
    if (!pilot || stage !== "game") return;
    try {
      const result = await pilot.flow.openAutoMoonMiner(structureID);
      if (session !== pilot || stage !== "game" || request !== moonDetailsRequest || !result) return;
      autoMoonMiner = result;
      open("autoMoonMiner");
    } catch (error) {
      if (session === pilot && stage === "game" && request === moonDetailsRequest && (error as { code?: string })?.code !== "SESSION_REQUEST_RETIRED") {
        notify({ kind: "danger", title: "Moon Drill Details", detail: (error as Error).message });
      }
    }
  }
  // A Sov Hub's windows from its space menu: the reagent bay (OpenSovFuelDepositWindow) and the config window
  // (OpenSovHubWindow).
  let reagentBay = $state<{ hubID: number; solarSystemID: number; isStationMgr: boolean } | null>(null);
  let sovHubConfig = $state<{ hub: MySovHub; details: SovHubDetails; extras: SovHubExtras } | null>(null);
  async function openSovHubConfig(hubID: number): Promise<void> {
    const s = session;
    if (!s) return;
    const hub = (await s.flow.mySovHubs())?.find((h) => h.hubID === hubID);
    if (!hub) return;
    const details = await s.flow.sovHubDetails(hub.hubID, hub.solarSystemID);
    const extras = await s.flow.sovHubExtras(hub.hubID, hub.solarSystemID, (details.upgrades ?? []).map((u) => u.typeID));
    sovHubConfig = { hub, details, extras };
  }
  const stationManager = (s: Session) => (BigInt(s.store.station.get().online?.corpRole ?? "0") & 2048n) !== 0n;
  let stage = $state<"login" | "select" | "create" | "entering" | "game" | "leaving">("login");
  let creationState = $state<CharacterCreationState | null>(null);
  let createdCharacterID = $state<number | null>(null);
  let rosterBusy = $state(false);
  let error = $state("");
  let username = $state("");
  let password = $state("");
  let wins = $state<WinState[]>([]);
  const followsDesktop = $state({ chat: false, drones: false, watchlist: false });
  function isDesktopPanel(id: TabID): id is keyof typeof followsDesktop {
    return id === "chat" || id === "drones" || id === "watchlist";
  }
  function keepPanelPositions(group: readonly TabID[]) {
    for (const id of group) if (isDesktopPanel(id)) followsDesktop[id] = false;
  }
  const closeGuards = new Map<TabID, () => Promise<boolean>>();

  function registerPlayWindowClose(id: TabID, guard: () => Promise<boolean>): () => void {
    closeGuards.set(id, guard);
    return () => {
      if (closeGuards.get(id) === guard) closeGuards.delete(id);
    };
  }

  function closePlayWindow(id: TabID, playSound = false): void {
    const close = () => {
      if (playSound) void playUiEvent("ui_object_close_play");
      // industryWnd.CloseByUser (367 to 370): ind_windowClosed; Close (107 to 110): industrySvc.DisconnectJob of the shown
      // job (flow.industryWindowClosed), which the play page did not send.
      if (id === "industry" && wins.some((w) => w.id === "industry")) {
        void playUiEvent("ind_windowClosed");
        void session?.flow.industryWindowClosed();
      }
      if (id === "repairShop") closeRepairShop();
      if (id === "fleetFormations") session?.flow.detachFleetFormations(false);
      wins = closeWindow(wins, id);
      if (id === "pvpFilamentEvents") provingGroundsFilament = null;
    };
    const guard = closeGuards.get(id);
    if (!guard) { close(); return; }
    const owner = session;
    void guard().then(allowed => {
      if (allowed && session === owner && closeGuards.get(id) === guard) close();
    }).catch(cause => notify({
      kind: "danger", title: `Close ${tabLabel(id)}`,
      detail: cause instanceof Error ? cause.message : String(cause),
    }));
  }
  let reprocessingInput = $state<readonly number[] | null>(null);
  const focusedId = $derived(frontWindow(wins));
  // uicore.registry's one active window (Window.active, its header's caption HIGHLIGHT): the window pressed last of
  // every kind - a desktop window, a bay or container window (by its data-win), or a PlayWindow (none of these then);
  // a window opened or raised becomes it, and a press outside every window leaves none
  let activeWinKey = $state<string | null>(null);
  let lastFocusedId: string | null = null;
  $effect(() => { const id = focusedId; if (id !== lastFocusedId) { lastFocusedId = id; if (id !== null) { activeWinKey = id; for (const w of document.querySelectorAll(".pw.pw-active")) w.classList.remove("pw-active"); } } });
  $effect(() => {
    const press = (e: PointerEvent) => {
      const w = (e.target as Element | null)?.closest?.("section.win[data-win], .pw");
      activeWinKey = w && w.matches("section.win") ? w.getAttribute("data-win") : null;
    };
    const pw = () => { activeWinKey = null; };
    document.addEventListener("pointerdown", press, { capture: true });
    window.addEventListener("companion:play-window-activated", pw);
    return () => { document.removeEventListener("pointerdown", press, { capture: true }); window.removeEventListener("companion:play-window-activated", pw); };
  });

  // The pilot's slices, once there is a session.
  const characters = $derived(session?.store.character);
  let avatarPilotID = $state<number | null>(null);
  const avatarPilot = $derived($characters?.characters.find(row => row.characterID === avatarPilotID));
  $effect(() => {
    const account = session;
    if (stage !== "select" || !account) return;
    let current = true;
    creationState = null;
    void loadCharacterCreationState(account.flow.requestOptions()).then((state) => {
      if (current) creationState = state;
    }).catch(() => {});
    return () => { current = false; };
  });
  const flight = $derived(session?.store.flight);
  const flightGrid = $derived(session?.store.space);
  const station = $derived(session?.store.station);
  const elevatedPlayer = $derived(hasElevatedPlayerRole($station?.online?.role));
  $effect(() => setElevatedPlayer(elevatedPlayer));
  onDestroy(() => setElevatedPlayer(false));
  const repairShop = $derived(session?.flow.assetRepairShop);
  const visibleRepairShop = $derived.by(() => {
    const shop = $repairShop;
    const online = $station?.online;
    const status = $flight?.status;
    const location = status ? (status.docked ? status.structureID ?? status.stationID : null) : online?.structureID ?? online?.stationID;
    return stage === "game" && shop && shop.pilotID === online?.characterID && shop.stationID === location ? shop : null;
  });
  const repairShopRequest = $derived(visibleRepairShop?.n);
  function closeRepairShop(): void {
    const shop = session?.flow.assetRepairShop.get();
    if (shop) session?.flow.closeAssetRepair(shop.n);
  }
  $effect(() => {
    const request = repairShopRequest;
    untrack(() => {
      if (request !== undefined) {
        open("repairShop");
      } else if (wins.some(win => win.id === "repairShop")) {
        if ($repairShop?.pilotID === $station?.online?.characterID) closeRepairShop();
        wins = closeWindow(wins, "repairShop");
      }
    });
  });
  const characterSheetPreference = $derived($station?.online && session
    ? `companion.user.${session.store.session.get().accountID ?? "local"}.characterSheetExpanded` : null);
  let characterSheetExpanded = $state(true);
  $effect(() => {
    const key = characterSheetPreference;
    try { characterSheetExpanded = !key || localStorage.getItem(key) !== "false"; }
    catch { characterSheetExpanded = true; }
  });
  function setCharacterSheetExpanded(expanded: boolean): void {
    characterSheetExpanded = expanded;
    try { if (characterSheetPreference) localStorage.setItem(characterSheetPreference, String(expanded)); }
    catch { /* this visit only */ }
  }
  const fleetRosterPreference = $derived(session ? `companion.user.${session.store.session.get().accountID ?? "local"}.flatFleetView` : null);
  let fleetRosterFlat = $state(false);
  $effect(() => {
    try { fleetRosterFlat = fleetRosterPreference !== null && localStorage.getItem(fleetRosterPreference) === "true"; }
    catch { fleetRosterFlat = false; }
  });
  function setFleetRosterFlat(flat: boolean): void {
    fleetRosterFlat = flat;
    try { if (fleetRosterPreference) localStorage.setItem(fleetRosterPreference, String(flat)); }
    catch { /* this visit only */ }
  }
  const planets = $derived(session?.store.planets);
  const targeting = $derived(session?.store.targeting);
  const fitting = $derived(session?.store.fitting);
  const appliedSkinr = $derived(session?.flow.shipSkinrApplied);
  const shipDirtReset = $derived(session?.flow.shipDirtReset);
  const shipEmblemsChanged = $derived(session?.flow.shipEmblemsChanged);
  const inventory = $derived(session?.store.inventory);
  const fleet = $derived(session?.store.fleet);
  const formationsDetached = $derived(wins.some(w => w.id === "fleetFormations"));
  setContext("fleetFormationWindow", {
    detached: () => formationsDetached,
    detach: () => {
      session?.flow.detachFleetFormations(true);
      open("fleetFormations");
    },
  });
  $effect(() => {
    if (stage !== "game" || !session) return;
    if ($fleet?.availability === "not-in-fleet" && formationsDetached) {
      // Leaving closes the standalone panel without undoing the pilot's preference.
      wins = closeWindow(wins, "fleetFormations");
    } else if ($fleet?.availability === "ready" && !formationsDetached && wins.some(w => w.id === "fleet")
        && session.flow.fleetFormationsDetached()) untrack(() => open("fleetFormations"));
  });
  const memberDetails = $derived(session?.flow.memberDetailsShown);
  // gameui's safe logoff timer (OnSafeLogoffTimerStarted ... OnSafeLogoffActivated), and the choice its radios make
  const safeLogoff = $derived(session?.flow.safeLogoff);
  const SAFE_LOGOFF_WORDS = ["UI/Inflight/SafeLogoffTimerCaption", "UI/Inflight/SafeExitTimerCaption", "UI/Inflight/SafeLogoffTimerHint", "UI/Inflight/SafeExitTimerHint",
    "UI/Inflight/SafeLogoffLogOutCb", "UI/Inflight/SafeLogoffQuitGameCb", "UI/Commands/Abort", "UI/Inflight/SafeLogoffDisconnect"];
  // OnSafeLogoffActivated returns to the roster or exits the account. A
  // completion from an earlier pilot must never close a later session.
  $effect(() => {
    const state = $safeLogoff, pilot = session;
    if (!state?.completed || !pilot || stage !== "game") return;
    if (state.quitting) {
      const online = pilot.store.station.get().online;
      const t = pilot.store.words.get().templates["UI/Inflight/SafeLogoffDisconnect"];
      const text = typeof t === "string" && t && online
        ? plainText(formatTemplate(t, { charid: online.characterID }, { nameOf: () => online.characterName }))
        : "You have safely logged off.";
      pilot.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text);
    }
    const timer = setTimeout(() => {
      const active = pilot.flow.safeLogoff.get();
      if (session !== pilot || stage !== "game" || !active?.completed || active.deadlineMs !== state.deadlineMs) return;
      if (active.quitting) void signOut();
      else backToCharacterSelection(pilot);
    }, 1000);
    return () => clearTimeout(timer);
  });
  /**
   * ShipModuleButton.GetMenu (shipmodulebutton.py 453 to 523) in space: GetAmmoMenu's entries for a charge-taking module
   * (flow.rackAmmoMenu: Reload used / Reload / the cargo's other types, Reload all, Unload to Cargo), then the button's
   * own (flow.rackModuleMenu: auto reload, auto repeat, a line and Put Offline / Online, overload and the rack's,
   * repair, Show Info) - the docked rack's menu (ModuleRack.svelte) in the shared context menu.
   */
  const moduleContextMenu = new ContextMenu();
  // fittingWnd.SetFixedWidth as a side panel opens or closes; the left panel's moves the window's left edge, the wheel staying
  $effect(() => {
    const size = (event: Event) => {
      const { w, dx } = (event as CustomEvent<{ w: number; dx: number }>).detail;
      wins = wins.map((win) => (win.id === "fitting" ? { ...win, w, x: fitLeft(win.x + dx, w) } : win));
    };
    window.addEventListener("companion:fitting-size", size);
    return () => window.removeEventListener("companion:fitting-size", size);
  });
  /** The windows that draw a More menu with entries of their own (headerActions, and the chat in its tab strip). */
  const OWN_WINDOW_MENUS: ReadonlySet<TabID> = new Set<TabID>(["log", "fleet", "drones", "inventory", "scanner", "miningScan", "chat", "market", "marketOrders"]);
  async function openModuleMenu(s: Session, moduleID: number, typeID: number, x: number, y: number, damageIcon: (id: number) => string | null): Promise<void> {
    const bankCount = weaponTray(s.store.space.get().snapshot?.ship?.weaponBanks ?? {}).size(moduleID);
    const [ammo, own] = await Promise.all([
      s.flow.rackAmmoMenu(moduleID, { bankCount }).catch(() => null),
      s.flow.rackModuleMenu(moduleID).catch(() => null),
    ]);
    // menuDataFactory.CreateMenuDataWithEntries: the entries sorted (stable) by their caption's menuUtil group's place
    // in menuHierarchy, a line where it changes (read through gridcheck on a module's menu: Show Info | Set Auto-Repeat
    // Off | Put Offline). GMWMEXTRAS 0, ACTIONSGROUP 1 (Reload / Reload Used / the ammo types / Reload All), SHOWINFOGROUP 2,
    // CHANGESGROUP 11 (Cancel Repair, Cancel All Repairs), no group 14 (auto reload / repeat, Put Online, Unload to
    // Cargo, the repairs, overload), DESTRUCTIVEGROUP 17 (Put Offline, Clear Group). The new HUD's
    // ModuleController.GetMenu has no overload entries.
    const ranked: { entry: ContextEntry; rank: number }[] = [];
    const newHud = hudSettingNow("shipHudNew_preview");
    if (!newHud) {
      const entry = legacyModuleExtras(typeID, {
        role: () => session === s && !hudSettingNow("shipHudNew_preview") ? s.store.station.get().online?.role : null,
        inspect: () => s.flow.inspectRackModule(moduleID),
        graphic: moduleGraphic,
        copy: async text => navigator.clipboard.writeText(text),
        error: () => notify({ kind: "danger", title: "GM / WM Extras", detail: "Could not copy to the clipboard." }),
        commandError: cause => notify({ kind: "danger", title: "GM / WM Extras", detail: cause instanceof Error ? cause.message : String(cause) }),
      });
      if (entry) ranked.push({ rank: 0, entry });
    }
    for (const a of ammo ?? []) {
      const damageIcons = a.kind === "load" ? a.damageAttributes?.map(id => id == null ? null : damageIcon(id)) : undefined;
      ranked.push({ rank: a.kind === "unload" ? 14 : 1, entry: { label: a.text, ...(damageIcons ? { damageIcons } : {}), run: () => {
        if (a.kind === "load") void s.flow.loadAmmo([moduleID], a.itemIDs, "cargo").catch(() => {});
        else if (a.kind === "reloadAll") void s.flow.reloadAll().catch(() => {});
        else void s.flow.unloadRackCharge(moduleID).catch(() => {});
      } } });
    }
    for (const o of own ?? []) {
      if (o.kind === "rule") continue;
      if (newHud && (o.kind === "overload" || o.kind === "overloadRack" || o.kind === "stopOverloadRack")) continue;
      const rank = o.kind === "showInfo" ? 2 : o.kind === "cancelRepair" || o.kind === "cancelAllRepairs" ? 11
        : (o.kind === "online" && o.on) || o.kind === "clearGroup" ? 17 : 14;
      ranked.push({ rank, entry: { label: o.text, info: o.kind === "showInfo", run: () => {
        if (o.kind === "autoRepeat") s.flow.setAutoRepeat(moduleID, !o.on);
        else if (o.kind === "autoReload") void s.flow.setAutoReload(moduleID, !o.on).catch(() => {});
        else if (o.kind === "showInfo") showInfo({ kind: "module", itemID: moduleID, typeID });
        else if (o.kind === "overload") void s.flow.setModuleOverload(moduleID, !o.on).catch(() => {});
        else if (o.kind === "online") void s.flow.setRackModuleOnline(moduleID, !o.on,
          newHud ? undefined : () => { void playUiEvent("ui_module_offline_play"); }).catch(() => {});
        else if (o.kind === "overloadRack" || o.kind === "stopOverloadRack") void s.flow.setRackOverload(moduleID, o.kind === "overloadRack").catch(() => {});
        else if (o.kind === "clearGroup") void s.flow.clearRackGroup(moduleID).catch(() => {});
        else if (o.kind === "repair") void s.flow.repairRackModule(moduleID).catch(() => {});
        else if (o.kind === "cancelRepair") void s.flow.cancelRackRepair(moduleID).catch(() => {});
        else if (o.kind === "repairAll") void s.flow.repairRackModules(o.moduleIDs).catch(() => {});
        else if (o.kind === "cancelAllRepairs") void s.flow.cancelRackRepairs(o.moduleIDs).catch(() => {});
      } } });
    }
    const sorted = ranked.map((x, i) => ({ ...x, i })).sort((a, b) => a.rank - b.rank || a.i - b.i);
    const entries: (ContextEntry | null)[] = [];
    sorted.forEach((x, k) => { if (k > 0 && sorted[k - 1]!.rank !== x.rank) entries.push(null); entries.push(x.entry); });
    if (entries.length) moduleContextMenu.open(x, y, entries);
  }
  /** gameui.DoCharacterLogoff: the pilot released and the page back on character selection. */
  function backToCharacterSelection(pilot: Session): void {
    if (stage === "game") void leaveSession(pilot, false);
  }
  /** eveCommands.CmdLogOff docked: AskLogoffToCharacterSelection (yes / no, a yes kept by its suppress box), then LogOffCharacter. */
  async function logOffDocked(): Promise<void> {
    const pilot = session;
    if (!pilot) return;
    if (await pilot.flow.askClientDialog("AskLogoffToCharacterSelection", "Log off to character selection?", true)) backToCharacterSelection(pilot);
  }
  function safeLogoffError(pilot: Session, cause: unknown): void {
    if (session !== pilot || stage !== "game" || (cause as { code?: string } | null)?.code === "SESSION_REQUEST_RETIRED") return;
    notify({ kind: "danger", title: "Log Off Safely", detail: cause instanceof Error ? cause.message : String(cause) });
  }
  function startSafeLogoff(pilot = session): void {
    if (!pilot || session !== pilot || stage !== "game") return;
    pilot.flow.requestWords(SAFE_LOGOFF_WORDS);
    void pilot.flow.startSafeLogoff().catch(cause => safeLogoffError(pilot, cause));
  }
  function abortSafeLogoff(): void {
    const pilot = session;
    if (pilot) void pilot.flow.abortSafeLogoff().catch(cause => safeLogoffError(pilot, cause));
  }

  // A refusal the server gave an order (a lock, a module, a move, a fit, an item's move), as the client puts it up:
  // the flow says some in the client's own dialogs (actionErrorSaid); the rest are said here, once each, in space on
  // the view's notice line and docked under the lobby's Undock button.
  const seenRefusals = new Map<string, string | null>();
  $effect(() => {
    const slices: [string, { actionError: string | null; actionErrorSaid?: boolean } | undefined][] = [
      ["targeting", $targeting], ["flight", $flight], ["fitting", $fitting], ["inventory", $inventory],
    ];
    for (const [key, slice] of slices) {
      const message = slice?.actionError ?? null;
      if (message === (seenRefusals.get(key) ?? null)) continue;
      seenRefusals.set(key, message);
      if (!message || slice?.actionErrorSaid === true) continue;
      if (view) view.toast(message); else error = message;
    }
  });
  const docked = $derived(stage === "game" && session ? deriveDocked($flight?.status ?? null, $station?.online ?? null) : true);
  // dockedUI/lobbyWnd.py registers the lobby per character, 16 px from the right and top on first open.
  const stationServicesID = "stationServices";
  let viewportWidth = $state(0), viewportHeight = $state(0);
  let stationServicesPlace = $state.raw<WindowRect | null>(null);
  const stationServicesMinimum = $derived({
    w: Math.min(270, Math.max(1, viewportWidth)),
    h: Math.min(495, Math.max(1, viewportHeight)),
  });
  const stationServicesBounds = $derived.by(() => {
    const w = Math.min(280, viewportWidth);
    const h = Math.min(viewportHeight - 16, Math.max(stationServicesMinimum.h, viewportHeight - 160));
    const saved = stationServicesPlace;
    return saved ? {
      x: Math.max(0, Math.min(saved.x, viewportWidth - 48)),
      y: Math.max(0, Math.min(saved.y, viewportHeight - 30)),
      w: Math.max(stationServicesMinimum.w, Math.min(saved.w, viewportWidth)),
      h: Math.max(stationServicesMinimum.h, Math.min(saved.h, viewportHeight)),
    } : { x: Math.max(0, viewportWidth - w - 16), y: 16, w, h: Math.max(1, h) };
  });
  const stationServicesWindow = $derived({ id: stationServicesID, ...stationServicesBounds, z: 5, minimized: false });
  $effect(() => {
    const pilot = $station?.online?.characterID;
    stationServicesPlace = pilot ? untrack(() => keptPlace(stationServicesID)) : null;
  });
  const dockedStructureID = $derived(docked ? ($flight?.status ? $flight.status.structureID : $station?.online?.structureID) ?? null : null);
  const inventoryLocation = $derived(docked ? dockedStructureID ?? $flight?.status?.stationID ?? $station?.online?.stationID ?? null : null);
  const bayScope = $derived(stage === "game" ? `${$station?.online?.characterID}:${inventoryLocation ?? "space"}` : null);
  const bayHull = $derived($flight?.status?.shipID ?? null);
  $effect(() => {
    void bayHull;
    untrack(() => {
      // ActiveShipCargo follows the new hull. Close individual holds bound to the previous one.
      for (const b of bayWindows) {
        if (b.key === "structure" || b.key === "structureFighters" || SHIP_HOLDS.some(h => h.bayKey === b.key)) closeBay(b.key);
      }
    });
  });
  $effect(() => {
    // Secondary inventories belong to a particular location and pilot.
    void bayScope;
    untrack(() => {
      if (bayWindows.some(b => b.win.id === activeWinKey)) activeWinKey = null;
      bayWindows = [];
      filterWindow = null;
    });
  });
  let dockedHangarStructure = $state<{ id: number; name: string | null; typeID: number | null; ownerID: number | null } | null>(null);
  $effect(() => {
    const id = dockedStructureID;
    const flow = session?.flow;
    dockedHangarStructure = null;
    if (id === null || !flow) return;
    let stale = false;
    // Refresh the docked structure's type and owner on every docking entry.
    void flow.structureInfo(id, true).catch(() => null).then(info => {
      if (stale) return;
      if (info?.solarSystemID != null) flow.requestSystemSecurity([info.solarSystemID]);
      dockedHangarStructure = { id, name: info?.itemName ?? null, typeID: info?.typeID ?? null, ownerID: info?.ownerID ?? null };
    });
    return () => { stale = true; };
  });
  const controllingStructure = $derived(dockedStructureID !== null && $flight?.status?.shipID === dockedStructureID);
  // gameui._HandleSessionChangeInStructure chooses space for the controller and preserves the pilot's docked view.
  const inControlSeat = $derived(hasControlSeat($flight?.status));
  const spaceViewActive = $derived(!docked || controllingStructure);
  const dockedViewPreference = $derived($station?.online ? `companion.user.${session?.store.session.get().accountID ?? "local"}.defaultStructureView` : null);
  let dockedView = $state<"hangar" | "exterior">("hangar");
  const viewingStructureExterior = $derived(dockedStructureID !== null && !controllingStructure && dockedView === "exterior");
  const dockedViewWords = $derived(session?.store.words);
  const dockedViewWord = (label: string, fallback: string) => plainText($dockedViewWords?.templates[label] ?? "") || fallback;
  /**
   * LobbyWnd.BuildTopSection / LoadOwnerInfo: the station owner's logo centred at the top - 128 where the client has an
   * icon for the owner (CheckCorpID: CORP_ICONS) and no name under it; else 64 (GetLogoIcon: a player corporation's
   * CorpIcon) with the owner's name centred at 18 under it. The undock button's label is UI/Neocom/UndockBtn.
   */
  const lobbyOwnerID = $derived($station?.station?.ownerID ?? null);
  const lobbyNames = $derived(session?.store.names);
  const lobbyOwnerLogos = $derived(session?.flow.ownerLogos);
  const lobbyCorpLogos = $derived(session?.flow.corpLogos);
  const lobbyCorpLogoLibrary = $derived(session?.flow.corpLogoLibrary);
  const lobbyOwnerIcon = $derived(lobbyOwnerID === null ? null : $lobbyOwnerLogos?.corporations[String(lobbyOwnerID)] ?? null);
  const lobbyOwnerCorpLogo = $derived(lobbyOwnerID === null ? null : $lobbyCorpLogos?.[String(lobbyOwnerID)] ?? null);
  const lobbyOwnerName = $derived(lobbyOwnerID === null ? "" : resolvedName($lobbyNames?.resolved ?? {}, "owner", lobbyOwnerID, ""));
  $effect(() => {
    const s = session, id = lobbyOwnerID;
    if (!s || id === null) return;
    s.flow.loadOwnerLogos();
    s.flow.requestNames([{ kind: "owner", id }]);
    s.flow.requestWords(["UI/Neocom/UndockBtn"]);
    if ($lobbyOwnerLogos && !$lobbyOwnerLogos.corporations[String(id)]) s.flow.requestCorpLogos([id]);
  });
  /**
   * StationServiceBtn: at an NPC station, a service whose station service IDs meet a standings restriction
   * (get_station_standings_restriction for each, the first found) is Restricted - UpdateState's
   * _SetDisabled('UI/Station/Lobby/Restricted'), disabled where disableButtonIfNotAvailable - and its tooltip adds the
   * status and UI/Standings/Restricted with the error's values, both in WARNING_ORANGE.
   */
  const LOBBY_RESTRICTED_SERVICES: Readonly<Record<string, readonly number[]>> = { cloneBay: [24], repairshop: [13], Reprocess: [5], fitting: [17], industry: [14] };
  let lobbyRestrictions = $state.raw<Readonly<Record<string, StationServiceRestriction>>>({});
  const lobbyStandings = $derived(session?.store.standings);
  $effect(() => {
    const s = session, stationID = dockedStructureID === null ? $station?.station?.stationID ?? null : null;
    void $lobbyStandings;
    if (!s || stationID === null) { lobbyRestrictions = {}; return; }
    let stale = false;
    s.flow.requestWords(["UI/Station/Lobby/Restricted", "UI/Standings/Restricted", "UI/Station/CreateNewbieShipTooltip", "UI/Station/AlreadyInNewbieShip"]);
    void Promise.all(Object.entries(LOBBY_RESTRICTED_SERVICES).map(async ([icon, ids]) => {
      for (const id of ids) {
        const found = await s.flow.stationServiceRestriction(stationID, id).catch(() => null);
        if (found) return [icon, found] as const;
      }
      return null;
    })).then((found) => {
      if (stale) return;
      const rows = found.filter((row) => row !== null);
      lobbyRestrictions = Object.fromEntries(rows);
      if (rows.length) s.flow.requestNames(rows.flatMap(([, r]) => [{ kind: "owner" as const, id: r.fromID }, { kind: "owner" as const, id: r.toID }]));
    });
    return () => { stale = true; };
  });
  /**
   * LobbyWnd.OnSvcBtnClick: CheckCanAccessService before station.LoadSvc - stationController.PerformAndGetErrorForStandingCheck
   * for each of the service's station service IDs (the clone services and the militia office never checked; a result
   * kept five minutes), its UserError said (StandingsRestrictionGeneric: from_id, to_id, current_standing,
   * required_standing) and the service not opened.
   */
  function selectLobbyService(svc: { readonly icon: string; readonly restricted?: StationServiceRestriction | null; readonly select: () => void }): void {
    const r = svc.icon === "cloneBay" ? null : svc.restricted ?? null;
    if (r && session) {
      session.flow.sayDialog("StandingsRestrictionGeneric",
        { type: "dict", entries: [["from_id", r.fromID], ["to_id", r.toID], ["current_standing", r.current], ["required_standing", r.required]] },
        restrictedLine(r));
      return;
    }
    svc.select();
  }
  const restrictedLine = (r: StationServiceRestriction) =>
    plainText(formatTemplate($dockedViewWords?.templates["UI/Standings/Restricted"] ?? "",
      { from_id: r.fromID, to_id: r.toID, current_standing: r.current, required_standing: r.required },
      { nameOf: (kind, id) => resolvedName($lobbyNames?.resolved ?? {}, kind, id, "") }))
    || `Your standing (${r.current}) is below the ${r.required} required.`;
  // ModeButtonController._get_label: ViewOutside while the hangar is the primary view, else ViewHangar
  const dockViewCaption = $derived(viewingStructureExterior
    ? dockedViewWord("UI/Station/ViewHangar", "View Hangar")
    : dockedViewWord("UI/Station/ViewOutside", "View Outside"));
  const dockViewHint = $derived(viewingStructureExterior
    ? dockedViewWord("UI/Station/ViewHangarHint", "Switch to the ship hangar")
    : dockedViewWord("UI/Station/ViewOutsideHint", "View space around this structure"));
  $effect(() => {
    const key = dockedViewPreference;
    try { dockedView = key && localStorage.getItem(key) === "exterior" ? "exterior" : "hangar"; }
    catch { dockedView = "hangar"; }
  });
  $effect(() => {
    if (dockedStructureID === null) return;
    session?.flow.requestWords(["UI/Station/ViewHangar", "UI/Station/ViewOutside", "UI/Station/ViewHangarHint", "UI/Station/ViewOutsideHint",
      "UI/Commands/TakeStructureControl", "UI/Inflight/HUDOptions/ReleaseControl", "UI/Station/TakeControlHint",
      "UI/Inflight/HUDOptions/BoardPreviousShipFromFlex", "UI/Inflight/HUDOptions/CantBoardShipFromStructure", "UI/Inflight/BoardStructure",
      "Tooltips/Hud/CargoHold", "Tooltips/Hud/CargoHoldStructure_description", "UI/Ship/FighterBay",
      "UI/Station/MayNotTakeControlHint", "UI/Station/UndockingInProgressHint", "UI/Station/Lobby/Disabled",
      "UI/Station/LPStore", "UI/Medical/Medical", "UI/Station/Repairshop", "UI/Station/CharacterRecustomization"]);
  });
  function changeDockedView(mode: "hangar" | "exterior"): void {
    if (dockedStructureID === null || controllingStructure || undockPending || structureControlPending || corvettePending ||
        planetInMode !== null || dockedView === mode) return;
    dockedView = mode;
    if (dockedViewPreference) {
      try { localStorage.setItem(dockedViewPreference, mode); }
      catch { /* The active view still changes when storage is unavailable. */ }
    }
  }
  const controllingMetenox = $derived($flight?.status?.shipTypeID === METENOX_TYPE_ID
    && $flight.status.shipID !== null && $flight.status.shipID === $flight.status.structureID);
  $effect(() => {
    const status = $flight?.status;
    if (metenoxTransfer && status && (!status.inSpace || status.shipID !== metenoxTransfer.shipID || shipInWarp(status, $flightGrid?.snapshot))) {
      metenoxTransfer = null;
      wins = closeWindow(untrack(() => wins), "metenoxTransfer");
    }
    if (moonMaterialBay && status && (!status.inSpace || status.shipID !== moonMaterialBay.shipID || shipInWarp(status, $flightGrid?.snapshot))) {
      moonMaterialBay = null;
      wins = closeWindow(untrack(() => wins), "moonMaterialBay");
    }
    if (metenoxControl && status && status.shipID !== metenoxControl.miner.id) {
      metenoxControl = null;
      wins = closeWindow(untrack(() => wins), "metenoxFuel");
    }
  });
  async function reopenMetenoxFuel(): Promise<void> {
    const pilot = session, id = $flight?.status?.shipID;
    if (!pilot || !id || !controllingMetenox) return;
    try {
      const miner = metenoxControl?.miner ?? await pilot.flow.readMetenoxIdentity(id);
      if (!miner || session !== pilot || $flight?.status?.shipID !== id) return;
      metenoxControl ??= { miner, previousShipID: null };
      open("metenoxFuel");
    } catch (cause) { notify({ kind: "danger", title: "Metenox Fuel Bay", detail: (cause as Error).message }); }
  }
  const structureControlCorporationID = $derived($station?.online?.corporationID ?? null);
  const structureControlCorpRole = $derived($station?.online?.corpRole ?? null);
  let moonRefinery = $state.raw<MoonRefinery | null>(null);
  let schedulableRefineryID = $state<number | null>(null);
  const readyHull = $derived(live?.readyHull);
  // Wait for SetState to replay the current effect before offering Fire.
  const activeDrill = $derived(moonRefinery && $readyHull === moonRefinery.id
    ? onlineMoonDrill(moonRefinery, $flight?.status, $fitting) : null);
  // The bar wraps at narrow widths and can grow when the server gives a reason for refusing a change.
  let gunnerBottom = 0;
  function measureGunnerControls(node: HTMLElement) {
    const measure = () => { gunnerBottom = Math.ceil(node.getBoundingClientRect().bottom) + 8; };
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    measure();
    return { destroy() { resize.disconnect(); gunnerBottom = 0; } };
  }

  let structureControlPending = $state(false);
  let structureControlError = $state("");
  let structureControlAllowed = $state<boolean | null>(null);
  /**
   * ControlButtonController / ModeButtonController.load_tooltip_panel: the button's hint (TakeControlHint; ViewOutsideHint
   * or ViewHangarHint), then where it is off the reason in DANGER_RED (#FF454B): MayNotTakeControlHint where the pilot
   * may not take control, else UndockingInProgressHint while undocking.
   */
  const DANGER_RED = "rgb(255, 69, 75)";
  function controlTip(el: HTMLElement): void {
    const reason = structureControlAllowed === false
      ? dockedViewWord("UI/Station/MayNotTakeControlHint", "You may not take control of this structure")
      : undockPending ? dockedViewWord("UI/Station/UndockingInProgressHint", "Undocking in progress") : "";
    const hint = dockedViewWord("UI/Station/TakeControlHint", "Take control of this structure");
    tooltipDue(el, () => { if (el.isConnected) showLabelShortcutTooltip(el, hint, "", reason ? [{ text: reason, color: DANGER_RED }] : []); });
  }
  function modeTip(el: HTMLElement): void {
    const reason = undockPending ? dockedViewWord("UI/Station/UndockingInProgressHint", "Undocking in progress") : "";
    tooltipDue(el, () => { if (el.isConnected) showLabelShortcutTooltip(el, dockViewHint, "", reason ? [{ text: reason, color: DANGER_RED }] : []); });
  }
  $effect(() => {
    const pilot = session;
    const structureID = dockedStructureID;
    // Defense permissions may change with the corporation or pilot's roles.
    void structureControlCorporationID;
    void structureControlCorpRole;
    // A profile edit publishes new service access without moving the pilot.
    // Recheck defense permission even if the service IDs have the same values.
    void structureServiceIDs;
    moonRefinery = null;
    structureControlAllowed = null;
    structureControlError = "";
    if (!pilot || structureID === null) return;
    let current = true;
    void pilot.flow.loadMoonRefinery(structureID).then(async refinery => {
      if (!current) return;
      moonRefinery = refinery;
      const allowed = refinery?.canControl ?? await pilot.flow.canTakeStructureControl(structureID);
      if (current) structureControlAllowed = allowed;
    }).catch(reason => {
      if (current) structureControlError = (reason as Error).message;
    });
    return () => { current = false; };
  });
  $effect(() => {
    if (!controllingStructure && wins.some(win => win.id === "moonMining")) wins = closeWindow(wins, "moonMining");
  });
  $effect(() => {
    const pilot = session;
    const refineryID = moonRefinery?.id;
    void $station?.structureServiceIDs;
    schedulableRefineryID = null;
    if (!pilot || !controllingStructure || refineryID === undefined || activeDrill === null) return;
    let current = true;
    void pilot.flow.hasMoonSchedulingAccess(refineryID).then(allowed => {
      if (current && allowed) schedulableRefineryID = refineryID;
    }).catch(() => {});
    return () => { current = false; };
  });

  async function openRefinerySchedule(structureID: number): Promise<void> {
    const pilot = session;
    if (!pilot || activeDrill === null || moonRefinery?.id !== structureID) return;
    try {
      const allowed = await pilot.flow.hasMoonSchedulingAccess(structureID);
      if (pilot !== session || activeDrill === null || moonRefinery?.id !== structureID) return;
      schedulableRefineryID = allowed ? structureID : null;
      if (allowed) open("moonMining");
      else notify({ kind: "danger", title: "Moon Mining", detail: "The moon mining service is unavailable." });
    } catch (cause) {
      if (pilot === session) notify({ kind: "danger", title: "Moon Mining", detail: (cause as Error).message });
    }
  }

  async function changeStructureControl(take: boolean): Promise<void> {
    const pilot = session;
    const structureID = dockedStructureID;
    if (!pilot || structureID === null || structureControlPending || (take && structureControlAllowed !== true)) return;
    hideLabelShortcutTooltip();
    structureControlPending = true;
    structureControlError = "";
    try {
      await pilot.flow.changeStructureControl(structureID, take);
    } catch (reason) {
      if (session === pilot && dockedStructureID === structureID) structureControlError = (reason as Error).message;
    } finally {
      structureControlPending = false;
    }
  }
  const academyStationID = $derived(sessionPlace($flight?.status ?? null, $station?.online ?? null).stationID);
  const academySystemID = $derived(sessionPlace($flight?.status ?? null, $station?.online ?? null).solarSystemID);
  const academyChanged = $derived(session?.flow.academyChanged);
  const academyWords = $derived(session?.store.words);
  $effect(() => {
    const cues = session?.flow.notificationCue;
    let subscribed = false;
    let analysis: AbortController | undefined;
    const unsubscribe = cues?.subscribe(cue => {
      if (subscribed && cue) {
        if (cue === "msg_newscan_probe_analyze_play") {
          analysis?.abort();
          analysis = new AbortController();
          void playUiEvent(cue, analysis.signal);
        } else {
          if (cue === "msg_newscan_probe_analyze_stop") {
            analysis?.abort();
            analysis = undefined;
          }
          void playUiEvent(cue);
        }
      }
      subscribed = true;
    });
    return () => {
      unsubscribe?.();
      if (analysis) {
        analysis.abort();
        void playUiEvent("msg_newscan_probe_analyze_stop");
      }
    };
  });
  const academyLabel = $derived(plainText($academyWords?.templates[ACADEMY_BUTTON] ?? "Academy Ship Service"));
  const corvetteLabel = $derived(plainText($academyWords?.templates["UI/Station/CreateNewbieShipButton"] ?? "Board my Corvette"));
  const aboardCorvette = $derived($flight?.status?.shipGroupID === GROUP_CORVETTE);
  // CorvetteButton.LoadTooltipPanel: CreateNewbieShipTooltip, and AlreadyInNewbieShip in red under it while aboard a corvette
  function corvetteTip(el: HTMLElement): void {
    const description = plainText($academyWords?.templates["UI/Station/CreateNewbieShipTooltip"] ?? "") || "Board a corvette at this station.";
    const lines = aboardCorvette ? [{ text: plainText($academyWords?.templates["UI/Station/AlreadyInNewbieShip"] ?? "") || "You are already aboard a corvette.", color: "rgb(255, 0, 0)" }] : [];
    tooltipDue(el, () => { if (el.isConnected) showLabelShortcutTooltip(el, description, "", lines); });
  }
  let academyAccess = $state<"hidden" | "locked" | "available">("hidden");
  $effect(() => {
    const s = session;
    const stationID = academyStationID, systemID = academySystemID;
    void $academyChanged;
    if (!s || !docked || stationID === null || systemID === null) {
      academyAccess = "hidden";
      if (s && untrack(() => wins.some(win => win.id === "academyShips"))) wins = closeWindow(untrack(() => wins), "academyShips");
      return;
    }
    let current = true;
    void s.flow.academyAvailability(stationID, systemID).then(access => {
      if (!current) return;
      academyAccess = access;
      if (access !== "available") wins = closeWindow(wins, "academyShips");
    }).catch(() => { if (current) academyAccess = "hidden"; });
    return () => { current = false; };
  });

  // The music as the client's Master Music Graph (805) runs it, one subgraph at a time (exclusive "music_system":
  // the one stopping sends its stop): at login and character selection 806 (music_login_play / _stop), in the hangar
  // 808 (no music), in space 809 (music_eve_dynamic_play / _stop, then the system's security switch, again as the
  // system changes), targeted in space with Use Combat Music on 823 (music_eve_combat_play / _stop and its switch);
  // with Override with Old Jukebox on, after login 810 in their place (music_eve_classic_play / _stop: the classic
  // playlist, docked and in space alike - 805 asks it before the hangar).
  let musicMode = "";
  let musicSystemID: number | null = null;
  let musicSecurity: number | null = null;
  let useCombatMusic = $state(gfx().useCombatMusic);
  let oldJukebox = $state(gfx().useOldJukeboxOverride);
  onDestroy(onGfx((g) => { useCombatMusic = g.useCombatMusic; oldJukebox = g.useOldJukeboxOverride; }));
  const targeted = $derived(($targeting?.lockedByIDs ?? []).length > 0);
  const MUSIC_STOPS: Record<string, string> = { login: "music_login_stop", space: "music_eve_dynamic_stop", combat: "music_eve_combat_stop", classic: "music_eve_classic_stop" };
  function musicSwitches(mode: string) {
    if (musicSecurity === null || musicSystemID === null) return;
    const sw = mode === "combat" ? combatSwitch(musicSecurity) : mode === "space" ? securitySwitch(musicSystemID, musicSecurity) : null;
    if (sw) void sendMusicEvent(sw);
  }
  $effect(() => {
    const mode = stage !== "game" ? "login" : oldJukebox ? "classic" : docked ? "hangar" : targeted && useCombatMusic ? "combat" : "space";
    if (mode === musicMode) return;
    const was = musicMode;
    musicMode = mode;
    if (MUSIC_STOPS[was]) void sendMusicEvent(MUSIC_STOPS[was]!);
    if (mode === "login") void sendMusicEvent("music_login_play");
    else if (mode === "space") void sendMusicEvent("music_eve_dynamic_play");
    else if (mode === "combat") void sendMusicEvent("music_eve_combat_play");
    else if (mode === "classic") void sendMusicEvent("music_eve_classic_play");
    musicSwitches(mode);
  });
  function musicSystem(solarSystemID: number, security: number | null) {
    musicSystemID = solarSystemID;
    musicSecurity = security;
    musicSwitches(musicMode);
  }

  async function signIn(e: Event) {
    e.preventDefault();
    error = "";
    const s = createSession({
      gamePortStreamOnly: true, droneSettingsFor, effectSimNow: () => live?.effectSimNow(),
      tacticalMessagesEnabled: () => combatFlag("notifyMessagesEnabled"),
      liveProbeDistance: id => view?.probeDistanceTo(id) ?? null,
      liveStargate: id => view?.stargateVisit(id) ?? null,
    });
    try {
      await s.flow.login(username.trim(), password);
      session = s;
      stage = "select";
    } catch (err) {
      error = (err as Error).message;
    }
  }

  function openCharacterCreation(): void {
    if (stage !== "select" || rosterBusy) return;
    error = "";
    stage = "create";
  }

  async function characterCreated(characterID: number | null): Promise<void> {
    const account = session;
    if (!account || stage !== "create") return;
    if (characterID === null || !account.store.character.get().characters.some((row) => row.characterID === characterID)) {
      try {
        const roster = await getCharacterSelectionData(account.flow.requestOptions());
        account.store.apply({ type: "character/list", characters: roster.characters });
      } catch (cause) {
        error = (cause as Error).message;
      }
    }
    if (session !== account || stage !== "create") return;
    createdCharacterID = characterID;
    stage = "select";
  }

  function signOut(): Promise<void> {
    return session ? leaveSession(session, true) : Promise.resolve();
  }

  /** Release the flight view's own polling claim exactly once. Unmount readers
   * before the bridge clears its account, and keep the feed for a refused exit. */
  async function leaveSession(pilot: Session, quit: boolean): Promise<void> {
    if (session !== pilot || rosterBusy || stage === "leaving") return;
    const previous = stage;
    const polling = spaceClaimed === pilot;
    rosterBusy = true;
    error = "";
    try {
      if (polling) {
        pilot.flow.stopSpacePolling();
        spaceClaimed = null;
      }
      if (previous === "game") {
        stage = "leaving";
        await tick();
      }
      if (quit) await pilot.flow.logout({ forgetAccount: true });
      else await pilot.flow.releaseSession();
      if (session !== pilot) return;
      offActionMessages?.();
      offActionMessages = null;
      live?.close();
      live = null;
      systemMenu = false;
      if (quit) {
        session = null;
        password = "";
        createdCharacterID = null;
        avatarPilotID = null;
      }
      stage = quit ? "login" : "select";
    } catch (cause) {
      if (session !== pilot) return;
      if (polling) {
        pilot.flow.startSpacePolling();
        spaceClaimed = pilot;
      }
      stage = previous;
      error = cause instanceof Error ? cause.message : String(cause);
      if (previous === "game") notify({ kind: "danger", title: quit ? "Quit Game" : "Log Off", detail: error });
    } finally {
      rosterBusy = false;
    }
  }

  let quitPending = false;
  async function quitGame(): Promise<void> {
    const pilot = session;
    if (!pilot || stage !== "game" || quitPending) return;
    quitPending = true;
    try {
      if (await pilot.flow.askClientDialog("AskQuitGame", "Quit EVE?", true) && session === pilot && stage === "game") {
        await signOut();
      }
    } finally {
      quitPending = false;
    }
  }

  let live = $state.raw<LivePark | null>(null);
  let undockPending = $state(false);
  const sensorSystem = $derived(stage === "game" && !undockPending && $flight?.status?.inSpace && !$flight.status.structureID
    ? $flight.status.solarSystemID : null);
  $effect(() => {
    const pilot = session;
    if (!pilot || !sensorSystem) return;
    const sensors = pilot.flow.flightSensors;
    const held = pilot.store.scanner.get();
    sensors.enter(sensorSystem, held.solarSystemID === sensorSystem && held.scan.status === "ready" ? held.scan.value : undefined);
    return () => sensors.enter(null);
  });
  let fighterWin = $state<JobDetailsWindow | null>(null);
  let fighterTray: ReturnType<typeof FighterControlsWindow> | undefined = $state();
  const fighterHull = $derived(stage === "game" ? $flight?.status?.shipID ?? null : null);
  // The tray, station controls and inventory share one read of squadron metadata.
  const fighterState = $derived(session?.flow.fighters.state);
  const fighterTypeIDs = $derived(fighterTypesKey($fighterState));
  let fighterTypes = $state.raw<FighterTypes>({});
  setContext(FIGHTER_TYPES, () => fighterTypes);
  $effect(() => {
    const flow = session?.flow;
    if (!flow || !fighterTypeIDs) { fighterTypes = {}; return; }
    let current = true;
    const ids = fighterTypeIDs.split(",").map(Number);
    flow.requestNames(ids.map(id => ({ kind: "type", id })));
    void fetchTypeDogma(ids, FIGHTER_ATTRIBUTES, flow.requestOptions()).then(attrs => {
      if (current) fighterTypes = attrs;
    }).catch(() => {});
    return () => { current = false; };
  });
  const cloneHull = $derived(!inControlSeat && fighterHull && $fitting?.activeShipID === fighterHull && cloneFacility($fitting.shipAttributes)
    ? fighterHull : null);
  let cloneLocation = "";
  $effect(() => {
    const pilot = $station?.online?.characterID ?? null;
    const hull = stage === "game" && !controllingStructure ? $flight?.status?.shipID ?? null : null;
    const system = $flight?.status?.inSpace ? $flight.status.solarSystemID : null;
    const location = [pilot, hull, system].join("/");
    session?.flow.shipClones.attach(pilot, hull, system);
    if (cloneLocation && cloneLocation !== location) untrack(() => {
      if (wins.some(win => win.id === "shipConfig")) closePlayWindow("shipConfig");
    });
    cloneLocation = location;
  });
  const tubeCount = $derived(fighterHull && $fitting?.activeShipID === fighterHull
    ? Math.trunc($fitting?.shipAttributes?.[2216] ?? 0) : 0);
  $effect(() => {
    const id = !spaceViewActive ? "fighterStation" : inControlSeat ? "fighterStructure" : "fighterFlight";
    void session?.flow.fighters.attach(fighterHull, tubeCount, spaceViewActive, inControlSeat);
    if (!session || !fighterHull || !tubeCount) { fighterWin = null; return; }
    const { w, h } = flightDesktopSize();
    // Leave the first row of locked targets and its weapon buttons accessible.
    // On shorter screens the tubes can scroll above the ship controls.
    const y = !spaceViewActive ? Math.min(68, Math.max(0, h - 310)) : Math.min(216, Math.max(0, h - 240));
    const right = w - 586 - 8; // Default overview edge and a small gutter
    const width = Math.min(w - 54, !spaceViewActive ? 408 : Math.min(inControlSeat ? 428 : 502, Math.max(312, right - 54)));
    const rect = keptPlace(id) ?? {
      x: inControlSeat ? Math.max(54, Math.min(68, right - width)) : Math.max(54, !spaceViewActive ? Math.round(w * .45 - 190) : Math.min(Math.round(w * .38 - 190), right - width)), y, w: width,
      h: !spaceViewActive ? Math.min(h - y, 150 + 34 * Math.min(5, tubeCount))
        : Math.min(h - y, Math.max(282, h - y - 284), 186 + 65 * Math.min(5, tubeCount)),
    };
    fighterWin = { id, ...rect, z: 7, minimized: false };
  });
  $effect(() => {
    const ship = stage === "game" && !docked && !controllingStructure ? $flight?.status : null;
    const duration = ship && $fitting?.activeShipID === ship.shipID ? $fitting?.shipAttributes?.[1985] : null;
    void session?.flow.shipStances.attach(ship?.shipID ?? null, ship?.shipTypeID ?? null,
      () => live?.simNow() ?? 0, typeof duration === "number" ? duration : undefined);
  });
  let spaceClaimed: Session | null = null;
  let entryWarpHistory: Promise<boolean | null> | null = null;
  let chosenCharacterID = $state<number | null>(null);
  /**
   * The loading screen: up from the choice of a character until their own ship is drawn, in space or in the hangar.
   * `skip` ends the wait it is on.
   */
  let entry = $state.raw<{ readonly label: string; readonly canSkip: boolean; readonly skip: AbortController } | null>(null);
  let dockedHangar: HangarView | null = null;
  // docked in play, not at the entry: a station's hangar read for the first time takes up to a minute
  let hangarComing = $state(false);
  let spaceComing = $state(false);
  // the sky outside, so that an undock shows it at once
  $effect(() => {
    if (stage === "game" && docked && !entry && !hangarComing) readSkyAhead($flight?.status?.solarSystemID);
  });
  const SKIP_OFFERED_AFTER_MS = 8000;
  async function waitForEntry(label: string, limitMs: number, work: (say: (label: string) => void, skip: AbortSignal) => Promise<unknown>): Promise<void> {
    const skip = new AbortController();
    entry = { label, canSkip: false, skip };
    const offer = setTimeout(() => { if (entry?.skip === skip) entry = { ...entry, canSkip: true }; }, SKIP_OFFERED_AFTER_MS);
    const say = (text: string): void => { if (entry?.skip === skip) entry = { ...entry, label: text }; };
    await waitAtMost(work(say, skip.signal), limitMs, skip.signal);
    clearTimeout(offer);
    // (what still runs of it goes on behind the game, but asks nothing new)
    skip.abort();
  }
  /** The window asked for on the character selection screen: it stays in front of those that open by themselves. */
  let askedAtEntry: TabID | null = null;
  /** `openAfter`: a window asked for on the character selection screen, opened once the character is in. */
  async function enter(characterID: number, openAfter: TabID | null = null) {
    if (!session || stage !== "select" || rosterBusy || avatarPilot) return;
    const row = $characters?.characters.find(c => c.characterID === characterID);
    if (row?.paperdollState === 2 || row?.paperdollState === 4) {
      if (!row.bloodlineID || (row.gender !== 0 && row.gender !== 1)) {
        error = "Reopen the roster to load this pilot's appearance choices.";
        return;
      }
      error = "";
      avatarPilotID = characterID;
      return;
    }
    leavePlanetMode(false);
    chosenCharacterID = characterID;
    ++moonDetailsRequest;
    ++moonMaterialRequest;
    autoMoonMiner = null;
    moonMaterialBay = null;
    metenoxControl = null;
    metenoxTransfer = null;
    wins = closeWindow(closeWindow(wins, "autoMoonMiner"), "moonMaterialBay");
    wins = closeWindow(closeWindow(wins, "metenoxFuel"), "metenoxTransfer");
    stage = "entering";
    error = "";
    try {
      if (row) await waitForEntry("Loading your ship", BEFORE_ENTRY_LIMIT_MS, (say, skip) => runEntrySteps(entrySteps(row, entryLoaders), say, () => skip.aborted));
      entry = { label: "Entering the game", canSkip: false, skip: new AbortController() };
      // The app's own selection: login calls, the lost-drone check, the station panel (flow.pilotSelected).
      await session.flow.selectCharacter(characterID);
      const { online } = session.store.station.get();
      beginGameLog(characterID, online?.characterName ?? "");
      entryWarpHistory = gfx().dynamicCameraMovement && online && !deriveDocked(session.store.flight.get().status, online)
        ? session.flow.hasEverWarped().catch(() => null) : null;
      session.flow.setLivePush(true);
      session.flow.setForeground(true);
      // The rack's data: the fitting (flow.loadFitting) and which modules run (the space read's activeModuleIDs,
      // 1 Hz, the agreed rate: a claim held while the pilot plays, released on leaving).
      void session.flow.loadFitting().catch(() => {});
      // The session's place (the system, docked or in space), as Workspace reads it once online: character select does
      // not read it, and nothing else does until the session changes - the probe results are published by its system
      // (publishProbeResults), and a pilot logged in to space had none until then.
      void session.flow.loadFlightStatus().catch(() => {});
      // the logger's mining and bounty lines (OreMinedNotificationAdapter, BountyNotificationAdapter)
      offActionMessages?.();
      session.flow.requestWords(ACTION_WORDS);
      offActionMessages = session.flow.onActionMessage((m) => void sayActionMessage(m));
      session.flow.startSpacePolling();
      spaceClaimed = session;
      // A few older calls read the tab's token (App.svelte does the same for its pilot in front).
      const token = session.flow.sessionToken();
      if (token) setSessionToken(token);
      const feed = new LivePark();
      live = feed;
      // SetState can deliver an in-progress drill before the space view mounts.
      const pilot = session;
      feed.moonDrills.controlled.subscribe(effect => {
        if (session === pilot) pilot.flow.observeMoonDrillEffect(effect, feed.effectSimNow() ?? feed.simNow());
      });
      live.connect(withTokenQuery("/api/play/destiny", token));
      (window as unknown as { __session: unknown }).__session = session;
      stage = "game";
      // The client's chat window, with Local, is up from the start.
      open("chat");
      askedAtEntry = openAfter;
      if (openAfter !== null) open(openAfter);
      void session.flow.loadFleet(true).catch(() => {});
      const drawn = (): boolean => {
        if (stage !== "game") return true;
        if (spaceViewActive) return view?.entryReady() ?? false;
        // (the exterior of a structure and the structure's own controls have no hangar)
        return viewingStructureExterior || controllingMetenox || (dockedHangar?.entryReady() ?? false);
      };
      void waitForEntry(!spaceViewActive ? "Loading the hangar" : "Loading space", !spaceViewActive ? DOCKED_LIMIT_MS : IN_SPACE_LIMIT_MS,
        (_say, skip) => untilReady(drawn, skip)).then(() => { entry = null; });
    } catch (err) {
      error = (err as Error).message;
      stage = "select";
      entry = null;
    }
  }

  // One window layer for every window of the play mode: the app's (DesktopWindow), its info windows, and the space
  // view's own (overview, selected item, the scanner). The one last clicked or opened goes on top of all of them.
  let windowsEl = $state<HTMLDivElement | null>(null);
  let clientDialogs: ReturnType<typeof ClientDialogs> | undefined = $state();
  let watchlistPanel: ReturnType<typeof Watchlist> | undefined = $state();
  /**
   * The windows' sounds as carbonui makes them (uiconst SOUND_*): Window.CloseByUser SOUND_CLOSE, the collapse
   * SOUND_COLLAPSE, a Button's or Tab's click SOUND_BUTTON_CLICK and hover SOUND_BUTTON_HOVER, a Checkbox
   * SOUND_SETSELECTED / SOUND_SETDESELECTED. A button standing for a control that is no Button in the client and plays
   * its own sounds (data-own-sound: the Career Portal's nodes) gets none of these.
   */
  $effect(() => {
    const el = windowsEl;
    if (!el) return;
    let hovered: Element | null = null;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      const box = t?.closest("input[type=checkbox]") as HTMLInputElement | null;
      if (box) { void playUiEvent(box.checked ? "ui_button_soft4_play" : "msg_DiodeDeselect_play"); return; }
      const button = t?.closest("button");
      if (!button || (button as HTMLButtonElement).disabled || button.hasAttribute("data-own-sound")) return;
      if (button.classList.contains("win-close")) void playUiEvent("ui_object_close_play");
      else if (button.classList.contains("win-btn")) void playUiEvent("ui_collapse_play");
      else void playUiEvent("ui_button_soft4_play");
    };
    const onOver = (e: MouseEvent) => {
      const button = (e.target as HTMLElement | null)?.closest("button") ?? null;
      if (button === hovered) return;
      hovered = button;
      if (button && !(button as HTMLButtonElement).disabled && !button.hasAttribute("data-own-sound")) void playUiEvent("ui_button_soft1_play");
    };
    el.addEventListener("click", onClick, true);
    el.addEventListener("mouseover", onOver);
    return () => { el.removeEventListener("click", onClick, true); el.removeEventListener("mouseover", onOver); };
  });
  function topZ(except?: Element, visibleOnly = false): number {
    let top = 0;
    for (const el of windowsEl?.querySelectorAll(".win, .pw") ?? []) {
      if (el === except) continue;
      const style = getComputedStyle(el);
      if (visibleOnly && style.display === "none") continue;
      const z = Number(style.zIndex);
      if (Number.isFinite(z)) top = Math.max(top, z);
    }
    return top;
  }
  /** An app window brought above everything else in the layer. */
  function raiseApp(id: TabID) {
    const top = topZ();
    wins = wins.map((w) => (w.id === id && w.z <= top ? { ...w, z: top + 1 } : w));
  }
  const windowLayer = {
    get element() { return windowsEl!; },
    raise(el: HTMLElement) { el.style.zIndex = String(topZ(el) + 1); },
  };
  let previewWindows = $state.raw<readonly PreviewInfoWindow[]>([]);
  const infoHost: InfoWindowHost = {
    get element() { return windowsEl ?? document.body; },
    mobile: false,
    minimizeCombatReports: true,
    setPreviewWindows: windows => { previewWindows = windows; },
    topZ: () => topZ(undefined, true),
    reveal: () => {},
    closeTab: closePlayWindow,
    readWindowPlace: keptPlace,
    saveWindowPlace: (id, rect) => keepPlace({ id, ...rect }),
    toggleShipSkinr: () => toggleAppWindow("shipSkinr"),
    openParagonHub,
    openStoreForTypes,
  };
  let paragonHubRequest = $state.raw<{ shipTypeID?: number } | null>(null);
  function openParagonHub(shipTypeID?: number) {
    paragonHubRequest = { shipTypeID };
    open("shipSkinr");
  }
  // Show Info asked anywhere on the page (a link in a panel, the radial menu) opens in the pilot's info windows, as the
  // app's own does (App.svelte).
  let servedInfoRequest = showInfoRequests.get()?.n ?? 0;
  $effect(() => showInfoRequests.subscribe((request) => {
    if (!request || request.n <= servedInfoRequest || !session) return;
    servedInfoRequest = request.n;
    void session.flow.infoWindows.show(request.subject, request.options).catch((error) => {
      if (error?.code !== "SESSION_REQUEST_RETIRED") notify({ kind: "danger", title: "Show Info", detail: error instanceof Error ? error.message : String(error) });
    });
  }));

  // The job board asked for from elsewhere (open_freelance_project, open_browse_page): its window opened, which takes
  // the request.
  $effect(() => jobBoardRequests.subscribe(request => {
    if (!request) return;
    if (request.separateEpicArc && request.epicArcID !== undefined) {
      serveJobBoardRequest(request.n);
      if (session) void openSeparateEpicArc(session.flow, request.epicArcID);
    } else if (request.separateDailyGoal && request.dailyGoalID !== undefined) {
      serveJobBoardRequest(request.n);
      if (session) void openSeparateDailyGoal(session.flow, request.dailyGoalID);
    } else if (request.separateCorporationGoal && request.corporationGoalID !== undefined) {
      serveJobBoardRequest(request.n);
      if (session) void openSeparateCorporationGoal(session.flow, request.corporationGoalID);
    } else if (request.separateFreelanceJob && request.projectID !== null) {
      serveJobBoardRequest(request.n);
      if (session) void openSeparateFreelanceJob(session.flow, request.projectID);
    } else if (request.separateDungeon && request.dungeon) {
      serveJobBoardRequest(request.n);
      if (session) void followSeparateDungeon(session.flow, request.dungeon);
    } else if (request.separateMercenaryOperation && request.mercenaryOperationID !== undefined) {
      serveJobBoardRequest(request.n);
      if (session) void openSeparateMercenaryOperation(session.flow, request.mercenaryOperationID);
    } else open("jobBoard");
  }));
  // journal.ShowIncursionTab(open=1), the incursion info panel title link: the Journal window opened
  $effect(() => untrack(() => journalRequests.subscribe((request) => { if (request) open("journal", true); })));
  // The route panel's search (GetResultsInNewWindow): the search results window, which takes the request.
  // each search opens its own window: the route menu's (addressBookSearch) and the Search info panel's (mySearch)
  $effect(() => locationSearchRequests.subscribe((request) => { if (request) open(request.window === "panel" ? "searchResults" : "locationSearch"); }));
  $effect(() => agencyRequests.subscribe((request) => { if (request) open("finder"); }));
  $effect(() => theatersOfWarRequests.subscribe((request) => { if (request) open("theatersOfWar"); }));
  $effect(() => achievementRequest.subscribe(id => { if (id) open("achievements"); }));
  $effect(() => skillPlanCareerRequests.subscribe((request) => { if (request) open("skills"); }));
  $effect(() => session?.flow.shipSkinrListingLink.subscribe((listing) => {
    if (listing) open("shipSkinr");
  }));
  $effect(() => session?.flow.shipSkinrDesignLink.subscribe((design) => {
    if (design) open("shipSkinr");
  }));
  $effect(() => {
    const flow = session?.flow;
    return flow?.hyperNetOfferLink.subscribe(id => {
      if (id === null) return;
      if (hyperNetAvailable && stage === "game") open("hyperNet");
      else flow.takeHyperNetOfferLink();
    });
  });
  const skillPlanRequests = skillPlanTemplateTarget.requests;
  let servedSkillPlanRequests = skillPlanRequests.get();
  $effect(() => {
    const count = $skillPlanRequests;
    if (count === servedSkillPlanRequests) return;
    servedSkillPlanRequests = count;
    open("skills");
  });

  const stationServiceIDs = $derived($station?.online?.stationID != null &&
    $station.station?.stationID === $station.online.stationID ? $station.station.serviceIDs : null);
  const structureServiceIDs = $derived($station?.online?.structureID ? $station.structureServiceIDs ?? null : null);
  // stationServiceConst's navyoffices entry, for station and structure service IDs respectively.
  const militiaOfficeAvailable = $derived.by(() => {
    if (structureServiceIDs?.includes(12)) return true;
    if (!stationServiceIDs?.includes(26)) return false;
    const online = $station?.online;
    const here = $station?.station;
    return online?.warFactionID != null ||
      militiaStationFactions(here?.stationID ?? null, here?.solarSystemID ?? online?.solarSystemID ?? null,
        here?.ownerFactionID ?? null).length > 0;
  });
  const repairShopAvailable = $derived.by(() => {
    const online = $station?.online;
    if (online?.structureID) return structureHasCapability($station?.structureServiceIDs ?? null, "repair");
    const here = $station?.station;
    return here != null && here.stationID === online?.stationID && stationOffersRepair(here.security, here.serviceIDs);
  });
  const reprocessingAvailable = $derived($station?.online?.structureID
    ? structureHasCapability($station.structureServiceIDs ?? null, "reprocessing")
    : ($station?.online?.stationID != null && $station.station?.stationID === $station.online.stationID &&
      $station.station.serviceIDs?.includes(5) === true));
  const insuranceAvailable = $derived($station?.online?.structureID
    ? $station.structureServiceIDs?.includes(9) === true
    : ($station?.online?.stationID != null && $station.station?.stationID === $station.online.stationID &&
      $station.station.serviceIDs?.includes(21) === true));
  const medicalAvailable = $derived($station?.online?.structureID
    ? cloneBayAvailable($station.structureServiceIDs, true)
    : $station?.online?.stationID != null && $station.station?.stationID === $station.online.stationID &&
      cloneBayAvailable($station.station.serviceIDs, false));
  const upwellLpIssuer = $derived(dockedStructureID !== null && dockedHangarStructure?.id === dockedStructureID &&
    dockedHangarStructure.ownerID !== null && isNpcCorporation(dockedHangarStructure.ownerID) &&
    structureServiceIDs?.includes(11) ? dockedHangarStructure.ownerID : null);
  const lpStoreAvailable = $derived(upwellLpIssuer !== null || (!$station?.online?.structureID &&
    npcStationLpIssuers($station?.station, $station?.online?.stationID).length > 0));
  const securityOfficeAvailable = $derived(stationServiceIDs?.includes(27) === true &&
    hasSecurityOffice($station?.station?.ownerID ?? null, $station?.station?.security ?? null));
  // LobbyWnd.LoadServiceButtons uses stationServiceConst in reverse display order.
  /**
   * StationServiceBtn.LoadTooltipPanel (dockedUI/serviceBtn.py): LoadGeneric3ColumnTemplate and AddCommandTooltip of its
   * command (stationServiceConst: the command's label and shortcut), then, where the service is not enabled, its status
   * (UI/Station/Lobby/Disabled) in WARNING_ORANGE (#F39058) bold.
   */
  const LOBBY_SERVICE_COMMANDS: Readonly<Record<string, { cmd: string; description?: string }>> = {
    concord: { cmd: "OpenSecurityOffice" },
    lpstore: { cmd: "OpenLpstore", description: "Tooltips/StationServices/LPStore_description" },
    insurance: { cmd: "OpenInsurance", description: "Tooltips/StationServices/Insurance_description" },
    factionalwarfare: { cmd: "OpenRelevantFWWindow", description: "Tooltips/StationServices/FactionalWarfare_description" },
    industry: { cmd: "OpenIndustry", description: "UI/Industry/IndustryTooltip" },
    fitting: { cmd: "OpenFitting", description: "Tooltips/StationServices/ShipFittingGhost_description" },
    market: { cmd: "OpenMarket", description: "Tooltips/StationServices/Market_description" },
    Reprocess: { cmd: "OpenReprocessingPlant", description: "Tooltips/StationServices/ReprocessingPlant_description" },
    repairshop: { cmd: "OpenRepairshop", description: "Tooltips/StationServices/Repairshop_description" },
    cloneBay: { cmd: "OpenMedical", description: "Tooltips/StationServices/CloneBay_description" },
    charcustomization: { cmd: "OpenCharacterCustomization", description: "Tooltips/StationServices/CharacterCustomization_description" },
  };
  $effect(() => {
    const commands = Object.values(LOBBY_SERVICE_COMMANDS);
    session?.flow.requestWords([
      ...CLIENT_SHORTCUTS.filter(entry => commands.some(command => command.cmd === entry.cmd)).flatMap(entry => entry.label ? [entry.label] : []),
      ...commands.flatMap(command => command.description ? [command.description] : []),
      "UI/Station/Lobby/Disabled",
    ]);
  });
  function lobbyServiceTip(el: HTMLElement, svc: { readonly label: string; readonly icon: string; readonly unavailable?: boolean; readonly restricted?: StationServiceRestriction | null }): void {
    const command = LOBBY_SERVICE_COMMANDS[svc.icon];
    const cmd = command?.cmd;
    const entry = CLIENT_SHORTCUTS.find((c) => c.cmd === cmd);
    const label = entry?.label ? dockedViewWord(entry.label, svc.label) : svc.label;
    const description = command?.description ? dockedViewWord(command.description, "") : "";
    const status = svc.unavailable ? [{ text: dockedViewWord("UI/Station/Lobby/Disabled", "Disabled"), color: "rgb(243, 144, 88)" }]
      : svc.restricted ? [{ text: dockedViewWord("UI/Station/Lobby/Restricted", "Restricted"), color: "rgb(243, 144, 88)" }, { text: restrictedLine(svc.restricted), color: "rgb(243, 144, 88)" }]
      : [];
    tooltipDue(el, () => {
      if (el.isConnected) showLabelShortcutTooltip(el, label, cmd ? shortcutOf(cmd) : "", description ? [description, ...status] : status);
    });
  }
  const lobbyServices = $derived([
    { label: "Security Office", icon: "concord", available: securityOfficeAvailable, select: () => toggleAppWindow("securityOffice") },
    { label: "Loyalty Point Store", icon: "lpstore", available: lpStoreAvailable, upwell: structureServiceIDs?.includes(11) === true,
      upwellLabel: dockedViewWord("UI/Station/LPStore", "LP Store"), blockWhenUnavailable: true, select: () => toggleAppWindow("lpStore") },
    { label: "Insurance", icon: "insurance", available: insuranceAvailable, upwell: insuranceAvailable,
      blockWhenUnavailable: true, select: () => toggleAppWindow("insurance") },
    { label: "Militia Office", icon: "factionalwarfare", available: militiaOfficeAvailable,
      select: () => openTheatersOfWar(relevantMilitiaPage($station?.online?.warFactionID ?? null)) },
    { label: "Industry", icon: "industry", available: stationServiceIDs?.some(id => id === 14 || id === 15),
      upwell: structureHasCapability(structureServiceIDs, "industry"), select: () => toggleAppWindow("industry") },
    { label: "Fitting", icon: "fitting", available: stationServiceIDs?.includes(17), upwell: true, select: () => toggleAppWindow("fitting") },
    { label: "Market", icon: "market", available: stationServiceIDs?.includes(7),
      upwell: structureHasCapability(structureServiceIDs, "market"), select: () => toggleAppWindow("market") },
    { label: "Reprocessing Plant", icon: "Reprocess", available: reprocessingAvailable, upwell: reprocessingAvailable,
      blockWhenUnavailable: true, select: () => toggleAppWindow("reprocessing") },
    { label: "Repair Shop", icon: "repairshop", available: repairShopAvailable, upwell: repairShopAvailable, blockWhenUnavailable: true,
      upwellLabel: dockedViewWord("UI/Station/Repairshop", "Repairshop"),
      select: () => {
        if (visibleRepairShop) toggleAppWindow("repairShop");
        else void session?.flow.openAssetRepair().catch(() => {});
      } },
    { label: "Clone Bay", icon: "cloneBay", available: medicalAvailable, upwell: structureServiceIDs?.includes(6) === true,
      upwellLabel: dockedViewWord("UI/Medical/Medical", "Clone Bay"),
      // ToggleOpenWithPanel closes a sheet on Jump Clones, including a minimized sheet.
      select: () => {
        if (wins.some(win => win.id === "characterSheet") && $sheetActivePanel === "jumpClones") {
          closePlayWindow("characterSheet");
          return;
        }
        requestSheetPanel("jumpClones");
        open("characterSheet");
        activeWinKey = "characterSheet";
      } },
    { label: "Character Recustomization", icon: "charcustomization", available: docked, upwell: true,
      upwellLabel: dockedViewWord("UI/Station/CharacterRecustomization", "Re-customization"),
      select: () => {
        closePlayWindow("characterSheet");
        clientDialogs?.closeFullBodyPreview();
        open("characterRecustomization");
        activeWinKey = "characterRecustomization";
      } },
  ].flatMap(service => {
    if (dockedStructureID === null) {
      const restricted = lobbyRestrictions[service.icon] ?? null;
      return service.available ? [{ ...service, unavailable: false, restricted, disabled: restricted !== null && service.blockWhenUnavailable === true }] : [];
    }
    if (service.upwell === undefined) return [];
    return [{ ...service, label: service.upwellLabel ?? service.label, unavailable: !service.upwell, restricted: null,
      disabled: !service.upwell && service.blockWhenUnavailable === true }];
  }));
  $effect(() => {
    if ((!docked || !reprocessingAvailable) && wins.some(win => win.id === "reprocessing")) {
      wins = closeWindow(wins, "reprocessing");
    }
    if (!wins.some(win => win.id === "reprocessing")) reprocessingInput = null;
    if ((!docked || !insuranceAvailable) && wins.some(win => win.id === "insurance")) {
      wins = closeWindow(wins, "insurance");
    }
    if ((!docked || !lpStoreAvailable) && wins.some(win => win.id === "lpStore")) {
      wins = closeWindow(wins, "lpStore");
    }
    if ((!docked || !securityOfficeAvailable) && wins.some(win => win.id === "securityOffice")) {
      wins = closeWindow(wins, "securityOffice");
    }
    if (!docked && wins.some(win => win.id === "characterRecustomization")) {
      wins = closeWindow(wins, "characterRecustomization");
    }
  });

  // The hangar's ship and the Neocom while docked.
  let hangarHost = $state<HTMLDivElement | null>(null);
  // Flight and fitting settle separately after a ship change. The cosmetic
  // service only accepts the current hull. Avoid re-reading it on every tick.
  const hangarCosmeticShip = $derived.by(() => {
    const id = $flight?.status?.shipID;
    const online = $station?.online;
    return docked && online && (online.stationID || online.structureID) && id &&
      id !== online.structureID && id === $fitting?.activeShipID ? id : null;
  });
  let neocomHost = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (!hangarHost) return;
    const hangar = new HangarView();
    dockedHangar = hangar;
    hangarHost.appendChild(hangar.root);
    (window as unknown as { __hangar: unknown }).__hangar = hangar;
    hangar.insurgencyReader = () => session?.flow.hangarInsurgencyVariables() ?? Promise.resolve(null);
    hangar.activityReader = () => session?.flow.hangarActivityFacts() ?? Promise.resolve(null);
    const comingTimer = setInterval(() => { hangarComing = hangar.hangarComing(); }, 400);
    const stop = $effect.root(() => {
      $effect(() => {
        const shipID = hangarCosmeticShip;
        if (shipID) void session?.flow.loadShipSkinrApplied(shipID).catch(() => {});
      });
      let previousEmblemShip: number | null = null;
      $effect(() => {
        const shipID = hangarCosmeticShip;
        const flow = session?.flow;
        void $shipEmblemsChanged;
        if (shipID !== previousEmblemShip) {
          previousEmblemShip = shipID;
          hangar.setEmblems({});
        }
        if (!flow || !shipID) return;
        let current = true;
        void flow.enabledShipEmblems(shipID).then(enabled => current ? flow.loadShipEmblemImages([...enabled.keys()]) : {})
          .then(images => { if (current) hangar.setEmblems(images); }).catch(() => {});
        return () => { current = false; };
      });
      // the ship flown: the flight's word of it, else the character's row (the flight is not read while docked)
      // in the station's hangar (hangarRegistry: by the station's race, its type's from the client's type data)
      $effect(() => {
        const row = ($characters?.characters ?? []).find((c) => c.characterID === chosenCharacterID);
        const status = $flight?.status;
        const shipTypeID = status?.shipTypeID ?? row?.shipTypeID ?? null;
        const st = $station?.station ?? null;
        const structureID = dockedStructureID;
        const structure = dockedHangarStructure;
        if (structureID !== null && structure?.id !== structureID) return;
        const solarSystemID = status?.solarSystemID ?? null;
        const flow = session?.flow;
        const shipID = status?.shipID ?? $fitting?.activeShipID;
        const applied = $appliedSkinr;
        const skinState = applied && applied.shipID === shipID && applied.characterID === $station?.online?.characterID ? applied : null;
        const firstPartySkinID = skinState?.firstPartySkinID;
        const firstPartyMaterial = shipTypeID && firstPartySkinID
          ? loadFirstPartySkinCatalog(shipTypeID).then(rows => rows.find(row => row.skinID === firstPartySkinID)?.materialSetID ?? null).catch(() => null)
          : null;
        const knownSecurity = solarSystemID === null ? null : $hudNames?.systemSecurity[solarSystemID] ?? null;
        let stale = false;
        void Promise.all([typeData(), firstPartyMaterial]).then(([names, materialSetID]) => {
          if (stale) return;
          // the ship shown keeps the Upwell dock it already stands in (PlaceShip's _FindPLayerShipInADock)
          hangar.setDockedAt(structureID ?? st?.stationID ?? null);
          hangar.setActiveShipItem(shipID ?? null);
          if (structureID) {
            const shipGroup = status?.shipGroupID ?? names?.types[String(shipTypeID)]?.[1] ?? null;
            const security = knownSecurity ?? (solarSystemID === null ? null : flow?.systemSecurity(solarSystemID) ?? null);
            // hangarView.updateHangarState: the structure's hangar view state into the hangar model (its upkeep, operating
            // state, damage and timer: UpdateStructureState)
            const viewState = flow?.flying?.bridgeAsk("structureHangarViewMgr", "GetMyHangarViewState", []).then(hangarStructureStateOf).catch(() => null);
            return hangar.show(shipTypeID, upwellHangarGraphics(structure?.typeID ?? null, shipGroup, security),
              skinState?.skin, flow?.requestOptions(), materialSetID).finally(() => void viewState?.then((s) => { if (s) hangar.setStructureState(s); }));
          }
          const t = st?.stationTypeID != null ? names?.types[String(st.stationTypeID)] : undefined;
          const raceID = (t as unknown as (number | null)[] | undefined)?.[2] ?? null;
          const categoryID = t?.[1] != null ? names?.groups[String(t[1])]?.[1] ?? null : null;
          return hangar.show(shipTypeID, st ? hangarGraphics(st.stationID, { raceID, categoryID }) : null,
            skinState?.skin, flow?.requestOptions(), materialSetID);
        });
        return () => { stale = true; };
      });
      // the hangar's other assembled ships, in the modular hangar's free docks (hangarView REPLACE_UPDATE: the
      // hangar's singleton ships, populateDocksWithInventoryShips)
      let dockedInventoryAsked: number | null = null;
      $effect(() => {
        const shipID = $flight?.status?.shipID ?? $fitting?.activeShipID ?? null;
        const rows = $inventory?.hangar.rows ?? [];
        // the client's hangar reads its inventory cache: docked at a structure, the hangar is read once if unread
        const structureID = $station?.online?.structureID ?? null;
        if (structureID !== null && dockedInventoryAsked !== structureID && (!$inventory?.loaded || $inventory?.structureID !== structureID)) {
          dockedInventoryAsked = structureID;
          void session?.flow.loadInventory().catch(() => {});
        }
        hangar.setDockedShips(rows.filter((r) => r.categoryID === 6 && r.singleton && r.itemID !== shipID)
          .map((r) => ({ itemID: r.itemID, typeID: r.typeID, groupID: r.groupID })), shipID);
      });
      // its dust: the docked ship's dirt time, asked of the server as the client's hangar asks it
      $effect(() => {
        // (the fitting's active ship: the flight is not read while docked)
        const shipID = hangarCosmeticShip;
        if (!shipID) {
          hangar.setDirt(null);
          return;
        }
        // Clean ship refreshes the docked view's dirt read. Keep the server timestamp authoritative when the view remounts.
        void $shipDirtReset;
        let current = true;
        void session?.flow.shipDirtTime(shipID)
          .then(time => { if (current) hangar.setDirt(time === null ? null : dirtLevelFromTime(time)); })
          .catch(() => { if (current) hangar.setDirt(null); });
        return () => { current = false; };
      });
      // its damage (dogma GetDamageStateEx from the active ship's attributes, kept as OnModuleAttributeChanges tells:
      // shieldCharge / shieldCapacity, 1 - armorDamage / armorHP, 1 - damage / hp), its change a repair's
      $effect(() => {
        const a = $fitting?.shipAttributes;
        const of = (id: number) => (typeof a?.[id] === "number" ? (a[id] as number) : null);
        const [charge, capacity, armorDamage, armorHP, damage, hp] = [of(264), of(263), of(266), of(265), of(3), of(9)];
        if (!$station?.station || hp === null || !(hp > 0)) { hangar.setDamage(null); return; }
        const ratio = (x: number | null, whole: number | null, used: boolean) =>
          whole !== null && whole > 0 && x !== null ? Math.min(1, Math.max(0, used ? 1 - x / whole : x / whole)) : 1;
        hangar.setDamage([ratio(charge, capacity, false), ratio(armorDamage, armorHP, true), ratio(damage, hp, true)]);
      });
      // its fitted turrets (the fitting's high and medium slots: slot = the place in its rack + 1, as
      // TurretSet.GetSlotFromModuleFlagID; the fit is applied only when it changes)
      $effect(() => {
        const slots = $fitting?.slots ?? [];
        hangar.setFit(slots.filter((s) => s.module && (s.family === "high" || s.family === "mid"))
          .map((s) => ({ typeID: s.module!.typeID, slot: s.index + 1, count: 1, moduleID: s.module!.itemID })));
      });
    });
    return () => { clearInterval(comingTimer); hangarComing = false; stop(); hangar.dispose(); if (dockedHangar === hangar) dockedHangar = null; };
  });
  // Detached windows keep their own server reads and close handlers. Use the
  // same list for the Neocom, switcher, and individual and global commands.
  const popupGroups = {
    mailReadingWnd: { label: "Message", icon: "mail" },
    AgentDialogueWindow: { label: "Agent Conversations", icon: "agents" },
    MissionDetails: { label: "Mission Details", icon: "journal" },
    opportunityDetails: { label: "Opportunity Details", icon: "jobBoard" },
    fittingRestrictions: { label: "Fitting Restrictions", icon: "fitting" },
    securityDetails: { label: "Security Status", icon: "characterSheet" },
    NotifySettingsWindow: { label: "Ship health alerts", icon: "fitting" },
    shipscan: { label: "Ship Scan", texture: scanTexture("shipscan") },
    cargoscanner: { label: "Cargo Scan", texture: scanTexture("cargoscanner") },
  } as const;
  type PopupGroup = keyof typeof popupGroups;
  interface FlightPopup {
    group: PopupGroup;
    frame: JobDetailsWindow;
    caption(): string;
    close(): void;
  }
  const flightPopups = $derived.by(() => {
    const rows: FlightPopup[] = [];
    function add<T extends JobDetailsWindow>(group: PopupGroup, frames: readonly T[], title: (frame: T) => string, close: (frame: T) => void) {
      for (const frame of frames) rows.push({ group, frame, caption: () => title(frame), close: () => close(frame) });
    }
    add("mailReadingWnd", mailReaders, r => r.address.header.title || "Message", dismissReader);
    add("AgentDialogueWindow", journalConversations, p => conversationCaption(p.agentID), closeJournalConversation);
    add("MissionDetails", journalPopups, p => journalCaption(p.agentID), closeJournal);
    add("MissionDetails", missionDetailsPopups, missionDetailsCaption, closeMissionDetailsPopup);
    add("opportunityDetails", epicArcPopups, epicArcCaption, closeEpicArcPopup);
    add("opportunityDetails", dungeonPopups, p => dungeonCaption(p.job), closeDungeonPopup);
    add("opportunityDetails", operationPopups, p => operationCaption(p.operation), closeMercenaryOperationPopup);
    add("opportunityDetails", dailyGoalPopups, dailyGoalCaption, closeDailyGoalPopup);
    add("opportunityDetails", corporationGoalPopups, corporationGoalCaption, closeCorporationGoalPopup);
    add("opportunityDetails", freelanceJobPopups, freelanceJobCaption, closeFreelanceJobPopup);
    if (securityStatusDetails) add("securityDetails", [securityStatusDetails], p => p.title, closeSecurityStatusDetails);
    if (alertWindow) add("NotifySettingsWindow", [alertWindow], () => alertTitle, closeHealthAlerts);
    for (const frame of scanFrames) {
      const scan = scanResults.get(frame.id);
      if (scan) add(scanGroup(scan), [frame], () => scanCaption(scan), () => closeScan(scan));
    }
    if (fittedRestrictions) add("fittingRestrictions", [fittedRestrictions],
      () => plainText($journalWords?.templates[FITTED_RESTRICTIONS_CAPTION] ?? "Fitting Restrictions"), closeFittedRestrictions);
    return rows;
  });

  // A Neocom menu or Ctrl+Tab choice can outlive the exact frame. A new
  // conversation with the same agent ID must not receive the old click.
  function currentPopup(frame: JobDetailsWindow) {
    return flightPopups.find(row => row.frame === frame);
  }
  function restorePopup(frame: JobDetailsWindow) {
    if (!currentPopup(frame)) return;
    frame.minimized = false;
    focusJournal(frame);
  }

  // The space view and the station each own a rail. Both need the same
  // commands, temporary window lists and pilot-specific text.
  function createFlightNeocom(s: Session): Neocom {
    const neocom = new Neocom(neocomOpen, chatRailEntries, jobBoardMode);
    neocom.ask = (dialog, fallback) => s.flow.askDialog(dialog, null, fallback, "yesno");
    neocom.word = (label, own) => plainText(s.store.words.get().templates[label] ?? "") || own;
    neocom.temporaryWindowGroup = (id) => {
      const rows = flightPopups.filter(row => row.group === id);
      if (rows.length) {
        const group = popupGroups[rows[0]!.group];
        const label = id === "mailReadingWnd" ? neocom.word("UI/Mail/Message", group.label) : group.label;
        const windows = rows.map(({ frame, caption }) => ({
          ...neocomWindow({
            id: frame.id, minimized: frame.minimized,
            restore: () => restorePopup(frame),
            minimize: () => { if (currentPopup(frame) && !frame.minimized) toggleJournalMinimize(frame); },
            close: () => currentPopup(frame)?.close(),
          }),
          label: caption(),
        }));
        return { label, icon: "texture" in group ? clientTexture(group.texture) : windowIcon(group.icon), windows };
      }
      if (id === "killReport") {
        const windows = s.flow.combatReportWindows.get().map(report => {
          const restore = () => s.flow.raiseCombatReportWindow(report.id);
          const minimize = () => s.flow.minimizeCombatReportWindow(report.id);
          const close = () => s.flow.closeCombatReportWindow(report.id);
          return neocomWindow({ id: report.id, minimized: report.minimized, minimize, restore, close });
        });
        return { label: neocom.word(COMBAT_REPORT_LABEL, "Kill Report"),
          icon: clientTexture("res:/UI/Texture/WindowIcons/killreport.png"), windows };
      }
      const window = previewWindows.find(preview => preview.id === id);
      return window ? { label: window.label,
        icon: clientTexture("res:/UI/Texture/WindowIcons/other.png"), windows: [neocomWindow(window)] } : null;
    };
    // the Neocom button's window while it is open: Window.GetMenu's Minimize / Maximize and Close for it
    neocom.windowMenu = (id) => {
      const tab = NEOCOM_TABS[id];
      const win = tab ? wins.find((w) => w.id === tab) : undefined;
      if (!tab || !win) return null;
      return { minimized: win.minimized, toggle: () => minimizePlayWindow(tab), close: () => closePlayWindow(tab) };
    };
    s.flow.requestWords(["/Carbon/UI/Controls/Window/Minimize", "/Carbon/UI/Controls/Window/Maximize", "/Carbon/UI/Common/Close",
      "/Carbon/UI/Commands/CmdCloseAllWindows", COMBAT_REPORT_LABEL]);
    s.flow.requestWords(["UI/Neocom/NeocomGroup", "UI/Neocom/NeocomGroupName", "UI/Neocom/NeocomGroupNameAbbrev", "UI/Neocom/ButtonGroup", "UI/Neocom/GroupEmpty", "UI/Common/Confirm", "UI/Commands/Cancel"]);
    return neocom;
  }

  $effect(() => {
    if (!neocomHost || !session) return;
    const neocom = createFlightNeocom(session);
    neocomHost.appendChild(neocom.root);
    neocomInst = neocom;
    return () => { neocomInst = null; neocom.root.remove(); neocom.dispose(); };
  });
  let neocomInst = $state<Neocom | null>(null);
  let hyperNetAvailable = $state(false);
  let bountiesAvailable = $state(false);
  setContext("playerBountiesAvailable", () => bountiesAvailable);
  let discoveryAvailable = $state(false);
  $effect(() => {
    const s = session;
    discoveryAvailable = false;
    if (stage !== "game" || !s || !$station?.online?.characterID) return;
    let active = true;
    void s.flow.projectDiscoveryEnabled().then(enabled => {
      if (!active) return;
      discoveryAvailable = enabled;
      if (!enabled) closePlayWindow("projectDiscovery");
    }).catch(() => {});
    return () => { active = false; };
  });
  $effect(() => {
    neocomInst?.setProjectDiscoveryAvailable(discoveryAvailable);
    view?.setProjectDiscoveryAvailable(discoveryAvailable);
  });
  $effect(() => {
    const s = session;
    const pilot = $station?.online?.characterID;
    hyperNetAvailable = false;
    bountiesAvailable = false;
    bountyOffice = null;
    if (stage !== "game" || !s || !pilot) return;
    let revision = 0;
    const stop = s.flow.globalConfigChanged.subscribe(() => {
      const requested = ++revision;
      void s.flow.loadBountyOfficeAvailability().then(available => {
        if (requested !== revision) return;
        bountiesAvailable = available;
        if (!available) bountyOffice = null;
      }).catch(() => {});
      void s.flow.loadHyperNetAvailability().then(available => {
        if (requested !== revision) return;
        hyperNetAvailable = available;
        if (!available) closePlayWindow("hyperNet");
      }).catch(() => {});
    });
    return () => { ++revision; stop(); };
  });
  $effect(() => {
    neocomInst?.setHyperNetAvailable(hyperNetAvailable);
    view?.setHyperNetAvailable(hyperNetAvailable);
    neocomInst?.setBountyOfficeAvailable(bountiesAvailable);
    view?.setBountyOfficeAvailable(bountiesAvailable);
  });
  const chatStore = $derived(session?.store.chat);
  const chatConversations = $derived(session?.flow.conversations.state);
  const chatActivity = $derived(session?.flow.conversations.activity);
  const chatHighlight = $derived(chatWordPattern($chatActivity?.filters.highlightWords ?? []));
  const chatTracking = new WeakMap<Session, { pilot: number; observe: ReturnType<typeof createChatUnread> }>();
  let chatUnread = $state.raw<ReadonlySet<string>>(new Set());
  $effect(() => {
    const pilot = $station?.online?.characterID;
    const chat = $chatStore, conversations = $chatConversations;
    const stackShown = wins.some(win => win.id === "chat" && !win.minimized);
    const activity = $chatActivity;
    if (!session || !pilot || !chat || !conversations || !activity) {
      const unread = new Set<string>();
      chatUnread = unread;
      neocomInst?.setChatUnread(unread, stackShown);
      return;
    }
    let track = chatTracking.get(session);
    if (track?.pilot !== pilot) {
      track = { pilot, observe: createChatUnread() };
      chatTracking.set(session, track);
    }
    const rooms = new Map([["local", chat.local], ["corp", chat.corp]]);
    for (const room of conversations.rooms) rooms.set(room.channel, room.state);
    const displayed = stackShown ? conversations.active ?? chat.activeChannel : null;
    const unread = track.observe(rooms, pilot, displayed, activity.disabled, chatHighlight);
    chatUnread = unread;
    neocomInst?.setChatUnread(unread, stackShown);
  });
  const WALLET_BALANCE_LABEL = "Tooltips/Neocom/Balance";
  const CORPORATION_BALANCE_LABEL = "Tooltips/Neocom/CorporationBalance";
  const WALLET_CREDIT_LABEL = "Tooltips/Neocom/WalletCredit";
  const WALLET_DEBIT_LABEL = "Tooltips/Neocom/WalletDebit";
  const PLEX_BALANCE_LABEL = "Tooltips/Neocom/PLEXBalance";
  const PLEX_BLINK_LABEL = "UI/Neocom/Blink/PlexBalanceChanged";
  const LP_BLINK_LABEL = "UI/Neocom/Blink/LoyaltyPointsChanged";
  const LP_BALANCE_LABEL = "Tooltips/Neocom/LoyaltyPointBalance";
  const LP_AMOUNT_LABEL = "UI/LPStore/AmountLP";
  const EVERMARK_AMOUNT_LABEL = "UI/Common/NumEverMarksShort";
  const PARAGON_CORPORATION_ID = 1000419;
  const WALLET_BLINKS = {
    personalIsk: ["notifyAccountChange", "UI/Neocom/Blink/ISKBalanceChanged", "Your ISK balance has changed"],
    corporationIsk: ["notifyAccountChangeCorp", "UI/Neocom/Blink/CorpISKBalanceChanged", "Corp ISK balance changed"],
    personalShares: ["notifyShareChange", "UI/Neocom/Blink/SharesChanged", "Your shares have changed"],
    corporationShares: ["notifyShareChangeCorp", "UI/Neocom/Blink/CorpSharesChanged", "Corp shares have changed"],
    corporationBill: ["notifyBillChange", "UI/Neocom/Blink/NewBillReceived", "New Corp Bill received"],
  } as const;
  const readWalletTip: NonNullable<Neocom["walletTip"]> = async () => {
    const currentSession = session;
    const pilot = currentSession?.store.station.get().online;
    if (!currentSession || !pilot) return [];
    const { flow, store } = currentSession;
    const key = pilot.corpAccountKey ?? null;
    const canReadCorp = key !== null && canReceiveCorporationWealth(pilot.corpRole, key);
    const [personal, corporation] = await Promise.all([
      flow.pilotWealth().catch(() => null),
      canReadCorp ? flow.cachedCorporationWealth(key).catch(() => null) : null,
    ]);
    const current = store.station.get().online;
    if (session !== currentSession || current?.characterID !== pilot.characterID) return [];
    const templates = store.words.get().templates;
    const words = (label: string, fallback: string) => plainText(templates[label] ?? "") || fallback;
    const showCents = walletShowsCents(current.characterID);
    const format = (amount: number) => showCents ? formatWalletCents(amount) : formatWholeIsk(String(amount), "round");
    const rows = [];
    if (personal !== null) rows.push({ label: words(WALLET_BALANCE_LABEL, "ISK Balance"), value: format(personal) });
    if (corporation !== null && current.corporationID === pilot.corporationID && current.corpAccountKey === key &&
        canReceiveCorporationWealth(current.corpRole, key)) {
      rows.push({ label: words(CORPORATION_BALANCE_LABEL, "Corporation Balance"), value: format(corporation) });
    }
    return rows;
  };
  $effect(() => {
    session?.flow.requestWords([WALLET_BALANCE_LABEL, CORPORATION_BALANCE_LABEL, WALLET_CREDIT_LABEL, WALLET_DEBIT_LABEL,
      PLEX_BALANCE_LABEL, PLEX_BLINK_LABEL, LP_BLINK_LABEL, LP_BALANCE_LABEL, LP_AMOUNT_LABEL, EVERMARK_AMOUNT_LABEL,
      ...Object.values(WALLET_BLINKS).map(([, label]) => label)]);
    if (neocomInst) neocomInst.walletTip = readWalletTip;
  });
  function showWalletBalance(current: Session, change: WalletBalanceChange): void {
    const templates = current.store.words.get().templates;
    const word = (label: string, fallback: string) => plainText(templates[label] ?? "") || fallback;
    const update = {
      ...change,
      creditLabel: word(WALLET_CREDIT_LABEL, "Credit"),
      debitLabel: word(WALLET_DEBIT_LABEL, "Debit"),
    };
    if (docked) neocomInst?.walletBalanceUpdate(update);
    else view?.neocomWalletBalanceUpdate(update);
  }
  $effect(() => {
    const current = session;
    if (!current) return;
    const updates = current.flow.walletBlink;
    let previous = updates.get();
    return updates.subscribe((change) => {
      if (previous === change) return;
      previous = change;
      if (!change || stage !== "game" || current.store.station.get().online?.characterID !== change.characterID) return;
      const [setting, label, fallback] = WALLET_BLINKS[change.kind];
      if (!walletSetting(change.characterID, setting)) return;
      const hint = plainText(current.store.words.get().templates[label] ?? "") || fallback;
      if (docked) neocomInst?.blink("wallet", hint);
      else view?.neocomBlink("wallet", hint);
    });
  });
  // ImplantPluggedIn and BoosterConsumed are client notifications. Restoring
  // an existing dose or removing an implant must not replay the success toast.
  $effect(() => {
    const current = session;
    if (!current) return;
    const events = current.flow.augmentationUsed;
    let last = events.get();
    current.flow.requestWords(["Notifications/NotificationNames/ImplantPluggedIn", "Notifications/ImplantPluggedIn",
      "Notifications/NotificationNames/BoosterConsumed", "Notifications/BoosterConsumed"]);
    return events.subscribe(event => {
      if (!event || last === event) return;
      last = event;
      const { typeID, slot, kind } = event;
      const templates = current.store.words.get().templates;
      const name = resolvedName(current.store.names.get().resolved, "type", typeID, kind === "booster" ? "Booster" : "Implant");
      const key = kind === "booster" ? "BoosterConsumed" : "ImplantPluggedIn";
      const title = plainText(templates["Notifications/NotificationNames/" + key] || (kind === "booster" ? "Booster consumed" : "Implant plugged in"));
      const format = templates["Notifications/" + key];
      const detail = format ? plainText(formatTemplate(format, { typeID, slotNum: slot }, { nameOf: () => name })) : name + " · Slot " + slot;
      raiseClientNotification({ typeID: kind === "booster" ? 1101 : 1100, title, detail,
        action: () => {
          if (current !== session) return;
          requestSheetPanel("implants");
          open("characterSheet", true);
          activeWinKey = "characterSheet";
        },
      });
    });
  });

  // contracts.ContractNotify (contracts.py 269 to 282) ends with self.Blink: the Neocom's contracts button blinks with
  // UI/Contracts/ContractsWindow/ContractsRequireAttention; OnContractAssigned (228 to 237) first raises
  // DispatchAssignedNotification - notificationTypeContractAssigned 1006, ContractAssignedFormatter: subject
  // UI/Contracts/ContractsWindow/Contracts, subtext ContractAssignedToYou (one contract).
  $effect(() => {
    const current = session;
    if (!current) return;
    const messages = current.flow.contractMessages;
    let seen = messages.get().at(-1) ?? null;
    current.flow.requestWords(["UI/Contracts/ContractsWindow/ContractsRequireAttention", "UI/Contracts/ContractsWindow/Contracts", "UI/Contracts/ContractsWindow/ContractAssignedToYou"]);
    return messages.subscribe((list) => {
      const last = list.at(-1) ?? null;
      if (!last || last === seen) return;
      seen = last;
      const t = current.store.words.get().templates;
      const say = (label: string, own: string) => (typeof t[label] === "string" ? plainText(String(t[label])) : "") || own;
      if (last.label === "UI/Contracts/ContractsService/ContractMessageAssigned") {
        raiseClientNotification({ typeID: 1006, title: say("UI/Contracts/ContractsWindow/Contracts", "Contracts"),
          detail: say("UI/Contracts/ContractsWindow/ContractAssignedToYou", "A contract has been assigned to you"), tab: "contracts", action: () => showContract(last.contract.contractID) });
      }
      const hint = say("UI/Contracts/ContractsWindow/ContractsRequireAttention", "Contracts require attention");
      if (docked) neocomInst?.blink("contracts", hint);
      else view?.neocomBlink("contracts", hint);
    });
  });
  // OnContractAccepted (contracts.py 244 to 247): DispatchAcceptedNotication - notificationTypeContractAccepted 1008,
  // ContractAcceptedFormatter: subject UI/Contracts/ContractsWindow/Contracts, subtext Notifications/NotificationNames/ContractAccepted.
  $effect(() => {
    const current = session;
    if (!current) return;
    const accepted = current.flow.contractAccepted;
    let seen = accepted.get()?.n ?? 0;
    current.flow.requestWords(["Notifications/NotificationNames/ContractAccepted"]);
    return accepted.subscribe((a) => {
      if (!a || a.n === seen) return;
      seen = a.n;
      const t = current.store.words.get().templates;
      const say = (label: string, own: string) => (typeof t[label] === "string" ? plainText(String(t[label])) : "") || own;
      raiseClientNotification({ typeID: 1008, title: say("UI/Contracts/ContractsWindow/Contracts", "Contracts"), detail: say("Notifications/NotificationNames/ContractAccepted", "Contract accepted"), tab: "contracts", action: () => showContract(a.contractID) });
    });
  });
  // contracts.OnNotificationUiReady -> NeocomBlink (191 to 207), once a pilot is in: GetLoginInfo's assignedToMe whose
  // issuer is not ignored raise 1006 (ContractAssignedToYou for one, ContractsAssignedToYou otherwise) and its
  // needsAttention 1007 (ContractNeedsAttentionFormatter: ContractNeedsAttention for one, ContractsNeedAttention otherwise).
  const contractLoginDone = new Set<number>();
  $effect(() => {
    const current = session;
    if (!current || stage !== "game") return;
    return current.store.station.subscribe((st) => {
      const characterID = st.online?.characterID ?? null;
      if (!characterID || contractLoginDone.has(characterID)) return;
      contractLoginDone.add(characterID);
      contractLoginPass(current);
    });
  });
  function contractLoginPass(current: NonNullable<typeof session>): void {
    const labels = ["UI/Contracts/ContractsWindow/Contracts", "UI/Contracts/ContractsWindow/ContractAssignedToYou", "UI/Contracts/ContractsService/ContractsAssignedToYou",
      "UI/Contracts/ContractsWindow/ContractNeedsAttention", "UI/Contracts/ContractsService/ContractsNeedAttention"];
    current.flow.requestWords(labels);
    void current.flow.contractLoginInfo().then((info) => {
      let ignored: unknown = [];
      try { ignored = JSON.parse(localStorage.getItem(`companion.user.${current.store.session.get().accountID ?? 0}.contracts_ignorelist`) ?? "[]"); } catch { /* none */ }
      const ignore = new Set(Array.isArray(ignored) ? ignored : []);
      const assigned = info.assignedToMe.filter((c) => !ignore.has(c.issuerID)).length;
      const t = current.store.words.get().templates;
      const say = (label: string, own: string, args: Record<string, number> = {}) =>
        (typeof t[label] === "string" ? plainText(formatTemplate(String(t[label]), args, { nameOf: () => "" })) : "") || own;
      const title = say("UI/Contracts/ContractsWindow/Contracts", "Contracts");
      const assignedIDs = info.assignedToMe.filter((c) => !ignore.has(c.issuerID)).map((c) => c.contractID);
      // notificationCenter (333 to 350): one contract opens it (ShowContract); more, the assigned search (ShowAssignedTo)
      // or My Contracts outstanding (ShowContracts(status=0, forCorp) - forCorp the first row's second column)
      if (assigned > 0) raiseClientNotification({ typeID: 1006, title, tab: "contracts", action: assigned === 1 ? () => showContract(assignedIDs[0]!) : () => showAssignedTo(), detail: assigned === 1
        ? say("UI/Contracts/ContractsWindow/ContractAssignedToYou", "A contract has been assigned to you")
        : say("UI/Contracts/ContractsService/ContractsAssignedToYou", `${assigned} contracts have been assigned to you`, { numContracts: assigned }) });
      const attention = info.needsAttention.length;
      const firstAttention = info.needsAttention[0];
      if (attention > 0) raiseClientNotification({ typeID: 1007, title, tab: "contracts", action: attention === 1 ? () => showContract(firstAttention!.contractID) : () => showMyContracts("outstanding", !!firstAttention?.second), detail: attention === 1
        ? say("UI/Contracts/ContractsWindow/ContractNeedsAttention", "A contract needs attention")
        : say("UI/Contracts/ContractsService/ContractsNeedAttention", `${attention} contracts need attention`, { numContracts: attention }) });
    }).catch(() => {});
  }
  $effect(() => {
    const current = session;
    if (!current) return;
    const changes = current.flow.personalWalletChanged;
    let previous = changes.get();
    return changes.subscribe((change) => {
      if (previous === change) return;
      previous = change;
      if (!change || stage !== "game" || current.store.station.get().online?.characterID !== change.characterID) return;
      const magnitude = Math.abs(change.difference);
      if (magnitude < 1 || magnitude < walletSetting(change.characterID, "iskNotifyThreshold") ||
          !walletSetting(change.characterID, "walletShowBalanceUpdates")) return;
      const balanceLabel = plainText(current.store.words.get().templates[WALLET_BALANCE_LABEL] ?? "") || "ISK Balance";
      showWalletBalance(current, { ...change, currency: "ISK", balanceLabel });
    });
  });
  $effect(() => {
    const current = session;
    if (!current) return;
    const notices = current.flow.gatewayNotices;
    let previous = notices.get();
    return notices.subscribe((notice) => {
      if (previous === notice) return;
      previous = notice;
      if (notice?.typeName !== PLEX_WALLET_NOTICE || stage !== "game") return;
      const pilot = current.store.station.get().online;
      const change = decodePlexWalletNotice(notice.payload);
      if (!pilot || !change) return;
      if (walletSetting(pilot.characterID, "notifyPlexBalanceChange")) {
        const hint = plainText(current.store.words.get().templates[PLEX_BLINK_LABEL] ?? "") || "Your PLEX balance has changed";
        if (docked) neocomInst?.blink("wallet", hint);
        else view?.neocomBlink("wallet", hint);
      }
      if (change.difference !== 0 && walletSetting(pilot.characterID, "walletShowBalanceUpdates") &&
          !wins.some(win => win.id === "newEdenStore" && !win.minimized)) {
        const balanceLabel = plainText(current.store.words.get().templates[PLEX_BALANCE_LABEL] ?? "") || "PLEX Balance";
        showWalletBalance(current, { ...change, currency: "PLEX", balanceLabel });
      }
    });
  });
  $effect(() => {
    const current = session;
    if (!current) return;
    const changes = current.flow.walletLpChanged;
    let previous = changes.get();
    let pending = Promise.resolve();
    return changes.subscribe((change) => {
      if (previous === change) return;
      previous = change;
      if (!change || stage !== "game" || !walletSetting(change.characterID, "walletShowLpUpdates")) return;
      const { characterID, issuerID, before, after } = change;
      const difference = before === null || after === null ? 0 : after - before;
      const magnitude = Math.abs(difference);
      const showPopup = magnitude >= 1 && magnitude >= walletSetting(characterID, "iskNotifyThreshold") &&
        walletSetting(characterID, "walletShowBalanceUpdates");
      pending = pending.then(async () => {
        await current.flow.resolveNamesNow([{ kind: "corporation", id: issuerID }]).catch(() => {});
        if (session !== current || stage !== "game" || current.store.station.get().online?.characterID !== characterID) return;
        const corporationName = resolvedName(current.store.names.get().resolved, "corporation", issuerID, "Corporation");
        const templates = current.store.words.get().templates;
        const word = (label: string, args: Record<string, string | number>, fallback: string) => {
          const template = templates[label];
          return template ? plainText(formatTemplate(template, args, { nameOf: () => corporationName })) || fallback : fallback;
        };
        const hint = word(LP_BLINK_LABEL, { corpID: issuerID }, `Your Loyalty Point balance with ${corporationName} has changed`);
        if (docked) neocomInst?.blink("wallet", hint);
        else view?.neocomBlink("wallet", hint);
        if (showPopup && after !== null) {
          const evermarks = issuerID === PARAGON_CORPORATION_ID;
          const format = (value: number) => {
            const amount = Math.trunc(value);
            const grouped = amount.toLocaleString("en-US");
            return evermarks ? word(EVERMARK_AMOUNT_LABEL, { quantity: amount }, `${grouped} EM`)
              : word(LP_AMOUNT_LABEL, { lpAmount: grouped }, `${grouped} LP`);
          };
          const balanceLabel = word(LP_BALANCE_LABEL, { corporationName }, `${corporationName} Balance`);
          showWalletBalance(current, { currency: "LP", issuerID, balance: after, difference, balanceLabel, format });
        }
      }).catch(() => {});
    });
  });
  // ButtonSkillsTooltipPanel's training rows: the queue's head (skillqueue.SkillInTraining), its name and next level in
  // Roman, the time left (GetTimeLeftToTrainText: FormatTimeIntervalShortWritten from day to hour over a day, minute over
  // an hour, second below), its SkillBar (the trained levels CC, the one in training (0.653, 0.753, 0.784) - g309) and
  // its description
  $effect(() => {
    const s = session, nc = neocomInst;
    if (!s) return;
    const ROMAN = ["", "I", "II", "III", "IV", "V"];
    const read = async () => {
      // (the queue not read yet - a hover right after the page loads - read now, as the client has it at hand)
      if (s.store.skills.get().queue === null) await s.flow.loadSkills().catch(() => {});
      const sk = s.store.skills.get();
      const head = sk.queue?.active ? sk.queue.entries[0] : undefined;
      if (!head || head.endTimeMs === null) return null;
      const facts = await s.flow.typeFacts([head.typeID]).catch(() => null);
      const descriptionID = facts?.get(head.typeID)?.descriptionID ?? null;
      const labels = ["UI/Neocom/SkillInTraining", "UI/Neocom/TrackedSkillPlanProgress", "UI/SkillPlan/Completed", ...INTERVAL_WORD_LABELS, ...(descriptionID ? [`#${descriptionID}`] : [])];
      s.flow.requestWords(labels);
      for (let i = 0; i < 15 && labels.some((l) => s.store.words.get().templates[l] === undefined); i += 1) await new Promise((r) => setTimeout(r, 100));
      const t = s.store.words.get().templates;
      const row = sk.skills?.find((r) => r.typeID === head.typeID);
      const trained = row?.level ?? head.toLevel - 1;
      const boxes = [1, 2, 3, 4, 5].map((l) => (l <= trained ? "rgb(204, 204, 204)" : l === head.toLevel ? "rgb(167, 192, 200)" : "transparent"));
      const name = `${typeNames[String(head.typeID)]?.[0] ?? row?.name ?? ""} ${ROMAN[head.toLevel] ?? head.toLevel}`;
      const end = head.endTimeMs;
      const timeLeft = () => {
        const ms = Math.max(0, end - (Date.now() + s.store.skills.get().clockOffsetMs));
        const showTo = ms > 86400000 ? "hour" : ms > 3600000 ? "minute" : "second";
        return shortWrittenInterval(BigInt(Math.round(ms)) * 10_000n, s.store.words.get().templates, "day", showTo) ?? "";
      };
      const desc = descriptionID ? t[`#${descriptionID}`] : null;
      // AddSkillPlan with the tracked plan: its GetProgressRatio / GetInTrainingRatio and GetTotalTrainingTimeLeftText
      // (the tracked plan as the Skills poll keeps it, else read now)
      // (and the kept one read again behind it, for the next hover after a plan tracked elsewhere)
      if (trackedPlanKept) void s.flow.personalSkillPlans().then((r) => { if (r) trackedPlanKept = r.plans.find((p) => p.id === r.trackedID) ?? null; }).catch(() => {});
      const plans = trackedPlanKept ? null : await s.flow.personalSkillPlans().catch(() => null);
      const tracked = trackedPlanKept ?? plans?.plans.find((p) => p.id === plans.trackedID) ?? null;
      // its milestones (SkillPlanProgressIndicator.ReconstructMilestones), each one's ratios as the plan's are reckoned
      const milestoneRead = tracked ? await s.flow.skillPlanMilestones(tracked).catch(() => null) : null;
      const shown = (milestoneRead?.milestones ?? []).slice(0, 5);
      const milestoneProgress = shown.length ? await s.flow.skillLevelsProgress(shown.map((m) => m.needs)).catch(() => null) : null;
      const milestones = shown.map((m, i) => {
        const p = milestoneProgress?.[i];
        const now = p?.progress ? planProgressAt(p.progress, Date.now() + s.store.skills.get().clockOffsetMs) : null;
        return { subType: m.subType, completed: p?.completed ?? m.completed, progress: now?.progress ?? 0, inTraining: now?.inTraining ?? 0 };
      });
      const readAt = Date.now();
      const plan = tracked?.progress ? {
        header: plainText(String(s.store.words.get().templates["UI/Neocom/TrackedSkillPlanProgress"] ?? "Tracked Skill Plan Progress")),
        ...(() => { const now = planProgressAt(tracked.progress!, Date.now() + s.store.skills.get().clockOffsetMs); return { progress: now.progress, inTraining: now.inTraining }; })(),
        completed: tracked.completed,
        milestones,
        time: () => {
          // GetTotalTrainingTimeLeftText: a completed plan's UI/SkillPlan/Completed
          if (tracked.completed) return plainText(String(s.store.words.get().templates["UI/SkillPlan/Completed"] ?? ""));
          if (tracked.trainingTicks === null) return "";
          const ticks = Math.max(0, tracked.trainingTicks - (Date.now() - readAt) * 10_000);
          return shortWrittenInterval(BigInt(Math.round(ticks)), s.store.words.get().templates, "day", timeLeftShowTo(ticks)) ?? "";
        },
      } : null;
      return { plan, header: plainText(String(t["UI/Neocom/SkillInTraining"] ?? "Skill in Training")), name, timeLeft, description: typeof desc === "string" ? plainText(desc) : "", boxes };
    };
    if (nc) nc.skillTip = read;
    skillTipRead = read;
    view?.neocomSkillTip(read);
  });
  /** (handed to the space view's Neocom by the Skills poll, the view being made after this) */
  let skillTipRead: Neocom["skillTip"] = null;
  // BtnDataNodeAchievements.update_badge: get_unclaimed_rewards_count() > 0 makes the Achievements button important with
  // UI/Neocom/UnclaimedRewards ("You have unclaimed rewards", the live client g290). The page has no milestone signals:
  // read at entry and each minute.
  $effect(() => {
    const s = session;
    if (!s || stage !== "game") return;
    let active = true;
    const check = () => {
      void s.flow.achievementRewards().then((r) => {
        if (!active) return;
        const has = r.length > 0;
        const hint = has ? (plainText(s.store.words.get().templates["UI/Neocom/UnclaimedRewards"] ?? "") || "You have unclaimed rewards") : null;
        neocomInst?.setUnseen("achievements", hint);
        view?.neocomUnseen("achievements", hint);
      }).catch(() => {});
    };
    const first = setTimeout(check, 4000);
    const t = setInterval(check, 60000);
    return () => { active = false; clearTimeout(first); clearInterval(t); };
  });
  // loginRewards/neocomBtn.RewardsBtnData.GetItemCount: len(loginCampaignService.get_rewards_available()) - the
  // campaigns with a reward to claim now; important while there are any, the hint UI/Neocom/UnseenItemsHint ("1 Unseen
  // Item", g293), ButtonReward blinking as one comes (can_claim_now). The page counts the daily campaign
  // (canClaimNow) and the seasonal one (seasonalClaimable) as its Daily Login Rewards window does; read at entry and
  // each minute. characterSelection._ShouldOpenRewardsWindow: a gift to claim as the pilot comes in opens the window, where
  // its Show Daily Gifts on log in is ticked.
  $effect(() => {
    const s = session;
    // Account sign-in also creates a session. The campaign RPCs need the selected pilot.
    if (!s || stage !== "game") return;
    let active = true;
    let entering = true;
    const check = () => {
      void s.flow.loadLoginRewards().then(() => {
        if (!active) return;
        const r = s.store.loginRewards.get();
        const now = Date.now();
        const n = (r.campaign !== null && canClaimNow(r.campaign, now) ? 1 : 0)
          + (r.seasonal !== null && seasonalClaimable(r.seasonal.active, r.seasonal.history, now) ? 1 : 0);
        const t = s.store.words.get().templates["UI/Neocom/UnseenItemsHint"];
        const hint = n > 0 ? (typeof t === "string" ? plainText(formatTemplate(t, { numItems: n }, { nameOf: () => "" })) : `${n} Unseen Item${n === 1 ? "" : "s"}`) : null;
        neocomInst?.setUnseen("loginRewards", hint, n);
        view?.neocomUnseen("loginRewards", hint, n);
        if (entering && n > 0 && opensRewardsOnLogin()) {
          open("loginRewards");
          // (once it is drawn: a window's place is measured over those on the page)
          void tick().then(() => { if (askedAtEntry !== null) raiseApp(askedAtEntry); });
        }
        entering = false;
      }).catch(() => { if (entering) { clearTimeout(first); first = setTimeout(check, 3000); } });
    };
    let first = setTimeout(check, 1000);
    const t = setInterval(check, 60000);
    return () => { active = entering = false; clearTimeout(first); clearInterval(t); };
  });
  // characterSelection.__Confirm: the chosen character's GetUnreaddMailCount above 0 -> mailSvc.CheckNewMessages_thread
  // (3 s on, once in the game) -> BlinkNeocomIfNeeded: neocom.Blink('mail', NewMailReceived) - once per session here
  let loginMailBlinked = false;
  $effect(() => {
    const s = session;
    if (!s || loginMailBlinked) return;
    // from 3 s on, each second until the character's row is known (it can come after the session), for 30 s at most
    let tries = 0;
    const t = setInterval(() => {
      if (++tries < 3) return;
      const c = s.store.character.get();
      const me = c.characters.find((x) => x.characterID === c.selectedCharacterID);
      // the Neocom (the space view's or the lobby's) there too - view is not reactive, so it is looked at here
      if (!me || (!neocomInst && !view)) { if (tries > 30) clearInterval(t); return; }
      clearInterval(t);
      loginMailBlinked = true;
      if (!me.unreadMailCount || me.unreadMailCount <= 0) return;
      const hint = plainText(s.store.words.get().templates["UI/Neocom/Blink/NewMailReceived"] ?? "") || "New mail received";
      neocomInst?.blink("mail", hint);
      view?.neocomBlink("mail", hint);
    }, 1000);
    return () => clearInterval(t);
  });
  // mailSvc.OnMailSent -> OnNewMailReceived: neocom.Blink('mail', UI/Neocom/Blink/NewMailReceived) for a mail that is
  // not the pilot's own (the live client words it "New mail received"). Subscribed untracked (the callback runs at once).
  const escalationBlinkLabel = "UI/Neocom/Blink/NewEscalationMissionAvailable";
  $effect(() => {
    const s = session;
    if (!s) return;
    s.flow.requestWords([escalationBlinkLabel]);
    return untrack(() => {
      const seen = new WeakSet<object>();
      let first = true;
      return s.store.live.subscribe((l) => {
        for (const n of l.notifications) {
          if (seen.has(n)) continue;
          seen.add(n);
          if (first || !Array.isArray(n.args)) continue;
          if (n.method === "OnEscalatingPathMessage" && (unwrapLong(n.args[0]) ?? 0n) > 0n &&
              stage === "game" && s.store.station.get().online) {
            const hint = plainText(s.store.words.get().templates[escalationBlinkLabel] ?? "") || "New Escalation mission available";
            neocomInst?.blink("agency", hint);
            view?.neocomBlink("agency", hint);
          }
          if (n.method !== "OnMailSent") continue;
          const delivered = decodeSentMail(n.args, s.store.station.get().online?.characterID);
          if (!delivered || delivered.status.read) continue;
          const hint = plainText(s.store.words.get().templates["UI/Neocom/Blink/NewMailReceived"] ?? "") || "New mail received";
          neocomInst?.blink("mail", hint);
          view?.neocomBlink("mail", hint);
        }
        first = false;
      });
    });
  });
  const orderBlinkLabel = "UI/Neocom/Blink/MarketOrdersChanged";
  $effect(() => {
    const s = session;
    if (!s) return;
    return untrack(() => {
      s.flow.requestWords([orderBlinkLabel]);
      // (on the flight and on the station both: docking, the flight says docked before the station names where)
      const retrack = () => {
        const dockedNow = deriveDocked(s.store.flight.get().status ?? null, s.store.station.get().online ?? null);
        const ship = s.store.space.get().snapshot?.ship?.itemID ?? s.store.flight.get().status?.shipID ?? null;
        // _get_current_inventory: the station (or structure) docked in, else the ship flown
        const online = s.store.station.get().online;
        const dockedAt = dockedNow ? (online?.stationID ?? online?.structureID ?? null) : null;
        trackStorage(!online ? null : dockedAt !== null ? { kind: "station", id: dockedAt, characterID: online.characterID } :
          ship !== null && !dockedNow ? { kind: "ship", id: ship, characterID: online.characterID } : null);
      };
      const offFlight = s.store.flight.subscribe(retrack);
      const offStation = s.store.station.subscribe(retrack);
      const offInventory = s.store.inventory.subscribe(reconcileBadges);
      const offTrack = () => { offFlight(); offStation(); offInventory(); trackStorage(null); };
      const seen = new WeakSet<object>();
      let first = true;
      const offLive = s.store.live.subscribe((l) => {
        for (const n of l.notifications) {
          if (seen.has(n)) continue;
          seen.add(n);
          if (first || !Array.isArray(n.args)) continue;
          const pilot = s.store.station.get().online;
          if (!pilot) continue;
          if (n.method === "OnOwnOrdersChanged" && includesStandingOrder(n.args[0])) {
            const hint = plainText(s.store.words.get().templates[orderBlinkLabel] ?? "") || "Your market orders have changed";
            neocomInst?.blink("marketorders", hint);
            view?.neocomBlink("marketorders", hint);
          }
          if (n.method === "OnMarketItemReceived") {
            const here = deriveDocked(s.store.flight.get().status ?? null, pilot) ? pilot.stationID ?? pilot.structureID ?? null : null;
            void marketItemReceived(n.args, pilot.characterID, here, s.flow).catch(() => {});
          }
          if (n.method !== "OnItemChange" && n.method !== "OnItemsChanged") continue;
          const open = storeGet(inventoryWindowsOpen) > 0;
          const charID = pilot.characterID;
          const [items, change] = n.args as unknown[];
          const list = n.method === "OnItemChange" ? [items] : isListValue(items) ? items.items : Array.isArray(items) ? items : [];
          const shipID = s.store.flight.get().status?.shipID ?? null;
          for (const it of list) badgeItemChanged(it, change, open, charID, shipID);
        }
        first = false;
      });
      const offUnseen = unseenItems.subscribe((ids) => {
        const t = s.store.words.get().templates["UI/Neocom/UnseenItemsHint"];
        const hint = ids.length > 0 ? (typeof t === "string" ? plainText(formatTemplate(t, { numItems: ids.length }, { nameOf: () => "" })) : `${ids.length} Unseen Item${ids.length === 1 ? "" : "s"}`) : null;
        neocomInst?.setUnseen("inventory", hint, ids.length);
        view?.neocomUnseen("inventory", hint, ids.length);
      });
      return () => { offTrack(); offLive(); offUnseen(); };
    });
  });
  // eveCalendarsvc.OnNewCalendarEvent: another's event still to come in this month or the next (IsInNextEventsWindow)
  // -> neocom.Blink('calendar', UI/Neocom/Blink/NewCalendarEvent); OnEditCalendarEvent with its time moved, another's,
  // still to come there -> UI/Neocom/Blink/CalendarEventModified (the client also asks that the pilot's reply was not
  // a decline - the page keeps no replies here, so it blinks for any)
  $effect(() => {
    const s = session;
    if (!s) return;
    return untrack(() => {
      const seen = new WeakSet<object>();
      let first = true;
      const msOf = (v: unknown): number => { const raw = v !== null && typeof v === "object" && "value" in v ? (v as { value: unknown }).value : v; try { return Number(BigInt(String(raw)) - 116444736000000000n) / 10000; } catch { return NaN; } };
      const inWindow = (ms: number): boolean => {
        const now = new Date(), d = new Date(ms);
        const months = (d.getUTCFullYear() - now.getUTCFullYear()) * 12 + d.getUTCMonth() - now.getUTCMonth();
        return months === 0 || months === 1;
      };
      return s.store.live.subscribe((l) => {
        for (const n of l.notifications) {
          if (seen.has(n)) continue;
          seen.add(n);
          if (first || !Array.isArray(n.args) || (n.method !== "OnNewCalendarEvent" && n.method !== "OnEditCalendarEvent")) continue;
          const a = n.args as unknown[];
          const owner = Number(a[1]);
          if (owner === s.store.station.get().online?.characterID) continue;
          const edit = n.method === "OnEditCalendarEvent";
          const when = msOf(edit ? a[3] : a[2]);
          if (edit && msOf(a[2]) === msOf(a[3])) continue;
          if (!(when > Date.now()) || !inWindow(when)) continue;
          const label = edit ? "UI/Neocom/Blink/CalendarEventModified" : "UI/Neocom/Blink/NewCalendarEvent";
          const hint = plainText(s.store.words.get().templates[label] ?? "") || (edit ? "Calendar event modified" : "New calendar event");
          neocomInst?.blink("calendar", hint);
          view?.neocomBlink("calendar", hint);
        }
        first = false;
      });
    });
  });
  /** The tracked skill plan as the Skills poll last read it (GetSkillPlanSvc().GetTrackedSkillPlan). */
  let trackedPlanKept: PersonalSkillPlanEntry | null = null;
  const SKILL_DONE = "UI/CharacterSheet/CharacterSheetWindow/SkillTabs/SkillTrainingComplete", SKILL_LEVEL = "UI/SkillQueue/Skills/SkillNameAndLevel", SKILL_COUNT = "UI/SkillQueue/Skills/NumberOfSkills";
  // skillsvc.OnServerSkillsChanged: a level trained (a skill's trainedSkillLevel above the one held) - msg_SkillTrained_play
  // and OnSkillLevelsTrained, the Skills button's completion animation
  $effect(() => {
    const s = session;
    if (!s) return;
    // TriggerSkillsTrainedNotification: '<SkillTrainingComplete> - <the skill and level>' (more than one level:
    // NumberOfSkills), a SKILL_NOTIFICATION_NORMAL (1000) whose click opens the character sheet's skills
    const sayTrained = async (levels: readonly (readonly [number, number])[]) => {
      // (at entry the words may not be read yet: asked for and waited on a little, as the client has them at hand)
      s.flow.requestWords([SKILL_DONE, SKILL_LEVEL, SKILL_COUNT]);
      for (let i = 0; i < 30 && [SKILL_DONE, SKILL_LEVEL, SKILL_COUNT].some((l) => s.store.words.get().templates[l] === undefined); i += 1) await new Promise((r) => setTimeout(r, 100));
      const t = s.store.words.get().templates;
      const done = typeof t[SKILL_DONE] === "string" ? plainText(String(t[SKILL_DONE])) : "Skill Training Complete";
      const one = levels.length === 1 ? levels[0]! : null;
      const sub = one
        ? (typeof t[SKILL_LEVEL] === "string" ? plainText(formatTemplate(String(t[SKILL_LEVEL]), { skill: one[0], amount: one[1] }, { nameOf: (kind, id) => (kind === "type" ? typeNames[String(id)]?.[0] ?? "" : "") })) : `${typeNames[String(one[0])]?.[0] ?? ""} ${one[1]}`)
        : (typeof t[SKILL_COUNT] === "string" ? plainText(formatTemplate(String(t[SKILL_COUNT]), { amount: levels.length }, { nameOf: () => "" })) : `${levels.length} skills`);
      raiseClientNotification({ typeID: 1000, title: `${done} - ${sub}`, tab: "skills" });
    };
    const field = (info: unknown, name: string): number => {
      const v = Number(readRowField(info, name));
      if (Number.isFinite(v)) return v;
      const m = new RegExp(`"${name}"\\s*[,:]\\s*(\\d+)`).exec(JSON.stringify(info) ?? "");
      return m ? Number(m[1]) : NaN;
    };
    // skillsvc.OnLogonSkillsTrained(skillInfos, canTrain): the levels trained while away (currentLevel + 1 to skillLevel)
    // - msg_SkillTrained_play and the trained notification (no OnSkillLevelsTrained); and with canTrain,
    // _CheckTriggerNoSkillsInQueueNotification: an empty server queue makes a SKILL_NOTIFICATION_EMPTYQUEUE (1002) of
    // UI/SkillQueue/NoSkillsInQueue. Sent once as the pilot enters, before the page's stream: the flow keeps it
    // (logonSkillsTrained) for whenever this subscribes.
    let logonTaken = 0;
    const offLogon = untrack(() => s.flow.logonSkillsTrained.subscribe((got) => {
      if (!got || got.n <= logonTaken) return;
      logonTaken = got.n;
      const args = got.args;
      const levels: [number, number][] = [];
      for (const [key, info] of readDictPairs(args[0])) {
        const from = field(info, "currentLevel"), to = field(info, "skillLevel");
        if (Number.isFinite(from) && Number.isFinite(to)) for (let lv = from + 1; lv <= to; lv += 1) levels.push([Number(key), lv]);
      }
      if (levels.length) { void playUiEvent("msg_SkillTrained_play"); void sayTrained(levels); }
      if (args[1]) {
        void s.flow.loadSkills().catch(() => {}).then(() => {
          const q = s.store.skills.get().queue;
          if (!q || q.entries.length) return;
          const text = s.store.words.get().templates["UI/SkillQueue/NoSkillsInQueue"];
          raiseClientNotification({ typeID: 1002, title: typeof text === "string" ? plainText(text) : "Skill queue is empty", tab: "skills" });
        });
      }
    }));
    const offLive = untrack(() => {
      const seen = new WeakSet<object>();
      let first = true;
      return s.store.live.subscribe((l) => {
        for (const n of l.notifications) {
          if (seen.has(n)) continue;
          seen.add(n);
          if (first || n.method !== "OnServerSkillsChanged" || !Array.isArray(n.args)) continue;
          const held = new Map((s.store.skills.get().skills ?? []).map((r) => [r.typeID, r.level ?? 0]));
          let trained = false;
          const levels: [number, number][] = [];
          for (const [key, info] of readDictPairs(n.args[0])) {
            const typeID = Number(key);
            const level = Number(readSkillFields(info)?.[1] ?? NaN);
            if (Number.isFinite(level) && held.has(typeID) && level > (held.get(typeID) ?? 0)) {
              trained = true;
              for (let l = (held.get(typeID) ?? 0) + 1; l <= level; l += 1) levels.push([typeID, l]);
            }
          }
          if (!trained) continue;
          void playUiEvent("msg_SkillTrained_play");
          void sayTrained(levels);
          neocomInst?.playSkillCompletion();
          view?.neocomSkillCompleted();
          // skillPlanService.OnSkillLevelsTrained: the tracked plan complete, and one of the levels trained among its
          // requirements -> on_tracked_plan_completed: the Skills button's plan ring plays its completion
          // (the tracked plan as the Skills poll last read it - the client has it at hand - else read now)
          const kept = trackedPlanKept;
          void (kept ? Promise.resolve({ plans: [kept], trackedID: kept.id }) : s.flow.personalSkillPlans()).then((r) => {
            const plan = r?.plans.find((p) => p.id === r.trackedID);
            if (!plan) return;
            const now = new Map(held);
            for (const [typeID, level] of levels) now.set(typeID, Math.max(now.get(typeID) ?? 0, level));
            const required = new Set(plan.requirements.map(([t, l]) => `${t}:${l}`));
            if (planCompleted(plan, (t) => now.get(t) ?? 0) && levels.some(([t, l]) => required.has(`${t}:${l}`))) {
              neocomInst?.playPlanCompletion();
              view?.neocomPlanCompleted();
            }
          }).catch(() => {});
        }
        first = false;
      });
    });
    return () => { offLogon(); offLive(); };
  });
  const combatReportWindows = $derived(session?.flow.combatReportWindows);
  function windowInFront(id: string): boolean {
    const window = windowsEl?.querySelector<HTMLElement>(`[data-win="${id}"]`);
    return Boolean(window && window.style.display !== "none" && Number(window.style.zIndex) >= topZ(window, true));
  }
  function neocomWindow({ id, minimized, minimize, restore, close }: Omit<PreviewInfoWindow, "id" | "label"> & { id: string }) {
    return { id, minimized, toggle: minimized ? restore : minimize,
      click: () => minimized || !windowInFront(id) ? restore() : minimize(), close };
  }
  // the Neocom buttons' indicators: a window there is open, the one in front active (ButtonWindow highlight states)
  $effect(() => {
    const shown = wins.filter((w) => !w.minimized);
    const front = shown.reduce<WinState | null>((top, w) => (top && top.z > w.z ? top : w), null);
    const states = new Map<string, "open" | "active">();
    for (const [id, tab] of Object.entries(NEOCOM_TABS)) {
      const win = wins.find((w) => w.id === tab);
      if (win) states.set(id, win === front ? "active" : "open");
    }
    const neocom = neocomInst, cockpit = view;
    const reports = $combatReportWindows ?? [];
    const previews = previewWindows;
    const secondary = flightPopups.map(({ group, frame: { id, minimized, z } }) => ({ group, id, minimized, z }));
    const sync = () => {
      for (const row of secondary) {
        if (!row.minimized && windowInFront(row.id)) states.set(row.group, "active");
        else if (!states.has(row.group)) states.set(row.group, "open");
      }
      if (reports.length) states.set("killReport", reports.some(report => !report.minimized && windowInFront(report.id)) ? "active" : "open");
      for (const preview of previews) states.set(preview.id, !preview.minimized && windowInFront(preview.id) ? "active" : "open");
      neocom?.setWindowStates(states);
      cockpit?.setNeocomStates(states);
    };
    if (!reports.length && !previews.length && !secondary.length) { sync(); return; }
    let current = true;
    void tick().then(() => { if (current) sync(); });
    return () => { current = false; };
  });
  // the character sheet button's portrait: the pilot's (photo.GetPortrait at 64), as the Selected Item window gets one
  const portraitServer = $derived(session?.flow.imageServer);
  $effect(() => {
    const s = session, nc = neocomInst;
    if (!s || !nc) return;
    s.flow.loadImageServer();
    // ButtonCharacterIcon.UpdateIcon draws the 256 px photo on login and after a new portrait is published.
    const id = $characters?.selectedCharacterID;
    const silhouette = clientTexture(portraitDefaultPath(256));
    nc.setPortrait(id ? portraitUrl($portraitServer ?? null, id, 256) ?? silhouette : null, silhouette);
  });

  // the skills button: the skill queue's head, its gauges again each second (ButtonSkills.UpdateThread)
  $effect(() => {
    const s = session;
    if (!s || stage !== "game") return;
    let active = true;
    // the queue read again every 30 s while it is not known (a read made as the session starts can fail)
    let triedAt = 0;
    // ButtonSkills.UpdateSkillPlanData: the tracked skill plan (GetTrackedSkillPlan), read again each minute; its
    // GetProgressRatio at each paint
    let tracked: PersonalSkillPlanEntry | null = null;
    let describedType: number | null = null;
    let plansAt = 0;
    let slotsAsking = false;
    let slotsPaused = false;
    const paint = () => {
      const sk = s.store.skills.get();
      if (!active || stage !== "game" || !s.store.station.get().online || s.flow.safeLogoff.get()?.completed) return;
      if (sk.queue === null && Date.now() - triedAt > 30000) { triedAt = Date.now(); void s.flow.loadSkills().catch(() => {}); }
      if (Date.now() - plansAt > 60000) {
        plansAt = Date.now();
        void s.flow.personalSkillPlans().then((r) => {
          if (!active) return;
          tracked = r?.plans.find((p) => p.id === r.trackedID) ?? null;
          trackedPlanKept = tracked;
          if (!tracked) plansAt = Date.now() - 50000;
        }).catch(() => {});
      }
      // the skill in training: its description asked for as it starts, for the Skills tooltip (the client has it at hand)
      const headType = sk.queue?.active ? sk.queue.entries[0]?.typeID ?? null : null;
      if (headType !== null && headType !== describedType) {
        describedType = headType;
        void s.flow.typeFacts([headType]).then((m) => { const d = m?.get(headType)?.descriptionID; if (d) s.flow.requestWords([`#${d}`]); }).catch(() => {});
      }
      const state = neocomSkillState(sk);
      // ButtonSkills._GetTexturePath: with nothing training, the pause icon where every training slot of the account is used
      // (skillqueue.IsAllCharacterTrainingSlotsUsed - flow keeps it as the service does); asked one at a time
      if (state !== null && !state.training && !slotsAsking) {
        slotsAsking = true;
        void s.flow.allTrainingSlotsUsed().then((used) => { slotsPaused = used === true; }).catch(() => {}).finally(() => { slotsAsking = false; });
      }
      const paused = state !== null && !state.training && slotsPaused;
      neocomInst?.setSkillsPaused(paused);
      view?.setNeocomSkillsPaused(paused);
      const planRatio = tracked?.progress ? planProgressAt(tracked.progress, Date.now() + sk.clockOffsetMs).progress : null;
      neocomInst?.setSkills(state, planRatio);
      view?.setNeocomSkills(state, planRatio);
      view?.neocomSkillTip(skillTipRead);
    };
    paint();
    const stop = s.store.skills.subscribe(paint);
    const timer = setInterval(paint, 1000);
    return () => { active = false; trackedPlanKept = null; stop(); clearInterval(timer); };
  });

  /** The Neocom's width: a window opens right of it, as the eve-cs mirror's windows never sit on its Neocom. */
  // neocomUtil.GetSideOffset (the Neocom's width on its side - neocom.ts settings): a window opens off it
  const neocomSide = () => { const s = neocomSideOffset(); return s.left + s.right; };
  // Keep Fitting's right-hand tabs and close button reachable when either
  // panel expands or the initial position is already against the right edge.
  function fitLeft(x: number, w: number): number {
    const side = neocomSideOffset(), available = flightDesktopSize().w - w;
    return Math.max(0, Math.min(Math.max(side.left, x), available - side.right));
  }
  /** Window.UpdatePosition: a window at the desktop's left (here anywhere left of the push + 8 - the page's cascade) moves
   *  right by the left push; one at its right edge (or 16 px in) left by the right push. */
  function offNeocom<T extends { x: number; w: number }>(w: T): T {
    const side = neocomSideOffset();
    if (side.left && w.x < side.left + 8) return { ...w, x: w.x + side.left };
    const dw = flightDesktopSize().w;
    if (side.right && w.x + w.w >= dw - 16) return { ...w, x: Math.max(0, w.x - side.right) };
    return w;
  }
  /** The sizes the play page opens these windows at (the eve-cs mirror's, page pixels, title bar included). */
  const FLY_SIZES: Partial<Record<TabID, { w: number; h: number }>> = { drones: { w: 566, h: 216 }, inventory: { w: 600, h: 450 } };
  /**
   * The client's default sizes of the windows the play page opens without a layout of their own: characterSheetWindow
   * 1235 x 768, assetsWindow 550 x 450, locations/window 450 x 450, addressBookWindow 600 x 500, evemail 800 x 600,
   * agencyWnd (AgencyWndNew) 1188 x 694, walletWnd 900 x 600, planetWindow 500 x 500, uilog (logger) 400 x 200.
   */
  const CLIENT_SIZES: Partial<Record<TabID, { w: number; h: number }>> = {
    capitalNavigation: { w: 690, h: 390 },
    shipConfig: { w: 300, h: 400 },
    systemLocations: { w: 382, h: 270 }, fpsMonitor: { w: 360, h: 180 },
    engineTools: { w: 740, h: 250 },
    fleetFormations: { w: 350, h: 250 },
    watchlist: { w: 360, h: 160 },
    newEdenStore: { w: 960, h: 620 },
    projectDiscovery: { w: 1268, h: 726 },
    pvpFilamentEvents: { w: 912, h: 544 },
    omegaUpsell: { w: 960, h: 590 },
    plexCheckout: { w: 660, h: 460 },
    help: { w: 400, h: 275 },
    auraGuidance: { w: 400, h: 500 },
    fittingManagement: { w: 620, h: 600 },
    calculator: { w: 327, h: 340 },
    // the compare tool (compare.TypeCompare 600 x 500) and the route window (autopilotSettings.AutopilotSettings 600 x 450)
    compare: { w: 600, h: 500 }, routeWindow: { w: 600, h: 450 },
    // the redeem window (redeem.window.RedeemWindowDark 760 x 640, its least too; the menu's ToggleRedeemItems opens it at its
    // default place) and the daily login rewards (loginRewardsWnd.DailyLoginRewardsWnd: its 1075 x 680 content in the frame, not resized)
    redeem: { w: 760, h: 640 }, loginRewards: { w: 1111, h: 724 },
    pointerWindow: { w: 500, h: 500 },
    marketOrders: { w: 600, h: 500 },
    channels: { w: 440, h: 560 },
    moonScan: { w: 360, h: 420 },
    characterSheet: { w: 1235, h: 768 }, assets: { w: 550, h: 450 }, locations: { w: 450, h: 450 }, contacts: { w: 600, h: 500 },
    mail: { w: 800, h: 600 }, finder: { w: 1188, h: 694 }, wallet: { w: 900, h: 600 }, planets: { w: 500, h: 500 }, log: { w: 400, h: 200 },
    notepad: { w: 400, h: 300 }, calendar: { w: 580, h: 400 }, jobBoard: { w: 720, h: 960 }, journal: { w: 525, h: 300 }, paintTool: { w: 1030, h: 650 }, locationSearch: { w: 340, h: 400 }, searchResults: { w: 340, h: 400 }, achievements: { w: 1040, h: 825 },
    mercenaryDens: { w: 900, h: 572 },
    shipSkinr: { w: 1024, h: 700 },
    hyperNet: { w: 1024, h: 720 },
    fleetComposition: { w: 680, h: 420 }, fleetBroadcastSettings: { w: 480, h: 380 }, fleetAdvertEditor: { w: 600, h: 460 }, fleetJoinRequests: { w: 310, h: 145 }, fleetSetupSave: { w: 396, h: 276 }, miningScan: { w: 520, h: 400 }, miningLedger: { w: 850, h: 650 }, moonMining: { w: 570, h: 550 },
    fleetSetupList: { w: 360, h: 300 },
    structureBrowser: { w: 800, h: 600 }, accessGroups: { w: 800, h: 600 }, autoMoonMiner: { w: 700, h: 515 }, createContract: { w: 410, h: 520 },
    multiContractsWnd: { w: 520, h: 480 },
    metenoxTransfer: { w: 400, h: 340 }, metenoxFuel: { w: 435, h: 285 },
    moonMaterialBay: { w: 490, h: 355 },
    memberDetails: { w: 420, h: 480 },
    theatersOfWar: { w: 1600, h: 880 },
    academyShips: { w: 1280, h: 688 },
    shipTree: { w: 1055, h: 720 }, reprocessing: { w: 600, h: 400 }, insurance: { w: 400, h: 560 }, lpStore: { w: 837, h: 580 },
    securityOffice: { w: 528, h: 332 },
    characterRecustomization: { w: 784, h: 596 },
  };
  const FLIGHT_MINIMUMS: Partial<Record<TabID, { w: number; h: number }>> = {
    capitalNavigation: { w: 350, h: 200 },
    moonScan: { w: 360, h: 420 },
    shipConfig: { w: 300, h: 230 },
    systemLocations: { w: 220, h: 120 }, fpsMonitor: { w: 248, h: 140 },
    engineTools: { w: 480, h: 230 },
    fleetFormations: { w: 260, h: 156 },
    watchlist: { w: 256, h: 50 },
    repairShop: { w: 350, h: 270 },
    // ListWindow.ShowList's minw 340 / minh 400 (both search windows natively 340 x 400, docked-search-windows-place.py)
    locationSearch: { w: 340, h: 400 }, searchResults: { w: 340, h: 400 },
    journal: { w: 465, h: 300 },
    mercenaryDens: { w: 650, h: 572 },
    projectDiscovery: { w: 1268, h: 726 },
    pointerWindow: { w: 300, h: 300 },
    auraGuidance: { w: 270, h: 300 },
    fittingManagement: { w: 525, h: 400 },
    channels: { w: 400, h: 250 },
    fleetSetupList: { w: 360, h: 300 },
    structureBrowser: { w: 600, h: 450 }, accessGroups: { w: 600, h: 400 }, createContract: { w: 410, h: 520 },
    multiContractsWnd: { w: 520, h: 440 },
    drones: { w: 240, h: 120 }, scanner: { w: 300, h: 150 }, inventory: { w: 170, h: 140 },
    market: { w: 650, h: 435 }, marketOrders: { w: 300, h: 300 }, contracts: { w: 700, h: 560 }, corporation: { w: 700, h: 832 },
    fleet: { w: 270, h: 120 }, fleetBroadcastSettings: { w: 300, h: 200 }, fleetJoinRequests: { w: 310, h: 145 }, industry: { w: 1004, h: 650 }, reprocessing: { w: 600, h: 400 }, insurance: { w: 400, h: 400 }, lpStore: { w: 837, h: 430 },
  };
  function flightWindowMinimum(tab: TabID): { w: number; h: number } {
    const size = tab === "watchlist" && watchColumns === 2 ? { w: 400, h: 50 } : FLIGHT_MINIMUMS[tab] ?? { w: MIN_W, h: MIN_H };
    const desktop = flightDesktopSize();
    return { w: Math.min(size.w, desktop.w), h: Math.min(size.h, desktop.h) };
  }
  // industryWnd.CollapseBrowser / ExpandBrowser's window: collapsed, the height kept as industryWndExpandedHeight (where it
  // was not already collapsed) and the window FIXED_HEIGHT 550 high, locked (LockHeight - here the window not resized at
  // all); expanded, back to the kept height (default_height 800), unlocked.
  let industryBrowserCollapsed = $state(false);
  function industryBrowserCollapse(collapsed: boolean): void {
    const key = `companion.user.${session?.store.session.get().accountID ?? 0}.industryWndExpandedHeight`;
    const desktop = flightDesktopSize();
    const win = wins.find((w) => w.id === "industry");
    if (collapsed && win && !industryBrowserCollapsed) { try { localStorage.setItem(key, String(win.h)); } catch { /* not kept */ } }
    let restore = 800;
    try { const kept = Number(localStorage.getItem(key)); if (kept > 0) restore = kept; } catch { /* default */ }
    industryBrowserCollapsed = collapsed;
    const h = Math.min(desktop.h, collapsed ? 550 : restore);
    wins = wins.map((w) => (w.id === "industry" ? { ...w, h } : w));
  }
  const stackKey = $derived($station?.online?.characterID ? `companion-play-stacks:${$station.online.characterID}` : null);
  let stacks = $state.raw<WindowStacks>([]);
  let stackTarget = $state<TabID | null>(null);
  const stackById = $derived(stackViews(stacks, wins));
  $effect(() => {
    stackTarget = null;
    try { stacks = parseStacks(stackKey ? localStorage.getItem(stackKey) : null); }
    catch { stacks = []; }
  });

  function rememberStacks(next: WindowStacks): void {
    stacks = next;
    try { if (stackKey) localStorage.setItem(stackKey, JSON.stringify(stacks)); } catch { /* session only */ }
  }

  function keepStackPlaces(id: TabID): void {
    const group = members(stacks, id);
    if (isDesktopPanel(id) && followsDesktop[id]) return;
    for (const win of wins) if (group.includes(win.id)) keepPlace(win);
  }

  function showPlayWindow(id: TabID): void {
    if (!wins.some(w => w.id === id)) return;
    wins = openFly(wins, id);
    raiseApp(id);
    activeWinKey = id;
  }

  function minimizePlayWindow(id: TabID): void {
    const group = members(stacks, id);
    if (wins.some(w => w.id === id && w.minimized)) { showPlayWindow(id); return; }
    wins = wins.map(w => group.includes(w.id) ? { ...w, minimized: true } : w);
    if (activeWinKey && group.some(tab => tab === activeWinKey)) activeWinKey = null;
  }

  function stackHidden(id: TabID): boolean {
    const view = stackById.get(id);
    return !!view && view.active !== id;
  }

  function fitOpenStack(list: WinState[], id: TabID, anchor: WinState): WinState[] {
    const group = members(stacks, id);
    const open = list.filter(w => group.includes(w.id));
    if (open.length < 2) return list;
    const desktop = flightDesktopSize();
    const min = stackMinimum(open.map(w => w.id), flightWindowMinimum, desktop);
    return placeStack(list.map(w => group.includes(w.id) && w.minimized ? { ...w, minimized: false } : w),
      group, stackRect(anchor, min, desktop));
  }

  function stackUnderPointer(source: TabID, x: number, y: number): TabID | null {
    const group = members(stacks, source);
    for (const hit of document.elementsFromPoint(x, y)) {
      const section = hit.closest<HTMLElement>("section.win, section.pw");
      if (!section || section.parentElement !== windowsEl) continue;
      const id = section.dataset.win;
      if (id === source) continue;
      if (!stackable(id) || group.includes(id) || section.matches(".win-locked, .win-collapsed") ||
        !hit.closest(".win-bar") || !wins.some(w => w.id === id && !w.minimized)) return null;
      return id;
    }
    return null;
  }

  function dragPlayWindow(id: TabID, x: number, y: number, phase: "move" | "drop" | "cancel"): void {
    const target = phase === "cancel" ? null : stackUnderPointer(id, x, y);
    stackTarget = phase === "move" ? target : null;
    if (!target || phase !== "drop") return;
    const anchor = wins.find(w => w.id === target);
    if (!anchor || !wins.some(w => w.id === id)) return;
    rememberStacks(joinStacks(stacks, id, target));
    keepPanelPositions(members(stacks, id));
    wins = fitOpenStack(wins, id, anchor);
    raiseApp(id);
    activeWinKey = id;
  }

  function detachPlayWindow(id: TabID): void {
    const win = wins.find(w => w.id === id);
    if (!win) return;
    keepPanelPositions(members(stacks, id));
    rememberStacks(splitStack(stacks, id));
    const desktop = flightDesktopSize();
    const x = win.x + win.w + 32 <= desktop.w ? win.x + 32 : Math.max(0, win.x - 32);
    const y = win.y + win.h + 32 <= desktop.h ? win.y + 32 : Math.max(0, win.y - 32);
    wins = moveWindow(wins, id, x, y);
    keepStackPlaces(id);
    raiseApp(id);
  }

  function movePlayWindow(win: WinState, x: number, y: number): void {
    const group = members(stacks, win.id);
    if (Math.round(x) !== win.x || Math.round(y) !== win.y) keepPanelPositions(group);
    wins = placeStack(wins, group, { ...win, x: Math.round(x), y: Math.round(y) });
  }

  function resizeFlightWindow(id: TabID, rect: WindowRect): void {
    const group = members(stacks, id);
    keepPanelPositions(group);
    wins = placeStack(wins, group, rect);
  }
  /** openWindow for the play page: its own sizes, and a new window moved off the Neocom. */
  function openFly(list: readonly WinState[], tab: TabID): WinState[] {
    const had = list.some((w) => w.id === tab);
    const defaultPlace = had ? null : flyPlace(tab);
    const next = openWindow(list, tab, FLY_SIZES[tab], defaultPlace);
    const group = members(stacks, tab);
    const peer = list.find(w => w.id !== tab && group.includes(w.id));
    const saved = had ? null : keptPlace(tab);
    if (!had && isDesktopPanel(tab)) followsDesktop[tab] = !saved && group.length === 1;
    if (peer && next.some(w => w.id === tab)) return fitOpenStack(next, tab, peer);
    if (had) return next;
    if (tab === "fitting" && defaultPlace) {
      const { w, h } = defaultPlace;
      const x = fitLeft(saved?.x ?? defaultPlace.x, w);
      const y = Math.max(0, Math.min(saved?.y ?? defaultPlace.y, flightDesktopSize().h - h));
      return next.map(win => win.id === tab ? { ...win, x, y, w, h } : win);
    }
    if (!saved) return next.map(w => w.id === tab ? offNeocom(w) : w);
    const desktop = flightDesktopSize();
    const min = flightWindowMinimum(tab);
    const fixed = tab === "loginRewards" ? { w: Math.min(1111, desktop.w), h: Math.min(724, desktop.h) } : null;
    const w = fixed ? fixed.w : Math.max(min.w, Math.min(saved.w, desktop.w));
    const h = fixed ? fixed.h : Math.max(min.h, Math.min(saved.h, desktop.h));
    const x = Math.max(0, Math.min(saved.x, desktop.w - 48));
    const y = Math.max(0, Math.min(saved.y, desktop.h - 30));
    return next.map(win => win.id === tab ? { ...win, x, y, w, h } : win);
  }
  /**
   * Where the client puts a window the first time, for those it places itself: the chat at the bottom left of the
   * desktop, 16 px in (chat/client/window.py default_left / default_top), its size by the screen's
   * (chat/client/util.py: 450 / 360 / 260 wide from 1680 / 1200 px, 350 / 320 / 260 high from 1200 / 960 px).
   */
  function flyPlace(tab: TabID): { x: number; y: number; w: number; h: number } | null {
    if (tab === "repairShop") {
      const desktop = flightDesktopSize();
      const w = Math.min(400, desktop.w), h = Math.min(300, desktop.h);
      return { x: Math.floor((desktop.w - w) / 2), y: Math.floor((desktop.h - h) / 2), w, h };
    }
    // the two search windows (ListWindow addressBookSearch / mySearch): one opened while the other is open 11 px right and down of it
    // (natively 1152, 656 then 1163, 667 - docked-search-windows-place.py, 14539)
    if (tab === "locationSearch" || tab === "searchResults") {
      const other = wins.find((w) => w.id === (tab === "locationSearch" ? "searchResults" : "locationSearch"));
      if (other) return { x: other.x + 11, y: other.y + 11, w: 340, h: 400 };
      // else where the client puts a window with no registered place (Window.GetDefaultSizeAndPosition, default_left /
      // default_top __center__): centred on the desktop by its DEFAULT size - ListWindow 256 x 128, so natively 1152, 656 on
      // 2560 x 1440 - here kept within the desktop at its 340 x 400
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      return { x: Math.max(0, Math.min(Math.floor((W - 256) / 2), W - 340)), y: Math.max(0, Math.min(Math.floor((H - 128) / 2), H - 400)), w: 340, h: 400 };
    }
    // the fitting window (fittingWnd.GetWindowWidth / GetFixedWndHeight): 712, its open side panels' widths added
    // (fittingPanels.ts), WND_NORMAL_HEIGHT 676 high
    if (tab === "fitting") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      const w = fittingWindowWidth(), h = 676;
      // where the client first puts it (Window.GetDefaultSizeAndPosition: the base default width 256 and its fixed height 676,
      // centred - natively 1152, 382 on 2560 x 1440, then 1392 wide; docked-window-first-place.py, 14543), within the desktop
      return { x: Math.max(0, Math.min(Math.floor((W - 256) / 2), W - w)), y: Math.max(0, Math.min(Math.floor((H - 676) / 2), H - h)), w, h };
    }
    // the market (marketbase.RegionalMarket: default 900 x 768, at least 650 x 435), within the desktop
    if (tab === "market") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      const w = Math.max(Math.min(650, W - neocomSide() - 16), Math.min(W - neocomSide() - 16, 900)), h = Math.max(Math.min(435, H - 16), Math.min(H - 16, 768));
      // centred by its default 900 x 768 (natively 830, 336 on 2560 x 1440; docked-window-first-place.py, 14543)
      return { x: Math.max(0, Math.min(Math.floor((W - 900) / 2), W - w)), y: Math.max(0, Math.min(Math.floor((H - 768) / 2), H - h)), w, h };
    }
    // the contracts window (contractsWnd.ContractsWindow: 630 x 500, SetMinSize 700 x 560), within the desktop
    if (tab === "contracts") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      const w = Math.min(W - neocomSide() - 16, 700), h = Math.min(H - 16, 560);
      // centred by its default 630 x 500, then at its least 700 x 560 (natively 965, 470 on 2560 x 1440; docked-window-first-place.py, 14543)
      return { x: Math.max(0, Math.min(Math.floor((W - 630) / 2), W - w)), y: Math.max(0, Math.min(Math.floor((H - 500) / 2), H - h)), w, h };
    }
    // the inventory (invWindow.InventoryPrimary: default 600 x 450, default_left 80, default_top '__center__'), with no
    // registered place: 80 from the left, centred by its 450 - natively 80, 495 on 2560 x 1440 (docked-window-first-place.py, 14542)
    if (tab === "inventory") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      const w = Math.min(W - 80, 600), h = Math.min(H, 450);
      return { x: 80, y: Math.max(0, Math.floor((H - 450) / 2)), w, h };
    }
    // The other windows at the client's own default sizes (their default_width / default_height), within the desktop, where
    // the client puts a window it has no registered place for (Window.GetDefaultSizeAndPosition): default_left / default_top
    // '__center__' - centred by that default size - but for the calculator's 0, 0 (calculator.py default_left / default_top).
    // Natively on 2560 x 1440 the notepad (400 x 300) at 1080, 570, the calculator at 0, 0 (docked-window-first-place.py, 14541).
    const size = CLIENT_SIZES[tab];
    if (size) {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      const w = Math.min(W - neocomSide() - 16, size.w), h = Math.min(H - 16, size.h);
      if (tab === "calculator") return { x: 0, y: 0, w, h };
      // The watch list opens automatically on joining a fleet. Keep its tabs and the roster accessible.
      if (tab === "watchlist") {
        const roster = wins.find(row => row.id === "fleet" && !row.minimized);
        if (roster) {
          const right = roster.x + roster.w + 8, below = roster.y + roster.h + 8;
          if (right + w <= W - neocomSideOffset().right) return { x: right, y: Math.min(roster.y, H - h), w, h };
          if (below + h <= H) return { x: Math.min(roster.x, W - w), y: below, w, h };
        }
      }
      return { x: Math.max(0, Math.min(Math.floor((W - size.w) / 2), W - w)), y: Math.max(0, Math.min(Math.floor((H - size.h) / 2), H - h)), w, h };
    }
    // Leave room for complete target IDs, site groups and the warp action on a new scanner.
    if (tab === "scanner") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      const w = Math.min(W - neocomSide() - 16, 512), h = Math.min(H - 16, 400);
      // centred by its default 400 x 400 (natively 1080, 520 on 2560 x 1440; docked-window-first-place.py, 14543)
      return { x: Math.max(0, Math.min(Math.floor((W - w) / 2), W - w)), y: Math.max(0, Math.min(Math.floor((H - h) / 2), H - h)), w, h };
    }
    // the corporation window (corporationWindow.CorporationWindow: 800 x 832, at least 700 x 832), within the desktop
    if (tab === "corporation") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      return { x: neocomSideOffset().left + 8, y: 8, w: Math.min(W - neocomSide() - 16, 800), h: Math.min(H - 16, 832) };
    }
    // the fleet window (fleetwindow.FleetWindow: 500 x 400, at least 270 x 120), within the desktop
    if (tab === "fleet") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      return { x: neocomSideOffset().left + 8, y: 8, w: Math.min(W - neocomSide() - 16, 500), h: Math.min(H - 16, 400) };
    }
    // the industry window (industryWnd.Industry: 800 high, at least 1004 x 650), within the desktop
    if (tab === "industry") {
      const W = windowsEl?.clientWidth || innerWidth, H = windowsEl?.clientHeight || innerHeight;
      return { x: neocomSideOffset().left + 8, y: 8, w: Math.min(W - neocomSide() - 16, 1004), h: Math.min(H - 16, 800) };
    }
    return tab === "chat" ? sideLayout.chat : null;
  }
  /** force: a window a service opens directly (journal.ShowIncursionTab: JournalWindow.Open), past the Neocom's own rules. */
  // A HUD press takes focus before the click command runs. Check the
  // actual overlap of higher windows when deciding whether to raise a bay.
  function obscuredByWindow(win: { id: string; z: number }): boolean {
    const own = windowsEl?.querySelector(`[data-win="${win.id}"]`);
    if (!own || !windowsEl) return false;
    const bounds = own.getBoundingClientRect();
    return [...windowsEl.querySelectorAll(":scope > .win, :scope > .pw")].some(other => {
      if (other === own) return false;
      const style = getComputedStyle(other);
      const z = Number(style.zIndex) || 0;
      if (style.visibility === "hidden" || z < win.z ||
          (z === win.z && !(own.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING))) return false;
      const rect = other.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left < bounds.right && rect.right > bounds.left &&
        rect.top < bounds.bottom && rect.bottom > bounds.top;
    });
  }
  /** Window.ToggleOpenClose restores a minimized window or raises an obscured one before it can close. */
  function toggleAppWindow(tab: TabID): void {
    if (tab === "scanner" && view?.toggleOpenProbePanel()) return;
    const existing = wins.find(w => w.id === tab);
    if (!existing) {
      open(tab);
      return;
    }
    if (existing.minimized || stackHidden(tab) || obscuredByWindow(existing)) {
      open(tab);
      activeWinKey = tab;
    } else {
      closePlayWindow(tab);
    }
  }
  function open(tab: TabID, force = false) {
    if (tab === "scanner") {
      if (docked) {
        notify({ kind: "info", title: "Probe Scanner",
          detail: plainText(session?.store.words.get().templates["UI/ErrorDialog/mustUndockToTakeAction"] ?? "") || "You must undock to use the probe scanner." });
        return;
      }
      if (probeScannerSuppressed(locationSystem)) { cannotProbeScan(); return; }
      if (view?.openProbePanel()) {
        if (spaceViewActive && !newHudOn) mapInFront = false;
        return;
      }
    }
    if (tab === "drones" && (docked || inControlSeat)) return;
    if (tab === "moonScan" && !canSurveyMoons) return;
    if (tab === "systemLocations" && !locationSystem) return;
    if (tab === "capitalNavigation" && (!session?.store.flight.get().status?.shipID || controllingStructure)) return;
    if (tab === "shipConfig" && !cloneHull) return;
    if (tab === "journal" && jobBoardMode === "full" && !force || tab === "jobBoard" && jobBoardMode === "disabled") return;
    if (tab === "hyperNet" && !hyperNetAvailable) return;
    if (tab === "projectDiscovery" && !discoveryAvailable) {
      notify({ kind: "info", title: "Project Discovery", detail: "Project Discovery is unavailable on this server." });
      return;
    }
    if (tab === "newEdenStore") storeCategoryRequest = null;
    if (tab === "pvpFilamentEvents" && !wins.some(win => win.id === tab)) provingGroundsFilament = null;
    if (tab === "reprocessing" && (!docked || !reprocessingAvailable)) return;
    if (tab === "insurance" && (!docked || !insuranceAvailable)) return;
    if (tab === "repairShop" && !visibleRepairShop) return;
    if (tab === "lpStore" && (!docked || !lpStoreAvailable)) return;
    if (tab === "securityOffice" && (!docked || !securityOfficeAvailable)) return;
    if (tab === "characterRecustomization" && !docked) return;
    // OpenInventory (the Neocom button, Alt-C) shows InventoryPrimary, captioned "Inventory" (read through gridcheck: in space
    // it opens on the ship's cargo); a hold command (OpenCargoHoldOfActiveShip ...) the Active ship window (below)
    if (tab === "inventory") {
      inventoryPrimary = true;
      inventoryVaultRequested = false;
    }
    if (tab === "moonMining" && (!moonRefinery || activeDrill === null || schedulableRefineryID !== moonRefinery.id)) return;
    if (tab === "autoMoonMiner" && !autoMoonMiner) return;
    if (tab === "moonMaterialBay" && !moonMaterialBay) return;
    if (tab === "metenoxTransfer" && !metenoxTransfer || tab === "metenoxFuel" && !metenoxControl) return;
    if (tab === "watchlist" && !session?.store.fleet.get().authoritativeFleetID) return;
    if (tab === "fleetJoinRequests" && bossFleetID === null) return;
    if (tab === "miningScan" && !canOpenMiningScan()) {
      const s = session;
      if (s && !docked) {
        // A hull swap can reach the flight session ahead of the fitting read.
        void s.flow.loadFitting().catch(() => {}).then(() => {
          if (session !== s || docked) return;
          if (canOpenMiningScan()) open("miningScan");
          else miningScannerRequired();
        });
      } else miningScannerRequired();
      return;
    }
    if ((spaceViewActive && !newHudOn) || tab === "finder" || tab === "theatersOfWar") mapInFront = false;
    // Window.ApplyAttributes 234 to 236: the window's soundOpen played as it is made - industryWnd's ind_windowOpened.
    if (tab === "industry" && !wins.some((w) => w.id === "industry")) void playUiEvent("ind_windowOpened");
    wins = openFly(wins, tab);
    raiseApp(tab);
  }
  function reprocessSelection(itemIDs: readonly number[]): void {
    if (!docked || !reprocessingAvailable || !itemIDs.length) return;
    reprocessingInput = [...new Set([...(reprocessingInput ?? []), ...itemIDs])];
    open("reprocessing");
  }
  function canOpenMiningScan() {
    if (docked || inControlSeat || !session) return false;
    const { flight, space, fitting } = session.store;
    return miningScannerTier(flight.get().status?.shipID, space.get().snapshot, fitting.get()) !== null;
  }
  function miningScannerRequired() {
    notify({ kind: "info", title: "Mining Scan Results", detail: "Undock in a ship with an integrated mining scanner." });
  }
  const canSurveyMoons = $derived(!docked && !inControlSeat && !!$flight?.status?.shipID && !$flight?.status?.structureID);
  $effect(() => {
    const requests = session?.flow.moonSurvey.openRequests;
    if (!requests) return;
    let served = requests.get();
    return requests.subscribe(n => {
      if (n === served) return;
      served = n;
      untrack(() => open("moonScan"));
    });
  });
  $effect(() => {
    if (docked && wins.some(win => win.id === "miningScan")) wins = closeWindow(wins, "miningScan");
    if (!canSurveyMoons && wins.some(win => win.id === "moonScan")) wins = closeWindow(wins, "moonScan");
  });
  let openedMemberDetails: NonNullable<typeof $memberDetails> | null = null;
  $effect(() => {
    const request = $memberDetails;
    if (stage !== "game" || !request || request === openedMemberDetails) return;
    openedMemberDetails = request;
    untrack(() => open("memberDetails"));
  });
  let lastFleetID: number | null = null;
  const bossFleetID = $derived($fleet?.fleet?.initState.value.members.some(member =>
    Number(member.charID) === chosenCharacterID && (member.job & FLEET_JOB_CREATOR) !== 0) ? $fleet.authoritativeFleetID : null);
  $effect(() => {
    if (bossFleetID === null && wins.some(win => win.id === "fleetJoinRequests")) wins = closeWindow(wins, "fleetJoinRequests");
  });
  $effect(() => {
    const characterID = chosenCharacterID;
    if (stage !== "game" || characterID === null) {
      lastFleetID = null;
      return;
    }
    const fleetID = $fleet?.authoritativeFleetID ?? null;
    if (fleetID === lastFleetID) return;
    const leaving = lastFleetID !== null;
    lastFleetID = fleetID;
    untrack(() => {
      if (leaving) {
        for (const id of ["watchlist", "fleetComposition", "fleetBroadcastSettings", "fleetAdvertEditor", "fleetSetupSave", "fleetSetupList"] as const) {
          wins = closeWindow(wins, id);
        }
      }
      if (fleetID !== null && autoOpenWatchlist(characterID)) open("watchlist");
    });
  });
  const itemWindows = [
    [marketDetailsTarget.requests, "market"], [contractsSearchTarget.requests, "contracts"],
    [assetsSearchTarget.requests, "assets"], [typeCompareTarget.requests, "compare"],
    [shipHoldTarget.requests, "inventory"], [fittingWindowTarget.requests, "fitting"],
  ] as const;
  $effect(() => {
    const stop = itemWindows.map(([requests, tab]) => {
      let served = requests.get();
      return requests.subscribe(count => {
        if (count === served) return;
        served = count;
        open(tab);
        if (requests === shipHoldTarget.requests) inventoryPrimary = false;
      });
    });
    return () => stop.forEach(unsubscribe => unsubscribe());
  });
  // Inventory.OpenOrShow chooses a window once, when a requested List succeeds.
  // Name and content refreshes only update a window that's already showing that inventory.
  $effect(() => {
    if (stage !== "game" || !session) return;
    const s = session;
    return untrack(() => {
      const cargoShown = s.flow.cargoShown;
      let served = cargoShown.get()?.n ?? 0;
      const sync = (shown: ReturnType<typeof cargoShown.get> = null) => {
        const c = s.store.inventory.get().container;
        if (spaceContainer && spaceContainer.itemID !== c?.itemID) spaceContainer = null;
        reconcileTreeRead(c);
        if (!c || (shown && c.itemID !== shown.itemID)) return;
        const e = s.store.space.get().snapshot?.entities.find(x => x.itemID === c.itemID && !x.isMoribund);
        if (!e) {
          if (spaceContainer) spaceContainer = null;
          if (shown && !shown.window) open("inventory");
          return;
        }
        const component = spaceComponentsNow().cargoBay.has(c.typeID);
        const key = tempKey(c.itemID, c.sharedBay);
        const temporary = !!c.sharedBay || (!component && (e.kind === "container" || e.kind === "wreck"));
        if (shown) {
          if (temporary) {
            addTempInvLocation(c.itemID, c.sharedBay);
            if (!c.sharedBay) markWreckViewed(c.itemID, true, e.kind === "wreck");
          }
          if (shown.window === "activeShip") {
            const active = bayWindows.find(b => b.key === "cargo");
            if (active) {
              spaceContainer = null;
              treeShownContainer.set({ key, itemID: c.itemID, window: "activeShip" });
              focusBay(active);
            }
            return;
          }
          if ((temporary || component) && primaryInventory(invSidebar.get(), invAlwaysSeparate.get(), shown.window)) {
            spaceContainer = null;
            treeShownContainer.set({ key, itemID: c.itemID, window: "primary" });
            shipHoldTarget.ask(key);
            inventoryPrimary = true;
            return;
          }
          treeShownContainer.set(null);
        } else if (spaceContainer?.itemID !== c.itemID) return;

        const typeName = resolvedName(s.store.names.get().resolved, "type", c.typeID, "");
        if (!typeName && !e.name) s.flow.requestNames([{ kind: "type", id: c.typeID }]);
        const name = view?.slimItemName(c.itemID) || e.name || typeName || "Container";
        const fleet = c.sharedBay?.kind === "fleet";
        const title = c.sharedBay ? sharedBayName(c.sharedBay, typeName || name, s.store.words.get().templates).title : name;
        const windowID = fleet ? "ShipFleetHangar" : c.sharedBay ? (c.sharedBay.kind === "ship" ? "ShipMaintenanceBay" : "POSShipMaintenanceArray")
          : component ? "SpaceComponentInventory" : e.kind === "wreck" ? "ItemWreck" : "ItemFloatingCargo";
        if (spaceContainer?.itemID !== c.itemID || spaceContainer.windowID !== windowID) {
          const kept = keptPlace(windowID);
          if (kept) Object.assign(containerWin, kept);
        }
        if (spaceContainer?.itemID !== c.itemID || spaceContainer.title !== title || spaceContainer.windowID !== windowID)
          spaceContainer = { itemID: c.itemID, title, windowID };
        if (shown) raiseContainer();
      };
      const stop = [
        cargoShown.subscribe(shown => {
          if (!shown || shown.n === served) return;
          served = shown.n;
          sync(shown);
        }),
        s.store.inventory.subscribe(() => sync()),
        s.store.names.subscribe(() => { if (spaceContainer) sync(); }),
        s.store.space.subscribe(space => {
          const temporary = storeGet(tempInvLocations);
          if (!spaceContainer && !temporary.length) return;
          const entities = space.snapshot?.entities ?? [];
          const present = new Set(entities.filter(e => !e.isMoribund).map(e => e.itemID));
          for (const { itemID, key, sharedBay } of temporary) {
            if (!present.has(itemID) || (sharedBay && (space.snapshot?.shipID !== sharedBay.shipID ||
                space.snapshot?.solarSystemID !== sharedBay.systemID))) removeTempInvLocation(key);
          }
          if (spaceContainer && !present.has(spaceContainer.itemID)) spaceContainer = null;
        }),
      ];
      return () => {
        stop.forEach(unsubscribe => unsubscribe());
        spaceContainer = null;
        treeShownContainer.set(null);
        tempInvLocations.set([]);
      };
    });
  });
  /** The Drones window's title with how many are out of how many (the client's "Drones 0/5"). */
  /**
   * The windows' captions as the client's (each window class's default_captionLabelPath), the install's words: the probe
   * scanner (ProbeScannerWindow), the Agency (AgencyWndNew - the play page's Agent Finder is its Missions tab), People &
   * Places (addressBookWindow), Mail (evemail), the Wallet (walletWnd), the Character Sheet, Personal Assets, Locations,
   * the Log. The page's own tab label stands until the words are had.
   */
  const CAPTION_LABELS: Partial<Record<TabID, string>> = {
    capitalNavigation: "UI/CapitalNavigation/CapitalNavigationWindow/CapitalNavigationLabel",
    fleetFormations: "UI/Fleet/FleetFormations/FleetFormationMenu",
    shipConfig: "UI/Ship/ShipConfig/ShipConfig",
    journal: "UI/Journal/JournalWindow/Caption",
    auraGuidance: "UI/Accessories/AuraGuidance/WindowTitle",
    newEdenStore: "UI/VirtualGoodsStore/VgsName",
    projectDiscovery: "UI/ProjectDiscovery/ProjectName",
    pvpFilamentEvents: "UI/PVPFilament/EventWindow/WindowTitle",
    shipSkinr: "UI/Personalization/ShipSkins/SKINR/Title",
    hyperNet: "UI/HyperNet/WindowTitle",
    omegaUpsell: "UI/CloneState/UpgradeToOmegaTitle",
    plexCheckout: "UI/VirtualGoodsStore/Buttons/BuyPlex",
    fittingManagement: "UI/Fitting/FittingWindow/FittingManagement/WindowCaption",
    calculator: "UI/Accessories/Calculator/Calculator",
    pointerWindow: "UI/Help/PointerWndName",
    marketOrders: "Tooltips/StationServices/MarketOrders",
    channels: "UI/Neocom/ChatChannelsBtn",
    moonScan: "UI/Inflight/Scanner/MoonAnalysis",
    scanner: "UI/Inflight/Scanner/ProbeScanner", miningScan: "UI/Inflight/Scanner/MiningScanResults", miningLedger: "UI/Ledger/LedgerWnd", finder: "UI/Agency/Caption", contacts: "UI/PeopleAndPlaces/WindowTitle",
    mail: "Tooltips/Neocom/Mail", wallet: "UI/Wallet/WalletWindow/Wallet", characterSheet: "UI/CharacterSheet/CharacterSheetWindow/CharacterSheetCaption",
    assets: "Tooltips/Neocom/PersonalAssets", locations: "UI/PeopleAndPlaces/Locations", log: "UI/Accessories/Log/Log",
    planets: "UI/InfoWindow/TabNames/PlanetaryProduction", notepad: "UI/Notepad/Notepad", calendar: "UI/Calendar/CalendarWindow/Caption",
    fleetComposition: "UI/Fleet/FleetComposition/FleetComposition",
    fleetBroadcastSettings: "UI/Fleet/FleetBroadcast/BroadcastSettings",
    fleetAdvertEditor: "UI/Fleet/CreateAdvert",
    fleetJoinRequests: "UI/Fleet/FleetWindow/JoinRequests",
    fleetSetupSave: "UI/Fleet/FleetWindow/StoreFleetSetup",
    fleetSetupList: "UI/Fleet/FleetWindow/SetupsOverview",
    memberDetails: "UI/Corporations/EditMemberDialog/EditMemberCaption",
    structureBrowser: "UI/Structures/Browser/StructureBrowser",
    accessGroups: "UI/Structures/AccessGroups/GroupWndName",
    createContract: "UI/Inventory/ItemActions/CreateContract",
    multiContractsWnd: "UI/Contracts/ContractsWindow/CreatedContracts",
    theatersOfWar: "UI/TheatersOfWar/TheatersOfWarCaption",
    repairShop: "UI/Station/Repair/RepairShopHeader",
    securityOffice: "UI/SecurityOffice/StationServiceName",
    lpStore: "Tooltips/StationServices/LPStore",
    academyShips: ACADEMY_TITLE,
    shipTree: SHIP_TREE_CAPTION,
    // InventoryPrimary's caption (OpenInventory's label): "Inventory"
    inventory: "UI/Neocom/InventoryBtn",
  };
  let captions = $state<Partial<Record<TabID, string>>>({});
  /** ActiveShipCargo's caption (UI/Neocom/ActiveShipCargoBtn), "Active ship": the inventory window's in space. */
  let activeShipCaption = $state("Active ship");
  /** The inventory window opened as InventoryPrimary ("Inventory") rather than as a hold's ActiveShipCargo ("Active ship"). */
  let inventoryPrimary = $state(false);
  let inventoryVaultRequested = $state(false);
  $effect(() => {
    if (!session) return;
    const s = session;
    s.flow.requestWords([...Object.values(CAPTION_LABELS) as string[], ...DSCAN_WORDS, ...COMBAT_WORDS, ...COMBAT_LOG_WORDS, TARGET_LOCKED_LABEL, ...TARGET_LIST_WORDS, ECM_TIME_LEFT, ACADEMY_BUTTON, "UI/Neocom/ActiveShipCargoBtn",
      "UI/InfoWindow/DscanDisabled", "UI/ErrorDialog/mustUndockToTakeAction",
      "UI/Station/CreateNewbieShipButton", "UI/Station/CreateNewbieShipTooltip", "UI/Station/AlreadyInNewbieShip", CONFIRM_MOVE_TO_NEWBIE_SHIP]);
    return s.store.words.subscribe((w) => {
      const a = w.templates["UI/Neocom/ActiveShipCargoBtn"];
      if (typeof a === "string" && a !== "") activeShipCaption = plainText(a);
      const next: Partial<Record<TabID, string>> = {};
      for (const [tab, label] of Object.entries(CAPTION_LABELS) as [TabID, string][]) {
        const t = w.templates[label];
        if (typeof t === "string" && t !== "") next[tab] = plainText(t);
      }
      captions = next;
    });
  });
  const dronesTitle = "Drones";
  const dronesWindowOpen = $derived(wins.some(win => win.id === "drones"));
  $effect(() => {
    if (!dronesWindowOpen || !session) return;
    if (docked || inControlSeat) {
      untrack(() => closePlayWindow("drones"));
      return;
    }
    const drones = session.store.drones;
    const shouldClose = droneWindowShouldClose();
    const interval = setInterval(() => {
      if (shouldClose(drones.get())) closePlayWindow("drones");
    }, 1000);
    return () => clearInterval(interval);
  });

  // The logger's action messages (uilog.AddMiningMessage / AddBountyMessage, their words from actionLog/client/
  // formatters.py), each said in space and logged (SayMessage: AddActionMessage, AddText by its type):
  //  - mining (OnOreMined), where actionMessagesMining is on: the mined (OreMined, or VariableRewardMined with rewards)
  //    where some was, the wasted (OreWasted for an asteroid's ore, else GroupWasted) and the critical bonus
  //    (MiningCriticalHit, eveicon.crit_success in CRIT_BONUS's colour);
  //  - bounty (OnBountyAddedToPayout), where actionMessagesBounty is on and the payout is above nothing, a second
  //    later: BountyAddedToPayoutMessage1, or ModifiedBountyAddedToPayoutMessage1.
  //  Their markup: the normal font the notification's size, the small two less; FAINT 0x77ffffff, NORMAL 0xffffffff,
  //  the bounty's 0xff00aa00, the mining amount's MiningQuantityColor (YIELD SUCCESS_GREEN #8DC169, WASTE DANGER_RED
  //  #FF454B, CRIT_BONUS DESTINATION_YELLOW #F0FF45), the reward's 0xffaaaa00 / 0xffdddd1c.
  const AL = "UI/Inflight/ActivityLog/";
  // (the bounty's {[numeric]bounty.isk} written by FmtISK: UI/Util/FmtIsk)
  const ACTION_WORDS = [...["OreMined", "VariableRewardMined", "OreWasted", "GroupWasted", "MiningCriticalHit", "BountyAddedToPayoutMessage1", "ModifiedBountyAddedToPayoutMessage1"].map((k) => AL + k),
    "UI/Util/FmtIsk", "UI/Util/FmtIskNoDecimal", "UI/Inflight/ModuleRacks/TryingToActivatePassiveModule", "UI/Mining/MiningHoldCapacityPercentage", "UI/Mining/MiningScannerDisabledWhileWarping", "UI/Inflight/Target/DroneHintLabel", "UI/Inflight/Target/GaugeShieldRemaining", "UI/Inflight/Target/GaugeArmorRemaining", "UI/Inflight/Target/GaugeStructureRemaining"];
  const CATEGORY_ASTEROID = 25;
  let offActionMessages: (() => void) | null = null;
  async function sayActionMessage(m: ActionMessage): Promise<void> {
    const s = session;
    const pilotID = chosenCharacterID;
    if (!s) return;
    if (m.kind === "mining" && !combatFlag("actionMessagesMining")) return;
    if (m.kind === "bounty" && (!(m.amount > 0) || !combatFlag("actionMessagesBounty"))) return;
    if (m.kind === "bounty") await new Promise((r) => setTimeout(r, 1000));
    else await s.flow.flying.resolveNamesNow([{ kind: "type", id: m.oreTypeID }, { kind: "typeGroup", id: m.oreTypeID }, { kind: "typeCategory", id: m.oreTypeID }, { kind: "category", id: CATEGORY_ASTEROID }]).catch(() => {});
    if (s !== session || pilotID !== chosenCharacterID || stage !== "game") return;
    const words = s.store.words.get().templates;
    const resolved = s.store.names.get().resolved;
    const size = storeValue(combatFontSize);
    const fonts = { normalFont: `<font size=${size}>`, smallFont: `<font size=${size - 2}>`, faintColor: "<color=0x77ffffff>", normalColor: "<color=0xffffffff>" };
    const say = (key: string, args: Record<string, unknown>, type: string, icons: readonly CombatMessageIcon[] = []) => {
      const template = words[AL + key];
      if (typeof template !== "string") { s.flow.requestWords(ACTION_WORDS); return; }
      const nameOf = (kind: Parameters<typeof nameKey>[0], id: number) => resolved[nameKey(kind, id)] ?? "";
      const markup = formatTemplate(template, { ...fonts, ...args } as never, { nameOf, writeIsk: (amount, places) => iskWords(amount, places, words, nameOf) });
      view?.combatMessage.addAction(markup, icons);
      addGameLogLine(plainText(markup).trim(), type, markup);
    };
    if (m.kind === "bounty") {
      say(m.isModified ? "ModifiedBountyAddedToPayoutMessage1" : "BountyAddedToPayoutMessage1", { bountyPayoutColor: "<color=0xff00aa00>", bounty: m.amount }, "bounty");
      return;
    }
    if (m.mined > 0) {
      if (m.hasRewards) say("VariableRewardMined", { textColor: "<color=0xffaaaa00>", highlightedTextColor: "<color=0xffdddd1c>", amount: m.mined, oreTypeID: m.oreTypeID }, "mining");
      else say("OreMined", { amountMinedColor: "<color=0xff8dc169>", amount: m.mined, oreTypeID: m.oreTypeID }, "mining");
    }
    if (m.wasted) {
      const category = resolved[nameKey("typeCategory", m.oreTypeID)];
      const asteroid = typeof category === "string" && category === resolved[nameKey("category", CATEGORY_ASTEROID)];
      say(asteroid ? "OreWasted" : "GroupWasted", { groupName: resolved[nameKey("typeGroup", m.oreTypeID)] ?? "", amountWasted: m.wasted, amountWastedColor: "<color=0xffff454b>" }, "mining");
    }
    if (m.critBonus) say("MiningCriticalHit", { critColor: "<color=0xfff0ff45>", amount: m.critBonus, oreTypeID: m.oreTypeID }, "mining",
      [{ src: "/client-res/ui/texture/eveicon/category_icons/crit_success_16px.png", color: "#f0ff45" }]);
  }

  // The client's window commands (eveCommands.py) and the windows they open here; their keys are the client's default
  /** registry.toggleState (windowToggleState): the windows CmdToggleCollapseAllWindows collapsed, to expand again. */
  let collapseToggleState: (string | HTMLElement)[] = [];
  // shortcuts (clientShortcuts.ts, matched by shortcutKeys.ts) - Alt-E People & Places, L Locations, as the client has
  // them. OpenDirectionalScanner (Alt-D) and CmdRefreshDirectionalScan (V) are the space view's own.
  const WINDOW_COMMANDS: Record<string, TabID> = {
    OpenCapitalNavigation: "capitalNavigation",
    OpenShipConfig: "shipConfig",
    ToggleCurrentSystemLocationWnd: "systemLocations", OpenFpsMonitor: "fpsMonitor", OpenLog: "log",
    OpenPaintToolWindow: "paintTool",
    OpenFleet: "fleet", OpenManageRoute: "routeWindow", OpenMoonMining: "moonMining",
    OpenMoonScan: "moonScan",
    ToggleProbeScanner: "scanner", OpenInventory: "inventory", OpenFitting: "fitting", OpenMail: "mail", OpenMarket: "market", OpenMarketOrders: "marketOrders",
    OpenWallet: "wallet", OpenCharactersheet: "characterSheet", OpenSkillsWindow: "skills", OpenPeopleAndPlaces: "contacts",
    OpenLocations: "locations", OpenAgencyNew: "finder", OpenJobBoardWindow: "jobBoard", OpenJournal: "journal", OpenMyMercenaryDens: "mercenaryDens", OpenAssets: "assets", OpenIndustry: "industry", OpenLedger: "miningLedger",
    OpenAchievementsWindow: "achievements", OpenFleetWatchlist: "watchlist", OpenStructureBrowser: "structureBrowser",
    OpenAccessGroupsWindow: "accessGroups", OpenChannels: "channels",
    OpenHelp: "help",
    OpenPointerWnd: "pointerWindow",
    ToggleProjectDiscovery: "projectDiscovery",
    OpenPVPFilamentEventWindow: "pvpFilamentEvents",
    OpenShipSKINRWindow: "shipSkinr",
    OpenRaffleWindow: "hyperNet",
    OpenOmegaUpsellWindow: "omegaUpsell",
    ToggleTheatersOfWarWindow: "theatersOfWar", CmdToggleShipTree: "shipTree",
    // (ToggleOpenClose in the client too: ContractsWindow, CorporationWindow, NotepadWindow, PlanetWindow, the comparison
    // tool, the redeem window)
    OpenContracts: "contracts", OpenCorporationPanel: "corporation", OpenNotepad: "notepad", OpenCalculator: "calculator", OpenFittingMgmt: "fittingManagement", OpenPlanets: "planets", OpenCompare: "compare", ToggleRedeemItems: "redeem",
  };
  // The Neocom Map button and F10 toggle the star map. F11 toggles the side-panel Map Browser.
  let starMap = $state.raw<StarMap | null>(null);
  let mapInFront = $state(false);
  let mapBrowserRequest = $state.raw<{ systemID: number } | null>(null);
  let requestedMapMode: StarMapColorMode = "empire";
  let requestedSecurityLevel: StarMap["securityLevel"] | undefined;
  let requestedMapLocation: { id: number; zoom: boolean } | null = null;
  let mapFilters: ReturnType<typeof mountStarMapFilterControls> | null = null;
  /** The system menu (Esc: uicore.cmd.OnEsc's EscapeCommand opens it when nothing else takes the key). */
  let systemMenu = $state(false);
  const alertWindowID = "NotifySettingsWindow";
  const alertCaption = "UI/Inflight/NotifySettingsWindow/DamageAlertSettings";
  const alertTitle = $derived(plainText($journalWords?.templates[alertCaption] || "Ship health alerts"));
  let alertWindow = $state<JobDetailsWindow | null>(null);

  function openHealthAlerts(flow: AppFlow): void {
    if (alertWindow) {
      alertWindow.minimized = false;
      focusJournal(alertWindow);
      return;
    }
    flow.requestWords([alertCaption, "UI/Common/Formatting/Percentage", ...HEALTH_NOTIFICATIONS.map(row => row.label)]);
    const { w: width, h: height } = flightDesktopSize();
    const kept = keptPlace(alertWindowID);
    // A 48px heading and 20px of frame and padding surround five 26px rows.
    const w = Math.min(420, width), h = Math.min(w < 371 ? 288 : 198, height);
    const x = Math.max(0, Math.min(width - w, kept?.x ?? Math.round((width - w) / 2)));
    const y = Math.max(0, Math.min(height - h, kept?.y ?? Math.round((height - h) / 2)));
    alertWindow = { id: alertWindowID, x, y, w, h, z: topZ() + 1, minimized: false };
    activeWinKey = alertWindowID;
  }
  function closeHealthAlerts(): void {
    alertWindow = null;
    if (activeWinKey === alertWindowID) activeWinKey = null;
  }
  /** The space menu's Save Location...: the bookmark window open for the thing, or none. */
  let spaceBookmark = $state<{ itemID: number; askIfKnown: boolean; typeName: () => string; name: () => string } | null>(null);
  const newHudOn = hudSettingNow("shipHudNew_preview");
  let safetyAnchor = $state<DOMRect | null>(null);
  let safetyOpener = $state.raw<HTMLButtonElement | null>(null);
  function closeSafetySelector(confirmed = false) {
    safetyAnchor = null;
    safetyOpener = null;
    if (confirmed) view?.legacyHud?.blinkSafety(false);
  }
  /** The space menu's anomalies' dungeon names, by dungeonNameID, and the ones asked. */
  let menuBookmarks: ActiveBookmarks | null = null;
  let menuBookmarksAt = 0;
  /** Each bookmark's BookmarkMenu as the space menu last built it (the sensor overlay's bookmark brackets open it). */
  let bookmarkMenus = new Map<number, (ContextEntry | null)[]>();
  /** The space menu asked for the journal once (GetMyAgentJournalBookmarks needs it read). */
  let menuJournalAsked = false;
  /** Each mission bookmark's menu and its mission's place, as the space menu last built them (the overlay's brackets). */
  let missionSpotMenus = new Map<string, (ContextEntry | null)[]>();
  let missionSpotSites: { key: string; name: string; position: readonly [number, number, number] }[] = [];
  /** The space menu's home station (home_station.get_home_station), asked once. */
  let menuHomeStation: number | null = null;
  let menuHomeAsked = false;
  /** Edit Location from the space menu: the bookmark window on that bookmark. */
  let editingBookmark = $state<Bookmark | null>(null);
  /** Save Location... on an anomaly from the space menu: the bookmark window on the site. */
  let siteBookmark = $state<{ readonly resultID: string; readonly name: string } | null>(null);
  const hudNames = $derived(session?.store.names);
  const locationSystem = $derived(sessionPlace($flight?.status ?? null, $station?.online ?? null).solarSystemID);
  const dockLocation = $derived(docked ? sessionPlace($flight?.status ?? null, $station?.online ?? null).locationID : null);
  let dockMap: ReturnType<typeof dockedMapWindow> | null = null;
  $effect(() => {
    if (!session || stage !== "game" || !windowsEl || planetInMode || dockLocation === null || locationSystem === null) return;
    const map = dockedMapWindow(session, locationSystem, dockLocation, windowsEl, windowLayer.raise,
      detail => notify({ kind: "danger", title: "Solar System Map", detail }));
    dockMap = map;
    return () => { map.dispose(); dockMap = null; };
  });
  // Use one Scanner instance while moving between hosts. The ongoing scan,
  // selected rows, filters and scroll position belong to the palette.
  let mapProbeSlot = $state.raw<HTMLElement | null>(null);
  let probeWindowSlot = $state.raw<HTMLDivElement | undefined>(undefined);

  function placeProbePalette(node: HTMLElement, slot: HTMLElement | null | undefined) {
    const update = (target: HTMLElement | null | undefined) => {
      if (target && node.parentElement !== target) target.append(node);
    };
    update(slot);
    return { update, destroy: () => node.remove() };
  }

  function dockProbeScanner(): void {
    const host = view;
    if (!host?.openProbePanel(true)) return;
    closePlayWindow("scanner");
    // The temporary next desktop window must not steal the map's focus.
    void tick().then(() => { if (view === host && mapProbeSlot) host.focusScannerMap(); });
  }

  function probeFilterKey(e: KeyboardEvent): boolean {
    if (!session || docked || systemMenu || e.defaultPrevented || !/^Digit[1-6]$/.test(e.code)) return false;
    const windowFocused = activeWinKey === "scanner" && wins.some(w => w.id === "scanner" && !w.minimized) && !stackHidden("scanner");
    if (!(windowFocused || view?.probeFiltersFocused) || document.querySelector('.client-dialog, [aria-modal="true"]')) return false;
    const filter = session.store.scanner.get().probeResults?.filter;
    if (!filter) return false;
    const t = e.target instanceof HTMLElement ? e.target : null;
    const editing = !!t && (t.isContentEditable || t.matches("textarea,select,input:not([type=checkbox]):not([type=range])"));
    const choice = probeFilterShortcut(e, editing, filter);
    if (!choice) return false;
    e.preventDefault();
    if (!e.repeat) {
      if (choice.id === null) session.flow.setShowingProbeAnomalies(choice.enabled);
      else session.flow.setProbeResultFilterActive(choice.id, choice.enabled);
    }
    return true;
  }

  function cannotProbeScan() {
    session?.flow.sayDialog("CannotProbeScanInSystem", null, "Probe scanning is disabled in this system.");
  }
  $effect(() => {
    if (isEmptySystem(locationSystem)) mapBrowserRequest = null;
    if (probeScannerSuppressed(locationSystem) && wins.some(w => w.id === "scanner")) {
      untrack(() => closePlayWindow("scanner"));
    }
  });
  const locationsCaption = $derived(locationSystem && $hudNames
    ? "Locations in " + resolvedName($hudNames.resolved, "system", locationSystem, String(locationSystem))
    : "System locations");
  const hudWordStore = $derived(session?.store.words);
  const hudSafetyLocks = $derived.by(() => {
    const systemID = $flight?.status?.solarSystemID ?? null;
    const sec = systemID === null ? null : $hudNames?.systemSecurity[systemID] ?? session?.flow.systemSecurity(systemID) ?? null;
    return { ...safetyLocks($station?.cloneGrade ?? null, sec, inControlSeat), reason: safetyLockReason(sec, inControlSeat) };
  });
  const hudSafety = $derived(session ? safetyBadge($flight?.crimewatch?.states ?? null, hudSafetyLocks.full) : null);
  $effect(() => { if (!spaceViewActive || !hudSafety) closeSafetySelector(); });
  const hudTop = hudSetting("shipuialigntop");
  let mapHost = $state<HTMLDivElement | null>(null);
  let planetModeID = $state<number | null>(null);
  let customsTarget = $state<{ planetID: number; pinID: number | null } | null>(null);
  let customsTrigger: HTMLElement | null = null;
  function openCustoms(planetID: number, pinID: number | null = null) {
    customsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    customsTarget = { planetID, pinID };
  }
  function closeCustoms() {
    customsTarget = null;
    const trigger = customsTrigger;
    customsTrigger = null;
    if (trigger?.isConnected) requestAnimationFrame(() => trigger.focus());
  }
  async function openCustomsCargo(officeID: number) {
    const pilot = session;
    if (!pilot) return;
    await pilot.flow.showInventoryContainer(officeID);
    if (session === pilot) open("inventory");
  }
  $effect(() => {
    session;
    if (docked) customsTarget = null;
    return () => { customsTarget = null; customsTrigger = null; };
  });
  let planetSurface = $state.raw<Colony | null>(null);
  let planetModeView: ZoomTarget & { canLeave: () => boolean; escapeCanLeave: () => boolean } | undefined = $state();
  let planetModeTrigger: HTMLElement | null = null;
  let planetViewRequest = 0;
  const planetInMode = $derived($planets?.colonies?.find(colony => colony.planetID === planetModeID) ?? planetSurface);

  function zoomActiveView(direction: ZoomDirection, activeSystemMap: ZoomTarget | null = null): boolean {
    if (systemMenu) return true;
    return zoomOverSpace(direction, {
      planetOpen: planetInMode !== null, planet: planetModeView,
      activeSystemMap, dockMap, starMap, mapInFront,
    });
  }

  async function showPlanetInMode(planetID: number) {
    const pilot = session;
    if (!pilot || planetModeID === planetID) return;
    if (planetModeView && !planetModeView.canLeave()) return;
    const request = ++planetViewRequest;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const known = $planets?.colonies?.find(colony => colony.planetID === planetID);
    let surface: Colony;
    try {
      surface = known ?? await pilot.flow.readLocalPlanetSurface(planetID);
    } catch (error) {
      if (request === planetViewRequest && session === pilot) {
        notify({ kind: "danger", title: "Planet Mode", detail: error instanceof Error ? error.message : String(error) });
      }
      return;
    }
    if (request !== planetViewRequest || session !== pilot) return;
    if (planetModeID === null) planetModeTrigger = trigger;
    toggleStarMap(false);
    planetSurface = emptyPlanetSurface(surface);
    planetModeID = planetID;
    void playUiEvent("msg_pi_general_opening_play");
    void pilot.flow.loadPlanets().catch(() => {});
  }

  function leavePlanetMode(restoreFocus = true) {
    planetViewRequest++;
    if (planetModeID === null) return;
    planetModeID = null;
    planetSurface = null;
    void playUiEvent("msg_pi_general_closing_play");
    const trigger = planetModeTrigger;
    planetModeTrigger = null;
    if (restoreFocus && trigger?.isConnected) requestAnimationFrame(() => trigger.focus());
  }


  function chatRailEntries(): readonly ChatRailEntry[] {
    const pilot = session;
    if (!pilot) return [];
    const { flow } = pilot;
    const selectBase = (channel: "local" | "corp") => {
      if (session !== pilot) return;
      flow.setChatChannel(channel);
      open("chat");
      void flow.loadChat(channel).catch(() => {});
    };
    const rooms = flow.conversations.state.get().rooms;
    const entries: ChatRailEntry[] = [
      { channel: "local", label: "Local", select: () => selectBase("local") },
      { channel: "corp", label: "Corp", select: () => selectBase("corp") },
      ...rooms.map(room => ({ channel: room.channel, label: room.title, select: () => {
        if (session !== pilot || !flow.conversations.state.get().rooms.some(entry => entry.channel === room.channel)) return;
        flow.conversations.select(room.channel);
        open("chat");
      } })),
    ];
    return entries.sort((left, right) => left.label.localeCompare(right.label));
  }

  function neocomOpen(id: string, from?: "button") {
    // ButtonWindow.OnClickCommand -> Window.ToggleMinimize: a bar button's one window minimised comes back, behind another
    // it comes to the front, in front it is minimised (a window the client cannot minimise toggles open / shut, below)
    if (from === "button") {
      const tab = NEOCOM_TABS[id];
      const win = tab ? wins.find((w) => w.id === tab) : undefined;
      if (win && !win.minimized && !(tab === "shipTree" || tab === "marketOrders" || tab === "help" || tab === "newEdenStore" || tab === "omegaUpsell" || tab === "projectDiscovery")) {
        const front = wins.filter((w) => !w.minimized).reduce<WinState | null>((top, w) => (top && top.z > w.z ? top : w), null);
        if (front === win) { wins = wins.map((w) => (w.id === tab ? { ...w, minimized: true } : w)); return; }
      }
    }
    if (id === "map") { toggleStarMap(); return; }
    if (id === "bountyOffice") { toggleBountyOffice(); return; }
    if (id === "multibuy") { openMultibuy(); return; }
    if (id === "settings") { toggleSystemMenu(); return; }
    if (id === "plexVault") { togglePlexVault(); return; }
    if (id === "quitGame") { void quitGame(); return; }
    if (id === "logoff") {
      if (docked) void logOffDocked();
      else startSafeLogoff();
      return;
    }
    const tab = NEOCOM_TABS[id];
    if ((tab === "shipTree" || tab === "marketOrders" || tab === "help" || tab === "newEdenStore" || tab === "omegaUpsell" || tab === "projectDiscovery") &&
        wins.some(win => win.id === tab && !win.minimized) && !stackHidden(tab)) closePlayWindow(tab);
    else if (tab) open(tab);
  }
  function toggleBountyOffice() {
    if (!bountiesAvailable) return;
    bountyOffice = bountyOffice ? null : { target: null };
  }
  let storeCategoryRequest = $state.raw<NewEdenStoreRequest | null>(null);
  function openStoreForTypes(typeIDs: readonly number[]) {
    if (!typeIDs.length) return;
    if (wins.some(win => win.id === "newEdenStore" && !win.minimized)) {
      raiseApp("newEdenStore");
      return;
    }
    open("newEdenStore");
    storeCategoryRequest = { typeIDs };
  }
  function showOmegaOffers() {
    open("newEdenStore");
    storeCategoryRequest = { tag: "gametime" };
  }
  function showStoreProduct(typeID: number) {
    open("newEdenStore");
    storeCategoryRequest = { typeID };
  }
  function showMultipleTraining() {
    showStoreProduct(63188);
  }
  function togglePlexCheckout() {
    if (wins.some(win => win.id === "plexCheckout" && !win.minimized)) wins = closeWindow(wins, "plexCheckout");
    else open("plexCheckout");
  }
  function showPlexOffers() {
    wins = closeWindow(wins, "plexCheckout");
    open("newEdenStore");
    storeCategoryRequest = { tag: "plex" };
  }
  function togglePlexVault() {
    if (wins.some(win => win.id === "inventory" && !win.minimized)) {
      wins = closeWindow(wins, "inventory");
      return;
    }
    open("inventory");
    inventoryVaultRequested = true;
  }
  function openMultibuy() {
    void session?.flow.openMultiBuy(new Map()).catch(() => {});
  }
  function toggleSystemMenu() {
    systemMenu = !systemMenu;
  }
  function showLocationOnMap(id: number, zoom: boolean) {
    requestedMapLocation = { id, zoom };
    mapInFront = true;
    toggleStarMap(true);
    if (zoom) starMap?.selectLocation(id);
    else starMap?.select(id);
  }
  function showSystemOnMap(systemID: number) {
    showLocationOnMap(systemID, false);
  }
  function showSystemInMapBrowser(systemID: number) {
    if (isEmptySystem(locationSystem)) {
      mapBrowserRequest = null;
      session?.flow.sayDialog("CannotOpenMapBrowserInAbyssSpace", null, "The map browser is unavailable in this system.");
      return;
    }
    mapBrowserRequest = { systemID };
  }
  function showStarterSecurity() {
    closeSafetySelector();
    toggleStarMap(true, "security", "safe_sec");
  }
  function toggleStarMap(show = !starMap, mode?: StarMapColorMode, level?: StarMap["securityLevel"]) {
    if (!show) {
      starMap?.root.dispatchEvent(new Event("star-map-closed"));
      starMap?.dispose();
      starMap = null;
      mapInFront = false;
      requestedMapMode = "empire";
      requestedSecurityLevel = undefined;
      requestedMapLocation = null;
      mapFilters = null;
      return;
    }
    leavePlanetMode(false);
    if (mode) {
      mapInFront = true;
      requestedMapMode = mode;
      requestedSecurityLevel = level;
      mapFilters?.setMode(mode, true, level);
    }
    if (starMap || !session || !mapHost) return;
    const s = session;
    const m = new StarMap();
    starMap = m;
    // In flight the overview and chat can cover the close button and filters.
    // A window opened from the HUD takes focus until the pilot returns to the map.
    if (spaceViewActive && !newHudOn) {
      mapInFront = true;
      m.root.addEventListener("pointerdown", () => { mapInFront = true; }, { capture: true });
    }
    const currentMapSystem = () => sessionPlace(s.store.flight.get().status, s.store.station.get().online).solarSystemID
      ?? live?.hello?.solarSystemID ?? null;
    const close = document.createElement("button");
    close.className = "star-map-close";
    close.title = "Close";
    close.textContent = "✕";
    close.onclick = () => toggleStarMap(false);
    m.root.appendChild(close);
    // the map's layout option (its settings' "Abstract layout": VIEWMODE_LAYOUT_SHOW_ABSTRACT_SETTINGS)
    const layout = document.createElement("div");
    layout.className = "star-map-layout";
    const abstract = document.createElement("label");
    abstract.dataset.uiPointer = STAR_MAP_POINTERS.layout;
    const box = document.createElement("input");
    box.type = "checkbox";
    // the client's map opens in it (VIEWMODE_LAYOUT_SHOW_ABSTRACT_DEFAULT True)
    box.checked = true;
    box.dataset.uiPointer = STAR_MAP_POINTERS.abstract;
    abstract.append(box, document.createTextNode(" Abstract layout"));
    const focusButton = (name: string, label: string, icon: string) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.uiPointer = name;
      button.title = label;
      button.setAttribute("aria-label", label);
      const img = document.createElement("img");
      img.alt = "";
      img.src = clientTexture(`res:/UI/Texture/eveicon/category_icons/${icon}_16px.png`);
      button.append(img);
      button.disabled = true;
      return button;
    };
    const current = focusButton(STAR_MAP_POINTERS.current, "Focus current location", "focus_viewfinder");
    current.onclick = () => {
      const here = currentMapSystem();
      if (here !== null) m.centerOnSystem(here);
    };
    const home = focusButton(STAR_MAP_POINTERS.home, "Focus home station", "find_home_station");
    home.onclick = async () => {
      home.disabled = true;
      try {
        const station = await s.flow.redeemHomeStation();
        const system = station === null ? null : await s.flow.waypointSystem(station);
        if (starMap === m && system !== null) m.centerOnSystem(system);
      } finally {
        if (starMap === m) home.disabled = false;
      }
    };
    const dataView = document.createElement("button");
    dataView.type = "button";
    dataView.dataset.uiPointer = STAR_MAP_POINTERS.dataView;
    dataView.setAttribute("aria-label", "Persistent data view");
    dataView.title = "Persistent data view";
    const dataIcon = document.createElement("img");
    dataIcon.alt = "";
    dataView.append(dataIcon);
    const dataViewKey = `companion.user.${s.store.session.get().accountID ?? "local"}.mapPreviewModeActive`;
    let persistent = true;
    try { persistent = localStorage.getItem(dataViewKey) !== "false"; } catch { /* use the native default */ }
    const showDataView = () => {
      m.setPersistentDataView(persistent);
      dataView.setAttribute("aria-pressed", String(persistent));
      dataIcon.src = clientTexture(`res:/UI/Texture/eveicon/system_icons/${persistent ? "visibility" : "hidden"}_16px.png`);
    };
    showDataView();
    dataView.onclick = () => {
      persistent = !persistent;
      showDataView();
      try { localStorage.setItem(dataViewKey, String(persistent)); } catch { /* use the current session setting */ }
    };
    box.onchange = () => {
      dataView.hidden = !box.checked;
      void m.setLayout(box.checked);
    };
    // dogma.const.attributeJumpDriveRange, in light-years, from the active fitted hull.
    const rangeAttribute = 867;
    const jump = focusButton(STAR_MAP_POINTERS.jumpRange, "Show jump range", "jump_range_map");
    const jumpOptions = document.createElement("label");
    const exclude = document.createElement("input");
    exclude.type = "checkbox";
    jumpOptions.append(exclude, document.createTextNode(" Exclude ineligible systems"));
    const jumpKey = `companion.user.${s.store.session.get().accountID ?? "local"}.mapJumpRange`;
    let showJump = true;
    try {
      showJump = localStorage.getItem(jumpKey) !== "false";
      exclude.checked = localStorage.getItem(`${jumpKey}.exclude`) === "true";
    } catch { /* use native defaults */ }
    const updateJumpRange = () => {
      const fit = s.store.fitting.get();
      const active = s.store.flight.get().status?.shipID ?? s.store.inventory.get().activeShipID;
      const value = active !== null && active === fit.activeShipID ? fit.shipAttributes?.[rangeAttribute] : null;
      const range = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
      jump.hidden = range === 0;
      jump.disabled = range === 0;
      jump.setAttribute("aria-pressed", String(showJump));
      jump.title = range > 0 ? `Jump range (${range.toLocaleString("en-US", { maximumFractionDigits: 2 })} ly)` : "Show jump range";
      jumpOptions.hidden = range === 0 || !showJump;
      m.setJumpRange(currentMapSystem(), showJump ? range : 0, exclude.checked);
    };
    jump.onclick = () => {
      showJump = !showJump;
      try { localStorage.setItem(jumpKey, String(showJump)); } catch { /* use the current session setting */ }
      updateJumpRange();
    };
    exclude.onchange = () => {
      try { localStorage.setItem(`${jumpKey}.exclude`, String(exclude.checked)); } catch { /* use the current session setting */ }
      updateJumpRange();
    };
    jump.hidden = jumpOptions.hidden = true;
    layout.append(abstract, current, home, dataView, jump, jumpOptions);
    m.root.appendChild(layout);
    mapHost.appendChild(m.root);
    m.start();
    // the destination path (starmap GetDestinationPath: the pilot's system, then each waypoint's way and the waypoint)
    void s.flow.loadStarMap().then((data) => {
      if (starMap !== m) return;
      m.build(data, currentMapSystem());
      current.disabled = home.disabled = false;
      const location = requestedMapLocation;
      if (location && !location.zoom) m.select(location.id);
      void m.setLayout(box.checked).then(() => {
        const target = requestedMapLocation;
        if (starMap === m && target?.zoom) m.selectLocation(target.id);
      });
      const stopSecurity = s.flow.modifiedSecurity.subscribe(levels => m.setModifiedSecurity(levels));
      const stop = s.flow.hudRoute.subscribe(route => {
        if (starMap === m) m.setRoute(route?.systems ?? []);
      });
      const filters = mountStarMapFilterControls(m, s, () => open("miningLedger"));
      mapFilters = filters;
      const stopFit = s.store.fitting.subscribe(updateJumpRange);
      const stopFlight = s.store.flight.subscribe(updateJumpRange);
      const stopInventory = s.store.inventory.subscribe(updateJumpRange);
      if (!s.store.fitting.get().shipAttributes) void s.flow.loadFitting().catch(() => {});
      if (requestedMapMode !== "empire") filters.setMode(requestedMapMode, mapInFront, requestedSecurityLevel);
      m.root.addEventListener("star-map-closed", () => { stop(); stopSecurity(); stopFit(); stopFlight(); stopInventory(); filters.dispose(); }, { once: true });
    }).catch((e) => {
      notify({ kind: "danger", title: "Map", detail: e instanceof Error ? e.message : String(e) });
    });
    (window as unknown as { __starMap: unknown }).__starMap = m;
  }
  onDestroy(() => toggleStarMap(false));

  /**
   * The in-space commands the session runs (in space only): CmdReloadAmmo (Ctrl+R: shipUI.OnReloadAmmo - the rack's
   * Reload All, the modules reloading now left out); CmdDronesEngage (F: droneFunctions.PerformPrimaryAction - the drones
   * the pilot controls at the active target, the first locked) and CmdDronesReturnToBay (Shift+R: entity.CmdReturnBay of
   * every drone). True where the command was one of these.
   */
  const spaceWindows = (): HTMLElement[] => [...(windowsEl?.querySelectorAll<HTMLElement>(":scope > section.pw") ?? [])];
  type WindowChoice = { label: string; z: number; select: () => void };
  let switchList = $state.raw<WindowChoice[]>([]);
  let switchIndex = $state(0);
  function cycleWindows(direction: 1 | -1): void {
    if (switchList.length) {
      switchIndex = (switchIndex + direction + switchList.length) % switchList.length;
      return;
    }
    const list = wins.map(({ id, z }) => ({ label: tabLabel(id), z, select: () => showPlayWindow(id) }));
    for (const { frame, caption } of flightPopups) list.push({
      label: caption(), z: frame.z, select: () => restorePopup(frame),
    });
    const floating = spaceWindows().filter(w => w.style.display !== "none");
    for (const el of floating) {
      const label = el.querySelector(".pw-caption")?.textContent?.trim();
      if (!label) continue;
      list.push({ label, z: Number(el.style.zIndex) || 0, select() {
        if (!el.isConnected) return;
        windowLayer.raise(el);
        el.dispatchEvent(new Event("companion:restore-window"));
      } });
    }
    list.sort((a, b) => b.z - a.z);
    if (!list.length) return;
    const open = wins.some(w => !w.minimized) || flightPopups.some(row => !row.frame.minimized) || floating.some(w => !w.classList.contains("minimized"));
    list.push({ label: open ? "Minimize all windows" : "Restore all windows", z: 0,
      select: () => { playWindowCommand("CmdToggleMinimizeMaximizeAllWindows"); } });
    switchList = list;
    switchIndex = direction < 0 ? list.length - 1 : open && list.length > 2 ? 1 : 0;
  }
  function chooseWindow(index: number) {
    const choice = switchList[index];
    switchList = [];
    if (stage === "game" && !systemMenu && !document.querySelector('.client-dialog, [aria-modal="true"]')) choice?.select();
  }

  const canToggleWindowMode = windowModeShortcut();
  function reportDisplayError(error: unknown) {
    notify({ kind: "warn", title: "Display", detail: (error as Error).message || "Unable to change the display mode." });
  }
  function resetDisplay() { void resetViewport().catch(reportDisplayError); }

  const captureTarget = $derived(stage !== "game" || !session || planetInMode || viewingStructureExterior || controllingMetenox
    ? null : spaceViewActive ? "Space" : "Hangar");
  let capturing = $state.raw<AbortController | null>(null);
  $effect(() => {
    // Never carry a capture across a logout or a scene switch.
    if (session && captureTarget) return () => { capturing?.abort(); capturing = null; };
  });
  async function saveScene() {
    if (capturing) return;
    const scene = captureTarget, owner = session;
    if (!scene || !owner) {
      notify({ kind: "info", title: "Screenshot", detail: "Open the hangar or space view to save a scene." });
      return;
    }
    const request = new AbortController();
    capturing = request;
    try {
      const png = await captureScene(scene, request.signal);
      if (request.signal.aborted || owner !== session || scene !== captureTarget) return;
      if (!png) throw new Error("The current scene could not be saved.");
      downloadFrame(png);
    } catch (error) { reportDisplayError(error); }
    finally { if (capturing === request) capturing = null; }
  }
  function displayCommand(cmd: string, e: KeyboardEvent): boolean {
    if (cmd !== "WinCmdToggleWindowed" && cmd !== "CmdResetMonitor" && cmd !== "OpenMonitor" && cmd !== "PrintScreen") return false;
    if (e.defaultPrevented || systemMenu || document.querySelector('.client-dialog, [aria-modal="true"]')) return true;
    e.preventDefault();
    if (e.repeat) return true;
    if (cmd === "PrintScreen") void saveScene();
    else if (cmd === "OpenMonitor") open("engineTools");
    else if (cmd === "CmdResetMonitor") resetDisplay();
    else if (canToggleWindowMode()) void setWindowed(!!document.fullscreenElement).catch(reportDisplayError);
    return true;
  }
  let printPressed = false;
  function releaseShortcut(e: KeyboardEvent) {
    if (e.code === "PrintScreen") {
      // Some browsers only deliver the release of the physical Print Screen key.
      if (!printPressed && commandForKey(e) === "PrintScreen") onKey(e);
      printPressed = false;
    }
    dismissPointerOverlay();
    if (e.key === "Control" && switchList.length) chooseWindow(switchIndex);
  }
  function cancelWindowChoice() {
    printPressed = false;
    switchList = [];
    dismissPointerOverlay();
  }

  function playWindowCommand(cmd: string): boolean {
    const s = session;
    if (cmd === "CmdForceFadeFromBlack") {
      if (fadeEl && Number(getComputedStyle(fadeEl).opacity) > 0) fadeTo(0, 100);
      return true;
    }
    if (!s || planetInMode) return false;
    if (cmd === "OpenProbeScanner") { open("scanner"); return true; }
    if (cmd === "OpenMoonScan") { if (canSurveyMoons) toggleAppWindow("moonScan"); return true; }
    if (cmd === "OpenSeason") {
      if (windowsEl?.querySelector(`[data-win="finder"] [data-agency-group="${SEASONS_GROUP_ID}"]`)) {
        closePlayWindow("finder");
      } else {
        void s.flow.agencySeasons().then(({ active, choices }) => {
          if (session === s && !planetInMode && (active || choices.length)) openAgencyGroup(SEASONS_GROUP_ID);
        }).catch(() => {});
      }
      return true;
    }
    if (cmd === "CmdPrevStackedWindow" || cmd === "CmdNextStackedWindow") {
      const view = stackable(activeWinKey) ? stackById.get(activeWinKey) : undefined;
      if (!view || view.active !== activeWinKey) return false;
      const next = stepStack(view, cmd === "CmdNextStackedWindow" ? 1 : -1);
      if (next) showPlayWindow(next);
      return true;
    }
    if (cmd === "CmdBack" || cmd === "CmdForward") {
      const active = wins.find(w => w.id === activeWinKey && !w.minimized);
      if (!active || stackHidden(active.id)) return false;
      const direction = cmd === "CmdBack" ? "back" : "forward";
      if (active.id === "inventory") {
        dispatchEvent(new CustomEvent("companion:cmd-" + direction));
        return true;
      }
      const control = windowsEl?.querySelector<HTMLButtonElement>(
        `.win.focused[data-win="${active.id}"] button[data-window-history="${direction}"]`);
      if (!control) return false;
      if (!control.disabled && !control.closest("[inert]") && control.getClientRects().length) control.click();
      return true;
    }
    // CmdToggleCollapseAllWindows: registry.ToggleCollapseAllWindows - with none remembered, every floating window not
    // collapsed collapsed and remembered (windowToggleState), and where none was, every collapsed one expanded; with some
    // remembered, those still collapsed expanded and the memory cleared. (A window's collapse here is its minimize: the
    // space windows' Collapse / Expand, the page's own windows' put-away.)
    if (cmd === "CmdToggleCollapseAllWindows") {
      const spaceWins = spaceWindows();
      if (collapseToggleState.length) {
        const keep = new Set(collapseToggleState);
        wins = wins.map((w) => (keep.has(w.id) && w.minimized ? { ...w, minimized: false } : w));
        for (const { frame } of flightPopups) if (keep.has(frame.id)) frame.minimized = false;
        for (const w of spaceWins) if (keep.has(w) && w.classList.contains("minimized")) w.querySelector<HTMLElement>(".pw-min")?.click();
        collapseToggleState = [];
        return true;
      }
      const state: (string | HTMLElement)[] = [];
      wins = wins.map((w) => { if (w.minimized) return w; state.push(w.id); return { ...w, minimized: true }; });
      for (const { frame } of flightPopups) if (!frame.minimized) { state.push(frame.id); frame.minimized = true; }
      for (const w of spaceWins) if (!w.classList.contains("minimized")) { state.push(w); w.querySelector<HTMLElement>(".pw-min")?.click(); }
      if (!state.length) {
        wins = wins.map((w) => (w.minimized ? { ...w, minimized: false } : w));
        for (const { frame } of flightPopups) frame.minimized = false;
        for (const w of spaceWins) if (w.classList.contains("minimized")) w.querySelector<HTMLElement>(".pw-min")?.click();
      }
      collapseToggleState = state;
      return true;
    }
    if (cmd === "CmdToggleMinimizeMaximizeAllWindows") {
      const anyOpen = wins.some(w => !w.minimized) || flightPopups.some(row => !row.frame.minimized) ||
        spaceWindows().some(w => !w.classList.contains("minimized"));
      for (const { frame } of flightPopups) frame.minimized = anyOpen;
      wins = wins.map((w) => ({ ...w, minimized: anyOpen }));
      for (const w of spaceWindows()) if (w.classList.contains("minimized") !== anyOpen) w.querySelector<HTMLElement>(".pw-min")?.click();
      return true;
    }
    if (s.flow.fighters.command(cmd)) return true;
    const inventory = dockedInventoryCommand(cmd);
    if (inventory) { dockedWindow(inventory); return true; }
    if (cmd === "OpenStructureCargo") { openStructureCargo(); return true; }
    const hold = activeHoldCommand(cmd);
    if (hold) { void activeHoldWindow(s, hold); return true; }
    if (cmd === "CmdOpenNewMessage") {
      open("mail");
      focusMail({ kind: "newMessage" });
      return true;
    }
    if (cmd === "OpenCombatAnomaliesInAgency" || cmd === "OpenFactionWarfareInAgency" || cmd === "OpenEncounterSurveillanceSystemInAgency") {
      openAgencyGroup(cmd === "OpenCombatAnomaliesInAgency" ? 38 : cmd === "OpenFactionWarfareInAgency" ? 46 : 65);
      return true;
    }
    // carbonui command.py's window commands on the page's windows, the active one the one on top that is not minimized:
    // CmdCloseActiveWindow (Ctrl-W) its close (CloseByUser), CmdMinimizeActiveWindow its minimize, CmdCloseAllWindows
    // (Ctrl-Alt-W) every window closed, CmdToggleMinimizeMaximizeAllWindows all minimized where any is open, else all back
    // (the active window is uicore.registry.GetActive: the one window pressed or opened last, of any kind - activeWinKey,
    // or the active PlayWindow; Window.CloseByUser does nothing for a window that is not killable (the Drones window))
    if (cmd === "CmdCloseActiveWindow" || cmd === "CmdMinimizeActiveWindow") {
      const close = cmd === "CmdCloseActiveWindow";
      const active = activeWinKey === null ? undefined : wins.find((w) => w.id === activeWinKey && !w.minimized);
      if (active) {
        if (close) { if (active.id !== "drones" && active.id !== "chat") closePlayWindow(active.id, true); }
        // (Window.Minimize: SetFocus(None) - none active after)
        else minimizePlayWindow(active.id);
        return true;
      }
      const saleOpen = session?.flow.assetSaleAsked.get();
      if (session && activeWinKey === sellItemsID && saleOpen && !saleOpen.busy) {
        if (close) { void playUiEvent("ui_object_close_play"); void session.flow.answerAssetSale(saleOpen.n, null); activeWinKey = null; return true; }
      }
      if (activeWinKey === marketActionID && marketActionAsked.get()) {
        if (close) { void playUiEvent("ui_object_close_play"); closeMarketActionWindow(); activeWinKey = null; return true; }
      }
      const popup = flightPopups.find(row => row.frame.id === activeWinKey && !row.frame.minimized);
      if (popup) {
        if (close) { void playUiEvent("ui_object_close_play"); popup.close(); }
        else toggleJournalMinimize(popup.frame);
        return true;
      }
      const bay = bayWindows.find((b) => b.win.id === activeWinKey);
      if (bay) {
        if (close) { void playUiEvent("ui_object_close_play"); closeBay(bay.key); } else { bay.win.minimized = true; activeWinKey = null; }
        return true;
      }
      if (activeWinKey === containerWin.id && spaceContainer) {
        if (close) { void playUiEvent("ui_object_close_play"); void s.flow.openContainer(null); } else { containerWin.minimized = true; activeWinKey = null; }
        return true;
      }
      const pw = document.querySelector<HTMLElement>(".pw.pw-active");
      if (pw && !pw.classList.contains("minimized")) pw.querySelector<HTMLElement>(close ? ".pw-close" : ".pw-min")?.click();
      return true;
    }
    // (the space view's own windows too: one that can be closed (IsKillable) closed, one that cannot minimized)
    if (cmd === "CmdCloseAllWindows") {
      const guarded = wins.filter(win => closeGuards.has(win.id));
      const othersOpen = guarded.length !== wins.length || flightPopups.length > 0 || marketActionAsked.get() !== null;
      if (othersOpen) void playUiEvent("ui_object_close_play");
      closeRepairShop();
      wins = guarded;
      for (const popup of flightPopups) popup.close();
      closeMarketActionWindow();
      { const saleOpen = session?.flow.assetSaleAsked.get(); if (saleOpen) void session!.flow.answerAssetSale(saleOpen.n, null); }
      for (const win of guarded) closePlayWindow(win.id, !othersOpen);
      for (const w of spaceWindows()) {
        const close = w.querySelector<HTMLElement>(".pw-close");
        if (close) close.click();
        else if (!w.classList.contains("minimized")) w.querySelector<HTMLElement>(".pw-min")?.click();
      }
      return true;
    }
    return false;
  }

  function sendFleetBarBroadcast(name: FleetBarBroadcast): void {
    if (!session) return;
    if (docked) {
      const dialog = dockedStructureID === null ? "FleetCannotDoInStation" : "FleetCannotDoInStructure";
      session.flow.sayDialog(dialog, null, "You must be in space to broadcast.");
      return;
    }
    spaceCommand(`CmdFleetBroadcast_${name}`);
  }

  function spaceCommand(cmd: string): boolean {
    const s = session;
    if (!s || planetInMode) return false;
    if (cmd === "CmdCycleFleetBroadcastScope") { s.flow.cycleBroadcastScope(); return true; }
    if (!spaceViewActive) return false;
    if (cmd === "CmdToggleCombatView") {
      if (view && s.store.flight.get().status?.inSpace && hasElevatedPlayerRole(s.store.station.get().online?.role)) {
        view.setCombatView(!view.observing);
      }
      return true;
    }
    const say = (title: string) => (cause: unknown) => notify({ kind: "danger", title, detail: cause instanceof Error ? cause.message : String(cause) });
    // eveCommands.CmdToggleAutopilot only operates in space. The HUD,
    // the destination menu and Ctrl+S must switch the same run.
    if (cmd === "CmdToggleAutopilot") {
      if (inControlSeat) return true;
      if (s.flow.autopilotOn.get()) s.flow.deactivateAutopilot();
      else void s.flow.activateAutopilot().catch(say("Autopilot"));
      return true;
    }
    const stance = stanceCommands.find(mode => mode.command === cmd);
    if (stance) {
      void s.flow.shipStances.change(stance.id).catch(say("Tactical modes"));
      return true;
    }
    if (cmd === "OpenMiningScanResultsWindow") {
      if (wins.some(win => win.id === "miningScan")) wins = closeWindow(wins, "miningScan");
      else open("miningScan");
      return true;
    }
    if (cmd === "CmdMiningScan") {
      if (canOpenMiningScan()) void flightMiningSurvey.scan().catch(say("Mining Scan"));
      return true;
    }
    // CmdCompressAllOreInCurrentship (eveCommands): in space, every compressible stack in the ship's harvestable ore holds
    if (cmd === "CmdCompressAllOreInCurrentship") {
      if (docked) return true;
      void (async () => {
        await s.flow.loadMiningHolds().catch(() => {});
        const types = await compressibleTypes();
        const items = s.store.mining.get().holds.filter((h) => (HARVESTABLE_ORE_HOLDS as readonly string[]).includes(h.key))
          .flatMap((h) => h.items ?? []).filter((i) => types.has(i.typeID));
        const templates = s.store.words.get().templates;
        await compressItemsInSpace(s.store, s.flow, items, (label, own) => (typeof templates[label] === "string" && templates[label] ? plainText(String(templates[label])) : own));
      })().catch(say("Compress"));
      return true;
    }
    if (cmd === "CmdReloadAmmo") {
      void s.flow.reloadAll().catch(say("Reload all"));
      return true;
    }
    if (cmd === "CmdToggleSystemMenu") { toggleSystemMenu(); return true; }
    // CmdHideUI leaves the scene visible. Body-mounted HUD popups need separate dismissal.
    if (cmd === "CmdHideUI") {
      if (systemMenu) return true;
      if (document.body.classList.toggle("companion-ui-hidden")) view?.legacyHud?.closePopups();
      return true;
    }
    // Route commands through the palette so buttons and shortcuts share readiness and error handling.
    if (cmd === "CmdRefreshProbeScan" || cmd === "CmdIncreaseProbeScanRange" || cmd === "CmdDecreaseProbeScanRange") {
      if (docked || (!view?.probePanelVisible && !wins.some((w) => w.id === "scanner" && !w.minimized))) return true;
      if (cmd === "CmdRefreshProbeScan") window.dispatchEvent(new CustomEvent("companion:probe-scan-confirm"));
      else window.dispatchEvent(new CustomEvent("companion:probe-scale", { detail: cmd === "CmdIncreaseProbeScanRange" ? 1 : -1 }));
      return true;
    }
    // CmdFleetBroadcast_EnemySpotted (Z): fleetSvc.SendBroadcast_EnemySpotted with GetNearestBall - the nearest belt, moon,
    // planet, acceleration gate, stargate, station or structure of the ballpark
    const nearestBall = () => {
      const snap = s.store.space.get().snapshot;
      const ego = snap?.entities.find((e) => e.itemID === snap?.ship?.itemID) ?? null;
      const NEAR_GROUPS = new Set([9, 8, 7, 366, 10, 15]);
      let near: { itemID: number; typeID: number | null } | null = null, best = Infinity;
      for (const e of snap?.entities ?? []) {
        if (!ego || !(NEAR_GROUPS.has(e.groupID ?? -1) || e.categoryID === 65)) continue;
        const d = Math.hypot(e.position.x - ego.position.x, e.position.y - ego.position.y, e.position.z - ego.position.z); // (the entities carry position, not x / y / z: every distance was 0, so the first of them was sent)
        if (d < best) { best = d; near = { itemID: e.itemID, typeID: e.typeID ?? null }; }
      }
      return near;
    };
    if (cmd === "CmdFleetBroadcast_EnemySpotted") {
      void s.flow.broadcastEnemySpotted(nearestBall()?.itemID ?? null).catch(say("Fleet"));
      return true;
    }
    // The fleet's other broadcasts (eveCommands CmdFleetBroadcast_*, no default keys): NeedBackup, HoldPosition and
    // Location with the nearest ball, InPosition with its type too (fleetSvc 1019 to 1128); JumpBeacon with the
    // pilot's own beacon (GetActiveBeaconForChar: UserError NoActiveBeacon without one); HealArmor / HealShield /
    // HealCapacitor on the pilot's own ship in the bubble
    const GLOBAL_BROADCASTS = { CmdFleetBroadcast_NeedBackup: "NeedBackup", CmdFleetBroadcast_HoldPosition: "HoldPosition", CmdFleetBroadcast_InPosition: "InPosition", CmdFleetBroadcast_Location: "Location" } as const;
    const global = GLOBAL_BROADCASTS[cmd as keyof typeof GLOBAL_BROADCASTS];
    if (global) {
      const near = nearestBall();
      void s.flow.broadcastToFleet(global, near?.itemID ?? null, global === "InPosition" ? near?.typeID ?? null : null).catch(say("Fleet"));
      return true;
    }
    // CmdFleetGroup: in a fleet, a commander's (fleetCmdrRoles) fleetSvc.Regroup
    if (cmd === "CmdFleetGroup") {
      const fleetState = s.store.fleet.get();
      const me = s.store.station.get().online?.characterID ?? null;
      const mine = (fleetState.fleet?.initState.value.members ?? []).find((m) => Number(m.charID) === me);
      if (fleetState.availability === "ready" && mine && (mine.role === 1 || mine.role === 2 || mine.role === 3)) void s.flow.regroupFleet().catch(say("Fleet"));
      return true;
    }
    // CmdClearFleetBroadcastIcons: in a fleet, fleetSvc.ClearWatchlistBroadcastHistory - with the watch list open its
    // broadcast icons cleared (the page's watch list draws none) and CustomNotify UI/Fleet/BroadcastIconsCleared
    if (cmd === "CmdClearFleetBroadcastIcons") {
      if (s.store.fleet.get().availability === "ready" && wins.some((w) => w.id === "watchlist")) {
        s.store.apply({ type: "fleet/watch-icons-cleared" });
        const t = s.store.words.get().templates["UI/Fleet/BroadcastIconsCleared"];
        const text = typeof t === "string" && t !== "" ? plainText(t) : "Broadcast icons cleared";
        s.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text);
      }
      return true;
    }
    if (cmd === "CmdFleetBroadcast_JumpBeacon") {
      const me = s.store.character.get().selectedCharacterID;
      const beacon = me === null ? null : s.store.fleet.get().jumpBeacons?.[String(me)] ?? null;
      if (beacon === null) s.flow.sayDialog("NoActiveBeacon", null, "You do not have an active beacon.");
      else void s.flow.broadcastToFleet("JumpBeacon", beacon.beaconID, beacon.typeID).catch(say("Fleet"));
      return true;
    }
    const HEAL_BROADCASTS = { CmdFleetBroadcast_HealArmor: "HealArmor", CmdFleetBroadcast_HealShield: "HealShield", CmdFleetBroadcast_HealCapacitor: "HealCapacitor" } as const;
    const heal = HEAL_BROADCASTS[cmd as keyof typeof HEAL_BROADCASTS];
    if (heal) {
      const shipID = s.store.space.get().snapshot?.ship?.itemID ?? null;
      if (shipID !== null) void s.flow.broadcastHealMe(heal, shipID).catch(say("Fleet"));
      return true;
    }
    // The drone commands (eveCommands.py): each on the drones this ship controls in space (michelle.GetDrones).
    const DRONE_COMMANDS = ["CmdDronesEngage", "CmdDronesReturnToBay", "CmdDronesReturnAndOrbit", "CmdLaunchFavoriteDrones",
      "CmdReconnectToDrones", "CmdToggleAggressivePassive", "CmdToggleDroneFocusFire"];
    if (DRONE_COMMANDS.includes(cmd)) {
      if (inControlSeat) return true;
      const snap = s.store.space.get().snapshot;
      const characterID = s.store.character.get().selectedCharacterID;
      const word = (label: string, args: Record<string, unknown>, own: string) => {
        const t = s.store.words.get().templates[label];
        return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args as never, { nameOf: () => null } as never)) : own;
      };
      // CmdToggleAggressivePassive / CmdToggleDroneFocusFire: the setting toggled, told to the server (droneSettings.py)
      if (cmd === "CmdToggleAggressivePassive" || cmd === "CmdToggleDroneFocusFire") {
        if (characterID === null) return true;
        const name = cmd === "CmdToggleAggressivePassive" ? "aggressive" : "focusFire";
        const now = setDroneSetting(characterID, name, !droneSettingsFor(characterID)[name]);
        void s.flow.changeDroneSettings(now, name).catch(say("Drones"));
        return true;
      }
      // CmdLaunchFavoriteDrones: in space, the favourite group's drones in the bay, else every drone in the bay
      if (cmd === "CmdLaunchFavoriteDrones") {
        if (!snap?.ship) return true;
        const bayIDs = (s.store.drones.get().bay ?? []).map((stack) => stack.itemID);
        const bay = dronesToLaunch(snap.ship.typeID ?? null, bayIDs, (s.store.drones.get().inSpace ?? []).map((d) => d.itemID));
        if (bay.length) void s.flow.launchDrones(bay).catch(say("Drones"));
        return true;
      }
      const inSpace = s.store.drones.get().inSpace;
      if (cmd === "CmdReconnectToDrones") {
        const status = s.store.flight.get().status;
        if (!snap?.inSpace || !snap.ship || snap.stateValid === false || s.store.space.get().error ||
            !status?.inSpace || status.shipID !== snap.ship.itemID || status.solarSystemID !== snap.solarSystemID ||
            status.structureID || !characterID) return true;
        const lost = lostDroneIDs(snap.entities, characterID);
        const notice = lost.length ? word("UI/Messages/ReconnectFoundDrones", {}, "Found drones to reconnect to") : word("UI/Messages/ReconnectFoundNoDrones", {}, "Found no drones to reconnect to");
        s.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", notice]] }, notice);
        if (lost.length) void s.flow.reconnectDrones(lost).catch(say("Drones"));
        return true;
      }
      const ids = orderableDroneIDs(inSpace, snap?.entities ?? null, snap?.ship?.itemID ?? null);
      const target = activeTargetID.get();
      if (cmd === "CmdDronesReturnToBay" || cmd === "CmdDronesReturnAndOrbit") {
        if (ids.length === 0) return true;
        const toBay = cmd === "CmdDronesReturnToBay";
        void (toBay ? s.flow.recallDrones(ids) : s.flow.returnDronesAndOrbit(ids)).then(() => {
          // with an active target the client says what the drones were told (the Command notice)
          if (target === null) return;
          const text = toBay ? word("UI/Commands/DronesReturningToDroneBay", {}, "Drones returning to drone bay")
            : word("UI/Commands/DronesReturningAndOrbiting", {}, "Drones returning and orbiting");
          s.flow.sayDialog("Command", { type: "dict", entries: [["command", text]] }, text);
        }).catch(say("Drones"));
        return true;
      }
      droneOrder("primary", ids);
      return true;
    }
    return false;
  }

  /**
   * The drone orders the window's buttons, the keys and the space menu (menusvc._DroneMenu) give, for the drones named:
   * PerformPrimaryAction (combat drones EngageTarget, salvage drones Salvage, mining drones MineRepeatedly, each at the
   * active target; DroneCommandRequiresActiveTarget without one, but a salvage), Return and Orbit, Return to Drone Bay
   * (the Command notice with an active target), Scoop to Drone Bay.
   */
  function droneOrder(kind: "primary" | "orbit" | "bay" | "scoop" | "abandon", ids: readonly number[]): void {
    const s = session;
    if (!s || ids.length === 0) return;
    const say = (title: string) => (cause: unknown) => notify({ kind: "danger", title, detail: cause instanceof Error ? cause.message : String(cause) });
    const word = (label: string, args: Record<string, unknown>, own: string) => {
      const t = s.store.words.get().templates[label];
      return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args as never, { nameOf: () => null } as never)) : own;
    };
    const inSpace = s.store.drones.get().inSpace;
    const target = activeTargetID.get();
    if (kind === "scoop") { void s.flow.scoopDrones(ids).catch(say("Drones")); return; }
    if (kind === "abandon") { void s.flow.abandonDrones(ids).catch(say("Drones")); return; }
    if (kind === "orbit" || kind === "bay") {
      const toBay = kind === "bay";
      void (toBay ? s.flow.recallDrones(ids) : s.flow.returnDronesAndOrbit(ids)).then(() => {
        if (target === null) return;
        const text = toBay ? word("UI/Commands/DronesReturningToDroneBay", {}, "Drones returning to drone bay")
          : word("UI/Commands/DronesReturningAndOrbiting", {}, "Drones returning and orbiting");
        s.flow.sayDialog("Command", { type: "dict", entries: [["command", text]] }, text);
      }).catch(say("Drones"));
      return;
    }
    {
      const groupOf = (typeID: number) => s.store.names.get().resolved[nameKey("typeGroup", typeID)] ?? null;
      const salvage = salvageDroneIDs(ids, inSpace, groupOf);
      const mining = miningDroneIDs(ids, inSpace, groupOf);
      const combat = ids.filter((id) => !salvage.includes(id) && !mining.includes(id));
      void (async () => {
        const needTarget = () => {
          s.flow.sayDialog("DroneCommandRequiresActiveTarget", null, "You need an active target to do that.");
          return false;
        };
        if (combat.length) {
          if (target === null) return needTarget();
          await s.flow.engageDrones(combat, target);
          const name = activeTargetName.get() ?? "";
          const text = word("UI/Inflight/DronesEngaging", { name }, `Drones engaging ${name}`);
          s.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text);
        }
        if (salvage.length) await s.flow.salvageDrones(salvage, target);
        if (mining.length) {
          if (target === null) return needTarget();
          await s.flow.mineWithDrones(mining, target);
        }
        return true;
      })().catch(say("Drones"));
    }
  }

  // the middle and side mouse buttons as keys to the command service (uilib._OnMiddleMouseDown / _OnOtherMouseDown)
  $effect(() => mouseButtonsAsKeys());
  let pointerOverlaySession = $state<string | null>(null);

  function dismissPointerOverlay() {
    pointerOverlaySession = null;
  }

  $effect(() => onShortcutsChanged(dismissPointerOverlay));
  $effect(() => {
    if (stage !== "game" || systemMenu || pointerOverlaySession !== session?.id) dismissPointerOverlay();
  });

  /** A key press as the client's command it is the default shortcut of (the command service's accelerators). */
  function onKey(e: KeyboardEvent) {
    if (document.querySelector("dialog[data-avatar][open]")) return;
    if (e.type === "keydown" && e.code === "PrintScreen") printPressed = true;
    if (stage !== "game") return;
    // An active message box owns Escape and keyboard input while a pilot decides.
    if (e.defaultPrevented || document.querySelector('.client-dialog[role="alertdialog"][data-in-front="true"]')) return;
    if (probeFilterKey(e)) return;
    const cmd = commandForKey(e);
    if (cmd !== UI_POINTER_COMMAND) dismissPointerOverlay();
    const t = e.target as HTMLElement | null;
    // (Escape closes the system menu from any of its settings: the menu opens with the first of them focused)
    const leavesMenu = cmd === "OnEsc" && systemMenu;
    if (t && !leavesMenu && !scannerControlCommand(cmd, t) && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (switchList.length && (cmd === "OnEsc" || e.key === "Enter")) {
      e.preventDefault();
      if (cmd === "OnEsc") cancelWindowChoice();
      else chooseWindow(switchIndex);
      return;
    }
    // A browser may reserve Ctrl+Tab. Ctrl+` cycles the same list if that key is free.
    const alternate = cmd === null && e.ctrlKey && !e.altKey && !e.metaKey && e.code === "Backquote";
    if (cmd === "OnCtrlTab" || cmd === "OnCtrlShiftTab" || alternate) {
      if (systemMenu || e.defaultPrevented || planetInMode || document.querySelector('.client-dialog, [aria-modal="true"]')) return;
      e.preventDefault();
      cycleWindows(e.shiftKey ? -1 : 1);
      return;
    }
    if (switchList.length) return;
    if (cmd === UI_POINTER_COMMAND && session && !systemMenu && !e.defaultPrevented) {
      e.preventDefault();
      if (!e.repeat) pointerOverlaySession = session.id;
      return;
    }
    if (cmd === null || (cmd === "OpenRaffleWindow" && !hyperNetAvailable)) return;
    if (displayCommand(cmd, e)) return;
    if (cmd === "OpenConfigMenu") {
      if (!e.defaultPrevented && !e.repeat) toggleSystemMenu();
      e.preventDefault();
      return;
    }
    if (cmd === "CmdExitStation" || cmd === "CmdAbortUndock" || cmd === "CmdLogOff" || cmd === "OpenAuraGuidance") {
      if (!session || systemMenu || e.defaultPrevented || document.querySelector('.client-dialog, [aria-modal="true"]')) return;
      e.preventDefault();
      if (e.repeat) return;
      if (cmd === "CmdAbortUndock") abortUndock();
      else if (cmd === "CmdExitStation") { if (docked && !inControlSeat && !planetInMode) void undock(); }
      else if (cmd === "CmdLogOff") { if (!undockPending) neocomOpen("logoff"); }
      else open("auraGuidance");
      return;
    }
    if (cmd === "CmdEnterStructure" || cmd === "CmdEnterHangar") {
      if (dockedStructureID === null || systemMenu || e.defaultPrevented) return;
      e.preventDefault();
      if (!e.repeat) changeDockedView(cmd === "CmdEnterStructure" ? "exterior" : "hangar");
      return;
    }
    if (cmd === "OpenMilitia" || cmd === "OpenFwEnlistment" || cmd === "OpenInsurgencyDashboard" || cmd === "OpenRelevantFWWindow") {
      e.preventDefault();
      openTheatersOfWar(cmd === "OpenMilitia" ? "warfare" : cmd === "OpenFwEnlistment" ? "enlistment" : cmd === "OpenInsurgencyDashboard" ? "insurgencies"
        : relevantMilitiaPage(session?.store.station.get().online?.warFactionID ?? null));
      return;
    }
    // CmdToggleMap (F10): the map; OnEsc: the map closed first, else the system menu (EscapeCommand)
    if (e.repeat && (cmd === "CmdHideUI" || cmd === "CmdToggleMap")) { e.preventDefault(); return; }
    if (cmd === "CmdToggleMap") { e.preventDefault(); toggleStarMap(); return; }
    if (cmd === "CmdToggleSolarSystemMap" && dockMap) {
      if (e.defaultPrevented || systemMenu || document.querySelector('.client-dialog, [aria-modal="true"]')) return;
      e.preventDefault();
      if (e.repeat) return;
      if (probeScannerSuppressed(locationSystem)) cannotProbeScan();
      else void dockMap.toggle();
      return;
    }
    if (cmd === "OpenMapBrowser") {
      if (!session || systemMenu || e.defaultPrevented) return;
      const { solarSystemID } = sessionPlace(session.store.flight.get().status, session.store.station.get().online);
      if (solarSystemID === null) return;
      e.preventDefault();
      if (!e.repeat) {
        if (mapBrowserRequest) mapBrowserRequest = null;
        else showSystemInMapBrowser(solarSystemID);
      }
      return;
    }
    // CmdToggleAudio (Ctrl-Alt-Shift-F12): settings.public.audio audioEnabled flipped (the audio handler activated or
    // deactivated), nothing said
    if (cmd === "CmdToggleAudio") { e.preventDefault(); setGfx({ audioEnabled: !gfx().audioEnabled }); return; }
    // OpenEveMenu (\): neocom.ToggleEveMenu - the shown Neocom's EVE button pressed (the menu opened or shut)
    if (cmd === "OpenEveMenu") {
      const eve = [...document.querySelectorAll<HTMLElement>(".neocom .eve")].find((el) => el.offsetParent !== null);
      if (!eve) return;
      e.preventDefault();
      eve.click();
      return;
    }
    // CmdSetSearchBarFocus (Shift-S): OnSetSearchBarFocus - InfoPanelSearch gives its edit the focus (no panel shown,
    // nothing)
    if (cmd === "CmdSetSearchBarFocus") {
      const edit = document.querySelector<HTMLInputElement>(".ip-search-edit");
      if (!edit) return;
      e.preventDefault();
      edit.focus();
      return;
    }
    // CmdSetChatChannelFocus (Space): focus.SetChannelFocus - the chat window (the focus channel; none open, nothing)
    // maximized and its input given the focus
    if (cmd === "CmdSetChatChannelFocus") {
      const chat = wins.find((w) => w.id === "chat");
      if (!chat) return;
      e.preventDefault();
      if (chat.minimized) wins = toggleMinimize(wins, "chat");
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".send-box textarea")?.focus());
      return;
    }
    // The space view handles its own key bindings while uncovered. A
    // covered view ignores keys, but the foreground planet still accepts zoom.
    if ((cmd === "CmdZoomIn" || cmd === "CmdZoomOut") && !systemMenu && (!view || docked || planetInMode)) {
      if (zoomActiveView(cmd === "CmdZoomIn" ? -1 : 1)) e.preventDefault();
      return;
    }
    if (cmd === "OpenBountyOffice") {
      e.preventDefault();
      toggleBountyOffice();
      return;
    }
    if (cmd === "OpenMultibuy") {
      e.preventDefault();
      openMultibuy();
      return;
    }
    if (cmd === "OpenPlexVault") {
      e.preventDefault();
      togglePlexVault();
      return;
    }
    if (cmd === "ToggleAurumStore") {
      e.preventDefault();
      neocomOpen("newEdenStore");
      return;
    }
    if (cmd === "CmdQuitGame") {
      e.preventDefault();
      void quitGame();
      return;
    }
    if (isFighterShortcut(cmd)) {
      if (e.defaultPrevented || systemMenu || document.querySelector('.client-dialog, [aria-modal="true"]')) return;
      if (e.repeat) { e.preventDefault(); return; }
    }
    if (cmd === "CmdToggleAutopilot" || cmd === "CmdToggleCombatView") {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (!e.repeat && !systemMenu && !document.querySelector('.client-dialog, [aria-modal="true"]')) spaceCommand(cmd);
      return;
    }
    if (e.repeat && (dockedInventoryCommand(cmd) || activeHoldCommand(cmd) || WINDOW_COMMANDS[cmd] || cmd === "CmdOpenNewMessage" || cmd === "OpenSeason" ||
      stanceCommands.some(mode => mode.command === cmd))) { e.preventDefault(); return; }
    if (playWindowCommand(cmd) || spaceCommand(cmd)) { e.preventDefault(); return; }
    if (cmd === "OnEsc") {
      e.preventDefault();
      if (starMap) toggleStarMap(false);
      else if (customsTarget) closeCustoms();
      else if (planetInMode) { if (planetModeView?.escapeCanLeave()) leavePlanetMode(); }
      else toggleSystemMenu();
      return;
    }
    const tab = WINDOW_COMMANDS[cmd];
    if (!tab) return;
    e.preventDefault();
    toggleAppWindow(tab);
  }

  function deployDropped(data: DataTransfer): void {
    const s = session;
    if (!s) return;
    let items: InvItemsDragPayload;
    let from: import("../store/types.ts").InventoryPlace | null;
    try {
      items = JSON.parse(data.getData(INV_ITEMS_DRAG_TYPE));
      from = JSON.parse(data.getData(INV_FROM_DRAG_TYPE));
    } catch { return; }
    const source = deploymentSource(s.store.flight.get().status, from);
    if (!source || !Array.isArray(items) || !items.length) return;
    void s.flow.deployItems(items, source);
  }

  // Space: the SpaceView, made when the pilot is in space and let go when docked.
  let spaceHost = $state<HTMLDivElement | null>(null);
  let combatHost = $state<HTMLDivElement | null>(null);
  // Repaint the current window groups when the space rail replaces the station rail.
  let view = $state.raw<SpaceView | null>(null);
  $effect(() => {
    if (!elevatedPlayer || !$flight?.status?.inSpace) view?.setCombatView(false);
  });
  const hudAboveFullscreen = hudSetting("shipHudAboveFullscreen");
  let hudLayer = $state<HTMLDivElement | null>(null);
  const fullscreenView = $derived(starMap !== null || planetInMode !== null);
  const overlayHud = $derived(!!view?.legacyHud && fullscreenView && $hudAboveFullscreen);
  const targetsAboveFullscreen = hudSetting("targetAboveFullscreen");
  let targetLayer = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (fullscreenView) return view?.fullscreenTargets($targetsAboveFullscreen ? targetLayer : null);
  });
  const showFighterHud = hudSetting("displayFighterUI");
  const detachedFighterHud = hudSetting("detachFighterUI");
  const hudInsets = $derived(legacyHudInsets(overlayHud, $hudTop, !!fighterWin && $showFighterHud && !$detachedFighterHud));
  $effect(() => {
    if (overlayHud && hudLayer) return view?.showLegacyOverlay(hudLayer);
    if (fullscreenView && !overlayHud) view?.legacyHud?.closePopups();
  });
  const hudOffset = $derived(view?.legacyHud?.placement.offset);
  $effect(() => view?.legacyHud?.placement.setPilot($station?.online?.characterID ?? null));
  let clientFont = $state(readClientFontSize());
  function setClientFont(id: number) { clientFont = saveClientFontSize(id); }
  $effect(() => {
    if (stage !== "game") return;
    document.body.style.setProperty("--eve-font-step", `${clientFont.offset}px`);
    return () => { document.body.style.removeProperty("--eve-font-step"); };
  });
  const labelPreferences = fontShadowPreferences();
  const textPilot = $derived(stage === "game" ? $station?.online?.characterID ?? null : null);
  let textShadow = $state(true);
  $effect(() => { textShadow = labelPreferences.read(textPilot); });
  function setTextShadow(enabled: boolean) {
    if (!textPilot) return;
    labelPreferences.set(textPilot, enabled);
    textShadow = enabled;
  }
  $effect(() => {
    if (!textPilot || !textShadow) return;
    document.body.classList.add("eve-text-shadow");
    return () => document.body.classList.remove("eve-text-shadow");
  });
  let buffBarWidth = $state(0);
  const hudReadout = hudSetting("showReadout");
  let sides = $state(neocomSideOffset());
  let timersShown = $state(false);
  $effect(() => {
    const update = () => { sides = neocomSideOffset(); };
    window.addEventListener(NEOCOM_POSITION_CHANGED, update);
    return () => window.removeEventListener(NEOCOM_POSITION_CHANGED, update);
  });
  const droneFrame = $derived(wins.find(w => w.id === "drones" && !w.minimized));
  const autoDrones = $derived(!!droneFrame && followsDesktop.drones && !windowFlags("drones").locked);
  const watchFrame = $derived(wins.find(w => w.id === "watchlist" && !w.minimized));
  const autoWatch = $derived(!!watchFrame && followsDesktop.watchlist && !windowFlags("watchlist").locked);
  const sideLayout = $derived(sidePanelDefaults({
    width: viewportWidth || innerWidth, height: viewportHeight || innerHeight, ...sides,
  }, spaceViewActive && view?.legacyHud ? {
    offset: $hudOffset ?? 0, top: $hudTop, readout: $hudReadout, effects: buffBarWidth,
    fighters: !!fighterWin && $showFighterHud && !$detachedFighterHud, timers: timersShown,
    watchlist: autoWatch ? panelBounds(watchFrame) : undefined,
    drones: autoDrones ? panelBounds(droneFrame) : undefined,
  } : null));
  $effect(() => {
    if (!followsDesktop.chat || windowFlags("chat").locked) return;
    const next = sideLayout.chat;
    untrack(() => {
      const chat = wins.find(w => w.id === "chat");
      if (!chat || (chat.x === next.x && chat.y === next.y && chat.w === next.w && chat.h === next.h)) return;
      wins = wins.map(w => w === chat ? { ...w, ...next } : w);
    });
  });
  const infoBounds = $derived.by(() => {
    if (!spaceViewActive || !view?.legacyHud) return null;
    const { left, top, width, bottom } = sideLayout.info;
    const chat = followsDesktop.chat && wins.find(w => w.id === "chat" && !w.minimized);
    const limit = chat ? Math.min(bottom, chat.y - 8) : bottom;
    return { left, top, width, height: Math.max(28, limit - top) };
  });
  // Leave space for the first effect even when the bar is empty, so the
  // windows on narrow screens stay put as the first cycle starts and stops.
  const watchColumns = $derived(watchlistPanel?.columnCount() ?? 1);
  function panelBounds(win: WindowRect | undefined) {
    return win && { left: win.x, top: win.y, width: win.w, height: win.h };
  }
  $effect(() => {
    const space = view;
    if (!space?.legacyHud || !spaceViewActive) return;
    const chat = sideLayout.chat;
    const bounds = space.layoutActionPanels(tubeCount > 0, $hudTop, ($hudOffset ?? 0) + Math.max(24, buffBarWidth / 2), {
      drones: autoDrones,
      watchlist: autoWatch ? watchColumns : undefined,
      placedDrones: autoDrones ? undefined : panelBounds(droneFrame),
      placedWatchlist: autoWatch ? undefined : panelBounds(watchFrame),
      chatRight: chat.x + chat.w,
      chatTop: chat.y,
      effects: buffBarWidth > 0,
    });
    if (!bounds || (!bounds.drones && !bounds.watchlist)) return;
    untrack(() => {
      for (const win of wins) {
        if (win.id !== "drones" && win.id !== "watchlist") continue;
        const place = bounds[win.id];
        if (!place) continue;
        const { left: x, top: y, width: w, height: h } = place;
        if (win.x === x && win.y === y && win.w === w && win.h === h) continue;
        Object.assign(win, { x, y, w, h });
      }
    });
  });
  // WatchListPanel.UpdateColumnDisplay also applies to a window moved by hand
  // or sharing a stack. Growing the minimum must not push it past the edge.
  $effect(() => {
    if (watchColumns !== 2) return;
    const win = wins.find(w => w.id === "watchlist");
    if (!win) return;
    const min = flightWindowMinimum("watchlist");
    if (win.w >= min.w) return;
    const x = Math.min(win.x, fitLeft(win.x, min.w));
    wins = placeStack(wins, members(stacks, "watchlist"), { ...win, x, w: min.w });
  });
  /** What is selected in space (the view's), for the drones window's entries. */
  let spaceSelected = $state<number | null>(null);
  const miningSurveyBusy = createSignal(false);
  const flightMiningSurvey: FlightMiningSurvey = {
    busy: miningSurveyBusy,
    async scan() {
      const pilot = session;
      const space = view;
      if (!pilot || !space || !canOpenMiningScan() || miningSurveyBusy.get()) return;
      // MiningOverlayController.perform_scan: in warp, message_player(UI/Mining/MiningScannerDisabledWhileWarping) and no scan
      if (miningScanInWarp(space.snapshot)) {
        const t = pilot.store.words.get().templates["UI/Mining/MiningScannerDisabledWhileWarping"];
        const text = typeof t === "string" && t !== "" ? plainText(t) : "The mining scanner cannot be used while warping.";
        pilot.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text);
        return;
      }
      miningSurveyBusy.set(true);
      try {
        const results = await pilot.flow.runSurveyScan();
        if (results !== null && view === space && session === pilot) {
          void pilot.flow.loadMiningHolds().catch(() => {});
          await space.playMiningSurvey(results, pilot.flow.requestOptions());
        }
      } finally {
        miningSurveyBusy.set(false);
      }
    },
  };
  function disableMiningOverlay(): void {
    session?.flow.clearSurveyScan();
    view?.clearMiningSurvey();
  }
  const pilotMenuCache = new WeakMap<Session, {
    book: import("../bridge/contacts.ts").NamedAddressBook | null;
    invitable: Map<number, readonly { channel: string; title: string }[]>;
  }>();

  function pilotMenuData(s: Session) {
    let cache = pilotMenuCache.get(s);
    if (!cache) {
      cache = { book: null, invitable: new Map() };
      pilotMenuCache.set(s, cache);
    }
    return cache;
  }

  function downloadPilotPortraits(s: Session, ids: readonly number[]) {
    void s.flow.capturePortraits(ids, (id, image) => {
      const bytes = Uint8Array.from(atob(image.base64), ch => ch.charCodeAt(0));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([bytes], { type: image.contentType }));
      link.download = `${id}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    }, () => {}).catch(() => {});
  }

  async function guestCorporationAdministration(s: Session, ids: readonly number[]) {
    const target = ids.length === 1 ? ids[0] : undefined;
    const [allow, cash, award, invite, expel] = await Promise.all([
      target !== undefined ? s.flow.corporationRoleAllowance(target).catch(() => null) : null,
      s.flow.corporationCashMenu(ids).catch(() => null),
      s.flow.corporationAwardMenu(ids).catch(() => null),
      s.flow.corporationInviteMenu(ids).catch(() => null),
      s.flow.corporationExpelMenu(ids).catch(() => null),
    ]);
    const word = (key: string, fallback: string) => {
      const path = `UI/Corporations/Common/${key}`;
      s.flow.requestWords([path]);
      return plainText(s.store.words.get().templates[path] ?? fallback);
    };
    const action = (key: string, fallback: string, run: () => Promise<void>, count = 1): ContextEntry => {
      const label = word(key, fallback);
      return { label: count > 1 ? `${label} (${count})` : label, run: () => void run().catch(() => {}) };
    };
    const expelEntry = expel ? [{
      label: expel.multiple ? word("ExpelCorpMembers", "Expel Members") : word("ExpelCorpMember", "Expel Member"),
      sub: [expel.multiple ? action("ConfirmExpelMembers", "Confirm Expel Members", expel.confirm, expel.targetCount)
        : action("ConfirmExpelMember", "Confirm Expel Member", expel.confirm)],
    }] : [];
    return {
      other: [
        ...(allow ? [{ label: word("AllowCorpRoles", "Allow New Roles"),
          sub: [action("ConfirmAllowCorpRoles", "Confirm", allow.confirm)] }] : []),
        ...(expel?.multiple ? expelEntry : []),
        ...(invite ? [action("SendCorpInvite", "Send Corporation Invitation", invite.invite)] : []),
      ],
      corporation: [
        ...(cash ? [action("TransferCorpCash", "Transfer Corporation Cash", cash.transfer)] : []),
        ...(award ? [action("AwardCorpMemberDecoration", "Award Decoration", award.award, award.targetCount)] : []),
      ],
      expel: expel?.multiple ? [] : expelEntry,
    };
  }

  async function lobbyGuestMenu(s: Session, guests: readonly { characterID: number; corporationID: number | null; allianceID: number | null }[]):
    Promise<readonly (ContextEntry | null)[]> {
    const online = s.store.station.get().online;
    if (!online || !guests.length) return [];
    const me = online.characterID;
    const contactTargets = guests.map(guest => guest.characterID).filter(id => !isNpcOwner(id));
    const diplomat = contactTargets.length > 0 && (BigInt(online.corpRole ?? "0") & (1n | 17179869184n)) !== 0n;
    const current = () => {
      const pilot = s.store.station.get().online;
      return session?.id === s.id && pilot?.characterID === me && pilot.corporationID === online.corporationID
        && pilot.allianceID === online.allianceID && pilot.corpRole === online.corpRole;
    };
    const contactEntries = (scope: GuestContactScope, book: NamedAddressBook | null): ContextEntry[] => {
      if (!book || !current()) return [];
      const alliance = scope === "alliancecontact";
      const orgKey = alliance ? "Alliance" : "Corp";
      const orgLabel = alliance ? "Alliance" : "Corporation";
      const saved = contactTargets.filter(id => book.contacts.some(contact => contact.contactID === id));
      const labels = [
        ["Add", "manage", contactTargets.filter(id => !saved.includes(id))],
        ["Remove", "remove", saved],
        ["Edit", "manage", saved],
      ] as const;
      const wordKey = (verb: string) => `UI/PeopleAndPlaces/${verb}${orgKey}Contact`;
      s.flow.requestWords(labels.map(([verb]) => wordKey(verb)));
      return labels.flatMap(([verb, kind, targets]) => {
        if (!targets.length) return [];
        const title = plainText(s.store.words.get().templates[wordKey(verb)] ?? `${verb} ${orgLabel} Contact`);
        return [{
          label: targets.length > 1 ? `${title} (${targets.length})` : title,
          run: () => {
            if (!current()) return;
            const names = s.store.names.get().resolved;
            guestOrganizationContact = {
              sessionID: s.id,
              scope,
              actions: targets.map(ownerID => ({ kind, ownerID, name: resolvedName(names, "owner", ownerID, String(ownerID)), book })),
              assertCurrent: () => { if (!current()) throw new Error(`${orgLabel} contact access changed.`); },
            };
          },
        }];
      });
    };
    const organizationContacts = diplomat ? Promise.all([
      s.flow.addressBook("corpcontact").catch(() => null),
      online.allianceID ? s.flow.saveForAllianceOffered().then(offered => offered && current()
        ? s.flow.addressBook("alliancecontact") : null).catch(() => null) : null,
    ]).then(([corporation, alliance]) => [
      ...contactEntries("corpcontact", corporation),
      ...contactEntries("alliancecontact", alliance),
    ]) : [];
    const administration = guestCorporationAdministration(s, guests.map(guest => guest.characterID));
    if (guests.length < 2) {
      const guest = guests[0];
      if (!guest) return [];
      if (guest.characterID !== me && !isNpcOwner(guest.characterID)) {
        const cache = pilotMenuData(s);
        const [book, rooms] = await Promise.all([
          s.flow.addressBook("contact").catch(() => null),
          s.flow.conversations.invitable(guest.characterID).catch(() => []),
        ]);
        if (s.store.station.get().online?.characterID !== me) return [];
        if (book) cache.book = book;
        cache.invitable.set(guest.characterID, rooms);
      }
      const [entries, admin] = await Promise.all([organizationContacts, administration]);
      if (!current()) return [];
      return pilotMenu(s, guest.characterID, guest, { contacts: entries, ...admin }).sub ?? [];
    }
    const ids = guests.map(guest => guest.characterID);
    const pilotIDs = ids.filter(id => !isNpcOwner(id));
    const peers = pilotIDs.filter(id => id !== me);
    const fleet = s.store.fleet.get();
    const fleetMembers = fleet.fleet?.initState.value.members ?? [];
    const mine = fleetMembers.find(member => Number(member.charID) === me);
    const inFleet = fleet.availability === "ready";
    const invited = inFleet
      ? peers.filter(id => !fleetMembers.some(member => Number(member.charID) === id))
      : peers;
    const canInvite = !inFleet || !!mine && ((mine.job & 2) !== 0 || [1, 2, 3].includes(mine.role));
    const word = (key: string, fallback: string) => plainText(s.store.words.get().templates[key] ?? fallback);
    const withCount = (label: string, count: number) => count > 1 ? `${label} (${count})` : label;
    const fleetKey = inFleet ? "UI/Fleet/InvitePilotToFleet" : "UI/Fleet/FormFleetWith";
    s.flow.requestWords([fleetKey, "UI/Commands/CapturePortrait", "UI/Commands/ShowInfo"]);
    const [entries, admin] = await Promise.all([organizationContacts, administration]);
    if (!current()) return [];
    return [
      { label: withCount(word("UI/Commands/ShowInfo", "Show Info"), ids.length), info: true, run: () => {
        for (const characterID of ids) showInfo({ kind: "character", characterID }, { new: true });
      } },
      null,
      ...entries,
      null,
      ...(pilotIDs.length ? [{ label: withCount(word("UI/Commands/CapturePortrait", "Capture Portrait"), pilotIDs.length), run: () => downloadPilotPortraits(s, pilotIDs) }] : []),
      ...(canInvite && invited.length ? [{ label: withCount(word(fleetKey, inFleet ? "Invite Pilot to Fleet" : "Form Fleet With..."), inFleet ? invited.length : pilotIDs.length),
        run: () => void s.flow.inviteFleetSelection(invited, !inFleet).catch(() => {}) }] : []),
      null, ...admin.other, null, ...admin.corporation,
    ];
  }

  function pilotMenu(s: Session, characterID: number, affiliation?: { corporationID: number | null; allianceID: number | null },
    lobby?: Awaited<ReturnType<typeof guestCorporationAdministration>> & { contacts: readonly ContextEntry[] }, fleetOnly = false): ContextEntry {
    const inLobby = !!lobby;
    const cache = pilotMenuData(s);
    // AddContactMenu: Edit Contact where the pilot is in the address book (IsInAddressBook), else Add Contact
    if (!fleetOnly && !inLobby && !cache.book) void s.flow.addressBook("contact").then((book) => { cache.book = book; }).catch(() => {});
    const known = !!cache.book?.contacts.some((c) => c.contactID === characterID);
    if (!fleetOnly && !inLobby) void s.flow.conversations.invitable(characterID).then((list) => { cache.invitable.set(characterID, list); }).catch(() => {});
    // xmppChatSvc.Invite(charID, channel): None starts a private conversation
    const converse = (room?: string) => void s.flow.conversations.start(characterID, room).catch(() => {});
    const resolved = s.store.names.get().resolved;
    const nameOf = (id: number) => resolvedName(resolved, "owner", id, "") || resolvedName(resolved, "character", id, "");
    s.flow.requestNames([{ kind: "owner", id: characterID }]);
    const templates = s.store.words.get().templates;
    const w = (label: string, own: string, args: Record<string, string | number> = {}) => {
      const t = templates[label];
      return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args, { nameOf: (kind, id) => (kind === "owner" ? nameOf(Number(id)) : "") })).trim() : own;
    };
    const name = nameOf(characterID);
    const showInfoEntry = { label: w("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "character", characterID }) };
    const bountyEntry = { label: w("UI/Station/BountyOffice/PlaceBounty", "Place Bounty"), run: () => { if (bountiesAvailable) bountyOffice = { target: { ownerID: characterID, corporationID: affiliation?.corporationID ?? null, allianceID: affiliation?.allianceID ?? null } }; } };
    // CapturePortrait: the portrait at its largest size saved as <characterID>.jpg
    const portraitEntry = { label: w("UI/Commands/CapturePortrait", "Capture Portrait"), run: () => downloadPilotPortraits(s, [characterID]) };
    // _CharacterMenu of oneself (read through gridcheck on the client pilot's own ship): Show Info, Fleet >, View
    // Member Details, Place Bounty, Capture Portrait, Form Fleet With... (out of a fleet) - no money, contacts, conversation,
    // mail or duel (the Fleet submenu of a pilot in a fleet not on the page yet)
    // OfferViewCorpMemberDetails (one's own corporation, not a director) or EditCorpMember (a director): oneself is
    // always of one's own corporation
    s.flow.requestWords(["UI/Corporations/Common/ViewCorpMemberDetails", "UI/Corporations/Common/EditCorpMember"]);
    const director = (BigInt(s.store.station.get().online?.corpRole ?? "0") & 1n) !== 0n;
    // menusvc.FleetMenu (unparsed False under the character's menu) with FleetMemberChecker's offers: Show Info, a line,
    // Kick Fleet Member (ConfirmMenu), Make Fleet Leader, Add / Remove Pilot to Watchlist, Broadcast: Travel To Me, Leave My
    // Fleet (ConfirmMenu), Move Fleet Member (MemberMenu).
    // MemberMenu places (isMove: Move Fleet Member; not: the invite menu) as nested wing / squad entries, each calling pick
    const placesTree = (isMove: boolean, pick: (p: MemberMenuPlace) => () => void): ContextEntry[] => {
      const fleetState = s.store.fleet.get();
      const me = s.store.station.get().online?.characterID ?? null;
      if (fleetState.availability !== "ready" || me === null) return [];
      const members = fleetState.fleet?.initState.value.members ?? [];
      const idOrNull = (id: number | string | null): number | null => id === null || id === "" || !Number.isFinite(Number(id)) ? null : Number(id);
      const placements = memberMenu({ targetCharID: characterID, me, isMove, isFreeMove: fleetState.fleet?.initState.value.options.isFreeMove === true,
        members: members.map((m) => ({ charID: Number(m.charID), role: m.role, job: m.job, wingID: idOrNull(m.wingID), squadID: idOrNull(m.squadID) })),
        wings: (fleetState.fleet?.initState.value.wings ?? []).flatMap((wg) => { const wingID = idOrNull(wg.wingID); return wingID === null ? [] : [{ wingID, name: wg.name, squads: wg.squads.flatMap((sq) => { const squadID = idOrNull(sq.squadID); return squadID === null ? [] : [{ squadID, name: sq.name }]; }) }]; }) });
      const rank = (p: MemberMenuPlace) => w(rankLabel(p.role), p.role === 1 ? "Fleet Commander" : p.role === 2 ? "Wing Commander" : p.role === 3 ? "Squad Commander" : "Squad Member");
      const place = (p: MemberMenuPlace): ContextEntry => ({ label: rank(p), run: pick(p) });
      return placements.map((entry) => entry.kind === "place" ? place(entry) : {
        label: entry.name || w("UI/Fleet/FleetSubmenus/WingX", `Wing ${entry.wingNumber}`, { wingNumber: entry.wingNumber }),
        sub: entry.entries.map((child) => child.kind === "place" ? place(child) : {
          label: w("UI/Fleet/FleetSubmenus/SquadNameWithNumMembers", `${child.name || `Squad ${child.squadNumber}`} (${child.numMembers})`, { squadName: child.name || w("UI/Fleet/FleetSubmenus/SquadX", `Squad ${child.squadNumber}`, { squadNumber: child.squadNumber }), numMembers: child.numMembers }),
          sub: child.places.map(place) }) });
    };
    const fleetEntry = (() => {
      const fleetState = s.store.fleet.get();
      const me = s.store.station.get().online?.characterID ?? null;
      if (fleetState.availability !== "ready" || me === null) return null;
      const members = fleetState.fleet?.initState.value.members ?? [];
      const mine = members.find((m) => Number(m.charID) === me);
      const target = members.find((m) => Number(m.charID) === characterID);
      if (!mine || !target) return null;
      s.flow.requestWords(["UI/Fleet/Fleet", "UI/Fleet/KickFleetMember", "UI/Menusvc/ConfirmMenuOption", "UI/Fleet/MakeFleetLeader", "UI/Fleet/AddPilotToWatchlist", "UI/Fleet/RemovePilotFromWatchlist",
        "UI/Fleet/FleetBroadcast/Commands/BroadcastTravelToMe", "UI/Fleet/LeaveMyFleet", "UI/Fleet/FleetSubmenus/MoveFleetMember", "UI/Fleet/FleetSubmenus/WingX", "UI/Fleet/FleetSubmenus/SquadX",
        "UI/Fleet/FleetSubmenus/SquadNameWithNumMembers", ...[1, 2, 3, 4].map(rankLabel)]);
      const self = characterID === me;
      const boss = (mine.job & 2) !== 0;
      const subordinate = mine.role === 1 || (mine.role === 2 && String(mine.wingID) === String(target.wingID)) || (mine.role === 3 && String(mine.squadID) === String(target.squadID));
      const favorite = (fleetState.watchlist ?? []).includes(characterID);
      const fleetAct = (action: FleetMenuAction) => () => void s.flow.fleetMenuAction(action).catch(() => {});
      const confirm = (action: FleetMenuAction) => [{ label: w("UI/Menusvc/ConfirmMenuOption", "Confirm"), run: fleetAct(action) }];
      const out: (ContextEntry | null)[] = [{ label: w("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showInfo({ kind: "character", characterID }) }, null];
      if (!self && (boss || subordinate)) out.push({ label: w("UI/Fleet/KickFleetMember", "Kick Fleet Member"), sub: confirm({ kind: "kick", characterID }) });
      if (!self && boss) out.push({ label: w("UI/Fleet/MakeFleetLeader", "Make Fleet Leader"), run: fleetAct({ kind: "leader", characterID }) });
      if (!self || fleetOnly) out.push({ label: favorite ? w("UI/Fleet/RemovePilotFromWatchlist", "Remove Pilot from Watchlist") : w("UI/Fleet/AddPilotToWatchlist", "Add Pilot to Watchlist"), run: fleetAct({ kind: "watch", characterID, add: !favorite }) });
      if (self && (boss || [1, 2, 3].includes(mine.role))) out.push({ label: w("UI/Fleet/FleetBroadcast/Commands/BroadcastTravelToMe", "Broadcast: Travel To Me"), run: fleetAct({ kind: "travelToMe" }) });
      // FleetMenu's warps (FleetMemberChecker.OfferWarpToMember / OfferWarp{Fleet,Wing,Squad}ToMember; fleetWarpOffers): Warp to
      // Member at the default distance, Warp to Member Within (WarpToMenu: the ranges, Set Default), and the group's pair
      const offers = fleetWarpOffers(me, characterID, mine.role ?? null, s.store.flight.get().status, s.store.space.get().snapshot);
      const keepAt = storeValue(s.flow.warpDistance) || 0;
      const within = (r: number) => w("UI/Inflight/WarpToWithin", `Warp to within ${fmtDist(r)}`, { distance: fmtDist(r) });
      const RANGES = [0, 10_000, 20_000, 30_000, 50_000, 70_000, 100_000];
      const warpMenu = (group: boolean): (ContextEntry | null)[] => [...RANGES.map((r) => ({ label: within(r), run: fleetAct({ kind: "warp", characterID, range: r, group }) })), null,
        { label: w("UI/Inflight/Submenus/SetDefaultWarpRange", "Set Default"), sub: RANGES.map((r) => ({ label: fmtDist(r), checked: r === keepAt, run: () => s.flow.keepWarpDistance(r) })) }];
      if (offers.warp) {
        const selected = formationInfo(s.flow.fleetFormation.get());
        s.flow.requestWords(["UI/Fleet/WarpToMember", "UI/Fleet/WarpToMemberSubmenuOption", "UI/Inflight/WarpToWithin", "UI/Inflight/Submenus/SetDefaultWarpRange", selected.short,
          "UI/Fleet/WarpFleetToMember", "UI/Fleet/FleetSubmenus/WarpFleetToMember", "UI/Fleet/WarpWingToMember", "UI/Fleet/FleetSubmenus/WarpWingToMember", "UI/Fleet/WarpSquadToMember", "UI/Fleet/FleetSubmenus/WarpSquadToMember"]);
        out.push({ label: w("UI/Fleet/WarpToMember", "Warp to Member"), run: fleetAct({ kind: "warp", characterID, range: keepAt, group: false }) },
          { label: w("UI/Fleet/WarpToMemberSubmenuOption", "Warp to Member Within"), sub: warpMenu(false) });
        if (offers.group) {
          const g = offers.group;
          const name = { fleet: "Fleet", wing: "Wing", squad: "Squad" }[g];
          const formation = { fleetFormation: w(selected.short, selected.name) };
          out.push({ label: w(`UI/Fleet/Warp${name}ToMember`, `Warp ${g} to Member`, formation), run: fleetAct({ kind: "warp", characterID, range: keepAt, group: true }) },
            { label: w(`UI/Fleet/FleetSubmenus/Warp${name}ToMember`, `Warp ${g} to Member Within`, formation), sub: warpMenu(true) });
        }
      }
      // OfferJumpToFleetMember / OfferBridgeToMember / OfferGroupJumpToFleetMember (fleetBeaconOffers: the member's active
      // cyno beacon, the pilot's ship able to jump, open a portal, or conduit-jump)
      const beacon = fleetBeaconOffers(me, characterID, s.store.flight.get().status, s.store.space.get().snapshot, s.store.dogma.get().allInfo, fleetState.jumpBeacons?.[String(characterID)] ?? null);
      if (beacon.jump || beacon.bridge || beacon.group) s.flow.requestWords(["UI/Inflight/JumpToFleetMember", "UI/Fleet/BridgeToMember", "UI/Fleet/ConduitJumpToFleetMember"]);
      if (beacon.jump) out.push({ path: "UI/Inflight/JumpToFleetMember", label: w("UI/Inflight/JumpToFleetMember", "Jump to Member"), run: fleetAct({ kind: "beacon", characterID, how: "jump" }) });
      if (beacon.bridge) out.push({ path: "UI/Fleet/BridgeToMember", label: w("UI/Fleet/BridgeToMember", "Bridge to Member"), run: fleetAct({ kind: "beacon", characterID, how: "bridge" }) });
      if (beacon.group) out.push({ path: "UI/Fleet/ConduitJumpToFleetMember", label: w("UI/Fleet/ConduitJumpToFleetMember", "Conduit Jump to Member"), run: fleetAct({ kind: "beacon", characterID, how: "group" }) });
      if (self) out.push({ label: w("UI/Fleet/LeaveMyFleet", "Leave My Fleet"), sub: confirm({ kind: "leave" }) });
      const moveSub = placesTree(true, (p) => fleetAct({ kind: "move", characterID, wingID: p.wingID, squadID: p.squadID, role: p.role ?? 4 }));
      if (moveSub.length) out.push({ label: w("UI/Fleet/FleetSubmenus/MoveFleetMember", "Move Fleet Member"), sub: moveSub });
      return { path: "UI/Fleet/Fleet", label: w("UI/Fleet/Fleet", "Fleet"), sub: out } as ContextEntry;
    })();
    if (fleetOnly) {
      const path = "UI/Fleet/Ranks/FleetMember";
      s.flow.requestWords([path, "UI/Commands/ShowInfo"]);
      return { path, label: w(path, "Fleet Member"), sub: fleetEntry?.sub ?? [showInfoEntry] };
    }
    // CharacterChecker.OfferInvitePilotToFleet: in a fleet the character is not in, the pilot its creator (boss) or a commander -
    // Invite Pilot to Fleet with FleetInviteMenu (MemberMenu, isMove False); OfferFormFleetWith: not in a fleet
    const inFleet = s.store.fleet.get().availability === "ready";
    const inviteEntry = (() => {
      if (!inFleet) return null;
      const me = s.store.station.get().online?.characterID ?? null;
      const members = s.store.fleet.get().fleet?.initState.value.members ?? [];
      const mine = members.find((m) => Number(m.charID) === me);
      if (!mine || members.some((m) => Number(m.charID) === characterID)) return null;
      if (!((mine.job & 2) !== 0 || [1, 2, 3].includes(mine.role))) return null;
      s.flow.requestWords(["UI/Fleet/InvitePilotToFleet"]);
      const sub = placesTree(false, (p) => () => void s.flow.inviteFleetSelection([characterID], false, { wingID: p.wingID, squadID: p.squadID, role: p.role }).catch(() => {}));
      return sub.length ? { label: w("UI/Fleet/InvitePilotToFleet", "Invite Pilot to Fleet"), sub } as ContextEntry : null;
    })();
    const memberDetailsEntry = { label: director ? w("UI/Corporations/Common/EditCorpMember", inLobby ? "Edit Member" : "Edit Corporation Member") : w("UI/Corporations/Common/ViewCorpMemberDetails", "View Member Details"),
      run: () => void s.flow.openCorporationMemberDetails(characterID).catch(() => {}) };
    const stationState = s.store.station.get();
    const formFleetEntry = inFleet ? []
      : [{ label: w("UI/Fleet/FormFleetWith", "Form Fleet With..."), run: () => void s.flow.formFleetWith(characterID).catch(() => {}) }];
    const fleetSubmenu = fleetEntry ? [fleetEntry] : [];
    if (characterID === stationState.online?.characterID) {
      return { path: "UI/Common/Pilot", label: w("UI/Common/Pilot", `Pilot (${name})`, { character: characterID }), icon: "res:/UI/Texture/eveicon/system_icons/person_16px.png",
        sub: lobby
          ? [showInfoEntry, null, ...fleetSubmenu, null, ...(director ? [] : [memberDetailsEntry]), null,
            ...(bountiesAvailable ? [bountyEntry, null] : []), ...lobby.contacts, null, portraitEntry, ...formFleetEntry, null, ...lobby.other, null,
            ...(director ? [memberDetailsEntry] : []), ...lobby.corporation]
          : [showInfoEntry, null, memberDetailsEntry, null, ...(bountiesAvailable ? [bountyEntry, null] : []), portraitEntry, ...fleetSubmenu, ...formFleetEntry] };
    }
    const guest = inLobby && !isNpcOwner(characterID)
      ? stationState.guests.find(row => row.characterID === characterID) : undefined;
    if (guest) s.flow.requestWords(["UI/Market/TradeWithCharacter", "UI/PeopleAndPlaces/RemoveContact", "UI/PeopleAndPlaces/UnblockContact"]);
    const blocked = inLobby && cache.book?.blocked.some(c => c.ownerID === characterID);
    const refreshBook = async (action: Promise<void>) => {
      await action;
      cache.book = await s.flow.addressBook("contact");
    };
    const moneyEntry = { label: w("UI/Commands/GiveMoney", "Give Money"), run: () => void s.flow.openMoneyTransfer(characterID).catch(() => {}) };
    const tradeEntries = guest ? [{ label: w("UI/Market/TradeWithCharacter", "Trade"), run: () => void s.flow.startDirectTrade(characterID).catch(() => {}) }] : [];
    const contacts = [
      { label: known ? w("UI/PeopleAndPlaces/EditContact", "Edit Contact") : w("UI/PeopleAndPlaces/AddContact", "Add Contact"),
        run: () => void s.flow.addressBook("contact").then((book) => { cache.book = book; pilotContact = { kind: "manage", ownerID: characterID, name: nameOf(characterID) || name, book }; }).catch(() => {}) },
      ...(inLobby && known ? [{ label: w("UI/PeopleAndPlaces/RemoveContact", "Remove Contact"),
        run: () => void refreshBook(s.flow.deleteContacts([characterID], "contact")).catch(() => {}) }] : []),
    ];
    const blockEntry = blocked
      ? { label: w("UI/PeopleAndPlaces/UnblockContact", "Unblock"), run: () => void refreshBook(s.flow.unblockOwners([characterID])).catch(() => {}) }
      : { label: w("UI/PeopleAndPlaces/BlockContact", "Block"), run: () => {
        const action = s.flow.blockOwners([characterID]);
        void (inLobby ? refreshBook(action) : action).catch(() => {});
      } };
    const socialEntries = [
      { label: w("UI/Chat/StartConversation", "Start Conversation"), run: () => converse() },
      { label: w("UI/Chat/InviteToChat", "Invite to..."), sub: [
        { label: w("UI/Chat/StartConversation", "Start Conversation"), run: () => converse() },
        ...[...(cache.invitable.get(characterID) ?? [])].sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)).map((c) => ({ label: c.title, run: () => converse(c.channel) })),
      ] },
      { label: w("UI/EVEMail/SendPilotEVEMail", "Send Message"), run: () => { focusMail({ kind: "compose", characterID, name }); open("mail"); } },
      portraitEntry,
    ];
    const invite = inviteEntry ? [inviteEntry] : [];
    const duelEntry = { label: w("UI/Crimewatch/Duel/DuelMenuEntry", "Invite to Duel"), run: () => void s.flow.startDuel(characterID).catch(() => {}) };
    const sameCorp = guest?.corporationID != null && guest.corporationID === stationState.online?.corporationID;
    return {
      path: "UI/Common/Pilot", label: w("UI/Common/Pilot", `Pilot (${name})`, { character: characterID }), icon: "res:/UI/Texture/eveicon/system_icons/person_16px.png",
      // Guests uses the native menuDataFactory order: Show Info, Fleet submenu, trade, changes, contacts, and social.
      // OfferDuelMenuEntry checks solarsystemid, which is empty while docked and resolves to zero security.
      sub: lobby
        ? [showInfoEntry, null, ...fleetSubmenu, null,
          moneyEntry, ...tradeEntries, ...(sameCorp && !director ? [memberDetailsEntry] : []), null,
          ...(blocked ? [blockEntry] : []), ...(bountiesAvailable ? [bountyEntry, null] : []), ...contacts, ...(blocked ? [] : [blockEntry]), ...lobby.contacts, null,
          ...socialEntries, ...formFleetEntry, null, ...lobby.other, null, ...invite, null, ...(sameCorp && director ? [memberDetailsEntry] : []),
          ...lobby.corporation, null, ...lobby.expel]
        : [showInfoEntry, null, moneyEntry, null, ...(bountiesAvailable ? [bountyEntry, null] : []), ...contacts, blockEntry, null,
          ...socialEntries, ...invite, ...fleetSubmenu, ...formFleetEntry, null, duelEntry],
    };
  }
  setContext("flightSpaceView", () => view);
  setContext("flightMiningSurvey", flightMiningSurvey);
  setContext("flightSimNow", () => live?.simNow() || null);
  setContext("fleetRosterMenu", (flow: AppFlow, characterID: number): readonly (ContextEntry | null)[] => {
    const s = session;
    if (!s || s.flow !== flow) return [];
    const ship = rosterShip(characterID, s.store.flight.get().status, s.store.space.get().snapshot);
    return fleetRosterMenu(pilotMenu(s, characterID), ship === null ? null : view?.menuEntriesFor(ship) ?? null);
  });
  setContext("fleetHistoryMemberMenu", (flow: AppFlow, characterID: number): ContextEntry | null =>
    session?.flow === flow ? pilotMenu(session, characterID, undefined, undefined, true) : null);
  setContext("openFleetHistoryIndustry", () => open("industry"));
  let characterOwnerMenuRequest = 0;
  setContext("characterOwnerMenu", async (event: MouseEvent | KeyboardEvent, characterID: number) => {
    event.preventDefault();
    event.stopPropagation();
    const s = session, current = s?.store.station.get().online;
    if (!s || !current) return;
    const request = ++characterOwnerMenuRequest;
    const trigger = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    const anchor = trigger?.getBoundingClientRect();
    const x = event instanceof MouseEvent && event.clientX ? event.clientX : anchor?.left ?? 0;
    const y = event instanceof MouseEvent && event.clientY ? event.clientY : anchor?.bottom ?? 0;
    const guest = s.store.station.get().guests.find(row => row.characterID === characterID);
    const entries = await lobbyGuestMenu(s, [guest ?? { characterID, corporationID: null, allianceID: null }]).catch(() => []);
    if (entries.length && request === characterOwnerMenuRequest && (!trigger || trigger.isConnected) &&
        session === s && s.store.station.get().online?.characterID === current.characterID) {
      moduleContextMenu.open(x, y, entries, trigger ?? undefined);
    }
  });
  $effect(() => {
    if (stage !== "game" || !spaceViewActive || !spaceHost || !combatHost || !session || !live) return;
    // the view depends on these alone: what its setup reads (the opened container, the windows, the HUD settings)
    // must not rebuild it - opening a loot window did, and the new view had no snapshot for a while
    const host = spaceHost, combatLayer = combatHost, sess = session, liveFeed = live;
    return untrack(() => {
    const s = sess;
    /** The pilot's home station: the character sheet's, else asked once (the menu's Set Destination and the overview's flag). */
    const homeStationNow = (): number | null => {
      const sheet = s.store.characterSheet.get().homeStationID;
      if (sheet !== null) return sheet;
      if (!menuHomeAsked) { menuHomeAsked = true; void s.flow.redeemHomeStation().then((id) => { menuHomeStation = id; }).catch(() => {}); }
      return menuHomeStation;
    };
    const act = bridgeDo(s.flow.requestOptions());
    const st = s.store.station.get().station;
    const enteringSpace = entryWarpHistory;
    entryWarpHistory = null;
    let overviewScope = "";
    // bountySvc's caches: the grid's pilots (and their corporations and alliances) asked when the set changes
    // (_DoBallsAdded), and again each minute, the bounties and kill rights kept in between
    let bountyKey = "", bountyAskedAt = 0;
    let bountySets: { wanted: Set<number>; killRights: Set<number> } = { wanted: new Set(), killRights: new Set() };
    function bountiesFor(entities: readonly Entity[]): void {
      const pilots = new Set<number>(), owners = new Set<number>();
      for (const e of entities) {
        if (!e.characterID || e.isSelf || e.isNpc) continue;
        pilots.add(e.characterID);
        owners.add(e.characterID);
        if (e.corporationID) owners.add(e.corporationID);
        if (e.allianceID) owners.add(e.allianceID);
      }
      const key = [...pilots].sort().join(",");
      if (key === bountyKey && Date.now() - bountyAskedAt < 60_000) return;
      bountyKey = key;
      bountyAskedAt = Date.now();
      if (!pilots.size) { bountySets = { wanted: new Set(), killRights: new Set() }; return; }
      void s.flow.bountiesAndKillRights([...owners], [...pilots]).then((read) => { if (!disposed && bountyKey === key) bountySets = read; }).catch(() => {});
    }
    let contactsKey = "";
    let warsKey = "";
    let warsReady = false;
    let contacts: OverviewRelationships["contacts"] = null;
    let wars: OverviewRelationships["wars"] = [];
    let lastFleet: ReturnType<typeof s.store.fleet.get>["fleet"] = null;
    let fleetMembers = new Set<number>();
    let disposed = false;
    // Read relationships on demand for tabs with state exclusions. Refresh the held readings on the same
    // contact, fleet and war changes used by their windows.
    /**
     * The overview's text columns (overviewWindow.py 937 to 975): the fleet's tag on a thing (none where the pilot is in
     * no fleet), its corporation's and alliance's tickers in brackets (overviewUtil.GetCorpTickerName /
     * GetAllianceTickerName), the faction of an NPC owner (get_corporation_faction_id) and the militia it is in, by the
     * factions' names. What the columns shown need and the page has not is asked for (each ticker once).
     */
    function overviewAffiliation(rows: readonly Entity[], columns: ReadonlySet<string>): (e: Entity) => OverviewAffiliation {
      const flow = s.flow;
      const isNpcOwner = (id: number | null | undefined): boolean => typeof id === "number" && id > 9999 && id < 90_000_000;
      if (columns.has("CORPORATION") || columns.has("ALLIANCE")) {
        flow.requestOwnerTickers(
          columns.has("CORPORATION") ? rows.flatMap((e) => (e.corporationID ? [e.corporationID] : [])) : [],
          columns.has("ALLIANCE") ? rows.flatMap((e) => (e.allianceID ? [e.allianceID] : [])) : [],
        );
      }
      if (columns.has("FACTION")) flow.loadCorporationFactions();
      const tickers = flow.ownerTickers.get();
      const corpFactions = flow.corporationFactions.get();
      const resolved = s.store.names.get().resolved;
      const fleet = s.store.fleet.get();
      const inFleet = (fleet.fleet?.fleetID ?? null) !== null;
      const npcFaction = (e: Entity): number | null => {
        if (!isNpcOwner(e.ownerID) && !isNpcOwner(e.characterID)) return null;
        const owner = e.ownerID || e.characterID;
        return owner ? corpFactions?.[String(owner)] ?? null : null;
      };
      const wanted = new Set<number>();
      for (const e of rows) {
        const f = columns.has("FACTION") ? npcFaction(e) : null;
        if (f) wanted.add(f);
        if (columns.has("MILITIA") && e.warFactionID) wanted.add(e.warFactionID);
      }
      const missing = [...wanted].filter((id) => resolved[nameKey("faction", id)] === undefined).map((id) => ({ kind: "faction" as const, id }));
      if (missing.length) flow.requestNames(missing);
      const ticker = (v: string | null | undefined) => (typeof v === "string" ? `[${v}]` : null);
      const factionName = (id: number | null | undefined) => (id ? resolved[nameKey("faction", id)] ?? null : null);
      return (e) => ({
        tag: inFleet ? fleet.targetTags?.get(e.itemID) ?? null : "",
        corporation: e.corporationID ? ticker(tickers.corporations[String(e.corporationID)]) : null,
        alliance: e.allianceID ? ticker(tickers.alliances[String(e.allianceID)]) : null,
        faction: factionName(npcFaction(e)),
        militia: factionName(e.warFactionID),
      });
    }

    function crimewatchSets(): { criminals: Set<number>; suspects: Set<number>; engagedWith: Set<number>; disapproved: ReadonlySet<number> } {
      const states = s.store.flight.get().crimewatch?.states;
      const ids = (list: readonly (number | string)[] | undefined) => new Set((list ?? []).map(Number).filter((n) => Number.isFinite(n)));
      return { criminals: ids(states?.criminals.members), suspects: ids(states?.suspects.members), engagedWith: ids(states?.engagements.map((e) => e.characterID)), disapproved: s.flow.disapprovedCharacters.get() };
    }
    function overviewRelationships(entities: readonly Entity[]): OverviewRelationships | undefined {
      const online = s.store.station.get().online;
      if (!online) return;
      bountiesFor(entities);
      const { characterID, corporationID } = online;
      const allianceID = online.allianceID ?? null;
      const fleet = s.store.fleet.get();
      const scope = `${characterID}:${corporationID}:${allianceID}`;
      if (scope !== overviewScope) {
        overviewScope = scope;
        contacts = null;
        wars = [];
        lastFleet = null;
        fleetMembers = new Set();
        if (!fleet.loaded) void s.flow.loadFleet(true).catch(() => {});
      }
      const nextContactsKey = `${scope}:${s.flow.contactStandingsChanged.get()}`;
      if (nextContactsKey !== contactsKey) {
        contactsKey = nextContactsKey;
        void s.flow.contactStandings().then(read => {
          if (!disposed && contactsKey === nextContactsKey) contacts = read;
        }).catch(() => {});
      }
      const nextWarsKey = `${scope}:${s.flow.warsChanged.get()}`;
      const warOwner = allianceID ?? corporationID;
      if (warOwner !== null && nextWarsKey !== warsKey) {
        warsKey = nextWarsKey;
        warsReady = false;
        void s.flow.ownerWars(warOwner).then(read => {
          if (!disposed && warsKey === nextWarsKey) { wars = read; warsReady = true; }
        }).catch(() => {});
      }
      const roster = fleet.availability === "ready" ? fleet.fleet : null;
      if (lastFleet !== roster) {
        lastFleet = roster;
        fleetMembers = new Set(roster ? authoritativeFleetMemberCharacterIDs({ availability: "ready", fleet: roster }) ?? [] : []);
      }
      return {
        corporationID, allianceID, warFactionID: online.warFactionID ?? null, fleetMembers, contacts, wars, warsReady,
        now: BigInt(Date.now()) * 10000n + 116444736000000000n,
        // crimewatchSvc: the system's criminals and suspects and this pilot's limited engagements (its client states)
        ...crimewatchSets(),
        ownerGroup: id => {
          const group = s.store.names.get().resolved[nameKey("ownerGroup", id)];
          if (group === undefined) s.flow.requestNames([{ kind: "ownerGroup", id }]);
          return group ?? null;
        },
        ...bountySets,
        homeStationID: homeStationNow(),
      };
    }


    // Destiny drone changes and item notices often describe the same launch or landing.
    liveFeed.fxListeners.add((name) => {
      if (["OnDroneStateChange", "OnDroneActivityChange", "OnDroneControlLost"].includes(name)) s.flow.scheduleDroneRefresh();
    });

    // The new HUD's module tooltip (moduleButtonTooltip.py): the types' static dogma facts (effects, default effect,
    // group) asked once a type, the attributes' icons and names once, and when each running module was switched off
    // (moduleController._stop_requested_at: the cycle it then finishes is its winding down).
    const typeFacts = new Map<number, DogmaTypeFacts | null>();
    // the types' meta groups (uix.GetTechLevelIcon), read once each as they are asked for
    const metaGroupsKnown = new Map<number, number | null>();
    const metaOf = (typeID: number): number | null => {
      if (!metaGroupsKnown.has(typeID)) {
        metaGroupsKnown.set(typeID, null);
        void s.flow.typeFacts([typeID]).then((m) => { metaGroupsKnown.set(typeID, m?.get(typeID)?.metaGroupID ?? null); }, () => { metaGroupsKnown.delete(typeID); });
      }
      return metaGroupsKnown.get(typeID) ?? null;
    };
    const factsOf = (typeID: number): DogmaTypeFacts | null => {
      if (!typeFacts.has(typeID)) {
        typeFacts.set(typeID, null);
        void s.flow.typeDogmaFacts(typeID).then((f) => { typeFacts.set(typeID, f); }, () => { typeFacts.delete(typeID); });
      }
      return typeFacts.get(typeID) ?? null;
    };
    // (and the pools' resonances for the HUD health tooltip: shield 271/274/273/272, armor 267/270/269/268, hull 113/110/109/111)
    const attributeLook = new Map<number, { readonly icon: string | null; readonly nameID: number | null }>();
    void s.flow.attributeDisplay([...MODULE_TOOLTIP_ATTRIBUTES, 113, 110, 109, 111]).then((found) => {
      for (const [id, d] of found ?? []) attributeLook.set(id, { icon: d.iconFile ? `/client-res/${d.iconFile.replace(/^res:\//i, "").toLowerCase()}` : null, nameID: d.displayNameID });
      s.flow.requestWords([BAY_LOCATION_LABEL, "UI/Neocom/SkillInTraining", "UI/Neocom/TrackedSkillPlanProgress", "UI/SkillPlan/Completed", ...INTERVAL_WORD_LABELS, "UI/Neocom/Blink/NewMailReceived", "UI/CharacterSheet/CharacterSheetWindow/SkillTabs/SkillTrainingComplete", "UI/SkillQueue/Skills/SkillNameAndLevel", "UI/SkillQueue/Skills/NumberOfSkills", "UI/SkillQueue/NoSkillsInQueue", "UI/Neocom/Blink/NewCalendarEvent", "UI/Neocom/Blink/CalendarEventModified", "UI/Neocom/UnclaimedRewards", "UI/Neocom/UnseenItemsHint", ...MODULE_TOOLTIP_LABELS, ...NewShipHud.MENU_LABELS, ...LEGACY_HUD_WORDS, ...DISTANCE_MENU_WORDS, ...CYNO_WORDS, "UI/Inflight/DronesEngaging", "UI/Mining/CriticalHit", "UI/Commands/DronesReturningToDroneBay", "UI/Commands/DronesReturningAndOrbiting", "UI/Commands/ShowInfo", "UI/Inflight/StopMyShip", "UI/Inflight/StopMyCapsule", "UI/Inflight/Submenus/WarpToWithin", "UI/Inflight/WarpToWithin", "UI/Inflight/Submenus/SetDefaultWarpRange", "UI/Inflight/ApproachObject", "UI/Inflight/OrbitObject", "UI/Inflight/OrbitAtCurrentRange", "UI/Inflight/Submenus/KeepAtRange", "UI/Inflight/KeepAtCurrentRange", "UI/Inflight/AlignTo", "UI/Inflight/DockInStation", "UI/Inflight/Jump", "UI/Inflight/LookAtObject", "UI/Inflight/SetAsCameraInterest", "UI/Inflight/ResetCamera", "UI/PeopleAndPlaces/SpotInSolarSystem", "UI/PeopleAndPlaces/AgentMissions", "UI/Neocom/MissionNameSubmenu", "UI/Inflight/EditBookmark", "UI/Inflight/RemoveBookmark", "UI/Inflight/RemoveWaypoint", "UI/PeopleAndPlaces/NewBookmarkLocationLabel", "UI/PeopleAndPlaces/Locations", "UI/PeopleAndPlaces/PersonalLocations", "UI/PeopleAndPlaces/SharedLocations", "UI/Inflight/ApproachLocationActionGroup", "UI/Inflight/WarpToWithinDistance", "UI/Inflight/Scanner/AnomalySiteFilterLabel", ...["OreSite", "GasSite", "RelicSite", "DataSite", "Wormhole", "CombatSite"].map((t) => `UI/Inflight/Scanner/${t}`), "UI/Locations/LocationMoonLong", "UI/Locations/LocationMoonShort", "UI/Inflight/ShowSystemInMapBrowser", "UI/Common/LocationTypes/AsteroidBelts", "UI/Common/LocationTypes/Planets", "UI/Common/LocationTypes/Stargates", "UI/Common/LocationTypes/Stations", "UI/Common/LocationTypes/Structures", ...["Barren", "Storm", "Lava", "Scorched", "Shattered", "Temperate", "Ice", "Gas", "Oceanic", "Plasma"].map((t) => `UI/PI/PlanetType/${t}`), "UI/Menusvc/MenuHints/NoReasonGiven", "UI/Menusvc/MenuHints/ShipAlreadyPiloted", "UI/Menusvc/MenuHints/BadGroupForAction", "UI/Menusvc/MenuHints/CannotKeepInRange", "UI/Menusvc/MenuHints/SelectedItemActionWithDist", "UI/Menusvc/MenuHints/NotInTargetRange", "UI/Control/EveWindow/Minimize", "UI/Generic/Copy", "UI/Drones/EngageTarget", "UI/Drones/MineWithDrone", "UI/Drones/Salvage", "UI/Drones/ReturnDroneAndOrbit", "UI/Drones/ReturnDroneToBay", "UI/Drones/ScoopDroneToBay", "UI/Drones/AbandonDrone", "UI/Messages/ReconnectFoundDrones", "UI/Messages/ReconnectFoundNoDrones", "UI/Inflight/UnlockTarget", "UI/Inflight/LockTarget", "UI/Inflight/CancelLockTarget", "UI/Inflight/MarkWreckViewed", "UI/Inflight/MarkWreckNotViewed", "UI/Inflight/AbandonWreack", "UI/Inflight/AbandonAllWrecks", "UI/Inflight/AbandonCargo", "UI/Inflight/AbandonAllCargo", "UI/Inflight/AddFirstWaypoint", "UI/Inflight/SetDestination", "UI/Inflight/AddWaypoint", "UI/Inflight/BookmarkLocation", "UI/PI/Common/ViewInPlanetMode", "UI/Menusvc/MoonsMenuOption", "UI/Common/Pilot", "UI/Inflight/BoardShip", "UI/Inflight/POS/EnterStarbasePassword", "UI/Inflight/POS/ShipShieldHarmonic", "UI/Inflight/POS/EnterHarmonicPassword", "UI/Commands/GiveMoney", "UI/PeopleAndPlaces/BlockContact", "UI/EVEMail/SendPilotEVEMail", "UI/Fleet/FormFleetWith", "UI/Crimewatch/Duel/DuelMenuEntry", "UI/PeopleAndPlaces/AddContact", "UI/PeopleAndPlaces/EditContact", "UI/Commands/CapturePortrait", "UI/Station/BountyOffice/PlaceBounty", "UI/Chat/StartConversation", "UI/Chat/InviteToChat", "UI/Compression/FailureToCompressAny", "UI/Compression/FailureToCompressSome", "UI/Inflight/Submenus/MoonX", "UI/Menusvc/PlanetHasNoMoons", "UI/PI/Common/CustomsOffice", "UI/OrbitalSkyhook/OrbitalSkyhook", "UI/Overview/AddGroupToOverview", "UI/Overview/RemoveGroupFromOverview", CARGO_HOLD.label, ...SHIP_HOLDS.map((h) => h.label), ...[...attributeLook.values()].flatMap((a) => (a.nameID ? [`#${a.nameID}`] : []))]);
    }).catch(() => {});
    const stopAskedAt = new Map<number, RackClock>();
    const tipWord = (label: string, args: Readonly<Record<string, unknown>>): string | null => {
      const template = s.store.words.get().templates[label];
      return typeof template === "string" ? formatTemplate(template, args as never, { nameOf: (kind: string, id: number) => (kind === "type" ? typeNames[String(id)]?.[0] ?? null : null) } as never) : null;
    };
    const attrOf = (item: { readonly attributes: readonly { readonly attributeID: number; readonly value: unknown }[] } | undefined, id: number): number | null => {
      const v = item?.attributes.find((a) => a.attributeID === id)?.value;
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    };
    /**
     * capacitorFlow.ModuleRatePerSecond and _GetActiveDrain's terms, GJ a second: a module's discharge over its cycle
     * (duration and reactivation delay); a nosferatu's transfer as a gain; a capacitor booster's charge averaged over
     * its load and reload as a gain (only with a charge, and never as a preview: ModuleRatePerSecond answers none).
     */
    function capRateOf(itemID: number, groupID: number | null, preview: boolean): number | null {
      const allInfo = s.store.dogma.get().allInfo;
      const item = allInfo?.ships.find((i) => Number(i.itemID) === itemID);
      if (!item) return null;
      const duration = attrOf(item, 73) ?? 0;
      if (!duration) return null;
      const cycle = duration + (attrOf(item, 669) ?? 0);
      if (groupID === 76) {
        if (preview) return null;
        const charge = allInfo?.ships.find((i) => (i.sublocation || i.categoryID === 8) && i.flagID === item.flagID);
        const bonus = attrOf(charge, 67) ?? 0;
        const volume = attrOf(charge, 161) ?? 0;
        if (!charge || !bonus || !volume) return null;
        const n = Math.trunc((attrOf(item, 38) ?? 0) / volume);
        const reload = attrOf(item, RELOAD_TIME) ?? 0;
        const avg = n > 0 ? (n * bonus) / (n * duration + reload) * duration : 0;
        return -avg / cycle * 1000;
      }
      if (groupID === 68) { const amount = attrOf(item, 90) ?? 0; return amount ? -amount / cycle * 1000 : null; }
      const need = attrOf(item, 6) ?? 0;
      return need ? need / cycle * 1000 : null;
    }

    function moduleReadings(m: HudModule) {
      const facts = factsOf(m.typeID);
      const allInfo = s.store.dogma.get().allInfo;
      const fitted = s.store.fitting.get();
      const item = allInfo?.ships.find((i) => Number(i.itemID) === m.itemID);
      const slot = fitted.slots.find((sl) => sl.module?.itemID === m.itemID);
      const loaded = slot?.module?.charge ?? null;
      const chargeItem = loaded ? allInfo?.ships.find((i) => i.typeID === loaded.typeID && (i.sublocation || i.categoryID === 8) && i.flagID === item?.flagID) : undefined;
      const announced = fitted.reloads[m.itemID];
      const chargePending = waitingForCharge(announced, loaded?.typeID, !!chargeItem, Date.now(), live?.effectSimNow());
      return {
        allInfo, fitted, item, facts,
        chargePending,
        rangeAttributeID: s.flow.rackRangeAttribute(m.typeID),
        groupID: slot?.module?.groupID ?? facts?.groupID ?? item?.groupID ?? null,
        charge: loaded && (!chargePending || announced?.chargeTypeID === loaded.typeID) ? { typeID: loaded.typeID, groupID: chargeItem?.groupID ?? factsOf(loaded.typeID)?.groupID ?? null, quantity: loaded.quantity, name: typeNames[String(loaded.typeID)]?.[0] ?? "" } : null,
        attr: (id: number) => attrOf(item, id),
        chargeAttr: (id: number) => attrOf(chargeItem, id),
      };
    }

    function moduleRisk(m: HudModule, targetID: number | null, friendlyFire?: TargetSafetyInput["friendlyFire"]) {
      const effect = s.flow.rackModuleEffect(m.typeID, m.charge?.typeID ?? null);
      if (!effect?.isOffensive && !effect?.isAssistance) return null;
      const { store } = s;
      const flight = store.flight.get();
      const systemID = flight.status?.solarSystemID ?? null;
      const target = effect.category === 2 && targetID !== null
        ? store.space.get().snapshot?.entities.find(item => item.itemID === targetID) : undefined;
      return moduleSafety(effect, {
        systemID, target, pilotID: store.station.get().online?.characterID,
        npcFlags: s.flow.npcAttackFlags.get(),
        safety: hudSafety?.level,
        security: systemID ? store.names.get().systemSecurity[systemID] ?? s.flow.systemSecurity(systemID) : null,
        relations: target ? view?.targetRelationships() : undefined, friendlyFire,
      });
    }

    function moduleWarning(m: HudModule) {
      const targetID = activeTargetID.get();
      const lock = targetID && s.store.targeting.get().lockedTargetIDs.includes(targetID) ? targetID : null;
      return safetyWarning(moduleRisk(m, lock));
    }

    /** consider.DoAttackConfirmations is only for activation. A changed fit, removed lock
     * or session switch while the pilot answers must not start a stale order. */
    async function attackBlocked(m: HudModule, targetID: number | null): Promise<boolean> {
      const effect = s.flow.rackModuleEffect(m.typeID, m.charge?.typeID ?? null);
      if (!effect?.isOffensive) return false;
      const origin = s.store.flight.get().status;
      const pilot = s.store.station.get().online?.characterID;
      function stillValid(): boolean {
        const current = s.store.flight.get().status;
        const module = s.store.fitting.get().slots.find(slot => slot.module?.itemID === m.itemID)?.module;
        return view === v && !!current && !!origin && current.shipID === origin.shipID && current.solarSystemID === origin.solarSystemID &&
          pilot === s.store.station.get().online?.characterID && !!module?.online && module.typeID === m.typeID &&
          module.charge?.typeID === m.charge?.typeID && targetID !== null && s.store.targeting.get().lockedTargetIDs.includes(targetID) &&
          !s.store.space.get().snapshot?.ship?.activeModuleIDs?.includes(m.itemID);
      }
      function restricted(risk: ReturnType<typeof moduleRisk>): boolean {
        if (risk === "starter") {
          s.flow.sayDialog("CustomNotify", null, "You cannot attack another pilot in this starter system.");
          return true;
        }
        if (!safetyWarning(risk)) return false;
        view?.safetyCheckFailed();
        return true;
      }
      if (effect.category === 2 && targetID && s.flow.npcAttackFlags.get() === null) {
        await s.flow.loadNpcAttackFlags();
        if (!stillValid()) return true;
      }
      let risk = moduleRisk(m, targetID);
      if (risk && typeof risk === "object") {
        const corporationID = risk.checkCorporation;
        const read = await s.flow.corporationAggressionAt(corporationID).catch(() => null);
        if (!stillValid() || corporationID !== s.store.station.get().online?.corporationID) return true;
        risk = moduleRisk(m, targetID, { corporationID, allowed: read?.settings ? friendlyFireAt(read.settings, read.readAt).legal : null });
      }
      if (restricted(risk)) return true;
      if (effect.category !== 2 || !targetID) return false;
      const grid = s.store.space.get().snapshot;
      const target = grid?.entities.find(e => e.itemID === targetID);
      if (!grid || !target || !considerNpc(target, npcStanding)) return false;
      const permitted = await npcAttacks.allow(m.itemID, target, grid, s.flow.typeAttributes, id => {
        if (!stillValid()) return Promise.resolve(false);
        const name = v.slimItemName(id) || "your target";
        return s.flow.askDialog("AttackGoodNPCAbort1", { type: "dict", entries: [["target", name]] },
          "Are you sure you want to attack " + name + "?", "yesno", { defaultAnswer: "no", suppressAnswer: "yes" });
      });
      return !permitted || !stillValid() || restricted(moduleRisk(m, targetID));
    }

    /** Point effects ignore the active lock. Recheck the hull and slot while the pilot is choosing the destination. */
    async function beginWeaponAim(m: HudModule) {
      const { facts, attr } = moduleReadings(m);
      const data = facts ?? await s.flow.typeDogmaFacts(m.typeID);
      const weapon = pointWeapon(data, attr);
      if (!weapon) return false;
      function context(): AimContext {
        const status = s.store.flight.get().status, fit = s.store.fitting.get();
        const module = fit.slots.find(sl => sl.module?.itemID === m.itemID)?.module;
        const ship = s.store.space.get().snapshot?.ship;
        const sim = live?.effectSimNow();
        return {
          pilot: s.store.station.get().online?.characterID ?? null,
          source: status?.shipID ?? null, system: status?.solarSystemID ?? null, module: m.itemID, type: m.typeID,
          ready: view === v && session === s && hasSpaceView(status) && !!ship && ship.itemID === status?.shipID &&
            !!module?.online && module.typeID === m.typeID && !ship.activeModuleIDs?.includes(m.itemID) &&
            !s.flow.moduleRepairOf(m.itemID) && !s.flow.moduleReactivationOf(m.itemID, data, sim ?? live?.simNow() ?? 0) &&
            !moduleWindow(fit.reloads[m.itemID], Date.now(), sim),
        };
      }
      const origin = context(), valid = () => sameAim(origin, context());
      if (!origin.ready || await attackBlocked(m, null) || !valid()) return true;
      v.aimWeapon({
        weapon, valid,
        async send(shot) {
          if (!valid() || await attackBlocked(m, null) || !valid()) return;
          const accepted = await sendWeaponAim(act, m.itemID, weapon, shot);
          if (!accepted && valid()) throw new Error("The weapon could not activate at that point.");
        },
      });
      return true;
    }

    function moduleTooltip(m: HudModule) {
      const { allInfo, fitted, item, facts, ...readings } = moduleReadings(m);
      const banks = s.store.space.get().snapshot?.ship?.weaponBanks ?? {};
      const slaves = (banks[m.itemID] ?? []) as readonly number[];
      // GetModuleShortcut: the slot's CmdActivate<Rack>PowerSlot<n> (a module with a default effect only)
      // GetModuleShortcut: the key of the place the module's flag has in the ship's slot order
      const place = slotOrderOf(fitted.activeShipID).indexOf(moduleFlag(m));
      const shortcut = facts && (facts.defaultEffectID ?? null) !== null && place >= 0 ? shortcutOf(rackCommand(place)) || null : null;
      const repair = s.flow.moduleRepairProgressOf(m.itemID);
      const maximum = readings.groupID === 1986 && m.active ? attrOf(item, PRECURSOR_SPOOL.maximum) ?? 0 : 0;
      let precursorSpool = null;
      if (maximum > 0) {
        const heard = s.flow.precursorSpoolOf(m.itemID);
        const current = heard?.current ?? attrOf(item, PRECURSOR_SPOOL.current) ?? 0;
        const deadline = heard?.deadline ?? attrOf(item, PRECURSOR_SPOOL.deadline) ?? 0;
        const endMs = filetimeToUnixMs(BigInt(Math.trunc(deadline)));
        const now = live?.effectSimNow() ?? live?.simNow() ?? 0;
        const left = endMs !== null && now > 0 ? Math.trunc((endMs - now) * 10_000) : null;
        precursorSpool = {
          ratio: Math.max(0, Math.min(1, current / maximum)),
          atMaximum: left !== null && left <= 0,
          countdown: left !== null && left > 0 ? shortWrittenInterval(BigInt(left), s.store.words.get().templates, "minute") : null,
        };
      }
      return moduleTooltipRows({
        typeID: m.typeID,
        typeName: typeNames[String(m.typeID)]?.[0] ?? m.name ?? "",
        ...readings,
        numInGroup: slaves.length ? slaves.length + 1 : 0,
        shortcut,
        reactivationText: m.reactivation
          ? shortFormInterval(BigInt(Math.ceil(m.reactivation.remainingMs)) * 10_000n, s.store.words.get().templates, "minute", "second")
          : null,
        reloadText: reloadCountdown(fitted.reloads[m.itemID], Date.now(), live?.effectSimNow(), s.store.words.get().templates),
        damagePercent: (repair?.damage ?? m.damage ?? 0) * 100,
        repairing: repair !== null,
        repairTimeText: repair && repair.remainingMs > 0
          ? shortFormInterval(BigInt(Math.trunc(repair.remainingMs * 10_000)), s.store.words.get().templates, "minute", "second")
          : null,
        shipAttr: (id) => { const v = fitted.shipAttributes?.[id]; return typeof v === "number" ? v : null; },
        launcher: facts?.effects.includes(40) ?? false,
        turret: facts?.effects.includes(42) ?? false,
        usesMissiles: facts?.effects.includes(101) ?? false,
        pilotAttr: (id) => attrOf(allInfo?.shipModifiedCharAttributes ?? allInfo?.character ?? undefined, id),
        active: m.active,
        precursorSpool,
        // GetDurationTimeLeft: the running cycle's start and duration; here its fraction done and the duration attribute
        countdownText: m.active && typeof m.cycle === "number" && (attrOf(item, 73) ?? 0) > 0
          ? shortFormInterval(BigInt(Math.max(0, Math.round((1 - m.cycle) * (attrOf(item, 73) ?? 0)))) * 10_000n, s.store.words.get().templates, "minute", "second")
          : null,
        attributeIcon: (id) => attributeLook.get(id)?.icon ?? null,
        attributeName: (id) => { const nameID = attributeLook.get(id)?.nameID; const t = nameID ? s.store.words.get().templates[`#${nameID}`] : null; return typeof t === "string" ? plainText(t) : null; },
        typeIcon: (typeID) => typeIconUrl(typeID) ?? null,
        typeTech: (typeID) => { const tl = techLevelIcon(metaOf(typeID)); return tl ? { src: clientTexture(tl.path), hint: tl.hint } : null; },
      }, tipWord, (meters) => fmtDist(meters));
    }

    // starmap GetDestinationPath's first system (the next on the way, the pilot's own left out) and GetWaypoints' first,
    // for GetIconColor's autopilot-destination colour; read again as the waypoints or the system change
    let npcStandingsAsked = false;
    // get_standing_between_npc_and_player: the owner's faction (get_npc_faction: a faction itself, else its NPC
    // corporation's), unknown 0; GetStandingWithSkillBonus of the pilot's standing with it
    function npcStanding(ownerID: number | null): number {
      const factions = s.flow.corporationFactions.get();
      if (factions === null) s.flow.loadCorporationFactions();
      const faction = ownerID === null ? null : ownerID >= 500_000 && ownerID < 1_000_000 ? ownerID : factions?.[String(ownerID)] ?? null;
      if (faction === null || faction === 500021) return 0;
      const st = s.store.standings.get(), sk = s.store.skills.get();
      if (st.char === null && !npcStandingsAsked) { npcStandingsAsked = true; void s.flow.loadStandings().catch(() => {}); void (sk.skills === null ? s.flow.loadSkills().catch(() => {}) : null); }
      const levels = new Map((sk.skills ?? []).map((x) => [x.typeID, x.level]));
      return standingWithSkillBonus(faction, faction, new Map((st.char ?? []).map((r) => [r.fromID, r.standing])), (t) => levels.get(t) ?? 0);
    }
    const npcAttacks = new NpcAttackConfirmations();
    void s.flow.loadNpcAttackFlags();
    let overloadSkillsAsked = false;
    let routeNextNow: { nextSystemID: number | null; firstWaypoint: number | null } = { nextSystemID: null, firstWaypoint: null };
    const stopRouteNext = s.flow.hudRoute.subscribe(route => {
      routeNextNow = { nextSystemID: route?.systems[1] ?? null, firstWaypoint: route?.firstWaypoint ?? null };
      readSkyAhead(routeNextNow.nextSystemID);
    });
    // A gunner can give orders to squadrons. The structure itself has no propulsion.
    const fixed = () => hasControlSeat(s.store.flight.get().status);
    const hudSource = () => flightHudSource(liveFeed.readyHull.get(), s.store.flight.get().status?.shipID,
      s.store.fitting.get(), s.store.space.get().snapshot?.ship);
    const rackChanged = watchRack();
    const rackFit = () => commandFit(hudSource().fit, liveFeed.hello?.shipID);
    const fittedHere = (itemID: number) => rackFit()?.slots.some(slot => slot.module?.itemID === itemID);
    const sensorName = sensorSiteNames(ids => s.flow.scannerSiteNames(ids));
    // Preserve arrival order across local effects, server notices and damage
    // while a previous hit is still waiting for its weapon or pilot name.
    let combatLogQueue = Promise.resolve();
    function publishCombatNotice(line: { text: string; markup: string }) {
      addGameLogLine(line.text, "combat", line.markup);
      if (combatFlag("damageMessageShowInspaceNotifications")) v.combatMessage.add(line.markup, null, null, null);
    }
    const v = new SpaceView(liveFeed, {
      gotoDirection: (x, y, z) => fixed() ? Promise.resolve() : act("beyonce", "CmdGotoDirection", [x, y, z]).then(() => undefined),
      steerDirection: (x, y, z) => fixed() ? Promise.resolve() : act("beyonce", "CmdSteerDirection", [x, y, z]).then(() => undefined),
      setSpeedFraction: (fraction) => fixed() ? Promise.resolve() : act("beyonce", "CmdSetSpeedFraction", [fraction]).then(() => undefined),
      stop: () => s.flow.stopShip(),
      approach: (id) => s.flow.approach(id),
      orbit: (id, range) => s.flow.orbit(id, range),
      keepAtRange: (id, range) => s.flow.keepAtRange(id, range),
      alignTo: (id) => s.flow.alignTo(id),
      warpTo: (id, range) => s.flow.warpTo(id, range ?? s.flow.warpDistance.get()),
      defaultDistance: s.flow.defaultDistance,
      setDefaultDistance: s.flow.setDefaultDistance,
      askDefaultDistance: s.flow.askDefaultDistance,
      fleetWarpEntries: target => fleetWarpCommands(s.store, s.flow, target),
      warpToMoonMiningPoint: (moonID, range) => s.flow.warpToMoonMiningPoint(moonID, range),
      activateGate: (id, typeID) => s.flow.activateGate(id, typeID),
      enterWormhole: (id) => s.flow.enterWormhole(id),
      // menusvc.Dock -> DockStation -> GetCloseAndTryCommand(itemID, RealDock): the client's system navigation (warp,
      // approach) to the station and then CmdDock; flow.dock is the bare CmdDock, which from beyond the docking radius
      // only sets the ship approaching (seen: 5,300 km off Perimeter II - Moon 1, slow-boating at 337 m/s).
      // OnDockingAccepted starts the overlay once the ship is in range.
      dock: id => s.flow.dockAt(id),
      dockingAccepted: () => dockingSound("start"),
      // directionalScanSvc.DirectionalScan: scanMgr.ConeScan(scanAngle, scanRange, *direction).
      coneScan: (angle, range, x, y, z) => act("scanMgr", "ConeScan", [angle, range, x, y, z]),
      cannotProbeScan,
      dscanHologramTypes: (ids) => getDscanHologramTypes(ids, s.flow.requestOptions()),
      probes: () => {
        const operations = s.store.scanner.get().operations;
        return operations.status === "ready" ? operations.value.probes : [];
      },
      moveProbes: (moves) => s.flow.moveScannerProbes(moves),
      probeMenu: (id) => {
        const getProbe = (probeID: number) => {
          if (session !== s || !s.store.flight.get().status?.inSpace) return;
          const ops = s.store.scanner.get().operations;
          return ops.status === "ready" ? ops.value.probes.find(p => p.probeID === probeID) : undefined;
        };
        const probe = getProbe(id);
        if (!probe) return [];
        s.flow.requestWords(PROBE_MENU_WORDS);
        const word = (label: string) => plainText(s.store.words.get().templates[label] ?? "");
        return probeMapMenu(probe, {
          role: s.store.station.get().online?.role,
          word, current: id => !!getProbe(id),
          recover: id => s.flow.recoverChosenProbes([id]),
          setStep: (id, step) => s.flow.setProbeRangeStep([id], step),
          copy: async id => navigator.clipboard.writeText(id),
          error: cause => {
            if (session !== s || (cause as { code?: string } | null)?.code === "SESSION_REQUEST_RETIRED") return;
            notify({ kind: "danger", title: word("UI/Inflight/Scanner/ProbeScanner") || "Probe Scanner",
              detail: cause instanceof Error ? cause.message : String(cause) });
          },
        });
      },
      selectedSites: () => storeValue(probeSitesSelected),
      // MarkerScanResult.GetMenu: scanSvc.GetScanResultMenuWithIgnore, by the rules the scanner's list menu goes by
      resultMenu: (siteID) => {
        const result = s.store.scanner.get().probeResults?.results.find((each) => each.id === siteID);
        if (!result) return [];
        const templates = s.store.words.get().templates;
        const word = (label: string, args: Record<string, string | number> = {}): string | null => {
          const t = templates[label];
          return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args, { nameOf: () => "" })).trim() : null;
        };
        const own = s.store.space.get().snapshot?.ship?.position ?? null;
        const distance = own === null || result.pos === null ? null : Math.hypot(result.pos[0] - own.x, result.pos[1] - own.y, result.pos[2] - own.z);
        const entries: { label: string; run: () => void }[] = [];
        if (isAccurate(result)) {
          if (distance !== null && distance > MIN_WARP_DISTANCE) {
            const within = storeValue(s.flow.warpDistance) || 0;
            entries.push({ label: word(PROBE_RESULT_LABELS.warpToWithinDistance, { distance: fmtDist(within) }) ?? `Warp to Within ${fmtDist(within)}`,
              run: () => { void s.flow.warpToProbeResult(siteID, within).catch(() => {}); } });
            const direct = fleetWarpCommands(s.store, s.flow, { kind: "scan", id: siteID })[0];
            if (direct?.run) entries.push({ label: direct.label, run: direct.run });
          }
          entries.push({ label: word(PROBE_RESULT_LABELS.alignTo) ?? "Align To", run: () => { void s.flow.alignToProbeResult(siteID).catch(() => {}); } });
        }
        entries.push({ label: word(PROBE_RESULT_LABELS.ignoreResult) ?? "Ignore Result", run: () => s.flow.ignoreProbeResults([siteID]) });
        entries.push({ label: word(PROBE_RESULT_LABELS.ignoreOtherResults) ?? "Ignore Other Results", run: () => s.flow.ignoreOtherProbeResults([siteID]) });
        return entries;
      },
      // MarkerScanResult.GetLabelText (id, scanSvc.GetDisplayName, distance) and GetBracketLabelText's difficulty line
      resultLabel: (siteID) => {
        const held = s.store.scanner.get().probeResults;
        const result = held?.results.find((each) => each.id === siteID);
        if (!result) return siteID;
        const templates = s.store.words.get().templates;
        const word = (label: string, args: Record<string, string | number> = {}): string | null => {
          const t = templates[label];
          return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args, { nameOf: () => "" })).trim() : null;
        };
        const resolved = s.store.names.get().resolved;
        const nameOf = (kind: "type" | "group", id: number): string | null => {
          const name = resolved[nameKey(kind, id)];
          return typeof name === "string" && name.trim() !== "" ? name : null;
        };
        // what the name needs, asked for as the scanner's list asks (its type and group, a site's dungeon name)
        const site = result.scanGroupID === SCAN_GROUP.signatures || result.scanGroupID === SCAN_GROUP.anomalies;
        const words = [...PROBE_RESULT_WORD_LABELS, "UI/Inflight/Scanner/ScanningDifficulty", "UI/Inflight/Scanner/DifficultyUnknown", "UI/Agents/AgentEntry/Level"];
        if (site && result.dungeonNameID !== null) words.push(`#${result.dungeonNameID}`);
        s.flow.requestWords(words);
        if (!site) s.flow.requestNames([...(result.typeID !== null ? [{ kind: "type" as const, id: result.typeID }] : []),
          ...(result.groupID !== null ? [{ kind: "group" as const, id: result.groupID }] : [])]);
        const own = s.store.space.get().snapshot?.ship?.position ?? null;
        const [row] = resultRows([result], own === null ? null : [own.x, own.y, own.z], {
          words: (label) => word(label),
          typeName: (typeID) => nameOf("type", typeID),
          groupName: (groupID) => nameOf("group", groupID),
          messageText: (messageID) => word(`#${messageID}`),
        });
        let text = [siteID, row?.name ?? "", row?.distance === null || row?.distance === undefined ? "" : fmtDist(row.distance)].filter((part) => part !== "").join(" ");
        if (result.certainty < 1) {
          const difficulty = result.difficulty === null
            ? word("UI/Inflight/Scanner/DifficultyUnknown") ?? "Unknown"
            : word("UI/Agents/AgentEntry/Level", { level: romanLevel(result.difficulty) }) ?? `Level ${romanLevel(result.difficulty)}`;
          text += "\n" + (word("UI/Inflight/Scanner/ScanningDifficulty", { difficulty }) ?? `Scanning Difficulty: ${difficulty}`);
        }
        return text;
      },
      selectSite: (siteID, multiSelect) => selectProbeSite(siteID, multiSelect),
      // scanHandler.GetResults: the session's system's results less the ignored and the filtered
      scanResults: () => {
        const held = s.store.scanner.get().probeResults;
        if (held === null) return [];
        return splitResults(held.results, new Set(held.ignored.map((result) => result.id)), held.filter).shown;
      },
      primeLocations: (itemIDs) => s.flow.requestNames(itemIDs.map((id) => ({ kind: "evelocation" as const, id }))),
      requestWords: (labels) => s.flow.requestWords(labels),
      arrivalDungeonSite: async () => {
        const dungeon = s.flow.activeDungeon.get();
        if (!dungeon || dungeon.instanceID === null) return null;
        const system = s.store.flight.get().status?.solarSystemID ?? null;
        let sc = s.store.scanner.get();
        if (sc.scan.status !== "ready" || sc.solarSystemID !== system) { await s.flow.loadScanner().catch(() => {}); sc = s.store.scanner.get(); }
        if (sc.scan.status !== "ready") return null;
        // GetAnomaly(instanceID): the anomaly row whose instanceID is the dungeon's (the row's own field, not its site key)
        const site = sc.scan.value.anomalies.find((a) => a.fields.instanceID === dungeon.instanceID);
        if (!site) return null;
        const nameID = typeof site.fields.dungeonNameID === "number" ? site.fields.dungeonNameID : null;
        const name = nameID === null ? null : (await s.flow.scannerSiteNames([nameID])).get(nameID) ?? null;
        if (name === null) return null;
        // the title: cfg.evelocations.Get(session.solarsystemid).locationName
        let systemName = system === null ? "" : resolvedName(s.store.names.get().resolved, "system", system, "");
        if (system !== null && systemName === "") {
          s.flow.requestNames([{ kind: "system" as const, id: system }]);
          for (let i = 0; i < 20 && systemName === ""; i++) { await new Promise((done) => setTimeout(done, 100)); systemName = resolvedName(s.store.names.get().resolved, "system", system, ""); }
        }
        return { name, systemName: systemName || null, archetypeID: typeof site.fields.archetypeID === "number" ? site.fields.archetypeID : null, dungeonID: dungeon.dungeonID, roomID: dungeon.roomID };
      },
      locationName: (itemID) => {
        const name = s.store.names.get().resolved[nameKey("evelocation", itemID)];
        return typeof name === "string" && name !== "" ? name : null;
      },
      shipAttribute: (attributeID) => {
        const value = hudSource().fit?.shipAttributes?.[attributeID];
        return typeof value === "number" && Number.isFinite(value) ? value : null;
      },
      word: (label, args) => {
        const t = s.store.words.get().templates[label];
        // the pilot's own name where a word names them (UI/Overview/DefaultOverviewName: "<pilot>'s Overview")
        const online = s.store.station.get().online;
        return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args ?? {}, { nameOf: (kind, id) => (kind === "owner" && online && Number(id) === online.characterID ? online.characterName ?? "" : "") })) : null;
      },
      openCargo: (id) => s.flow.openCargo(id),
      scoopToCargo: (id) => s.flow.scoopToCargo(id),
      scoopToFleetHangar: (id) => s.flow.scoopToFleetHangar(id),
      scoopToMaintenance: (id, active) => s.flow.scoopToMaintenance(id, active),
      canRecoverFighter: id => s.flow.fighters.canRecover(id),
      scoopFighter: (id, flag) => s.flow.scoopFighter(id, flag),
      fleetMembersHere: () => {
        const fleet = s.store.fleet.get();
        if (fleet.availability !== "ready") return [];
        const here = new Set((s.store.space.get().snapshot?.entities ?? []).map((x) => x.characterID).filter((x): x is number => typeof x === "number"));
        const resolved = s.store.names.get().resolved;
        const ids = (fleet.fleet?.initState.value.members ?? []).map((m) => Number(m.charID)).filter((id) => id !== chosenCharacterID && here.has(id));
        const missing = ids.filter((id) => resolved[nameKey("owner", id)] === undefined);
        if (missing.length) s.flow.requestNames(missing.map((id) => ({ kind: "owner" as const, id })));
        return ids.map((id) => ({ charID: id, name: resolved[nameKey("owner", id)] ?? String(id), watched: (fleet.watchlist ?? []).includes(id) }));
      },
      droneFleetOrder: (kind, charID, ids) => void s.flow.droneFleetOrder(kind, charID, ids).catch((cause) => notify({ kind: "danger", title: "Drones", detail: cause instanceof Error ? cause.message : String(cause) })),
      openFitting: () => open("fitting"),
      cloneCapable: id => id === cloneHull,
      cynoMenu: id => shipCynoMenu(s, id, cause => notify({ kind: "danger", title: "Capital navigation", detail: cause instanceof Error ? cause.message : String(cause) })),
      renameShip: (id) => { void s.flow.renameShip(id).catch(() => {}); },
      enterShipPassword: () => { shipPasswordAsk = true; },
      ejectFromShip: (shipID, onSend) => { void s.flow.ejectFromShip(shipID, onSend).catch(() => {}); },
      storageMenu: id => s.flow.storageMenu(id),
      openSharedBay: offer => s.flow.openSharedBay(offer),
      storeVessel: (offer, onSend) => { void s.flow.storeVessel(offer, onSend).catch(() => {}); },
      moduleMenu: (moduleID, typeID, x, y) => {
        if (fittedHere(moduleID)) void openModuleMenu(s, moduleID, typeID, x, y, id => attributeLook.get(id)?.icon ?? null);
      },
      safeLogoff: () => startSafeLogoff(s),
      loggingOffSafely: () => !!s.flow.safeLogoff.get(),
      selfDestructShip: (id, capsule) => { void s.flow.selfDestructShip(id, capsule).catch(() => {}); },
      abortSelfDestructShip: (id) => { void s.flow.abortSelfDestructShip(id).catch(() => {}); },
      boardShip: (id, typeID) => {
        const status = s.store.flight.get().status;
        if (s !== session) return;
        if (hasControlSeat(status)) {
          if (status?.inSpace && status.shipID) leaveFlexFromSpace(status.shipID, { kind: "ship", shipID: id });
          return;
        }
        void s.flow.boardSpaceShip(id, typeID).catch(() => {});
      },
      setName: (id, current) => { namingItem = { itemID: id, value: current }; s.flow.requestWords(["UI/Menusvc/SetName", "UI/Menusvc/TypeInNewName", "UI/Common/PleaseTypeSomething", "UI/Common/Buttons/OK", "UI/Common/Buttons/Cancel"]); },
      inFleet: () => s.store.fleet.get().availability === "ready",
      fleetCommander: () => {
        const fleetState = s.store.fleet.get();
        const me = s.store.station.get().online?.characterID ?? null;
        const mine = (fleetState.fleet?.initState.value.members ?? []).find((m) => Number(m.charID) === me);
        return !!mine && (mine.role === 1 || mine.role === 2 || mine.role === 3);
      },
      tagItem: (id, tag) => void s.flow.tagFleetItem(id, tag).catch(() => {}),
      broadcastHealMe: (name, shipID) => void s.flow.broadcastHealMe(name, shipID).catch(() => {}),
      broadcastRestricted: (name) => s.flow.broadcastRestricted(name),
      fleetID: () => s.store.fleet.get().fleet?.fleetID ?? null,
      abandonLoot: (itemID, all) => void s.flow.abandonLoot(itemID, all).catch(() => {}),
      routeNext: () => routeNextNow,
      routeInSpace: () => s.flow.hudRoute.get()?.systems,
      routeMap: () => s.flow.loadStarMap(),
      npcStanding,
      // BroadcastState: each broadcast on a thing holds for FLEETBROADCASTTIMEOUT (15 s) from when it was heard
      currentBroadcasts: () => fedBroadcasts(s).items(Date.now()),
      effectsByShip: overviewEffects(() => s.flow.buffBar.get()),
      currentBroadcastOn: (itemID) => {
        // NearIDFleetBroadcast (EnemySpotted, NeedBackup, InPosition, HoldPosition) shows one only while its sender's
        // ship is in the ballpark
        const b = fedBroadcasts(s).current(itemID, Date.now());
        if (!b) return null;
        if ((b.name === "EnemySpotted" || b.name === "NeedBackup" || b.name === "InPosition" || b.name === "HoldPosition") &&
          !(s.store.space.get().snapshot?.entities ?? []).some((x) => x.characterID === b.senderCharID)) return null;
        const label = BROADCAST_NAME_LABELS[b.name];
        const t = s.store.words.get().templates[label];
        if (typeof t !== "string") s.flow.requestWords([label]);
        return { icon: BROADCAST_ICONS[b.name], hint: typeof t === "string" ? t : "" };
      },
      fleetTargetTag: (itemID) => fleetTargetLabel(s.store.fleet.get(), itemID),
      fleetTagAndTarget: (itemID) => {
        const fleet = s.store.fleet.get();
        const b = fedBroadcasts(s).current(itemID, Date.now());
        let code = "";
        if (b?.target) {
          const label = b.target.squadCommander ? "UI/Fleet/FleetBroadcast/TargetCodeFleet" : "UI/Fleet/FleetBroadcast/TargetCodeMember";
          const t = s.store.words.get().templates[label];
          if (typeof t !== "string") s.flow.requestWords([label]);
          code = typeof t === "string" ? plainText(formatTemplate(t, { targetID: b.target.number } as never, { nameOf: () => null } as never)) : String(b.target.number);
        }
        return fleetTargetLabel(fleet, itemID, code);
      },
      broadcastOnItem: (name, id, typeID) => void s.flow.broadcastOnItem(name, id, typeID).catch(() => {}),
      openShipHold: (key) => shipHoldTarget.ask(key),
      // the space menu's Set Destination / Add Waypoint (starmap.SetWaypoint) and Save Location... (the bookmark window)
      setDestination: (itemID) => s.flow.setDestination(itemID),
      droneOrder: (kind, ids) => droneOrder(kind, ids),
      addWaypoint: (itemID) => s.flow.addWaypoint(itemID),
      saveLocation: (itemID, typeID, fallbackName) => {
        const e = s.store.space.get().snapshot?.entities.find((x) => x.itemID === itemID);
        // addressbookService.GetDefaultLocationName: the thing's cfg.evelocations name; one in the ballpark with no name
        // (one letter or none) its group's name, else NewBookmarkLocationLabel "<name> ( <group> )"
        const located = s.store.names.get().resolved[nameKey("evelocation", itemID)];
        const locName = (typeof located === "string" && located) || fallbackName || "";
        const type = e?.typeID ?? typeID;
        const groupID = e?.groupID ?? (type ? typeNames[String(type)]?.[1] ?? null : null);
        const group = groupID === null ? "" : groupNames[String(groupID)]?.[0] ?? "";
        const template = s.store.words.get().templates["UI/PeopleAndPlaces/NewBookmarkLocationLabel"];
        // the pilot's own ship in space: SpotInSolarSystem ("Spot in <system> solar system")
        const systemID = s.store.flight.get().status?.solarSystemID ?? 0;
        const spot = s.store.words.get().templates["UI/PeopleAndPlaces/SpotInSolarSystem"];
        const name = e?.isSelf ? (typeof spot === "string" ? plainText(formatTemplate(spot, { solarSystemName: resolvedName(s.store.names.get().resolved, "system", systemID, "") } as never, { nameOf: () => null } as never)).trim() : "Spot in solar system")
          : !e ? locName : locName.length <= 1 ? group || (e.name ?? "")
          : typeof template === "string" ? plainText(formatTemplate(template, { loc: itemID, group } as never, { nameOf: (_kind: string, id: number) => (id === itemID ? locName : null) } as never)).trim()
          : `${locName} ( ${group} )`;
        spaceBookmark = { itemID, askIfKnown: false, typeName: () => (type ? typeNames[String(type)]?.[0] ?? "" : ""), name: () => name };
      },
      safetySelector: (at, button) => { safetyAnchor = at; safetyOpener = button ?? null; },
      // sensorSuite's anomalies: the system scan manager's read (GetFullState), started where the system's is not had
      anomalies: () => {
        const sc = s.store.scanner.get();
        const system = s.store.flight.get().status?.solarSystemID ?? null;
        if (system === null) return [];
        if (sc.scan.status !== "ready" || sc.solarSystemID !== system) {
          if (!sc.loading) void s.flow.loadScanner().catch(() => {});
          return [];
        }
        return sc.scan.value.anomalies.flatMap((a) => {
          const name = sensorName(a.fields.dungeonNameID);
          const pos = a.position && a.position.length >= 3 ? [a.position[0]!, a.position[1]!, a.position[2]!] as const : null;
          return a.targetID ? [{ targetID: a.targetID, strength: typeof a.fields.scanStrengthAttribute === "number" ? a.fields.scanStrengthAttribute : 0, dungeonName: name ?? "", position: pos }] : [];
        });
      },
      sensorLocations: () => {
        const sc = s.store.scanner.get();
        const system = s.store.flight.get().status?.solarSystemID;
        if (!system || sc.solarSystemID !== system || sc.scan.status !== "ready") return [];
        const resolved = s.store.names.get().resolved;
        return sensorLocations(sc.scan.value, s.flow.flightSensors.dockable(system),
          (id, type) => resolvedName(resolved, "evelocation", id, "")
            || resolvedName(resolved, "structure", id, "") || typeNames[String(type)]?.[0] || null,
          sensorName);
      },
      ignoreSite: (id, others) => others ? s.flow.ignoreOtherProbeResults([id]) : s.flow.ignoreProbeResults([id]),
      bookmarkSites: () => {
        const read = menuBookmarks;
        const status = s.store.flight.get().status;
        const systemID = status?.solarSystemID ?? null;
        if (!read || systemID === null) return [];
        const ents = s.store.space.get().snapshot?.entities ?? [];
        return read.bookmarks.flatMap((b) => {
          if (b.locationID !== systemID) return [];
          const folder = read.folders.find((f) => f.folderID === b.folderID);
          // GetBookmarkPosition: the thing's place where the bookmark is of a thing (not the system), else its own point
          const thing = b.itemID !== null && b.itemID !== systemID ? ents.find((e) => e.itemID === b.itemID) ?? null : null;
          const position = thing ? [thing.position.x, thing.position.y, thing.position.z] as const
            : b.x !== null && b.y !== null && b.z !== null ? [b.x, b.y, b.z] as const : null;
          if (!position) return [];
          const [memo, ] = unzipMemo(b.memo);
          return [{ bookmarkID: b.bookmarkID, memo: memo.trim(), note: (b.note ?? "").trim(), shared: folder ? !folder.isPersonal : false, position }];
        });
      },
      bookmarkMenu: (bookmarkID) => bookmarkMenus.get(bookmarkID) ?? [],
      alignToBookmark: (bookmarkID) => s.flow.alignToBookmark(bookmarkID),
      alignToPoint: (position) => s.flow.alignToPoint(position),
      goToPoint: async (position) => {
        const snap = s.store.space.get().snapshot;
        const shipID = snap?.ship?.itemID ?? null, systemID = snap?.solarSystemID ?? null;
        if (shipID === null || systemID === null) return;
        await s.flow.flyToPoint({ x: position[0], y: position[1], z: position[2] }, shipID, systemID);
      },
      missionSites: () => missionSpotSites,
      missionMenu: (key) => missionSpotMenus.get(key) ?? [],
      signatures: () => {
        const sc = s.store.scanner.get();
        const system = s.store.flight.get().status?.solarSystemID ?? null;
        if (system === null || sc.scan.status !== "ready" || sc.solarSystemID !== system) return [];
        return sensorSignatures(sc.scan.value.signatures, system, sc.probeResults, sensorName);
      },
      warpToSite: (targetID, range) => s.flow.warpToProbeResult(targetID, range),
      // bookmarkUtil.GetACLBookmarkMenuForSystem (includeTopLevel): the bookmarks in the system (IsBookmarkAvailable:
      // the pilot's own, or another's after SHARED_BOOKMARK_DELAY, 2 min), Personal Locations then Shared Locations as
      // captions, each folder by name its entry then its subfolders (by name) and its loose bookmarks - each folder a
      // submenu of them all past 30 entries - each bookmark its memo's first 25 letters, a click warping at nought, and
      // under it BookmarkMenu's moves: Dock, Warp to Within (the default, and the ranges), Approach Location, Align to
      // listSurroundingsBtn._GetAgentMissonsMenu: Agent Missions (eveicon.agent_mission), each mission with bookmarks in
      // the system as MissionNameSubmenu (its name and agent), its bookmarks' hints (_GetAgentEntryText: a site's
      // " - <system>" dropped, " - Moon " as " - M", a trailing "- " off) warping at nought on a click, with Warp to
      // Within and its ranges and Approach Location (where near) under each
      homeStationID: homeStationNow,
      missionsMenu: () => {
        const journal = s.store.agents.get().journal;
        if (journal === null) {
          if (!menuJournalAsked) { menuJournalAsked = true; void s.flow.loadJournal().catch(() => {}); }
          return [];
        }
        const systemID = s.store.flight.get().status?.solarSystemID ?? null;
        if (systemID === null) return [];
        const templates = s.store.words.get().templates;
        const resolved = s.store.names.get().resolved;
        const fill = (template: string, args: Record<string, string | number>) => plainText(formatTemplate(template, args as never, {
          nameOf: (kind: string, id: number) => resolvedName(resolved, kind === "character" ? "owner" : kind as never, id, ""),
        } as never)).trim();
        const word = (label: string, own: string, args: Record<string, string | number> = {}) => { const t = templates[label]; return typeof t === "string" && t !== "" ? fill(t, args) : own; };
        const systemName = resolvedName(resolved, "system", systemID, "");
        const within = (r: number) => word("UI/Inflight/WarpToWithin", `Within ${fmtDist(r)}`, { distance: fmtDist(r) });
        const ran = (p: Promise<void>) => { void p.catch((error) => { if ((error as { code?: string } | null)?.code !== "SESSION_REQUEST_RETIRED") notify({ kind: "danger", title: "Agent Missions", detail: error instanceof Error ? error.message : String(error) }); }); };
        const snapshot = s.store.space.get().snapshot;
        const ship = snapshot?.ship ?? null;
        const out: ContextEntry[] = [];
        const wanted: string[] = [];
        const sites: typeof missionSpotSites = [];
        for (const mission of [...journal.active, ...journal.offered]) {
          const spots = (mission.bookmarks ?? []).filter((spot) => spot.solarSystemID === systemID);
          if (!spots.length) continue;
          // the hints' and the title's words, and the agent's and the places' names, asked where not had
          for (const spot of spots) if (spot.hint && typeof templates[spot.hint] !== "string") wanted.push(spot.hint);
          if (mission.missionTitleID !== null && typeof templates[`#${mission.missionTitleID}`] !== "string") wanted.push(`#${mission.missionTitleID}`);
          if (mission.agentID && !resolvedName(resolved, "owner", mission.agentID, "")) s.flow.requestNames([{ kind: "owner", id: mission.agentID }]);
          const name = typeof mission.missionTitle === "string" ? mission.missionTitle : mission.missionTitleID !== null ? word(`#${mission.missionTitleID}`, "") : "";
          const entries: ContextEntry[] = spots.map((spot) => {
            let text = spot.hint ? fill(templates[spot.hint] ?? spot.hint, { location: spot.locationID ?? spot.solarSystemID ?? 0, index: spot.locationNumber + 1 }) : "";
            if (spot.locationType === "dungeon") text = text.replace(` - ${systemName}`, "");
            text = text.replace(" - Moon ", " - M");
            if (text.endsWith("- ")) text = text.slice(0, -2);
            const d = storeValue(s.flow.warpDistance) || 0;
            const sub: (ContextEntry | null)[] = [
              { path: "UI/Inflight/Submenus/WarpToWithin", label: word("UI/Inflight/Submenus/WarpToWithin", "Warp to Within"), icon: "res:/UI/Texture/eveicon/control_icons/warp_to_16px.png",
                run: () => ran(s.flow.warpToMissionBookmark(spot, d)), sub: [0, 10_000, 20_000, 30_000, 50_000, 70_000, 100_000].map((r) => ({ label: within(r), run: () => ran(s.flow.warpToMissionBookmark(spot, r)) })) },
            ];
            const near = ship && spot.x != null && spot.y != null && spot.z != null ? Math.hypot(spot.x - ship.position.x, spot.y - ship.position.y, spot.z - ship.position.z) < 150_000 : false;
            if (near) sub.push({ path: "UI/Inflight/ApproachLocationActionGroup", label: word("UI/Inflight/ApproachLocationActionGroup", "Approach Location"), icon: "res:/UI/Texture/eveicon/control_icons/approach_16px.png", run: () => ran(s.flow.approachMissionBookmark(spot)) });
            // _BookmarkMenu's rest for the agent's bookmark: Show Info first (its thing's), Dock where it is a station in the
            // system, Set Destination / Add Waypoint on its place, a line, Look at where the ballpark has its thing
            const item = spot.itemID ?? null;
            const ent = item !== null ? (snapshot?.entities ?? []).find((e) => e.itemID === item) ?? null : null;
            if (item !== null) sub.unshift({ path: "UI/Commands/ShowInfo", label: word("UI/Commands/ShowInfo", "Show Info"), info: true,
              run: () => { void s.flow.infoWindows.show({ kind: "spaceObject", itemID: item, typeID: ent?.typeID ?? spot.typeID ?? null }, {}).catch(() => {}); } });
            if (item !== null && item >= 60_000_000 && item < 64_000_000 && ent) sub.splice(1, 0, { path: "UI/Inflight/DockInStation", label: word("UI/Inflight/DockInStation", "Dock"), icon: "res:/UI/Texture/eveicon/control_icons/dock_16px.png", run: () => ran(s.flow.dockAt(item)) });
            const place = item !== null && ((item >= 60_000_000 && item < 64_000_000) || (item >= 40_000_000 && item < 50_000_000)) ? item : spot.solarSystemID;
            const waypoints = storeValue(s.flow.waypoints);
            if (place !== null && place !== systemID && waypoints[waypoints.length - 1] !== place) sub.push({ path: "UI/Inflight/SetDestination", label: word("UI/Inflight/SetDestination", "Set Destination"), run: () => s.flow.setDestination(place) });
            if (place !== null) sub.push(waypoints.includes(place) ? { path: "UI/Inflight/RemoveWaypoint", label: word("UI/Inflight/RemoveWaypoint", "Remove Waypoint"), run: () => s.flow.clearWaypoints(place) }
              : { path: "UI/Inflight/AddWaypoint", label: word("UI/Inflight/AddWaypoint", "Add Waypoint"), run: () => s.flow.addWaypoint(place) });
            if (ent) { sub.push(null); sub.push({ path: "UI/Inflight/LookAtObject", label: word("UI/Inflight/LookAtObject", "Look at"), run: () => view?.lookAtItem(item!) }); }
            // the overlay's MissionBracket: at the thing's place (GetBookmarkPosition) or the bookmark's point
            const key = `ms:${spot.agentID}:${spot.locationType}:${spot.locationNumber}`;
            const thing = spot.itemID != null ? (snapshot?.entities ?? []).find((e) => e.itemID === spot.itemID) ?? null : null;
            const position = thing ? [thing.position.x, thing.position.y, thing.position.z] as const : spot.x != null && spot.y != null && spot.z != null ? [spot.x, spot.y, spot.z] as const : null;
            if (position) sites.push({ key, name, position });
            missionSpotMenus.set(key, sub);
            return { label: text, run: () => ran(s.flow.warpToMissionBookmark(spot, 0)), sub };
          });
          out.push({ label: word("UI/Neocom/MissionNameSubmenu", `${name}`, { missionName: name, agent: mission.agentID ?? 0 }), sub: entries });
        }
        if (wanted.length) s.flow.requestWords(wanted);
        missionSpotSites = sites;
        return out.length ? [{ label: word("UI/PeopleAndPlaces/AgentMissions", "Agent Missions"), icon: "res:/UI/Texture/eveicon/category_icons/agent_mission_16px.png", sub: out }] : [];
      },
      locationsMenu: () => {
        if (Date.now() - menuBookmarksAt > 10_000) {
          menuBookmarksAt = Date.now();
          void s.flow.readLocations().then((read) => { menuBookmarks = read; }).catch(() => {});
        }
        const read = menuBookmarks;
        const status = s.store.flight.get().status;
        const systemID = status?.solarSystemID ?? null;
        if (!read || systemID === null) return [];
        const templates = s.store.words.get().templates;
        const word = (label: string, own: string, args: Record<string, string | number> = {}): string => {
          const t = templates[label];
          return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args, { nameOf: () => "" })).trim() : own;
        };
        const nowFiletime = BigInt(Date.now()) * 10_000n + 116_444_736_000_000_000n;
        const pilot = s.store.station.get().online?.characterID ?? null;
        const valid = read.bookmarks.filter(b => availableInSystem(b, systemID, pilot, nowFiletime));
        if (!valid.length) return [];
        const snapshot = s.store.space.get().snapshot;
        const ship = snapshot?.ship ?? null;
        const balls = new Map<number, SpaceBall>();
        for (const e of snapshot?.entities ?? []) if (!e.isSelf) balls.set(e.itemID, { position: e.position, radius: e.radius, typeID: e.typeID, categoryID: e.categoryID });
        const here = ship && status?.shipID ? { solarSystemID: systemID, shipID: status.shipID, warping: (ship.mode ?? "").toUpperCase() === "WARP", shipPosition: ship.position, shipRadius: ship.radius, balls } : null;
        const fmt = (m: number) => fmtDist(m);
        const within = (r: number) => word("UI/Inflight/WarpToWithin", `Within ${fmt(r)}`, { distance: fmt(r) });
        const ran = (p: Promise<void>) => { void p.catch((error) => { if ((error as { code?: string } | null)?.code !== "SESSION_REQUEST_RETIRED") notify({ kind: "danger", title: "Locations", detail: error instanceof Error ? error.message : String(error) }); }); };
        const bookmarkEntries = (list: readonly Bookmark[], _personal: boolean): ContextEntry[] => list.map((b) => {
          const hint = unzipMemo(b.memo)[0].slice(0, 25);
          const offers = spaceOffersOf(b, here);
          const d = storeValue(s.flow.warpDistance) || 0;
          const sub: ContextEntry[] = [];
          if (offers.dock && b.itemID !== null) sub.push({ path: "UI/Inflight/DockInStation", label: word("UI/Inflight/DockInStation", "Dock"), icon: "res:/UI/Texture/eveicon/control_icons/dock_16px.png", run: () => ran(s.flow.dockAt(b.itemID!)) });
          if (offers.warp) sub.push({ path: "UI/Inflight/Submenus/WarpToWithin", label: word("UI/Inflight/Submenus/WarpToWithin", "Warp to Within"), icon: "res:/UI/Texture/eveicon/control_icons/warp_to_16px.png",
            run: () => ran(s.flow.warpToBookmark(b.bookmarkID, d)), sub: [0, 10_000, 20_000, 30_000, 50_000, 70_000, 100_000].map((r) => ({ label: within(r), run: () => ran(s.flow.warpToBookmark(b.bookmarkID, r)) })) });
          if (offers.warp) sub.push(...fleetWarpCommands(s.store, s.flow, { kind: "bookmark", id: b.bookmarkID }));
          if (offers.approach) sub.push({ path: "UI/Inflight/ApproachLocationActionGroup", label: word("UI/Inflight/ApproachLocationActionGroup", "Approach Location"), icon: "res:/UI/Texture/eveicon/control_icons/approach_16px.png", run: () => ran(s.flow.approachBookmark(b.bookmarkID)) });
          if (offers.align) sub.push({ path: "UI/Inflight/AlignTo", label: word("UI/Inflight/AlignTo", "Align to"), icon: "res:/UI/Texture/eveicon/control_icons/align_to_16px.png", run: () => ran(s.flow.alignToBookmark(b.bookmarkID)) });
          // _BookmarkMenu's rest, as the live client gives it for a belt's bookmark: Show Info first (its slim's where
          // the ballpark has it), Set Destination / Add Waypoint (or Remove Waypoint) on its map place, a line, Look at
          // (in the ballpark), Edit Location and Remove Location (OfferEditBookmark)
          const item = b.itemID ?? b.locationID;
          const ball = balls.get(item);
          sub.unshift({ path: "UI/Commands/ShowInfo", label: word("UI/Commands/ShowInfo", "Show Info"), info: true,
            run: () => { void s.flow.infoWindows.show({ kind: "spaceObject", itemID: item, typeID: ball?.typeID ?? b.typeID }, {}).catch(() => {}); } });
          const isPlace = (item >= 10_000_000 && item < 40_000_000) || (item >= 60_000_000 && item < 64_000_000) || (item >= 40_000_000 && item < 50_000_000);
          const mapPlace = isPlace ? item : b.locationID;
          const waypoints = storeValue(s.flow.waypoints);
          if (mapPlace !== systemID && waypoints[waypoints.length - 1] !== mapPlace) sub.push({ path: "UI/Inflight/SetDestination", label: word("UI/Inflight/SetDestination", "Set Destination"), run: () => s.flow.setDestination(mapPlace) });
          if (waypoints.includes(mapPlace)) sub.push({ path: "UI/Inflight/RemoveWaypoint", label: word("UI/Inflight/RemoveWaypoint", "Remove Waypoint"), run: () => s.flow.clearWaypoints(mapPlace) });
          else sub.push({ path: "UI/Inflight/AddWaypoint", label: word("UI/Inflight/AddWaypoint", "Add Waypoint"), run: () => s.flow.addWaypoint(mapPlace) });
          const tail: ContextEntry[] = [];
          if (ball) tail.push({ path: "UI/Inflight/LookAtObject", label: word("UI/Inflight/LookAtObject", "Look at"), run: () => view?.lookAtItem(item) });
          const folder = read.folders.find((f) => f.folderID === b.folderID);
          if (folder && ([1, 4, 5].includes(folder.accessLevel) || (folder.accessLevel === 3 && b.creatorID === pilot))) {
            tail.push({ path: "UI/Inflight/EditBookmark", label: word("UI/Inflight/EditBookmark", "Edit Location"), run: () => { editingBookmark = b; } });
            tail.push({ path: "UI/Inflight/RemoveBookmark", label: word("UI/Inflight/RemoveBookmark", "Remove Location"), run: () => {
              // addressbookService.DeleteBookmarks: RemoveLocation (the bookmark's label), then the deletion
              void s.flow.askClientDialogWith("RemoveLocation", { locationName: hint }, `Remove the location ${hint}?`).then((yes) => {
                if (!yes) return;
                menuBookmarksAt = 0;
                ran(s.flow.deleteBookmarks([{ bookmarkID: b.bookmarkID, folderID: b.folderID }]).then(() => undefined));
              });
            } });
          }
          // OfferToggleOverviewVisibility: the thing's group to or from the Overview, last
          const groupID = snapshot?.entities.find((e) => e.itemID === item)?.groupID ?? (typeNames[String(ball?.typeID ?? b.typeID)]?.[1] ?? null);
          const toggle = groupID !== null && view ? view.overviewToggleEntry(groupID) : null;
          if (toggle) tail.push(toggle);
          const all: (ContextEntry | null)[] = [...sub, ...(tail.length ? [null, ...tail] : [])];
          bookmarkMenus.set(b.bookmarkID, all);
          return { label: hint, run: () => ran(s.flow.warpToBookmark(b.bookmarkID, d)), sub: all };
        }).sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
        const byFolder = new Map<number, Map<number | null, Bookmark[]>>();
        for (const b of valid) {
          const f = byFolder.get(b.folderID) ?? new Map<number | null, Bookmark[]>();
          f.set(b.subfolderID, [...(f.get(b.subfolderID) ?? []), b]);
          byFolder.set(b.folderID, f);
        }
        let total = 0;
        const kinds: Record<"personal" | "shared", { folder: (typeof read.folders)[number]; subs: Map<number | null, Bookmark[]> }[]> = { personal: [], shared: [] };
        for (const folder of read.folders) {
          const subs = byFolder.get(folder.folderID);
          if (!subs) continue;
          total += subs.size + (subs.has(null) ? subs.get(null)!.length - 1 : 0) + 1;
          kinds[folder.isPersonal ? "personal" : "shared"].push({ folder, subs });
        }
        const group = total > 30;
        const out: (ContextEntry | null)[] = [];
        for (const [kind, label, own] of [["personal", "UI/PeopleAndPlaces/PersonalLocations", "Personal Locations"], ["shared", "UI/PeopleAndPlaces/SharedLocations", "Shared Locations"]] as const) {
          const folders = kinds[kind];
          if (!folders.length) continue;
          out.push({ label: word(label, own), caption: true });
          for (const { folder, subs } of [...folders].sort((a, b) => a.folder.folderName.toLowerCase().localeCompare(b.folder.folderName.toLowerCase()))) {
            const icon = folder.isPersonal ? "res:/UI/Texture/eveicon/system_icons/folder_16px.png" : "res:/UI/Texture/eveicon/system_icons/shared_folder_16px.png";
            const entries: ContextEntry[] = [];
            const loose: ContextEntry[] = [];
            for (const [subID, list] of subs) {
              if (subID === null) continue;
              const sf = read.subfolders.find((x) => x.subfolderID === subID);
              if (sf) entries.push({ label: subfolderNameOf(sf, (p) => word(p, p)), icon, sub: bookmarkEntries(list, folder.isPersonal) });
              else loose.push(...bookmarkEntries(list, folder.isPersonal));
            }
            entries.sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
            const all = [...entries, ...loose, ...bookmarkEntries(subs.get(null) ?? [], folder.isPersonal)];
            if (group) out.push({ label: folder.folderName, icon, sub: all });
            else out.push({ label: folder.folderName, icon }, ...all);
          }
        }
        return out.length ? [{ label: word("UI/PeopleAndPlaces/Locations", "Locations"), icon: "res:/UI/Texture/eveicon/system_icons/location_16px.png", sub: out }] : [];
      },
      alignToSite: (targetID) => s.flow.alignToScanSite(targetID),
      // scanSvc.GetScannedDownMenu's Save Location...: BookmarkLocationPopup with the site as scannerInfo ("<id> <name>")
      bookmarkSite: (targetID, name) => { siteBookmark = { resultID: targetID, name }; },
      followLink: (url, text) => { void s.flow.followOverviewPresetLink(url, text); },
      // activeShipController: GetShieldHP / GetShieldHPMax and GetShieldResistances (EM, thermal, kinetic, explosive), and
      // the armor's and structure's - the ship's attributes as the fitting reads them, the HP now by the space read's ratio
      // HudLayer.IsOverloadAllowed: skills.GetMyLevel(typeThermodynamics 28164); the skills asked for once if not read
      sayOverloadLocked: () => s.flow.sayOverloadLocked(),
      overloadAllowed: () => {
        const sk = s.store.skills.get();
        if (sk.skills === null) { if (!overloadSkillsAsked) { overloadSkillsAsked = true; void s.flow.loadSkills().catch(() => {}); } return null; }
        return (sk.skills.find((x) => x.typeID === 28164)?.level ?? 0) > 0;
      },
      healthFacts: (index) => {
        const { fit } = hudSource();
        if (!fit) return null;
        const attrs = fit.shipAttributes ?? {};
        const ego = s.store.space.get().snapshot?.entities.find(e => e.isSelf && e.itemID === fit.activeShipID) ?? null;
        const MAX = [263, 265, 9][index]!;
        const RES = [[271, 274, 273, 272], [267, 270, 269, 268], [113, 110, 109, 111]][index]!;
        const max = typeof attrs[MAX] === "number" ? attrs[MAX] as number : null;
        const ratio = [ego?.shieldRatio, ego?.armorRatio, ego?.hullRatio][index];
        if (max === null) return null;
        return {
          hp: typeof ratio === "number" ? ratio * max : max, max,
          resists: RES.map((id) => ({ icon: attributeLook.get(id)?.icon ?? null, percent: (1 - (typeof attrs[id] === "number" ? attrs[id] as number : 1)) * 100 })),
        };
      },
      fighterWeapons: targetID => targetFighterWeapons(s.flow.fighters.state.get(), targetID,
        id => plainText(s.store.words.get().templates["#" + id] ?? "")),
      stopFighterWeapon: (fighterID, slot, targetID) => {
        void s.flow.fighters.stopAtTarget(fighterID, slot, targetID, live?.simNow() ?? 0);
      },
      safetyLevel: () => hudSafety?.level ?? null,
      safetyLockReason: () => hudSafetyLocks.reason,
      dropOnCargo: (data, shift) => {
        const flight = s.store.flight.get().status;
        if (flight?.shipID && !structureControlPending && !disposed && session === s &&
            flight.shipID === s.flow.fighters.state.get().shipID && dropGaugeData(data, s.flow.fighters, "bay")) return;
        if (flight?.docked && flight.structureID && fixed()) {
          const id = flight.structureID, pilot = s.store.station.get().online?.characterID;
          const seated = () => {
            const now = s.store.flight.get().status;
            return !disposed && session === s && !structureControlPending && !!pilot &&
              s.store.station.get().online?.characterID === pilot && !!now?.docked && now.shipID === id && now.structureID === id;
          };
          const rack = rackUnload.take(data, id);
          const moving = rack
            ? s.flow.dropRackOnInventory(rack, { kind: "cargo" }, seated)
            : dropOnStructureAmmo(s.flow, id, seated, data.getData(INV_ITEMS_DRAG_TYPE), data.getData(INV_FROM_DRAG_TYPE), shift);
          void moving.catch(error => {
            if (seated()) notify({ kind: "info", title: dockedViewWord("UI/Ship/AmmoHold", "Ammo Hold"),
              detail: error instanceof Error ? error.message : String(error) });
          });
          return;
        }
        if (!flight?.inSpace || !flight.shipID || fixed()) return;
        const current = () => {
          const now = s.store.flight.get().status;
          return disposed || session !== s || !now?.inSpace || fixed() || now.shipID !== flight.shipID ||
            now.solarSystemID !== flight.solarSystemID ? null : s.store.inventory.get();
        };
        const rack = rackUnload.take(data, flight.shipID);
        const moving = rack
          ? s.flow.dropRackOnInventory(rack, { kind: "cargo" }, () => !!current())
          : dropOnShipCargo(s.flow, flight.shipID, current, data.getData(INV_ITEMS_DRAG_TYPE), data.getData(INV_FROM_DRAG_TYPE), shift);
        void moving
          .then(detail => {
            if (detail && current()) notify({ kind: "info", title: "Cargo hold", detail });
          }).catch(error => {
            if (current()) notify({ kind: "info", title: "Cargo hold", detail: error instanceof Error ? error.message : String(error) });
          });
      },
      loadShipHolds: async shipID => {
        await s.flow.loadMiningHolds().catch(() => {});
        const flight = s.store.flight.get().status;
        if (!disposed && session === s && flight?.inSpace && flight.shipID === shipID) {
          await s.flow.openShipBays(shipID).catch(() => {});
        }
      },
      shipBays: shipID => hudBayReadings(shipID, s.store.fitting.get(), s.store.inventory.get().openShip),
      autopilotOn: () => s.flow.autopilotOn.get(),
      controllingStructure: fixed,
      fighterNavigation: () => s.flow.fighters.navigation(),
      fighterPanel: () => s.flow.fighters.state.get(),
      releaseGunnerSeat: (id, eject) => {
        const status = s.store.flight.get().status;
        if (s !== session || !hasControlSeat(status) || status?.shipID !== id) return;
        if (status.inSpace) leaveFlexFromSpace(id, { kind: eject ? "eject" : "previous" });
        else if (controllingStructure && dockedStructureID === id) void changeStructureControl(false);
      },
      targetBarInset: () => gunnerBottom,
      probePanel: slot => { mapProbeSlot = slot; },
      runCommand: (cmd) => {
        if (cmd === "ToggleNewHud") {
          const header = newHudOn ? "Switch to the legacy HUD" : "Enable the new HUD preview";
          const question = "Changing the HUD will disconnect this pilot and reload the page. Continue?";
          void s.flow.askClientDialogWith("CustomQuestion", { header, question }, question).then(yes => {
            if (!yes || session !== s || stage !== "game") return;
            setHudSetting("shipHudNew_preview", !newHudOn);
            location.reload();
          });
        } else if (cmd === "OpenDamageAlertSettings") {
          openHealthAlerts(s.flow);
        } else if (cmd === "EnterMessageMovingMode" || cmd === "ExitMessageMovingMode") {
          combatMovingMode.set(cmd === "EnterMessageMovingMode");
        } else if (playWindowCommand(cmd)) return;
        else if (WINDOW_COMMANDS[cmd]) open(WINDOW_COMMANDS[cmd]);
        // the rest as their shortcuts run them (the drone commands: Reconnect To Lost Drones on the ship menu)
        else spaceCommand(cmd);
      },
      // The flow says a refused order as the client does and does not throw.
      // menusvc.StargateJump: flown to within 2,500 m of the gate first (GetCloseAndTryCommand), then the jump.
      jump: async (id) => {
        await s.flow.stargateJump(id);
        const refused = s.store.flight.get().actionError;
        if (refused) throw Object.assign(new Error(refused), { said: s.store.flight.get().actionErrorSaid === true });
      },
      lock: (id) => s.flow.lockTarget(id),
      unlock: (id) => s.flow.unlockTarget(id),
      unlockTargets: (ids) => s.flow.unlockTargets(ids),
    }, { system: st?.solarSystemName ?? "", security: st?.security ?? null }, {
      covered: () => planetInMode !== null,
      mapInFront: () => !!starMap,
      zoomActiveView,
      onNeocom: neocomOpen,
      createNeocom: () => createFlightNeocom(s),
      stances: s.flow.shipStances,
      chatRailEntries,
      flightSnapshot: () => s.store.space.get().snapshot,
      warpSpeedMultiplier: (typeID) => factsOf(typeID)?.attributes.find(([id]) => id === WARP_SPEED_MULTIPLIER_ATTRIBUTE)?.[1] ?? null,
      targeting: {
        scanResolution: (shipID) => {
          const fit = s.store.fitting.get();
          const own = s.store.dogma.get().allInfo?.ships.find((item) => Number(item.itemID) === shipID);
          const liveValue = fit.activeShipID === shipID ? fit.shipAttributes?.[564] : null;
          const value = liveValue ?? own?.attributes.find(({ attributeID }) => attributeID === 564)?.value;
          return typeof value === "number" ? value : null;
        },
        typeRadii: (typeID) => s.flow.targetLockRadii(typeID),
      },
      miningSurvey: () => s.store.mining.get(),
      miningScanFacts: typeID => s.flow.miningScanFacts([typeID]),
      onMiningGridExit: () => s.flow.clearSurveyScan(),
      indicationWords: () => s.store.words.get().templates,
      onWarpAttempt: attempt => {
        const line = warpAttemptText(attempt, {
          words: s.store.words.get().templates, fontSize: storeValue(combatFontSize), show: combatFlag,
        });
        if (line) combatLogQueue = combatLogQueue.then(() => {
          if (!disposed && session === s) publishCombatNotice(line);
        }).catch(() => {});
      },
      collapseWarning: () => s.flow.collapseWarning.get(),
      onSystem: musicSystem,
      hasInfoPanels: true,
      windowLayer: windowsEl ? windowLayer : undefined,
      combatLayer,
      undocking: () => performance.now() - undockedAt < 20000,
      entryWarpHistory: enteringSpace ?? undefined,
      recordCameraTask: s.flow.recordCameraTask,
      overviewPilotID: s.store.station.get().online?.characterID,
      onSelectionChange: (id, additive) => {
        spaceSelected = id;
        if (id !== null) s.flow.fighters.selectObject(id, additive);
      },
      portrait: (characterID) => portraitUrl(s.flow.imageServer.get(), characterID, 64) ?? clientTexture(portraitDefaultPath(64)),
      pilotName: (characterID) => {
        const name = resolvedName(s.store.names.get().resolved, "owner", characterID, "");
        if (!name) s.flow.requestNames([{ kind: "owner", id: characterID }]);
        return name || null;
      },
      // menusvc.CharacterMenu under "Pilot (<name>)" (UI/Common/Pilot), in the client's order (read through gridcheck),
      // the entries the page has a way for: Show Info, Give Money, Add Contact (Edit Contact for one), Block, Send
      // Message, Capture Portrait, Form Fleet With..., Invite to Duel
      startConversation: (characterID) => void s.flow.conversations.start(characterID).catch(() => {}),
      pilotMenu: (characterID, affiliation) => pilotMenu(s, characterID, affiliation),
      mountJumpBridge: (target, gate, initial) => {
        const state = createSignal(initial);
        const panel = mount(JumpBridgePanel, { target, props: { session: s, gate, state, simNow: () => liveFeed.simNow() } });
        return { update: next => state.set(next), destroy: () => { void unmount(panel); } };
      },
      jumpBridge: (id, destination) => s.flow.jumpThroughAnsiblex(id, destination),
      bridgeShipAllowed: bridgeShipCheck(async typeID => {
        const attributes = await loadJumpBridgeAttributes(typeID, s.flow.requestOptions());
        return attributes ? loadTypeList(attributes.restrictionTypeList, s.flow.requestOptions()) : null;
      }),
      fleetPortal: (shipID, characterID) => {
        const order = fleetPortalOrder(s.store.fleet.get(), s.store.flight.get().status, shipID, characterID);
        if (!order) return null;
        const id = order.portal.solarSystemID;
        const name = resolvedName(s.store.names.get().resolved, "system", id, "");
        const labels = s.store.words.get().templates;
        const template = labels[THROUGH_PORTAL];
        const title = name && template ? plainText(formatTemplate(template, { solarsystem: id }, { nameOf: () => name }))
          : name ? "Jump Through to " + name : labels["UI/Fleet/JumpThrough"] || "Jump Through";
        return { order, title };
      },
      jumpThroughFleet: order => s.flow.jumpThroughFleet(order),
      openAutoMoonMiner: showAutoMoonMiner,
      openMoonMaterialBay: showMoonMaterialBay,
      boardFlexStructure,
      transferMetenoxFuel: transferToMetenox,
      wormholePolarization: (id) => s.flow.wormholePolarization(id),
      overviewNotice: (text) => s.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text),
      overviewAsk: (dialog, fallback) => s.flow.askClientDialog(dialog, fallback),
      overviewSay: (dialog, fallback) => s.flow.sayDialog(dialog, null, fallback),
      customNotify: (text) => s.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text),
      logNotify: text => {
        if (!disposed && session === s && stage === "game") addGameLogLine(text, "notify");
      },
      systemSecurity: (solarSystemID) => s.flow.systemSecurity(solarSystemID),
      systemOrbits: async (solarSystemID) => {
        const result = await s.flow.mapSystemObjects(solarSystemID);
        return result.available ? result.objects : null;
      },
      showSystemOnMap: (solarSystemID) => showSystemOnMap(solarSystemID),
      groupName: (groupID) => {
        const n = s.store.names.get().resolved[nameKey("group", groupID)];
        if (typeof n === "string" && n.trim() !== "") return n;
        s.flow.requestNames([{ kind: "group", id: groupID }]);
        return null;
      },
      ownerTickers: (corporationID, allianceID) => {
        const npc = (id: number | null) => id !== null && id < 2_000_000;
        s.flow.requestOwnerTickers(corporationID && !npc(corporationID) ? [corporationID] : [], allianceID ? [allianceID] : []);
        const t = s.flow.ownerTickers.get();
        return { corporation: corporationID ? t.corporations[String(corporationID)] ?? null : null, alliance: allianceID ? t.alliances[String(allianceID)] ?? null : null };
      },
      overviewRelationships,
      overviewAffiliation,
      // the reloads the server announced (turret.py OnChargeBeingLoadedToModule: the turrets play Reload)
      reloads: () => s.store.fitting.get().reloads ?? {},
      corpTickers: (corpIDs) => corpTickers(corpIDs, false, s.flow.requestOptions()).then((r) => r.tickers),
      sovHub: {
        deposit: (hubID) => { const sys = s.store.space.get().snapshot?.solarSystemID ?? s.store.station.get().online?.solarSystemID ?? 0; reagentBay = { hubID, solarSystemID: sys, isStationMgr: stationManager(s) }; },
        configure: (hubID) => { void openSovHubConfig(hubID); },
        configurable: (_hubID, corporationID) => corporationID !== null && corporationID === s.store.station.get().online?.corporationID && stationManager(s),
      },
      showInfo: (itemID, typeID) => {
        void s.flow.infoWindows.show({ kind: "spaceObject", itemID, typeID }, {}).catch((error) => {
          if (error?.code !== "SESSION_REQUEST_RETIRED") notify({ kind: "danger", title: "Show Info", detail: error instanceof Error ? error.message : String(error) });
        });
      },
      viewPlanet: showPlanetInMode,
      rack: {
        ready: () => hudSource().fit !== null,
        changed: () => rackChanged(hudSource(), s.store.targeting.get()),
        fighterKey: (family, slot, active) => fighterTray?.rackKey(family, slot, active) ?? false,
        jams: () => s.flow.buffBar.get().activeJams,
        modules: () => {
          const { fit, ship } = hudSource();
          if (!fit) return [];
          const slots = fit.slots;
          const active = new Set(ship?.activeModuleIDs ?? []);
          const overloaded = new Set(ship?.overloadedModuleIDs ?? []);
          const damage = ship?.moduleDamage ?? {};
          const tray = weaponTray(ship?.weaponBanks ?? {});
          const { moduleCycles: cycles, moduleStops } = s.store.targeting.get();
          const shipID = s.store.flight.get().status?.shipID;
          const now = Date.now();
          const clock = { wall: now, sim: live?.effectSimNow() };
          const simNow = clock.sim ?? live?.simNow() ?? 0;
          const out: HudModule[] = [];
          for (const slot of slots) {
            const m = slot.module;
            if (!m || tray.isMember(m.itemID) || (slot.family !== "high" && slot.family !== "mid" && slot.family !== "low")) continue;
            // The cycle's start and length are the server's effect notice's (OnGodmaShipEffect, riding an OnMultiEvent).
            const cycle = cycles[m.itemID] ?? null;
            // whether the type has an overload effect (its effects' categories, asked of the BFF once a type)
            if (!overloadable.has(m.typeID)) {
              overloadable.set(m.typeID, null);
              void s.flow.overloadEffectOf(m.typeID).then((id) => overloadable.set(m.typeID, id !== null), () => overloadable.delete(m.typeID));
            }
            // A stop request finishes its current cycle, even if the next server snapshot is delayed.
            const running = active.has(m.itemID);
            const stop = currentStop(moduleStops?.[m.itemID], shipID, now, clock.sim);
            if (!running) stopAskedAt.delete(m.itemID);
            const asked = stopAskedAt.get(m.itemID);
            const ramp = cycleRamp(cycle, clock, asked);
            const windingDown = running ? ramp?.windingDown ?? stop : null;
            // The slot shows a loaded charge's icon and count (moduleSlot._OnChargeChanged); a crystal's count is not shown.
            const charge = m.charge && m.charge.quantity > 0 ? m.charge : null;
            const typeFact = factsOf(m.typeID);
            const chargeGroup = charge ? factsOf(charge.typeID)?.groupID ?? null : null;
            const reactivationPeriod = running ? null : s.flow.moduleReactivationOf(m.itemID, typeFact, simNow);
            out.push({ family: slot.family, index: slot.index, itemID: m.itemID, typeID: m.typeID, groupID: m.groupID ?? typeFact?.groupID ?? null, name: typeNames[String(m.typeID)]?.[0] ?? undefined, active: running, icon: typeIconUrl(charge ? charge.typeID : m.typeID) ?? "", cycle: ramp?.fraction ?? null,
              overloadable: overloadable.get(m.typeID) ?? null, overloaded: overloaded.has(m.itemID), ...tray.condition(m, slots, damage, overloaded),
              overloadPending: s.flow.moduleOverloadPending(m.itemID),
              groupSize: tray.size(m.itemID),
              repair: s.flow.moduleRepairOf(m.itemID),
              reactivationPeriod, reactivation: reactivationDial(reactivationPeriod, simNow),
              charge: charge ? { itemID: charge.itemID, typeID: charge.typeID, name: typeNames[String(charge.typeID)]?.[0] ?? undefined,
                quantity: charge.quantity, crystal: chargeGroup !== null && CRYSTAL_GROUPS.has(chargeGroup) } : null,
              windingDown, cycleTimer: running && cycle && !stop ? { source: cycle, asked } : undefined,
              targetID: running ? cycle?.targetID ?? null : null,
              reload: moduleWindow(fit.reloads[m.itemID], now, clock.sim),
              // HasActivatibleEffect: a type with no default effect is passive
              passive: typeFact !== null && (typeFact.defaultEffectID ?? null) === null,
              capRate: capRateOf(m.itemID, m.groupID, true),
              // healthTracker.OWN_REPAIR_EFFECTS: the pool its default effect repairs (shield 4 / 4936, armor 27 / 5275, hull 26)
              repairsPool: (({ 4: 0, 4936: 0, 27: 1, 5275: 1, 26: 2 }) as Record<number, 0 | 1 | 2>)[typeFact?.defaultEffectID ?? -1] ?? null });
          }
          return out;
        },
        capacitor: () => {
          const { fit, ship } = hudSource();
          return { max: fit?.resources.capacitor?.total ?? null, ratio: ship?.capacitorRatio ?? null };
        },
        targeting: (itemID) => s.flow.rackModuleTargeting(itemID),
        // shipmodulebutton.ActivateEffect uses the active lock for targeted effects.
        use: async (m, targetID, override) => {
          if (!fittedHere(m.itemID)) return;
          const running = (hudSource().ship?.activeModuleIDs ?? []).includes(m.itemID);
          // ModuleSlot.PrimaryActivate: a reloading module takes no click
          if (moduleWindow(s.store.fitting.get().reloads[m.itemID], Date.now(), live?.effectSimNow())) return;
          // ModuleButton.Click: a module with no default effect (def_effect None - a passive one) is not activated;
          // CustomNotify of UI/Inflight/ModuleRacks/TryingToActivatePassiveModule says so
          if (m.passive && !running) {
            const label = "UI/Inflight/ModuleRacks/TryingToActivatePassiveModule";
            const t = s.store.words.get().templates[label];
            const text = typeof t === "string" && t !== "" ? plainText(t) : "You are trying to activate a passive module.";
            s.flow.sayDialog("CustomNotify", { type: "dict", entries: [["notify", text]] }, text);
            return;
          }
          const unavailable = offlineActivation(m, running);
          if (unavailable) {
            s.flow.sayDialog(unavailable.dialog, null, unavailable.fallback, "notify");
            return;
          }
          if (running && m.windingDown) return; // moduleController: a module winding down takes no click
          if (running) {
            const asked = { wall: Date.now(), sim: live?.effectSimNow() };
            stopAskedAt.set(m.itemID, asked);
            try {
              await s.flow.deactivateModule(m.itemID, { typeID: m.typeID });
            } finally {
              // A refused stop leaves the effect running. A deferred one has its own timer.
              if (stopAskedAt.get(m.itemID) === asked) stopAskedAt.delete(m.itemID);
            }
          } else if (await s.flow.rackChargeReady(m.itemID, m.charge?.typeID ?? null) && fittedHere(m.itemID) &&
            !(await beginWeaponAim(m)) && !(await attackBlocked(m, targetID)) && fittedHere(m.itemID)) await s.flow.activateModule(m.itemID, {
            typeID: m.typeID, targetID, effect: override === "targetPassively" ? override : undefined,
            repeat: override === "repeat" ? -1 : undefined,
          });
        },
        heat: () => hudSource().ship?.rackHeat ?? null,
        tooltip: (m) => moduleTooltip(m),
        warning: moduleWarning,
        range: m => moduleRange(moduleReadings(m), typeID =>
          factsOf(typeID)?.attributes.find(([id]) => id === 162)?.[1] ?? null),
        capacitorFlow: () => {
          const { fit: f, ship } = hudSource();
          if (!f) return null;
          const capacity = f.shipAttributes?.[482] ?? null;
          const rechargeMs = f.shipAttributes?.[55] ?? null;
          if (!capacity || !rechargeMs) return null;
          // CapacitorSimulator: the peak recharge 2.5 x capacity over recharge time; the fit's need is the peak less its delta
          const peak = 2500 * capacity / rechargeMs;
          const delta = f.stats?.capacitor?.simulator?.delta;
          const need = typeof delta === "number" ? peak - delta : 0;
          const active = new Set(ship?.activeModuleIDs ?? []);
          let drain = 0;
          for (const slot of f.slots ?? []) {
            const m = slot.module;
            if (!m || !active.has(m.itemID)) continue;
            drain += capRateOf(m.itemID, m.groupID, false) ?? 0;
          }
          return { peak, maxDrain: need > 0 ? need : peak, drain };
        },
        slotOrder: () => slotOrderOf(hudSource().fit?.activeShipID ?? null),
        // The legacy rack uses Shift to peel a weapon. The preview passes its own Ctrl modifier.
        dropInventory: async (flag, moduleID, drop, shift) => {
          if (rackFit()) await s.flow.dropInventoryOnRack(flag, moduleID, drop, shift);
        },
        dropSlot: async (to, from, peel) => { if (rackFit()) await s.flow.rackChangeSlots(to, from, peel); },
        slotCounts: () => rackCounts(hudSource().fit?.slots ?? []),
        // modulesCollectionOwner.HasGroupableWeapons and clientDogmaLocation.CanGroupAll (GetGroupableTypes: the online
        // turrets and launchers of the high slots by type; IsInWeaponBank: a bank's master or one of its slaves)
        groupAll: () => {
          const { fit, ship } = hudSource();
          if (!fit) return null;
          const canGroup = weaponTray(ship?.weaponBanks ?? {}).canGroup(fit.slots, ship?.moduleDamage ?? {});
          return canGroup === null ? null : { canGroup, readiness: s.flow.groupAllReadiness(canGroup) };
        },
        setGroupAll: async link => { if (rackFit()) await s.flow.setWeaponBanks(link); },
        overload: {
          module: async (itemID, on) => { if (fittedHere(itemID)) await s.flow.setModuleOverload(itemID, on); },
          rack: async (activationID, on) => { if (fittedHere(activationID)) await s.flow.setRackOverload(activationID, on); },
        },
      },
    });
    host.appendChild(v.root);
    view = v;
    v.setProjectDiscoveryAvailable(discoveryAvailable);
    const stopManeuvers = s.flow.onShipManeuver((order, now) => v.indicateManeuver(order, now));
    v.setHyperNetAvailable(hyperNetAvailable);
    v.setBountyOfficeAvailable(bountiesAvailable);
    const comingTimer = setInterval(() => { spaceComing = !v.entryReady(); if (!spaceComing) clearInterval(comingTimer); }, 250);
    v.neocomWalletTip(readWalletTip);
    // the Neocom's character sheet button: the pilot's portrait (ButtonCharacterIcon.UpdateIcon: photo.GetPortrait at 256), the
    // image server asked for and the portrait drawn again as it comes; the silhouette where a picture fails to load
    s.flow.loadImageServer();
    const paintNeocomPortrait = () => {
      const id = s.store.character.get().selectedCharacterID;
      const silhouette = clientTexture(portraitDefaultPath(256));
      v.setNeocomPortrait(id ? portraitUrl(s.flow.imageServer.get(), id, 256) ?? silhouette : null, silhouette);
    };
    const stopPortraitCharacter = s.store.character.subscribe(paintNeocomPortrait);
    const stopPortraitServer = s.flow.imageServer.subscribe(paintNeocomPortrait);
    const stopNeocomPortrait = () => { stopPortraitCharacter(); stopPortraitServer(); };
    // the drone groups follow launched stacks (droneGroupsController.OnItemLaunch)
    watchLaunches(s.flow);
    s.flow.requestWords([
      ...INDICATION_WORD_LABELS, ...TRAVEL_LABELS, ...SELECTED_ITEM_TIMER_LABELS, ...OVERVIEW_WORDS, OPEN_CARGO_LABEL, ENTER_WORMHOLE_LABEL, POLARIZED_LABEL, IN_WARP_HINT_LABEL, ACTIVATE_GATE_LABEL, JUMP_USING_BRIDGE, "UI/Inflight/Messages/ShipFullSpeedHeader", "UI/Commands/SpeedChangedTo",
    ]);
    // The client's drones window comes up in space for a ship with a drone bay.
    if (!fixed()) void s.flow.loadDrones().then(() => {
      if (fixed() || s !== session || view !== v || docked) return;
      const d = s.store.drones.get();
      if ((d.limits.droneBandwidth ?? 0) > 0 || (d.bay?.length ?? 0) > 0 || (d.inSpace?.length ?? 0) > 0) open("drones");
    }).catch(() => {});
    (window as unknown as { __play: unknown }).__play = { live: liveFeed, view: v, session: s, audio: uiAudioLog, appView: () => view };
    const stopCombatNotices = s.flow.onCombatNotice(notice => {
      if (!combatNoticeShown(notice.key, combatFlag)) return;
      const bracket = v.itemName(notice.counterpartID);
      const names = s.flow.resolveNamesNow([{ kind: "type", id: notice.moduleTypeID }]).catch(() => {});
      combatLogQueue = combatLogQueue.then(async () => {
        await names;
        if (disposed || session !== s) return;
        const line = combatNoticeText(notice, bracket, {
          names: s.store.names.get().resolved, words: s.store.words.get().templates, fontSize: storeValue(combatFontSize),
        });
        publishCombatNotice(line);
      }).catch(() => {});
    });
    const logCombatLine = (d: DamageEvent, impact?: Promise<boolean>) => {
      if (!d.attackType || !damageMessageShown(d.direction, d.amount)) return;
      const other = s.store.space.get().snapshot?.entities.find(e => e.itemID === d.otherPartyID);
      const corporation = other?.corporationID;
      const contact: CombatContact = {
        name: (d.otherPartyID ? v.itemName(d.otherPartyID) : null) || other?.name || null,
        typeID: other?.typeID ?? null,
        playerCorporation: corporation && !isNpcCorporation(corporation) ? corporation : null,
      };
      const names = s.flow.resolveNamesNow(combatNames(d, contact)).catch(() => {});
      const ticker = contact.playerCorporation ? v.corporationTicker(contact.playerCorporation) : null;
      combatLogQueue = combatLogQueue.then(async () => {
        const [, symbol] = await Promise.all([names, ticker]);
        if (disposed || session !== s) return;
        const line = combatText(d, contact, {
          names: s.store.names.get().resolved, words: s.store.words.get().templates,
          ticker: symbol, fontSize: storeValue(combatFontSize), show: combatFlag,
        });
        addGameLogLine(line.text, "combat", line.markup);
        const display = () => {
          if (disposed || session !== s || !combatFlag("damageMessageShowInspaceNotifications")) return;
          v.combatMessage.add(line.notification, d.quality, d.attackerID ?? null, line.damage,
            line.icons.map(path => ({ src: clientTexture(path), color: null })));
        };
        if (impact) void impact.then(show => { if (show) display(); });
        else display();
      }).catch(() => {});
    };
    let lastDamageID = s.store.targeting.get().damageLog.at(-1)?.id ?? 0;
    let previousTargets: ReturnType<typeof s.store.targeting.get> | undefined;
    const stopNpcAttacks = s.store.space.subscribe(space => npcAttacks.observe(space.snapshot));
    const stopTargeting = s.store.targeting.subscribe((t) => {
      if (previousTargets?.lockedTargetIDs !== t.lockedTargetIDs || previousTargets.acquiringTargetIDs !== t.acquiringTargetIDs
        || previousTargets.lockedByIDs !== t.lockedByIDs) v.setTargets(t);
      previousTargets = t;
      for (const d of t.damageLog) if (d.id > lastDamageID) logCombatLine(d, v.reportDamage(d));
      lastDamageID = t.damageLog.at(-1)?.id ?? lastDamageID;
    });
    return () => { clearInterval(comingTimer); spaceComing = false; disposed = true; stopManeuvers(); stopTargeting(); stopCombatNotices(); stopNpcAttacks(); npcAttacks.observe(null); stopRouteNext(); stopNeocomPortrait(); v.dispose(); if (view === v) view = null; };
    });
  });

  // The client's view transitions (ui/view/transitions.py, viewStateConfig.py): docking (ToHangarTransition) fades to
  // black in 0.5 s and the station in over 2 s; undocking (StationToSpaceTransition, fadeTimeMS 500, fadeOutTimeMS
  // 1000) fades to black in 0.5 s and space in over 1 s once the ship is there (GetBallWaitForModel).
  let fadeEl = $state<HTMLDivElement | null>(null);
  /** From where the black is now to `opacity` over `ms` (an animation of its own: no frame needs to come between). */
  function fadeTo(opacity: number, ms: number, start?: number) {
    if (!fadeEl) return;
    const from = start ?? (Number(getComputedStyle(fadeEl).opacity) || 0);
    for (const a of fadeEl.getAnimations()) a.cancel();
    fadeEl.animate([{ opacity: from }, { opacity }], { duration: Math.max(1, ms), fill: "forwards", easing: "linear" });
  }
  let wasDocked: boolean | null = null;
  $effect(() => {
    if (stage !== "game") return;
    const now = docked;
    if (wasDocked === null) { wasDocked = now; return; }
    if (now === wasDocked) return;
    wasDocked = now;
    if (now) { fadeTo(0, 2000, 1); dockingSound("end"); return; }
    fadeTo(1, 0, 1);
    // in space: the black holds until the pilot's ship is in the park (or 4 s at most), then lifts
    const started = performance.now();
    const wait = () => {
      const ship = live?.hello?.shipID ?? null;
      const there = !!live?.park.validState && ship !== null && live.park.ballpark.balls.has(ship);
      if (there || performance.now() - started > 4000) { fadeTo(0, 1000); dockingSound("end"); } else setTimeout(wait, 100);
    };
    setTimeout(wait, 100);
  });

  /**
   * The docking / undocking hero notification's sounds (dockingHeroNotificationService.py): play_intro_sound
   * (docking_overlay_start_play) and play_loop_sound (docking_overlay_waiting_play) as it starts - the docking
   * accepted, the undock begun -, play_outro_sound (docking_overlay_waiting_stop, _end_play, _outro_play) as it ends -
   * in the station, in space. (The notification's own text is not drawn.)
   */
  let dockingSounding = false;
  function dockingSound(phase: "start" | "end") {
    if (phase === "start") {
      if (dockingSounding) return;
      dockingSounding = true;
      void playUiEvent("docking_overlay_start_play");
      void playUiEvent("docking_overlay_waiting_play");
      return;
    }
    if (!dockingSounding) return;
    dockingSounding = false;
    void playUiEvent("docking_overlay_waiting_stop");
    void playUiEvent("docking_overlay_end_play");
    void playUiEvent("docking_overlay_outro_play");
  }

  let undockedAt = -Infinity;
  let undockStep = $state<number | null>(null);
  let departure: AbortController | null = null;
  function abortUndock() {
    if (undockStep !== null) departure?.abort();
  }
  onDestroy(() => departure?.abort());
  let corvettePending = $state(false);
  async function boardLobbyCorvette() {
    const pilot = session;
    if (!pilot || corvettePending || undockPending || structureControlPending || controllingStructure || aboardCorvette) return;
    corvettePending = true;
    error = "";
    try {
      await pilot.flow.boardCorvette();
    } catch (err) {
      if (session === pilot) error = (err as Error).message;
    } finally {
      corvettePending = false;
    }
  }

  async function undock() {
    if (!session || !docked || undockPending || controllingStructure || structureControlPending || corvettePending) return;
    const pilot = session;
    const ship = $flight?.status?.shipID;
    const location = inventoryLocation;
    const attempt = new AbortController();
    departure = attempt;
    const current = () => !attempt.signal.aborted && session === pilot && stage === "game" && docked &&
      !controllingStructure && location === inventoryLocation && ship === $flight?.status?.shipID;
    undockPending = true;
    error = "";
    let started = false;
    try {
      await pilot.flow.undock(async () => {
        if (!current()) return false;
        // Fleet and role changes can set a session timer without moving the ship.
        await pilot.flow.loadFlightStatus();
        if (!current()) return false;
        started = true;
        dockingSound("start");
        const go = await waitForDeparture(attempt.signal, step => { undockStep = step; },
          () => pilot.store.space.get().snapshot?.timeDilation, pilot.store.flight.get().status?.sessionChange);
        undockStep = null;
        if (!go || !current()) return false;
        undockedAt = performance.now();
        fadeTo(1, 500);
        return true;
      });
    } catch (err) {
      if (session === pilot) error = (err as Error).message;
    } finally {
      departure = null;
      undockStep = null;
      undockPending = false;
      if (started && session === pilot && pilot.store.flight.get().status?.inSpace !== true) {
        undockedAt = -Infinity;
        fadeTo(0, 300);
        dockingSound("end");
      }
    }
  }

  let structureProfileRequest = $state<number | null>(null);

  function openStructureProfile(id: number): void {
    structureProfileRequest = id;
    open("structureBrowser");
  }

  onDestroy(() => { view?.dispose(); live?.close(); spaceClaimed?.flow.stopSpacePolling(); });
</script>

<svelte:window bind:innerWidth={viewportWidth} bind:innerHeight={viewportHeight} onkeydown={onKey}
  onkeyup={releaseShortcut} onblur={cancelWindowChoice} />

{#if switchList.length}
  <div class="window-switcher" role="group" aria-label="Switch windows">
    {#each switchList as entry, i}
      <button type="button" class:chosen={switchIndex === i} aria-pressed={switchIndex === i}
        onpointerenter={() => (switchIndex = i)} onclick={() => chooseWindow(i)}>{entry.label}</button>
    {/each}
  </div>
{/if}

{#if stage === "leaving"}
  <div class="screen" role="status">Logging off…</div>
{:else if stage === "login"}
  <div class="screen"><form class="login-box" onsubmit={signIn}>
    <h1>EveSharper</h1>
    <label for="pu">Username</label><input id="pu" bind:value={username} autocomplete="username" />
    <label for="pp">Password</label><input id="pp" type="password" bind:value={password} autocomplete="current-password" />
    <button class="btn primary" type="submit">Log in</button>
    <div class="error">{error}</div>
  </form></div>
{:else if stage === "create" && session}
  <div class="screen creation-screen">
    <div class="creation-form">
      <CharacterCreate flight flow={session.flow} onCancel={() => (stage = "select")} onCreated={characterCreated} />
    </div>
  </div>
{:else if session && (stage === "select" || stage === "entering")}
  <PlayCharacterSelect store={session.store} flow={session.flow} {creationState} {error} busy={rosterBusy}
    enteringID={stage === "entering" ? chosenCharacterID : null} createdID={createdCharacterID}
    onEnter={(characterID, openAfter) => void enter(characterID, openAfter)} onCreate={openCharacterCreation} onSignOut={() => void signOut()} />
  {#if avatarPilot}
    <AppearanceSetup flow={session.flow} pilot={avatarPilot} onCancel={() => avatarPilotID = null}
      onSaved={() => { createdCharacterID = avatarPilotID; avatarPilotID = null; }} />
  {/if}
{:else if session}
  {#if controllingMetenox && docked}
    <div class="station">
      <div class="fly-neocom" bind:this={neocomHost}></div>
      <div class="pw fly-lobby metenox-lobby">
        <div class="pw-head"><span class="pw-caption">Structure Control</span></div>
        <div class="pw-body lobby-body">
          <div class="station-name">{metenoxControl?.miner.name ?? "Metenox Moon Drill"}</div>
          <button class="academy-service" onclick={reopenMetenoxFuel}>Fuel Bay</button>
          <button class="academy-service" onclick={() => open("fitting")}>Fitting</button>
        </div>
      </div>
    </div>
  {:else if !spaceViewActive}
    <!-- The docked ship and Neocom sit below the Station Services window. -->
    <div class="station">
      {#if viewingStructureExterior && dockedStructureID !== null}
        {#key dockedStructureID}
          <UpwellExterior flow={session.flow} structureID={dockedStructureID} />
        {/key}
      {:else}
        <div class="fly-hangar" class:planet-covered={planetInMode !== null} bind:this={hangarHost}></div>
        {#if hangarComing && !entry}<div class="scene-coming" role="status">Loading the hangar...</div>{/if}
      {/if}
      <div class="fly-neocom" bind:this={neocomHost}></div>
    </div>
  {:else}
    <!-- navigation.OnDropData: drones dragged from the bay (the drones window) and dropped on space launch; inventory
         items from the active ship deploy where their type has the deploy component (deploy.DeployAction) -->
    {#if spaceComing && !entry}<div class="scene-coming" role="status">Loading space...</div>{/if}
    <div class="fly-space" class:planet-covered={planetInMode !== null} bind:this={spaceHost} role="application"
      ondragover={(e) => { if (e.dataTransfer?.types.includes(DRONE_DRAG_TYPE) || e.dataTransfer?.types.includes(INV_ITEMS_DRAG_TYPE)) e.preventDefault(); }}
      ondragenter={(e) => { if (e.dataTransfer?.types.includes(DRONE_DRAG_TYPE)) dispatchEvent(new CustomEvent("companion:drones-space-drag-enter")); }}
      ondrop={(e) => {
        if (!session) return;
        const raw = e.dataTransfer?.getData(DRONE_DRAG_TYPE);
        if (raw) {
          e.preventDefault();
          const d = JSON.parse(raw) as DroneDragPayload;
          if (d.section === "bay" && d.ids.length) {
            void session.flow.launchDrones(d.ids).catch(() => {});
            // droneSignals.on_drones_dropped_in_space: the drones window's Drones in Space header blinks
            dispatchEvent(new CustomEvent("companion:drones-dropped-in-space"));
          }
          return;
        }
        if (!e.dataTransfer?.types.includes(INV_ITEMS_DRAG_TYPE) || docked) return;
        e.preventDefault();
        deployDropped(e.dataTransfer);
      }}></div>
    {#if controllingStructure && !controllingMetenox && planetInMode === null}
      <section use:measureGunnerControls class="gunner-controls" aria-label="Structure control">
        <div class="gunner-title">
          <span>Structure control</span>
          <strong>{dockedHangarStructure?.name ?? moonRefinery?.name ?? $flight?.structureName ?? "Structure"}</strong>
        </div>
        <button type="button" class="lobby-structure-cargo" disabled={structureControlPending}
          title={dockedViewWord("Tooltips/Hud/CargoHoldStructure_description", "Open structure cargo")}
          onclick={() => openStructureCargo()}>{dockedViewWord("Tooltips/Hud/CargoHold", "Cargo Hold")}</button>
        <button type="button" disabled={structureControlPending} onclick={() => toggleAppWindow("fitting")}>Fitting</button>
        {#if newHudOn && moonRefinery && activeDrill !== null}
          <button type="button" disabled={structureControlPending} onclick={() => openRefinerySchedule(moonRefinery!.id)}>Moon Mining</button>
        {/if}
        <button type="button" class="lobby-release-control" disabled={structureControlPending}
          onclick={() => changeStructureControl(false)}>{dockedViewWord("UI/Inflight/HUDOptions/ReleaseControl", "Release Control")}</button>
        {#if structureControlError}<div role="alert">{structureControlError}</div>{/if}
      </section>
    {/if}
    {#if controllingMetenox}
      <button class="metenox-controls" onclick={reopenMetenoxFuel}>Fuel Bay</button>
    {/if}
    {#if !newHudOn && controllingStructure && moonRefinery && activeDrill !== null && session && view?.legacyHud?.root}
      {#key activeDrill}
        <LegacyMoonDrill legacyRoot={view.legacyHud.root} flow={session.flow} store={session.store} structureID={moonRefinery.id}
          openSchedule={openRefinerySchedule} onError={detail => notify({ kind: "danger", title: "Moon Mining", detail })} />
      {/key}
    {/if}
    {#if !inControlSeat && !docked && session}
      <MiningOverlayControl store={session.store} survey={flightMiningSurvey} legacyRoot={view?.legacyHud?.root}
        openResults={() => open("miningScan")} openLedger={() => open("miningLedger")} disable={disableMiningOverlay} requestWords={(labels) => session?.flow.requestWords(labels)} />
    {/if}
    <div class="fly-combat" class:covered={fullscreenView} bind:this={combatHost}></div>
    <div class="fly-targets" class:foreground={mapInFront} bind:this={targetLayer}></div>
    {#if !newHudOn}
      <div class="fly-legacy" class:new-hud-top={$hudTop} class:covered={fullscreenView && !overlayHud}
        class:over-view={overlayHud} class:foreground={overlayHud && mapInFront} bind:this={hudLayer}>
        {#if session && fighterWin}
          <FighterControlsWindow bind:this={fighterTray} legacy store={session.store} flow={session.flow}
            onBay={() => controllingStructure ? openStructureCargo(true) : toggleBay("fighter", "Fighter bay")} />
        {/if}
      </div>
    {/if}
    <!-- The buff bar follows the active gauge. -->
    <div class="fly-buffs" bind:clientWidth={buffBarWidth} class:new-hud={newHudOn} class:hud-top={$hudTop}
      class:over-view={overlayHud} class:foreground={overlayHud && mapInFront}
      style:left={$hudOffset ? "calc(50% + " + $hudOffset + "px)" : undefined}><BuffBar legacy={!newHudOn} store={session.store} flow={session.flow} effectSimNow={() => live?.effectSimNow()} /></div>
    {#if hudSafety && spaceViewActive}
      <HudSafetySelector flow={session.flow} safety={hudSafety} locks={hudSafetyLocks} anchor={safetyAnchor} words={$hudWordStore?.templates ?? {}}
        opener={safetyOpener} alignedTop={$hudTop} onclose={closeSafetySelector} onstartermap={hudSafetyLocks.reason === "safe" ? showStarterSecurity : undefined}
        onhover={() => view?.safetySelectorHover(true)} onleave={() => { view?.safetySelectorHover(false); }} />
    {/if}
  {/if}
  <!-- the notification feed: its widget and history drawer (NotificationFeed.svelte, notificationCenter.py), on the
       abovemain layer docked and in space alike (the live client g264 showed it in space; the layer is not the space view's) -->
  <!-- the crimewatch timers on the side panels (CrimewatchTimers.svelte, crimewatchTimers.py), in space -->
  {#if session && spaceViewActive}
    <CrimewatchTimers store={session.store} flow={session.flow} effectSimNow={() => live?.effectSimNow()}
      top={sideLayout.timerTop} left={sideLayout.timerLeft} compact={sideLayout.compactTimers} onVisible={on => { timersShown = on; }}
      showPilot={(characterID) => showInfo({ kind: "character", characterID })}
      pilotMenu={(event, id) => {
        if (!session) return;
        const ship = session.store.space.get().snapshot?.entities.find(entity => entity.characterID === id);
        const entries = pilotMenu(session, id, ship).sub;
        if (entries?.length) moduleContextMenu.open(event.clientX, event.clientY, entries);
      }} />
  {/if}
  {#if session}<NotificationFeed store={session.store} flow={session.flow} onOpen={(id) => open(id)} />{/if}
  {#if session && reagentBay}<SovReagentBay store={session.store} flow={session.flow} hubID={reagentBay.hubID} solarSystemID={reagentBay.solarSystemID} isStationMgr={reagentBay.isStationMgr} onClose={() => { reagentBay = null; }} />{/if}
  {#if session && sovHubConfig}
    {@const cfg = sovHubConfig}
    <div class="fly-sovhub"><SovHubWindow store={session.store} flow={session.flow} hub={cfg.hub} details={cfg.details} extras={cfg.extras} rangeTo={(id) => view?.distanceToItem(id) ?? null} onClose={() => { sovHubConfig = null; }} onChanged={() => openSovHubConfig(cfg.hub.hubID)} /></div>
  {/if}
  <!-- the star map's host, over the hangar or space and under the windows -->
  <div class="fly-map" class:foreground={mapInFront} bind:this={mapHost}
    style:--hud-top={hudInsets.top + "px"} style:--hud-bottom={hudInsets.bottom + "px"}></div>
  {#if session && mapBrowserRequest}
    <MapBrowser store={session.store} flow={session.flow} request={mapBrowserRequest} onShowLocation={(id) => showLocationOnMap(id, true)}
      onShowSystemInBrowser={showSystemInMapBrowser}
      viewingPlanetID={planetModeID} onViewPlanet={showPlanetInMode} onLeavePlanet={() => leavePlanetMode()}
      onClose={() => { mapBrowserRequest = null; }} />
  {/if}
  {#if planetInMode}
    {#key planetInMode.planetID}
      <PlanetMode bind:this={planetModeView} colony={planetInMode} {hudInsets} store={session.store} flow={session.flow}
        onClose={() => leavePlanetMode()} onAccessCustoms={openCustoms} />
    {/key}
  {/if}

  <!-- The info panels (InfoPanelContainer) at the top of the left side, beside the Neocom, under the windows. -->
  <ErrorBoundary name="Info panels"><PlayInfoPanels bounds={infoBounds} store={session.store} flow={session.flow} onSecurityMap={level => toggleStarMap(true, "security", level)} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser} showAgents={() => open("agents")} openRouteWindow={() => open("routeWindow")} /></ErrorBoundary>

  <!-- The app's windows over space or the station, in front of the 3D view and under nothing else. -->
  <div class="fly-fade" bind:this={fadeEl}></div>

  <div class="fly-windows" class:planet-covered={planetInMode !== null} bind:this={windowsEl}>
    {#if !docked && (mapProbeSlot || wins.some(win => win.id === "scanner"))}
      <div class="ps-content" use:placeProbePalette={mapProbeSlot ?? probeWindowSlot}>
        <ErrorBoundary name="Probe Scanner"><Scanner store={session.store} flow={session.flow} embedded={!!mapProbeSlot} /></ErrorBoundary>
      </div>
    {/if}
    {#if !spaceViewActive && !controllingMetenox && planetInMode === null}
      <DesktopWindow win={stationServicesWindow} title="Station Services" killable={false}
        focused={activeWinKey === stationServicesID}
        minWidth={stationServicesMinimum.w} minHeight={stationServicesMinimum.h}
        onFocus={() => (activeWinKey = stationServicesID)}
        onClose={() => {}}
        onMove={(x, y) => (stationServicesPlace = { ...stationServicesBounds, x, y })}
        onResizeRect={(rect) => (stationServicesPlace = rect)}
        onGeometryCommit={() => keepPlace(stationServicesWindow)}>
        <div class="lobby-body station-lobby-body">
          {#if lobbyOwnerID !== null}
            <div class="lobby-owner" data-lobby-owner={lobbyOwnerID}>
              {#if lobbyOwnerIcon}<img class="lobby-owner-logo" alt={lobbyOwnerName} src={clientTexture(lobbyOwnerIcon)} width="128" height="128" />
              {:else}
                <span class="lobby-owner-corp">{#if lobbyOwnerCorpLogo && $lobbyCorpLogoLibrary && lobbyOwnerCorpLogo.shapes.some((shape) => shape !== null)}<CorpLogo library={$lobbyCorpLogoLibrary} logo={lobbyOwnerCorpLogo} name={lobbyOwnerName} />{/if}</span>
                <div class="lobby-owner-name">{lobbyOwnerName}</div>
              {/if}
            </div>
          {/if}
          <!-- LobbyWnd: the owner's logo (corpLogoParent), then the service buttons (serviceButtons, idx 2: a centred FlowContainer, padding
               24 / 16 / 24 / 0), then the StationButtonGrid (padTop 16), the corvette (padTop 16) and the tabs; no station name or
               system line (natively at Jita 4-4: the logo at 76, 50, the grid at 42, 194, Undock at 18, 278, 244 x 40, the corvette at
               66, 334, the tabs at 382 - native-lobby-layout-14598) -->
          <div class="lobby-services" data-ui-pointer={LOBBY_POINTERS.services}>
            {#each lobbyServices as svc (svc.label)}
              <button type="button" class="lobby-svc" data-service-state={svc.unavailable ? "unavailable" : svc.restricted ? "restricted" : "available"}
                aria-label={svc.label} disabled={svc.disabled} data-ui-pointer={stationPointerName(svc.icon)}
                onmouseenter={(event) => lobbyServiceTip(event.currentTarget, svc)} onmouseleave={hideLabelShortcutTooltip}
                onclick={() => { hideLabelShortcutTooltip(); selectLobbyService(svc); }}>
                <img alt="" src={clientTexture(`res:/UI/Texture/WindowIcons/${svc.icon}.png`)} />
              </button>
            {/each}
          </div>
            {#if dockedStructureID !== null}
              <!-- StationButtonGrid: ControlButton and ModeButton in halves of one row where they fit, else stacked; the undock button under them -->
              <div class="lobby-structure-buttons">
                <button type="button" class="academy-service lobby-take-control"
                  onmouseenter={(event) => controlTip(event.currentTarget)} onmouseleave={hideLabelShortcutTooltip}
                  disabled={structureControlAllowed !== true || structureControlPending || undockPending || corvettePending}
                  onclick={() => changeStructureControl(true)}>{dockedViewWord("UI/Commands/TakeStructureControl", "Take Control")}</button>
                <button type="button" class="academy-service dock-view-mode"
                  onmouseenter={(event) => modeTip(event.currentTarget)} onmouseleave={hideLabelShortcutTooltip}
                  disabled={undockPending || structureControlPending || corvettePending}
                  onclick={() => changeDockedView(viewingStructureExterior ? "hangar" : "exterior")}>{dockViewCaption}</button>
              </div>
            {/if}
            <button class="undock" data-ui-pointer={LOBBY_POINTERS.undock}
              disabled={(undockPending && undockStep === null) || structureControlPending || corvettePending}
              onclick={() => undockStep !== null ? abortUndock() : void undock()}>
              {#if undockStep !== null}
                {dockedViewWord("UI/Station/AbortUndock", "Abort undock")}
                <span class="departure-progress" aria-hidden="true">
                  {#each Array(UNDOCK_STEPS) as _, index}<i class:lit={index <= undockStep}></i>{/each}
                </span>
              {:else}
                {dockedViewWord("UI/Neocom/UndockBtn", "Undock")}
              {/if}
            </button>
            <button type="button" class="academy-service lobby-corvette" data-ui-pointer={LOBBY_POINTERS.corvette} onmouseenter={(event) => corvetteTip(event.currentTarget)} onmouseleave={hideLabelShortcutTooltip}
              disabled={corvettePending || undockPending || structureControlPending || aboardCorvette || !$flight?.status?.shipID}
              onclick={boardLobbyCorvette}>{corvetteLabel}</button>
          {#if structureControlError}<div class="error lobby-error" role="alert">{structureControlError}</div>{/if}
          {#if academyAccess !== "hidden"}
            <button type="button" class="academy-service lobby-academy" disabled={academyAccess === "locked"}
              onclick={() => toggleAppWindow("academyShips")}>
              {academyLabel}
            </button>
          {/if}
          {#if error}<div class="error lobby-error">{error}</div>{/if}
          <PlayLobbyTabs {session} onOpenInventory={() => open("inventory")}
            guestMenu={(guests) => lobbyGuestMenu(session, guests)}
            onReprocess={reprocessingAvailable ? reprocessSelection : undefined} />
        </div>
      </DesktopWindow>
    {/if}
    {#each mailReaders as reader (reader.id)}
      <DesktopWindow win={reader} title={reader.address.header.title || "Message"} focused={activeWinKey === reader.id}
        onFocus={() => focusJournal(reader)} onClose={() => dismissReader(reader)}
        onToggleMinimize={() => toggleJournalMinimize(reader)}
        onMove={(x, y) => Object.assign(reader, { x, y })} onResizeRect={rect => Object.assign(reader, rect)}
        onGeometryCommit={() => keepPlace({ ...reader, id: "mailReadingWnd" })} minWidth={250} minHeight={250}>
        <FlightMailReader store={session.store} flow={session.flow} address={reader.address}
          dismiss={() => dismissReader(reader)}
          openSkills={url => { session?.flow.openSkillPlanLink(url); open("skills"); }}
          openInventory={async url => {
            const pilot = session;
            if (pilot && await pilot.flow.followInventoryFilterLink(url) && pilot === session) open("inventory");
          }}
          respond={action => {
            focusMail({ kind: "respond", messageID: reader.address.header.messageID, action });
            open("mail", true);
          }} />
      </DesktopWindow>
    {/each}
    {#each journalPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={journalCaption(popup.agentID)} titleHint={journalAgentHint(popup.agentID)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeJournal(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={420} minHeight={400}>
        {#key popup.fleetOwnerID}
          <JournalMissionPopup store={session.store} flow={session.flow} agentID={popup.agentID} fleetOwnerID={popup.fleetOwnerID}
            openSerial={popup.serial} onClose={() => closeJournal(popup)}
            onRestore={() => { if (popup.minimized) toggleJournalMinimize(popup); }} onShowSystem={showSystemOnMap}
            onShowMapBrowser={showSystemInMapBrowser} onFittedRestrictions={openFittedRestrictions} />
        {/key}
      </DesktopWindow>
    {/each}
    {#each missionDetailsPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={missionDetailsCaption(popup)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeMissionDetailsPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        <MissionJobPage store={session.store} flow={session.flow} details={popup.details} corporation={detachedCorporationRelated} freelance={detachedFreelanceRelated}
          onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser} />
      </DesktopWindow>
    {/each}
    {#each epicArcPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={epicArcCaption(popup)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeEpicArcPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        <EpicArcPage store={session.store} flow={session.flow} arc={popup.arc} arcs={popup.arcs} featureTag={popup.featureTag}
          onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
          onOpenArc={openEpicArcJob}
          onViewMission={(agentID, separate) => separate ? void openSeparateMissionDetails(session!.flow, agentID) : openAgentMissionJob(agentID)}
          onTalk={talkToAgent} />
      </DesktopWindow>
    {/each}
    {#each dungeonPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={dungeonCaption(popup.job)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeDungeonPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        <DungeonPage store={session.store} flow={session.flow} job={popup.job} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}>
          {#snippet related()}
            <RelatedOpportunities store={session!.store} flow={session!.flow} sourceKey={dungeonOpportunityKey(popup.job)}
              sourceAgentID={null} sourceSystemID={popup.job.solarSystemID}
              profile={dungeonJobProfile(popup.job)} tagType={relevanceTagType}
              arcs={dungeonRelatedArcs?.arcs ?? []} featureTag={dungeonRelatedArcs?.featureTag ?? null}
              daily={dailyDetailRelated} corporation={detachedCorporationRelated} freelance={detachedFreelanceRelated}
              onOpenArc={openEpicArcJob} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
              onViewMission={(agentID, separate) => separate ? void openSeparateMissionDetails(session!.flow, agentID) : openAgentMissionJob(agentID)}
              onTalk={talkToAgent} />
          {/snippet}
        </DungeonPage>
      </DesktopWindow>
    {/each}
    {#each operationPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={operationCaption(popup.operation)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeMercenaryOperationPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        {#if popup.available || popup.completed}
          <MercenaryOperationPage store={session.store} flow={session.flow} operation={popup.operation}
            name={operationName(popup.operation)} completed={popup.completed} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}>
            {#snippet related()}
              <RelatedOpportunities store={session!.store} flow={session!.flow} sourceKey={mercenaryOpportunityKey(popup.operation.id)}
                sourceAgentID={null} sourceSystemID={popup.operation.solarSystemID}
                profile={mercenaryOperationProfile(operationTags(popup.operation), relevanceTagType)} tagType={relevanceTagType}
                arcs={dungeonRelatedArcs?.arcs ?? []} featureTag={dungeonRelatedArcs?.featureTag ?? null}
                daily={dailyDetailRelated} corporation={detachedCorporationRelated} freelance={detachedFreelanceRelated}
                onOpenArc={openEpicArcJob} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
                onViewMission={(agentID, separate) => separate ? void openSeparateMissionDetails(session!.flow, agentID) : openAgentMissionJob(agentID)}
                onTalk={talkToAgent} />
            {/snippet}
          </MercenaryOperationPage>
        {:else}
          <p role="status">This operation is unavailable.</p>
        {/if}
      </DesktopWindow>
    {/each}
    {#each dailyGoalPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={dailyGoalCaption(popup)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeDailyGoalPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        <DailyGoalPage store={session.store} flow={session.flow} goal={popup.goal}
          tags={dailyGoalTags(popup.goal, dailyDetailMethods)} daily={dailyDetailRelated}
          corporation={detachedCorporationRelated} freelance={detachedFreelanceRelated}
          onClaim={goalID => claimDailyFromPopup(popup, goalID)}
          onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
          onViewMission={(agentID, separate) => separate ? void openSeparateMissionDetails(session!.flow, agentID) : openAgentMissionJob(agentID)}
          onTalk={talkToAgent} />
        {#if popup.claimFailed}<p role="alert">{plainText($journalWords?.templates[dailyClaimError] ?? "") || "Unable to claim this reward."}</p>{/if}
      </DesktopWindow>
    {/each}
    {#each corporationGoalPopups as popup (popup.id)}
      <DesktopWindow win={popup} title={corporationGoalCaption(popup)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeCorporationGoalPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        <CorporationGoalPage store={session.store} flow={session.flow} goal={popup.goal} methods={detachedCorporationRelated.methods}
          canAuthor={detachedCorporation?.canAuthor ?? false} onClaimed={async () => { await readDetachedCorporation(session!.flow); }}>
          {#snippet related()}
            <RelatedOpportunities store={session!.store} flow={session!.flow} sourceKey={`corporation_goals:${popup.goal.goalID}`}
              sourceAgentID={null} sourceSystemID={detachedGoalSystem(popup.goal)}
              profile={corporationGoalProfile(detachedGoalTags(popup.goal))} tagType={relevanceTagType}
              arcs={[]} featureTag={null} corporation={detachedCorporationRelated} freelance={detachedFreelanceRelated}
              onOpenArc={openEpicArcJob} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
              onViewMission={(agentID, separate) => separate ? void openSeparateMissionDetails(session!.flow, agentID) : openAgentMissionJob(agentID)}
              onTalk={talkToAgent} />
          {/snippet}
        </CorporationGoalPage>
      </DesktopWindow>
    {/each}
    {#each freelanceJobPopups as popup (popup.id)}
      {@const manager = canManageFreelanceJob(popup.job.corporationID, $station?.online?.corporationID, $station?.online?.corpRole)}
      <DesktopWindow win={popup} title={freelanceJobCaption(popup)} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={() => closeFreelanceJobPopup(popup)}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={500} minHeight={500}>
        <FreelanceJobPage store={session.store} flow={session.flow} projectID={popup.job.project.projectID} initialJob={popup.job}
          onDuplicate={manager ? project => { freelanceDuplicate = project; } : undefined}
          onViewParticipants={manager ? project => { session!.flow.requestFreelanceAdminDetails(project.projectID); open("corporation"); } : undefined}
          onCloseJob={manager ? project => closeFreelanceFromPopup(popup, project) : undefined}
          onChanged={() => { void readDetachedFreelance(session!.flow); }}>
          {#snippet related(job)}
            <RelatedOpportunities store={session!.store} flow={session!.flow} sourceKey={`freelance_projects:${job.project.projectID}`}
              sourceAgentID={null} sourceSystemID={detachedFreelanceSystem(job)}
              profile={freelanceJobProfile(detachedFreelanceTags(job))} tagType={relevanceTagType}
              arcs={[]} featureTag={null} corporation={detachedCorporationRelated} freelance={detachedFreelanceRelated}
              onOpenArc={openEpicArcJob} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
              onViewMission={(agentID, separate) => separate ? void openSeparateMissionDetails(session!.flow, agentID) : openAgentMissionJob(agentID)}
              onTalk={talkToAgent} />
          {/snippet}
        </FreelanceJobPage>
        {#if popup.notice}<p role="alert">{plainText($journalWords?.templates[popup.notice] ?? "")}</p>{/if}
      </DesktopWindow>
    {/each}
    {#if freelanceDuplicate}
      <CorporationFreelanceForm store={session.store} flow={session.flow} original={freelanceDuplicate}
        onClose={made => { freelanceDuplicate = null; if (made) void readDetachedFreelance(session!.flow); }} />
    {/if}
    {#each journalConversations as popup (popup.id)}
        {@const layout = $journalAgents?.conversationLayouts[popup.agentID]}
        {@const singlePane = layout !== undefined && agentConversationIsSinglePane(layout)}
        {@const frame = singlePane ? { ...popup, w: Math.min(417, flightDesktopSize().w) } : popup}
        <DesktopWindow win={frame} title={conversationCaption(popup.agentID)} titleHint={journalAgentHint(popup.agentID)} focused={activeWinKey === popup.id}
          icon={clientTexture("res:/UI/Texture/WindowIcons/agent.png")}
          onFocus={() => focusJournal(popup)} onClose={() => closeJournalConversation(popup)}
          onToggleMinimize={() => toggleJournalMinimize(popup)}
          onMove={(x, y) => Object.assign(popup, { x: Math.min(x, Math.max(0, flightDesktopSize().w - popup.w)), y })}
          onResizeRect={rect => Object.assign(popup, singlePane ? { y: rect.y, h: rect.h } : rect)}
          onGeometryCommit={() => keepPlace(popup)} resizeWidth={!singlePane} minWidth={singlePane ? frame.w : 835} minHeight={545}>
          {#key popup.serial}<AgentsMissions store={session.store} flow={session.flow} conversationAgentID={popup.agentID}
            onConversationClose={() => closeJournalConversation(popup)} onFittedRestrictions={openFittedRestrictions}
            onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser} />{/key}
        </DesktopWindow>
    {/each}
    {#if contractDetailsWin}
      {@const popup = contractDetailsWin}
      <DesktopWindow win={popup} title={plainText($journalWords?.templates["UI/Common/Contract"] ?? "") || "Contract"}
        icon={clientTexture("res:/ui/Texture/WindowIcons/contracts.png")} focused={activeWinKey === popup.id}
        onFocus={() => { popup.z = topZ() + 1; activeWinKey = popup.id; }} onClose={() => session?.flow.closeContract()}
        onToggleMinimize={() => { popup.minimized = true; activeWinKey = null; }}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={520} minHeight={contractDetailsMinH}>
        <div data-contract-details-host style="height: 100%; overflow: auto">
          {#if !contractsWindowOpen() && session}<Contracts store={session.store} flow={session.flow} detailsOnly openCreateContract={() => open("createContract")} />{/if}
        </div>
      </DesktopWindow>
    {/if}
    <MarketActionWindow store={session.store} flow={session.flow} focused={activeWinKey === marketActionID} z={marketActionZ} desktop={flightDesktopSize} place={() => keptPlace(marketActionID)}
      onFocus={() => { marketActionZ = topZ() + 1; activeWinKey = marketActionID; }} onPlaced={(placed) => keepPlace({ id: marketActionID, ...placed })} onMinimize={() => (activeWinKey = null)} />
    <SellItemsWindow store={session.store} flow={session.flow} focused={activeWinKey === sellItemsID} z={sellItemsZ} desktop={flightDesktopSize} place={() => keptPlace(sellItemsID)}
      onFocus={() => { sellItemsZ = topZ() + 1; activeWinKey = sellItemsID; }} onPlaced={(placed) => keepPlace({ id: sellItemsID, ...placed })} onMinimize={() => (activeWinKey = null)} />
    {#each scanFrames as popup (popup.id)}
      {@const scan = scanResults.get(popup.id)}
      {#if scan}
        {@const caption = scanCaption(scan)}
        <DesktopWindow win={popup} title={caption} titleHint={popup.w < 400 ? caption : null} icon={clientTexture(scanTexture(scanGroup(scan)))}
          focused={activeWinKey === popup.id} onFocus={() => focusJournal(popup)} onClose={() => closeScan(scan)}
          onToggleMinimize={() => toggleJournalMinimize(popup)}
          onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
          onGeometryCommit={() => keepPlace(popup)} minWidth={200} minHeight={200}>
          {#key scan.rows}
            <ErrorBoundary name="Scanner results">
              <FlightScanResult {scan} {session} minimized={popup.minimized} onClose={() => closeScan(scan)} />
            </ErrorBoundary>
          {/key}
        </DesktopWindow>
      {/if}
    {/each}
    {#if securityStatusDetails}
      {@const popup = securityStatusDetails}
      <DesktopWindow win={popup} title={popup.title} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={closeSecurityStatusDetails}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={180} minHeight={96}>
        <div class="security-status-details">
          <div class="security-status-details-body" tabindex="0" role="region" aria-label={popup.title}>
            {#key popup.markup}
              <LabelText markup={popup.markup} followerOf={(url, text) =>
                linkFollowerOf(url, session.flow, null, label => $journalWords?.templates[label] ?? "", text)} />
            {/key}
          </div>
          <footer><button type="button" onclick={closeSecurityStatusDetails}>{popup.closeLabel}</button></footer>
        </div>
      </DesktopWindow>
    {/if}
    {#if alertWindow}
      {@const popup = alertWindow}
      <DesktopWindow win={popup} title={alertTitle} resizable={false} focused={activeWinKey === popup.id}
        onFocus={() => focusJournal(popup)} onClose={closeHealthAlerts}
        onToggleMinimize={() => toggleJournalMinimize(popup)}
        onMove={(x, y) => Object.assign(popup, { x, y })} onGeometryCommit={() => keepPlace(popup)}>
        <ErrorBoundary name="Ship health alerts">
          <DamageAlertSettings store={session.store} onPreview={name => void playUiEvent(name)} />
        </ErrorBoundary>
      </DesktopWindow>
    {/if}
    {#if fittedRestrictions}
      {@const popup = fittedRestrictions}
      <DesktopWindow win={popup} title={plainText($journalWords?.templates[FITTED_RESTRICTIONS_CAPTION] ?? "Fitting Restrictions")}
        icon={clientTexture("res:/UI/Texture/WindowIcons/info.png")} focused={activeWinKey === popup.id}
        onFocus={() => { popup.z = topZ() + 1; activeWinKey = popup.id; }} onClose={closeFittedRestrictions}
        onToggleMinimize={() => { popup.minimized = true; activeWinKey = null; }}
        onMove={(x, y) => Object.assign(popup, { x, y })} onResizeRect={rect => Object.assign(popup, rect)}
        onGeometryCommit={() => keepPlace(popup)} minWidth={240} minHeight={480}>
        {#key popup.serial}<FittedModuleRestrictions {session} listID={popup.listID} nameID={popup.nameID} />{/key}
      </DesktopWindow>
    {/if}
    <!-- not the each block's only child: an each that is the only child of its element is emptied by clearing the
         element, which would take the space view's own windows (the overview, Selected Item, ...) kept in it too -->
    <span class="fly-windows-anchor" hidden></span>
    {#if session && fighterWin && planetInMode === null && (!spaceViewActive || newHudOn)}
      {@const fw = fighterWin}
      {#if fw.minimized}
        <button type="button" class="restore-fighters" onclick={() => { fw.minimized = false; fw.z = topZ() + 1; activeWinKey = fw.id; }}>Fighter tubes</button>
      {:else}
        <DesktopWindow win={fw} title="Fighter tubes" frame="small" killable={false}
          focused={activeWinKey === fw.id} minWidth={312} minHeight={164}
          onFocus={() => { fw.z = topZ() + 1; activeWinKey = fw.id; }} onClose={() => {}}
          onToggleMinimize={() => { fw.minimized = true; activeWinKey = null; }}
          onMove={(x, y) => Object.assign(fw, { x, y })} onResizeRect={rect => Object.assign(fw, rect)}
          onGeometryCommit={() => keepPlace(fw)}>
          <FighterControlsWindow store={session.store} flow={session.flow} onBay={() => controllingStructure ? openStructureCargo(true) : toggleBay("fighter", "Fighter bay")} />
        </DesktopWindow>
      {/if}
    {/if}
    {#snippet marketOrderTabs()}{#if session}<MarketOrdersHeader part="tabs" id="marketOrders" store={session.store} flow={session.flow} offers={windowActions("marketOrders")} />{/if}{/snippet}
    {#each wins as win (win.id)}
      <ErrorBoundary name={tabLabel(win.id)}>
        {@const stack = stackById.get(win.id)}
        {@const minimum = stack ? stackMinimum(stack.tabs, flightWindowMinimum, flightDesktopSize()) : flightWindowMinimum(win.id)}
        {@const sheetCollapsed = win.id === "characterSheet" && !characterSheetExpanded}
        {@const collapsedWidth = Math.min(396, flightDesktopSize().w)}
        <DesktopWindow
          win={sheetCollapsed ? { ...win, w: collapsedWidth } : win}
          title={win.id === "watchlist" ? `${captions[win.id] ?? tabLabel(win.id)} [${$fleet?.watchlist?.length ?? 0}]` : win.id === "systemLocations" ? locationsCaption : win.id === "drones" ? ($dronesCompact ? "" : dronesTitle) : win.id === "scanner" && !docked && $scannerCompact ? "" : win.id === "inventory" && !docked ? (inventoryPrimary ? captions[win.id] ?? tabLabel(win.id) : activeShipCaption) : (win.id === "market" && marketCaption) || (captions[win.id] ?? tabLabel(win.id))}
          caption={win.id === "drones" ? dronesTitle : win.id === "scanner" ? captions[win.id] ?? tabLabel(win.id) : null}
          frame={windowFrame(win.id)}
          showTitle={win.id !== "fitting" && win.id !== "chat" && win.id !== "marketOrders"}
          titleActions={win.id === "marketOrders" ? marketOrderTabs : undefined}
          icon={win.id === "inventory" && !docked ? clientTexture("res:/UI/Texture/WindowIcons/cargo.png") : win.id === "multiContractsWnd" ? clientTexture("res:/ui/Texture/WindowIcons/contractItemExchange.png") : win.id === "createContract" ? clientTexture($createContractIcon) : windowFrame(win.id) === "small" ? null : windowIcon(win.id)}
          killable={win.id !== "drones" && win.id !== "chat"}
          resizable={win.id !== "fitting" && win.id !== "loginRewards" && win.id !== "medalDesigner" && win.id !== "securityOffice" && win.id !== "calculator" && win.id !== "help" && !(win.id === "industry" && industryBrowserCollapsed)}
          resizeWidth={!sheetCollapsed}
          minWidth={sheetCollapsed ? collapsedWidth : minimum.w}
          minHeight={win.id === "industry" && industryBrowserCollapsed ? Math.min(550, minimum.h) : minimum.h}
          focused={win.id === activeWinKey}
          onFocus={() => { wins = focusWindow(wins, win.id); raiseApp(win.id); }}
          onClose={() => closePlayWindow(win.id)}
          stackHidden={stackHidden(win.id)}
          stackTarget={stackTarget === win.id}
          onStackDrag={stackable(win.id) ? (x, y, phase) => dragPlayWindow(win.id, x, y, phase) : undefined}
          onToggleMinimize={() => minimizePlayWindow(win.id)}
          onMove={(x, y) => movePlayWindow(win, x, y)}
          onResizeRect={(rect) => resizeFlightWindow(win.id, sheetCollapsed ? { ...rect, w: win.w } : rect)}
          onGeometryCommit={() => keepStackPlaces(win.id)}
        >
          {#snippet stackTabs()}
            {#if stack?.active === win.id}
              <WindowStackTabs view={stack} select={showPlayWindow} detach={() => detachPlayWindow(win.id)} />
            {/if}
          {/snippet}
          {#snippet headerActions()}
            {#if win.id === "log"}<GameLogActions store={session.store} flow={session.flow} />{/if}
            {#if win.id === "fleet"}<FleetWindowActions store={session.store} flow={session.flow} flat={fleetRosterFlat}
              onFlat={setFleetRosterFlat} {docked} onBroadcast={sendFleetBarBroadcast}
              onBroadcastSettings={() => open("fleetBroadcastSettings")}
              onAdvert={() => open("fleetAdvertEditor")}
              onJoinRequests={() => open("fleetJoinRequests")}
              onStoreSetup={() => open("fleetSetupSave")}
              onSetupsOverview={() => open("fleetSetupList")}
              onWatchlist={() => open("watchlist")} onComposition={() => open("fleetComposition")} />{/if}
            {#if win.id === "drones"}<DronesWindowActions store={session.store} flow={session.flow} />{/if}
            {#if win.id === "inventory" && !inventoryVaultRequested}<InventoryWindowActions store={session.store} flow={session.flow} />{/if}
            {#if win.id === "scanner" && !docked}<ScannerWindowActions store={session.store} flow={session.flow} dock={dockProbeScanner} />{/if}
            {#if win.id === "market"}<MarketWindowActions id={win.id} store={session.store} flow={session.flow} offers={windowActions(win.id)}
              onOpenWallet={() => open("wallet")} onCaption={(caption) => (marketCaption = caption)} />{/if}
            {#if win.id === "marketOrders"}<MarketOrdersHeader part="menu" id={win.id} store={session.store} flow={session.flow} offers={windowActions(win.id)} />{/if}
            {#if win.id === "miningScan"}<MiningScanWindowActions store={session.store} flow={session.flow} />{/if}
            {#if !OWN_WINDOW_MENUS.has(win.id) || (win.id === "scanner" && docked)}<WindowMenuButton id={win.id} store={session.store} flow={session.flow} offers={windowActions(win.id)}
              own={win.id === "watchlist" ? () => watchlistPanel?.watchlistMenu() ?? [] : undefined} />{/if}
          {/snippet}
          <!-- (the drones window in the client's layout: FlyDronesWindow; the workspace keeps DronesPanel) -->
          {#if win.id === "watchlist"}
            <Watchlist store={session.store} flow={session.flow} bind:this={watchlistPanel} framed />
          {:else if win.id === "drones"}
            <FlyDronesWindow store={session.store} flow={session.flow} {spaceSelected} settingsReady={!undockPending && entry === null} onSelect={(id) => view?.selectObjectiveTarget(id)} onLock={(id) => void session?.flow.lockTarget(id).catch(() => {})} />
          {:else if win.id === "inventory" && !inventoryVaultRequested}
            <!-- the Neocom's Inventory in the client's layout: in space the active ship's (ActiveShipCargo), docked InventoryPrimary's
                 tree with the station's hangars -->
            {#key docked}<FlyInventoryWindow store={session.store} flow={session.flow} {docked} />{/key}
          {:else if win.id === "scanner" && !docked}
            <div class="ps-window-host" bind:this={probeWindowSlot}></div>
          {:else if win.id === "fpsMonitor"}
            <FpsMonitor />
          {:else if win.id === "engineTools"}
            <EngineTools showFps={() => open("fpsMonitor")} showLog={() => open("log")}
              capture={saveScene} capturing={capturing !== null} reset={resetDisplay} />
          {:else if win.id === "fleetFormations"}
            <FleetFormations store={session.store} flow={session.flow} />
          {:else if win.id === "capitalNavigation"}
            <CapitalNavigation store={session.store} flow={session.flow} onMap={showSystemOnMap} />
          {:else if win.id === "shipConfig"}
            <ShipConfiguration store={session.store} flow={session.flow} />
          {:else if win.id === "systemLocations"}
            <Locations store={session.store} flow={session.flow} currentSystemOnly />
          {:else if win.id === "repairShop"}
            {#if visibleRepairShop}<RepairShop store={session.store} flow={session.flow} shop={visibleRepairShop} embedded />{/if}
          {:else}
            <PanelHost store={session.store} flow={session.flow} tab={win.id} chatUnread={win.id === "chat" ? chatUnread : undefined} onIndustryBrowserCollapse={win.id === "industry" ? industryBrowserCollapse : undefined}
              onFleetBroadcast={sendFleetBarBroadcast} {fleetRosterFlat}
              {characterSheetExpanded} onCharacterSheetExpansionChange={setCharacterSheetExpanded}
              onOpen={(t) => open(t)} onClose={() => closePlayWindow(win.id)}
              onOpenStructureProfile={openStructureProfile} {structureProfileRequest}
              onStructureProfileRequestTaken={() => (structureProfileRequest = null)}
              {openParagonHub} {paragonHubRequest} onParagonHubRequestTaken={() => (paragonHubRequest = null)}
              registerBeforeClose={win.id === "structureBrowser" || win.id === "shipSkinr" || win.id === "characterRecustomization" ?
                guard => registerPlayWindowClose(win.id, guard) : undefined}
              {upwellLpIssuer}
              {inventoryVaultRequested}
              {storeCategoryRequest} onShowOmegaOffers={showOmegaOffers} onShowMultipleTraining={showMultipleTraining}
              onShowStoreProduct={showStoreProduct}
              onToggleStore={() => neocomOpen("newEdenStore")}
              onBuyPlex={togglePlexCheckout} onShowPlexOffers={showPlexOffers}
              onReprocess={reprocessingAvailable ? reprocessSelection : undefined}
              {reprocessingInput} onReprocessingInputTaken={() => (reprocessingInput = null)}
              onShowConvoys={() => toggleStarMap(true, "convoys")} onShowSystem={showSystemOnMap} onShowMapBrowser={showSystemInMapBrowser}
              {moonRefinery} {autoMoonMiner}
              {schedulableRefineryID} onOpenRefinerySchedule={openRefinerySchedule}
              onViewPlanet={showPlanetInMode} viewingPlanetID={planetModeID} onAccessCustoms={openCustoms}
              {moonMaterialBay} {metenoxTransfer} {metenoxControl} onLeaveMetenox={leaveMetenox} />
          {/if}
        </DesktopWindow>
      </ErrorBoundary>
    {/each}
    {#if spaceContainer && !docked}
      {@const c = spaceContainer}
      <DesktopWindow win={containerWin} title={c.title} icon={clientTexture(c.windowID === "SpaceComponentInventory" ? "res:/UI/Texture/WindowIcons/itemHangar.png" : "res:/UI/Texture/WindowIcons/cargo.png")} focused={activeWinKey === containerWin.id} onFocus={raiseContainer}
        onClose={() => void session.flow.openContainer(null)} onMove={(x, y) => { containerWin.x = x; containerWin.y = y; keepPlace({ ...containerWin, id: c.windowID }); }}
        minWidth={300} minHeight={200} onResizeRect={(rect) => Object.assign(containerWin, rect)}
        onGeometryCommit={() => keepPlace({ ...containerWin, id: c.windowID })}>
        <FlyInventoryWindow store={session.store} flow={session.flow} containerMode={true} />
      </DesktopWindow>
    {/if}
    {#each bayWindows as b (b.key)}
      <DesktopWindow win={b.win} title={b.key === "cargo" ? activeShipCaption : b.title} icon={clientTexture(`res:/UI/Texture/WindowIcons/${b.icon}.png`)} focused={activeWinKey === b.win.id} onFocus={() => focusBay(b)}
        onClose={() => closeBay(b.key)} onMove={(x, y) => { b.win.x = x; b.win.y = y; keepPlace(b.win); }}
        onToggleMinimize={() => { b.win.minimized = true; if (activeWinKey === b.win.id) activeWinKey = null; }}
        minWidth={300} minHeight={200} onResizeRect={(rect) => Object.assign(b.win, rect)}
        onGeometryCommit={() => keepPlace(b.win)}>
          {#snippet headerActions()}
            {#if b.key === "cargo"}
              <InventoryWindowActions store={session.store} flow={session.flow} controls={b.controls} windowID={b.win.id} />
            {/if}
          {/snippet}
        {#if b.key === "structure" || b.key === "structureFighters"}
          {#if controllingStructure && dockedStructureID !== null}
            <StructureCargoWindow store={session.store} flow={session.flow} structureID={dockedStructureID}
              fightersOnly={b.key === "structureFighters"} onClose={() => closeBay(b.key)} />
          {/if}
        {:else}
          <FlyInventoryWindow store={session.store} flow={session.flow} bayMode={b.key} controls={b.controls} {docked} />
        {/if}
      </DesktopWindow>
    {/each}
  </div>

  {#if customsTarget && session}
    {#key customsTarget}
      <CustomsOffice planetID={customsTarget.planetID} pinID={customsTarget.pinID} store={session.store} flow={session.flow}
        close={closeCustoms} openCargo={openCustomsCargo} />
    {/key}
  {/if}

  {#if pointerOverlaySession === session.id}<PointerOverlay store={session.store} />{/if}
  {#key session.id}<SharedPointerGuide store={session.store} flow={session.flow} />{/key}
  <NoticeBridge store={session.store} flow={session.flow} />
  <ErrorBoundary name="Fleet invitation">
    <div class="fleet-invitations fly-invitations"><FleetInvitation {session} inFront={true} /></div>
  </ErrorBoundary>
  <ErrorBoundary name="Server question"><ServerQuestion store={session.store} flow={session.flow} /></ErrorBoundary>
  {#if stage === "game" && session}
    <SafeLogoffTimer state={$safeLogoff ?? null}
      word={(label, own) => { const t = $hudWordStore?.templates[label]; return typeof t === "string" && t !== "" ? plainText(t) : own; }}
      onAbort={abortSafeLogoff} onQuitChange={(q) => session?.flow.setSafeLogoffQuit(q)} />
  {/if}
  <ErrorBoundary name="Client dialogs"><ClientDialogs bind:this={clientDialogs} {session} legacyHud={view?.legacyHud ?? null} combat={view?.combatMessage ?? null} inFront={true} showRepairShop={false} windowHost={windowsEl ? infoHost : null} onOpenIndustry={() => open("industry")} /></ErrorBoundary>
  {#key session.id}
    <ErrorBoundary name="Chat invitations"><ChatInvitations {session} inFront={true} /></ErrorBoundary>
    <ErrorBoundary name="Abyssal trace"><AbyssJumpHost {session} inFront={true} /></ErrorBoundary>
    <ErrorBoundary name="Duel invitations">
      <div class="duel-invitation-stack fly-invitations"><DuelInvitations {session} inFront={true} /></div>
    </ErrorBoundary>
    <ErrorBoundary name="Direct trades">
      <div class="trade-window-layer fly-trades"><DirectTradeWindows {session} inFront={true} onOpenIndustry={() => open("industry")} /></div>
    </ErrorBoundary>
  {/key}
  <ErrorBoundary name="Info windows"><InfoWindows {session} inFront={true} host={windowsEl ? infoHost : null}
    onOpenIndustry={() => open("industry")} onViewPlanet={showPlanetInMode} /></ErrorBoundary>
  <ErrorBoundary name="Access List information"><AccessGroupInfoWindows {session} inFront={true} host={windowsEl ? infoHost : null} /></ErrorBoundary>
  <ErrorBoundary name="Calendar windows"><CalendarWindows {session} inFront={true} host={windowsEl ? infoHost : null} /></ErrorBoundary>
  <ErrorBoundary name="Ship restrictions"><ShipRestrictionsWindow {session} inFront={true} /></ErrorBoundary>
  <ErrorBoundary name="Hacking"><HackingWindow {session} /></ErrorBoundary>
  <Toasts />
  {#if systemMenu}
    <ErrorBoundary name="System menu"><SystemMenu store={session.store} flow={session.flow} {hyperNetAvailable}
      {clientFont} {setClientFont} {textShadow} {setTextShadow} onClose={() => (systemMenu = false)} inSpace={!docked}
      onSafeLogoff={() => startSafeLogoff()}
      onLogOff={() => void logOffDocked()} onQuit={() => void quitGame()} /></ErrorBoundary>
  {/if}
  {#if siteBookmark}
    <ErrorBoundary name="Save Location"><BookmarkWindow store={session.store} flow={session.flow} scanResult={siteBookmark} onDone={() => { siteBookmark = null; menuBookmarksAt = 0; }} /></ErrorBoundary>
  {/if}
  {#if editingBookmark}
    <ErrorBoundary name="Edit Location"><BookmarkWindow store={session.store} flow={session.flow} editing={editingBookmark} onDone={() => { editingBookmark = null; menuBookmarksAt = 0; }} /></ErrorBoundary>
  {/if}
  {#if spaceBookmark}
    <ErrorBoundary name="Save Location"><BookmarkWindow store={session.store} flow={session.flow} place={spaceBookmark} onDone={() => (spaceBookmark = null)} /></ErrorBoundary>
  {/if}
  {#if bountiesAvailable && bountyOffice}
    <ErrorBoundary name="Bounty Office"><BountyOfficeWindow store={session.store} flow={session.flow} target={bountyOffice.target} onClose={() => (bountyOffice = null)}
      showInfo={(id, kind) => showInfo(kind === "corp" ? { kind: "corporation", corporationID: id } : kind === "alliance" ? { kind: "alliance", allianceID: id } : { kind: "character", characterID: id })} /></ErrorBoundary>
  {/if}
    {#if filterWindow}
      {@const fw = filterWindow}
      <div class="space-container-layer">
        {#key fw.n}
          <DesktopWindow win={fw.win} title={(() => { const t = session.store.words.get().templates["UI/Inventory/Filters/ItemFilterCaption"]; return typeof t === "string" && t ? plainText(t) : "Item Filter"; })()} icon={null} focused={activeWinKey === fw.win.id} onFocus={() => {}}
            onClose={() => (filterWindow = null)} onMove={(x, y) => { fw.win.x = x; fw.win.y = y; keepPlace(fw.win); }}
            minWidth={450} minHeight={250} onResizeRect={(rect) => Object.assign(fw.win, rect)}
            onGeometryCommit={() => keepPlace(fw.win)}>
            <FilterCreationWindow store={session.store} flow={session.flow} filter={fw.filter} onClose={() => (filterWindow = null)} />
          </DesktopWindow>
        {/key}
      </div>
    {/if}
  {#if shipPasswordAsk}
    {@const t = session.store.words.get().templates}
    {@const w = (label: string, own: string) => (typeof t[label] === "string" && t[label] ? plainText(String(t[label])) : own)}
    <!-- playerOwned.EnterShipPassword: HybridWnd 'Ship Shield Harmonic', its text and a 50-character password edit, OK / Cancel -->
    <NamePopup caption={w("UI/Inflight/POS/ShipShieldHarmonic", "Ship Shield Harmonic")} label={w("UI/Inflight/POS/EnterHarmonicPassword", "Enter the shield harmonic password for your ship.")} password maxLength={50}
      refusal={null} okWord={w("UI/Common/Buttons/OK", "OK")} cancelWord={w("UI/Common/Buttons/Cancel", "Cancel")}
      onok={(pw) => { shipPasswordAsk = false; void session.flow.setShipPassword(pw).catch(() => {}); }}
      oncancel={() => (shipPasswordAsk = false)} />
  {/if}
  {#if namingItem}
    {@const t = session.store.words.get().templates}
    {@const w = (label: string, own: string) => (typeof t[label] === "string" && t[label] ? plainText(String(t[label])) : own)}
    <NamePopup caption={w("UI/Menusvc/SetName", "Set Name")} label={w("UI/Menusvc/TypeInNewName", "Type in new name")} value={namingItem.value} maxLength={100}
      refusal={w("UI/Common/PleaseTypeSomething", "Please type something")} okWord={w("UI/Common/Buttons/OK", "OK")} cancelWord={w("UI/Common/Buttons/Cancel", "Cancel")}
      onok={(name) => { const req = namingItem; namingItem = null; if (req) void session.flow.renameSpaceItem(req.itemID, name.replace(/\n/g, " ")).catch(() => {}); }}
      oncancel={() => (namingItem = null)} />
  {/if}
  {#if pilotContact}
    {@const action = pilotContact}
    <ErrorBoundary name="Contact"><ContactActionDialog store={session.store} flow={session.flow} {action} done={() => (pilotContact = null)} /></ErrorBoundary>
  {/if}
  {#if guestOrganizationContact?.sessionID === session.id}
    {@const draft = guestOrganizationContact}
    {#each draft.actions as action (action)}
      <ErrorBoundary name="Contact">
        <ContactActionDialog store={session.store} flow={session.flow} {action} contactType={draft.scope} current={draft.assertCurrent}
          done={() => {
            const current = guestOrganizationContact;
            if (!current?.actions.includes(action)) return;
            const actions = current.actions.filter(each => each !== action);
            guestOrganizationContact = actions.length ? { ...current, actions } : null;
          }} />
      </ErrorBoundary>
    {/each}
  {/if}
{/if}

{#if entry}
  {@const row = ($characters?.characters ?? []).find((c) => c.characterID === chosenCharacterID)}
  <div class="screen entry-screen">
    <div class="entry-box">
      <div class="entry-name">{row?.characterName ?? ""}</div>
      {#if row?.shipName}<div class="entry-ship">{row.shipName}</div>{/if}
      <progress aria-label={entry.label}></progress>
      <div class="entry-step" role="status">{entry.label}...</div>
      <button type="button" class="btn" class:waiting={!entry.canSkip} disabled={!entry.canSkip} onclick={() => entry?.skip.abort()}>Continue without waiting</button>
    </div>
  </div>
{/if}

<style>
  .window-switcher { position: fixed; left: 50%; top: 40%; transform: translate(-50%, -40%); z-index: 200000;
    max-height: 70vh; overflow: auto; width: min(560px, 90vw); display: grid; gap: 4px;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); padding: 12px;
    background: #0a141df7; border: 1px solid #88abb974; box-shadow: 0 12px 60px #0009; }
  .window-switcher button { padding: 10px; background: #405c702d; color: #bcdae6; border: 1px solid transparent; }
  .window-switcher .chosen { background: #21445c; color: #fff; border-color: #84d7fb; }
  .security-status-details { box-sizing: border-box; height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .security-status-details-body { flex: 1; min-height: 0; overflow: auto; padding: 6px; }
  .security-status-details footer { display: flex; justify-content: center; padding: 4px; }
  .fly-space { position: fixed; inset: 0; }
  .fly-hangar.planet-covered, .fly-space.planet-covered :global(.space > :not(.neocom)),
  .fly-windows.planet-covered :global(.space-only-window) { visibility: hidden; }
  .fly-legacy { position: fixed; inset: 0; pointer-events: none; z-index: 20; }
  .fly-combat { position: fixed; inset: 0; pointer-events: none; z-index: 21; }
  .fly-targets { position: fixed; inset: 0; pointer-events: none; z-index: 13; }
  .fly-targets.foreground { z-index: 22; }
  .fly-legacy.covered, .fly-combat.covered { visibility: hidden; }
  /* Planet mode is at 12, the transition fade at 15 and an explicitly raised map at 21. */
  .fly-legacy.over-view, .fly-buffs.over-view { z-index: 13; }
  .fly-legacy.foreground, .fly-buffs.foreground { z-index: 22; }
  .fly-buffs { position: fixed; bottom: 200px; left: 50%; transform: translateX(-50%); pointer-events: none; }
  .fly-buffs :global(.buff-slot) { pointer-events: auto; }
  /* The visible slot follows grid time. Fade behind the controls and leave space clicks untouched. */
  .fly-space :global(.fly-zone-vignette) { position: absolute; inset: 0; pointer-events: none; opacity: 0;
    background: radial-gradient(ellipse at center, transparent 45%, rgba(255, 0, 0, .12) 68%, #f00 100%);
    transition: opacity 1s linear; }
  .fly-space:has(~ .fly-buffs :global([data-buff-slot="deathZoneGracePeriod"])) :global(.fly-zone-vignette) { opacity: .32; }
  .fly-space:has(~ .fly-buffs :global([data-buff-slot="deathZoneDamage"])) :global(.fly-zone-vignette) { opacity: .6; }
  /* band 1182 wide, 300 right of centre, its medallion 175 in: the medallion 116 left of the screen's centre; 200 + 20 up */
  .fly-buffs.new-hud { bottom: 220px; left: calc(50% - 116px); }
  .fly-buffs.hud-top { bottom: auto; top: 200px; }
  .fly-buffs.new-hud.hud-top { bottom: auto; top: 220px; }
  .fly-sovhub { position: fixed; inset: 0; z-index: 30; pointer-events: none; }
  .fly-sovhub > :global(*) { pointer-events: auto; }
  .fly-windows { position: fixed; inset: 0; pointer-events: none; z-index: 20; }
  .restore-fighters { position: absolute; left: 50%; top: 8px; z-index: 9; color: #dae9ed; font: inherit; border: 1px solid #60787f; padding: 5px 12px; background: #141a1ee8; }
  .fly-invitations, .fly-trades { --char-bar-h: 0px; }
  .fly-fade { position: fixed; inset: 0; background: #000; pointer-events: none; z-index: 15; opacity: 0; }
  /* Only windows take the pointer. The weapon-to-target trace crosses the firing slot itself. */
  .fly-windows :global(> :not(.info-window-layer, .calendar-window-layer, .fighter-layer, .module-hairlines)) { pointer-events: auto; }
  .fly-hangar { position: absolute; inset: 0; }
  .fly-hangar :global(.hangar-view) { position: absolute; inset: 0; }
  .fly-neocom { position: absolute; left: 0; top: 0; bottom: 0; width: 44px; }
  /* The fitting window's ring as the client's (fittingLayout.py, slotAdder.py, slot.py): the 640 base scaled by
     GetScaleFactor (min(1, max(0.75, desktop width / 1400))), each slot 44 x 54 turned by its angle with its module
     frame (moduleFrame.png, padded 8 x 4) under it, a fitted module's icon (48) turned back upright, an empty slot's
     icon turning with it; a missing flag at 0.05. */
  .fly-windows :global(.fit-ring.retail) { width: min(100%, calc(640px * max(0.75, min(1, 100vw / 1400px)))); max-width: none; min-width: 0; aspect-ratio: 1; }
  .fly-windows :global(.fit-ring.retail .fit-base) { position: absolute; inset: 0; pointer-events: none; background: var(--tint);
    -webkit-mask: var(--tex) center / 100% 100% no-repeat; mask: var(--tex) center / 100% 100% no-repeat; }
  /* ShipSceneParent: 550 of the 640 base, in the middle, through circleStencil.dds */
  .fly-windows :global(.fit-ring.retail .fit-ship-scene) { position: absolute; left: 7.03%; top: 7.03%; width: 85.94%; height: 85.94%;
    border-radius: 50%; overflow: hidden; -webkit-mask: radial-gradient(circle closest-side, #000 96%, transparent 100%);
    mask: radial-gradient(circle closest-side, #000 96%, transparent 100%); }
  .fly-windows :global(.fit-ring.retail .fit-hull.has-scene > .type-icon) { display: none; }
  .fly-windows :global(.fit-ring.retail .fit-hull.has-scene) { pointer-events: none; }
  .fly-windows :global(.fit-ring.retail .fit-hull.has-scene .fit-simulate) { pointer-events: auto; }
  .fly-windows :global(.fit-ring.retail .fit-gauges) { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  /* (GaugeCircular's UpdateThread: end moves 3 x the gap a second toward the value) */
  .fly-windows :global(.fit-ring.retail .fit-gauge) { fill: none; stroke-linecap: butt; transition: stroke-dasharray 0.33s ease-out; }
  .fly-windows :global(.fit-ring.retail .fit-gauge.over) { animation: fit-gauge-over 0.5s linear infinite; }
  @keyframes -global-fit-gauge-over { from { opacity: 0.25; } to { opacity: 1; } }
  .fly-windows :global(.fit-ring.retail .fit-socket), .fly-windows :global(.fit-ring.retail .fit-socket-absent) {
    position: absolute; width: var(--slot-w); height: var(--slot-h); transform: translate(-50%, -50%) rotate(var(--turn, 0deg));
    padding: 0; border: none; background: none; overflow: visible; display: flex; align-items: center; justify-content: center; }
  .fly-windows :global(.fit-ring.retail .fit-socket::before), .fly-windows :global(.fit-ring.retail .fit-socket-absent::before) {
    content: ""; position: absolute; inset: -7.4% -18.2%; pointer-events: none;
    background: url('/client-res/ui/texture/classes/fitting/moduleframe.png') center / 100% 100% no-repeat; }
  .fly-windows :global(.fit-ring.retail .fit-socket-absent) { opacity: 0.05; pointer-events: none; }
  .fly-windows :global(.fit-ring.retail .family-service) { height: var(--slot-w); }
  .fly-windows :global(.fit-ring.retail .family-service::before) {
    inset: 0; background-image: url('/client-res/ui/texture/classes/fitting/stationserviceslotframe.png'); }
  .fly-windows :global(.fit-ring.retail .structure-services-label) {
    position: absolute; top: 97.5%; left: 50%; transform: translateX(-50%);
    color: var(--color-text); white-space: nowrap; font-size: 12px; pointer-events: none; }
  /* baseSlot Hilite: the frame at 0.3, 0.5 under the mouse or picked; a simulated module's state hides it for the fill
     (slotActive / slotPassive / slotOverheated, padded as the frame, in fittingScreen's OFFLINE (0.5, 0.5, 0.5, 0.3),
     ONLINE 0.6 grey, ACTIVE (0.55, 0.87, 0.13), OVERHEATED (1, 0.17, 0.15)); an offline module's icon at 0.25
     (UpdateOnlineDisplay, SetStatusDisplayOffline). */
  .fly-windows :global(.fit-ring.retail .fit-socket::before) { opacity: 0.3; }
  .fly-windows :global(.fit-ring.retail .fit-socket:hover::before), .fly-windows :global(.fit-ring.retail .fit-socket.armed::before),
  .fly-windows :global(.fit-ring.retail .fit-socket.drop-target::before) { opacity: 0.5; }
  .fly-windows :global(.fit-ring.retail .fit-socket:is(.sim-offline, .sim-online, .sim-active, .sim-overheated)::before) { display: none; }
  .fly-windows :global(.fit-ring.retail .fit-slot-fill) { position: absolute; inset: -7.4% -18.2%; pointer-events: none; background: var(--fill);
    -webkit-mask: var(--tex) center / 100% 100% no-repeat; mask: var(--tex) center / 100% 100% no-repeat; }
  .fly-windows :global(.fit-ring.retail .sim-offline .fit-slot-fill) { --fill: rgba(128, 128, 128, 0.3); }
  .fly-windows :global(.fit-ring.retail .sim-online .fit-slot-fill) { --fill: rgb(153, 153, 153); }
  .fly-windows :global(.fit-ring.retail .sim-active .fit-slot-fill) { --fill: rgb(140, 222, 33); }
  .fly-windows :global(.fit-ring.retail .sim-overheated .fit-slot-fill) { --fill: rgb(255, 43, 38); }
  .fly-windows :global(.fit-ring.retail .fit-socket.offline .type-icon), .fly-windows :global(.fit-ring.retail .fit-socket.sim-offline .type-icon) { opacity: 0.25; }
  /* the charge indicator: 7 of the slot's 54 high, 2 above its top, its 44 wide the image's left 44 of 64 */
  .fly-windows :global(.fit-ring.retail .fit-charge) { position: absolute; left: 0; right: 0; top: -3.7%; height: 12.96%; overflow: hidden; pointer-events: none; }
  .fly-windows :global(.fit-ring.retail .fit-charge img) { position: absolute; left: 0; width: 145.45%; max-width: none; height: auto; }
  .fly-windows :global(.fit-ring.retail .fit-socket .type-icon), .fly-windows :global(.fit-ring.retail .fit-socket .type-icon-socket) {
    width: 109%; max-width: none; height: auto; aspect-ratio: 1; transform: rotate(calc(-1 * var(--turn, 0deg))); position: relative; }
  .fly-windows :global(.fit-ring.retail .fit-socket img.fit-empty-icon), .fly-windows :global(.fit-ring.retail .fit-socket-absent img) {
    width: 109%; max-width: none; height: auto; aspect-ratio: 1; position: relative; }
  /* The fitting window's stats column as the client's (statsPanel, expandablemenu.ExpandableMenu): PANEL_WIDTH_RIGHT
     280 at the right; each menu's header 20 high, a white 0.05 fill, the expander icon 16 at 4 in (ui_38_16_228,
     _229 once expanded), the label (EveLabelMedium 12) 22 in, the header content at the right, 4 between menus. */
  .fly-windows :global(.fit-window .fit-stats) { flex: 0 0 280px; width: 280px; gap: 4px; align-self: stretch; }
  .fly-windows :global(.fit-window .fit-sec) { border: none; background: none; }
  .fly-windows :global(.fit-window .fit-sec-head) { position: relative; min-height: 20px; padding: 0 6px 0 22px; align-items: center;
    background: rgba(255, 255, 255, 0.05); gap: 6px; }
  .fly-windows :global(.fit-window .fit-sec-head::before) { content: ""; position: absolute; left: 4px; top: calc(50% - 7px); width: 16px; height: 16px;
    opacity: 0.8; background: url('/client-res/ui/texture/icons/38_16_228.png') center / 16px 16px no-repeat; }
  .fly-windows :global(.fit-window .fit-sec[open] > .fit-sec-head::before) { content: ""; background-image: url('/client-res/ui/texture/icons/38_16_229.png'); }
  .fly-windows :global(.fit-window .fit-sec-name) { color: rgba(255, 255, 255, 0.75); font-weight: 400; text-transform: none; letter-spacing: 0; font-size: 12px; }
  .fly-windows :global(.fit-window .fit-sec-headline) { font-size: 12px; color: rgba(255, 255, 255, 0.9); }
  .fly-windows :global(.fit-window .fit-sec-body) { padding: 4px 6px 2px; }
  /* defensePanel.py: the top row 28 high (5 above, 3 in) - the best-repair cell 90 wide (a 20 icon, its label) and
     the resist icons (24, in columns of (280 - 90 - 10) / 4 from 90, centred less 6); a row a layer 32 high, 3 in - its
     20 icon, its label 62 wide, the gauges from 90: four, each a quarter less 3 a side (DamageGaugeContainerFitting),
     16 high 8 down, the type's colour over the colour at saturation 0.2 and alpha 0.2 (Gauge), the value centred
     (EveLabelSmall). */
  .fly-windows :global(.fit-window .fit-def) { padding: 0; }
  .fly-windows :global(.fit-def-top) { position: relative; height: 28px; margin-top: 5px; margin-left: 3px; }
  .fly-windows :global(.fit-def-best) { position: absolute; left: 0; top: 0; width: 90px; height: 28px; display: flex; align-items: center; overflow: hidden; }
  .fly-windows :global(.fit-def-best img) { width: 20px; height: 20px; flex: none; }
  .fly-windows :global(.fit-def-best span) { font-size: 10px; line-height: 1.05; color: rgba(255, 255, 255, 0.75);
    -webkit-mask: linear-gradient(90deg, #000 calc(100% - 15px), transparent); mask: linear-gradient(90deg, #000 calc(100% - 15px), transparent); }
  .fly-windows :global(.fit-def-res-icon) { position: absolute; top: 2px; width: 24px; height: 24px; }
  .fly-windows :global(.fit-def-row) { position: relative; height: 32px; margin-left: 3px; display: flex; align-items: center; }
  .fly-windows :global(.fit-def-row > img) { width: 20px; height: 20px; flex: none; }
  .fly-windows :global(.fit-def-hp) { width: 62px; max-height: 34px; overflow: hidden; line-height: 0.95; color: rgba(255, 255, 255, 0.75); }
  .fly-windows :global(.fit-def-gauges) { position: absolute; left: 87px; right: 0; top: 0; bottom: 0; display: flex; }
  .fly-windows :global(.fit-def-gauge) { position: relative; flex: 1 1 0; margin: 8px 3px 0; height: 16px; overflow: hidden; background: var(--gauge-bg); }
  .fly-windows :global(.fit-def-fill) { position: absolute; left: 0; top: 0; bottom: 0; background: var(--gauge); transition: width 0.6s; }
  .fly-windows :global(.fit-def-val) { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 10px; color: #fff; }
  .fly-windows :global(.fit-def-gauge.dmg-em) { --gauge: rgb(26, 94, 140); --gauge-bg: rgba(112, 129, 140, 0.2); }
  .fly-windows :global(.fit-def-gauge.dmg-thermal) { --gauge: rgb(140, 26, 26); --gauge-bg: rgba(140, 112, 112, 0.2); }
  .fly-windows :global(.fit-def-gauge.dmg-kinetic) { --gauge: rgb(115, 115, 115); --gauge-bg: rgba(115, 115, 115, 0.2); }
  .fly-windows :global(.fit-def-gauge.dmg-explosive) { --gauge: rgb(140, 94, 26); --gauge-bg: rgba(140, 129, 112, 0.2); }
  /* capacitorPanel.py: the power core 30 x 30 at 5, 5; the text (EveLabelMedium) 45 in, centred down; maxHeight 64 */
  .fly-windows :global(.fit-window .fit-cap) { position: relative; min-height: 40px; padding: 0; display: flex; align-items: center; }
  .fly-windows :global(.fit-cap-core) { position: absolute; left: 5px; top: 5px; width: 30px; height: 30px; }
  .fly-windows :global(.fit-cap-col) { position: absolute; left: 50%; top: 50%; height: 30px; }
  .fly-windows :global(.fit-cap-cell) { position: absolute; left: 50%; height: 4px; transform: translateX(-50%); background: var(--cell);
    mix-blend-mode: plus-lighter; -webkit-mask: url('/client-res/ui/texture/classes/shipui/capacitorcell.png') center / 100% 100% no-repeat;
    mask: url('/client-res/ui/texture/classes/shipui/capacitorcell.png') center / 100% 100% no-repeat; }
  .fly-windows :global(.fit-cap-text) { margin-left: 45px; font-size: 12px; line-height: 1.25; color: rgba(255, 255, 255, 0.75); padding: 4px 0; }
  /* attributePanel / basePanel.GetValueParentGrid: two columns of the panel's width / 2; GetValueCont - the icon 20 at
     3, the label (EveLabelMedium) after a 7 + 20 spacer, a cell 26 high at least, 1 down */
  .fly-windows :global(.fit-window .fit-attr-grid) { display: grid; grid-template-columns: 140px 140px; padding: 0; }
  .fly-windows :global(.fit-attr) { position: relative; min-height: 26px; margin-top: 1px; display: flex; align-items: center; }
  .fly-windows :global(.fit-attr img) { position: absolute; left: 3px; top: calc(50% - 10px); width: 20px; height: 20px; }
  .fly-windows :global(.fit-attr span) { margin-left: 27px; font-size: 12px; line-height: 1.2; color: rgba(255, 255, 255, 0.75); }
  /* dronePanel: the active count 7 + 20 in, Manage drones a compact ghost button (cell padding 4) */
  .fly-windows :global(.fit-attr-plain span) { margin-left: 27px; }
  .fly-windows :global(.fit-ghost-button) { margin: 4px; padding: 2px 8px; font-size: 12px; background: none; border: 1px solid rgba(255, 255, 255, 0.25);
    color: rgba(255, 255, 255, 0.85); border-radius: 0; cursor: pointer; }
  .fly-windows :global(.fit-ghost-button:hover:not(:disabled)) { background: rgba(255, 255, 255, 0.1); }
  /* the drone menu's own simulated-bay list stays below the client's grid; the rest of its table is the client's now */
  .fly-windows :global(.fit-sec-body.hidden-by-client > table) { display: none; }
  .fly-windows :global(.fit-price) { margin-top: auto; height: 40px; position: relative; flex: none; }
  .fly-windows :global(.fit-price span) { position: absolute; right: 30px; bottom: 1px; font-size: 16px; color: rgba(255, 255, 255, 0.9); }
  .fly-windows :global(.fit-price img) { position: absolute; right: 4px; bottom: 0; width: 24px; height: 24px; opacity: 0.8; }
  /* fittingWnd's middle as the client lays it (LoadWnd): no slot legend, hint line or resource bars - the gauges are on
     the ring, the CPU and power grid left over bottom right (ConstructPowerAndCpuLabels: LayoutGrid BOTTOMRIGHT 4 in,
     bold headers, 10 between); the name row over the ring's top left (nameAndWarningsCont at 8 down, its info icon
     and link-iconed name, no hull icon); the side panel's tab buttons over the left edge, not beside it */
  .fly-windows :global(.fit-window .fit-stage) { gap: 0; position: relative; flex-wrap: nowrap; }
  .fly-windows :global(.fit-window .fit-center) { position: relative; flex: 1 1 auto; min-width: 0; }
  .fly-windows :global(.fit-window .fit-toolbar) { position: absolute; left: 0; top: 40%; z-index: 2; }
  .fly-windows :global(.fit-window .fit-legend), .fly-windows :global(.fit-window .fit-hint), .fly-windows :global(.fit-window .fit-bars) { display: none; }
  .fly-windows :global(.fit-window .fit-topline) { position: absolute; left: 0; top: 8px; z-index: 2; }
  .fly-windows :global(.fit-window .fit-topline > .type-icon), .fly-windows :global(.fit-window .fit-ship-class) { display: none; }
  .fly-windows :global(.fit-window .fit-ring.retail) { margin: 0 auto; }
  .fly-windows :global(.fit-window .fit-ring-wrap) { position: relative; }
  .fly-windows :global(.fit-cpu-power) { position: absolute; right: 4px; bottom: 0; display: grid; justify-items: end; font-size: 12px;
    color: rgba(255, 255, 255, 0.75); z-index: 2; pointer-events: none; }
  .fly-windows :global(.fit-cpu-power b) { font-weight: 700; color: rgba(255, 255, 255, 0.9); }
  .fly-windows :global(.fit-cpu-power b.gap) { margin-top: 10px; }
  .fly-windows :global(.fit-cpu-power .over) { animation: fit-gauge-over 0.5s linear infinite; }
  /* fittingWnd.ConstructInventoryIcons: cargoDroneCont BOTTOMLEFT 4 in over the ring, 110 wide - the cargo hold
     (CargoCargoSlots, invCtrl.ShipCargo's WindowIcons/ships.png) over the drone (or fighter) bay (dronebay.png), each
     32 high: the icon 32 at 0.8 (1 under the mouse), the use and "/ capacity" right-aligned beside it (top 2 and 14),
     the m3 after; no calibration or fit-value read-out (the price label is the fit's value) */
  .fly-windows :global(.fit-window .fit-readouts) { position: relative; z-index: 2; width: 110px; margin: -70px 0 6px 4px; display: block; }
  .fly-windows :global(.fit-window .fit-readouts > .fit-ro-cal), .fly-windows :global(.fit-window .fit-readouts > .fit-readout-value) { display: none; }
  .fly-windows :global(.fit-window .fit-readouts > div) { position: relative; height: 32px; margin: 0; padding: 0 0 0 32px; border: none; background: none; }
  .fly-windows :global(.fit-window .fit-readouts > div::before) { content: ""; position: absolute; left: 0; top: 0; width: 32px; height: 32px; opacity: 0.8;
    background: url('/client-res/ui/texture/windowicons/ships.png') center / 32px 32px no-repeat; pointer-events: none; }
  .fly-windows :global(.fit-window .fit-readouts > div.fit-ro-bay::before) { background-image: url('/client-res/ui/texture/windowicons/dronebay.png'); }
  .fly-windows :global(.fit-window .fit-readouts > div:hover::before) { opacity: 1; }
  .fly-windows :global(.fit-window .fit-readouts dt) { display: none; }
  .fly-windows :global(.fit-window .fit-readouts dd) { margin: 0; }
  .fly-windows :global(.fit-window .fit-readouts dd button) { margin-left: -32px; padding: 2px 0 0 32px; height: 32px; min-width: 32px; border: none; background: none;
    white-space: pre; text-align: right; font-size: 12px; line-height: 12px; color: rgba(255, 255, 255, 0.75); cursor: pointer; }
  /* ContractsWindow's header tabs (TabNavigationWindowHeader): the start page, My Contracts, Contract Search */
  .fly-windows :global(.con-tabs) { display: flex; gap: 0; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .fly-windows :global(.con-tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 14px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; border-radius: 0; }
  .fly-windows :global(.con-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); background: none; }
  /* StartPagePanel: the caption, then ContractStartPageEntry rows (the 32 icon at 4, header and text 50 in, 8 apart) */
  .fly-windows :global(.con-start-cap) { margin: 8px 0 4px 14px; font-size: 20px; text-transform: none; letter-spacing: 0; color: #fff; }
  .fly-windows :global(.con-start-entry) { position: relative; padding: 8px 0 8px 50px; min-height: 32px; }
  .fly-windows :global(.con-start-entry img) { position: absolute; left: 4px; top: 8px; width: 32px; height: 32px; }
  .fly-windows :global(.con-start-head) { background: none; border: none; padding: 0; font-size: 15px; color: #8fd4ff; cursor: pointer; text-align: left; }
  .fly-windows :global(span.con-start-head) { color: inherit; cursor: default; }
  .fly-windows :global(.con-start-link) { background: none; border: none; padding: 0; font: inherit; color: #8fd4ff; cursor: pointer; }
  .fly-windows :global(.con-start-text) { margin: 2px 0 0; font-size: 12px; color: rgba(255, 255, 255, 0.7); }
  /* ContractSearchPanel: the 200 filter column (the toggle, the type field, Search at its foot) and the result scroll */
  .fly-windows :global(.con-search) { display: flex; gap: 8px; min-height: 380px; margin-top: 8px; }
  .fly-windows :global(.con-search-left) { flex: 0 0 200px; display: flex; flex-direction: column; gap: 8px; padding-right: 8px; background: rgba(255, 255, 255, 0.03); }
  .fly-windows :global(.con-toggle) { display: flex; margin: 8px 2px 0; }
  .fly-windows :global(.con-toggle button) { flex: 1; background: none; border: 1px solid rgba(255, 255, 255, 0.2); padding: 3px 0; font-size: 12px; color: rgba(255, 255, 255, 0.7); cursor: pointer; }
  .fly-windows :global(.con-toggle button.active) { background: rgba(255, 255, 255, 0.15); color: #fff; }
  .fly-windows :global(.con-search-left input) { margin: 0 2px; padding: 3px 6px; font-size: 12px; }
  .fly-windows :global(.con-price-filter) { margin: 0; padding: 0; border: 0; min-width: 0; }
  .fly-windows :global(.con-price-bounds) { display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; }
  .fly-windows :global(.con-price-bounds input[type="number"]) { width: calc(100% - 4px); }
  .fly-windows :global(.con-security-filter > div) { display: flex; flex-wrap: wrap; gap: 4px 8px; }
  .fly-windows :global(.con-security-filter label) { display: inline-flex; align-items: center; gap: 2px; }
  .fly-windows :global(.con-location-scope) { display: flex; flex-direction: column; gap: 3px; }
  .fly-windows :global(.con-place-search) { display: flex; flex-wrap: wrap; gap: 3px; }
  .fly-windows :global(.con-place-search input) { width: 100%; min-width: 0; }
  .fly-windows :global(.con-place-choices) { display: flex; flex-direction: column; gap: 2px; max-height: 160px; overflow: auto; }
  .fly-windows :global(.con-search-fill) { flex: 1; }
  .fly-windows :global(.con-search-btn) { margin: 0 2px 2px; padding: 5px; font-size: 12px; }
  .fly-windows :global(.con-search-right) { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .fly-windows :global(.con-found) { margin: 0 0 4px 4px; font-size: 11px; color: rgba(255, 255, 255, 0.6); }
  .fly-windows :global(.con-scroll) { flex: 1; overflow: auto; border: 1px solid rgba(255, 255, 255, 0.08); }
  .fly-windows :global(.con-scroll table) { width: 100%; border-collapse: collapse; font-size: 12px; }
  .fly-windows :global(.con-scroll th) { position: sticky; top: 0; background: #1b1d20; text-align: left; font-weight: 400; color: rgba(255, 255, 255, 0.6); padding: 3px 6px; white-space: nowrap; }
  .fly-windows :global(.con-scroll td) { padding: 2px 6px; color: rgba(255, 255, 255, 0.8); white-space: nowrap; }
  .fly-windows :global(.con-scroll .r) { text-align: right; }
  .fly-windows :global(.con-scroll .con-none) { text-align: center; color: rgba(255, 255, 255, 0.5); padding: 12px; }
  /* MyContractsPanel: the filter row (a grid of combos, Get Contracts at the right) over the list */
  .fly-windows :global(.con-my-filters) { display: flex; align-items: flex-end; gap: 8px; margin: 8px 0; }
  .fly-windows :global(.con-my-filters label) { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: rgba(255, 255, 255, 0.6); }
  .fly-windows :global(.con-my-filters select) { font-size: 12px; padding: 2px 4px; min-width: 120px; }
  .fly-windows :global(.con-my-filters button) { margin-left: auto; font-size: 12px; padding: 4px 10px; }
  .fly-windows :global(.con-my-list) { min-height: 300px; }
  .fly-windows :global(.con-my-list tbody tr.selected td) { background: rgba(255, 255, 255, 0.12); }
  .fly-windows :global(.con-search-list tbody tr.selected td) { background: rgba(255, 255, 255, 0.12); }
  /* the paging carets sit with Get Contracts at the right, the first of them pushing the three over */
  .fly-windows :global(.con-my-filters [data-contract-page]), .fly-windows :global(.con-my-filters [data-contract-get]) { margin-left: 4px; }
  .fly-windows :global(.con-my-filters [data-contract-page="back"]) { margin-left: auto; padding: 4px 8px; }
  .fly-windows :global(.con-my-filters [data-contract-page="forward"]) { padding: 4px 8px; }
  /* industryWnd's expandViewBtn (historyArrowCont, TOPRIGHT of the body, top 1, 3 in; 16 wide, its arrow 7): the arrow down
     while the view is collapsed, turned up (SetRotation(-pi)) while it shows; collapsed, the view and its strip are gone. */
  .fly-windows :global(.ind-layout.retail) { position: relative; }
  .fly-windows :global(.ind-expand-view) { position: absolute; right: 3px; top: 1px; width: 16px; height: 16px; min-width: 0; min-height: 0; box-sizing: border-box; line-height: 0; padding: 0; border: 0; background: none;
    display: flex; align-items: center; justify-content: center; cursor: pointer; opacity: 0.7; z-index: 3; }
  .fly-windows :global(.ind-expand-view:hover) { opacity: 1; }
  .fly-windows :global(.ind-expand-view.up img) { transform: rotate(180deg); }
  .fly-windows :global(.ind-layout.view-collapsed > :is(.ind-cv, .ind-js)) { display: none; }
  /* historyArrowCont's goBackBtn and goForwardBtn (TORIGHT: the view arrow, then forward padded 5 right, then back), 16 px;
     disabled at an end. With the view arrow hidden (browser collapsed) they sit 16 further right. */
  .fly-windows :global(.ind-history) { position: absolute; right: 19px; top: 1px; display: flex; z-index: 3; }
  .fly-windows :global(.ind-layout.browser-collapsed > .ind-history) { right: 3px; }
  .fly-windows :global(.ind-history button) { width: 16px; height: 16px; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; line-height: 0; cursor: pointer; opacity: 0.8; }
  .fly-windows :global(.ind-history button:hover:not(:disabled)) { opacity: 1; }
  .fly-windows :global(.ind-history button:disabled) { opacity: 0.3; cursor: default; }
  .fly-windows :global(.ind-history .ind-history-forward) { margin-right: 5px; }
  /* expandBottomBtn at the browser's top right (2 in, 3 up), the same arrow; collapsed, the tabs and browsers are gone. */
  .fly-windows :global(.ind-expand-bottom) { position: relative; float: right; margin: -3px 2px -13px 0; width: 16px; height: 16px; min-width: 0; min-height: 0; box-sizing: border-box;
    line-height: 0; padding: 0; border: 0; background: none; display: flex; align-items: center; justify-content: center; cursor: pointer; opacity: 0.7; z-index: 3; }
  .fly-windows :global(.ind-expand-bottom:hover) { opacity: 1; }
  .fly-windows :global(.ind-expand-bottom.up img) { transform: rotate(180deg); }
  .fly-windows :global(.ind-layout.browser-collapsed > :is(.ind-tabs, section, .ind-research)) { display: none; }
  /* industryWnd's browser tabs: one browser at a time under them; the job's view stays */
  .fly-windows :global(.ind-tabs) { display: flex; height: 26px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin: 6px 0; }
  .fly-windows :global(.ind-tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 0 12px; font-size: 12px;
    text-transform: uppercase; letter-spacing: 0.04em; color: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .fly-windows :global(.ind-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  /* Tab.Blink: the activity indicator marked new (5 s) and the label's glow waved 0 to 1 three times over 1 s each. */
  .fly-windows :global(.ind-tabs button.ind-tab-blink) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.5); animation: ind-tab-glow 1s ease-in-out 3; }
  @keyframes -global-ind-tab-glow { 0%, 100% { text-shadow: none; } 50% { text-shadow: 0 0 6px rgba(255, 255, 255, 0.9); } }
  .fly-windows :global(.ind-layout.retail[data-tab="blueprints"] > section:is(.ind-jobs, .ind-facilities)),
  .fly-windows :global(.ind-layout.retail[data-tab="facilities"] > section:is(.ind-jobs, .ind-blueprints)),
  .fly-windows :global(.ind-layout.retail[data-tab="jobs"] > section:is(.ind-blueprints, .ind-facilities)),
  .fly-windows :global(.ind-layout.retail[data-tab="research"] > section:is(.ind-jobs, .ind-blueprints, .ind-facilities)) { display: none; }
  /* BrowserFacilities: the top row (Owner, Activity, a filter) over the scroll; the activities' columns headed by their
     small icons (industryUIConst.ACTIVITY_ICONS_SMALL) */
  .fly-windows :global(.ind-fac-top) { display: flex; gap: 4px; margin-bottom: 4px; }
  .fly-windows :global(.ind-fac-top select) { width: 140px; font-size: 12px; padding: 2px 4px; }
  .fly-windows :global(.ind-fac-top input) { margin-left: auto; width: 160px; font-size: 12px; padding: 2px 6px; }
  /* The blueprint list's QuickFilterEdit (width 144) and its clear button. */
  .fly-windows :global(.ind-quick-filter) { margin-left: auto; position: relative; display: inline-flex; align-items: center; }
  .fly-windows :global(.ind-quick-filter input) { margin-left: 0; width: 144px; padding-right: 18px; }
  .fly-windows :global(.ind-quick-filter-clear) { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); min-height: 0; padding: 0 3px; border: 0; background: none; color: rgba(255,255,255,0.6); font-size: 12px; line-height: 1; cursor: pointer; }
  .fly-windows :global(.ind-quick-filter-clear:hover) { color: #fff; }
  /* BrowserBlueprints' cog (UtilMenu, 20 wide, the icon 16) and the counter under the list (TextDetail, padTop 8): the
     location's count at the left, the total at the right. */
  .fly-windows :global(.ind-bp-cog) { width: 20px; height: 20px; padding: 2px; border: 0; background: none; cursor: pointer; flex: none; }
  .fly-windows :global(.ind-bp-cog img) { display: block; }
  .fly-windows :global(.ind-bp-counter) { display: flex; gap: 8px; padding-top: 8px; font-size: 11px; color: rgba(255, 255, 255, 0.75); }
  .fly-windows :global(.ind-bp-counter .cur) { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  /* ViewModeButtons (16 high, TORIGHT): Details and List, the chosen one lit (ButtonIcon SetSelected). */
  .fly-windows :global(.ind-viewmode) { display: inline-flex; align-items: center; margin-left: 4px; }
  .fly-windows :global(.ind-viewmode button) { width: 16px; height: 16px; padding: 0; border: 0; background: none; opacity: 0.5; cursor: pointer; }
  .fly-windows :global(.ind-viewmode button.sel) { opacity: 1; }
  .fly-windows :global(.ind-viewmode img) { display: block; }
  /* VIEWMODE_ICONLIST: rows 36 high, the blueprint's 32 px icon, 20 px activity icons. */
  .fly-windows :global(.ind-bp-client:not(.ind-listmode) .ind-scroll tbody tr),
  .fly-windows :global(.ind-jobs-client:not(.ind-listmode) .ind-scroll tbody tr) { height: 36px; }
  .fly-windows :global(.ind-bp-client:not(.ind-listmode) .ind-bp-name .bp-icon),
  .fly-windows :global(.ind-bp-client:not(.ind-listmode) .ind-bp-name .bp-icon *),
  .fly-windows :global(.ind-jobs-client:not(.ind-listmode) .ind-bp-name .bp-icon),
  .fly-windows :global(.ind-jobs-client:not(.ind-listmode) .ind-bp-name .bp-icon *) { width: 32px; height: 32px; }
  .fly-windows :global(.ind-bp-client:not(.ind-listmode) .ind-acts img),
  .fly-windows :global(.ind-jobs-client:not(.ind-listmode) img.ind-act) { width: 20px; height: 20px; }
  /* VIEWMODE_LIST: rows 22 (blueprints) or 20 (jobs) high, no blueprint icon, activity icons 14 / 16 px. */
  .fly-windows :global(.ind-bp-client.ind-listmode .ind-scroll tbody tr) { height: 22px; }
  .fly-windows :global(.ind-jobs-client.ind-listmode .ind-scroll tbody tr) { height: 20px; }
  .fly-windows :global(.ind-fac-client:not(.ind-listmode) .ind-scroll tbody tr) { height: 28px; }
  .fly-windows :global(.ind-fac-client.ind-listmode .ind-scroll tbody tr) { height: 20px; }
  .fly-windows :global(.ind-listmode .ind-bp-name .bp-icon) { display: none; }
  /* BaseContainerMETE in a blueprint row (padding 3,2,3,6, showBG False): the icon at 2,3 (opacity 0.6), the value at the
     right, 4 down (COLOR_FRAME at nought, COLOR_READY above), the 6 px gauge at the bottom over white at 0.05 in
     COLOR_READY; half opacity at nought; in List (isCompact) the gauge alone. */
  .fly-windows :global(.ind-mete-cell) { width: 80px; min-width: 80px; }
  .fly-windows :global(.ind-mete) { position: relative; display: block; height: 28px; margin: 2px 3px 6px; }
  .fly-windows :global(.ind-mete.zero) { opacity: 0.5; }
  .fly-windows :global(.ind-mete .ic) { position: absolute; left: 2px; top: 3px; opacity: 0.6; }
  .fly-windows :global(.ind-mete .val) { position: absolute; right: 2px; top: 4px; font-weight: bold; color: rgb(102, 102, 102); line-height: 1; }
  .fly-windows :global(.ind-mete .val.on) { color: rgb(51, 114, 182); }
  .fly-windows :global(.ind-mete .bar) { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: rgba(255, 255, 255, 0.05); }
  .fly-windows :global(.ind-mete .bar span) { display: block; height: 100%; background: rgb(51, 114, 182); }
  .fly-windows :global(.ind-listmode .ind-mete) { height: 6px; margin: 0 3px; }
  .fly-windows :global(.ind-listmode .ind-mete .ic),
  .fly-windows :global(.ind-listmode .ind-mete .val) { display: none; }
  /* The tech level icon (AddColumnBlueprintLabel): a Sprite at the cell's top left, 16 px in the icon list and 12 in the
     list; a job row has it in both modes, a blueprint row only in the list. */
  .fly-windows :global(.ind-bp-name) { position: relative; }
  .fly-windows :global(.ind-row-tech) { position: absolute; left: 0; top: 0; width: 16px; height: 16px; z-index: 1; pointer-events: auto; }
  .fly-windows :global(.ind-listmode .ind-row-tech) { width: 12px; height: 12px; }
  .fly-windows :global(.ind-bp-client:not(.ind-listmode) .ind-row-tech.bp) { display: none; }
  /* The rows hold to the entries' GetDynamicHeight: cells centred, no baseline gap, the activity buttons no taller than their icon. */
  .fly-windows :global(.ind-bp-client .ind-scroll td),
  .fly-windows :global(.ind-jobs-client .ind-scroll td) { padding-top: 0; padding-bottom: 0; vertical-align: middle; line-height: 16px; }
  .fly-windows :global(.ind-bp-client .ind-bp-name),
  .fly-windows :global(.ind-jobs-client .ind-bp-name) { vertical-align: middle; }
  .fly-windows :global(.ind-bp-client .ind-acts button) { min-height: 0; min-width: 0; line-height: 0; vertical-align: middle; }
  .fly-windows :global(.ind-bp-client.ind-listmode .ind-acts img) { width: 14px; height: 14px; }
  .fly-windows :global(.ind-jobs-client.ind-listmode img.ind-act) { width: 16px; height: 16px; }
  .fly-windows :global(.ind-scroll) { max-height: 420px; overflow: auto; border: 1px solid rgba(255, 255, 255, 0.08); }
  .fly-windows :global(.ind-scroll table) { width: 100%; border-collapse: collapse; font-size: 12px; }
  .fly-windows :global(.ind-scroll th) { position: sticky; top: 0; background: #1b1d20; text-align: left; font-weight: 400; color: rgba(255, 255, 255, 0.6);
    padding: 3px 6px; white-space: nowrap; }
  .fly-windows :global(.ind-scroll td) { padding: 2px 6px; color: rgba(255, 255, 255, 0.8); white-space: nowrap; }
  .fly-windows :global(.ind-scroll .r) { text-align: right; }
  .fly-windows :global(.ind-scroll .ic) { text-align: center; width: 24px; }
  .fly-windows :global(.ind-scroll th.ic img) { width: 16px; height: 16px; vertical-align: middle; }
  /* BrowserBlueprints: the facility combo wider (200), the name with its icon, the ME / TE gauges, the activities'
     icon buttons (the blueprint's own lit, the rest at 0.05), a blueprint in a job at 0.15 */
  .fly-windows :global(.ind-fac-top select.wide) { width: 200px; }
  .fly-windows :global(.ind-bp-name) { display: inline-flex; align-items: center; gap: 4px; }
  .fly-windows :global(.ind-bp-name img) { width: 20px; height: 20px; }
  .fly-windows :global(.ind-gauge) { display: inline-block; width: 40px; height: 4px; background: rgba(255, 255, 255, 0.12); vertical-align: middle; }
  .fly-windows :global(.ind-gauge span) { display: block; height: 100%; background: rgba(255, 255, 255, 0.7); }
  .fly-windows :global(.ind-inf) { width: 11px; height: 6px; opacity: 0.8; margin-left: 6px; }
  .fly-windows :global(.ind-acts) { white-space: nowrap; }
  .fly-windows :global(.ind-acts button) { background: none; border: 0; padding: 2px; opacity: 0.05; cursor: default; }
  .fly-windows :global(.ind-acts button.on) { opacity: 1; cursor: pointer; }
  .fly-windows :global(.ind-acts button.on:disabled) { opacity: 0.4; }
  .fly-windows :global(.ind-acts img) { width: 14px; height: 14px; display: block; }
  /* ActivityButtonIcon.SetSelected: the icon in the activity's colour (colorSelected), no selected background */
  .fly-windows :global(.ind-act-sel) { display: block; width: 14px; height: 14px; background: var(--act);
    -webkit-mask: var(--icon) center / 100% 100% no-repeat; mask: var(--icon) center / 100% 100% no-repeat; }
  .fly-windows :global(.ind-scroll tbody tr.selected td) { background: rgba(255, 255, 255, 0.12); }
  .fly-windows :global(.ind-scroll tr.ind-busy td) { opacity: 0.15; }
  /* BrowserJobs: the status icon (16), the job's state over a 6-high gauge in the activity's colour
     (COLOR_MANUFACTURING, COLOR_REACTION, COLOR_SCIENCE), the Deliver button filling a ready job's cell, the bottom row */
  .fly-windows :global(.ind-status), .fly-windows :global(.ind-act) { width: 16px; height: 16px; vertical-align: middle; }
  .fly-windows :global(.ind-job-state) { min-width: 90px; }
  .fly-windows :global(.ind-job-gauge) { display: block; height: 6px; margin-top: 1px; background: rgba(255, 255, 255, 0.05); }
  .fly-windows :global(.ind-job-gauge span) { display: block; height: 100%; position: relative; overflow: hidden; }
  /* JobEntry.OnStatusChanged past STATUS_READY: the columns at 0.3 and AnimFlash - a 500 px gradient in the activity's
     colour (alpha 0, 0.4 at 0.9, 0) with the CenterBar arrows tiled at 0.15, swept from -500 px to the row's width + 500
     in width / 600 s, fading in and out (ANIM_WAVE). */
  .fly-windows :global(.ind-jobs-client tr.ind-job-changed) { position: relative; }
  .fly-windows :global(.ind-jobs-client tr.ind-job-changed > td:not(.ind-job-sweep-cell)) { opacity: 0.3; }
  .fly-windows :global(.ind-job-sweep-cell) { position: absolute; inset: 0; padding: 0 !important; overflow: hidden; pointer-events: none; }
  .fly-windows :global(.ind-job-sweep) { position: absolute; top: 0; bottom: 0; width: 500px; left: -500px; opacity: 0;
    background: url("/client-res/ui/texture/classes/industry/centerbar/arrows.png") left center / 375px 100% repeat-x,
      linear-gradient(90deg, transparent 0%, var(--sweep-color) 90%, transparent 100%);
    background-blend-mode: normal; animation: ind-job-sweep var(--sweep-dur, 1.5s) linear 1 forwards; }
  @keyframes -global-ind-job-sweep {
    0% { transform: translateX(0); opacity: 0; }
    50% { opacity: 0.4; }
    100% { transform: translateX(calc(var(--sweep-w, 900px) + 1000px)); opacity: 0; }
  }
  /* _UpdateJobCountersThread: every INTERVAL_FLASH (5 s) a running job's gauge flashes (Gauge.AnimFlash(1.0, 3.0,
     timeOffset = the row's place * 0.1): a white gradient, alpha 0 to 0.5 at 0.9 and back to 0, swept across the fill in
     2.6 s while it fades out over 3 s. */
  .fly-windows :global(.ind-job-gauge span::after) { content: ""; position: absolute; top: 0; bottom: 0; left: -100%; width: 100%;
    background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.5) 90%, rgba(255, 255, 255, 0) 100%);
    opacity: 0; animation: ind-gauge-flash 5s linear infinite; animation-delay: var(--flash-delay, 0s); }
  @keyframes -global-ind-gauge-flash {
    0% { left: -100%; opacity: 1; }
    52% { left: 100%; opacity: 0.13; }
    60% { left: 100%; opacity: 0; }
    100% { left: 100%; opacity: 0; }
  }
  .fly-windows :global(.ind-job-gauge.mfg span) { background: #ff9900; }
  .fly-windows :global(.ind-job-gauge.rx span) { background: #12e6c9; }
  .fly-windows :global(.ind-job-gauge.sci span) { background: #3372b6; }
  .fly-windows :global(.ind-deliver) { width: 100%; font-size: 12px; padding: 2px 6px; }
  .fly-windows :global(.ind-not-ready) { color: #ff4600; }
  /* BrowserJobs' bottomButtons, a carbonui ButtonGroup: centred (AxisAlignment.CENTER), every button as wide as the widest
     (ButtonSizeMode.EQUAL), 8 px apart (Density.NORMAL) and 32 px high (HEIGHT_NORMAL). */
  .fly-windows :global(.ind-jobs-bottom) { display: flex; justify-content: center; margin-top: 4px; }
  .fly-windows :global(.ind-jobs-bottom-group) { display: inline-grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
  .fly-windows :global(.ind-jobs-bottom button) { font-size: 12px; padding: 0 10px; height: 32px; min-height: 32px; }
  /* The jobs scroll: headers sort on a click (the sorted one lit, with its direction), rows select */
  .fly-windows :global(.ind-jobs-client .ind-scroll th) { cursor: pointer; user-select: none; }
  .fly-windows :global(.ind-jobs-client .ind-scroll th.sorted) { color: rgba(255, 255, 255, 0.9); }
  .fly-windows :global(.ind-sort-arrow) { margin-left: 4px; font-size: 9px; }
  .fly-windows :global(.ind-jobs-client .ind-scroll tbody tr) { cursor: default; }
  .fly-windows :global(.ind-jobs-client .ind-scroll tbody tr.selected td) { background: rgba(255, 255, 255, 0.12); }
  .fly-windows :global(.ind-jobs-client .ind-scroll:focus) { outline: none; }
  /* BaseView / BlueprintCenter: the job's view, 418 high, over the browsers */
  .fly-windows :global(.ind-cv) { position: relative; height: 418px; overflow: hidden; }
  .fly-windows :global(.ind-cv-top) { position: absolute; left: 24px; top: 2px; font-size: 13px; color: rgba(255, 255, 255, 0.9); }
  /* BaseView's settings UtilMenu: 18 x 18 at 4, 0. */
  .fly-windows :global(.ind-cv-cog) { position: absolute; left: 4px; top: 0; width: 18px; height: 18px; min-height: 0; padding: 0; border: 0; background: none; opacity: 0.6; cursor: pointer; z-index: 2; }
  .fly-windows :global(.ind-cv-cog:hover) { opacity: 1; }
  .fly-windows :global(.ind-cv-main) { position: absolute; left: 0; right: 0; top: 18px; height: 400px; }
  .fly-windows :global(.ind-cv-circle) { position: absolute; left: 50%; bottom: 0; width: 400px; height: 400px; margin-left: -200px;
    background: url(/client-res/ui/texture/classes/industry/center/bgcircle.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-circle .border) { position: absolute; inset: 0; background: var(--job); opacity: 0.3;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/center/bgcircleborder.png) center / 100% 100%;
    mask: url(/client-res/ui/texture/classes/industry/center/bgcircleborder.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv:not(.job) .ind-cv-circle) { opacity: 0.55; }
  /* MaterialGroups: the left half's background stretched between a 10 left edge and its 400 right part, 402 high;
     the groups 400 wide at the left; a Material 45 x 60 */
  .fly-windows :global(.ind-cv-inputs) { position: absolute; left: 4px; top: 0; width: calc(50% - 4px); height: 402px;
    border-style: solid; border-width: 0 400px 0 10px; border-image: var(--bg) 0 400 0 10 fill stretch; box-sizing: border-box; }
  .fly-windows :global(.ind-cv-noitems) { position: absolute; left: -10px; right: -200px; top: 50%; transform: translateY(-50%); text-align: center;
    font-size: 16px; color: rgba(255, 255, 255, 0.9); opacity: 0.9; padding: 0 20px; }
  .fly-windows :global(.ind-cv-group) { position: absolute; left: -10px; width: 400px; }
  .fly-windows :global(.ind-cv-group-icon) { position: absolute; left: 7px; top: 50%; width: 22px; height: 22px; margin-top: -11px; }
  .fly-windows :global(.ind-cv-mat) { position: absolute; width: 45px; height: 60px; box-sizing: border-box;
    background: rgba(20, 22, 25, 0.5); }
  .fly-windows :global(.ind-cv-mat .glow) { position: absolute; inset: 0; background: #3372b6; opacity: 0.5;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/input/bgglow.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/input/bgglow.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-mat.short .glow) { background: #ff4600; }
  /* MaterialBase.OnMouseEnter / Exit: bgGlow to OPACITY_HOVER 1.5 (over-bright) in 0.15 s, back to 0.5 in 0.3 s. */
  .fly-windows :global(.ind-cv-mat .glow) { transition: opacity 0.3s, filter 0.3s; }
  .fly-windows :global(.ind-cv-mat:hover .glow) { opacity: 1; filter: brightness(1.5); transition: opacity 0.15s, filter 0.15s; }
  .fly-windows :global(.ind-cv-mat::before) { content: ""; position: absolute; inset: 0; background: #666666;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/input/bgframe.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/input/bgframe.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-mat.short::before) { background: #ff4600; }
  .fly-windows :global(.ind-cv-mat.short::after) { content: ""; position: absolute; inset: 0; background: #ff4600;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/input/bgnotready.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/input/bgnotready.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-mat .pic) { position: absolute; left: 6.5px; top: 6px; width: 32px; height: 32px; }
  .fly-windows :global(.ind-cv-mat .pic .type-icon), .fly-windows :global(.ind-cv-mat .pic img) { width: 32px; height: 32px; display: block; }
  .fly-windows :global(.ind-cv-mat .gauge) { position: absolute; left: 0; width: 46px; bottom: 13px; height: 3px; }
  .fly-windows :global(.ind-cv-mat .gauge span) { display: block; height: 100%; background: #3372b6; }
  .fly-windows :global(.ind-cv-mat.short .gauge span) { background: #ff4600; }
  .fly-windows :global(.ind-cv-mat small) { position: absolute; left: 0; right: 0; bottom: 1px; text-align: center; font-size: 10px; color: rgba(255, 255, 255, 0.85); }
  /* OutputCont: the right half's background (bg1Groups turned), the framed boxes 304 x 44, the outcome 327 x 202, the
     duration and cost labels; all faded in with a job */
  .fly-windows :global(.ind-cv-outputs) { position: absolute; left: 50%; right: 6px; top: 0; height: 400px; opacity: 0; transition: opacity 0.6s; }
  .fly-windows :global(.ind-cv-outputs.on) { opacity: 1; }
  .fly-windows :global(.ind-cv-outputs .bgflip) { position: absolute; inset: 0 0 auto 0; height: 402px; transform: rotate(180deg);
    border-style: solid; border-width: 0 400px 0 10px; border-image: url(/client-res/ui/texture/classes/industry/input/bg1groups.png) 0 400 0 10 fill stretch; box-sizing: border-box; }
  .fly-windows :global(.ind-cv-box) { position: absolute; right: 13px; width: 304px; height: 44px; box-sizing: border-box; background: rgba(20, 22, 25, 0.5);
    border: 1px solid rgba(255, 255, 255, 0.12); padding: 3px 8px; }
  .fly-windows :global(.ind-cv-box small) { display: block; font-size: 10px; text-transform: uppercase; opacity: 0.5; }
  /* BaseFramedContainer.openInventoryBtn: TOPRIGHT at 1, 1 of the box (its frame drawn inside it; the page's 1 px border
     is outside the padding box), 21 x 21, its 16 px Search_icon. */
  .fly-windows :global(.ind-cv-box .ind-box-open) { position: absolute; top: 0; right: 0; width: 21px; height: 21px; min-height: 0; padding: 0; border: 0; background: none;
    display: flex; align-items: center; justify-content: center; opacity: 0.6; cursor: pointer; z-index: 2; }
  .fly-windows :global(.ind-cv-box .ind-box-open:hover) { opacity: 1; }
  .fly-windows :global(.ind-cv-box .name) { display: block; margin-top: 3px; font-size: 11px; max-width: 237px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .fly-windows :global(.ind-cv-box .combo) { display: block; margin-top: 3px; height: 20px; line-height: 20px; font-size: 11px; padding: 0 6px;
    background: rgba(0, 0, 0, 0.3); border: 1px solid rgba(255, 255, 255, 0.1); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .fly-windows :global(.ind-cv-box.fac) { top: 7px; }
  .fly-windows :global(.ind-cv-box.inloc) { top: 50px; }
  .fly-windows :global(.ind-cv-box.outloc) { bottom: 47px; }
  .fly-windows :global(.ind-cv-box .facpic) { position: absolute; right: 1px; top: 0; width: 43px; height: 42px; }
  .fly-windows :global(.ind-cv-box .facpic .type-icon), .fly-windows :global(.ind-cv-box .facpic img) { width: 43px; height: 42px; display: block; }
  .fly-windows :global(.ind-cv-outcome) { position: absolute; right: 0; top: 99px; width: 327px; height: 202px; background: rgba(20, 22, 25, 0.5); overflow: hidden; }
  .fly-windows :global(.ind-cv-outcome > span) { position: absolute; }
  .fly-windows :global(.ind-cv-outcome .pattern) { inset: 0; background: url(/client-res/ui/texture/classes/industry/output/outputcontbg.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-outcome .pattern::after) { content: ""; position: absolute; inset: 0; background: var(--job);
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/industry/output/bgpattern.png) 12 fill / 12px; mask-border: url(/client-res/ui/texture/classes/industry/output/bgpattern.png) 12 fill / 12px; opacity: 0.6; }
  .fly-windows :global(.ind-cv-outcome .vignette) { inset: 0; background: #141619;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/bgvignette.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/output/bgvignette.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-outcome.noproduct :is(.itembg, .itemcolor)) { animation: ind-outcome-wave 2s ease-in-out infinite; }
  @keyframes -global-ind-outcome-wave { 0%, 100% { opacity: 0.3; } 50% { opacity: 1; } }
  .fly-windows :global(.ind-cv-outcome.noproduct::after) { content: ""; position: absolute; inset: 1px; pointer-events: none; background: rgb(255, 70, 0);
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) center / 100% 100%;
    animation: ind-error-frame 3s ease-in-out infinite; }
  .fly-windows :global(.ind-cv-outcome .itembg) { left: 63px; top: 5px; width: 201px; height: 192px; background: url(/client-res/ui/texture/classes/industry/output/itembg.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-outcome .itemcolor) { left: 63px; top: 5px; width: 201px; height: 192px; background: var(--job); opacity: 0.6;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/itembgcolor.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/output/itembgcolor.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-outcome .cap) { position: absolute; left: 14px; top: 10px; width: 300px; z-index: 1; }
  .fly-windows :global(.ind-cv-outcome .cap b) { display: block; font-size: 13px; font-weight: 400; color: var(--job); text-transform: uppercase; }
  .fly-windows :global(.ind-cv-outcome .cap span) { display: block; font-size: 14px; color: rgba(255, 255, 255, 0.9); }
  /* OutcomeContainer's probabilityLabel: EveHeaderSmall under the outcome's name, its tooltip the ProbabilityTooltipPanel. */
  .fly-windows :global(.ind-cv-outcome .cap .prob) { display: block; font-size: 11px; font-style: normal; color: rgba(255, 255, 255, 0.75); cursor: default; pointer-events: auto; }
  .fly-windows :global(.ind-cv-outcome .pic) { left: 131.5px; top: 69px; width: 64px; height: 64px; }
  /* OutcomeItemContainer's previewCont (PreviewContainer, TOALL) for a manufactured ship over the item area; the quantity at 86. */
  .fly-windows :global(.ind-cv-outcome .preview3d) { position: absolute; left: 63px; top: 5px; width: 201px; height: 192px; overflow: hidden; }
  .fly-windows :global(.ind-cv-outcome .preview3d > *) { width: 100%; height: 100%; }
  .fly-windows :global(.ind-cv-outcome .qty.preview) { top: calc(50% + 86px - 9px); }
  /* OutcomeItemContainer's OmegaCloneOverlayIcon over the item area: its Frame (Omega_Overlay_1_64) at 0.7, 1.0 on hover;
     for an alpha the omega icon on black at 0.75 fades in on hover. The frame drawn as a border image (16 px corners). */
  .fly-windows :global(.ind-cv-outcome .omega) { position: absolute; left: 63px; top: 5px; width: 201px; height: 192px; box-sizing: border-box; pointer-events: none; z-index: 2;
    border: 16px solid transparent; border-image: url(/client-res/ui/texture/classes/clonegrade/omega_overlay_1_64.png) 16 fill / 16px; opacity: 0.7; transition: opacity 0.3s; }
  .fly-windows :global(.ind-cv-outcome:hover .omega) { opacity: 1; transition-duration: 0.15s; }
  .fly-windows :global(.ind-cv-outcome .omega .omega-icon) { position: absolute; inset: -16px; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.75); opacity: 0; transition: opacity 0.3s; }
  .fly-windows :global(.ind-cv-outcome:hover .omega.restricted .omega-icon) { opacity: 1; transition-duration: 0.15s; }
  .fly-windows :global(.ind-cv-outcome .pic .type-icon), .fly-windows :global(.ind-cv-outcome .pic img) { width: 64px; height: 64px; display: block; }
  .fly-windows :global(.ind-cv-outcome .pic img.research) { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
  .fly-windows :global(.ind-cv-outcome .pic img.bpc) { position: absolute; left: 0; top: 0; pointer-events: none; }
  .fly-windows :global(.ind-cv-outcome .pic .type-icon) { position: relative; }
  .fly-windows :global(.ind-cv-outcome .pic img.bpc.over) { z-index: 1; }
  .fly-windows :global(.ind-cv-outcome .pic img.techlvl) { position: absolute; left: 0; top: 0; width: 16px; height: 16px; z-index: 1; }
  .fly-windows :global(.ind-cv-outcome .probgrad) { position: absolute; top: 50%; height: 64px; margin-top: -32px; pointer-events: none; background: var(--tint); }
  .fly-windows :global(.ind-cv-outcome .probgrad.left) { left: 0; -webkit-mask-image: linear-gradient(to right, rgba(0, 0, 0, 0.5), transparent); mask-image: linear-gradient(to right, rgba(0, 0, 0, 0.5), transparent); }
  .fly-windows :global(.ind-cv-outcome .probgrad.right) { right: 0; -webkit-mask-image: linear-gradient(to right, transparent, rgba(0, 0, 0, 0.5)); mask-image: linear-gradient(to right, transparent, rgba(0, 0, 0, 0.5)); }
  .fly-windows :global(.ind-cv-outcome .qty) { position: absolute; left: 0; right: 0; top: calc(50% + 42px - 9px); text-align: center; font-size: 15px; }
  .fly-windows :global(.ind-cv-outcome .copyinfo) { position: absolute; left: 13.5px; bottom: 8px; width: 300px; height: 32px; display: flex; justify-content: space-between;
    align-items: center; font-size: 12px; }
  .fly-windows :global(.ind-cv-outcome .copyinfo small) { display: block; font-size: 10px; opacity: 0.5; text-transform: uppercase; text-align: center; }
  .fly-windows :global(.ind-cv-labels) { position: absolute; right: 13px; bottom: 7px; width: 304px; height: 32px; display: flex; gap: 2px; }
  .fly-windows :global(.ind-cv-labels div:first-child) { flex: 0 0 45%; }
  .fly-windows :global(.ind-cv-labels div:last-child) { flex: 1; padding-left: 4px; }
  .fly-windows :global(.ind-cv-labels small) { display: block; font-size: 10px; text-transform: uppercase; opacity: 0.5; }
  .fly-windows :global(.ind-cv-labels span) { display: block; font-size: 15px; }
  /* JobsStrip: 50 high under the view - the summary at the left, the activity toggles in the middle, Start at the right */
  .fly-windows :global(.ind-js) { position: relative; height: 50px; margin: -1px 7px 2px 5px; border: 1px solid rgba(255, 255, 255, 0.12);
    background: linear-gradient(to top, rgba(77, 77, 77, 0.3), rgba(77, 77, 77, 0.05)); }
  .fly-windows :global(.ind-js-summary) { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); display: grid; grid-template-columns: auto auto;
    column-gap: 10px; align-items: baseline; }
  .fly-windows :global(.ind-js-summary small) { font-size: 10px; color: rgba(255, 255, 255, 0.45); }
  .fly-windows :global(.ind-js-summary span) { font-size: 12px; }
  /* JobsSummary's ErrorFrames: the cell's whole (the count's padBottom 3), hatchPattern in (1, 0.275, 0) waving 0.3 to 0.35. */
  .fly-windows :global(.ind-js-summary > span) { position: relative; }
  .fly-windows :global(.ind-js-error) { position: absolute; inset: 0 -5px 3px -5px; pointer-events: none; background: #ff4600;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat; mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat;
    animation: ind-cv-error-wave 3s ease-in-out infinite; }
  .fly-windows :global(.ind-js-error.range) { bottom: 0; }
  /* industryTooltips' panels: margin 8, 320 wide, a line's bottom 2, the next type's top 8, a skill row's bottom 1. */
  :global(.ind-summary-tip) { position: fixed; z-index: 60; box-sizing: border-box; width: 336px; padding: 8px; border: 1px solid rgba(255, 255, 255, 0.15);
    background: rgba(10, 12, 16, 0.96); color: #fff; font-size: 12px; pointer-events: none; }
  :global(.ind-summary-tip p) { margin: 0 0 2px; }
  :global(.ind-summary-tip p.gap) { margin-top: 8px; }
  :global(.ind-summary-tip ul) { margin: 0; padding: 0; list-style: none; display: grid; gap: 1px; }
  /* TimeContainerTooltipPanel: margin 8 / 8 / 8 / 7, the caption small, upper case, at 0.5; a value 12 from its name; 6 under the rows. */
  :global(.ind-time-tip) { width: auto; min-width: 236px; max-width: 336px; padding: 8px 8px 7px; }
  :global(.ind-tip-caption) { font-size: 10px; text-transform: uppercase; opacity: 0.5; margin: 0 0 2px; }
  :global(.ind-time-tip dl) { display: grid; grid-template-columns: 1fr auto; column-gap: 12px; row-gap: 2px; margin: 0 0 6px; }
  :global(.ind-time-tip dt), :global(.ind-time-tip dd) { margin: 0; }
  :global(.ind-time-tip dd) { text-align: right; }
  /* CostContainerTooltipPanel: rows of name, share and amount (labels 4 in, the share 10 either side); the bands white at 0.1 and, for the total, SMOKE_BLUE with the total large and bold. */
  :global(.ind-mat-tip) { width: auto; min-width: 220px; display: flex; flex-direction: column; }
  :global(.ind-mat-tip .item), :global(.ind-mat-tip .price) { display: grid; grid-template-columns: 1fr auto; column-gap: 8px; align-items: center; }
  :global(.ind-mat-tip .item) { padding-bottom: 3px; }
  :global(.ind-mat-tip .name) { display: inline-flex; align-items: center; gap: 4px; }
  :global(.ind-mat-tip .gap) { display: block; height: 4px; }
  :global(.ind-mat-tip .grey) { color: rgb(128, 128, 128); }
  :global(.ind-mat-tip .price) { padding-bottom: 8px; }
  :global(.ind-mat-tip .gap8) { display: block; height: 8px; }
  :global(.ind-mat-tip .gap10) { display: block; height: 10px; }
  :global(.ind-group-tip .group) { display: flex; align-items: center; gap: 8px; padding: 0 0 5px 4px; color: rgba(255, 255, 255, 0.5); text-transform: uppercase; font-size: 11px; }
  :global(.ind-group-tip .group img) { width: 12px; height: 12px; filter: grayscale(1) brightness(0.6); }
  :global(.ind-group-tip .none) { padding: 0 0 10px 24px; }
  :global(.ind-group-tip dl) { display: grid; grid-template-columns: 1fr auto; column-gap: 12px; margin: 0; }
  :global(.ind-group-tip dd) { margin: 0; text-align: right; }
  .fly-windows :global(.ind-cv-connector) { position: absolute; left: calc(50% - 116px); top: 183px; width: 36px; height: 36px; z-index: 2; }
  .fly-windows :global(.ind-cv-connector svg) { position: absolute; inset: 0; }
  .fly-windows :global(.ind-cv-lines) { position: absolute; left: 4px; top: 0; z-index: 1; pointer-events: none; overflow: visible; }
  .fly-windows :global(.ind-cv-connector.small) { width: 30px; height: 30px; }
  .fly-windows :global(.ind-cv-connector.small img) { left: 5px; top: 5px; }
  .fly-windows :global(.ind-cv-connector img) { position: absolute; left: 8px; top: 8px; width: 20px; height: 20px; pointer-events: none; }
  :global(.ind-mat-tip .desc) { padding-bottom: 8px; }
  :global(.ind-mat-tip .choice) { padding: 2px 0; }
  :global(.ind-mat-tip button.choice) { display: flex; align-items: center; gap: 6px; width: 250px; min-height: 29px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  :global(.ind-mat-tip button.choice:hover) { background: rgba(255, 255, 255, 0.06); }
  :global(.ind-mat-tip .choice.sel) { background: rgba(255, 255, 255, 0.1); }
  :global(.ind-cost-tip) { width: auto; min-width: 300px; max-width: 420px; display: flex; flex-direction: column; }
  :global(.ind-cost-tip .row) { display: grid; grid-template-columns: 1fr auto auto; padding: 0 4px 1px; }
  :global(.ind-cost-tip .row .mid) { padding: 0 10px; }
  :global(.ind-cost-tip .row.indent) { padding-left: 20px; }
  :global(.ind-cost-tip .row.strong) { color: #fff; font-weight: 600; }
  :global(.ind-cost-tip .gap) { display: block; }
  :global(.ind-cost-tip .band) { display: block; padding: 5px 4px; background: rgba(255, 255, 255, 0.1); }
  :global(.ind-cost-tip .total) { display: flex; justify-content: space-between; align-items: center; margin: 4px 0; padding: 6px 4px; background: rgba(66, 94, 120, 0.85); }
  :global(.ind-cost-tip .total b) { font-size: 18px; }
  .fly-windows :global(.ind-js-acts) { position: absolute; left: 50%; top: 50%; width: 248px; height: 38px; margin: -19px 0 0 -124px; display: flex; }
  .fly-windows :global(.ind-js-acts button) { flex: 1; display: flex; align-items: center; justify-content: center; background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.1); margin-left: -1px; padding: 0; cursor: pointer; }
  .fly-windows :global(.ind-js-acts button:disabled) { cursor: default; }
  .fly-windows :global(.ind-js-acts button:disabled img) { opacity: 0.2; }
  .fly-windows :global(.ind-js-acts button.sel) { background: var(--sel); }
  /* activitySelectionButtons.UpdateState: an installed job's group disabled at opacity 0.5, its buttons drawn as they were. */
  .fly-windows :global(.ind-js-acts.locked) { opacity: 0.5; }
  .fly-windows :global(.ind-js-acts.locked button.on:disabled img) { opacity: 1; }
  /* ActivityToggleButtonGroupButton's ErrorFrame (an activity the job's facility does not do): hatchPattern in the activity's colour at brightness 0.75, padded 2, under the icon. */
  .fly-windows :global(.ind-js-acts button.unsupported) { position: relative; }
  .fly-windows :global(.ind-js-acts button.unsupported)::before { content: ""; position: absolute; inset: 2px; pointer-events: none; background: var(--act-error);
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat; mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat;
    animation: ind-cv-error-wave 3s ease-in-out infinite; }
  .fly-windows :global(.ind-js-acts button img) { position: relative; }
  .fly-windows :global(.ind-js-acts img) { width: 26px; height: 26px; }
  .fly-windows :global(.ind-js-submit) { position: absolute; right: 7px; top: 50%; width: 120px; height: 30px; margin-top: -15px; font-size: 13px;
    color: #fff; background: color-mix(in srgb, var(--job) 50%, transparent); border: 1px solid var(--job); cursor: pointer; }
  .fly-windows :global(.ind-js-submit:disabled) { opacity: 0.45; cursor: default; }
  /* A job with errors: COLOR_RED at full, the button disabled; the hover area over it (a disabled button takes no pointer). */
  .fly-windows :global(.ind-js-submit.errors) { background: #4d0000; opacity: 1; }
  .fly-windows :global(.ind-js-submit-hover) { position: absolute; right: 7px; top: 50%; width: 120px; height: 30px; margin-top: -15px; z-index: 1; }
  :global(.ind-submit-tip) { width: 260px; display: flex; flex-direction: column; gap: 4px; padding-bottom: 12px; }
  :global(.ind-submit-tip .ind-error-row) { position: relative; margin: 0; padding: 4px 8px; }
  :global(.ind-submit-tip .ind-error-row)::before { content: ""; position: absolute; inset: 0; background: #ff4600; opacity: 0.3;
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat; mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat; }
  /* The job's choices: the optional material's place, the panels (OptionalItemTooltipPanel, OutcomeTooltipPanel), the
     Runs per Copy edit, the Facility box in preview mode, the chosen facility's row */
  .fly-windows :global(.ind-cv-mat.optional) { border: 0; padding: 0; cursor: pointer; }
  .fly-windows :global(.ind-cv-mat.optional .glow) { background: #3372b6; opacity: 0.4; }
  .fly-windows :global(.ind-cv-mat.optional.empty .glow) { background: #333333; }
  .fly-windows :global(.ind-cv-mat.optional.empty::after) { content: "+"; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    font-size: 20px; color: rgba(255, 255, 255, 0.5); }
  .fly-windows :global(.ind-cv-panel) { position: absolute; top: 40px; z-index: 5; width: 250px; max-height: 240px; overflow: auto; padding: 8px;
    background: rgba(18, 20, 23, 0.97); border: 1px solid rgba(255, 255, 255, 0.15); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5); }
  .fly-windows :global(.ind-cv-panel.opt) { left: 60px; }
  .fly-windows :global(.ind-cv-panel.out) { right: 40px; }
  .fly-windows :global(.ind-cv-panel p) { margin: 0 0 4px; font-size: 12px; }
  .fly-windows :global(.ind-cv-panel button) { display: flex; align-items: center; gap: 6px; width: 100%; height: 29px; padding: 0 4px; font-size: 12px;
    text-align: left; background: none; border: 0; color: rgba(255, 255, 255, 0.85); cursor: pointer; }
  .fly-windows :global(.ind-cv-panel button:hover) { background: rgba(255, 255, 255, 0.06); }
  .fly-windows :global(.ind-cv-panel button.sel) { background: rgba(51, 114, 182, 0.35); }
  .fly-windows :global(.ind-cv-panel button img) { width: 24px; height: 24px; }
  .fly-windows :global(.ind-cv-outcome .pick) { position: absolute; left: 131.5px; top: 69px; width: 64px; height: 64px; background: none; border: 0; cursor: pointer; z-index: 2; }
  .fly-windows :global(.ind-cv-runs.percopy) { top: 134px; }
  .fly-windows :global(.ind-cv-box.preview) { border-color: #ff4600; cursor: pointer; }
  /* ErrorFrame (views/errorFrame.py): the box's Output/hatchPattern.png sprite inside a 1 px padding, coloured (1.0, 0.275,
     0.0), its opacity waved between 0.3 and 0.35 over 3 s for as long as it shows. */
  .fly-windows :global(.ind-cv-box.preview::after) { content: ""; position: absolute; inset: 1px; pointer-events: none; background: rgb(255, 70, 0);
    -webkit-mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) center / 100% 100%; mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) center / 100% 100%;
    animation: ind-error-frame 3s ease-in-out infinite; }
  @keyframes -global-ind-error-frame { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.35; } }
  .fly-windows :global(.ind-cv-box .x) { position: absolute; right: 46px; top: 2px; font-size: 11px; color: #ff3030; }
  .fly-windows :global(.ind-scroll tr.ind-sel td) { background: rgba(51, 114, 182, 0.3); }
  .fly-windows :global(.ind-fac-client .ind-scroll tbody tr) { cursor: pointer; }
  /* FleetWindow: the header's tabs; one panel at a time; PanelFormFleet - its caption and text, Form Fleet and the
     setup combo at the bottom */
  .fly-windows :global(.fl-tabs) { display: flex; gap: 1px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 8px; }
  .fly-windows :global(.fl-tabs button) { flex: none; white-space: nowrap; letter-spacing: .02em; background: none; border: none; border-bottom: 2px solid transparent; padding: 5px 6px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .fly-windows :global(.fl-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.fl-retail .panel-head .panel-title) { display: none; }
  .fly-windows :global(.fl-retail[data-fleet-tab="broadcasts"] > .fl-contents > section:not(.fl-keep)),
  .fly-windows :global(.fl-retail[data-fleet-tab="fleet"] > .fl-contents > .fl-broadcasts),
  .fly-windows :global(.fl-retail:is([data-fleet-tab="respawn"], [data-fleet-tab="formations"], [data-fleet-tab="advert"], [data-fleet-tab="find"]) > .fl-contents > :is(section, .fl-broadcasts)) { display: none; }
  /* PanelFleetFinder: the filter row (three combos, Find Fleets at the right), the check, the scroll, the info under it */
  .fly-windows :global(.fl-finder) { display: flex; flex-direction: column; gap: 4px; }
  .fly-windows :global(.fl-finder-filters) { display: flex; gap: 2px; height: 22px; margin-top: 4px; }
  .fly-windows :global(.fl-finder-filters select) { flex: 0 1 33%; min-width: 0; max-width: 160px; font-size: 12px; padding: 1px 4px; }
  .fly-windows :global(.fl-finder-filters button) { margin-left: auto; flex: none; white-space: nowrap; font-size: 12px; padding: 2px 10px; }
  .fly-windows :global(.fl-finder-check) { font-size: 12px; color: rgba(255, 255, 255, 0.75); padding: 4px 2px; }
  .fly-windows :global(.fl-finder-scroll) { min-height: 160px; max-height: 220px; overflow: auto; border: 1px solid rgba(255, 255, 255, 0.08); }
  .fly-windows :global(.fl-finder-scroll table) { width: 100%; border-collapse: collapse; font-size: 12px; }
  .fly-windows :global(.fl-finder-scroll th) { position: sticky; top: 0; background: #1b1d20; text-align: left; font-weight: 400; color: rgba(255, 255, 255, 0.6); padding: 3px 6px; white-space: nowrap; }
  .fly-windows :global(.fl-finder-scroll td) { padding: 2px 6px; color: rgba(255, 255, 255, 0.85); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 160px; }
  .fly-windows :global(.fl-finder-scroll tbody tr) { cursor: pointer; }
  .fly-windows :global(.fl-finder-scroll tr.sel td) { background: rgba(255, 255, 255, 0.1); }
  .fly-windows :global(.fl-finder-scroll .priv) { color: rgba(136, 136, 136, 0.5); }
  .fly-windows :global(.fl-finder-scroll .full) { color: #dd0000; }
  .fly-windows :global(.fl-finder-scroll .fl-none) { text-align: center; color: rgba(255, 255, 255, 0.5); padding: 16px; white-space: normal; }
  .fly-windows :global(.fl-finder-info) { padding-top: 4px; }
  .fly-windows :global(.fl-finder-info .top) { display: flex; align-items: center; justify-content: space-between; height: 20px; }
  .fly-windows :global(.fl-finder-info p) { margin: 4px 0 0; font-size: 12px; border: 1px solid rgba(255, 255, 255, 0.1); padding: 4px; }
  /* CorporationWindow: the header's tabs, the SideNavigation 240 wide (its headers and entries) beside the panel */
  .fly-windows :global(.corp-tabs) { display: flex; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 8px; }
  .fly-windows :global(.corp-tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .fly-windows :global(.corp-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.corp-retail .corp-window) { grid-template-columns: var(--corporation-sidebar-width, 240px) minmax(0, 1fr); }
  .fly-windows :global(.corp-side) { display: flex; flex-direction: column; border-right: 1px solid rgba(255, 255, 255, 0.08); padding-right: 4px; }
  .fly-windows :global(.corp-side-header) { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: rgba(255, 255, 255, 0.45); padding: 10px 8px 4px; }
  .fly-windows :global(.corp-side-entry) { text-align: left; background: none; border: 0; border-left: 2px solid transparent; padding: 6px 10px; font-size: 13px;
    color: rgba(255, 255, 255, 0.75); cursor: pointer; }
  .fly-windows :global(.corp-side-entry:hover) { background: rgba(255, 255, 255, 0.05); }
  .fly-windows :global(.corp-side-entry.active) { background: rgba(255, 255, 255, 0.08); border-left-color: rgba(255, 255, 255, 0.85); color: #fff; }
  /* CorpUIHome: the banner 136 high (the logo 72, the name; a player corporation's CEO at the right), the Details group's
     rows, the button group at the bottom */
  .fly-windows :global(.corp-home) { display: flex; flex-direction: column; min-height: 560px; }
  .fly-windows :global(.corp-home-banner) { position: relative; height: 136px; display: flex; align-items: center; gap: 0; padding-left: 32px;
    background: linear-gradient(90deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.02)); border-radius: 6px; }
  .fly-windows :global(.corp-home-banner.npc) { padding-left: 0; background: none; }
  .fly-windows :global(.corp-home-banner .player-logo) { width: 72px; height: 72px; flex: none; }
  .fly-windows :global(.corp-home-banner .name) { margin-left: 48px; font-size: 20px; color: #fff; }
  .fly-windows :global(.corp-home-banner .ceo) { position: absolute; right: 37px; top: 0; bottom: 0; display: flex; align-items: center; gap: 16px; }
  .fly-windows :global(.corp-home-banner .ceo-text) { display: flex; flex-direction: column; text-align: right; }
  .fly-windows :global(.corp-home-banner .ceo-text small) { font-size: 12px; color: rgba(255, 255, 255, 0.5); }
  .fly-windows :global(.corp-home-banner .ceo-text b) { font-size: 16px; font-weight: 400; color: #fff; }
  .fly-windows :global(.corp-home-banner .ceo-pic img) { border-radius: 50%; }
  .fly-windows :global(.corp-home-details) { flex: 1; margin-top: 16px; }
  .fly-windows :global(.corp-home-details .group) { font-size: 12px; padding: 4px 6px; background: rgba(255, 255, 255, 0.06); color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.corp-home-details .row) { display: flex; justify-content: space-between; padding: 5px 6px 5px 16px; font-size: 13px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.04); }
  .fly-windows :global(.corp-home-details .row span:first-child) { color: rgba(255, 255, 255, 0.55); }
  .fly-windows :global(.corp-home-buttons) { display: flex; justify-content: center; gap: 6px; padding: 8px 0; }
  /* ProbeScannerPalette: the results over the 64-high bottom container - the probe state row (icon 28, count, recover /
     reconnect at the right), the formation buttons 32, the size slider, Analyze 100 wide */
  .fly-windows :global(.ps-window) { display: flex; flex-direction: column; height: 100%; min-height: 300px; }
  .ps-content, .ps-window-host { height: 100%; min-height: 0; }
  .fly-windows > .ps-content { display: none; }
  .fly-windows :global(.ps-map-host) { flex: 1; min-height: 0; min-width: 0; }
  .fly-windows :global(.ps-map-host .ps-window) { min-height: 0; }
  .fly-windows :global(.ps-map-host .ps-bottom) { flex-shrink: 0; }
  .fly-windows :global(.ps-map-host .ps-map) { display: none; }
  .fly-windows :global(.ps-map-host .ps-count) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fly-windows :global(.ps-map-host .ps-slider) { padding-left: 2px; }
  .fly-windows :global(.ps-map-host .ps-retail .ignored-box) { margin-bottom: 0; }
  .fly-windows :global(.ps-map-host .ps-retail .filter-panel) { padding: 4px; }
  .fly-windows :global(.ps-results) { flex: 1; min-height: 0; overflow: auto; }
  .fly-windows :global(.ps-filter) { height: 22px; line-height: 22px; padding-left: 2px; font-size: 14px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
  .fly-windows :global(.ps-none) { text-align: center; color: rgba(255, 255, 255, 0.5); font-size: 12px; margin-top: 24px; }
  /* ScanResultNew uses a fixed icon, the change in certainty along the bottom and
     a right-aligned signal column that can hold a 22 px warp button. */
  /* measured in the client through gridcheck: the rows EveLabelMedium 14, the column headers EveLabelSmall 12 */
  .fly-windows :global(.ps-retail table) { width: 100%; border-collapse: collapse; font-size: 14px; table-layout: fixed; }
  .fly-windows :global(.ps-retail :is(th, td)) { box-sizing: border-box; }
  .fly-windows :global(.ps-retail td:nth-child(6)) { text-align: right; }
  .fly-windows :global(.ps-retail th) { position: relative; font-family: var(--font-small); white-space: nowrap;
    font-size: 12px; text-align: left; font-weight: 400; color: rgba(255, 255, 255, 0.6); padding: 0; }
  .fly-windows :global(.ps-retail th button) { margin: 0; border: 0; min-width: 0; min-height: 0; background: none;
    padding: 0; color: inherit; font: inherit; text-align: inherit; }
  .fly-windows :global(.ps-retail th .ps-sort) { display: block; box-sizing: border-box; width: 100%; height: 16px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 5px 0 4px; cursor: pointer; }
  .fly-windows :global(.ps-retail th[aria-sort] .ps-sort) { padding-right: 19px; color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.ps-retail th[aria-sort] .ps-sort::after) { content: ""; position: absolute; top: 0; right: 3px; width: 16px; height: 16px;
    background: url(/client-res/ui/texture/eveicon/system_icons/caret_up_16px.png) center / 16px no-repeat; pointer-events: none; }
  .fly-windows :global(.ps-retail th[aria-sort="descending"] .ps-sort::after) { background-image: url(/client-res/ui/texture/eveicon/system_icons/caret_down_16px.png); }
  .fly-windows :global(.ps-retail th.ps-ic .ps-sort) { padding: 0; }
  .fly-windows :global(.ps-retail th.ps-ic .ps-sort::after) { right: 0; }
  .fly-windows :global(.ps-retail th .ps-scaler) { position: absolute; top: 0; right: 0; width: 4px; height: calc(100% - 1px); cursor: ew-resize; touch-action: none; }
  .fly-windows :global(.ps-retail th button:is(:hover, :focus-visible)) { color: white; background-color: rgba(255, 255, 255, 0.14); outline-offset: -1px; }
  .fly-windows :global(.ps-retail td) { overflow: hidden; text-overflow: ellipsis; }
  .fly-windows :global(.ps-retail .ps-overflow :is(th, td):nth-child(6)) { position: sticky; right: 0; background-color: #10151b; z-index: 1; }
  /* ScanResultNew rows 20 high in the client (gridcheck: 348 x 20 under a 16 px header) */
  .fly-windows :global(.ps-row) { height: 20px; background-image: linear-gradient(90deg,
    color-mix(in srgb, var(--bar-hue) 35%, black) var(--base),
    color-mix(in srgb, var(--bar-hue) var(--tail-light), black) var(--base) var(--signal), transparent var(--signal));
    background-size: 100% 2px; background-repeat: no-repeat; background-position: left bottom; }
  .fly-windows :global(.ps-row td) { padding: 0 4px; white-space: nowrap; height: 20px; line-height: 20px; }
  .fly-windows :global(.ps-row td:nth-child(3)) { padding: 0 1px; }
  .fly-windows :global(.ps-retail th:nth-child(3) .ps-sort) { padding-left: 1px; }
  .fly-windows :global(.ps-row) { cursor: default; }
  .fly-windows :global(.ps-row.ps-selected) { background-color: rgba(255, 255, 255, 0.14); }
  .fly-windows :global(.ps-row.ps-arrived) { background-color: color-mix(in srgb, var(--theme-alert, #ff9d38) 28%, transparent); }
  .fly-windows :global(.ps-ic) { width: 16px; padding: 0 !important; }
  .fly-windows :global(.ps-result-icon) { display: block; width: 16px; height: 16px; background: var(--cert, #fff);
    -webkit-mask: var(--icon) center / 16px 16px no-repeat; mask: var(--icon) center / 16px 16px no-repeat; }
  .fly-windows :global(.ps-warp) { position: relative; display: block; margin-left: auto; background: none; border: 0; padding: 0; width: 22px; height: 20px; min-height: 0; cursor: pointer; }
  .fly-windows :global(.ps-warp img) { position: relative; width: 20px; height: 20px; display: block; }
  /* ButtonIcon.Blink(3) sends a duration in seconds, with a single wave. */
  .fly-windows :global(.ps-warp::before) { content: ""; position: absolute; inset: 0; pointer-events: none;
    opacity: 0; background: var(--theme-focus-bright, #8fd0e6);
    mask: url(/client-res/ui/texture/classes/buttonicon/mouseenter.png) center / 100% 100% no-repeat; }
  @media (prefers-reduced-motion: no-preference) {
    .fly-windows :global(.ps-warp::before) { animation: ps-warp-wave 3s ease-in-out; }
  }
  @keyframes ps-warp-wave { 0%, 100% { opacity: 0; } 50% { opacity: 0.9; } }
  .fly-windows :global(.ps-retail) { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .fly-windows :global(.ps-retail > :is(table, p, .error, .filter-panel)) { flex: 0 0 100%; }
  .fly-windows :global(.ps-retail > .ps-caption) { font-size: 14px; margin-right: auto; padding-left: 2px; }
  .fly-windows :global(.ps-bottom) { height: 64px; margin-top: 4px; padding: 4px; background: rgba(255, 255, 255, 0.04); border-top: 1px solid rgba(255, 255, 255, 0.08); }
  .fly-windows :global(.ps-state) { display: flex; align-items: center; height: 24px; margin-bottom: 4px; gap: 4px; padding-left: 4px; }
  .fly-windows :global(.ps-probe) { width: 28px; height: 28px; display: inline-flex; }
  .fly-windows :global(.ps-probe img) { width: 28px; height: 28px; }
  .fly-windows :global(.ps-probe.dim) { opacity: 0.3; }
  .fly-windows :global(.ps-count) { font-size: 14px; }
  /* the filtered and ignored boxes' text EveLabelSmall 12 */
  .fly-windows :global(.ps-retail .ignored-box button) { font-size: 12px; font-family: var(--font-small); }
  .fly-windows :global(.ps-count.warn) { color: #f39b2c; }
  .fly-windows :global(.ps-gap) { flex: 1; }
  .fly-windows :global(.ps-icon) { background: none; border: 0; padding: 0; width: 16px; height: 16px; cursor: pointer; }
  .fly-windows :global(.ps-icon:disabled), .fly-windows :global(.ps-form:disabled) { opacity: 0.35; cursor: default; }
  .fly-windows :global(.ps-icon img) { width: 16px; height: 16px; display: block; }
  .fly-windows :global(.ps-footer) { display: flex; align-items: center; gap: 2px; height: 32px; }
  .fly-windows :global(.ps-form) { background: none; border: 0; padding: 0; width: 32px; height: 36px; cursor: pointer; }
  .fly-windows :global(.ps-form img) { width: 32px; height: 32px; display: block; }
  .fly-windows :global(.ps-slider) { flex: 1; min-width: 0; display: grid; justify-items: center; padding-left: 8px; font-size: 11px; }
  .fly-windows :global(.ps-slider input) { width: 100%; max-width: 120px; min-width: 0; height: 14px; margin: 0; }
  .fly-windows :global(.ps-error) { color: #ffb35d; padding: 4px 8px; overflow-wrap: anywhere; }
  .fly-windows :global(.ps-analyze:disabled) { opacity: 0.5; cursor: default; }
  /* PrimaryButton (carbonui Button.get_intrinsic_width: fixedwidth is kept but unused): its label plus 16 a side at Density.NORMAL, no narrower than 32, 32 high, TextBody 14 not bold */
  .fly-windows :global(.ps-analyze) { width: auto; min-width: 32px; height: 32px; min-height: 0; margin-left: 8px; font-size: 14px; font-weight: normal; text-transform: none; letter-spacing: 0; padding: 0 16px; white-space: nowrap; }
  /* A client window says its caption once, in its header: the panels' own title (the companion's) is not drawn here */
  .fly-windows :global(.win .panel-head > .panel-title) { display: none; }
  /* WalletWindow: the header's tabs; the WalletTabGroup 76 high - ISK and PLEX a third each, LP and EverMarks stacked;
     a tab's icon 56 in a 64 column on black at 0.25, its name and info mark over a divider, the amount at 17 */
  .fly-windows :global(.wl-head-tabs) { display: flex; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 8px; }
  .fly-windows :global(.wl-head-tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .fly-windows :global(.wl-head-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.wl-tabs) { display: flex; height: 76px; gap: 0; margin-bottom: 16px; }
  .fly-windows :global(.wl-tabs[hidden]), .fly-windows :global(.wl-mine[hidden]) { display: none; }
  .fly-windows :global(.wl-tab) { flex: 0 0 33.333%; display: flex; background: rgba(128, 128, 128, 0.08); border: 1px solid rgba(255, 255, 255, 0.06); box-sizing: border-box; }
  .fly-windows :global(.wl-tab.sel) { background: rgba(128, 128, 128, 0.2); border-color: rgba(255, 255, 255, 0.2); }
  .fly-windows :global(.wl-tab .ic) { flex: 0 0 64px; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.25); margin: 4px; }
  .fly-windows :global(.wl-tab .ic img) { width: 56px; height: 56px; }
  .fly-windows :global(.wl-tab .data) { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .fly-windows :global(.wl-tab .top) { display: flex; align-items: center; justify-content: space-between; height: 32px; padding: 0 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .fly-windows :global(.wl-tab .top b) { font-size: 14px; }
  .fly-windows :global(.wl-tab .info) { width: 14px; height: 14px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.4); font-size: 10px;
    line-height: 13px; text-align: center; color: rgba(255, 255, 255, 0.6); }
  .fly-windows :global(.wl-tab .amount) { padding: 6px 6px 0; font-size: 17px; color: #fff; }
  .fly-windows :global(.wl-tab .amount.plex) { color: #fab400; }
  .fly-windows :global(.wl-stack) { flex: 0 0 33.333%; display: flex; flex-direction: column; }
  .fly-windows :global(.wl-tab.small) { flex: 1; align-items: center; }
  .fly-windows :global(.wl-tab.small .ic) { flex: 0 0 28px; height: 28px; margin: 4px; }
  .fly-windows :global(.wl-tab.small .ic img) { width: 24px; height: 24px; }
  .fly-windows :global(.wl-tab.small .data) { flex-direction: row; align-items: center; justify-content: space-between; padding-right: 6px; font-size: 12px; }
  .fly-windows :global(.wl-tab.small .amount) { padding: 0; font-size: 13px; }
  .fly-windows :global(.wl-mine .panel-head) { display: none; }
  .fly-windows :global(.wl-mine > table.guests) { display: none; }
  /* CharacterSheetWindow: the overview 340 wide at the left (the picture behind, the caption, the name over a divider,
     the title-over-value rows, the corporation at the bottom), the panels at the right */
  .fly-windows :global(.cs-retail) { display: flex; gap: 12px; align-items: stretch; min-height: 100%; }
  .fly-windows :global(.cs-retail > :is(.panel-head, h3.name, dl.facts)) { display: none; }
  .fly-windows :global(.cs-retail > .error) { position: absolute; }
  .fly-windows :global(.cs-left) { flex: 0 0 340px; position: relative; display: flex; flex-direction: column; min-height: 560px; padding: 12px;
    box-sizing: border-box; background: linear-gradient(180deg, rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.75) 70%), var(--portrait, none) center top / cover no-repeat, #0d0f11; }
  .fly-windows :global(.cs-left .cap) { font-size: 13px; color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.cs-collapsed .cs-left) { flex: 1; min-width: 0; }
  .fly-windows :global(.cs-left .info) { margin-top: auto; display: flex; flex-direction: column; gap: 6px; }
  .fly-windows :global(.cs-left .nm) { font-size: 20px; font-weight: 400; color: #fff; }
  .fly-windows :global(.cs-left .div) { height: 1px; background: rgba(255, 255, 255, 0.2); margin: 4px 0; }
  .fly-windows :global(.cs-left .row) { display: flex; flex-direction: column; font-size: 13px; }
  .fly-windows :global(.cs-left .row small) { font-size: 11px; color: rgba(255, 255, 255, 0.5); }
  .fly-windows :global(.cs-left .bottom) { margin-top: 16px; font-size: 12px; color: rgba(255, 255, 255, 0.7); }
  .fly-windows :global(.cs-retail > .cs-main) { flex: 1; min-width: 0; overflow: auto; }
  .fly-windows :global(.cs-retail:has(> .combat-active:not([hidden]))) { height: 100%; min-height: 0; }
  .fly-windows :global(.cs-retail:has(> .combat-active:not([hidden])) > .cs-left) { min-height: 0; }
  .fly-windows :global(.cs-retail > .combat-active:not([hidden])) { display: flex; flex-direction: column; overflow: hidden; }
  /* AgencyWndNew: the header's tabs - Agency (home) and the content groups in agencyTabSortOrder */
  .fly-windows :global(.ag-tabs) { display: flex; flex-wrap: wrap; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 8px; }
  .fly-windows :global(.ag-tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 10px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .fly-windows :global(.ag-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.ag-hidden) { display: none; }
  /* MailWindow: the header's tabs (Compose at the right), the folder tree 200 wide beside the list */
  .fly-windows :global(.mail-head-tabs) { display: flex; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 8px; }
  .fly-windows :global(.mail-head-tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .fly-windows :global(.mail-head-tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.mail-head-tabs .mail-compose) { margin-left: auto; border: 1px solid rgba(255, 255, 255, 0.2); padding: 4px 12px; color: #fff; }
  .fly-windows :global(.mail-split.on) { display: flex; gap: 4px; }
  .fly-windows :global(.mail-split.on > .mail-folders) { flex: 0 0 200px; display: flex; flex-direction: column; align-items: stretch;
    border-right: 1px solid rgba(255, 255, 255, 0.08); padding-right: 4px; }
  .fly-windows :global(.mail-split.on > .mail-folders button) { text-align: left; }
  .fly-windows :global(.mail-split.on > .mail-right) { flex: 1; min-width: 0; }
  /* addressBookWindow: its tabs (Contacts, Agents, Search) in the header, at the top */
  .fly-windows :global(.ct-retail) { display: flex; flex-direction: column; }
  .fly-windows :global(.ct-retail > nav.tabs) { order: -1; display: flex; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin-bottom: 8px; }
  .fly-windows :global(.ct-retail > nav.tabs button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px; font-size: 13px;
    color: rgba(255, 255, 255, 0.6); cursor: pointer; border-radius: 0; }
  .fly-windows :global(.ct-retail > nav.tabs button.active) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); background: none; }
  /* locations/window.py: the header's tabs at the top, Add Location / Create Folder / Create Subfolder at the bottom
     right; assetsWindow.py: Personal Assets, Search, Asset Safety as the header's tabs */
  .fly-windows :global(.loc-retail) { display: flex; flex-direction: column; min-height: 100%; }
  .fly-windows :global(.loc-retail > .loc-bottom) { order: 99; margin-top: auto; justify-content: flex-end; display: flex; gap: 8px; padding-top: 8px; }
  .fly-windows :global(.loc-retail.loc-search > :not(.loc-tabs, .loc-search-panel)) { display: none; }
  /* LocationSearchPanel: the search line (32 high, 16 below) with its settings button on the right, then the results */
  .fly-windows :global(.loc-search-line) { position: relative; display: flex; gap: 8px; height: 32px; margin-bottom: 16px; }
  .fly-windows :global(.loc-search-line input) { flex: 1; }
  .fly-windows :global(.loc-search-settings) { all: unset; width: 24px; display: grid; place-items: center; cursor: pointer; opacity: 0.8; }
  .fly-windows :global(.loc-search-settings img) { width: 16px; height: 16px; }
  .fly-windows :global(.loc-search-menu) { position: absolute; right: 0; top: 32px; z-index: 5; display: flex; flex-direction: column; min-width: 180px;
    padding: 4px 0; background: rgba(20, 22, 24, 0.97); border: 1px solid rgba(255, 255, 255, 0.15); }
  .fly-windows :global(.loc-search-menu .caption) { padding: 4px 10px 2px; font-size: 11px; color: rgba(255, 255, 255, 0.5); text-transform: uppercase; }
  .fly-windows :global(.loc-search-menu button) { all: unset; padding: 3px 10px 3px 24px; font-size: 12px; cursor: default; position: relative; }
  .fly-windows :global(.loc-search-menu button[aria-checked="true"])::before { content: "●"; position: absolute; left: 9px; font-size: 9px; top: 5px; }
  .fly-windows :global(.loc-search-menu button:hover) { background: rgba(255, 255, 255, 0.1); }
  .fly-windows :global(:is(.loc-tabs, .as-retail > .asset-tabs)) { display: flex; gap: 0; border-bottom: 1px solid rgba(255, 255, 255, 0.1); margin: 0 0 8px; }
  .fly-windows :global(:is(.loc-tabs, .as-retail > .asset-tabs) button) { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px;
    font-size: 13px; color: rgba(255, 255, 255, 0.6); cursor: pointer; border-radius: 0; }
  .fly-windows :global(.loc-tabs button.active), .fly-windows :global(.as-retail > .asset-tabs button[aria-selected="true"]) { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.85); }
  .fly-windows :global(.as-retail) { display: flex; flex-direction: column; }
  .fly-windows :global(.as-retail > .asset-tabs) { order: -1; }
  /* assetsWindow.py's filter row (Combo height, Sort By on the right, 115 wide) and its scroll of LocationGroups */
  .fly-windows :global(.as-retail > .panel-head), .fly-windows :global(.as-retail > p.note) { display: none; }
  .fly-windows :global(.as-filter) { display: flex; gap: 4px; margin-bottom: 6px; }
  .fly-windows :global(.as-filter-gap) { flex: 1; }
  .fly-windows :global(.as-collapse) { align-self: flex-end; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; }
  .fly-windows :global(.as-group.as-sub) { padding-left: 20px; width: calc(100% - 24px); }
  .fly-windows :global(.as-pin) { margin-left: auto; width: 16px; height: 16px; opacity: 0.8; }
  .fly-windows :global(.as-hidden-icon) { width: 16px; height: 16px; opacity: 0.8; }
  .fly-windows :global(.as-count) { opacity: 0.6; }
  .fly-windows :global(.as-filter label) { display: flex; flex-direction: column; font-size: 10px; color: rgba(255, 255, 255, 0.6); width: 115px; }
  .fly-windows :global(.as-scroll) { flex: 1; min-height: 0; overflow: auto; }
  .fly-windows :global(.as-group) { all: unset; cursor: pointer; display: flex; align-items: center; gap: 4px; min-height: 26px; padding: 0 4px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06); width: calc(100% - 8px); font-size: 12px; }
  .fly-windows :global(.as-group:hover) { background: rgba(255, 255, 255, 0.06); }
  .fly-windows :global(.as-arrow) { width: 10px; opacity: 0.7; }
  .fly-windows :global(.as-item) { display: grid; grid-template-columns: 1fr 90px 100px; gap: 6px; align-items: center; min-height: 22px;
    padding: 0 4px 0 18px; border-bottom: 1px solid rgba(255, 255, 255, 0.03); font-size: 12px; margin: 0; }
  .fly-windows :global(.as-item.as-head) { font-size: 10px; color: rgba(255, 255, 255, 0.6); min-height: 18px; }
  .fly-windows :global(.as-col) { all: unset; cursor: pointer; white-space: nowrap; overflow: hidden; }
  .fly-windows :global(.as-item > span) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fly-windows :global(.as-item .num) { text-align: right; }
  .fly-windows :global(.as-note) { opacity: 0.7; }
  .fly-windows :global(.as-menu) { display: flex; flex-direction: column; margin-left: 24px; width: max-content; background: rgba(12, 14, 16, 0.97);
    border: 1px solid rgba(255, 255, 255, 0.15); }
  .fly-windows :global(.as-menu button) { all: unset; cursor: pointer; padding: 3px 10px; font-size: 12px; }
  .fly-windows :global(.as-menu button:hover) { background: rgba(255, 255, 255, 0.1); }
  .fly-windows :global(.as-retail.as-safety > :not(.asset-tabs, .as-safety-note)) { display: none; }
  /* planetWindow.py ColoniesPanel: its entries (120 high, the icon column as wide, the caption bar on the highlight
     colour, 8 in) and the bottom ButtonGroup */
  .fly-windows :global(.pl-retail > .panel-head) { display: none; }
  .fly-windows :global(.pl-retail) { height: 100%; display: flex; flex-direction: column; }
  .fly-windows :global(.pc) { flex: 1; display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .fly-windows :global(.pc-scroll) { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .fly-windows :global(.pc-entry) { all: unset; display: flex; height: 120px; min-height: 120px; background: rgba(255, 255, 255, 0.05); box-sizing: border-box; }
  .fly-windows :global(button.pc-entry) { cursor: pointer; }
  .fly-windows :global(.pc-entry:hover), .fly-windows :global(.pc-entry.pc-selected) { background: rgba(255, 255, 255, 0.1); }
  .fly-windows :global(.pc-icon) { width: 116px; margin: 2px 2px 3px; display: grid; place-items: center; flex: none; }
  .fly-windows :global(.pc-icon img) { width: 98px; height: 98px; }
  .fly-windows :global(.pc-icon img.pc-slot-locked) { width: 68px; height: 68px; }
  .fly-windows :global(.pc-icon.pc-locked) { background: repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.06) 0 4px, transparent 4px 8px); }
  .fly-windows :global(.pc-body) { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .fly-windows :global(.pc-caption) { margin: 2px 0; padding: 4px 8px; background: rgba(255, 255, 255, 0.08); font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fly-windows :global(.pc-text) { padding: 6px 8px 0; font-size: 12px; color: rgba(255, 255, 255, 0.75); }
  .fly-windows :global(.pc-buttons) { display: flex; justify-content: center; gap: 8px; padding-top: 8px; }
  /* The flight Log keeps its actions in the window header and toolbar. */
  .fly-windows :global(.notice-log .panel-head) { display: none; }
  /* LoggerWindow (read through gridcheck): its toolbar TOTOP padLeft -4 (the two 24 px MenuButtonIcons at 14, 50), the scroll
     below it padLeft -8 (at 10, 74) */
  .fly-windows :global(.log-actions) { position: relative; display: flex; margin: 0 0 0 -4px; }
  .fly-windows :global(.notice-log .log-table) { margin-left: -8px; width: calc(100% + 8px); }
  /* LoggerWindow: the toolbar and the scroll's column headers stay put and only the entries scroll (the client's headers sit
     above its scroll): the body does not scroll, the table a column of a fixed head and a scrolling body, each row laid out
     as a fixed table so the columns keep their widths */
  .fly-windows :global(.win[data-win="log"] > .win-body) { overflow: hidden; display: flex; flex-direction: column; }
  .fly-windows :global(.win[data-win="log"] .notice-log) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .fly-windows :global(.notice-log .log-table) { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .fly-windows :global(.notice-log .log-table thead) { display: block; flex: none; }
  .fly-windows :global(.notice-log .log-table tbody) { display: block; flex: 1; min-height: 0; overflow-y: auto; }
  .fly-windows :global(.notice-log .log-table tr) { display: table; width: 100%; table-layout: fixed; }
  .fly-windows :global(.log-filter) { all: unset; width: 24px; height: 24px; display: grid; place-items: center; cursor: pointer; opacity: 0.8; }
  .fly-windows :global(.log-filter img) { width: 16px; height: 16px; }
  /* a window's GetMenuMoreOptions is drawn as the client's ContextMenu (g373, the drones window's): the 8 px underlay framed
     white 0.1, entries 22 high (a check box's or radio's 24) with their 14 px label at 36 (the menu's 8 + 28) in white 0.75,
     hovered SMOKE_BLUE 0.2 and 0.9; a line 13 high; AddCaption's MenuEntryViewCaption a TextHeader 18 px in white 0.9 at 12,
     23 below the line before it (padTop 16) and 8 above the entry after (textheight + 8), g378 */
  .fly-windows :global(.log-menu) { position: absolute; left: 0; top: 24px; z-index: 5; display: flex; flex-direction: column; min-width: 180px; width: max-content; padding: 8px;
    background: rgba(6, 10, 12, 0.92); backdrop-filter: blur(8px); border: 0; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
    font-size: 14px; color: rgba(255, 255, 255, 0.75); }
  .fly-windows :global(.log-menu .caption) { padding: 16px 0 8px 4px; font-size: 18px; line-height: 23px; color: rgba(255, 255, 255, 0.9); }
  .fly-windows :global(.log-menu button) { all: unset; position: relative; height: 22px; line-height: 22px; padding: 0 8px 0 28px; font-size: 14px; cursor: default; white-space: nowrap; }
  .fly-windows :global(.log-menu button[role="menuitemcheckbox"]), .fly-windows :global(.log-menu button[role="menuitemradio"]) { height: 24px; line-height: 24px; }
  .fly-windows :global(.log-menu button[aria-checked="true"])::before { content: "✓"; position: absolute; left: 6px; font-size: 12px; }
  .fly-windows :global(.log-menu button:hover) { background: rgba(48, 86, 101, 0.2); color: rgba(255, 255, 255, 0.9); }
  /* a check box's or radio's own mark (the actions' .check spans) at the icon's place, the label still at 36 */
  /* the Checkbox / RadioButton controls (g374): their underlay white at the icon's place (12 from the menu's edge, 4 down),
     the tick or dot over it in CRYO_BLUE when on; the actions' text marks hidden */
  .fly-windows :global(.log-menu button .check) { display: none; }
  .fly-windows :global(.log-menu button[role="menuitemcheckbox"])::before, .fly-windows :global(.log-menu button[role="menuitemradio"])::before { content: ""; position: absolute; left: 4px; top: 4px; width: 16px; height: 16px; font-size: 0; }
  .fly-windows :global(.log-menu button[role="menuitemcheckbox"])::before { background: url(/client-res/ui/texture/classes/checkbox/underlay.png) center / 16px 16px no-repeat; }
  .fly-windows :global(.log-menu button[role="menuitemradio"])::before { background: url(/client-res/ui/texture/classes/checkbox/radio_underlay.png) center / 16px 16px no-repeat; }
  .fly-windows :global(.log-menu button[role="menuitemcheckbox"][aria-checked="true"])::after, .fly-windows :global(.log-menu button[role="menuitemradio"][aria-checked="true"])::after { content: ""; position: absolute; left: 4px; top: 4px; width: 16px; height: 16px; background: rgb(89, 166, 191); }
  .fly-windows :global(.log-menu button[role="menuitemcheckbox"][aria-checked="true"])::after { mask: url(/client-res/ui/texture/classes/checkbox/checked.png) center / 16px 16px no-repeat; -webkit-mask: url(/client-res/ui/texture/classes/checkbox/checked.png) center / 16px 16px no-repeat; }
  .fly-windows :global(.log-menu button[role="menuitemradio"][aria-checked="true"])::after { mask: url(/client-res/ui/texture/classes/checkbox/radio_selected.png) center / 16px 16px no-repeat; -webkit-mask: url(/client-res/ui/texture/classes/checkbox/radio_selected.png) center / 16px 16px no-repeat; }
  /* the combat settings' submenus: to the right of their entry, a caret on it; an entry whose setting depends on an off
     one greyed (isEnabled) */
  .fly-windows :global(.log-menu .log-sub-wrap) { position: relative; display: flex; flex-direction: column; }
  .fly-windows :global(.log-menu .has-sub)::after { content: "▸"; position: absolute; right: 8px; font-size: 10px; opacity: 0.7; }
  .fly-windows :global(.log-menu .has-sub) { padding-right: 24px; white-space: nowrap; }
  .fly-windows :global(.log-menu .log-sub) { left: 100%; top: -8px; white-space: nowrap; }
  .fly-windows :global(.log-menu button:disabled) { color: rgb(128, 128, 128); pointer-events: none; }
  .fly-windows :global(.log-menu .sep) { height: 1px; margin: 6px 0; border: 0; background: rgba(255, 255, 255, 0.1); }
  .fly-windows :global(.log-menu .has-icon img) { position: absolute; left: 4px; top: 3px; width: 16px; height: 16px; opacity: 0.75; }
  .fly-windows :global(.log-menu .has-icon:hover img) { opacity: 0.9; }
  .fly-windows :global(.log-menu .destructive) { color: #ff6a5a; }
  /* LoggerWindow's scroll (read through gridcheck): its column headers 24 high, EveLabelSmall 12 at 8, Time 74 and Type 71
     wide; each entry a TextBody 14, 22 apart */
  .fly-windows :global(.log-table) { width: 100%; border-collapse: collapse; font-size: 14px; table-layout: fixed; }
  .fly-windows :global(.log-table th) { position: relative; background: transparent; text-align: left; font-weight: 400; font-size: 12px; font-family: var(--font-small); color: rgba(255, 255, 255, 0.5); padding: 0 8px; height: 24px; box-sizing: border-box; }
  .fly-windows :global(.log-table :is(th, td):nth-child(1)) { width: 70px; }
  .fly-windows :global(.log-table :is(th, td):nth-child(2)) { width: 67px; }
  .fly-windows :global(.log-table th .scaler) { position: absolute; top: 0; right: 0; width: 8px; height: 100%; cursor: col-resize; z-index: 1; }
  .fly-windows :global(.log-table th .scaler::after) { content: ""; position: absolute; left: 3px; top: 4px; width: 1px; bottom: 4px; background: rgba(255, 255, 255, 0.15); }
  .fly-windows :global(.log-table th button) { background: transparent; border: 0; color: inherit; font: inherit; padding: 0; min-height: 0; text-align: left; width: 100%; }
  /* the logger scroll's ColumnHeader (read through gridcheck): its EveLabelSmall at white 0.5, sorted or not, 8 in; the sorted
     one's direction_indicator a 16 px caret at 0.75, 4 from its right (the header band: the client's sits above the scroll, here a
     sticky row keeps a fill so the lines do not show through) */
  .fly-windows :global(.log-table th[aria-sort]) { color: rgba(255, 255, 255, 0.5); position: sticky; }
  .fly-windows :global(.log-table th[aria-sort]::after) { content: ""; position: absolute; right: 4px; top: 4px; width: 16px; height: 16px; opacity: 0.75;
    background: url(/client-res/ui/texture/eveicon/system_icons/caret_down_16px.png) center / 16px no-repeat; }
  .fly-windows :global(.log-table th[aria-sort="ascending"]::after) { background-image: url(/client-res/ui/texture/eveicon/system_icons/caret_up_16px.png); }
  .fly-windows :global(.log-table td) { padding: 2px 8px; height: 22px; line-height: 18px; box-sizing: border-box; vertical-align: top; color: rgba(255, 255, 255, 0.85); overflow: hidden; }
  .fly-windows :global(.log-table tbody tr) { cursor: default; user-select: none; }
  /* (ListEntryUnderlay: THEME_FOCUSDARK at 0.2 under the mouse, 0.4 selected) */
  .fly-windows :global(.log-table tbody tr:hover) { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 20%, transparent); }
  .fly-windows :global(.log-table tbody tr[aria-selected="true"]) { background: color-mix(in srgb, var(--theme-focus-dark, #305665) 40%, transparent); }
  /* each ColumnHeader 74 / 71 wide but the next 4 in (Time at 10, Type at 80, Message at 147); an entry one line, clipped (a
     22 high Generic, its text past the scroll cut off) */
  .fly-windows :global(.log-table td) { white-space: nowrap; text-overflow: clip; }
  .fly-windows :global(.log-table td *) { line-height: 18px; vertical-align: top; }
  .fly-windows :global(.fl-form) { display: flex; flex-direction: column; min-height: 280px; }
  .fly-windows :global(.fl-form-text) { flex: 1; }
  .fly-windows :global(.fl-form-text h3) { margin: 0 0 4px; font-size: 18px; font-weight: 400; }
  .fly-windows :global(.fl-form-text p) { margin: 0; font-size: 13px; color: rgba(255, 255, 255, 0.75); }
  .fly-windows :global(.fl-form-row) { display: flex; gap: 8px; padding-top: 8px; }
  .fly-windows :global(.fl-form-row select) { min-width: 140px; }
  .fly-windows :global(.ind-cv-center) { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
  /* SkillIcon: BlueprintCenter's CENTERBOTTOM 5 up (the centre 400 high), 67 x 46 on skillFrame, skillFramePattern in the job's colour, the fill padded 3, the icon 33 x 33 1 up. */
  .fly-windows :global(.ind-cv-skill) { position: absolute; left: -33px; top: 149px; width: 67px; height: 46px; background: url(/client-res/ui/texture/classes/industry/center/skillframe.png) no-repeat; background-size: 100% 100%; }
  .fly-windows :global(.ind-cv-skill .pattern) { position: absolute; inset: 0; background: var(--job, #666); -webkit-mask: url(/client-res/ui/texture/classes/industry/center/skillframepattern.png) no-repeat; mask: url(/client-res/ui/texture/classes/industry/center/skillframepattern.png) no-repeat; -webkit-mask-size: 100% 100%; mask-size: 100% 100%; }
  .fly-windows :global(.ind-cv-skill .fill) { position: absolute; inset: 3px; background: rgba(255, 255, 255, 0.04); }
  .fly-windows :global(.ind-cv-skill img) { position: absolute; left: 17px; top: 5.5px; width: 33px; height: 33px; }
  :global(.ind-skill-tip) { width: auto; min-width: 260px; }
  :global(.ind-skill-tip p.none) { color: #808080; margin-bottom: 8px; }
  /* FacilityActivityTooltip: the types list a scroll at most 150 high, each a line and its rig lines small; the cost index's gauge 50 x 13. */
  :global(.ind-fac-tip .ind-fac-types) { max-height: 150px; overflow-y: auto; display: block; margin: 0 0 2px; background: rgba(255, 255, 255, 0.04); }
  :global(.ind-fac-tip .ind-fac-types li) { padding: 2px; }
  :global(.ind-fac-tip .ind-fac-types small) { display: block; font-size: 10px; color: #aaa; }
  :global(.ind-fac-tip .dim) { color: #808080; }
  :global(.ind-fac-tip .ind-fac-gauge) { display: inline-block; width: 50px; height: 13px; background: rgba(255, 255, 255, 0.1); vertical-align: middle; }
  :global(.ind-fac-tip .ind-fac-gauge span) { display: block; height: 100%; background: #3372b6; }
  /* OmegaTooltipPanelCell: the line in clonegrade.COLOR_OMEGA_ORANGE, bold, 256 wide, the button 4 from it. */
  :global(.ind-skill-tip .ind-omega-line) { display: flex; align-items: center; gap: 4px; margin: 6px 0; color: #fcc207; }
  :global(.ind-skill-tip .ind-omega-line b) { max-width: 256px; padding-right: 16px; }
  :global(.ind-skill-tip .ind-omega-button) { width: 24px; height: 24px; flex: none; border: 1px solid #fcc207; border-radius: 2px; }
  .fly-windows :global(.ind-cv-wedges) { position: absolute; left: -75px; top: -75px; width: 150px; height: 150px; }
  .fly-windows :global(.ind-cv-wedges .wedge) { position: absolute; transition: transform 0.7s; }
  .fly-windows :global(.ind-cv-wedges .wedge > span) { position: absolute; inset: 0; background-size: 100% 100%; }
  .fly-windows :global(.ind-cv-wedges .top), .fly-windows :global(.ind-cv-wedges .bottom) { left: 33px; width: 84px; height: 60px; }
  .fly-windows :global(.ind-cv-wedges .left), .fly-windows :global(.ind-cv-wedges .right) { top: 33px; width: 60px; height: 84px; }
  .fly-windows :global(.ind-cv-wedges .top) { top: 0; }
  .fly-windows :global(.ind-cv-wedges .bottom) { bottom: 0; }
  .fly-windows :global(.ind-cv-wedges .left) { left: 0; }
  .fly-windows :global(.ind-cv-wedges .right) { right: 0; }
  .fly-windows :global(.ind-cv.job .ind-cv-wedges .top) { transform: translateY(15px); }
  .fly-windows :global(.ind-cv.job .ind-cv-wedges .bottom) { transform: translateY(-15px); }
  .fly-windows :global(.ind-cv.job .ind-cv-wedges .left) { transform: translateX(15px); }
  .fly-windows :global(.ind-cv.job .ind-cv-wedges .right) { transform: translateX(-15px); }
  .fly-windows :global(.ind-cv-wedges :is(.top, .bottom) .lines) { background-image: url(/client-res/ui/texture/classes/industry/center/wedgetopbottom.png); }
  .fly-windows :global(.ind-cv-wedges :is(.top, .bottom) .dots) { background-image: url(/client-res/ui/texture/classes/industry/center/dotstopbottom.png); opacity: 0.85; }
  .fly-windows :global(.ind-cv-wedges :is(.left, .right) .lines) { background-image: url(/client-res/ui/texture/classes/industry/center/wedgeleftright.png); }
  .fly-windows :global(.ind-cv-wedges :is(.left, .right) .dots) { background-image: url(/client-res/ui/texture/classes/industry/center/dotsleftright.png); opacity: 0.85; }
  .fly-windows :global(.ind-cv-wedges :is(.bottom, .right) :is(.lines, .dots)) { transform: rotate(180deg); }
  .fly-windows :global(.ind-cv-wedges .bg) { background: var(--job); -webkit-mask-size: 100% 100%; mask-size: 100% 100%; }
  .fly-windows :global(.ind-cv-wedges .top .bg) { -webkit-mask-image: url(/client-res/ui/texture/classes/industry/center/bgtop.png); mask-image: url(/client-res/ui/texture/classes/industry/center/bgtop.png); }
  .fly-windows :global(.ind-cv-wedges .bottom .bg) { -webkit-mask-image: url(/client-res/ui/texture/classes/industry/center/bgbottom.png); mask-image: url(/client-res/ui/texture/classes/industry/center/bgbottom.png); }
  .fly-windows :global(.ind-cv-wedges .left .bg) { -webkit-mask-image: url(/client-res/ui/texture/classes/industry/center/bgleft.png); mask-image: url(/client-res/ui/texture/classes/industry/center/bgleft.png); }
  .fly-windows :global(.ind-cv-wedges .right .bg) { -webkit-mask-image: url(/client-res/ui/texture/classes/industry/center/bgright.png); mask-image: url(/client-res/ui/texture/classes/industry/center/bgright.png); }
  .fly-windows :global(.ind-cv-frame75) { position: absolute; left: -37.5px; top: -37.5px; width: 75px; height: 75px; border: 1px solid rgba(255, 255, 255, 0.1); box-sizing: border-box; }
  .fly-windows :global(.ind-cv-frame90) { position: absolute; left: -45px; top: -45px; width: 90px; height: 90px;
    background: #141619; opacity: 0.5; -webkit-mask: url(/client-res/ui/texture/classes/industry/center/bgframe.png) center / 100% 100%;
    mask: url(/client-res/ui/texture/classes/industry/center/bgframe.png) center / 100% 100%; }
  .fly-windows :global(.ind-cv-icon) { position: absolute; left: -32px; top: -32px; width: 64px; height: 64px; }
  /* BlueprintGaugeCircular: radius 64, line 4, from the top clockwise, the job's colour fading to half. */
  .fly-windows :global(.ind-cv-gauge) { position: absolute; left: -68px; top: -68px; overflow: visible; pointer-events: none; }
  .fly-windows :global(.ind-cv-gauge circle) { fill: none; stroke-width: 4; pointer-events: stroke; }
  .fly-windows :global(.ind-cv-gauge .track) { stroke: rgba(255, 255, 255, 0.08); }
  /* BlueprintCenter for a preview job (IsPreview): the ErrorFrame, the icon at 0.65, dots and patterns in COLOR_NOTREADY */
  .fly-windows :global(.ind-cv-error) { position: absolute; left: -40px; top: -40px; width: 80px; height: 80px; display: none; pointer-events: none;
    background: #ff4600; -webkit-mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat;
    mask: url(/client-res/ui/texture/classes/industry/output/hatchpattern.png) repeat; animation: ind-cv-error-wave 3s ease-in-out infinite; }
  .fly-windows :global(.ind-cv.preview .ind-cv-error) { display: block; }
  @keyframes -global-ind-cv-error-wave { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.35; } }
  .fly-windows :global(.ind-cv.preview .ind-cv-icon) { opacity: 0.65; }
  .fly-windows :global(.ind-cv.preview .ind-cv-wedges .bg) { background: #ff4600; }
  .fly-windows :global(.ind-cv.preview .ind-cv-wedges .dots) { background: #ff4600; -webkit-mask-size: 100% 100%; mask-size: 100% 100%; }
  .fly-windows :global(.ind-cv.preview .ind-cv-wedges :is(.top, .bottom) .dots) { -webkit-mask-image: url(/client-res/ui/texture/classes/industry/center/dotstopbottom.png); mask-image: url(/client-res/ui/texture/classes/industry/center/dotstopbottom.png); }
  .fly-windows :global(.ind-cv.preview .ind-cv-wedges :is(.left, .right) .dots) { -webkit-mask-image: url(/client-res/ui/texture/classes/industry/center/dotsleftright.png); mask-image: url(/client-res/ui/texture/classes/industry/center/dotsleftright.png); }
  .fly-windows :global(.ind-cv-icon .type-icon), .fly-windows :global(.ind-cv-icon img) { width: 64px; height: 64px; display: block; }
  .fly-windows :global(.ind-cv-remaining) { position: absolute; top: -110px; left: -60px; width: 120px; text-align: center; cursor: pointer; }
  .fly-windows :global(.ind-cv-remaining small), .fly-windows :global(.ind-cv-runs small) { display: block; font-size: 10px; text-transform: uppercase; opacity: 0.5; }
  .fly-windows :global(.ind-cv-remaining span) { font-size: 13px; }
  .fly-windows :global(.ind-cv-runs) { position: absolute; left: -38px; top: 88px; width: 76px; text-align: center; }
  .fly-windows :global(.ind-cv-runs input) { width: 76px; box-sizing: border-box; text-align: center; font-size: 13px; padding: 2px; }
  .fly-windows :global(.ind-cv-mete) { position: absolute; left: 73.5px; width: 79px; height: 30px; box-sizing: border-box; }
  /* The bgMETE sprite, faded to 1.5 (brighter) over 0.3 s while hovered where the preview can be entered (the open button
     shows then), back to 1 on leaving. */
  .fly-windows :global(.ind-cv-mete::before) { content: ""; position: absolute; inset: 0; pointer-events: none;
    background: url(/client-res/ui/texture/classes/industry/center/bgmete.png) center / 100% 23px no-repeat; transition: filter 0.3s; }
  .fly-windows :global(.ind-cv-mete:has(.ind-cv-mete-open):hover::before) { filter: brightness(1.5); }
  .fly-windows :global(.ind-cv-mete.me) { top: -40px; }
  .fly-windows :global(.ind-cv-mete.te) { top: 10px; }
  .fly-windows :global(.ind-cv-mete img) { position: absolute; left: 8px; top: 3px; width: 16px; height: 16px; opacity: 0.6; }
  .fly-windows :global(.ind-cv-mete.me img) { width: 17px; height: 17px; }
  .fly-windows :global(.ind-cv-mete b) { position: absolute; right: 8px; top: 4px; font-size: 13px; color: #666666; }
  .fly-windows :global(.ind-cv-mete b.ready) { color: #3372b6; }
  .fly-windows :global(.ind-cv-mete b.negative) { color: #e26758; }
  .fly-windows :global(.ind-cv-mete .gauge) { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: rgba(255, 255, 255, 0.05); pointer-events: none; }
  .fly-windows :global(.ind-cv-mete .gauge span) { display: block; height: 100%; background: #3372b6; }
  .fly-windows :global(.ind-cv-mete .gauge.negative span) { margin-left: auto; background: #e26758; }
  .fly-windows :global(.ind-cv-mete.editing::after) { content: ""; position: absolute; inset: 1px 1px 8px; border: 1px solid #bc574b; pointer-events: none; }
  .fly-windows :global(.ind-cv-mete .ind-cv-mete-open) { position: absolute; inset: 0; padding: 0; border: 0; background: none; cursor: pointer; }
  .fly-windows :global(.ind-cv-mete .ind-cv-mete-open:hover) { background: rgba(255, 255, 255, 0.08); }
  .fly-windows :global(.ind-cv-mete .ind-cv-mete-edit) { position: absolute; top: 5px; right: 10px; width: 50px; height: 20px;
    box-sizing: border-box; padding: 0 3px; font-size: 13px; text-align: right; }
  .fly-windows :global(.ind-cv-mete .ind-cv-mete-reset) { position: absolute; top: 9px; right: 0; width: 12px; height: 12px;
    box-sizing: border-box; padding: 0; border: 0; background: none; color: #e26758; font-size: 14px; line-height: 12px; cursor: pointer; }
  .fly-windows :global(.ind-scroll .ind-none) { text-align: center; color: rgba(255, 255, 255, 0.5); padding: 12px; }
  .fly-map { position: fixed; left: 44px; top: 0; right: 0; bottom: 0; pointer-events: none; z-index: 5; }
  .fly-map.foreground { z-index: 21; }
  .fly-map :global(.star-map) { pointer-events: auto; }
  .fly-map :global(.star-map-location-pulse) {
    position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: 300px; height: 300px;
    opacity: 0; pointer-events: none; background-color: var(--theme-focus-glow, #ccf3ff);
    mask: url('/client-res/ui/texture/classes/hexmap/circlefilled256.png') center / contain no-repeat;
  }
  @media (prefers-reduced-motion: no-preference) {
    /* MarkerMyLocation starts each three-second pulse 600 ms apart after a 4.8-second wait. */
    .fly-map :global(.star-map-location-pulse) {
      --pulse-delay: 4.8s;
      animation: map-location-size 4.8s cubic-bezier(.333, 0, .667, 1) var(--pulse-delay) infinite,
        map-location-opacity 4.8s cubic-bezier(.333, 0, .667, 1) var(--pulse-delay) infinite;
    }
    .fly-map :global(.star-map-location-pulse:nth-child(2)) { --pulse-delay: 5.4s; }
    .fly-map :global(.star-map-location-pulse:nth-child(3)) { --pulse-delay: 6s; }
  }
  @keyframes map-location-size {
    from { scale: 0; }
    62.5%, to { scale: 1; }
  }
  @keyframes map-location-opacity {
    from, 62.5%, to { opacity: 0; }
    31.25% { opacity: .02; }
  }
  .fly-map :global(.star-map-layout) { position: absolute; top: calc(8px + var(--hud-top)); right: 42px; z-index: 1; display: flex; align-items: center; gap: 4px;
    color: rgba(255,255,255,0.75); font-size: 11px; }
  .fly-map :global(.star-map-layout button) { display: grid; place-items: center; width: 22px; height: 22px; min-height: 0; padding: 0;
    border: 1px solid #fff3; background: #111b; cursor: pointer; }
  .fly-map :global(.star-map-layout button:disabled) { opacity: 0.5; cursor: default; }
  .fly-map :global(.star-map-layout button[aria-pressed="true"]) { border-color: #78a8bf; }
  .fly-map :global(.star-map-layout button[hidden]) { display: none; }
  .fly-map :global(.star-map-layout img) { width: 16px; height: 16px; }
  .fly-map :global(.star-map-close) { position: absolute; top: calc(8px + var(--hud-top)); right: 10px; z-index: 1; background: rgba(0,0,0,0.5);
    color: #ccc; border: 1px solid rgba(255,255,255,0.2); width: 22px; height: 22px; min-height: 0; padding: 0; cursor: pointer; }
  .fly-map :global(.star-map-filters) { position: absolute; top: calc(34px + var(--hud-top)); right: 10px; z-index: 1; display: grid;
    max-height: calc(100% - var(--hud-top) - var(--hud-bottom) - 140px); overflow: auto;
    gap: 4px; padding: 6px 8px; color: #ddd; background: #111d; border: 1px solid #fff3; font-size: 12px; }
  .fly-map :global(.star-map-filters label) { display: flex; align-items: center; gap: 8px; }
  .fly-map :global(.star-map-filters select),
  .fly-map :global(.star-map-filters button) { color: #eee; border: 1px solid #fff4; background: #232525; font: inherit; }
  .fly-map :global(.star-map-filters [role="status"]:empty) { display: none; }
  .fly-map :global(.star-map-filter-legend span) { margin-right: 8px; }
  .fly-map :global(.star-map-security-legend) { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; max-width: 260px; }
  .fly-map :global(.star-map-security-legend[hidden]) { display: none; }
  /* COLOR_RANGE_SUNSET: #FFB837 to #FF0000 */
  .fly-map :global(.star-map-heat-legend) { display: flex; align-items: center; gap: 6px; }
  /* OreAvailabilityWidget: header, description, the ore grid two to a row, the selected ore, the warning */
  .fly-map :global(.star-map-ore-widget) { display: flex; flex-direction: column; gap: 6px; max-width: 260px; }
  .fly-map :global(.star-map-ore-widget[hidden]), .fly-map :global(.star-map-ore-warning[hidden]) { display: none; }
  .fly-map :global(.star-map-ore-header) { font-weight: 600; }
  /* SystemSecurityFilterWidget: the levels 26 high, 6 apart, a 0.1 white frame (the selected THEME_FOCUSDARK at 0.6) */
  .fly-map :global(.star-map-security-panel) { display: flex; flex-direction: column; gap: 6px; max-width: 260px; }
  .fly-map :global(.star-map-security-panel[hidden]) { display: none; }
  .fly-map :global(.star-map-security-level) { height: 26px; display: flex; align-items: center; gap: 6px; padding: 0 0 0 20px; border: 0;
    background: rgba(255, 255, 255, 0.1); color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .fly-map :global(.star-map-security-level:hover) { background: rgba(88, 167, 191, 0.3); }
  .fly-map :global(.star-map-security-level.selected) { background: rgba(48, 86, 101, 0.6); }
  .fly-map :global(.star-map-security-level img), .fly-map :global(.star-map-security-range-value img) { width: 16px; height: 16px; opacity: 0.6; }
  .fly-map :global(.star-map-security-range) { display: flex; flex-direction: column; gap: 4px; padding-top: 12px; }
  .fly-map :global(.star-map-security-range:empty) { display: none; }
  .fly-map :global(.star-map-security-range-value) { display: flex; align-items: center; gap: 6px; height: 20px; }
  .fly-map :global(.star-map-security-unclassified) { opacity: 0.6; font-style: italic; }
  /* the range descriptions keep their paragraphs (the client text has blank lines between them) */
  .fly-map :global(.star-map-security-range .star-map-ore-description) { white-space: pre-line; }
  .fly-map :global(.star-map-ore-list) { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
  .fly-map :global(.star-map-ore-list button) { background: rgba(255, 255, 255, 0.1); border: 0; color: inherit; padding: 4px; cursor: pointer; }
  .fly-map :global(.star-map-ore-list button[aria-pressed="true"]) { background: rgba(255, 255, 255, 0.3); }
  .fly-map :global(.star-map-ore-selected) { font-weight: 600; }
  .fly-map :global(.star-map-ore-price) { opacity: 0.75; }
  .fly-map :global(.star-map-ore-groups) { display: flex; flex-direction: column; gap: 8px; padding: 0 8px 16px; }
  .fly-map :global(.star-map-ore-group) { height: 32px; font-weight: 700; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 255, 255, 0.1); color: inherit; cursor: pointer; }
  .fly-map :global(.star-map-ore-group:hover) { background: rgba(153, 153, 255, 0.3); }
  .fly-map :global(.star-map-ore-group:active) { background: rgba(204, 204, 204, 0.6); }
  .fly-map :global(.star-map-ore-separator) { height: 1px; background: rgba(255, 255, 255, 0.25); }
  .fly-map :global(.star-map-ore-cta) { opacity: 0.45; padding: 16px 0 8px; }
  .fly-map :global(.star-map-ore-panel-button) { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 32px; background: none; border: 1px solid rgba(255, 255, 255, 0.25); color: inherit; cursor: pointer; }
  .fly-map :global(.star-map-ore-panel-button img) { width: 16px; height: 16px; }
  .fly-map :global(.star-map-ore-selected-row) { display: flex; align-items: center; gap: 8px; }
  .fly-map :global(.star-map-ore-icon) { width: 60px; height: 60px; flex: none; }
  .fly-map :global(.star-map-ore-section-title) { font-weight: 600; opacity: 0.85; margin-top: 4px; }
  .fly-map :global(.star-map-ore-section-header) { display: flex; align-items: center; height: 32px; background: rgba(255, 255, 255, 0.05); margin-top: 4px; }
  .fly-map :global(.star-map-ore-section-header .star-map-ore-section-title) { flex: 1; margin: 0 0 0 8px; }
  .fly-map :global(.star-map-ore-section-icon) { width: 16px; height: 16px; margin-left: 8px; opacity: 0.6; }
  .fly-map :global(.star-map-ore-section-expander) { width: 32px; height: 32px; padding: 0; border: 0; background: none; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .fly-map :global(.star-map-ore-section-expander img) { width: 18px; height: 18px; }
  .fly-map :global(.star-map-ore-section-main) { padding: 8px 16px; }
  .fly-map :global(.star-map-ore-line) { white-space: pre; }
  .fly-map :global(.star-map-ore-warning) { opacity: 0.8; }
  .fly-map :global(.star-map-heat-legend[hidden]) { display: none; }
  .fly-map :global(.star-map-heat-bar) { width: 90px; height: 8px; background: linear-gradient(90deg, #ffb837, #ff0000); }
  .fly-map :global(.star-map-heat-settings) { width: 16px; height: 16px; padding: 0; border: 0; background: transparent; cursor: pointer; }
  .fly-map :global(.star-map-heat-settings[hidden]) { display: none; }
  .fly-map :global(.star-map-heat-settings img) { width: 16px; height: 16px; }
  /* FilterSettingsPanel: 360 wide, 16 padding, black at 0.9 under a THEME_FOCUSDARK top line */
  .fly-map :global(.star-map-filter-settings) { display: flex; flex-direction: column; gap: 6px; width: 328px; padding: 16px;
    background: rgba(0, 0, 0, 0.9); border-top: 1px solid var(--theme-focus-dark, #305665); }
  .fly-map :global(.star-map-filter-settings[hidden]) { display: none; }
  .fly-map :global(.star-map-filter-settings [hidden]) { display: none; }
  .fly-map :global(.star-map-filter-values) { display: flex; justify-content: space-between; }
  .fly-map :global(.star-map-filter-values label) { display: flex; align-items: center; gap: 4px; }
  .fly-map :global(.star-map-filter-values input) { width: 62px; }
  .fly-map :global(.star-map-filter-swatch) { display: inline-block; width: 16px; height: 16px; flex: none; }
  /* RangeSlider: the 328 wide, 10 high bar at 0.2 grey, the gradient between the values, 16 px caret spacers under it */
  .fly-map :global(.star-map-filter-slider) { width: 328px; padding-top: 16px; user-select: none; touch-action: none; }
  .fly-map :global(.star-map-filter-slider-bar) { position: relative; height: 10px; background: rgb(51, 51, 51); }
  .fly-map :global(.star-map-filter-slider-fill) { position: absolute; top: 0; bottom: 0; cursor: grab; }
  .fly-map :global(.star-map-filter-slider-carets) { position: relative; height: 16px; }
  .fly-map :global(.star-map-filter-slider-caret) { position: absolute; top: 0; width: 16px; height: 16px; object-fit: none; object-position: center top; cursor: ew-resize; }
  .fly-map :global(.star-map-filter-slider-caret:hover) { opacity: 0.75; }
  .fly-map :global(.star-map-filter-ranges) { display: grid; grid-template-columns: repeat(3, 1fr); }
  .fly-map :global(.star-map-filter-ranges button) { display: flex; align-items: center; gap: 4px; padding: 4px; margin: 1px 0; border: 0;
    background: transparent; color: inherit; font: inherit; cursor: pointer; }
  .fly-map :global(.star-map-filter-ranges button:hover) { background: rgba(255, 255, 255, 0.2); }
  .fly-map :global(.star-map-filter-ranges button.selected) { background: rgba(255, 255, 255, 0.4); }
  .fly-map :global(.star-map-filter-settings select) { width: 174px; height: 32px; }
  .fly-map :global(.star-map-filter-buttons) { display: flex; justify-content: flex-end; gap: 8px; padding-top: 24px; }
  /* INTENSITY_COLORRANGE: (1, 0.7, 0, 0.5) to (1, 0, 0, 1) */
  .fly-map :global(.star-map-heat-bar.intensity) { background: linear-gradient(90deg, rgba(255, 179, 0, 0.5), #ff0000); }
  .fly-map :global(.star-map-security-entry) { display: inline-flex; align-items: center; gap: 3px; }
  .fly-map :global(.star-map-security-entry)::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--swatch); }
  /* MapViewFilterNav: CATEGORY_WIDTH_EXPANDED 88, CATEGORY_HEIGHT_EXPANDED 44, FILTER_SELECTION_WIDTH 600, FILTER_ENTRY_HEIGHT 24 */
  /* Leave the notification widget and its unread badge usable below the final category. */
  .fly-map :global(.star-map-palette) { position: absolute; left: 50%; bottom: max(56px, 20px + var(--hud-bottom)); transform: translateX(-50%); z-index: 2;
    width: max-content; max-width: calc(100% - 20px);
    display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 12px; color: #ddd; pointer-events: none; }
  .fly-map :global(.star-map-palette > *) { pointer-events: auto; }
  .fly-map :global(.star-map-palette-categories) { display: flex; max-width: 100%; overflow-x: auto; align-items: stretch; background: #111d; border: 1px solid #fff3; }
  .fly-map :global(.star-map-palette-categories button) { width: 88px; height: 44px; color: #ccc; background: transparent; border: 0;
    font: inherit; cursor: pointer; }
  .fly-map :global(.star-map-palette-categories button:hover) { background: #ffffff14; }
  .fly-map :global(.star-map-palette-categories button.opened) { background: #ffffff1f; color: #fff; }
  .fly-map :global(.star-map-palette-categories button.selected) { box-shadow: inset 0 -2px 0 var(--theme-focus, #58a7bf); }
  .fly-map :global(.star-map-palette-divider) { width: 1px; background: #fff3; }
  .fly-map :global(.star-map-palette-filters) { width: 600px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 10px;
    max-width: 100%; max-height: calc(100dvh - var(--hud-top) - var(--hud-bottom) - 120px); overflow-y: auto;
    box-sizing: border-box; background: #111e; border: 1px solid #fff3; }
  .fly-map :global(.star-map-palette-filters[hidden]) { display: none; }
  .fly-map :global(.star-map-palette-filters button) { height: 24px; text-align: left; color: #ccc; background: transparent;
    border: 0; font: inherit; cursor: pointer; padding: 0 6px; }
  .fly-map :global(.star-map-palette-filters button:hover) { background: #ffffff14; }
  .fly-map :global(.star-map-palette-filters button.selected) { background: #ffffff24; color: #fff; }
  .fly-map :global(.star-map-filter-entry) { display: flex; min-width: 0; }
  .fly-map :global(.star-map-filter-entry > [data-filter]) { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; }
  .fly-map :global(.star-map-palette-filters button.star-map-favorite) { flex: 0 0 32px; padding: 0 0 0 6px; text-align: center; opacity: 0; }
  .fly-map :global(.star-map-favorite img) { width: 16px; height: 16px; vertical-align: middle; }
  .fly-map :global(.star-map-palette-filters .star-map-filter-entry:hover button.star-map-favorite), .fly-map :global(.star-map-palette-filters button.star-map-favorite.on) { opacity: 1; }
  .fly-map :global(.star-map-palette-categories button[hidden]), .fly-map :global(.star-map-palette-divider[hidden]) { display: none; }
  .fly-map :global(.star-map-palette-categories button.updated) { box-shadow: inset 0 2px 0 var(--theme-focus, #58a7bf); }
  .fly-map :global(.star-map-palette-status:empty) { display: none; }
  .fly-map :global(.star-map-palette-status) { padding: 2px 8px; background: #111d; }
  .fly-map :global(.star-map-filter-legend span::before) { content: ""; display: inline-block; margin-right: 4px;
    width: 8px; height: 8px; background: #305665; }
  .fly-map :global(.star-map-filter-legend .precise::before) { background: #58a7bf; }
  .fly-map :global(.star-map-activity-markers) { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
  .fly-map :global(.star-map-activity-marker) { position: absolute; top: 0; left: 0; pointer-events: auto; cursor: pointer;
    border: 1px solid #72a2b5; background: #101d25d9; color: #fff; border-radius: 8px; line-height: 14px;
    min-width: 16px; padding: 0 3px; font-size: 11px; }
  .fly-map :global(.star-map-activity-marker[data-kind="precise"]) { border-color: #58a7bf; background: #264451e8; }
  .fly-map :global(.star-map-activity-marker[data-kind="phased"]) { border-color: #f8faa6; background: #f8faa633; }
  .fly-map :global(.star-map-activity-marker[data-kind="phased"] img) { display: block; width: 16px; height: 16px; }
  .fly-map :global(.star-map-activity-marker[data-kind="convoys"]) { border-color: #956bec; background: #392c56e8; }
  .fly-map :global(.star-map-activity-marker[data-local="true"]) { box-shadow: 0 0 0 1px #fff9; }
  .fly-map :global(.star-map-activity-cluster) {
    --cluster-fill: url("/client-res/ui/texture/classes/mapview/markers/clusterfill.png");
    --cluster-stroke: url("/client-res/ui/texture/classes/mapview/markers/clusterstroke.png");
    position: absolute; top: 0; left: 0; display: grid; place-items: center; isolation: isolate;
    width: 32px; height: 32px; padding: 0; border: 0; background: none; pointer-events: auto; cursor: pointer;
    color: #fff; font-size: 13px; font-weight: 600;
  }
  .fly-map :global(.star-map-activity-cluster[hidden]) { display: none; }
  .fly-map :global(.star-map-activity-cluster[data-level="region"]) {
    --cluster-fill: url("/client-res/ui/texture/classes/mapview/markers/clusterfill_64.png");
    --cluster-stroke: url("/client-res/ui/texture/classes/mapview/markers/clusterstroke_64.png");
    width: 64px; height: 64px; font-size: 16px;
  }
  .fly-map :global(.star-map-activity-cluster::before), .fly-map :global(.star-map-activity-cluster::after) {
    content: ""; position: absolute; inset: 0; pointer-events: none; mask-size: 100% 100%;
  }
  .fly-map :global(.star-map-activity-cluster::before) {
    z-index: -2; background: var(--theme-focus-dark, #305665); mask-image: var(--cluster-fill);
  }
  .fly-map :global(.star-map-activity-cluster::after) {
    z-index: -1; background: var(--theme-focus, #58a7bf); mask-image: var(--cluster-stroke);
  }
  .fly-lobby { left: auto; right: 16px; top: 16px; width: 280px; min-height: 260px; z-index: 5; }
  .metenox-lobby { min-height: 0; }
  .metenox-lobby .station-name { margin-bottom: 12px; }
  .metenox-controls { position: absolute; top: 160px; right: 16px; z-index: 5; }
  .gunner-controls {
    position: absolute; top: 14px; right: max(594px, calc(50% - 210px)); z-index: 6;
    display: flex; align-items: center; flex-wrap: wrap; justify-content: center; gap: 5px;
    box-sizing: border-box; width: max-content; max-width: calc(100% - 782px);
    padding: 6px 8px 6px 12px; background: rgba(7, 16, 24, .92);
    border: 1px solid #607d8b87; border-top-color: #7ad5eead; box-shadow: 0 4px 14px #0007;
  }
  .gunner-title { display: grid; gap: 2px; margin-right: 8px; min-width: 0; max-width: min(18vw, 211px); }
  .gunner-title span { font-size: 10px; line-height: 12px; text-transform: uppercase; letter-spacing: .1em; color: #80ccde; }
  .gunner-title strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #edeff2; font-size: 14px; }
  .gunner-controls button { padding: 6px 10px; background: #273641b5; border: 1px solid #8fabb94d; color: #d6e5eb; font: inherit; font-size: 13px; cursor: pointer; }
  .gunner-controls .lobby-release-control { border-color: #7ad5ee73; background: #224655b8; }
  .gunner-controls button:hover:enabled, .gunner-controls button:focus-visible { background: #395e70; color: white; }
  .gunner-controls button:disabled { opacity: .55; cursor: default; }
  .gunner-controls [role="alert"] { flex-basis: 100%; color: #f3b073; }
  @media (max-width: 1230px) {
    .gunner-title { display: none; }
    .gunner-controls { padding: 4px; }
    .gunner-controls button { font-size: 12px; padding: 6px; }
  }
  @media (max-width: 1100px) {
    .gunner-controls { left: 178px; right: auto; max-width: calc(100% - 192px); z-index: 21; }
  }
  @media (max-width: 700px) {
    .gunner-controls { left: 50px; max-width: calc(100% - 56px); }
  }
  .lobby-body { padding: 10px 12px 14px; }
  /* LobbyWnd's content main: 16 in from the window's 2 px frame, under the 48 header (natively Undock 18 in, 244 wide) */
  .station-lobby-body { padding: 8px 7px 14px; }
  .station-lobby-body { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; }
  .lobby-body .station-name { position: static; font-size: 18px; color: #f0f1ee; line-height: 1.25; }
  .lobby-owner { display: grid; justify-items: center; margin-bottom: 0; }
  .lobby-structure-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
  .lobby-structure-buttons > button { flex: 1 1 calc(50% - 4px); min-width: max-content; margin: 0; }
  .lobby-owner-logo { width: 128px; height: 128px; }
  .lobby-owner-corp { width: 64px; height: 64px; display: block; }
  .lobby-owner-name { margin-top: 8px; font-size: 18px; color: #f0f1ee; text-align: center; }
  .lobby-body .undock { position: static; display: block; width: 100%; height: 40px; box-sizing: border-box; margin: 16px 0 0; }
  /* carbonui Buttons (button.py ButtonUnderlay: frame_cut_bottom_left_right / background_cut_bottom_left_right, cornerSize 9; the
     label EveLabelMedium 14 in white 0.75): Undock primary - the frame THEME_FOCUS 1.0 over the background THEME_FOCUSDARK 0.6, its
     glow frame (THEME_FOCUS) 0 -> 0.6 hovered; Board my Corvette normal - the frame THEME_FOCUSDARK 0.6 and no background, hovered
     the frame THEME_FOCUS, the glow 0.6 and the background THEME_FOCUSDARK 0.6 */
  .lobby-body .undock, .lobby-body button.academy-service:is(.lobby-corvette, .lobby-academy) { position: relative; top: auto; right: auto; isolation: isolate; padding: 0 16px; background: none; border: 0; border-radius: 0; box-shadow: none;
    font: 14px/18px var(--font); letter-spacing: normal; text-transform: none; color: rgba(255, 255, 255, 0.75); }
  .departure-progress { position: absolute; display: flex; gap: 3px; left: 8px; right: 8px; bottom: 4px; }
  .departure-progress i { height: 3px; flex: 1; background: #ffffff37; }
  .departure-progress .lit { background: #f2d395; }
  .lobby-body .undock::before, .lobby-body .undock::after, .lobby-body :is(.lobby-corvette, .lobby-academy)::before, .lobby-body :is(.lobby-corvette, .lobby-academy)::after {
    content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; transition: opacity 0.2s, background-color 0.2s, filter 0.2s; }
  .lobby-body .undock::before, .lobby-body :is(.lobby-corvette, .lobby-academy)::before { background: var(--theme-focus-dark, #305665); opacity: 0.6;
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/button/background_cut_bottom_left_right.png) 9 fill / 9px; }
  .lobby-body .undock::after, .lobby-body :is(.lobby-corvette, .lobby-academy)::after { background: var(--theme-accent, rgb(88, 167, 191));
    -webkit-mask-box-image: url(/client-res/ui/texture/classes/button/frame_cut_bottom_left_right.png) 9 fill / 9px; }
  .lobby-body :is(.lobby-corvette, .lobby-academy)::before { opacity: 0; }
  .lobby-body :is(.lobby-corvette, .lobby-academy)::after { background: var(--theme-focus-dark, #305665); opacity: 0.6; }
  .lobby-body :is(.lobby-corvette, .lobby-academy):hover:enabled::before { opacity: 0.6; }
  .lobby-body :is(.lobby-corvette, .lobby-academy):hover:enabled::after { background: var(--theme-accent, rgb(88, 167, 191)); opacity: 1; }
  .lobby-body :is(.undock, button.academy-service.lobby-corvette, button.academy-service.lobby-academy):hover:enabled { background: none; }
  /* the glow frame (GLOW output) at 0.6 hovered, drawn as a soft accent glow round the frame */
  .lobby-body :is(.undock, .lobby-corvette, .lobby-academy):hover:enabled::after { filter: drop-shadow(0 0 3px color-mix(in srgb, var(--theme-accent, rgb(88, 167, 191)) 60%, transparent)); }
  .lobby-body :is(.undock, .lobby-corvette, .lobby-academy):disabled { opacity: 0.5; }
  .lobby-error { position: static; margin: 0 0 8px; }
  .academy-service { width: 100%; margin-bottom: 10px; padding: 7px; border: 1px solid #6b939e;
    border-radius: 0 0 8px 8px; background: #13282f; color: #d5eef2; cursor: pointer; }
  .academy-service:hover:enabled { background: #26434b; }
  .academy-service:disabled { opacity: 0.5; cursor: default; }
  .lobby-corvette { display: block; width: fit-content; min-width: min(148px, 100%); min-height: 32px; height: 32px; box-sizing: border-box; margin: 16px auto 0; }
  .lobby-academy { display: block; flex: none; width: min(153px, 100%); height: 32px; box-sizing: border-box; margin: 8px auto 0; }
  .lobby-services { display: flex; flex: none; justify-content: center; flex-wrap: wrap; gap: 4px; margin: 16px 24px 0; }
  .lobby-svc { display: grid; place-items: center; box-sizing: border-box; flex: 0 0 32px; width: 32px; height: 32px; min-height: 0;
    padding: 0; background: none; border: 0; cursor: pointer; }
  /* serviceBtn.StationServiceBtn, a ButtonIcon (iconSize 32: no hover background): the icon in TextColor.NORMAL (white 0.75),
     HIGHLIGHT 0.9 under the mouse, DISABLED 0.3 when disabled */
  .lobby-svc:hover { background: none; }
  .lobby-svc:disabled { cursor: default; }
  .lobby-svc img { width: 100%; height: 100%; opacity: 0.75; }
  .lobby-svc:hover:enabled img { opacity: 0.9; }
  .lobby-svc:disabled img { opacity: 0.3; }
  .creation-screen { align-items: start; overflow: auto; }
  .creation-form { width: min(70rem, calc(100% - 40px)); margin: clamp(16px, 5vh, 48px) 0; }
  /* stacked with the app's windows: over them when opened or clicked, under them when one of theirs was clicked since */
  .space-container-layer { position: fixed; inset: 0; pointer-events: none; z-index: 21; }
  .space-container-layer :global(> *) { pointer-events: auto; }
</style>
