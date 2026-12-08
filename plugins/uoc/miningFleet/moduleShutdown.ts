export type ModuleShutdowns = Map<number, { deadline: number | null; retryAt: number | null }>;

const REFUSAL_BACKOFF_MS = 5000;

export function moduleShutdownBudget(durationMs: number) {
  return Math.min(305000, Math.max(10000, durationMs) + 30000);
}

export function moduleShutdownTimeout(moduleID?: number) {
  return Object.assign(
    Error(
      moduleID === undefined
        ? "Mining modules have not confirmed native shutdown."
        : `Module ${moduleID} did not confirm shutdown within its native cycle and grace period.`,
    ),
    { code: "MCC_MODULE_SHUTDOWN_TIMEOUT" },
  );
}

export function checkModuleShutdown(attempts: ModuleShutdowns, moduleID: number, now: number) {
  const attempt = attempts.get(moduleID);
  if (attempt?.deadline != null && now >= attempt.deadline) {
    attempts.delete(moduleID);
    throw moduleShutdownTimeout(moduleID);
  }
}

/** Call only when an exact native read still shows an active effect on this module. */
export async function requestModuleShutdown(
  attempts: ModuleShutdowns,
  moduleID: number,
  durationMs: number,
  now: () => number,
  current: () => void,
  dispatch?: () => Promise<unknown>,
  bounded = false,
) {
  const time = now();
  checkModuleShutdown(attempts, moduleID, time);
  let attempt = attempts.get(moduleID);
  if (!attempt) {
    attempt = { deadline: bounded ? time + moduleShutdownBudget(durationMs) : null, retryAt: time };
    attempts.set(moduleID, attempt);
  }
  if (!dispatch || attempt.retryAt === null || time < attempt.retryAt) return;
  current();
  attempt.retryAt = null;
  try {
    await dispatch();
    current();
  } catch (error) {
    current();
    const refusal = error as { code?: string; status?: number } | null;
    // A definite refusal did not start a shutdown. An uncertain reply can only be read back.
    if (refusal?.code === "CALL_REFUSED" && refusal.status === 409)
      attempt.retryAt = now() + REFUSAL_BACKOFF_MS;
    return error instanceof Error ? error.message : String(error);
  }
}
