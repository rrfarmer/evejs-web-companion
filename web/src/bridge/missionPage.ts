// A mission's page, as the retail client's job board lays one out.
//
// The journal's "Read Details", and a double click on a mission's line, is agents.PopupMission
// (missionentry.py 70 to 79). With the job board on, which it is unless a server turns it off, that opens
// the mission there (agents.py 726, jobboard open_mission), and the old details window is never built.
//
// The page (jobboard/client/features/agent_missions/page.py, job.py) is made from three things:
//
//   the journal's line       the mission's state, whether it is important, when it expires
//   one read from the server GetMissionObjectiveInfo(ignoreLocateCheck=True) on the agent's object,
//                            turned into objectives and rewards by evemissions/client/mission.py
//   the client's own record  evemissions.client.data.get_mission: the message IDs of the name, the
//                            briefing, what the agent says on offering, and the extra information
//
// and is laid out in this order: the title and the state; when it expires; a warning when the mission
// matters to standings; the agent and its corporation; the briefing; the objectives; the ship the
// mission needs; the collateral, while it is an offer; what the agent hands over; the rewards and the
// bonus rewards; a banner about reduced rewards in high security; the extra information.
//
// The page uses the installed client's words and retains the original markup for mission descriptions.
//
// Not done: "Objectives Complete" as the state (the client
// has it from its own tracker); a ship's packaged size as cargo; the ship restrictions panel; a
// blueprint's properties; what an alpha clone is paid.
//
// The bonus's countdown (agentinteraction/rewardcont.py, BonusRewardTypeCont and TimerCont): the time
// left to earn the bonus, from when the mission was accepted (the job board takes that from the first of
// the mission's bookmarks that says when it was made: AgentMissionJob._update_objective_info) and the
// bonus's minutes; "Expired" once it has run out; and the line that says what the bonus is for, as the
// timer's hint, or as text where there is no timer.

import { formatTemplate, plainText, QUANTITY_AND_ITEM, type TemplateArguments, type TypedContext } from "./clientWords.ts";
import { labelEscaped } from "./labelMarkup.ts";
import { agentMissionContentTags } from "./jobBoardTags.ts";
import { missionMarkup } from "./journalMission.ts";
import { AGENT_TYPE_CAREER, type AgentRecord } from "./agents.ts";
import { SECURITY_CLASS, securityClass } from "./systemSecurity.ts";
import { effectiveStandingWithAgent } from "./effectiveStanding.ts";
import { BLUE_TIME, INTERVAL_WORD_LABELS, SHORT_INTERVAL_WORD_LABELS, intervalWriters, shortWrittenInterval } from "./timeInterval.ts";
import { LOCATION_WORD_LABELS, missionLocationLink, objectiveSystemIDs, wrapLocationRuns, type PlaceRun } from "./locationWrapper.ts";
import { AGENT_MISSION_STATE_FAILED, TYPE_CREDITS, cargoVolumeArgument, type MissionCargo, type MissionItem, type MissionLocation, type MissionMessage, type MissionObjectives } from "./missionObjectives.ts";
import type { NameKind } from "../store/names.ts";

