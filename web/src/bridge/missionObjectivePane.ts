// The agent window's right-hand pane: a mission's objectives, laid out as the retail client lays them out.
//
// agentDialogueUtil.GetMissionObjectiveHTML (282 to 407) writes the pane as HTML, in this order:
//
//   a warning, when the mission matters to standings
//   the heading: the mission's name with "Objectives", "Objectives Complete" or "Objectives Failed"
//   a line of overview
//   each objective (_ProcessObjectiveEntry, 30 to 97): a transport's pickup, dropoff and cargo; where
//     to bring a thing and what; whom to report to and where
//   each dungeon (_ProcessDungeonData, 100 to 154): its heading, the agent's words for it or the stock
//     ones, struck through with what became of it once it is over, and its place
//   granted items, rewards, bonus rewards, collateral, and a heading and text of the mission's own
//
// This lays the same things out in the same order as blocks of plain text, each row with the mark the
// client draws beside it: done (its tick), open (its circle) or failed (its cross). The words are the
// client's, read from its install at run time (the words store). A block whose words are not to hand is
// left out, and the page shows only what it can say.
//

import { formatTemplate, LIST_DELIMITER, plainText, QUANTITY_AND_ITEM, type TemplateArguments, type TypedContext } from "./clientWords.ts";
import { AGENT_MISSION_STATE_FAILED, TYPE_CREDITS, cargoVolumeArgument, objectivesHeading, type MissionCargo, type MissionItem, type MissionLocation, type MissionMessage, type MissionObjective, type MissionObjectives } from "./missionObjectives.ts";
import { INTERVAL_WORD_LABELS, intervalWriters } from "./timeInterval.ts";
import { LOCATION_WORD_LABELS, missionLocationLink, wrapLocation, wrapLocationRuns } from "./locationWrapper.ts";
import { labelEscaped } from "./labelMarkup.ts";
import { blueprintShowInfoUrl } from "./showInfoLink.ts";
import type { NameKind } from "../store/names.ts";

