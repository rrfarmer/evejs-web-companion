<script lang="ts">
  import { untrack } from "svelte";
  import type { CreationOptions, PortraitAlbum, CreationShot, PortraitSettings, ClothingSlot } from "../app/creationPortrait.ts";
  import { initialSettings, keepSnapshot, lightsFor, settingsOf, sameSettings, PORTRAIT_COMMANDS, portraitSlotForKey } from "../app/creationPortrait.ts";
  import PortraitLightingControls from "./PortraitLightingControls.svelte";
  import { shortcutFromKey, shortcutOf } from "../play/shortcutKeys.ts";
  import { capturePointer } from "./pointerCapture.ts";
  import PortraitBaseHead from "./PortraitBaseHead.svelte";

  let { options, album, title, onUse, onCancel, cancelLabel = "Back to identity" }: {
    options: CreationOptions;
    album: PortraitAlbum;
    title: string;
    onUse: (saved: PortraitAlbum) => void;
    onCancel: () => void;
    cancelLabel?: string;
  } = $props();

  const panels = ["Appearance", "Clothing", "Camera", "Lighting"] as const;
  const garments: readonly [ClothingSlot, string][] = [["topmiddle", "Shirt"], ["bottomouter", "Trousers"], ["feet", "Footwear"]];
  let panel = $state<typeof panels[number]>("Appearance");
  let view = $state<ReturnType<typeof PortraitBaseHead>>();
  let book = $state.raw<PortraitAlbum>(untrack(() => album));
  let settings = $state<PortraitSettings>(untrack(() => {
    const shot = album.shots[album.active];
    return shot ? settingsOf(shot) : initialSettings(options);
  }));
  let notice = $state("");
  let drag: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null;

  const chosen = $derived(book.shots[book.active]);
  const unchanged = $derived(chosen && sameSettings(settings, chosen));
  const wardrobe = $derived(panel === "Clothing");
  const skin = $derived(options.complexions.find(s => s.id === settings.skin)!);
  const eyes = $derived(options.eyes.find(s => s.id === settings.eyes)!);
  const iris = $derived(eyes.palettes.find(c => c.id === settings.eyeColor)?.asset);
  const brows = $derived(options.brows.find(s => s.id === settings.brows)!);
  const hairstyle = $derived(options.hair.find(s => s.id === settings.hair)?.style);
  const primary = $derived(options.hairColors.primary.find(c => c.id === settings.primary)!);
  const secondary = $derived(options.hairColors.secondary.find(c => c.id === settings.secondary)!);
  const hairTints = $derived({ primary: primary.colors[0], secondary: [secondary.colors[1], secondary.colors[2]] as const });
  const browAsset = $derived(hairstyle && !hairstyle.startsWith("hair_implant_")
    ? brows.asset.replace(/default\.json$/, `hair_${primary.key}~${secondary.key}.json`) : brows.asset);
  const makeup = $derived([{ asset: browAsset, weight: 1, gloss: null }]);
  const apparel = $derived(Object.fromEntries(garments.map(([slot]) =>
    [slot, options.clothing[slot].find(c => c.id === settings[slot])!.asset])));
  const background = $derived(options.backgrounds.find(b => b.id === settings.backgroundID)!);
  const studioLights = $derived(lightsFor(options, settings));
  const orbit = $derived({ yaw: settings.yaw, pitch: settings.pitch, offset: settings.offset });
  const swatch = (rgb: readonly number[]) => `rgb(${rgb.map(n => Math.round(n * 255)).join(",")})`;
  const image = (shot: CreationShot) => `data:image/jpeg;base64,${shot.jpeg}`;

  function pick(index: number): void {
    const shot = book.shots[index];
    if (shot) settings = settingsOf(shot);
    book = { active: index, shots: book.shots };
    notice = "";
    if (wardrobe) panel = "Camera";
  }
  function keydown(event: KeyboardEvent): void {
    if (event.metaKey || event.isComposing || event.defaultPrevented) return;
    const index = portraitSlotForKey(shortcutFromKey(event), shortcutOf);
    if (index >= 0) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) pick(index);
    } else if (event.code === "Escape" && !event.repeat) {
      event.preventDefault();
      onCancel();
    }
  }
  function capture(): boolean {
    const frame = view?.readPortraitFrame();
    if (wardrobe || !view || !frame) {
      notice = "Wait for the portrait preview to finish loading.";
      return false;
    }
    try {
      const shot: CreationShot = { ...settings, model: options.model, bloodlineID: options.bloodlineID, frame, jpeg: view.capturePortrait() };
      book = keepSnapshot(book, book.active, shot);
      notice = "";
      return true;
    } catch (error) {
      notice = error instanceof Error ? error.message : "Capture failed.";
      return false;
    }
  }
  function accept(): void {
    if (unchanged || capture()) onUse(book);
  }
  function changeEyes(id: number): void {
    const next = options.eyes.find(s => s.id === id);
    if (!next) return;
    if (!next.palettes.some(c => c.id === settings.eyeColor)) settings.eyeColor = next.palettes[0]!.id;
    settings.eyes = id;
  }
  function start(event: PointerEvent): void {
    if (wardrobe || event.button !== 0 || !event.isPrimary) return;
    drag = { x: event.clientX, y: event.clientY, yaw: settings.yaw, pitch: settings.pitch, id: event.pointerId };
    capturePointer(event.currentTarget as HTMLElement, event.pointerId);
  }
  function move(event: PointerEvent): void {
    if (drag?.id !== event.pointerId || wardrobe) return;
    settings.yaw = Math.round(Math.max(-65, Math.min(65, drag.yaw + (event.clientX - drag.x) / 3)));
    settings.pitch = Math.round(Math.max(-25, Math.min(25, drag.pitch + (event.clientY - drag.y) / 4)));
  }
  function resetCamera(): void {
    settings.yaw = settings.pitch = 0;
    settings.offset = -0.14;
    settings.fieldOfView = 0.4;
  }
