/** Re-read native state only; never dispatch a write from this loop. */
export async function reconcile<T>(
  read: () => Promise<T | null>,
  current: () => void,
  failure: string,
  delayMs = 1250,
): Promise<T> {
  for (let attempt = 0; attempt < 9; attempt++) {
    current();
    try {
      const result = await read();
      current();
      if (result !== null) return result;
    } catch {
      current();
    }
    if (attempt < 8) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      current();
    }
  }
  throw Error(failure);
}
/** This exact bridge response is generated before native dispatch. */
export function preDispatchRefusal(status: number, data: any): boolean {
  return status === 400 && data?.ok === false && data?.error === "INVALID_REQUEST";
}

const purchaseRefusalsBeforeInjection = new Set([
  "NotEnoughMoney",
  "SkillPurchaseDisabled",
  "SkillPurchaseUnknownError",
  "SkillUnavailableForPurchase",
]);

export function definiteSkillPurchaseRefusal(error: unknown): Error | null {
  const refused = error as (Error & {
    preDispatch?: boolean;
    status?: number;
    code?: string;
    refusal?: { key?: string };
  }) | null;
  if (!refused) return null;
  if (refused.preDispatch === true || (refused.status === 400 && refused.code === "INVALID_REQUEST"))
    return refused;
  const key = refused.refusal?.key;
  // These native refusals are returned by validation or a failed debit, before any skill is injected.
  if (refused.status === 409 && refused.code === "CALL_REFUSED" && key && purchaseRefusalsBeforeInjection.has(key))
    return refused.message === key ? refused : Error(key, { cause: error });
  return null;
}

export function queueSaveRefused(error: unknown): boolean {
  const refusal = error as { preDispatch?: boolean; status?: number } | null;
  const status = refusal?.status;
  return refusal?.preDispatch === true || (typeof status === "number" && status >= 400 && status < 500);
}
