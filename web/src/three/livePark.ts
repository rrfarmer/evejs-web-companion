// The play page's own ballpark, fed live by the BFF (GET /api/play/destiny) and stepped by the pilot's sim
// clock, as the retail client's michelle steps its park. Every frame: step the park to the clock
// (Park.onTick) and draw each ball where the client would (Ballpark.drawn, ClientBall::InterpolatedPosition).
// The code is the BFF's own (virtual:destiny), so the BFF's park and this one agree tick for tick.

import { createSignal } from "../store/signals.ts";
import { MoonDrillGrid } from "./moonDrillGrid.ts";
import { MountedEffects } from "../bridge/mountedEffects.ts";
import { Tethers } from "../bridge/tether.ts";
import { MissileFrames } from "./missileFrames.ts";
import { CloakTransitions } from "../play/cloakTransition.ts";
import { WarpAttempts } from "../play/warpAttempts.ts";
import { Park, Ballpark, kindOf, marshalDecode, readFeedItem, applyToPark, type Ball, type FeedItem } from "virtual:destiny";

interface ClockSample { simTime: number; simDilation?: number }
export interface FeedHello extends ClockSample { solarSystemID: number | null; shipID: number | null; characterID: number; timeAdjusted?: number; reset?: boolean }

export class LivePark {
  readonly moonDrills = new MoonDrillGrid();
  readonly mountedEffects = new MountedEffects();
  readonly tethers = new Tethers();
  readonly cloaks = new CloakTransitions();
  readonly warpAttempts = new WarpAttempts();
  readonly missileFrames = new MissileFrames(kindOf);
  park = this.createPark();
  /** The hull whose SetState, including replayed effects, has been applied. */
  readonly readyHull = createSignal<number | null>(null);
  /** Who hears the park's special effects (michelle.OnSpecialFX: weapons fire, warping, repairs...), each its arguments. */
  readonly fxListeners = new Set<(name: string, args: readonly unknown[]) => void>();
  readonly failures: string[] = [];
  hello: FeedHello | null = null;
  items = 0;
  /** How many times the park has been made anew (a new system, docking, undocking). */
  resets = 0;
  status: "connecting" | "live" | "ended" | "error" = "connecting";
  private source: EventSource | null = null;
  /** The pilot's sim clock less performance.now() at the current grid rate. */
  private offset: number | null = null;
  private rate = 1;
  private effectClock: { time: number; readAt: number; rate: number } | null = null;
  private lastSim = -Infinity;
  private readonly listeners = new Set<() => void>();

  /** Listen to `url` (the feed route with the session token in its query, as EventSource cannot send headers). */
  connect(url: string): void {
    this.close();
    const source = new EventSource(url);
    this.source = source;
    source.addEventListener("hello", (e) => {
      this.hello = JSON.parse((e as MessageEvent).data) as FeedHello;
      // The pilot's ballpark let go or made anew (docked, undocked, a new system): michelle.UpdateBallpark releases the
      // old park and makes a new one, which the new system's SetState fills.
      if (this.hello.reset) {
        this.moonDrills.reset();
        this.mountedEffects.reset();
        this.tethers.reset();
        this.cloaks.reset();
        this.missileFrames.clear();
        this.warpAttempts.clear();
        this.park = this.createPark();
        this.items = 0;
        this.resets++;
      } else if (this.hello.shipID) {
        // The same park, the pilot in another ship in it (its capsule, its ship blown up): gameui's
        // _HandleSessionChangeInSpace makes that ship the park's ego, at once or as its ball comes (Park.egoIs).
        this.park.egoIs(this.hello.shipID);
      }
      // A new grid clock can rebase a running park. The feed reports the
      // cumulative adjustment, including any rebases we already received.
      const delta = (this.hello.timeAdjusted ?? this.park.timeAdjusted) - this.park.timeAdjusted;
      if (delta) {
        this.park.adjustTimes(delta);
        this.mountedEffects.adjustTimes(delta);
        this.cloaks.adjustTimes(delta);
      }
      if (this.hello.reset || delta) {
        this.offset = null;
        this.lastSim = -Infinity;
      }
      this.setClock(this.hello.simTime, this.hello.simDilation);
      this.status = "live";
      this.changed();
    });
    source.addEventListener("clock", (e) => {
      const sample = JSON.parse((e as MessageEvent).data) as ClockSample;
      this.setClock(sample.simTime, sample.simDilation);
    });
    source.addEventListener("destiny", (e) => {
      const item = JSON.parse((e as MessageEvent).data) as FeedItem & Pick<ClockSample, "simDilation">;
      this.setClock(item.atMs, item.simDilation);
      this.apply(item);
    });
    source.addEventListener("ended", () => { this.status = "ended"; this.changed(); source.close(); });
    source.onerror = () => { if (this.status !== "ended") { this.status = "error"; this.changed(); } };
  }

