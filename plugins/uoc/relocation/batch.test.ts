import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import test from "node:test";
import { startRelocationBatch, type RelocationProgress } from "./batch.ts";
import {
  groupRelocationPilots,
  relocationRun,
  type RelocationDestination,
  type RelocationPilot,
} from "./model.ts";

const target: RelocationDestination = { kind: "station", id: 60003760, systemID: 30000142 };
const pilot = (characterID: number, accountName: string, dockID = 60000001): RelocationPilot => ({
  characterID, accountName, name: "Pilot " + characterID, dockID,
  solarSystemID: dockID === target.id ? target.systemID : 30000001,
});

async function until(check: () => boolean) {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await wait(3);
  }
  assert.fail("The expected Fleet Relocation state did not arrive.");
}

function fixture(pilots: RelocationPilot[], destination = target) {
  type Bot = ReturnType<typeof hosted>;
  function hosted(id: number, name: string, run = relocationRun) {
    return {
      botID: "bot-" + id,
      characterID: id,
      kind: "plugin",
      plugin: { pluginID: "uoc", run, readout: { remainingJumps: 4, totalJumps: 5 } },
      scriptHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 240 * 60_000).toISOString(),
      phase: "Jumping",
      status: "running",
      endedAt: null as string | null,
      account: name,
    };
  }
  const bots: Bot[] = [], started: number[] = [], stopped: string[] = [];
  const ownershipChecks: number[] = [];
  const updates = new Map<number, RelocationProgress>(), occupied = new Set<number>();
  let checks = 0, failStop = false;
  let startGate: (id: number) => Promise<void> = async () => {};
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input)), path = url.pathname;
    const account = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /, "");
    assert.ok(account);
    const roster = pilots.filter((row) => row.accountName === account);
    if (path === "/api/roster/characters")
      return Response.json({ ok: true, result: [null, null, { type: "list", items: roster.map((row) => ({
        type: "object",
        name: "util.KeyVal",
        args: { type: "dict", entries: Object.entries({ ...row, characterName: row.name, stationID: row.dockID }) },
      })) }, null] });
    if (path === "/api/bots")
      return Response.json({ ok: true, bots: bots.filter((bot) => bot.account === account),
        hostedRunPolicy: { maxRuntimeMinutes: 480, defaultRuntimeMinutes: 240 } });
    if (path === "/api/pilot-training/ownership") {
      const id = Number(url.searchParams.get("characterID"));
      assert.ok(roster.some((row) => row.characterID === id));
      ownershipChecks.push(id);
      return Response.json({ ok: true, ownership: {
        characterID: id, owner: occupied.has(id) ? "BROWSER" : "OFF", online: occupied.has(id),
      } });
    }
    if (path === "/api/plugins/uoc/runs/fleet-relocation/check") {
      checks++;
      const { setup } = JSON.parse(String(init?.body));
      assert.deepEqual(setup, destination);
      return Response.json({ ok: true, setup, policy: { riskClasses: [], restartSafe: true } });
    }
    if (path === "/api/bots/start") {
      const { characterID, setup, pluginID, run, grant } = JSON.parse(String(init?.body));
      assert.ok(roster.some((row) => row.characterID === characterID));
      assert.ok(!bots.some((bot) => bot.account === account && !bot.endedAt));
      assert.equal(pluginID, "uoc");
      assert.equal(run, relocationRun);
      assert.deepEqual(setup, destination);
      assert.equal(grant.maxRuntimeMinutes, 240);
      started.push(characterID);
      const bot = hosted(characterID, account);
      bots.push(bot);
      await startGate(characterID);
      return Response.json({ ok: true, bot });
    }
    const stop = /^\/api\/bots\/(.+)\/stop$/.exec(path);
    assert.ok(stop, path);
    stopped.push(stop[1]!);
    const bot = bots.find((row) => row.botID === stop[1] && row.account === account)!;
    assert.ok(bot);
    if (failStop) return Response.json({ ok: false, error: "PILOT_RELEASE_UNVERIFIED",
      message: "The pilot session is still closing." }, { status: 409 });
    bot.status = "stopped";
    bot.endedAt = "2026-11-29T12:03:00Z";
    return Response.json({ ok: true, bot });
  };
  return {
    bots, started, stopped, updates, occupied, hosted, ownershipChecks, checks: () => checks,
    setStopFailure(value: boolean) { failStop = value; },
    setStartGate(fn: typeof startGate) { startGate = fn; },
    end(id: number) {
      const bot = bots.find((row) => row.characterID === id && !row.endedAt)!;
      bot.phase = "Docked";
      bot.status = "stopped";
      bot.endedAt = "2026-11-29T12:03:00Z";
    },
    start(selected = pilots) {
      return startRelocationBatch(selected, destination, async (name) => ({
        token: name, fetch, baseUrl: "http://fixture.invalid",
      }), (row) => updates.set(row.pilot.characterID, row), 2);
    },
  };
}

