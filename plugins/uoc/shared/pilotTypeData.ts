type Read = (path: string) => Promise<any>;

const skillAttributes = [
  [182, 277], [183, 278], [184, 279],
  [1285, 1286], [1289, 1287], [1290, 1288],
] as const;
const positiveID = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export async function readTypePrices(
  read: Read,
  typeIDs: readonly number[],
  options: { catalogueOnly?: boolean } = {},
) {
  const query = `typeIDs=${typeIDs.join(",")}`;
  const client = await read(`/api/client-data/type-prices?${query}`);
  if (options.catalogueOnly) {
    const categoryID: Record<number, number> = {};
    const published: Record<number, boolean> = {};
    const qualify = (id: number, category: unknown, publication: unknown) => {
      if (!positiveID(category) || typeof publication !== "boolean") return false;
      categoryID[id] = category;
      published[id] = publication;
      return true;
    };
    const unresolved = typeIDs.filter(id => !qualify(id, client?.categoryID?.[id], client?.published?.[id]));
    if (unresolved.length) {
      const dogma = await read(`/api/client-data/dogma-types?typeIDs=${unresolved.join(",")}`);
      if (dogma?.available === true) {
        for (const id of unresolved) {
          const type = dogma.types?.[id];
          // As in the full training review, a runtime-only row does not establish a trainable hull.
          if (!type?.source) qualify(id, type?.categoryID, type?.published);
        }
      }
    }
    return { available: Object.keys(categoryID).length > 0, categoryID, published };
  }
  if (client?.available !== false) return client;

  const dogma = await read(`/api/client-data/dogma-types?${query}`);
  if (dogma?.available !== true) return client;
  const basePrice: Record<number, number | null> = {};
  const published: Record<number, boolean> = {};
  const categoryID: Record<number, number> = {};
  for (const id of typeIDs) {
    const type = dogma.types?.[id];
    // Server-added types stay unproven here, as in requirementsOf.
    if (!positiveID(type?.categoryID) || type.source || typeof type.published !== "boolean")
      return client;
    categoryID[id] = type.categoryID;
    published[id] = type.published;
    basePrice[id] = Number.isFinite(type.basePrice) ? type.basePrice : null;
  }
  return { ...client, available: true, basePrice, published, categoryID };
}

function requirementsOf(type: any): Record<number, number> | null {
  // Server-added types can have a type record without established prerequisites.
  // The client requirements endpoint owns proof for those rows.
  if (
    !positiveID(type?.categoryID) || type.source || !Array.isArray(type.attributes) ||
    !Array.isArray(type.requiredSkills)
  ) return null;
  if (!type.attributes.every((pair: unknown) => Array.isArray(pair) && pair.length === 2 && positiveID(pair[0]))) return null;
  const attributes = new Map<number, number | null>(type.attributes);
  // The endpoint appends mass, capacity, volume and radius even when no
  // Dogma row was read. An empty Dogma result cannot prove zero requirements.
  if (!type.effects?.length && ![...attributes.keys()].some(id => ![4, 38, 161, 162].includes(id))) return null;
  const skills: Record<number, number> = {};
  for (const [skillAttribute, levelAttribute] of skillAttributes) {
    const skill = attributes.get(skillAttribute);
    if (skill == null || skill === 0) continue;
    const level = attributes.get(levelAttribute);
    if (!positiveID(skill) || !positiveID(level) || level > 5) return null;
    skills[skill] = Math.max(skills[skill] ?? 0, level);
  }
  const expected = new Set(type.requiredSkills);
  if (
    expected.size !== Object.keys(skills).length ||
    [...expected].some(id => !positiveID(id) || !Object.hasOwn(skills, id))
  ) return null;
  return skills;
}

/** `known` keeps the Dogma requirements already read, so callers reading in batches share them. */
export async function readRequiredSkills(
  read: Read,
  typeIDs: readonly number[],
  known = new Map<number, Record<number, number>>(),
) {
  const client = await read(`/api/client-data/required-skills?typeIDs=${typeIDs.join(",")}`);
  if (client?.available !== false || client.unknownTypeIDs?.length) return client;

  // Dogma serves one batch at a time. Follow the skill edges to supply the
  // same complete graph that UOC's training and qualification code expects.
  const seen = new Set(typeIDs);
  const pending = [...seen];
  const required: Record<number, Record<number, number>> = {};
  let at = 0;
  while (at < pending.length) {
    const batch = pending.slice(at, at + 50);
    at += batch.length;
    const unread = batch.filter(id => !known.has(id));
    const dogma = unread.length
      ? await read(`/api/client-data/dogma-types?typeIDs=${unread.join(",")}`)
      : { available: true };
    if (dogma?.available !== true) return client;
    for (const id of batch) {
      const skills = known.get(id) ?? requirementsOf(dogma.types?.[id]);
      if (skills === null) return client;
      known.set(id, skills);
      required[id] = skills;
      for (const key of Object.keys(skills)) {
        const skill = Number(key);
        if (seen.has(skill)) continue;
        seen.add(skill);
        pending.push(skill);
      }
    }
  }
  return { available: true, required };
}