const FOLDER = "UI/Agents/StandardMission/";
const JOURNAL = "UI/Journal/JournalWindow/Agents/";
export const PAGE_LABELS = Object.freeze({
  expired: "UI/Generic/Expired",
  completed: "UI/Generic/Completed",
  offered: `${JOURNAL}StateOffered`,
  /** Each takes expirationTime, the game's time left. */
  offerExpiresIn: `${JOURNAL}OfferExpiresIn`,
  missionExpiresIn: `${JOURNAL}MissionExpiresIn`,
  offerDoesNotExpire: `${JOURNAL}OfferDoesNotExpire`,
  missionDoesNotExpire: `${JOURNAL}MissionDoesNotExpire`,
  importantStandings: `${FOLDER}ImportantStandingsWarning`,
  /** Takes level. */
  agentLevel: "UI/Agents/AgentEntry/Level",
  /** Each takes effectiveStanding: the second when it is the least of the pilot's standings that counts. */
  effectiveStanding: "UI/Agents/Dialogue/EffectiveStanding",
  effectiveStandingLow: "UI/Agents/Dialogue/EffectiveStandingLow",
  briefingTitle: `${FOLDER}MissionBriefing`,
  objectivesTitle: `${FOLDER}Objectives`,
  agentLocation: `${FOLDER}AgentLocation`,
  cargo: `${FOLDER}TransportCargo`,
  pickup: `${FOLDER}TransportPickupLocation`,
  dropOff: `${FOLDER}TransportDropOffLocation`,
  objectiveLocation: `${FOLDER}ObjectiveLocation`,
  /** Takes agentLink, the agent's name as a link. */
  reportTo: `${FOLDER}ObjectiveReportTo`,
  transportBlurb: `${FOLDER}TransportBlurb`,
  fetchBlurb: `${FOLDER}FetchObjectiveBlurb`,
  dungeonBody: `${FOLDER}DungeonObjectiveBody`,
  optionalBody: `${FOLDER}OptionalObjectiveBody`,
  /** Takes cargoDescription and size. */
  cargoWithSize: `${FOLDER}CargoDescriptionWithSize`,
  thisStation: `${FOLDER}ThisStation`,
  thisSolarSystem: `${FOLDER}ThisSolarSystem`,
  /** Takes jumps, the jumps on the autopilot's route there. */
  jumpsAway: `${FOLDER}JumpsAway`,
  noRoute: "UI/Generic/NoGateToGateRoute",
  collateralTitle: `${FOLDER}CollateralTitle`,
  collateralText: `${FOLDER}CollateralText`,
  grantedItems: `${FOLDER}GrantedItems`,
  grantedText: `${FOLDER}GrantedItemText`,
  rewardsTitle: `${FOLDER}RewardsTitle`,
  bonusTitle: `${FOLDER}BonusRewardsTitle`,
  /** {[timeinterval]timeRemaining.writtenForm, to=minute}: what the bonus is for, the shortest time to earn one in. */
  bonusHeader: `${FOLDER}BonusRewardsHeader2`,
  bonusExpired: `${FOLDER}BonusRewardsAreExpired`,
  /** The banner about reduced rewards where the agent's system is of the safest class. */
  securityTax: `${FOLDER}SecurityTaxMessage`,
  /** Takes lpAmount. */
  loyaltyPointsShort: `${FOLDER}NumLoyaltyPointsShort`,
  /** Takes rpAmount. */
  researchPoints: `${FOLDER}NumResearchPoints`,
  /** Takes agentID. */
  referral: `${FOLDER}MissionReferral`,
  /** FmtISK: takes amount. */
  isk: "UI/Util/FmtIsk",
  /** A ship in space to go to: takes typeID and locationID. */
  itemLocation: "UI/Agents/Items/ItemLocation",
  quantityAndItem: QUANTITY_AND_ITEM,
  startConversation: "UI/Chat/StartConversationAgent",
});

/** Every label the page may need, for asking the words store: its own, and those its time left is written with. */
export const PAGE_WORD_LABELS: readonly string[] = [
  ...Object.values(PAGE_LABELS),
  ...SHORT_INTERVAL_WORD_LABELS,
  // A label's interval in its written forms and the clock's (the bonus's line is written).
  ...INTERVAL_WORD_LABELS,
  ...LOCATION_WORD_LABELS,
];

/** The keys of a mission's messages in the client's record that the page reads (job.py 143 to 157). */
export const PAGE_MESSAGES = Object.freeze({
  briefing: "messages.mission.briefing",
  offered: "messages.mission.offered.agentsays",
  extraHeader: "messages.mission.extrainfo.header",
  extraBody: "messages.mission.extrainfo.body",
});

/** The client's own record of a mission, as much of it as the page reads. */
export interface ClientMission {
  readonly contentTagIDs?: readonly string[];
  readonly nameID: number | null;
  /** Message IDs by the record's own keys ("messages.mission.briefing"). */
  readonly messages: Readonly<Record<string, number>>;
}

/** A record as the BFF answers it (GET /api/client-data/missions/<id>), or null for anything else. */
export function decodeClientMission(value: unknown): ClientMission | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as { nameID?: unknown; messages?: unknown };
  const messages: Record<string, number> = {};
  if (typeof record.messages === "object" && record.messages !== null && !Array.isArray(record.messages)) {
    for (const [key, id] of Object.entries(record.messages)) {
      if (typeof id === "number" && Number.isSafeInteger(id) && id > 0) messages[key] = id;
    }
  }
  const nameID = typeof record.nameID === "number" && Number.isSafeInteger(record.nameID) && record.nameID > 0 ? record.nameID : null;
  return { nameID, messages, contentTagIDs: [...new Set(agentMissionContentTags(value))] };
}

/** The message IDs of a record that the page words, for asking the words store. */
export function pageMessageIDs(record: ClientMission | null): number[] {
  if (record === null) return [];
  const ids = Object.values(PAGE_MESSAGES).map((key) => record.messages[key]).filter((id): id is number => id !== undefined);
  return record.nameID === null ? ids : [record.nameID, ...ids];
}

/** objectives.ObjectiveState, as the step draws it: a tick in green, its own icon, or red. */
export type StepState = "done" | "open" | "failed";

