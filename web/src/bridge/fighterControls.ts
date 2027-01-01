import type { Ask } from "./ask.ts";
import type { EwarNotice } from "./buffBar.ts";
import { filetimeToUnixMs } from "./activity.ts";
import type { FighterAbilitySlot } from "./dogma/fighters.ts";
import { abilityArgs, abilityUpdate, cooldownRemaining, readAbilityStates, rearmAt, restrictedAbility, slotKey,
  type AbilityStates, type AimPoint, type FighterSlots } from "./fighterAbilities.ts";
import { ATTRIBUTE_FIGHTER_TUBES, FIGHTER_TUBE_FLAGS } from "./dogma/fighters.ts";
import { decodeShipFighters, squadronsByTube, type ShipSquadron } from "./shipFighters.ts";
import { readDictEntry, readDictPairs, unwrapLong, type JsonValue } from "./wire.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";

/** Keep the definition for each squadron across a lock check or an aimed order. */
export interface FighterAbilityUse { readonly id: number; readonly spec: FighterAbilitySlot }
export interface FighterStock { readonly itemID: number; readonly typeID: number; readonly quantity: number }
const TUBE_TASKS = ["EMPTY", "LOADING", "READY", "UNLOADING", "LAUNCHING", "INSPACE", "RECALLING", "LANDING", "REFUELLING"] as const;
export type TubeTask = typeof TUBE_TASKS[number];

interface TubeStatus {
  readonly task: TubeTask;
  /** Simulation times, in the same milliseconds as ability cooldowns. */
  readonly timing?: readonly [start: number, end: number];
}
export type FighterMovement = ["STOP"] | ["ORBIT" | "FOLLOW", number, number] | ["GOTO_POINT", [number, number, number]];
export interface FighterTube extends TubeStatus {
  readonly flag: number;
  readonly squadron: ShipSquadron | null;
}
export interface FighterPanel {
  readonly shipID: number | null;
  readonly inSpace: boolean;
  readonly tubes: readonly FighterTube[];
  readonly stock: readonly FighterStock[] | null;
  readonly selected: ReadonlySet<number>;
  readonly slots: FighterSlots;
  readonly abilities: AbilityStates;
  readonly incoming: readonly EwarNotice[];
  readonly structure: boolean;
  readonly shipSelected: boolean;
  readonly busy: boolean;
  readonly loading: boolean;
  readonly warning: string | null;
  readonly error: string | null;
}
export interface FighterPorts {
  readonly ask: Ask;
  readonly act: Ask;
  readonly bay: (shipID: number) => Promise<readonly FighterStock[] | null>;
  readonly slots?: (typeIDs: readonly number[]) => Promise<FighterSlots>;
  readonly dialog: (key: string, values: JsonValue, fallback: string) => void;
  /** A named user error is shown in its own dialog and needs no tray warning. */
  readonly refusal: (cause: unknown) => string | null;
}

export const fighterCommands = [
  "CmdLaunchAllFighters", "CmdRecallAllFightersToTubes", "CmdLaunchSelectedFighters", "CmdRecallSelectedFightersToTubes",
  "CmdSelectAllFighters", "CmdDeselectAllFighters", "CmdToggleShipSelection",
  "CmdToggleTubeSelection_0", "CmdToggleTubeSelection_1", "CmdToggleTubeSelection_2", "CmdToggleTubeSelection_3", "CmdToggleTubeSelection_4",
] as const;

const controllerOrbit = 1500;
export function isFighterShortcut(cmd: string): boolean {
  return cmd === "CmdDronesReturnToBay" || cmd === "CmdDronesReturnAndOrbit" || fighterCommands.some(name => name === cmd);
}

const cleanState = (): FighterPanel => ({
  shipID: null, inSpace: false, structure: false, tubes: [], stock: null, selected: new Set(), shipSelected: false,
  abilities: new Map(), slots: new Map(), incoming: [],
  busy: false, loading: false, warning: null, error: null,
});
const rearmWarning = "Could not confirm remaining fighter charges. Refresh the squadron tray to check.";
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
const list = (items: readonly number[]): JsonValue => ({ type: "list", items: [...items] });
const deployed = (tube: FighterTube) => tube.task === "INSPACE" || tube.task === "RECALLING" || tube.task === "LANDING";
const validTask = (s: unknown): s is TubeTask => typeof s === "string" && (TUBE_TASKS as readonly string[]).includes(s);

