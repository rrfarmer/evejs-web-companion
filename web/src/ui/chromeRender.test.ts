// The always-on chrome as it actually RENDERS (SSR).
//
// ⚠ THIS FILE WAS `shellRender.test.ts`, AND IT WAS TESTING DEAD CODE. It
// rendered `StationShell` and `SpaceShell`, two top-level layouts that the
// windowing workspace superseded and that nothing in the app imported — so a
// green run here proved something about components no player could reach, while
// the live chrome that replaced them (the HUD bar, the workspace header) had no
// render coverage at all.
//
// The shells are gone. The claims that still MATTER were re-pointed at the
// components that actually render them:
//
//   • "in space you can read your ship's condition, reach your modules, and get
//     to the flight panels"     → `HudBar`
//   • "the UI says where you are, in either state"  → `WorkspaceHeader`
//   • the Neocom, PanelHost and target-bracket tests were already about live
//     components and are unchanged.
//
// The one claim deliberately NOT replaced is the docked "station interior":
// there is no such surface any more. Docked, the dock panel and the Neocom are
// the station, and both are covered by `neocomRail.test.ts` and
// `panelFirstMount.test.ts`.

import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

register("./svelteSsrHook.ts", import.meta.url);

const { render } = await import("svelte/server");
const { createClientStore } = await import("../store/clientStore.ts");
const HudBar = (await import("./HudBar.svelte")).default;
const WorkspaceHeader = (await import("./WorkspaceHeader.svelte")).default;
const SafetyMenu = (await import("./SafetyMenu.svelte")).default;
const Neocom = (await import("./Neocom.svelte")).default;
const PanelHost = (await import("./PanelHost.svelte")).default;
const TargetBracket = (await import("./TargetBracket.svelte")).default;
const { setHudSetting } = await import("../store/hudSettings.ts");

const UI_DIR = path.dirname(fileURLToPath(import.meta.url));
const HUD_SOURCE = readFileSync(path.join(UI_DIR, "HudBar.svelte"), "utf8");
/** The stylesheet, line endings normalised — the working copy is CRLF. */
const CSS = readFileSync(path.join(UI_DIR, "..", "styles.css"), "utf8").replace(/\r\n/g, "\n");
/**
 * The same stylesheet with its comments stripped.
 *
 * ⚠ FOR ASSERTIONS THAT PROVE A RULE IS ABSENT. The notes in this file quote
 * the rules they describe — the one left where the old `@media` override was
 * spells out `.hud-body { grid-template-columns: 1fr }` word for word — so a
 * guard run against the raw text finds the prose and reports the rule it was
 * written to catch. `squareCorners.test.ts` does the same, for the same
 * reason.
 */
const CSS_NO_COMMENTS = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

const { renderFlow } = await import("./renderFlow.fixture.ts");

const SHIP_ID = 9001;
const SHIP_TYPE_ID = 622;
const STATION_ID = 60000358;
const SYSTEM_ID = 30000142;

