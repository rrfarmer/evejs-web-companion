// The post-process depth of field (Trinity's Tr2PPDepthOfFieldEffect, Tr2PostProcessRenderer::RenderDepthOfField), as the
// Upwell hangar's VFX drives it: a circle-of-confusion map from the depth (CircleOfConfusion.fx, its one-channel record -
// foregroundBlurNeeded 0: only what lies behind the focus blurs), then the TAA-friendly bokeh (BokehTAA.fx, BOKEH_SHAPE_DISK)
// without the client's temporal rotation (the page has no TAA: angle 0, 2/5 samples per pixel).
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/** The effect's FocalInfo (focalDistance, focalLength, scale) - its m_ values. */
export interface DepthOfField { focalDistance: number; focalLength: number; scale: number }

const VERTEX = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

export class DepthOfFieldPass {
  private readonly quad = new FullScreenQuad();
  private coc: THREE.WebGLRenderTarget | null = null;
  private out: THREE.WebGLRenderTarget | null = null;

  // CircleOfConfusion.fx: z the view depth, d = z - focalDistance; smoothstep(saturate(|d| / focalLength)) x
  // saturate(scale), written behind the focus only (the R8 map: 0..1)
  private readonly cocMaterial = new THREE.ShaderMaterial({
    uniforms: { depthMap: { value: null }, focal: { value: new THREE.Vector3() }, near: { value: 0.1 }, far: { value: 1 }, logDepth: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: `uniform sampler2D depthMap; uniform vec3 focal; uniform float near, far, logDepth; varying vec2 vUv;
      void main() {
        float d = texture2D( depthMap, vUv ).x;
        float z = logDepth > 0.5 ? exp2( d * log2( far + 1.0 ) ) - 1.0 : near * far / ( far - d * ( far - near ) );
        float dd = z - focal.x;
        float t = clamp( abs( dd ) / focal.y, 0.0, 1.0 );
        float c = t * t * ( 3.0 - 2.0 * t ) * clamp( focal.z, 0.0, 1.0 );
        gl_FragColor = vec4( dd >= 0.0 ? c : 0.0, 0.0, 0.0, 1.0 );
      }`,
    depthTest: false, depthWrite: false,
  });

  // BokehTAA.fx (disk): the radius R = coc x scale in pixels (at or under 1.1 the pixel stands); max(R, 3) taps out to
  // min(round(R^2 x samplesPerPixel x pi), 60) on a golden-angle spiral, each weighted saturate(max(its R, 3) + 0.5 - r),
  // averaged on the squared colour (with the centre at 0.001), then blended over the centre by smoothstep((R - 1) / 2)
  private readonly bokehMaterial = new THREE.ShaderMaterial({
    uniforms: { cocMap: { value: null }, frame: { value: null }, texel: { value: new THREE.Vector2() }, info: { value: new THREE.Vector3() } },
    vertexShader: VERTEX,
    fragmentShader: `uniform sampler2D cocMap, frame; uniform vec2 texel; uniform vec3 info; varying vec2 vUv;
      void main() {
        vec3 centre = texture2D( frame, vUv ).rgb;
        float c = texture2D( cocMap, vUv ).r * info.x;
        if ( c <= 1.1 ) { gl_FragColor = vec4( centre, 1.0 ); return; }
        float r = max( c, 3.0 );
        int n = min( int( floor( r * r * info.z * 3.141593 + 0.5 ) ), 60 );
        float inv = 1.0 / float( n );
        vec4 sum = vec4( centre * centre * 0.001, 0.001 );
        vec2 dir = vec2( sin( info.y ), cos( info.y ) );
        for ( int i = 0; i < 60; i++ ) {
          if ( i >= n ) break;
          float rr = sqrt( ( float( i ) + 0.5 ) * inv );
          vec2 uv = vUv + texel * ( dir * ( r * rr ) );
          float ci = max( texture2D( cocMap, uv ).r * info.x, 3.0 ) + 0.5;
          float w = clamp( ci - rr * r, 0.0, 1.0 );
          vec3 s = texture2D( frame, uv ).rgb;
          sum += vec4( s * s, 1.0 ) * w;
          dir = vec2( dot( dir, vec2( -0.737369, -0.675490 ) ), dot( dir, vec2( 0.675490, -0.737369 ) ) );
        }
        vec3 blurred = sqrt( sum.rgb / sum.w );
        float b = clamp( ( c - 1.0 ) * 0.5, 0.0, 1.0 );
        b = b * b * ( 3.0 - 2.0 * b );
        gl_FragColor = vec4( mix( centre, blurred, b ), 1.0 );
      }`,
    depthTest: false, depthWrite: false,
  });

  /** The frame with the depth of field drawn over it (the effect active: scale > 0). */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, frame: THREE.Texture, depth: THREE.Texture, width: number, height: number, dof: DepthOfField): THREE.Texture {
    if (!this.coc || this.coc.width !== width || this.coc.height !== height) {
      this.coc?.dispose();
      this.out?.dispose();
      // (cocScale 1: the map at the frame's size; R8 natively)
      this.coc = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
      this.out = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    }
    const persp = camera as THREE.PerspectiveCamera;
    const cu = this.cocMaterial.uniforms;
    cu["depthMap"]!.value = depth;
    (cu["focal"]!.value as THREE.Vector3).set(dof.focalDistance, Math.max(dof.focalLength, 1e-6), dof.scale);
    cu["near"]!.value = persp.near ?? 0.1;
    cu["far"]!.value = persp.far ?? 1;
    cu["logDepth"]!.value = renderer.capabilities.logarithmicDepthBuffer ? 1 : 0;
    this.quad.material = this.cocMaterial;
    renderer.setRenderTarget(this.coc);
    this.quad.render(renderer);
    const bu = this.bokehMaterial.uniforms;
    bu["cocMap"]!.value = this.coc.texture;
    bu["frame"]!.value = frame;
    (bu["texel"]!.value as THREE.Vector2).set(1 / width, 1 / height);
    // BokehInfo: scale (no upscaling), angle 0 and 2/5 samples per pixel (not temporal)
    (bu["info"]!.value as THREE.Vector3).set(dof.scale, 0, 2 / 5);
    this.quad.material = this.bokehMaterial;
    renderer.setRenderTarget(this.out!);
    this.quad.render(renderer);
    return this.out!.texture;
  }

  dispose(): void {
    this.coc?.dispose();
    this.out?.dispose();
    this.cocMaterial.dispose();
    this.bokehMaterial.dispose();
    this.quad.dispose();
  }
}