function tubeStatus(task: TubeTask, from: unknown, until: unknown): TubeStatus {
  if (task === "EMPTY" || task === "READY" || task === "INSPACE") return { task };
  const start = filetimeToUnixMs(unwrapLong(from)), end = filetimeToUnixMs(unwrapLong(until));
  return start !== null && end !== null && end > start ? { task, timing: [start, end] } : { task };
}
const hasItem = (tube: FighterTube): tube is FighterTube & { squadron: ShipSquadron } => !!tube.squadron;

function fighterError(value: unknown) {
  const error = value as { type?: unknown; header?: unknown } | null;
  if (error?.type !== "objectex1" || !Array.isArray(error.header)) return null;
  const [name, args] = error.header;
  if (name?.type !== "token" || name.value !== "eveexceptions.UserError" || !Array.isArray(args) || typeof args[0] !== "string") return null;
  const values: JsonValue = args[1] ?? null;
  const info = readDictEntry(values, "notify") ?? readDictEntry(values, "info");
  return { key: args[0], values, fallback: typeof info === "string" ? info : "The squadron could not carry out that order." };
}

/** One controller per pilot. Tube flags identify a launch, item IDs identify a recall and movement. */
export class FighterControls {
  private readonly ports: FighterPorts;
  private readonly panel = createSignal<FighterPanel>(cleanState());
  readonly state = readonlySignal(this.panel);
  private generation = 0;
  private readVersion = 0;
  private rearmRead: number | null = null;
  // The roster and ability definitions arrive separately. Keep newer member
  // counts only until the current roster is published, scoped to this ship.
  private sizesDuringRead: Map<number, number> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly confirmations = new Set<ReturnType<typeof setTimeout>>();
  private readonly released = new Map<number, number>();
  private readonly tasks = new Map<number, TubeStatus>();

  constructor(ports: FighterPorts) { this.ports = ports; }
  private update(changes: Partial<FighterPanel>) {
    this.panel.update(s => {
      if (changes.tubes && s.incoming.length) {
        const tubes = changes.tubes;
        const kept = s.incoming.filter(n => tubes.some(t => deployed(t) && t.squadron?.itemID === n.targetID));
        if (kept.length !== s.incoming.length) return { ...s, ...changes, incoming: kept };
      }
      return { ...s, ...changes };
    });
  }

  /** A module may affect more than one squadron. Its effect belongs to the target item, never the tube. */
  ewar(notice: EwarNotice) {
    const { inSpace, tubes, incoming } = this.state.get();
    if (!inSpace || !tubes.some(t => deployed(t) && t.squadron?.itemID === notice.targetID)) return;
    const i = incoming.findIndex(item => item.targetID === notice.targetID && item.moduleID === notice.moduleID);
    if (notice.started) {
      const previous = incoming[i];
      if (previous?.sourceID === notice.sourceID && previous.jammingType === notice.jammingType) return;
      const next = incoming.slice();
      next[i < 0 ? next.length : i] = notice;
      this.update({ incoming: next });
    } else if (i >= 0) {
      this.update({ incoming: incoming.filter((_, index) => index !== i) });
    }
  }

  /** Some effects come from an independent ball, such as a drone. They may leave before a stop arrives. */
  retainEffects(present: (ballID: number) => boolean) {
    const { incoming } = this.state.get();
    if (!incoming.length) return;
    const kept = incoming.filter(n => present(n.sourceID) && present(n.moduleID) && present(n.targetID));
    if (kept.length !== incoming.length) this.update({ incoming: kept });
  }

  async attach(shipID: number | null, tubeCount: number, inSpace: boolean, structure = false): Promise<void> {
    const count = shipID !== null && positive(shipID) && positive(tubeCount) ? Math.min(tubeCount, FIGHTER_TUBE_FLAGS.length) : 0;
    const s = this.state.get();
    if (!count) shipID = null;
    if (s.structure === structure && s.shipID === shipID && s.tubes.length === count && (!shipID || s.inSpace === inSpace)) return;
    ++this.generation;
    ++this.readVersion;
    this.sizesDuringRead = null;
    clearTimeout(this.refreshTimer);
    for (const timer of this.confirmations) clearTimeout(timer);
    this.confirmations.clear();
    this.tasks.clear();
    this.released.clear();
    const tubes = FIGHTER_TUBE_FLAGS.slice(0, count).map(flag => ({ flag, task: "EMPTY" as const, squadron: null }));
    this.panel.set({ ...cleanState(), shipID, inSpace, structure, tubes });
    if (shipID !== null) await this.refresh();
  }