const FOLDER = "UI/Agents/StandardMission/";
const TYPE_LOYALTY_POINTS = 29247;
const TYPE_RESEARCH = 3403;
const ISK_REWARD_ICON = "res:/ui/texture/icons/6_64_3.png";
/** inventorycommon.const.typeLoyaltyPointsHeraldry: a heraldry agent's loyalty points. */
const TYPE_LOYALTY_POINTS_HERALDRY = 73277;
/** appConst.corpDivisionHeraldry. */
const DIVISION_HERALDRY = 37;
export const PANE_LABELS = Object.freeze({
  importantStandings: `${FOLDER}ImportantStandingsWarning`,
  /** Each takes missionName. */
  heading: Object.freeze({ open: `${FOLDER}MissionObjectives`, complete: `${FOLDER}MissionObjectivesComplete`, failed: `${FOLDER}MissionObjectivesFailed` }),
  overview: `${FOLDER}OverviewAndObjectivesBlurb`,
  /** Takes agentID. */
  reportToAgent: `${FOLDER}ObjectiveReportToAgent`,
  agentLocation: `${FOLDER}AgentLocation`,
  transportHeader: `${FOLDER}TransportObjectiveHeader`,
  transportBlurb: `${FOLDER}TransportBlurb`,
  transportPickup: `${FOLDER}TransportPickupLocation`,
  transportDropOff: `${FOLDER}TransportDropOffLocation`,
  transportCargo: `${FOLDER}TransportCargo`,
  fetchHeader: `${FOLDER}FetchObjectiveHeader`,
  fetchBlurb: `${FOLDER}FetchObjectiveBlurb`,
  fetchDropOff: `${FOLDER}FetchObjectiveDropOffLocation`,
  fetchItem: `${FOLDER}FetchObjectiveItem`,
  /** Takes cargoDescription and size. */
  cargoWithSize: `${FOLDER}CargoDescriptionWithSize`,
  objectiveHeader: `${FOLDER}ObjectiveHeader`,
  optionalHeader: `${FOLDER}OptionalObjectiveHeader`,
  dungeonBody: `${FOLDER}DungeonObjectiveBody`,
  optionalBody: `${FOLDER}OptionalObjectiveBody`,
  dungeonCompleted: `${FOLDER}DungeonObjectiveCompleted`,
  dungeonFailed: `${FOLDER}DungeonObjectiveFailed`,
  objectiveLocation: `${FOLDER}ObjectiveLocation`,
  normalShipRestrictions: `${FOLDER}DungeonObjectiveNormalRestrictions`,
  specialShipRestrictions: `${FOLDER}DungeonObjectiveSpecialRestrictions`,
  grantedItems: `${FOLDER}GrantedItems`,
  grantedDetail: `${FOLDER}GrantedItemDetail`,
  grantedDetailAccepted: `${FOLDER}AcceptedGrantedItemDetail`,
  /** Takes agentID. */
  referral: `${FOLDER}MissionReferral`,
  rewardsTitle: `${FOLDER}RewardsTitle`,
  rewardsHeader: `${FOLDER}RewardsHeader`,
  /** Takes lpAmount. */
  loyaltyPoints: `${FOLDER}NumLoyaltyPoints`,
  /** Takes rpAmount. */
  researchPoints: `${FOLDER}NumResearchPoints`,
  bonusTitle: `${FOLDER}BonusRewardsTitle`,
  /** Takes timeRemaining, the game's time left. */
  bonusHeader: `${FOLDER}BonusRewardsHeader`,
  bonusPassed: `${FOLDER}BonusTimePassed`,
  /** The reduced-payouts banner (high security, an ISK reward): the title, and the body taking taxPercent. */
  reducedPayoutsTitle: `${FOLDER}ReducedPayoutsBannerTitle`,
  reducedPayouts: `${FOLDER}ReducedPayoutsBanner`,
  collateralTitle: `${FOLDER}CollateralTitle`,
  collateralHeader: `${FOLDER}CollateralHeader`,
  /** FmtISK: takes amount. */
  isk: "UI/Util/FmtIsk",
  wholeIsk: "UI/Util/FmtIskNoDecimal",
  /** A ship in space to go to: takes typeID and locationID. */
  itemLocation: "UI/Agents/Items/ItemLocation",
  quantityAndItem: QUANTITY_AND_ITEM,
  /** GetSecurityWarning's three warnings. */
  routeWarnings: { notFound: "UI/Agents/Dialogue/AutopilotRouteNotFound", lowSec: "UI/Agents/Dialogue/AutopilotRouteLowSecWarning", highSec: "UI/Agents/Dialogue/AutopilotRouteHighSecWarning" },
  /** _ProcessTypeAndQuantity's properties after an item's name: specific items, a blueprint's runs, copy or original, levels. */
  specificItems: "UI/Agents/Items/SpecificItems",
  /** Takes runsRemaining. */
  blueprintMultirun: "UI/Agents/Items/BlueprintInfoMultirun",
  blueprintSingleRun: "UI/Agents/Items/BlueprintInfoSingleRun",
  blueprintCopy: "UI/Agents/Items/BlueprintInfoCopy",
  blueprintOriginal: "UI/Agents/Items/BlueprintInfoOriginal",
  /** Takes materialLevel. */
  blueprintMaterialLevel: "UI/Agents/Items/BlueprintInfoMaterialLevel",
  /** Takes productivityLevel. */
  blueprintProductivityLevel: "UI/Agents/Items/ProductivityLevel",
  /** Takes itemAndQuantity and propertyList. */
  itemAndProperties: "UI/Agents/Items/NumItemsAndProperties",
  listDelimiter: LIST_DELIMITER,
  fittedRestrictions: `${FOLDER}DungeonObjectiveSpecialFittingRestrictions`,
});

/** Every label the pane may need, for asking the words store: its own, and those a bonus's time left is written with. */
export const PANE_WORD_LABELS: readonly string[] = [...new Set([
  ...Object.values(PANE_LABELS).flatMap((label) => (typeof label === "string" ? [label] : Object.values(label))),
  ...INTERVAL_WORD_LABELS,
  ...LOCATION_WORD_LABELS,
])];

/** The mark the client draws beside a row: its tick, its circle, or its cross. */
export type PaneMark = "done" | "open" | "failed";

export interface PaneRow {
  readonly mark: PaneMark | null;
  readonly label: string | null;
  readonly text: string;
  readonly info?: { readonly typeID: number; readonly itemID?: number; readonly blueprintURL?: string };
  readonly icon?: string;
}

