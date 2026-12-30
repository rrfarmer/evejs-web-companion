import { MIN_WARP_DISTANCE, PROBE_RESULT_LABELS as labels, type ResultRow } from "../bridge/probeResults.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import { WARP_RANGES } from "./flyingDistances.ts";

type Row = Pick<ResultRow, "id" | "name" | "distance">;

interface ResultActions {
  readonly word: (path: string, args?: Record<string, number | string>) => string | null;
  readonly distance: (metres: number) => string;
  readonly warp: (id: string, metres: number) => void;
  readonly fleet?: (id: string) => readonly ContextEntry[];
  readonly align: (id: string) => void;
  readonly bookmark: (id: string, name: string) => void;
  readonly ignore: (ids: readonly string[]) => void;
  readonly ignoreOthers: (ids: readonly string[]) => void;
}

/** Navigation is for the clicked site. Ignoring uses the selected, visible rows
 * (inflight/scannerFiles/scanResults.py, result_menu). */
export function probeResultMenu(
  row: Row, visible: readonly Pick<Row, "id">[], selected: ReadonlySet<string>,
  accurate: boolean, warpRange: number, actions: ResultActions,
): (ContextEntry | null)[] {
  const ids = selected.has(row.id)
    ? visible.filter(r => selected.has(r.id)).map(r => r.id)
    : [row.id];
  const entries: (ContextEntry | null)[] = [];
  const { word, distance } = actions;

  if (accurate && row.distance !== null && row.distance > MIN_WARP_DISTANCE) {
    const range = distance(warpRange);
    entries.push({
      label: word(labels.warpToWithinDistance, { distance: range }) ?? `Warp to Within ${range}`,
      path: labels.warpToWithinDistance,
      run: () => actions.warp(row.id, warpRange),
    }, {
      label: word(labels.warpToWithinMenu, { distance: 0 }) ?? "Warp to Within",
      path: labels.warpToWithinMenu,
      sub: WARP_RANGES.map(({ metres }) => ({
        label: word(labels.warpToWithin, { distance: distance(metres) }) ?? `Within ${distance(metres)}`,
        run: () => actions.warp(row.id, metres),
      })),
    });
    entries.push(...(actions.fleet?.(row.id) ?? []));
  }
  if (accurate) {
    entries.push({
      label: word(labels.alignTo) ?? "Align To", path: labels.alignTo, run: () => actions.align(row.id),
    }, {
      label: word(labels.bookmarkLocation) ?? "Save Location", path: labels.bookmarkLocation,
      run: () => actions.bookmark(row.id, `${row.id} ${row.name}`.trim()),
    }, null);
  }
  entries.push({
    label: word(labels.ignoreResult) ?? "Ignore Result", path: labels.ignoreResult, run: () => actions.ignore(ids),
  }, {
    label: word(labels.ignoreOtherResults) ?? "Ignore Other Results", path: labels.ignoreOtherResults,
    run: () => actions.ignoreOthers(ids),
  });
  return entries;
}

/** Anchor the list below its button when possible, above it near the
 * bottom of the screen. The editor uses the whole desktop. */
export function probePopupOrigin(
  button: Pick<DOMRect, "top" | "bottom" | "right">,
  popup: Pick<HTMLElement, "offsetWidth" | "offsetHeight">,
  width: number, height: number, editor: boolean,
) {
  const w = popup.offsetWidth, h = popup.offsetHeight;
  const left = editor ? (width - w) / 2 : button.right - w;
  const below = button.bottom + 2;
  const above = button.top - h - 2;
  const top = editor ? (height - h) / 2 : below + h > height - 8 && above >= 8 ? above : below;
  return {
    x: Math.round(Math.max(8, Math.min(width - w - 8, left))),
    y: Math.round(Math.max(8, Math.min(height - h - 8, top))),
  };
}
