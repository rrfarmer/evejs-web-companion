import { bridgeAsk } from "./api.ts";
import type { AppFlow } from "./flow.ts";
import { eventInteger, type PvPEvent } from "../bridge/pvpFilamentEvents.ts";
import { isListValue, readDictEntry } from "../bridge/wire.ts";
import type { ClientStore } from "../store/clientStore.ts";
import { createSignal, type WritableSignal } from "../store/signals.ts";
import type { LiveNotification } from "../store/types.ts";

export type ProvingGroundsStatistics = { rank: number; wins: number; losses: number; draws: number };
type Standing = { characterID: number; rank: number; wins: number };
type Results = {
  statistics: ProvingGroundsStatistics | null;
  leaderboard: Standing[] | null;
  leaderboardLoading: boolean;
  error: string;
};
type Entry = {
  event: PvPEvent;
  results: WritableSignal<Results>;
  statisticsPending: boolean;
  leaderboardPending: boolean;
  leaderboardTime: number;
};

export const emptyProvingGroundsResults: Results = { statistics: null, leaderboard: null, leaderboardLoading: false, error: "" };
const leaderboardLimit = 100;
const leaderboardCacheMs = 60_000;
const services = new WeakMap<AppFlow, ReturnType<typeof createStandings>>();
const eventKey = (matchTypeID: number, scheduleID: number) => matchTypeID + ":" + scheduleID;

export function provingGroundsStandings(flow: AppFlow, store: ClientStore, event: PvPEvent) {
  let service = services.get(flow);
  if (!service) {
    service = createStandings(flow, store);
    services.set(flow, service);
  }
  return service.read(event);
}

function createStandings(flow: AppFlow, store: ClientStore) {
  const entries = new Map<string, Entry>();
  const consumed = new WeakSet<LiveNotification>();
  let pilotID: number | null = null;
  let token: string | null | undefined;
  function synchronizePilot() {
    const current = store.station.get().online?.characterID ?? null;
    const currentToken = flow.requestOptions().token;
    if (pilotID === current && token === currentToken) return;
    entries.clear();
    for (const notice of store.live.get().notifications) consumed.add(notice);
    pilotID = current;
    token = currentToken;
  }
  store.station.subscribe(synchronizePilot);

  function request(entry: Entry, kind: "statistics" | "leaderboard") {
    const {matchTypeID, scheduleID} = entry.event;
    const pending = kind === "statistics" ? "statisticsPending" : "leaderboardPending";
    entry[pending] = true;
    const method = kind === "statistics" ? "GetCharacterStatistics" : "GetLeaderboard";
    void bridgeAsk(flow.requestOptions())("pvpFilamentMgr", method, [matchTypeID, scheduleID]).catch(cause => {
      if (entries.get(eventKey(matchTypeID, scheduleID)) !== entry) return;
      entry[pending] = false;
      entry.results.update(value => ({
        ...value,
        leaderboardLoading: kind === "leaderboard" ? false : value.leaderboardLoading,
        error: cause instanceof Error ? cause.message : "The standings could not be read.",
      }));
    });
  }

  store.live.subscribe(live => {
    synchronizePilot();
    for (const notice of live.notifications) {
      if (consumed.has(notice) ||
          (notice.method !== "OnPVPFilamentsCharacterStatistics" && notice.method !== "OnPVPFilamentsLeaderboard")) continue;
      consumed.add(notice);
      const payload = notice.args[0];
      const entry = entries.get(eventKey(eventInteger(readDictEntry(payload, "matchTypeID")),
        eventInteger(readDictEntry(payload, "scheduleID"))));
      if (!entry) continue;
      const prior = entry.results.get();
      if (notice.method === "OnPVPFilamentsCharacterStatistics") {
        const data = readDictEntry(payload, "statistics");
        if (data == null) continue;
        const statistics = {
          rank: eventInteger(readDictEntry(data, "rank")),
          wins: eventInteger(readDictEntry(data, "wins")),
          losses: eventInteger(readDictEntry(data, "losses")),
          draws: eventInteger(readDictEntry(data, "draws")),
        };
        entry.statisticsPending = false;
        entry.results.set({ ...prior, statistics });
        const lastRank = prior.statistics?.rank ?? Infinity;
        if (!entry.leaderboardPending && statistics.rank > 0 && lastRank !== statistics.rank &&
            Math.min(lastRank, statistics.rank) <= leaderboardLimit) request(entry, "leaderboard");
        continue;
      }
      const list = readDictEntry(payload, "entries");
      if (!isListValue(list)) continue;
      const leaderboard: Standing[] = [];
      let personal: Standing | undefined;
      for (const [index, row] of list.items.entries()) {
        const characterID = eventInteger(readDictEntry(row, "character_id"));
        const rank = eventInteger(readDictEntry(row, "rank"));
        if (!characterID || !rank) continue;
        const standing = { characterID, rank, wins: eventInteger(readDictEntry(row, "wins")) };
        if (characterID === pilotID) {
          if (index === list.items.length - 1) {
            personal = standing;
            // The server may append the viewer's result beyond the ranked list.
            if (rank > leaderboardLimit) continue;
          } else personal ??= standing;
        }
        leaderboard.push(standing);
      }
      const statistics = prior.statistics && personal ? { ...prior.statistics, rank: personal.rank } : prior.statistics;
      entry.leaderboardPending = false;
      entry.leaderboardTime = Date.now();
      entry.results.set({ ...prior, statistics, leaderboard, leaderboardLoading: false });
    }
  });

  return {
    read(event: PvPEvent) {
      synchronizePilot();
      const key = eventKey(event.matchTypeID, event.scheduleID);
      let entry = entries.get(key);
      if (!entry) {
        entry = { event, results: createSignal(emptyProvingGroundsResults),
          statisticsPending: false, leaderboardPending: false, leaderboardTime: 0 };
        entries.set(key, entry);
      }
      const current = entry.results.get();
      const { statistics, leaderboard, error } = current;
      const refreshLeaderboard = !entry.leaderboardPending && (leaderboard === null ||
        Date.now() - entry.leaderboardTime > leaderboardCacheMs);
      const leaderboardLoading = refreshLeaderboard || entry.leaderboardPending;
      if (error || leaderboardLoading !== current.leaderboardLoading) {
        entry.results.set({ statistics, leaderboard: leaderboardLoading ? null : leaderboard, leaderboardLoading, error: "" });
      }
      if (refreshLeaderboard) entry.leaderboardPending = true;
      if (statistics === null && !entry.statisticsPending) request(entry, "statistics");
      if (refreshLeaderboard) request(entry, "leaderboard");
      return entry.results;
    },
  };
}
