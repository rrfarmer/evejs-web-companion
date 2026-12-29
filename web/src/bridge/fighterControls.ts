import type { Ask } from "./ask.ts";
import { FIGHTER_TUBE_FLAGS } from "./dogma/fighters.ts";
import { decodeShipFighters, squadronsByTube, type ShipSquadron } from "./shipFighters.ts";
import { readDictEntry, readDictPairs, unwrapLong, type JsonValue } from "./wire.ts";
import { createSignal, readonlySignal } from "../store/signals.ts";

export interface FighterStock { readonly itemID: number; readonly typeID: number; readonly quantity: number }
export type TubeTask = "EMPTY" | "READY" | "INSPACE" | "RECALLING" | "LANDING" | "REFUELLING";
export interface FighterTube {
  readonly flag: number;
  readonly task: TubeTask;
  readonly squadron: ShipSquadron | null;
}
export interface FighterPanel {
  readonly shipID: number | null;
  readonly inSpace: boolean;
  readonly tubes: readonly FighterTube[];
  readonly stock: readonly FighterStock[] | null;
  readonly selected: ReadonlySet<number>;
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
  readonly dialog: (key: string, values: JsonValue, fallback: string) => void;
  readonly refusal: (cause: unknown) => string;
}

export const fighterCommands = [
  "CmdLaunchAllFighters", "CmdRecallAllFightersToTubes", "CmdLaunchSelectedFighters", "CmdRecallSelectedFightersToTubes",
  "CmdSelectAllFighters", "CmdDeselectAllFighters", "CmdToggleShipSelection",
  "CmdToggleTubeSelection_0", "CmdToggleTubeSelection_1", "CmdToggleTubeSelection_2", "CmdToggleTubeSelection_3", "CmdToggleTubeSelection_4",
] as const;

