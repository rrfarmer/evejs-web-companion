import { Bone, Quaternion, Vector3, type Object3D } from "three";
import { sampleGrannyTrack, type GrannyTrack } from "./grannyTrack.ts";

interface PortraitBoneTrack {
  position: GrannyTrack | null;
  orientation: GrannyTrack | null;
  scaleShear: GrannyTrack | null;
}

export interface PortraitIdle {
  duration: number;
  speed: number;
  tracks: Record<string, PortraitBoneTrack>;
  sequence?: { start: string; routes: Record<string, PortraitIdleTransition[]> };
}

interface PortraitIdleTransition {
  to: string;
  probability: number;
  lookAhead: number;
  blend: number;
}

export interface PortraitAdditiveLayer {
  amount: number;
  reference: Record<string, { weight: number; track: PortraitBoneTrack }>;
  start: string;
  clips: Record<string, PortraitIdle>;
}

function playIdleSequence(idle: PortraitIdle, load: (name: string) => Promise<PortraitIdle | null>) {
  const sequence = idle.sequence;
  const cache = new Map<string, PortraitIdle>();
  let active = { name: sequence?.start ?? "", clip: idle, start: 0 };
  cache.set(active.name, idle);
  let next: { route: PortraitIdleTransition; clip?: PortraitIdle; start?: number } | null | undefined;
  return (elapsed: number) => {
    if (next?.clip && next.start !== undefined && elapsed >= next.start + next.route.blend) {
      active = { name: next.route.to, clip: next.clip, start: next.start };
      next = undefined;
    }
    const duration = active.clip.duration / active.clip.speed;
    if (next?.clip && next.start === undefined && elapsed - active.start >= duration - next.route.lookAhead) next.start = elapsed;
    if (next?.start === undefined && elapsed >= active.start + duration) {
      active.start += Math.floor((elapsed - active.start) / duration) * duration;
      next = undefined;
    }
    if (next === undefined) {
      const route = sequence?.routes[active.name]?.find(edge => Math.random() < edge.probability);
      next = route ? { route, clip: cache.get(route.to) } : null;
      if (next && !next.clip) {
        const pending = next;
        void load(pending.route.to).then(clip => {
          if (clip) {
            if (cache.size >= 4) {
              const evict = [...cache.keys()].find(name => name !== sequence?.start && name !== active.name);
              if (evict) cache.delete(evict);
            }
            cache.set(pending.route.to, clip);
            pending.clip = clip;
          }
        }).catch(() => null);
      }
    }
    if (next?.clip && next.start === undefined && elapsed - active.start >= duration - next.route.lookAhead) next.start = elapsed;
    const target = next?.clip && next.start !== undefined ? {
      clip: next.clip, time: (elapsed - next.start) * next.clip.speed,
      mix: next.route.blend > 0 ? Math.min(1, (elapsed - next.start) / next.route.blend) : 1,
    } : null;
    const elapsedInClip = (elapsed - active.start) * active.clip.speed;
    return { clip: active.clip, time: target ? Math.min(elapsedInClip, active.clip.duration) : elapsedInClip % active.clip.duration, target };
  };
}

function trackSampler() {
  const pose = { position: new Vector3(), orientation: new Quaternion(), scale: new Vector3() };
  const value: number[] = [];
  return (track: PortraitBoneTrack | undefined, time: number, duration: number) => {
    if (track?.position) {
      sampleGrannyTrack(track.position, time, value, duration);
      pose.position.set(value[0]!, value[1]!, -value[2]!);
    }
    if (track?.orientation) {
      sampleGrannyTrack(track.orientation, time, value, duration);
      pose.orientation.set(-value[0]!, -value[1]!, value[2]!, value[3]!).normalize();
    }
    if (track?.scaleShear) {
      sampleGrannyTrack(track.scaleShear, time, value, duration);
      pose.scale.set(value[0]!, value[4]!, value[8]!);
    }
    return pose;
  };
}

