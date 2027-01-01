import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";

export interface UiHighlight {
  readonly element: string;
  readonly messageID: number | null;
  readonly titleID: number | null;
  readonly seconds: number | null;
  readonly effects: readonly string[];
}

export interface ConversationLine {
  readonly speakerID: number | null;
  readonly textID: number;
  readonly portrait: string | null;
  readonly sound: string | null;
  readonly hints: readonly number[];
  readonly highlights: readonly UiHighlight[];
}

export interface Dialogue {
  readonly id: number;
  readonly showContinue: boolean;
  readonly lines: readonly ConversationLine[];
  readonly index: number;
}

export interface ConversationControls {
  readonly active: ReadableSignal<Dialogue | null>;
  move(from: Dialogue, step: -1 | 1): void;
  close(): void;
}

const record = (v: unknown) => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const items = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const positive = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

export function conversationLines(value: unknown): ConversationLine[] {
  return items(value).flatMap(raw => {
    const line = record(raw);
    const textID = positive(line?.textID);
    if (!line || !textID) return [];
    return [{
      textID, speakerID: positive(line.speakerID),
      portrait: typeof line.portrait === "string" && /^res:\/[a-z0-9_./ -]+$/i.test(line.portrait)
        && !line.portrait.includes("..") ? line.portrait : null,
      sound: typeof line.sound === "string" && /^voc_[a-z0-9_]+_play(?:_[0-9]+)?$/i.test(line.sound) ? line.sound : null,
      hints: items(line.hints).filter((id): id is number => positive(id) !== null),
      highlights: items(line.highlights).flatMap(raw => {
        const mark = record(raw);
        if (!mark || typeof mark.element !== "string" || !mark.element) return [];
        return [{
          element: mark.element, titleID: positive(mark.titleID), messageID: positive(mark.messageID),
          seconds: typeof mark.seconds === "number" && Number.isFinite(mark.seconds) && mark.seconds > 0 ? mark.seconds : null,
          effects: items(mark.effects).filter((v): v is string => typeof v === "string"),
        }];
      }),
    }];
  });
}

export const CONVERSATION_LABELS = {
  next: "UI/Conversations/UI/NextConversationLine",
  previous: "UI/Conversations/UI/PreviousConversationLine",
  continue: "UI/Conversations/UI/Close",
} as const;

// ConversationService.OnStartConversation(id, show_continue_button). Each line owns its
// effects. Ignore a late voice callback, static read or double click once that line is gone.
export function createGuidance(read: (id: number) => Promise<unknown>, pilot: () => number | null,
  requestWords: (words: string[]) => void) {
  const active = createSignal<Dialogue | null>(null);
  let opening: { id: number; pilot: number } | null = null;
  const controls: ConversationControls = {
    active: readonlySignal(active),
    close() { opening = null; active.set(null); },
    move(from, step) {
      if (active.get() !== from) return;
      const index = from.index + step;
      if (index >= 0 && index < from.lines.length) active.set({ ...from, index });
    },
  };
  async function start(id: number | null, showContinue: unknown) {
    const who = pilot();
    if (!who || !id || !positive(id) || (showContinue !== true && showContinue !== false && showContinue !== 1 && showContinue !== 0)) return;
    if (opening?.id === id && opening.pilot === who) return;
    const ticket = opening = { id, pilot: who };
    const data = await read(id).catch(() => null);
    if (ticket !== opening) return;
    opening = null;
    if (who !== pilot()) return;
    const lines = conversationLines(data);
    if (!lines.length) return;
    const ids = lines.flatMap(line => [line.speakerID, line.textID, ...line.hints,
      ...line.highlights.flatMap(mark => [mark.titleID, mark.messageID])]);
    requestWords([...Object.values(CONVERSATION_LABELS), ...new Set(ids.filter(Boolean).map(key => "#" + key))]);
    active.set({ id, showContinue: Boolean(showContinue), lines, index: 0 });
  }
  return { start, controls };
}
