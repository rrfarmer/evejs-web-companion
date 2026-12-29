// The chat windows' own settings, as the client keeps them (chat/client/chat_settings.py and xmppchatwindow.py: user settings,
// so one set for each account): each channel window's under its name (chatchannel_<channel>), the rest for every chat window.

import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";

/** ChatMessageMode: the message portraits. */
export const MESSAGE_MODE = { textOnly: 0, smallPortrait: 1, largePortrait: 2 } as const;
export type MessageMode = 0 | 1 | 2;
/** CHAT_MESSAGE_MODE_LABEL_PATH. */
export const MESSAGE_MODE_WORDS: readonly { readonly mode: MessageMode; readonly label: string; readonly own: string }[] = [
  { mode: 0, label: "UI/Chat/NoPortrait", own: "Text Only" },
  { mode: 1, label: "UI/Chat/SmallPortrait", own: "Small Portraits" },
  { mode: 2, label: "UI/Chat/LargePortrait", own: "Large Portraits" },
];
/** AVAILABLE_FONT_SIZES: range(9, 28). */
export const CHAT_FONT_SIZES: readonly number[] = Array.from({ length: 19 }, (_, i) => 9 + i);
export const COLLAPSE_LINES = { min: 2, max: 10 } as const;

export interface ChatChannelView {
  readonly mode: MessageMode;
  /** The size shown: the one for every chat window where it is on (EffectiveFontSizeSetting), else this channel's. */
  readonly fontSize: number;
  readonly fontSizeForAll: boolean;
  readonly memberList: boolean;
  readonly compactMembers: boolean;
  readonly memberListWidth: number;
  readonly inputHeight: number;
  readonly timestamps: boolean;
  readonly highlightMine: boolean;
  readonly autoCollapse: boolean;
  readonly collapseLines: number;
}

const changedSignal = createSignal(0);
/** Counts the changes, so that a view is read again after each. */
export const chatSettingsChanged: ReadableSignal<number> = readonlySignal(changedSignal);

const storageKey = (account: number, key: string) => `companion.user.${account}.${key}`;
function read<T>(account: number, key: string): T | undefined {
  try {
    const kept = globalThis.localStorage?.getItem(storageKey(account, key));
    return kept === null || kept === undefined ? undefined : JSON.parse(kept) as T;
  } catch { return undefined; }
}
function write(account: number, key: string, value: unknown): void {
  try {
    if (value === undefined) globalThis.localStorage?.removeItem(storageKey(account, key));
    else globalThis.localStorage?.setItem(storageKey(account, key), JSON.stringify(value));
  } catch { /* not kept */ }
  changedSignal.update((n) => n + 1);
}
const bool = (value: unknown, own: boolean): boolean => (typeof value === "boolean" ? value : own);
const within = (value: unknown, own: number, min: number, max: number): number =>
  (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : own);

const windowName = (channel: string) => `chatchannel_${channel}`;
const FONT_SIZE = 13;
const GLOBAL_FONT_SIZE = "chatWindowGlobalSize";

export function chatChannelView(account: number, channel: string): ChatChannelView {
  const name = windowName(channel);
  const all = read<number>(account, GLOBAL_FONT_SIZE);
  const mode = read<number>(account, `${name}_mode`);
  return {
    mode: mode === 0 || mode === 2 ? mode : 1,
    fontSize: within(all ?? read(account, `chatfontsize_${name}`), FONT_SIZE, 9, 27),
    fontSizeForAll: typeof all === "number",
    memberList: bool(read(account, `${name}_usermode`), true),
    compactMembers: bool(read(account, `chatCondensedUserList_${channel}`), false),
    memberListWidth: within(read(account, `${name}_userlistwidth`), 128, 50, 200),
    inputHeight: within(read(account, `chatinputsize_${name}`), 64, 30, 96),
    timestamps: bool(read(account, "timestampchat"), false),
    highlightMine: bool(read(account, "myMsgHighlighted"), false),
    autoCollapse: bool(read(account, "chat_auto_collapse_messages"), false),
    collapseLines: within(read(account, "chat_auto_collapse_message_lines"), 5, COLLAPSE_LINES.min, COLLAPSE_LINES.max),
  };
}

export function setChatChannelView(account: number, channel: string, change: Partial<ChatChannelView>): void {
  const name = windowName(channel);
  if (change.mode !== undefined) write(account, `${name}_mode`, change.mode);
  if (change.memberList !== undefined) write(account, `${name}_usermode`, change.memberList);
  if (change.compactMembers !== undefined) write(account, `chatCondensedUserList_${channel}`, change.compactMembers);
  if (change.memberListWidth !== undefined) write(account, `${name}_userlistwidth`, change.memberListWidth);
  if (change.inputHeight !== undefined) write(account, `chatinputsize_${name}`, change.inputHeight);
  if (change.timestamps !== undefined) write(account, "timestampchat", change.timestamps);
  if (change.highlightMine !== undefined) write(account, "myMsgHighlighted", change.highlightMine);
  if (change.autoCollapse !== undefined) write(account, "chat_auto_collapse_messages", change.autoCollapse);
  if (change.collapseLines !== undefined) write(account, "chat_auto_collapse_message_lines", change.collapseLines);
  // ApplyFontSizeGloballySetting / EffectiveFontSizeSetting: on, this channel's size goes to every window; a size chosen
  // while it is on is the one for every window
  if (change.fontSizeForAll !== undefined) {
    write(account, GLOBAL_FONT_SIZE, change.fontSizeForAll ? chatChannelView(account, channel).fontSize : undefined);
  }
  if (change.fontSize !== undefined) {
    write(account, typeof read(account, GLOBAL_FONT_SIZE) === "number" ? GLOBAL_FONT_SIZE : `chatfontsize_${name}`, change.fontSize);
  }
}

// hide_messages.py: the words whose messages are not shown, one list for each kind of channel and, for the kinds named, one
// for a single channel that takes its place.
const NON_FILTERABLE: ReadonlySet<string> = new Set(["private", "fleet"]);
const PER_CHANNEL: ReadonlySet<string> = new Set(["local", "system", "player"]);
export const HIDDEN_WORDS_MAX_LENGTH = 500;

/** has_hide_message_setting. */
export const hidesMessages = (category: string): boolean => !NON_FILTERABLE.has(category);
export const hidesPerChannel = (category: string, room: string): boolean => PER_CHANNEL.has(category) && category !== room;
export const hiddenWords = (account: number, key: string): readonly string[] | null => {
  const words = read<unknown>(account, `chat_hide_message_${key}`);
  return Array.isArray(words) ? words.filter((word): word is string => typeof word === "string") : null;
};
export const setHiddenWords = (account: number, key: string, words: readonly string[] | null): void =>
  write(account, `chat_hide_message_${key}`, words ?? undefined);
/** _save's GetTextParts: the tags stripped, the words at the commas, none empty. */
export const hiddenWordsOf = (text: string): string[] =>
  text.replace(/<[^>]*>/g, "").split(",").map((word) => word.trim()).filter(Boolean);
/** get_hide_message_pattern: the channel's own words where it has a list, else its kind's. */
export function hiddenMessagePattern(account: number, category: string, room: string | null): RegExp | null {
  const words = (room ? hiddenWords(account, room) : null) ?? hiddenWords(account, category);
  return words?.length ? new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "iu") : null;
}