export interface PaneBlock {
  readonly kind: "warning" | "heading" | "overview" | "objective" | "items" | "notice";
  /** A notice's icon (res: path), drawn at 16 px before its text. */
  readonly icon?: string;
  /** The heading's state, for its colour. */
  readonly state?: "open" | "complete" | "failed";
  /** A mission a game master finished by hand (the client says so above the heading). */
  readonly cheated?: boolean;
  readonly title: string | null;
  readonly text: string | null;
  /** A dungeon that is over: its words are struck through, and this says what became of it. */
  readonly outcome?: string | null;
  readonly rows: readonly PaneRow[];
  readonly dungeonID?: number | null;
  readonly shipRestrictions?: { readonly dungeonID: number; readonly special: boolean };
  /** The objective a block is for, so the page can put its own controls beside it. */
  readonly objective?: MissionObjective;
}

export interface PaneContext {
  readonly templates: Readonly<Record<string, string | null | undefined>>;
  /** Keep formatted mission labels and add links for the Journal article. */
  readonly rich?: boolean;
  readonly nameOf: (kind: NameKind, id: number) => string;
  readonly localizedStation?: (id: number) => string | null;
  readonly importantItemName?: TypedContext["importantItemName"];
  /** session.locationid: the station the pilot is docked in, or the solar system it is flying in. */
  readonly locationID: number | null;
  /** A mission's name from its message's number, as the client's GetByMessageID gives it; null when it cannot be had. */
  readonly messageText: (messageID: number) => string | null;
  /** What an agent says of a dungeon, as agents.py ProcessMessage fills it; null when it cannot be had. */
  readonly say: (message: MissionMessage) => string | null;
  /** The security a solar system was made with; null when it is not known. */
  readonly securityOf: (solarSystemID: number) => number | null;
  /** The pilot's own security status as crimewatchSvc keeps it, asked only where a warning turns on it; null while not known. */
  readonly ownSecurityStatus?: () => number | null;
  /** The mission's agent as agents.GetAgentByID has it (its type and its station's system); null or absent while not known. */
  readonly agent?: { readonly agentTypeID: number | null; readonly solarSystemID?: number | null; readonly divisionID?: number | null } | null;
  /** GetSecurityWarning's label for the route to the mission's locations (flow.missionRouteWarning); null or absent for none. */
  readonly routeWarning?: string | null;
}

/** appConst.agentTypeCareerAgent. */
const AGENT_TYPE_CAREER = 12;
/** security.common.const.AGENT_MISSION_SECURITY_TAX_RATE. */
const AGENT_MISSION_SECURITY_TAX_RATE = 0.2;
/** GetIconFile(27413). */
const REDUCED_PAYOUTS_ICON = "res:/ui/Texture/classes/Menu/Icons/info_glyph.png";

/** The names the pane will ask for, so the page can fetch them before it is drawn. */
export function paneNameRefs(objectives: MissionObjectives): Array<{ kind: NameKind; id: number }> {
  const refs: Array<{ kind: NameKind; id: number }> = [];
  const place = (location: MissionLocation | null): void => {
    if (location?.locationID) {
      const kind = placeKind(location.locationID);
      refs.push({ kind, id: location.locationID });
      if (kind === "station") refs.push({ kind: "localizedStation", id: location.locationID });
    }
    if (location?.shipTypeID) refs.push({ kind: "type", id: location.shipTypeID });
  };
  const owner = (id: number | null): void => {
    if (id) refs.push({ kind: "owner", id });
  };
  const thing = (typeID: number | null): void => {
    if (typeID && typeID !== TYPE_CREDITS) refs.push(isCharacter(typeID) ? { kind: "owner", id: typeID } : { kind: "type", id: typeID });
  };
  for (const objective of objectives.objectives) {
    if (objective.kind === "agent") {
      owner(objective.agentID);
      place(objective.location);
    } else if (objective.kind === "transport") {
      place(objective.pickup);
      place(objective.dropoff);
      owner(objective.pickupOwnerID);
      owner(objective.dropoffOwnerID);
      thing(objective.cargo?.typeID ?? null);
    } else {
      place(objective.dropoff);
      owner(objective.dropoffOwnerID);
      thing(objective.cargo?.typeID ?? null);
    }
  }
  for (const dungeon of objectives.dungeons) {
    place(dungeon.location);
    owner(dungeon.ownerID);
  }
  for (const item of [...objectives.agentGift, ...objectives.normalRewards, ...objectives.bonusRewards, ...objectives.collateral]) thing(item.typeID);
  if (objectives.loyaltyPoints > 0) { thing(TYPE_LOYALTY_POINTS); thing(TYPE_LOYALTY_POINTS_HERALDRY); }
  if (objectives.researchPoints > 0) thing(TYPE_RESEARCH);
  return refs;
}

