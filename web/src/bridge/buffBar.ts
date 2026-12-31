// The buff bar's working (eve/client/script/ui/inflight/shipHud/buffBarContainer.py and buffButtons.py): the warfare
// buffs on the pilot's ship (dbuff/client/incomingDbuffTracker.py, dbuff/client/uiFormatters.py) and the electronic
// warfare on it (tactical.jammersByJammingType from OnEwarStart and OnEwarEnd, godma.activeJams and shipUI's timers
// from OnJamStart and OnJamEnd); which of the bar's slots show and where, each slot's timer and its hint's rows. The
// slots themselves are dbuffs.ts.

import { BUFF_SLOTS, BUFF_SLOT_CREATED_ORDER, type BuffSlot } from "./dbuffs.ts";
import { unwrapLong, type JsonValue } from "./wire.ts";
import type { DotByTarget, DotEffects } from "./dotWeapons.ts";
import { deathZoneSlot, type DeathZone } from "./deathzone.ts";

/** One dbuff collection on the ship: its value, and when it ends on the simulation clock (ms), or null where it has no end. */
export interface IncomingDbuff {
  readonly value: number;
  readonly expiresMs: number | null;
}

/** IncomingDbuffTracker.incomingDbuffs: the collections on the pilot's ship, by collectionID. */
export type IncomingDbuffs = ReadonlyMap<number, IncomingDbuff>;

/** What the bar needs of a dbuff collection (dbuff/storage.py GetDbuffCollection, GetDisplayNameID). */
export interface DbuffCollectionFacts {
  /** Its displayName's text, or null where it has none (and the hint leaves it out). */
  readonly name: string | null;
  readonly operationName: string;
  readonly showOutputValueInUI: string;
}

export interface SystemEffectSource {
  readonly itemID: number;
  readonly typeID: number;
  readonly effectIDs: readonly number[];
}

/** What the HUD's buff bar shows the warfare buffs with. */
export interface BuffBarState {
  readonly incoming: IncomingDbuffs;
  readonly deathZone: DeathZone | null;
  readonly dotByTarget: DotByTarget;
  readonly systemEffects: readonly SystemEffectSource[];
  /** The server's clock less the browser's when the buffs were last heard of. */
  readonly clockOffsetMs: number;
  /** The collections read so far, null for one the client's data has not. */
  readonly facts: ReadonlyMap<number, DbuffCollectionFacts | null>;
  /** The slots' icons' res: paths, by iconID (null for one the client's data has not). */
  readonly iconFiles: ReadonlyMap<number, string | null>;
  /** The relative-percent unit's name. */
  readonly percentUnitName: string;
  /** tactical.jammersByJammingType: by jamming type, each other ship's module working on the pilot's. */
  readonly jammers: ReadonlyMap<string, readonly EwarJammer[]>;
  /** godma.activeJams: each jam cycle landed, until its OnJamEnd or its time is up (StopJam). */
  readonly activeJams: readonly ActiveJamCycle[];
  /** shipUI's timers on the buttons (StartTimer): by jamming type, each jammer's latest cycle, until its OnEwarEnd. */
  readonly jamTimers: ReadonlyMap<string, readonly JamTimer[]>;
  /** FxSequencer's activations on the pilot's ship (its ball as the effect's source or target), of the bar's effects. */
  readonly shipEffects: readonly ShipEffect[];
}

/** One activation of an effect on the pilot's ship: its key, its effect's guid, and when its run ends (browser clock). */
export interface ShipEffect {
  readonly key: string;
  readonly guid: string;
  readonly endMs: number | null;
}

/** One other ship's module working on the pilot's (tactical's (sourceBallID, moduleID)). */
export interface EwarJammer {
  readonly sourceID: number;
  readonly moduleID: number;
}

interface JamRun {
  readonly startMs: number;
  readonly endMs: number;
  readonly startSimMs?: number;
}

