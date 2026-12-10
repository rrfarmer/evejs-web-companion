<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { bridgeAsk, type MapLocationInfo, type TypeMetaFacts } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import { characterAffiliationOf } from "../bridge/characterInfo.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { CombatLogReport } from "../bridge/combatLog.ts";
  import { combatReportBreakdown, hasPreviewGraphic, isCombatReportSpacePreview, KILL_REPORT_PATH, type CombatReportAttacker, type CombatReportItemLine } from "../bridge/combatReportBreakdown.ts";
  import { combatReportDate } from "../bridge/combatReportPresentation.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import { ContextMenu } from "../play/contextMenu.ts";
  import { techLevelIcon } from "../play/techLevelIcon.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import type { JsonValue } from "../bridge/wire.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName, type NameRef } from "../store/names.ts";
  import CorpLogo from "./CorpLogo.svelte";
  import OwnerPicture from "./OwnerPicture.svelte";
  import TypeIcon from "./TypeIcon.svelte";
  import { openFittingWindow } from "./fittingWindowTarget.ts";
  import { startLinkDrag } from "./linkFollowers.ts";
  import { showInfo, type InfoSubject } from "./showInfo.ts";
  import { typeItemMenuEntries } from "./typeItemMenu.ts";
  import { allianceLogoUrl, portraitDefaultPath, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";

  let { report, flow, store, onOpenIndustry, canShare, onShare, shareHint, onPortrait, onTypePreview }: {
    report: CombatLogReport; flow: AppFlow; store: ClientStore; onOpenIndustry: () => void;
    canShare: boolean; onShare: (event: DragEvent) => void; shareHint: string;
    onPortrait: (characterID: number) => void;
    onTypePreview: (typeID: number) => void;
  } = $props();
  const names = $derived(store.names), words = $derived(store.words);
  const imageServer = $derived(flow.imageServer), logos = $derived(flow.corpLogos), logoLibrary = $derived(flow.corpLogoLibrary);
  const breakdown = $derived(combatReportBreakdown(report));
  const saveWord = $derived(word("SaveFitting", "Save Fitting"));
  const simulateWord = $derived(say("UI/Fitting/FittingWindow/SimulateShipFitting", "Simulate Fitting"));
  const buyWord = $derived(say("UI/Market/MarketQuote/BuyAll", "Buy All"));
  const noAllianceLabel = "UI/PeopleAndPlaces/OwnerNotInAnyAlliance";
  const noAllianceArt = "/client-assets/shipBannerLayouts/defaultalliance.dds";
  let hull = $state<"ship" | "capsule" | null>(null);
  let canPreviewSpaceType = $state(false);
  let victimBadge = $state<ReturnType<typeof techLevelIcon>>(null);
  let working = $state(false);
  let actionError = $state("");
  const itemMenu = new ContextMenu();
  let menuRequest = 0;
  onDestroy(() => { menuRequest++; itemMenu.close(); });
  let selected = $state.raw<ReadonlySet<CombatReportItemLine>>(new Set());
  let includeHeaders = $state(false);
  let selectionAnchor: CombatReportItemLine | null = null;
  const itemLines = $derived(breakdown.sections.flatMap(section => section.lines));
  const itemBackground = clientTexture("res:/UI/Texture/classes/InvItem/bgNormal.png");
  let equipmentFacts = $state.raw<ReadonlyMap<number, TypeMetaFacts | null>>(new Map());
  $effect(() => {
    const equipmentTypes = [breakdown.final, breakdown.top, ...breakdown.others]
      .flatMap(attacker => attacker ? [attacker.shipTypeID, attacker.weaponTypeID] : []);
    const types = [...new Set([...itemLines.map(line => line.item.typeID), ...equipmentTypes].filter(Boolean))];
    equipmentFacts = new Map();
    if (!types.length) return;
    let current = true;
    void flow.typeFacts(types).then(facts => {
      if (current && facts) equipmentFacts = facts;
    }).catch(() => {});
    return () => { current = false; };
  });
  const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 0 });
  const say = (path: string, fallback: string, values: Record<string, JsonValue> = {}) =>
    plainText(formatTemplate($words.templates[path] || fallback, values, { nameOf: name }));
  const word = (key: string, fallback: string, values?: Record<string, JsonValue>) => say(KILL_REPORT_PATH + key, fallback, values);
  const unknown = $derived(say("UI/Common/Unknown", "Unknown"));
  const name = (kind: NameRef["kind"], id: number | null | undefined) => id ? resolvedName($names.resolved, kind, id, "") : "";
  const owner = (id: number | null) => name("owner", id) || unknown;
  const typeName = (id: number | null) => name("type", id) || unknown;
  const victimName = $derived(owner(report.victimCharacterID ?? report.victimCorporationID));
  const shipName = $derived(typeName(report.victimShipTypeID));
  const group = $derived(name("typeGroup", report.victimShipTypeID));
  const privateLocation = $derived.by(() => {
    const range = Math.floor((report.solarSystemID ?? 0) / 1_000_000);
    return range === 32 || range === 34 || range === 36;
  });
  let supplierAffiliation = $state.raw<{ supplier: number; corporationID: number | null; allianceID: number | null } | null>(null);
  const supplierCorp = $derived(supplierAffiliation?.supplier === report.killRightSupplied ? supplierAffiliation?.corporationID ?? null : null);
  const supplierAlliance = $derived(supplierAffiliation?.supplier === report.killRightSupplied ? supplierAffiliation?.allianceID ?? null : null);
  let noAllianceImage = $state<HTMLCanvasElement>();
  $effect(() => {
    const canvas = noAllianceImage;
    if (!canvas) return;
    let active = true;
    void import("../three/ddsTexture.ts").then(async ({ loadDds, decodeBcVolume }) => {
      const texture = await loadDds(noAllianceArt);
      try {
        const level = texture.mipmaps[0];
        const context = active ? canvas.getContext("2d") : null;
        if (!level || !context || !(level.data instanceof Uint8Array)) return;
        const { width, height } = level;
        canvas.width = width;
        canvas.height = height;
        const image = context.createImageData(width, height);
        image.data.set(decodeBcVolume(level.data, width, height, 1, true));
        context.putImageData(image, 0, 0);
      } finally {
        texture.dispose();
      }
    }).catch(() => {});
    return () => { active = false; };
  });
  $effect(() => {
    const supplier = report.killRightSupplied;
    supplierAffiliation = null;
    if (!supplier) return;
    let active = true;
    flow.requestWords([noAllianceLabel]);
    flow.requestNames([{ kind: "owner", id: supplier }]);
    void bridgeAsk(flow.requestOptions())("corpRegistry", "GetInfoWindowDataForChar", [supplier]).then(result => {
      if (!active) return;
      const { corporationID, allianceID } = characterAffiliationOf(result);
      supplierAffiliation = { supplier, corporationID, allianceID };
      flow.requestNames([corporationID, allianceID].flatMap(id => id ? [{ kind: "owner", id }] : []));
      if (corporationID) flow.requestCorpLogos([corporationID]);
    }).catch(() => {});
    return () => { active = false; };
  });

  let location = $state.raw<MapLocationInfo | null>(null);
  $effect(() => {
    flow.loadImageServer();
    flow.loadOwnerLogos();
    if (report.victimCorporationID) flow.requestCorpLogos([report.victimCorporationID]);
    if (report.victimShipTypeID) flow.requestNames([{ kind: "typeGroup", id: report.victimShipTypeID }]);
    flow.requestNames(breakdown.sections.flatMap(section => section.lines.map(({ item }) => ({ kind: "typeCategory", id: item.typeID }))));
    let active = true;
    const id = report.solarSystemID;
    location = null;
    if (id && !privateLocation) void flow.mapLocationShowInfo(id).then(result => { if (active) location = result; }).catch(() => {});
    return () => { active = false; };
  });
  $effect(() => {
    const typeID = report.victimShipTypeID;
    hull = null;
    canPreviewSpaceType = false;
    victimBadge = null;
    if (!typeID) return;
    const request = new AbortController();
    void flow.typeFacts([typeID]).then(async types => {
      if (request.signal.aborted) return;
      const type = types?.get(typeID);
      victimBadge = techLevelIcon(type?.metaGroupID);
      if (type?.categoryID == null) {
        const kind = await flow.combatReportFittingKind(typeID);
        if (!request.signal.aborted) hull = kind;
        return;
      }
      if (type.categoryID === 6) {
        hull = type.groupID === 29 ? "capsule" : "ship";
      } else if (isCombatReportSpacePreview(type.categoryID, type.groupID)) {
        const available = await hasPreviewGraphic(typeID, request.signal);
        if (!request.signal.aborted) canPreviewSpaceType = available;
      }
    }).catch(() => {});
    return () => request.abort();
  });

  async function fittingAction(action: "save" | "simulate" | "buy"): Promise<void> {
    if (working) return;
    working = true;
    actionError = "";
    try {
      if (action === "simulate") {
        await tick();
        openFittingWindow();
      }
      await flow.combatReportFittingAction(report, action);
    } catch (error) {
      actionError = panelErrorWords(error);
    } finally {
      working = false;
    }
  }

  const security = $derived(report.solarSystemID ? ($names.systemSecurity[report.solarSystemID] ?? location?.securityStatus ?? null) : null);
  const system = $derived(name("system", report.solarSystemID) || location?.name || unknown);
  const parents = $derived(location?.parents.filter(place => place.typeID === 4 || place.typeID === 3)
    .sort((left, right) => right.typeID - left.typeID) ?? []);
  const payout = $derived(Boolean(report.bountyClaimed || (report.loyaltyPoints ?? 0) > 0));
  const amount = (value: number | null) => value === null ? unknown : number(value) + " " + say("UI/Common/ISK", "ISK");

  function portrait(id: number | null, size: number): string[] {
    const picture = id ? portraitUrl($imageServer, id, size) : null;
    return [...(picture ? [picture] : []), clientTexture(portraitDefaultPath(size))];
  }

  function damageOf(attacker: CombatReportAttacker, finalBlow: boolean): string {
    const percentage = report.damageTaken ? attacker.damage / report.damageTaken * 100
      : finalBlow ? 0 : { type: "long", value: "0" };
    return word("DamageDone", "{[numeric]damage, useGrouping, decimalPlaces=0} ({[numeric]percentage, decimalPlaces=1}%)", { damage: attacker.damage, percentage });
  }

  function info(typeID: number, event: MouseEvent | KeyboardEvent): void {
    showInfo({ kind: "type", typeID }, { shift: event.shiftKey });
  }

  function corporation(corporationID: number): InfoSubject {
    return corporationID >= 500000 && corporationID < 599999
      ? { kind: "faction", factionID: corporationID }
      : { kind: "corporation", corporationID };
  }

  async function openItemMenu(event: MouseEvent | KeyboardEvent, typeID: number): Promise<void> {
    event.preventDefault();
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event instanceof MouseEvent ? event.clientX : bounds.left;
    const y = event instanceof MouseEvent ? event.clientY : bounds.bottom;
    const request = ++menuRequest;
    itemMenu.close();
    const facts = equipmentFacts.has(typeID) ? equipmentFacts.get(typeID) ?? null
      : (await flow.typeFacts([typeID]).catch(() => null))?.get(typeID) ?? null;
    if (request !== menuRequest) return;
    const entries = typeItemMenuEntries(typeID, typeName(typeID), facts, say, {
      infoShift: event.shiftKey,
      showBlueprint: category => {
        flow.requestIndustryBlueprintPreview(typeID, category !== 34);
        onOpenIndustry();
      },
    });
    itemMenu.open(x, y, entries);
  }

  function select(line: CombatReportItemLine, event: MouseEvent): void {
    const next = new Set(event.ctrlKey || event.metaKey ? selected : []);
    if (event.shiftKey && selectionAnchor) {
      const start = itemLines.indexOf(selectionAnchor), end = itemLines.indexOf(line);
      for (const item of itemLines.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(item);
    } else if (next.has(line)) next.delete(line);
    else next.add(line);
    if (!event.shiftKey) selectionAnchor = line;
    selected = next;
    if (!event.ctrlKey && !event.metaKey) includeHeaders = false;
  }

  function sectionLabel(section: (typeof breakdown.sections)[number]): string {
    return section.name === "Other" ? section.fallback : word(section.name, section.fallback);
  }

  function itemClipboardText(): string {
    const copyAll = selected.size === 0 && !includeHeaders;
    return breakdown.sections.flatMap(section => [
      ...(copyAll || includeHeaders ? [sectionLabel(section)] : []),
      ...section.lines.filter(item => copyAll || selected.has(item)).map(item => [
        typeName(item.item.typeID), String(item.quantity), blueprintKind(item),
        item.result === "destroyed" ? word("Destroyed", "Destroyed") : word("Dropped", "Dropped"),
      ].join("\t")),
    ]).join("\n");
  }

  function copyItems(event: ClipboardEvent): void {
    if (!event.clipboardData) return;
    const text = itemClipboardText();
    if (!text) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  }

  function clipboardShortcut(event: KeyboardEvent): void {
    if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "a" && key !== "c") return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "a") {
      selected = new Set(itemLines);
      includeHeaders = true;
    } else {
      const text = itemClipboardText();
      if (text) void navigator.clipboard.writeText(text).catch(cause => { actionError = panelErrorWords(cause); });
    }
  }

  function blueprintKind(line: CombatReportItemLine): string {
    const category = equipmentFacts.get(line.item.typeID)?.categoryID;
    if (category !== 9 && (category != null || name("typeCategory", line.item.typeID).toLowerCase() !== "blueprint")) return "";
    return line.item.singleton === 2 ? say("UI/Generic/Copy", "Copy") : say("UI/Generic/Original", "Original");
  }
