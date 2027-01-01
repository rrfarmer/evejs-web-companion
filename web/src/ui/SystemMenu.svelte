<script lang="ts">
  // The client's system menu (shared/systemMenu/systemmenu.py SystemMenu, opened by Esc: uicore.cmd.OnEsc). A layer
  // over the whole view, the scene blurred under it; its content centred, 40% of the width (at least WIDTH 1024, at
  // most 1200): the top 64 (the settings window icon at 32, "Settings" at 68, the close button at the right), the
  // bottom 96 (Return to Game, Log Off / Safe Logoff, Quit Game at the right), between them the tree of panels 300 wide
  // (NAME_BY_PANELID, in GetPanelData's order) and the panel chosen at 32 beside it. Display & Graphics: Display Setup
  // (the window mode), Graphics Content Settings (its description, then the combos - label 300 wide, padBottom 8 -
  // anti-aliasing, post processing, shader, texture, LOD, shadow, ambient occlusion, volumetrics, reflection), the
  // Brightness / Optimize Settings / Reset Graphic Settings buttons and Effects. In-space camera controls apply
  // immediately through gfxSettings.ts.
  import { onMount } from "svelte";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { gfx, setGfx, resetGfx, onGfx, type GfxSettings } from "../play/gfxSettings.ts";
  import { CAMERA_SLIDERS } from "../play/cameraSettings.ts";
  import { CLIENT_SHORTCUTS } from "../play/clientShortcuts.ts";
  import { setWindowed } from "../play/displayCommands.ts";
  import { notify } from "./notices.ts";
  import { commandWithShortcut, onShortcutsChanged, remapShortcut, restoreDefaultShortcuts, shortcutCommandAvailable, shortcutFromKey, shortcutOf } from "../play/shortcutKeys.ts";
  import { onDestroy } from "svelte";
  import { COLOR_THEMES } from "../play/colorThemes.ts";
  import HudColorPicker, { HUD_COLOR_WORDS } from "./HudColorPicker.svelte";
  import { playUiEvent } from "../play/uiAudio.ts";
  import { AUTO_TARGET_BACK_MAX, AUTO_TARGET_BACK_WORDS, autoTargetBack } from "./autoTargetBack.ts";
  import { RADIAL_BUTTON_OPTIONS, RADIAL_DELAY_MAX, RADIAL_DELAY_MIN, RADIAL_SETTING_WORDS, radialButton, radialDelay, setRadialButton, setRadialDelay,
    BRACKET_DELAY_MAX, BRACKET_DELAY_MIN, bracketListCompact, bracketListDelay, setBracketListCompact, setBracketListDelay, genericTooltipDelay, setGenericTooltipDelay } from "../play/radialSettings.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { CLIENT_FONT_SIZES, type ClientFontSize } from "../play/clientFont.ts";
  import type { ClientStore } from "../store/clientStore.ts";

  let { store, flow, onClose, clientFont, setClientFont, textShadow, setTextShadow, inSpace = false, hyperNetAvailable = false, onSafeLogoff, onLogOff, onQuit }: { store: ClientStore; flow: AppFlow; onClose: () => void;
    textShadow: boolean; setTextShadow: (enabled: boolean) => void;
    clientFont: ClientFontSize; setClientFont: (id: number) => void;
    inSpace?: boolean; hyperNetAvailable?: boolean; onSafeLogoff?: () => void; onLogOff?: () => void; onQuit?: () => void } = $props();
  const safeLogoffRunning = flow.safeLogoff;
  // svelte-ignore state_referenced_locally
  const words = store.words;
  const P = "UI/SystemMenu/DisplayAndGraphics/";
  const cameraSliders = CAMERA_SLIDERS.map(s => {
    const path = P + "CameraSettings/" + s.label;
    return { ...s, path, words: [path, path + "Tooltip", path + s.low, path + s.high] };
  });
  const G = `${P}GraphicContentSettings/`;
  const PANELS = [
    ["displayandgraphics", "UI/SystemMenu/DisplayAndGraphics/Header", "Display & Graphics"],
    ["camera", "UI/SystemMenu/Camera/Header", "Camera"],
    ["audio", "UI/SystemMenu/AudioAndChat/AudioHeader", "Audio"],
    ["generic", "UI/SystemMenu/GeneralSettings/Header", "User Interface"],
    ["gameplay", "UI/SystemMenu/Gameplay/Header", "Gameplay"],
    ["shortcuts", "UI/SystemMenu/Shortcuts/Header", "Shortcuts"],
    ["reset settings", "UI/SystemMenu/ResetSettings/Header", "Reset Settings"],
    ["language", "UI/SystemMenu/Language/Header", "Language"],
    ["about eve", "UI/SystemMenu/AboutEve/Header", "About EVE"],
  ] as const;
  // systemMenuConst PANEL_IDS_SHORTCUTS: the Shortcuts node's branch (ConstructShortcutsTreeBranch)
  const SHORTCUT_PANELS = [
    ["window", "UI/SystemMenu/Shortcuts/WindowTab", "Window"], ["combat", "UI/SystemMenu/Shortcuts/CombatTab", "Combat"],
    ["general", "UI/SystemMenu/Shortcuts/GeneralTab", "General"], ["navigation", "UI/SystemMenu/Shortcuts/NavigationTab", "Navigation"],
    ["modules", "UI/SystemMenu/Shortcuts/ModulesTab", "Modules"], ["drones", "UI/SystemMenu/Shortcuts/DronesTab", "Drones"],
    ["fighters", "UI/Common/Fighters", "Fighters"], ["charactercreator", "UI/CharacterCreation", "Character Creation"],
  ] as const;
  const Q = { low: `${P}Common/LowQuality`, medium: `${P}Common/MediumQuality`, high: `${P}Common/HighQuality`, ultra: `${P}Common/UltraQuality`, disabled: `${P}Common/Disabled` };
  type Key = keyof GfxSettings;
  // graphicsOptionsConst.py's options, in its order
  const COMBOS: { key: Key; label: string; own: string; options: [string, number][] }[] = [
    { key: "postProcessingQuality", label: `${G}PostProcessing`, own: "Post Processing", options: [[Q.low, 0], [Q.medium, 1], [Q.high, 2]] },
    { key: "shaderQuality", label: `${G}ShaderQuality`, own: "Shader Quality", options: [[Q.low, 1], [Q.medium, 2], [Q.high, 3]] },
    { key: "textureQuality", label: `${G}TextureQuality`, own: "Texture Quality", options: [[Q.low, 2], [Q.medium, 1], [Q.high, 0]] },
    { key: "lodQuality", label: `${G}LODQuality`, own: "LOD Quality", options: [[Q.low, 1], [Q.medium, 2], [Q.high, 3]] },
    { key: "shadowQuality", label: `${G}ShadowQuality`, own: "Shadow Quality", options: [[Q.disabled, 0], [Q.low, 1], [Q.high, 2]] },
    { key: "aoQuality", label: `${G}AOQuality`, own: "Ambient Occlusion", options: [[Q.disabled, 0], [Q.low, 1], [Q.medium, 2], [Q.high, 3]] },
    { key: "volumetricQuality", label: `${G}VolumetricsQuality`, own: "Volumetrics Quality", options: [[Q.low, 1], [Q.medium, 2], [Q.high, 3], [Q.ultra, 4]] },
    { key: "reflectionQuality", label: `${G}ReflectionQuality`, own: "Reflection Quality", options: [[Q.low, 1], [Q.medium, 2], [Q.high, 3], [Q.ultra, 4]] },
  ];
  const EFFECTS: { key: Key; label: string; own: string }[] = [
    { key: "turretsEnabled", label: `${P}Effects/TurretEffects`, own: "Turret Effects" },
    { key: "effectsEnabled", label: `${P}Effects/Effects`, own: "Effects" },
    { key: "missilesEnabled", label: `${P}Effects/MissileEffects`, own: "Missile Effects" },
    { key: "explosionEffectsEnabled", label: `${P}Effects/ShipExplosions`, own: "Ship Explosions" },
    { key: "droneModelsEnabled", label: `${P}Effects/DroneModels`, own: "Drone Models" },
  ];
  const WORDS = {
    safeLogoff: "UI/Inflight/SafeLogoff", safeLogoffHint: "UI/SystemMenu/SafeLogoffHint", logOffHint: "UI/SystemMenu/LogOffHint",
    settings: "UI/Common/Settings", returnToGame: "UI/SystemMenu/ReturnToGame", logOff: "UI/SystemMenu/LogOff", quit: "UI/SystemMenu/QuitGame",
    displaySetup: `${P}DisplaySetup/Header`, windowed: `${P}DisplaySetup/WindowedOrFullscreen`, windowMode: "/Carbon/UI/Service/Device/WindowMode",
    fullScreen: "/Carbon/UI/Service/Device/FullScreen", contentHeader: `${G}Header`, contentDescription: `${G}Description`,
    antiAliasing: `${G}AntiAliasing`, brightness: `${G}Brightness`, optimize: `${G}OptimizeSettings`, reset: `${G}ResetGraphicSettings`,
    effects: `${P}Effects/Header`, cameraHeader: `${P}CameraSettings/InSpaceCameraSettings`, cameraShake: `${P}Effects/CameraShake`,
    cameraShakeHint: `${P}Effects/CameraShakeTooltip`,
    zoomInvert: `${P}Miscellaneous/InvertCameraZoom`, zoomInvertHint: `${P}Miscellaneous/InvertCameraZoomTooltip`,
    invertY: `${P}DisplaySetup/IncarnaCamera/InvertY`, invertYHint: `${P}DisplaySetup/IncarnaCamera/InvertYTooltip`,
    dynamicCamera: `${P}CameraSettings/CameraDynamicMovement`, dynamicCameraHint: `${P}CameraSettings/CameraDynamicMovementTooltip`,
    center: `${P}DisplaySetup/CameraCenter`, centerHint: `${P}DisplaySetup/CameraCenterSliderTooltip`,
    centerLeft: `${P}DisplaySetup/CameraCenterSliderLeft`, centerRight: `${P}DisplaySetup/CameraCenterSliderRight`,
    centerDefault: `${P}DisplaySetup/CameraCenterSliderCenteredValue`,
    centerLeftValue: `${P}DisplaySetup/CameraCenterSliderLeftValue`, centerRightValue: `${P}DisplaySetup/CameraCenterSliderRightValue`,
    general: "UI/SystemMenu/GeneralSettings/General/Header", textShadow: "UI/SystemMenu/GeneralSettings/TextShadowOption",
    fontSize: "UI/SystemMenu/GeneralSettings/General/ClientFontSize",
    windowAppearance: "UI/SystemMenu/GeneralSettings/WindowAppearance", windowBlur: "UI/SystemMenu/GeneralSettings/General/EnableWindowBlur",
    blurDisabledHint: "UI/SystemMenu/GeneralSettings/WindowBlurDisabledHint", transparency: "UI/SystemMenu/GeneralSettings/Transparency", transparencyLight: "UI/SystemMenu/GeneralSettings/TransparencyLightMode",
    transparencyHint: "UI/SystemMenu/GeneralSettings/Tooltips/TransparencyHint", transparencyLightHint: "UI/SystemMenu/GeneralSettings/Tooltips/LightTransparencyHint",
    off: `${P}Common/Off`, fullTransparency: "UI/SystemMenu/GeneralSettings/FullTransparency",
    filter: "UI/Inventory/Filter", command: "UI/SystemMenu/Shortcuts/Command", shortcut: "UI/SystemMenu/Shortcuts/Shortcut",
    shortcutTab: "UI/SystemMenu/TabName",
    noShortcut: "UI/SystemMenu/Shortcuts/NoShortcut", noneFound: "UI/SystemMenu/Shortcuts/NoShortcutsFoundWithFilter",
    editShortcut: "UI/SystemMenu/Shortcuts/EditShortcut", clearShortcut: "UI/SystemMenu/Shortcuts/ClearShortcut",
    defaultShortcuts: "UI/SystemMenu/Shortcuts/DefaultShortcuts",
    colorTheme: "UI/SystemMenu/GeneralSettings/ColorTheme", shipTheme: "UI/SystemMenu/GeneralSettings/General/ShipTheme",
    presets: "UI/SystemMenu/GeneralSettings/ColorTheme/Presets",
    audioEngine: "UI/SystemMenu/AudioAndChat/AudioEngine/Header", audioEnabled: "UI/SystemMenu/AudioAndChat/AudioEngine/AudioEnabled",
    useCombatMusic: "UI/SystemMenu/AudioAndChat/AudioEngine/UseCombatMusic",
    suppressTurret: "UI/SystemMenu/AudioAndChat/VolumeLevel/SuppressTurretSounds",
    oldJukebox: "UI/SystemMenu/AudioAndChat/AudioEngine/OldJukeboxOverride",
    volumeHeader: "UI/SystemMenu/AudioAndChat/VolumeLevel/Header",
  } as const;
  // LoadAudio's volume sliders: the setting, its label, the client's default
  const VOLUMES = [
    ["masterVolume", "UI/SystemMenu/AudioAndChat/VolumeLevel/MasterLevel", "Master Level"],
    ["eveampGain", "UI/SystemMenu/AudioAndChat/VolumeLevel/MusicLevel", "Music Level"],
    ["uiGain", "UI/SystemMenu/AudioAndChat/VolumeLevel/UISoundLevel", "UI Sound Level"],
    ["evevoiceGain", "UI/SystemMenu/AudioAndChat/VolumeLevel/UIVoiceLevel", "UI Voice Level"],
    ["worldVolume", "UI/SystemMenu/AudioAndChat/VolumeLevel/WorldLevel", "World Level"],
  ] as const;
  const word = (label: string, own: string): string => {
    const t = $words.templates[label];
    return typeof t === "string" && t !== "" ? plainText(t) : own;
  };

  /** A client word with its values filled in. */
  const wordWith = (label: string, own: string, args: Record<string, string | number>): string => {
    const t = $words.templates[label];
    return typeof t === "string" && t !== "" ? plainText(formatTemplate(t, args as never, { nameOf: () => null } as never)) : own;
  };
  flow.requestWords(["UI/Commands/EnterNewShortcutPrompt", "UI/Common/None", "UI/Common/Cancel", "UI/Commands/ShortcutAlreadyUsedByCmd",
    "UI/Commands/ShortcutAlreadyUsedReassign", "UI/Commands/ShortcutAlreadyUsedReassignHeader", "UI/Commands/ReassingCmd", "UI/Common/Buttons/OK", "UI/Common/Buttons/Cancel",
    "UI/Commands/ShortcutKeyNotAllowedWithModifiers"]);
  let panel = $state<string>("displayandgraphics");
  let radialBtn = $state(radialButton());
  let radialMs = $state(radialDelay());
  let bracketMs = $state(bracketListDelay());
  let tooltipMs = $state(genericTooltipDelay());
  let compactDocked = $state(bracketListCompact(false));
  let compactFloating = $state(bracketListCompact(true));
  /** Disable Emergency Warp: a server setting (characterSettingsConsts DISABLE_EMERGENCY_WARP), read once the panel opens and saved
   *  as the client saves it, str(int(checked)) (OnCheckBoxChange). Null until read. */
  let emergencyWarpOff = $state<boolean | null>(null);
  /** ConstructDuelMenuData: Auto-reject duel invitations, the server setting crimewatch const.autoRejectDuelSettingsKey
   *  (autoRejectDuelInvitations), saved as str(int(checked)) as the other. Null until read. */
  let autoRejectDuels = $state<boolean | null>(null);
  const settingOn = (v: string | null): boolean => (parseInt(v ?? "0", 10) || 0) !== 0;
  $effect(() => {
    if (panel !== "gameplay" || emergencyWarpOff !== null) return;
    void flow.readCharacterSetting("emergencyWarpDisabled").then((v) => { emergencyWarpOff = settingOn(v); }).catch(() => { emergencyWarpOff = false; });
    void flow.readCharacterSetting("autoRejectDuelInvitations").then((v) => { autoRejectDuels = settingOn(v); }).catch(() => { autoRejectDuels = false; });
  });
  let settings = $state<GfxSettings>({ ...gfx() });
  const centerText = $derived.by(() => {
    const offset = settings.cameraOffset;
    if (!offset) return word(WORDS.centerDefault, "Centered");
    const value = Math.abs(Math.trunc(offset));
    return offset < 0 ? wordWith(WORDS.centerLeftValue, value + "% left", { value })
      : wordWith(WORDS.centerRightValue, value + "% right", { value });
  });
  let fullScreen = $state(typeof document !== "undefined" && document.fullscreenElement !== null);
  onMount(() => {
    flow.requestWords([...Object.values(WORDS), ...PANELS.map((p) => p[1]), ...SHORTCUT_PANELS.map((p) => p[1]), ...Object.values(Q),
      ...cameraSliders.flatMap(s => s.words),
      ...CLIENT_FONT_SIZES.map(option => option.label),
      ...HUD_COLOR_WORDS, ...COMBOS.map((c) => c.label), ...EFFECTS.map((e) => e.label), ...COLOR_THEMES.map((t) => t.id), ...VOLUMES.map((v) => v[1]), ...AUTO_TARGET_BACK_WORDS, ...RADIAL_SETTING_WORDS,
      "UI/SystemMenu/GeneralSettings/TooltipsHeader", "UI/SystemMenu/GeneralSettings/Tooltips/GeneralTooltipsDelay", "UI/SystemMenu/GeneralSettings/Tooltips/NoTooltipsDelay", "UI/SystemMenu/GeneralSettings/Tooltips/LongTooltipsDelay"]);
    const off = onGfx((s) => { settings = { ...s }; });
    const onFull = () => { fullScreen = document.fullscreenElement !== null; };
    document.addEventListener("fullscreenchange", onFull);
    return () => { off(); document.removeEventListener("fullscreenchange", onFull); };
  });
  /** The Shortcuts panel: the Shortcuts node itself shows General (LoadPanel: LoadShortcuts(PANELID_SHORTCUTS_GENERAL)). */
  const shortcutKey = $derived(panel === "shortcuts" ? "general" : SHORTCUT_PANELS.some((p) => p[0] === panel) ? panel : null);
  let shortcutFilter = $state("");
  let shortcutsAsked = false;
  $effect(() => {
    if (shortcutKey === null || shortcutsAsked) return;
    shortcutsAsked = true;
    flow.requestWords([...new Set(CLIENT_SHORTCUTS.map((c) => c.label).filter((l): l is string => l !== null))]);
  });
  /**
   * _PopulateShortcutsScroll: the category's commands, or with a filter every command whose description holds it;
   * each "description<t>shortcut" (NoShortcut where it has none). The description: the command's name label, else its
   * function's name (FuncToDesc).
   */
  // the pilot's own shortcuts: a change draws the list again (OnMapShortcut)
  let shortcutVersion = $state(0);
  onDestroy(onShortcutsChanged(() => { shortcutVersion++; }));
  /** The row chosen in the commands' scroll (shortcutsScroll.GetSelected). */
  let selectedCmd = $state<string | null>(null);
  /**
   * MapCmdWindow (320 wide, the command's name for its caption, EnterNewShortcutPrompt with the shortcut now, Cancel):
   * the next key let go with the modifiers held is the shortcut; MapCmdErrorCheck's ShortcutAlreadyUsedByCmd where
   * another command has it - Reassign (that one cleared) or Cancel (asked again), or only told where that one is locked.
   */
  let mapping = $state<{ cmd: string; conflict: { keys: string; other: string; locked: boolean } | null } | null>(null);
  const describe = (cmd: string) => { const l = CLIENT_SHORTCUTS.find((c) => c.cmd === cmd)?.label; return l ? word(l, cmd) : cmd; };
  function shortcutSection(category: string) {
    const entry = SHORTCUT_PANELS.find(([panel]) => panel === category);
    return entry ? word(entry[1], entry[2]) : "";
  }
  const categoryOf = (cmd: string) => shortcutSection(CLIENT_SHORTCUTS.find(c => c.cmd === cmd)?.category ?? "general");
  function editShortcut(cmd: string | null): void {
    if (!cmd) return;
    if (CLIENT_SHORTCUTS.find((c) => c.cmd === cmd)?.locked) { void flow.askClientDialog("ShortcutLocked", "This shortcut cannot be changed."); return; }
    mapping = { cmd, conflict: null };
  }
  function clearShortcut(cmd: string | null): void {
    if (!cmd || CLIENT_SHORTCUTS.find((c) => c.cmd === cmd)?.locked) return;
    remapShortcut(cmd, "");
  }
  async function defaultShortcuts(): Promise<void> {
    if (await flow.askClientDialog("ConfirmResetAllShortcuts", "Reset all shortcuts to their defaults?")) restoreDefaultShortcuts();
  }
  function mapKey(e: KeyboardEvent): void {
    if (!mapping || mapping.conflict) return;
    e.preventDefault();
    e.stopPropagation();
    const keys = shortcutFromKey(e);
    if (!keys) return;
    // MapCmdErrorCheck's extraShortcutRules: CmdOpenBroadcastRadialMenu's RULE_NOT_ALLOWED_WITH_MODIFIERS (the middle and
    // side mouse buttons not with a modifier) - CustomInfo ShortcutKeyNotAllowedWithModifiers, and the window asked again
    if (mapping.cmd === "CmdOpenBroadcastRadialMenu" && /^(Ctrl|Alt|Shift)-.*MOUSE[345]$/.test(keys)) {
      const t = $words.templates["UI/Commands/ShortcutKeyNotAllowedWithModifiers"];
      const args = { cmd: describe(mapping.cmd), listOfKeys: "MOUSE3<br>MOUSE4<br>MOUSE5" };
      const own = `This key combination is not allowed for ${args.cmd}. The following keys cannot be used with other modifier keys: MOUSE3, MOUSE4, MOUSE5`;
      const info = typeof t === "string" && t !== "" ? formatTemplate(t, args as never, { nameOf: () => null } as never) : own;
      flow.sayDialog("CustomInfo", { type: "dict", entries: [["info", info]] }, plainText(info));
      return;
    }
    const other = commandWithShortcut(keys);
    if (other && other !== mapping.cmd) {
      mapping = { cmd: mapping.cmd, conflict: { keys, other, locked: CLIENT_SHORTCUTS.find((c) => c.cmd === other)?.locked === true } };
      return;
    }
    remapShortcut(mapping.cmd, keys);
    mapping = null;
  }
  function reassign(): void {
    if (!mapping?.conflict) return;
    remapShortcut(mapping.conflict.other, "");
    remapShortcut(mapping.cmd, mapping.conflict.keys);
    mapping = null;
  }
  $effect(() => {
    if (!mapping || mapping.conflict) return;
    addEventListener("keyup", mapKey, true);
    const swallow = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); };
    addEventListener("keydown", swallow, true);
    return () => { removeEventListener("keyup", mapKey, true); removeEventListener("keydown", swallow, true); };
  });
  const shortcutRows = $derived.by(() => {
    void shortcutVersion;
    if (shortcutKey === null) return [];
    const filterText = shortcutFilter.trim().toLowerCase();
    return CLIENT_SHORTCUTS.filter((c) => shortcutCommandAvailable(c.cmd) && (c.cmd !== "OpenRaffleWindow" || hyperNetAvailable) &&
      (filterText !== "" || c.category === shortcutKey))
      .map(c => {
        const tabName = filterText ? shortcutSection(c.category) : "";
        const hint = tabName ? wordWith(WORDS.shortcutTab, tabName, { tabName }) : undefined;
        return { cmd: c.cmd, description: c.label ? word(c.label, c.cmd) : c.cmd, keys: shortcutOf(c.cmd), locked: c.locked === true, hint };
      })
      .filter((c) => filterText === "" || c.description.toLowerCase().includes(filterText));
  });
  /** CloseMenuClick: PlaySound(uiconst.SOUND_BUTTON_CLICK, "ui_button_soft4_play"), then the menu closed (OnEsc). */
  function closeMenuClick(): void {
    void playUiEvent("ui_button_soft4_play");
    onClose();
  }
  /** ColorThemeContainer._load: the presets sorted by their names (localization.util.Sort). */
  const themes = $derived([...COLOR_THEMES].map((t) => ({ ...t, name: word(t.id, t.id.split("/").pop() ?? t.id) })).sort((a, b) => a.name.localeCompare(b.name)));
  /** OnShaderQualityCombo: at low shader quality the shadow, ambient occlusion and reflection combos are disabled. */
  const disabled = (key: Key): boolean => settings.shaderQuality === 1 && (key === "shadowQuality" || key === "aoQuality" || key === "reflectionQuality");
  function setWindowMode(mode: number): void {
    void setWindowed(mode === 1).catch(error => notify({ kind: "warn", title: "Display", detail: error.message }));
  }