/** Objective messages that use the agent's mission keywords. */
export function paneMessages(objectives: MissionObjectives): MissionMessage[] {
  const messages = objectives.dungeons.flatMap(dungeon => dungeon.briefingMessage ? [dungeon.briefingMessage] : []);
  const extra = objectives.missionExtra;
  if (extra && "header" in extra) messages.push(extra.header, extra.body);
  return messages;
}

/** The numbers of the messages the pane will ask for outside its parameterized messages. */
export function paneMessageIDs(objectives: MissionObjectives): number[] {
  const extra = objectives.missionExtra;
  const ids = extra && "headerID" in extra ? [extra.headerID, extra.bodyID] : [];
  return [objectives.missionTitleID, ...ids]
    .filter((id): id is number => id != null && id > 0);
}

function placeKind(id: number): NameKind {
  if (id >= 30_000_000 && id < 40_000_000) return "system";
  if (id >= 60_000_000 && id < 64_000_000) return "station";
  return "structure";
}

/** idCheckers.IsCharacter, for what the server sends here: an agent, or a capsuleer. */
const isCharacter = (id: number): boolean => (id >= 3_000_000 && id < 4_000_000) || (id >= 90_000_000 && id < 98_000_000) || (id >= 2_100_000_000 && id < 2_147_483_647);

/**
 * The pane for these objectives, or [] when its heading cannot be said (the client's words are not to
 * hand): a pane with no heading would be rows about nothing.
 */