  private panelRead: Promise<void> | null = null;

  /** Fitting uses the ship fighter state, including squadrons deployed in space.
   * If the tray has not attached yet, a carrier can still need a direct read. */
  async fittingSquadrons(shipID: number, attributes?: Readonly<Record<number, number | null>>): Promise<ShipSquadron[]> {
    const generation = this.generation;
    const state = this.state.get();
    if (state.shipID === shipID) {
      if (state.loading) await this.panelRead;
      const active = this.state.get();
      if (generation !== this.generation || active.loading || active.error) return [];
      return active.tubes.flatMap(tube => tube.squadron ? [tube.squadron] : []);
    }
    if (state.shipID !== null || !positive(shipID)) return [];
    // The fitted attributes omit zero-valued stats on many ships. Keep the
    // fallback when the fitting read itself was unavailable.
    if (attributes && Object.keys(attributes).length && !positive(attributes[ATTRIBUTE_FIGHTER_TUBES] ?? 0)) return [];
    const answer = await this.ports.ask("fighterMgr", "GetFightersForShip", []).catch(() => null);
    if (generation !== this.generation) {
      return this.state.get().shipID === shipID ? this.fittingSquadrons(shipID, attributes) : [];
    }
    return squadronsByTube(decodeShipFighters(answer));
  }

  refresh(): Promise<void> {
    this.panelRead = this.readPanel();
    return this.panelRead;
  }

  /** Always read both collections. A failed read disables affected orders instead of inventing empty tubes. */
  private async readPanel(): Promise<void> {
    const { shipID } = this.state.get();
    if (!shipID) return;
    clearTimeout(this.refreshTimer);
    const version = ++this.readVersion;
    const sizes = new Map<number, number>();
    this.sizesDuringRead = sizes;
    this.update({ loading: true });
    try {
      const [answer, stock] = await Promise.all([
        this.ports.ask("fighterMgr", "GetFightersForShip", []),
        this.ports.bay(shipID).catch(() => null),
      ]);
      if (version !== this.readVersion) return;
      const read = decodeShipFighters(answer);
      if (!read) throw new Error("Missing fighter data");
      const rows = squadronsByTube(read);
      const types = [...new Set(rows.map(squad => squad.typeID))];
      const slots = types.length ? await this.ports.slots?.(types).catch(() => null) : null;
      if (version !== this.readVersion) return;
      const state = this.state.get();
      if (rows.length !== read.inSpace.length + read.inTubes.length ||
        new Set(rows.map(r => r.itemID)).size !== rows.length ||
        rows.some(r => !state.tubes.some(t => t.flag === r.tubeFlagID))) throw new Error("Inconsistent tube assignments");
      for (const [flag, id] of this.released) {
        if (!read.inSpace.some(r => r.tubeFlagID === flag && r.itemID === id)) this.released.delete(flag);
      }
      const controlled = read.inSpace.filter(r => this.released.get(r.tubeFlagID) !== r.itemID);
      const tubes = state.tubes.map(({ flag }): FighterTube => {
        let squadron = rows.find(r => r.tubeFlagID === flag && this.released.get(flag) !== r.itemID) ?? null;
        const status = this.tasks.get(flag);
        const inSpace = squadron !== null && controlled.includes(squadron);
        if (squadron && inSpace) {
          const size = sizes.get(squadron.itemID);
          if (size !== undefined) squadron = { ...squadron, squadronSize: size };
        }
        if (status) {
          const { task } = status;
          // Status notifications can race a roster read, including a controller release on landing.
          if (inSpace && (task === "RECALLING" || task === "LANDING") ||
              !inSpace && (task === "LOADING" || task === "UNLOADING" || task === "LAUNCHING" || task === "REFUELLING") ||
              !squadron && this.released.has(flag) && task === "LANDING") {
            return { flag, ...status, squadron };
          }
        }
        return { flag, task: !squadron ? "EMPTY" : inSpace ? "INSPACE" : "READY", squadron };
      });
      const abilities = readAbilityStates(answer, controlled, state.abilities);
      this.update({ tubes, stock, slots: slots ?? state.slots, abilities,
        warning: state.warning === rearmWarning ? null : state.warning,
        selected: new Set(tubes.filter(hasItem).map(t => t.squadron.itemID).filter(id => state.selected.has(id))), error: null });
    } catch {
      if (version === this.readVersion) this.update({ error: "Could not read squadron assignments. Refresh to try again." });
    } finally {
      if (version === this.readVersion) {
        this.sizesDuringRead = null;
        this.update({ loading: false });
      }
    }
  }