export interface PageStep {
  readonly kind: "agent" | "cargo" | "pickup" | "dropoff" | "dungeon";
  readonly state: StepState;
  /** What the step is, on the left above it. */
  readonly title: string | null;
  /** How far away its place is, beside the title: only "this station" and "this solar system" are known here. */
  readonly where: string | null;
  readonly text: string;
  /** A cargo step links the full quantity and volume to the item's type. */
  readonly cargoLink?: { readonly typeID: number; readonly markup: string };
  /** The place in runs, its rating coloured and its name a link (wrapLocationRuns); absent where `text` is all there is. */
  readonly place?: readonly PlaceRun[] | null;
}

/** One group of steps, under the line the client writes above them. */
export interface PageSteps {
  readonly briefing: string | null;
  readonly steps: readonly PageStep[];
}

/** A panel with a title, a line of its own and what it is about. */
export interface PagePanel {
  readonly title: string | null;
  readonly text: string | null;
  readonly items: string;
}

/** The agent's card: its level, its name, the division it works in. */
export interface PageAgent {
  readonly level: string | null;
  readonly name: string;
  readonly division: string | null;
}

/** Its corporation's card: the pilot's effective standing with the agent, the corporation, and the faction it belongs to. */
export interface PageCorporation {
  /** In the client's words; null until the pilot's standings and skills are both to hand. */
  readonly standing: string | null;
  /** Whether the standing is a low one (the client writes it in bold). */
  readonly standingLow: boolean;
  readonly name: string;
  readonly faction: string | null;
}

export interface PageRewards {
  readonly title: string | null;
  readonly rewards: readonly string[];
  /** The bonus's line: what it is for, within how long. The timer's hint where there is a timer, else shown. */
  readonly hint?: string | null;
  /**
   * The bonus's countdown (TimerCont): the time left, the short way from days to seconds (FmtDate(diff, 'ss')), or
   * the client's "Expired"; and how much of the bonus's time is left, 0 to 1, for its gauge.
   */
  readonly timer?: { readonly text: string; readonly left: number; readonly expired: boolean } | null;
}

export interface MissionPage {
  readonly title: string | null;
  readonly state: { readonly kind: "expired" | "offered" | "completed"; readonly text: string | null } | null;
  readonly expires: string | null;
  readonly important: string | null;
  /** The two cards, when the client's agents service knows the agent; the second only for an agent with a corporation. */
  readonly agent: PageAgent | null;
  readonly corporation: PageCorporation | null;
  readonly briefing: MissionTextSection | null;
  /** The steps the client groups first (an agent to see, cargo, pick-up, drop-off), then the dungeons. */
  readonly objectives: { readonly title: string | null; readonly general: PageSteps; readonly extra: PageSteps } | null;
  readonly collateral: PagePanel | null;
  readonly granted: PagePanel | null;
  readonly rewards: PageRewards | null;
  readonly bonusRewards: PageRewards | null;
  /** The banner about reduced rewards, in the client's words; null when the client shows none. */
  readonly reducedRewards: string | null;
  readonly extra: MissionTextSection | null;
  /** The words of the button that opens the agent's window. */
  readonly talk: string | null;
}

interface MissionTextSection {
  readonly title: string | null;
  readonly text: string;
  readonly markup?: string;
}

function missionTextSection(title: string | null, markup: string): MissionTextSection | null {
  const text = plainText(markup);
  return text.trim() ? { title, text, ...(markup !== text ? { markup } : {}) } : null;
}

/** What the job is made from: the journal's line, the read, and the client's record. */
export interface MissionPageInput {
  readonly missionState: number | null;
  readonly important: boolean;
  /** When the mission or its offer expires, on the server's clock; null for none. */
  readonly expirationTime: bigint | null;
  /** The mission's name from the journal's line, for when the client's record cannot be had. */
  readonly missionTitleID: number | null;
  readonly missionTitle: string | null;
  /** This mission's objectives as last read for the page (pageObjectives); null before any have come. */
  readonly objectives: MissionObjectives | null;
  /** What the client's agents service knows of the mission's agent; null before it has answered, or when it does not know it. */
  readonly agent: AgentRecord | null;
  /** The solar system the server says the agent is in; null before it has answered, or when it names none. */
  readonly agentSolarSystemID: number | null;
  /** The standings the server lists towards the pilot, by owner; null before they have been read. */
  readonly standings: ReadonlyMap<number, number> | null;
  /** The level the pilot has in a skill, nought for one it has not; null before its skills have been read. */
  readonly skillLevel: ((typeID: number) => number) | null;
  readonly record: ClientMission | null;
  /** When the mission was accepted, on the server's clock: its first bookmark's making; null for an offer, or none known. */
  readonly acceptTime?: bigint | null;
}