/** Everything visible to a player, markup + images stripped. */
function visibleText(body: string): string {
  return body
    .replace(/<img[^>]*>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dockedStore(): unknown {
  const store = createClientStore();
  store.apply({
    type: "flight/status",
    status: {
      inSpace: false,
      docked: true,
      solarSystemID: SYSTEM_ID,
      stationID: STATION_ID,
      structureID: null,
      shipID: SHIP_ID,
      shipTypeID: null,
      shipIsCapsule: null,
      shipMode: null,
      shipSpeedFraction: null,
    },
  });
  store.apply({
    type: "flight/location",
    forSolarSystemID: SYSTEM_ID,
    forStationID: STATION_ID,
    forStructureID: null,
    solarSystemName: "Jita",
    stationName: "Jita IV - Moon 4 - Caldari Navy Assembly Plant",
    structureName: null,
  });
  return store;
}

/** The in-space snapshot, hoisted so a test can clone and vary one field. */
const SHIP_SNAPSHOT = {
  inSpace: true,
  solarSystemID: SYSTEM_ID,
  shipID: SHIP_ID,
  sampledAtMs: 1_700_000_000_000,
  entities: [],
  ship: {
    itemID: SHIP_ID,
    typeID: SHIP_TYPE_ID,
    name: null as string | null,
    mode: "STOP",
    shieldRatio: 1,
    armorRatio: 0.5,
    hullRatio: 1,
    capacitorRatio: 0.75,
    shieldCapacity: 400,
    armorCapacity: 300,
    hullCapacity: 600,
    radius: 100,
    maxVelocity: 300,
    activeModuleIDs: [] as number[],
    overloadedModuleIDs: [] as number[],
    moduleDamage: {},
    weaponBanks: {},
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
  },
};

function inSpaceStore(): unknown {
  const store = createClientStore();
  store.apply({
    type: "flight/status",
    status: {
      inSpace: true,
      docked: false,
      solarSystemID: SYSTEM_ID,
      stationID: null,
      structureID: null,
      shipID: SHIP_ID,
      shipTypeID: null,
      shipIsCapsule: null,
      shipMode: "STOP",
      shipSpeedFraction: 0,
    },
  });
  store.apply({
    type: "flight/location",
    forSolarSystemID: SYSTEM_ID,
    forStationID: null,
    forStructureID: null,
    solarSystemName: "Jita",
    stationName: null,
    structureName: null,
  });
  store.apply({ type: "space/snapshot", snapshot: SHIP_SNAPSHOT });
  return store;
}

function renderHud(store: unknown): string {
  return render(HudBar as never, {
    props: { store, flow: renderFlow(store as ReturnType<typeof createClientStore>) },
  } as never).body;
}

function renderHeader(store: unknown, isDocked: boolean): string {
  return render(WorkspaceHeader as never, {
    props: { store, flow: renderFlow(store as ReturnType<typeof createClientStore>), isDocked },
  } as never).body;
}

// --- where you are -----------------------------------------------------------

test("the header says where you are while docked", () => {
  const text = visibleText(renderHeader(dockedStore(), true));
  assert.match(text, /Jita/, "the system is not named");
  assert.match(text, /Undock/, "no undock control");
});

test("the header says where you are while in space", () => {
  const text = visibleText(renderHeader(inSpaceStore(), false));
  assert.match(text, /Jita/, "the system is not named");
});

// --- the in-space HUD --------------------------------------------------------

test("in space the HUD reads the ship's condition off the live snapshot", () => {
  // The numbers as text are the client's readout, shown only where the HUD options' Display Readout is on
  // (settings.user.ui showReadout, off at first: shipUI.CheckShowReadoutCont); the wheel's label says them whether or not.
  const hidden = renderHud(inSpaceStore());
  assert.equal(/class="hud-readout"/.test(hidden), false, "the readout is shown with Display Readout off");
  assert.match(hidden, /aria-label="[^"]*Armor 50%/, "the wheel does not say the armor reading");
  setHudSetting("showReadout", true);
  let body: string;
  try {
    body = renderHud(inSpaceStore());
  } finally {
    setHudSetting("showReadout", false);
  }
  const text = visibleText(body);
  // ⚠ ANCHORED TO THE READOUT ELEMENT, not just to the words. "Armor" and
  // "Shield" appear in more than one place in this markup, so a bare text match
  // passes even when the readout itself is gone — which is exactly what a
  // mutation run showed.
  assert.match(body, /class="hud-readout"/, "the numeric readout is missing entirely");
  assert.match(text, /Shield/, "no shield reading");
  assert.match(text, /Armor/, "no armor reading");
  assert.match(text, /Cap/, "no capacitor reading");
  // The armor ratio was 0.5 — shown as a percentage, never a raw ratio or id.
  assert.match(text, /50%/, "the armor reading does not report its ratio");
});

test("the HUD offers the module rack", () => {
  const body = renderHud(inSpaceStore());
  // ⚠ THE HEADING, not the word. `/Modules/` against the visible text also
  // matches the rack's own empty hint ("Modules appear once your ship's fitting
  // has loaded"), so it went on passing with the heading renamed to nonsense.
  assert.match(body, /id="hud-modules-h"[^>]*>Modules</, "no module rack heading");
});

test("the HUD no longer duplicates the rail's own launchers", () => {
  // ⚠ THIS ANCHOR MOVED DELIBERATELY. It used to assert /Mining/ — a nav button
  // for the Mining window. Every one of those buttons was also a Neocom rail
  // entry, on screen at the same time; two ways to open one window, one of them
  // costing a row of a fixed-height HUD, is not a feature. `neocomRail.test.ts`
  // and the neocom test below are what now hold the promise that the panels are
  // reachable, so nothing here is unprotected.
  const text = visibleText(renderHud(inSpaceStore()));
  for (const gone of ["Mining", "Flight"]) {
    assert.equal(new RegExp(gone).test(text), false, `${gone} is a rail entry, not a HUD button`);
  }
});

test("the HUD header names the ship once, not the same word twice", () => {
  // ⚠ FOUND LIVE. A ship nobody renamed carries its hull's own name, so a header
  // that prints name AND hull unconditionally says "Sunchaser Sunchaser" — one fact
  // rendered as two, which reads as a bug rather than as detail.
  const store = inSpaceStore() as { apply: (event: unknown) => void; space: { get: () => never } };
  store.apply({
    type: "names/resolved",
    entries: { [`type:${SHIP_TYPE_ID}`]: "Sunchaser" },
  });
  // The ship carries the hull's own name — the live case this was found in.
  const snapshot = JSON.parse(JSON.stringify(SHIP_SNAPSHOT));
  snapshot.ship.name = "Sunchaser";
  store.apply({ type: "space/snapshot", snapshot });
  const head = renderHud(store);
  const from = head.indexOf("hud-head");
  const header = visibleText(head.slice(from, head.indexOf("</header>", from)));
  assert.match(header, /Sunchaser/, "the hull is not named at all");
  assert.equal(
    (header.match(/Sunchaser/g) ?? []).length,
    1,
    "the hull was printed twice — the ship carries its hull's name",
  );
});

test("⚠ THE HEADER CARRIES THE SENTENCE, NOT THE ONE-WORD MODE", () => {
  // REVERSED, BY THE OPERATOR. The header used to say "ORBIT" and a footer
  // underneath said "Orbiting Foo at 2.1 AU". Both described the same thing and
  // the short one described it worse — it is the sentence with the useful half
  // removed. The sentence took the header slot and the footer went with the
  // duplication.
  //
  // The fixture ship is stopped, so the line goes quiet rather than blue.
  const body = renderHud(inSpaceStore());
  assert.match(body, /class="hud-head-state[^"]*"[^>]*>Engines stopped\./);
  assert.match(body, /class="hud-head-state stopped"/, "a stopped ship must not read as an event");
  assert.equal(/hud-head-mode/.test(body), false, "the one-word mode came back");
});

test("⚠ THE CELL IS TWO ROWS — THE FOOTER IS GONE, AND SO IS THE GESTURE LEGEND", () => {
  // The legend read "click = on/off · hold ≈ 0.6 s = overload". It was kept once
  // as the one hint in the app that explains a CONTROL rather than a rule of
  // EVE — press-and-hold genuinely has no affordance. The operator cut it
  // anyway, along with the row it sat in: a legend that is on screen for every
  // second of every session is paying for the thousandth press to help with the
  // first.
  const body = renderHud(inSpaceStore());
  const text = visibleText(body);
  assert.equal(/click = on\/off/.test(text), false, "the gesture legend came back");
  assert.equal(/overload/.test(text), false, "the legend came back in other words");
  assert.equal(/hud-foot/.test(body), false, "the footer row came back");
});

// --- Stop, and the rule that travels with it ---------------------------------
//
// These three moved here from `flightStrip.test.ts` when Stop moved from the
// overview window's flight strip to the HUD footer. The rule did not soften in
// the move: it is the control a pilot reaches for when things are going wrong,
// which is exactly the moment other requests are in flight.

test("in space, the HUD carries Stop", () => {
  // ⚠ THE LABEL IS "Stop", NOT "Stop the ship". It sits in a row that already
  // carries a sentence about the ship, so the longer label was saying "ship"
  // twice in one row; the reference's is the short one.
  assert.ok(visibleText(renderHud(inSpaceStore())).includes("Stop"));
  assert.match(renderHud(inSpaceStore()), /class="hud-stop"/);
});

test("⚠ STOP IS IN THE HEADER, CENTRED BY THE GRID AND NOT BY WHAT IS BESIDE IT", () => {
  // It moved out of the footer when the footer went. Centring it with the grid
  // rather than with auto margins is the point: `1fr auto 1fr` puts it at the
  // middle of the CELL, so it does not drift as the ship's name and the state
  // sentence change length. It is the control a pilot presses without looking.
  const body = renderHud(inSpaceStore());
  const head = body.slice(body.indexOf('class="hud-head"'), body.indexOf("</header>"));
  assert.ok(head.length > 0, "the header is not where this test looks");
  assert.match(head, /class="hud-stop"/, "Stop is not in the header");
  const css = CSS;
  assert.match(css, /\.hud-head \{[\s\S]{0,300}grid-template-columns: 1fr auto 1fr;/);
  assert.match(css, /\.hud-stop \{[\s\S]{0,200}justify-self: center;/);
});

test("⚠ THE CARGO READOUT IS IN THE CELL, AND NOT ON THE PHONE", () => {
  // The cell answers what shape the ship is in and what its modules are doing;
  // for a miner or a hauler, how full the holds are is the third question asked
  // on the same two-second cycle, and it lived only behind a window you had to
  // open. It is FIRST in the body, in the space the centred pair already left.
  //
  // ⚠ The card hides it. That card is already a scroll, and a third block above
  // the gauge would push the module rack below the fold on the tier where the
  // fold is tightest — and Mining and Inventory & Ship are both one tap away in
  // the tab strip there.
  assert.match(HUD_SOURCE, /import CargoBays from "\.\/CargoBays\.svelte";/);
  assert.match(HUD_SOURCE, /<CargoBays \{store\} \{flow\} \/>/);
  assert.match(CSS, /\.mob-card-body \.cargo-cluster \{ display: none; \}/);
});

test("⚠ THE SPEED AND THE NUMBERS SIT AGAINST THE WHEEL, not at the floor of its box", () => {
  // The wheel's box is SQUARE but its ink is not: a 240 degree sweep with a 120
  // degree notch on the bottom puts the lowest stroke at 72% of the height, so
  // the bottom 28% of the box is empty. The speed was parked at `bottom: 0` —
  // the floor of that empty band, a finger's width below the instrument it
  // belongs to — and the readout was laid out below the BOX rather than below
  // the ink.
  //
  // Measured live after the change: 5px from the CAP reading to the speed, 17px
  // from the speed to the numbers.
  assert.match(CSS, /\.wheel-speed \{[\s\S]{0,900}bottom: 26%;/);
  assert.match(CSS, /\.hud-bar \.hud-wheel \{[\s\S]{0,900}margin-bottom: -1\.8rem;/);
});

test("⚠ THE CLUSTERS WRAP RATHER THAN SQUEEZE, and there is no breakpoint left", () => {
  // FOUND BY THE OPERATOR, at a window a hair above the mobile breakpoint. The
  // body was a three-column grid with a `@media (max-width: 820px)` override
  // that collapsed it to `1fr` — a rule written when there were TWO clusters
  // and stacking was the whole answer. With three it forced all of them into
  // one 323px column, the rack overflowed it by 33px, and `overflow: auto`
  // turned that into a horizontal scrollbar with the slots strung down the
  // right-hand edge.
  //
  // A wrapping row cannot do that: flex moves an item to the next LINE before
  // it shrinks one, and the rack has a hard minimum (26px gutter + 132px header
  // + 182px of slots + gaps = 356px) below which it stops being readable.
  // Verified live at 1600, 1280, 900, 760 and 375: no sideways scroll at any of
  // them.
  assert.match(CSS, /\.hud-body \{[\s\S]{0,2600}display: flex;/);
  assert.match(CSS, /\.hud-body \{[\s\S]{0,2600}flex-wrap: wrap;/);
  // ⚠ AND THE BREAKPOINT IS GONE, not adjusted. Wrapping is width-driven by
  // definition, so there is no number left to keep in step with the number of
  // clusters — which is exactly how the last one went stale.
  assert.equal(
    /@media \(max-width: 820px\)[\s\S]{0,600}\.hud-body/.test(CSS_NO_COMMENTS),
    false,
    "a breakpoint is overriding the cell's layout again",
  );
});

test("⚠ CENTRED, AND EACH CLUSTER KEEPS ITS OWN WIDTH", () => {
  // The rack column used to be `minmax(0, 1fr)`. A rack is at most four slots
  // wide, so on a wide cell the slots sat at the left edge of a 660px box and
  // the right half of the instrument panel was empty. Measured at 1600px after
  // the change: 160px of margin on the left, 161 on the right, one line.
  assert.match(CSS, /justify-content: safe center;/);
  assert.match(CSS, /\.hud-body > \.hud-cluster \{ flex: 0 1 auto; min-width: 0; \}/);
  // ⚠ `safe center`, NOT PLAIN `center`. Centred content that outgrows its box
  // overflows on BOTH sides and the left overflow cannot be scrolled to, so a
  // cluster too wide for the cell would lose its left edge with no way to reach
  // it. `safe` falls back to start-alignment at exactly that point.
  //
  // The gauge is 150px — the wheel's own cap. It was 170, left over from the
  // handoff's two-column grid, and the extra 20 was blank either side.
  assert.match(CSS, /\.hud-body > \.ship-gauges \{ flex: 0 0 150px; \}/);
});

test("⚠ WHEN THEY STACK, CARGO GOES LAST", () => {
  // Stacked, the cell is at its ceiling and scrolls, so the order stops being
  // cosmetic and becomes which instrument you can see without scrolling for it.
  // The gauge and the rack are what a pilot flies by. In the DOM cargo is
  // first, because on a wide cell it belongs in the space on the left, so this
  // moves it with `order` rather than with the markup.
  assert.match(CSS, /@container hud \(max-width: 420px\) \{[\s\S]{0,80}\.hud-body > \.cargo-cluster \{ order: 1; \}/);
});

test("⚠ THE HUD CELL SIZES TO ITS CONTENT — 24rem IS A CEILING, NOT A HEIGHT", () => {
  // It was a fixed 21rem, measured against content that has since changed: the
  // footer came off the cell and the number stayed, leaving a band of empty
  // panel under the racks. A measured height is only ever right for what it was
  // measured against, and this one had already been 17rem and 19rem before.
  //
  // `auto` cannot be wrong in either direction — it cannot cut the rack short
  // and it cannot leave a gap. What the old number was actually protecting is a
  // ceiling: a hull with a great many slots must not squeeze the radar to
  // nothing, and `.hud-body` scrolls when it hits it.
  assert.match(CSS, /\.workspace\.in-space \.work-main \{[\s\S]{0,1400}grid-template-rows: minmax\(0, 1fr\) auto;/);
  // ⚠ RAISED FROM 21rem. That was measured when the cell held ONE line of
  // clusters; three of them wrap to two lines on a 1280px window with the dock
  // panel open, which is 340px of content against a 336px ceiling — the cell
  // scrolled to hide four pixels. The radar still keeps the clear majority of
  // the surface (435px against the cell's 378 at that width).
  assert.match(CSS, /\.workspace\.in-space \.work-main > \.hud-bar \{ max-height: 24rem; \}/);
  assert.match(CSS, /\.hud-body \{[\s\S]{0,2000}overflow: auto;/, "the ceiling has nothing to scroll");
});

test("⚠ STOP IS SHORTER THAN R8's 40px, AND ONLY WHERE A MOUSE IS DOING THE PRESSING", () => {
  // The operator asked for the row to be shorter, and the row is exactly as
  // tall as Stop. R8's 40px is a TOUCH minimum, and this row sits at the top of
  // a fixed-height cell where every pixel it takes comes off the instruments
  // underneath. 30px is a comfortable mouse target and is not a finger target,
  // so the exception is scoped to the pointer that makes it safe.
  //
  // ⚠ ON `pointer: coarse`, NOT ON A WIDTH. A desktop-width tablet lands on
  // this same cell, and a breakpoint would hand it the 30px button. The query
  // asks the question that actually matters.
  assert.match(CSS, /\.hud-stop \{[\s\S]{0,900}min-height: 30px;/);
  assert.match(CSS, /@media \(pointer: coarse\) \{\n\s*\.hud-stop \{ min-height: 40px; \}/);
});

test("⚠ AND IT SURVIVES ON A PHONE, where the header used to be hidden whole", () => {
  // The mobile card hid `.hud-head` outright, because the card's own title
  // already named the ship. With Stop in that row, hiding it would take the
  // control off the phone entirely — which has happened on this tier once
  // already, and was only caught by flying it. Only the NAME is hidden now.
  const css = CSS;
  assert.equal(
    /\.mob-card-body > \.hud-bar > \.hud-head \{ display: none; \}/.test(css),
    false,
    "the mobile card hides the row Stop lives in",
  );
  assert.match(css, /\.mob-card-body > \.hud-bar > \.hud-head > \.hud-head-ship \{ display: none; \}/);
});

test("STOP IS NEVER DISABLED — not by a shared flag, not by its own", () => {
  const body = renderHud(inSpaceStore());
  const index = body.indexOf('class="hud-stop"');
  assert.ok(index > 0, "the Stop control is rendered");
  const openTag = body.lastIndexOf("<button", index);
  const buttonTag = body.slice(openTag, index);
  assert.equal(
    /disabled/.test(buttonTag),
    false,
    "Stop must never render a disabled attribute — see the comment in HudBar.svelte",
  );
});

test("Stop is not silently swallowed by a busy guard either", () => {
  // The other half of the same rule: an enabled button that drops the click
  // because something else is in flight is the same failure wearing a
  // friendlier face. So the handler must not be gated on anything at all.
  const handler = HUD_SOURCE.slice(
    HUD_SOURCE.indexOf("async function stopShip("),
    HUD_SOURCE.indexOf("</script>"),
  );
  assert.ok(handler.length > 0, "the Stop handler is not where this test looks");
  assert.equal(
    /if\s*\(/.test(handler),
    false,
    "Stop's handler grew a guard — any early return is the disabled button again",
  );
  assert.match(handler, /await flow\.stopShip\(\)/, "Stop must actually call stopShip");
  assert.match(HUD_SOURCE, /MUST NEVER GET ONE/, "the rule is not written down for the next reader");
});

test("the module rack draws its three racks, and invents no module", () => {
  const text = visibleText(renderHud(inSpaceStore()));
  // The three EVE activation racks are always drawn...
  assert.match(text, /High/, "no high rack row");
  assert.match(text, /Mid/, "no mid rack row");
  assert.match(text, /Low/, "no low rack row");
  // ...and with no fit loaded (this store never loaded fitting) the neutral hint
  // shows instead of a fabricated module.
  assert.match(text, /fitting has loaded/, "no empty-rack hint");
  assert.doesNotMatch(text, /placeholder/i, "the rack claims to be a placeholder");
});

test("R7d: no bare numeric ID reaches the HUD or the header", () => {
  for (const [what, text] of [
    ["the HUD", visibleText(renderHud(inSpaceStore()))],
    ["the in-space header", visibleText(renderHeader(inSpaceStore(), false))],
    ["the docked header", visibleText(renderHeader(dockedStore(), true))],
  ] as const) {
    for (const id of [SHIP_ID, SHIP_TYPE_ID, STATION_ID, SYSTEM_ID]) {
      assert.equal(
        new RegExp(`\\b${id}\\b`).test(text),
        false,
        `${id} is visible on ${what}`,
      );
    }
  }
});

// --- the launcher rail and the panel host ------------------------------------

function renderNeocom(isDocked: boolean): string {
  return render(Neocom as never, {
    props: {
      store: createClientStore() as never,
      flow: null,
      isDocked,
      openIds: new Set(),
      focusedId: null,
      onSelect: () => {},
    },
  } as never).body;
}

test("the neocom launches every openable panel for the current state", () => {
  const docked = visibleText(renderNeocom(true));
  const space = visibleText(renderNeocom(false));
  // btnDataRaw.py BTNDATARAW_BY_ID (78, 82): Character Sheet and Corporation are Neocom entries.
  // Standings is inside those windows (characterSheetWindow.OpenStandings, 395 to 397), not a launcher.
  for (const label of ["Market", "Wallet", "Mail", "Skills", "Character Sheet", "Corporation", "Planets"]) {
    assert.match(docked, new RegExp(label), `${label} missing from the docked neocom`);
    assert.match(space, new RegExp(label), `${label} missing from the in-space neocom`);
  }
  assert.doesNotMatch(docked, /Standings/, "standings belongs inside Character Sheet and Corporation");
  assert.doesNotMatch(space, /Standings/, "standings belongs inside Character Sheet and Corporation");
  // No state badge in the rail: the workspace header carries docked/in-space —
  // the rail proves its state through WHICH tabs it offers.
  assert.doesNotMatch(docked, /Docked/);
  assert.doesNotMatch(space, /In Space/);
  // State-specific tabs appear only in their own state.
  assert.match(space, /Flight/, "the in-space Flight tab is missing");
  assert.doesNotMatch(docked, /Flight/, "an in-space-only tab leaked into the docked rail");
  assert.match(docked, /Fitting/, "the docked Fitting tab is missing");
  assert.match(space, /Fitting/, "the fitting simulator must be available in space");
  // ⚠ "Around Your Ship" IS GONE, and this assertion is its headstone.
  //
  // It was fixed chrome, then briefly a window while the cockpit was taken
  // apart section by section, and now the file behind it does not exist. The
  // overview is `SpaceOverview` in the dock panel — always on screen, never
  // something to launch — and every section that used to sit under that tab has
  // its own home: Drones, Shots Fired and Equipment are rail entries of their
  // own, the gauges and racks are the HUD, and the flight narration is on
  // Flight.
  assert.doesNotMatch(space, /Around Your Ship/, "the deleted cockpit tab came back");
  for (const moved of ["Drones", "Shots Fired", "Equipment"]) {
    assert.match(space, new RegExp(moved), `${moved} must be reachable in space`);
    assert.doesNotMatch(docked, new RegExp(moved), `${moved} leaked into the docked rail`);
  }
});

test("the panel host renders the real panel for a selected tab", () => {
  const store = createClientStore();
  const flow = renderFlow(store);
  const wallet = render(PanelHost as never, {
    props: { store, flow, tab: "wallet" },
  } as never).body;
  const market = render(PanelHost as never, {
    props: { store, flow, tab: "market" },
  } as never).body;
  const fitting = render(PanelHost as never, {
    props: { store, flow, tab: "fitting" },
  } as never).body;
  assert.match(visibleText(wallet), /Wallet/);
  assert.match(visibleText(market), /Market/);
  assert.match(visibleText(fitting), /Fitting/);
});

// --- locked targets ----------------------------------------------------------

test("the target bracket names a locked target and shows its condition", () => {
  const store = createClientStore();
  const target = {
    kind: "ship",
    itemID: 7777,
    typeID: 587,
    groupID: null,
    categoryID: null,
    name: "Guristas Wight",
    ownerID: null,
    radius: 30,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    isSelf: false,
    shieldRatio: 0.25,
    armorRatio: 1,
    hullRatio: 1,
    characterID: null,
    corporationID: null,
    allianceID: null,
    securityStatus: null,
    maxVelocity: null,
    mode: null,
    capacitorRatio: null,
    remainingQuantity: null,
    miningYieldTypeID: null,
    beltID: null,
    oreGrade: null,
    isNpc: true,
    npcEntityType: "npc",
    controllerID: null,
    droneActivity: null,
    targetEntityID: null,
  };
  store.apply({
    type: "space/snapshot",
    snapshot: {
      inSpace: true,
      solarSystemID: SYSTEM_ID,
      shipID: SHIP_ID,
      sampledAtMs: 1,
      entities: [target],
      ship: null,
    },
  } as never);
  store.apply({ type: "targeting/targets", targetIDs: [7777] } as never);
  const text = visibleText(render(TargetBracket as never, { props: { store } } as never).body);
  assert.match(text, /Guristas Wight/, "the locked target is not named");
  assert.match(text, /25%/, "its shield reading is missing");
  assert.equal(/\b7777\b/.test(text), false, "the target's itemID must never show");
});

test("the ship's line gives the distance between hulls to what it is acting on, in the client's wording", () => {
  // Orbiting a gun 400 m in radius whose centre is 5 km off, in a ship of 100 m: 4,500 m between hulls.
  const store = inSpaceStore() as { apply: (event: unknown) => void };
  const self = { itemID: SHIP_ID, isSelf: true, targetEntityID: 4242, name: null, typeID: SHIP_TYPE_ID, radius: 100, position: { x: 0, y: 0, z: 0 } };
  const gun = { itemID: 4242, isSelf: false, targetEntityID: null, name: "Caldari Sentry Gun I", typeID: 1, radius: 400, position: { x: 5_000, y: 0, z: 0 } };
  store.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, entities: [self, gun], ship: { ...SHIP_SNAPSHOT.ship, mode: "ORBIT", velocity: { x: 100, y: 0, z: 0 } } } });
  const text = visibleText(renderHud(store));
  assert.match(text, new RegExp(`Orbiting Caldari Sentry Gun I at ${(4500).toLocaleString()} m`));
  assert.equal(/at 5\.0 km/.test(text), false, "not the centres' five kilometres");
  // With the client's word for the unit to hand, that is the word.
  store.apply({ type: "words/loaded", available: true, templates: { "/Carbon/UI/Common/FormatDistance/fmtDistInMeters": "{distance} metres" } });
  assert.match(visibleText(renderHud(store)), new RegExp(`at ${(4500).toLocaleString()} metres`));
});

test("the ship's line says what the ship is doing as the client's HUD does: from its mode, whom it follows and the range in its order", () => {
  const self = { itemID: SHIP_ID, isSelf: true, targetEntityID: 4242, name: null, typeID: SHIP_TYPE_ID, radius: 100, position: { x: 0, y: 0, z: 0 } };
  const gun = { itemID: 4242, isSelf: false, targetEntityID: null, name: "Caldari Sentry Gun I", typeID: 1, radius: 400, position: { x: 44_000, y: 0, z: 0 } };
  const line = (mode: string, followRange: number | null, templates: Record<string, string> = {}) => {
    const store = inSpaceStore() as { apply: (event: unknown) => void };
    store.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, entities: [self, gun], ship: { ...SHIP_SNAPSHOT.ship, mode, followRange, velocity: { x: 100, y: 0, z: 0 } } } });
    if (Object.keys(templates).length > 0) store.apply({ type: "words/loaded", available: true, templates });
    return (renderHud(store).match(/class="hud-head-state[^"]*"[^>]*>([^<]*)</) ?? [])[1]?.trim();
  };
  const grouped = (value: number) => value.toLocaleString();
  // The game port's ship: an approach is the park's FOLLOW at 50 m, which used to read "Under way."
  assert.equal(line("FOLLOW", 50), "Approaching Caldari Sentry Gun I");
  assert.equal(line("FOLLOW", 2_500), `Holding range on Caldari Sentry Gun I, at ${grouped(2500)} m`);
  // The range is the one in the order, not the 43.5 km the gun is off.
  assert.equal(line("ORBIT", 5_000), `Orbiting Caldari Sentry Gun I, at ${grouped(5000)} m`);
  // In the client's words when the page holds them.
  assert.equal(
    line("ORBIT", 5_000, { "UI/Inflight/Messages/OrbitingHeader": "In orbit", "UI/Inflight/Messages/OrbitingSubText": "{targetName} / {rangeText}" }),
    `In orbit Caldari Sentry Gun I / ${grouped(5000)} m`,
  );
  // With no range in the snapshot (the gateway's), the line is the page's own as before.
  assert.equal(line("ORBIT", null), "Orbiting Caldari Sentry Gun I at 44 km");
  assert.equal(line("FOLLOW", null), "Under way.");
});

test("the header's word for what the ship is doing is the client's, not the ball's mode", () => {
  const self = { itemID: SHIP_ID, isSelf: true, targetEntityID: 4242, name: null, typeID: SHIP_TYPE_ID, radius: 100, position: { x: 0, y: 0, z: 0 } };
  const gun = { itemID: 4242, isSelf: false, targetEntityID: null, name: "Caldari Sentry Gun I", typeID: 1, radius: 400, position: { x: 44_000, y: 0, z: 0 } };
  const header = (mode: string, followRange: number | null, flightMode: string, templates: Record<string, string> = {}) => {
    const store = inSpaceStore() as { apply: (event: unknown) => void };
    store.apply({ type: "flight/status", status: { inSpace: true, docked: false, solarSystemID: SYSTEM_ID, stationID: null, structureID: null, shipID: SHIP_ID, shipTypeID: null, shipIsCapsule: null, shipMode: flightMode, shipSpeedFraction: 1 } });
    store.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, entities: [self, gun], ship: { ...SHIP_SNAPSHOT.ship, mode, followRange } } });
    if (Object.keys(templates).length > 0) store.apply({ type: "words/loaded", available: true, templates });
    return visibleText(renderHeader(store, false));
  };
  // An approach on the game port: the ball's mode is FOLLOW, and so is the flight status's word.
  assert.match(header("FOLLOW", 50, "FOLLOW"), /Approaching · 0\.0 metres a second/);
  assert.equal(/FOLLOW/.test(header("FOLLOW", 50, "FOLLOW")), false);
  // The snapshot is the fresher of the two: orbiting by it, while the flight status still says FOLLOW.
  assert.match(header("ORBIT", 5_000, "FOLLOW"), /Orbiting · 0\.0 metres a second/);
  assert.match(header("ORBIT", 5_000, "FOLLOW", { "UI/Inflight/Messages/OrbitingHeader": "In orbit" }), /In orbit · 0\.0 metres a second/);
  // With no range in the snapshot there is nothing for the rule to go on: the flight status's word, as before.
  assert.match(header("FOLLOW", null, "FOLLOW"), /FOLLOW · 0\.0 metres a second/);
  assert.match(header("GOTO", null, "GOTO"), /GOTO · 0\.0 metres a second/);
});

test("flying to a point, the ship's line and the header say so as the client does, and say nothing when it is close or lined up", () => {
  const self = { itemID: SHIP_ID, isSelf: true, targetEntityID: null, name: null, typeID: SHIP_TYPE_ID, radius: 100, position: { x: 0, y: 0, z: 0 } };
  const store = (gotoPoint: unknown, velocity: unknown, templates: Record<string, string> = {}) => {
    const made = inSpaceStore() as { apply: (event: unknown) => void };
    made.apply({ type: "flight/status", status: { inSpace: true, docked: false, solarSystemID: SYSTEM_ID, stationID: null, structureID: null, shipID: SHIP_ID, shipTypeID: null, shipIsCapsule: null, shipMode: "GOTO", shipSpeedFraction: 1 } });
    made.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, entities: [self], ship: { ...SHIP_SNAPSHOT.ship, mode: "GOTO", gotoPoint, velocity } } });
    if (Object.keys(templates).length > 0) made.apply({ type: "words/loaded", available: true, templates });
    return made;
  };
  const line = (made: unknown) => (renderHud(made).match(/class="hud-head-state[^"]*"[^>]*>([^<]*)</) ?? [])[1]?.trim();
  const ahead = { x: 300, y: 0, z: 0 };
  // Fifty kilometres off: approaching a point.
  const near = store({ x: 50_000, y: 0, z: 0 }, ahead);
  assert.equal(line(near), "Heading for a point in space");
  assert.match(visibleText(renderHeader(near, false)), /Approaching · 300 metres a second/);
  // The other side of the system, and heading across it: aligning.
  const turning = store({ x: 1e17, y: 0, z: 0 }, { x: 0, y: 300, z: 0 });
  assert.equal(line(turning), "Turning towards a point in space");
  assert.match(visibleText(renderHeader(turning, false)), /Aligning · 300 metres a second/);
  // Lined up on it: the client says nothing, and the page says what it said before.
  const lined = store({ x: 1e17, y: 0, z: 0 }, ahead);
  assert.equal(line(lined), "Under way.");
  assert.match(visibleText(renderHeader(lined, false)), /GOTO · 300 metres a second/);
  // In the client's words when the page holds them.
  const worded = store({ x: 50_000, y: 0, z: 0 }, ahead, { "UI/Inflight/Messages/ApproachingPointSubText": "Closing on a spot", "UI/Inflight/Messages/ApproachingHeader": "Closing" });
  assert.equal(line(worded), "Closing on a spot");
  assert.match(visibleText(renderHeader(worded, false)), /Closing · 300 metres a second/);
});

test("in warp, the ship's line and the header say so as the client's HUD does: lining up, then under way, where to and how far", () => {
  const AU = 149_597_870_700;
  const self = { itemID: SHIP_ID, isSelf: true, targetEntityID: null, name: null, typeID: SHIP_TYPE_ID, radius: 100, position: { x: 0, y: 0, z: 0 } };
  const moon = { itemID: 40009089, isSelf: false, targetEntityID: null, name: "Jita IV - Moon 6", typeID: 14, radius: 5000, position: { x: 2 * AU, y: 0, z: 0 } };
  const store = (warp: unknown, templates: Record<string, string> = {}) => {
    const made = inSpaceStore() as { apply: (event: unknown) => void };
    made.apply({ type: "flight/status", status: { inSpace: true, docked: false, solarSystemID: SYSTEM_ID, stationID: null, structureID: null, shipID: SHIP_ID, shipTypeID: null, shipIsCapsule: null, shipMode: "WARP", shipSpeedFraction: 1 } });
    made.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, entities: [self, moon], ship: { ...SHIP_SNAPSHOT.ship, mode: "WARP", warp } } });
    if (Object.keys(templates).length > 0) made.apply({ type: "words/loaded", available: true, templates });
    return made;
  };
  const line = (made: unknown) => (renderHud(made).match(/class="hud-head-state[^"]*"[^>]*>([^<]*)</) ?? [])[1]?.trim();
  const point = { x: 2 * AU, y: 0, z: 0 };
  // Lining up, aimed at the moon the pilot asked for.
  const lining = store({ preparing: true, point, destinationID: 40009089 });
  assert.equal(line(lining), "Lining up for warp · To Jita IV - Moon 6 · 2.00 AU to go");
  assert.match(visibleText(renderHeader(lining, false)), /Lining up for warp · \(In warp\)/);
  // Under way.
  const under = store({ preparing: false, point, destinationID: 40009089 });
  assert.equal(line(under), "In warp · To Jita IV - Moon 6 · 2.00 AU to go");
  assert.match(visibleText(renderHeader(under, false)), /In warp · \(In warp\)/);
  // Aimed at nothing the page can name: how far the warp's own point is.
  assert.equal(line(store({ preparing: false, point, destinationID: null })), "In warp · 2.00 AU to go");
  // In the client's words when the page holds them.
  const worded = store({ preparing: false, point, destinationID: 40009089 }, {
    "UI/Inflight/Messages/WarpDriveActive": "Drive on",
    "UI/Inflight/Messages/WarpDestination": "Bound for {destinationName}",
    "UI/Inflight/ActiveItem/SelectedItemDistance": "Still {distToItem}",
    "UI/Inflight/Messages/WarpIndicatorWithDistance": "{warpDestination}{distance}",
    "UI/Inflight/Messages/WarpIndicatorWithDistanceAndBubble": "{warpDestination}{distance} more",
  });
  assert.equal(line(worded), "Drive on · Bound for Jita IV - Moon 6 · Still 2.00 AU");
  assert.match(visibleText(renderHeader(worded, false)), /Drive on · \(In warp\)/);
  // With nothing said of the warp (the gateway's snapshot), the page's own words as before.
  const bare = store(undefined);
  assert.equal(line(bare), "In warp.");
  assert.match(visibleText(renderHeader(bare, false)), /WARP · \(In warp\)/);
});

test("the header's mode word is the snapshot's, which is the fresher, and the flight status's only without one", () => {
  const header = (snapshotMode: string | null | undefined, flightMode: string) => {
    const store = inSpaceStore() as { apply: (event: unknown) => void };
    store.apply({ type: "flight/status", status: { inSpace: true, docked: false, solarSystemID: SYSTEM_ID, stationID: null, structureID: null, shipID: SHIP_ID, shipTypeID: null, shipIsCapsule: null, shipMode: flightMode, shipSpeedFraction: 1 } });
    if (snapshotMode !== undefined) store.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, ship: { ...SHIP_SNAPSHOT.ship, mode: snapshotMode } } });
    return visibleText(renderHeader(store, false));
  };
  // Stopped after a warp, by the snapshot; the flight status has not been read since it said GOTO.
  assert.match(header("STOP", "GOTO"), /STOP · 0\.0 metres a second/);
  assert.equal(/GOTO/.test(header("STOP", "GOTO")), false);
  // A snapshot that does not say: the flight status's word.
  assert.match(header(null, "GOTO"), /GOTO · 0\.0 metres a second/);
});

