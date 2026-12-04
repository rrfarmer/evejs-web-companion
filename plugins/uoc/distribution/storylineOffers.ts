import type { BackendRoute } from "../../../web/src/plugin-api/backend.ts";

/** What a Distribution run does with a storyline offer it finds between missions. */
export type StorylineOfferChoice = "pause" | "reject" | "ignore";

export function readStorylineOfferChoice(value: unknown): StorylineOfferChoice | null {
  return value === "pause" || value === "reject" || value === "ignore" ? value : null;
}

const live = new Map<
  string,
  { username: string; set: (choice: StorylineOfferChoice) => void }
>();

/** The run's owner can change the choice while it flies; the run reads it at each check. */
export function registerStorylineOfferChoice(
  botID: string,
  username: string,
  set: (choice: StorylineOfferChoice) => void,
): () => void {
  if (!username || live.has(botID))
    throw new Error("This Distribution run already has a storyline offer setting.");
  const entry = { username: username.toLowerCase(), set };
  live.set(botID, entry);
  return () => {
    if (live.get(botID) === entry) live.delete(botID);
  };
}

const changeRoute: BackendRoute = (request) => {
  const entry = live.get(request.params.botID ?? "");
  if (!entry || entry.username !== request.account.username.toLowerCase())
    return { status: 404, body: { ok: false, error: "UOC_RUN_NOT_FOUND" } };
  const choice = readStorylineOfferChoice((request.body as { choice?: unknown } | null)?.choice);
  if (!choice)
    return {
      status: 400,
      body: { ok: false, message: "Choose Pause, Reject or Ignore for storyline offers." },
    };
  entry.set(choice);
  return { body: { ok: true, choice } };
};

export const storylineOfferRoutes = {
  "POST /runs/:botID/storyline-offers": changeRoute,
};