/** A paid cycle addressed to the target or the fitted pilot. */
export interface ActiveJamCycle extends JamRun {
  readonly sourceID: number;
  readonly moduleID: number;
  readonly targetID: number;
  readonly jammingType: string;
}

export interface JamTimer extends JamRun {
  readonly key: string;
  readonly sourceID: number;
}

// Use the original start across replay, delayed frames and time dilation.
// Untimed notices can only be counted from receipt.
export function jamRemaining(run: JamRun, nowMs: number, simNowMs?: number): number {
  const elapsed = run.startSimMs !== undefined && simNowMs !== undefined
    ? simNowMs - run.startSimMs : nowMs - run.startMs;
  return Math.max(0, run.endMs - run.startMs - Math.max(0, elapsed));
}

/** The bar's state before anything is on the ship. */
export const NO_BUFFS: BuffBarState = Object.freeze({
  incoming: new Map(),
  deathZone: null,
  dotByTarget: new Map(),
  systemEffects: [],
  clockOffsetMs: 0,
  facts: new Map(),
  iconFiles: new Map(),
  percentUnitName: "",
  jammers: new Map(),
  activeJams: [],
  jamTimers: new Map(),
  shipEffects: [],
});

const FILETIME_UNIX_EPOCH_MS = 11_644_473_600_000;
/** dogma/const.py unitModifierRelativePercent: the unit of a PostPercent collection's value (GetDisplayNameAndValue). */
export const UNIT_MODIFIER_RELATIVE_PERCENT = 124;

const itemsOf = (value: JsonValue | undefined): readonly JsonValue[] | null => {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === "object" && Array.isArray((value as { items?: unknown }).items)) {
    return (value as { items: JsonValue[] }).items;
  }
  return null;
};
const realOf = (value: JsonValue | undefined): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value !== null && typeof value === "object" && !Array.isArray(value) && (value as { type?: unknown }).type === "real") {
    const real = Number((value as { value?: unknown }).value);
    return Number.isFinite(real) ? real : null;
  }
  const long = unwrapLong(value);
  return long === null ? null : Number(long);
};

/**
 * OnDbuffUpdated(shipID, dbuffState) as IncomingDbuffTracker.OnDbuffUpdated takes it: for the ship the session is in
 * alone (null where it is another's), the state's list of (collectionID, (value, expiryTime)) made a map, and a state
 * of nothing (None, or an empty list) the tracker reset to nothing. An expiry is a FILETIME, or None for no end.
 */
export function decodeDbuffUpdate(args: readonly JsonValue[], sessionShipID: number | null): IncomingDbuffs | null {
  const shipID = unwrapLong(args[0]);
  if (shipID === null || (sessionShipID !== null && Number(shipID) !== sessionShipID)) return null;
  const incoming = new Map<number, IncomingDbuff>();
  for (const entry of itemsOf(args[1]) ?? []) {
    const [collection, state] = itemsOf(entry) ?? [];
    const collectionID = unwrapLong(collection);
    const [rawValue, rawExpiry] = itemsOf(state) ?? [];
    const value = realOf(rawValue);
    if (collectionID === null || value === null) continue;
    const expiry = rawExpiry === null || rawExpiry === undefined ? null : unwrapLong(rawExpiry);
    incoming.set(Number(collectionID), { value, expiresMs: expiry === null ? null : Number(expiry) / 10_000 - FILETIME_UNIX_EPOCH_MS });
  }
  return incoming;
}

/** BuffSlotParent._ShouldBeVisible, for the warfare buffs: one of the slot's collections is on the ship. */
export function slotShowsBuffs(slot: BuffSlot, incoming: IncomingDbuffs): boolean {
  return slot.dbuffIDs.some((dbuffID) => incoming.has(dbuffID));
}

/**
 * BuffSlotParent._ShouldBeVisible, for the sources the page has: a module of another ship of the slot's jamming type
 * working on the pilot's (jammersByType), or one of the slot's collections on the ship.
 */
