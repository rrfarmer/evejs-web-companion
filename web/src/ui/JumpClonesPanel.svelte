<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { AppFlow } from "../app/flow.ts";
  import { CLONE_JUMP_COOLDOWN_ATTRIBUTE, cloneBayAvailable, cloneJumpCooldownEnd, jumpCloneLocationKind, type CloneJumpQuote, type JumpClone, type JumpCloneState } from "../bridge/jumpClones.ts";
  import { panelErrorWords } from "../bridge/refusals.ts";
  import type { ClientStore } from "../store/clientStore.ts";
  import { resolvedName } from "../store/names.ts";
  import { formatTemplate, plainText } from "../bridge/clientWords.ts";
  import { defaultCloneIdentity } from "../bridge/pythonRandom.ts";
  import { deriveDocked } from "./tabs.ts";
  import { arrangeClones, clonePreferences, cloneValue, jumpTimeLeft, type CloneLocation } from "./jumpCloneList.ts";
  import { showInfo } from "./showInfo.ts";
  import TypeIcon from "./TypeIcon.svelte";

  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  const station = $derived(store.station);
  const flight = $derived(store.flight);
  const dogma = $derived(store.dogma);
  const names = $derived(store.names);
  const docked = $derived(deriveDocked($flight.status, $station.online));
  const dockedAt = $derived(docked
    ? ($flight.status ?? $station.online)?.structureID ?? ($flight.status ?? $station.online)?.stationID ?? null
    : null);
  const place = $derived.by(() => {
    const online = $station.online;
    const status = $flight.status;
    if (!docked) return null;
    const structureID = status ? status.structureID : online?.structureID;
    if (structureID) return cloneBayAvailable($station.structureServiceIDs, true) ? structureID : null;
    const stationID = status ? status.stationID : online?.stationID;
    const current = $station.station;
    return current && current.stationID === stationID && cloneBayAvailable(current.serviceIDs, false)
      ? current.stationID : null;
  });
  const label = (row: JumpClone) => {
    const kind = locations.get(row.locationID);
    const named = resolvedName($names.resolved, kind === "ship" ? "evelocation" : jumpCloneLocationKind(row.locationID), row.locationID, "");
    if (named && named !== "Unnamed item" && named !== "Unknown location") return named;
    return kind === "ship" ? "Clone vat ship" : "Unknown location";
  };
  const words = $derived(store.words);
  // jumpClonesPanel JumpClone.name: its own name, else default_name (DefaultCloneName with the four-character identity
  // random.Random(clone_id) draws)
  const DEFAULT_CLONE_NAME = "UI/CharacterSheet/CharacterSheetWindow/JumpCloneScroll/DefaultCloneName";
  const SET_NAME = "UI/Menusvc/SetName", TYPE_NEW_NAME = "UI/Menusvc/TypeInNewName";
  const word = (key: string, fallback: string) => {
    const template = $words.templates[key];
    return typeof template === "string" ? plainText(formatTemplate(template, {}, { nameOf: () => "" })) : fallback;
  };
  const cloneName = (row: JumpClone) => {
    if (row.name) return row.name;
    const identity = defaultCloneIdentity(row.id);
    const template = $words.templates[DEFAULT_CLONE_NAME];
    return typeof template === "string" ? plainText(formatTemplate(template, { identity }, { nameOf: () => "" })) : `Clone JC-${identity}`;
  };
  const isk = (price: number) => price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ISK";
  let cloneState = $state.raw<JumpCloneState | null>(null);
  const rows = $derived(cloneState?.clones);
  let now = $state(Date.now());
  const cooldownEnd = $derived.by(() => {
    const lastJump = cloneState?.lastJumpMs;
    if (lastJump == null) return null;
    const allInfo = $dogma.allInfo;
    const matches = (attribute: { attributeID: number }) => attribute.attributeID === CLONE_JUMP_COOLDOWN_ATTRIBUTE;
    const hours = allInfo?.shipModifiedCharAttributes?.attributes.find(matches)?.value
      ?? allInfo?.character?.attributes.find(matches)?.value;
    return cloneJumpCooldownEnd(lastJump, hours);
  });
  const remaining = $derived(cooldownEnd === null ? 0 : Math.max(0, Math.ceil((cooldownEnd - now) / 1000)));
  $effect(() => {
    if (cooldownEnd === null || cooldownEnd <= Date.now()) return;
    now = Date.now();
    const timer = setInterval(() => {
      now = Date.now();
      if (now >= (cooldownEnd ?? 0)) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  });
  const ROOT = "UI/CharacterSheet/CharacterSheetWindow/JumpCloneScroll/";
  const listWords = [
    "FilterHeader", "FilterByAll", "FilterByStation", "FilterByShip", "FilterByStructure",
    "ArrangeByHeader", "ArrangeByLocation", "ArrangeByName", "ArrangeByImplantCount", "SortHeader",
    "SortOrderAscending", "SortOrderDescending", "InCurrentLocation", "NoImplantsInstalled", "NextCloneJump",
    "CloneJumpAvailable", "NoJumpClonesMatchFilter", "NoJumpClonesFound",
    "JumpCooldownError", "JumpNotDockedError", "Jumping", "Jump", "Rename", "Destroy",
  ];
  const caption = (key: string, fallback: string) => word(ROOT + key, fallback);
  const pilot = $derived($station.online?.characterID);
  const preferenceKey = $derived(pilot ? `companion.character.${pilot}.jumpClones` : null);
  let preferences = $state(clonePreferences(null));
  $effect(() => {
    const key = preferenceKey;
    try { preferences = clonePreferences(key ? localStorage.getItem(key) : null); }
    catch { preferences = clonePreferences(null); }
  });
  $effect(() => {
    const key = preferenceKey;
    if (key) try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* Storage is optional. */ }
  });

  let locations = $state.raw<ReadonlyMap<number, CloneLocation>>(new Map());
  let prices = $state.raw<ReadonlyMap<number, number | null> | null>(null);
  let jumping = $state<number | null>(null);
  const controlling = $derived(!!$flight.status?.structureID && $flight.status.shipID === $flight.status.structureID);
  const visible = $derived(arrangeClones((rows ?? []).map(clone => ({
    clone, name: cloneName(clone), kind: locations.get(clone.locationID) ?? "unknown", location: label(clone),
  })), dockedAt, preferences));
  const installedHere = $derived(rows?.filter(clone => clone.locationID === dockedAt).length ?? 0);
  const capacity = $derived.by(() => {
    const all = $dogma.allInfo;
    for (const item of [all?.shipModifiedCharAttributes, all?.character]) {
      const value = item?.attributes.find(a => a.attributeID === 979)?.value;
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.floor(value);
    }
    return null;
  });

  function toggleImplants(id: number) {
    const expanded = preferences.expanded.filter(key => rows?.some(row => row.id === key));
    preferences.expanded = expanded.includes(id) ? expanded.filter(key => key !== id) : [...expanded, id];
  }
  const implantName = (id: number) => resolvedName($names.resolved, "type", id, "Unknown implant");
  const estimated = (ids: readonly number[]) => {
    const amount = cloneValue(ids, prices);
    return amount === null ? "Unknown" : amount.toLocaleString(undefined, { maximumFractionDigits: 0 }) + " ISK";
  };
  function jumpBlock(row: JumpClone): string {
    if (!dockedAt || controlling) return caption("JumpNotDockedError", "Dock before jumping to a clone.");
    if (remaining > 0 && row.locationID !== dockedAt) return caption("JumpCooldownError", "The remote jump cooldown is active.");
    return "";
  }

  let review = $state<{ kind: "install"; place: number; price: number } | { kind: "rename" | "destroy"; clone: JumpClone } |
    { kind: "jump"; quote: CloneJumpQuote; warning?: string } | null>(null);
  let newName = $state("");
  let busy = $state(false);
  let error = $state("");
  let status = $state("");

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    status = "";
    try { await task(); }
    catch (cause) { status = ""; error = panelErrorWords(cause); }
    finally { busy = false; jumping = null; }
  }

  function quote(): void {
    const location = place;
    if (!location) return;
    void run(async () => {
      const price = await flow.quoteJumpCloneInstall(location);
      review = { kind: "install", place: location, price };
    });
  }

  function confirm(): void {
    const action = review;
    if (!action || busy) return;
    review = null;
    void run(async () => {
      if (action.kind === "install") {
        await flow.installJumpClone(action.place, action.price);
        status = "Jump clone installed.";
      } else if (action.kind === "rename") {
        await flow.renameJumpClone(action.clone, newName);
        status = "Jump clone renamed.";
      } else if (action.kind === "jump") {
        jumping = action.quote.clone.id;
        status = "Preparing clone jump…";
        const warning = await flow.jumpToClone(action.quote, action.warning !== undefined, (step, seconds) => {
          status = step === "leaving" ? "Leaving ship…" : step === "jumping" ? "Jumping to clone…"
            : `Waiting for the session change (${seconds}s)…`;
        });
        status = "";
        if (warning) {
          review = { kind: "jump", quote: warning.quote, warning: warning.message };
          return;
        }
        status = "Clone jump complete.";
      } else {
        await flow.destroyJumpClone(action.clone);
        status = "Jump clone destroyed.";
      }
      cloneState = null;
      await readRoster();
    });
  }

  const changed = $derived(flow.shipClones.personalChanged);
  let revision = $state(-1);
  async function readRoster() {
    revision = $changed;
    const idAtStart = store.station.get().online?.characterID;
    const roster = await flow.loadJumpClones();
    const homes = new Map<number, CloneLocation>();
    const ids = [...new Set(roster.clones.map(row => row.locationID))];
    const loadLocations = ids.map(async id => {
      if (jumpCloneLocationKind(id) === "station") {
        homes.set(id, "station");
      } else {
        // structureDirectory.IsStructure distinguishes structures from clone vat ships.
        // A failed lookup is not a negative answer from the directory.
        try { homes.set(id, await flow.structureInfo(id) ? "structure" : "ship"); }
        catch { homes.set(id, "unknown"); }
      }
    });
    const [market] = await Promise.all([
      roster.clones.some(row => row.implants.length) ? flow.cfgAveragePrices().catch(() => null) : null,
      Promise.all(loadLocations),
      !store.dogma.get().allInfo ? flow.loadDogma() : undefined,
    ]);
    if (idAtStart !== store.station.get().online?.characterID) return;
    flow.requestNames(ids.filter(id => homes.get(id) !== "station").map(id => ({ kind: "evelocation" as const, id })));
    locations = homes;
    prices = market;
    cloneState = roster;
  }
  const refresh = () => run(readRoster);
  $effect(() => {
    if (revision >= 0 && revision !== $changed && !busy && !review) untrack(() => void refresh());
  });
  onMount(() => { flow.requestWords([DEFAULT_CLONE_NAME, SET_NAME, TYPE_NEW_NAME, ...listWords.map(key => ROOT + key)]); void refresh(); });