function bindAdditiveLayer(layer: PortraitAdditiveLayer, bones: ReadonlyMap<string, { bone: Bone }[]>) {
  const sample = trackSampler();
  const incoming = trackSampler();
  const play = playIdleSequence(layer.clips[layer.start]!, async name => layer.clips[name] ?? null);
  const channels = Object.entries(layer.reference).flatMap(([name, { weight, track }]) => {
    const copies = bones.get(name);
    if (!copies) return [];
    const reference = sample(track, 0, 0);
    return [{
      name, track, copies, weight: weight * layer.amount,
      position: reference.position.clone(),
      orientation: reference.orientation.clone(),
      inverse: reference.orientation.clone().invert(),
      scale: reference.scale.clone(),
    }];
  });
  const position = new Vector3(), scale = new Vector3(), rotation = new Quaternion();
  const origin = new Quaternion();
  return (elapsed: number) => {
    const { clip, time, target } = play(elapsed);
    for (const channel of channels) {
      const { name, track, copies, weight, inverse } = channel;
      const current = clip.tracks[name];
      const next = target?.clip.tracks[name];
      const from = sample(current, time, target ? 0 : clip.duration);
      const to = target && incoming(next, target.time, 0);
      if (track.position) {
        position.copy(current?.position ? from.position : channel.position);
        if (target && to) position.lerp(next?.position ? to.position : channel.position, target.mix);
        position.sub(channel.position).multiplyScalar(weight);
      }
      if (track.orientation) {
        rotation.copy(current?.orientation ? from.orientation : channel.orientation);
        if (target && to) rotation.slerp(next?.orientation ? to.orientation : channel.orientation, target.mix);
        rotation.premultiply(inverse);
        origin.identity().slerp(rotation, weight);
      }
      if (track.scaleShear) {
        scale.copy(current?.scaleShear ? from.scale : channel.scale);
        if (target && to) scale.lerp(next?.scaleShear ? to.scale : channel.scale, target.mix);
        scale.divide(channel.scale);
        scale.set(1 + (scale.x - 1) * weight, 1 + (scale.y - 1) * weight, 1 + (scale.z - 1) * weight);
      }
      for (const { bone } of copies) {
        if (track.position) bone.position.add(position);
        if (track.orientation) bone.quaternion.multiply(origin);
        if (track.scaleShear) bone.scale.multiply(scale);
      }
    }
  };
}

export function bindPortraitIdle(root: Object3D, idle: PortraitIdle,
  load: (name: string) => Promise<PortraitIdle | null>) {
  type BindPose = { bone: Bone; position: Vector3; orientation: Quaternion; scale: Vector3 };
  const bones = new Map<string, BindPose[]>();
  root.traverse(node => {
    if (!(node instanceof Bone)) return;
    const copies = bones.get(node.name) ?? [];
    copies.push({ bone: node, position: node.position.clone(), orientation: node.quaternion.clone(), scale: node.scale.clone() });
    bones.set(node.name, copies);
  });
  const rest = [...bones];
  const play = playIdleSequence(idle, load);
  const sampleFrom = trackSampler();
  const sampleTo = trackSampler();
  type LayerName = "expression" | "breathing" | "eyelids";
  const layers: Partial<Record<LayerName, (elapsed: number) => void>> = {};
  const paint = (elapsed: number) => {
    const { clip, time, target } = play(elapsed);
    for (const [name, copies] of rest) {
      const a = clip.tracks[name];
      const b = target?.clip.tracks[name];
      const from = sampleFrom(a, time, target ? 0 : clip.duration);
      const to = target && sampleTo(b, target.time, 0);
      for (const { bone, position, orientation, scale } of copies) {
        // The sampler and the extracted glTF bind matrices use the same reflected Z axis.
        bone.position.copy(a?.position ? from.position : position);
        bone.quaternion.copy(a?.orientation ? from.orientation : orientation);
        bone.scale.copy(a?.scaleShear ? from.scale : scale);
        if (target && to) {
          bone.position.lerp(b?.position ? to.position : position, target.mix);
          bone.quaternion.slerp(b?.orientation ? to.orientation : orientation, target.mix);
          bone.scale.lerp(b?.scaleShear ? to.scale : scale, target.mix);
        }
      }
    }
    layers.expression?.(elapsed);
    layers.breathing?.(elapsed);
    layers.eyelids?.(elapsed);
  };
  const reset = () => {
    for (const [, copies] of rest) {
      for (const { bone, position, orientation, scale } of copies) {
        bone.position.copy(position);
        bone.quaternion.copy(orientation);
        bone.scale.copy(scale);
      }
    }
  };
  const setLayer = (name: LayerName, layer: PortraitAdditiveLayer) => {
    layers[name] = bindAdditiveLayer(layer, bones);
  };
  return { paint, reset, setLayer };
}
