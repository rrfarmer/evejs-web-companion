import type { Object3D } from "three";
import { requestAsset } from "../three/assetRequests.ts";
import { setClipSphere, setOwnerActivation } from "../three/activation.ts";
import { setControllerVariable } from "../three/controllerVariables.ts";
import { curveValue } from "../three/curves.ts";
import { addOverlay, removeOverlay, stepOverlays, type SofOverlay } from "../three/hullOverlay.ts";
import type { CloakGraphic, CloakSample } from "./cloakTransition.ts";

const KEY = "Cloak";
const overlays = new Map<CloakGraphic, SofOverlay | null>();

// A late asset only populates the cache. The next frame will pick it up if the
// hull, pilot and effect are still on grid, at the current simulation time.
function definition(guid: CloakGraphic, own: boolean): SofOverlay | null {
  if (!overlays.has(guid)) {
    overlays.set(guid, null);
    void requestAsset(`/client-assets/fx/${guid}.json`, own)
      .then(async r => r.ok ? await r.json() as { cloakOverlay?: SofOverlay } : null)
      .then(fx => { if (fx?.cloakOverlay) overlays.set(guid, fx.cloakOverlay); })
      .catch(() => {}); // A portable cache can lack this optional overlay.
  }
  return overlays.get(guid) ?? null;
}

interface Attached {
  model: Object3D;
  own: boolean;
  overlay: SofOverlay | null;
  masks: Map<Object3D, number>;
  center: number[] | undefined;
  factor: number;
  activation: number;
}
const attached = new WeakMap<Object3D, Attached>();

function restoreLayers(state: Attached): void {
  for (const [o, mask] of state.masks) o.layers.mask = mask;
  state.masks.clear();
}

function clip(mark: Object3D, model: Object3D, factor: number): void {
  mark.userData.clipSphereFactor = factor;
  setControllerVariable(mark, "ClipSphereFactor", factor);
  setClipSphere(mark, model);
}

export function releaseCloak(mark: Object3D): void {
  const state = attached.get(mark);
  if (!state) return;
  attached.delete(mark);
  restoreLayers(state);
  removeOverlay(state.model, KEY);
  mark.userData.clipSphereCenter = state.center;
  clip(mark, state.model, state.factor);
  setOwnerActivation(mark, state.activation);
}

export function drawCloak(mark: Object3D, sample: CloakSample | null, own: boolean): void {
  if (!sample) {
    if (attached.has(mark)) releaseCloak(mark);
    return;
  }
  applyCloak(mark, sample, own, definition(sample.graphic, own));
}

/** The same sweep runs both ways. Only the ship's pilot sees the continuing shimmer. */
export function applyCloak(mark: Object3D, sample: CloakSample, own: boolean, overlay: SofOverlay | null): void {
  const model = mark.userData.model as Object3D | undefined;
  let state = attached.get(mark);
  if (state && state.model !== model) {
    releaseCloak(mark);
    state = undefined;
  }
  if (!model) return;
  if (!state) {
    state = { model, own, overlay: null, masks: new Map(), center: mark.userData.clipSphereCenter,
      factor: mark.userData.clipSphereFactor ?? 0, activation: mark.userData.ownerActivation ?? 1 };
    attached.set(mark, state);
    const locators = mark.userData.impact?.sof.damageLocators as number[][] | undefined;
    if (locators?.length) mark.userData.clipSphereCenter = locators[Math.floor(Math.random() * locators.length)]!.slice(0, 3);
  }
  if (state.overlay !== overlay || state.own !== own) {
    removeOverlay(model, KEY);
    state.own = own;
    state.overlay = overlay;
    if (overlay) addOverlay(model, KEY, own ? overlay : { ...overlay, additive: [], distortion: [] });
  }
  const { time } = sample;
  const { clipSphereFactor, activationStrength } = overlay?.owner ?? {};
  // The local table's sweep and lamp endpoints also work during a cold read.
  const amount = clipSphereFactor ? curveValue(clipSphereFactor, time) : Math.min(1, time / 4.9) * 1.13;
  const light = activationStrength ? curveValue(activationStrength, time) : Math.max(0, 1 - time / 6);
  clip(mark, model, amount);
  setOwnerActivation(mark, light);
  stepOverlays(model, KEY, time);

  // Hardpoints, engine plumes and late-loaded child effects can have their own
  // materials. Skip their draws once covered, retaining the overlay children
  // and the LOD/controller's independent visibility choices.
  if (amount >= 1) {
    const masks = state.masks;
    model.traverse(o => {
      if (o.userData.overlay === KEY || !o.layers.mask || !("material" in o || "isLight" in o)) return;
      if (!masks.has(o)) masks.set(o, o.layers.mask);
      o.layers.disableAll();
    });
  } else if (state.masks.size) restoreLayers(state);
}