test("after an align the ship's line and the header say what the ship is aligning to, as the client's HUD does", () => {
  const self = { itemID: SHIP_ID, isSelf: true, targetEntityID: null, name: null, typeID: SHIP_TYPE_ID, radius: 100, position: { x: 0, y: 0, z: 0 } };
  const moon = { itemID: 40009089, isSelf: false, targetEntityID: null, name: "Jita IV - Moon 12", typeID: 14, radius: 5000, position: { x: 1e12, y: 0, z: 0 } };
  const store = (alignTarget: unknown, templates: Record<string, string> = {}) => {
    const made = inSpaceStore() as { apply: (event: unknown) => void };
    // Lined up on a far point: where the rule for a point alone says nothing.
    made.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, entities: [self, moon], ship: { ...SHIP_SNAPSHOT.ship, mode: "GOTO", gotoPoint: { x: 1e17, y: 0, z: 0 }, velocity: { x: 300, y: 0, z: 0 }, alignTarget } } });
    if (Object.keys(templates).length > 0) made.apply({ type: "words/loaded", available: true, templates });
    return made;
  };
  const line = (made: unknown) => (renderHud(made).match(/class="hud-head-state[^"]*"[^>]*>([^<]*)</) ?? [])[1]?.trim();
  const toMoon = store({ itemID: 40009089, bookmark: false });
  assert.equal(line(toMoon), "Aligning Jita IV - Moon 12");
  assert.match(visibleText(renderHeader(toMoon, false)), /Aligning/);
  assert.equal(line(store({ itemID: null, bookmark: true })), "Turning towards a saved location");
  // A thing that is not in view cannot be named.
  assert.equal(line(store({ itemID: 123456, bookmark: false })), "Turning towards somewhere out of sight");
  // In the client's words when the page holds them.
  assert.equal(line(store({ itemID: 40009089, bookmark: false }, { "UI/Inflight/Messages/AligningHeader": "Coming about", "UI/Inflight/Messages/AligningToLocationSubText": "{targetName}" })), "Coming about Jita IV - Moon 12");
  // Aligned to nothing, and lined up: nothing to say, as before.
  assert.equal(line(store(null)), "Under way.");
});