  /** A spent charge has a server deadline but no later notification. Read all due
   * magazines together, without reloading the bay or locking unrelated orders. */
  async refreshRearmed(now: number): Promise<void> {
    const state = this.state.get(), version = this.readVersion;
    if (!state.inSpace || !state.shipID || state.busy || state.loading || state.error ||
        version === this.rearmRead || !Number.isFinite(now) || now <= 0) return;
    const due = [...state.abilities].filter(([, row]) => (rearmAt(row) ?? Infinity) <= now);
    if (!due.length) return;

    this.rearmRead = version;
    let answer: JsonValue = null;
    try { answer = await this.ports.ask("fighterMgr", "GetFightersForShip", []); }
    catch { /* bounded retry below */ }
    finally { if (this.rearmRead === version) this.rearmRead = null; }
    if (version !== this.readVersion) return;
    const current = this.state.get();
    const deployed = decodeShipFighters(answer)?.inSpace.filter(squad =>
      current.tubes.some(t => t.flag === squad.tubeFlagID && t.squadron?.itemID === squad.itemID &&
        t.squadron.typeID === squad.typeID));
    const roster = readAbilityStates(answer, deployed ?? [], new Map());
    const abilities = new Map(current.abilities);
    let missed = false;
    for (const [key, row] of due) {
      // A new activation, an order or a release during the read takes precedence.
      if (!row.cooldown || abilities.get(key) !== row) continue;
      const fresh = roster.get(key);
      if (fresh?.charges != null && (!fresh.cooldown || fresh.cooldown[1] > row.cooldown[1])) {
        abilities.set(key, fresh);
      } else if (!row.retryAt) {
        // The simulation can still be one step behind the interpolated display clock.
        abilities.set(key, { ...row, retryAt: now + 1_200 });
      } else {
        missed = true;
        abilities.set(key, { ...row, cooldown: null, retryAt: undefined });
      }
    }
    this.update({ abilities, ...(missed && !current.warning ? { warning: rearmWarning } : {}) });
  }

  /** A release notification names the exact item and tube. Discard navigation and ability
   * state immediately. A read started in the same simulation tick can still contain the
   * old assignment until the scene publishes the controller change. */
  private release(itemID: number, flag: number) {
    const p = this.state.get();
    const current = p.tubes.find(t => t.flag === flag);
    if (!p.inSpace || !current || current.squadron?.itemID !== itemID || current.task === "READY") return;
    this.released.set(flag, itemID);
    const status: TubeStatus = (current.task === "LANDING" || current.task === "REFUELLING")
      ? this.tasks.get(flag) ?? { task: current.task } : { task: "EMPTY" };
    this.tasks.set(flag, status);
    const selected = new Set(p.selected);
    selected.delete(itemID);
    const abilities = new Map(p.abilities);
    for (let slot = 0; slot < 3; slot++) abilities.delete(slotKey(itemID, slot));
    this.update({ selected, abilities, tubes: p.tubes.map(t => t === current ? { flag, ...status, squadron: null } : t) });
  }