test("pilot search groups selection by matching account or individual pilot name", () => {
  const roster = [pilot(1, "Account A"), pilot(2, "Account A"), pilot(3, "Account B")];
  assert.deepEqual(groupRelocationPilots(roster, "account a").map(({ members }) => members.length), [2]);
  assert.deepEqual(groupRelocationPilots(roster, "Pilot 2")[0]?.members, [roster[1]]);
  assert.deepEqual(groupRelocationPilots(roster, "absent"), []);
});

test("an offline pilot at the exact Upwell dock is skipped while other pilots in that system still travel", { timeout: 4_000 }, async (t) => {
  const dock: RelocationDestination = { kind: "structure", id: 1_030_000_000_213, systemID: target.systemID };
  const f = fixture([
    { ...pilot(1, "A", dock.id), solarSystemID: dock.systemID },
    { ...pilot(2, "B", dock.id + 1), solarSystemID: dock.systemID },
  ], dock);
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.started.length === 1);
  f.end(2);
  await batch.done;
  assert.deepEqual(f.started, [2]);
  assert.equal(f.updates.get(1)?.phase, "Already there");
  assert.equal(f.updates.get(2)?.phase, "Docked");
});

test("52 pilots use independent hosted routes with only one live session per account", { timeout: 4_000 }, async (t) => {
  const f = fixture(Array.from({ length: 52 }, (_, i) => pilot(i + 1, "Account " + Math.floor(i / 2))));
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.started.length === 26);
  await until(() => f.updates.get(1)?.remainingJumps === 4);
  const firstWave = [...f.started];
  assert.ok(firstWave.every((id) => id % 2 === 1));
  f.bots.find((bot) => bot.characterID === 1)!.status = "stopped";
  await wait(20);
  assert.equal(f.started.includes(2), false, "endedAt must confirm release");
  for (const id of firstWave) f.end(id);
  await until(() => f.started.length === 52);
  for (const id of f.started.slice(26)) f.end(id);
  await batch.done;
  assert.equal(f.checks(), 1);
  assert.ok([...f.updates.values()].every((row) => row.phase === "Docked"));
});

test("already there and accounts held by another bot or browser are skipped", { timeout: 4_000 }, async (t) => {
  const roster = [pilot(1, "A", target.id), pilot(2, "B", target.id), pilot(3, "C"), pilot(4, "C"), pilot(5, "D")];
  const f = fixture(roster);
  f.bots.push(f.hosted(2, "B", "mcc-miner"));
  f.occupied.add(4);
  const batch = f.start(roster.filter((row) => row.characterID !== 4));
  t.after(() => batch.detach());
  await until(() => f.started.length === 1);
  f.end(5);
  await batch.done;
  assert.deepEqual(f.started, [5]);
  assert.deepEqual(f.stopped, []);
  assert.equal(f.updates.get(1)?.phase, "Already there");
  assert.match(f.updates.get(2)?.detail ?? "", /hosted run/);
  assert.match(f.updates.get(3)?.detail ?? "", /Pilot 4.*active session/);
});

test("an open batch follows the restored run and rechecks account ownership before the next pilot", { timeout: 4_000 }, async (t) => {
  const f = fixture([pilot(1, "A"), pilot(2, "A")]);
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.updates.get(1)?.botID === "bot-1");
  const original = f.bots.shift()!;
  await until(() => f.updates.get(1)?.phase === "Waiting for Bot Host");
  assert.equal(f.updates.get(2)?.phase, "Waiting");
  assert.deepEqual(f.started, [1]);

  const resumed = {
    ...original, botID: "restored-1",
    plugin: { ...original.plugin, readout: { remainingJumps: 2, totalJumps: 5 } },
  };
  f.bots.push(resumed);
  await until(() => f.updates.get(1)?.botID === "restored-1");
  assert.equal(f.updates.get(1)?.remainingJumps, 2);
  assert.deepEqual(f.ownershipChecks, [1, 2]);
  f.end(1);
  await until(() => f.started.includes(2));
  assert.deepEqual(f.ownershipChecks, [1, 2, 2, 1]);
  assert.equal(f.updates.get(1)?.phase, "Docked");
  f.end(2);
  await batch.done;
  assert.equal(f.updates.get(2)?.phase, "Docked");
});