</script>

<svelte:window onkeydown={keydown} />

<section class="studio" aria-label="Pilot portrait">
  <header>
    <div><p>{title}</p><h2>Portrait studio</h2></div>
    <button type="button" onclick={onCancel}>{cancelLabel}</button>
  </header>
  <div class="studio-layout">
    <div class="viewfinder">
      <div class="stage" class:wardrobe role="group" aria-label="Portrait preview"
        onpointerdown={start} onpointermove={move} onpointerup={() => drag = null} onlostpointercapture={() => drag = null}>
        <PortraitBaseHead bind:this={view} model={options.model} bloodlineID={options.bloodlineID} complexion={skin}
          {hairstyle} {hairTints} {makeup} {iris} {apparel} facialHairScale={0.2 + 0.8 * settings.hairDarkness}
          outfit={apparel.topmiddle} fieldOfView={settings.fieldOfView} orbit={wardrobe ? undefined : orbit}
          studioLights={wardrobe ? undefined : studioLights} backdropUrl={`/client-res/portrait-background/${background.id}`}
          backdropIsDds={background.isDds} />
      </div>
      <div class="status" role="status" class:warning={Boolean(notice)}>
        {notice || (wardrobe ? "Drag to turn the outfit." : "Drag to turn the camera. Select a slot to recall a shot.")}
      </div>
      <div class="shots" role="group" aria-label="Portrait shots">
        {#each book.shots as shot, i}
          {@const key = shortcutOf(PORTRAIT_COMMANDS[i]!)}
          <button type="button" aria-label={`Portrait ${i + 1}`} aria-pressed={i === book.active}
            title={`Portrait ${i + 1}${key ? " (" + key + ")" : ""}`}
            onclick={() => pick(i)} ondblclick={() => { if (shot) onUse({ ...book, active: i }); }}>
            {#if shot}<img src={image(shot)} alt="" />{:else}<span class="cross">+</span>{/if}
            <span class="key">{key || i + 1}</span>
          </button>
        {/each}
      </div>
    </div>
    <div class="studio-controls">
      <div class="tabs" role="group" aria-label="Customize">
        {#each panels as name}
          <button type="button" aria-pressed={panel === name} onclick={() => { panel = name; notice = ""; }}>{name}</button>
        {/each}
      </div>
      <div class="tools">
        {#if panel === "Appearance"}
          <fieldset>
            <legend>Skin tone</legend>
            <div class="palette">
              {#each options.complexions as tone}
                <button type="button" title={tone.name} aria-label={tone.name} aria-pressed={settings.skin === tone.id}
                  style:background-color={swatch(tone.swatch)} onclick={() => settings.skin = tone.id}></button>
              {/each}
            </div>
          </fieldset>
          <div class="fields">
            <label>Eyes
              <select value={settings.eyes} onchange={event => changeEyes(Number(event.currentTarget.value))}>
                {#each options.eyes as entry}<option value={entry.id}>{entry.name}</option>{/each}
              </select>
            </label>
            <label>Iris color
              <select bind:value={settings.eyeColor}>{#each eyes.palettes as c}<option value={c.id}>{c.name}</option>{/each}</select>
            </label>
            <label>Eyebrows
              <select bind:value={settings.brows}>{#each options.brows as b, i}<option value={b.id}>Style {i + 1}</option>{/each}</select>
            </label>
            <label>Hairstyle
              <select bind:value={settings.hair}>
                <option value={0}>Shaved</option>
                {#each options.hair as h}<option value={h.id}>{h.name}</option>{/each}
              </select>
            </label>
          </div>
          {#each ["primary", "secondary"] as palette}
            {@const first = palette === "primary"}
            <fieldset>
              <legend>{first ? "Hair color" : "Highlights"}</legend>
              <div class="palette">
                {#each (first ? options.hairColors.primary : options.hairColors.secondary) as c}
                  <button type="button" aria-label={`${first ? "Hair" : "Highlight"} ${c.name}`} title={c.name}
                    style:background-color={swatch(c.colors[first ? 0 : 1])} aria-pressed={(first ? settings.primary : settings.secondary) === c.id}
                    onclick={() => { if (first) settings.primary = c.id; else settings.secondary = c.id; }}></button>
                {/each}
              </div>
            </fieldset>
          {/each}
          <label>Facial hair intensity <output>{Math.round(settings.hairDarkness * 100)}%</output>
            <input type="range" aria-label="Facial hair intensity" min="0" max="1" step="0.01" bind:value={settings.hairDarkness} />
          </label>
        {:else if panel === "Clothing"}
          {#each garments as [slot, label]}
            <label>{label}
              <select bind:value={settings[slot]}>
                {#each options.clothing[slot] as item}<option value={item.id}>{item.name}</option>{/each}
              </select>
            </label>
          {/each}
        {:else if panel === "Camera"}
          <label>Background
            <select aria-label="Background" bind:value={settings.backgroundID}>
              {#each options.backgrounds as bg}<option value={bg.id}>Background {bg.id}</option>{/each}
            </select>
          </label>
          <label>Field of view <output>{(settings.fieldOfView * 180 / Math.PI).toFixed(1)}°</output>
            <input type="range" aria-label="Field of view" min="0.2" max="0.46" step="0.005" bind:value={settings.fieldOfView} />
          </label>
          <label>Camera rotation <output>{settings.yaw}°</output>
            <input type="range" aria-label="Camera rotation" min="-65" max="65" bind:value={settings.yaw} />
          </label>
          <label>Camera elevation <output>{settings.pitch}°</output>
            <input type="range" aria-label="Camera elevation" min="-25" max="25" bind:value={settings.pitch} />
          </label>
          <label>Vertical framing <output>{Math.round(settings.offset * 100)}%</output>
            <input type="range" aria-label="Vertical framing" min="-0.24" max="0.24" step="0.01" bind:value={settings.offset} />
          </label>
          <button type="button" onclick={resetCamera}>Reset camera</button>
        {:else}
          <PortraitLightingControls scenes={options} bind:lightID={settings.lightID}
            bind:lightColorID={settings.lightColorID} bind:lightIntensity={settings.lightIntensity} />
        {/if}
      </div>
      <footer>
        {#if wardrobe}
          <button type="button" class="primary" onclick={() => panel = "Camera"}>Return to portrait</button>
        {:else}
          <button type="button" onclick={capture}>{chosen ? "Retake" : "Capture"} shot {book.active + 1}</button>
          <button type="button" class="primary" onclick={accept}>{unchanged ? "Use portrait" : "Capture and use"}</button>
        {/if}
      </footer>
    </div>
  </div>
</section>

<style>
  .studio { padding: clamp(14px, 2vw, 24px); }
  header, footer { display: flex; justify-content: space-between; align-items: center; gap: .65rem; }
  header { padding-bottom: 16px; margin-bottom: 17px; border-bottom: 1px solid #31404e; }
  h2, p { margin: 0; }
  h2 { font-size: clamp(1.45rem, 2.5vw, 2.2rem); text-transform: uppercase; letter-spacing: .09em; line-height: 1.17; }
  header p, legend, label { font-size: .85rem; color: #a7c2d3; }
  header p, legend { text-transform: uppercase; letter-spacing: .095em; }
  header p { color: var(--empire-color); margin-bottom: 5px; }
  .studio-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: clamp(16px, 2.2vw, 32px); }
  .viewfinder { width: min(100%, clamp(315px, 49vh, 500px)); justify-self: center; align-self: start; }
  .stage { background: #070b0f; border: 1px solid #42505c; aspect-ratio: 1; display: grid; align-items: center; text-align: center; touch-action: none; cursor: grab; position: relative; overflow: hidden; }
  .stage:active { cursor: grabbing; }
  .stage :global(canvas) { display: block; width: 100%; height: 100%; }
  .stage :global(canvas[hidden]) { display: none; }
  .stage :global(p) { position: absolute; bottom: 12px; inset-inline: 0; background: #09121bd6; padding: 7px; }
  .status { padding: 10px 0; font-size: .81rem; line-height: 1.3; color: #bcc9d3; }
  .warning { color: #ffc288; }
  .shots { display: grid; gap: 9px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .shots button { padding: 0; position: relative; aspect-ratio: 1; background: #121d27; }
  .shots button[aria-pressed=true] { border-color: var(--empire-color); outline: 1px solid var(--empire-color); }
  .shots img { position: absolute; inset: 0; width: 100%; height: 100%; }
  .key { position: absolute; bottom: 0; left: 0; background: #0d141ce6; font-size: .76rem; padding: 3px 6px; }
  .cross { color: #a2bdca; font-size: 1.7rem; font-weight: 300; }
  .studio-controls { display: flex; flex-direction: column; background: #151f29; border: 1px solid #2c3a47; min-width: 0; }
  .tabs { display: grid; grid-template-columns: repeat(4, 1fr); border-bottom: 1px solid #2e3e4a; }
  .tabs button { border: 0; border-bottom: 2px solid transparent; background: #101922; padding: 13px 3px; }
  .tabs button[aria-pressed=true] { color: var(--empire-color); background: #1f2d38; border-color: var(--empire-color); }
  .tools { display: grid; align-content: start; gap: .95rem; padding: 1.1rem; }
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: .75rem 1rem; }
  label { display: block; min-width: 0; }
  output { float: right; font-variant-numeric: tabular-nums; color: white; }
  fieldset, legend { border: 0; padding: 0; margin: 0; min-width: 0; }
  .palette { margin-top: 6px; display: grid; grid-template-columns: repeat(14, minmax(0, 1fr)); gap: 4px; }
  .palette button { padding: 0; height: clamp(20px, 2.8vh, 30px); border: 1px solid #adbfc633; }
  .palette button[aria-pressed=true] { outline: 1px solid white; box-shadow: inset 0 0 0 1px #12171bd1; }
  button, select { font: inherit; font-size: .9rem; padding: .56rem .8rem; background: #1e2c38; border: 1px solid #3f5260; color: #ebf3f7; cursor: pointer; }
  button:hover, select:hover { background-color: #293e4d; border-color: var(--empire-color); }
  button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid white; outline-offset: 2px; }
  input, select { width: 100%; color-scheme: dark; margin-top: 6px; display: block; box-sizing: border-box; }
  input { accent-color: var(--empire-color); }
  select { background: #0c151d; }
  footer { margin-top: auto; padding: 1rem; border-top: 1px solid #2c3a47; }
  footer button { flex: 1; min-height: 42px; }
  .primary { background: var(--empire-color); color: #081018; font-weight: 700; border-color: transparent; }
  .primary:hover { background-color: #eef8ff; }
  @media (max-width: 820px) {
    .studio-layout { grid-template-columns: minmax(0, 1fr); }
    .viewfinder { width: min(100%, 380px); }
    .tabs { grid-template-columns: repeat(2, minmax(0,1fr)); }
    .palette { grid-template-columns: repeat(7, minmax(0,1fr)); }
    .fields { grid-template-columns: minmax(0, 1fr); }
  }
</style>