export function slotShows(slot: BuffSlot, state: BuffBarState, nowMs: number = Date.now(), dots?: DotEffects,
  zone = deathZoneSlot(state.deathZone, nowMs + state.clockOffsetMs)): boolean {
  if (slot.slot === zone) return true;
  if (slot.slot === "dotWeaponTarget" && dots?.incoming.length) return true;
  if (slot.slot === "dotWeaponAttacker" && dots?.outgoing.length) return true;
  const guid = FX_GUIDS_BY_SLOT.get(slot.slot);
  return (state.jammers.get(slot.slot)?.length ?? 0) > 0 ||
    (guid !== undefined && state.shipEffects.some((effect) => effect.guid === guid && (effect.endMs === null || effect.endMs > nowMs))) ||
    slotShowsBuffs(slot, state.incoming);
}

// --- the ship's own effects ---------------------------------------------------

/** buffBarConst.FX_GUIDS_BY_SLOT: the slots an effect on the pilot's ship brings up (FX_GUIDS_THAT_UPDATE_BUFF_BAR). */
export const FX_GUIDS_BY_SLOT: ReadonlyMap<string, string> = new Map([
  ["tethering", "effects.Tethering"],
  ["tetheringRepair", "effects.TetheringRepair"],
  ["LinkedToESSReserveBank", "effects.ReserveBankHackingBeam"],
  ["LinkedToESSMainBank", "effects.MainBankHackingBeam"],
  ["LinkedToTowGameObjective", "effects.DataLink"],
  ["linkedToTraceGate", "effects.LinkedToTraceGate"],
]);
export const BUFF_BAR_FX_GUIDS: ReadonlySet<string> = new Set(FX_GUIDS_BY_SLOT.values());

/** OnSpecialFX(shipID, moduleID, moduleTypeID, targetID, otherTypeID, guid, isOffensive, start, active, duration, repeat, ...). */
export interface SpecialFxNotice {
  readonly shipID: number | null;
  readonly moduleID: number | null;
  readonly targetID: number | null;
  readonly guid: string;
  readonly start: boolean;
  readonly durationMs: number | null;
  readonly repeat: number | null;
}

/** An OnSpecialFX's arguments, or null where they hold no effect's guid. */
export function decodeSpecialFx(args: readonly JsonValue[]): SpecialFxNotice | null {
  const guid = args[5];
  if (typeof guid !== "string" || guid === "") return null;
  const numeric = (value: JsonValue | undefined): number | null => {
    const real = realOf(value);
    return real === null ? null : real;
  };
  const start = args[7];
  return {
    shipID: idOf(args[0]),
    moduleID: idOf(args[1]),
    targetID: idOf(args[3]),
    guid,
    start: start === true || start === 1,
    durationMs: numeric(args[9]),
    repeat: numeric(args[10]),
  };
}

/**
 * FxSequencer.OnSpecialFX for one of the bar's effects on the pilot's ship (its ball the effect's source or target:
 * AddActivationToBallRegister files an activation under each of its balls). A start adds or renews its activation
 * (AddTrigger): its run is the duration times the repeats (OnSpecialFX makes a repeat of none one, and adds one to any
 * other), and a duration of none is the effect's own, which the page has not, so the run has no end; a stop removes
 * it (RemoveTrigger). The activation's key is its guid, ship, module and target.
 */
export function shipEffectNoticed(state: BuffBarState, fx: SpecialFxNotice, ownShipID: number | null, nowMs: number): BuffBarState {
  if (!BUFF_BAR_FX_GUIDS.has(fx.guid) || ownShipID === null || (fx.shipID !== ownShipID && fx.targetID !== ownShipID)) return state;
  const key = `${fx.guid}:${fx.shipID ?? ""}:${fx.moduleID ?? ""}:${fx.targetID ?? ""}`;
  const others = state.shipEffects.filter((effect) => effect.key !== key && (effect.endMs === null || effect.endMs > nowMs));
  if (!fx.start) return { ...state, shipEffects: others };
  const repeat = fx.repeat === null || fx.repeat <= 0 ? 1 : fx.repeat + 1;
  const endMs = fx.durationMs === null || fx.durationMs <= 0 ? null : nowMs + fx.durationMs * repeat;
  return { ...state, shipEffects: [...others, { key, guid: fx.guid, endMs }] };
}

