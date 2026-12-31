import type { DamageEvent } from "../store/types.ts";

const RANKS = [
  { size: 100, opacity: .25 }, { size: 90, opacity: .20 }, { size: 80, opacity: .15 },
  { size: 75, opacity: .12 }, { size: 70, opacity: .08 },
];
const PERIOD_SECONDS = 120;

/** bracketMgr.FindBiggestDamageDealers counts whole HP per hit in simulation
 * seconds. The one-second UI timer is independent of frame rate and dilation. */
export class DamageDealers {
  private readonly history = new Map<number, Map<number, number>>();
  private enabled = false;
  private due = 0;

  record(event: Pick<DamageEvent, "direction" | "amount" | "attackerID" | "otherPartyID">, simMs: number) {
    const id = event.attackerID ?? event.otherPartyID;
    if (!id || event.direction !== "taken" || !(event.amount > 0)) return null;
    const second = Math.floor(simMs / 1000);
    let timeline = this.history.get(id);
    if (!timeline) this.history.set(id, timeline = new Map());
    timeline.set(second, (timeline.get(second) ?? 0) + Math.trunc(event.amount));
    return id;
  }

  /** null leaves the current sprites in place. An empty list removes them. */
  update(now: number, simMs: number, enabled: boolean, hasBracket: (id: number) => boolean) {
    if (this.enabled === enabled && now < this.due) return null;
    this.enabled = enabled;
    this.due = now + 1000;
    const since = Math.floor(simMs / 1000) - PERIOD_SECONDS;
    const sums: { id: number; damage: number }[] = [];
    for (const [id, byTime] of this.history) {
      let damage = 0;
      for (const [time, amount] of byTime) {
        if (time <= since) byTime.delete(time);
        else damage += amount;
      }
      if (!byTime.size) this.history.delete(id);
      if (enabled && damage > 0 && hasBracket(id)) sums.push({ id, damage });
    }
    sums.sort((a, b) => b.damage - a.damage || b.id - a.id);
    return sums.slice(0, RANKS.length).map(({ id }, i) => ({ id, ...RANKS[i]! }));
  }

  clear() {
    this.history.clear();
    this.due = 0;
  }
}
