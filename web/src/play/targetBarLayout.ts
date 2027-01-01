// The target list grows away from its anchor along both axes (targetMgr.py).
export const MAX_TARGET_WIDTH = 110;
export const TARGET_ANCHOR_GAP = 15;
const OBSERVED_TARGET_WIDTH = 160;
const AVG_TARGET_HEIGHT = 200;
const MIN_TARGET_HEIGHT = 170;
const TARGET_PADDING = 10;

export type TargetPosition = readonly [number, number];

export function readTargetPosition(raw: string | null): TargetPosition | null {
  try {
    const value: unknown = raw && JSON.parse(raw);
    if (Array.isArray(value) && value.length === 2 && value.every(n => typeof n === "number" && n >= 0 && n <= 1)) {
      return [value[0], value[1]];
    }
  } catch { /* Use Selected Item if the stored origin is unreadable. */ }
  return null;
}

// Keep the entire 16 px handle available even after resizing the viewport.
const clampAnchor = (value: number, extent: number) => Math.min(Math.max(8, value), Math.max(8, extent - 8));

export function moveTargetAnchor(x: number, y: number, width: number, height: number): TargetPosition {
  return [clampAnchor(x, width) / width, clampAnchor(y, height) / height];
}

export interface TargetBarAnchor { left: number; top: number; width: number; reservedTop?: number; reservedLeft?: number }

// targetMgr.PrepareRowsOrColumns and ArrangeTargets. Retain existing rows when
// targets leave and reflow overflow on a resize, including the wider observer cards.
export function targetGridSize(width: number, height: number, observing: boolean, horizontal: boolean) {
  const cardWidth = observing ? OBSERVED_TARGET_WIDTH : MAX_TARGET_WIDTH;
  const primary = horizontal ? width / cardWidth : height / AVG_TARGET_HEIGHT;
  const secondary = horizontal ? height / AVG_TARGET_HEIGHT : width / cardWidth;
  const capacity = Math.max(1, Math.ceil(primary) - 1); // DoesTargetFit uses strict <
  return { cardWidth, capacity, tracks: Math.max(1, Math.floor(secondary)) };
}

/** Wrap before the system panel. When that would drop a lock, borrow just the
 * columns required to keep the same cards accessible as the unrestricted grid. */
export function targetListWidth(width: number, height: number, horizontal: boolean, count: number, reservedLeft: number) {
  if (reservedLeft <= 0) return width;
  const clear = Math.max(0, width - reservedLeft);
  const { tracks, capacity } = targetGridSize(clear, height, false, horizontal);
  const columns = Math.ceil(count / (horizontal ? tracks : capacity));
  // Horizontal DoesTargetFit uses strict <, vertical tracks accept equality.
  const minimum = columns * MAX_TARGET_WIDTH + (horizontal ? 1 : 0);
  return Math.min(width, Math.max(clear, minimum));
}

export function arrangeTargetRows(ids: readonly number[], previous: readonly (readonly number[])[], width: number, height: number, observing: boolean, horizontal = true) {
  const { cardWidth, capacity: columns, tracks: maxRows } = targetGridSize(width, height, observing, horizontal);
  const remaining = new Set(ids);
  const rows = previous.slice(0, maxRows).map(row => {
    const kept: number[] = [];
    for (const id of row) if (kept.length < columns && remaining.delete(id)) kept.push(id);
    return kept;
  });
  for (const id of remaining) {
    let row = rows.find(r => r.length < columns);
    if (!row) {
      if (rows.length >= maxRows) break;
      rows.push(row = []);
    }
    row.push(id);
  }
  while (rows.length && !rows[rows.length - 1]!.length) rows.pop();
  return { rows, cardWidth };
}

// A pixel saved as a fraction can come back just below the original integer
// (e.g. 232 / 800 * 800). Keep truncation on resize without moving a drag up a pixel.
function anchorPixel(fraction: number, extent: number): number {
  return clampAnchor(Math.floor(fraction * extent + Number.EPSILON * extent), extent);
}

/** GetOriginPosition uses the Selected Item window. Keep top-down rows below a docked gunner's controls. */
export function targetBarOrigin(anchor: TargetBarAnchor | null, width: number, height: number, position: TargetPosition | null = null) {
  let x = width - 300, y = 16;
  let growLeft: boolean | undefined;
  if (position) {
    x = anchorPixel(position[0], width);
    y = anchorPixel(position[1], height);
  } else if (anchor) {
    const left = anchor.left - TARGET_ANCHOR_GAP;
    const right = anchor.left + anchor.width;
    if (anchor.reservedLeft !== undefined) {
      // Automatic Selected Item can be alongside the Overview on short screens.
      // The target list always grows into the space reserved on their left.
      x = clampAnchor(left, width);
      y = anchor.top;
      growLeft = true;
    } else if (right - TARGET_ANCHOR_GAP < width / 2) { x = right - TARGET_ANCHOR_GAP; y = anchor.top; }
    else if (left > width / 2) { x = left; y = anchor.top; }
    else if (anchor.left < x + 8 && right > x - OBSERVED_TARGET_WIDTH) {
      // The default 566 px stack can straddle the midpoint on narrow screens.
      // If the stock fallback would sit behind it, use the less crowded side.
      growLeft = left >= width - right - TARGET_ANCHOR_GAP;
      x = clampAnchor(growLeft ? left : right + TARGET_ANCHOR_GAP, width);
      y = anchor.top;
    }
  }
  const toLeft = growLeft ?? x > width / 2, toTop = y > height / 2;
  return {
    baseLeft: toLeft ? width - x : x,
    baseTop: toTop ? height - y : Math.max(y, anchor?.reservedTop ?? 0),
    toLeft, toTop,
  };
}

