import { getContext } from "svelte";
import type { AppFlow } from "../app/flow.ts";

type ConversationWindow = (flow: AppFlow, agentID: number) => void;

/** Flight mounts an AgentsMissions instance for each agent. Its onMount asks the
 * agent for the first turn. Only hosts without that window start a turn here. */
export function agentDialogue() {
  const show = getContext<ConversationWindow | undefined>("openJournalConversation");
  return async (flow: AppFlow, agentID: number, showAgents?: () => void): Promise<void> => {
    if (show) {
      show(flow, agentID);
      return;
    }
    await flow.openConversation(agentID);
    showAgents?.();
  };
}
