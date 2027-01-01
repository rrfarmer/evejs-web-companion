import * as THREE from "three";
import type { SkySwipe } from "./sensorSweep.ts";

// GfxHandler projects the entry sweep onto the sky. Use a camera-centred
// direction field so zoom, camera shake and rebasing cannot move a bearing.
// The far depth leaves hulls, stations and planets in front of the grid.
function makeSkyMesh() {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide,
    uniforms: { heading: { value: new THREE.Vector2() }, fade: { value: 0 } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * ray, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 ray;
      uniform vec2 heading;
      uniform float fade;

      // Antialias each meridian and parallel in screen pixels.
      float grid(vec2 cell, vec2 pixel) {
        vec2 dist = abs(fract(cell + 0.5) - 0.5) / max(pixel, vec2(0.00001));
        return 1.0 - smoothstep(0.0, 1.0, min(dist.x, dist.y));
      }

      void main() {
        vec3 dir = normalize(ray);
        // The same signed x,z angle as the site delays, after reflecting Z.
        float lag = atan(dot(vec2(heading.y, -heading.x), dir.xz), dot(heading, dir.xz));
        vec2 uv = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0))) * 5.72957795;
        vec2 px = max(fwidth(uv), vec2(0.00001));
        float width = clamp(fwidth(lag), 0.0004, 0.012);
        float pole = smoothstep(0.05, 0.40, length(dir.xz));
        float trail = smoothstep(-width, width, lag) * (1.0 - smoothstep(0.0, 1.25, lag));
        float edge = 1.0 - smoothstep(0.0, width * 2.0, abs(lag));
        float glow = exp(-abs(lag) * 21.0);
        float major = grid(uv, px);
        float minor = grid(uv * 4.0, px * 4.0);
        float light = 0.70 * edge + 0.16 * glow + (0.42 * major + 0.15 * minor) * trail;
        vec3 base = vec3(0.043, 0.047, 0.051);
        vec3 lines = vec3(0.620, 0.678, 0.702);
        gl_FragColor = vec4(mix(base, lines, light), fade * pole * (0.21 * trail + 0.57 * edge + 0.18 * glow));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  mesh.name = "Sensor sweep";
  mesh.frustumCulled = false;
  mesh.renderOrder = -0.9; // after stars, before transparent effects on grid
  mesh.raycast = () => {};
  return mesh;
}

export class SensorSky {
  private mesh: ReturnType<typeof makeSkyMesh> | null = null;

  update(scene: THREE.Scene, swipe: SkySwipe | null): void {
    if (!swipe) {
      this.mesh?.removeFromParent();
      return;
    }
    const mesh = this.mesh ??= makeSkyMesh();
    if (!mesh.parent) scene.add(mesh);
    const uniforms = mesh.material.uniforms;
    uniforms.heading!.value.set(Math.cos(swipe.angle), Math.sin(swipe.angle));
    uniforms.fade!.value = swipe.opacity;
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.material.dispose();
    this.mesh?.geometry.dispose();
    this.mesh = null;
  }
}
