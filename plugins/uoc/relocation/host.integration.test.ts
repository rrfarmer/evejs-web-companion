import assert from "node:assert/strict";
import { fork, type ForkOptions } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { ServerBot } from "../../../web/src/plugin-api/index.ts";
import manifest from "../plugin.ts";
import { relocationRun } from "./model.ts";

const require = createRequire(import.meta.url);
const { createBotHost } = require("../../../src/botHost.js");
const { createPluginHost } = require("../../../src/pluginHost.js");
const rootDir = fileURLToPath(new URL("../../../", import.meta.url));

async function until(check: () => boolean) {
  const deadline = Date.now() + 4_000;
  while (!check()) {
    if (Date.now() >= deadline) return false;
    await wait(10);
  }
  return true;
}

test("Bot Host releases an externally interrupted relocation and starts the next pilot on the account", { timeout: 15_000 }, async (t) => {
  const account = { accountID: 7, username: "fixture" };
  const first = 90_000_001, next = 90_000_002;
  const origin = 30_000_001, target = 30_000_002, stationID = 60_000_001;
  const baseUrl = "http://relocation-fixture.invalid";
  const dataDir = mkdtempSync(path.join(tmpdir(), "uoc-relocation-host-"));
  const flight = { solarSystemID: origin, stationID, structureID: null, shipID: 701, docked: true, inSpace: false };
  const sessions = new Map<string, number>();
  const selections: number[] = [], releases: number[] = [];
  const commands: { pilot: number; method: string }[] = [];
  const exits: Promise<unknown>[] = [];
  let tokenID = 0, checkingRoute = false, firstFlightPending = false;
  let interrupt = (): void => {};
  const sessionLost = new Promise<void>((resolve) => { interrupt = resolve; });
  const bots = createBotHost({
    baseUrl,
    webAuth: { createSessionToken: () => `pilot-${++tokenID}` },
    oneClientPerAccount: () => true,
    pluginProcess: () => host,
    fetch: async (input: string, init?: RequestInit) => {
      const { origin: requestOrigin, pathname } = new URL(input);
      assert.equal(requestOrigin, baseUrl);
      const token = new Headers(init?.headers).get("authorization") ?? "";
      const pilot = sessions.get(token);
      if (pathname === "/api/bridge/select") {
        assert.equal(sessions.size, 0, "the previous pilot must have been logged out");
        const { characterID } = JSON.parse(String(init?.body)) as { characterID: number };
        selections.push(characterID);
        sessions.set(token, characterID);
        return Response.json({
          ok: true, station: null,
          character: { characterID, characterName: `Pilot ${characterID}`, solarSystemID: origin, stationID },
        });
      }
      if (pathname === "/api/logout") {
        assert.ok(pilot);
        releases.push(pilot);
        sessions.delete(token);
        return Response.json({ ok: true });
      }
      if (pathname === "/api/bridge/events") return new Response(null, { status: 503 });
      if (pathname === "/api/map/graph") {
        if (pilot === first) checkingRoute = true;
        return Response.json({
          ok: true, systems: { [origin]: "Alpha", [target]: "Bravo" },
          security: { [origin]: 1, [target]: 0.9 }, edges: [[origin, target, 112, 211]],
        });
      }
      if (pathname === `/api/map/resolve/${target}`)
        return Response.json({ ok: true, kind: "system", solarSystemID: target, systemName: "Bravo" });
      if (pathname === "/api/bridge/flight/status" && pilot === first && checkingRoute) {
        firstFlightPending = true;
        await sessionLost;
        return Response.json({ ok: false, error: "SESSION_NOT_FOUND", message: "The held pilot session was lost." }, { status: 404 });
      }
      if (pathname === "/api/bridge/call" && pilot) {
        const { service, method } = JSON.parse(String(init?.body)) as { service: string; method: string };
        if (service === "beyonce" || (service === "ship" && method === "Undock")) commands.push({ pilot, method });
        return Response.json({ ok: true, service, method, result: null, notifications: [] });
      }
      return Response.json({ ok: true, result: null, flight, notifications: [] });
    },
  });
  const host = createPluginHost({
    rootDir, dataDir, manifests: [manifest], runEvents: bots.pluginRunEvents,
    fork: (entry: string, args: readonly string[], options: ForkOptions) => {
      const child = fork(entry, args, options);
      exits.push(once(child, "exit"));
      return child;
    },
  });
  t.after(async () => {
    interrupt();
    try { await bots.stopAll(); }
    finally {
      host.stop();
      await Promise.allSettled(exits);
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  await host.start();
  const start = (characterID: number) => bots.start({
    account, characterID, kind: "plugin", pluginID: "uoc", pluginRun: relocationRun,
    request: { kind: "system", id: target, systemID: target },
    grant: { scriptRev: 1, riskClasses: [], maxRuntimeMinutes: 60 },
  });
  const row = (characterID: number) => (bots.list(account.accountID) as ServerBot[]).find((bot) => bot.characterID === characterID);

  const moving = await start(first);
  assert.equal(moving.ok, true, moving.message);
  assert.ok(await until(() => firstFlightPending), "Travel is checking flight status with the hold already installed");
  assert.equal(bots.claimedBy(first), moving.bot.botID);
  assert.equal((await start(next)).code, "ACCOUNT_IN_USE_BY_BOT");
  assert.deepEqual(selections, [first]);
  interrupt();
  assert.ok(await until(() => !!row(first)?.endedAt), "the external interruption must reach Bot Host as an end");
  assert.equal(row(first)?.status, "stopped");
  assert.equal(row(first)?.phase, "Relocation interrupted");
  assert.equal(row(first)?.why, "The held pilot session ended or changed.");
  assert.equal(bots.claimedBy(first), null);
  assert.deepEqual(releases, [first]);
  assert.ok(Date.parse(row(first)!.endedAt!) < Date.parse(moving.bot.expiresAt));

  const queued = await start(next);
  assert.equal(queued.ok, true, queued.message);
  assert.ok(await until(() => commands.some(({ pilot, method }) => pilot === next && method === "Undock")));
  const stopped = await bots.stop(queued.bot.botID, account.accountID);
  assert.equal(stopped.ok, true, stopped.message);
  assert.match(stopped.bot.why, /The player stopped this bot/);
  assert.deepEqual(selections, [first, next]);
  assert.deepEqual(releases, [first, next]);
  assert.ok(commands.every(({ pilot }) => pilot === next), "the interrupted pilot makes no Travel writes");
});
