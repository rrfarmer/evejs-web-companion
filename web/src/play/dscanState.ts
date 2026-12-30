/** The feed announces a replacement before the ship's SetState can be used. */
export function scanGridReady(
  hello: { readonly solarSystemID: number | null; readonly shipID: number | null } | null,
  readyHull: number | null, displayedShip: number | null,
): boolean {
  return !!hello?.solarSystemID && !!readyHull && readyHull === hello.shipID && readyHull === displayedShip;
}

/** DirectionalScanSvc keeps one scan in progress through its post-reply cooldown.
 * Releasing the park invalidates both its pending reply and its cooldown. */
export class DirectionalScanCycle {
  private ready = false;
  private sequence = 0;
  private busy = false;
  private nextScanAt = 0;

  sync(ready: boolean, replaced: boolean): "clear" | "ready" | null {
    if (this.ready === ready && !replaced) return null;
    this.ready = ready;
    this.sequence++;
    this.busy = false;
    this.nextScanAt = 0;
    return ready ? "ready" : "clear";
  }

  scanning(now: number): boolean {
    return this.busy || now < this.nextScanAt;
  }

  begin(now: number): number | null {
    if (!this.ready || this.scanning(now)) return null;
    this.busy = true;
    return ++this.sequence;
  }

  current(sequence: number): boolean {
    return this.busy && sequence === this.sequence;
  }

  finish(sequence: number, now: number): void {
    if (!this.current(sequence)) return;
    this.busy = false;
    this.nextScanAt = now + 1500;
  }
}

/** DirectionalScannerPalette.ToggleFitlerShortcut accepts the first eight
 * top-row keys. The tooltip also prints 9 and 0, but they aren't bound. */
export function scanFilterIndex(
  key: Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey" | "defaultPrevented">,
  editing: boolean,
): number | null {
  if (editing || key.defaultPrevented || key.ctrlKey || key.shiftKey || key.altKey || key.metaKey) return null;
  return /^Digit[1-8]$/.test(key.code) ? Number(key.code.at(-1)) - 1 : null;
}