</script>

<div class="sysmenu" role="dialog" aria-label={word(WORDS.settings, "Settings")}>
  <div class="sm-content">
    <div class="sm-top">
      <img alt="" src="/client-res/ui/texture/windowicons/settings.png" />
      <span class="sm-headline">{word(WORDS.settings, "Settings")}</span>
      <button type="button" class="sm-close" aria-label="Close" onclick={closeMenuClick}>✕</button>
    </div>
    <div class="sm-center">
      <nav class="sm-tree">
        {#each PANELS as [id, label, own] (id)}
          <button type="button" class="sm-node" class:sel={panel === id} onclick={() => { panel = id; shortcutFilter = ""; }}>{word(label, own)}</button>
          {#if id === "shortcuts" && shortcutKey !== null}
            {#each SHORTCUT_PANELS as [sub, subLabel, subOwn] (sub)}
              <button type="button" class="sm-node sub" class:sel={shortcutKey === sub && panel !== "shortcuts"} onclick={() => { panel = sub; shortcutFilter = ""; }}>{word(subLabel, subOwn)}</button>
            {/each}
          {/if}
        {/each}
      </nav>
      <div class="sm-panel">
        {#if panel === "displayandgraphics"}
          <h3 class="first">{word(WORDS.displaySetup, "Display Setup")}</h3>
          <label class="sm-combo"><span>{word(WORDS.windowed, "Window Mode")}</span>
            <select value={fullScreen ? 0 : 1} onchange={(e) => setWindowMode(Number(e.currentTarget.value))}>
              <option value={1}>{word(WORDS.windowMode, "Window mode")}</option>
              <option value={0}>{word(WORDS.fullScreen, "Fullscreen")}</option>
            </select>
          </label>
          <h3>{word(WORDS.contentHeader, "Graphics Content Settings")}</h3>
          <p class="sm-desc">{word(WORDS.contentDescription, "")}</p>
          <label class="sm-combo"><span>{word(WORDS.antiAliasing, "Anti-Aliasing")}</span>
            <select disabled title="The play page draws with the browser's multisampling"><option>{word(Q.high, "High")}</option></select>
          </label>
          {#each COMBOS as c (c.key)}
            <label class="sm-combo"><span>{word(c.label, c.own)}</span>
              <select disabled={disabled(c.key)} value={disabled(c.key) ? -1 : settings[c.key]}
                onchange={(e) => setGfx({ [c.key]: Number(e.currentTarget.value) } as Partial<GfxSettings>)}>
                {#if disabled(c.key)}<option value={-1}>{word(Q.disabled, "Disabled")}</option>{/if}
                {#each c.options as [label, value] (value)}<option {value}>{word(label, String(value))}</option>{/each}
              </select>
            </label>
          {/each}
          <div class="sm-buttons">
            <button type="button" disabled>{word(WORDS.brightness, "Brightness")}</button>
            <button type="button" disabled>{word(WORDS.optimize, "Optimize Settings")}</button>
            <button type="button" onclick={() => resetGfx()}>{word(WORDS.reset, "Reset Graphic Settings")}</button>
          </div>
          <h3>{word(WORDS.effects, "Effects")}</h3>
          {#each EFFECTS as e (e.key)}
            <label class="sm-check"><input type="checkbox" checked={settings[e.key] as boolean}
              onchange={(ev) => setGfx({ [e.key]: ev.currentTarget.checked } as Partial<GfxSettings>)} /> {word(e.label, e.own)}</label>
          {/each}
        {:else if panel === "generic"}
          <h3 class="first">{word(WORDS.general, "General")}</h3>
          <label class="sm-combo"><span>{word(WORDS.fontSize, "Font Size")}</span>
            <select name="clientFontSize" value={clientFont.id} onchange={event => setClientFont(Number(event.currentTarget.value))}>
              {#each CLIENT_FONT_SIZES as option (option.id)}
                <option value={option.id}>{word(option.label, option.name)}</option>
              {/each}
            </select>
          </label>
          <label class="sm-check"><input type="checkbox" name="global_font_shadow_enabled"
            checked={textShadow} onchange={ev => setTextShadow(ev.currentTarget.checked)} />
            {word(WORDS.textShadow, "Text shadow")}</label>
          <h3>{word("UI/SystemMenu/GeneralSettings/TooltipsHeader", "Tooltips")}</h3>
          <div class="sm-slider">
            <span>{word("UI/SystemMenu/GeneralSettings/Tooltips/GeneralTooltipsDelay", "General Tooltips Delay")}</span>
            <small>{word("UI/SystemMenu/GeneralSettings/Tooltips/NoTooltipsDelay", "None")}</small>
            <input type="range" min={BRACKET_DELAY_MIN} max={BRACKET_DELAY_MAX} step="1" value={tooltipMs}
              oninput={(ev) => { tooltipMs = Number(ev.currentTarget.value); setGenericTooltipDelay(tooltipMs); }} />
            <small>{word("UI/SystemMenu/GeneralSettings/Tooltips/LongTooltipsDelay", "Long")}</small>
          </div>
          <h3>{word(WORDS.windowAppearance, "Window Appearance")}</h3>
          <label class="sm-check" title={settings.shaderQuality <= 1 ? word(WORDS.blurDisabledHint, "") : ""}><input type="checkbox" disabled={settings.shaderQuality <= 1}
            checked={settings.windowBlur} onchange={(ev) => setGfx({ windowBlur: ev.currentTarget.checked })} /> {word(WORDS.windowBlur, "Enable Window Blur")}</label>
          {@const key = settings.windowBlur ? "windowTransparency" : "windowTransparencyNoBlur"}
          <div class="sm-slider" title={word(WORDS.transparencyHint, "")}>
            <span>{word(WORDS.transparency, "Transparency")}</span>
            <small>{word(WORDS.off, "Off")}</small>
            <input type="range" min="0" max="1" step="0.01" value={settings[key]}
              oninput={(ev) => setGfx({ [key]: Number(ev.currentTarget.value) } as Partial<GfxSettings>)} />
            <small>{word(WORDS.fullTransparency, "Full Transparency")}</small>
          </div>
          <!-- the light-background windows' transparency (window_transparency_light_mode_setting, TransparencyLightMode) -->
          <div class="sm-slider" title={word(WORDS.transparencyLightHint, "")}>
            <span>{word(WORDS.transparencyLight, "Transparency (Light Mode)")}</span>
            <small>{word(WORDS.off, "Off")}</small>
            <input type="range" min="0" max="1" step="0.01" value={settings.windowTransparencyLightMode}
              oninput={(ev) => setGfx({ windowTransparencyLightMode: Number(ev.currentTarget.value) })} />
            <small>{word(WORDS.fullTransparency, "Full Transparency")}</small>
          </div>
          <HudColorPicker {settings} {word} />
          <!-- ConstructColorThemeSection: the ship-faction checkbox, then ColorThemeContainer's presets - each entry 32
               high, its ThemePreview (16 px tiles 2 apart: focus, accent, tint, alert) and name; a click chooses it -->
          <h3>{word(WORDS.colorTheme, "Color Theme")}</h3>
          <label class="sm-check" title="Not on the play page yet"><input type="checkbox" disabled /> {word(WORDS.shipTheme, "Use ship faction theme")}</label>
          <div class="sm-theme-head">{word(WORDS.presets, "Presets")}</div>
          {#each themes as t (t.id)}
            <button type="button" class="sm-theme" class:sel={settings.colorThemeID === t.id} onclick={() => setGfx({ colorThemeID: t.id })}>
              <span class="tiles">{#each [t.focus, t.accent, t.tint, t.alert] as c, i (i)}<i style={`background: ${c}`}></i>{/each}</span>
              <span>{t.name}</span>
            </button>
          {/each}
        {:else if shortcutKey !== null}
          <!-- _ConstructShortcutsPanel: the filter at the top, the commands' scroll (Command, Shortcut), Edit / Clear /
               Default Shortcuts at the bottom (the play page keeps the defaults: those are not built) -->
          <div class="sm-shortcuts">
            <input class="sm-filter" type="search" maxlength="64" placeholder={word(WORDS.filter, "Filter")} bind:value={shortcutFilter} />
            <div class="sm-sc-head"><span>{word(WORDS.command, "Command")}</span><span>{word(WORDS.shortcut, "Shortcut")}</span></div>
            <div class="sm-sc-list">
              {#each shortcutRows as row (row.cmd)}
                <div class="sm-sc-row" class:locked={row.locked} class:sel={selectedCmd === row.cmd} data-command={row.cmd} title={row.hint} role="option" tabindex="-1" aria-selected={selectedCmd === row.cmd}
                  onclick={() => (selectedCmd = row.cmd)} ondblclick={() => { if (!row.locked) editShortcut(row.cmd); }} onkeydown={() => {}}><span>{row.description}</span><span>{row.keys || word(WORDS.noShortcut, "No shortcut")}</span></div>
              {:else}
                <p class="sm-desc">{shortcutFilter ? word(WORDS.noneFound, "") : ""}</p>
              {/each}
            </div>
            <div class="sm-buttons sc">
              <button type="button" disabled={!selectedCmd} onclick={() => editShortcut(selectedCmd)}>{word(WORDS.editShortcut, "Edit Shortcut")}</button>
              <button type="button" disabled={!selectedCmd} onclick={() => clearShortcut(selectedCmd)}>{word(WORDS.clearShortcut, "Clear Shortcut")}</button>
              <button type="button" onclick={() => void defaultShortcuts()}>{word(WORDS.defaultShortcuts, "Default Shortcuts")}</button>
            </div>
            {#if mapping}
              {@const m = mapping}
              <div class="sm-mapcmd" role="dialog" aria-label={describe(m.cmd)}>
                <div class="sm-mapcmd-caption">{describe(m.cmd)}</div>
                {#if m.conflict}
                  {@const c = m.conflict}
                  {@const used = wordWith("UI/Commands/ShortcutAlreadyUsedByCmd", `${c.keys} is already used by ${describe(c.other)}`, { cmd: c.keys, category: categoryOf(c.other), func: describe(c.other) })}
                  {#if c.locked}
                    <p>{used}</p>
                    <div class="sm-mapcmd-btns"><button type="button" onclick={() => (mapping = { cmd: m.cmd, conflict: null })}>{word("UI/Common/Buttons/OK", "OK")}</button></div>
                  {:else}
                    <div class="sm-mapcmd-head">{word("UI/Commands/ShortcutAlreadyUsedReassignHeader", "Shortcut already in use")}</div>
                    <p>{wordWith("UI/Commands/ShortcutAlreadyUsedReassign", `${used}. Reassign it to ${describe(m.cmd)}?`, { usedText: used, cmd: c.keys, newFunc: describe(m.cmd) })}</p>
                    <div class="sm-mapcmd-btns"><button type="button" onclick={reassign}>{word("UI/Commands/ReassingCmd", "Reassign")}</button>
                      <button type="button" onclick={() => (mapping = { cmd: m.cmd, conflict: null })}>{word("UI/Common/Buttons/Cancel", "Cancel")}</button></div>
                  {/if}
                {:else}
                  <p>{wordWith("UI/Commands/EnterNewShortcutPrompt", "Press the new shortcut", { currShortcut: shortcutOf(m.cmd) || word("UI/Common/None", "None") })}</p>
                  <div class="sm-mapcmd-btns"><button type="button" onclick={() => (mapping = null)}>{word("UI/Common/Cancel", "Cancel")}</button></div>
                {/if}
              </div>
            {/if}
          </div>
        {:else if panel === "audio"}
          <!-- LoadAudio: Audio Engine (Audio Enabled, Suppress Turret Sounds, Override with Old Jukebox, Use Combat
               Music), Volume Level (the five sliders, 0 .. 1) -->
          <h3 class="first">{word(WORDS.audioEngine, "Audio Engine")}</h3>
          <label class="sm-check"><input type="checkbox" checked={settings.audioEnabled}
            onchange={(ev) => setGfx({ audioEnabled: ev.currentTarget.checked })} /> {word(WORDS.audioEnabled, "Audio Enabled")}</label>
          <label class="sm-check"><input type="checkbox" checked={settings.suppressTurret}
            onchange={(ev) => setGfx({ suppressTurret: ev.currentTarget.checked })} /> {word(WORDS.suppressTurret, "Suppress Turret Sounds")}</label>
          <label class="sm-check"><input type="checkbox" checked={settings.useOldJukeboxOverride}
            onchange={(ev) => setGfx({ useOldJukeboxOverride: ev.currentTarget.checked })} /> {word(WORDS.oldJukebox, "Override with Old Jukebox")}</label>
          <label class="sm-check"><input type="checkbox" checked={settings.useCombatMusic}
            onchange={(ev) => setGfx({ useCombatMusic: ev.currentTarget.checked })} /> {word(WORDS.useCombatMusic, "Use Combat Music")}</label>
          <h3>{word(WORDS.volumeHeader, "Volume Level")}</h3>
          {#each VOLUMES as [key, label, own] (key)}
            <div class="sm-slider">
              <span>{word(label, own)}</span>
              <input type="range" min="0" max="1" step="0.01" value={settings[key]} disabled={!settings.audioEnabled}
                oninput={(ev) => setGfx({ [key]: Number(ev.currentTarget.value) } as Partial<GfxSettings>)} />
            </div>
          {/each}
        {:else if panel === "gameplay"}
          <!-- LoadGameplay: ConstructInflightMenuData first - the Inflight header, then Auto Target Back's combo
               (_GetAutoTargetBackOptions: ZeroTargets for 0, Targets for 1 to 12); the panel's other sections are not
               on the play page yet -->
          <h3 class="first">{word("UI/SystemMenu/GeneralSettings/Inflight/Header", "Inflight")}</h3>
          <label class="sm-combo"><span>{word("UI/SystemMenu/GeneralSettings/Inflight/AutoTargetBack", "Auto Target Back")}</span>
            <select value={$autoTargetBack} onchange={(e) => autoTargetBack.set(Number(e.currentTarget.value))}>
              {#each Array.from({ length: AUTO_TARGET_BACK_MAX + 1 }, (_, i) => i) as i (i)}
                <option value={i}>{i === 0
                  ? wordWith("UI/SystemMenu/GeneralSettings/Inflight/ZeroTargets", "Don't Target", { targetCount: i })
                  : wordWith("UI/SystemMenu/GeneralSettings/Inflight/Targets", `${i} Targets`, { targetCount: i })}</option>
              {/each}
            </select></label>
          <!-- Expand Action Menu (actionmenuBtn: GetMouseButtonOptions), then Radial Menu Delay (actionMenuExpandTime
               0 to 450, label 120 wide, None to Long, no value hint: GetSliderHint gives it none) -->
          <label class="sm-combo"><span>{word("UI/SystemMenu/GeneralSettings/Inflight/ExpandActionMenu", "Open Radial Menu With")}</span>
            <select value={radialBtn} onchange={(e) => { radialBtn = Number(e.currentTarget.value); setRadialButton(radialBtn); }}>
              {#each RADIAL_BUTTON_OPTIONS as [label, value] (value)}<option value={value}>{word(label, label.split("/").pop() ?? "")}</option>{/each}
            </select></label>
          <div class="sm-slider">
            <span>{word("UI/SystemMenu/GeneralSettings/Inflight/RadialMenuDelay", "Radial Menu Delay")}</span>
            <small>{word("UI/SystemMenu/GeneralSettings/Inflight/NoBracketListDelay", "None")}</small>
            <input type="range" min={RADIAL_DELAY_MIN} max={RADIAL_DELAY_MAX} step="1" value={radialMs}
              oninput={(ev) => { radialMs = Number(ev.currentTarget.value); setRadialDelay(radialMs); }} />
            <small>{word("UI/SystemMenu/GeneralSettings/Inflight/LongBracketListDelay", "Long")}</small>
          </div>
          <!-- Bracket List Delay (tooltipDelayBracket 5 to 3005, None to Long; no value hint), shown with a session -->
          <div class="sm-slider">
            <span>{word("UI/SystemMenu/GeneralSettings/Inflight/BracketListDelay", "Bracket List Delay")}</span>
            <small>{word("UI/SystemMenu/GeneralSettings/Inflight/NoBracketListDelay", "None")}</small>
            <input type="range" min={BRACKET_DELAY_MIN} max={BRACKET_DELAY_MAX} step="1" value={bracketMs}
              oninput={(ev) => { bracketMs = Number(ev.currentTarget.value); setBracketListDelay(bracketMs); }} />
            <small>{word("UI/SystemMenu/GeneralSettings/Inflight/LongBracketListDelay", "Long")}</small>
          </div>
          <!-- bracketmenu_docked (False), bracketmenu_floating (True) -->
          <label class="sm-check"><input type="checkbox" checked={compactDocked} onchange={(ev) => { compactDocked = ev.currentTarget.checked; setBracketListCompact(false, compactDocked); }} /> {word("UI/SystemMenu/GeneralSettings/Inflight/CompactBracketListWhenSnapped", "Compact Bracket List When Snapped")}</label>
          <label class="sm-check"><input type="checkbox" checked={compactFloating} onchange={(ev) => { compactFloating = ev.currentTarget.checked; setBracketListCompact(true, compactFloating); }} /> {word("UI/SystemMenu/GeneralSettings/Inflight/CompactBracketListWhenNotSnapped", "Compact Bracket List When Not Snapped")}</label>
          <label class="sm-check"><input type="checkbox" disabled={emergencyWarpOff === null} checked={emergencyWarpOff === true}
            onchange={(ev) => { const on = ev.currentTarget.checked; emergencyWarpOff = on; void flow.saveCharacterSetting("emergencyWarpDisabled", on ? "1" : "0").catch(() => { emergencyWarpOff = !on; }); }} /> {word("UI/SystemMenu/GeneralSettings/Inflight/DisableEmergencyWarp", "Disable Emergency Warp")}</label>
          <!-- LoadGameplay: ConstructDuelMenuData after the Inflight section, with a character -->
          <h3>{word("UI/Crimewatch/Duel/EscMenuSectionHeader", "Duels")}</h3>
          <label class="sm-check"><input type="checkbox" disabled={autoRejectDuels === null} checked={autoRejectDuels === true}
            onchange={(ev) => { const on = ev.currentTarget.checked; autoRejectDuels = on; void flow.saveCharacterSetting("autoRejectDuelInvitations", on ? "1" : "0").catch(() => { autoRejectDuels = !on; }); }} /> {word("UI/Crimewatch/Duel/AutoRejectDuelInvites", "Auto-reject duel invitations")}</label>
        {:else if panel === "camera"}
          <h3 class="first">{word(WORDS.cameraHeader, "In-Space Camera Settings")}</h3>
          {#each cameraSliders as s (s.key)}
            <div class="sm-slider sm-camera-center" title={word(s.path + "Tooltip", s.hint)}>
              <div class="sm-center-value">
                <label for={s.key}>{word(s.path, s.fallback)}</label>
                <output for={s.key}>{settings[s.key].toFixed(1)}</output>
              </div>
              <small>{word(s.path + s.low, s.low)}</small>
              <input id={s.key} type="range" min={-s.limit} max={s.limit} step="0.1" value={settings[s.key]}
                oninput={(ev) => setGfx({ [s.key]: ev.currentTarget.valueAsNumber })} />
              <small>{word(s.path + s.high, s.high)}</small>
            </div>
          {/each}
          <div class="sm-slider sm-camera-center" title={word(WORDS.centerHint, "Move the camera center and the ship controls left or right.")}>
            <div class="sm-center-value">
              <label for="camera-center">{word(WORDS.center, "Camera Center")}</label>
              <output for="camera-center">{centerText}</output>
            </div>
            <small>{word(WORDS.centerLeft, "Left")}</small>
            <input id="camera-center" type="range" min="-100" max="100" step="1" value={settings.cameraOffset}
              aria-valuetext={centerText} oninput={(ev) => setGfx({ cameraOffset: ev.currentTarget.valueAsNumber })} />
            <small>{word(WORDS.centerRight, "Right")}</small>
          </div>
          <label class="sm-check" title={word(WORDS.cameraShakeHint, "")}><input type="checkbox" checked={settings.cameraShakeEnabled}
            onchange={(ev) => setGfx({ cameraShakeEnabled: ev.currentTarget.checked })} /> {word(WORDS.cameraShake, "Camera Shake")}</label>
          <label class="sm-check" title={word(WORDS.zoomInvertHint, "Reverse the zoom wheel direction.")}>
            <input id="invertCameraZoom" type="checkbox" checked={settings.invertCameraZoom}
              onchange={(ev) => setGfx({ invertCameraZoom: ev.currentTarget.checked })} /> {word(WORDS.zoomInvert, "Invert Camera Zoom")}</label>
          <label class="sm-check" title={word(WORDS.dynamicCameraHint, "")}><input type="checkbox" checked={settings.dynamicCameraMovement}
            onchange={(ev) => setGfx({ dynamicCameraMovement: ev.currentTarget.checked })} /> {word(WORDS.dynamicCamera, "Dynamic Camera Movement")}</label>
          <label class="sm-check" title={word(WORDS.invertYHint, "Reverse vertical camera rotation.")}>
            <input id="cameraInvertY" type="checkbox" checked={settings.cameraInvertY}
              onchange={(ev) => setGfx({ cameraInvertY: ev.currentTarget.checked })} /> {word(WORDS.invertY, "Invert Y Axis")}</label>
        {:else}
          <p class="sm-desc">Not on the play page yet.</p>
        {/if}
      </div>
    </div>
    <div class="sm-bottom">
      <button type="button" onclick={closeMenuClick}>{word(WORDS.returnToGame, "Return to Game")}</button>
      <!-- ConstructBottomButtons: in space (and no safe logoff running) Log Off Safely (SafeLogoff: the menu closed, CmdLogOff's
           safe logoff); else, with a character, Log Off (LogoffBtnClick: the menu closed, CmdLogOff) -->
      {#if inSpace}
        {#if !$safeLogoffRunning}
          <button type="button" title={word("UI/SystemMenu/SafeLogoffHint", "")} onclick={() => { closeMenuClick(); onSafeLogoff?.(); }}>{word("UI/Inflight/SafeLogoff", "Log Off Safely")}</button>
        {/if}
      {:else}
        <button type="button" title={word("UI/SystemMenu/LogOffHint", "")} onclick={() => { closeMenuClick(); onLogOff?.(); }}>{word(WORDS.logOff, "Log Off")}</button>
      {/if}
      <button type="button" disabled={!onQuit} onclick={() => { closeMenuClick(); onQuit?.(); }}>{word(WORDS.quit, "Quit Game")}</button>
    </div>
  </div>
</div>

<style>
  .sysmenu { position: fixed; inset: 0; z-index: 900; backdrop-filter: blur(12px); background: rgba(0, 0, 0, 0.35); }
  .sm-content { position: absolute; top: 0; bottom: 0; left: 50%; transform: translateX(-50%); width: max(40%, min(1024px, 100%)); max-width: 1200px;
    display: flex; flex-direction: column; background: rgba(0, 0, 0, 0.45); color: #ccc; font-size: var(--eve-body, 14px); }
  .sm-top { flex: 0 0 64px; display: flex; align-items: center; position: relative; background: rgba(40, 46, 50, 0.5); border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .sm-top img { position: absolute; left: 32px; width: 32px; height: 32px; }
  .sm-headline { position: absolute; left: 68px; font-size: 20px; color: #fff; }
  .sm-close { position: absolute; right: 4px; width: 32px; height: 32px; background: none; border: 0; color: #ccc; font-size: var(--eve-large, 16px); cursor: pointer; }
  .sm-center { flex: 1; display: flex; padding: 32px 32px 32px 16px; min-height: 0; }
  .sm-tree { flex: 0 0 300px; display: flex; flex-direction: column; overflow: auto; margin: -32px 0 -32px -16px; padding: 32px 0 32px 16px; background: rgba(255, 255, 255, 0.03); }
  .sm-node { text-align: left; background: none; border: 0; color: #bbb; font-size: var(--eve-body, 14px); height: 36px; padding: 0 12px; cursor: pointer; }
  .sm-node.sel { background: rgba(255, 255, 255, 0.1); color: #fff; }
  .sm-panel { flex: 1; overflow: auto; padding-left: 32px; min-width: 0; }
  .sm-panel h3 { margin: 48px 0 8px; font-size: var(--eve-large, 16px); font-weight: normal; color: #fff; }
  .sm-panel h3.first { margin-top: 0; }
  .sm-desc { margin: 0 0 8px; opacity: 0.6; }
  .sm-combo { display: flex; align-items: center; margin-bottom: 8px; }
  .sm-combo span { flex: 0 0 300px; }
  .sm-combo select { flex: 1; max-width: 300px; height: 28px; }
  .sm-check { display: flex; align-items: center; gap: 6px; height: 24px; }
  .sm-theme-head { margin-top: 12px; opacity: 0.45; font-size: var(--eve-body, 14px); }
  .sm-theme { display: flex; align-items: center; gap: 8px; width: 100%; max-width: 420px; height: 32px; padding: 0 2px; text-align: left;
    background: none; border: 0; color: inherit; font-size: var(--eve-body, 14px); cursor: pointer; }
  .sm-theme:hover { background: rgba(255, 255, 255, 0.05); }
  .sm-theme.sel { background: color-mix(in srgb, var(--theme-focus, #58a7bf) 25%, transparent); }
  .sm-theme .tiles { display: flex; gap: 2px; }
  .sm-theme .tiles i { width: 16px; height: 16px; display: block; }
  .sm-node.sub { height: 30px; padding-left: 32px; font-size: var(--eve-body, 14px); }
  .sm-shortcuts { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .sm-filter { width: 160px; margin: 0 0 8px 16px; height: 24px; }
  .sm-sc-head, .sm-sc-row { display: grid; grid-template-columns: 1fr 180px; padding: 0 6px; }
  .sm-sc-head { height: 24px; align-items: center; opacity: 0.6; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .sm-sc-list { flex: 1; overflow: auto; min-height: 0; }
  .sm-sc-row { min-height: 26px; align-items: center; border-bottom: 1px solid rgba(255, 255, 255, 0.04); }
  .sm-sc-row.locked { opacity: 0.55; }
  .sm-sc-row { cursor: default; }
  .sm-sc-row.sel { background: rgba(255, 255, 255, 0.12); }
  /* MapCmdWindow: 320 wide, the prompt and Cancel */
  .sm-mapcmd { position: fixed; left: 50%; top: 40%; transform: translate(-50%, -50%); width: 320px; z-index: 10; padding: 10px 12px 12px;
    background: rgba(20, 24, 28, 0.97); border: 1px solid rgba(255, 255, 255, 0.2); box-shadow: 0 4px 24px rgba(0, 0, 0, 0.6); }
  .sm-mapcmd-caption { font-size: var(--eve-small, 12px); text-transform: uppercase; color: rgba(255, 255, 255, 0.7); margin-bottom: 8px; }
  .sm-mapcmd-head { font-weight: bold; margin-bottom: 4px; }
  .sm-mapcmd-btns { display: flex; justify-content: center; gap: 6px; margin-top: 16px; }
  .sm-buttons.sc { margin-top: 16px; }
  .sm-slider { display: flex; align-items: center; gap: 8px; margin: 8px 0; }
  .sm-slider span { flex: 0 0 300px; }
  .sm-slider input { flex: 0 1 220px; }
  .sm-slider small { opacity: 0.6; white-space: nowrap; }
  .sm-center-value { display: flex; align-items: baseline; flex: 0 1 300px; gap: 16px; flex-wrap: wrap; row-gap: 0; }
  .sm-camera-center small { min-width: 46px; }
  .sm-camera-center small:first-of-type { text-align: right; }
  .sm-camera-center input { min-width: 70px; }
  .sm-camera-center output { white-space: nowrap; font-variant-numeric: tabular-nums; opacity: 0.8; }
  .sm-buttons { display: flex; gap: 8px; margin-top: 32px; }
  .sm-buttons button, .sm-bottom button { height: 32px; padding: 0 16px; font-size: var(--eve-body, 14px); }
  .sm-bottom { flex: 0 0 96px; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-right: 16px; background: rgba(40, 46, 50, 0.5); }
</style>
