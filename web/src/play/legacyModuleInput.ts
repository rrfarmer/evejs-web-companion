/** A legacy button has two activation guards. ActivateEffectTimer expires
 * after half a second or an active reading. Godma also holds the effect
 * while Activate is outstanding, even if that timer has elapsed. */
type Attempt = { until: number; pending: boolean };

export class LegacyModuleActivations {
  private readonly attempts = new Map<number, Attempt>();

  pending(itemID: number): boolean {
    return !!this.attempts.get(itemID)?.pending;
  }

  blocked(itemID: number, now = performance.now()): boolean {
    const attempt = this.attempts.get(itemID);
    return attempt !== undefined && (attempt.pending || now < attempt.until);
  }

  async activate(itemID: number, send: () => Promise<void>, now = performance.now()): Promise<void> {
    if (this.blocked(itemID, now)) return;
    const attempt = { until: now + 500, pending: true };
    this.attempts.set(itemID, attempt);
    try {
      await send();
    } finally {
      // A late reply from another ship cannot release a new attempt.
      attempt.pending = false;
    }
  }

  observe(modules: readonly { itemID: number; active: boolean; online: boolean }[], now = performance.now()): void {
    for (const [itemID, attempt] of this.attempts) {
      const module = modules.find(m => m.itemID === itemID);
      if (module?.active) attempt.until = 0;
      if (!module?.online || (!attempt.pending && now >= attempt.until)) this.attempts.delete(itemID);
    }
  }

  clear(): void { this.attempts.clear(); }
}
