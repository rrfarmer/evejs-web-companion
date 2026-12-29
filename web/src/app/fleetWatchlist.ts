// fleetSvc.TryToRestoreWatchlist retains three days of settings per character.
// Only the newest authoritative roster can decide who is still a member.
export const MAX_WATCHLIST = 100;
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export interface WatchColumns {
  readonly left: readonly number[];
  readonly right: readonly number[];
}

interface SavedWatch {
  readonly at: number;
  readonly members: readonly number[];
  readonly columns: WatchColumns;
}

const uniqueIDs = (given: unknown): number[] => Array.isArray(given)
  ? [...new Set(given.filter((id): id is number => Number.isSafeInteger(id) && id > 0))].slice(0, MAX_WATCHLIST) : [];

export function watchColumns(members: readonly number[], saved?: WatchColumns, two = true): WatchColumns {
  const available = new Set(uniqueIDs(members));
  const take = (ids: readonly number[] | undefined) => uniqueIDs(ids).filter(id => available.delete(id));
  const left = take(saved?.left);
  const right = take(saved?.right);
  return { left: [...left, ...(two ? [] : right), ...available], right: two ? right : [] };
}

// Adjust the drop index for rows removed from above it in the target column.
export function placeWatchMembers(columns: WatchColumns, moved: readonly number[], side: keyof WatchColumns, index = -1): WatchColumns {
  const ordered = uniqueIDs(moved);
  const affected = new Set(ordered);
  const next = {
    left: columns.left.filter(id => !affected.has(id)),
    right: columns.right.filter(id => !affected.has(id)),
  };
  const offset = index < 0 ? next[side].length
    : columns[side].slice(0, index).filter(id => !affected.has(id)).length;
  next[side].splice(offset, 0, ...ordered);
  return next;
}

// WatchListEntry.SortAlphabetically moves only selected pilots, in one block,
// to the first selected row. The other column keeps its relative order.
export function sortWatchMembers(columns: WatchColumns, selected: readonly number[], name: (id: number) => string): WatchColumns {
  const chosen = new Set(selected);
  const rows = [...columns.left, ...columns.right].filter(id => chosen.has(id));
  if (rows.length < 2) return columns;
  const side = columns.left.includes(rows[0]!) ? "left" : "right";
  const index = columns[side].indexOf(rows[0]!);
  rows.sort((a, b) => {
    const first = name(a).toLowerCase(), second = name(b).toLowerCase();
    return first < second ? -1 : first > second ? 1 : a - b;
  });
  return placeWatchMembers(columns, rows, side, index);
}

export function parseSavedWatches(raw: string | null, now: number): Record<string, SavedWatch> {
  const entries: Record<string, SavedWatch> = {};
  try {
    for (const [key, value] of Object.entries(JSON.parse(raw ?? "{}") as Record<string, SavedWatch>)) {
      if (!/^[1-9]\d*$/.test(key) || !value || !Number.isSafeInteger(value.at) || value.at < now - MAX_AGE_MS) continue;
      const members = uniqueIDs(value.members);
      if (members.length) entries[key] = { at: value.at, members, columns: watchColumns(members, value.columns) };
    }
  } catch { /* A broken preference must not prevent opening the watch list. */ }
  return entries;
}

const settingsKey = (pilot: number) => `companion:watchlist:fleet:${pilot}`;

export function readWatchlist(pilot: number, fleet: number): SavedWatch | undefined {
  try {
    const key = settingsKey(pilot);
    return parseSavedWatches(localStorage.getItem(key), Date.now())[fleet];
  } catch { return undefined; }
}

export function saveWatchlist(pilot: number, fleet: number, members: readonly number[], columns?: WatchColumns): void {
  try {
    const key = settingsKey(pilot);
    const now = Date.now();
    const entries = parseSavedWatches(localStorage.getItem(key), now);
    if (!members.length) delete entries[fleet];
    else entries[fleet] = { at: now, members, columns: watchColumns(members, columns ?? entries[fleet]?.columns) };
    localStorage.setItem(key, JSON.stringify(entries));
  } catch { /* Storage is optional. */ }
}
