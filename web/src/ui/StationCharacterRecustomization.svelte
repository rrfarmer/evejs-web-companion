<script lang="ts">
  import { onMount } from "svelte";
  import { isFlightPage } from "../app/pageRoute.ts";
  const fly = isFlightPage();
  import { dockedApparelSlots, dockedBodyDetailSlots, portraitApparelSlots, portraitPiercingSlots, readCapturePortrait, supportedSculptRegions,
    type BodySculptSliders, type DockedApparelSlot, type PortraitApparel, type PortraitHairTints, type PortraitMakeup,
    type DockedBodyDetailEdits, type PortraitMakeupSelection, type PortraitSculptEdit } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { CharacterSummary } from "../store/types.ts";
  import { plainText } from "../bridge/clientWords.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import OwnerPicture from "./OwnerPicture.svelte";
  import { portraitDefaultPath, portraitPublished, portraitUrl } from "./ownerImages.ts";
  import PortraitBackdrop from "./PortraitBackdrop.svelte";
  import PortraitBaseHead from "./PortraitBaseHead.svelte";
  import PortraitLightingControls from "./PortraitLightingControls.svelte";
  import AppearanceSetup from "./AppearanceSetup.svelte";
  import { lightsFor, turnPortrait } from "../app/creationPortrait.ts";

  let { store, flow, registerBeforeClose, onModelSaved }: { store: ClientStore; flow: AppFlow;
    onModelSaved: () => void;
    registerBeforeClose?: (guard: () => Promise<boolean>) => () => void;
  } = $props();
  const station = $derived(store.station);
  const characters = $derived(store.character);
  const words = $derived(store.words);
  const imageServer = $derived(flow.imageServer);
  const characterID = $derived($station.online?.characterID ?? null);
  const pilot = $derived($characters.characters.find(character => character.characterID === characterID));
  // The old hair, clothing and complexion belong to this model until the editor remounts.
  let changingModel = $state.raw<CharacterSummary | undefined>();
  const gender = $derived((changingModel ?? pilot)?.gender);
  const pilotHead = $derived(gender === 0 ? "female" : gender === 1 ? "male" : null);
  let currentImage = $state<string | null>(null);
  const imageUrl = $derived(characterID === null ? null : portraitUrl($imageServer, characterID, 256));
  const urls = $derived([
    ...(currentImage ? [currentImage] : []),
    ...(imageUrl ? [imageUrl] : []),
    clientTexture(portraitDefaultPath(256)),
  ]);
  let options = $state.raw<Awaited<ReturnType<AppFlow["readDockedPortraitOptions"]>> | null>(null);
  let selected = $state<number | undefined>();
  let fieldOfView = $state(0.3);
  let yaw = $state(0);
  let pitch = $state(0);
  let rise = $state(0);
  let lightID = $state(0);
  let lightColorID = $state(0);
  let lightIntensity = $state(0.5);
  const panels = ["Camera", "Hair", "Face", "Clothing", "Sculpt"] as const;
  let panel = $state<typeof panels[number]>("Camera");
  let skinToneID = $state(0);
  let complexionID = $state(0);
  let hairID = $state(0);
  let primaryID = $state(0);
  let secondaryID = $state(0);
  let hairDarkness = $state<number | null>(null);
  let beardID = $state(0);
  let eyebrowsID = $state(0);
  let eyeStyleID = $state(0);
  let eyeColorID = $state(0);
  const skinDetailLabels = { aging: "Aging", freckles: "Freckles", scarring: "Scarring" };
  const skinDetailKinds = ["aging", "freckles", "scarring"] as const;
  type SkinDetailKind = typeof skinDetailKinds[number];
  const skinDetailDraft = $state({ aging: 0, freckles: 0, scarring: 0 });
  let headScarID = $state(0);
  const makeupKinds = ["eyeshadow", "blush", "eyeliner", "lipstick", "headTattoo"] as const;
  type MakeupKind = typeof makeupKinds[number];
  const noMakeup = () => ({ styleID: 0, colorID: 0, secondaryID: 0, weight: 0, gloss: 0 });
  const makeupDraft = $state({ eyeshadow: noMakeup(), blush: noMakeup(), eyeliner: noMakeup(), lipstick: noMakeup(), headTattoo: noMakeup() });
  const makeupLabels = {
    eyeshadow: { female: "Eye Shadow", male: "Eye Details", label: "Eye shadow" },
    blush: { female: "Blush", male: "Cheek Color", label: "Cheek" },
    eyeliner: { female: "Eyeliner", male: "Lash Thickness", label: "Eyeliner" },
    lipstick: { female: "Lipstick", male: "Lip Tone", label: "Lip" },
    headTattoo: { female: "Head tattoo", male: "Head tattoo", label: "Tattoo" },
  };
  let faceRegionID = $state(0);
  let faceEdits = $state.raw<Record<string, PortraitSculptEdit>>({});
  let bodyRegionEdits = $state.raw<Record<string, PortraitSculptEdit>>({});
  let bodyRegionID = $state(0);
  let outfitCatalog = $state.raw<{ key: string; names: ReadonlySet<string> } | null>(null);
  let bodyEdits = $state.raw<Partial<BodySculptSliders>>({});
  let selection = $state(Object.fromEntries(dockedApparelSlots.map(slot => [slot, 0])) as Record<DockedApparelSlot, number>);
  let robeHood = $state(0);
  let waistTuck = $state(0);
  let bootTuck = $state(0);
  const bodyDetailLabels = {
    leftProsthetic: { name: "Left Arm", key: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Prosthetics/ArmLeft" },
    rightProsthetic: { name: "Right Arm", key: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Prosthetics/ArmRight" },
    faceAugmentation: { name: "Face", key: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Augmentations/Face" },
    bodyAugmentation: { name: "Body", key: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Augmentations/Body" },
    leftArmTattoo: { name: "Left arm tattoo", key: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Tattoos/ArmLeft" },
    rightArmTattoo: { name: "Right arm tattoo", key: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Tattoos/ArmRight" },
  };
  const bodyDetailDraft = $state({ leftProsthetic: 0, rightProsthetic: 0, faceAugmentation: 0, bodyAugmentation: 0,
    leftArmTattoo: 0, rightArmTattoo: 0 });
  const slotLabels = { outer: "Outerwear", topouter: "Overshirt", topmiddle: "Shirt", bottomouter: "Legwear", feet: "Footwear",
    bottommiddle: "Bottom, extra", "accessories/glasses": "Eyewear", "accessories/masks": "Masks",
    "accessories/earslow": "Lower ear piercing", "accessories/earshigh": "Upper ear piercing",
    "accessories/nose": "Nose piercing", "accessories/nostril": "Nostril piercing",
    "accessories/brow": "Brow piercing", "accessories/lips": "Lip piercing", "accessories/chin": "Chin piercing" };
  const optionalApparelSlots = ["outer", "topouter", "bottommiddle", "accessories/glasses", "accessories/masks", ...portraitPiercingSlots] as const;
  const clothingSlots = portraitApparelSlots.filter(slot => !portraitPiercingSlots.some(piercing => piercing === slot));
  let showOutfit = $state(false);
  let preview = $state<"backdrop" | "female" | "male">("backdrop");
  let failed = $state(false);
  let saving = $state(false);
  let publishing = $state(false);
  let portraitView = $state<ReturnType<typeof PortraitBaseHead>>();
  const cameraReady = $derived(Boolean(portraitView?.readPortraitFrame()));
  let saveStatus = $state("");
  const undoHistoryLabel = "UI/Login/CharacterCreation/UndoHistory";
  let appearanceHistory = $state.raw<readonly ReturnType<typeof readDraft>[]>([]);
  let historyIndex = $state(0);
  const backdrop = $derived(options?.backgrounds.find(entry => entry.id === selected));
  const url = $derived(backdrop ? `/client-res/portrait-background/${backdrop.id}` : "");
  const initial = $derived(options?.state === 2);
  const resculpt = $derived(options?.state === 1);
  const firstPortrait = $derived(initial || (fly && options?.state === 0 && options.backgroundID === null));
  const canEditBaseSkin = $derived(initial || resculpt || Boolean(options?.starter));
  const activations = $derived(flow.resculptActivated);
  let observed = $state.raw<{ characterID: number } | null>(null);

  // The inventory may be open beside this window. Preserve unsaved camera, outfit and face edits.
  $effect(() => {
    const notice = $activations;
    if (!notice || notice === observed || notice.characterID !== characterID || !options || busy) return;
    observed = notice;
    if (resculpt) return;
    void flow.readDockedPortraitOptions().then(data => {
      if (notice.characterID !== characterID || !options || data.state !== 1) return;
      options = { ...options, state: data.state, faceSculpts: data.faceSculpts,
        bodyRegions: data.bodyRegions, bodySculpt: data.bodySculpt };
      faceRegionID = data.faceSculpts[0]?.id ?? 0;
    }).catch(() => { saveStatus = "Reopen Character Recustomization to load the resculpt controls."; });
  });
  const faceRegion = $derived(options?.faceSculpts.find(region => region.id === faceRegionID));
  const faceSculpts = $derived(Object.values(faceEdits));
  const bodySculpts = $derived(Object.values(bodyRegionEdits));
  const morphs = $derived.by(() => {
    if (!options) return [];
    if (!faceSculpts.length && !bodySculpts.length && !Object.keys(bodyEdits).length) return options.morphs;
    const result = new Map(options.morphs.map(morph => [morph.name, morph]));
    for (const edit of [...faceSculpts, ...bodySculpts]) {
      const region = options.faceSculpts.find(region => region.id === edit.locationID);
      const body = !region;
      const axis = (region ?? options.bodyRegions.find(region => region.id === edit.locationID))?.axes.find(axis => axis.axis === edit.axis);
      if (!axis) continue;
      result.delete(axis.negative);
      result.delete(axis.positive);
      if (edit.value !== 0) {
        const name = edit.value < 0 ? axis.negative : axis.positive;
        result.set(name, { name, weight: Math.abs(edit.value), ...(body ? { body: true } : {}) });
      }
    }
    const limits = options.bodySculpt?.limits;
    if (limits) {
      const setBodyMorph = (name: string, weight: number) => {
        if (weight > 0) result.set(name, { name, weight, body: true });
        else result.delete(name);
      };
      if (bodyEdits.weight !== undefined) {
        setBodyMorph("thinshape", Math.max(0, 1 - 2 * bodyEdits.weight) * limits.thin);
        setBodyMorph("fatshape", Math.max(0, 2 * bodyEdits.weight - 1) * limits.fat);
      }
      if (bodyEdits.muscularity !== undefined) setBodyMorph("muscularshape", bodyEdits.muscularity * limits.muscular);
    }
    return [...result.values()];
  });
  const faceAxisLabels = ["Vertical", "Horizontal", "Depth"];
  const faceRegionLabel = (prefix: string) => prefix.replace(/_/g, " ").replace(/^./, letter => letter.toUpperCase());
  const faceEditKey = (locationID: number, axis: number) => `${locationID}:${axis}`;
  function editRegion(body: boolean, locationID: number, axis: number, value: number, saved: number): void {
    const key = faceEditKey(locationID, axis);
    const next = { ...(body ? bodyRegionEdits : faceEdits) };
    if (value === saved) delete next[key];
    else next[key] = { locationID, axis, value };
    if (body) bodyRegionEdits = next;
    else faceEdits = next;
    saveStatus = "";
  }
  function editBody(slider: keyof BodySculptSliders, value: number, saved: number): void {
    const next = { ...bodyEdits };
    if (value === saved) delete next[slider];
    else next[slider] = value;
    bodyEdits = next;
    showOutfit = true;
    saveStatus = "";
  }
  const canPublish = $derived(options?.state === 0 && options.backgroundID !== null);
  const canSave = $derived(canPublish || ((firstPortrait || resculpt) && pilotHead !== null));
  const needsFrame = $derived(firstPortrait || (resculpt && !options?.framing));
  const moved = $derived(yaw !== 0 || pitch !== 0 || rise !== 0);
  const reviewPortrait = $derived((needsFrame || moved) && showOutfit && Boolean(outfit));
  const previewFrame = $derived(options?.framing ? turnPortrait(options.framing, yaw, pitch, rise / 100) : null);
  const lighting = $derived({ lightID, lightColorID, lightIntensity });
  const studioLights = $derived(options && lightsFor(options.scenes, lighting));
  const lightsChanged = $derived(Boolean(options && studioLights && (
    options.lighting ? lightID !== options.lighting.lightID || lightColorID !== options.lighting.lightColorID ||
      lightIntensity !== options.lighting.lightIntensity :
      firstPortrait || lightID !== options.scenes.lights[0]?.id || lightColorID !== options.scenes.lightColors[0]?.id ||
      lightIntensity !== 0.5)));
  const zoomChanged = $derived(Boolean(pilotHead && options?.framing && fieldOfView !== options.framing.fieldOfView));
  const skinTone = $derived(options?.skinTones.find(tone => tone.id === skinToneID));
  const complexion = $derived(options?.complexions.find(tone => tone.id === complexionID));
  const complexionChanged = $derived(Boolean(complexion && complexionID !== options?.complexionID));
  const hasSkinTones = $derived(Boolean(pilotHead && options?.skinTones.length));
  const skinChanged = $derived(hasSkinTones && skinToneID !== options?.skinToneID);
  const chosenHair = $derived(options?.hairstyles.find(style => style.id === hairID));
  const hairChanged = $derived(Boolean(options?.hairstyles.length && hairID !== options.hairID));
  const hairColorChanged = $derived(Boolean(options && (options.hairColor.primaryID !== primaryID || options.hairColor.secondaryID !== secondaryID)));
  const primary = $derived(options?.hairColors.primary.find(color => color.id === primaryID));
  const secondary = $derived(options?.hairColors.secondary.find(color => color.id === secondaryID));
  const hairTints = $derived<PortraitHairTints | undefined>(primary || secondary
    ? { primary: primary?.colors[0], secondary: secondary && [secondary.colors[1], secondary.colors[2]] } : undefined);
  const acceptsHairColor = $derived(Boolean(chosenHair && !chosenHair.style.startsWith("hair_implant_")));
  const hairDarknessChanged = $derived(hairDarkness !== null && hairDarkness !== options?.hairDarkness);
  const beardStyle = $derived(beardID === 0 ? null
    : options?.beards.find(style => style.id === beardID)?.style ?? options?.beardStyle);
  const beardChanged = $derived(Boolean(options?.beards.length && beardID !== options.beardID));
  const eyebrowStyle = $derived(options?.eyebrows?.styles.find(style => style.id === eyebrowsID));
  const eyebrowsChanged = $derived(Boolean(options?.eyebrows && eyebrowsID !== options.eyebrows.styleID));
  const facialHairScale = $derived(hairDarkness === null ? undefined : 0.2 + 0.8 * hairDarkness);
  const hairPalette = $derived(`hair_${primary?.key ?? "default"}${secondary ? `~${secondary.key}` : ""}`);
  const eyebrowLayer = $derived.by<PortraitMakeup | null>(() => {
    const saved = options?.eyebrowsLayer ?? null;
    if (!eyebrowsID) return null;
    if (!eyebrowStyle || (!eyebrowsChanged && saved && !saved.asset.includes("/hair_") &&
        !hairChanged && !hairColorChanged && !hairDarknessChanged)) return saved;
    return { asset: acceptsHairColor ? eyebrowStyle.asset.replace(/default\.json$/, `${hairPalette}.json`) : eyebrowStyle.asset,
      weight: 1, gloss: null };
  });
  const facialHair = $derived.by<readonly PortraitMakeup[] | undefined>(() => {
    if (!pilotHead) return;
    const root = `/client-assets/portrait-head/${pilotHead}/makeup`;
    const layers: PortraitMakeup[] = [];
    if (eyebrowLayer) layers.push(eyebrowLayer);
    if (pilotHead === "male" && beardStyle) {
      const painted = beardStyle.startsWith("beard_");
      layers.push({ asset: `${root}/beard/${painted ? "stubble" : beardStyle}/default.json`, weight: 1, gloss: null });
      if (painted) layers.push({ asset: `${root}/beard/${beardStyle}/${hairPalette}.json`, weight: 1, gloss: null });
    }
    return layers.length ? layers : undefined;
  });
  const eyebrowsLabel = "UI/Login/CharacterCreation/AssetMenu/EyebrowsColor";
  const eyebrowStyleLabel = "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Eyebrows";
  const facialHairLabel = "UI/Login/CharacterCreation/AssetMenu/FacialHairColor";
  const beardLabel = "UI/Login/CharacterCreation/AssetMenu/ModifierNames/FacialHair";
  const bodyLabels = {
    weight: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Weight",
    muscularity: "UI/Login/CharacterCreation/AssetMenu/ModifierNames/Muscularity",
  };
  const darknessLabel = $derived(pilotHead === "female"
    ? plainText($words.templates[eyebrowsLabel] ?? "") || "Eyebrows Color"
    : plainText($words.templates[facialHairLabel] ?? "") || "Facial Hair Color");
  const coveredSlots = $derived(new Set(dockedApparelSlots.flatMap(slot => {
    const group = options?.clothing?.slots[slot];
    const chosen = selection[slot];
    return chosen && group ? (chosen === group.id ? group.covers : group.choices.find(row => row.id === chosen)?.covers ?? []) : [];
  })));
  const apparelChoices = $derived(dockedApparelSlots.flatMap(slot => {
    const group = options?.clothing?.slots[slot];
    const optional = optionalApparelSlots.some(optionalSlot => optionalSlot === slot) ||
      ((slot === "bottomouter" || slot === "feet") && coveredSlots.has(slot));
    return group && (group.choices.length || (optional && group.id))
      ? [{ slot, group, optional, choice: group.choices.find(row => row.id === selection[slot]) }] : [];
  }));
  const apparelIDs = $derived(Object.fromEntries(apparelChoices.flatMap(({ slot, group, choice }) => {
    const id = selection[slot] === 0 ? 0 : choice?.id;
    return id !== undefined && id !== group.id ? [[slot, id]] : [];
  })));
  function selectedLayers(slots: readonly (keyof PortraitApparel)[]): PortraitApparel {
    const clothing = options?.clothing;
    return Object.fromEntries(slots.flatMap(slot => {
      const id = selection[slot];
      const group = clothing?.slots[slot];
      const asset = group?.choices.find(choice => choice.id === id)?.asset
        ?? (id === group?.id ? clothing?.apparel[slot] : undefined);
      return id && asset ? [[slot, asset]] : [];
    }));
  }
  const apparel = $derived(selectedLayers(clothingSlots));
  const piercingApparel = $derived(selectedLayers(portraitPiercingSlots));
  const piercings = $derived(Object.values(piercingApparel));
  const jacket = $derived(selection.outer === 0 ? null
    : apparelChoices.find(({ slot }) => slot === "outer")?.choice?.asset ?? options?.clothing?.outfit);
  const coveredHood = $derived(Boolean(jacket?.startsWith("/client-assets/portrait-outfit/male/robeam01/")));
  const adjustableHood = $derived(coveredHood || Boolean(jacket?.startsWith("/client-assets/portrait-outfit/female/robef01/")));
  const hoodChanged = $derived(adjustableHood && robeHood !== (options?.clothing?.robeHood ?? 0));
  const outfit = $derived(jacket ?? apparel.topouter ?? apparel.topmiddle);
  const legwearCanTuck = $derived(Boolean(apparelChoices.find(({ slot }) => slot === "bottomouter")?.choice?.canTuck ??
    (selection.bottomouter === options?.clothing?.slots.bottomouter.id && options?.clothing?.canTuck)));
  const adjustableWaist = $derived(legwearCanTuck && Boolean(apparel.topmiddle || apparel.topouter));
  const waistChanged = $derived(adjustableWaist && waistTuck !== (options?.clothing?.waistTuck ?? 0));
  const legwearCanBootTuck = $derived(Boolean(apparelChoices.find(({ slot }) => slot === "bottomouter")?.choice?.canBootTuck ??
    (selection.bottomouter === options?.clothing?.slots.bottomouter.id && options?.clothing?.canBootTuck)));
  const adjustableBoot = $derived(legwearCanBootTuck && Boolean(apparel.feet));
  const bootChanged = $derived(adjustableBoot && bootTuck !== (options?.clothing?.bootTuck ?? 0));
  const outfitCatalogKey = $derived(JSON.stringify([outfit, apparel, robeHood, adjustableWaist ? waistTuck : 0, bootTuck]));
  const bodyRegions = $derived(outfitCatalog?.key === outfitCatalogKey && options
    ? supportedSculptRegions(options.bodyRegions, outfitCatalog.names) : []);
  const bodyRegion = $derived(bodyRegions.find(region => region.id === bodyRegionID) ?? bodyRegions[0]);
  const eyeStyle = $derived(options?.eyes?.styles.find(style => style.id === eyeStyleID));
  const eyePalette = $derived(eyeStyle?.palettes.find(palette => palette.id === eyeColorID));
  const iris = $derived(eyePalette?.asset ?? options?.iris ?? undefined);
  const eyesChanged = $derived(Boolean(eyePalette && (eyeStyleID !== options?.eyes?.styleID || eyeColorID !== options?.eyes?.colorID)));
  const makeupControls = $derived(makeupKinds.map(kind => {
    const { styleID, colorID, secondaryID, weight, gloss } = makeupDraft[kind];
    const saved = options?.[kind];
    const style = saved?.styles.find(choice => choice.id === styleID);
    const palette = style?.palettes.find(choice => choice.id === colorID);
    const secondary = style?.secondaryPalettes.find(choice => choice.id === secondaryID);
    const canEdit = Boolean(palette && (!secondaryID || secondary) && (kind !== "headTattoo" || palette.tattooPalette));
    const hasGloss = kind === "lipstick";
    const layer: PortraitMakeup | null = styleID === 0 || weight === 0 ? null : canEdit && palette
      ? { asset: secondary ? palette.asset.replace(/\.json$/, `~${secondary.key}.json`) : palette.asset,
        weight, gloss: hasGloss || kind === "headTattoo" ? gloss : null, tattooPalette: palette.tattooPalette }
      : options?.[`${kind}Layer`] ?? null;
    const changed = Boolean(saved && (styleID === 0 || canEdit) && (styleID !== saved.styleID || colorID !== saved.colorID ||
      secondaryID !== (saved.secondaryID ?? 0) || weight !== saved.weight || gloss !== saved.gloss));
    const labels = makeupLabels[kind];
    return { kind, saved, style, palette, secondary, layer, canEdit, hasGloss, changed,
      title: labels[pilotHead ?? "female"], label: pilotHead === "male" && kind === "eyeliner" ? "Lash"
        : pilotHead === "male" && kind === "eyeshadow" ? "Eye detail" : labels.label };
  }));
  const skinDetails = $derived(skinDetailKinds.map(kind => {
    const saved = options?.[kind];
    const styles = saved?.styles ?? [];
    const id = skinDetailDraft[kind];
    const index = styles.findIndex(style => style.id === id);
    const layer: PortraitMakeup | null = id === 0 ? null : index >= 0
      ? { asset: styles[index].asset, weight: 1, gloss: null } : options?.[`${kind}Layer`] ?? null;
    return { kind, styles, id, index, layer, changed: Boolean(saved && id !== saved.styleID) };
  }));
  const headScarChoice = $derived(options?.headScar?.styles.find(style => style.id === headScarID));
  const headScarChanged = $derived(Boolean(options?.headScar && headScarID !== options.headScar.styleID));
  const headScarLayer: PortraitMakeup | null = $derived(headScarChoice
    ? { asset: headScarChoice.asset, weight: 1, gloss: null }
    : headScarChanged ? null : options?.headScarLayer ?? null);
  const bodyDetails = $derived(dockedBodyDetailSlots.map(slot => {
    const saved = options?.clothing?.bodyDetails[slot];
    const id = bodyDetailDraft[slot];
    const changed = Boolean(saved && id !== saved.id);
    const asset = saved?.choices.find(choice => choice.id === id)?.asset ?? (!changed ? saved?.asset ?? null : null);
    const sleeve = slot === "leftArmTattoo" || slot === "rightArmTattoo";
    const label = bodyDetailLabels[slot];
    return { slot, saved, id, asset, changed, label, sleeve, accessibleName: sleeve ? label.name : `${label.name} augmentation` };
  }));
  const makeup = $derived([
    ...(facialHair ?? []), ...skinDetails.flatMap(({ layer }) => layer ? [layer] : []),
    ...(headScarLayer ? [headScarLayer] : []),
    ...makeupControls.flatMap(({ layer }) => layer ? [layer] : []),
    ...bodyDetails.flatMap(({ asset }) => asset ? [{ asset, weight: 1, gloss: null }] : []),
  ]);
  function chooseMakeupStyle(kind: MakeupKind, styleID: number): void {
    const current = makeupDraft[kind];
    const style = options?.[kind]?.styles.find(style => style.id === styleID);
    const palettes = style?.palettes, secondary = style?.secondaryPalettes;
    const defaultPalette = kind === "headTattoo" ? palettes?.find(palette => palette.tattooPalette === "default_a") : palettes?.[0];
    makeupDraft[kind] = styleID === 0 ? noMakeup() : {
      styleID, colorID: palettes?.some(color => color.id === current.colorID) ? current.colorID : defaultPalette?.id ?? 0,
      secondaryID: secondary?.some(color => color.id === current.secondaryID) ? current.secondaryID : secondary?.[0]?.id ?? 0,
      weight: current.styleID ? current.weight : kind === "headTattoo" ? 1 : 0.5,
      gloss: current.styleID ? current.gloss : kind === "lipstick" ? 0.5 : 0,
    };
    saveStatus = "";
  }
  function receiveOutfitMorphs(names: ReadonlySet<string>): void {
    outfitCatalog = { key: outfitCatalogKey, names };
  }
  const hasChanges = $derived(firstPortrait || selected !== options?.backgroundID || moved || lightsChanged || zoomChanged || skinChanged || complexionChanged || hairChanged ||
    hairColorChanged || hairDarknessChanged || beardChanged || eyebrowsChanged || eyesChanged ||
    headScarChanged || skinDetails.some(control => control.changed) || makeupControls.some(control => control.changed) || bodyDetails.some(control => control.changed) ||
    hoodChanged || waistChanged || bootChanged || faceSculpts.length > 0 ||
    bodySculpts.length > 0 || Object.keys(bodyEdits).length > 0 || Object.keys(apparelIDs).length > 0);
  const busy = $derived(saving || publishing);
  let pendingClose: Promise<boolean> | null = null;
  function confirmClose(): Promise<boolean> {
    if (busy) return Promise.resolve(false);
    pendingClose ??= flow.askDialog("AskCancelCharCustomization", null,
      "Do you want to exit character customization? Unsaved changes will be lost.").finally(() => { pendingClose = null; });
    return pendingClose;
  }
  $effect(() => registerBeforeClose?.(confirmClose));

  function readDraft() {
    return {
      selected, fieldOfView, yaw, pitch, rise, lightID, lightColorID, lightIntensity,
      skinToneID, complexionID, hairID, primaryID, secondaryID, hairDarkness,
      beardID, eyebrowsID, eyeStyleID, eyeColorID, headScarID, robeHood, waistTuck, bootTuck,
      selection: { ...selection }, skinDetailDraft: { ...skinDetailDraft }, makeupDraft: $state.snapshot(makeupDraft),
      faceEdits, bodyRegionEdits, bodyEdits, bodyDetailDraft: { ...bodyDetailDraft },
    };
  }

  function resetHistory(): void {
    appearanceHistory = [readDraft()];
    historyIndex = 0;
  }

  // The editor's change event runs after the control finishes its draft update, including apparel slot conflicts.
  function rememberDraft(): void {
    if (!options || busy || !appearanceHistory.length) return;
    const draft = readDraft();
    if (JSON.stringify(draft) === JSON.stringify(appearanceHistory[historyIndex])) return;
    appearanceHistory = [...appearanceHistory, draft];
    historyIndex = appearanceHistory.length - 1;
  }

  function restoreDraft(index: number): void {
    const draft = appearanceHistory[index];
    if (!draft || busy || index === historyIndex) return;
    ({ selected, fieldOfView, yaw, pitch, rise, lightID, lightColorID, lightIntensity,
      skinToneID, complexionID, hairID, primaryID, secondaryID, hairDarkness,
      beardID, eyebrowsID, eyeStyleID, eyeColorID, headScarID, robeHood, waistTuck, bootTuck,
      faceEdits, bodyRegionEdits, bodyEdits } = draft);
    Object.assign(selection, draft.selection);
    Object.assign(skinDetailDraft, draft.skinDetailDraft);
    Object.assign(bodyDetailDraft, draft.bodyDetailDraft);
    for (const kind of makeupKinds) Object.assign(makeupDraft[kind], draft.makeupDraft[kind]);
    historyIndex = index;
    saveStatus = "";
  }

  function chooseApparel(slot: typeof dockedApparelSlots[number], id: number): void {
    const before = { ...selection };
    if (id) {
      const removes = apparelChoices.find(row => row.slot === slot)?.group.choices.find(choice => choice.id === id)?.removes ?? [];
      for (const row of apparelChoices) {
        const activeRemovals = row.choice?.removes ?? (selection[row.slot] === row.group.id ? row.group.removes : []);
        if (removes.includes(row.slot) || activeRemovals.includes(slot)) selection[row.slot] = 0;
      }
    }
    selection[slot] = id;
    const savedClothing = options?.clothing;
    if (before.outer !== selection.outer) robeHood = selection.outer === savedClothing?.slots.outer.id ? savedClothing.robeHood ?? 0 : 0;
    if (before.bottomouter !== selection.bottomouter) waistTuck = selection.bottomouter === savedClothing?.slots.bottomouter.id ? savedClothing.waistTuck : 0;
    if (before.feet !== selection.feet) bootTuck = selection.feet === savedClothing?.slots.feet.id ? savedClothing.bootTuck : 0;
    saveStatus = "";
  }

  onMount(() => {
    observed = flow.resculptActivated.get();
    flow.requestWords([eyebrowsLabel, eyebrowStyleLabel, facialHairLabel, beardLabel, undoHistoryLabel,
      ...dockedBodyDetailSlots.map(slot => bodyDetailLabels[slot].key), ...Object.values(bodyLabels)]);
    if (characterID !== null) {
      void readCapturePortrait(characterID, 256, null, flow.requestOptions()).then(({ image }) => {
        if (image && currentImage === null) currentImage = `data:${image.contentType};base64,${image.base64}`;
      }).catch(() => {});
    }
    void flow.readDockedPortraitOptions().then(data => {
      options = data;
      faceRegionID = data.faceSculpts[0]?.id ?? 0;
      selected = data.backgrounds.find(entry => entry.id === data.backgroundID)?.id ?? data.backgrounds[0]?.id;
      const starter = data.starter;
      fieldOfView = data.framing?.fieldOfView ?? starter?.fieldOfView ?? 0.3;
      lightID = data.lighting?.lightID ?? data.scenes.lights[0]?.id ?? 0;
      lightColorID = data.lighting?.lightColorID ?? data.scenes.lightColors[0]?.id ?? 0;
      lightIntensity = data.lighting?.lightIntensity ?? 0.5;
      skinToneID = data.skinToneID;
      complexionID = starter?.skin ?? data.complexionID;
      hairID = starter?.hair ?? data.hairID;
      primaryID = starter?.primary ?? data.hairColor.primaryID;
      secondaryID = starter?.secondary ?? data.hairColor.secondaryID;
      hairDarkness = starter?.hairDarkness ?? data.hairDarkness;
      beardID = data.beardID;
      eyebrowsID = starter?.brows ?? data.eyebrows?.styleID ?? 0;
      eyeStyleID = starter?.eyes ?? data.eyes?.styleID ?? 0;
      eyeColorID = starter?.eyeColor ?? data.eyes?.colorID ?? 0;
      for (const kind of skinDetailKinds) skinDetailDraft[kind] = data[kind]?.styleID ?? 0;
      headScarID = data.headScar?.styleID ?? 0;
      for (const kind of makeupKinds) {
        const { styleID, colorID, secondaryID, weight, gloss } = data[kind] ?? noMakeup();
        makeupDraft[kind] = { styleID, colorID, secondaryID: secondaryID ?? 0, weight, gloss };
      }
      for (const slot of dockedApparelSlots) selection[slot] = data.clothing?.slots[slot].id ?? 0;
      if (starter) for (const slot of ["topmiddle", "bottomouter", "feet"] as const) {
        if (data.clothing?.slots[slot].choices.some(c => c.id === starter[slot])) selection[slot] = starter[slot];
      }
      robeHood = data.clothing?.robeHood ?? 0;
      waistTuck = data.clothing?.waistTuck ?? 0;
      bootTuck = data.clothing?.bootTuck ?? 0;
      for (const slot of dockedBodyDetailSlots) bodyDetailDraft[slot] = data.clothing?.bodyDetails[slot].id ?? 0;
      resetHistory();
    }).catch(() => { failed = true; });
  });

  async function savePortrait(): Promise<void> {
    if (!options || !canSave || !backdrop || busy || (!hasChanges && !resculpt)) return;
    const paid = resculpt;
    const savedMorphs = morphs;
    const backgroundID = backdrop.id;
    if (reviewPortrait) {
      showOutfit = false;
      saveStatus = "";
      return;
    }
    const frame = needsFrame || moved ? portraitView?.readPortraitFrame() : undefined;
    if ((needsFrame || moved) && !frame) {
      saveStatus = "Wait for the portrait preview to finish loading.";
      return;
    }
    const initialFrame = needsFrame ? frame : undefined;
    const framing = frame ? { ...frame, fieldOfView } :
      options.framing && zoomChanged ? { ...options.framing, fieldOfView } : options.framing;
    const eyes = eyesChanged ? { styleID: eyeStyleID, colorID: eyeColorID } : null;
    const skinDetailEdits: Partial<Record<`${SkinDetailKind}ID`, number>> = {};
    for (const { kind, id, changed } of skinDetails) {
      if (changed) skinDetailEdits[`${kind}ID`] = id;
    }
    const makeupEdits: Partial<Record<MakeupKind, PortraitMakeupSelection>> = {};
    for (const { kind, changed } of makeupControls) {
      if (changed) makeupEdits[kind] = { ...makeupDraft[kind] };
    }
    const bodyDetailEdits: DockedBodyDetailEdits = {};
    for (const { slot, id, changed } of bodyDetails) {
      if (changed) bodyDetailEdits[`${slot}ID`] = id;
    }
    saving = true;
    saveStatus = "";
    try {
      await flow.saveDockedPortrait({ backgroundID, fieldOfView: frame || zoomChanged ? fieldOfView : null,
        reframe: !needsFrame && frame ? frame : undefined, lighting: lightsChanged ? lighting : undefined,
        skinToneID: skinChanged && !complexionChanged ? skinToneID : null, complexionID: complexionChanged ? complexionID : null,
        hairID: hairChanged ? hairID : null,
        hairColor: hairColorChanged ? { primaryID, secondaryID } : null,
        hairDarkness: hairDarknessChanged ? hairDarkness : null, beardID: beardChanged ? beardID : null, eyes,
        eyebrowsID: eyebrowsChanged ? eyebrowsID : null, ...skinDetailEdits, ...makeupEdits, apparelIDs,
        headScarID: headScarChanged ? headScarID : null,
        ...bodyDetailEdits,
        robeHood: adjustableHood && (hoodChanged || apparelIDs.outer) ? robeHood : null,
        waistTuck: adjustableWaist && (waistChanged || apparelIDs.bottomouter) ? waistTuck : null,
        bootTuck: adjustableBoot && (bootChanged || apparelIDs.feet) ? bootTuck : null,
        initialFrame: initialFrame ?? undefined, resculpt: paid, faceSculpts, bodySculpts,
        bodySliders: Object.keys(bodyEdits).length ? bodyEdits : null });
      const clothing = options.clothing;
      if (clothing) {
        const savedDetails = { ...clothing.bodyDetails };
        for (const { slot, id, asset } of bodyDetails) savedDetails[slot] = { ...clothing.bodyDetails[slot], id, asset };
        const slots = { ...clothing.slots };
        for (const slot of dockedApparelSlots) {
          const group = slots[slot];
          const id = apparelIDs[slot] ?? group.id;
          const chosen = group.choices.find(choice => choice.id === id);
          slots[slot] = { ...group, id,
            removes: id === group.id ? group.removes : chosen?.removes ?? [],
            covers: id === group.id ? group.covers : chosen?.covers ?? [] };
        }
        options = { ...options, clothing: { ...clothing, slots, apparel: { ...apparel, ...piercingApparel }, outfit: jacket ?? null,
          bodyDetails: savedDetails,
          robeHood: adjustableHood ? robeHood : null, canTuck: legwearCanTuck,
          waistTuck: adjustableWaist ? waistTuck : apparelIDs.bottomouter ? 0 : clothing.waistTuck,
          canBootTuck: legwearCanBootTuck, bootTuck: adjustableBoot ? bootTuck : apparelIDs.feet ? 0 : clothing.bootTuck } };
      }
      if (complexionChanged) skinToneID = 0;
      options = { ...options, state: 0, starter: null, backgroundID, framing, lighting: lightsChanged ? lighting : options.lighting,
        skinToneID, complexionID, hairID, hairColor: { primaryID, secondaryID },
        hairDarkness, beardID, beardStyle: beardStyle ?? null, morphs: savedMorphs,
        headScar: options.headScar ? { ...options.headScar, styleID: headScarID } : null, headScarLayer,
        eyes: eyes && options.eyes ? { ...options.eyes, ...eyes } : options.eyes, iris: iris ?? null,
        eyebrows: options.eyebrows ? { ...options.eyebrows, styleID: eyebrowsID } : null, eyebrowsLayer: eyebrowLayer };
      for (const { kind, layer } of skinDetails) {
        const edit = skinDetailEdits[`${kind}ID`], saved = options[kind];
        if (edit !== undefined && saved) options = { ...options, [kind]: { ...saved, styleID: edit }, [`${kind}Layer`]: layer };
      }
      for (const { kind, layer } of makeupControls) {
        const edit = makeupEdits[kind], saved = options[kind];
        if (edit && saved) options = { ...options, [kind]: { ...saved, ...edit }, [`${kind}Layer`]: layer };
      }
      yaw = pitch = rise = 0;
      if (panel === "Sculpt") panel = "Camera";
      if (paid) showOutfit = false;
      faceEdits = {};
      bodyEdits = {};
      bodyRegionEdits = {};
      resetHistory();
      saveStatus = paid ? "Resculpt saved. You can now publish your portrait." :
        initialFrame ? "Appearance saved. You can now publish your portrait." : "Portrait settings saved.";
    } catch (error) {
      saveStatus = error instanceof Error ? error.message : "The portrait settings could not be saved.";
    } finally {
      saving = false;
    }
  }

  async function publishPortrait(): Promise<void> {
    if (!portraitView || !canPublish || busy || hasChanges || !cameraReady || characterID == null || (hairID !== 0 && !chosenHair)) return;
    const owner = characterID;
    publishing = true;
    saveStatus = "";
    try {
      const jpeg = portraitView.capturePortrait();
      await flow.publishDockedPortraitImage(jpeg);
      portraitPublished(owner);
      currentImage = `data:image/jpeg;base64,${jpeg}`;
      saveStatus = "Portrait published.";
    } catch (error) {
      saveStatus = error instanceof Error ? error.message : "The portrait could not be published.";
    } finally {
      publishing = false;
    }
  }
</script>

<div class="recustomization" data-window="characterRecustomization" data-appearance-state={options?.state}
  onchange={() => { saveStatus = ""; rememberDraft(); }}>
  <div class="identity">
    <OwnerPicture name="Current pilot" {urls} size={54} />
    <div>
      <h2>Current portrait</h2>
      {#if resculpt}<p>Saving your resculpt completes the certificate. You can close the editor and resume later.</p>
      {:else if firstPortrait}<p>Save your appearance before publishing a portrait.</p>
      {:else if options?.backgroundID != null}<p>Saved backdrop {options.backgroundID}</p>{/if}
    </div>
  </div>
  <div class="preview">
    <div class="mode">
      <label>Preview
        <select bind:value={preview} disabled={busy}>
          <option value="backdrop">{pilotHead ? "Portrait preview" : "Portrait backdrops"}</option>
          <option value="female">Female base head</option>
          <option value="male">Male base head</option>
        </select>
      </label>
      {#if preview === "backdrop" && pilotHead && outfit}
        <button type="button" disabled={busy} onclick={() => { showOutfit = !showOutfit; }}>
          {showOutfit ? "Show portrait" : "Show outfit"}
        </button>
      {/if}
    </div>
    {#if preview !== "backdrop"}
      <div class="image"><PortraitBaseHead model={preview} /></div>
    {:else if options?.backgrounds.length}
      <div class="image" class:outfit-preview={showOutfit && Boolean(outfit)}>
        {#if showOutfit && pilotHead && outfit}
          <PortraitBaseHead model={pilotHead} bloodlineID={options.bloodlineID} {outfit} {apparel} {bootTuck} waistTuck={adjustableWaist ? waistTuck : 0} robeHood={adjustableHood ? robeHood : 0}
            hairstyle={chosenHair?.style} {hairTints} {hasSkinTones} skinColors={skinTone?.colors} {complexion}
            {makeup} {facialHairScale} {morphs} {piercings} {iris}
            onOutfitMorphs={(initial || resculpt) ? receiveOutfitMorphs : undefined} />
        {:else if pilotHead && backdrop}
          <PortraitBaseHead bind:this={portraitView} model={pilotHead} backdropUrl={url} backdropIsDds={backdrop.isDds}
            bloodlineID={options.bloodlineID} framing={previewFrame} {fieldOfView}
            {outfit} {bootTuck} waistTuck={adjustableWaist ? waistTuck : 0} robeHood={adjustableHood ? robeHood : 0}
            studioLights={studioLights ?? undefined} orbit={{ yaw, pitch, offset: -0.14 + rise / 30 }}
            {hasSkinTones} skinColors={skinTone?.colors} {complexion} hairstyle={chosenHair?.style} {hairTints} {apparel}
            {makeup} {facialHairScale} {morphs} {piercings} {iris} />
        {:else if backdrop?.isDds}
          <PortraitBackdrop {url} />
        {:else if url}
          <img src={url} alt="Selected portrait backdrop" />
        {/if}
      </div>
      {#if canSave}
        {#if appearanceHistory.length}
          <fieldset class="appearance-history" data-appearance-history>
            <legend>{plainText($words.templates[undoHistoryLabel] ?? "") || "History"}</legend>
            <button type="button" class="minor" aria-label="Undo appearance edit"
              disabled={busy || historyIndex === 0} onclick={() => restoreDraft(historyIndex - 1)}>‹</button>
            <input type="range" aria-label="Appearance history position" min="0" max={appearanceHistory.length - 1}
              value={historyIndex} disabled={busy || appearanceHistory.length < 2}
              oninput={event => restoreDraft(event.currentTarget.valueAsNumber)} />
            <button type="button" class="minor" aria-label="Redo appearance edit"
              disabled={busy || historyIndex >= appearanceHistory.length - 1} onclick={() => restoreDraft(historyIndex + 1)}>›</button>
          </fieldset>
        {/if}
        <div class="portrait-actions">
          <button type="button" disabled={busy || !backdrop || (!hasChanges && !resculpt) ||
            ((needsFrame || moved) && !reviewPortrait && !cameraReady)} onclick={savePortrait}>
            {saving ? "Saving…" : reviewPortrait ? "Review portrait" : resculpt ? "Save resculpt" : firstPortrait ? "Save appearance" : "Save portrait"}
          </button>
          {#if pilotHead && canPublish}
            <button type="button" disabled={busy || hasChanges || !cameraReady || (hairID !== 0 && !chosenHair)} onclick={publishPortrait}>
              {publishing ? "Publishing…" : "Publish portrait"}
            </button>
          {/if}
        </div>
      {/if}
      {#if saveStatus}<p role="status">{saveStatus}</p>{/if}
    {:else}
      <p role="status">{failed || options ? "Portrait backdrops are unavailable." : "Reading portrait backdrops…"}</p>
    {/if}
  </div>
  {#if preview === "backdrop" && options?.backgrounds.length}
    {#if canSave}
      <div class="panels" aria-label="Appearance tools">
        {#each panels as name}
          {#if name !== "Sculpt" || initial || resculpt}
            <button type="button" disabled={busy} aria-pressed={name === panel} onclick={() => {
              panel = name;
              if (name === "Clothing" && outfit) showOutfit = true;
              else if (name !== "Sculpt") showOutfit = false;
            }}>{name}</button>
          {/if}
        {/each}
      </div>
    {/if}
    <div class="tools">
      <section hidden={panel !== "Camera" && canSave}>
        <label>Portrait backdrop
          <select bind:value={selected} disabled={busy} onchange={() => { saveStatus = ""; }}>
            {#each options.backgrounds as entry (entry.id)}
              <option value={entry.id}>Backdrop {entry.id}</option>
            {/each}
          </select>
        </label>
        {#if canSave}
          {#if pilotHead && (firstPortrait || resculpt || options.framing)}
            <label class="zoom">Zoom
              <input type="range" min="-1.5" max="-0.2" step="0.001" value={-fieldOfView} disabled={busy}
                oninput={event => { fieldOfView = -event.currentTarget.valueAsNumber; saveStatus = ""; }} />
            </label>
          {/if}
          {#if fly && pilotHead && (needsFrame || options.framing)}
            <label>Camera rotation
              <input aria-label="Camera rotation" type="range" min="-65" max="65" bind:value={yaw} disabled={busy} />
              <output>{yaw}°</output>
            </label>
            <label>Camera elevation
              <input aria-label="Camera elevation" type="range" min="-25" max="25" bind:value={pitch} disabled={busy} />
              <output>{pitch}°</output>
            </label>
            <label>Vertical adjustment
              <input aria-label="Vertical adjustment" type="range" min="-6" max="6" bind:value={rise} disabled={busy} />
              <output>{rise} cm</output>
            </label>
            <button class="reset" type="button" disabled={busy || (!moved && !zoomChanged)} onclick={() => {
              yaw = pitch = rise = 0;
              fieldOfView = options?.framing?.fieldOfView ?? 0.3;
              rememberDraft();
            }}>Restore camera</button>
          {/if}
          {#if pilotHead && studioLights}
            <fieldset class="sculpt-controls lights">
              <legend>Lighting</legend>
              <PortraitLightingControls scenes={options.scenes} compact disabled={busy} bind:lightID bind:lightColorID bind:lightIntensity />
            </fieldset>
          {/if}
        {/if}
      </section>
      {#if canSave}
        <section hidden={panel !== "Sculpt"}>
          {#if fly && resculpt && pilot?.bloodlineID && pilotHead}
            <button type="button" disabled={busy} onclick={() => changingModel = pilot}>Change body type</button>
          {/if}
          {#if (initial || resculpt) && faceRegion}
            <fieldset class="sculpt-controls face-sculpt">
              <legend>Face sculpt</legend>
              <label>Face region
                <select bind:value={faceRegionID} disabled={busy}>
                  {#each options.faceSculpts as region (region.id)}
                    <option value={region.id}>{faceRegionLabel(region.prefix)}</option>
                  {/each}
                </select>
              </label>
              {#each faceRegion.axes as axis (axis.axis)}
                {@const regionID = faceRegion.id}
                <label>{faceAxisLabels[axis.axis]}
                  <input type="range" min={axis.min} max={axis.max} step="any" disabled={busy}
                    data-face-axis={axis.axis} value={faceEdits[faceEditKey(regionID, axis.axis)]?.value ?? axis.value}
                    onchange={event => editRegion(false, regionID, axis.axis, event.currentTarget.valueAsNumber, axis.value)} />
                </label>
              {/each}
            </fieldset>
          {/if}
          {#if (initial || resculpt) && options.bodySculpt && outfit}
            {@const body = options.bodySculpt}
            <fieldset class="sculpt-controls body-sculpt">
              <legend>Body shape</legend>
              {#each (["muscularity", "weight"] as const) as slider (slider)}
                <label>{plainText($words.templates[bodyLabels[slider]] ?? "") || (slider === "weight" ? "Weight" : "Muscularity")}
                  <input type="range" min="0" max="1" step="any" disabled={busy} data-body-slider={slider}
                    value={bodyEdits[slider] ?? body[slider]}
                    onchange={event => editBody(slider, event.currentTarget.valueAsNumber, body[slider])} />
                </label>
              {/each}
            </fieldset>
          {/if}
          {#if (initial || resculpt) && showOutfit && bodyRegion}
            <fieldset class="sculpt-controls body-regions">
              <legend>Body sculpt</legend>
              <label>Body region
                <select value={bodyRegion.id} disabled={busy} onchange={event => { bodyRegionID = Number(event.currentTarget.value); }}>
                  {#each bodyRegions as region (region.id)}
                    <option value={region.id}>{faceRegionLabel(region.prefix)}</option>
                  {/each}
                </select>
              </label>
              {#each bodyRegion.axes as axis (axis.axis)}
                {@const regionID = bodyRegion.id}
                <label>{faceAxisLabels[axis.axis]}
                  <input type="range" min={axis.min} max={axis.max} step="any" disabled={busy}
                    data-body-axis={axis.axis} value={bodyRegionEdits[faceEditKey(regionID, axis.axis)]?.value ?? axis.value}
                    onchange={event => editRegion(true, regionID, axis.axis, event.currentTarget.valueAsNumber, axis.value)} />
                </label>
              {/each}
            </fieldset>
          {/if}
        </section>
        <section hidden={panel !== "Clothing"}>
          {#each apparelChoices as { slot, group, optional } (slot)}
            <label class="appearance-choice">{slotLabels[slot]}
              <select value={selection[slot]} disabled={busy} onchange={event => chooseApparel(slot, Number(event.currentTarget.value))}>
                {#if optional}<option value={0}>None</option>{/if}
                {#if !optional && selection[slot] === 0 && group.id}<option value={0} disabled>No selection</option>{/if}
                {#if (!optional || group.id) && !group.choices.some(choice => choice.id === group.id)}
                  <option value={group.id}>{group.id ? "Saved selection" : "No saved selection"}</option>
                {/if}
                {#each group.choices as choice (choice.id)}<option value={choice.id}>{choice.name}</option>{/each}
              </select>
            </label>
          {/each}
          {#if adjustableWaist}
            <label class="appearance-choice">Waist
              <select bind:value={waistTuck} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Untucked</option>
                <option value={1}>Tucked</option>
              </select>
            </label>
          {/if}
          {#if adjustableBoot}
            <label class="appearance-choice">Boot tuck
              <select bind:value={bootTuck} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Inside boots</option>
                <option value={1}>Outside boots</option>
              </select>
            </label>
          {/if}
          {#if adjustableHood}
            <label class="appearance-choice">Hood
              <select bind:value={robeHood} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Down</option>
                <option value={1}>Up</option>
                {#if coveredHood}<option value={2}>Covered</option>{/if}
              </select>
            </label>
          {/if}
          {#each bodyDetails as { slot, saved, id, label, sleeve, accessibleName } (slot)}
            {#if saved && (saved.choices.length || (sleeve && saved.id))}
            <label class="appearance-choice">{plainText($words.templates[label.key] ?? "") || label.name}
              <select aria-label={accessibleName} value={id} disabled={busy} onchange={event => {
                bodyDetailDraft[slot] = Number(event.currentTarget.value);
                if (slot !== "faceAugmentation" && outfit) showOutfit = true;
                saveStatus = "";
              }}>
                <option value={0}>None</option>
                {#if saved.id && !saved.choices.some(choice => choice.id === saved?.id)}
                  <option value={saved.id} disabled>Saved {accessibleName.toLowerCase()}</option>
                {/if}
                {#each saved.choices as choice (choice.id)}<option value={choice.id}>{choice.name}</option>{/each}
              </select>
            </label>
            {/if}
          {/each}
        </section>
        <section hidden={panel !== "Face"}>
          {#if canEditBaseSkin && options.complexions.length}
            <label class="skin-tone">Skin tone
              <select bind:value={complexionID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                {#if !complexion}<option value={complexionID} disabled>{skinToneID ? "Saved skin tone" : "Current complexion"}</option>{/if}
                {#each options.complexions as tone (tone.id)}<option value={tone.id}>{tone.name}</option>{/each}
              </select>
              {#if complexion}<span class="hair-color-sample" aria-hidden="true"
                style:background-color={`rgb(${complexion.swatch.map(value => value * 255).join(" ")})`}></span>{/if}
            </label>
          {:else if canEditBaseSkin && hasSkinTones}
            <label class="skin-tone">Skin tone
              <select bind:value={skinToneID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Bloodline base</option>
                {#each options.skinTones as tone (tone.id)}<option value={tone.id}>{tone.name}</option>{/each}
              </select>
            </label>
          {/if}
          {#if options.eyes?.styles.length}
            <label class="appearance-choice">Eyes
              <select value={eyeStyleID} disabled={busy} onchange={event => {
                eyeStyleID = Number(event.currentTarget.value);
                const palettes = options?.eyes?.styles.find(style => style.id === eyeStyleID)?.palettes;
                if (!palettes?.some(palette => palette.id === eyeColorID)) eyeColorID = palettes?.[0]?.id ?? 0;
                saveStatus = "";
              }}>
                {#if !eyeStyle}<option value={eyeStyleID} disabled>Saved eyes</option>{/if}
                {#each options.eyes.styles as style (style.id)}
                  <option value={style.id}>{style.name}</option>
                {/each}
              </select>
            </label>
            {#if eyeStyle}
              <label class="appearance-choice">Eye color
                <select bind:value={eyeColorID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                  {#if !eyePalette}<option value={eyeColorID} disabled>Saved color</option>{/if}
                  {#each eyeStyle.palettes as palette (palette.id)}
                    <option value={palette.id}>{palette.name}</option>
                  {/each}
                </select>
              </label>
            {/if}
          {/if}
          {#each skinDetails as { kind, styles, id, index } (kind)}
            {#if canEditBaseSkin && styles.length}
              <label class="appearance-choice">{skinDetailLabels[kind]}
                <input type="range" min="0" max={styles.length} step="1" value={index + 1}
                  aria-valuetext={index >= 0 ? `Style ${index + 1}` : id ? "Saved style" : "None"}
                  disabled={busy} oninput={event => {
                    skinDetailDraft[kind] = styles[event.currentTarget.valueAsNumber - 1]?.id ?? 0;
                    saveStatus = "";
                  }} />
              </label>
            {/if}
          {/each}
          {#if pilotHead && options.headScar && (options.headScar.styles.length || options.headScar.styleID)}
            <label class="appearance-choice">Head scar
              <select value={headScarID} disabled={busy} onchange={event => {
                headScarID = Number(event.currentTarget.value);
                showOutfit = false;
                saveStatus = "";
              }}>
                <option value={0}>None</option>
                {#if headScarID && !headScarChoice}<option value={headScarID} disabled>Saved head scar</option>{/if}
                {#each options.headScar.styles as style (style.id)}
                  <option value={style.id}>{style.name}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#each makeupControls as { kind, saved, style, palette, secondary, title, label, canEdit, hasGloss } (kind)}
            {#if pilotHead && saved?.styles.length}
              <label class="appearance-choice">{title}
                <select value={makeupDraft[kind].styleID} disabled={busy} onchange={event => chooseMakeupStyle(kind, Number(event.currentTarget.value))}>
                  <option value={0}>None</option>
                  {#if makeupDraft[kind].styleID && !style}<option value={makeupDraft[kind].styleID} disabled>Saved makeup</option>{/if}
                  {#each saved.styles as choice (choice.id)}
                    <option value={choice.id}>{choice.name}</option>
                  {/each}
                </select>
              </label>
              {#if style}
                {#if style.palettes.length > 1 || !palette}
                  <label class="appearance-choice">{label} color
                    <select bind:value={makeupDraft[kind].colorID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                      {#if !palette}<option value={makeupDraft[kind].colorID} disabled>Saved color</option>{/if}
                      {#each style.palettes as choice (choice.id)}
                        <option value={choice.id}>{choice.name}</option>
                      {/each}
                    </select>
                  </label>
                {/if}
                {#if style.secondaryPalettes.length}
                  <label class="appearance-choice">{label} secondary color
                    <select bind:value={makeupDraft[kind].secondaryID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                      {#if !secondary}<option value={makeupDraft[kind].secondaryID} disabled>Saved secondary color</option>{/if}
                      {#each style.secondaryPalettes as choice (choice.id)}
                        <option value={choice.id}>{choice.name}</option>
                      {/each}
                    </select>
                  </label>
                {/if}
                <label class="appearance-choice">{label} intensity
                  <input type="range" min="0" max="1" step="0.01" bind:value={makeupDraft[kind].weight} disabled={busy || !canEdit}
                    oninput={() => { saveStatus = ""; }} />
                </label>
                {#if hasGloss}
                  <label class="appearance-choice">{label} gloss
                    <input type="range" min="0" max="1" step="0.01" bind:value={makeupDraft[kind].gloss} disabled={busy || !palette}
                      oninput={() => { saveStatus = ""; }} />
                  </label>
                {/if}
              {/if}
            {/if}
          {/each}
        </section>
        <section hidden={panel !== "Hair"}>
          {#if pilotHead && options.hairstyles.length}
            <label class="appearance-choice">Hairstyle
              <select bind:value={hairID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Default</option>
                {#if options.hairID !== 0 && !options.hairstyles.some(style => style.id === options?.hairID)}
                  <option value={options.hairID}>Saved hairstyle</option>
                {/if}
                {#each options.hairstyles as style (style.id)}<option value={style.id}>{style.name}</option>{/each}
              </select>
            </label>
          {/if}
          {#if acceptsHairColor && options.hairColors.primary.length}
            <label class="appearance-choice">Hair color
              <select bind:value={primaryID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Default</option>
                {#if primaryID && !primary}<option value={primaryID}>Saved color</option>{/if}
                {#each options.hairColors.primary as color (color.id)}
                  <option value={color.id}>{color.name}</option>
                {/each}
              </select>
              {#if primary}<span class="hair-color-sample" aria-hidden="true"
                style:background-color={`rgb(${primary.colors[0].map(value => value * 255).join(" ")})`}></span>{/if}
            </label>
          {/if}
          {#if acceptsHairColor && options.hairColors.secondary.length}
            <label class="appearance-choice">Hair accent
              <select bind:value={secondaryID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>Default</option>
                {#if secondaryID && !secondary}<option value={secondaryID}>Saved accent</option>{/if}
                {#each options.hairColors.secondary as color (color.id)}
                  <option value={color.id}>{color.name}</option>
                {/each}
              </select>
              {#if secondary}<span class="hair-color-sample" aria-hidden="true"
                style:background-color={`rgb(${secondary.colors[1].map(value => value * 255).join(" ")})`}></span>{/if}
            </label>
          {/if}
          {#if options.eyebrows?.styles.length}
            <label class="appearance-choice">{plainText($words.templates[eyebrowStyleLabel] ?? "") || "Eyebrows"}
              <select bind:value={eyebrowsID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>None</option>
                {#if eyebrowsID && !eyebrowStyle}<option value={eyebrowsID} disabled>Saved eyebrows</option>{/if}
                {#each options.eyebrows.styles as style, i (style.id)}
                  <option value={style.id}>Style {i + 1}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#if options.beards.length}
            <label class="appearance-choice">{plainText($words.templates[beardLabel] ?? "") || "Facial Hair"}
              <select bind:value={beardID} disabled={busy} onchange={() => { saveStatus = ""; }}>
                <option value={0}>None</option>
                {#if options.beardID && !options.beards.some(style => style.id === options?.beardID)}
                  <option value={options.beardID}>Saved facial hair</option>
                {/if}
                {#each options.beards as style (style.id)}<option value={style.id}>{style.name}</option>{/each}
              </select>
            </label>
          {/if}
          {#if (acceptsHairColor || beardStyle?.startsWith("beard_")) && hairDarkness !== null}
            <label class="appearance-choice">{darknessLabel}
              <input type="range" min="0" max="1" step="any" value={hairDarkness} disabled={busy}
                oninput={event => { hairDarkness = event.currentTarget.valueAsNumber; saveStatus = ""; }} />
            </label>
          {/if}
        </section>
      {/if}
    </div>
  {/if}
</div>

{#if changingModel}
  <AppearanceSetup {flow} pilot={changingModel} station onCancel={() => changingModel = undefined} onSaved={onModelSaved} />
{/if}

<style>
  .recustomization {
    display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr);
    gap: 10px 18px; box-sizing: border-box; height: 100%; min-height: 332px; padding: 12px;
  }
  .preview { grid-area: 1 / 1 / -1 / 2; display: flex; align-items: center; flex-direction: column; min-width: 0; min-height: 0; }
  .identity { grid-area: 1 / 2; display: flex; align-items: center; gap: 12px; }
  .panels { grid-area: 2 / 2; display: flex; flex-wrap: wrap; gap: 3px; }
  .panels button { flex: 1 1 auto; padding: 6px; border: 0; border-bottom: 2px solid transparent; }
  .panels button[aria-pressed=true] { border-color: #73d3e7; color: #baf5ff; background: #26879a36; }
  .tools { grid-area: 3 / 2; overflow: auto; min-width: 0; padding-right: 6px; }
  .mode { display: flex; align-items: center; width: 100%; margin-bottom: 10px; gap: 6px; flex-wrap: wrap; }
  .mode label { flex: 1; min-width: 110px; margin: 0; }
  .mode button { padding: 6px; }
  .reset { margin-bottom: 6px; }
  h2 { margin: 0; font-size: 14px; }
  p { margin: 4px 0 0; color: #abb8b3; font-size: 13px; line-height: 1.35; }
  label { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; font-size: 13px; }
  output { min-width: 4ch; text-align: right; font-variant-numeric: tabular-nums; }
  select { min-width: 0; max-width: 100%; flex: 1; }
  .image { display: grid; background: #101716; aspect-ratio: 1; min-height: 0; width: auto; height: 100%; max-width: 100%; }
  .outfit-preview { aspect-ratio: 4 / 5; }
  .image :global(canvas) { min-height: 0; min-width: 0; }
  .appearance-history, .portrait-actions { box-sizing: border-box; width: 100%; }
  .portrait-actions button { flex: auto; }
  img { width: 100%; aspect-ratio: 1; object-fit: contain; }
  .appearance-history { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 10px 0; padding: 4px 8px 8px; border: 1px solid var(--border); }
  .appearance-history legend { font-size: 12px; }
  .appearance-history input { min-width: 0; flex: 1; }
  .portrait-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .zoom, .skin-tone, .appearance-choice { margin-top: 10px; }
  .hair-color-sample { width: 16px; height: 16px; border: 1px solid var(--border); }
  .sculpt-controls { min-width: 0; margin: 10px 0; padding: 8px 10px 0; border: 1px solid var(--border); }
  .lights { padding-bottom: 12px; }
  label input[type="range"] { flex: 1; min-width: 0; }
  @media (max-width: 580px) {
    .recustomization { gap: 6px; padding: 4px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    label { flex-wrap: wrap; }
    select { flex-basis: 100%; }
    .identity { gap: 4px; flex-wrap: wrap; }
  }
</style>
