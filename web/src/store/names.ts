// Names-everywhere name cache (goal R7c).
//
// Every UI tab used to show raw numeric IDs (typeIDs, corp/alliance/faction/
// character IDs, agent IDs, station/system IDs). This module is the shared
// vocabulary for turning those into names: the kinds the batch /api/names route
// understands, the key format the store slice is keyed by, and the pure
// `displayName` reader the Svelte components use (ID until the name arrives,
// then the name; the raw ID stays the fallback for a definitive "unknown").
//
// The resolution itself (batching, caching, no-refetch, no-block) lives in
// app/flow.ts (createNameCache) and pushes results into the store's `names`
// slice via the `names/resolved` feed event; components are pure readers.

/**
 * The entity kinds the batch resolver understands. Mirrors the server-side
 * resolveOneName switch (src/staticData.js). `owner` resolves an ID whose
 * entity type is unknown at the call site (a station owner or a standings
 * `fromID` — a corp, faction, character, or alliance) by trying each in turn.
 *
 * R38 — `structure` is a PLAYER-OWNED Upwell structure, the one kind that is
 * runtime data rather than static reference data. Callers that cannot tell a
 * structure from an NPC station do not need to: `station` resolves either, so
 * every existing caller picked up structure names without changing. Use
 * `structure` only where the call site genuinely knows.
 */
export type NameKind =
  | "type"
  | "typeGroup"
  | "typeCategory"
  /**
   * A typeID -> its PROPULSION effect name, or null for anything that is not an
   * afterburner/MWD. The one kind here that does not answer a display name: it
   * returns the server's own `moduleBonusAfterburner` /
   * `moduleBonusMicrowarpdrive`, which is never shown to a player.
   *
   * It is a name kind anyway because it is the same question in the same shape
   * — one typeID against the static tables, batched and cached per key — and
   * because the answer is needed in two places that would otherwise each invent
   * their own route: telling an afterburner from an MWD (SDE group 46 holds
   * both, so no group name can), and naming the effect a Deactivate must carry
   * for a prop mod to actually stop.
   */
  | "propulsionEffect"
  | "category"
  /** An inventory group by its own ID (evetypes.GetGroupNameByGroup): a probe scanner result's group. */
  | "group"
  | "corporation"
  | "alliance"
  | "faction"
  | "character"
  | "agent"
  | "station"
  | "localizedStation"
  | "localizedAgent"
  | "localizedType"
  | "localizedSystem"
  | "localizedCorporation"
  | "localizedFaction"
  | "structure"
  | "system"
  | "region"
  | "constellation"
  /** A station -> its type's name: the group in a station's default bookmark name. */
  | "stationType"
  /** A solar system -> its constellation's name: the Locations window's CON. */
  | "systemConstellation"
  /** A solar system -> its region's name: the Locations window's REG. */
  | "systemRegion"
  /** A planet by its number, as cfg.evelocations names one ("Muvolailen X"): the planets window's launches. */
  | "planet"
  /**
   * A named item by its own ID, as cfg.evelocations names it (a ship, a container: uix.GetItemName), asked of the game
   * server as the client asks it (config.GetMultiLocationsEx) and kept from its OnCfgDataChanged.
   */
  | "evelocation"
  | "owner"
  /** A player owner's cfg.eveowners.typeID, kept as a decimal string for an exact showinfo character link. */
  | "ownerType"
  /** An owner's kind: the group its type is in, by name (Character, Corporation, Alliance, Faction). */
  | "ownerGroup";

/** One name request: resolve `id` as `kind`. */
export interface NameRef {
  readonly kind: NameKind;
  readonly id: number;
}

/**
 * The names slice: resolved names keyed by `${kind}:${id}`. A string is a
 * resolved name; null is a definitive "unknown" (cached so it is never
 * refetched); an absent key means "not resolved yet" (show the ID).
 */
export interface NamesState {
  readonly resolved: Readonly<Record<string, string | null>>;
  /**
   * The security each solar system asked about was made with, by its ID: null for an ID that is no system's,
   * and no entry for one not answered yet. Static reference data, kept as names are.
   */
  readonly systemSecurity: Readonly<Record<number, number | null>>;
  /**
   * The jumps on the autopilot's route between two solar systems, by "<from>:<to>": null where there is
   * no route, and no entry for a pair not worked out yet. With the settings as the client has them at first.
   */
  readonly autopilotJumps: Readonly<Record<string, number | null>>;
}

/**
 * The retail client's own text for the server's labels, as templates with
 * their parameters left in (web/src/bridge/clientWords.ts). A string is the
 * client's text; null is "the client has none for this label" (or there is no
 * client to read); an absent key means "not asked yet". Kept for the app's
 * life, as names are: a label's text does not change.
 */
export interface WordsState {
  /** Whether the BFF has a client install to read; null until the first answer. */
  readonly available: boolean | null;
  readonly language: string | null;
  readonly templates: Readonly<Record<string, string | null>>;
}

/** The store-slice key for a (kind, id) pair. */
export function nameKey(kind: NameKind, id: number): string {
  return `${kind}:${id}`;
}

/**
 * The display string for an ID: the resolved name if the cache has one, else
 * the `fallback` (defaults to the raw ID as a string). A null/absent id yields
 * `fallback ?? "—"`. Pure — components call this while reading the `names`
 * slice, so they re-render when a name arrives.
 */
export function displayName(
  resolved: Readonly<Record<string, string | null>>,
  kind: NameKind,
  id: number | null | undefined,
  fallback?: string,
): string {
  if (id === null || id === undefined || !Number.isFinite(id) || id <= 0) {
    return fallback ?? "—";
  }
  const name = resolved[nameKey(kind, id)];
  return name ?? fallback ?? String(id);
}

/**
 * The resolved display name for an ID, or a NON-ID `fallback` (default "—") when
 * the name has not resolved yet or is a definitive "unknown". Unlike
 * `displayName`, this NEVER returns the raw numeric ID — the R7d rule that a
 * player never sees a game ID rendered as data. Use it for every rendered name
 * cell; the raw ID belongs only in interactive inputs, `{#each}` keys, and
 * onclick args. Pure — components call it while reading the `names` slice, so
 * they re-render when a name arrives.
 */
export function resolvedName(
  resolved: Readonly<Record<string, string | null>>,
  kind: NameKind,
  id: number | null | undefined,
  fallback = "—",
): string {
  if (id === null || id === undefined || !Number.isFinite(id) || id <= 0) {
    return fallback;
  }
  return resolved[nameKey(kind, id)] ?? fallback;
}