/** The ship's effects let go: another ship, or the ballpark's balls cleared at another place (DoBallClear). */
export function shipEffectsReset(state: BuffBarState): BuffBarState {
  return state.shipEffects.length === 0 ? state : { ...state, shipEffects: [] };
}

/**
 * The bar's children as BuffBarContainer keeps them: the system-wide effects' container first (idx 0), then a
 * BuffSlotParent a slot in the order CreateAllButtons made them; and which of the slots show.
 */
export interface BuffBarLayout {
  readonly children: readonly string[];
  readonly showing: ReadonlySet<string>;
}

/** The system-wide effects' container's place among the children (SystemWideEffectsContainer, idx=0). */
export const SYSTEM_EFFECTS_CHILD = "";

export function newBuffBarLayout(): BuffBarLayout {
  return { children: [SYSTEM_EFFECTS_CHILD, ...BUFF_SLOT_CREATED_ORDER], showing: new Set() };
}

/**
 * RefreshAllButtonDisplay: each slot in btnParByEffectType's order, one that should show and does not comes up
 * (FadeButtonIn) and is moved to its order among the children (SetOrder: SetParent at the index where it does not
 * stand there already; -1 appends, childrenlist.insert): an offensive button to the number of its jammers less one, any
 * other to the end; one that should not show goes (FadeButtonOut) and keeps its place.
 */
export function relaidBuffBar(layout: BuffBarLayout, state: BuffBarState, nowMs: number = Date.now(), dots?: DotEffects,
  simNowMs = nowMs + state.clockOffsetMs): BuffBarLayout {
  const zone = deathZoneSlot(state.deathZone, simNowMs);
  const children = [...layout.children];
  const showing = new Set(layout.showing);
  for (const slot of BUFF_SLOTS) {
    if (!slotShows(slot, state, nowMs, dots, zone)) {
      showing.delete(slot.slot);
      continue;
    }
    if (showing.has(slot.slot)) continue;
    showing.add(slot.slot);
    const order = slot.kind === "offensive" ? (state.jammers.get(slot.slot)?.length ?? 0) - 1 : -1;
    const at = children.indexOf(slot.slot);
    if (at === order) continue;
    children.splice(at, 1);
    if (order === -1) children.push(slot.slot);
    else children.splice(order, 0, slot.slot);
  }
  return { children, showing };
}

/** The slots showing, left to right. */
export function shownBuffSlots(layout: BuffBarLayout, includeSystemEffects = false): string[] {
  return layout.children.filter(child => child === SYSTEM_EFFECTS_CHILD ? includeSystemEffects : layout.showing.has(child));
}

export function buffSlotOf(name: string): BuffSlot | null {
  return BUFF_SLOTS.find((slot) => slot.slot === name) ?? null;
}

/**
 * BuffSlotParent.UpdateDbuffTimer: the latest end of the slot's collections on the ship, and no timer where one of them
 * has no end or none is on it.
 */
export function slotBuffEndMs(slot: BuffSlot, incoming: IncomingDbuffs): number | null {
  const ends: (number | null)[] = [];
  for (const [dbuffID, state] of incoming) {
    if (slot.dbuffIDs.includes(dbuffID)) ends.push(state.expiresMs);
  }
  if (ends.length === 0 || ends.includes(null)) return null;
  return Math.max(...(ends as number[]));
}

/** One row of a slot's hint (HintRow: col1 the value, col2 the collection's name, col3 the time left or nothing). */
export interface BuffHintRow {
  readonly value: string | null;
  readonly name: string;
  readonly timeLeft: string;
}