  private createPark(): Park {
    // The feed names the pilot. Park follows the current ego across in-space ship changes.
    const park = new Park({ ballpark: new Ballpark(), pilot: () => ({ charID: this.hello?.characterID }) });
    // A fresh SetState can replace an observation without changing solar systems.
    // Clear the previous phases before Park replays the ones still on grid.
    park.onBallClear = () => {
      this.mountedEffects.reset();
      this.tethers.reset();
      this.cloaks.reset();
      this.missileFrames.clear();
      this.warpAttempts.clear();
    };
    park.onBallsRemoved = gone => this.missileFrames.removed(gone, park.ballpark.balls, performance.now());
    park.onEvent = (name, args) => {
      if (name === "OnSpecialFX") {
        this.moonDrills.onEffect(args);
        this.warpAttempts.hear(park.ego, args);
        this.mountedEffects.hear(args, this.effectSimNow() ?? this.simNow());
        this.tethers.hear(args);
      }
      if (name === "OnSpecialFX" || name === "CloakBall" || name === "UncloakBall") {
        this.cloaks.hear(name, args, this.effectSimNow() ?? this.simNow());
      }
      for (const fn of this.fxListeners) { try { fn(name, args); } catch { /* a listener's failure is its own */ } }
    };
    return park;
  }

  close(): void {
    this.source?.close();
    this.source = null;
    this.effectClock = null;
    this.moonDrills.reset();
    this.mountedEffects.reset();
    this.tethers.reset();
    this.cloaks.reset();
    this.missileFrames.clear();
    this.warpAttempts.clear();
    this.readyHull.set(null);
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private syncReadyHull(): void {
    const { validState, ego } = this.park;
    const hull = this.status === "live" && validState && ego != null && this.park.ballpark.balls.has(ego) ? Number(ego) : null;
    this.moonDrills.sync(hull, this.park.ballpark.balls);
    this.readyHull.set(hull);
  }

  private changed(): void {
    this.syncReadyHull();
    for (const fn of this.listeners) fn();
  }

  /** One feed item into the park, as michelle hands it a notification. */
  apply(item: FeedItem): void {
    const { method, args } = readFeedItem(item, marshalDecode);
    // Step to the moment the item arrived before applying it, as the BFF's park had stepped when it got it.
    this.park.onTick(this.simNow());
    if (method === "OnWormholeJumpCancel") {
      for (const fn of this.fxListeners) { try { fn(method, []); } catch { /* a listener's failure is its own */ } }
    }
    const before = this.park.timeAdjusted;
    applyToPark(this.park, method, args, (name, fn) => {
      try { fn(); } catch (e) { this.failures.push(`${name}: ${(e as Error).message}`); }
    });
    if (before !== this.park.timeAdjusted) {
      const delta = this.park.timeAdjusted - before;
      this.mountedEffects.adjustTimes(delta);
      this.cloaks.adjustTimes(delta);
    }
    this.items++;
    this.syncReadyHull();
  }

  private setClock(simTime: number, simDilation = 1): void {
    const receivedAt = performance.now();
    const offset = simTime - receivedAt * simDilation;
    if (this.offset !== null) this.offset += receivedAt * (this.rate - simDilation);
    this.rate = simDilation;
    // Readings arrive late by the trip from the BFF; keep the latest, never letting the clock run back.
    this.offset = this.offset === null ? offset : Math.max(this.offset - 50, Math.min(this.offset + 1000, offset));
    this.effectClock = { time: simTime, readAt: receivedAt, rate: simDilation };
  }

  /** The render-time global simulation clock follows the rate in the feed sample. */
  effectSimNow(): number | undefined {
    const clock = this.effectClock;
    return clock ? clock.time + (performance.now() - clock.readAt) * clock.rate : undefined;
  }

  /** The pilot's sim clock now, in milliseconds; never earlier than a reading already used. */
  simNow(): number {
    if (this.offset === null) return 0;
    this.lastSim = Math.max(this.lastSim, performance.now() * this.rate + this.offset);
    return this.lastSim;
  }

  /** Step the park to the clock; call once per frame. */
  frame(): number {
    if (this.offset === null) return 0;
    const steps = this.park.onTick(this.simNow());
    if (steps > 0) this.syncReadyHull();
    if (this.park.validState) {
      const now = this.effectSimNow() ?? this.simNow();
      const { ballpark, ego } = this.park;
      this.mountedEffects.step(now, ballpark.balls);
      this.tethers.prune(ballpark.balls);
      if (ego !== null && Number(ballpark.ball(ego)?.isCloaked) > 0) this.cloaks.recover(Number(ego), now);
      this.cloaks.prune(ballpark.balls, now);
    }
    return steps;
  }

  /** Where the client draws a ball now, and how fast it is going (EVE's own left-handed space). */
  drawn(ball: Ball): { p: { x: number; y: number; z: number }; v: { x: number; y: number; z: number } } {
    return (this.park.ballpark as unknown as { drawn(b: Ball, t: number): { p: { x: number; y: number; z: number }; v: { x: number; y: number; z: number } } }).drawn(ball, this.simNow());
  }

  balls(): IterableIterator<Ball> {
    return this.park.ballpark.balls.values();
  }
}
