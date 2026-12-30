import { HEALTH_NOTIFICATIONS, type HealthNotificationName, type HealthNotificationSetting } from "../store/notifySettings.ts";

type Settings = Readonly<Partial<Record<HealthNotificationName, HealthNotificationSetting>>>;
type Reading = number | null | undefined;

const [shield, armour, hull, capacitor, cargoHold] = HEALTH_NOTIFICATIONS;
type Channel = typeof HEALTH_NOTIFICATIONS[number];

/**
 * ShipHealthNotifier's one-shot warning is separate from the repeating gauge
 * animation. A frame counts only when a ship reading reaches the threshold.
 * A new hull, a refreshed hold or editing the settings is not itself damage.
 */
export class ShipHealthSounds {
  private readonly previous = new Map<HealthNotificationName, number>();
  private readonly send: (event: string) => void;

  constructor(send: (event: string) => void) {
    this.send = send;
  }

  reset(): void {
    this.previous.clear();
  }

  private sample(channel: Channel, amount: Reading, settings: Settings): void {
    if (amount == null || !Number.isFinite(amount)) return;
    const { name, defaultStatus, defaultThreshold, soundEvent } = channel;
    const before = this.previous.get(name);
    if (before === amount) return;
    this.previous.set(name, amount);
    const setting = settings[name];
    if (before === undefined || !(setting?.enabled ?? defaultStatus)) return;
    const threshold = setting?.threshold ?? defaultThreshold;
    // Both readings use the current threshold. Enabling previews the sound
    // in the window itself, even if the gauge was already in the red.
    // At 100% the first loss from full is the only possible crossing.
    const crossed = threshold === 1 ? before >= 1 && amount < 1 : before > threshold && amount <= threshold;
    if (crossed) this.send(soundEvent);
  }

  ship(shieldRatio: Reading, armorRatio: Reading, hullRatio: Reading, charge: Reading, settings: Settings): void {
    this.sample(shield, shieldRatio, settings);
    this.sample(armour, armorRatio, settings);
    this.sample(hull, hullRatio, settings);
    this.sample(capacitor, charge, settings);
  }

  cargo(capacity: Reading, used: Reading, settings: Settings): void {
    if (capacity == null || !(capacity > 0) || used == null || used < 0) return;
    // OnCargoHoldChange measures the fraction of space left in the main hold,
    // irrespective of the bay selected on the HUD.
    this.sample(cargoHold, (capacity - used) / capacity, settings);
  }
}
