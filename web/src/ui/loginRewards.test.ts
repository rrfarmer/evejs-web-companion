import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { createClientStore } from "../store/clientStore.ts";
import { decodeRedeemTokens } from "../bridge/redeem.ts";
import { rewardOrdinal, type SeasonalCampaignDefinition } from "../bridge/seasonalCampaigns.ts";
import { browsed, dailyTrack, ROOKIE_TRACK, timeLeft } from "./loginRewardsTrack.ts";

register("./svelteSsrHook.ts", import.meta.url);
const { render } = await import("svelte/server");
const LoginRewards = (await import("./LoginRewards.svelte")).default;
const Neocom = (await import("./Neocom.svelte")).default;

const NOW = Date.UTC(2026, 9, 23, 12);
const TODAY = rewardOrdinal(NOW, 660);
const definition: SeasonalCampaignDefinition = {
  name: "Synthetic two-day campaign", retroClaim: true,
  alpha: [[0, 100, 1, 1], [1, 101, 1, 1]],
  omega: [[0, 200, 1, 1], [1, 201, 1, 1]],
};

function rewardsStore(history: readonly { ordinal: number; grade: number }[], remaining: number, known = true, retro = true) {
  const store = createClientStore();
  store.apply({ type: "character/clone-grade", cloneGrade: 1 });
  store.apply({ type: "login-rewards/state", campaign: null, error: null });
  store.apply({ type: "login-rewards/seasonal", seasonal: {
    active: { campaignID: 9, endOrdinal: TODAY + 1, turnoverMinutes: 660, remaining }, history,
    definition: known ? { ...definition, retroClaim: retro } : null,
  } });
  return store;
}

function atFixedTime<T>(operation: () => T): T {
  const original = Date.now;
  Date.now = () => NOW;
  try { return operation(); } finally { Date.now = original; }
}

function page(store: ReturnType<typeof rewardsStore>) {
  const body = atFixedTime(() => render(LoginRewards, { props: { store, flow: {} as never } }).body);
  const text = body.replace(/<!--[\s\S]*?-->|<[^>]+>/g, " ").replace(/\s+/g, " ");
  const buttons = [...body.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attributes, content]) => ({
    disabled: /\bdisabled\b/.test(attributes!),
    label: content!.replace(/<!--[\s\S]*?-->|<[^>]+>/g, " ").replace(/&gt;|&lt;|[<>]/g, " ").replace(/\s+/g, " ").trim(),
    // the Claim button's hint says what else the claim gives
    hint: /\btitle="([^"]*)"/.exec(attributes!)?.[1] ?? "",
  }));
  return { body, text, buttons };
}