test("a follow-up pilot is skipped if its account becomes occupied after the restored run releases", { timeout: 4_000 }, async (t) => {
  const f = fixture([pilot(1, "A"), pilot(2, "A")]);
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.updates.get(1)?.botID === "bot-1");
  f.bots[0]!.botID = "restored-1";
  await until(() => f.updates.get(1)?.botID === "restored-1");
  f.occupied.add(1);
  f.end(1);
  await batch.done;
  assert.deepEqual(f.started, [1]);
  assert.deepEqual(f.stopped, []);
  assert.equal(f.updates.get(2)?.phase, "Skipped");
  assert.match(f.updates.get(2)?.detail ?? "", /Pilot 1.*active session/);
});

test("Stop resolves the restored bot ID from the roster even before the next progress poll", { timeout: 4_000 }, async (t) => {
  const f = fixture([pilot(1, "A"), pilot(2, "A")]);
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.updates.get(1)?.botID === "bot-1");
  const original = f.bots[0]!;
  f.bots.push({ ...original, botID: "restored-1" });
  original.endedAt = new Date().toISOString();
  await batch.stop();
  await batch.done;
  assert.deepEqual(f.stopped, ["restored-1"]);
  assert.equal(f.updates.get(1)?.phase, "Stopped");
  assert.equal(f.updates.get(2)?.phase, "Cancelled");
});

test("Stop during restoration waits for the matching run and does not stop another relocation", { timeout: 4_000 }, async (t) => {
  const f = fixture([pilot(1, "A"), pilot(2, "A")]);
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.updates.get(1)?.botID === "bot-1");
  const original = f.bots.shift()!;
  f.bots.push({ ...original, botID: "other-run", expiresAt: new Date(Date.parse(original.expiresAt) + 60_000).toISOString() });
  await batch.stop();
  assert.equal(f.updates.get(1)?.phase, "Waiting for Bot Host");
  assert.deepEqual(f.stopped, []);
  f.bots[0] = { ...original, botID: "restored-1" };
  await batch.done;
  assert.deepEqual(f.stopped, ["restored-1"]);
  assert.equal(f.updates.get(2)?.phase, "Cancelled");
});

test("Stop cancels waiting pilots and stops the exact run whose Start was still connecting", { timeout: 4_000 }, async (t) => {
  const f = fixture([pilot(1, "A"), pilot(2, "A"), pilot(3, "B")]);
  let confirmStart!: () => void;
  f.setStartGate(() => new Promise((resolve) => { confirmStart = resolve; }));
  const batch = f.start();
  t.after(() => { batch.detach(); confirmStart?.(); });
  await until(() => f.started.length === 1);
  await batch.stop();
  assert.equal(f.updates.get(2)?.phase, "Cancelled");
  assert.equal(f.updates.get(3)?.phase, "Cancelled");
  confirmStart();
  await batch.done;
  assert.deepEqual(f.started, [1]);
  assert.deepEqual(f.stopped, ["bot-1"]);
});

test("a blocked Stop stays visible and is retried only by an explicit Stop", { timeout: 4_000 }, async (t) => {
  const f = fixture([pilot(1, "A"), pilot(2, "A")]);
  const batch = f.start();
  t.after(() => batch.detach());
  await until(() => f.updates.get(1)?.botID === "bot-1");
  f.setStopFailure(true);
  await batch.stop();
  assert.match(f.updates.get(1)?.detail ?? "", /still closing/);
  await wait(20);
  assert.deepEqual(f.stopped, ["bot-1"]);
  f.setStopFailure(false);
  await batch.stop();
  await batch.done;
  assert.deepEqual(f.stopped, ["bot-1", "bot-1"]);
  assert.deepEqual(f.started, [1]);
});

test("closing Fleet Relocation leaves hosted Travel running and dispatches no later pilot", { timeout: 4_000 }, async () => {
  const f = fixture([pilot(1, "A"), pilot(2, "A")]);
  const batch = f.start();
  try {
    await until(() => f.updates.get(1)?.botID === "bot-1");
  } finally {
    batch.detach();
  }
  await batch.done;
  assert.deepEqual(f.started, [1]);
  assert.deepEqual(f.stopped, []);
  assert.equal(f.bots[0]?.endedAt, null);
});