</script>

<section class="jump-clones" data-window="jumpClones" aria-label="Jump Clones" aria-busy={busy}>
  <header>
    <h3>Jump Clones</h3>
    <button type="button" disabled={busy || !place || (capacity !== null && !!rows && rows.length >= capacity) || review !== null} onclick={quote}>Install Jump Clone</button>
    <button type="button" disabled={busy || review !== null} onclick={refresh}>Refresh</button>
  </header>
  {#if !place}<p>Dock at a station or structure with a Clone Bay to install a jump clone.</p>{/if}
  <div class="clone-summary">
    <div>
      {#if rows}
        <strong class:at-limit={capacity !== null && rows.length >= capacity}>
          {#if capacity === 0}Infomorph Psychology required
          {:else if capacity !== null}{rows.length} / {capacity} jump clones
          {:else}{rows.length} jump clones{/if}
        </strong>
        {#if dockedAt}<small>{installedHere} installed here</small>{/if}
      {/if}
    </div>
    <div class="time">
      {#if remaining > 0}
        <span>{caption("NextCloneJump", "Next remote jump")}</span>
        <strong role="timer">{jumpTimeLeft(remaining)}</strong>
      {:else if cloneState && (!cloneState.lastJumpMs || cooldownEnd !== null)}
        <strong>{caption("CloneJumpAvailable", "Clone jump available")}</strong>
      {/if}
    </div>
  </div>
  {#if rows?.length}
    <div class="roster-options">
      <label>{caption("FilterHeader", "Filter")}
        <select bind:value={preferences.filter} data-clones="filter">
          <option value="all">{caption("FilterByAll", "All locations")}</option>
          <option value="station">{caption("FilterByStation", "Stations")}</option>
          <option value="structure">{caption("FilterByStructure", "Structures")}</option>
          <option value="ship">{caption("FilterByShip", "Ships")}</option>
        </select>
      </label>
      <label>
        <select aria-label={caption("ArrangeByHeader", "Arrange by")} bind:value={preferences.arrange} data-clones="arrange">
          <option value="location">{caption("ArrangeByLocation", "Location")}</option>
          <option value="name">{caption("ArrangeByName", "Name")}</option>
          <option value="implants">{caption("ArrangeByImplantCount", "Implant count")}</option>
        </select>
      </label>
      <label>{caption("SortHeader", "Sort order")}
        <select bind:value={preferences.descending} data-clones="direction">
          <option value={false}>{caption("SortOrderAscending", "Ascending")}</option>
          <option value={true}>{caption("SortOrderDescending", "Descending")}</option>
        </select>
      </label>
    </div>
  {/if}
  {#if error || status}<p role="status">{status}{status && error ? " " : ""}{error}</p>{/if}
  {#if review}
    <div class="clone-review">
      {#if review.kind === "install"}
        <strong>Install a jump clone here for {isk(review.price)}?</strong>
      {:else if review.kind === "rename"}
        <strong>{word(SET_NAME, "Set Name")}</strong>
        <label>{word(TYPE_NEW_NAME, "Type in new name")} <input type="text" maxlength="100" bind:value={newName} /></label>
      {:else if review.kind === "jump"}
        <strong>Jump to {cloneName(review.quote.clone)} at {label(review.quote.clone)} for {isk(review.quote.price)}?</strong>
        {#if review.quote.leavesShip}<span>You will leave your current ship at this dock and jump from your capsule.</span>{/if}
        {#if review.warning}<span>{review.warning}</span>{/if}
      {:else}
        <strong>Destroy {cloneName(review.clone)} at {label(review.clone)}?</strong>
        {#if review.clone.implants.length}
          <span>Destroying this clone will also destroy its implants ({estimated(review.clone.implants)}).</span>
          <ul>{#each review.clone.implants as id, i (i)}<li>{implantName(id)}</li>{/each}</ul>
        {/if}
      {/if}
      <div>
        <button type="button" disabled={busy || (review.kind === "install" && place !== review.place) ||
          (review.kind === "rename" && !newName.trim()) || (review.kind === "jump" && dockedAt !== review.quote.origin)} onclick={confirm}>Confirm</button>
        <button type="button" onclick={() => (review = null)}>Cancel</button>
      </div>
    </div>
  {/if}
  {#if rows}
    {#each visible as entry (entry.clone.id)}
      {@const row = entry.clone}
      {@const expanded = preferences.expanded.includes(row.id)}
      {@const block = jumpBlock(row)}
      <article data-clone-id={row.id} class:here={row.locationID === dockedAt}>
        <div class="row-head">
          <div class="identity">
            <strong title={"Estimated implant value " + estimated(row.implants)}>{entry.name}</strong>
            <div>{entry.location}{row.locationID === dockedAt ? " · " + caption("InCurrentLocation", "Here") : ""}</div>
          </div>
          <div class="row-actions">
            <button type="button" disabled={busy || review !== null || !!block} title={block}
              onclick={() => run(async () => { review = { kind: "jump", quote: await flow.quoteCloneJump(row) }; })}>
              {jumping === row.id ? caption("Jumping", "Jumping…") : caption("Jump", "Jump")}
            </button>
            <button type="button" disabled={busy || review !== null}
              onclick={() => { newName = entry.name; review = { kind: "rename", clone: row }; }}>{caption("Rename", "Rename")}</button>
            <button type="button" disabled={busy || review !== null}
              onclick={() => (review = { kind: "destroy", clone: row })}>{caption("Destroy", "Destroy")}</button>
          </div>
        </div>
        {#if row.implants.length}
          <button class="implant-toggle" type="button" aria-expanded={expanded} onclick={() => toggleImplants(row.id)}>
            <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
            {#each row.implants as id, i (i)}
              <TypeIcon typeID={id} name={implantName(id)} size="sm" />
            {/each}
            <span>{row.implants.length === 1 ? implantName(row.implants[0]!) : row.implants.length + " implants"}</span>
            <small>{estimated(row.implants)}</small>
          </button>
          {#if expanded}
            <div class="implant-list">
              {#each row.implants as typeID, i (i)}
                {@const item = row.implantRows?.[i]}
                <button type="button" onclick={() => showInfo({ kind: "type", typeID, itemID: item?.itemID })}>
                  {#if item?.slot}<small>Slot {item.slot}</small>{/if}
                  <span>{implantName(typeID)}</span>
                  <small>{estimated([typeID])}</small>
                </button>
              {/each}
            </div>
          {/if}
        {:else}
          <small>{caption("NoImplantsInstalled", "No implants installed")}</small>
        {/if}
      </article>
    {:else}
      <p>{rows.length ? caption("NoJumpClonesMatchFilter", "No clones match the filter.") : caption("NoJumpClonesFound", "No jump clones installed.")}</p>
    {/each}
  {/if}
</section>

<style>
  .jump-clones { display: grid; gap: 6px; }
  header { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  h3 { margin: 0 auto 0 0; }
  p { margin: 0; }
  article, .clone-review { padding: 8px; background: rgb(255 255 255 / .06); }
  .clone-summary, .row-head, .roster-options, .row-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .row-head, .clone-summary { justify-content: space-between; }
  .clone-summary { background: rgb(70 139 162 / .12); padding: 8px 10px; }
  .clone-summary small { margin-left: 8px; }
  .at-limit { color: #f6be73; }
  .time { font-variant-numeric: tabular-nums; }
  .time span { margin-right: 5px; }
  .time strong { color: #acdeec; }
  .roster-options { gap: 8px 14px; padding: 4px 0; }
  .roster-options label { display: flex; align-items: center; gap: 5px; }
  .roster-options select { max-width: 14rem; background: #151e26; color: inherit; border: 1px solid #485861; padding: 3px; font: inherit; }
  article { display: grid; gap: 6px; border-left: 2px solid transparent; }
  article.here { border-left-color: #80cbe0; background: rgb(81 184 220 / .11); }
  .identity { overflow-wrap: anywhere; }
  .identity strong { font-size: 1.1em; }
  small { color: #b4c0c6; font-variant-numeric: tabular-nums; }
  .implant-toggle, .implant-list button { display: flex; align-items: center; gap: 6px; text-align: left; flex-wrap: wrap; }
  .implant-toggle small, .implant-list button small:last-child { margin-left: auto; }
  .implant-list { display: grid; margin-left: 12px; }
  .implant-list button { padding: 6px 10px; }
  .clone-review { display: grid; gap: 6px; }
</style>