// --- time dilation -------------------------------------------------------------

test("the header shows time dilation as the client's indicator does: only while the clock runs slow, with the client's hint", () => {
  const slowed = (timeDilation: number | null | undefined, templates: Record<string, string> = {}) => {
    const store = inSpaceStore() as ReturnType<typeof createClientStore>;
    store.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, ...(timeDilation === undefined ? {} : { timeDilation }) } });
    if (Object.keys(templates).length > 0) store.apply({ type: "words/loaded", available: true, templates });
    return store;
  };
  const half = renderHeader(slowed(0.5), false);
  assert.match(half, /class="state-badge tidi"/);
  assert.match(visibleText(half), /TiDi 50%/);
  assert.match(half, /title="Time is running at 50% of its usual pace here\."/);
  // The hint is the client's own label once it has been read.
  const worded = renderHeader(slowed(0.756, { "UI/Neocom/TidiTooltip": "The clock here ticks at {tidiAmount}%" }), false);
  assert.match(visibleText(worded), /TiDi 75%/);
  assert.match(worded, /title="The clock here ticks at 75%"/);
  // At full pace, at 0.98, with no pace given (the gateway), and docked: nothing.
  for (const pace of [1, 0.98, null, undefined]) assert.doesNotMatch(renderHeader(slowed(pace), false), /tidi|TiDi/, String(pace));
  assert.doesNotMatch(renderHeader(slowed(0.5), true), /tidi|TiDi/);
});

