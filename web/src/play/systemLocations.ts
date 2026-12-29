import { subfolderNameOf, unzipMemo } from "../bridge/locationsList.ts";
import type { ActiveBookmarks, Bookmark } from "../bridge/bookmarks.ts";

const SHARE_DELAY = 120n * 10_000_000n;
const FILETIME_EPOCH = 116_444_736_000_000_000n;
const ticks = (ms: number) => FILETIME_EPOCH + 10_000n * BigInt(Math.floor(ms));

export function availableInSystem(b: Bookmark, system: number | null, pilot: number | null, now: bigint): boolean {
  if (system === null || b.locationID !== system || (b.expiry !== null && b.expiry <= now)) return false;
  return !b.creatorID || b.creatorID === pilot || (b.created !== null && b.created + SHARE_DELAY < now);
}

export type LocationOrder = "label" | "folder" | "expiry";

/** StandaloneBookmarkWnd has no group size limit. Re-evaluate only at a share or expiry boundary. */
export function systemLocations(active: ActiveBookmarks | null, system: number | null, pilot: number | null,
  nowMs: number, query: string, order: LocationOrder, reverse: boolean, translate: (path: string) => string) {
  const now = ticks(nowMs);
  const folders = new Map(active?.folders.filter(f => f.isActive).map(f => [f.folderID, f.folderName]));
  const subfolders = new Map(active?.subfolders.map(s => [s.subfolderID, s]));
  const filter = query.trim().toLowerCase();
  const rows: { bookmark: Bookmark, label: string, folder: string }[] = [];
  let next: bigint | null = null;
  function schedule(time: bigint) {
    if (time > now && (next === null || time < next)) next = time;
  }
  for (const b of active?.bookmarks ?? []) {
    if (!folders.has(b.folderID) || b.locationID !== system || (b.expiry !== null && b.expiry <= now)) continue;
    const label = unzipMemo(b.memo)[0];
    if (!label.toLowerCase().includes(filter)) continue;
    if (!availableInSystem(b, system, pilot, now)) {
      if (b.created !== null) schedule(b.created + SHARE_DELAY + 1n);
      continue;
    }
    if (b.expiry !== null) schedule(b.expiry);
    const sub = b.subfolderID === null ? null : subfolders.get(b.subfolderID);
    const folder = [folders.get(b.folderID), sub?.folderID === b.folderID && subfolderNameOf(sub, translate)].filter(Boolean).join(" / ");
    rows.push({ bookmark: b, label, folder });
  }
  rows.sort((a, b) => {
    const primary = order === "expiry"
      ? Number((a.bookmark.expiry ?? 0n) - (b.bookmark.expiry ?? 0n))
      : a[order].toLowerCase().localeCompare(b[order].toLowerCase());
    return (primary || a.label.localeCompare(b.label) || a.bookmark.bookmarkID - b.bookmark.bookmarkID) * (reverse ? -1 : 1);
  });
  return {
    list: rows.map(r => r.bookmark),
    paths: new Map(rows.map(r => [r.bookmark.bookmarkID, r.folder])),
    refreshAfter: next === null ? null : Math.min(2_147_483_647, Math.ceil(Number(next - now) / 10_000)),
  };
}
