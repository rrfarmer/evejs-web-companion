import type { ShipManeuver } from "../bridge/movementWrites.ts";
import type { ShipWarp } from "../store/types.ts";
import {
  actionIndication, alignDetail, indicationHeader, indicationText, pointText, SHIP_STOPPING_MS,
  type IndicationText, type shipIndication, warpText,
} from "../space/actionIndication.ts";

type Indication = NonNullable<ReturnType<typeof shipIndication>>;
type Words = Readonly<Record<string, string | null | undefined>>;

/** The command and the later ball update use exactly the same two lines. */
export function flightCaption(indication: Indication, name: (id: number | null) => string | null, words: Words): IndicationText {
  if ("followID" in indication) return indicationText(indication, name(indication.followID) ?? "", words);
  const header = indicationHeader(indication.kind, words);
  if ("destinationID" in indication) {
    const destination = indication.destinationName ?? name(indication.destinationID);
    return { header, sub: warpText(indication, destination, words, undefined, "\n") };
  }
  if ("targetID" in indication) return { header, sub: alignDetail(indication, name(indication.targetID), words) };
  return { header, sub: pointText(indication.kind, words) };
}

export function maneuverIndication(order: ShipManeuver): Indication | null {
  if (order.mode === "GOTO") return { kind: "alignTo", targetID: order.targetID, bookmark: order.bookmarkID !== null };
  const follow = actionIndication(order.mode, order.targetID, order.range);
  return follow && { ...follow, followID: order.targetID };
}

/** One temporary slot above the live indication. A later order, shortcut,
 * arrival or scene change retires earlier work, including slow site reads. */
export class TemporaryCaption {
  private generation = 0;
  private text: IndicationText | null = null;
  private until = 0;

  current(now: number): IndicationText | null {
    return now < this.until ? this.text : null;
  }

  clear(): void {
    this.generation++;
    this.text = null;
  }

  /** Native set_temporary_indication ignores a repeat while it is visible. */
  show(text: IndicationText, now: number): (() => boolean) | null {
    const old = this.current(now);
    if (text.header === old?.header && text.sub === old.sub) return null;
    const generation = ++this.generation;
    this.text = text;
    this.until = now + SHIP_STOPPING_MS;
    return () => {
      if (this.generation !== generation) return false;
      this.clear();
      return true;
    };
  }

  beginArrival(): () => boolean {
    const generation = ++this.generation;
    return () => generation === this.generation;
  }
}

/** Warp.py signals an arrival only after the ship's effect stamp went positive.
 * A cancelled alignment, a missing ball and a session handoff are not landings. */
export class WarpArrival {
  private flight: { shipID: number; destinationID: number | null; active: boolean } | null = null;

  get inWarp(): boolean { return this.flight !== null; }
  get destinationID(): number | null { return this.flight?.destinationID ?? null; }

  observe(ship: { itemID: number; mode?: string | null; warp?: ShipWarp | null } | null, gridReset: boolean): { destinationID: number | null } | null {
    if (gridReset || this.flight?.shipID !== ship?.itemID) this.flight = null;
    if (ship?.mode === "WARP") {
      const flight = this.flight ??= { shipID: ship.itemID, destinationID: null, active: false };
      if (ship.warp?.destinationID != null) flight.destinationID = ship.warp.destinationID;
      if ((ship.warp?.effectStamp ?? 0) > 0) flight.active = true;
      return null;
    }
    const previous = this.flight;
    this.flight = null;
    return previous?.active && ship?.mode ? { destinationID: previous.destinationID } : null;
  }
}