  /** Server notifications can be interleaved with an order's reply or a session read.
   * Status replay on GetFightersForShip must never trigger another read by itself. */
  notice(method: string, args: readonly unknown[]) {
    const state = this.state.get();
    if (!state.shipID) return;
    if (method === "OnFighterAbilitySlotActivated" || method === "OnFighterAbilitySlotDeactivated") {
      const activated = method === "OnFighterAbilitySlotActivated";
      const id = Number(unwrapLong(args[0]));
      if (!state.inSpace || !state.loading && !state.tubes.some(t => t.squadron?.itemID === id)) return;
      const abilities = abilityUpdate(state.abilities, activated, args);
      if (abilities) this.update({ abilities });
      // A manual stop restarts the cooldown at the stop time. The notice has no replacement timer.
      const previous = state.abilities.get(slotKey(id, Number(unwrapLong(args[1]))));
      if (abilities && !activated && previous?.pending?.kind === "stop" && previous.cooldown) this.invalidate();
      if (!activated && args[2] != null) this.showError(args[2]);
      return;
    }
    if (method === "OnInSpaceSquadronSizeChanged" && state.inSpace) {
      const id = Number(unwrapLong(args[0])), squadronSize = Number(unwrapLong(args[1]));
      if (!positive(id)) return;
      const current = state.tubes.find(t => deployed(t) && t.squadron?.itemID === id);
      if (!positive(squadronSize) || squadronSize > 12) {
        if (current) this.invalidate();
        return;
      }
      this.sizesDuringRead?.set(id, squadronSize);
      if (!current?.squadron) return;
      const squadron = { ...current.squadron, squadronSize };
      this.update({ tubes: state.tubes.map(t => t === current ? { ...t, squadron } : t) });
      return;
    }
    if (method === "OnFighterTubeTaskStatus") {
      const flag = Number(unwrapLong(args[0])), task = args[1];
      if (!validTask(task) || !state.tubes.some(t => t.flag === flag)) return;
      const status = tubeStatus(task, args[2], args[3]);
      this.tasks.set(flag, status);
      this.update({ tubes: state.tubes.map(t => t.flag === flag ? { flag, ...status, squadron: t.squadron } : t) });
      if (args[4] != null) this.showError(args[4]);
      return;
    }
    if (method === "OnFighterTubeContentUpdate" || method === "OnFighterTubeContentEmpty" ||
        method === "OnFighterAddedToController" || method === "OnFighterRemovedFromController") {
      if (method === "OnFighterAddedToController" || method === "OnFighterRemovedFromController") {
        this.sizesDuringRead?.delete(Number(unwrapLong(args[0])));
      }
      if (method === "OnFighterRemovedFromController") this.release(Number(unwrapLong(args[0])), Number(unwrapLong(args[1])));
      if (method === "OnFighterAddedToController") {
        const flag = Number(unwrapLong(args[2]));
        if (state.tubes.some(t => t.flag === flag) && positive(Number(unwrapLong(args[0])))) {
          this.released.delete(flag);
          this.tasks.delete(flag);
        }
      }
      this.invalidate();
    }
  }

