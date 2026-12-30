import { createAppFlow } from "../app/flow.ts";
import type { ClientStore } from "../store/clientStore.ts";

/** Match the stores used by /fly. The server renderer never runs onMount. */
export function renderFlow(store: ClientStore) {
  return createAppFlow(store, {
    gamePortStreamOnly: true,
    fetch: async () => { throw new Error("Unexpected request during server rendering"); },
  });
}
