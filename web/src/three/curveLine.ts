/** EveCurveLineSet line caps and scrolling overlay, shared by the star map and the space scene. */
export const LINE_FS = `
  uniform sampler2D texMap; uniform sampler2D overlayTexMap; uniform float hasTex; uniform float time;
  varying vec4 vSide; varying vec2 vAlong; varying vec4 vColour; varying vec4 vOverride; varying vec4 vOverlay; varying vec2 vAnimation;
  void main() {
    if (hasTex < 0.5) discard;
    vec3 c = mix(vOverride.rgb, vColour.rgb, vAlong.x >= vAlong.y ? 1.0 : 0.0);
    float endCap = vSide.w < vSide.y ? (vSide.y - vSide.w) / (1.0 - vSide.w) * 0.5 + 0.5 : 0.5;
    float v = vSide.y < vSide.z ? vSide.y / vSide.z * 0.5 : endCap;
    vec4 t = texture2D(texMap, vec2(vSide.x, v));
    vec4 o = texture2D(overlayTexMap, vec2(vSide.x, (vAnimation.x * time + vAlong.x) * vAnimation.y));
    float oa = 1.0 + vOverlay.a * (o.a - 1.0);
    gl_FragColor = vec4(c * t.rgb + o.rgb * vOverlay.rgb, t.a * vColour.a * oa);
  }`;