const cleanState = (): FighterPanel => ({
  shipID: null, inSpace: false, tubes: [], stock: null, selected: new Set(), shipSelected: false,
  busy: false, loading: false, warning: null, error: null,
});
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
const list = (items: readonly number[]): JsonValue => ({ type: "list", items: [...items] });
const deployed = (tube: FighterTube) => tube.task === "INSPACE" || tube.task === "RECALLING" || tube.task === "LANDING";
const validTask = (s: unknown): s is TubeTask =>
  s === "EMPTY" || s === "READY" || s === "INSPACE" || s === "RECALLING" || s === "LANDING" || s === "REFUELLING";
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
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly tasks = new Map<number, TubeTask>();

  constructor(ports: FighterPorts) { this.ports = ports; }
  private update(changes: Partial<FighterPanel>) { this.panel.update(s => ({ ...s, ...changes })); }

  async attach(shipID: number | null, tubeCount: number, inSpace: boolean): Promise<void> {
    const count = shipID !== null && positive(shipID) && positive(tubeCount) ? Math.min(tubeCount, FIGHTER_TUBE_FLAGS.length) : 0;
    const s = this.state.get();
    if (!count) shipID = null;
    if (s.shipID === shipID && s.tubes.length === count && (!shipID || s.inSpace === inSpace)) return;
    ++this.generation;
    ++this.readVersion;
    clearTimeout(this.refreshTimer);
    this.tasks.clear();
    const tubes = FIGHTER_TUBE_FLAGS.slice(0, count).map(flag => ({ flag, task: "EMPTY" as const, squadron: null }));
    this.panel.set({ ...cleanState(), shipID, inSpace, tubes });
    if (shipID !== null) await this.refresh();
  }

  /** Always read both collections. A failed read disables affected orders instead of inventing empty tubes. */
  async refresh(): Promise<void> {
    const { shipID } = this.state.get();
    if (!shipID) return;
    clearTimeout(this.refreshTimer);
    const version = ++this.readVersion;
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
      const state = this.state.get();
      if (rows.length !== read.inSpace.length + read.inTubes.length ||
        new Set(rows.map(r => r.itemID)).size !== rows.length ||
        rows.some(r => !state.tubes.some(t => t.flag === r.tubeFlagID))) throw new Error("Inconsistent tube assignments");
      const tubes = state.tubes.map(({ flag }): FighterTube => {
        const squadron = rows.find(r => r.tubeFlagID === flag) ?? null;
        const status = this.tasks.get(flag);
        const inSpace = squadron !== null && read.inSpace.includes(squadron);
        const task = !squadron ? "EMPTY" : inSpace
          ? status === "RECALLING" || status === "LANDING" ? status : "INSPACE"
          : status === "REFUELLING" ? status : "READY";
        return { flag, task, squadron };
      });
      this.update({ tubes, stock, selected: new Set(rows.map(r => r.itemID).filter(id => state.selected.has(id))), error: null });
    } catch {
      if (version === this.readVersion) this.update({ error: "Could not read squadron assignments. Refresh to try again." });
    } finally {
      if (version === this.readVersion) this.update({ loading: false });
    }
  }

  /** Server notifications can be interleaved with an order's reply or a session read.
   * Status replay on GetFightersForShip must never trigger another read by itself. */
  notice(method: string, args: readonly unknown[]) {
    const state = this.state.get();
    if (!state.shipID) return;
    if (method === "OnFighterTubeTaskStatus") {
      const flag = Number(unwrapLong(args[0])), task = args[1];
      if (!validTask(task) || !state.tubes.some(t => t.flag === flag)) return;
      this.tasks.set(flag, task);
      this.update({ tubes: state.tubes.map(t => t.flag === flag ? { ...t, task } : t) });
      if (args[4] != null) this.showError(args[4]);
      return;
    }
    if (method === "OnFighterTubeContentUpdate" || method === "OnFighterTubeContentEmpty" ||
        method === "OnFighterAddedToController" || method === "OnFighterRemovedFromController") {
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

  /** A plain click in space selects one controlled object. Ctrl includes it in a group. */
  selectObject(itemID: number, additive: boolean) {
    const s = this.state.get();
    if (!s.shipID || !s.inSpace || itemID !== s.shipID && !s.tubes.some(t => deployed(t) && t.squadron?.itemID === itemID)) return;
    const selected = new Set(additive ? s.selected : []);
    if (itemID !== s.shipID) selected.add(itemID);
    this.update({ selected, shipSelected: itemID === s.shipID || (additive && s.shipSelected) });
  }

  command(cmd: string): boolean {
    if (!fighterCommands.some(name => name === cmd)) return false;
    const s = this.state.get();
    if (!s.shipID) return true;
    switch (cmd) {
      case "CmdSelectAllFighters": this.update({ selected: new Set(s.tubes.filter(hasItem).map(t => t.squadron.itemID)) }); break;
      case "CmdDeselectAllFighters": this.update({ selected: new Set() }); break;
      case "CmdToggleShipSelection": this.update({ shipSelected: !s.shipSelected }); break;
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
      if (own === this.generation) this.update({ warning: this.ports.refusal(e) || refused });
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
    if (t.squadron && t.squadron.typeID !== stack.typeID) return;
    await this.order("LoadFightersToTube", [id, flag], "Could not load that stack. Check the squadron size and the hull’s class limits.");
  }

  async unload(flag: number) {
    if (!this.state.get().tubes.some(t => t.flag === flag && t.squadron && t.task === "READY")) return;
    await this.order("UnloadTubeToFighterBay", [flag], "Could not unload that tube. Check the available space in the fighter bay.");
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

  /** GetSelectedShipAndFighters always includes the hull when no deployed squadron is selected. */
  navigation() {
    const s = this.state.get();
    const ids = s.inSpace ? this.pick(true).filter(deployed).map(t => t.squadron.itemID) : [];
    return { ids, ship: !ids.length || s.shipSelected };
  }

  async move(orders: ["STOP"] | ["ORBIT" | "FOLLOW", number, number] | ["GOTO_POINT", [number, number, number]],
             ship?: () => Promise<void>) {
    const { ids, ship: includeShip } = this.navigation();
    if (!ids.length) { if (ship) await ship(); return; }
    const generation = this.generation;
    if (includeShip && ship) await ship();
    if (generation !== this.generation) return;
    try {
      await this.ports.act("fighterMgr", "ExecuteMovementCommandOnFighters", [list(ids), ...orders]);
      if (generation === this.generation) this.update({ warning: null });
    } catch (cause) {
      if (generation === this.generation) this.update({ warning: this.ports.refusal(cause) });
    }
  }

  async orbitShip() {
    const id = this.state.get().shipID;
    if (id) await this.move(["ORBIT", id, 1500]);
  }
}