export interface PageContext {
  readonly templates: Readonly<Record<string, string | null | undefined>>;
  readonly nameOf: (kind: NameKind, id: number) => string;
  readonly importantItemName?: TypedContext["importantItemName"];
  readonly localizedStation?: (id: number) => string | null;
  /** session.locationid, session.stationid and session.solarsystemid2. */
  readonly locationID: number | null;
  readonly stationID: number | null;
  readonly solarSystemID: number | null;
  /** The server's clock. */
  readonly now: bigint;
  /** A message with nothing filled in, as the client's GetByMessageID gives a mission's name; null when it cannot be had. */
  readonly messageText: (messageID: number) => string | null;
  /** One of the mission's own messages, filled with the mission's keywords and the agent's IDs; null when it cannot be had. */
  readonly sayOfMission: (messageID: number) => string | null;
  /** What an agent says of a dungeon, as agents.py ProcessMessage fills it; null when it cannot be had. */
  readonly say: (message: MissionMessage) => string | null;
  /** The security a solar system was made with; null when it is not known. */
  readonly securityOf: (solarSystemID: number) => number | null;
  /** The pilot's own security status as crimewatchSvc keeps it, asked only where a warning turns on it; null while not known. */
  readonly ownSecurityStatus?: () => number | null;
  /**
   * The jumps on the autopilot's route from the pilot's solar system to another
   * (clientPathfinderService.GetAutopilotJumpCount): null where there is no route, and undefined while it
   * is not worked out.
   */
  readonly jumpsTo: (solarSystemID: number) => number | null | undefined;
}

const OFFERED_STATES: readonly number[] = [0, 1];
const ACCEPTED_STATES: readonly number[] = [2, AGENT_MISSION_STATE_FAILED];
const COMPLETED = 4;

const isStation = (id: number): boolean => id >= 60_000_000 && id < 64_000_000;
const isSolarSystem = (id: number): boolean => id >= 30_000_000 && id < 40_000_000;
/** idCheckers.IsCharacter, for what the server sends here: an agent, or a capsuleer. */
const isCharacter = (id: number): boolean => (id >= 3_000_000 && id < 4_000_000) || (id >= 90_000_000 && id < 98_000_000) || (id >= 2_100_000_000 && id < 2_147_483_647);

function placeKind(id: number): NameKind {
  if (isSolarSystem(id)) return "system";
  if (isStation(id)) return "station";
  return "structure";
}

/** agentinteraction.textutils.fix_text, for text that is then shown plain: no line breaks of its own, and no trailing ones. */
export function fixText(text: string): string {
  let fixed = text.replace(/\r\n/g, "").replace(/\n/g, "").trim();
  while (fixed.endsWith("<br>")) {
    fixed = fixed.slice(0, -"<br>".length);
  }
  return fixed;
}

/**
 * The objectives the page holds after an answer to its read. An answer about this mission replaces what
 * was held; an answer about another mission, or none at all (a mission that is over), changes nothing
 * (Mission.update_objective_info, 166).
 */
export function pageObjectives(held: MissionObjectives | null, answer: MissionObjectives | null, contentID: number | null): MissionObjectives | null {
  return answer !== null && answer.contentID !== null && answer.contentID === contentID ? answer : held;
}

/**
 * What the server saying a mission changed does to that mission's page (the job board's
 * AgentMissionsJobProvider.OnAgentMissionChanged): the job is given a new state and read again, or only
 * read again, or it is removed, and with it its page. Anything else leaves the page as it is.
 */
export function pageOnMissionChange(action: string): "close" | { readonly missionState: number | null } | null {
  switch (action) {
    case "completed":
      return { missionState: COMPLETED };
    case "accepted":
      return { missionState: 2 };
    case "modified":
    case "dungeon_moved":
    case "failed":
    case "offer_expired":
      return { missionState: null };
    case "offered":
    case "declined":
    case "offer_declined":
    case "offer_removed":
    case "quit":
    case "reset":
      return "close";
    default:
      return null;
  }
}

/**
 * The state the job is in for the page. The journal's line gives it first; the mission's own objectives,
 * once read, replace it with theirs, whatever that is (Mission._update_objectives).
 */
export function pageMissionState(input: MissionPageInput): number | null {
  return input.objectives !== null ? input.objectives.missionState : input.missionState;
}

/**
 * The agent whose solar system the page asks the server for: any agent the client knows that is not a
 * career agent, whatever the mission pays (page.py 63 to 65). Null when it asks for none.
 */
export function pageAgentToLocate(input: MissionPageInput): number | null {
  return input.agent !== null && input.agent.agentTypeID !== AGENT_TYPE_CAREER ? input.agent.agentID : null;
}

