import assert from "node:assert/strict";
import test from "node:test";
import { searchRelocationDestinations } from "./search.ts";

const system = { id: 30003999, kind: "system", name: "Test System", solarSystemID: 30003999, solarSystemName: "Test System" };
const station = { ...system, id: 60003760, kind: "station", name: "Test System NPC station" };
const structure = { ...system, id: 1_030_000_000_041, kind: "structure", name: "Test System - Freight Annex" };
const hub = { kind: "structure", id: structure.id, name: structure.name, systemID: system.id, systemName: system.name };

function fixture(structureUnavailable = false) {
  const calls: { path: string; query: string; characterID: string | null; token: string | null }[] = [];
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(String(url));
    const query = searchParams.get("q")!;
    const characterID = searchParams.get("characterID");
    const token = new Headers(init?.headers).get("authorization");
    calls.push({ path: pathname, query, characterID, token });
    let available = [station, system];
    if (pathname === "/api/dockable-structures/find") {
      assert.equal(token, "Bearer upwell-account");
      if (structureUnavailable)
        return Response.json({ ok: false, error: "STRUCTURE_SEARCH_UNREADABLE" }, { status: 503 });
      available = characterID === "34" ? [structure] : [];
    } else {
      assert.equal(pathname, "/api/map/find");
      assert.equal(token, "Bearer map-account");
    }
    return Response.json({
      ok: true,
      matches: available.filter((row) => row.name.toLowerCase().includes(query.toLowerCase())),
    });
  };
  const map = { baseUrl: "http://fixture.invalid", fetch, token: "map-account" };
  const forPilot = (characterID: number) => ({
    characterID, options: async () => ({ ...map, token: "upwell-account" }),
  });
  return { map, forPilot, calls };
}

test("Fleet Relocation forwards partial and full Upwell names with the selected pilot's authority", async () => {
  for (const query of ["  freight annex ", structure.name]) {
    const f = fixture();
    const result = await searchRelocationDestinations(query, f.map, f.forPilot(34));
    assert.deepEqual(result, { matches: [hub], issue: "" });
    assert.deepEqual(f.calls, [
      { path: "/api/map/find", query: query.trim(), characterID: null, token: "Bearer map-account" },
      { path: "/api/dockable-structures/find", query: query.trim(), characterID: "34", token: "Bearer upwell-account" },
    ]);
  }
});

test("Upwell matches retain their identity alongside NPC stations and solar systems", async () => {
  const f = fixture();
  const result = await searchRelocationDestinations(system.name, f.map, f.forPilot(34));
  assert.deepEqual(result.matches.map(({ id, kind }) => [id, kind]), [
    [station.id, "station"], [system.id, "system"], [structure.id, "structure"],
  ]);
  const other = await searchRelocationDestinations(system.name, f.map, f.forPilot(12));
  assert.deepEqual(other.matches.map(({ kind }) => kind), ["station", "system"]);
});

test("NPC stations and systems stay available when Upwell lookup fails", async () => {
  const f = fixture(true);
  const result = await searchRelocationDestinations(system.name, f.map, f.forPilot(34));
  assert.deepEqual(result.matches.map(({ kind }) => kind), ["station", "system"]);
  assert.match(result.issue, /Upwell access/);
});
