<script lang="ts">
  // Character Sheet page (goal R56): who this character is — name, security
  // status, corporation, alliance, home station, bio and the active clone's
  // implants. A pure reader of the store; the read lives in app/flow.ts
  // (loadCharacterSheet) and the BFF holds the session.
  //
  // ⚠ R7d is the whole point. Every id is turned into a NAME by resolvedName,
  // which NEVER returns the raw number: corporationID / allianceID / home
  // stationID / implant typeIDs all resolve through /api/names, and an id static
  // data cannot name (a PLAYER corporation — Farmer's own corp does exactly this)
  // degrades to a plain "Unknown …" label, not the id. securityStatus is a float
  // shown as-is; bloodline / race / ancestry have no name path and are not read
  // at all.
  //
  // ⚠ empty vs failed, per section. Each field is null while unread OR when its
  // read FAILED (the reason rides in the matching *Error); an empty bio ("") and
  // a clean clone (no implants) are REAL answers shown honestly, not failures.
  //
  // The skill history is the client's History panel's skills tab (bridge/skillHistoryPanel.ts): the date, the
  // skill, what happened and the level, the newest first, in the client's own words where the player's install
  // has them.
  import { getContext, onDestroy, onMount } from "svelte";
  import type { CharacterImplant } from "../store/types.ts";
  import { UNPLUG_LABEL } from "../bridge/implants.ts";
  import BoosterDetails from "./BoosterDetails.svelte";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";
  import { portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { BridgeCallError } from "../bridge/callMethod.ts";
  import { isSessionLost } from "../app/flow.ts";
  import { formatSecurityStatus } from "../bridge/characterSheet.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import EmploymentHistoryEntries from "./EmploymentHistoryEntries.svelte";
  import {
    SKILL_HISTORY_DATE_LABEL,
    SKILL_HISTORY_HEADER_LABELS,
    SKILL_HISTORY_OWN_ACTION_WORDS,
    SKILL_HISTORY_WORD_LABELS,
    skillHistoryActionLabel,
  } from "../bridge/skillHistoryPanel.ts";
  import { resolvedName } from "../store/names.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { isStation } from "../bridge/placeChanges.ts";
  import ExpertSystems from "./ExpertSystems.svelte";
  import CharacterMembership from "./CharacterMembership.svelte";
  import CharacterDecorations from "./CharacterDecorations.svelte";
  import CharacterAttributes from "./CharacterAttributes.svelte";
  import SecurityStatusHistory from "./SecurityStatusHistory.svelte";
  import CombatLog from "./CombatLog.svelte";
  import KillRightsPanel from "./KillRightsPanel.svelte";
  import PilotServicesPanel from "./PilotServicesPanel.svelte";
  import CharacterSkins from "./CharacterSkins.svelte";
  import CharacterEmblems from "./CharacterEmblems.svelte";
  import type { PlexVaultStoreActions } from "./PlexVaultBalance.svelte";
  import { CHARACTER_SHEET_POINTERS as pointers } from "../play/uiPointer.ts";
  import Standings from "./Standings.svelte";
  import JumpClonesPanel from "./JumpClonesPanel.svelte";
  import HomeStationPanel from "./HomeStationPanel.svelte";
  import { sheetPanelRequest, sheetActivePanel, type SheetPanel } from "./characterSheetPanels.ts";

  const sheetTabs = [
    { id: "character", label: "Tooltips/CharacterSheet/Character", pointer: pointers.character },
    { id: "interactions", label: "Tooltips/CharacterSheet/Interactions", pointer: pointers.interactions },
    { id: "pilotServices", label: "Tooltips/CharacterSheet/PilotLicense", pointer: pointers.pilotServices },
    { id: "personalization", label: "Tooltips/CharacterSheet/Personalisation", pointer: pointers.personalization },
    { id: "history", label: "Tooltips/CharacterSheet/History", pointer: undefined },
  ] as const;
  type SheetTab = typeof sheetTabs[number]["id"];

  /** The tabs' names, with the page's own words where the install's are not had. */
  const TAB_WORDS: Readonly<Record<string, string>> = {
    "Tooltips/CharacterSheet/Character": "Character",
    "Tooltips/CharacterSheet/Interactions": "Dealings",
    "Tooltips/CharacterSheet/PilotLicense": "Pilot's Services",
    "Tooltips/CharacterSheet/Personalisation": "Personalization",
    "Tooltips/CharacterSheet/Skins": "SKINs",
    "Tooltips/CharacterSheet/ShipEmblems": "Emblems",
    "Tooltips/CharacterSheet/History": "Past",
    "Tooltips/CharacterSheet/HomeStation": "Home",
    "Tooltips/CharacterSheet/Memberships": "Memberships",
    "Tooltips/CharacterSheet/Decorations": "Decorations",
    "Tooltips/CharacterSheet/Augmentations": "Augmentations",
    "Tooltips/CharacterSheet/JumpClones": "Jump Clones",
    "Tooltips/CharacterSheet/Attributes": "Attributes",
    "Tooltips/CharacterSheet/Bio": "Bio",
    "Tooltips/CharacterSheet/ExpertSystems": "Expert systems",
    "Tooltips/CharacterSheet/EmploymentHistory": "Corporations",
    "Tooltips/CharacterSheet/Skills": "Skills trained",
    "Tooltips/CharacterSheet/Standings": "Standing",
    "Tooltips/CharacterSheet/SecurityStatus": "Security Status",
    "Tooltips/CharacterSheet/KillRights": "Kill Rights",
    "Tooltips/CharacterSheet/CombatLog": "Combat Log",
  };
  const tabWord = (label: string): string => {
    const template = $words.templates[label];
    return typeof template === "string" ? template : TAB_WORDS[label] ?? "";
  };

  let { store, flow, panel = null, expanded = true, onExpansionChange, vaultStoreActions }: {
    store: ClientStore; flow: AppFlow; panel?: SheetPanel | null; expanded?: boolean;
    onExpansionChange?: (expanded: boolean) => void;
    vaultStoreActions?: PlexVaultStoreActions;
  } = $props();
  // svelte-ignore state_referenced_locally
  const opening = panel;
  let sheetTab = $state<SheetTab>(opening === "standings" ? "interactions" : opening === "employment" || opening === "skills" ? "history" : "character");
  type CharacterTab = Exclude<SheetPanel, "standings" | "employment" | "skills">;
  const characterPointers: Partial<Record<CharacterTab, string>> = pointers;
  let characterTab = $state<CharacterTab>(opening && opening !== "standings" && opening !== "employment" && opening !== "skills" ? opening : "home");
  const activeCharacter = $derived(store.character);
  let historyTab = $state<"employment" | "skills">(opening === "skills" ? "skills" : "employment");
  let interactionTab = $state<"standings" | "killRights" | "securityStatus" | "combatLog">("standings");
  let personalizationTab = $state<"skins" | "emblems">("skins");
  /** GetActivePanelIDs: the panel shown, for the toggles that close the sheet where it already shows theirs (ToggleOpenWithPanel). */
  $effect(() => {
    sheetActivePanel.set(sheetTab === "character" ? characterTab : sheetTab === "history" ? historyTab : sheetTab === "interactions" && interactionTab === "standings" ? "standings" : null);
    return () => sheetActivePanel.set(null);
  });
  /** _StartLoadingPanel: a panel asked for while the window is open, or as it opens (characterSheetPanels.ts). */
  function loadPanel(panel: SheetPanel): void {
    if (panel === "standings") {
      sheetTab = "interactions";
      interactionTab = "standings";
    } else if (panel === "employment" || panel === "skills") {
      sheetTab = "history";
      historyTab = panel;
    } else {
      sheetTab = "character";
      characterTab = panel;
    }
  }
  $effect(() => {
    const asked = $sheetPanelRequest;
    if (asked === null) return;
    loadPanel(asked);
    sheetPanelRequest.set(null);
  });

  // svelte-ignore state_referenced_locally
  const sheet = store.characterSheet;
  /**
   * On the play page the window as CharacterSheetWindow lays it out (characterSheetWindow.py: 1235 x 768; the leftCont
   * LEFT_SIDE_WIDTH_EXPANDED 340 - characterOverviewPanel.CharacterSheetCharacterOverviewPanel: the pilot's picture
   * behind, the caption CharacterSheetCaption at the top, the name over a divider, then Born, Total Net Worth,
   * Security Status, Home Station, Total Skill Points (CHAR_INFO_ELEMENT_HEIGHT rows: a title over a value), the
   * corporation's and alliance's icons and Skills at the bottom; the panels at the right under the header's tabs).
   * The page's identity, security status and home station fill it; Born, Net Worth and Skill Points are not read.
   */
  const retail = getContext("retailChrome") === true;
  const imageServer = $derived(flow.imageServer);
  const implantMenu = new ContextMenu();
  onDestroy(() => implantMenu.close());
  const showImplant = (implant: CharacterImplant) =>
    showInfo({ kind: "type", typeID: implant.typeID, itemID: implant.itemID });
  const implantSlot = (slot: number) => slot > 0 ? plainText(formatTemplate(
    word("UI/Control/Entries/ImplantLabel", "Slot {[numeric]slotNum}"),
    { implantName: "", slotNum: slot }, { nameOf: () => "" },
  )).trim() : "";
  function openImplantMenu(event: MouseEvent | KeyboardEvent, implant: CharacterImplant): void {
    event.preventDefault();
    event.stopPropagation();
    const anchor = event.currentTarget as HTMLElement;
    const rect = anchor.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX || event.clientY);
    const entries: ContextEntry[] = [{ label: word("UI/Commands/ShowInfo", "Show Info"), info: true, run: () => showImplant(implant) }];
    if (implant.itemID) entries.push({
      label: word(UNPLUG_LABEL, "Unplug"), run: () => void run(() => flow.unplugImplant(implant)),
    });
    implantMenu.open(pointer ? event.clientX : rect.left, pointer ? event.clientY : rect.bottom, entries);
  }
  const CS_WORDS = [UNPLUG_LABEL, "UI/Control/Entries/ImplantLabel", "UI/Commands/ShowInfo", "UI/CharacterSheet/CharacterSheetWindow/CharacterSheetCaption", "UI/CharacterSheet/CharacterSheetWindow/SecurityStatusTitle",
    "UI/CharacterSheet/CharacterSheetWindow/HomeStationTitle", "UI/CharacterSheet/CharacterSheetWindow/SkillTabs/Skills"];
  $effect(() => { if (retail) { flow.requestWords(CS_WORDS); flow.loadImageServer(); } });
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const words = store.words;

  let busy = $state(false);
  let error = $state("");

  async function run(action: () => Promise<void> | void): Promise<void> {
    busy = true;
    error = "";
    try {
      await action();
    } catch (cause) {
      if (isSessionLost(cause)) {
        return;
      }
      error =
        panelErrorWords(cause);
    } finally {
      busy = false;
    }
  }

  function refresh(): void {
    void run(async () => {
      await Promise.all([flow.loadCharacterSheet(), flow.loadSkillHistory(), flow.loadEmploymentHistory()]);
    });
  }

  onMount(() => {
    flow.requestWords([...SKILL_HISTORY_WORD_LABELS, ...Object.keys(TAB_WORDS)]);
    refresh();
  });

  /** The client's word for a label, from the player's install; the page's own where there is none to read. */
  function word(label: string, own: string): string {
    const template = $words.templates[label];
    return typeof template === "string" ? template : own;
  }

  /** FmtDate(logDate, 'ls'): the client's label with the date in it; the game's date and time plainly without it. */
  function historyDate(logDate: string): string {
    return formatTemplate(word(SKILL_HISTORY_DATE_LABEL, "{[datetime]datetime}"), { datetime: logDate }, {
      nameOf: (kind, id) => resolvedName($names.resolved, kind, id, ""),
    });
  }

  // The security-status colour band, matching the retail scale: positive is
  // lawful (good), negative is an outlaw (bad), exactly 0 is neutral.
  function securityTone(status: number): "good" | "bad" | "neutral" {
    if (status > 0) {
      return "good";
    }
    if (status < 0) {
      return "bad";
    }
    return "neutral";
  }
