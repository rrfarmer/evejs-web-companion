<script lang="ts">
  import { getContext } from "svelte";
  import type { NewEdenStoreRequest } from "../bridge/newEdenStore.ts";
  import { askContractItems } from "./contractCopy.ts";
  import Calculator from "./Calculator.svelte";
  import PointerWindow from "./PointerWindow.svelte";
  import Help from "./Help.svelte";
  import AuraGuidance from "./AuraGuidance.svelte";
  import NewEdenStore from "./NewEdenStore.svelte";
  import OmegaUpsell from "./OmegaUpsell.svelte";
  import PlexCheckout from "./PlexCheckout.svelte";
  import FittingManagement from "./FittingManagement.svelte";
  import AcademyShips from "./AcademyShips.svelte";
  import ShipTree from "./ShipTree.svelte";
  import { AIR_FACTION } from "../bridge/shipTree.ts";
  import { shipTreeSelection } from "./shipTreeSelection.ts";
  // The main-area host for a SELECTED tab — static (a Neocom pick) or
  // state-specific (a shell control). One place the tab -> real component
  // mapping lives, so App and both shells stay thin routers. Every panel here is
  // a pre-existing, working component; only the two state SHELLS themselves are
  // still placeholder chrome.
  import StationPanel from "./StationPanel.svelte";
  import Fitting from "./Fitting.svelte";
  import ProvisioningPanel from "./ProvisioningPanel.svelte";
  import Industry from "./Industry.svelte";
  import Market from "./Market.svelte";
  import RegionalMarket from "./RegionalMarket.svelte";
  import MarketOrdersWindow from "./MarketOrdersWindow.svelte";
  import Activity from "./Activity.svelte";
  import FleetCenter from "./FleetCenter.svelte";
  import FleetBroadcastSettings from "./FleetBroadcastSettings.svelte";
  import AgencyFleetUpRegisterPage from "./AgencyFleetUpRegisterPage.svelte";
  import type { FleetBarBroadcast } from "../bridge/fleetBroadcasts.ts";
  import Scanner from "./Scanner.svelte";
  import MiningScanResults from "./MiningScanResults.svelte";
  import MoonScanner from "./MoonScanner.svelte";
  import MiningLedger from "./MiningLedger.svelte";
  import CreateContract from "./CreateContract.svelte";
  import CreatedContracts from "./CreatedContracts.svelte";
  import MoonMining from "./MoonMining.svelte";
  import AutoMoonMinerPanel from "./AutoMoonMinerPanel.svelte";
  import MoonMaterialBayPanel from "./MoonMaterialBay.svelte";
  import MetenoxTransfer from "./MetenoxTransfer.svelte";
  import MetenoxFuelBay from "./MetenoxFuelBay.svelte";
  import StructureBrowser from "./StructureBrowser.svelte";
  import AccessLists from "./AccessLists.svelte";
  import type { MoonRefinery } from "../bridge/moonMining.ts";
  import type { AutoMoonMiner, MoonMaterialBay } from "../bridge/autoMoonMining.ts";
  import Mail from "./Mail.svelte";
  import Contacts from "./Contacts.svelte";
  import Watchlist from "./Watchlist.svelte";
  import Locations from "./Locations.svelte";
  import Contracts from "./Contracts.svelte";
  import PersonalAssets from "./PersonalAssets.svelte";
  import AgentsMissions from "./AgentsMissions.svelte";
  import AgentJournal from "./AgentJournal.svelte";
  import AgencyWindow from "./AgencyWindow.svelte";
  import ProjectDiscoveryWindow from "./ProjectDiscoveryWindow.svelte";
  import PvpFilamentEvents from "./PvpFilamentEvents.svelte";
  import TheatersOfWar from "./TheatersOfWar.svelte";
  import JobBoardWindow from "./JobBoardWindow.svelte";
  import MyMercenaryDens from "./MyMercenaryDens.svelte";
  import AchievementsWindow from "./AchievementsWindow.svelte";
  import PaintToolWindow from "./PaintToolWindow.svelte";
  import ShipSkinrWindow from "./ShipSkinrWindow.svelte";
  import HyperNetWindow from "./HyperNetWindow.svelte";
  import Flight from "./Flight.svelte";
  import Mining from "./Mining.svelte";
  import ReprocessingPlant from "./ReprocessingPlant.svelte";
  import StationInsurance from "./StationInsurance.svelte";
  import StationSecurityOffice from "./StationSecurityOffice.svelte";
  import StationCharacterRecustomization from "./StationCharacterRecustomization.svelte";
  import StationLpStores from "./StationLpStores.svelte";
  import { npcStationLpIssuers } from "../bridge/stationLpStore.ts";
  import DronesPanel from "./DronesPanel.svelte";
  import ShotsPanel from "./ShotsPanel.svelte";
  import EquipmentPanel from "./EquipmentPanel.svelte";
  import Skills from "./Skills.svelte";
  import Planets from "./Planets.svelte";
  import Travel from "./Travel.svelte";
  import RouteWindow from "./RouteWindow.svelte";
  import MissionTracker from "./MissionTracker.svelte";
  import LocationSearchWindow from "./LocationSearchWindow.svelte";
  import TypeCompare from "./TypeCompare.svelte";
  import Bots from "./Bots.svelte";
  import BotBuilder from "./BotBuilder.svelte";
  import Chat from "./Chat.svelte";
  import ChatChannels from "./ChatChannels.svelte";
  import Wallet from "./Wallet.svelte";
  import CorpWallet from "./CorpWallet.svelte";
  import RedeemItems from "./RedeemItems.svelte";
  import LoginRewards from "./LoginRewards.svelte";
  import CharacterSheet from "./CharacterSheet.svelte";
  import CorporationWindow from "./CorporationWindow.svelte";
  import CorporationMemberDetails from "./CorporationMemberDetails.svelte";
  import FleetComposition from "./FleetComposition.svelte";
  import FleetJoinRequests from "./FleetJoinRequests.svelte";
  import FleetSetupSave from "./FleetSetupSave.svelte";
  import FleetSetupList from "./FleetSetupList.svelte";
  import CorporationMedalDesigner from "./CorporationMedalDesigner.svelte";
  import Settings from "./Settings.svelte";
  import NoticeLog from "./NoticeLog.svelte";
  import Notepad from "./Notepad.svelte";
  import CalendarWindow from "./CalendarWindow.svelte";
  import ErrorBoundary from "./ErrorBoundary.svelte";
  import { deriveDocked, tabLabel, type TabID } from "./tabs.ts";
  import { globalWindowView } from "./globalWindowViews.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { Session } from "../app/sessions.ts";

  let {
    store,
    flow,
    tab,
    chatUnread,
    onOpen,
    onClose,
    onOpenStructureProfile,
    structureProfileRequest,
    onStructureProfileRequestTaken,
    registerBeforeClose,
    openParagonHub,
    paragonHubRequest,
    onParagonHubRequestTaken,
    sessions,
    onGoToPilot,
    onShowConvoys,
    onShowSystem,
    onShowMapBrowser,
    onViewPlanet,
    onAccessCustoms,
    viewingPlanetID,
    moonRefinery,
    schedulableRefineryID,
    onOpenRefinerySchedule,
    autoMoonMiner,
    moonMaterialBay,
    metenoxTransfer,
    metenoxControl,
    onLeaveMetenox,
    onReprocess,
    inventoryVaultRequested = false,
    storeCategoryRequest = null,
    onShowOmegaOffers,
    onShowMultipleTraining,
    onShowStoreProduct,
    onToggleStore,
    onBuyPlex,
    onShowPlexOffers,
    reprocessingInput,
    onReprocessingInputTaken,
    onIndustryBrowserCollapse,
    characterSheetExpanded,
    onCharacterSheetExpansionChange,
    upwellLpIssuer = null,
    onFleetBroadcast,
    fleetRosterFlat,
  }: {
    store: ClientStore;
    flow: AppFlow;
    tab: TabID;
    chatUnread?: ReadonlySet<string>;
    characterSheetExpanded?: boolean;
    onCharacterSheetExpansionChange?: (expanded: boolean) => void;
    upwellLpIssuer?: number | null;
    onFleetBroadcast?: (name: FleetBarBroadcast) => void;
    fleetRosterFlat?: boolean;
    /**
     * Lets a panel navigate to another tab (e.g. Agent Finder -> Travel).
     *
     * The optional `sessionID` says WHICH pilot's workspace to open it on, and
     * exists for the Bot Manager: it lists every held pilot, and setting up a
     * built-in bot on one of them has to happen on that pilot's workspace,
     * because the panel reads the mounted pilot's fitting and holds. Omitted
     * means the active pilot, which is what every other caller wants.
     */
    onOpen?: (tab: TabID, sessionID?: string) => void;
    onClose?: () => void;
    registerBeforeClose?: (guard: () => Promise<boolean>) => () => void;
    onOpenStructureProfile?: (structureID: number) => void;
    structureProfileRequest?: number | null;
    onStructureProfileRequestTaken?: () => void;
    openParagonHub?: (shipTypeID?: number) => void;
    paragonHubRequest?: { shipTypeID?: number } | null;
    onParagonHubRequestTaken?: () => void;
    inventoryVaultRequested?: boolean;
    storeCategoryRequest?: NewEdenStoreRequest | null;
    onShowOmegaOffers?: () => void;
    onShowMultipleTraining?: () => void;
    onShowStoreProduct?: (typeID: number) => void;
    onToggleStore?: () => void;
    onBuyPlex?: () => void;
    onShowPlexOffers?: () => void;
    // R107 — the full pilot roster (every session, not just the active one).
    // Optional and forwarded only to the Bot Manager panel, which is the only
    // one that needs to see pilots beyond its own store/flow.
    sessions?: readonly Session[];
    /**
     * Make another pilot the active cockpit. Forwarded to the global windows,
     * a roster of pilots among them, whose rows
     * are ABOUT a pilot you are not currently flying.
     */
    onGoToPilot?: (sessionID: string) => void;
    onShowConvoys?: () => void;
    onShowSystem?: (systemID: number) => void;
    onShowMapBrowser?: (systemID: number) => void;
    onViewPlanet?: (planetID: number) => void;
    onAccessCustoms?: (planetID: number) => void;
    viewingPlanetID?: number | null;
    moonRefinery?: MoonRefinery | null;
    schedulableRefineryID?: number | null;
    onOpenRefinerySchedule?: (structureID: number) => Promise<void>;
    autoMoonMiner?: AutoMoonMiner | null;
    moonMaterialBay?: MoonMaterialBay | null;
    metenoxTransfer?: { structureID: number; shipID: number } | null;
    metenoxControl?: { miner: AutoMoonMiner; previousShipID: number | null } | null;
    onLeaveMetenox?: () => Promise<void>;
    onReprocess?: (itemIDs: readonly number[]) => void;
    reprocessingInput?: readonly number[] | null;
    onReprocessingInputTaken?: () => void;
    onIndustryBrowserCollapse?: (collapsed: boolean) => void;
  } = $props();
  /** On the play page, whose windows are laid out as the client's. */
  const retail = getContext("retailChrome") === true;

  // svelte-ignore state_referenced_locally
  const flight = store.flight;
  // svelte-ignore state_referenced_locally
  const stationSlice = store.station;
  let modelRevision = $state(0);
  // svelte-ignore state_referenced_locally
  const memberDetails = flow.memberDetailsShown;
  // svelte-ignore state_referenced_locally
  const medalDesigner = flow.medalDesignerShown;

  /**
   * Whether the pilot is docked, from the AUTHORITATIVE flag.
   *
   * ⚠ THE "Inventory & Ship" WINDOW IS THE STATION PANEL NOW, in both states —
   * one component, told where it is. It replaced `InventoryShip.svelte`, which
   * drew the Ship Hangar, Item Hangar and Corporate Hangar tabs while flying:
   * three places a pilot in space cannot reach, showing whatever the last
   * docked read had left in the store.
   */
  const isDocked = $derived(deriveDocked($flight.status, $stationSlice.online));

  /**
   * A global window's body, when `tab` is one (globalWindowViews.ts). On the
   * desktop these float on App's layer and never reach this host; a phone has no
   * floating layer, so here a global tab is a panel like any other.
   *
   * ⚠ NOT THE MOUNTED PILOT'S. Each is about every pilot and is given neither
   * this pilot's store nor its flow: the Bot Manager and plugin windows read
   * each session's own store, the PI board reads through throwaway sign-ins,
   * and an industry plan spans every signed-in pilot's blueprints.
   */
  const GlobalView = $derived(globalWindowView(tab));
  const vaultStoreActions = $derived({ omega: onShowOmegaOffers, training: onShowMultipleTraining,
    store: onToggleStore, buy: onOpen && (() => onOpen?.("plexCheckout")) });

  async function openInventoryFilterLink(url: string) {
    if (await flow.followInventoryFilterLink(url)) onOpen?.("inventory");
  }