/** The solar systems whose security the page is drawn with: those its places are in, and the agent's once the server has said which that is. */
export function pageSystemIDs(input: MissionPageInput): number[] {
  const agentSystem = pageAgentToLocate(input) === null ? null : input.agentSolarSystemID;
  return [...new Set([...(input.objectives === null ? [] : objectiveSystemIDs(input.objectives)), ...(agentSystem === null ? [] : [agentSystem])])];
}

/** The names the page will ask for, so they can be fetched before it is drawn. */
export function pageNameRefs(input: MissionPageInput): Array<{ kind: NameKind; id: number }> {
  const refs: Array<{ kind: NameKind; id: number }> = [];
  if (input.agent !== null) {
    refs.push({ kind: "owner", id: input.agent.agentID });
    if (input.agent.corporationID !== null) refs.push({ kind: "corporation", id: input.agent.corporationID });
    if (input.agent.factionID !== null) refs.push({ kind: "faction", id: input.agent.factionID });
  }
  const objectives = input.objectives;
  if (objectives === null) return refs;
  const place = (location: MissionLocation | null): void => {
    if (location?.locationID) {
      const kind = placeKind(location.locationID);
      refs.push({ kind, id: location.locationID });
      if (kind === "station" && location.shipTypeID === null) refs.push({ kind: "localizedStation", id: location.locationID });
      if (kind === "system") refs.push({ kind: "localizedSystem", id: location.locationID });
    }
    if (location?.shipTypeID) refs.push({ kind: "type", id: location.shipTypeID });
  };
  const thing = (typeID: number | null): void => {
    if (typeID && typeID !== TYPE_CREDITS) refs.push(isCharacter(typeID) ? { kind: "owner", id: typeID } : { kind: "type", id: typeID });
  };
  for (const objective of objectives.objectives) {
    if (objective.kind === "agent") {
      if (objective.agentID) refs.push({ kind: "owner", id: objective.agentID });
      place(objective.location);
    } else if (objective.kind === "transport") {
      place(objective.pickup);
      place(objective.dropoff);
      thing(objective.cargo?.typeID ?? null);
    } else {
      place(objective.dropoff);
      thing(objective.cargo?.typeID ?? null);
    }
  }
  for (const dungeon of objectives.dungeons) place(dungeon.location);
  for (const item of [...objectives.agentGift, ...objectives.normalRewards, ...objectives.bonusRewards, ...objectives.collateral]) thing(item.typeID);
  return refs;
}