</script>

<section class="panel" class:cs-retail={retail} class:cs-collapsed={!expanded}>
  <!-- ⚠ REFRESH LIVES IN THE STRIP, NOT AT THE BOTTOM OF THE PAGE. It used
       to be a bare <p><button> after the last section, so this window put its
       one action somewhere no other window puts one — below content of
       unpredictable length, which on a full read meant scrolling past
       everything to reach it. Nothing was added or taken away; the control
       moved to the band every other window keeps its controls in. -->
  <header class="panel-head">
    <h2 class="panel-title">Character Sheet</h2>
    <span class="controls">
      <button type="button" disabled={busy} onclick={refresh}>Refresh</button>
    </span>
  </header>

  {#if error}
    <p class="error">Could not read your character sheet: {error}</p>
  {/if}

  <!-- Identity: name, corporation, alliance, security status. -->
  {#if $sheet.identityError}
    <p class="error">{$sheet.identityError}</p>
  {:else if $sheet.identity === null}
    <p class="empty">Reading your character…</p>
  {:else}
    <h3 class="name">{$sheet.identity.characterName}</h3>
    <dl class="facts">
      <div>
        <dt>Corporation</dt>
        <dd>
          {resolvedName(
            $names.resolved,
            "corporation",
            $sheet.identity.corporationID,
            "Unknown corporation",
          )}
        </dd>
      </div>
      {#if $sheet.identity.allianceID !== null}
        <div>
          <dt>Alliance</dt>
          <dd>
            {resolvedName(
              $names.resolved,
              "alliance",
              $sheet.identity.allianceID,
              "Unknown alliance",
            )}
          </dd>
        </div>
      {/if}
      <div>
        <dt>Security status</dt>
        <dd class="value {securityTone($sheet.identity.securityStatus)}">
          {formatSecurityStatus($sheet.identity.securityStatus)}
        </dd>
      </div>
    </dl>
  {/if}
  {#if retail && $sheet.identity}
    {@const portrait = portraitUrl($imageServer, $sheet.identity.characterID, 512) ?? clientTexture(portraitDefaultPath(512))}
    <aside class="cs-left" style={portrait ? `--portrait: url(${portrait})` : undefined}>
      <div class="overview-header">
        <span class="cap">{tabWord("UI/CharacterSheet/CharacterSheetWindow/CharacterSheetCaption")}</span>
        {#if onExpansionChange}
          <button type="button" class="overview-toggle" data-ui-pointer={pointers.expand}
            aria-expanded={expanded} aria-label={expanded ? "Collapse Character Sheet" : "Expand Character Sheet"}
            onclick={() => onExpansionChange?.(!expanded)}>
            <img alt="" src={clientTexture(`res:/UI/Texture/Shared/DarkStyle/${expanded ? "backward" : "forward"}.png`)} />
          </button>
        {/if}
      </div>
      <div class="info">
        <b class="nm">{$sheet.identity.characterName}</b>
        <span class="div"></span>
        <span class="row"><small>{tabWord("UI/CharacterSheet/CharacterSheetWindow/SecurityStatusTitle")}</small>
          <span class={securityTone($sheet.identity.securityStatus)}>{formatSecurityStatus($sheet.identity.securityStatus)}</span></span>
        <span class="row"><small>{tabWord("UI/CharacterSheet/CharacterSheetWindow/HomeStationTitle")}</small>
          <span>{$sheet.homeStationID !== null ? resolvedName($names.resolved,
            isStation($sheet.homeStationID) ? "station" : "structure", $sheet.homeStationID, "") : ""}</span></span>
      </div>
      <div class="bottom">
        <span>{resolvedName($names.resolved, "corporation", $sheet.identity.corporationID, "")}{#if $sheet.identity.allianceID !== null} · {resolvedName($names.resolved, "alliance", $sheet.identity.allianceID, "")}{/if}</span>
      </div>
    </aside>
  {/if}
  <div class="cs-main" class:combat-active={sheetTab === "interactions" && interactionTab === "combatLog"} hidden={!expanded}>

  <!-- The window's tabs, then the tab's own. -->
  <nav class="sheet-tabs" aria-label="Character Sheet">
    {#each sheetTabs as { id, label, pointer } (id)}
      <button type="button" data-ui-pointer={pointer}
        class:active={sheetTab === id} aria-pressed={sheetTab === id} onclick={() => (sheetTab = id)}>{tabWord(label)}</button>
    {/each}
  </nav>
  {#if sheetTab === "pilotServices"}
    {#key $activeCharacter.selectedCharacterID}<PilotServicesPanel {store} {flow} {vaultStoreActions} />{/key}
  {/if}
  {#if sheetTab === "personalization"}
    <nav class="sheet-tabs sub" aria-label="Personalization">
      <button type="button" class:active={personalizationTab === "skins"} data-ui-pointer={pointers.skins}
        aria-pressed={personalizationTab === "skins"} onclick={() => (personalizationTab = "skins")}>{tabWord("Tooltips/CharacterSheet/Skins")}</button>
      <button type="button" class:active={personalizationTab === "emblems"} data-ui-pointer={pointers.emblems}
        aria-pressed={personalizationTab === "emblems"} onclick={() => (personalizationTab = "emblems")}>{tabWord("Tooltips/CharacterSheet/ShipEmblems")}</button>
    </nav>
    {#key $activeCharacter.selectedCharacterID}
      {#if personalizationTab === "skins"}<CharacterSkins {store} {flow} />{:else}<CharacterEmblems {store} {flow} />{/if}
    {/key}
  {/if}
  {#if sheetTab === "character"}
  <nav class="sheet-tabs sub" aria-label="Character">
    {#each [["home", "Tooltips/CharacterSheet/HomeStation"], ["memberships", "Tooltips/CharacterSheet/Memberships"], ["implants", "Tooltips/CharacterSheet/Augmentations"], ["jumpClones", "Tooltips/CharacterSheet/JumpClones"], ["attributes", "Tooltips/CharacterSheet/Attributes"], ["bio", "Tooltips/CharacterSheet/Bio"], ["decorations", "Tooltips/CharacterSheet/Decorations"], ["expert", "Tooltips/CharacterSheet/ExpertSystems"]] as [id, label] (id)}
      <button type="button" data-ui-pointer={characterPointers[id as CharacterTab]} class:active={characterTab === id}
        aria-pressed={characterTab === id} onclick={() => (characterTab = id as CharacterTab)}>{tabWord(label!)}</button>
    {/each}
  </nav>
  {#if characterTab === "home"}
    {#key $activeCharacter.selectedCharacterID}<HomeStationPanel {store} {flow} />{/key}
  {/if}
  {#if characterTab === "memberships"}
    <CharacterMembership {store} {flow} />
  {/if}
  {#if characterTab === "jumpClones"}
    {#key $activeCharacter.selectedCharacterID}<JumpClonesPanel {store} {flow} />{/key}
  {/if}
  {#if characterTab === "attributes"}
    {#key $activeCharacter.selectedCharacterID}<CharacterAttributes {store} {flow} />{/key}
  {/if}
  {#if characterTab === "decorations"}
    <CharacterDecorations {store} {flow} />
  {/if}
  {#if characterTab === "bio"}
  <!-- Bio. An empty bio is a real answer, not a failure. -->
  <h3>Bio</h3>
  {#if $sheet.descriptionError}
    <p class="error">{$sheet.descriptionError}</p>
  {:else if $sheet.description === null}
    <p class="empty">Reading your bio…</p>
  {:else if $sheet.description.trim() === ""}
    <p class="empty">You have not written a bio.</p>
  {:else}
    <p class="bio">{$sheet.description}</p>
  {/if}

  {/if}
  {#if characterTab === "implants"}
  <!-- Active clone's implants, by name. A clean clone is a real answer. -->
  {#if !retail || $sheet.clone?.implants.length}<h3>Implants</h3>{/if}
  {#if $sheet.cloneError}
    <p class="error">{$sheet.cloneError}</p>
  {:else if $sheet.clone === null}
    <p class="empty">Reading your clone…</p>
  {:else if $sheet.clone.implants.length === 0}
    {#if !retail}<p class="empty">Your active clone has no implants.</p>{/if}
  {:else}
    <ul class="implants">
      {#each $sheet.clone.implants as implant (implant.slot + ":" + (implant.itemID ?? implant.typeID))}
        {@const name = resolvedName($names.resolved, "type", implant.typeID, "Unknown implant")}
        <li data-implant-slot={implant.slot}>
          <button type="button" class="implant-row" disabled={busy} onclick={() => showImplant(implant)}
            oncontextmenu={event => openImplantMenu(event, implant)}
            onkeydown={event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openImplantMenu(event, implant); }}>
            <TypeIcon typeID={implant.typeID} {name} size="sm" />
            <span>{name}<small>{implantSlot(implant.slot)}</small></span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if retail}<BoosterDetails {store} {flow} emptyClone={$sheet.clone?.implants.length === 0 && !$sheet.cloneError} />{/if}

  {/if}
  {#if characterTab === "expert"}
  <!-- The character panel's Expert Systems tab (characterPanel.py: expertSystems.ExpertSystemsPanel). -->
  <ExpertSystems {store} {flow} />
  {/if}
  {/if}
  {#if sheetTab === "history"}
  <nav class="sheet-tabs sub" aria-label="History">
    {#each [["employment", "Tooltips/CharacterSheet/EmploymentHistory"], ["skills", "Tooltips/CharacterSheet/Skills"]] as [id, label] (id)}
      <button type="button" class:active={historyTab === id} aria-pressed={historyTab === id} onclick={() => (historyTab = id as typeof historyTab)}>{tabWord(label!)}</button>
    {/each}
  </nav>
  {#if historyTab === "employment"}
  <!-- The employment history, as the client's History panel's employment tab lists it (its first tab). -->
  <h3>Employment history</h3>
  {#if $sheet.employmentHistoryError}
    <p class="error">{$sheet.employmentHistoryError}</p>
  {:else if $sheet.employmentHistory === null}
    <p class="empty">Reading your employment history…</p>
  {:else}
    <EmploymentHistoryEntries {store} {flow} history={$sheet.employmentHistory} />
  {/if}

  {/if}
  {#if historyTab === "skills"}
  <!-- The skill history, as the client's History panel's skills tab lists it. No rows is a real answer. -->
  <h3>Skill history</h3>
  {#if $sheet.skillHistoryError}
    <p class="error">{$sheet.skillHistoryError}</p>
  {:else if $sheet.skillHistory === null}
    <p class="empty">Reading your skill history…</p>
  {:else if $sheet.skillHistory.length === 0}
    <p class="empty">{word(SKILL_HISTORY_HEADER_LABELS.none, "No records found.")}</p>
  {:else}
    <div class="table-wrap overflow-x-auto">
      <table class="guests reflow skill-history">
        <thead>
          <tr>
            <th>{word(SKILL_HISTORY_HEADER_LABELS.date, "Date")}</th>
            <th>{word(SKILL_HISTORY_HEADER_LABELS.skill, "Skill")}</th>
            <th>{word(SKILL_HISTORY_HEADER_LABELS.action, "Action")}</th>
            <th>{word(SKILL_HISTORY_HEADER_LABELS.level, "Level")}</th>
          </tr>
        </thead>
        <tbody>
          {#each $sheet.skillHistory as line, place (place)}
            <tr>
              <td class="value">{historyDate(line.logDate)}</td>
              <td>{resolvedName($names.resolved, "type", line.skillTypeID, "Unknown skill")}</td>
              <td>{word(skillHistoryActionLabel(line.eventTypeID), SKILL_HISTORY_OWN_ACTION_WORDS[line.eventTypeID] ?? "Unknown")}</td>
              <td class="value">{line.level}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  {/if}
  {/if}
  {#if sheetTab === "interactions"}
  <nav class="sheet-tabs sub" aria-label="Interactions">
    <button type="button" data-ui-pointer={pointers.standings} class:active={interactionTab === "standings"}
      aria-pressed={interactionTab === "standings"} onclick={() => interactionTab = "standings"}>{tabWord("Tooltips/CharacterSheet/Standings")}</button>
    <button type="button" data-ui-pointer={pointers.killRights} class:active={interactionTab === "killRights"}
      aria-pressed={interactionTab === "killRights"} onclick={() => interactionTab = "killRights"}>{tabWord("Tooltips/CharacterSheet/KillRights")}</button>
    <button type="button" data-ui-pointer={pointers.securityStatus} class:active={interactionTab === "securityStatus"}
      aria-pressed={interactionTab === "securityStatus"} onclick={() => interactionTab = "securityStatus"}>{tabWord("Tooltips/CharacterSheet/SecurityStatus")}</button>
    <button type="button" data-ui-pointer={pointers.combatLog} class:active={interactionTab === "combatLog"}
      aria-pressed={interactionTab === "combatLog"} onclick={() => interactionTab = "combatLog"}>{tabWord("Tooltips/CharacterSheet/CombatLog")}</button>
  </nav>
  {#if interactionTab === "standings"}
    <Standings {store} {flow} scopes={["char"]} />
  {:else if interactionTab === "killRights"}
    {#key $activeCharacter.selectedCharacterID}<KillRightsPanel {store} {flow} />{/key}
  {:else if interactionTab === "securityStatus"}
    {#key $activeCharacter.selectedCharacterID}<SecurityStatusHistory {store} {flow} />{/key}
  {:else}
    {#key $activeCharacter.selectedCharacterID}<CombatLog {store} {flow} />{/key}
  {/if}
  {/if}
  </div>

</section>

<style>
  .overview-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .overview-toggle { display: grid; place-items: center; width: 24px; height: 24px; padding: 0; }
  .overview-toggle img { width: 16px; height: 16px; }
  .sheet-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin: 0.5rem 0;
    border-bottom: 1px solid var(--color-line);
  }
  .sheet-tabs.sub {
    border-bottom: 0;
    margin-top: 0;
  }
  .sheet-tabs button {
    border: 0;
    border-bottom: 2px solid transparent;
    background: transparent;
    padding: 0.25rem 0.6rem;
    cursor: pointer;
    font: inherit;
    color: var(--color-muted);
  }
  .sheet-tabs button.active {
    color: var(--color-text-bright);
    border-bottom-color: var(--color-accent);
  }
  .name {
    margin-bottom: 0.25rem;
  }
  dl.facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 1rem;
    margin: 0 0 0.75rem 0;
  }
  dl.facts > div {
    display: contents;
  }
  dl.facts dt {
    color: rgba(128, 128, 128, 0.9);
  }
  dl.facts dd {
    margin: 0;
  }
  .value {
    font-variant-numeric: tabular-nums;
  }
  .bio {
    white-space: pre-wrap;
    max-width: 48rem;
  }
  .implant-row { display: flex; gap: 8px; align-items: center; width: 100%; text-align: left; }
  .implant-row small { display: block; opacity: .75; }
  ul.implants {
    list-style: none;
    margin: 0 0 0.75rem 0;
    padding: 0;
  }
  ul.implants li {
    padding: 0.35rem 0.5rem;
    min-height: 40px;
    display: flex;
    align-items: center;
    border-bottom: 1px solid rgba(128, 128, 128, 0.25);
  }
  .empty {
    color: rgba(128, 128, 128, 0.9);
  }
  /* ⚠ NO LOCAL `button` RULE HERE. It set `min-height: 40px` — which is
     exactly what the shared button already is (R8's touch minimum, 2.5rem in
     styles.css), so it changed nothing a player could see. What it did do,
     being a component-scoped rule, was outrank the layered stylesheet: this
     panel's Refresh ignored the strip's own sizing and left the Character
     Sheet window standing 10px taller than every other window's strip. A
     per-panel restatement of a shared rule costs nothing until the shared
     rule changes, and then it is the one panel that does not follow. */
  .good {
    color: #2e7d32;
  }
  .bad {
    color: #c62828;
  }
  @media (prefers-color-scheme: dark) {
    .good {
      color: #7fce82;
    }
    .bad {
      color: #ef8a8a;
    }
  }
</style>
