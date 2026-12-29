// Where the login rewards window's tracks of days stand (shared/loginRewards: panelControllers.py, oneTrackRewardPanel.py,
// rewardItemsGrid.py, twoTrackRewardPanel.py), and its "Show Daily Gifts on log in" setting.

import { canClaimNow, type LoginCampaign, type LoginRewardDay } from "../bridge/loginRewards.ts";

/** rewardUiConst's per-panel constants: a card and its cell, the cells on show, and the cell the current day stands in. */
export interface TrackLayout {
  readonly cardWidth: number;
  readonly cardHeight: number;
  readonly cellWidth: number;
  readonly iconSize: number;
  readonly visible: number;
  readonly selectedCell: number;
}
/** RookieRewardPanelConst (the card its cell less the entry's 6 px padRight). */
export const ROOKIE_TRACK: TrackLayout = { cardWidth: 100, cardHeight: 125, cellWidth: 106, iconSize: 64, visible: 7, selectedCell: 1 };
/** EvergreenPanelConst (the entry's padRight 8). */
export const EVERGREEN_TRACK: TrackLayout = { cardWidth: 137, cardHeight: 125, cellWidth: 145, iconSize: 74, visible: 5, selectedCell: 0 };
/** SeasonRewardPanelConst (the entry's padRight 4). */
export const SEASON_TRACK: TrackLayout = { cardWidth: 94, cardHeight: 90, cellWidth: 98, iconSize: 64, visible: 7, selectedCell: 1 };

/** RewardItemsGrid.GoToSelectedEntry: the first entry on show, with the position in its cell where the track's ends allow. */
export function firstVisible(position: number, count: number, layout: TrackLayout): number {
  return Math.max(0, Math.min(position - layout.selectedCell, count - layout.visible));
}

/** RewardItemsGrid.OnBrowse: one entry on or back, within the track. */
export function browsed(first: number, step: number, count: number, layout: TrackLayout): number {
  return Math.max(0, Math.min(first + step, count - layout.visible));
}

export interface DailyEntry {
  /** The entry's place in the track, from 0 (a campaign without end repeats its days). */
  readonly index: number;
  readonly reward: LoginRewardDay;
  readonly claimed: boolean;
}

export interface DailyTrack {
  readonly layout: TrackLayout;
  readonly entries: readonly DailyEntry[];
  /** The entry marked as the current one; -1 for none (the campaign completed). */
  readonly selected: number;
  readonly first: number;
  /** The gift the side panel shows; null once the campaign is completed. */
  readonly shown: DailyEntry | null;
  readonly canClaim: boolean;
  readonly completed: boolean;
}

/**
 * The daily campaign's track. A rookie campaign (RookieRewardPanelConst: SHOW_NEXT_GIFT) shows the next gift, today's or
 * not; any other (EvergreenPanelConst) shows today's until the next may be claimed, marking the next one beside it
 * (SELECTED_OFFSET). LoginCampaignController.GetPositionInGridTrack.
 */
export function dailyTrack(campaign: LoginCampaign, nowMs: number): DailyTrack {
  const layout = campaign.rookie ? ROOKIE_TRACK : EVERGREEN_TRACK;
  const total = campaign.days.length;
  const completed = total > 0 && campaign.duration !== null && campaign.claimedCount >= total;
  const canClaim = !completed && canClaimNow(campaign, nowMs);
  let next = completed ? total : Math.max(0, campaign.nextDay - 1);
  let position = next;
  if (!campaign.rookie && !completed && !canClaim && campaign.claimedCount > 0) {
    if (next === 0) next = total; // the last day's gift, taken a moment ago
    position = next - 1;
  }
  const rewards = campaign.duration === null ? [...campaign.days, ...campaign.days.slice(0, layout.visible)] : campaign.days;
  const entries = rewards.map((reward, index) => ({ index, reward, claimed: index < next }));
  return {
    layout, entries, canClaim, completed,
    selected: completed ? -1 : next,
    first: firstVisible(position, entries.length, layout),
    shown: completed ? null : entries[position] ?? null,
  };
}

/** rewardUtils.GetTierColor, TIER1 to TIER5, as CSS rgb; none for another tier. */
const TIER_COLORS = ["148, 255, 249", "160, 249, 129", "129, 177, 249", "196, 70, 255", "196, 70, 255"] as const;
export const tierColor = (tier: number): string => `rgb(${TIER_COLORS[tier - 1] ?? "255, 255, 255"})`;

/** format.FmtDate(left, 'ss') and the timeinterval's shortWrittenForm from=hour, to=second: "4h 59m 57s". */
export function timeLeft(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(seconds / 86_400), hours = Math.floor(seconds / 3600) % 24, minutes = Math.floor(seconds / 60) % 60;
  return [[days, "d"], [hours, "h"], [minutes, "m"], [seconds % 60, "s"]]
    .filter(([amount]) => amount !== 0).map(([amount, unit]) => `${amount}${unit}`).join(" ") || "0s";
}

// rewardUiConst.REWARD_WND_OPEN_ON_LOGIN_SETTING: UserSettingBool('openRewardWindowOnLogin', True). Kept for this browser.
const OPEN_ON_LOGIN = "companion.ui.openRewardWindowOnLogin";
export function opensRewardsOnLogin(): boolean {
  try { return globalThis.localStorage?.getItem(OPEN_ON_LOGIN) !== "0"; } catch { return true; }
}
export function setOpensRewardsOnLogin(on: boolean): void {
  try { globalThis.localStorage?.setItem(OPEN_ON_LOGIN, on ? "1" : "0"); } catch { /* this visit only */ }
}

// loginRewardsWnd.TAB_SELECTED ('rewardWndTabSelected'): the header tab last chosen.
const TAB_SELECTED = "companion.ui.rewardWndTabSelected";
export function savedRewardsTab(): string | null {
  try { return globalThis.localStorage?.getItem(TAB_SELECTED) ?? null; } catch { return null; }
}
export function saveRewardsTab(tab: string): void {
  try { globalThis.localStorage?.setItem(TAB_SELECTED, tab); } catch { /* this visit only */ }
}
