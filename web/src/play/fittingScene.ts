// The fitting window's ship (eve/client/script/ui/shared/fittingScreen/fittingCenter.py ShipSceneParent,
// shared/fitting/shipSceneContainer.py, control/scenecontainer.py SceneContainer, camera/baseCamera.py):
//
//   the scene      res:/dx9/scene/fitting/fitting.red (extract.mjs --fitting-scene): its background cube
//                  (background.fx's NebulaMap) behind, its reflection cube (envMapResPath) reflected, its sun
//                  (sunDiffuseColor 2 along sunDirection) and ambient light
//   the place      550 x GetScaleFactor in the middle of the 640 ring, masked to a circle (circleStencil.dds)
//   the model      CreateActiveShipModel: moved by minus its bounding sphere's centre
//   the camera     fov 1.0, near 1, far 400000 (PrepareSpaceScene); ModifyCameraToFitShip: rad = the bounding
//                  sphere's radius + |centre|, the nearest rad + near, the farthest min(far - rad, rad / tan(fov / 2) x
//                  2), the zoom proportion nearest / (farthest - nearest) - the distance nearest + zoom x (farthest -
//                  nearest) (SetZoomLinear with SetMinMaxZoom's swapped ends), so twice the nearest
//   the entry      AnimEntry(yaw1 = 1.2 pi, pitch0 = 0.3, pitch1 = 0.5): over 2 s yaw 1.1 pi -> 1.2 pi, pitch (the
//                  eye from straight above, pi/2 - p) 1.27 -> 1.07, the zoom from 1 (the farthest) to its own
//   the mouse      SceneContainerBaseNavigation: a drag orbits (Orbit: 0.02 x fov a pixel, pitch half), the wheel zooms
//   the backdrop   background.fx (REGULAR, its .sm_depth disassembled): NebulaMap at the view direction plus
//                  StarParameters.w x the star layers (nought here: the scene's StarParameters are 0), x Tint x
//                  NebulaIntensity (EveSpaceScene's 1, the scene sets none), the per-frame gamma 1, written sRGB-encoded;
//                  the cube is BC6H, read as it is - three's background with intensity 1 is that
//   the turrets    UpdateHardpoints (not simulated): TurretSet.FitTurrets on the model; PlayDeploymentAnimation - an
//                  online module's set idle, an offline one's deactivated
//
import * as THREE from "three";
import { dnaModel, typeModel, setThrust } from "../three/hullModel.ts";
import { useHullTextureRenderer } from "../three/hullAlbedo";
import { buildTurrets, type HullTurretData, type TurretFit, type TurretSetState } from "../three/turretModel.ts";
import { loadDds } from "../three/ddsTexture.ts";
import { applyFittingHologram, type FittingHologram } from "./fittingHologram.ts";
import { createFittingGrid, fittingGridRadius, type FittingGridArt } from "./fittingGrid.ts";

interface FittingSceneInfo {
  nebula: string | null; reflection: string | null;
  sunDiffuseColor: number[] | null; sunDirection: number[] | null; ambientColor: number[] | null;
  simulationHologram?: FittingHologram | null;
  simulationGrid?: FittingGridArt | null;
}
let sceneInfo: Promise<FittingSceneInfo | null> | null = null;

