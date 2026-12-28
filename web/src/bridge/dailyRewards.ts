import type { JsonValue } from "./wire.ts";

// dailygoals.client.goalsController asks for BATCH_SIZE IDs at a time. The
// opaque token belongs to the selected pilot and must never cross sessions.
type Page = { readonly page: { readonly token: string; readonly size: number } };
type Answer = { readonly statusCode: number; readonly payload: JsonValue | null };
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export async function dailyRewardIDs(
  ask: (payload: Page) => Promise<Answer>,
  current: () => void,
): Promise<ReadonlySet<string>> {
  const ids = new Set<string>();
  const seen = new Set<string>();
  let token = "";
  do {
    current();
    if (seen.has(token)) throw new Error("The daily rewards page repeated.");
    seen.add(token);
    const reply = await ask({ page: { size: 25, token } });
    current();
    if (reply.statusCode !== 200) throw new Error(`Daily rewards unavailable (status ${reply.statusCode}).`);
    const { ids: rows, next_page } = record(reply.payload);
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const id = record(row).uuid;
        if (typeof id === "string" && id) ids.add(id);
      }
    }
    const next = record(next_page).token;
    token = typeof next === "string" ? next : "";
  } while (token);
  return ids;
}
