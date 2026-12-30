/** A speed command may need a heading first. Stop, a new throttle input and
 * leaving the current ship must also cancel that command's second half. */
export class SpeedOrders {
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private desired: number | null = null;
  private sending = false;

  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.desired = null;
    this.sending = false;
    this.generation++;
  }

  async stop(send: () => Promise<void>): Promise<boolean> {
    this.cancel();
    const generation = this.generation;
    await send();
    return generation === this.generation;
  }

  /** CmdAccelerate and CmdDecelerate take one tenth from the current ball
   * fraction. The last key within the 300 ms interval wins. */
  step(current: number | null, up: boolean, send: (fraction: number) => void): void {
    this.cancel();
    const fraction = Math.max(0, Math.min(1, (current ?? 0) + (up ? .1 : -.1)));
    this.timer = setTimeout(() => {
      this.timer = null;
      send(fraction);
    }, 300);
  }

  /** A repeat click is redundant while the same order is pending or once
   * the ship is following it. Full speed is an explicit command. */
  async select(fraction: number, reported: number | null, start: (() => Promise<void>) | null,
    send: (fraction: number) => Promise<void>, full: boolean): Promise<boolean> {
    if (!full && this.desired === fraction && (this.sending || (!start && reported !== null &&
        Math.trunc(reported * 1000) === Math.trunc(fraction * 1000)))) return false;
    this.cancel();
    const generation = this.generation;
    this.desired = fraction;
    this.sending = true;
    try {
      if (start) await start();
      if (this.generation !== generation) return false;
      await send(fraction);
      return this.generation === generation;
    } catch (error) {
      if (this.generation === generation) this.desired = null;
      throw error;
    } finally {
      if (this.generation === generation) this.sending = false;
    }
  }
}

export function needsHeading(mode: string | null | undefined, autopilot?: boolean): boolean {
  return mode === "STOP" && !autopilot;
}
