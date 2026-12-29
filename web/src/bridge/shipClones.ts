import { createSignal, readonlySignal } from "../store/signals.ts";
import type { SpaceEntity } from "../store/types.ts";
import { surfaceDistanceMeters } from "../space/overview.ts";
import type { Ask } from "./ask.ts";
import { unwrapLong, unwrapReal } from "./wire.ts";
import { decodeShipClones, type ShipClone } from "./jumpClones.ts";
import { readShipConfig } from "./shipConfig.ts";

type Attributes = Readonly<Record<number, number | null>>;
export const CLONE_VAT_BAY = 23735;

export function cloneFacility(attributes?: Attributes) {
  if (!attributes?.[982]) return null; // canReceiveCloneJumps
  const maximum = attributes[979], distance = attributes[715];
  return {
    capacity: maximum != null && Number.isFinite(maximum) ? Math.max(0, Math.floor(maximum)) : null,
    range: distance != null && distance >= 0 && Number.isFinite(distance) ? distance : null,
  };
}

type Contact = Pick<SpaceEntity, "characterID" | "categoryID" | "position" | "radius" | "geometryAvailable" | "isSelf">;
export function cloneInvitees(contacts: readonly Contact[], pilot: number, range: number | null): number[] {
  const ship = contacts.find(row => row.isSelf);
  if (!ship || ship.geometryAvailable === false || range === null || !Number.isFinite(range)) return [];
  const pilots = new Set<number>();
  for (const other of contacts) {
    const id = other.characterID;
    if (!id || id < 90_000_000 || id === pilot || other.isSelf || other.categoryID === 65 ||
        other.geometryAvailable === false) continue;
    if (surfaceDistanceMeters(ship.position, ship.radius, other.position, other.radius) <= range) pilots.add(id);
  }
  return [...pilots];
}

export interface CloneOffer { readonly host: number; readonly guest: number; readonly ship: number }
interface Port {
  readonly ask: Ask;
  readonly act: Ask;
  readonly prepare: (offer: CloneOffer) => Promise<void>;
  readonly prompt: (offer: CloneOffer, price: number) => { answer: Promise<boolean>; close(): void };
  readonly error: (cause: unknown) => void;
}

function installation(args: readonly unknown[]): CloneOffer | null {
  const fields = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  if (fields.length !== 4) return null;
  const [host, guest, ship] = fields.slice(0, 3).map(field => Number(unwrapLong(field)));
  if (!host || !guest || !ship || host === guest || ![host, guest, ship].every(id => Number.isSafeInteger(id) && id > 0)) return null;
  return { host, guest, ship };
}

/** A ship's roster is scoped to its location binding. Offers can end before a price or an answer comes back. */
export class ShipClones {
  private readonly port: Port;
  private readonly roster = createSignal(0);
  readonly changed = readonlySignal(this.roster);
  private readonly clones = createSignal(0);
  readonly personalChanged = readonlySignal(this.clones);
  private readonly pending = createSignal<CloneOffer | null>(null);
  readonly outgoing = readonlySignal(this.pending);
  private incoming: CloneOffer | null = null;
  private question?: ReturnType<Port["prompt"]>;
  private pilot: number | null = null;
  private ship: number | null = null;
  private system: number | null = null;
  private revision = 0;

  constructor(port: Port) { this.port = port; }

  attach(pilot: number | null, ship: number | null, system: number | null) {
    if (this.pilot === pilot && this.ship === ship && this.system === system) return;
    this.revision++;
    this.pilot = pilot;
    this.ship = ship;
    this.system = system;
    this.pending.set(null);
    this.clearIncoming();
  }

  private clearIncoming() {
    this.incoming = null;
    this.question?.close();
    this.question = undefined;
  }

  private requireShip(ship: number, revision: number) {
    if (!this.pilot || this.ship !== ship || revision !== this.revision) throw new Error("The active ship changed.");
  }

  async load(ship: number, configuration: boolean): Promise<ShipClone[]> {
    const revision = this.revision;
    this.requireShip(ship, revision);
    if (configuration) {
      await readShipConfig(this.port.ask, ship);
      this.requireShip(ship, revision);
    }
    const rows = await this.port.ask("jumpCloneSvc", "GetShipCloneState", []);
    this.requireShip(ship, revision);
    return decodeShipClones(rows, ship);
  }

  async remove(ship: number, clone: ShipClone): Promise<void> {
    const rows = await this.load(ship, false);
    if (!rows.some(row => row.id === clone.id && row.ownerID === clone.ownerID)) throw Error("This clone is no longer installed.");
    await this.port.act("jumpCloneSvc", "DestroyInstalledClone", [clone.id]);
    this.roster.update(value => value + 1);
  }

  async offer(ship: number, guest: number): Promise<void> {
    const host = this.pilot;
    if (!host || ship !== this.ship || !this.system || host === guest || this.pending.get() || !Number.isSafeInteger(guest) ||
        guest < 90_000_000) throw Error("Choose an available pilot in space.");
    const offer = { host, guest, ship };
    this.pending.set(offer);
    try { await this.port.act("jumpCloneSvc", "OfferShipCloneInstallation", [guest]); }
    catch (cause) {
      if (this.pending.get() === offer) this.pending.set(null);
      throw cause;
    }
  }

  async cancel(offer: CloneOffer): Promise<void> {
    if (this.pending.get() !== offer) return;
    await this.port.act("jumpCloneSvc", "CancelShipCloneInstallation", []);
    if (this.pending.get() === offer) this.pending.set(null);
  }

  private async review(offer: CloneOffer) {
    this.clearIncoming();
    this.incoming = offer;
    try {
      const [quote] = await Promise.all([this.port.ask("jumpCloneSvc", "GetPriceForClone", []), this.port.prepare(offer)]);
      if (this.incoming !== offer) return;
      const cost = unwrapReal(quote);
      if (cost === null || !Number.isFinite(cost) || cost < 0) throw Error("The Clone Bay did not quote a valid price.");
      this.question = this.port.prompt(offer, cost);
      const yes = await this.question.answer;
      if (this.incoming !== offer) return;
      this.question = undefined;
      await this.port.act("jumpCloneSvc", yes ? "AcceptShipCloneInstallation" : "CancelShipCloneInstallation", []);
    } catch (cause) {
      if (this.incoming === offer) this.port.error(cause);
    } finally {
      if (this.incoming === offer) this.clearIncoming();
    }
  }

  notice(method: string, args: readonly unknown[]) {
    if (method === "OnJumpCloneCacheInvalidated") { this.clones.update(n => n + 1); return; }
    if (method === "OnShipJumpCloneCacheInvalidated") {
      if (!args.length || Number(unwrapLong(args[0])) === this.ship) this.roster.update(n => n + 1);
      return;
    }
    const offer = installation(args);
    if (!offer || !this.system) return;
    const matches = (other: CloneOffer | null) =>
      other?.ship === offer.ship && other.host === offer.host && other.guest === offer.guest;
    if (method === "OnShipJumpCloneInstallationOffered") {
      if (offer.guest === this.pilot && !matches(this.incoming)) void this.review(offer);
    } else if (method === "OnShipJumpCloneInstallationDone" || method === "OnShipJumpCloneInstallationCanceled") {
      if (matches(this.incoming)) this.clearIncoming();
      if (matches(this.pending.get())) this.pending.set(null);
      if (method === "OnShipJumpCloneInstallationDone" && this.ship === offer.ship) this.roster.update(n => n + 1);
    }
  }
}
