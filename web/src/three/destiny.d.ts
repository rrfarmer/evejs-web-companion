// The BFF's Destiny code, bundled for the browser by the Vite plugin `destiny-for-the-browser`
// (vite.config.ts). Typed loosely: the source is CommonJS with JSDoc, documented where it lives.
declare module "virtual:destiny" {
  export interface Vec3 { x: number; y: number; z: number }
  export interface Ball { id: number | bigint; mode: number; newPos: Vec3; oldPos?: Vec3; newVel: Vec3; radius: number; [k: string]: unknown }
  export interface RemovedBall { id: number | bigint; slim: ReadonlyMap<unknown, unknown>; terminal: boolean }
  export class Ballpark {
    constructor(options?: Record<string, unknown>);
    balls: Map<number | bigint, Ball>;
    ball(id: number | bigint): Ball | undefined;
  }
  export class Park {
    constructor(options?: { ballpark?: Ballpark; [k: string]: unknown });
    ballpark: Ballpark;
    slimItems: Map<number | bigint, ReadonlyMap<unknown, unknown>>;
    damageSeen: Map<number | bigint, number>;
    history: unknown[];
    currentTime: number;
    ego: number | bigint | null;
    validState: boolean;
    resets: number;
    fatalDesyncs: number;
    failed: Set<string>;
    tick(): void;
    /** Step for every whole tick of the sim clock since the last; returns how many steps were taken. */
    onTick(simTime: number): number;
    adjustTimes(delta: number): void;
    timeAdjusted: number;
    onBallClear: (() => void) | null;
    onBallsRemoved: ((gone: readonly RemovedBall[]) => void) | null;
    onEvent: ((name: string, args: readonly unknown[], stamp: number | null) => void) | null;
    fraction(simTime: number): number;
    /** The pilot's ship in this same park now (a boarding, or the capsule): the ego at once or as its ball comes. */
    egoIs(shipID: number): void;
  }
  export const MODE: Record<string, number>;
  export const MODE_NAME: Record<number, string>;
  export function readState(bytes: Uint8Array): unknown;
  export function marshalDecode(bytes: Uint8Array): unknown;
  export function readFeedItem(item: FeedItem, decode: (bytes: Uint8Array) => unknown): { method: string; args: unknown[] };
  export function applyToPark(park: Park, method: string, args: unknown[], guard?: (name: string, fn: () => void) => void): boolean;
  export function rebaseDelta(times: unknown): number | null;
  /** The BFF's overview projection of a park (src/gamePort/spaceProjection.js); rows as /api/bridge/space/snapshot gives them. */
  export function projectSpace(park: Park, options: { solarSystemID: number | null; shipID: number | null; simTime?: number | null; [k: string]: unknown }): unknown;
  export function kindOf(categoryID: number | null, groupID: number | null): string;
  export const CATEGORY: Record<string, number>;
  export const GROUP: Record<string, number>;
  export interface FeedItem { atMs: number; method: string; inner: string }
}