/** The page for a mission. */
export function missionPage(input: MissionPageInput, context: PageContext): MissionPage {
  const markupWords = (label: string, args: TemplateArguments, importantItemName?: TypedContext["importantItemName"]): string | null => {
    const template = context.templates[label];
    return typeof template === "string" ? formatTemplate(template, args, { nameOf: context.nameOf, importantItemName, ...writers }) : null;
  };
  const words = (label: string, args: TemplateArguments = {}): string | null => {
    const markup = markupWords(label, args);
    return markup === null ? null : plainText(markup);
  };
  // The time left is a label's short written interval; a label's interval in any of its forms is the client's.
  const writers = intervalWriters(context.templates);
  const record = input.record;
  const objectives = input.objectives;
  const missionState = pageMissionState(input);
  const offered = missionState !== null && OFFERED_STATES.includes(missionState);
  const expired = input.expirationTime !== null && input.expirationTime !== 0n && input.expirationTime - context.now < 0n;

  // The title is the client's own name for the mission; failing its record, the journal's.
  const named = record === null || record.nameID === null ? null : context.messageText(record.nameID);
  const title = named ?? input.missionTitle ?? (input.missionTitleID === null ? null : context.messageText(input.missionTitleID));

  // AgentMissionJob.get_state_info: expired before offered, and the job's own "completed" after both.
  const state: MissionPage["state"] = expired
    ? { kind: "expired", text: words(PAGE_LABELS.expired) }
    : offered
      ? { kind: "offered", text: words(PAGE_LABELS.offered) }
      : missionState === COMPLETED
        ? { kind: "completed", text: words(PAGE_LABELS.completed) }
        : null;

  // Mission.has_expiration_time, then agentUtil.GetMissionExpirationText: the time left, for an offer or a mission
  // under way. Those are all the states a mission is "active" in, so the one test stands for both.
  let expires: string | null = null;
  const accepted = missionState !== null && ACCEPTED_STATES.includes(missionState);
  if (input.expirationTime !== null && input.expirationTime !== 0n && !expired && (offered || accepted)) {
    const left = input.expirationTime - context.now;
    expires = left === 0n
      ? words(offered ? PAGE_LABELS.offerDoesNotExpire : PAGE_LABELS.missionDoesNotExpire)
      : words(offered ? PAGE_LABELS.offerExpiresIn : PAGE_LABELS.missionExpiresIn, { expirationTime: left.toString() });
  }

  const important = input.important || objectives?.importantStandings === true ? words(PAGE_LABELS.importantStandings) : null;

  // page.py _construct_agent and _construct_corporation: the agent's level, name and division; its corporation and that corporation's faction.
  const known = input.agent;
  const agent: PageAgent | null = known === null ? null : {
    level: known.level === null ? null : words(PAGE_LABELS.agentLevel, { level: known.level }),
    name: context.nameOf("owner", known.agentID),
    division: known.divisionNameID === null ? null : context.messageText(known.divisionNameID),
  };
  // standingsvc.GetEffectiveStandingWithAgent: said only when there is something to work it out from.
  const effective = known === null || input.standings === null || input.skillLevel === null ? null : effectiveStandingWithAgent(known, input.standings, input.skillLevel);
  const corporation: PageCorporation | null = known === null || known.corporationID === null ? null : {
    standing: effective === null ? null : words(effective.low ? PAGE_LABELS.effectiveStandingLow : PAGE_LABELS.effectiveStanding, { effectiveStanding: effective.value }),
    standingLow: effective !== null && effective.low,
    name: context.nameOf("corporation", known.corporationID),
    faction: known.factionID === null ? null : context.nameOf("faction", known.factionID),
  };

  // AgentMissionJob.description: what the agent says on offering while it is an offer and the mission has such words, else the briefing.
  const message = (key: string): string => {
    const messageID = record?.messages[key];
    const said = messageID === undefined ? null : context.sayOfMission(messageID);
    return said === null ? "" : missionMarkup(fixText(said));
  };
  const description = offered && record?.messages[PAGE_MESSAGES.offered] !== undefined ? message(PAGE_MESSAGES.offered) : message(PAGE_MESSAGES.briefing);
  const briefing = missionTextSection(words(PAGE_LABELS.briefingTitle), description);

  // LocationWrapper: a ship in space to go to is worded by its type; anything else by its own name. Either
  // way with its system's security rating before it, and a warning after it where that is low (or, for an
  // outlaw, where it is not).
  const placeRuns = (location: MissionLocation | null): readonly PlaceRun[] | null => {
    if (location === null || location.locationID === null) return null;
    const ship = location.shipTypeID === null ? null : words(PAGE_LABELS.itemLocation, { typeID: location.shipTypeID, locationID: location.locationID });
    const kind = placeKind(location.locationID);
    const plainName = context.nameOf(kind, location.locationID);
    const localName = ship === null && kind === "station" ? context.localizedStation?.(location.locationID) : null;
    const name = ship ?? (localName ? localName + "*" : plainName);
    const link = name ? missionLocationLink(location, localName ? plainName : undefined) : null;
    return wrapLocationRuns(name, location.solarsystemID, context.templates, context.securityOf, context.ownSecurityStatus, link)
      ?? [{ text: name, ...(link ? { link } : {}) }];
  };
  // ObjectiveSteps._get_location_info: a station is the pilot's own, or stands for its system; a system is the pilot's own, or so many jumps away.
  const whereText = (location: MissionLocation | null): string | null => {
    if (location === null || location.locationID === null) return null;
    let locationID = location.locationID;
    if (isStation(locationID)) {
      if (context.stationID === locationID) return words(PAGE_LABELS.thisStation);
      if (location.solarsystemID === null) return null;
      locationID = location.solarsystemID;
    }
    // The client asks first whether it is a solar system at all; only a solar system can be the pilot's, or so many jumps off.
    if (!isSolarSystem(locationID)) return null;
    if (context.solarSystemID === locationID) return words(PAGE_LABELS.thisSolarSystem);
    // The jumps are to the place's own system, whatever the place is (objectivesteps.py 153).
    const jumps = location.solarsystemID === null ? undefined : context.jumpsTo(location.solarsystemID);
    if (jumps === undefined) return null;
    return jumps === null ? words(PAGE_LABELS.noRoute) : words(PAGE_LABELS.jumpsAway, { jumps });
  };
  const cargoMarkup = (cargo: MissionCargo): string => {
    const text = markupWords(PAGE_LABELS.quantityAndItem, { quantity: cargo.quantity ?? 0, item: cargo.typeID ?? 0 },
      typeID => context.importantItemName?.(typeID) ?? labelEscaped(context.nameOf("type", typeID))) ?? "";
    const size = cargoVolumeArgument(cargo);
    return size === null ? text : markupWords(PAGE_LABELS.cargoWithSize, { cargoDescription: text, size }) ?? text;
  };
  const at = (location: MissionLocation | null): boolean => location !== null && location.locationID !== null && location.locationID === context.locationID;
  const marked = (done: boolean): StepState => (done ? "done" : "open");
  const located = (kind: PageStep["kind"], state: StepState, label: string, location: MissionLocation | null): PageStep => {
    const place = placeRuns(location);
    return { kind, state, title: words(label), where: whereText(location), text: place?.map(run => run.text).join("").trim() ?? "", place };
  };

  // mission._build_objective_entries, and ObjectiveSteps for each step's words. The line above a group is its LAST step's.
  const general: PageStep[] = [];
  let generalBriefing: string | null = null;
  let objectivesType: string | null = null;
  for (const objective of objectives?.objectives ?? []) {
    objectivesType = objective.kind;
    if (objective.kind === "agent") {
      general.push(located("agent", "open", PAGE_LABELS.agentLocation, objective.location));
      generalBriefing = objective.agentID === null ? null : words(PAGE_LABELS.reportTo, { agentLink: context.nameOf("owner", objective.agentID) });
      continue;
    }
    // An objective the client cannot read whole (no cargo, or a place missing) gives no steps at all: it logs the error and goes on.
    if (objective.cargo === null || objective.dropoff === null || (objective.kind === "transport" && objective.pickup === null)) {
      continue;
    }
    const hasCargo = objective.cargo.hasCargo;
    const markup = cargoMarkup(objective.cargo);
    const typeID = objective.cargo.typeID;
    const cargo: PageStep = {
      kind: "cargo", state: marked(hasCargo), title: words(PAGE_LABELS.cargo), where: null, text: plainText(markup),
      ...(typeID && markup ? { cargoLink: { typeID, markup } } : {}),
    };
    if (objective.kind === "transport") {
      const pickedUp = at(objective.pickup) || hasCargo;
      general.push(cargo, located("pickup", marked(pickedUp), PAGE_LABELS.pickup, objective.pickup), located("dropoff", marked(at(objective.dropoff) && pickedUp), PAGE_LABELS.dropOff, objective.dropoff));
    } else {
      general.push(cargo, located("dropoff", marked(at(objective.dropoff) && hasCargo), PAGE_LABELS.dropOff, objective.dropoff));
    }
  }
  // A drop-off's line depends on the kind of the mission's LAST objective, which is what the view is handed,
  // and that is a transport or a fetch whenever a drop-off is the last step.
  const lastGeneral = general[general.length - 1];
  if (lastGeneral !== undefined && lastGeneral.kind === "dropoff") {
    generalBriefing = words(objectivesType === "transport" ? PAGE_LABELS.transportBlurb : PAGE_LABELS.fetchBlurb);
  }

  const failed = missionState === AGENT_MISSION_STATE_FAILED;
  const extraSteps: PageStep[] = [];
  let extraBriefing: string | null = null;
  for (const dungeon of objectives?.dungeons ?? []) {
    if (dungeon.dungeonID === null) continue;
    // A failed mission's dungeons are failed, whatever they say of themselves.
    const completed = failed ? 0 : dungeon.objectiveCompleted;
    extraSteps.push(located("dungeon", completed === null ? "open" : completed === 1 ? "done" : "failed", PAGE_LABELS.objectiveLocation, dungeon.location));
    const stock = words(dungeon.optional ? PAGE_LABELS.optionalBody : PAGE_LABELS.dungeonBody);
    const said = dungeon.briefingMessage === null ? null : context.say(dungeon.briefingMessage);
    extraBriefing = said === null ? stock : plainText(fixText(said));
  }
  const steps = general.length + extraSteps.length;

  // Reward.get_text: ISK as an amount of it, loyalty and research points by their own labels, a referral by the agent's name, anything else as so many of an item.
  const itemText = (item: MissionItem, long: boolean): string | null => {
    if (item.typeID === null) return null;
    if (item.typeID === TYPE_CREDITS) return words(PAGE_LABELS.isk, { amount: item.quantity });
    if (isCharacter(item.typeID)) return long ? words(PAGE_LABELS.referral, { agentID: item.typeID }) : context.nameOf("owner", item.typeID);
    return words(PAGE_LABELS.quantityAndItem, { quantity: item.quantity, item: item.typeID });
  };
  // Only an amount above nought is drawn, and only such amounts are kept when the answer is read (missionObjectives.ts).
  const texts = (items: readonly MissionItem[]): string[] => items.map((item) => itemText(item, false)).filter((text): text is string => text !== null);

  const normal = texts(objectives?.normalRewards ?? []);
  if (objectives !== null && objectives.loyaltyPoints > 0) {
    const text = words(PAGE_LABELS.loyaltyPointsShort, { lpAmount: objectives.loyaltyPoints });
    if (text !== null) normal.push(text);
  }
  if (objectives !== null && Math.round(objectives.researchPoints) > 0) {
    const text = words(PAGE_LABELS.researchPoints, { rpAmount: Math.round(objectives.researchPoints) });
    if (text !== null) normal.push(text);
  }
  // The page builds its rewards only when the mission pays something; the bonus is drawn inside them.
  const paid = objectives !== null && (objectives.normalRewards.length > 0 || objectives.loyaltyPoints > 0 || Math.round(objectives.researchPoints) > 0);
  const bonus = paid ? texts(objectives?.bonusRewards ?? []) : [];
  // BonusRewardTypeCont.update_expiry_time: the first bonus with a time to earn it in, from an accepted time known,
  // is the timer's; the line is the shortest time any bonus has (_get_hint_text).
  const bonusRewards = paid ? objectives?.bonusRewards ?? [] : [];
  const bonusMinutes = bonusRewards.map((reward) => reward.timeBonusIntervalMin).filter((minutes): minutes is number => typeof minutes === "number" && minutes > 0);
  const bonusHint = bonusMinutes.length > 0 ? words(PAGE_LABELS.bonusHeader, { timeRemaining: Math.min(...bonusMinutes) * Number(BLUE_TIME.MIN) }) : null;
  const acceptTime = input.acceptTime ?? null;
  const timed = acceptTime === null ? undefined : bonusRewards.find((reward) => typeof reward.timeBonusIntervalMin === "number" && reward.timeBonusIntervalMin > 0);
  let bonusTimer: PageRewards["timer"] = null;
  if (acceptTime !== null && timed !== undefined && typeof timed.timeBonusIntervalMin === "number") {
    const span = BigInt(timed.timeBonusIntervalMin) * BLUE_TIME.MIN;
    const diff = acceptTime + span - context.now;
    const left = diff <= 0n ? 0 : Math.min(1, Number(diff) / Number(span));
    // TimerCont.update_expiry_elements_thread: past it, "Expired"; else FmtDate(diff, 'ss').
    const text = diff < 0n ? words(PAGE_LABELS.bonusExpired) : shortWrittenInterval(diff, context.templates, "day", "second");
    if (text !== null) bonusTimer = { text, left, expired: diff < 0n };
  }

  const grantedTexts = (objectives?.agentGift ?? []).map((item) => itemText(item, true)).filter((text): text is string => text !== null);
  const collateralFirst = objectives?.collateral[0];
  const collateralAmount = collateralFirst === undefined ? null : words(PAGE_LABELS.isk, { amount: collateralFirst.quantity });

  // page.py 63 to 71: for an agent that is not a career agent, in a system of the safest class, with a
  // reward or a bonus in ISK. The class is the one the system was made with, not one the server has
  // changed. An amount of nought is not kept when the answer is read, so any ISK listed is some ISK.
  const agentSystem = pageAgentToLocate(input) === null ? null : input.agentSolarSystemID;
  const agentSecurity = agentSystem === null ? null : context.securityOf(agentSystem);
  const paysIsk = (items: readonly MissionItem[]): boolean => items.some((item) => item.typeID === TYPE_CREDITS);
  const taxed = agentSecurity !== null && securityClass(agentSecurity) === SECURITY_CLASS.safe && objectives !== null
    && (paysIsk(objectives.normalRewards) || paysIsk(objectives.bonusRewards));

  // AgentMissionJob.extra_information: only with a body, and then under its own heading.
  const extraBody = message(PAGE_MESSAGES.extraBody);

  return {
    title,
    state,
    expires,
    important,
    agent,
    corporation,
    briefing,
    objectives: steps === 0 ? null : {
      title: words(PAGE_LABELS.objectivesTitle),
      general: { briefing: generalBriefing, steps: general },
      extra: { briefing: extraBriefing, steps: extraSteps },
    },
    // The collateral is shown for an offer only (page.py 55).
    collateral: collateralAmount !== null && offered ? { title: words(PAGE_LABELS.collateralTitle), text: words(PAGE_LABELS.collateralText), items: collateralAmount } : null,
    granted: grantedTexts.length === 0 ? null : { title: words(PAGE_LABELS.grantedItems), text: words(PAGE_LABELS.grantedText), items: grantedTexts.join(", ") },
    rewards: paid && normal.length > 0 ? { title: words(PAGE_LABELS.rewardsTitle), rewards: normal } : null,
    bonusRewards: bonus.length > 0 ? { title: words(PAGE_LABELS.bonusTitle), rewards: bonus, hint: bonusHint, timer: bonusTimer } : null,
    reducedRewards: taxed ? words(PAGE_LABELS.securityTax) : null,
    extra: missionTextSection(plainText(message(PAGE_MESSAGES.extraHeader)), extraBody),
    talk: words(PAGE_LABELS.startConversation),
  };
}