/** What the hint writes with: dogma's FormatValue and FormatUnit in UI/InfoWindow/ValueAndUnit, and an interval. */
export interface BuffHintWriter {
  valueAndUnit(value: number, unitID: number | null): string;
  /** FormatTimeIntervalShortWritten(ticks). */
  interval(ticks: bigint): string;
}

/**
 * BuffHintProvider.GetDbuffHintItemList: each of the slot's collections on the ship, in the slot's order, as
 * GetDisplayNameAndValue writes it: its name, or none and the row left out; its value, inverted where the collection
 * shows it so, in the relative-percent unit for a PostPercent one and with none otherwise, or no value where it hides
 * it; and the time left to its end, or nothing where it has none. A collection the page has not read yet is left out.
 */
export function buffHintRows(
  slot: BuffSlot,
  incoming: IncomingDbuffs,
  facts: ReadonlyMap<number, DbuffCollectionFacts | null>,
  write: BuffHintWriter,
  simNowMs: number,
): BuffHintRow[] {
  const rows: BuffHintRow[] = [];
  for (const dbuffID of slot.dbuffIDs) {
    const state = incoming.get(dbuffID);
    const collection = facts.get(dbuffID) ?? null;
    if (state === undefined || collection === null || collection.name === null) continue;
    const unitID = collection.operationName === "PostPercent" ? UNIT_MODIFIER_RELATIVE_PERCENT : null;
    const value = collection.showOutputValueInUI === "ShowInverted" ? -state.value : state.value;
    const shown = collection.showOutputValueInUI === "Hide" ? null : write.valueAndUnit(value, unitID);
    const timeLeft = state.expiresMs === null
      ? ""
      : write.interval(BigInt(Math.max(0, Math.round(state.expiresMs - simNowMs))) * 10_000n);
    rows.push({ value: shown, name: collection.name, timeLeft });
  }
  return rows;
}

// --- the electronic warfare --------------------------------------------------

/** OnEwarStart or OnEwarEnd (sourceBallID, moduleID, targetBallID, jammingType), as tactical takes it. */
export interface EwarNotice {
  readonly started: boolean;
  readonly sourceID: number;
  readonly moduleID: number;
  readonly targetID: number;
  readonly jammingType: string;
}

const idOf = (value: JsonValue | undefined): number | null => {
  const id = unwrapLong(value);
  return id === null || id <= 0n || id > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(id);
};

/** OnEwarStart and OnEwarEnd as tactical reads them; null for another notice, or one with no jamming type (LogError). */
export function decodeEwarNotice(method: string, args: readonly JsonValue[]): EwarNotice | null {
  if (method !== "OnEwarStart" && method !== "OnEwarEnd") return null;
  const [source, module, target, type] = args;
  const sourceID = idOf(source);
  const moduleID = idOf(module);
  const targetID = idOf(target);
  if (sourceID === null || moduleID === null || targetID === null || typeof type !== "string" || type === "") return null;
  return { started: method === "OnEwarStart", sourceID, moduleID, targetID, jammingType: type };
}

const jammerKey = (sourceID: number, moduleID: number, targetID: number): string => `${sourceID}:${moduleID}:${targetID}`;

/**
 * tactical.OnEwarStart: a module of another ship on the pilot's own (targetBallID == session.shipid) counted under its
 * jamming type, once (a set of (source, module)); OnEwarEnd: it is taken out whatever ship it was on, and its timer on
 * the button with it (OnEwarEndFromTactical: RemoveTimer(jammingType, (source, module, target))).
 */
