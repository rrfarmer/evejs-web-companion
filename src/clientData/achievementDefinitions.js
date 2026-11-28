"use strict";

// The 24.02 catalogues are FlatBuffers. Resource-specific readers below use
// the field numbers from the corresponding generated client schemas.
function openCatalogue(bytes, tag, name) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let remainingTables = 50_000;
  const fail = () => { throw new Error(`Invalid ${name} definitions${tag ? ` (${tag})` : ""}.`); };
  const check = (at, size) => {
    if (!Number.isSafeInteger(at) || at < 0 || size < 0 || at + size > b.length) fail();
    return at;
  };
  const u16 = (at) => b.readUInt16LE(check(at, 2));
  const u32 = (at) => b.readUInt32LE(check(at, 4));
  const indirect = (at) => {
    const offset = u32(at);
    if (offset < 4) fail();
    return check(at + offset, 4);
  };
  function table(at) {
    if (--remainingTables < 0) fail();
    const v = at - b.readInt32LE(check(at, 4));
    const fields = u16(v), length = u16(v + 2);
    if (fields < 4 || fields % 2 || length < 4) fail();
    check(v, fields);
    check(at, length);
    const field = (slot, width) => {
      const entry = 4 + 2 * slot;
      const offset = entry < fields ? u16(v + entry) : 0;
      // The producer reuses vtables at matching offsets even across types
      // with different field widths. Bound the decoded width by the buffer.
      if (offset && (offset < 4 || offset >= length)) fail();
      return offset ? check(at + offset, width) : null;
    };
    const ref = (slot) => {
      const f = field(slot, 4);
      return f === null ? null : indirect(f);
    };
    const text = (p) => {
      const n = u32(p);
      check(p + 4, n + 1);
      if (b[p + 4 + n] !== 0) fail();
      return b.toString("utf8", p + 4, p + 4 + n);
    };
    const vector = (slot, read) => {
      const p = ref(slot);
      if (p === null) return [];
      const n = u32(p);
      if (n > remainingTables) fail();
      check(p + 4, n * 4);
      return Array.from({ length: n }, (_, i) => read(indirect(p + 4 + i * 4)));
    };
    function integer(slot, width, read) {
      const f = field(slot, width);
      if (f === null) return 0;
      const value = Number(read.call(b, f));
      if (!Number.isSafeInteger(value)) fail();
      return value;
    }
    return {
      byte: (slot) => integer(slot, 1, b.readUInt8),
      int: (slot) => integer(slot, 4, b.readUInt32LE),
      long: (slot) => integer(slot, 8, b.readBigUInt64LE),
      date: (slot) => integer(slot, 8, b.readBigInt64LE),
      text(slot) {
        const p = ref(slot);
        return p === null ? "" : text(p);
      },
      texts: (slot) => vector(slot, text),
      child(slot) {
        const p = ref(slot);
        return p === null ? null : table(p);
      },
      list: (slot, read) => vector(slot, (p) => read(table(p))),
    };
  }
  if (tag && (b.length < 8 || b.toString("ascii", 4, 8) !== tag)) fail();
  const identifier = (t) => {
    const id = t.text(0).toLowerCase();
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) fail();
    return id;
  };
  return { root: table(indirect(0)), fail, identifier };
}

