import {
  BridgeCallError,
  checkPluginRun,
  createPluginRunGrant,
  startPluginRun,
  stopServerBot,
  type ApiOptions,
  type ServerBot,
} from "../../../web/src/plugin-api/index.ts";
import { authenticatedJson } from "../restored/app/context.ts";
import {
  atRelocationDestination,
  groupRelocationPilots,
  positiveID,
  readRelocationRoster,
  relocationRun,
  type RelocationDestination,
  type RelocationPilot,
} from "./model.ts";

type RelocationRunRef = {
  botID?: string;
  scriptHash?: string;
  expiresAt?: string | null;
};
export type RelocationProgress = RelocationRunRef & {
  pilot: RelocationPilot;
  phase: string;
  detail?: string;
  remainingJumps?: number;
  totalJumps?: number;
};
export type RelocationAccountOptions = (account: string) => Promise<ApiOptions>;
type Roster = {
  bots: ServerBot[];
  hostedRunPolicy?: { defaultRuntimeMinutes?: number; maxRuntimeMinutes?: number };
};
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function isRelocationBot(bot: ServerBot) {
  return bot.kind === "plugin" && bot.plugin?.pluginID === "uoc" && bot.plugin.run === relocationRun;
}

export function sameRelocationRun(a: RelocationRunRef, b?: RelocationRunRef) {
  // Bot Host preserves the checked setup hash and the original grant deadline on resume.
  return !!((a.botID && a.botID === b?.botID) ||
    (a.scriptHash && a.scriptHash === b?.scriptHash && a.expiresAt && a.expiresAt === b.expiresAt));
}

export function findRelocationBot(bots: readonly ServerBot[], characterID: number, ref: RelocationRunRef) {
  const matches = bots.filter((bot) => bot.characterID === characterID && isRelocationBot(bot) && sameRelocationRun(ref, bot));
  return matches.find((bot) => !bot.endedAt) ?? matches[0];
}

export async function stopRelocationBot(current: ServerBot, options: ApiOptions) {
  if (current.endedAt) return current;
  const bot = await stopServerBot(current.botID, options);
  if (bot.botID !== current.botID || bot.characterID !== current.characterID || !isRelocationBot(bot) || !bot.endedAt)
    throw Error("Bot Host has not confirmed that the pilot was released.");
  return bot;
}

export async function readRelocationBots(options: ApiOptions): Promise<Roster> {
  const data = await authenticatedJson<Roster>("/api/bots", options);
  if (!Array.isArray(data.bots) ||
      data.bots.some((bot) => !positiveID(bot?.characterID) || !bot.botID))
    throw Error("Bot Host returned an unreadable roster.");
  return data;
}

export async function loadRelocationAccount(name: string, options: ApiOptions) {
  const data = await authenticatedJson<{ result: unknown }>("/api/roster/characters", options);
  return readRelocationRoster(name, data.result);
}

export function relocationProgress(pilot: RelocationPilot, bot: ServerBot): RelocationProgress {
  const readout = bot.plugin?.readout as {
    remainingJumps?: number;
    totalJumps?: number;
    currentSystemName?: string;
  } | null;
  const arrival = bot.phase && ["Docked", "Arrived", "Already there"].includes(bot.phase)
    ? bot.phase
    : null;
  let phase = bot.phase || "Connecting";
  if (bot.endedAt) phase = bot.status === "error" ? "Failed" : arrival ?? "Stopped";
  else if (arrival) phase = arrival + " · releasing session";
  return {
    pilot,
    phase,
    detail: bot.why ?? readout?.currentSystemName ?? undefined,
    remainingJumps: readout?.remainingJumps,
    totalJumps: readout?.totalJumps,
    botID: bot.endedAt ? undefined : bot.botID,
    scriptHash: bot.scriptHash,
    expiresAt: bot.expiresAt,
  };
}