// --- the ship's speed ----------------------------------------------------------

test("the header says the ship's speed as the client's gauge does, and falls back to the throttle without a ship to read", () => {
  const moving = (velocity: { x: number; y: number; z: number }, mode: string, templates: Record<string, string> = {}) => {
    const store = inSpaceStore() as ReturnType<typeof createClientStore>;
    store.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, ship: { ...SHIP_SNAPSHOT.ship!, mode, velocity } } });
    if (Object.keys(templates).length > 0) store.apply({ type: "words/loaded", available: true, templates });
    return store;
  };
  const worded = { "UI/Inflight/MetersPerSecond": "{speed} paces a beat", "UI/Inflight/WarpSpeedNotification": "[{warpingMessage}]", "UI/Inflight/Scanner/Warping": "Folding space" };
  const fast = renderHeader(moving({ x: 300, y: 0, z: 400 }, "GOTO", worded), false);
  assert.match(fast, /class="ws-head-speed"/);
  assert.match(visibleText(fast), /· 500 paces a beat/);
  assert.match(visibleText(renderHeader(moving({ x: 3, y: 4, z: 0 }, "GOTO", worded), false)), /· 5\.0 paces a beat/);
  assert.match(visibleText(renderHeader(moving({ x: 300, y: 0, z: 400 }, "WARP", worded), false)), /· \[Folding space\]/);
  // No throttle percentage beside a speed.
  assert.doesNotMatch(visibleText(fast), /%/);
  // Docked there is no speed; and in space with no ship in the snapshot yet, the flight status's throttle stands in.
  assert.doesNotMatch(renderHeader(moving({ x: 300, y: 0, z: 400 }, "GOTO", worded), true), /ws-head-speed|paces a beat/);
  const bare = inSpaceStore() as ReturnType<typeof createClientStore>;
  bare.apply({ type: "space/snapshot", snapshot: { ...SHIP_SNAPSHOT, ship: null } });
  assert.doesNotMatch(renderHeader(bare, false), /ws-head-speed/);
  assert.match(visibleText(renderHeader(bare, false)), /STOP · 0%/);
});

