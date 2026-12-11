export function selectScrollRow<T>(
  rows: readonly T[], selected: ReadonlySet<T>, anchor: number | null,
  index: number, shift: boolean, additive: boolean,
): { rows: ReadonlySet<T>; anchor: number | null } {
  const row = rows[index];
  if (row === undefined) return { rows: selected, anchor };
  const next = new Set(additive ? selected : []);
  if (shift && anchor !== null && index !== anchor) {
    const start = Math.min(anchor, index);
    const end = Math.max(anchor, index);
    for (const entry of rows.slice(start, end + 1)) next.add(entry);
    return { rows: next, anchor: additive ? index : anchor };
  }
  if (!shift || !additive) {
    if (next.has(row)) next.delete(row);
    else next.add(row);
  }
  return { rows: next, anchor: index };
}

/** Scroll.BrowseNodes moves the edge opposite the selection anchor on a Shift press. */
export function browseScrollRow<T>(
  rows: readonly T[], selected: ReadonlySet<T>, anchor: number | null,
  upward: boolean, shift: boolean, additive: boolean,
): number {
  const indexes = rows.flatMap((row, index) => selected.has(row) ? [index] : []);
  const first = indexes[0], last = indexes.at(-1);
  if (first === undefined || last === undefined) return upward ? rows.length - 1 : 0;
  if (shift && !additive) {
    const extendsUp = anchor !== null && first < anchor;
    return (extendsUp ? first : last) + (upward ? -1 : 1);
  }
  return upward ? first - 1 : last + 1;
}
