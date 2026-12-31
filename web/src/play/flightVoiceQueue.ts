/** eveaudio.AuraQueueManager serializes announcements and drops a duplicate
 * while that message is playing or waiting. The rest of the mix stays live. */
export class FlightVoiceQueue {
  private readonly pending = new Map<string, AbortSignal | undefined>();
  private tail = Promise.resolve();

  enqueue(name: string, play: () => Promise<void>, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || (this.pending.has(name) && !this.pending.get(name)?.aborted)) return Promise.resolve();
    this.pending.set(name, signal);
    const done = this.tail.then(async () => {
      if (!signal?.aborted) await play();
    }).finally(() => {
      if (this.pending.get(name) === signal) this.pending.delete(name);
    });
    // A missing clip must never block later announcements.
    this.tail = done.catch(() => {});
    return done;
  }
}