// ── the safety level and the combat timers ───────────────────────────────────
//
// crimewatchSvc holds the ship's safety level and the pilot's five combat timers. The client's HUD has the
// safety button in space, and its timers wherever the pilot is. The header says each in words: a colour alone
// says nothing to someone who cannot tell it from the next.

const { decodeClientStates } = await import("../bridge/boundCrimewatch.ts");
const aCrimeSet = () => ({ type: "objectex1", header: [{ type: "token", value: "__builtin__.set" }, [{ type: "list", items: [] }]], list: [], dict: [] });
const filetimeIn = (ms: number) => ({ type: "long", value: String(BigInt(Date.now() + ms) * 10000n + 116444736000000000n) });
/** A store with crimewatch read: these five timers, this safety level, and the server's clock level with the page's. */
function withCrimewatch(store: unknown, timers: unknown[], safetyLevel: number): unknown {
  (store as { apply(event: unknown): void }).apply({ type: "flight/crimewatch", crimewatch: { states: decodeClientStates([timers, { type: "dict", entries: [] }, [aCrimeSet(), aCrimeSet()], safetyLevel] as never), clockOffsetMs: 0 } });
  return store;
}
const QUIET_TIMERS = [[100, null], [200, null], [400, null], [300, null], [500, null]];
const badges = (body: string) => [...body.matchAll(/<span class="state-badge ([^"]*)"[^>]*>([\s\S]*?)<\/span>/g)].map((match) => [match[1], visibleText(match[2] ?? "").replace(/\s+/g, " ").trim()]);