// One track is a row in horizontal mode or a column in vertical mode.
// Offsets are measured from the corner nearest the handle.
export interface TargetTrack {
  start: number;
  size: number;
  cards: { id: number; offset: number; span: number; height: number }[];
}

export function targetTracks(
  rows: readonly (readonly number[])[], count: number, cardWidth: number, heightOf: (id: number) => number,
  horizontal: boolean, observing: boolean,
): TargetTrack[] {
  // Vertical lists pad each corresponding line to the tallest card across columns.
  const heights: number[] = [];
  if (!horizontal && !observing) {
    for (const row of rows) row.forEach((id, i) => {
      heights[i] = Math.max(heights[i] ?? 0, heightOf(id) + TARGET_PADDING);
    });
  }
  let start = 0;
  return Array.from({ length: count }, (_, i) => {
    const row = rows[i] ?? [];
    const size = !horizontal ? cardWidth : observing ? AVG_TARGET_HEIGHT
      : Math.max(MIN_TARGET_HEIGHT, ...row.map(heightOf)) + TARGET_PADDING;
    let offset = 0;
    const cards = row.map((id, j) => {
      const span = horizontal ? cardWidth : heights[j] ?? heightOf(id) + TARGET_PADDING;
      // UpdateToBottomAlignment subtracts height with the shared bottom padding.
      // The rings in one line stay level even if their label counts differ.
      const card = { id, offset, span, height: horizontal ? size : span };
      offset += span;
      return card;
    });
    const track = { start, size, cards };
    start += size;
    return track;
  });
}

export interface TargetDrop {
  track: number;
  index: number;
  offset: number;
  full: boolean;
}

// DoRepositionDrag draws the insertion line on the leading edge of a card.
// For right/bottom alignment the UI container orders the line after that card.
export function targetDrop(
  tracks: readonly TargetTrack[], capacity: number, itemID: number, along: number, across: number, reversed: boolean,
): TargetDrop | null {
  const track = tracks.findIndex(t => across >= t.start - 2 && across <= t.start + t.size + 2);
  if (track < 0) return null;
  const { cards } = tracks[track]!;
  const hit = cards.findIndex(c => along >= c.offset && along < c.offset + c.span);
  const index = hit >= 0 ? hit + (reversed ? 1 : 0) : along < 0 ? 0 : cards.length;
  const prev = cards[index - 1];
  const offset = prev ? prev.offset + prev.span : 0;
  return { track, index, offset, full: cards.filter(c => c.id !== itemID).length >= capacity };
}

export function reorderTarget(rows: number[][], itemID: number, drop: TargetDrop): void {
  const source = rows.find(row => row.includes(itemID));
  if (!source) return;
  while (rows.length <= drop.track) rows.push([]);
  const row = rows[drop.track]!;
  const from = source.indexOf(itemID);
  source.splice(from, 1);
  row.splice(drop.index - (source === row && from < drop.index ? 1 : 0), 0, itemID);
}

export interface TargetGrid {
  x: number;
  y: number;
  toLeft: boolean;
  toTop: boolean;
  horizontal: boolean;
  cardWidth: number;
  capacity: number;
  tracks: TargetTrack[];
}

export function targetCorner(grid: TargetGrid, along: number, across: number, width: number, height: number) {
  const x = grid.horizontal ? along : across;
  const y = grid.horizontal ? across : along;
  return {
    left: grid.x + (grid.toLeft ? -x - width : x),
    top: grid.y + (grid.toTop ? -y - height : y),
  };
}

export function targetDropAt(grid: TargetGrid, id: number, left: number, top: number) {
  const x = grid.toLeft ? grid.x - left : left - grid.x;
  const y = grid.toTop ? grid.y - top : top - grid.y;
  const { tracks, capacity, horizontal } = grid;
  const drop = horizontal ? targetDrop(tracks, capacity, id, x, y, grid.toLeft)
    : targetDrop(tracks, capacity, id, y, x, grid.toTop);
  if (!drop) return null;
  const track = tracks[drop.track]!;
  const width = horizontal ? 2 : track.size;
  const height = horizontal ? track.size : 2;
  const line = targetCorner(grid, drop.offset, track.start, width, height);
  return { ...drop, ...line, width, height };
}