test("same-day omega upgrade offers catch-up without offering the next day's reward", () => {
  const { body, text, buttons } = page(rewardsStore([{ ordinal: TODAY, grade: 0 }], 1));
  assert.ok(buttons.some((button) => button.label === "Claim" && button.hint === "Claim 1 earlier Omega reward" && !button.disabled));
  // TwoTrackRewardPanel.LoadGrid: the day claimed as an alpha stays the current one
  assert.match(body, /<li[^>]*aria-current="true"[^>]*>(?:<!--[^>]*-->)*<span[^>]*>Day 1</);
  assert.match(text, /Today's Gift/);
  assert.doesNotMatch(text, /Campaign is ending/i);
});

test("omega catch-up remains available after all alpha days were claimed before today", () => {
  const { text, buttons } = page(rewardsStore([{ ordinal: TODAY - 2, grade: 0 }, { ordinal: TODAY - 1, grade: 0 }], 0));
  assert.ok(buttons.some((button) => button.label === "Claim" && button.hint === "Claim 2 earlier Omega rewards" && !button.disabled));
  assert.doesNotMatch(text, /Day 3/);
});

test("completed omega, disabled retro, and unknown definitions do not invent catch-up", () => {
  const history = [{ ordinal: TODAY - 2, grade: 0 }, { ordinal: TODAY - 1, grade: 0 }];
  for (const store of [rewardsStore(history.map((row) => ({ ...row, grade: 1 })), 0), rewardsStore(history, 0, true, false), rewardsStore(history, 0, false)]) {
    const { buttons } = page(store);
    assert.ok(!buttons.some((button) => button.label.startsWith("Claim") && !button.disabled));
  }
});

test("an unknown definition still permits a new day's server-advertised reward", () => {
  const { text, buttons } = page(rewardsStore([], 1, false));
  assert.ok(buttons.some((button) => button.label === "Claim" && !button.disabled));
  assert.ok(!buttons.some((button) => button.hint.includes("earlier Omega reward")));
  assert.doesNotMatch(text, /Day 1/);
});

test("a daily campaign is drawn as the client's one track: its own words, the days claimed, the gift and the counter", () => {
  const store = createClientStore();
  store.apply({ type: "login-rewards/state", error: null, campaign: {
    campaignID: 5, duration: 9, rookie: true, nextDay: 3, claimedCount: 2, nextClaimAt: NOW - 1000,
    days: Array.from({ length: 9 }, (_, index) => ({ day: index + 1, typeID: 300 + index, quantity: 1, tier: 1 })),
    backgroundWide: "res:/UI/Texture/classes/LoginCampaign/backgrounds/dliBackground.png",
  } });
  const { body, text, buttons } = page(store as ReturnType<typeof rewardsStore>);
  assert.match(body, /src="\/client-res\/ui\/texture\/classes\/logincampaign\/backgrounds\/dlibackground\.png"/);
  assert.match(text, /2\/9 Gifts Claimed/);
  assert.equal(body.match(/aria-label="Has been claimed"/g)?.length, 2);
  assert.ok(buttons.some((button) => button.label === "Claim" && !button.disabled));
  assert.match(text, /Show Daily Gifts on log in/);
});

test("the track keeps the current day in its cell and browses within its ends", () => {
  const campaign = { campaignID: 5, duration: 15, rookie: true, nextDay: 9, claimedCount: 8, nextClaimAt: NOW + 5000,
    days: Array.from({ length: 15 }, (_, index) => ({ day: index + 1, typeID: 300 + index, quantity: 1, tier: 1 })) };
  const rookie = dailyTrack(campaign, NOW);
  assert.deepEqual([rookie.first, rookie.selected, rookie.shown?.reward.day, rookie.canClaim], [7, 8, 9, false]);
  assert.equal(browsed(rookie.first, 5, rookie.entries.length, ROOKIE_TRACK), 8);
  assert.equal(browsed(0, -1, rookie.entries.length, ROOKIE_TRACK), 0);
  // a campaign without end shows today's gift, claimed, until the next may be claimed, and its days go round
  const round = dailyTrack({ ...campaign, rookie: false, duration: null, nextDay: 1, claimedCount: 15 }, NOW);
  assert.deepEqual([round.shown?.reward.day, round.shown?.claimed, round.selected, round.entries[round.selected]?.reward.day], [15, true, 15, 1]);
  const done = dailyTrack({ ...campaign, nextDay: 16, claimedCount: 15, nextClaimAt: NOW - 1 }, NOW);
  assert.deepEqual([done.completed, done.canClaim, done.shown, done.first], [true, false, null, 8]);
  assert.equal(timeLeft(5 * 3_600_000 - 3000), "4h 59m 57s");
});

test("the rail marks available omega catch-up and retains the redeem count and labels", () => {
  const store = rewardsStore([{ ordinal: TODAY - 2, grade: 0 }, { ordinal: TODAY - 1, grade: 0 }], 0);
  store.apply({ type: "redeem/tokens", tokens: decodeRedeemTokens({ type: "objectex2", list: [1, 2].map((tokenID) => ({
    type: "packedrow", fields: { tokenID, typeID: 100, quantity: 1 },
  })) }), error: null });
  const body = atFixedTime(() => render(Neocom, { props: { store, isDocked: true, openIds: new Set(), focusedId: null, onSelect: () => {} } }).body);
  assert.match(body, /aria-label="Daily Login Campaigns, a reward is ready"/);
  assert.match(body, /title="Redeem Items \(2\)"/);
  assert.match(body, /aria-label="Redeem Items, 2 to redeem"/);
  assert.match(body, /neocom-badge[^>]*>2</);
  assert.match(body, /neocom-dot/);
});