export function ewarNoticed(state: BuffBarState, notice: EwarNotice, ownShipID: number | null): BuffBarState {
  const jammers = new Map(state.jammers);
  const of = jammers.get(notice.jammingType) ?? [];
  const same = (each: EwarJammer) => each.sourceID === notice.sourceID && each.moduleID === notice.moduleID;
  if (notice.started) {
    if (ownShipID === null || notice.targetID !== ownShipID || of.some(same)) return state;
    jammers.set(notice.jammingType, [...of, { sourceID: notice.sourceID, moduleID: notice.moduleID }]);
    return { ...state, jammers };
  }
  if (notice.targetID !== ownShipID) return state;
  const kept = of.filter(each => !same(each));
  if (kept.length) jammers.set(notice.jammingType, kept);
  else jammers.delete(notice.jammingType);
  const key = jammerKey(notice.sourceID, notice.moduleID, notice.targetID);
  const jamTimers = new Map(state.jamTimers);
  const timers = (jamTimers.get(notice.jammingType) ?? []).filter(timer => timer.key !== key);
  if (timers.length) jamTimers.set(notice.jammingType, timers);
  else jamTimers.delete(notice.jammingType);
  const activeJams = state.activeJams.filter(jam => jam.jammingType !== notice.jammingType ||
    jam.targetID !== notice.targetID || !same(jam));
  return { ...state, jammers, jamTimers, activeJams };
}

/** One OnJamStart or OnJamEnd, as godma and shipUI take it (the page's decode, bridge/jamNotifications.ts). */
export interface JamNotice {
  readonly active: boolean;
  readonly sourceID: number;
  readonly moduleID: number;
  readonly targetID: number;
  readonly jammingType: string;
  readonly receivedAtMs: number;
  readonly startSimMs?: number;
  readonly durationMs: number;
}

/** Renew the same source, module, target and effect in place. A pilot's
 * outgoing success belongs on the corresponding target, never on the HUD. */
export function jamNoticed(state: BuffBarState, notice: JamNotice, ownShipID: number | null, simNowMs?: number): BuffBarState {
  const { sourceID, moduleID, targetID, jammingType, receivedAtMs: nowMs, startSimMs } = notice;
  if (ownShipID !== null && targetID !== ownShipID && sourceID !== ownShipID) return state;
  const same = (each: ActiveJamCycle) => each.sourceID === sourceID && each.moduleID === moduleID &&
    each.targetID === targetID && each.jammingType === jammingType;
  const run = { startMs: nowMs, endMs: nowMs + notice.durationMs, startSimMs };
  if (notice.active && (!jamRemaining(run, nowMs, simNowMs) ||
    (startSimMs !== undefined && state.activeJams.some(jam => same(jam) && jam.startSimMs !== undefined && jam.startSimMs >= startSimMs)))) {
    return state;
  }
  const activeJams = state.activeJams.filter(each => !same(each) && jamRemaining(each, nowMs, simNowMs) > 0);
  if (notice.active) activeJams.push({ ...run, sourceID, moduleID, targetID, jammingType });
  if (targetID !== ownShipID) return { ...state, activeJams };
  const key = jammerKey(sourceID, moduleID, targetID);
  const jamTimers = new Map(state.jamTimers);
  const timers = (jamTimers.get(jammingType) ?? []).filter(timer => timer.key !== key && jamRemaining(timer, nowMs, simNowMs) > 0);
  if (notice.active) {
    // shipUI.OnJamStart gives the HUD only the time still to run when the
    // notice arrives. The attacker's target icon keeps the full paid cycle.
    const duration = notice.durationMs + (startSimMs !== undefined && simNowMs !== undefined ? startSimMs - simNowMs : 0);
    timers.push({ key, sourceID, startMs: nowMs, endMs: nowMs + duration, startSimMs: simNowMs ?? startSimMs });
  }
  if (timers.length) jamTimers.set(jammingType, timers);
  else jamTimers.delete(jammingType);
  return { ...state, activeJams, jamTimers };
}

/** tactical.ResetJammers, at another station, system or ship; and the bar made anew with its timers (shipUI). */
export function jammersReset(state: BuffBarState): BuffBarState {
  return { ...state, jammers: new Map(), activeJams: [], jamTimers: new Map() };
}

