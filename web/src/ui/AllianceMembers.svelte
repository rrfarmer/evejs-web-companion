<script lang="ts">
  // Alliances/all_ui_members.py FormAlliancesMembers (Alliances > General > Members): a director's Declare Support
  // button group at the top (else DirectorDeclareWarHint), then the scroll with the headers Logo, Name, Chosen
  // Executor, Joined: each corporation (listentry.Corporation: its logo 24, the label '<t>name<t>chosen executor (Secret
  // where None)<t>FmtDate(startDate)'); NoMembersFound where none. A row's menu: the corporation's own (Show Info), Quit
  // Alliance (its own) or Kick Member (another's) - AllComfirmKickSelf / AllComfirmKickMember -, and Declare Support
  // (DeclareExecutorSupport(corpID)). DeclareSupportForm (DeclarationExecutorSupport, 500 wide): PledgeSupportTo, each
  // member corporation as a choice of one group (the own corporation's chosen executor checked); OK declares for it.
  import { onDestroy, onMount } from "svelte";
  import type { ClientStore } from "../store/clientStore.ts";
  import type { AppFlow, AllianceMember } from "../app/flow.ts";
  import { DATE_LABELS, formatTemplate, plainText } from "../bridge/clientWords.ts";
  import type { ContactScope, NamedAddressBook } from "../bridge/contacts.ts";
  import { isNpcOwner } from "../bridge/mail.ts";
  import { ContextMenu, type ContextEntry } from "../play/contextMenu.ts";
  import { resolvedName } from "../store/names.ts";
  import { clientTexture } from "./skillGroupIcons.ts";
  import { showInfo } from "./showInfo.ts";
  import ContactActionDialog from "./ContactActionDialog.svelte";
  import CorporationDeclareWar from "./CorporationDeclareWar.svelte";
  import type { ContactAction } from "./contactAction.ts";
  import CorpLogo from "./CorpLogo.svelte";
  import OwnerPicture from "./OwnerPicture.svelte";
  let { store, flow }: { store: ClientStore; flow: AppFlow } = $props();
  // svelte-ignore state_referenced_locally
  const words = store.words;
  // svelte-ignore state_referenced_locally
  const names = store.names;
  // svelte-ignore state_referenced_locally
  const station = store.station;
  // svelte-ignore state_referenced_locally
  const corpLogos = flow.corpLogos;
  // svelte-ignore state_referenced_locally
  const corpLogoLibrary = flow.corpLogoLibrary;
  // svelte-ignore state_referenced_locally
  const ownerLogos = flow.ownerLogos;
  const M = "UI/Corporations/CorporationWindow/Alliances/Members/";
  const OWNER_LABELS = {
    money: "UI/Commands/GiveMoney",
    block: "UI/PeopleAndPlaces/BlockContact",
    unblock: "UI/PeopleAndPlaces/UnblockContact",
    war: "UI/Corporations/CorporationWindow/Alliances/Rankings/DeclareWar",
  } as const;
  const CONTACT_LABELS = {
    contact: ["AddContact", "EditContact", "RemoveContact"],
    corpcontact: ["AddCorpContact", "EditCorpContact", "RemoveCorpContact"],
    alliancecontact: ["AddAllianceContact", "EditAllianceContact", "RemoveAllianceContact"],
  } as const satisfies Record<ContactScope, readonly [string, string, string]>;
  const CONTACT_PREFIX = "UI/PeopleAndPlaces/";
  const LABELS = ["Logo", "ChosenExecutor", "DeclareSupport", "DirectorDeclareWarHint", "NoMembersFound", "QuitAlliance", "KickMember", "PledgeSupportTo",
    "DeclarationExecutorSupport"].map((k) => M + k)
    .concat(["UI/Common/Name", "UI/Corporations/CorporationWindow/Members/Tracking/JoinedColumnHeader", "UI/Common/Secret", "UI/Commands/ShowInfo",
      "UI/Common/Buttons/OK", "UI/Common/Buttons/Cancel", DATE_LABELS.ll!, ...Object.values(OWNER_LABELS),
      ...Object.values(CONTACT_LABELS).flat().map(key => CONTACT_PREFIX + key)]);
  const fill = (label: string, values: Record<string, unknown> = {}) =>
    plainText(formatTemplate($words.templates[label] ?? "", values as never, { nameOf: (kind, id) => resolvedName($names.resolved, kind, id, "") }));
  const nameOf = (id: number) => resolvedName($names.resolved, "owner", id, "") || resolvedName($names.resolved, "corporation", id, String(id));
  let members = $state<readonly AllianceMember[] | null>(null), error = $state("");
  let contact = $state.raw<{ action: ContactAction; scope: ContactScope; current: () => void } | null>(null);
  let warTarget = $state<{ id: number; name: string } | null>(null);
  const menu = new ContextMenu();
  let pledging = $state(false), pledgeTo = $state<number | null>(null), busy = $state(false);
  const myCorp = $derived($station.online?.corporationID ?? 0);
  const director = $derived((BigInt($station.online?.corpRole ?? "0") & 1n) === 1n);
  const allianceID = $derived($station.online?.allianceID ?? null);
  let memberRead = 0;
  function load(): void {
    const request = ++memberRead;
    const alliance = station.get().online?.allianceID;
    if (!alliance) return;
    const current = () => request === memberRead && station.get().online?.allianceID === alliance;
    void flow.allianceMembers().then(m => {
      if (!current()) return;
      members = m;
      flow.requestCorpLogos(m.map(member => member.corporationID));
    }, cause => {
      if (!current()) return;
      ownerActionError(cause);
      members = [];
    });
  }
  $effect(() => { void allianceID; members = null; load(); });
  onMount(() => {
    flow.requestWords(LABELS);
    flow.loadOwnerLogos();
    const latest = (notifications: ReturnType<typeof store.live.get>["notifications"]) => notifications.findLast(notice =>
      notice.method === "OnAllianceMemberChanged" && Number(notice.args[0]) === station.get().online?.allianceID);
    let observed = latest(store.live.get().notifications);
    return store.live.subscribe(({ notifications }) => {
      const notice = latest(notifications);
      if (notice && notice !== observed) load();
      observed = notice;
    });
  });
  onDestroy(() => { memberRead++; menu.close(); });
  async function declare(corporationID: number): Promise<void> {
    if (busy) return;
    busy = true;
    try { await flow.declareExecutorSupport(corporationID); } catch (e) { error = e instanceof Error ? e.message : String(e); } finally { busy = false; load(); }
  }
  async function remove(corporationID: number): Promise<void> {
    if (busy) return;
    busy = true;
    try { await flow.deleteAllianceMember(corporationID); } catch (e) { error = e instanceof Error ? e.message : String(e); } finally { busy = false; load(); }
  }
  function showMemberInfo(corporationID: number): void {
    showInfo({ kind: "corporation", corporationID });
  }
  function ownerActionError(cause: unknown): void {
    if ((cause as { code?: string } | null)?.code !== "SESSION_REQUEST_RETIRED") {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }
  function contactEntries(corporationID: number, scope: ContactScope, book: NamedAddressBook | null, current: () => void): ContextEntry[] {
    if (!book) return [];
    const listed = book.contacts.some(row => row.contactID === corporationID);
    const [addLabel, editLabel, removeLabel] = CONTACT_LABELS[scope];
    const open = (kind: ContactAction["kind"]) => {
      try {
        current();
        contact = { action: { kind, ownerID: corporationID, name: nameOf(corporationID), book }, scope, current };
      } catch (cause) { ownerActionError(cause); }
    };
    return [
      { label: fill(CONTACT_PREFIX + (listed ? editLabel : addLabel)), run: () => open("manage") },
      ...(listed ? [{ label: fill(CONTACT_PREFIX + removeLabel), run: () => open("remove") }] : []),
    ];
  }
  function memberMenu(event: MouseEvent, corporationID: number): void {
    event.preventDefault();
    const pilot = station.get().online;
    if (!pilot) return;
    const current = () => {
      const online = station.get().online;
      if (online?.characterID !== pilot.characterID || online.corporationID !== pilot.corporationID ||
          online.allianceID !== pilot.allianceID || online.corpRole !== pilot.corpRole) {
        throw new Error("Alliance member contact access changed.");
      }
    };
    const diplomat = (BigInt(pilot.corpRole ?? "0") & (1n | 17179869184n)) !== 0n;
    const departure = fill(M + (corporationID === myCorp ? "QuitAlliance" : "KickMember"));
    const support = fill(M + "DeclareSupport");
    const playerCorporation = !isNpcOwner(corporationID);
    const ownerActions: ContextEntry[] = [
      { label: fill("UI/Commands/ShowInfo"), info: true, run: () => showMemberInfo(corporationID) },
    ];
    if (playerCorporation) ownerActions.push({
      label: fill(OWNER_LABELS.money),
      run: () => void flow.openCorporationWalletTransfer(corporationID, null, undefined, true).catch(ownerActionError),
    });
    const allianceActions: ContextEntry[] = [
      { label: departure, sub: [{ label: departure, run: () => void remove(corporationID) }] },
      { label: support, sub: [{ label: support, run: () => void declare(corporationID) }] },
    ];
    const update = menu.open(event.clientX, event.clientY, [...ownerActions, ...allianceActions]);
    void Promise.all([
      flow.addressBook(),
      diplomat ? flow.addressBook("corpcontact").catch(() => null) : null,
      diplomat && pilot.allianceID ? flow.saveForAllianceOffered().then(offered => {
        current();
        return offered ? flow.addressBook("alliancecontact") : null;
      }).catch(() => null) : null,
      flow.allianceMemberWarDeclarationOffered(corporationID).catch(() => false),
    ]).then(([book, corporationBook, allianceBook, warOffered]) => {
      current();
      const blocked = book.blocked.some(row => row.ownerID === corporationID);
      const contacts = contactEntries(corporationID, "contact", book, current);
      if (playerCorporation) {
        const blockAction = {
          label: fill(blocked ? OWNER_LABELS.unblock : OWNER_LABELS.block),
          run: () => void (blocked ? flow.unblockOwners([corporationID]) : flow.blockOwners([corporationID])).catch(ownerActionError),
        };
        if (blocked) contacts.unshift(blockAction);
        else contacts.push(blockAction);
      }
      update([...ownerActions, ...contacts,
        ...contactEntries(corporationID, "corpcontact", corporationBook, current),
        ...contactEntries(corporationID, "alliancecontact", allianceBook, current),
        ...(warOffered ? [{ label: fill(OWNER_LABELS.war), run: () => {
          try { current(); warTarget = { id: corporationID, name: nameOf(corporationID) }; }
          catch (cause) { ownerActionError(cause); }
        } }] : []), ...allianceActions]);
    }).catch(ownerActionError);
  }
  const joined = (t: bigint) => fill(DATE_LABELS.ll!, { datetime: { type: "long", value: t.toString() } });
  function logoOf(id: number) {
    const l = $corpLogos[String(id)] ?? null;
    if (l && l.shapes.some((s) => s !== null)) return { kind: "corp" as const, l };
    const t = $ownerLogos?.corporations[String(id)];
    return { kind: "img" as const, url: t ? clientTexture(t) : null };
  }
</script>

{#if contact}<ContactActionDialog {store} {flow} action={contact.action} contactType={contact.scope} current={contact.current}
  done={() => { contact = null; }} />{/if}
{#if warTarget}<CorporationDeclareWar {store} {flow} opponent={warTarget} onClose={() => { warTarget = null; }} />{/if}
{#if pledging && members}
  <div class="am-back">
    <div class="am-pledge" role="dialog" aria-modal="true" aria-label={fill(M + "DeclarationExecutorSupport")}>
      <header>{fill(M + "DeclarationExecutorSupport")}<button type="button" class="am-x" aria-label="Close" onclick={() => (pledging = false)}>×</button></header>
      <div class="am-pledge-head">{fill(M + "PledgeSupportTo")}</div>
      {#each members as m (m.corporationID)}<label class="am-choice"><input type="radio" name="am-pledge" value={m.corporationID} bind:group={pledgeTo} />{nameOf(m.corporationID)}</label>{/each}
      <div class="am-buttons">
        <button type="button" disabled={busy || pledgeTo === null} onclick={() => { const to = pledgeTo; pledging = false; if (to !== null) void declare(to); }}>{fill("UI/Common/Buttons/OK")}</button>
        <button type="button" onclick={() => (pledging = false)}>{fill("UI/Common/Buttons/Cancel")}</button>
      </div>
    </div>
  </div>
{/if}
<div class="am">
  {#if director}
    <div class="am-buttons"><button type="button" disabled={!members} onclick={() => { pledgeTo = members?.find((m) => m.corporationID === myCorp)?.chosenExecutorID ?? null; pledging = true; }}>{fill(M + "DeclareSupport")}</button></div>
  {:else}
    <p class="am-hint">{fill(M + "DirectorDeclareWarHint")}</p>
  {/if}
  {#if error}<p class="error">{error}</p>{/if}
  <div class="am-scroll">
    <div class="am-row am-head"><span>{fill(M + "Logo")}</span><span>{fill("UI/Common/Name")}</span><span>{fill(M + "ChosenExecutor")}</span><span>{fill("UI/Corporations/CorporationWindow/Members/Tracking/JoinedColumnHeader")}</span></div>
    {#if members}
      {#each members as m (m.corporationID)}
        {@const l = logoOf(m.corporationID)}
        <div class="am-row" role="row" tabindex="-1" oncontextmenu={(event) => memberMenu(event, m.corporationID)}
          ondblclick={() => showMemberInfo(m.corporationID)}>
          <span class="am-logo">{#if l.kind === "corp" && $corpLogoLibrary}<CorpLogo library={$corpLogoLibrary} logo={l.l} name={nameOf(m.corporationID)} />{:else if l.kind === "img"}<OwnerPicture name={nameOf(m.corporationID)} urls={l.url ? [l.url] : []} size={24} />{/if}</span>
          <span>{nameOf(m.corporationID)}</span>
          <span>{m.chosenExecutorID === null ? fill("UI/Common/Secret") : nameOf(m.chosenExecutorID)}</span>
          <span>{joined(m.startDate)}</span>
        </div>
      {:else}
        <p class="am-hint">{fill(M + "NoMembersFound")}</p>
      {/each}
    {/if}
  </div>
</div>

<style>
  .am { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .am-buttons { display: flex; justify-content: center; gap: 4px; padding: 4px; }
  .am-hint { opacity: 0.8; padding: 4px; }
  .am-scroll { flex: 1; overflow-y: auto; }
  .am-row { position: relative; display: grid; grid-template-columns: 34px 1.4fr 1.2fr 1fr; align-items: center; min-height: 26px; padding: 0 4px; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
  .am-head { min-height: 20px; font-size: 11px; opacity: 0.7; }
  .am-logo { width: 24px; height: 24px; display: grid; }
  .am-logo :global(.corp-logo) { width: 24px; height: 24px; }
  .am-back { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; background: rgba(0, 0, 0, 0.35); }
  .am-pledge { width: 500px; display: flex; flex-direction: column; padding: 0 8px 8px; background: #15181b; border: 1px solid rgba(255, 255, 255, 0.15); }
  .am-pledge header { display: flex; justify-content: space-between; padding: 6px 0; font-weight: bold; }
  .am-x { background: none; border: 0; color: inherit; font-size: 16px; cursor: pointer; }
  .am-pledge-head { font-weight: bold; padding: 4px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .am-choice { display: flex; align-items: center; gap: 4px; height: 20px; }
</style>