  invalidate() {
    const s = this.state.get();
    if (!s.shipID || s.busy) return;
    // One refresh for OnItemsChanged + the paired content and controller updates.
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => { void this.refresh(); }, 100);
  }

  private showError(raw: unknown) {
    const error = fighterError(raw);
    if (error) this.ports.dialog(error.key, error.values, error.fallback);
    else this.update({ warning: "A fighter order was refused. Check the tube and try again." });
  }

  toggle(flag: number) {
    const s = this.state.get();
    const id = s.tubes.find(t => t.flag === flag)?.squadron?.itemID;
    if (!id) return;
    const selected = new Set(s.selected);
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    this.update({ selected });
  }

  /** A tray click can select a ready tube as well as a deployed squadron. Ctrl toggles,
   * Shift extends the selection across occupied tubes and a plain click replaces it. */
  selectTube(flag: number, ctrl: boolean, from: number | null = null) {
    const state = this.state.get();
    const id = state.tubes.find(t => t.flag === flag)?.squadron?.itemID;
    if (!id || state.error) return;
    if (from !== null) {
      const selected = new Set(state.selected);
      for (const t of state.tubes) {
        if (t.squadron && t.flag >= Math.min(from, flag) && t.flag <= Math.max(from, flag)) selected.add(t.squadron.itemID);
      }
      this.update({ selected });
    } else if (ctrl) this.toggle(flag);
    else this.update({ selected: new Set([id]), shipSelected: false });
  }

  clearNavigation() {
    const p = this.state.get();
    if (p.shipSelected || p.selected.size) this.update({ selected: new Set(), shipSelected: false });
  }

  /** A plain click in space selects one controlled object. Ctrl includes it in a group. */
  selectObject(itemID: number, additive: boolean) {
    const s = this.state.get();
    if (!s.shipID || !s.inSpace || itemID !== s.shipID && !s.tubes.some(t => deployed(t) && t.squadron?.itemID === itemID)) return;
    const selected = new Set(additive ? s.selected : []);
    if (itemID !== s.shipID) selected.add(itemID);
    this.update({ selected, shipSelected: !s.structure && (itemID === s.shipID || (additive && s.shipSelected)) });
  }

  command(cmd: string): boolean {
    if (!isFighterShortcut(cmd)) return false;
    // These keys also go to the drone handler, even on a carrier with a fighter tray.
    if (cmd === "CmdDronesReturnToBay") { void this.recall(); return false; }
    if (cmd === "CmdDronesReturnAndOrbit") { void this.orbitShip(false); return false; }
    const s = this.state.get();
    if (!s.shipID) return true;
    switch (cmd) {
      case "CmdSelectAllFighters": this.update({ selected: new Set(s.tubes.filter(hasItem).map(t => t.squadron.itemID)) }); break;
      case "CmdDeselectAllFighters": this.update({ selected: new Set() }); break;
      case "CmdToggleShipSelection": if (!s.structure) this.update({ shipSelected: !s.shipSelected }); break;
      case "CmdLaunchAllFighters": void this.launch(); break;
      case "CmdRecallAllFightersToTubes": void this.recall(); break;
      case "CmdLaunchSelectedFighters": void this.launch(true); break;
      case "CmdRecallSelectedFightersToTubes": void this.recall(true); break;
      default: {
        const tube = s.tubes[Number(cmd.slice(-1))];
        if (tube) this.toggle(tube.flag);
      }
    }
    return true;
  }

  private async order(method: string, args: JsonValue[], refused: string, check?: (answer: JsonValue) => void) {
    const s = this.state.get();
    if (!s.shipID || s.busy || s.loading || s.error) return;
    const own = this.generation;
    this.update({ busy: true, warning: null });
    try {
      const answer = await this.ports.act("fighterMgr", method, args);
      if (own !== this.generation) return;
      if (check) check(answer);
      else if (answer !== true) this.update({ warning: refused });
    } catch (e) {
      if (own === this.generation) {
        const warning = this.ports.refusal(e);
        this.update({ warning: warning === null ? null : warning || refused });
      }
    } finally {
      if (own === this.generation) {
        this.update({ busy: false });
        await this.refresh();
      }
    }
  }

  async load(flag: number, id: number) {
    const s = this.state.get();
    const t = s.tubes.find(t => t.flag === flag);
    const stack = s.stock?.find(item => item.itemID === id);
    if (!t || !stack || !positive(id) || t.task !== "EMPTY" && t.task !== "READY") return;
    // EveSharper reports type, class and squadron limits as named user errors.
    await this.order("LoadFightersToTube", [id, flag], "Could not load that stack. Check the squadron size and the hull’s class limits.");
  }

  async unload(flag: number) {
    if (!this.state.get().tubes.some(t => t.flag === flag && t.squadron && t.task === "READY")) return;
    await this.order("UnloadTubeToFighterBay", [flag], "Could not unload that tube. Check the available space in the fighter bay.");
  }

  /** Resolve the item again after the dialog. A different hull or a replacement in the same tube
   * must never inherit an abandoned squadron's confirmation. */
  async abandon(itemID: number, confirm: () => Promise<boolean>) {
    const valid = () => {
      const p = this.state.get();
      return p.inSpace && p.tubes.some(t => t.task === "INSPACE" && t.squadron?.itemID === itemID);
    };
    const generation = this.generation;
    if (!valid() || !await confirm() || generation !== this.generation || !valid()) return;
    const message = "Could not abandon this squadron.";
    await this.order("CmdAbandonFighter", [itemID], message, reply => {
      if (reply !== true) return this.update({ warning: message });
      const tube = this.state.get().tubes.find(t => t.squadron?.itemID === itemID);
      if (tube) this.release(itemID, tube.flag);
    });
  }

  /** The active ship can take an unassigned squadron even if it has no tubes of its own.
   * Only the game service can confirm that a fighter on the grid is actually abandoned. */
  canRecover(itemID: number) {
    const p = this.state.get();
    return positive(itemID) && !p.structure && !p.busy && !p.loading && !p.error &&
      (!p.shipID || p.inSpace) && !p.tubes.some(t => t.squadron?.itemID === itemID);
  }

  async recover(itemID: number, flag: 5 | 155 | 158): Promise<boolean> {
    if (!this.canRecover(itemID) || ![5, 155, 158].includes(flag)) return false;
    const generation = this.generation;
    const ok = await this.ports.act("fighterMgr", "CmdScoopAbandonedFighterFromSpace", [itemID, flag]);
    if (ok !== true) return false;
    if (generation === this.generation && flag === 158 && this.state.get().shipID) await this.refresh();
    return true;
  }

  private batch(rows: readonly FighterTube[], recall: boolean) {
    if (!this.state.get().inSpace) return;
    const sent = rows.filter(hasItem).filter(t => t.task === (recall ? "INSPACE" : "READY"));
    if (!sent.length) return;
    const key = (t: (typeof sent)[number]) => recall ? t.squadron.itemID : t.flag;
    const method = recall ? "RecallFightersToTubes" : "LaunchFightersFromTubes";
    return this.order(method, [list(sent.map(key))], "The fighter order failed.", answer => {
      const dict = answer as { type?: unknown; entries?: unknown } | null;
      if (dict?.type !== "dict" || !Array.isArray(dict.entries)) {
        this.update({ warning: "No confirmation was received. Check squadron status before repeating the order." });
        return;
      }
      const replies = new Map(readDictPairs(answer).map(([k, v]) => [Number(unwrapLong(k)), v]));
      for (const t of sent) {
        const result = replies.get(key(t));
        if (result != null) this.showError(result);
        else if (recall && result === null && this.state.get().tubes.find(x => x.flag === t.flag)?.task === "INSPACE") {
          this.notice("OnFighterTubeTaskStatus", [t.flag, "RECALLING"]);
        }
      }
    });
  }

  async launch(selectedOnly = false, flag?: number) { await this.batch(this.pick(selectedOnly, flag), false); }
  async recall(selectedOnly = false, flag?: number) { await this.batch(this.pick(selectedOnly, flag), true); }

  private pick(selectedOnly: boolean, flag?: number) {
    const s = this.state.get();
    return s.tubes.filter(hasItem).filter(t => (flag === undefined || t.flag === flag) && (!selectedOnly || s.selected.has(t.squadron.itemID)));
  }

  /** A stale target-bar icon must never stop a new order on a different target. */
  async stopAtTarget(itemID: number, slot: number, targetID: number, now: number): Promise<void> {
    const panel = this.state.get();
    if (panel.abilities.get(slotKey(itemID, slot))?.cycle?.targetID !== targetID) return;
    const squad = panel.tubes.find(t => t.squadron?.itemID === itemID)?.squadron;
    const spec = squad && panel.slots.get(squad.typeID)?.[slot];
    if (spec?.targetMode === "itemTargeted") await this.ability([itemID], slot, spec, true, now, null);
  }

  /** Give an ability order to the deployed squadrons named at the time of the click.
   * A positional command can be aimed long after the panel closed or the carrier changed. */
  async ability(ids: readonly number[], slot: number, spec: FighterAbilitySlot, stop: boolean,
    now: number, security: number | null, target?: number | AimPoint) {
    return this.abilityGroup(ids.map(id => ({ id, spec })), slot, stop, now, security, target);
  }

  async abilityGroup(group: readonly FighterAbilityUse[], slot: number, stop: boolean,
    now: number, security: number | null, target?: number | AimPoint) {
    const s = this.state.get(), spec = group[0]?.spec;
    if (!s.inSpace || !s.shipID || s.error || s.loading || s.busy || !spec?.targetMode) return;
    const deployed = this.pick(false);
    for (const use of group) {
      const row = deployed.find(t => t.task === "INSPACE" && t.squadron.itemID === use.id);
      const actual = row && s.slots.get(row.squadron.typeID)?.[slot];
      if (!actual?.targetMode || actual.abilityID !== use.spec.abilityID) return;
      if (!stop && actual.targetMode !== spec.targetMode) return;
      if (!stop && restrictedAbility(actual, security)) {
        this.update({ warning: "This ability cannot be used in the current security band." });
        return;
      }
    }
    const ids = group.map(use => use.id);
    const targets = new Map(s.abilities);
    const pending = stop ? { kind: "stop" as const } :
      { kind: "start" as const, ...(typeof target === "number" ? { targetID: target } : {}) };
    for (const id of ids) {
      const key = slotKey(id, slot), state = targets.get(key);
      if (!state || state.pending || !!state.cycle !== stop) return;
      if (!stop && (state.charges === 0 || cooldownRemaining(state, now) > 0)) return;
      targets.set(key, { ...state, pending });
    }
    const args = abilityArgs(stop ? { ...spec, targetMode: "untargeted" } : spec, slot, ids, target);
    if (!args) {
      this.update({ warning: spec.targetMode === "itemTargeted" ? "Select a locked target first." : "Choose a point in space." });
      return;
    }
    const generation = this.generation;
    this.update({ abilities: targets, warning: null });
    const clear = (id: number) => {
      const key = slotKey(id, slot), current = this.state.get().abilities;
      const state = current.get(key);
      if (state?.pending !== pending) return false;
      this.update({ abilities: new Map(current).set(key, { ...state, pending: null }) });
      return true;
    };
    try {
      const answer = await this.ports.act("fighterMgr", stop ? "CmdDeactivateAbilitySlots" : "CmdActivateAbilitySlots", args);
      if (generation !== this.generation) return;
      const replies = new Map(readDictPairs(answer).map(([k, v]) => [Number(unwrapLong(k)), v]));
      for (const id of ids) {
        const refusal = replies.get(id);
        if (refusal === null) continue; // only the server's notice sets the active cycle
        clear(id);
        if (refusal === undefined) this.update({ warning: "No confirmation arrived for that squadron. Check its status." });
        else this.showError(refusal);
      }
      // The action reply acknowledges the order. Only a separate notification starts a cycle.
      // If it gets lost, recover from a single fresh roster (including the active cycle replay).
      if (ids.some(id => this.state.get().abilities.get(slotKey(id, slot))?.pending === pending)) {
        const timer = setTimeout(() => {
          this.confirmations.delete(timer);
          if (generation !== this.generation) return;
          const abilities = new Map(this.state.get().abilities);
          let delayed = false;
          for (const id of ids) {
            const key = slotKey(id, slot), state = abilities.get(key);
            if (state?.pending !== pending) continue;
            abilities.set(key, { ...state, cycle: null, pending: null });
            delayed = true;
          }
          if (!delayed) return;
          this.update({ abilities, warning: "Ability status was delayed. Checking squadron assignments." });
          void this.refresh();
        }, 5000);
        this.confirmations.add(timer);
      }
    } catch (cause) {
      if (generation !== this.generation) return;
      for (const id of ids) clear(id);
      this.update({ warning: this.ports.refusal(cause) });
    }
  }

  /** Only a ship can move along with its selected squadrons. */
  navigation() {
    const s = this.state.get();
    const ids = s.inSpace ? this.pick(true).filter(deployed).map(t => t.squadron.itemID) : [];
    return { ids, ship: !s.structure && (!ids.length || s.shipSelected) };
  }

  async move(orders: FighterMovement, ship?: () => Promise<void>) {
    const { ids, ship: includeShip } = this.navigation();
    if (!ids.length) { if (includeShip && ship) await ship(); return; }
    const generation = this.generation;
    // movementFunctions.GoToPoint calls the squadrons first. Follow and Orbit start with the hull.
    if (orders[0] === "GOTO_POINT") {
      const sent = await this.moveFighters(ids, orders);
      if (sent && includeShip && ship && generation === this.generation) await ship();
      return;
    }
    if (includeShip && ship) await ship();
    if (generation === this.generation) await this.moveFighters(ids, orders);
  }

  /** The clicked squadron's menu never moves the rest of the selection or the carrier. */
  async moveOne(itemID: number, action: "orbit" | "stop") {
    const p = this.state.get();
    if (!p.inSpace || !p.shipID || !p.tubes.some(t => t.task === "INSPACE" && t.squadron?.itemID === itemID)) return;
    await this.moveFighters([itemID], action === "orbit" ? ["ORBIT", p.shipID, controllerOrbit] : ["STOP"]);
  }

  private async moveFighters(ids: readonly number[], orders: FighterMovement) {
    const generation = this.generation;
    try {
      await this.ports.act("fighterMgr", "ExecuteMovementCommandOnFighters", [list(ids), ...orders]);
      if (generation === this.generation) this.update({ warning: null });
      return true;
    } catch (cause) {
      if (generation === this.generation) this.update({ warning: this.ports.refusal(cause) });
      return false;
    }
  }

  /** The panel's orbit button uses the selection. The shared drone shortcut calls every flight home. */
  async orbitShip(selectedOnly = true) {
    const p = this.state.get();
    if (!p.inSpace || !p.shipID || p.error || p.loading || p.busy) return;
    const ids = this.pick(selectedOnly).filter(deployed).map(t => t.squadron.itemID);
    if (ids.length) await this.moveFighters(ids, ["ORBIT", p.shipID, controllerOrbit]);
  }
}
