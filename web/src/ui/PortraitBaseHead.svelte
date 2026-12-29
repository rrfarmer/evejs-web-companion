<script lang="ts">
  import { onMount, untrack } from "svelte";
  import * as THREE from "three";
  import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
  import type { PortraitFraming } from "../app/flow.ts";
  import type { PortraitApparel, PortraitComplexion, PortraitFrame, PortraitHairTints, PortraitMakeup, PortraitMorph, PortraitSkinTone } from "../app/api.ts";
  import { bindPortraitComplexion, updateComplexionColors, type PortraitComplexionAsset,
    type PortraitComplexionTextures } from "../three/portraitComplexion.ts";
  import { compositePortraitColorLayer, type PortraitColorLayer } from "../three/portraitMakeup.ts";
  import { packPortraitMaps } from "../three/portraitMapArray.ts";
  import { augmentationFinishKey, bindPortraitAugmentationFinish, portraitAugmentationName,
    type PortraitAugmentationFinish } from "../three/portraitAugmentation.ts";
  import { bindPortraitSkinFinish, bindPortraitTwist, type PortraitSkinFinish, type PortraitTwist } from "../three/portraitSkinFinish.ts";
  import { bindPortraitBodyPlugFinish, bindPortraitDrSkullFinish, compositePortraitImplant, compositePortraitScalpFinish,
    type PortraitBodyPlugFinish, type PortraitCroppedTexture, type PortraitDrSkullFinish, type PortraitImplantMaps,
    type PortraitSurfaceFinish } from "../three/portraitImplant.ts";
  import { applyPortraitHairFinish } from "../three/portraitHairFinish.ts";
  import { applyPortraitMorphs, loadOutfitMorphNames } from "../three/portraitMorphs.ts";
  import { compressedSupport, loadDds } from "../three/ddsTexture.ts";
  import { bindPortraitHeadTattoo, loadPortraitHeadTattoo } from "../three/portraitHeadTattoo.ts";
  import { applyPortraitArmTattooPose, bindPortraitArmTattoos, loadPortraitArmTattoos, portraitArmTattooPath,
    type PortraitArmTattoos } from "../three/portraitArmTattoo.ts";
  import { loadPortraitBackdrop } from "../three/portraitBackdrop.ts";
  import { bindPortraitIdle, type PortraitAdditiveLayer, type PortraitIdle } from "../three/portraitIdle.ts";
  import { capturePointer } from "./pointerCapture.ts";
  import type { PortraitLight } from "../app/creationPortrait.ts";

  let { model, backdropUrl, backdropIsDds = false, bloodlineID, framing, fieldOfView, characterPreview = false, suspended = false, apparelFocus, apparelPreviewTypeID,
    hasSkinTones = false, skinColors, complexion, hairstyle, hairTints, outfit, robeHood = 0, waistTuck = 0, bootTuck = 0,
    apparel, morphs, piercings, iris, makeup, facialHairScale, previewHair, onOutfitMorphs, studioLights, orbit }: {
    studioLights?: readonly PortraitLight[];
    orbit?: { yaw: number; pitch: number; offset: number };
    model: "female" | "male";
    backdropUrl?: string;
    backdropIsDds?: boolean;
    bloodlineID?: number | null;
    framing?: PortraitFraming | null;
    fieldOfView?: number;
    characterPreview?: boolean;
    suspended?: boolean;
    apparelFocus?: string;
    apparelPreviewTypeID?: number;
    hasSkinTones?: boolean;
    skinColors?: PortraitSkinTone["colors"];
    complexion?: PortraitComplexion;
    hairstyle?: string;
    hairTints?: PortraitHairTints;
    outfit?: string;
    robeHood?: number;
    waistTuck?: number;
    bootTuck?: number;
    apparel?: PortraitApparel;
    morphs?: readonly PortraitMorph[];
    piercings?: readonly string[];
    iris?: string;
    makeup?: readonly PortraitMakeup[];
    facialHairScale?: number;
    previewHair?: string;
    onOutfitMorphs?: (names: ReadonlySet<string>) => void;
  } = $props();
  const complexionAsset = $derived(complexion?.asset);
  const complexionColors = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  const baseBodyColors = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  $effect(() => {
    if (skinColors) updateComplexionColors(baseBodyColors, skinColors);
  });
  async function loadComplexion(asset: string, part: "head" | "body",
    texture: (url: string, color: boolean) => Promise<THREE.Texture | null>): Promise<PortraitComplexionTextures | null> {
    const response = await fetch(asset);
    if (!response.ok) return null;
    const data = (await response.json() as PortraitComplexionAsset)[part];
    const [detail, zones, specular] = await Promise.all([
      texture(data.detail, true), texture(data.zones, false), data.specular ? texture(data.specular, false) : null,
    ]);
    return detail && zones ? { detail, zones, specular } : null;
  }
  const hasEyewearHairFit = $derived(/\/(?:glasses_(?:pilot|slick)_01|goggles_01)\//.test(apparel?.["accessories/glasses"] ?? ""));
  let outfitHairFit = $state.raw<{
    source: string; weight: number; occluded: boolean; hideHead: boolean; hideBeard: boolean; attachedMask?: string;
  } | null>(null);
  const currentHairFit = $derived(outfitHairFit?.source === outfit ? outfitHairFit : null);
  const outfitHeadHidden = $derived(currentHairFit?.hideHead ?? false);
  const outfitBeardHidden = $derived(currentHairFit?.hideBeard ?? false);
  const outfitMask = $derived(currentHairFit?.attachedMask);
  let portraitHeadGroup = $state.raw<THREE.Group | null>(null);
  const visibleHairstyle = $derived(outfit && (robeHood > 0 || currentHairFit?.occluded) ? undefined : hairstyle);
  const hairLift = $derived(currentHairFit?.weight ?? 0);
  let canvas: HTMLCanvasElement;
  let renderer = $state.raw<THREE.WebGLRenderer | null>(null);
  let display = $state<"loading" | "ready" | "unavailable">("loading");
  let backdropDisplay = $state<"loading" | "ready" | "unavailable">("loading");
  type LoadState = "loading" | "ready" | "unavailable";
  type ColorLayerAsset = {
    diffuse: string;
    zones?: string;
    colors: [number, number, number][];
    diffuseRect: number[];
    zonesRect?: number[];
    body?: CroppedMapAsset;
  };
  type CroppedMapAsset = { url: string; rect: number[] };
  type FinishAsset = { normal?: CroppedMapAsset; specular?: CroppedMapAsset };
  type SkinFinishAsset = { twist: CroppedMapAsset; specular: CroppedMapAsset; bodyTwist?: CroppedMapAsset };
  type BodyPlugAsset = ColorLayerAsset & SkinFinishAsset & { specularColor: number[] };
  type DrSkullAsset = ColorLayerAsset & { normal: CroppedMapAsset; specular: CroppedMapAsset; specularColor: number[] };
  type PortraitTextureResource = { texture: THREE.Texture; bitmap?: ImageBitmap };
  type AugmentationPartAsset = { diffuse: CroppedMapAsset; normal?: CroppedMapAsset; maskedNormal?: CroppedMapAsset; twist?: CroppedMapAsset; specular?: CroppedMapAsset;
    zones?: CroppedMapAsset };
  type LoadedAugmentation = { name: string; color: PortraitColorLayer; finish: PortraitAugmentationFinish;
    modifier?: string; occludesModifiers: readonly string[] };
  type ColorizedScalpAsset = ColorLayerAsset & { finish?: FinishAsset };
  type ImplantAsset = { implant: true; diffuse: CroppedMapAsset; normal: CroppedMapAsset; specular: CroppedMapAsset };
  let meshHairDisplay = $state<LoadState>("loading");
  let scalpDisplay = $state<LoadState>("ready");
  let scalpAsset = $state.raw<ColorizedScalpAsset | ImplantAsset | null>(null);
  const hairDisplay = $derived(meshHairDisplay === "unavailable" || scalpDisplay === "unavailable" ? "unavailable"
    : meshHairDisplay === "loading" || scalpDisplay === "loading" ? "loading" : "ready");
  let outfitDisplay = $state<"loading" | "ready" | "unavailable">("loading");
  let headBounds = $state.raw<THREE.Box3 | null>(null);
  let accessoryBounds = $state.raw<THREE.Box3 | null>(null);
  let outfitBounds = $state.raw<THREE.Box3 | null>(null);
  let apparelBounds = $state.raw<THREE.Box3 | null>(null);
  let hairBounds = $state.raw<THREE.Box3 | null>(null);
  let previewIdle = $state.raw<PortraitIdle | null>(null);
  let previewIdleLoading = $state(false);
  const mannequin = $derived(Boolean(apparelFocus));
  let viewportAspect = $state(1);
  let yaw = $state(0), pitch = $state(0), zoom = $state(1), pan = $state(0);
  // CharacterSceneContext / SetupInteriourCamera uses a 0.6 linear zoom with the scene camera's 1:2 eye direction.
  const previewFov = 0.3;
  const previewElevation = Math.atan(0.5);
  const previewZoomPower = 9;
  const previewFrontClip = 0.1;
  let previewZoom = $state(0.6 ** (1 / previewZoomPower));
  let previewPanEye = $state.raw<THREE.Vector3 | null>(null);
  let apparelEntryFrame = 0;
  let enteredApparelTypeID: number | undefined;
  const fullBodyBounds = $derived.by(() => {
    if (!headBounds || !outfitBounds) return null;
    if (apparelFocus && !apparelFocus.includes("/makeup/bodyaugmentations/")) {
      if (previewHair) return headBounds;
      if (apparelFocus.includes("/accessories/")) return accessoryBounds ?? headBounds;
      return /\/(?:tattoo\/head|makeup\/augmentations)\//.test(apparelFocus)
        ? headBounds : apparelBounds ?? outfitBounds;
    }
    const bounds = headBounds.clone().union(outfitBounds);
    if (hairBounds) bounds.union(hairBounds);
    return bounds;
  });
  let drag: { id: number; x: number; y: number; pan: boolean } | null = null;
  let previewVerticalPanCursor = $state(false);
  type SkinUniforms = {
    portraitSkinDetail: { value: THREE.Texture };
    portraitSkinZone: { value: THREE.Texture };
    portraitSkinColors: { value: THREE.Color[] };
    portraitSkinStrength: { value: number };
  };
  let skinUniforms = $state.raw<SkinUniforms | null>(null);
  const freckles = $derived(makeup?.find(layer => layer.asset.includes("/makeup/freckles/")));
  const aging = $derived(makeup?.find(layer => layer.asset.includes("/makeup/aging/")));
  const bodyPlugs = $derived(makeup?.find(layer => layer.asset.includes("/makeup/implants/plugs_")));
  let facialHairTints = $state.raw<{ color: THREE.Color; baseline: THREE.Color }[]>([]);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 30);
  const cameraTarget = new THREE.Vector3();
  let apparelShadowLight: THREE.SpotLight | undefined;
  let syncPreviewAnimation: (() => void) | undefined;
  let wasSuspended = false;
  function drawPortrait(active: THREE.WebGLRenderer | null): void {
    if (!untrack(() => suspended)) active?.render(scene, camera);
  }
  function updateApparelShadow(model?: THREE.Object3D): void {
    if (!apparelShadowLight) return;
    model?.traverse(node => {
      if (node instanceof THREE.Mesh) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        node.castShadow = materials.some(material => !material.transparent);
      }
    });
    apparelShadowLight.shadow.needsUpdate = true;
  }
  $effect(() => {
    const paused = suspended;
    untrack(() => {
      syncPreviewAnimation?.();
      if (wasSuspended && !paused) drawPortrait(renderer);
      wasSuspended = paused;
    });
  });
  const key = new THREE.DirectionalLight(0xffede3, 2.2);
  key.position.set(-2, 2, -3);
  const fill = new THREE.DirectionalLight(0xd6ecff, 1);
  fill.position.set(2, 0.6, -2);
  const portraitLights = [key, fill, new THREE.HemisphereLight(0xe2eefa, 0x544447, 1.1)];
  scene.add(...portraitLights);
  function setLamp(lamp: THREE.SpotLight, spec: PortraitLight): void {
    lamp.name = spec.name;
    lamp.position.set(spec.position[0], spec.position[1], -spec.position[2]);
    lamp.target.position.copy(lamp.position)
      .add(new THREE.Vector3(spec.direction[0], spec.direction[1], -spec.direction[2]));
    lamp.color.setRGB(...spec.color);
    // Convert the local rig to Three's distance attenuation and exposure.
    lamp.intensity = 6;
    lamp.distance = spec.radius;
    lamp.angle = THREE.MathUtils.degToRad(spec.outer);
    lamp.penumbra = THREE.MathUtils.clamp(1 - spec.inner / spec.outer, 0, 1);
  }
  $effect(() => {
    const active = renderer, settings = studioLights;
    if (!active || !settings?.length || mannequin) return;
    const lamps = settings.map(spec => {
      const lamp = new THREE.SpotLight();
      setLamp(lamp, spec);
      return lamp;
    });
    scene.remove(...portraitLights);
    for (const lamp of lamps) scene.add(lamp, lamp.target);
    drawPortrait(active);
    return () => {
      for (const lamp of lamps) { scene.remove(lamp, lamp.target); lamp.dispose(); }
      scene.add(...portraitLights);
    };
  });
  const loader = new GLTFLoader();

  export function readPortraitFrame(): PortraitFrame | null {
    if (display !== "ready" || backdropDisplay !== "ready" || (visibleHairstyle && hairDisplay !== "ready") ||
        (outfit && outfitDisplay !== "ready")) return null;
    const native = ({ x, y, z }: THREE.Vector3): PortraitFrame["position"] => [x, y, -z];
    return { position: native(camera.position), target: native(cameraTarget) };
  }

  export function capturePortrait(): string {
    const active = renderer;
    if (!active || !readPortraitFrame()) throw new Error("Wait for the portrait preview to finish loading.");
    const jpegPrefix = "data:image/jpeg;base64,";
    // portraitMaker writes a 512px square snapshot. The live preview uses a smaller drawing buffer.
    const previousSize = active.getSize(new THREE.Vector2());
    active.setSize(512, 512, false);
    try {
      drawPortrait(active);
      for (const quality of [0.9, 0.75, 0.6]) {
        const image = canvas.toDataURL("image/jpeg", quality);
        if (image.startsWith(jpegPrefix) && image.length <= 60_000 + jpegPrefix.length) return image.slice(jpegPrefix.length);
      }
      throw new Error("The portrait could not be encoded as a JPEG.");
    } finally {
      active.setSize(previousSize.x, previousSize.y, false);
      drawPortrait(active);
    }
  }

  function applySurface(object: THREE.Object3D, surface: THREE.Material, transparent: ReadonlySet<string>,
    eyelashMeshes: ReadonlySet<string>, eyelashes: THREE.Material | null, skin: THREE.Material): void {
    const materials = new Set<THREE.Material>();
    object.traverse(node => {
      if (node instanceof THREE.Mesh) {
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          materials.add(material);
        }
        const overlay = eyelashMeshes.has(node.name) ? eyelashes : null;
        node.material = overlay ?? (node.name === "meshShape" ? skin : surface);
        node.visible = overlay !== null || !transparent.has(node.name);
      }
    });
    for (const material of materials) material.dispose();
  }

  function applyOutfitPalette(material: THREE.MeshStandardMaterial, zones: THREE.Texture, colors: THREE.Color[]): void {
    material.onBeforeCompile = shader => {
      shader.uniforms.outfitZones = { value: zones };
      shader.uniforms.outfitColors = { value: colors };
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
        #include <map_pars_fragment>
        uniform sampler2D outfitZones;
        uniform vec3 outfitColors[3];
      `).replace("#include <map_fragment>", `
        #include <map_fragment>
        vec3 zones = texture2D(outfitZones, vMapUv).rgb;
        float coverage = dot(zones, vec3(1.0));
        vec3 tint = zones.r * outfitColors[0] + zones.g * outfitColors[1] + zones.b * outfitColors[2];
        diffuseColor.rgb *= mix(vec3(1.0), tint / max(coverage, 0.001), clamp(coverage, 0.0, 1.0));
      `);
    };
    material.customProgramCacheKey = () => "portrait-outfit-palette";
  }

  function release(object: THREE.Object3D): void {
    const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Skeleton>();
    object.traverse(node => {
      if (node instanceof THREE.Mesh) {
        resources.add(node.geometry);
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) resources.add(material);
      }
      if (node instanceof THREE.SkinnedMesh) resources.add(node.skeleton);
    });
    for (const resource of resources) resource.dispose();
  }

  async function loadMap(path: string, color: boolean): Promise<{ bitmap: ImageBitmap; texture: THREE.Texture }> {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob(), {
      premultiplyAlpha: "none", colorSpaceConversion: "none",
    });
    const texture = new THREE.Texture(bitmap);
    // Granny's UVs address the top row at v=0. The native atlas transform
    // places this same local head map in the upper-right region of the atlas.
    texture.flipY = false;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;
    return { bitmap, texture };
  }

  async function loadCroppedTexture(asset: CroppedMapAsset, maps: PortraitTextureResource[],
    retired: () => boolean, color = false): Promise<PortraitCroppedTexture> {
    if (retired()) throw new Error("Portrait load retired");
    const map = await loadMap(asset.url, color);
    if (retired()) {
      map.texture.dispose();
      map.bitmap.close();
      throw new Error("Portrait load retired");
    }
    maps.push(map);
    return { texture: map.texture, rect: new THREE.Vector4().fromArray(asset.rect) };
  }

  async function loadPortraitColorLayer(layer: ColorLayerAsset, maps: PortraitTextureResource[], retired: () => boolean,
    weight: number, gloss: number | null, primaryScale = 1): Promise<PortraitColorLayer> {
    const detail = await loadCroppedTexture({ url: layer.diffuse, rect: layer.diffuseRect }, maps, retired, true);
    const zones = layer.zones && layer.zonesRect
      ? await loadCroppedTexture({ url: layer.zones, rect: layer.zonesRect }, maps, retired) : null;
    return { diffuse: detail.texture, zones,
      colors: layer.colors.map(([r, g, b], index) => {
        const scale = index === 0 ? primaryScale : 1;
        return new THREE.Color().setRGB(r * scale, g * scale, b * scale, THREE.SRGBColorSpace);
      }),
      diffuseRect: detail.rect, weight, gloss };
  }

  async function readSurfaceLayer(selection: PortraitMakeup | undefined, part: "head" | "body",
    maps: PortraitTextureResource[], retired: () => boolean, layerName?: string): Promise<LoadedAugmentation | null> {
    if (!selection || retired()) return null;
    const name = layerName ?? portraitAugmentationName(selection.asset);
    if (!name) return null;
    try {
      const response = await fetch(selection.asset);
      if (!response.ok) return null;
      const manifest: Partial<Record<"head" | "body", AugmentationPartAsset>> & {
        modifier?: string; occludesModifiers?: string[]; colors?: [number, number, number][];
      } = await response.json();
      const asset = manifest[part];
      if (!asset || retired()) return null;
      const load = (file: CroppedMapAsset | undefined) => file
        ? loadCroppedTexture(file, maps, retired).catch(() => null) : null;
      const [detail, normal, twist, specular, zones] = await Promise.all([
        loadCroppedTexture(asset.diffuse, maps, retired, true), load(asset.maskedNormal ?? asset.normal),
        load(asset.twist), load(asset.specular), load(asset.zones),
      ]);
      if (retired()) return null;
      const weight = selection.weight;
      return {
        name, modifier: manifest.modifier,
        color: { diffuse: detail.texture, diffuseRect: detail.rect, zones: manifest.colors?.length === 3 ? zones : null,
          colors: manifest.colors?.map(rgb => new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace)) ?? [], weight, gloss: null },
        finish: { normal, maskedNormal: Boolean(normal && asset.maskedNormal), twist, specular, weight },
        occludesModifiers: manifest.occludesModifiers ?? [],
      };
    } catch {
      return null;
    }
  }

  async function loadFinish(assets: FinishAsset | undefined, maps: Awaited<ReturnType<typeof loadMap>>[],
    retired: () => boolean): Promise<PortraitSurfaceFinish> {
    const finish: PortraitSurfaceFinish = {};
    for (const [role, asset] of [["Normal", assets?.normal], ["Specular", assets?.specular]] as const) {
      const map = asset && await loadCroppedTexture(asset, maps, retired).catch(() => null);
      if (map) finish[role] = map;
    }
    return finish;
  }

  onMount(() => {
    let viewport: ResizeObserver | undefined;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setSize(384, 384, false);
      renderer.setClearColor(0x171e1e);
      if (outfit) {
        canvas.addEventListener("wheel", wheel, { passive: false });
        viewport = new ResizeObserver(([entry]) => {
          if (!entry || !renderer) return;
          const { width, height } = entry.contentRect;
          if (width < 1 || height < 1) return;
          const scale = Math.min(1, 768 / Math.max(width, height));
          renderer.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), false);
          viewportAspect = width / height;
          if (outfitDisplay === "ready" && display === "ready") drawPortrait(renderer);
        });
        viewport.observe(canvas);
      }
    } catch {
      display = "unavailable";
    }
    return () => {
      viewport?.disconnect();
      canvas.removeEventListener("wheel", wheel);
      renderer?.dispose();
      renderer?.forceContextLoss();
    };
  });

  $effect(() => {
    const active = renderer;
    if (!active || !mannequin) return;
    // Floor.red places a 40 m square under the mannequin. Its PortraitDropshadow effect draws the shadow only.
    const geometry = new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2);
    const material = new THREE.ShadowMaterial({ opacity: 0.5 });
    const floor = new THREE.Mesh(geometry, material);
    floor.position.set(0, 0.00722, -10.13552);
    floor.receiveShadow = true;
    // Preview.red's FrontMain cone, mirrored in Z. Use it for the shadow without changing portrait lighting.
    const light = new THREE.SpotLight(0xffffff, 0, 3, Math.PI / 6);
    light.position.set(-0.533834, 2.253436, -0.895297);
    light.target.position.copy(light.position).add(new THREE.Vector3(0.400109, -0.682062, 0.612131));
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.near = 0.1;
    light.shadow.autoUpdate = false;
    active.shadowMap.enabled = true;
    active.shadowMap.type = THREE.PCFShadowMap;
    apparelShadowLight = light;
    scene.add(floor, light, light.target);
    updateApparelShadow();
    drawPortrait(active);
    const request = new AbortController();
    const supplementalLights: THREE.SpotLight[] = [];
    type PreviewLight = {
      name: string; position: [number, number, number]; direction: [number, number, number];
      color: [number, number, number]; radius: number; inner: number; outer: number;
    };
    void fetch("/client-assets/portraitPreviewLights.json", { signal: request.signal }).then(async response => {
      if (!response.ok) return;
      const { lights } = await response.json() as { lights: PreviewLight[] };
      if (request.signal.aborted) return;
      for (const spec of lights) {
        const lamp = spec.name === "FrontMain" ? light : new THREE.SpotLight();
        setLamp(lamp, spec);
        if (lamp !== light) supplementalLights.push(lamp);
      }
      scene.remove(...portraitLights);
      for (const lamp of supplementalLights) scene.add(lamp, lamp.target);
      updateApparelShadow();
      drawPortrait(active);
    }).catch(() => {});
    return () => {
      request.abort();
      scene.remove(floor, light, light.target, ...supplementalLights.flatMap(lamp => [lamp, lamp.target]));
      scene.add(...portraitLights);
      apparelShadowLight = undefined;
      active.shadowMap.enabled = false;
      light.shadow.dispose();
      geometry.dispose();
      material.dispose();
    };
  });

  $effect(() => {
    const gender = model;
    const poseURL = mannequin ? `${gender}.pose/mannequin.json` : `${gender}.pose.json?sequence=1`;
    if (!characterPreview || !renderer) return;
    const request = new AbortController();
    previewIdle = null;
    previewIdleLoading = true;
    void fetch(`/client-assets/portrait-head/${poseURL}`, { signal: request.signal })
      .then(async response => response.ok ? await response.json() as PortraitIdle : null)
      .then(idle => { if (!request.signal.aborted && idle?.duration && idle.speed > 0 && idle.tracks) previewIdle = idle; })
      .catch(() => null)
      .finally(() => { if (!request.signal.aborted) previewIdleLoading = false; });
    return () => request.abort();
  });

  $effect(() => {
    const active = renderer;
    const idle = previewIdle;
    const gender = model;
    if (!characterPreview || !active || !idle || !fullBodyBounds || display !== "ready" || outfitDisplay !== "ready" ||
        (visibleHairstyle && hairDisplay === "loading")) return;
    if (mannequin) {
      const pose = bindPortraitIdle(scene, idle, async () => null);
      pose.paint(0);
      updateApparelShadow();
      drawPortrait(active);
      return pose.reset;
    }
    const request = new AbortController();
    const pose = bindPortraitIdle(scene, idle, async name => {
      const response = await fetch(`/client-assets/portrait-head/${gender}.pose/${name}.json`, { signal: request.signal });
      if (!response.ok) return null;
      const clip = await response.json() as PortraitIdle;
      return clip.duration > 0 && clip.speed > 0 && clip.tracks ? clip : null;
    });
    for (const name of ["expression", "breathing"] as const) {
      const revision = name === "expression" ? "?eyelids=1" : "";
      void fetch(`/client-assets/portrait-head/${gender}.pose/${name}.json${revision}`, { signal: request.signal })
        .then(async response => response.ok ? await response.json() as PortraitAdditiveLayer & { eyelids?: PortraitAdditiveLayer } : null)
        .then(layer => {
          if (request.signal.aborted || !layer?.reference || !(layer.clips?.[layer.start]?.duration > 0)) return;
          pose.setLayer(name, layer);
          const eyelids = layer.eyelids;
          if (eyelids?.reference && eyelids.clips?.[eyelids.start]?.duration > 0) pose.setLayer("eyelids", eyelids);
        })
        .catch(() => null);
    }
    let frame = 0;
    let elapsed = 0;
    let last = 0;
    let visible = false;
    const paint = (now: number) => {
      if (!last || now - last >= 1000 / 24) {
        if (last) elapsed += now - last;
        last = now;
        pose.paint(elapsed / 1000);
        drawPortrait(active);
      }
      frame = requestAnimationFrame(paint);
    };
    const update = () => {
      if (!suspended && visible && document.visibilityState === "visible") {
        if (!frame) frame = requestAnimationFrame(paint);
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
        last = 0;
      }
    };
    const viewport = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      update();
    });
    pose.paint(0);
    drawPortrait(active);
    viewport.observe(canvas);
    syncPreviewAnimation = update;
    document.addEventListener("visibilitychange", update);
    return () => {
      request.abort();
      viewport.disconnect();
      syncPreviewAnimation = undefined;
      document.removeEventListener("visibilitychange", update);
      cancelAnimationFrame(frame);
      pose.reset();
    };
  });

  $effect(() => {
    const active = renderer;
    const gender = model;
    const style = visibleHairstyle;
    const tints = hairTints;
    const fullBody = Boolean(outfit);
    const fitEyewear = hasEyewearHairFit;
    const lift = hairLift;
    if (!active) return;
    if (!style) {
      drawPortrait(active);
      return;
    }
    let retired = false;
    let hair: THREE.Group | null = null;
    let texture: THREE.Texture | null = null;
    let bitmap: ImageBitmap | null = null;
    const finishMaps: Awaited<ReturnType<typeof loadMap>>[] = [];
    meshHairDisplay = "loading";
    void (async () => {
      const stem = `/client-assets/portrait-hair/${gender}/${style}`;
      const response = await fetch(stem + ".json");
      if (!response.ok) throw new Error("Portrait hairstyle unavailable");
      const { diffuse, rgb, scalp, meshFinish, meshZones } = await response.json() as {
        diffuse?: string;
        rgb: [number, number, number];
        scalp?: Omit<ColorizedScalpAsset, "colors"> | ImplantAsset;
        meshFinish?: FinishAsset;
        meshZones?: CroppedMapAsset;
      };
      if (retired) return;
      const colors = [tints?.primary ?? rgb, tints?.secondary?.[0] ?? rgb, tints?.secondary?.[1] ?? rgb];
      if (scalp) {
        scalpDisplay = "loading";
        scalpAsset = "implant" in scalp ? scalp : { ...scalp, colors };
      }
      if (!diffuse) {
        if (!scalp) throw new Error("Portrait hairstyle has no materials");
        meshHairDisplay = "ready";
        return;
      }
      const dds = diffuse.endsWith(".dds");
      if (dds && !compressedSupport(active).s3tc) throw new Error("Unsupported hair detail format");
      const loaded = dds ? { texture: await loadDds(diffuse), bitmap: null } : await loadMap(diffuse, true);
      const detail = loaded.texture;
      if (retired) { detail.dispose(); loaded.bitmap?.close(); return; }
      texture = detail;
      bitmap = loaded.bitmap;
      detail.colorSpace = THREE.SRGBColorSpace;
      detail.wrapS = detail.wrapT = THREE.ClampToEdgeWrapping;
      const finish = await loadFinish(meshFinish, finishMaps, () => retired);
      const zones = tints && meshZones ? await loadCroppedTexture(meshZones, finishMaps, () => retired).catch(() => null) : null;
      if (retired) return;
      const { scene: object } = await loader.loadAsync(stem + ".glb");
      const fit: PortraitMorph[] = [];
      if (fitEyewear) fit.push({ name: "pushhairglassesshape", weight: 1 });
      if (lift) fit.push({ name: "pushhairupshape", weight: lift });
      if (!retired) await applyPortraitMorphs(object, stem, fit, () => retired);
      if (retired) { release(object); return; }
      hair = object;
      const surface = new THREE.MeshStandardMaterial({
        map: detail, color: zones ? 0xffffff : new THREE.Color().setRGB(...colors[0]!, THREE.SRGBColorSpace),
        side: THREE.DoubleSide, roughness: 0.8, alphaTest: 0.20, alphaToCoverage: true,
      });
      if (finish.Normal || finish.Specular || zones) applyPortraitHairFinish(surface, finish, zones,
        colors.map(color => new THREE.Color().setRGB(...color, THREE.SRGBColorSpace)));
      applySurface(hair, surface, new Set(), new Set(), null, surface);
      scene.add(hair);
      if (fullBody) {
        hair.updateMatrixWorld(true);
        hairBounds = new THREE.Box3().setFromObject(hair, true);
      }
      drawPortrait(active);
      meshHairDisplay = "ready";
    })().catch(() => { if (!retired) meshHairDisplay = "unavailable"; });
    return () => {
      retired = true;
      if (hair) {
        scene.remove(hair);
        release(hair);
      }
      hairBounds = null;
      scalpAsset = null;
      scalpDisplay = "ready";
      texture?.dispose();
      bitmap?.close();
      for (const map of finishMaps) {
        map.texture.dispose();
        map.bitmap.close();
      }
    };
  });

  $effect(() => {
    const active = renderer;
    const source = outfit;
    const focus = apparelFocus;
    const focusSleeves = Boolean(focus && (portraitArmTattooPath.test(focus) || /\/makeup\/arm(?:left|right)\//.test(focus)));
    const hood = robeHood;
    const tucked = waistTuck === 1;
    const outsideBoots = bootTuck === 1;
    const extra = apparel;
    const gender = model;
    const skinAsset = complexionAsset;
    const useBaseBodyPalette = characterPreview && hasSkinTones;
    const bodyMorphs = morphs?.filter(morph => morph.body) ?? [];
    const frecklesSelection = freckles;
    const agingSelection = aging;
    const plugSelection = bodyPlugs;
    const augmentationSelections = makeup?.filter(layer => portraitAugmentationName(layer.asset)) ?? [];
    const sleeveSelections = makeup?.filter(layer => layer.asset.includes("/tattoo/arm")) ?? [];
    const publishMorphs = onOutfitMorphs;
    if (!active || !source) return;
    let retired = false;
    let body: THREE.Group | null = null;
    const bodyModels = new Set<string>();
    const maps: PortraitTextureResource[] = [];
    const texture = async (url: string | null, color: boolean): Promise<THREE.Texture | null> => {
      if (!url) return null;
      const map = url.endsWith(".dds") ? { texture: await loadDds(url), bitmap: undefined } : await loadMap(url, color);
      if (color) map.texture.colorSpace = THREE.SRGBColorSpace;
      if (retired) {
        map.bitmap?.close();
        map.texture.dispose();
        return null;
      }
      maps.push(map);
      return map.texture;
    };
    outfitDisplay = "loading";
    outfitBounds = null;
    apparelBounds = null;
    type TuckRules = { source: string; occludes: string[] };
    type WaistTuck = TuckRules & { model?: string; mask?: CroppedMapAsset };
    type GarmentPattern = { url: string; colors: [number, number, number, number][]; transform: number[]; rotation: number };
    type Garment = {
      previewFocus?: boolean;
      model: string; diffuse: string | null; zones: string | null; normal: string | null;
      diffuseOverlay?: CroppedMapAsset;
      pattern?: GarmentPattern;
      attachedMask?: string;
      colors: [number, number, number, number][]; occludes: string[]; skinMeshes: string[];
      skinBase?: string; bodyParts?: string[]; bodyPartWeights?: Record<string, number>; hoods?: string[];
      trouserFit?: readonly PortraitMorph[]; outfitFit?: readonly PortraitMorph[];
      fitOcclusions?: Record<string, readonly PortraitMorph[]>;
      waistTuck?: WaistTuck;
      bootTuck?: TuckRules;
      bootMask?: CroppedMapAsset; bodyCutout?: CroppedMapAsset; innerSleeve?: string; bareUpperBody?: string[];
      normalMasked?: boolean;
      skinDecals?: string[];
      garmentSpecular?: CroppedMapAsset & { colors: number[][] };
      diffuseRect?: number[]; zonesRect?: number[]; normalRect?: number[];
    };
    const manifest = async (url: string): Promise<Garment> => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Outfit unavailable");
      return { ...await response.json() as Garment, previewFocus: url === focus };
    };
    let skin: THREE.MeshStandardMaterial | undefined;
    let focusObject: THREE.Object3D | null = null;
    let bodyComplexion: PortraitComplexionTextures | null = null;
    let baseBodySkin: PortraitComplexionTextures | null = null;
    let bodyFreckles: PortraitColorLayer | null = null;
    let bodyAging: PortraitTwist | null = null;
    let plugColor: PortraitColorLayer | null = null;
    let plugFinish: PortraitBodyPlugFinish | null = null;
    let bodyAugmentations: LoadedAugmentation[] = [];
    let bodyTattoos: PortraitArmTattoos | null = null;
    const augmentationKey = (layers: LoadedAugmentation[]) =>
      layers.map(layer => `${layer.name}:${augmentationFinishKey(layer.finish)}:${Boolean(layer.color.zones)}`).join(",");
    const augmentationNormalMap = (layers: LoadedAugmentation[]) =>
      layers.map(({ finish }) => finish.normal ?? finish.twist).find(Boolean)?.texture ?? null;
    const augmentationNormals = (layers: LoadedAugmentation[], uv: "vUv" | "vNormalMapUv", coverage: string) =>
      layers.filter(({ finish }) => finish.normal || finish.twist).map(({ name }) => {
        const suffix = name[0]!.toUpperCase() + name.slice(1);
        return `xy = apply${suffix}Normal(xy, ${uv}, ${name}Mask, ${coverage});`;
      }).join("\n");
    const bindBodyAugmentations = (shader: Parameters<THREE.MeshStandardMaterial["onBeforeCompile"]>[0],
      layers: LoadedAugmentation[], uv: "vUv" | "vMapUv", coverage?: string) => {
      for (const layer of layers) {
        compositePortraitColorLayer(shader, layer.name, layer.color, false, coverage, uv);
        bindPortraitAugmentationFinish(shader, layer.finish, uv, layer.name);
      }
    };
    const applyBodyNormal = (shader: Parameters<THREE.MeshStandardMaterial["onBeforeCompile"]>[0], baseXY: string, plugDelta = "") => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>",
        THREE.ShaderChunk.normal_fragment_maps.replace(
          "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
          `${baseXY}
          ${plugDelta}
          vec3 mapN = vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));`));
    };
    const configureBodySkin = (surface: THREE.MeshStandardMaterial, cutout?: PortraitCroppedTexture,
      suitNormal?: PortraitCroppedTexture) => {
      if (!cutout && !suitNormal && !bodyComplexion && !baseBodySkin && !bodyFreckles && !bodyAging && !plugColor && !bodyAugmentations.length && !bodyTattoos) return;
      if (cutout || suitNormal || bodyAging || plugColor || bodyAugmentations.length || bodyTattoos) {
        surface.defines = { ...surface.defines, USE_UV: "" };
      }
      // Three.js supplies the tangent frame when a normal map is bound. Bare skin starts with a flat normal.
      surface.normalMap = suitNormal?.texture ?? plugFinish?.twist.texture ?? bodyAging?.twist.texture ?? augmentationNormalMap(bodyAugmentations);
      surface.onBeforeCompile = shader => {
        if (bodyComplexion && surface.map) bindPortraitComplexion(shader, bodyComplexion, complexionColors, "portraitBodyComplexion");
        if (baseBodySkin && surface.map) bindPortraitComplexion(shader, baseBodySkin, baseBodyColors, "portraitBodyBaseSkin");
        if (bodyFreckles && surface.map) compositePortraitColorLayer(shader, "portraitBodyFreckles", bodyFreckles);
        if (plugColor) compositePortraitColorLayer(shader, "portraitBodyPlug", plugColor, false, undefined, "vUv");
        if (plugFinish) bindPortraitBodyPlugFinish(shader, plugFinish, "vUv");
        if (bodyAging) bindPortraitTwist(shader, bodyAging, "portraitBodyAging");
        bindBodyAugmentations(shader, bodyAugmentations, "vUv");
        bindPortraitArmTattoos(shader, bodyTattoos, "vUv");
        if (suitNormal) bindPortraitAugmentationFinish(shader, {
          normal: suitNormal, maskedNormal: true, twist: null, specular: null, weight: 1,
        }, "vUv", "outfitSkin");
        if (surface.normalMap) {
          applyBodyNormal(shader, "vec2 xy = vec2(0.0);", `
            ${plugFinish ? "xy = portraitBodyPlugNormalDelta(vUv);" : ""}
            ${bodyAging ? "xy = clamp(xy + portraitBodyAgingNormalDelta(vUv), -1.0, 1.0);" : ""}
            ${suitNormal ? "xy = applyOutfitSkinNormal(xy, vUv, 1.0, 1.0);" : ""}
            ${augmentationNormals(bodyAugmentations, "vUv", "1.0")}`);
        }
        if (cutout) applyGarmentCutout(shader, cutout, "vUv");
      };
      surface.customProgramCacheKey = () => `outfit:skin:${Boolean(cutout)}:${Boolean(suitNormal)}:${Boolean(bodyComplexion)}:${Boolean(bodyComplexion?.specular)}:${Boolean(baseBodySkin)}:${Boolean(bodyFreckles && surface.map)}:${Boolean(bodyAging)}:${Boolean(plugColor)}:${Boolean(plugFinish)}:${augmentationKey(bodyAugmentations)}:${bodyTattoos?.sleeves.length ?? 0}`;
    };
    let garmentFit: readonly PortraitMorph[] = [];
    const bodyPartOcclusions = new Map<string, number>();
    const loadBodyModel = async (path: string): Promise<THREE.Group | null> => {
      const { scene: mesh } = await loader.loadAsync(path);
      bodyModels.add(path);
      if (!retired) {
        const catalog = garmentFit.length ? await loadOutfitMorphNames(path) : [];
        const supportedFit = garmentFit.filter(morph => catalog.includes(morph.name));
        if (!retired) await applyPortraitMorphs(mesh, path.replace(/\.glb$/, ""), [...bodyMorphs, ...supportedFit], () => retired);
      }
      if (!retired) {
        if (bodyTattoos) applyPortraitArmTattooPose(mesh, bodyTattoos);
        return mesh;
      }
      release(mesh);
      return null;
    };
    const applyGarmentCutout = (shader: Parameters<THREE.MeshStandardMaterial["onBeforeCompile"]>[0], mask: PortraitCroppedTexture,
      uv: "vMapUv" | "vUv" = "vMapUv", name: "outfitBootMask" | "outfitWaistMask" = "outfitBootMask") => {
      shader.uniforms[name] = { value: mask.texture };
      shader.uniforms[`${name}Rect`] = { value: mask.rect };
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
        #include <map_pars_fragment>
        uniform sampler2D ${name};
        uniform vec4 ${name}Rect;
      `).replace("#include <alphatest_fragment>", `
        #include <alphatest_fragment>
        vec2 ${name}UV = (${uv} - ${name}Rect.xy) / ${name}Rect.zw;
        if (all(greaterThanEqual(${name}UV, vec2(0.0))) && all(lessThanEqual(${name}UV, vec2(1.0))) &&
            texture2D(${name}, ${name}UV).a >= 0.5) discard;
      `);
    };
    const loadGarmentMaterial = async (data: Garment, cutout: PortraitCroppedTexture | null, waistMask?: PortraitCroppedTexture) => {
      const diffuse = await texture(data.diffuse, true);
      const zones = data.colors.length === 3 ? await texture(data.zones, false) : null;
      const normal = await texture(data.normal, false);
      const skinBase = data.skinBase ? await texture(data.skinBase, true) : null;
      const diffuseOverlay = diffuse && data.diffuseOverlay
        ? await loadCroppedTexture(data.diffuseOverlay, maps, () => retired, true) : null;
      const garmentSpecular = zones && diffuseOverlay && data.garmentSpecular
        ? await loadCroppedTexture(data.garmentSpecular, maps, () => retired) : null;
      const patternMap = zones && data.pattern ? await texture(data.pattern.url, false) : null;
      if (patternMap) {
        patternMap.wrapS = patternMap.wrapT = THREE.RepeatWrapping;
        patternMap.needsUpdate = true;
      }
      if (retired) return null;
      const cropped = Boolean(diffuse && (skinBase || data.diffuseRect || diffuseOverlay));
      const plugs = diffuse && skinBase ? plugColor : null;
      const complexionFinish = diffuse && skinBase ? bodyComplexion : null;
      const baseSkinFinish = diffuse && skinBase ? baseBodySkin : null;
      const plugsFinish = plugs ? plugFinish : null;
      const agingFinish = diffuse && skinBase ? bodyAging : null;
      const augments = diffuse && skinBase ? bodyAugmentations : [];
      const sleeves = diffuse && skinBase ? bodyTattoos : null;
      const garment = new THREE.MeshStandardMaterial({ map: diffuse,
        normalMap: normal ?? plugsFinish?.twist.texture ?? agingFinish?.twist.texture ?? augmentationNormalMap(augments),
        roughness: 0.68, side: THREE.DoubleSide });
      garment.onBeforeCompile = shader => {
        if (cropped) {
          const rect = (rect?: number[]) => new THREE.Vector4().fromArray(rect ?? [0, 0, 1, 1]);
          if (skinBase) shader.uniforms.shirtSkin = { value: skinBase };
          shader.uniforms.shirtDiffuseRect = { value: rect(data.diffuseRect) };
          shader.uniforms.shirtZonesRect = { value: rect(data.zonesRect) };
          shader.uniforms.shirtNormalRect = { value: rect(data.normalRect) };
          if (diffuseOverlay) {
            shader.uniforms.outfitDiffuseOverlay = { value: diffuseOverlay.texture };
            shader.uniforms.outfitDiffuseOverlayRect = { value: diffuseOverlay.rect };
          }
          if (zones) {
            shader.uniforms.outfitZones = { value: zones };
            shader.uniforms.outfitColors = { value: data.colors.map(([r, g, b]) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace)) };
          }
          shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
            #include <map_pars_fragment>
            ${skinBase ? "uniform sampler2D shirtSkin;" : ""}
            uniform vec4 shirtDiffuseRect;
            uniform vec4 shirtZonesRect;
            uniform vec4 shirtNormalRect;
            ${diffuseOverlay ? "uniform sampler2D outfitDiffuseOverlay; uniform vec4 outfitDiffuseOverlayRect;" : ""}
            ${zones ? "uniform sampler2D outfitZones; uniform vec3 outfitColors[3];" : ""}
            vec2 shirtUV(vec2 uv, vec4 bounds) { return (uv - bounds.xy) / bounds.zw; }
            float shirtClip(vec2 uv) { return step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0); }
          `).replace("#include <map_fragment>", `
            vec2 shirtSampleUV = shirtUV(vMapUv, shirtDiffuseRect);
            vec4 shirtFabric = texture2D(map, shirtSampleUV);
            float shirtAlpha = shirtFabric.a * shirtClip(shirtSampleUV);
            ${zones ? `
              vec2 zoneUV = shirtUV(vMapUv, shirtZonesRect);
              vec3 zones = texture2D(outfitZones, zoneUV).rgb * shirtClip(zoneUV);
              float coverage = dot(zones, vec3(1.0));
              vec3 tint = zones.r * outfitColors[0] + zones.g * outfitColors[1] + zones.b * outfitColors[2];
              shirtFabric.rgb *= mix(${skinBase ? "outfitColors[0]" : "vec3(1.0)"}, tint / max(coverage, 0.001), clamp(coverage, 0.0, 1.0));
            ` : ""}
            ${diffuseOverlay ? `
              vec2 overlayUV = shirtUV(vMapUv, outfitDiffuseOverlayRect);
              vec4 overlay = texture2D(outfitDiffuseOverlay, overlayUV);
              float overlayAlpha = overlay.a * shirtClip(overlayUV);
              float fabricAlpha = shirtAlpha * (1.0 - overlayAlpha);
              shirtAlpha = fabricAlpha + overlayAlpha;
              if (shirtAlpha > 0.0) shirtFabric.rgb = (shirtFabric.rgb * fabricAlpha + overlay.rgb * overlayAlpha) / shirtAlpha;
            ` : ""}
            diffuseColor.rgb *= ${skinBase ? "mix(texture2D(shirtSkin, vMapUv).rgb, shirtFabric.rgb, shirtAlpha)" : "shirtFabric.rgb"};
          `);
        } else if (zones && diffuse) {
          shader.uniforms.outfitZones = { value: zones };
          shader.uniforms.outfitColors = { value: data.colors.map(([r, g, b]) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace)) };
          if (patternMap && data.pattern) {
            shader.uniforms.outfitPattern = { value: patternMap };
            shader.uniforms.outfitPatternColors = { value: data.pattern.colors.map(([r, g, b]) =>
              new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace)) };
            shader.uniforms.outfitPatternTransform = { value: new THREE.Vector4().fromArray(data.pattern.transform) };
            shader.uniforms.outfitPatternRotation = { value: data.pattern.rotation };
          }
          shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
            #include <map_pars_fragment>
            uniform sampler2D outfitZones;
            uniform vec3 outfitColors[3];
            ${patternMap ? `
              uniform sampler2D outfitPattern;
              uniform vec3 outfitPatternColors[5];
              uniform vec4 outfitPatternTransform;
              uniform float outfitPatternRotation;
            ` : ""}
          `).replace("#include <map_fragment>", `
            #include <map_fragment>
            vec3 zones = texture2D(outfitZones, vMapUv).rgb;
            float coverage = dot(zones, vec3(1.0));
            ${patternMap ? `
              float c = cos(outfitPatternRotation), s = sin(outfitPatternRotation);
              vec2 patternUV = mat2(c, s, -s, c) * (vMapUv * outfitPatternTransform.zw) + outfitPatternTransform.xy;
              vec3 patternWeights = texture2D(outfitPattern, patternUV).rgb;
              float patternCoverage = dot(patternWeights, vec3(1.0));
              vec3 patternTint = patternWeights.r * outfitPatternColors[0] +
                patternWeights.g * outfitPatternColors[1] + patternWeights.b * outfitPatternColors[2];
              patternTint = mix(outfitColors[0], patternTint / max(patternCoverage, 0.001), clamp(patternCoverage, 0.0, 1.0));
              vec3 tint = zones.r * patternTint + zones.g * outfitPatternColors[3] + zones.b * outfitPatternColors[4];
            ` : `
              vec3 tint = zones.r * outfitColors[0] + zones.g * outfitColors[1] + zones.b * outfitColors[2];
            `}
            diffuseColor.rgb *= mix(vec3(1.0), tint / max(coverage, 0.001), clamp(coverage, 0.0, 1.0));
          `);
        }
        if (garmentSpecular && data.garmentSpecular) {
          shader.uniforms.outfitSpecular = { value: garmentSpecular.texture };
          shader.uniforms.outfitSpecularRect = { value: garmentSpecular.rect };
          shader.uniforms.outfitSpecularColors = { value: data.garmentSpecular.colors.map(color =>
            new THREE.Vector4().fromArray(color)) };
          shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
            #include <map_pars_fragment>
            uniform sampler2D outfitSpecular;
            uniform vec4 outfitSpecularRect;
            uniform vec4 outfitSpecularColors[3];
          `).replace("#include <roughnessmap_fragment>", `
            #include <roughnessmap_fragment>
            vec2 specularUV = shirtUV(vMapUv, outfitSpecularRect);
            vec4 specularSample = texture2D(outfitSpecular, specularUV);
            vec4 specularTint = zones.r * outfitSpecularColors[0] + zones.g * outfitSpecularColors[1] + zones.b * outfitSpecularColors[2];
            float specularCoverage = clamp(coverage, 0.0, 1.0) * shirtClip(specularUV);
            specularTint /= max(coverage, 0.001);
            roughnessFactor = mix(roughnessFactor, 1.0 - specularTint.a, specularCoverage);
          `).replace("#include <lights_physical_fragment>", `
            #include <lights_physical_fragment>
            material.specularColor *= mix(vec3(1.0), specularSample.rgb * specularTint.rgb, specularCoverage);
          `);
        }
        if (complexionFinish) bindPortraitComplexion(shader, complexionFinish, complexionColors, "portraitBodyComplexion", "1.0 - shirtAlpha");
        if (baseSkinFinish) bindPortraitComplexion(shader, baseSkinFinish, baseBodyColors, "portraitBodyBaseSkin", "1.0 - shirtAlpha");
        if (bodyFreckles && diffuse && skinBase) {
          compositePortraitColorLayer(shader, "portraitBodyFreckles", bodyFreckles, false, "1.0 - shirtAlpha");
        }
        if (plugs) compositePortraitColorLayer(shader, "portraitBodyPlug", plugs, false, "1.0 - shirtAlpha");
        if (plugsFinish) bindPortraitBodyPlugFinish(shader, plugsFinish, "vMapUv");
        if (agingFinish) bindPortraitTwist(shader, agingFinish, "portraitBodyAging");
        bindBodyAugmentations(shader, augments, "vMapUv", "1.0 - shirtAlpha");
        bindPortraitArmTattoos(shader, sleeves, "vMapUv", "1.0 - shirtAlpha");
        if (cutout && diffuse) applyGarmentCutout(shader, cutout);
        if (waistMask && diffuse) applyGarmentCutout(shader, waistMask, "vMapUv", "outfitWaistMask");
        if (garment.normalMap) {
          const baseXY = !normal ? "vec2 xy = vec2(0.0);" : data.normalMasked && cropped ? `
              vec2 normalUV = shirtUV(vNormalMapUv, shirtNormalRect);
              vec4 masked = texture2D(normalMap, normalUV);
              vec2 xy = (masked.rg * 2.0 - 1.0) * masked.b * shirtClip(normalUV);
            ` : cropped ? `
              vec2 normalUV = shirtUV(vNormalMapUv, shirtNormalRect);
              vec2 xy = (texture2D(normalMap, normalUV).ag * 2.0 - 1.0) * ${skinBase ? "shirtAlpha * " : ""}shirtClip(normalUV);
            ` : "vec2 xy = texture2D(normalMap, vNormalMapUv).ag * 2.0 - 1.0;";
          applyBodyNormal(shader, baseXY, `
            ${plugsFinish ? "xy = clamp(xy + (1.0 - shirtAlpha) * portraitBodyPlugNormalDelta(vNormalMapUv), -1.0, 1.0);" : ""}
            ${agingFinish ? "xy = clamp(xy + (1.0 - shirtAlpha) * portraitBodyAgingNormalDelta(vNormalMapUv), -1.0, 1.0);" : ""}
            ${augmentationNormals(augments, "vNormalMapUv", "1.0 - shirtAlpha")}`);
        }
      };
      garment.customProgramCacheKey = () => `outfit:${Boolean(zones && diffuse)}:${Boolean(normal)}:${Boolean(data.normalMasked)}:${Boolean(skinBase)}:${cropped}:${Boolean(diffuseOverlay)}:${Boolean(garmentSpecular)}:${Boolean(patternMap)}:${Boolean(cutout)}:${Boolean(waistMask)}:${Boolean(complexionFinish)}:${Boolean(complexionFinish?.specular)}:${Boolean(baseSkinFinish)}:${Boolean(bodyFreckles && diffuse && skinBase)}:${Boolean(agingFinish)}:${Boolean(plugs)}:${Boolean(plugsFinish)}:${augmentationKey(augments)}:${sleeves?.sleeves.length ?? 0}`;
      return garment;
    };
    const loadGarment = async (data: Garment, group: THREE.Group, mask?: CroppedMapAsset, tights?: Garment, innerSleeve?: string,
      waist?: WaistTuck) => {
      const embeddedLegs = data.skinMeshes?.includes("LegsShape");
      const cutout = mask ? await loadCroppedTexture(mask, maps, () => retired) : null;
      const collarCutout = data.skinDecals?.length && data.bodyCutout
        ? await loadCroppedTexture(data.bodyCutout, maps, () => retired) : undefined;
      const waistMask = waist?.mask ? await loadCroppedTexture(waist.mask, maps, () => retired) : undefined;
      const object = await loadBodyModel(data.model);
      if (!object) return;
      group.add(object);
      if (data.previewFocus) focusObject = object;
      const hoodMesh = data.hoods?.[hood];
      const parts = new Set([...(data.bodyParts ?? []), ...(hoodMesh ? [hoodMesh] : [])].filter(path => {
        const [part, file] = path.split("/").slice(-2);
        const group = `dependants/${part}`;
        const groupWeight = bodyPartOcclusions.get(group) ?? 0;
        const weight = data.bodyPartWeights?.[path];
        if (weight === undefined) return groupWeight < 1;
        const partWeight = bodyPartOcclusions.get(`${group}/${file.replace(/\.glb$/, "")}`) ?? 0;
        return weight > groupWeight + partWeight;
      }));
      if (innerSleeve && !data.bodyPartWeights) parts.add(innerSleeve);
      for (const path of parts) {
        const part = await loadBodyModel(path);
        if (!part) return;
        object.add(part);
        if (focusSleeves && path.includes("/sleeveslower/")) focusObject = part;
      }
      const garment = await loadGarmentMaterial(data, embeddedLegs ? null : cutout, waistMask);
      if (!garment) return;
      const suitNormal = data.normalMasked && garment.normalMap && data.normalRect
        ? { texture: garment.normalMap, rect: new THREE.Vector4().fromArray(data.normalRect) } : undefined;
      const legSurface = embeddedLegs && tights ? await loadGarmentMaterial(tights, cutout).catch(error => {
        garment.dispose();
        throw error;
      }) : null;
      if (retired) {
        garment.dispose();
        legSurface?.dispose();
        return;
      }
      const original = new Set<THREE.Material>();
      object.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) original.add(material);
        const name = node.name.replace(/_\d+$/, "");
        const bareSkin = data.skinMeshes?.includes(name) || /^skin/i.test(name);
        if (name === "LegsShape" && legSurface) node.material = legSurface;
        else if (bareSkin && skin) {
          const surface = skin.clone();
          if (data.skinDecals?.includes(name)) {
            // The collar's shiny skin decals use the native double-sided skin effect.
            surface.side = THREE.DoubleSide;
            surface.alphaTest = 0.5;
            surface.depthWrite = false;
            node.renderOrder = 1;
          }
          const skinMask = collarCutout ?? (cutout && (!embeddedLegs || name === "LegsShape") ? cutout : undefined);
          configureBodySkin(surface, skinMask, suitNormal);
          node.material = surface;
        } else node.material = garment;
      });
      original.forEach(material => material.dispose());
      if (waist?.model) {
        const piece = await loadBodyModel(waist.model);
        if (!piece) return;
        group.add(piece);
        const underlay = await loadGarmentMaterial(data, null);
        if (underlay) applySurface(piece, underlay, new Set(), new Set(), null, underlay);
      }
    };
    void (async () => {
      const outer = await manifest(source);
      if (retired) return;
      const outfitOcclusions = outer.occludes.map(path => path.toLowerCase().split("#", 1)[0]);
      const visibleAugmentations = augmentationSelections.filter(selection => {
        const modifier = /\/(makeup\/[^/]+\/[^/]+)\/[^/]+\.json$/.exec(selection.asset.toLowerCase())?.[1];
        return !modifier || !outfitOcclusions.some(path => modifier === path || modifier.startsWith(path + "/"));
      });
      const [augmentations, tattoos] = await Promise.all([
        Promise.all(visibleAugmentations.map(selection => readSurfaceLayer(selection, "body", maps, () => retired))),
        loadPortraitArmTattoos(gender, sleeveSelections, texture).catch(() => null),
      ]);
      const loaded = augmentations.filter(layer => layer !== null);
      bodyTattoos = tattoos;
      const occluded = new Set(loaded.flatMap(layer => layer.occludesModifiers));
      bodyAugmentations = loaded.filter(layer => !layer.modifier || !occluded.has(layer.modifier));
      if (retired) return;
      const plugPath = `makeup/implants/${plugSelection?.asset.split("/").at(-2)}`;
      if (plugSelection && !bodyAugmentations.some(layer => layer.occludesModifiers.includes(plugPath))) {
        const asset = await fetch(plugSelection.asset)
          .then(async response => response.ok ? await response.json() as BodyPlugAsset : null).catch(() => null);
        if (asset) {
          plugColor = await loadPortraitColorLayer(asset, maps, () => retired, plugSelection.weight, null).catch(() => null);
          if (plugColor) {
            const [twist, specular] = await Promise.all([asset.twist, asset.specular].map(map =>
              loadCroppedTexture(map, maps, () => retired).catch(() => null)));
            if (twist && specular) plugFinish = { twist, specular, weight: plugSelection.weight,
              specularColor: new THREE.Vector4().fromArray(asset.specularColor) };
          }
        }
        if (retired) return;
      }
      if (frecklesSelection) {
        const layer = await fetch(frecklesSelection.asset)
          .then(async response => response.ok ? await response.json() as ColorLayerAsset : null).catch(() => null);
        if (layer?.body && !retired) {
          const texture = await loadCroppedTexture(layer.body, maps, () => retired, true).catch(() => null);
          if (texture) bodyFreckles = { diffuse: texture.texture, diffuseRect: texture.rect,
            zones: null, colors: [], weight: frecklesSelection.weight, gloss: null };
        }
        if (retired) return;
      }
      if (agingSelection) {
        const layer = await fetch(agingSelection.asset)
          .then(async response => response.ok ? await response.json() as SkinFinishAsset : null).catch(() => null);
        if (layer?.bodyTwist && !retired) {
          const twist = await loadCroppedTexture(layer.bodyTwist, maps, () => retired).catch(() => null);
          if (twist) bodyAging = { twist, weight: agingSelection.weight };
        }
        if (retired) return;
      }
      const worn = [outer];
      const occludes = new Set(outer.occludes);
      if (!outer.skinBase) {
        for (const slot of ["topouter", "topmiddle"] as const) {
          const url = extra?.[slot];
          if (!url || occludes.has(slot) || source === url) continue;
          const layer = await manifest(url);
          worn.unshift(layer);
          for (const name of layer.occludes) occludes.add(name);
        }
      }
      const upperUnderlayers = outer.bodyCutout ? new Set(worn.filter(layer => layer !== outer)) : null;
      const bareUpperBody = worn.length === 1 ? outer.bareUpperBody ?? [] : [];
      let legwear: Garment | undefined;
      let footwear: Garment | undefined;
      for (const slot of ["bottomouter", "feet"] as const) {
        if (occludes.has(slot)) continue;
        const url = extra?.[slot] ?? (slot === "bottomouter" && !occludes.has("bottommiddle") ? extra?.bottommiddle : undefined);
        if (!url) continue;
        const layer = await manifest(url);
        if (slot === "bottomouter") legwear = layer;
        if (slot === "feet") footwear = layer;
        worn.push(layer);
        for (const name of layer.occludes) occludes.add(name);
      }
      if (skinAsset) bodyComplexion = await loadComplexion(skinAsset, "body", texture).catch(() => null);
      const baseSkinAsset = "/client-assets/portrait-head/" + gender + "/base-body-";
      if (!bodyComplexion && useBaseBodyPalette) {
        const [detail, zones] = await Promise.all([
          texture(baseSkinAsset + "l.png", true).catch(() => null),
          texture(baseSkinAsset + "z.png", false).catch(() => null),
        ]);
        if (detail && zones) baseBodySkin = { detail, zones, specular: null };
      }
      const skinDetail = bodyComplexion?.detail ?? baseBodySkin?.detail ??
        await texture("/client-assets/graphics/character/" + gender + "/paperdoll/skintone/basic/colorize_body_l_512.png", true).catch(() => null);
      if (retired) return;
      const fitWeights = new Map<string, number>();
      for (const layer of worn) for (const { name, weight } of layer.outfitFit ?? layer.trouserFit ?? []) {
        fitWeights.set(name, Math.max(weight, fitWeights.get(name) ?? weight));
      }
      const occlusionRules: Record<string, readonly PortraitMorph[]> = Object.assign({}, ...worn.map(layer => layer.fitOcclusions));
      const tuck = tucked ? legwear?.waistTuck : undefined;
      const bootFit = outsideBoots ? footwear?.bootTuck : undefined;
      const tuckRules = [tuck, bootFit].flatMap(variant => {
        if (!variant) return [];
        delete occlusionRules[variant.source];
        return variant.occludes;
      });
      const occludedFit = new Map<string, number>();
      for (const rules of Object.values(occlusionRules)) for (const { name, weight } of rules) {
        occludedFit.set(name, (occludedFit.get(name) ?? 0) + weight);
      }
      const legacyRules = [...worn.filter(layer => !layer.fitOcclusions).flatMap(layer => layer.occludes), ...tuckRules];
      for (const rule of legacyRules) {
        const match = /^utilityshapes\/([a-z0-9_]+shape)(?:#(-?\d+(?:\.\d+)?))?$/i.exec(rule);
        if (!match) continue;
        const name = match[1].toLowerCase();
        occludedFit.set(name, (occludedFit.get(name) ?? 0) + Number(match[2] ?? 1));
      }
      const resolvedFit = [...fitWeights].map(([name, weight]) => ({ name, weight: Math.min(1, weight - (occludedFit.get(name) ?? 0)) }));
      outfitHairFit = {
        source, weight: resolvedFit.find(morph => morph.name === "pushhairupshape")?.weight ?? 0,
        occluded: occludes.has("hair"),
        hideHead: occludes.has("head"), hideBeard: occludes.has("beard"), attachedMask: outer.attachedMask,
      };
      garmentFit = resolvedFit.filter(morph => morph.name !== "pushhairupshape" && morph.weight !== 0);
      for (const rule of [...worn.flatMap(layer => layer.occludes), ...tuckRules]) {
        const [path, rawWeight = "1"] = rule.toLowerCase().split("#");
        const weight = Number(rawWeight);
        if (path.startsWith("dependants/") && Number.isFinite(weight)) {
          bodyPartOcclusions.set(path, (bodyPartOcclusions.get(path) ?? 0) + weight);
        }
      }
      skin = new THREE.MeshStandardMaterial({ map: skinDetail, color: skinDetail ? 0xffffff : 0xb59280, roughness: 0.78 });
      body = new THREE.Group();
      const tights = legwear?.skinMeshes?.includes("LegsShape") && !occludes.has("bottommiddle") && extra?.bottommiddle
        ? await manifest(extra.bottommiddle) : undefined;
      const bootMask = (bodyPartOcclusions.get("dependants/bootmasks") ?? 0) >= 1 ? undefined : footwear?.bootMask;
      for (const layer of worn) {
        const isLegwear = layer === legwear;
        const isUnderlayer = upperUnderlayers?.has(layer);
        const cutout = isLegwear ? bootMask : isUnderlayer ? outer.bodyCutout : undefined;
        await loadGarment(layer, body, cutout, isLegwear ? tights : undefined, isUnderlayer && layer.skinBase ? outer.innerSleeve : undefined,
          layer.skinBase && layer.model.endsWith("/torso.glb") ? tuck : undefined);
      }
      if (!legwear && !occludes.has("bottomouter") && !occludes.has("bottominner") && !occludes.has("bottominner/legs_nude")) {
        // CharacterSceneContext supplies no race, so EnsureUnderwear selects the first available type.
        const defaultLegwear = gender === "female" ? "bikinibottomaf01/bikinibottomaf01_amarr" : "boxersam01/amarr";
        const underwear = await manifest(`/client-assets/portrait-outfit/${gender}/bottomunderwear/${defaultLegwear}.json`);
        await loadGarment(underwear, body, bootMask);
      }
      if (retired) return;
      const bareParts = [
        ...bareUpperBody,
        ...(!occludes.has("hands") && !occludes.has("hand") ? [`/client-assets/portrait-outfit/${gender}/hands.glb`] : []),
        ...(!footwear && !occludes.has("feet") ? [`/client-assets/portrait-outfit/${gender}/feet.glb`] : []),
      ];
      const bareUpperCutout = bareUpperBody.length && outer.bodyCutout
        ? await loadCroppedTexture(outer.bodyCutout, maps, () => retired) : undefined;
      for (const url of bareParts) {
        const part = await loadBodyModel(url);
        if (!part) return;
        const cutout = bareUpperBody.includes(url) ? bareUpperCutout : undefined;
        part.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
          const surface = skin!.clone();
          configureBodySkin(surface, cutout);
          node.material = surface;
        });
        body.add(part);
      }
      body.updateMatrixWorld(true);
      outfitBounds = new THREE.Box3().setFromObject(body, true);
      if (focusObject) apparelBounds = new THREE.Box3().setFromObject(focusObject, true);
      scene.add(body);
      updateApparelShadow(body);
      outfitDisplay = "ready";
      if (publishMorphs) {
        const catalogs = await Promise.all([...bodyModels].map(loadOutfitMorphNames));
        if (!retired) publishMorphs(new Set(catalogs.flat()));
      }
    })().catch(() => { if (!retired) outfitDisplay = "unavailable"; });
    return () => {
      retired = true;
      if (body) { scene.remove(body); release(body); updateApparelShadow(); }
      skin?.dispose();
      for (const map of maps) { map.texture.dispose(); map.bitmap?.close(); }
    };
  });

  function startDrag(event: PointerEvent): void {
    if (!outfit || orbit || (event.button !== 0 && event.button !== 2)) return;
    stopApparelEntry();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: event.button === 2 };
    previewVerticalPanCursor = characterPreview && event.button === 2;
    capturePointer(canvas, event.pointerId);
  }

  function previewZoomRange(bounds: THREE.Box3): { near: number; far: number } {
    const diagonal = Math.max(bounds.getSize(new THREE.Vector3()).length(), 0.3);
    const near = diagonal + previewFrontClip;
    const far = Math.max(near, Math.min(diagonal / Math.tan(previewFov * 1.5 / 2), 9));
    return { near, far };
  }

  function resumePreviewOrbit(range: { near: number; far: number }): void {
    if (!previewPanEye) return;
    const offset = previewPanEye.clone().sub(cameraTarget);
    yaw = Math.atan2(offset.x, -offset.z);
    pitch = Math.atan2(offset.y, Math.hypot(offset.x, offset.z)) - previewElevation;
    if (range.far > range.near) {
      previewZoom = THREE.MathUtils.clamp((offset.length() - range.near) / (range.far - range.near), 0, 1) **
        (1 / previewZoomPower);
    }
    previewPanEye = null;
  }

  function moveDrag(event: PointerEvent): void {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (characterPreview && fullBodyBounds) {
      const right = event.pointerType === "mouse" ? (event.buttons & 2) !== 0 : drag.pan;
      previewVerticalPanCursor = right && (event.buttons & 1) === 0;
      if (right) {
        const height = fullBodyBounds.max.y - fullBodyBounds.min.y;
        if (height > 0) {
          const shift = dy * 0.0006 * camera.position.distanceTo(cameraTarget);
          pan = THREE.MathUtils.clamp(pan + shift / height, -0.5, 0.5);
          previewPanEye ??= camera.position.clone();
        }
      } else {
        resumePreviewOrbit(previewZoomRange(fullBodyBounds));
        yaw = (yaw - dx * previewFov * 0.02) % (2 * Math.PI);
        pitch = THREE.MathUtils.clamp(pitch + dy * previewFov * 0.01,
          -previewElevation, Math.PI / 2 - previewElevation - 0.001);
      }
      return;
    }
    if (drag.pan) pan = THREE.MathUtils.clamp(pan + dy / Math.max(1, canvas.clientHeight), -0.5, 0.5);
    else {
      yaw = (yaw - dx * 0.012) % (2 * Math.PI);
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.009, 0, Math.PI / 2 - 0.02);
    }
  }

  function endDrag(event: PointerEvent): void {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    previewVerticalPanCursor = false;
  }

  function wheel(event: WheelEvent): void {
    if (!outfit || orbit) return;
    event.preventDefault();
    stopApparelEntry();
    const amount = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
    if (characterPreview && fullBodyBounds) {
      const range = previewZoomRange(fullBodyBounds);
      resumePreviewOrbit(range);
      const minimum = Math.min(0.2 + range.near / range.far, 1);
      previewZoom = THREE.MathUtils.clamp(previewZoom + THREE.MathUtils.clamp(amount, -250, 250) * 0.00036, minimum, 1);
      return;
    }
    zoom = THREE.MathUtils.clamp(zoom * Math.exp(Math.sign(amount) * Math.min(Math.abs(amount), 250) * 0.0015), 0.42, 2.5);
  }

  function stopApparelEntry(): void {
    cancelAnimationFrame(apparelEntryFrame);
    apparelEntryFrame = 0;
  }

  $effect(() => {
    const active = renderer;
    const bounds = headBounds;
    const saved = framing;
    const fov = fieldOfView;
    const tint = skinUniforms;
    const colors = skinColors;
    const nativeColors = complexion?.colors;
    if (!active || !bounds) return;
    if (nativeColors) updateComplexionColors(complexionColors, nativeColors);
    if (facialHairScale !== undefined) {
      for (const { color, baseline } of facialHairTints) color.copy(baseline).convertLinearToSRGB()
        .multiplyScalar(facialHairScale).convertSRGBToLinear();
    }
    if (tint) {
      tint.portraitSkinStrength.value = colors ? 1 : 0;
      colors?.forEach((rgb, index) => tint.portraitSkinColors.value[index]!.setRGB(...rgb, THREE.SRGBColorSpace));
    }
    const center = bounds.getCenter(new THREE.Vector3());
    if (outfit && !orbit) {
      if (!fullBodyBounds) {
        display = "ready";
        return;
      }
      const whole = fullBodyBounds;
      const size = whole.getSize(new THREE.Vector3());
      whole.getCenter(cameraTarget);
      cameraTarget.y += size.y * pan;
      camera.aspect = viewportAspect;
      let distance: number;
      let elevation = pitch;
      if (characterPreview) {
        const range = previewZoomRange(whole);
        distance = THREE.MathUtils.lerp(range.near, range.far, previewZoom ** previewZoomPower);
        camera.fov = THREE.MathUtils.radToDeg(previewFov * Math.min(1, 1.6 / camera.aspect));
        camera.near = previewFrontClip;
        camera.far = 100;
        elevation += previewElevation;
      } else {
        camera.fov = 32;
        distance = Math.max(size.y, Math.max(size.x, size.z) / camera.aspect) /
          (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.17 * zoom + size.z * 0.5;
      }
      if (characterPreview && previewPanEye) camera.position.copy(previewPanEye);
      else camera.position.set(cameraTarget.x + Math.sin(yaw) * Math.cos(elevation) * distance,
        cameraTarget.y + Math.sin(elevation) * distance, cameraTarget.z - Math.cos(yaw) * Math.cos(elevation) * distance);
      camera.lookAt(cameraTarget);
      camera.updateProjectionMatrix();
      drawPortrait(active);
      display = "ready";
      return;
    }
    let usable = false;
    if (saved) {
      // The extracted model mirrors the native Z axis. Apply the same transform to the saved camera.
      camera.position.set(saved.position[0], saved.position[1], -saved.position[2]);
      cameraTarget.set(saved.target[0], saved.target[1], -saved.target[2]);
      camera.lookAt(cameraTarget);
      camera.fov = THREE.MathUtils.radToDeg(0.3);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const projected = center.clone().project(camera);
      // Some saved defaults frame the full avatar below the generic head's bounds.
      usable = Math.abs(projected.x) <= 0.6 && Math.abs(projected.y) <= 0.6 && Math.abs(projected.z) < 1;
    }
    if (!usable) {
      const size = bounds.getSize(new THREE.Vector3());
      const distance = Math.max(size.x, size.y) * 2.15 + size.z * 0.5;
      const lensScale = fov === undefined ? 1 : Math.tan(THREE.MathUtils.degToRad(16)) / Math.tan(0.15);
      const azimuth = THREE.MathUtils.degToRad(orbit?.yaw ?? 0);
      const elevation = THREE.MathUtils.degToRad(orbit?.pitch ?? 0);
      const radius = distance * lensScale;
      cameraTarget.copy(center);
      cameraTarget.y += (orbit?.offset ?? 0) * size.y;
      camera.position.set(center.x + Math.sin(azimuth) * Math.cos(elevation) * radius,
        cameraTarget.y + Math.sin(elevation) * radius, center.z - Math.cos(azimuth) * Math.cos(elevation) * radius);
      camera.lookAt(cameraTarget);
    }
    camera.fov = fov === undefined ? 32 : THREE.MathUtils.radToDeg(fov);
    camera.updateProjectionMatrix();
    drawPortrait(active);
    display = "ready";
  });

  $effect(() => {
    const active = renderer;
    const url = backdropUrl;
    const isDds = backdropIsDds;
    if (!active || !url) return;
    let retired = false;
    let texture: THREE.Texture | null = null;
    backdropDisplay = "loading";
    void loadPortraitBackdrop(active, url, isDds).then(loaded => {
      if (retired) { loaded.dispose(); return; }
      texture = loaded;
      scene.background = loaded;
      drawPortrait(active);
      backdropDisplay = "ready";
    }).catch(() => {
      if (!retired) {
        drawPortrait(active);
        backdropDisplay = "unavailable";
      }
    });
    return () => {
      retired = true;
      scene.background = null;
      texture?.dispose();
    };
  });

  $effect(() => {
    const head = portraitHeadGroup;
    const hidden = outfitHeadHidden;
    if (head) {
      head.visible = !hidden;
      updateApparelShadow();
      drawPortrait(renderer);
    }
  });

  $effect(() => {
    const active = renderer;
    const name = model;
    const bloodline = bloodlineID;
    const withSkin = hasSkinTones;
    const skinAsset = complexionAsset;
    const sculpts = morphs;
    const attachedMask = outfitMask;
    const focus = apparelFocus;
    const jewelry = attachedMask ? piercings?.filter(url => !/\/accessories\/(?:chin|lips|nose)\//.test(url)) : piercings;
    const glasses = apparel?.["accessories/glasses"];
    const mask = attachedMask ?? apparel?.["accessories/masks"];
    const irisAsset = iris;
    const makeupAssets = outfitBeardHidden ? makeup?.filter(layer => !layer.asset.includes("/makeup/beard/")) : makeup;
    const savedScalp = scalpAsset;
    const hairAsset = previewHair;
    if (!active) return;
    let retired = false;
    let head: THREE.Group | null = null;
    let focusAccessory: THREE.Group | undefined;
    const headwear = new THREE.Group();
    let eyelashTexture: THREE.Texture | null = null;
    let eyelashes: THREE.MeshBasicMaterial | null = null;
    const maps: Awaited<ReturnType<typeof loadMap>>[] = [];
    const tattooTextures: THREE.Texture[] = [];
    let maskReflection: THREE.Texture | null = null;
    headBounds = null;
    accessoryBounds = null;
    skinUniforms = null;
    facialHairTints = [];
    display = "loading";
    const stem = `/client-assets/portrait-head/${name}`;
    void (async () => {
      const response = await fetch(stem + ".materials.json");
      if (!response.ok) throw new Error("Portrait materials unavailable");
      const { diffuse, normal, transparent, eyelashMask, eyelashMeshes, skinDetail, skinZone } = await response.json() as {
        diffuse: string; normal: string; transparent: string[]; eyelashMask: string; eyelashMeshes: string[];
        skinDetail: string; skinZone: string;
      };
      for (const [url, color] of [[diffuse, true], [normal, false]] as const) {
        const map = await loadMap(url, color);
        if (retired) { map.texture.dispose(); map.bitmap.close(); return; }
        maps.push(map);
      }
      let archetype: { diffuse: THREE.Texture; normal: THREE.Texture; weight: number } | null = null;
      if (bloodline != null && ((bloodline >= 1 && bloodline <= 8) || (bloodline >= 11 && bloodline <= 14))) {
        try {
          const source = await fetch(`${stem}-${bloodline}.archetype.json`);
          if (!source.ok) throw new Error("Portrait archetype unavailable");
          const layer = await source.json() as { diffuse: string; normal: string; weight: number };
          for (const [url, color] of [[layer.diffuse, true], [layer.normal, false]] as const) {
            const map = await loadMap(url, color);
            if (retired) { map.texture.dispose(); map.bitmap.close(); return; }
            maps.push(map);
          }
          archetype = { diffuse: maps[2]!.texture, normal: maps[3]!.texture, weight: layer.weight };
        } catch {
          // The generic maps can still render if the installation lacks the archetype layer.
        }
      }
      if (retired) return;
      const headComplexion = skinAsset ? await loadComplexion(skinAsset, "head", async (url, color) => {
        const map = await loadMap(url, color);
        if (retired) { map.texture.dispose(); map.bitmap.close(); return null; }
        maps.push(map);
        return map.texture;
      }).catch(() => null) : null;
      if (retired) return;
      if (withSkin && !headComplexion) {
        try {
          const detail = await loadMap(skinDetail, true);
          if (retired) { detail.texture.dispose(); detail.bitmap.close(); return; }
          maps.push(detail);
          const zone = await loadMap(skinZone, false);
          if (retired) { zone.texture.dispose(); zone.bitmap.close(); return; }
          maps.push(zone);
          skinUniforms = {
            portraitSkinDetail: { value: detail.texture }, portraitSkinZone: { value: zone.texture },
            portraitSkinColors: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
            portraitSkinStrength: { value: 0 },
          };
        } catch {
          // The face remains visible when its colorizing layers are unavailable.
        }
      }
      if (eyelashMeshes.length) {
        const selection = makeupAssets?.find(layer => layer.asset.includes("/makeup/eyelashes/"));
        const asset = selection?.asset ?? `${stem}/makeup/eyelashes/eyelashes_01/default.json`;
        const authored = await fetch(asset)
          .then(async reply => reply.ok ? (await reply.json() as { mask: CroppedMapAsset }).mask : null)
          .then(mask => mask ? loadCroppedTexture(mask, maps, () => retired, true) : null).catch(() => null);
        if (retired) return;
        if (!authored && compressedSupport(active).s3tc) {
          eyelashTexture = await loadDds(eyelashMask).catch(() => null);
        }
        if (retired) { eyelashTexture?.dispose(); return; }
        const mask = authored?.texture ?? eyelashTexture;
        if (mask) {
          mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;
          eyelashes = new THREE.MeshBasicMaterial({
            color: authored ? 0xffffff : 0x211817, map: mask, opacity: selection?.weight ?? 1,
            transparent: true, side: THREE.DoubleSide, depthWrite: false,
          });
          eyelashes.forceSinglePass = true;
          eyelashes.onBeforeCompile = shader => {
            if (authored) {
              shader.uniforms.portraitLashRect = { value: authored.rect };
              shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>",
                "#include <map_pars_fragment>\nuniform vec4 portraitLashRect;");
            }
            shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
              authored ? `
                vec2 lashUV = (vMapUv - portraitLashRect.xy) / portraitLashRect.zw;
                vec2 lashInside = step(vec2(0.0), lashUV) * step(lashUV, vec2(1.0));
                vec4 lashSample = texture2D(map, lashUV);
                diffuseColor *= vec4(lashSample.rgb, lashSample.a * lashInside.x * lashInside.y);
              ` : "diffuseColor.a *= texture2D( map, vMapUv ).a;");
          };
          eyelashes.customProgramCacheKey = () => `portrait-lashes:${Boolean(authored)}`;
        }
      }
      const loadColorLayer = (layer: ColorLayerAsset, weight: number, gloss: number | null, primaryScale = 1) =>
        loadPortraitColorLayer(layer, maps, () => retired, weight, gloss, primaryScale);
      const readColorLayer = async (selection: PortraitMakeup): Promise<PortraitColorLayer | null> => {
        try {
          const response = await fetch(selection.asset);
          if (!response.ok) return null;
          return await loadColorLayer(await response.json() as ColorLayerAsset, selection.weight, selection.gloss,
            selection.primaryScale);
        } catch {
          return null;
        }
      };
      const irisLayer = irisAsset ? await readColorLayer({ asset: irisAsset, weight: 1, gloss: null }) : null;
      const faceLayers: [string, PortraitColorLayer][] = [];
      type PreviewHairAsset = {
        model: string | null; diffuse: string | null; fabricTint: [number, number, number] | null;
        headwearFinish: FinishAsset; headwearScalp: ColorizedScalpAsset | null;
        hairZones?: CroppedMapAsset; hairColors?: [number, number, number][];
      };
      const styledHair = hairAsset ? await fetch(hairAsset).then(async response => {
        if (!response.ok) throw new Error("Apparel hair preview unavailable");
        return await response.json() as PreviewHairAsset;
      }) : null;
      if (retired) return;
      const scalp = styledHair?.headwearScalp ?? savedScalp;
      const tattooSelection = makeupAssets?.find(layer => layer.tattooPalette);
      const tattoo = tattooSelection ? await loadPortraitHeadTattoo(tattooSelection).catch(() => null) : null;
      if (tattoo) {
        if (retired) {
          tattoo.texture.dispose();
          tattoo.mask?.dispose();
          return;
        }
        tattooTextures.push(tattoo.texture);
        if (tattoo.mask) tattooTextures.push(tattoo.mask);
      }
      const headLayers = (await Promise.all([
        readSurfaceLayer(makeupAssets?.find(layer => layer.asset.includes("/makeup/augmentations/")), "head", maps, () => retired),
        readSurfaceLayer(makeupAssets?.find(layer => layer.asset.includes("/scars/head/")), "head", maps, () => retired, "portraitHeadScar"),
      ])).filter(layer => layer !== null);
      if (retired) return;
      let implant: PortraitImplantMaps | null = null;
      let scalpFinish: PortraitSurfaceFinish = {};
      if (scalp && "implant" in scalp && !retired) {
        try {
          implant = {
            Diffuse: await loadCroppedTexture(scalp.diffuse, maps, () => retired, true),
            Normal: await loadCroppedTexture(scalp.normal, maps, () => retired),
            Specular: await loadCroppedTexture(scalp.specular, maps, () => retired),
          };
        } catch {
          if (retired) return;
        }
        scalpDisplay = implant ? "ready" : "unavailable";
      } else if (scalp && !retired) {
        const layer = await loadColorLayer(scalp, 1, null).catch(() => null);
        if (retired) return;
        if (layer) {
          faceLayers.push(["portraitScalpHair", layer]);
          scalpFinish = await loadFinish(scalp.finish, maps, () => retired);
          if (retired) return;
        }
        scalpDisplay = layer ? "ready" : "unavailable";
      }
      let brows: { name: string; layer: PortraitColorLayer; linked: boolean } | null = null;
      const skinFinishes: [string, PortraitSkinFinish][] = [];
      let drSkull: PortraitDrSkullFinish | null = null;
      const beardTints: { color: THREE.Color; baseline: THREE.Color }[] = [];
      for (const [index, selection] of (makeupAssets ?? []).entries()) {
        if (retired) return;
        if (selection.asset.includes("/tattoo/") || selection.asset.includes("/scars/head/") ||
            selection.asset.includes("/makeup/implants/plugs_") || selection.asset.includes("/makeup/eyelashes/") ||
            portraitAugmentationName(selection.asset)) continue;
        if (selection.asset.includes("/makeup/implants/drskull/")) {
          const asset = await fetch(selection.asset)
            .then(async response => response.ok ? await response.json() as DrSkullAsset : null).catch(() => null);
          if (asset && !retired) {
            const layer = await loadColorLayer(asset, selection.weight, null).catch(() => null);
            if (layer) {
              faceLayers.push(["portraitDrSkull", layer]);
              const [normal, specular] = await Promise.all([asset.normal, asset.specular].map(map =>
                loadCroppedTexture(map, maps, () => retired).catch(() => null)));
              if (normal && specular) drSkull = { normal, specular, specularColor: new THREE.Vector4().fromArray(asset.specularColor) };
            }
          }
          continue;
        }
        const skinFinishName = selection.asset.includes("/makeup/aging/") ? "portraitAging"
          : selection.asset.includes("/makeup/scarring/") ? "portraitScar" : null;
        if (skinFinishName) {
          const asset = await fetch(selection.asset)
            .then(async response => response.ok ? await response.json() as SkinFinishAsset : null).catch(() => null);
          if (asset && !retired) {
            const [twist, specular] = await Promise.all([asset.twist, asset.specular].map(map =>
              loadCroppedTexture(map, maps, () => retired).catch(() => null)));
            if (twist && specular) skinFinishes.push([skinFinishName, { twist, specular, weight: selection.weight }]);
          }
          continue;
        }
        const layer = await readColorLayer(selection);
        if (layer) {
          const name = "portraitMakeup" + index;
          if (selection.asset.includes("/makeup/eyebrows/")) brows = { name, layer, linked: selection.asset.includes("/hair_") };
          else {
            faceLayers.push([name, layer]);
            const primary = layer.colors[0];
            if (primary && layer.zones && selection.asset.includes("/makeup/beard/")) {
              beardTints.push({ color: primary, baseline: primary.clone() });
            }
          }
        }
      }
      if (retired) return;
      for (const layer of headLayers) faceLayers.push([layer.name, layer.color]);
      const { scene: avatar } = await loader.loadAsync(stem + ".glb");
      if (retired) { release(avatar); return; }
      head = avatar;
      if (styledHair?.model && styledHair.diffuse) {
        const [fabric, finish] = await Promise.all([
          loadMap(styledHair.diffuse, true), loadFinish(styledHair.headwearFinish, maps, () => retired),
        ]);
        if (retired) { fabric.texture.dispose(); fabric.bitmap.close(); return; }
        maps.push(fabric);
        const zones = styledHair.hairZones && styledHair.hairColors
          ? await loadCroppedTexture(styledHair.hairZones, maps, () => retired).catch(() => null) : null;
        if (retired) return;
        const { scene: piece } = await loader.loadAsync(styledHair.model);
        if (retired) { release(piece); return; }
        const color = styledHair.fabricTint ? new THREE.Color().setRGB(...styledHair.fabricTint, THREE.SRGBColorSpace) : 0xffffff;
        const hairMesh = hairAsset?.includes("/hair/hair_");
        const material = new THREE.MeshStandardMaterial({ map: fabric.texture, color, roughness: hairMesh ? 0.8 : 0.52,
          ...(hairMesh ? { side: THREE.DoubleSide, alphaTest: 0.2, alphaToCoverage: true } : {}) });
        applyPortraitHairFinish(material, finish, zones, (styledHair.hairColors ?? [])
          .map(color => new THREE.Color().setRGB(...color, THREE.SRGBColorSpace)));
        applySurface(piece, material, new Set(), new Set(), null, material);
        headwear.add(piece);
      }
      let skinCutout: PortraitCroppedTexture | null = null;
      let eyewearNormal: (PortraitCroppedTexture & { masked: boolean }) | null = null;
      let eyeImplant: THREE.Group | null = null;
      const headMorphs = [...(sculpts ?? [])];
      for (const url of [glasses, mask]) {
        if (!url || retired) continue;
        let piece: THREE.Group | undefined;
        try {
          const response = await fetch(url);
          if (!response.ok) continue;
          const data = await response.json() as { model: string; diffuse: string | null; zones: string | null; normal?: string | null;
            maskSpecular?: string; maskReflection?: string;
            colors: [number, number, number, number][]; lensAreas?: number[]; opaqueLensAreas?: number[];
            skinCutout?: CroppedMapAsset; headDiffuse?: CroppedMapAsset; headZones?: CroppedMapAsset;
            headNormal?: CroppedMapAsset & { masked: boolean }; headMorphs?: string[]; headSurface?: boolean };
          const texture = async (url: string | null, color: boolean) => {
            if (!url || retired) return null;
            const map = await loadMap(url, color);
            if (retired) { map.texture.dispose(); map.bitmap.close(); return null; }
            maps.push(map);
            return map.texture;
          };
          const diffuse = await texture(data.diffuse, true);
          const zones = await texture(data.zones, false);
          const normal = url === mask ? await texture(data.normal ?? null, false).catch(() => null) : null;
          const specular = url === mask && diffuse && data.maskSpecular
            ? await texture(data.maskSpecular, false).catch(() => null) : null;
          if (url === mask && data.maskReflection) {
            const reflection = await loadDds(data.maskReflection).catch(() => null);
            if (reflection && (retired || reflection.mapping !== THREE.CubeReflectionMapping)) reflection.dispose();
            else maskReflection = reflection;
          }
          if (retired) return;
          piece = (await loader.loadAsync(data.model)).scene;
          if (!retired && sculpts?.length) await applyPortraitMorphs(piece, data.model.replace(/\.glb$/, ""), sculpts, () => retired);
          if (retired) { release(piece); return; }
          if (data.headSurface) eyeImplant = piece;
          else {
            const colors = data.colors.map(([r, g, b]) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace));
            const dyed = diffuse && zones && colors.length === 3;
            const frame = new THREE.MeshStandardMaterial({ map: diffuse, normalMap: normal,
              envMap: url === mask ? maskReflection : null,
              color: dyed ? 0xffffff : colors[0] ?? (diffuse ? 0xffffff : 0x343434),
              metalness: 0.35, roughness: 0.36 });
            if (dyed) applyOutfitPalette(frame, zones, colors);
            if (normal || specular) {
              const paletteShader = frame.onBeforeCompile;
              frame.onBeforeCompile = (shader, renderer) => {
                paletteShader.call(frame, shader, renderer);
                if (normal) shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>",
                  THREE.ShaderChunk.normal_fragment_maps.replace(
                    "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
                    "vec2 xy = texture2D( normalMap, vNormalMapUv ).ag * 2.0 - 1.0; vec3 mapN = vec3( xy, sqrt( max( 0.0, 1.0 - dot( xy, xy ) ) ) );"));
                if (specular) {
                  shader.uniforms.portraitMaskSpecular = { value: specular };
                  shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
                    #include <map_pars_fragment>
                    uniform sampler2D portraitMaskSpecular;
                  `).replace("#include <roughnessmap_fragment>", `
                    #include <roughnessmap_fragment>
                    vec4 maskFinish = texture2D(portraitMaskSpecular, vMapUv);
                    roughnessFactor *= 1.0 - maskFinish.a;
                  `).replace("#include <lights_physical_fragment>", `
                    #include <lights_physical_fragment>
                    material.specularColor *= maskFinish.rgb;
                  `);
                }
              };
              frame.customProgramCacheKey = () => `portrait-mask:${Boolean(dyed)}:${Boolean(normal)}:${Boolean(specular)}`;
            }
            const color = colors[2] ?? new THREE.Color(0x2b3037);
            const opaqueLens = Boolean(data.opaqueLensAreas?.length);
            const lensAreas = data.opaqueLensAreas ?? data.lensAreas;
            const lens = lensAreas?.length ? new THREE.MeshStandardMaterial({ color, transparent: !opaqueLens, side: THREE.DoubleSide,
              depthWrite: opaqueLens, opacity: opaqueLens ? 1 : 0.83 - 0.45 * Math.max(color.r, color.g, color.b), roughness: 0.22 }) : null;
            if (lens) lens.forceSinglePass = true;
            const originals = new Set<THREE.Material>();
            piece.traverse(node => {
              if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
              originals.add(node.material);
              node.material = lens && lensAreas?.includes(node.material.userData.index) ? lens : frame;
            });
            for (const material of originals) material.dispose();
          }
          headwear.add(piece);
          if (url === focus) focusAccessory = piece;
          if (data.skinCutout) skinCutout = await loadCroppedTexture(data.skinCutout, maps, () => retired).catch(() => null);
          for (const name of data.headMorphs ?? []) headMorphs.push({ name, weight: 1 });
          if (data.headDiffuse) {
            const layer = await loadColorLayer({ diffuse: data.headDiffuse.url, diffuseRect: data.headDiffuse.rect,
              ...(data.headZones && data.colors.length === 3 ? { zones: data.headZones.url, zonesRect: data.headZones.rect } : {}),
              colors: data.colors.map(([r, g, b]) => [r, g, b]) }, 1, null)
              .catch(() => null);
            if (layer) {
              faceLayers.push(["portraitEyewear", layer]);
              if (data.headNormal) {
                const normal = await loadCroppedTexture(data.headNormal, maps, () => retired).catch(() => null);
                if (normal) eyewearNormal = { ...normal, masked: data.headNormal.masked };
              }
            }
          }
        } catch {
          if (piece) release(piece);
        }
      }
      if (!retired && headMorphs.length) await applyPortraitMorphs(avatar, stem, headMorphs, () => retired);
      if (retired) return;
      const surface = new THREE.MeshStandardMaterial({ map: maps[0]!.texture, normalMap: maps[1]!.texture, roughness: 0.76 });
      const tint = skinUniforms;
      const skin = tint || headComplexion || faceLayers.length || implant || skinCutout || skinFinishes.length ? surface.clone() : surface;
      const packedHead = headLayers.some(layer => layer.name === "portraitHeadScar") ? packPortraitMaps(active, [
        ...headLayers.flatMap(({ finish }) => [finish.normal, finish.twist, finish.specular].flatMap(map => map ? [map.texture] : [])),
        ...faceLayers.flatMap(([, layer]) => [layer.diffuse, ...(layer.zones ? [layer.zones.texture] : [])]),
        ...skinFinishes.flatMap(([, layer]) => [layer.twist.texture, layer.specular.texture]),
      ]) : undefined;
      if (packedHead) tattooTextures.push(packedHead.texture);
      // The authored head normal packs tangent X in alpha and Y in green.
      // Read the two linear channels without premultiplying the PNG.
      const configure = (material: THREE.MeshStandardMaterial, skinLayer: SkinUniforms | null,
        layers: readonly [string, PortraitColorLayer][] = [], implantMaps: PortraitImplantMaps | null = null,
        finish: PortraitSurfaceFinish = {}, cutout: PortraitCroppedTexture | null = null) => {
        const eyeNormal = material === skin ? eyewearNormal : null;
        const nativeSkin = material === skin ? headComplexion : null;
        const skinFinishLayers = material === skin ? skinFinishes : [];
        const skinDrSkull = material === skin ? drSkull : null;
        const headSurfaceLayers = material === skin ? headLayers : [];
        const headTattoo = material === skin ? tattoo : null;
        material.onBeforeCompile = shader => {
          const layeredNormal = archetype ? `headNormal = mix(headNormal,
            texture2D( archetypeNormal, vNormalMapUv ).ag * 2.0 - 1.0, archetypeCoverage);` : "";
          if (archetype) {
            shader.uniforms.archetypeDiffuse = { value: archetype.diffuse };
            shader.uniforms.archetypeNormal = { value: archetype.normal };
            shader.uniforms.archetypeWeight = { value: archetype.weight };
            shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
              #include <map_pars_fragment>
              uniform sampler2D archetypeDiffuse;
              uniform sampler2D archetypeNormal;
              uniform float archetypeWeight;
            `).replace("#include <map_fragment>", `
              #include <map_fragment>
              vec4 archetypeColor = texture2D( archetypeDiffuse, vMapUv );
              float archetypeCoverage = clamp(archetypeColor.a * archetypeWeight, 0.0, 1.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, archetypeColor.rgb, archetypeCoverage);
            `);
          }
          if (skinLayer) {
            Object.assign(shader.uniforms, skinLayer);
            shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
              #include <map_pars_fragment>
              uniform sampler2D portraitSkinDetail;
              uniform sampler2D portraitSkinZone;
              uniform vec3 portraitSkinColors[3];
              uniform float portraitSkinStrength;
            `).replace("#include <color_fragment>", `
              vec4 skinDetail = texture2D( portraitSkinDetail, vMapUv );
              vec3 skinZone = texture2D( portraitSkinZone, vMapUv ).rgb;
              vec3 skinTint = (skinZone.r * portraitSkinColors[0] + skinZone.g * portraitSkinColors[1] +
                skinZone.b * portraitSkinColors[2]) / max(dot(skinZone, vec3(1.0)), 0.001);
              diffuseColor.rgb = mix(diffuseColor.rgb, skinDetail.rgb * skinTint,
                portraitSkinStrength * clamp(4.0 * skinDetail.a, 0.0, 0.85));
              #include <color_fragment>
            `);
          }
          if (nativeSkin) bindPortraitComplexion(shader, nativeSkin, complexionColors, "portraitComplexion");
          if (headTattoo) bindPortraitHeadTattoo(shader, headTattoo);
          if (implantMaps) compositePortraitImplant(shader, implantMaps);
          for (const [name, layer] of layers) compositePortraitColorLayer(shader, name, layer, false, undefined, "vMapUv", packedHead);
          compositePortraitScalpFinish(shader, finish);
          for (const [name, layer] of skinFinishLayers) bindPortraitSkinFinish(shader, layer, name, packedHead);
          if (skinDrSkull) bindPortraitDrSkullFinish(shader, skinDrSkull);
          for (const layer of headSurfaceLayers) bindPortraitAugmentationFinish(shader, layer.finish, "vMapUv", layer.name, packedHead);
          if (eyeNormal) {
            shader.uniforms.portraitEyewearNormal = { value: eyeNormal.texture };
            shader.uniforms.portraitEyewearNormalRect = { value: eyeNormal.rect };
            shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
              #include <map_pars_fragment>
              uniform sampler2D portraitEyewearNormal;
              uniform vec4 portraitEyewearNormalRect;
            `);
          }
          if (cutout) {
            shader.uniforms.portraitSkinCutout = { value: cutout.texture };
            shader.uniforms.portraitSkinCutoutRect = { value: cutout.rect };
            shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", `
              #include <map_pars_fragment>
              uniform sampler2D portraitSkinCutout;
              uniform vec4 portraitSkinCutoutRect;
            `).replace("#include <alphatest_fragment>", `
              #include <alphatest_fragment>
              vec2 cutoutUV = (vMapUv - portraitSkinCutoutRect.xy) / portraitSkinCutoutRect.zw;
              if (all(greaterThanEqual(cutoutUV, vec2(0.0))) && all(lessThanEqual(cutoutUV, vec2(1.0))) &&
                  texture2D(portraitSkinCutout, cutoutUV).a >= 0.5) discard;
            `);
          }
          shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>",
            THREE.ShaderChunk.normal_fragment_maps.replace(
              "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
              `vec2 headNormal = texture2D( normalMap, vNormalMapUv ).ag * 2.0 - 1.0;
               ${layeredNormal}
               ${implantMaps ? `vec3 implantNormal = samplePortraitImplant(portraitImplantNormal, portraitImplantNormalRect, vNormalMapUv).rgb;
               headNormal = mix(headNormal, implantNormal.rg * 2.0 - 1.0, implantNormal.b);` : ""}
               ${finish.Normal ? `vec2 scalpNormalUv = (vNormalMapUv - portraitScalpNormalRect.xy) / portraitScalpNormalRect.zw;
               vec2 scalpNormalInside = step(vec2(0.0), scalpNormalUv) * step(scalpNormalUv, vec2(1.0));
               vec2 scalpNormal = texture2D(portraitScalpNormal, scalpNormalUv).ag * 2.0 - 1.0;
               headNormal = mix(headNormal, scalpNormal, portraitScalpHairMask * scalpNormalInside.x * scalpNormalInside.y);` : ""}
               ${skinDrSkull ? `float drSkullNormalInside;
               vec2 drSkullNormal = samplePortraitDrSkull(portraitDrSkullNormal, portraitDrSkullNormalRect,
                 vNormalMapUv, drSkullNormalInside).ag * 2.0 - 1.0;
               headNormal = mix(headNormal, drSkullNormal, portraitDrSkullMask * drSkullNormalInside);` : ""}
               ${headSurfaceLayers.filter(({ finish }) => finish.normal || finish.twist).map(({ name }) => {
                 const suffix = name[0]!.toUpperCase() + name.slice(1);
                 return `headNormal = apply${suffix}Normal(headNormal, vNormalMapUv, ${name}Mask, 1.0);`;
               }).join("\n")}
               ${skinFinishLayers.map(([name]) => `headNormal = clamp(headNormal + ${name}NormalDelta(vNormalMapUv), -1.0, 1.0);`).join("\n")}
               ${eyeNormal ? `vec2 eyeNormalUv = (vNormalMapUv - portraitEyewearNormalRect.xy) / portraitEyewearNormalRect.zw;
               vec2 eyeNormalInside = step(vec2(0.0), eyeNormalUv) * step(eyeNormalUv, vec2(1.0));
               vec4 eyeNormalSample = texture2D(portraitEyewearNormal, eyeNormalUv);
               headNormal = mix(headNormal, eyeNormalSample.${eyeNormal.masked ? "rg" : "ag"} * 2.0 - 1.0,
                 ${eyeNormal.masked ? "eyeNormalSample.b" : "portraitEyewearMask"} * eyeNormalInside.x * eyeNormalInside.y);` : ""}
               vec3 mapN = vec3( headNormal, sqrt( max( 0.0, 1.0 - dot( headNormal, headNormal ) ) ) );`,
            ));
        };
        material.customProgramCacheKey = () => `portrait:${Boolean(archetype)}:${Boolean(skinLayer)}:${Boolean(nativeSkin)}:${Boolean(nativeSkin?.specular)}:${Boolean(implantMaps)}:${Boolean(finish.Normal)}:${Boolean(finish.Specular)}:${Boolean(cutout)}:${skinFinishLayers.map(([name]) => name).join(",")}:${Boolean(skinDrSkull)}:${headTattoo ? (headTattoo.mask ? "tattoo-mask" : "tattoo") : ""}:${headSurfaceLayers.map(layer => `${layer.name}/${augmentationFinishKey(layer.finish)}`).join(",")}:${eyeNormal ? (eyeNormal.masked ? "masked" : "normal") : ""}:${layers.map(([name, layer]) => `${name}/${Boolean(layer.zones)}/${layer.gloss !== null}`).join(",")}`;
      };
      configure(surface, null);
      if (skin !== surface) configure(skin, tint, faceLayers, implant, scalpFinish, skinCutout);
      applySurface(avatar, surface, new Set(transparent), new Set(eyelashMeshes), eyelashes, skin);
      if (eyeImplant) applySurface(eyeImplant, skin, new Set(), new Set(), null, skin);
      if (skinCutout) {
        const tearducts = surface.clone();
        configure(tearducts, null, [], null, {}, skinCutout);
        let attached = false;
        avatar.traverse(node => {
          if (node instanceof THREE.Mesh && /^Tearducts_GeoShape(?:_\d+)?$/i.test(node.name)) {
            node.material = tearducts;
            attached = true;
          }
        });
        if (!attached) tearducts.dispose();
      }
      if (irisLayer) {
        const eyes = surface.clone();
        configure(eyes, null, [["portraitIris", irisLayer]]);
        let attached = false;
        avatar.traverse(node => {
          if (node instanceof THREE.Mesh && /^eyeball/i.test(node.name)) { node.material = eyes; attached = true; }
        });
        if (!attached) eyes.dispose();
      }
      if (bloodline && (brows || eyelashes)) {
        const browStem = `${stem}-${bloodline}.brows`;
        try {
          const { scene: overlay } = await loader.loadAsync(browStem + ".glb");
          if (!retired && headMorphs.length) await applyPortraitMorphs(overlay, browStem, headMorphs, () => retired);
          if (retired) { release(overlay); return; }
          // The bloodline head supplies this mesh. Its native transparent area uses the eyelash effect.
          let finish: THREE.Material | null = eyelashes;
          if (brows) {
            const { name, layer, linked } = brows;
            const tinted = new THREE.MeshStandardMaterial({ map: layer.diffuse, transparent: true, side: THREE.DoubleSide, depthWrite: false });
            tinted.forceSinglePass = true;
            tinted.onBeforeCompile = shader => {
              shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", "");
              compositePortraitColorLayer(shader, name, layer, true);
            };
            tinted.customProgramCacheKey = () => `portrait-brows:${name}`;
            finish = tinted;
            const primary = layer.colors[0];
            if (primary && linked) beardTints.push({ color: primary, baseline: primary.clone() });
          }
          if (finish) applySurface(overlay, finish, new Set(), new Set(), null, finish);
          avatar.add(overlay);
        } catch {
          // Some bloodlines may not have a brow overlay in the client installation.
        }
      }
      for (const url of jewelry ?? []) {
        if (retired) return;
        try {
          const response = await fetch(url);
          if (!response.ok) continue;
          const data = await response.json() as { model: string; surface?: [number, number, number] };
          const { scene: piece } = await loader.loadAsync(data.model);
          if (!retired && sculpts?.length) await applyPortraitMorphs(piece, data.model.replace(/\.glb$/, ""), sculpts, () => retired);
          if (retired) { release(piece); return; }
          const color = data.surface ? new THREE.Color().setRGB(...data.surface) : 0xc6c4bd;
          const finish = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.28 });
          applySurface(piece, finish, new Set(), new Set(), null, finish);
          avatar.add(piece);
          if (url === focus) focusAccessory = piece;
        } catch {
          // A saved piece may have no single skinned model in this installation.
        }
      }
      avatar.add(headwear);
      scene.add(avatar);
      updateApparelShadow(avatar);
      portraitHeadGroup = avatar;
      avatar.updateMatrixWorld(true);
      facialHairTints = beardTints;
      headBounds = new THREE.Box3().setFromObject(avatar, true);
      if (focusAccessory) {
        const bounds = new THREE.Box3().setFromObject(focusAccessory, true);
        if (!bounds.isEmpty()) accessoryBounds = bounds;
      }
    })().catch(() => {
      if (!retired) display = "unavailable";
    });
    return () => {
      retired = true;
      if (head) {
        if (portraitHeadGroup === head) portraitHeadGroup = null;
        scene.remove(head);
        release(head);
        updateApparelShadow();
      } else eyelashes?.dispose();
      if (!headwear.parent) release(headwear);
      eyelashTexture?.dispose();
      maskReflection?.dispose();
      for (const texture of tattooTextures) texture.dispose();
      for (const map of maps) {
        map.texture.dispose();
        map.bitmap.close();
      }
    };
  });

  $effect(() => {
    const item = apparelPreviewTypeID;
    if (item === undefined || item === enteredApparelTypeID || !fullBodyBounds || outfitDisplay !== "ready") return;
    enteredApparelTypeID = item;
    drag = null;
    pan = 0;
    previewPanEye = null;
    const started = performance.now();
    function animate(now: number): void {
      const elapsed = now - started;
      const progress = THREE.MathUtils.smoothstep(elapsed, 0, 2000);
      // PreviewContainer.AnimEntry, with the native camera's Z axis mirrored.
      yaw = Math.PI * THREE.MathUtils.lerp(0.1, 0.25, progress);
      pitch = THREE.MathUtils.lerp(0, 0.3, progress) - previewElevation;
      previewZoom = THREE.MathUtils.lerp(1, 0.6, progress) ** (1 / previewZoomPower);
      apparelEntryFrame = elapsed < 2000 ? requestAnimationFrame(animate) : 0;
    }
    animate(started);
    return stopApparelEntry;
  });
</script>

<canvas bind:this={canvas} class:full-body={Boolean(outfit)} class:vertical-pan={previewVerticalPanCursor}
  data-portrait-head={display} data-backdrop-state={backdropUrl ? backdropDisplay : undefined}
  data-portrait-hair={visibleHairstyle ? hairDisplay : undefined}
  data-portrait-outfit={outfit ? outfitDisplay : undefined}
  onpointerdown={startDrag} onpointermove={moveDrag} onpointerup={endDrag} onlostpointercapture={endDrag}
  oncontextmenu={event => { if (outfit) event.preventDefault(); }}
  hidden={display !== "ready" || (Boolean(outfit) && outfitDisplay !== "ready") || previewIdleLoading ||
    (Boolean(backdropUrl) && backdropDisplay === "loading")} role="img"
  aria-label={orbit ? "Pilot portrait" : outfit ? "Full-body character preview" : (model === "female" ? "Female base head" : "Male base head") + (backdropUrl ? " with selected backdrop" : "")}></canvas>
{#if outfit && (display !== "ready" || outfitDisplay !== "ready" || previewIdleLoading)}
  <p role="status">{display === "unavailable" || outfitDisplay === "unavailable" ? "This character preview could not be displayed." : "Loading character preview…"}</p>
{:else if display !== "ready"}
  <p role="status">{display === "loading" ? "Loading base head…" : "This base head could not be displayed."}</p>
{:else if backdropUrl && backdropDisplay !== "ready"}
  <p role="status">{backdropDisplay === "loading" ? "Loading backdrop…" : "This backdrop could not be displayed."}</p>
{:else if visibleHairstyle && hairDisplay !== "ready"}
  <p role="status">{hairDisplay === "loading" ? "Loading hairstyle…" : "This hairstyle could not be displayed."}</p>
{/if}

<style>
  canvas { width: 100%; aspect-ratio: 1; object-fit: contain; }
  canvas.full-body { height: 100%; aspect-ratio: auto; cursor: grab; touch-action: none; }
  canvas.full-body:active { cursor: grabbing; }
  canvas.full-body.vertical-pan { cursor: ns-resize; }
  p { margin: auto; color: #a8bbb6; }
</style>