export function objectivePane(objectives: MissionObjectives, context: PaneContext): PaneBlock[] {
  const words = (label: string, args: TemplateArguments = {}): string | null => {
    const template = context.templates[label];
    if (typeof template !== "string") return null;
    const formatted = formatTemplate(template, args, { nameOf: context.nameOf, importantItemName: context.importantItemName, ...writers });
    return context.rich ? formatted : plainText(formatted);
  };
  const writers = intervalWriters(context.templates);
  const blocks: PaneBlock[] = [];

  const state = objectivesHeading(objectives);
  const missionName = objectives.missionTitle ?? (objectives.missionTitleID === null ? null : context.messageText(objectives.missionTitleID));
  const heading = missionName === null ? null : words(PANE_LABELS.heading[state], { missionName });
  if (heading === null) {
    return [];
  }
  if (objectives.importantStandings) {
    const warning = words(PANE_LABELS.importantStandings);
    if (warning !== null) blocks.push({ kind: "warning", title: null, text: warning, rows: [] });
  }
  blocks.push({ kind: "heading", state, cheated: objectives.completionStatus === 2, title: heading, text: null, rows: [] });
  const overview = words(PANE_LABELS.overview);
  if (overview !== null) blocks.push({ kind: "overview", title: null, text: overview, rows: [] });

  // LocationWrapper: a ship in space to go to is worded by its type; anything else by its own name. Either
  // way with its system's security rating before it, and a warning after it where that is low.
  const placeText = (location: MissionLocation | null): string | null => {
    if (location === null || location.locationID === null) return null;
    const ship = location.shipTypeID === null ? null : words(PANE_LABELS.itemLocation, { typeID: location.shipTypeID, locationID: location.locationID });
    const kind = placeKind(location.locationID);
    const plainName = context.nameOf(kind, location.locationID);
    const localName = ship === null && kind === "station" ? context.localizedStation?.(location.locationID) : null;
    const name = ship ?? (localName ? localName + "*" : plainName);
    if (!context.rich) return wrapLocation(name, location.solarsystemID, context.templates, context.securityOf, context.ownSecurityStatus);
    const link = name ? missionLocationLink(location) : null;
    const runs = wrapLocationRuns(name, location.solarsystemID, context.templates, context.securityOf, context.ownSecurityStatus, link);
    return (runs ?? [{ text: name, link: link ?? undefined }]).map(run => {
      const text = labelEscaped(run.text);
      if (run.link && link) {
        const hint = labelEscaped(plainName.replaceAll('"', "'"));
        const linked = localName && hint ? `<localized hint="${hint}">${text}</localized>` : text;
        return `<url=${link.url}>${linked}</url>`;
      }
      const rgb = run.color?.match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1);
      const hex = rgb?.map(byte => Number(byte).toString(16).padStart(2, "0")).join("") ?? run.color?.slice(1);
      if (hex) return `<color=0xff${hex}>${text}</color>`;
      return text;
    }).join("");
  };
  const cargoText = (cargo: MissionCargo | null): string | null => {
    if (cargo === null || cargo.typeID === null) return null;
    const text = words(PANE_LABELS.quantityAndItem, { quantity: cargo.quantity ?? 0, item: cargo.typeID });
    if (text === null) return null;
    const size = cargoVolumeArgument(cargo);
    return size === null ? text : words(PANE_LABELS.cargoWithSize, { cargoDescription: text, size }) ?? text;
  };
  const ownerInfo = (id: number | null): PaneRow["info"] => {
    if (!context.rich || !id) return undefined;
    if (isCharacter(id)) return { typeID: 1377, itemID: id };
    if (id >= 500_000 && id < 1_000_000) return { typeID: 30, itemID: id };
    if ((id >= 1_000_000 && id < 2_000_000) || (id >= 98_000_000 && id < 99_000_000)) return { typeID: 2, itemID: id };
    return undefined;
  };
  const itemInfo = (typeID: number | null | undefined): PaneRow["info"] =>
    !context.rich || !typeID || typeID === TYPE_CREDITS ? undefined
      : isCharacter(typeID) ? ownerInfo(typeID) : { typeID };
  const row = (mark: PaneMark | null, label: string, text: string | null, info?: PaneRow["info"]): PaneRow[] =>
    text === null ? [] : [{ mark, label: words(label), text, ...(info ? { info } : {}) }];
  const at = (location: MissionLocation | null): boolean => location !== null && location.locationID !== null && location.locationID === context.locationID;
  const marked = (done: boolean): PaneMark => (done ? "done" : "open");

  for (const objective of objectives.objectives) {
    if (objective.kind === "agent") {
      const title = objective.agentID === null ? null : words(PANE_LABELS.reportToAgent, { agentID: objective.agentID });
      if (title !== null) blocks.push({ kind: "objective", title, text: null, rows: row(null, PANE_LABELS.agentLocation, placeText(objective.location), ownerInfo(objective.agentID)), objective });
    } else if (objective.kind === "transport") {
      const hasCargo = objective.cargo?.hasCargo === true;
      const atPickup = at(objective.pickup);
      blocks.push({
        kind: "objective",
        title: words(PANE_LABELS.transportHeader),
        text: words(PANE_LABELS.transportBlurb),
        rows: [
          ...row(marked(atPickup || hasCargo), PANE_LABELS.transportPickup, placeText(objective.pickup), ownerInfo(objective.pickupOwnerID)),
          ...row(marked(at(objective.dropoff) && (atPickup || hasCargo)), PANE_LABELS.transportDropOff, placeText(objective.dropoff), ownerInfo(objective.dropoffOwnerID)),
          ...row(marked(hasCargo), PANE_LABELS.transportCargo, cargoText(objective.cargo), itemInfo(objective.cargo?.typeID)),
        ],
        objective,
      });
    } else {
      // With nowhere named, the client shows whom to bring it to.
      const where = placeText(objective.dropoff) ?? (objective.dropoffOwnerID === null ? null : context.nameOf("owner", objective.dropoffOwnerID));
      blocks.push({
        kind: "objective",
        title: words(PANE_LABELS.fetchHeader),
        text: words(PANE_LABELS.fetchBlurb),
        rows: [
          ...row(marked(at(objective.dropoff)), PANE_LABELS.fetchDropOff, where, ownerInfo(objective.dropoffOwnerID)),
          ...row(marked(objective.cargo?.hasCargo === true), PANE_LABELS.fetchItem, cargoText(objective.cargo), itemInfo(objective.cargo?.typeID)),
        ],
        objective,
      });
    }
  }

  const failed = objectives.missionState === AGENT_MISSION_STATE_FAILED;
  for (const dungeon of objectives.dungeons) {
    // A failed mission's dungeons are failed, whatever they say of themselves.
    const completionStatus = failed ? 0 : dungeon.completionStatus;
    const objectiveCompleted = failed ? 0 : dungeon.objectiveCompleted;
    const stock = words(dungeon.optional ? PANE_LABELS.optionalBody : PANE_LABELS.dungeonBody);
    const body = dungeon.briefingMessage === null ? stock : context.say(dungeon.briefingMessage) ?? stock;
    const shipRestrictions = context.rich && dungeon.shipRestrictions !== null && dungeon.dungeonID !== null && dungeon.dungeonID > 0
      ? { dungeonID: dungeon.dungeonID, special: dungeon.shipRestrictions === 1 } : null;
    blocks.push({
      kind: "objective",
      title: words(dungeon.optional ? PANE_LABELS.optionalHeader : PANE_LABELS.objectiveHeader),
      text: body,
      ...(context.rich ? { dungeonID: dungeon.dungeonID } : {}),
      outcome: completionStatus === null ? null : words(completionStatus === 1 ? PANE_LABELS.dungeonCompleted : PANE_LABELS.dungeonFailed),
      rows: row(objectiveCompleted === null ? "open" : objectiveCompleted === 1 ? "done" : "failed", PANE_LABELS.objectiveLocation, placeText(dungeon.location), ownerInfo(dungeon.ownerID)),
      ...(shipRestrictions ? { shipRestrictions } : {}),
    });
  }

  // _ProcessTypeAndQuantity: ISK as the client writes an amount of it; anything else as so many of an item.
  const itemText = (item: MissionItem): string | null => {
    if (item.typeID === null) return null;
    if (item.typeID === TYPE_CREDITS) {
      const args = { amount: item.quantity };
      return (context.rich ? words(PANE_LABELS.wholeIsk, args) : null) ?? words(PANE_LABELS.isk, args);
    }
    if (isCharacter(item.typeID)) return words(PANE_LABELS.referral, { agentID: item.typeID });
    const itemAndQuantity = words(PANE_LABELS.quantityAndItem, { quantity: item.quantity, item: item.typeID });
    // _ProcessTypeAndQuantity 246 to 279: with extra, a specific item or a blueprint's properties follow the name,
    // FormatGenericList-joined (ListGenericDelimiter, no conjunction) into NumItemsAndProperties.
    const blueprint = item.blueprintInfo ?? null;
    if (itemAndQuantity === null || (!item.specificItem && blueprint === null)) return itemAndQuantity;
    const props: (string | null)[] = [];
    if (item.specificItem) props.push(words(PANE_LABELS.specificItems));
    if (blueprint !== null) {
      if (blueprint.runs > 1) props.push(words(PANE_LABELS.blueprintMultirun, { runsRemaining: blueprint.runs }));
      else if (blueprint.runs === 1) props.push(words(PANE_LABELS.blueprintSingleRun));
      props.push(words(blueprint.copy ? PANE_LABELS.blueprintCopy : PANE_LABELS.blueprintOriginal));
      if (blueprint.materialLevel) props.push(words(PANE_LABELS.blueprintMaterialLevel, { materialLevel: blueprint.materialLevel }));
      if (blueprint.productivityLevel) props.push(words(PANE_LABELS.blueprintProductivityLevel, { productivityLevel: blueprint.productivityLevel }));
    }
    const delimiter = context.templates[PANE_LABELS.listDelimiter];
    if (props.some((p) => p === null) || delimiter == null) return itemAndQuantity;
    return words(PANE_LABELS.itemAndProperties, { itemAndQuantity, propertyList: props.join(delimiter) }) ?? itemAndQuantity;
  };
  const reward = (item: MissionItem, label: string | null = null): PaneRow[] => {
    const text = itemText(item);
    const subject = itemInfo(item.typeID);
    const blueprint = item.blueprintInfo;
    const info = subject && blueprint ? { ...subject, blueprintURL: blueprintShowInfoUrl(subject.typeID,
      { ...blueprint, copy: blueprint.copy || blueprint.copyOmitted === true }) } : subject;
    const icon = context.rich && item.typeID === TYPE_CREDITS ? ISK_REWARD_ICON : null;
    return text === null ? [] : [{ mark: null, label, text, ...(info ? { info } : {}), ...(icon ? { icon } : {}) }];
  };
  const entries = (items: readonly MissionItem[]): PaneRow[] => items.flatMap(item => reward(item));
  const section = (title: string, detail: string | null, rows: PaneRow[]): void => {
    const said = words(title);
    if (said !== null && rows.length > 0) blocks.push({ kind: "items", title: said, text: detail, rows });
  };

  // GetMissionObjectiveHTML 322 to 324: the route warning, in red, after the objectives and before the items.
  const routeWarning = context.routeWarning ? words(context.routeWarning) : null;
  if (routeWarning !== null) blocks.push({ kind: "warning", title: null, text: routeWarning, rows: [] });

  const accepted = objectives.missionState === 2 || failed;
  section(PANE_LABELS.grantedItems, words(accepted ? PANE_LABELS.grantedDetailAccepted : PANE_LABELS.grantedDetail), entries(objectives.agentGift));

  const rewards = entries(objectives.normalRewards);
  if (objectives.loyaltyPoints > 0) {
    // _GetLoyaltyPointsDisplay 410 to 420: a heraldry agent's points are its own type, worded as a quantity of it.
    const heraldry = context.agent?.divisionID === DIVISION_HERALDRY;
    const lpType = heraldry ? TYPE_LOYALTY_POINTS_HERALDRY : TYPE_LOYALTY_POINTS;
    const text = heraldry
      ? words(PANE_LABELS.quantityAndItem, { quantity: objectives.loyaltyPoints, item: lpType })
      : words(PANE_LABELS.loyaltyPoints, { lpAmount: objectives.loyaltyPoints });
    if (text !== null) {
      const info = itemInfo(lpType);
      rewards.push({ mark: null, label: null, text, ...(info ? { info } : {}) });
    }
  }
  if (objectives.researchPoints > 0) {
    const rounded = Math.round(objectives.researchPoints);
    const text = words(PANE_LABELS.researchPoints, { rpAmount: context.rich ? { type: "float", value: rounded } : rounded });
    const info = itemInfo(TYPE_RESEARCH);
    if (text !== null) rewards.push({ mark: null, label: null, text, ...(info ? { info } : {}) });
  }
  section(PANE_LABELS.rewardsTitle, words(PANE_LABELS.rewardsHeader), rewards);

  // Each bonus under its own line: how long is left to earn it, or that the time has passed.
  const bonuses = objectives.bonusRewards.flatMap((bonus) => {
    const header = bonus.timeRemaining > 0n ? words(PANE_LABELS.bonusHeader, { timeRemaining: bonus.timeRemaining.toString() }) : words(PANE_LABELS.bonusPassed);
    return reward(bonus, header);
  });
  section(PANE_LABELS.bonusTitle, null, bonuses);

  // agentDialogueUtil.GetMissionObjectiveHTML 380 to 391: an agent other than a career agent whose system is of the
  // safe security class (SecurityClassFromLevel: 0.95 and above), where the rewards or the bonuses pay ISK, has a
  // banner after the bonuses - its title as a subheader, the info glyph and the tax in platinum grey.
  const agent = context.agent ?? null;
  const systemID = agent?.solarSystemID ?? null;
  if (agent && agent.agentTypeID !== null && agent.agentTypeID !== AGENT_TYPE_CAREER && systemID) {
    const security = context.securityOf(systemID);
    const pays = (item: MissionItem) => item.typeID === TYPE_CREDITS && Number(item.quantity) > 0;
    if (security !== null && security >= 0.95 && (objectives.normalRewards.some(pays) || objectives.bonusRewards.some(pays))) {
      const title = words(PANE_LABELS.reducedPayoutsTitle);
      const text = words(PANE_LABELS.reducedPayouts, { taxPercent: Math.round(AGENT_MISSION_SECURITY_TAX_RATE * 100) });
      if (title !== null && text !== null) blocks.push({ kind: "notice", title, text, rows: [], icon: REDUCED_PAYOUTS_ICON });
    }
  }

  section(PANE_LABELS.collateralTitle, words(PANE_LABELS.collateralHeader), entries(objectives.collateral));

  const extra = objectives.missionExtra;
  if (extra !== null) {
    const none = { label: null, parameters: null, text: null, contentID: objectives.contentID };
    const title = "header" in extra ? context.say(extra.header) :
      extra.headerID === null ? null : context.say({ ...none, messageID: extra.headerID });
    const text = "body" in extra ? context.say(extra.body) :
      extra.bodyID === null ? null : context.say({ ...none, messageID: extra.bodyID });
    if (title !== null && text !== null) blocks.push({ kind: "items", title, text, rows: [] });
  }
  return blocks;
}