// A ship which left the grid must lose both source icons and timers. Otherwise
// another ship using the same effect can inherit the departed ship's countdown.
export function jammersWithout(state: BuffBarState, present: (ballID: number) => boolean): BuffBarState {
  let changed = false;
  const jammers = new Map<string, readonly EwarJammer[]>();
  for (const [type, list] of state.jammers) {
    const kept = list.filter(each => present(each.sourceID));
    if (kept.length !== list.length) changed = true;
    if (kept.length) jammers.set(type, kept);
  }
  const activeJams = state.activeJams.filter(jam => present(jam.sourceID) && present(jam.targetID));
  if (activeJams.length !== state.activeJams.length) changed = true;
  const jamTimers = new Map<string, readonly JamTimer[]>();
  for (const [type, timers] of state.jamTimers) {
    const kept = timers.filter(timer => present(timer.sourceID));
    if (kept.length !== timers.length) changed = true;
    if (kept.length) jamTimers.set(type, kept);
  }
  return changed ? { ...state, jammers, activeJams, jamTimers } : state;
}

export interface BuffTimer {
  readonly key?: "dot" | "dbuff";
  readonly fromMs: number;
  readonly endMs: number;
}

/** Destiny sends buff and damage-over-time deadlines on the grid clock. Before the
 * first clock sample, fall back to the last known difference from the server. */
export function buffClock(nowMs: number, clockOffsetMs: number, simNowMs?: number): number {
  return simNowMs ?? nowMs + clockOffsetMs;
}

/** UpdateDbuffTimer and UpdateDotTimer keep the original span until the latest expiry changes. */
export function updateBuffTimer(previous: BuffTimer | undefined, key: "dbuff" | "dot", endMs: number, simNowMs: number): BuffTimer {
  return previous?.key === key && previous.endMs === endMs
    ? previous : { key, endMs, fromMs: Math.min(simNowMs, endMs - 200) };
}

export interface BuffRing {
  readonly key: string;
  readonly left: number;
}

/** One DBuff timer and a separate translucent ring per incoming module.
 * A miss has an attacker entry but no timer. Timers can expire before a stop notice. */
export function slotTimerRings(
  timers: readonly JamTimer[] | undefined,
  buff: BuffTimer | undefined,
  nowMs: number,
  clockOffsetMs: number,
  simNowMs?: number,
): BuffRing[] {
  const rings: BuffRing[] = [];
  function add(key: string, remaining: number, duration: number): void {
    if (remaining > 0 && duration > 0) rings.push({ key, left: Math.min(1, remaining / duration) });
  }
  if (buff) {
    const now = buffClock(nowMs, clockOffsetMs, simNowMs);
    add(buff.key ?? "dbuff", buff.endMs - now, buff.endMs - buff.fromMs);
  }
  if (timers) for (const timer of timers) {
    add(timer.key, jamRemaining(timer, nowMs, simNowMs), timer.endMs - timer.startMs);
  }
  return rings;
}

/** One row of a hint (buffButtonsUtil.HintRow): its three columns, or a text across them. */
export interface HintRow {
  readonly col1: string;
  readonly col2: string;
  readonly col3: string;
  readonly fullRowText: string | null;
}

/** What the attackers' rows are written with: the client's words, and its ordering of them (localization Sort). */
export interface EwarHintWriter {
  /** UI/Inflight/NumAttacks. */
  numAttacks(num: number): string;
  /** UI/Inflight/EwarAttacker2 (a pilot in its ship), or UI/Inflight/EwarAttackerNPC2 (the ship alone). */
  attacker(characterID: number | null, shipTypeID: number): string;
  /** UI/Inflight/AndMorewarAttackers. */
  andMore(num: number): string;
  /** UI/Inflight/EwarHints/FailedEwarAttempts. */
  failedAttempts(): string;
  compare(a: string, b: string): number;
}

