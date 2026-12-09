import { Bone, type Object3D } from "three";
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
}

export function bindPortraitIdle(root: Object3D, idle: PortraitIdle): (elapsed: number) => void {
  const bones = new Map<string, Bone[]>();
  root.traverse(node => {
    if (!(node instanceof Bone) || !idle.tracks[node.name]) return;
    const copies = bones.get(node.name) ?? [];
    copies.push(node);
    bones.set(node.name, copies);
  });
  const tracks = [...bones].map(([name, copies]) => ({ copies, ...idle.tracks[name]! }));
  const value: number[] = [];
  return elapsed => {
    const time = elapsed * idle.speed % idle.duration;
    for (const { copies, position, orientation, scaleShear } of tracks) {
      // Reflect the animation's Z axis like the extracted glTF bind matrices.
      if (position) {
        sampleGrannyTrack(position, time, value, idle.duration);
        for (const bone of copies) bone.position.set(value[0]!, value[1]!, -value[2]!);
      }
      if (orientation) {
        sampleGrannyTrack(orientation, time, value, idle.duration);
        for (const bone of copies) bone.quaternion.set(-value[0]!, -value[1]!, value[2]!, value[3]!).normalize();
      }
      if (scaleShear) {
        sampleGrannyTrack(scaleShear, time, value, idle.duration);
        for (const bone of copies) bone.scale.set(value[0]!, value[4]!, value[8]!);
      }
    }
  };
}
