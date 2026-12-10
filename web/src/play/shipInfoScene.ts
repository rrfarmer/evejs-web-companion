import * as THREE from "three";
import { loadDds } from "../three/ddsTexture.ts";
import { effectObject, startEffect, type SofChildNode } from "../three/hullChildren.ts";
import type { ModularPreviewModel } from "../bridge/modularPreview.ts";
import { dnaModel, setControllerVariable, setDirtLevel, setThrust, typeModel, typeSkinModel, updateSkinrProjection } from "../three/hullModel.ts";
import { disposeShipSkinrMaterials, shipSkinrPreviewModel } from "../three/shipSkinrModel.ts";
import type { ShipSkinrBlendMode, ShipSkinrPatternPreview } from "../bridge/shipSkinrPatterns.ts";
import { useHullTextureRenderer } from "../three/hullAlbedo";
import { SHIP_INFO_FAR_CLIP, shipInfoZoomRange } from "./shipInfoCamera.ts";
import { ShipEmblemLayer } from "../three/shipEmblemBanners.ts";
import type { ShipEmblemImages } from "../bridge/shipEmblems.ts";
import { buildTurrets, turretModelInfo, type HullTurretData, type TurretRig, type TurretSetState } from "../three/turretModel.ts";

interface PreviewEffect { root: SofChildNode; childEffects: Record<string, SofChildNode | null> }
interface ShipInfoAssets {
  reflections: string | null;
  sunDiffuseColor: number[];
  sunDirection: number[];
  ambientColor: number[];
  background: PreviewEffect;
  lightRig: PreviewEffect;
}
interface TurretPreviewAssets {
  nebula?: string;
  reflection?: string;
  turretLocators: HullTurretData["turretLocators"];
  carrier?: SofChildNode;
  sunDirection: number[];
  ambientColor: number[];
}

// shipInfoConst.FACTION_BACKGROUND_LOGOS_IDS, in controller order.
const FACTIONS = [500003, 500001, 500002, 500004, 500010, 500016, 500011, 500019, 500012, 500026, 500020,
  500014, 500018, 500027, 500009, 500007, 500029, 500006, 500008, 500017, 500013, 500005];
const deg = THREE.MathUtils.radToDeg;
const rad = THREE.MathUtils.degToRad;
let assets: Promise<ShipInfoAssets | null> | null = null;
let turretAssets: Promise<TurretPreviewAssets | null> | null = null;
function getAssets(): Promise<ShipInfoAssets | null> {
  return assets ??= fetch("/client-assets/shipInfoScene.json").then(r => r.ok ? r.json() : null).catch(() => null);
}
function getTurretAssets(): Promise<TurretPreviewAssets | null> {
  return turretAssets ??= fetch("/client-assets/turretPreviewScene.json").then(r => r.ok ? r.json() : null).catch(() => null);
}

async function turretPreviewModel(typeID: number): Promise<THREE.Group | null> {
  const [info, art, palette] = await Promise.all([
    turretModelInfo(typeID), getTurretAssets(),
    fetch(`/client-assets/turret-preview-material/${typeID}`).then(r => r.ok
      ? r.json() as Promise<{ faction: string | null; parameters: Record<string, number[]> | null }> : null)
      .catch(() => null),
  ]);
  if (!info || !art) return null;
  const model = await buildTurrets({ turretLocators: art.turretLocators, primary: null },
    [{ typeID, slot: 1, count: 1 }], palette?.faction ?? null, palette?.parameters ?? {});
  if (!model) return null;
  model.userData.turretCutoff = info.locatorName?.includes("moonharvester") ? info.bottomClipHeight ?? 0 : 0;
  for (const { state } of model.userData.sets as { state: TurretSetState }[]) {
    state.enterDeactive();
    state.enterIdle();
  }
  const bounds = info.boundingSphere;
  if (bounds && bounds[3] > 0) {
    model.userData.boundingSphere = bounds;
    model.userData.shapeEllipsoid = { center: [bounds[0], Math.max(2, bounds[1]), bounds[2]] };
  }
  return model;
}