/** What the ballpark knows of a source (GetInvItem): its type and its pilot, or null for one not in space. */
export type EwarSourceOf = (sourceID: number) => { readonly typeID: number; readonly characterID: number | null } | null;

const MAX_ITEMS_IN_HINT = 6;

/** GetEffectSourcesAndCountByJammingType: each source and how many of its modules are on the ship, by type. */
function effectSources(state: BuffBarState, jammingType: string): Map<number, number> {
  const sources = new Map<number, number>();
  for (const jammer of state.jammers.get(jammingType) ?? []) sources.set(jammer.sourceID, (sources.get(jammer.sourceID) ?? 0) + 1);
  return sources;
}

/** _GetTextForTargetedBuffSource: "Nx" and the attacker, or null for a source not in space. */
function sourceRow(sourceID: number, num: number, sourceOf: EwarSourceOf, write: EwarHintWriter): HintRow | null {
  const item = sourceOf(sourceID);
  if (item === null) return null;
  return { col1: write.numAttacks(num), col2: write.attacker(item.characterID, item.typeID), col3: "", fullRowText: null };
}

/**
 * BuffHintProvider.GetNormalHintList: an ECM slot's attackers as _GetEcmHintItems has them (those with modules jamming
 * now, by name, then under Failed Attempts those whose modules did not, as many as six rows hold), any other slot's
 * as _GetBuffHintItems has them (the six with most modules on the ship, by name); and how many more there are.
 */
export function ewarHintRows(slot: BuffSlot, state: BuffBarState, sourceOf: EwarSourceOf, write: EwarHintWriter, nowMs: number, simNowMs?: number): HintRow[] {
  const sources = effectSources(state, slot.slot);
  const more = (extra: number): HintRow[] => (extra > 0 ? [{ col1: "", col2: write.andMore(extra), col3: "", fullRowText: null }] : []);
  const byName = (rows: HintRow[]) => rows.sort((a, b) => write.compare(a.col2, b.col2));
  if (slot.slot === "electronic") {
    const activeBySource = new Map<number, number>();
    for (const jam of state.activeJams) {
      if (jam.jammingType !== slot.slot || jamRemaining(jam, nowMs, simNowMs) <= 0) continue;
      activeBySource.set(jam.sourceID, (activeBySource.get(jam.sourceID) ?? 0) + 1);
    }
    const aggressors = [...sources].map(([sourceID, moduleCount]) => ({ sourceID, moduleCount, activeCount: activeBySource.get(sourceID) ?? 0 }))
      .sort((a, b) => b.activeCount - a.activeCount);
    const active: HintRow[] = [];
    const inactive: HintRow[] = [];
    for (const each of aggressors) {
      if (each.activeCount > 0) {
        const row = sourceRow(each.sourceID, each.activeCount, sourceOf, write);
        if (row !== null) active.push(row);
      }
      if (each.moduleCount > each.activeCount) {
        const row = sourceRow(each.sourceID, each.moduleCount - each.activeCount, sourceOf, write);
        if (row !== null) inactive.push(row);
      }
    }
    byName(active);
    byName(inactive);
    const rows = active.slice(0, MAX_ITEMS_IN_HINT);
    if (active.length < MAX_ITEMS_IN_HINT && inactive.length > 0) {
      rows.push({ col1: "", col2: "", col3: "", fullRowText: write.failedAttempts() });
      rows.push(...inactive.slice(0, MAX_ITEMS_IN_HINT - active.length));
    }
    return [...rows, ...more(active.length + inactive.length - MAX_ITEMS_IN_HINT)];
  }
  const rows: HintRow[] = [];
  let extra = 0;
  for (const [sourceID, num] of [...sources].sort((a, b) => b[1] - a[1])) {
    if (rows.length >= MAX_ITEMS_IN_HINT) {
      extra = sources.size - rows.length;
      break;
    }
    const row = sourceRow(sourceID, num, sourceOf, write);
    if (row !== null) rows.push(row);
  }
  return [...byName(rows), ...more(extra)];
}
