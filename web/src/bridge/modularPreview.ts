interface ModularHull {
  readonly hull: string;
  readonly race: string;
  readonly groups: readonly (readonly { typeID: number; part: string }[])[];
}

// Published strategic cruiser subsystem graphics from client build 3724492.
// The picker orders types by ID, so its default is the first option in each group.
const group = (firstTypeID: number, slot: number, variants: readonly number[]) =>
  variants.map((variant, index) => ({ typeID: firstTypeID + index, part: `s${slot}v${variant}` }));

const hulls = new Map<number, ModularHull>([
  [29984, { hull: "csc1_t3", race: "caldari", groups: [
    group(45589, 2, [3, 2, 1]), group(45601, 3, [1, 3, 2]),
    group(45613, 4, [2, 1, 3]), group(45625, 1, [3, 2, 1]),
  ] }],
  [29986, { hull: "asc1_t3", race: "amarr", groups: [
    group(45586, 2, [2, 1, 3]), group(45598, 3, [3, 2, 1]),
    group(45610, 4, [3, 1, 2]), group(45622, 1, [2, 3, 1]),
  ] }],
  [29988, { hull: "gsc1_t3", race: "gallente", groups: [
    group(45592, 2, [3, 2, 1]), group(45604, 3, [2, 1, 3]),
    group(45616, 4, [1, 3, 2]), group(45628, 1, [3, 2, 1]),
  ] }],
  [29990, { hull: "msc1_t3", race: "minmatar", groups: [
    group(45595, 2, [1, 2, 3]), group(45607, 3, [2, 3, 1]),
    group(45619, 4, [2, 1, 3]), group(45631, 1, [3, 1, 2]),
  ] }],
]);

export function modularPreviewHull(typeID: number): ModularHull | undefined {
  return hulls.get(typeID);
}

export interface ModularPreviewModel {
  readonly dna: string;
  readonly combination: string;
}

export function modularPreviewModel(hull: ModularHull, selected: readonly number[]): ModularPreviewModel {
  const parts = hull.groups.map((options, index) =>
    (options.find(option => option.typeID === selected[index]) ?? options[0]!).part).sort();
  return {
    dna: `${parts.map(part => `${hull.hull}_${part}`).join(";")}:${hull.race}base:${hull.race}`,
    combination: parts.map(part => part.at(-1)).join(""),
  };
}

export function fittedModularDna(typeID: number | null, subsystemTypeIDs: readonly number[]): string | undefined {
  if (typeID === null) return undefined;
  const hull = modularPreviewHull(typeID);
  if (!hull) return undefined;
  const selected = hull.groups.map(options => options.find(option => subsystemTypeIDs.includes(option.typeID))?.typeID);
  if (!selected.every(id => id !== undefined)) return undefined;
  return modularPreviewModel(hull, selected).dna;
}