const FOV = 1.0, NEAR = 1, FAR = 400000;
const ENTRY_SECONDS = 2;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** One fitting window's ship view: mounted on an element, shown a hull type, closed with the window. */
export class FittingShipScene {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera((FOV * 180) / Math.PI, 1, NEAR, FAR);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 0);
  private readonly ambient = new THREE.AmbientLight(0xffffff, 0);
  private readonly holder = new THREE.Group();
  private readonly resize: ResizeObserver;
  private shown: number | null = null;
  private shownDna: string | undefined;
  private shownSkin: number | null = null;
  private simulated = false;
  private modelRequest = 0;
  private releaseHologram: (() => void) | null = null;
  private releaseGrid: (() => void) | null = null;
  private closed = false;
  /** The camera: yaw, pitch (from above), distance; the nearest and farthest; the entry's start. */
  private yaw = 1.2 * Math.PI;
  private pitch = Math.PI / 2 - 0.5;
  private distance = 1000;
  private nearest = 10;
  private farthest = 3000;
  private entry: { at: number; distance: number } | null = null;
  private drag: { x: number; y: number } | null = null;
  private model: THREE.Object3D | null = null;
  private fits: (TurretFit & { online: boolean })[] = [];
  private fitKey = "";
  private turretSets: { state: TurretSetState; online: boolean }[] = [];

  constructor(private readonly host: HTMLElement) {
    useHullTextureRenderer(this.renderer);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.style.cssText = "display:block;width:100%;height:100%;transform:scaleX(-1)";
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x000000);
    this.scene.add(this.sun, this.ambient, this.holder);
    void this.loadScene();
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", (e) => { this.drag = { x: e.clientX, y: e.clientY }; this.entry = null; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      // Orbit: dx, dy times fov x 0.02 (as radians), yaw less dx, pitch less dy / 2, clamped (kMinPitch 0.05)
      const dx = (e.clientX - this.drag.x) * FOV * 0.02, dy = (e.clientY - this.drag.y) * FOV * 0.02;
      this.drag = { x: e.clientX, y: e.clientY };
      this.yaw -= dx;
      this.pitch = Math.max(0.05, Math.min(Math.PI - 0.05, this.pitch - dy / 2));
    });
    canvas.addEventListener("pointerup", () => { this.drag = null; });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.entry = null;
      this.distance = Math.max(this.nearest, Math.min(this.farthest, this.distance * Math.pow(1.001, e.deltaY)));
    }, { passive: false });
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.fit();
  }

  private async loadScene(): Promise<void> {
    sceneInfo ??= fetch("/client-assets/fittingScene.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const info = await sceneInfo;
    if (!info || this.closed) return;
    const halfTurn = new THREE.Euler(0, Math.PI, 0);
    const c = info.sunDiffuseColor ?? [1, 1, 1, 1];
    const d = info.sunDirection ?? [0, -1, 0];
    // as the hangar's sun (hangarView setScene): the colour along sunDirection, the light against it, EVE z mirrored
    this.sun.color.setRGB(c[0] ?? 1, c[1] ?? 1, c[2] ?? 1);
    this.sun.intensity = 3;
    this.sun.position.set(-(d[0] ?? 0), -(d[1] ?? -1), d[2] ?? 0).normalize();
    const a = info.ambientColor ?? [0, 0, 0, 1];
    this.ambient.color.setRGB(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);
    this.ambient.intensity = 1;
    try {
      if (info.nebula) {
        const nebula = await loadDds(info.nebula);
        if (this.closed) return;
        this.scene.background = nebula;
        this.scene.backgroundRotation.copy(halfTurn);
        this.scene.backgroundIntensity = 1;
      }
      if (info.reflection) {
        const refl = await loadDds(info.reflection);
        if (this.closed) return;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromCubemap(refl as unknown as THREE.CubeTexture).texture;
        pmrem.dispose();
        this.scene.environmentRotation.copy(halfTurn);
      }
    } catch { /* a cube this GPU cannot take: the plain black stays */ }
  }

  /** A new hull plays the entry. A subsystem change on the same hull keeps the camera orientation. */
  async show(typeID: number | null, dna?: string, simulated = false, showGrid = false, skinMaterialSetID: number | null = null): Promise<void> {
    const changedType = typeID !== this.shown;
    if (!changedType && dna === this.shownDna && skinMaterialSetID === this.shownSkin && simulated === this.simulated) return;
    const request = ++this.modelRequest;
    this.shown = typeID;
    this.shownDna = dna;
    this.shownSkin = skinMaterialSetID;
    this.simulated = simulated;
    const clear = (): void => {
      this.holder.clear();
      this.releaseHologram?.();
      this.releaseHologram = null;
      this.releaseGrid?.();
      this.releaseGrid = null;
      this.model = null;
      this.turretSets = [];
    };
    // (a new SKIN or subsystem on the same hull: the old ship stays until the new one is there)
    if (changedType) clear();
    if (typeID === null) return;
    const combined = dna ? await dnaModel(dna).catch(() => null) : null;
    if (this.closed || this.modelRequest !== request) return;
    const model = combined ?? await typeModel(typeID, skinMaterialSetID).catch(() => null);
    const art = simulated ? await sceneInfo : null;
    if (!model || this.closed || this.modelRequest !== request) return;
    clear();
    setThrust(model, 0);
    // _SetModelOffsetWhenReady: the hull moved by minus its shape ellipsoid's centre (EVE z mirrored); GetBoundingSphere:
    // its SOF hull's own sphere. Where the assets lack them, the sphere round its box.
    const box = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    const art3d = model.userData as { shapeEllipsoid?: { center?: number[] } | null; boundingSphere?: number[] | null };
    const shape = art3d.shapeEllipsoid?.center;
    if (shape) model.position.sub(new THREE.Vector3(shape[0], shape[1], -(shape[2] ?? 0)));
    else model.position.sub(box.center);
    const authored = art3d.boundingSphere;
    const radius = fittingGridRadius(model, box.radius);
    const offCentre = authored ? Math.hypot(authored[0] ?? 0, authored[1] ?? 0, authored[2] ?? 0) : box.center.length();
    if (art?.simulationHologram) this.releaseHologram = applyFittingHologram(model, art.simulationHologram);
    this.holder.add(model);
    this.model = model;
    void this.applyFit();
    const rad = radius + offCentre;
    this.nearest = rad + NEAR;
    this.farthest = Math.min(FAR - rad, (rad / Math.tan(FOV / 2)) * 2);
    if (changedType || this.distance < this.nearest || this.distance > this.farthest) {
      this.distance = 2 * this.nearest;
    }
    this.camera.near = Math.max(NEAR, rad * 0.01);
    this.camera.updateProjectionMatrix();
    this.entry = changedType ? { at: performance.now(), distance: this.distance } : null;
    if (showGrid && art?.simulationGrid) {
      const grid = await createFittingGrid(art.simulationGrid, radius).catch(() => null);
      if (!grid) return;
      if (this.closed || this.modelRequest !== request) {
        grid.dispose();
        return;
      }
      this.holder.add(grid.object);
      this.releaseGrid = grid.dispose;
    }
  }

  /** The fitted turrets (high and medium slots, slot = the place in the rack + 1), again only when they change. */
  setFit(fits: readonly (TurretFit & { online: boolean })[]): void {
    const key = fits.map((f) => `${f.typeID}:${f.slot}:${f.online ? 1 : 0}`).join(",");
    if (key === this.fitKey) return;
    this.fitKey = key;
    this.fits = [...fits];
    void this.applyFit();
  }
  private async applyFit(): Promise<void> {
    const model = this.model;
    if (!model) return;
    const key = this.fitKey;
    const data = model.userData as { turretLocators?: HullTurretData["turretLocators"]; turretPrimary?: HullTurretData["primary"]; faction?: string | null };
    const group = await buildTurrets({ turretLocators: data.turretLocators ?? [], primary: data.turretPrimary ?? null }, this.fits, data.faction ?? null).catch(() => null);
    if (key !== this.fitKey || model !== this.model || this.closed) return;
    const old = model.getObjectByName("turrets");
    if (old) model.remove(old);
    this.turretSets = [];
    if (!group) return;
    model.add(group);
    const sets = (group.userData.sets ?? []) as { state: TurretSetState; moduleID: number | null }[];
    this.turretSets = sets.map((x) => ({ state: x.state, online: this.fits.find((f) => f.moduleID === x.moduleID)?.online ?? true }));
    for (const s of this.turretSets) { if (s.online) s.state.enterIdle(); else s.state.enterDeactive(); }
  }

  private fit(): void {
    if (this.closed) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (w === 0 || h === 0) {
      this.drag = null;
      this.renderer.setAnimationLoop(null);
      return;
    }
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private frame(): void {
    if (this.closed) return;
    let yaw = this.yaw, pitch = this.pitch, distance = this.distance;
    if (this.entry) {
      const t = Math.min(1, (performance.now() - this.entry.at) / 1000 / ENTRY_SECONDS);
      const s = smooth(t);
      yaw = this.yaw = 1.1 * Math.PI + (1.2 * Math.PI - 1.1 * Math.PI) * s;
      pitch = this.pitch = Math.PI / 2 - (0.3 + (0.5 - 0.3) * s);
      distance = this.distance = this.farthest + (this.entry.distance - this.farthest) * s;
      if (t >= 1) this.entry = null;
    }
    // SetYaw / SetPitch: the eye at pitch from straight above, turned by yaw (OrbitControls' azimuth = -yaw, z mirrored)
    this.camera.position.setFromSpherical(new THREE.Spherical(distance, pitch, -yaw));
    this.camera.lookAt(0, 0, 0);
    for (const s of this.turretSets) for (const r of s.state.rigs) r.update(null);
    this.renderer.render(this.scene, this.camera);
  }

  close(): void {
    this.closed = true;
    this.renderer.setAnimationLoop(null);
    this.resize.disconnect();
    this.holder.clear();
    this.releaseHologram?.();
    this.releaseGrid?.();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