// AchievementData, achievement_system/client/model/flatbuffer/generated.py.
// Keep localization IDs for the installed client's language.
function readAchievementDefinitions(bytes) {
  const { root, fail, identifier } = openCatalogue(bytes, "ACHV", "achievement");
  const categories = [], achievements = [], seen = new Set();
  const reward = (t) => {
    const kind = [null, "ISK", "SP", "item", "title"][t.byte(1)] ?? null;
    const payload = t.child(2);
    return { id: identifier(t), kind, description: t.int(5), omega: Boolean(t.byte(4)),
      amount: payload && (kind === "ISK" || kind === "SP" || kind === "item") ? payload.long(kind === "item" ? 1 : 0) : null,
      typeID: kind === "item" ? payload?.int(0) ?? null : null,
      titleID: kind === "title" ? payload?.text(0) ?? null : null };
  };
  const categoryMilestone = (t) => ({ id: identifier(t), target: t.int(1), rewards: t.list(2, reward) });
  const achievementMilestone = (t) => ({ id: identifier(t), target: t.long(1), points: t.int(2), rewards: t.list(3, reward) });
  function achievement(t, category) {
    const id = identifier(t);
    if (seen.has(id)) fail();
    seen.add(id);
    achievements.push({ id, category, name: t.int(1), description: t.int(2), flavor: t.int(3), icon: t.text(4),
      milestones: t.list(7, achievementMilestone), releasedAt: t.date(8), expiresAt: t.date(9), archived: Boolean(t.byte(12)),
      visibility: t.byte(14), featured: Boolean(t.child(18)?.byte(2)) });
    return id;
  }
  function category(t, parent, depth = 0) {
    if (depth > 12) fail();
    const id = identifier(t);
    if (seen.has(id)) fail();
    seen.add(id);
    const presentation = t.child(10);
    const row = { id, parent, name: t.int(1), description: t.int(2), icon: t.text(3),
      milestones: t.list(4, categoryMilestone), style: presentation?.text(1) ?? "",
      featured: presentation?.int(2) ?? 0, categories: [], achievements: [] };
    categories.push(row);
    row.categories = t.list(5, (child) => category(child, id, depth + 1));
    row.achievements = t.list(6, (child) => achievement(child, id));
    return id;
  }
  const roots = {};
  for (const [name, slot] of Object.entries({ career: 0, challenges: 1, timeLimited: 2, manual: 4 })) {
    const t = root.child(slot);
    if (t) roots[name] = category(t, null);
  }
  if (!roots.career || !roots.challenges) fail();
  return { roots, categories, achievements };
}

// Titles, cosmetics/client/character/title/model/flatbuffer/generated.py.
// These names are already localized by the published CDN asset.
function readCharacterTitleDefinitions(bytes) {
  const { root, fail, identifier } = openCatalogue(bytes, "TITL", "character title");
  const seen = new Set();
  return root.list(0, t => {
    const id = identifier(t), name = t.text(1);
    if (seen.has(id) || !name) fail();
    seen.add(id);
    return { id, name, visibility: t.byte(3), releasedAt: t.date(4) };
  });
}

// maptags.generated.eve_public.map.Universe: slot 2 lists Systems. Regions and
// constellations can carry this tag too, but the map filter marks only systems.
function readPhasedFieldSystems(bytes) {
  const { root } = openCatalogue(bytes, null, "map tag");
  const tag = "high_mining_content_availability.has_phased_field_exposed";
  return { systems: root.list(2, (row) => row.texts(1).includes(tag) ? row.long(0) : 0)
    .filter(id => id >= 30000000 && id < 40000000) };
}

// The faction warfare system designations from the map tags, as factionwarfare.maptags.client.MapTagDataProvider reads
// them: each solar system's occupancy tag (tag_names OCCUPANCY_TAG_BY_FACTION) with its adjacency tag (ADJACENCY_TAG_BY_STATE),
// and the systems with the bulwark tag.
const OCCUPANCY_TAGS = { "fw_occupancy.minmatar": 500002, "fw_occupancy.amarr": 500003, "fw_occupancy.gallente": 500004,
  "fw_occupancy.caldari": 500001, "fw_occupancy.angel_cartel": 500011, "fw_occupancy.guristas_pirates": 500010 };
const ADJACENCY_TAGS = { adjacency_frontline: "FL", adjacency_secondline: "SL", adjacency_backline: "BL" };
function readSystemDesignations(bytes) {
  const { root } = openCatalogue(bytes, null, "map tag");
  const designations = [], bulwarks = [];
  for (const row of root.list(2, (entry) => ({ id: entry.long(0), tags: entry.texts(1) }))) {
    if (!(row.id >= 30000000 && row.id <= 39999999)) continue;
    if (row.tags.includes("bulwark")) bulwarks.push(row.id);
    for (const [tag, factionID] of Object.entries(OCCUPANCY_TAGS)) {
      if (!row.tags.includes(tag)) continue;
      for (const [adjacency, state] of Object.entries(ADJACENCY_TAGS)) {
        if (row.tags.includes(adjacency)) designations.push([row.id, factionID, state]);
      }
    }
  }
  return { designations, bulwarks };
}

module.exports = { readAchievementDefinitions, readCharacterTitleDefinitions, readPhasedFieldSystems, readSystemDesignations };