/** The 24.02 ship preview's own 3D view. Its scene and effects are extracted from the installed client. */
export class ShipInfoScene {
  private readonly shipEmblems = new ShipEmblemLayer();
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(deg(0.8), 1, 1, SHIP_INFO_FAR_CLIP);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly ambient = new THREE.AmbientLight(0xffffff, 0);
  private readonly observer: ResizeObserver;
  private readonly ready: Promise<void>;
  private background: THREE.Object3D | null = null;
  private lightRig: THREE.Object3D | null = null;
  private reflection: THREE.WebGLRenderTarget | null = null;
  private turretReflection: THREE.WebGLRenderTarget | null = null;
  private turretBackdrop: THREE.CubeTexture | null = null;
  private turretCarrier: THREE.Object3D | null = null;
  private readonly turretMaterials: THREE.Material[] = [];
  private turretLighting: Promise<void> | null = null;
  private isTurret = false;
  private turretEntry = false;
  private model: THREE.Object3D | null = null;
  private variant = "";
  private serial = 0;
  private closed = false;
  private active = false;
  private expanded = true;
  private axes: [number, number, number] = [1, 1, 1];
  private yaw = 0;
  private pitch = Math.PI / 2;
  private zoom = 1;
  private near = 10;
  private far = 100;
  private radius = 1;
  private modelRadius = 0;
  private arrived = 0;
  private drag: { x: number; y: number } | null = null;