</script>

<!-- One panel's failure is that panel's failure: a boundary per host keeps a
     broken Market from taking the Overview, the HUD and the character bar down
     with it, and names the panel in the report (see ErrorBoundary.svelte). -->
<ErrorBoundary name={tabLabel(tab)}>
{#if GlobalView}
  <GlobalView {sessions} onOpen={(id, sid) => onOpen?.(id, sid)} {onGoToPilot} />
{:else if tab === "inventory"}
  <StationPanel {store} {flow} {isDocked} {onClose} {onReprocess} {inventoryVaultRequested}
    onCreateContract={onOpen ? (items) => { askContractItems(items); onOpen?.("createContract"); } : null}
    {vaultStoreActions} />
{:else if tab === "fitting"}
  <Fitting {store} {flow} showInventory={() => onOpen?.("inventory")} {openParagonHub} />
{:else if tab === "fittingManagement"}
  <FittingManagement {store} {flow} />
{:else if tab === "provisioning"}
  <ProvisioningPanel {store} {flow} />
{:else if tab === "industry"}
  <Industry {store} {flow} showAgents={onOpen ? () => onOpen?.("agents") : undefined} onBrowserCollapse={onIndustryBrowserCollapse} onOpenInventory={onOpen ? () => onOpen?.("inventory") : undefined}
    onCreateContract={onOpen ? (items) => { askContractItems(items); onOpen?.("createContract"); } : null} />
{:else if tab === "academyShips"}
  <AcademyShips {store} {flow} openShipTree={onOpen ? () => { shipTreeSelection(flow).set(AIR_FACTION); onOpen?.("shipTree"); } : undefined} />
{:else if tab === "shipTree"}
  <ShipTree {store} {flow} />
{:else if tab === "market" && retail}
  <RegionalMarket {store} {flow} {onToggleStore} {onShowSystem} {onShowMapBrowser} {onOpenStructureProfile}
    onOpenOrders={onOpen ? () => onOpen?.("marketOrders") : undefined} onOpenIndustry={onOpen ? () => onOpen?.("industry") : undefined}
    onBuyPlex={onBuyPlex ?? (onOpen ? () => onOpen?.("plexCheckout") : undefined)} />
{:else if tab === "market"}
  <Market {store} {flow} onOpenIndustry={onOpen ? () => onOpen?.("industry") : undefined} />
{:else if tab === "marketOrders" && retail}
  <MarketOrdersWindow {store} {flow} {onShowSystem} {onShowMapBrowser} {onOpenStructureProfile} />
{:else if tab === "marketOrders"}
  <Market {store} {flow} ordersOnly {onShowSystem} {onShowMapBrowser} {onOpenStructureProfile}
    onOpenIndustry={onOpen ? () => onOpen?.("industry") : undefined} />
{:else if tab === "activity"}
  <Activity {store} {flow} showMail={() => onOpen?.("mail")} openApplications={() => { flow.requestCorporationApplications(); onOpen?.("corporation"); }} />
{:else if tab === "fleet"}
  <FleetCenter {store} {flow} {onFleetBroadcast} {fleetRosterFlat} openWatchlist={onOpen ? () => onOpen?.("watchlist") : undefined}
    openComposition={onOpen ? () => onOpen?.("fleetComposition") : undefined}
    openAdvert={onOpen ? () => onOpen?.("fleetAdvertEditor") : undefined} />
{:else if tab === "fleetComposition"}
  <FleetComposition {store} {flow} openWatchlist={onOpen ? () => onOpen?.("watchlist") : undefined} />
{:else if tab === "fleetBroadcastSettings"}
  <FleetBroadcastSettings {store} {flow} />
{:else if tab === "fleetAdvertEditor"}
  <AgencyFleetUpRegisterPage {store} {flow} fleetOnly onShow={() => onClose?.()} />
{:else if tab === "fleetJoinRequests"}
  <FleetJoinRequests {store} {flow} />
{:else if tab === "fleetSetupSave"}
  <FleetSetupSave {store} {flow} onClose={() => onClose?.()} />
{:else if tab === "fleetSetupList"}
  <FleetSetupList {store} {flow} />
{:else if tab === "scanner"}
  <Scanner {store} {flow} />
{:else if tab === "moonScan"}
  <MoonScanner {store} {flow} {onClose} />
{:else if tab === "miningScan"}
  <MiningScanResults {store} {flow} />
{:else if tab === "miningLedger"}
  <MiningLedger {store} {flow} {onShowSystem} openMail={onOpen ? () => onOpen?.("mail") : undefined}
    openWatchlist={onOpen ? () => onOpen?.("watchlist") : undefined} />
{:else if tab === "moonMining"}
  {#if moonRefinery && $flight.status?.docked && $flight.status.shipID === moonRefinery.id
    && $flight.status.structureID === moonRefinery.id}
    {#key moonRefinery.id}
      <MoonMining {store} {flow} refinery={moonRefinery} />
    {/key}
  {/if}
{:else if tab === "autoMoonMiner"}
  {#if autoMoonMiner}
    {#key autoMoonMiner.id}<AutoMoonMinerPanel {store} {flow} miner={autoMoonMiner} />{/key}
  {/if}
{:else if tab === "moonMaterialBay"}
  {#if moonMaterialBay}
    {#key moonMaterialBay}<MoonMaterialBayPanel {store} {flow} initial={moonMaterialBay} />{/key}
  {/if}
{:else if tab === "metenoxTransfer"}
  {#if metenoxTransfer && onClose}
    {#key `${metenoxTransfer.shipID}:${metenoxTransfer.structureID}`}
      <MetenoxTransfer {store} {flow} structureID={metenoxTransfer.structureID} shipID={metenoxTransfer.shipID} {onClose} />
    {/key}
  {/if}
{:else if tab === "metenoxFuel"}
  {#if metenoxControl && onLeaveMetenox}
    {#key metenoxControl.miner.id}
      <MetenoxFuelBay {store} {flow} miner={metenoxControl.miner} previousShipID={metenoxControl.previousShipID} onLeave={onLeaveMetenox} />
    {/key}
  {/if}
{:else if tab === "structureBrowser"}
  <StructureBrowser {store} {flow} {schedulableRefineryID} {onOpenRefinerySchedule} {onShowSystem} {onShowMapBrowser} {registerBeforeClose}
    {structureProfileRequest} {onStructureProfileRequestTaken}
    onManageAccessGroups={onOpen ? () => onOpen?.("accessGroups") : undefined} />
{:else if tab === "accessGroups"}
  <AccessLists {store} {flow} />
{:else if tab === "mail"}
  <!-- A skill plan link in a mail, followed (link.py handle_link): the Skills window opens on it. -->
  <Mail {store} {flow} {openInventoryFilterLink} openSkillPlanLink={(url) => { flow.openSkillPlanLink(url); onOpen?.("skills"); }} />
{:else if tab === "contacts"}
  <Contacts {store} {flow} showAgents={() => onOpen?.("agents")} openMail={() => onOpen?.("mail")} openWatchlist={() => onOpen?.("watchlist")} />
{:else if tab === "locations"}
  <Locations {store} {flow} />
{:else if tab === "contracts"}
  <Contracts {store} {flow} openCreateContract={onOpen ? () => onOpen?.("createContract") : undefined} />
{:else if tab === "createContract"}
  <CreateContract {store} {flow} {onClose} showCreated={onOpen ? () => onOpen?.("multiContractsWnd") : undefined} openIndustry={onOpen ? () => onOpen?.("industry") : undefined} />
{:else if tab === "multiContractsWnd"}
  <CreatedContracts {store} {flow} />
{:else if tab === "assets"}
  <PersonalAssets {store} {flow} />
{:else if tab === "agents"}
  <AgentsMissions {store} {flow} {onShowSystem} {onShowMapBrowser} />
{:else if tab === "paintTool"}
  <PaintToolWindow {store} {flow} {onClose} />
{:else if tab === "shipSkinr"}
  <ShipSkinrWindow {store} {flow} {registerBeforeClose} {paragonHubRequest} {onParagonHubRequestTaken} />
{:else if tab === "hyperNet"}
  <HyperNetWindow {store} {flow} {onShowStoreProduct} />
{:else if tab === "achievements"}
  <AchievementsWindow {store} {flow} />
{:else if tab === "locationSearch"}
  <LocationSearchWindow {store} {flow} {onShowSystem} {onShowMapBrowser} {onClose} />
{:else if tab === "searchResults"}
  <LocationSearchWindow {store} {flow} {onShowSystem} {onShowMapBrowser} {onClose} window="panel" />
{:else if tab === "jobBoard"}
  <JobBoardWindow {store} {flow} {onShowSystem} {onShowMapBrowser} openCorporation={() => onOpen?.("corporation")} showAgents={() => onOpen?.("agents")}
    openOmegaUpsell={() => onOpen?.("omegaUpsell")} />
{:else if tab === "journal"}
  <AgentJournal {store} {flow} openAgents={() => onOpen?.("agents")} />
{:else if tab === "mercenaryDens"}
  <MyMercenaryDens {store} {flow} {onShowSystem} {onShowMapBrowser} />
{:else if tab === "finder"}
  <AgencyWindow {store} {flow} {onShowConvoys} {onShowSystem} {onShowMapBrowser} showTravel={() => onOpen?.("travel")} onOpenTab={(tab) => onOpen?.(tab as never)} />
{:else if tab === "projectDiscovery"}
  <ProjectDiscoveryWindow {store} {flow} onRedeem={() => onOpen?.("redeem")} />
{:else if tab === "pvpFilamentEvents"}
  <PvpFilamentEvents {store} {flow} />
{:else if tab === "theatersOfWar"}
  <TheatersOfWar {store} {flow} {onShowConvoys} />
{:else if tab === "flight"}
  <Flight {store} {flow} />
{:else if tab === "mining"}
  <Mining {store} {flow} />
{:else if tab === "reprocessing" && isDocked}
  <ReprocessingPlant {store} {flow} inputItems={reprocessingInput} onInputTaken={onReprocessingInputTaken} {onClose} />
{:else if tab === "insurance" && isDocked}
  {@const placeID = $stationSlice.online?.structureID ?? $stationSlice.online?.stationID}
  {#if placeID}
    {#key placeID}<StationInsurance {store} {flow} {placeID} />{/key}
  {/if}
{:else if tab === "securityOffice" && isDocked}
  {@const stationID = $stationSlice.online?.stationID}
  {#if stationID}
    {#key stationID}<StationSecurityOffice {store} {flow} {stationID} />{/key}
  {/if}
{:else if tab === "characterRecustomization" && isDocked}
  {#key `${$stationSlice.online?.characterID}/${modelRevision}`}
    <StationCharacterRecustomization {store} {flow} {registerBeforeClose} onModelSaved={() => modelRevision++} />
  {/key}
{:else if tab === "lpStore" && isDocked}
  {@const stationID = $stationSlice.online?.stationID}
  {@const structureID = $stationSlice.online?.structureID}
  {@const placeID = structureID ?? stationID}
  {@const issuers = structureID ? (upwellLpIssuer === null ? [] : [upwellLpIssuer]) : npcStationLpIssuers($stationSlice.station, stationID)}
  {#if placeID && issuers.length}
    {#key placeID}<StationLpStores {store} {flow} {placeID} {issuers} stationID={stationID ?? null} />{/key}
  {/if}
{:else if tab === "drones"}
  <DronesPanel {store} {flow} />
{:else if tab === "shots"}
  <ShotsPanel {store} {flow} />
{:else if tab === "equipment"}
  <EquipmentPanel {store} {flow} />
{:else if tab === "skills"}
  <Skills {store} {flow} {onShowStoreProduct} />
{:else if tab === "planets"}
  <Planets {store} {flow} {onViewPlanet} {onAccessCustoms} {viewingPlanetID} />
{:else if tab === "travel"}
  <Travel {store} {flow} showRouteWindow={() => onOpen?.("routeWindow")} />
{:else if tab === "routeWindow"}
  <RouteWindow {store} {flow} />
{:else if tab === "missionTracker"}
  <MissionTracker {store} {flow} {onShowSystem} {onShowMapBrowser} showAgents={() => onOpen?.("agents")} />
{:else if tab === "bots"}
  <Bots {store} {flow} />
{:else if tab === "botBuilder"}
  <BotBuilder {store} {flow} />
{:else if tab === "wallet"}
  <Wallet {store} {flow} {onShowOmegaOffers} {onShowMultipleTraining}
    onBuyPlex={onOpen && (() => onOpen?.("plexCheckout"))} onOpenStore={onOpen && (() => onOpen?.("newEdenStore"))} />
{:else if tab === "corpWallet"}
  <CorpWallet {store} {flow} />
{:else if tab === "redeem"}
  <RedeemItems {store} {flow} />
{:else if tab === "loginRewards"}
  <LoginRewards {store} {flow} {onClose} onOpenRedeem={onOpen && (() => onOpen?.("redeem"))} onUpgrade={onShowOmegaOffers} />
{:else if tab === "characterSheet"}
  <CharacterSheet {store} {flow} expanded={characterSheetExpanded} onExpansionChange={onCharacterSheetExpansionChange}
    {vaultStoreActions} />
{:else if tab === "corporation"}
  {@const pilot = $stationSlice.online}
  {#key `${pilot?.characterID}:${pilot?.corporationID}:${pilot?.allianceID}:${pilot?.corpRole}`}
    <CorporationWindow {store} {flow} openMail={() => onOpen?.("mail")} openWatchlist={() => onOpen?.("watchlist")} openPaintTool={() => onOpen?.("paintTool")} />
  {/key}
{:else if tab === "memberDetails"}
  {#key $memberDetails?.characterID}<CorporationMemberDetails {store} {flow} {onClose} />{/key}
{:else if tab === "medalDesigner"}
  {#key $medalDesigner?.instance}<CorporationMedalDesigner {store} {flow} {onClose} />{/key}
{:else if tab === "watchlist"}
  <Watchlist {store} {flow} />
{:else if tab === "settings"}
  <Settings {store} {flow} />
{:else if tab === "log"}
  <!--
    ⚠ THIS BRANCH WAS MISSING, AND NOTHING SAID SO. `NoticeLog` was imported
    here and never rendered, so the Neocom's "Log" fell through to the `{:else}`
    below and told the player the panel no longer existed. `panelHost.test.ts`
    now walks every tab in `tabs.ts` against this chain so the next one cannot
    hide the same way.
  -->
  <NoticeLog {store} {flow} />
{:else if tab === "calculator"}
  <Calculator />
{:else if tab === "pointerWindow"}
  <PointerWindow {store} {flow} />
{:else if tab === "help"}
  <Help {store} {flow} showChat={() => onOpen?.("chat")} />
{:else if tab === "auraGuidance"}
  <AuraGuidance {store} {flow} />
{:else if tab === "newEdenStore"}
  <NewEdenStore {store} {flow} categoryRequest={storeCategoryRequest} onBuyPlex={onOpen && (() => onOpen?.("plexCheckout"))}
    openParagonHub={openParagonHub ? () => { onClose?.(); openParagonHub?.(); } : undefined} />
{:else if tab === "plexCheckout"}
  <PlexCheckout {store} {flow} onShowStore={onShowPlexOffers} onOpenVault={onOpen && (() => onOpen?.("plexVault"))} />
{:else if tab === "omegaUpsell"}
  <OmegaUpsell {store} {onShowOmegaOffers} />
{:else if tab === "notepad"}
  <Notepad {store} {flow} />
{:else if tab === "calendar"}
  <CalendarWindow {store} {flow} />
{:else if tab === "chat"}
  <!-- A skill plan link in a message, followed (link.py handle_link): the Skills window opens on it. -->
  <Chat {store} {flow} unread={chatUnread} {openInventoryFilterLink} openChannels={onOpen ? () => onOpen?.("channels") : undefined}
    openSkillPlanLink={(url) => { flow.openSkillPlanLink(url); onOpen?.("skills"); }} />
{:else if tab === "channels"}
    <ChatChannels {store} {flow} showChat={() => onOpen?.("chat")} />
{:else if tab === "compare"}
  <TypeCompare {store} {flow} />
{:else}
  <!-- Every tab in `tabs.ts` is named above; this is the arm for a `TabID` that
       does not exist yet, and it says so rather than guessing. -->
  <p class="empty">There is no panel called {tab} yet.</p>
{/if}
</ErrorBoundary>