/** The header's safety buttons: each one's classes, whether its selector is open, and its words. */
const safetyButtons = (body: string) => [...body.matchAll(/<button type="button" class="state-badge ([^"]*)" aria-haspopup="true" aria-expanded="(true|false)"[^>]*>([\s\S]*?)<\/button>/g)]
  .map((match) => [match[1], match[2], visibleText(match[3] ?? "").replace(/\s+/g, " ").trim()]);

test("in space the header says the ship's safety level in a word, on the button that opens its selector", () => {
  for (const [level, word, tone] of [[2, "Full", "full"], [1, "Partial", "partial"], [0, "None", "none"]] as const) {
    const body = renderHeader(withCrimewatch(inSpaceStore(), QUIET_TIMERS, level), false);
    assert.deepEqual(safetyButtons(body), [[`safety safety-${tone}`, "false", `Safety ${word}`]], word);
    // The selector is shut until the button is pressed: none of its levels is on the page.
    assert.doesNotMatch(body, /safety-menu|safety-choice/);
    // What the button opens is a popover of the browser's, which it names by its id: without the two agreeing
    // a press opens nothing. A popover is in the browser's top layer, over the page's floating windows, and one
    // that is "auto" shuts at a press elsewhere.
    const named = /popovertarget="([^"]+)"/.exec(body)?.[1] ?? "";
    assert.notEqual(named, "", "the button names no popover");
    assert.ok(body.includes(`<div id="${named}" popover="auto" class="safety-pop"`), `no popover of that name: ${named}`);
  }
});

test("in a system of the safest class of security the header says Full, whatever crimewatch said", () => {
  // crimewatchSvc._UpdateSafetyLevel: held at Full there. The fixtures' system is Jita, whose security is below that class.
  const held = withCrimewatch(inSpaceStore(), QUIET_TIMERS, 0);
  (held as { apply(event: unknown): void }).apply({ type: "names/system-security", security: { [SYSTEM_ID]: 1 } });
  assert.deepEqual(safetyButtons(renderHeader(held, false)), [["safety safety-full", "false", "Safety Full"]]);
  const jita = withCrimewatch(inSpaceStore(), QUIET_TIMERS, 0);
  (jita as { apply(event: unknown): void }).apply({ type: "names/system-security", security: { [SYSTEM_ID]: 0.9459, [SYSTEM_ID + 1]: 1 } });
  assert.deepEqual(safetyButtons(renderHeader(jita, false)), [["safety safety-none", "false", "Safety None"]]);
});

test("⚠ docked there is no safety level to say, and before crimewatch is read nothing is said of it at all", () => {
  // The client's safety button is on the ship's HUD, which a docked pilot has none of.
  assert.deepEqual(badges(renderHeader(withCrimewatch(dockedStore(), QUIET_TIMERS, 2), true)).filter(([classes]) => /safety|crime/.test(classes ?? "")), []);
  assert.deepEqual(safetyButtons(renderHeader(withCrimewatch(dockedStore(), QUIET_TIMERS, 2), true)), []);
  assert.doesNotMatch(visibleText(renderHeader(withCrimewatch(dockedStore(), QUIET_TIMERS, 2), true)), /Safety/);
  // Not read yet is not "no safety": nothing is shown, in space or docked.
  assert.deepEqual(badges(renderHeader(inSpaceStore(), false)).filter(([classes]) => /safety|crime/.test(classes ?? "")), []);
  assert.deepEqual(safetyButtons(renderHeader(inSpaceStore(), false)), []);
  assert.doesNotMatch(visibleText(renderHeader(inSpaceStore(), false)), /Safety/);
});

test("a combat timer that is running is said with what is left of it, docked or in space, and an idle one is not said", () => {
  const running = [[102, filetimeIn(42_500)], [202, filetimeIn(14 * 60_000 + 19_500)], [400, null], [304, filetimeIn(60_000 - 500)], [500, null]];
  for (const [store, isDocked] of [[inSpaceStore(), false], [dockedStore(), true]] as const) {
    const said = badges(renderHeader(withCrimewatch(store, running, 2), isDocked)).filter(([classes]) => classes?.includes("crime-timer"));
    assert.deepEqual(said.map(([classes]) => classes), ["crime-timer crime-weapons", "crime-timer crime-pvp", "crime-timer crime-criminal"], String(isDocked));
    // To the second, a second begun counting as one; the render is within a second of the fixture's making.
    assert.match(said[0]?.[1] ?? "", /^Weapons 0:4[23]$/);
    assert.match(said[1]?.[1] ?? "", /^PvP 14:(19|20)$/);
    assert.match(said[2]?.[1] ?? "", /^Suspect (0:59|1:00)$/);
  }
  // With nothing running there is no timer on the page.
  assert.deepEqual(badges(renderHeader(withCrimewatch(inSpaceStore(), QUIET_TIMERS, 2), false)).filter(([classes]) => classes?.includes("crime-timer")), []);
});

test("a timer whose cause goes on is said by its word alone, and a timer is counted to the server's clock", () => {
  const firing = badges(renderHeader(withCrimewatch(inSpaceStore(), [[101, null], [200, null], [400, null], [301, null], [500, null]], 0), false)).filter(([classes]) => classes?.includes("crime-timer"));
  assert.deepEqual(firing.map(([, words]) => words), ["Weapons", "Criminal"]);
  // The server's clock a minute ahead of the page's: a timer ending 90 s from now by the page's clock has 30 s left.
  const store = inSpaceStore();
  (store as { apply(event: unknown): void }).apply({ type: "flight/crimewatch", crimewatch: { states: decodeClientStates([[[102, filetimeIn(90_000)], [200, null], [400, null], [300, null], [500, null]], { type: "dict", entries: [] }, [aCrimeSet(), aCrimeSet()], 2] as never), clockOffsetMs: 60_000 } });
  const ahead = badges(renderHeader(store, false)).filter(([classes]) => classes?.includes("crime-timer"));
  assert.match(ahead[0]?.[1] ?? "", /^Weapons 0:(29|30)$/);
});

// ── the safety selector ──────────────────────────────────────────────────────
//
// shipSafetyButton.SafetyLevelSelector: None, Partial and Full, the level now marked. A lower level waits for a
// second press on a button to confirm, and nothing else answers while it waits. Where the level is held at Full
// the two others cannot be pressed. The selector here is rendered as it stands in each state; what a press does
// is the chooser's, and is looked at in the browser.

const { safetyChoices } = await import("../space/crimewatch.ts");
function renderSafetyMenu(current: 0 | 1 | 2, more: { confirming?: 0 | 1 | 2 | null; setting?: boolean; lockedToFull?: boolean; alphaLocked?: boolean; error?: string } = {}): string {
  const locks = { full: more.lockedToFull === true, alpha: more.alphaLocked === true };
  return render(SafetyMenu as never, { props: {
    choices: safetyChoices(current, locks), confirming: more.confirming ?? null, setting: more.setting === true, locks, error: more.error ?? "",
    onpress() {}, onconfirm() {}, oncancel() {},
  } } as never).body;
}
/** The selector's rows: each level's word, whether it is the level now, whether it can be pressed, and what is beside it. */
const safetyRows = (body: string) => [...body.matchAll(/<div class="safety-row">([\s\S]*?)<\/div>/g)].map((match) => {
  const row = match[1] ?? "";
  const choice = /<button type="button" class="safety-choice safety-(\w+)" aria-pressed="(true|false)"( disabled)?[^>]*>([\s\S]*?)<\/button>/.exec(row);
  const beside = [...row.matchAll(/<button type="button" class="safety-(confirm|cancel)"( disabled)?[^>]*>([\s\S]*?)<\/button>/g)].map((button) => [button[1], button[2] === undefined, visibleText(button[3] ?? "").trim()]);
  const says = /<span class="safety-says">([\s\S]*?)<\/span>/.exec(row);
  return { tone: choice?.[1], now: choice?.[2] === "true", pressable: choice?.[3] === undefined, word: visibleText(choice?.[4] ?? "").trim(), beside, says: says ? visibleText(says[1] ?? "").trim() : null };
});