export function waitingForRelocation(row: RelocationProgress): RelocationProgress {
  return { ...row, phase: "Waiting for Bot Host", detail: "The current relocation session has not appeared in the roster." };
}

function nextPoll(signal: AbortSignal, ms: number) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

/** One chosen batch in the page. Bot Host alone acquires and releases each pilot. */
export function startRelocationBatch(
  pilots: readonly RelocationPilot[],
  destination: RelocationDestination,
  optionsFor: RelocationAccountOptions,
  report: (row: RelocationProgress) => void,
  pollMs = 2_500,
) {
  const lifetime = new AbortController(), signal = lifetime.signal;
  type Active = {
    pilot: RelocationPilot;
    bot: ServerBot;
    options: ApiOptions;
    stop?: Promise<void>;
    stopError?: string;
    stopAttempted?: string;
  };
  const active = new Map<number, Active>();
  const waiting = new Set(pilots.map((pilot) => pilot.characterID));
  let cancelled = false;
  let startup = Promise.resolve();
  let review: Awaited<ReturnType<typeof checkPluginRun>> | undefined;
  const publish = (row: RelocationProgress) => { if (!signal.aborted) report(row); };
  for (const pilot of pilots) publish({ pilot, phase: "Waiting" });

  function stop(entry: Active) {
    if (entry.stop) return entry.stop;
    entry.stopError = undefined;
    publish({ ...relocationProgress(entry.pilot, entry.bot), phase: "Stopping" });
    entry.stop = readRelocationBots({ ...entry.options, signal })
      .then(async ({ bots }) => {
        if (signal.aborted) return;
        const found = findRelocationBot(bots, entry.pilot.characterID, entry.bot);
        if (!found) {
          publish(waitingForRelocation(relocationProgress(entry.pilot, entry.bot)));
          return;
        }
        entry.bot = found;
        entry.stopAttempted = found.botID;
        await stopRelocationBot(found, entry.options);
      })
      .catch((error) => {
        entry.stopError = message(error);
        publish({ ...relocationProgress(entry.pilot, entry.bot), phase: "Stop blocked", detail: entry.stopError });
      })
      .finally(() => { entry.stop = undefined; });
    return entry.stop;
  }

  async function launch(pilot: RelocationPilot) {
    waiting.delete(pilot.characterID);
    if (signal.aborted) return;
    if (cancelled) { publish({ pilot, phase: "Cancelled" }); return; }
    publish({ pilot, phase: "Checking availability" });
    const options = await optionsFor(pilot.accountName);
    if (!options.token) throw Error("An account-only session is unavailable.");
    const read = { ...options, signal };
    const [roster, { bots, hostedRunPolicy }] = await Promise.all([
      loadRelocationAccount(pilot.accountName, read),
      readRelocationBots(read),
    ]);
    const current = roster.find((row) => row.characterID === pilot.characterID);
    if (!current) throw Error("This pilot is missing from the current account roster.");
    const busy = bots.find((bot) => !bot.endedAt);
    const alreadyThere = atRelocationDestination(current, destination);
    if (busy && (busy.characterID === pilot.characterID || !alreadyThere)) {
      const who = roster.find((row) => row.characterID === busy.characterID)?.name ?? "A pilot";
      publish({ pilot, phase: "Skipped", detail: who + " is already flying a hosted run." });
      return;
    }
    if (alreadyThere) {
      publish({ pilot, phase: "Already there", remainingJumps: 0 });
      return;
    }
    for (const member of [current, ...roster.filter((row) => row !== current)]) {
      const { ownership } = await authenticatedJson<{
        ownership?: { characterID: number; owner: string; online: boolean };
      }>("/api/pilot-training/ownership?characterID=" + member.characterID, read);
      if (ownership?.characterID !== member.characterID)
        throw Error("Could not verify pilot control for " + member.name + ".");
      if (ownership.owner !== "OFF" || ownership.online !== false) {
        publish({ pilot, phase: "Skipped", detail: member.name + " already has an active session." });
        return;
      }
    }
    const max = hostedRunPolicy?.maxRuntimeMinutes;
    const preferred = hostedRunPolicy?.defaultRuntimeMinutes;
    if (!positiveID(max)) throw Error("Bot Host did not provide a run duration.");
    const check = review ??= await checkPluginRun("uoc", relocationRun, destination, read);
    signal.throwIfAborted();
    if (cancelled) { publish({ pilot, phase: "Cancelled" }); return; }
    publish({ pilot, phase: "Connecting" });
    // Let an issued Start return its exact bot ID even if the user presses Stop while it connects.
    const bot = await startPluginRun(
      pilot.characterID, "uoc", relocationRun, check.setup,
      createPluginRunGrant(check.policy, positiveID(preferred) ? Math.min(preferred, max) : max),
      options,
    );
    if (!bot.botID || bot.characterID !== pilot.characterID || !isRelocationBot(bot))
      throw Error("The start response did not identify this Fleet Relocation run.");
    return { bot, options };
  }

  async function follow(pilot: RelocationPilot, first: ServerBot, options: ApiOptions) {
    const entry: Active = { pilot, bot: first, options };
    active.set(pilot.characterID, entry);
    let bot: ServerBot | undefined = first;
    try {
      while (!signal.aborted) {
        if (bot) {
          if (entry.bot.botID !== bot.botID && !entry.stop) entry.stopError = undefined;
          entry.bot = bot;
          if (bot.endedAt || (!entry.stop && !entry.stopError)) publish(relocationProgress(pilot, bot));
          if (bot.endedAt) return;
          if (cancelled && entry.stopAttempted !== bot.botID) void stop(entry);
        }
        await nextPoll(signal, pollMs);
        if (signal.aborted) return;
        try {
          const { bots } = await readRelocationBots({ ...options, signal, priority: "poll" });
          bot = findRelocationBot(bots, pilot.characterID, entry.bot);
          if (!bot && !entry.stop) {
            // An empty roster can precede resume. After the grant expires the next
            // pilot can recheck actual account ownership through the usual admission.
            if (first.expiresAt && Date.parse(first.expiresAt) <= Date.now()) {
              publish({ pilot, phase: "Status unavailable", detail: "The approved run time ended without a final status." });
              return;
            }
            publish(waitingForRelocation(relocationProgress(pilot, entry.bot)));
          }
        } catch (error) {
          if (!entry.stop && !entry.stopError)
            publish({ ...waitingForRelocation(relocationProgress(pilot, entry.bot)), detail: message(error) });
          bot = undefined;
        }
      }
    } finally {
      active.delete(pilot.characterID);
    }
  }

  const done = Promise.all(groupRelocationPilots(pilots).map(async ({ members }) => {
    for (const pilot of members) {
      if (signal.aborted) break;
      if (cancelled) {
        waiting.delete(pilot.characterID);
        publish({ pilot, phase: "Cancelled" });
        continue;
      }
      try {
        // Serialize the login requests across accounts; follow their hosted routes independently.
        const started = startup.then(() => launch(pilot));
        startup = started.then(() => {}, () => {});
        const accepted = await started;
        if (accepted && !signal.aborted)
          await follow(pilot, accepted.bot, accepted.options);
      } catch (error) {
        const busy = error instanceof BridgeCallError &&
          ["ACCOUNT_IN_USE_BY_BOT", "BOT_ALREADY_RUNNING", "CHARACTER_IN_USE"].includes(error.code ?? "");
        publish({ pilot, phase: cancelled ? "Cancelled" : busy ? "Skipped" : "Failed", detail: message(error) });
      }
    }
  }));
  return {
    done,
    stop() {
      cancelled = true;
      for (const pilot of pilots)
        if (waiting.has(pilot.characterID)) publish({ pilot, phase: "Cancelled" });
      return Promise.all([...active.values()].map(stop));
    },
    detach() { lifetime.abort(); },
  };
}
