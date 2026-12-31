import * as THREE from "three";
import type { TetherLink } from "../bridge/tether.ts";

export interface TetherGraphic {
  object: THREE.Object3D;
  sample(strength: number, simSeconds: number): void;
  dispose(): void;
}

type TetherBall = { position: THREE.Vector3; radius: number | null };
type Playing = { link: TetherLink; holder: THREE.Group; graphic: TetherGraphic | null };

const localAxis = new THREE.Vector3(0, 1, 0);

/** A link is strongest inside the structure. Both radii in graphicInfo refer to its centre. */
export function tetherStrength({ targetRadius, linkBarrier }: TetherLink, distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  if (distance <= targetRadius) return 1;
  const width = Math.abs(linkBarrier - targetRadius);
  return width > 0 ? Math.max(0, 1 - (distance - targetRadius) / width) : 0;
}

/** The ship is the source, even when it has just replaced its model or the camera has changed origin. */
export class TetherFx {
  readonly group = new THREE.Group();
  private readonly playing = new Map<number, Playing>();
  private readonly load: () => Promise<TetherGraphic | null>;
  private readonly axis = new THREE.Vector3();

  constructor(load: () => Promise<TetherGraphic | null>) {
    this.load = load;
    this.group.name = "tethers";
  }

  private add(link: TetherLink): Playing {
    const holder = new THREE.Group();
    holder.name = "tether";
    const entry: Playing = { link, holder, graphic: null };
    this.group.add(holder);
    this.playing.set(link.shipID, entry);
    void this.load().then(graphic => {
      if (!graphic) return;
      if (this.playing.get(link.shipID) !== entry) {
        graphic.dispose();
        return;
      }
      entry.graphic = graphic;
      holder.add(graphic.object);
    }).catch(() => { /* Missing local graphics leave the independent HUD notice intact. */ });
    return entry;
  }

  private drop(entry: Playing): void {
    this.playing.delete(entry.link.shipID);
    entry.holder.removeFromParent();
    entry.graphic?.dispose();
  }

  update(links: ReadonlyMap<number, TetherLink>, simMs: number, ball: (id: number) => TetherBall | null): void {
    for (const [id, entry] of this.playing) {
      if (links.get(id)?.structureID !== entry.link.structureID) this.drop(entry);
    }
    for (const link of links.values()) {
      const source = ball(link.shipID), target = ball(link.structureID);
      const current = this.playing.get(link.shipID);
      const distance = source && target ? this.axis.subVectors(target.position, source.position).length() : 0;
      if (!source || !Number.isFinite(distance) || distance <= 0) {
        if (current) this.drop(current);
        continue;
      }
      const { holder, graphic } = current ?? this.add(link);
      holder.visible = !!graphic;
      if (!graphic) continue;
      const radius = source.radius && Number.isFinite(source.radius) && source.radius > 0 ? source.radius : 35;
      holder.position.copy(source.position);
      holder.quaternion.setFromUnitVectors(localAxis, this.axis.multiplyScalar(1 / distance));
      // The link mesh tapers along local Y from 0 at the ship to 0.5 at the destination.
      holder.scale.set(radius, 2 * distance, radius);
      graphic.sample(tetherStrength(link, distance), simMs / 1000);
    }
  }

  dispose(): void {
    for (const entry of this.playing.values()) this.drop(entry);
  }
}
