// The fleet passenger route uses the pilot's bound park. The web bridge
// waits for the new flight before returning the result to the HUD.

import { readPlainJsonField, type JsonValue } from "./wire.ts";

function truthy(value: JsonValue | undefined): boolean {
  return value === true;
}

/** Acknowledgement of a confirmed, bound navigation or bookmark action. */
export interface BeyonceWriteAck {
  readonly ok: boolean;
  readonly applied: boolean;
  /** The raw server return — null for the nav verbs, a bookmark id for the bookmark writers. */
  readonly result: JsonValue | null;
  /** The post-write flight snapshot the BFF re-reads, or null if absent. */
  readonly flight: JsonValue | null;
}

/** Keep the handler's return value separate from the updated flight. */
export function decodeBeyonceWriteAck(response: JsonValue): BeyonceWriteAck {
  const result = readPlainJsonField(response, "result");
  const flight = readPlainJsonField(response, "flight");
  return {
    ok: truthy(readPlainJsonField(response, "ok")),
    applied: truthy(readPlainJsonField(response, "applied")),
    result: result === undefined ? null : (result as JsonValue),
    flight: flight === undefined ? null : (flight as JsonValue),
  };
}
