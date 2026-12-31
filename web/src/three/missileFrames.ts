import type { Ball, RemovedBall, Vec3 } from "virtual:destiny";

interface Position {
  itemID: number;
  typeID: number | null;
  position: Vec3;
  velocity: Vec3;
  maxVelocity?: number | null;
}

type Slim = ReadonlyMap<unknown, unknown>;

/** Keep one interpretation of a missile for both a normal frame and a final
 * collision that was applied before the renderer got to see the ball. */
function missileSample(item: Position, ball: Ball | undefined, slim: Slim | undefined, terminal = false) {
  const follow = Number(ball?.followId);
  const source = Number(slim?.get("sourceShipID"));
  const mods = slim?.get("launchModules");
  const modules = Array.isArray(mods) ? mods : (mods as { items?: unknown[] } | undefined)?.items;
  const contacts = ball?.collisions;
  return {
    itemID: item.itemID, typeID: item.typeID!,
    position: item.position, velocity: item.velocity,
    maxVelocity: Number(ball?.maxVelocity) || item.maxVelocity || 0,
    sourceShipID: source > 0 ? source : null,
    targetID: follow > 0 ? follow : null,
    launchModules: Array.isArray(modules) ? modules.map(Number).filter(id => id > 0) : [],
    collided: terminal || (follow > 0 && Array.isArray(contacts) && contacts.some(id => Number(id) === follow)),
  };
}

type Sample = ReturnType<typeof missileSample>;

/** Park.RemoveBalls notifies us before releasing the balls. A short flight can
 * fit entirely between two renders. Preserve its terminal sample for one frame,
 * in system coordinates, without putting the projectile back in the simulation. */
export class MissileFrames {
  private readonly impacts = new Map<number, { shot: Sample; at: number }>();
  private readonly classify: (category: number, group: number) => string | null;

  constructor(classify: (category: number, group: number) => string | null) {
    this.classify = classify;
  }

  removed(gone: readonly RemovedBall[], balls: ReadonlyMap<number | bigint, Ball>, now: number) {
    for (const { id, slim, terminal } of gone) {
      if (!terminal || this.classify(Number(slim.get("categoryID")), Number(slim.get("groupID"))) !== "missile") continue;
      const ball = balls.get(id);
      const itemID = Number(id), typeID = Number(slim.get("typeID"));
      if (!ball || !typeID || !itemID || !(Number(ball.followId) > 0)) continue;
      // As in Ballpark.drawn, the first drawing begins at the start of this
      // tick. The end position can already be kilometres beyond the target.
      const shot = missileSample({
        itemID, typeID, position: { ...(ball.oldPos ?? ball.newPos) }, velocity: { ...ball.newVel },
      }, ball, slim, true);
      this.impacts.set(itemID, { shot, at: now });
      if (this.impacts.size > 256) this.impacts.delete(this.impacts.keys().next().value!);
    }
  }

  /** A stale snapshot can still hold the same projectile. Its final sample wins. */
  take(now: number, entities: readonly (Position & { kind: string | null })[],
    balls: ReadonlyMap<number | bigint, Ball>, slims: ReadonlyMap<number | bigint, Slim>): Sample[] {
    const shots: Sample[] = [];
    for (const entity of entities) {
      if (entity.kind !== "missile" || !entity.typeID || this.impacts.has(entity.itemID)) continue;
      shots.push(missileSample(entity, balls.get(entity.itemID), slims.get(entity.itemID)));
    }
    for (const { shot, at } of this.impacts.values()) if (now - at < 5000) shots.push(shot);
    this.clear();
    return shots;
  }

  clear() { this.impacts.clear(); }
}