  constructor(private readonly host: HTMLElement) {
    useHullTextureRenderer(this.renderer);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.localClippingEnabled = true;
    this.renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none;transform:scaleX(-1)";
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x000000);
    this.scene.add(this.sun, this.ambient);
    this.ready = this.loadScene();
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", event => {
      if (!this.expanded || event.button !== 0) return;
      this.drag = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", event => {
      if (!this.drag) return;
      this.orbit((event.clientX - this.drag.x) * -0.016, (event.clientY - this.drag.y) * -0.008);
      this.drag = { x: event.clientX, y: event.clientY };
    });
    canvas.addEventListener("lostpointercapture", () => { this.drag = null; });
    canvas.addEventListener("wheel", event => {
      if (!this.expanded) return;
      event.preventDefault();
      this.moveZoom(Math.sign(event.deltaY) * 0.08);
    }, { passive: false });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  private async loadScene(): Promise<void> {
    const art = await getAssets();
    if (!art || this.closed) return;
    this.sun.color.fromArray(art.sunDiffuseColor);
    this.sun.position.fromArray(art.sunDirection).multiply(new THREE.Vector3(-1, -1, 1)).normalize();
    this.ambient.color.fromArray(art.ambientColor);
    this.ambient.intensity = 1;
    const [background, lightRig, reflection] = await Promise.all([
      effectObject(art.background.root, art.background.childEffects).catch(() => null),
      effectObject(art.lightRig.root, art.lightRig.childEffects).catch(() => null),
      art.reflections ? loadDds(art.reflections).catch(() => null) : null,
    ]);
    if (this.closed) return;
    this.background = background;
    this.lightRig = lightRig;
    if (background) this.scene.add(background);
    if (reflection) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      try {
        this.reflection = pmrem.fromCubemap(reflection as unknown as THREE.CubeTexture);
        this.scene.environment = this.reflection.texture;
        this.scene.environmentRotation.y = Math.PI;
      } finally { pmrem.dispose(); }
    }
  }

  private async loadTurretLighting(): Promise<void> {
    const art = await getTurretAssets();
    if (!art || this.closed) return;
    const [backdrop, reflection, carrier] = await Promise.all([
      art.nebula ? loadDds(art.nebula).catch(() => null) : null,
      art.reflection ? loadDds(art.reflection).catch(() => null) : null,
      art.carrier ? effectObject(art.carrier, {}).catch(() => null) : null,
    ]);
    if (this.closed) {
      backdrop?.dispose();
      reflection?.dispose();
      return;
    }
    this.turretBackdrop = backdrop as unknown as THREE.CubeTexture | null;
    this.turretCarrier = carrier;
    if (carrier) {
      carrier.name = "TurretFittingShip";
      carrier.visible = false;
      this.scene.add(carrier);
    }
    if (!reflection) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    try { this.turretReflection = pmrem.fromCubemap(reflection as unknown as THREE.CubeTexture); }
    finally { pmrem.dispose(); reflection.dispose(); }
  }

  private setLighting(turret: boolean, art: ShipInfoAssets | TurretPreviewAssets | null): void {
    if (!art) return;
    this.sun.color.setRGB(1, 1, 1);
    if ("sunDiffuseColor" in art) this.sun.color.fromArray(art.sunDiffuseColor);
    this.sun.position.fromArray(art.sunDirection).multiply(new THREE.Vector3(-1, -1, 1)).normalize();
    this.ambient.color.fromArray(art.ambientColor);
    this.scene.environment = (turret ? this.turretReflection : this.reflection)?.texture ?? null;
    this.scene.background = (turret && this.turretBackdrop) || new THREE.Color(0x000000);
    if (this.background) this.background.visible = !turret;
    if (this.turretCarrier) this.turretCarrier.visible = turret;
  }

  async show(typeID: number, factionID: number | null, coatings: readonly (string | null)[] = [],
    patterns: readonly ShipSkinrPatternPreview[] = [], blendMode: ShipSkinrBlendMode = 1,
    darkhullChannel?: number, clearedTechCoating = false, skinMaterialSetID: number | null = null, retainModelView = false,
    turret = false, modular?: ModularPreviewModel): Promise<boolean> {
    const request = ++this.serial;
    const variant = JSON.stringify([typeID, turret, modular?.dna, factionID, skinMaterialSetID, coatings, darkhullChannel, clearedTechCoating, patterns.map(({ layer, material }) =>
      [layer.texture, layer.projectionU, layer.projectionV, material])]);
    if (this.model && variant === this.variant) {
      if (patterns.length) updateSkinrProjection(this.model, patterns.map(({ layer }) => layer), blendMode);
      return true;
    }
    const custom = coatings.some(Boolean) || patterns.length > 0 || darkhullChannel !== undefined;
    const modelRead = turret ? turretPreviewModel(typeID)
      : custom ? shipSkinrPreviewModel(typeID, coatings, patterns, blendMode, darkhullChannel, clearedTechCoating)
      : skinMaterialSetID ? typeSkinModel(typeID, skinMaterialSetID, modular?.combination)
      : modular ? dnaModel(modular.dna) : typeModel(typeID);
    const lighting = turret ? this.turretLighting ??= this.loadTurretLighting() : this.ready;
    const [model, art] = await Promise.all([modelRead.catch(() => null), turret ? getTurretAssets() : getAssets(),
      lighting.catch(() => {}), this.ready.catch(() => {})]);
    if (this.closed || request !== this.serial) {
      if (model && custom) disposeShipSkinrMaterials(model);
      return false;
    }
    const keepView = retainModelView && this.model?.userData.typeID === typeID;
    this.removeModel();
    if (!model) return false;
    if (modular) model.userData.typeID = typeID;
    this.isTurret = turret;
    this.setLighting(turret, art);
    const data = model.userData as {
      boundingSphere?: number[]; shapeEllipsoid?: { center: number[]; radius: number[] };
      locatorSets?: Record<string, number[][]>;
    };
    setDirtLevel(model, -1.5);
    setThrust(model, 0.7);
    const box = new THREE.Box3().setFromObject(model);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const origin = data.locatorSets?.camera_look_at?.[0] ?? data.shapeEllipsoid?.center;
    model.position.sub(origin ? new THREE.Vector3(origin[0], origin[1], -origin[2]!) : sphere.center);
    if (turret) {
      if (this.turretCarrier) this.turretCarrier.position.copy(model.position);
      this.clipTurretMounts(model);
    }
    this.modelRadius = data.boundingSphere?.[3] || sphere.radius;
    const radius = this.radius = this.modelRadius + 1;
    const size = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const axes = data.shapeEllipsoid?.radius;
    this.axes = axes?.length === 3 && axes.every(x => x > 0) ? [axes[0]!, axes[1]!, axes[2]!] : [size.x, size.y, size.z];
    [this.near, this.far] = shipInfoZoomRange(radius, this.axes);
    if (turret) {
      const extent = this.modelRadius + (origin ? Math.hypot(...origin) : 0);
      this.near = extent + 1;
      this.far = Math.min(SHIP_INFO_FAR_CLIP - extent, Math.max(1, extent * 2 / Math.tan(0.5)));
    }
    this.camera.near = turret ? 1 : Math.max(1, radius * 0.01);
    this.turretEntry = turret && !keepView;
    this.model = model;
    this.variant = variant;
    this.scene.add(model);
    this.shipEmblems.setModel(model);
    if (this.lightRig && !turret) {
      model.add(this.lightRig);
      startEffect(this.lightRig);
    }
    if (this.background && !turret) {
      const key = factionID === null ? -1 : FACTIONS.indexOf(factionID);
      setControllerVariable(this.background, "Faction", key < 0 ? 99 : key);
      startEffect(this.background);
    }
    if (!keepView) {
      this.resetView();
      this.arrived = performance.now();
    }
    return true;
  }

  setExpanded(expanded: boolean): void {
    if (this.expanded === expanded) return;
    this.expanded = expanded;
    if (!this.isTurret) this.resetView();
  }

  modelDiameter(): number | null {
    return this.model ? this.modelRadius * 2 : null;
  }

  setEmblems(images: ShipEmblemImages): void {
    this.shipEmblems.setImages(images);
  }

  private resetView(): void {
    // Overview: DOWN_FRONT_LEFT, or TOP_DOWN_NOSE_UP_ALT with tall/wide substitutions below 640px.
    const [x, y, z] = this.axes;
    const tall = y > x && y > z;
    if (this.isTurret) {
      this.pitch = Math.PI / 2 - 0.1;
      this.yaw = 1.1 * Math.PI;
      this.zoom = 1;
      return;
    }
    this.pitch = rad(this.expanded ? 65 : tall ? 90 : 0.1);
    this.yaw = rad(this.expanded ? -225 : x >= z || tall ? 270 : 0);
    this.zoom = this.expanded ? 0.3 : 0.1;
  }

  orbit(yaw: number, pitch: number): void {
    this.turretEntry = false;
    this.yaw += yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, 0.05, this.isTurret ? Math.PI / 2 - 0.1 : Math.PI - 0.05);
  }

  moveZoom(amount: number): void {
    this.turretEntry = false;
    this.zoom = THREE.MathUtils.clamp(this.zoom + amount, 0, 1);
  }

  projectorView(): { yaw: number; fov: number } {
    return { yaw: this.yaw, fov: rad(this.camera.fov) };
  }

  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.renderer.setAnimationLoop(active && !this.closed ? time => this.frame(time) : null);
  }

  private resize(): void {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private frame(time: number): void {
    if (!this.model || this.closed) return;
    if (this.turretEntry) {
      // PreviewContainer.AnimEntry uses a two-second Hermite curve and linear zoom.
      const progress = THREE.MathUtils.smoothstep(time - this.arrived, 0, 2000);
      this.yaw = Math.PI * THREE.MathUtils.lerp(1.1, 1.25, progress);
      this.pitch = Math.PI / 2 - Math.max(0.1, 0.3 * progress);
      this.zoom = 1 - 0.5 * progress;
      this.turretEntry = progress < 1;
    }
    let distance = THREE.MathUtils.lerp(this.near, this.far, this.zoom);
    // In the stacked layout the 3D view occupies part of the short window. Keep the hull inside it.
    if (!this.isTurret && !this.expanded) {
      const halfAngle = Math.atan(Math.tan(0.4) * Math.min(1, this.camera.aspect));
      distance = Math.max(distance, this.radius / Math.sin(halfAngle * 0.9));
    }
    const fov = this.isTurret ? Math.min(1, 1.6 / this.camera.aspect)
      : 0.8 + 0.3 * Math.exp(-Math.max(0, time - this.arrived) / 330);
    this.camera.fov = deg(fov);
    this.camera.updateProjectionMatrix();
    this.camera.position.setFromSphericalCoords(distance, this.pitch, -this.yaw);
    this.camera.lookAt(0, 0, 0);
    this.shipEmblems.setTime(time / 1000);
    if (this.isTurret) for (const rig of this.model.userData.rigs as TurretRig[]) rig.update(null, time);
    this.renderer.render(this.scene, this.camera);
  }

  private clipTurretMounts(model: THREE.Object3D): void {
    const cutoff: number = model.userData.turretCutoff;
    model.updateMatrixWorld(true);
    // The native quad shader compares the animated vertex's height in the mount's frame.
    for (const rig of model.userData.rigs as TurretRig[]) {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -cutoff).applyMatrix4(rig.root.matrixWorld);
      const materials = new Map<THREE.Material, THREE.Material>();
      for (const mesh of rig.parts) {
        const original = mesh.material as THREE.Material;
        let material = materials.get(original);
        if (!material) {
          material = original.clone();
          material.onBeforeCompile = original.onBeforeCompile;
          material.customProgramCacheKey = original.customProgramCacheKey;
          material.onBeforeRender = original.onBeforeRender;
          material.userData = original.userData;
          material.clippingPlanes = [plane];
          materials.set(original, material);
          this.turretMaterials.push(material);
        }
        mesh.material = material;
      }
    }
  }

  private removeModel(): void {
    this.shipEmblems.setModel(null);
    this.lightRig?.removeFromParent();
    this.model?.removeFromParent();
    if (this.model) disposeShipSkinrMaterials(this.model);
    for (const material of this.turretMaterials) material.dispose();
    this.turretMaterials.length = 0;
    this.model = null;
  }

  close(): void {
    this.closed = true;
    this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    this.removeModel();
    this.scene.clear();
    this.reflection?.dispose();
    this.turretReflection?.dispose();
    this.turretBackdrop?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