test("the safety selector has None, Partial and Full, the level now marked, and each with what it lets the ship do", () => {
  const rows = safetyRows(renderSafetyMenu(2));
  assert.deepEqual(rows.map((row) => [row.word, row.tone, row.now, row.pressable, row.beside]), [["None", "none", false, true, []], ["Partial", "partial", false, true, []], ["Full", "full", true, true, []]]);
  for (const row of rows) assert.match(row.says ?? "", /^The ship refuses /);
  assert.deepEqual(safetyRows(renderSafetyMenu(0)).map((row) => row.now), [true, false, false]);
  // Nothing is held, nothing went wrong: no note and no alert.
  assert.doesNotMatch(renderSafetyMenu(2), /safety-note|role="alert"/);
});

test("a level waiting to be confirmed has the two buttons beside it, and no level can be pressed while it waits", () => {
  const rows = safetyRows(renderSafetyMenu(2, { confirming: 0 }));
  assert.deepEqual(rows.map((row) => [row.word, row.pressable, row.beside]), [
    ["None", false, [["confirm", true, "Confirm None"], ["cancel", true, "Cancel"]]], ["Partial", false, []], ["Full", false, []],
  ]);
  // The two buttons stand where the level's own line was; the other levels keep theirs.
  assert.deepEqual(rows.map((row) => row.says === null), [true, false, false]);
  // While the server is asked, nothing can be pressed, and the button says so.
  const asking = safetyRows(renderSafetyMenu(2, { confirming: 1, setting: true }));
  assert.deepEqual(asking.map((row) => [row.pressable, row.beside]), [[false, []], [false, [["confirm", false, "Setting…"], ["cancel", false, "Cancel"]]], [false, []]]);
  // A level set at once has no button to confirm it, and nothing can be pressed while it is asked either.
  assert.deepEqual(safetyRows(renderSafetyMenu(0, { setting: true })).map((row) => [row.pressable, row.beside]), [[false, []], [false, []], [false, []]]);
});

test("where the level is held at Full only Full can be pressed, and the selector says why; a refusal is said as an alert", () => {
  const held = renderSafetyMenu(2, { lockedToFull: true });
  assert.deepEqual(safetyRows(held).map((row) => [row.word, row.pressable]), [["None", false], ["Partial", false], ["Full", true]]);
  assert.match(visibleText(held), /holds the safety at Full/);
  const refused = renderSafetyMenu(2, { error: "The session is changing place." });
  assert.match(refused, /<p class="safety-error" role="alert">The session is changing place\.<\/p>/);
});

test("for an alpha clone in high security None cannot be pressed, and the selector says why", () => {
  // shipSafetyButton.SecurityButton.IsAlphaLockedAndRed: None alone, whatever the level now.
  const alpha = renderSafetyMenu(2, { alphaLocked: true });
  assert.deepEqual(safetyRows(alpha).map((row) => [row.word, row.pressable]), [["None", false], ["Partial", true], ["Full", true]]);
  assert.match(visibleText(alpha), /alpha clone cannot set the safety to None/);
  assert.doesNotMatch(visibleText(alpha), /holds the safety at Full/);
  // Held at Full as well: that is what is said, and the one note.
  const both = renderSafetyMenu(2, { alphaLocked: true, lockedToFull: true });
  assert.deepEqual(safetyRows(both).map((row) => row.pressable), [false, false, true]);
  assert.deepEqual([/holds the safety at Full/.test(visibleText(both)), /alpha clone/.test(visibleText(both)), (both.match(/class="safety-note"/g) ?? []).length], [true, false, 1]);
  // With neither, no note.
  assert.doesNotMatch(renderSafetyMenu(2), /safety-note/);
});

test("an alpha clone's grade changes nothing the header says of the level: only what the selector lets be pressed", () => {
  const alpha = withCrimewatch(inSpaceStore(), QUIET_TIMERS, 0);
  (alpha as { apply(event: unknown): void }).apply({ type: "names/system-security", security: { [SYSTEM_ID]: 0.9459 } });
  (alpha as { apply(event: unknown): void }).apply({ type: "character/clone-grade", cloneGrade: 0 });
  assert.deepEqual(safetyButtons(renderHeader(alpha, false)), [["safety safety-none", "false", "Safety None"]]);
  // And in the safest class the level is Full for an alpha as for anyone.
  (alpha as { apply(event: unknown): void }).apply({ type: "names/system-security", security: { [SYSTEM_ID]: 1 } });
  assert.deepEqual(safetyButtons(renderHeader(alpha, false)), [["safety safety-full", "false", "Safety Full"]]);
});

// --- docked in a structure -----------------------------------------------------
// A structure is no station: it has no static row, and its name is the flight's (the structure directory's name
// for it, read as the pilot docks). Seen in the tab 2026-10-12, docked in a complex: the header said "this station".

/** A pilot docked in a structure, its name read or not yet. */
function structureStore(structureName: string | null): unknown {
  const store = createClientStore();
  store.apply({
    type: "flight/status",
    status: {
      inSpace: false, docked: true, solarSystemID: SYSTEM_ID, stationID: null, structureID: 1030000000002,
      shipID: SHIP_ID, shipTypeID: null, shipIsCapsule: null, shipMode: null, shipSpeedFraction: null,
    },
  });
  store.apply({
    type: "flight/location",
    forSolarSystemID: SYSTEM_ID,
    forStationID: null,
    forStructureID: 1030000000002,
    solarSystemName: "Jita",
    stationName: null,
    structureName,
  });
  return store;
}

test("docked in a structure the header names the structure, and never calls it a station", () => {
  const named = visibleText(renderHeader(structureStore("A Made-Up Complex"), true));
  assert.match(named, /A Made-Up Complex/);
  assert.match(named, /Jita/, "the system is not named");
  assert.doesNotMatch(named, /station/i);
  // Its name not read yet: a structure all the same.
  const unnamed = visibleText(renderHeader(structureStore(null), true));
  assert.match(unnamed, /this structure/);
  assert.doesNotMatch(unnamed, /station/i);
  // A station is named as it was, and one whose name is not read is "this station" still.
  assert.match(visibleText(renderHeader(dockedStore(), true)), /Jita IV - Moon 4 - Caldari Navy Assembly Plant/);
  const station = createClientStore();
  station.apply({ type: "flight/status", status: { inSpace: false, docked: true, solarSystemID: SYSTEM_ID, stationID: STATION_ID, structureID: null,
    shipID: SHIP_ID, shipTypeID: null, shipIsCapsule: null, shipMode: null, shipSpeedFraction: null } });
  const nameless = visibleText(renderHeader(station, true));
  assert.match(nameless, /this station/);
  assert.doesNotMatch(nameless, /structure/i);
  // A pilot just come online in a structure, its flight not read yet: a structure by what it came online with.
  const justOnline = createClientStore();
  justOnline.apply({ type: "character/online", character: { characterID: 90000001, characterName: "A Pilot", stationID: null, structureID: 1030000000002,
    solarSystemID: SYSTEM_ID, corporationID: 1000001 } } as never);
  const early = visibleText(renderHeader(justOnline, true));
  assert.match(early, /this structure/);
  assert.doesNotMatch(early, /station/i);
  // And one come online in a station is in a station.
  const inAStation = createClientStore();
  inAStation.apply({ type: "character/online", character: { characterID: 90000001, characterName: "A Pilot", stationID: STATION_ID, structureID: null,
    solarSystemID: SYSTEM_ID, corporationID: 1000001 } } as never);
  assert.match(visibleText(renderHeader(inAStation, true)), /this station/);
});
