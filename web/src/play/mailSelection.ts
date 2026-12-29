export interface MailSelection {
  readonly anchor: number | null;
  readonly cursor: number | null;
  readonly ids: readonly number[];
}

export const emptyMailSelection: MailSelection = { anchor: null, cursor: null, ids: [] };

/** Work in the currently sorted page. A removed message must never be an action target. */
export function visibleMailSelection(selection: MailSelection, page: readonly number[]): MailSelection {
  const ids = page.filter(id => selection.ids.includes(id));
  const cursor = selection.cursor !== null && page.includes(selection.cursor) ? selection.cursor : ids[0] ?? null;
  return { ids, cursor, anchor: selection.anchor !== null && page.includes(selection.anchor) ? selection.anchor : cursor };
}

export function selectMail(
  previous: MailSelection,
  page: readonly number[],
  id: number,
  range = false,
  toggle = false,
): MailSelection {
  const selected = visibleMailSelection(previous, page);
  if (!page.includes(id)) return selected;
  if (range && selected.anchor !== null) {
    const a = page.indexOf(selected.anchor);
    const b = page.indexOf(id);
    const ids = page.filter((other, i) =>
      (i >= Math.min(a, b) && i <= Math.max(a, b)) || (toggle && selected.ids.includes(other)));
    return { ids, anchor: selected.anchor, cursor: id };
  }
  const ids = toggle
    ? page.filter(other => selected.ids.includes(other) !== (other === id))
    : [id];
  return { ids, anchor: id, cursor: id };
}

/** Right-clicking a selected message keeps the group. Right-clicking outside acts on that row only. */
export function mailActionTargets(selection: MailSelection, page: readonly number[], id: number): readonly number[] {
  if (!page.includes(id)) return [];
  return selection.ids.includes(id) ? page.filter(value => selection.ids.includes(value)) : [id];
}

export interface MailLayout {
  readonly expanded: boolean;
  readonly height: number;
  readonly width: number;
}

export function mailLayout(value: unknown): MailLayout {
  const raw = value && typeof value === "object" ? value as Partial<MailLayout> : null;
  const size = (n: unknown, fallback: number, min: number, max: number) =>
    typeof n === "number" && Number.isFinite(n) ? Math.max(min, Math.min(Math.round(n), max)) : fallback;
  return {
    expanded: typeof raw?.expanded === "boolean" ? raw.expanded : true,
    height: size(raw?.height, 185, 95, 1400),
    width: size(raw?.width, 200, 110, 370),
  };
}
