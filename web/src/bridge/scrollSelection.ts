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