</script>

{#snippet reportLink(target: InfoSubject, label: string)}
  <button type="button" class="report-info-link" title={label}
    onclick={event => showInfo(target, { shift: event.shiftKey })}>{label}</button>
{/snippet}

{#snippet corpPicture(id: number | null, size: number)}
  <div class="corporation-picture" style:width="{size}px" style:height="{size}px">
    {#if id && $logos[id] && $logoLibrary}
      <CorpLogo library={$logoLibrary} logo={$logos[id]!} name={owner(id)} />
    {:else}
      <OwnerPicture name={owner(id)} urls={[]} {size} />
    {/if}
  </div>
{/snippet}

{#snippet victimShipPicture()}
  <TypeIcon typeID={report.victimShipTypeID} name={shipName} size="lg" />
  {#if victimBadge}
    <img class="ship-badge" src={clientTexture(victimBadge.path)} width="16" height="16" alt="" title={victimBadge.hint} />
  {/if}
{/snippet}

{#snippet attackerCard(attacker: CombatReportAttacker, finalBlow = false)}
  {@const displayName = attacker.characterID ? owner(attacker.characterID) : typeName(attacker.shipTypeID)}
  {@const affiliation = attacker.allianceID || attacker.factionID}
  {@const portraitHint = [displayName, attacker.corporationID ? owner(attacker.corporationID) : "",
    affiliation ? owner(affiliation) : ""].filter(Boolean).join("\n")}
  {@const damage = attacker.weaponTypeID ? damageOf(attacker, finalBlow) : ""}
  <div class="attacker" data-attacker={attacker.characterID || attacker.corporationID} data-damage={attacker.damage}>
    {#if attacker.characterID}
      <button type="button" class="report-image-link" aria-label={displayName} title={portraitHint}
        onclick={event => showInfo({ kind: "character", characterID: attacker.characterID }, { shift: event.shiftKey })}>
        <OwnerPicture name={displayName} urls={portrait(attacker.characterID, 64)} size={64} />
      </button>
    {:else}
      <OwnerPicture name={displayName} urls={portrait(null, 64)} size={64} />
    {/if}
    <div class="attacker-equipment">
      {#each [attacker.shipTypeID, attacker.weaponTypeID] as typeID, index}
        {#if typeID}
          {@const badge = techLevelIcon(equipmentFacts.get(typeID)?.metaGroupID)}
          <button type="button" class="report-image-link attacker-type" aria-label={typeName(typeID)} title={index === 1 ? typeName(typeID) + "\n" + damage : typeName(typeID)}
            style:background-image={'url("' + itemBackground + '")'}
            onclick={event => info(typeID, event)}>
            <TypeIcon {typeID} name={typeName(typeID)} size="md" />
            {#if badge}
              <img class="ship-badge" src={clientTexture(badge.path)} width="12" height="12" alt="" title={badge.hint} />
            {/if}
          </button>
        {/if}
      {/each}
    </div>
    <div class="attacker-details">
      {#if attacker.characterID}
        {@render reportLink({ kind: "character", characterID: attacker.characterID }, displayName)}
      {:else}<strong title={displayName}>{displayName}</strong>{/if}
      {#if attacker.corporationID}{@render reportLink(corporation(attacker.corporationID), owner(attacker.corporationID))}{/if}
      {#if affiliation}
        {@render reportLink(attacker.allianceID ? { kind: "alliance", allianceID: affiliation } : { kind: "faction", factionID: affiliation }, owner(affiliation))}
      {/if}
      {#if attacker.weaponTypeID}<small class="damage-done">{damage}</small>{/if}
    </div>
  </div>
{/snippet}

<div class="kill-report" data-kill-report-id={report.killID}>
  <div class="victim">
    <div class="victim-images">
      {#if report.victimCharacterID}
        {@const characterID = report.victimCharacterID}
        <button type="button" class="report-image-link victim-picture" aria-label={victimName}
          draggable={canShare} ondragstart={onShare} onclick={() => onPortrait(characterID)} title={victimName + " · " + shareHint}>
          <OwnerPicture name={victimName} urls={portrait(report.victimCharacterID, 128)} size={128} />
        </button>
      {:else if report.victimCorporationID}
        {@const id = report.victimCorporationID}
        <button type="button" class="report-image-link victim-picture" aria-label={owner(id)} title={shareHint}
          draggable={canShare} ondragstart={onShare} onclick={event => showInfo(corporation(id), { shift: event.shiftKey })}>
          {@render corpPicture(id, 128)}
        </button>
      {:else}
        {@render corpPicture(null, 128)}
      {/if}
      {#if (hull || canPreviewSpaceType) && report.victimShipTypeID}
        {@const typeID = report.victimShipTypeID}
        <button type="button" class="report-image-link ship-image" aria-label={shipName}
          draggable={canShare} ondragstart={onShare} title={shipName + " · " + shareHint}
          onclick={event => {
            if (hull) showInfo({ kind: "type", typeID }, { shift: event.shiftKey, selectSkins: true });
            else onTypePreview(typeID);
          }}>
          {@render victimShipPicture()}
        </button>
      {:else}
        <div class="ship-image" role="presentation" draggable={canShare} ondragstart={onShare} title={shareHint}>
          {@render victimShipPicture()}
        </div>
      {/if}
    </div>
    <div class="victim-details">
      <h2>
        {#if report.victimCharacterID}
          {@render reportLink({ kind: "character", characterID: report.victimCharacterID }, victimName)}
        {:else if report.victimShipTypeID}
          {@render reportLink({ kind: "type", typeID: report.victimShipTypeID }, shipName)}
        {:else}{shipName}{/if}
      </h2>
      {#if report.victimCorporationID}
        {@const id = report.victimCorporationID}
        {@const alliance = report.victimAllianceID}
        {@const faction = report.victimFactionID}
        <div class="victim-affiliation">
          <button type="button" class="report-image-link" aria-label={owner(id)} title={owner(id)}
            onclick={event => showInfo(corporation(id), { shift: event.shiftKey })}>{@render corpPicture(id, 32)}</button>
          {#if alliance || faction}
            {@const affiliation = alliance ?? faction!}
            {@const target: InfoSubject = alliance ? { kind: "alliance", allianceID: affiliation } : { kind: "faction", factionID: affiliation }}
            {@const logo = alliance ? allianceLogoUrl($imageServer, alliance) : null}
            <button type="button" class="report-image-link" aria-label={owner(affiliation)} title={owner(affiliation)}
              onclick={event => showInfo(target, { shift: event.shiftKey })}>
              <OwnerPicture name={owner(affiliation)} urls={logo ? [logo] : []} size={32} />
            </button>
          {/if}
          <div>
            {@render reportLink(corporation(id), owner(id))}
            {#if alliance}<br />{@render reportLink({ kind: "alliance", allianceID: alliance }, owner(alliance))}
            {:else if faction}<br />{@render reportLink({ kind: "faction", factionID: faction }, owner(faction))}{/if}
          </div>
        </div>
      {/if}
      {#if report.victimCharacterID && report.victimShipTypeID}
        <div class="destroyed-ship">{@render reportLink({ kind: "type", typeID: report.victimShipTypeID }, shipName)}{group ? " (" + group + ")" : ""}</div>
      {/if}
      <time>{combatReportDate(report)}</time>
      <div class="kill-location">
        {#if privateLocation}
          {say("UI/Abyss/AbyssalDepths", "Abyssal Depths")}
        {:else if report.solarSystemID}
          {@render reportLink({ kind: "mapLocation", typeID: 5, itemID: report.solarSystemID }, system)}{#if security !== null}{" "}<span class="kill-location-security" style:color={securityStatusColor(shownSecurity(security))}>{shownSecurity(security).toFixed(1)}</span>{/if}{#each parents as place}{" < "}{@render reportLink({ kind: "mapLocation", typeID: place.typeID, itemID: place.itemID }, place.name)}{/each}
        {:else}{unknown}{/if}
      </div>
    </div>
  </div>

  <div class="report-columns">
    <div class="involved">
      {#if report.killRightSupplied}
        {@const id = report.killRightSupplied}
        <div class="killed-on-behalf">
          <h3>{word("KilledOnBehalf", "Killed on behalf of")}</h3>
          <div class="supplier-card">
            <button type="button" class="report-image-link supplier-portrait" aria-label={owner(id)}
              title={[id, supplierCorp, supplierAlliance].filter(value => value !== null).map(owner).join("\n")}
              onclick={event => showInfo({ kind: "character", characterID: id }, { shift: event.shiftKey })}>
              <OwnerPicture name={owner(id)} urls={portrait(id, 64)} size={64} />
            </button>
            {#if supplierCorp}
              <div class="supplier-logos">
                <button type="button" class="report-image-link" aria-label={owner(supplierCorp)} title={owner(supplierCorp)}
                  onclick={event => showInfo(corporation(supplierCorp!), { shift: event.shiftKey })}>{@render corpPicture(supplierCorp, 32)}</button>
                {#if supplierAlliance}
                  {@const logo = allianceLogoUrl($imageServer, supplierAlliance)}
                  <button type="button" class="report-image-link" aria-label={owner(supplierAlliance)} title={owner(supplierAlliance)}
                    onclick={event => showInfo({ kind: "alliance", allianceID: supplierAlliance! }, { shift: event.shiftKey })}>
                    <OwnerPicture name={owner(supplierAlliance)} urls={logo ? [logo] : []} size={32} />
                  </button>
                {:else}
                  <canvas class="supplier-no-alliance" bind:this={noAllianceImage} data-texture={noAllianceArt}
                    title={say(noAllianceLabel, "{corpName} is not in any alliance.", { corpName: owner(supplierCorp) })}></canvas>
                {/if}
              </div>
            {/if}
            <div class="supplier-names">
              {@render reportLink({ kind: "character", characterID: id }, owner(id))}
              {#if supplierCorp}{@render reportLink(corporation(supplierCorp), owner(supplierCorp))}{/if}
              {#if supplierAlliance}{@render reportLink({ kind: "alliance", allianceID: supplierAlliance }, owner(supplierAlliance))}{/if}
            </div>
          </div>
        </div>
      {/if}
      <h3 class="party-count">{word("InvolvedParties", "Involved Parties ({parties})", { parties: breakdown.parties })}</h3>
      <div class="damage-taken">{word("TotalDamage", "{damage} Total Damage Taken", { damage: report.damageTaken ?? 0 })}</div>
      {#if breakdown.final}
        <div class="final-blow"><h4>{word("FinalBlow", "Final blow")}</h4>{@render attackerCard(breakdown.final, true)}</div>
      {/if}
      {#if breakdown.top}
        <div class="top-damage"><h4>{word("TopDamage", "Top damage")}</h4>{@render attackerCard(breakdown.top)}</div>
      {/if}
      {#if breakdown.others.length}
        <div class="other-attackers">{#each breakdown.others as attacker}{@render attackerCard(attacker)}{/each}</div>
      {/if}
    </div>
    <div class="fitting-breakdown">
      <h3>{word("FittingAndContent", "Fitting and content")}</h3>
      <div class="item-groups">
        {#each breakdown.sections as section (section.name)}
          <div class="item-group" data-rack={section.name}>
            <h4>
              <img src={clientTexture("res:/UI/Texture/Icons/" + section.icon + ".png")} width="24" height="24" alt="" />
              <span>{sectionLabel(section)}</span>
            </h4>
            {#each section.lines as line}
              {@const type = typeName(line.item.typeID)}
              {@const blueprint = blueprintKind(line)}
              {@const badge = techLevelIcon(equipmentFacts.get(line.item.typeID)?.metaGroupID)}
              {@const suffix = blueprint ? " (" + blueprint.toLowerCase() + ")" : ""}
              <button type="button" class="kill-item" class:dropped={line.result === "dropped"} data-type={line.item.typeID}
                data-result={line.result} data-depth={line.depth} style:padding-inline-start="{16 + line.depth * 16}px"
                aria-pressed={selected.has(line)} draggable="true"
                onclick={event => select(line, event)} ondblclick={event => info(line.item.typeID, event)}
                oncontextmenu={event => void openItemMenu(event, line.item.typeID)}
                onkeydown={event => {
                  if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") void openItemMenu(event, line.item.typeID);
                  else if (event.key === "Enter") { event.preventDefault(); info(line.item.typeID, event); }
                  else clipboardShortcut(event);
                }}
                oncopy={copyItems}
                ondragstart={event => startLinkDrag(event, "showinfo:" + line.item.typeID, type)}>
                <span class="kill-item-picture" style:background-image={`url("${itemBackground}")`}>
                  <TypeIcon typeID={line.item.typeID} name={type} />
                  {#if badge}<img class="kill-item-badge" src={clientTexture(badge.path)} width="12" height="12" alt="" title={badge.hint} />{/if}
                </span>
                <span class="item-name" title={type + suffix}>{type}{suffix}</span>
                <span class="quantity">{number(line.quantity)}</span>
              </button>
            {/each}
          </div>
        {:else}
          <div class="empty-items">{say("UI/Corporations/Assets/NoItemsFound", "No items found")}</div>
        {/each}
      </div>
      <div class="report-totals">
        <div class="total-worth"><span>{word("TotalWorth", "Total worth")}</span><strong>{amount(report.iskLost || null)}</strong></div>
        {#if payout}
          <div class="total-destroyed"><span>{word("PendInsurance", "Destroyed")}</span><span>{amount(report.iskDestroyed)}</span></div>
          {#if (report.loyaltyPoints ?? 0) > 0}
            <div class="loyalty"><span>{word("LPPaidOut", "LP paid out")}</span>
              <span>{say("UI/LPStore/AmountLP", "{lpAmount} LP", { lpAmount: number(report.loyaltyPoints!) })}</span></div>
          {/if}
          {#if report.bountyClaimed}<div class="bounty"><span>{word("BountyPaidOut", "Bounty paid out")}</span><span>{amount(report.bountyClaimed)}</span></div>{/if}
        {/if}
      </div>
      {#if hull && breakdown.sections.length}
        <div class="fitting-actions" aria-busy={working}>
          {#if hull === "ship"}
            <button type="button" class="minor report-save-fit" disabled={working} onclick={() => fittingAction("save")}>{saveWord}</button>
            <button type="button" class="minor report-simulate-fit" disabled={working} onclick={() => fittingAction("simulate")}>{simulateWord}</button>
          {/if}
          <button type="button" class="minor report-buy-all" disabled={working} onclick={() => fittingAction("buy")}>{buyWord}</button>
        </div>
        {#if actionError}<div class="action-error" role="status">{actionError}</div>{/if}
      {/if}
    </div>
  </div>
</div>

<style>
  .kill-report { display: flex; flex-direction: column; height: 100%; gap: 12px; container-type: inline-size; }
  .victim { display: flex; align-items: flex-start; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--color-line); }
  .victim-images { display: flex; gap: 3px; }
  .victim-picture, .ship-image { line-height: 0; }
  .victim-images [draggable="true"] { cursor: grab; }
  .report-info-link, .report-image-link { border: 0; background: transparent; padding: 0; font: inherit; color: inherit; text-align: start; }
  .report-info-link { color: var(--color-accent-bright); }
  .report-info-link:hover { text-decoration: underline; }
  .report-image-link { line-height: 0; flex: none; }
  .ship-image { position: relative; width: 128px; height: 128px; flex: none; }
  .ship-badge { position: absolute; top: 0; left: 0; }
  .ship-image :global(.type-icon) { width: 100%; height: 100%; }
  .corporation-picture { display: grid; flex: none; place-items: center; overflow: hidden; }
  .corporation-picture > :global(*) { width: 100%; height: 100%; }
  .victim-details { display: flex; flex-direction: column; justify-content: center; min-width: 0; min-height: 128px; }
  h2, h3, h4 { margin: 0; font-weight: 500; }
  h2 { font-size: 18px; }
  h3 { font-size: 15px; margin-bottom: 4px; }
  h4 { font-size: 12px; margin-bottom: 3px; color: var(--color-muted); }
  .victim-affiliation { display: flex; align-items: center; gap: 6px; margin: 5px 0; }
  .destroyed-ship, time { display: block; }
  time, .kill-location { color: var(--color-muted); }
  .kill-location { overflow-wrap: anywhere; }
  .report-columns { display: grid; grid-template-columns: minmax(210px, 42%) minmax(0, 1fr); gap: 12px; flex: 1; min-height: 0; }
  .involved, .fitting-breakdown { min-width: 0; }
  .involved { display: flex; flex-direction: column; overflow: auto; scrollbar-width: thin; }
  .fitting-breakdown { display: flex; flex-direction: column; min-height: 0; }
  .final-blow, .top-damage, .killed-on-behalf { margin: 10px 0; }
  .supplier-card { display: flex; align-items: center; min-height: 64px; background: #bc343420; }
  .supplier-logos { display: grid; flex: none; width: 32px; }
  .supplier-no-alliance { width: 32px; height: 32px; opacity: .3; }
  .supplier-names { display: grid; justify-items: start; gap: 2px; padding-inline: 6px; min-width: 0; }
  .attacker { display: flex; align-items: flex-start; gap: 4px; min-width: 0; }
  .attacker-equipment { display: flex; flex-direction: column; width: 32px; flex: none; }
  .attacker-type { position: relative; background-size: cover; }
  .attacker-equipment :global(.type-icon) { width: 32px; height: 32px; }
  .attacker-details { align-self: stretch; display: flex; flex-direction: column; min-width: 0; padding-inline-start: 3px; font-size: 12px; }
  .attacker-details > :is(strong, button) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; }
  .attacker-details .damage-done { margin-top: auto; color: var(--color-muted); }
  .other-attackers { display: grid; gap: 3px; padding-top: 6px; border-top: 1px solid var(--color-line); }
  .damage-taken, .total-destroyed > :last-child { color: var(--color-danger); }
  .item-groups { flex: 1; overflow: auto; scrollbar-width: thin; }
  .item-group h4 { display: flex; align-items: center; gap: 6px; height: 27px; margin: 0; background: var(--color-panel-2); }
  .item-group h4 img { flex: none; }
  .item-group h4 span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kill-item { display: flex; align-items: center; gap: 5px; min-height: 26px; width: 100%; padding: 0 6px;
    border: 0; background: transparent; color: inherit; font: inherit; text-align: start; cursor: default; }
  .kill-item-picture { position: relative; flex: none; width: 24px; height: 24px; background-size: 24px; }
  .kill-item-picture > :global(.type-icon) { position: absolute; top: 1px; width: 100%; height: 100%; }
  .kill-item-badge { position: absolute; top: 0; left: 0; width: 12px; height: 12px; }
  .kill-item.dropped { background: color-mix(in srgb, #658e72 23%, transparent); }
  .kill-item:hover, .kill-item[aria-pressed="true"] { box-shadow: inset 0 0 0 1px var(--color-line-strong); }
  .item-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .quantity { font-variant-numeric: tabular-nums; }
  .empty-items { padding: 6px; color: var(--color-muted); }
  .report-totals { margin-top: 10px; border-top: 1px solid var(--color-line); padding-top: 5px; }
  .report-totals > div { display: flex; justify-content: space-between; gap: 6px; }
  .fitting-actions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--color-line); }
  .report-buy-all { margin-inline-start: auto; }
  .action-error { color: var(--color-danger); }
  .total-worth { font-size: 14px; margin-bottom: 3px; }
  .loyalty > :last-child, .bounty > :last-child { color: var(--color-good); }
  @container (max-width: 480px) {
    .victim { flex-wrap: wrap; }
    .victim-details { min-height: 0; width: 100%; }
    .report-columns { grid-template-columns: minmax(0, 1fr); }
    .involved, .item-groups { overflow: visible; }
    .ship-image { max-width: 40vw; }
  }
</style>
