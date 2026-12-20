<script lang="ts">
  // The retail client's character selection screen (eve/client/script/ui/login/charSelection/characterSelection.py and
  // characterSlots.py): the account's characters side by side, each with its portrait, what it trains, its skill
  // points, its wallet and its mail, its ship and where it is; a slot to add one; the store's banner and, with
  // something to redeem, its bar.
  //
  // The store's, the rewards' and the redeem windows are a pilot's here, so choosing one of them asks for a character,
  // and it is opened as that character enters. Deleting a character is not offered: the bridge refuses those calls.
  import { onMount } from "svelte";
  import CorpLogo from "./CorpLogo.svelte";
  import { allianceLogoUrl, portraitUrl } from "./ownerImages.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { formatWholeIsk } from "./isk.ts";
  import { resolvedName } from "../store/names.ts";
  import { formatTemplate, locationKind, plainText } from "../bridge/clientWords.ts";
  import { formatNumeric } from "../bridge/pyNumbers.ts";
  import { intToRoman } from "../bridge/locationsList.ts";
  import { SHORT_INTERVAL_WORD_LABELS, shortWrittenInterval } from "../bridge/timeInterval.ts";
  import { securityStatusColor, shownSecurity } from "../bridge/systemSecurity.ts";
  import { dockedPlaceText, emptySlots, gameTime, pictureBounds, slotsInOrder, slotTraining, type PictureBounds } from "../bridge/characterSlot.ts";
  import { loadCharacterSelectionDetails, loadCorpLogoLibrary, type CharacterCreationState, type CharacterSelectionDetails, type CorpLogoLibrary } from "../app/api.ts";
  import type { AppFlow } from "../app/flow.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { CharacterSummary } from "../store/types.ts";

  type WindowAfterEntry = "newEdenStore" | "redeem" | "loginRewards";

  let { store, flow, creationState, enteringID, createdID, busy, error, onEnter, onCreate, onSignOut }: {
    store: ClientStore;
    flow: AppFlow;
    creationState: CharacterCreationState | null;
    /** The character being entered as, while one is. */
    enteringID: number | null;
    /** The character just made, picked out among the others. */
    createdID: number | null;
    busy: boolean;
    error: string;
    onEnter: (characterID: number, openAfter: WindowAfterEntry | null) => void;
    onCreate: () => void;
    onSignOut: () => void;
  } = $props();

  // Stable store identity; slice signals are Svelte-store-contract objects.
  // svelte-ignore state_referenced_locally
  const { character, names, words, redeem } = store;
  // svelte-ignore state_referenced_locally
  const ownerLogos = flow.ownerLogos;

  const art = (name: string): string => clientTexture(`res:/UI/Texture/classes/CharacterSelection/${name}.png`);
  const WORD = "UI/CharacterSelection/";
  const WORDS = ["AddCharacter", "NumSkillsCompleted", "NumUnreadMails", "NoUnreadMails", "NotDocked", "NoSkillTraining"].map((key) => WORD + key);
  const TRAINING_QUEUE = "UI/SkillQueue/TrainingQueue";
  const BALANCE_CHANGED = "UI/Neocom/Blink/ISKBalanceChanged";
  const REDEEMABLE_ITEMS = "UI/RedeemWindow/RedeemableItems";

  /** The client's own words for a label, or ours until they are read. */
  function say(label: string, ours: string, args: Record<string, string | number> = {}): string {
    const template = $words.templates[label];
    return typeof template === "string" ? plainText(formatTemplate(template, args, { nameOf: () => "" })) : ours;
  }

  const characters = $derived(slotsInOrder($character.characters));
  const empties = $derived(emptySlots(characters.length, creationState?.freeSlots ?? null));
  const slots = $derived(characters.length + empties);
  const entering = $derived(enteringID !== null);
  const still = $derived(busy || entering);

  let now = $state(gameTime(Date.now()));
  let openAfter = $state<WindowAfterEntry | null>(null);
  let details = $state.raw<CharacterSelectionDetails | null>(null);
  let logoLibrary = $state.raw<CorpLogoLibrary | null>(null);
  let shipBounds = $state.raw<Readonly<Record<number, PictureBounds>>>({});
  /** The image server's pictures that could not be had, by address. */
  let noPicture = $state.raw<ReadonlySet<string>>(new Set());
  const missing = (url: string): void => { noPicture = new Set([...noPicture, url]); };

  onMount(() => {
    flow.requestWords([...WORDS, ...SHORT_INTERVAL_WORD_LABELS, TRAINING_QUEUE, BALANCE_CHANGED, REDEEMABLE_ITEMS]);
    flow.loadOwnerLogos();
    // The account's tokens, which the bar is there for. A server with none to tell of shows no bar.
    void flow.loadRedeemTokens().catch(() => {});
    void loadCorpLogoLibrary(flow.requestOptions()).then((library) => (logoLibrary = library)).catch(() => {});
    const clock = setInterval(() => (now = gameTime(Date.now())), 15_000);
    return () => clearInterval(clock);
  });

  $effect(() => {
    const rows = characters;
    if (rows.length === 0) return;
    const each = (pick: (row: CharacterSummary) => number | null): number[] =>
      [...new Set(rows.map(pick).filter((id): id is number => id !== null && id > 0))];
    const ships = each((row) => row.shipTypeID);
    const skills = each((row) => row.skillTypeID);
    const corporations = each((row) => row.corporationID);
    const systems = each((row) => row.solarSystemID);
    flow.requestNames([
      ...[...ships, ...skills].map((id) => ({ kind: "type" as const, id })),
      ...[...corporations, ...each((row) => row.allianceID)].map((id) => ({ kind: "owner" as const, id })),
      ...systems.map((id) => ({ kind: "system" as const, id })),
      ...each((row) => row.stationID).map((id) => ({ kind: locationKind(id), id })),
    ]);
    flow.requestSystemSecurity(systems);
    let current = true;
    const stations = rows.flatMap((row) => (row.stationID && row.solarSystemID ? [{ stationID: row.stationID, solarSystemID: row.solarSystemID }] : []));
    void loadCharacterSelectionDetails({ shipTypeIDs: ships, skillTypeIDs: skills, corporationIDs: corporations, stations }, flow.requestOptions())
      .then((read) => { if (current) details = read; })
      .catch(() => {});
    return () => { current = false; };
  });

  const typeName = (id: number | null): string => resolvedName($names.resolved, "type", id, "");
  const ownerName = (id: number | null): string => resolvedName($names.resolved, "owner", id, "");

  const skillsLine = (row: CharacterSummary): string => row.finishedSkills
    ? say(`${WORD}NumSkillsCompleted`, `${row.finishedSkills} skills completed`, { skillCount: row.finishedSkills })
    : formatNumeric({ int: Math.trunc(row.skillPoints ?? 0) }, { useGrouping: true });
  const mailLine = (row: CharacterSummary): string => row.unreadMailCount
    ? say(`${WORD}NumUnreadMails`, `${row.unreadMailCount} unread mails`, { mailCount: row.unreadMailCount })
    : say(`${WORD}NoUnreadMails`, "No unread mails");
  const walletHint = (change: number): string =>
    `${say(BALANCE_CHANGED, "Balance changed")}\n${change > 0 ? "+" : ""}${formatWholeIsk(String(change), "round")}`;

  const interval = (ticks: bigint): string => shortWrittenInterval(ticks, $words.templates, "day", "minute") ?? "";
  const trainingOf = (row: CharacterSummary) => slotTraining(row, details?.skillRanks[String(row.skillTypeID)] ?? null, now);

  function placeLine(row: CharacterSummary): string {
    if (!row.stationID) return say(`${WORD}NotDocked`, "<<< undocked >>>");
    const name = resolvedName($names.resolved, locationKind(row.stationID), row.stationID, "Docked");
    const system = resolvedName($names.resolved, "system", row.solarSystemID, "");
    return `>>> ${dockedPlaceText(name, system, details?.stationPlaces[String(row.stationID)] ?? null)} <<<`;
  }

  function measureShip(typeID: number, picture: HTMLImageElement): void {
    const { naturalWidth: width, naturalHeight: height } = picture;
    const context = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
    if (!context || width === 0 || height === 0) return;
    context.drawImage(picture, 0, 0);
    shipBounds = { ...shipBounds, [typeID]: pictureBounds(context.getImageData(0, 0, width, height).data, width, height) };
  }

  const toggle = (id: WindowAfterEntry): void => { openAfter = openAfter === id ? null : id; };
  const choosing = $derived(openAfter === "newEdenStore" ? "Select a character to open the New Eden Store"
    : openAfter === "redeem" ? "Select a character to redeem items with"
    : openAfter === "loginRewards" ? "Select a character to open the login rewards" : "");

  /** Enter goes in as the first character (characterSelection.Confirm), where no button has the keyboard. */
  function onKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.repeat || still || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest("button")) return;
    const first = characters[0];
    if (first) onEnter(first.characterID, openAfter);
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="charsel" role="region" aria-label="Character selection" style:--slots={Math.max(1, slots)}
  style:--art-background={`url("${art("background")}")`} style:--art-glow={`url("${art("glowDotFrame")}")`}
  style:--art-select={`url("${art("selectFrame")}")`} style:--art-vignette={`url("${art("vignette")}")`}
  style:--art-grid={`url("${art("bigGrid")}")`}>
  <div class="head">
    <img class="logo" src={art("logo")} alt="EVE Online" />
    {#if error}<p class="notice error" role="alert">{error}</p>
    {:else if entering}<p class="notice" role="status">Entering...</p>
    {:else if choosing}<p class="notice" role="status">{choosing}</p>{/if}
  </div>

  <div class="slots">
    {#each characters as row, index (row.characterID)}
      {@const training = trainingOf(row)}
      {@const portrait = portraitUrl(details?.imageServer ?? null, row.characterID, 512)}
      {@const playerLogo = details?.corpLogos[String(row.corporationID)] ?? null}
      {@const npcLogo = $ownerLogos?.corporations[String(row.corporationID)] ?? null}
      {@const alliance = row.allianceID ? allianceLogoUrl(details?.imageServer ?? null, row.allianceID) : null}
      {@const security = row.solarSystemID === null ? null : $names.systemSecurity[row.solarSystemID] ?? null}
      {@const shipIcon = row.shipTypeID === null ? null : details?.shipIcons[String(row.shipTypeID)] ?? null}
      {@const bounds = row.shipTypeID === null ? undefined : shipBounds[row.shipTypeID]}
      <button type="button" class="slot" class:created={row.characterID === createdID} class:chosen={row.characterID === enteringID}
        style:--in={index} aria-label={row.characterName} aria-describedby={`charsel-${row.characterID}`} disabled={still}
        onclick={() => onEnter(row.characterID, openAfter)}>
        <span class="name-bar"><span>{row.characterName}</span></span>
        <span class="box" id={`charsel-${row.characterID}`}>
          <span class="portrait">
            {#if portrait && !noPicture.has(portrait)}
              <img class="face" alt="" src={portrait} onerror={() => missing(portrait)} />
            {:else}
              <img class="face silhouette" alt="" src={art("silhuette")} />
            {/if}
            <span class="corp" title={ownerName(row.corporationID)}>
              {#if playerLogo && logoLibrary && playerLogo.shapes.some((shape) => shape !== null)}
                <CorpLogo library={logoLibrary} logo={playerLogo} name={ownerName(row.corporationID)} />
              {:else if npcLogo}<img alt="" src={clientTexture(npcLogo)} />{/if}
            </span>
            {#if alliance && !noPicture.has(alliance)}
              <span class="alliance" title={ownerName(row.allianceID)}><img alt="" src={alliance} onerror={() => missing(alliance)} /></span>
            {/if}
          </span>
          {#if training}
            <span class="training">
              <span class="done" style:width={`${training.progress * 100}%`}></span>
              <b>{typeName(training.skillTypeID)} {intToRoman(training.level)}</b>
              <span class="left" title={training.queueTimeLeft === null ? undefined : `${say(TRAINING_QUEUE, "Training Queue")}\n${interval(training.queueTimeLeft)}`}>
                {interval(training.timeLeft)}{training.queueTimeLeft === null ? "" : " +"}</span>
            </span>
          {:else}
            <span class="training none"><b>{say(`${WORD}NoSkillTraining`, "No skill in training")}</b></span>
          {/if}
          <span class="line"><img alt="" src={art("skills")} /><span>{skillsLine(row)}</span></span>
          <span class="line"><img alt="" src={art("isk")} />
            <span title={row.balanceChange ? walletHint(row.balanceChange) : undefined}>{formatWholeIsk(String(row.balance ?? 0), "round")}
              {#if row.balanceChange}<img class="change" alt="" src={art(row.balanceChange > 0 ? "up" : "down")} />{/if}</span></span>
          <span class="line"><img alt="" src={art("mail")} /><span>{mailLine(row)}</span></span>
          <span class="place">
            <span class="ship">
              {#if shipIcon && row.shipTypeID !== null}
                {@const typeID = row.shipTypeID}
                <span class="hull" style:width={`${bounds?.width ?? 128}px`} style:height={`${bounds?.height ?? 128}px`}
                  style:--hull={`url("${clientTexture(shipIcon)}")`} style:--hull-at={`${-(bounds?.left ?? 0)}px ${-(bounds?.top ?? 0)}px`}></span>
                <img class="measured" alt="" src={clientTexture(shipIcon)} onload={(event) => measureShip(typeID, event.currentTarget as HTMLImageElement)} />
              {/if}
              <span class="ship-name">{typeName(row.shipTypeID)}</span>
            </span>
            <span class="location">
              <b>{#if security !== null}<span style:color={securityStatusColor(shownSecurity(security))}>{shownSecurity(security).toFixed(1)}</span>{/if}
                {resolvedName($names.resolved, "system", row.solarSystemID, "")}</b>
              <span>{placeLine(row)}</span>
            </span>
          </span>
        </span>
      </button>
    {/each}
    {#each { length: empties } as _, index (index)}
      {@const pending = index === 0 && Boolean(creationState?.pendingName)}
      {@const label = pending ? "Check character creation" : say(`${WORD}AddCharacter`, "Add Character")}
      <button type="button" class="slot empty" style:--in={characters.length + index} disabled={still} aria-label={label} onclick={onCreate}>
        <span class="name-bar"><span>{label}</span></span>
        <span class="box">
          <span class="portrait"><img class="face silhouette" alt="" src={art("silhuette")} /><img class="plus" alt="" src={art("plus2")} /></span>
          <span class="training none"></span>
          <span class="line"></span><span class="line add"><span>{label}</span></span><span class="line"></span>
          <span class="place"><span class="ship"></span><span class="location"></span></span>
        </span>
      </button>
    {/each}
  </div>

  <div class="features">
    <button type="button" class="store" class:picked={openAfter === "newEdenStore"} aria-pressed={openAfter === "newEdenStore"}
      aria-label="New Eden Store" disabled={still || characters.length === 0} onclick={() => toggle("newEdenStore")}>
      <img class="glow" alt="" src={clientTexture("res:/UI/Texture/Vgs/storeLogoGlow.png")} />
      <img alt="" src={clientTexture("res:/UI/Texture/Vgs/storeLogo.png")} />
    </button>
  </div>
  <button type="button" class="sign-out" disabled={still} onclick={onSignOut}>Log out</button>
  <button type="button" class="gift" class:picked={openAfter === "loginRewards"} aria-pressed={openAfter === "loginRewards"}
    aria-label="Login rewards" title="Login rewards" disabled={still || characters.length === 0} onclick={() => toggle("loginRewards")}>
    <img alt="" src={clientTexture("res:/UI/Texture/WindowIcons/gift.png")} />
  </button>
  {#if ($redeem.tokens?.length ?? 0) > 0}
    <button type="button" class="redeem" class:picked={openAfter === "redeem"} aria-pressed={openAfter === "redeem"}
      disabled={still || characters.length === 0} onclick={() => toggle("redeem")}>
      {say(REDEEMABLE_ITEMS, "Redeem Items")}
    </button>
  {/if}
</div>

<style>
  /* Sizes, colours and fades are the client's (characterSlots.py, charSelection/colors.py), in pixels. */
  .charsel { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; overflow: auto;
    background: #000 var(--art-background) center / auto 100% no-repeat; color: rgba(255, 255, 255, 0.75);
    font-family: "EVE Sans Neue", "Barlow Semi Condensed", "Segoe UI", sans-serif; animation: shown 1s ease-out both; }
  .charsel button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
  .charsel button:disabled { cursor: default; }
  .head { flex: 1 0 110px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    animation: shown 0.5s ease-out 0.5s both; }
  .logo { display: block; width: 205px; height: 81px; }
  .notice { margin: 0; padding: 2px 12px; background: rgba(20, 20, 20, 0.8); font-size: 14px; text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.6); }
  .notice.error { color: #ff8a7a; }

  .slots { flex: none; display: flex; justify-content: center; align-items: stretch; width: 100%; }
  .charsel .slot { position: relative; flex: none; display: flex; flex-direction: column;
    width: min(282px, calc((100vw - 100px) / var(--slots))); text-align: left; text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.6);
    animation: slot-in 0.5s ease-out calc(0.5s + 0.1s * var(--in)) both; }
  .slot:focus-visible { outline: none; }
  .name-bar { position: relative; display: flex; align-items: center; box-sizing: border-box; height: 28px; padding: 0 12px 4px 14px;
    font-size: 15px; font-weight: 700; letter-spacing: 1px; color: #fff; white-space: nowrap; overflow: hidden; }
  .name-bar::before { content: ""; position: absolute; inset: 0 6px 4px; background: rgba(20, 20, 20, 0.8); transition: inset 0.3s; }
  .name-bar span { position: relative; overflow: hidden; text-overflow: ellipsis; }
  .box { position: relative; flex: 1; display: flex; flex-direction: column; box-sizing: border-box; margin: 0 6px 6px; padding: 6px;
    background: rgba(0, 0, 0, 0.8); border: 1px solid rgba(100, 100, 100, 0.6); }
  /* the dotted glow round the box, and under the mouse the wide frame round the slot */
  .box::before { content: ""; position: absolute; inset: -2px; border: 5px solid transparent; border-image: var(--art-glow) 5 / 5px;
    opacity: 0.3; transition: opacity 0.3s; pointer-events: none; }
  .slot::after { content: ""; position: absolute; inset: 28px 0 0; border: 22px solid transparent; border-image: var(--art-select) 22 / 22px;
    opacity: 0; transition: opacity 0.3s; pointer-events: none; }

  .portrait { position: relative; display: block; width: 100%; aspect-ratio: 1; overflow: hidden; }
  .face { display: block; width: 100%; height: 100%; object-fit: cover; filter: grayscale(1) brightness(0.85); transition: filter 0.3s; }
  .silhouette { filter: brightness(0.5); }
  .corp, .alliance { position: absolute; bottom: 0; width: 48px; height: 48px; filter: grayscale(1) brightness(0.85); transition: filter 0.3s; }
  .corp { left: 0; }
  .alliance { right: 0; }
  .corp > img, .alliance > img { display: block; width: 48px; height: 48px; }
  .plus { position: absolute; left: calc(50% - 32px); top: calc(50% - 32px); width: 64px; height: 64px; opacity: 0.6; transition: opacity 0.3s; }

  .training { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 5px; box-sizing: border-box;
    flex: none; height: 30px; margin-top: 6px; padding: 0 6px; font-size: 13px; white-space: nowrap;
    background: rgba(20, 20, 20, 0.4); border: 1px solid rgba(100, 100, 100, 0.4); }
  .training b { position: relative; flex: 1; min-width: 0; overflow: hidden; mask-image: linear-gradient(to left, transparent, #000 12px); }
  .training .left { position: relative; }
  .training .done { position: absolute; inset: 0 auto 0 0; background: rgba(100, 100, 100, 0.2); border-right: 1px solid rgba(100, 100, 100, 0.7);
    transition: background-color 0.3s; }
  .training.none { color: rgba(255, 255, 255, 0.5); }

  .line { position: relative; display: flex; align-items: center; justify-content: space-between; box-sizing: border-box; flex: none; height: 20px;
    padding-right: 6px; border-bottom: 1px solid rgba(100, 100, 100, 0.15); font-size: 13px; }
  .line:nth-last-child(2) { border-bottom-color: transparent; }
  .training + .line { margin-top: 8px; }
  .line > img { width: 24px; height: 24px; margin: -2px 0; opacity: 0.75; }
  .line > span { display: flex; align-items: center; white-space: nowrap; }
  .line .change { width: 16px; height: 16px; }
  .line.add { justify-content: center; font-size: 14px; }

  .place { position: relative; flex: 1; display: flex; flex-direction: column; margin-top: 7px; border: 1px solid rgba(100, 100, 100, 0.4); overflow: hidden; }
  .place::before { content: ""; position: absolute; inset: 0; background: rgba(100, 100, 100, 0.1); mask: var(--art-grid) center; pointer-events: none; }
  .place::after { content: ""; position: absolute; inset: 0; background: rgba(20, 20, 20, 0.6); mask: var(--art-vignette) center / 100% 100%;
    transition: background-color 0.3s; pointer-events: none; }
  .ship { position: relative; z-index: 1; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
    min-height: 100px; box-sizing: border-box; padding: 14px 6px 22px; }
  /* The picture is light on black, and the client adds it to what is under it (TR2_SBM_ADD): its black shows nothing. */
  .hull { flex: none; display: block; background: #fff; mask: var(--hull) var(--hull-at) / 128px 128px no-repeat; mask-mode: luminance;
    opacity: 0.6; transition: opacity 0.3s; }
  .measured { position: absolute; visibility: hidden; }
  .ship-name { position: absolute; bottom: 4px; left: 0; right: 0; text-align: center; font: 11px "EVE Sans Neue Expanded", "EVE Sans Neue", sans-serif; }
  .location { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
    box-sizing: border-box; flex: none; height: 60px; padding: 0 4px; background: rgba(20, 20, 20, 0.4);
    border-top: 1px solid rgba(100, 100, 100, 0.4); font-size: 13px; text-align: center; transition: background-color 0.3s; }
  .location b { font-size: 15px; }
  .location > * { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* under the mouse, with the keyboard, and the one being entered as: in full colour */
  .charsel .slot:is(:hover:enabled, :focus-visible, .chosen, .created) { color: rgba(255, 255, 255, 0.9); }
  .slot:is(:hover:enabled, :focus-visible, .chosen, .created)::after,
  .slot:is(:hover:enabled, :focus-visible, .chosen, .created) .box::before,
  .slot:is(:hover:enabled, :focus-visible, .chosen) :is(.hull, .plus) { opacity: 1; }
  .slot:is(:hover:enabled, :focus-visible, .chosen) .name-bar::before { inset: 0 0 4px; }
  .slot:is(:hover:enabled, :focus-visible, .chosen) :is(.face:not(.silhouette), .corp, .alliance) { filter: none; }
  .slot:is(:hover:enabled, :focus-visible, .chosen) :is(.done, .location) { background: rgba(100, 100, 100, 0.3); }
  .slot:is(:hover:enabled, :focus-visible, .chosen) .place::after { background: rgba(255, 255, 255, 0.2); }
  .slot.chosen .box { animation: blink 0.1s linear 0.2s 2; }

  .features { flex: 1 0 110px; display: flex; align-items: center; justify-content: center; animation: shown 0.5s ease-out 1.5s both; }
  .store { position: relative; width: 270px; height: 90px; opacity: 0.8; transition: opacity 0.3s; }
  .store img { position: absolute; inset: 0; width: 270px; height: 90px; }
  .store .glow { opacity: 0; transition: opacity 0.3s; }
  .store:is(:hover:enabled, :focus-visible, .picked), .store:is(:hover:enabled, :focus-visible, .picked) .glow { opacity: 1; outline: none; }
  .charsel .sign-out { position: absolute; left: 30px; bottom: 50px; font-size: 13px; text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.6); }
  .charsel .sign-out:is(:hover:enabled, :focus-visible) { color: #fff; }
  .gift { position: absolute; right: 30px; bottom: 42px; width: 64px; height: 64px; opacity: 0.75; transition: opacity 0.3s; }
  .gift img { display: block; width: 64px; height: 64px; }
  .gift:is(:hover:enabled, :focus-visible, .picked) { opacity: 1; outline: none; filter: drop-shadow(0 0 6px rgba(255, 255, 255, 0.5)); }
  .charsel .redeem { flex: none; width: 100%; height: 35px; background: rgba(20, 20, 20, 0.8); border-top: 1px solid rgba(100, 100, 100, 0.6);
    font: 20px "EVE Sans Neue Condensed", "EVE Sans Neue", sans-serif; transition: background-color 0.3s; }
  .charsel .redeem:is(:hover:enabled, :focus-visible, .picked) { background: rgba(60, 60, 60, 0.8); color: #fff; outline: none; }

  /* Where the window is too low for it the ship goes and its name stays (SmallSlot.CollapseSlot). */
  @media (max-height: 860px) {
    .hull { display: none; }
    .ship { flex: none; height: 24px; min-height: 0; padding: 0; }
    .head, .features { flex-basis: 90px; }
  }
  @keyframes shown { from { opacity: 0; } }
  @keyframes slot-in { from { opacity: 0; transform: translateY(12px); } }
  @keyframes blink { 50% { opacity: 0.3; } }
  @media (prefers-reduced-motion: reduce) { .charsel, .charsel * { animation: none !important; transition: none !important; } }
</style>
