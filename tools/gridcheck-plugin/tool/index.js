"use strict";

// The companion plugin's tool half: steps, commands and MCP tools for the web client and for
// colonies. Contract: Gridcheck's core/plugins.js. Guide: docs/gridcheck.md.

const fs = require("node:fs");
const path = require("node:path");

const { browserOp, playwrightInstalled, readBrowserState, setupBrowser, startBrowser, stopBrowser, unreadPageEvents } = require("./browser");
const colony = require("./colony");
const { specProblems } = require("../colonyPlan");
const { botEvents, newestRun, runFinished } = require("./botLog");
const { NODE_KEYS, nodeFromFlags, nodeProblems } = require("./nodes");
const web = require("./webClient");

const KINDS = {
  WEB: { what: "str", url: "str", commit: "str", dirty: "bool", image: "str", channel: "str" },
  WEB_ERROR: { what: "str", text: "str", url: "str", status: "num" },
  COLONY: {
    characterID: "id", user: "str", planetID: "id", planetName: "str", level: "num", pins: "num", extractors: "num",
    extracting: "num", finished: "num", launchpadUnits: "num", commandUnits: "num", routes: "num",
  },
  BOT: { characterID: "id", run: "str", what: "str", says: "str", why: "str", phase: "str", status: "str", reason: "str", ok: "bool" },
};

const FORMAT = {
  WEB: (event) => [`web client ${event.what}${event.commit ? ` at ${event.commit}${event.dirty ? " plus uncommitted changes" : ""}` : ""}${event.url ? ` ${event.url}` : ""}`, ""],
  WEB_ERROR: (event) => [`page ${event.what}: ${event.status ? `${event.status} ${event.url}` : event.text}`, ""],
  COLONY: (event) => [`${event.planetName || event.planetID}: ${event.extracting} extracting, ${event.finished} finished, ` +
    `${event.launchpadUnits} on launchpads, ${event.commandUnits} in the command centre`, ""],
  BOT: (event) => [`${event.what === "end" ? `ended ${event.status}: ${event.reason || ""}` : event.what === "phase" ? event.phase
    : `${event.what} ${event.says || ""}${event.ok === false ? " REFUSED" : ""}`}`, ""],
};

// ---------- what steps and commands share ----------

// The page's errors since the last time anyone asked, as timeline events.
async function pageEvents(io) {
  return (await unreadPageEvents(io)).map(({ seq: _seq, ...event }) => ({ kind: "WEB_ERROR", ...event }));
}

// A step's result, with the page errors that happened by the time it ended.
async function done(io, text, events = []) {
  return { ok: true, text, events: [...events, ...(await pageEvents(io))] };
}

async function webUp(io, options = {}) {
  const started = await web.startWebClient(io, options);
  const browser = await startBrowser(io);
  await browserOp(io, "goto", { url: started.url });
  return { started, browser };
}

function webUrlOf(io, target) {
  return /^https?:/.test(target) ? target : `${web.webUrl(web.serverPorts(io))}${target.startsWith("/") ? "" : "/"}${target}`;
}

// The page's own login: its form, for a new account too. Any password works there.
async function webLogin(io, user, timeoutMs = 30_000) {
  const account = { placeholder: "EveJS account" };
  // A page with no accounts opens the form by itself, a moment after it loads.
  try {
    await browserOp(io, "expect", { node: account, timeoutMs: 4_000 });
  } catch (_error) {
    await browserOp(io, "click", { node: { role: "button", name: "Add account" } });
  }
  await browserOp(io, "fill", { node: account, value: user });
  await browserOp(io, "fill", { node: { placeholder: "anything" }, value: "test" });
  await browserOp(io, "press", { key: "Enter", node: { placeholder: "anything" } });
  const shown = await browserOp(io, "expect", { node: { text: user, index: 0 }, timeoutMs });
  return `signed in as ${user}: ${shown.text}`;
}

// The 3D client's own sign-in: its form at /fly, the pilot's card, then the loading screen until its ship is drawn.
async function webFly(io, user, pilot, timeoutMs) {
  await browserOp(io, "goto", { url: webUrlOf(io, "/fly") });
  await browserOp(io, "fill", { node: { label: "Username" }, value: user, timeoutMs });
  await browserOp(io, "fill", { node: { label: "Password" }, value: "test" });
  await browserOp(io, "click", { node: { role: "button", name: "Log in" } });
  await browserOp(io, "click", { node: { role: "button", name: pilot }, timeoutMs });
  await browserOp(io, "expect", { node: { css: ".entry-screen" }, timeoutMs: 30_000 });
  await browserOp(io, "expect", { node: { css: ".entry-screen" }, hidden: true, timeoutMs });
  return `${pilot} is in the game at /fly`;
}

let shots = 0;
async function webShot(io, label) {
  const runDir = io.runDir();
  const slug = String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "shot";
  shots += 1;
  const name = `web-${String(shots).padStart(2, "0")}-${slug}.jpg`;
  const out = path.join(runDir || web.baseDir(io), "client", name);
  await browserOp(io, "screenshot", { out });
  return { out, event: { kind: "SCREENSHOT", reason: String(label), username: "web", file: runDir ? `client/${name}` : io.relativePath(out) } };
}

// Waits for a new bot run of the character to end or pause. seen: runs an earlier wait took.
const seenRuns = new Set();
async function botWait(io, user, timeoutMs) {
  const characterID = await colony.characterOf(io, user);
  const deadline = Date.now() + timeoutMs;
  let lines = [];
  let run = null;
  for (;;) {
    lines = await web.botLog(io, characterID);
    run = newestRun(lines);
    if (run && !seenRuns.has(`${characterID}:${run}`) && runFinished(lines, run)) break;
    if (Date.now() >= deadline) {
      const fresh = run && !seenRuns.has(`${characterID}:${run}`);
      const latest = fresh ? lines.filter((line) => line.run === run).at(-1) : null;
      throw new io.CliError(`no bot run of ${user} finished in ${Math.round(timeoutMs / 1000)} s; ` +
        (latest ? `it is at: ${latest.phase || latest.says || latest.kind}` : "none started"));
    }
    await io.sleep(1_000);
  }
  seenRuns.add(`${characterID}:${run}`);
  return { run, events: botEvents(lines, run, characterID) };
}

// ---------- steps ----------

const number = (value, fallback) => (value === undefined ? fallback : value);
const positiveInteger = (value) => Number.isInteger(value) && value > 0;

function timeoutOf(raw, ctx, fallback) {
  if (raw.timeout === undefined) return fallback * 1000;
  if (!(typeof raw.timeout === "number" && raw.timeout > 0)) ctx.problem("timeout", "seconds, above 0");
  return Number(raw.timeout) * 1000;
}

function nodeField(raw, key, ctx) {
  for (const problem of nodeProblems(raw[key])) ctx.problem(key, problem);
  return raw[key];
}

function textField(raw, key, ctx, what) {
  if (typeof raw[key] !== "string" || !raw[key]) ctx.problem(key, what);
  return raw[key];
}

const STEPS = {
  webUp: {
    keys: () => [],
    parse: (raw, ctx) => {
      const value = raw.webUp;
      if (value !== true && (value === null || typeof value !== "object" || Array.isArray(value))) ctx.problem("webUp", 'true, or { "build": false, "image": "<tag>" }');
      else if (value !== true) {
        for (const key of Object.keys(value)) {
          if (!["dir", "reference", "client", "build", "image"].includes(key)) ctx.problem(`webUp.${key}`, "unknown key; webUp takes dir, reference, client, build and image");
        }
      }
      return { options: value === true ? {} : value };
    },
    describe: () => "start the web client and a browser",
    async run(step, io) {
      const { started, browser } = await webUp(io, step.options);
      const text = `web client at ${started.commit || "?"}${started.dirty ? " plus uncommitted changes" : ""} on ${started.url}, browser ${browser.channel}`;
      return done(io, text, [{ kind: "WEB", what: "up", url: started.url, commit: started.commit, dirty: started.dirty, image: started.image, channel: browser.channel }]);
    },
  },
  webLogin: {
    keys: () => ["timeout"],
    parse: (raw, ctx) => ({ user: textField(raw, "webLogin", ctx, "the account name"), timeoutMs: timeoutOf(raw, ctx, 30) }),
    describe: (step) => `sign the page in as ${step.user}`,
    async run(step, io) {
      return done(io, await webLogin(io, step.user, step.timeoutMs));
    },
  },
  webFly: {
    keys: () => ["pilot", "timeout"],
    parse: (raw, ctx) => ({ user: textField(raw, "webFly", ctx, "the account name"), pilot: textField(raw, "pilot", ctx, "the pilot's name, as its card shows it"), timeoutMs: timeoutOf(raw, ctx, 240) }),
    describe: (step) => `enter the 3D client as ${step.pilot}`,
    async run(step, io) {
      return done(io, await webFly(io, step.user, step.pilot, step.timeoutMs));
    },
  },
  webOpen: {
    keys: () => [],
    parse: (raw, ctx) => ({ target: textField(raw, "webOpen", ctx, "a path on the web client, or a URL") }),
    describe: (step) => `open ${step.target}`,
    async run(step, io) {
      const { url } = await browserOp(io, "goto", { url: webUrlOf(io, step.target) });
      return done(io, `at ${url}`);
    },
  },
  webClick: {
    keys: () => ["timeout"],
    parse: (raw, ctx) => ({ locator: nodeField(raw, "webClick", ctx), timeoutMs: timeoutOf(raw, ctx, 15) }),
    describe: (step) => `click ${JSON.stringify(step.locator)}`,
    async run(step, io) {
      await browserOp(io, "click", { node: step.locator, timeoutMs: step.timeoutMs });
      return done(io, "clicked");
    },
  },
  webDrag: {
    keys: () => ["to", "timeout"],
    parse: (raw, ctx) => ({ locator: nodeField(raw, "webDrag", ctx), target: nodeField(raw, "to", ctx), timeoutMs: timeoutOf(raw, ctx, 15) }),
    describe: (step) => `drag ${JSON.stringify(step.locator)} onto ${JSON.stringify(step.target)}`,
    async run(step, io) {
      const { tries } = await browserOp(io, "drag", { node: step.locator, to: step.target, timeoutMs: step.timeoutMs });
      return done(io, tries === 1 ? "dragged" : `dragged, on try ${tries}`);
    },
  },
  webCalls: {
    keys: () => ["last", "count", "atLeast", "forget"],
    parse: (raw, ctx) => {
      const named = textField(raw, "webCalls", ctx, '"<service>.<method>"');
      if (typeof named === "string" && !/^\w+\.\w+$/.test(named)) ctx.problem("webCalls", '"<service>.<method>"');
      for (const key of ["count", "atLeast"]) if (raw[key] !== undefined && !(Number.isInteger(raw[key]) && raw[key] >= 0)) ctx.problem(key, "how many, 0 or more");
      if (raw.forget !== undefined && raw.forget !== true) ctx.problem("forget", "true: count from here on");
      if (raw.forget === undefined && raw.count === undefined && raw.atLeast === undefined) ctx.problem("webCalls", "count, atLeast or forget");
      return { call: named, last: raw.last, count: raw.count, atLeast: raw.atLeast, forget: raw.forget === true };
    },
    describe: (step) => `the page's ${step.call} calls${step.last === undefined ? "" : ` ending in ${JSON.stringify(step.last)}`}`,
    async run(step, io) {
      const found = await browserOp(io, "calls", { name: step.call, last: step.last, forget: step.forget });
      const wrong = (step.count !== undefined && found.count !== step.count) || (step.atLeast !== undefined && found.count < step.atLeast);
      if (wrong) throw new io.CliError(`the page made ${found.count} of ${step.call}${step.last === undefined ? "" : ` ending in ${JSON.stringify(step.last)}`}, not ${step.count ?? `at least ${step.atLeast}`}: ${found.calls.join(" ")}`);
      return done(io, step.forget ? "counted from here" : `${found.count} calls`);
    },
  },
  webFill: {
    keys: () => ["value", "timeout"],
    parse: (raw, ctx) => {
      if (raw.value === undefined) ctx.problem("value", "what to type");
      return { locator: nodeField(raw, "webFill", ctx), value: raw.value, timeoutMs: timeoutOf(raw, ctx, 15) };
    },
    describe: (step) => `fill ${JSON.stringify(step.locator)}`,
    async run(step, io) {
      await browserOp(io, "fill", { node: step.locator, value: step.value, timeoutMs: step.timeoutMs });
      return done(io, `typed ${step.value}`);
    },
  },
  webSelect: {
    keys: () => ["option", "timeout"],
    parse: (raw, ctx) => ({ locator: nodeField(raw, "webSelect", ctx), option: textField(raw, "option", ctx, "the option's words"), timeoutMs: timeoutOf(raw, ctx, 15) }),
    describe: (step) => `choose ${step.option} in ${JSON.stringify(step.locator)}`,
    async run(step, io) {
      await browserOp(io, "select", { node: step.locator, option: step.option, timeoutMs: step.timeoutMs });
      return done(io, `chose ${step.option}`);
    },
  },
  webPress: {
    keys: () => ["node"],
    parse: (raw, ctx) => ({ key: textField(raw, "webPress", ctx, "a key: Enter, Escape, Tab ..."), locator: raw.node === undefined ? null : nodeField(raw, "node", ctx) }),
    describe: (step) => `press ${step.key}`,
    async run(step, io) {
      await browserOp(io, "press", { key: step.key, node: step.locator || undefined });
      return done(io, `pressed ${step.key}`);
    },
  },
  webExpect: {
    keys: () => ["text", "count", "hidden", "timeout"],
    parse: (raw, ctx) => {
      if (raw.count !== undefined && !(Number.isInteger(raw.count) && raw.count >= 0)) ctx.problem("count", "how many must show");
      if (raw.hidden !== undefined && typeof raw.hidden !== "boolean") ctx.problem("hidden", "true: it must not show");
      return { locator: nodeField(raw, "webExpect", ctx), contains: raw.text, count: raw.count, hidden: raw.hidden === true, timeoutMs: timeoutOf(raw, ctx, 15) };
    },
    describe: (step) => `the page shows ${JSON.stringify(step.locator)}${step.contains !== undefined ? ` with "${step.contains}"` : ""}`,
    async run(step, io) {
      const shown = await browserOp(io, "expect", {
        node: step.locator, timeoutMs: step.timeoutMs, hidden: step.hidden,
        ...(step.contains === undefined ? {} : { text: step.contains }), ...(step.count === undefined ? {} : { count: step.count }),
      });
      return done(io, shown.text ? `shows: ${shown.text}` : "as expected");
    },
  },
  webShot: {
    keys: () => [],
    parse: (raw) => ({ label: raw.webShot === true ? "page" : String(raw.webShot) }),
    describe: (step) => `a picture of the page: ${step.label}`,
    async run(step, io) {
      const { event } = await webShot(io, step.label);
      return done(io, event.file, [event]);
    },
  },
  botWait: {
    keys: () => ["timeout"],
    parse: (raw, ctx) => ({ user: textField(raw, "botWait", ctx, "the account whose bot to wait for"), timeoutMs: timeoutOf(raw, ctx, 600) }),
    describe: (step) => `wait for ${step.user}'s bot run to end`,
    async run(step, io) {
      const { run, events } = await botWait(io, step.user, step.timeoutMs);
      const end = events.at(-1);
      return done(io, `run ${run}: ${end.status}${end.reason ? `, ${end.reason}` : ""}`, events);
    },
  },
  colony: {
    recipe: true,
    keys: () => [],
    parse: (raw, ctx) => {
      for (const problem of specProblems(raw.colony)) ctx.problem("colony", problem);
      return { spec: raw.colony };
    },
    describe: (step) => `build a colony on planet ${step.spec && step.spec.planetID}`,
    async run(step, io) {
      return { ok: true, text: await colony.buildColony(io, step.spec) };
    },
  },
  colonyAge: {
    recipe: true,
    keys: () => ["user", "planetID"],
    parse: (raw, ctx) => {
      if (!(typeof raw.colonyAge === "number" && raw.colonyAge > 0)) ctx.problem("colonyAge", "days, above 0");
      if (raw.planetID !== undefined && !positiveInteger(raw.planetID)) ctx.problem("planetID", "the planet's ID");
      return { days: raw.colonyAge, user: raw.user, planetID: raw.planetID };
    },
    describe: (step) => `age ${step.user || "the character"}'s colonies by ${step.days} days`,
    async run(step, io) {
      return { ok: true, text: await colony.ageColonies(io, step) };
    },
  },
  colonyStock: {
    recipe: true,
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.colonyStock;
      if (value === null || typeof value !== "object" || Array.isArray(value)) ctx.problem("colonyStock", '{ "planetID", "pin": "launchpad"|"command", "type", "quantity" }');
      else {
        for (const key of Object.keys(value)) {
          if (!["planetID", "pin", "type", "quantity"].includes(key)) ctx.problem(`colonyStock.${key}`, "unknown key; colonyStock takes planetID, pin, type and quantity");
        }
        if (!positiveInteger(value.planetID)) ctx.problem("colonyStock.planetID", "the planet's ID");
        if (!["launchpad", "command"].includes(value.pin)) ctx.problem("colonyStock.pin", "launchpad or command");
        if (typeof value.type !== "string" || !value.type) ctx.problem("colonyStock.type", "the commodity's name");
        if (!positiveInteger(value.quantity)) ctx.problem("colonyStock.quantity", "how many, above 0");
      }
      const { type: commodity, ...rest } = value || {};
      return { ...rest, commodity, user: raw.user };
    },
    describe: (step) => `${step.quantity} ${step.commodity} in a colony's ${step.pin}`,
    async run(step, io) {
      return { ok: true, text: await colony.stockColony(io, { ...step, type: step.commodity }) };
    },
  },
  colonyRead: {
    recipe: true,
    keys: () => [],
    parse: (raw) => ({ user: raw.colonyRead === true ? null : String(raw.colonyRead) }),
    describe: (step) => `read ${step.user || "the character"}'s colonies`,
    async run(step, io) {
      const events = await colony.readColonies(io, step.user);
      return done(io, `${events.length} colonies`, events);
    },
  },
  pilotSlash: {
    recipe: true,
    keys: () => ["user"],
    parse: (raw, ctx) => ({ command: textField(raw, "pilotSlash", ctx, "a slash command"), user: textField(raw, "user", ctx, "the account of the online pilot") }),
    describe: (step) => `${step.user}: ${step.command}`,
    async run(step, io) {
      return pilotSlash(io, step.user, step.command);
    },
  },
  fleetForm: {
    keys: () => ["boss"],
    parse: (raw, ctx) => {
      const members = raw.fleetForm;
      if (!Array.isArray(members) || members.length === 0 || members.some((user) => typeof user !== "string" || !user)) {
        ctx.problem("fleetForm", "the member accounts, as a list");
      } else if (new Set(members).size !== members.length) ctx.problem("fleetForm", "each member account once");
      if (raw.boss !== undefined && (typeof raw.boss !== "string" || !raw.boss)) ctx.problem("boss", "the boss's account; default the held character");
      else if (raw.boss && Array.isArray(members) && members.includes(raw.boss)) ctx.problem("boss", "not one of the members: the boss is in the fleet already");
      return { members, boss: raw.boss };
    },
    describe: (step) => `a fleet: ${step.boss || "the held character"} as boss, ${(step.members || []).join(", ")} invited`,
    async run(step, io) {
      const bossCharacterID = await colony.characterOf(io, step.boss);
      const memberCharacterIDs = [];
      for (const user of step.members) memberCharacterIDs.push(await colony.characterOf(io, user));
      const reply = await io.bridge("POST", "/companion/fleet/form", { bossCharacterID, memberCharacterIDs });
      return done(io, `fleet ${reply.fleetID}, invitations sent`);
    },
  },
  shipHealth: {
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.shipHealth;
      if (value === null || typeof value !== "object" || Array.isArray(value)) ctx.problem("shipHealth", '{ "shield"?, "armor"?, "hull"? }, each a fraction from 0 to 1');
      else {
        for (const key of Object.keys(value)) {
          if (!["shield", "armor", "hull"].includes(key)) ctx.problem(`shipHealth.${key}`, "unknown key; shipHealth takes shield, armor and hull");
          else if (!(typeof value[key] === "number" && value[key] >= 0 && value[key] <= 1)) ctx.problem(`shipHealth.${key}`, "a fraction from 0 to 1");
        }
        if (Object.keys(value).length === 0) ctx.problem("shipHealth", "at least one of shield, armor and hull");
        if (value.hull === 0) ctx.problem("shipHealth.hull", "above 0: this sets health, it does not destroy ships");
      }
      return { layers: value, user: raw.user };
    },
    describe: (step) => `${step.user || "the character"}'s ship at ${Object.entries(step.layers || {}).map(([layer, fraction]) => `${layer} ${Math.round(fraction * 100)}%`).join(", ")}`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      const reply = await io.bridge("POST", "/companion/ship/health", { characterID, ...step.layers });
      const { shield, armor, structure } = reply.layers;
      return done(io, `ship ${reply.shipID}: shield ${Math.round(shield)}, armor ${Math.round(armor)}, hull ${Math.round(structure)} HP`);
    },
  },
  shipCapacitor: {
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.shipCapacitor;
      if (!(typeof value === "number" && value >= 0 && value <= 1)) ctx.problem("shipCapacitor", "a fraction from 0 to 1");
      return { fraction: value, user: raw.user };
    },
    describe: (step) => `${step.user || "the character"}'s capacitor at ${Math.round((step.fraction ?? 0) * 100)}%`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      const reply = await io.bridge("POST", "/companion/ship/capacitor", { characterID, fraction: step.fraction });
      return done(io, `ship ${reply.shipID}: capacitor at ${Math.round(reply.ratio * 100)}%`);
    },
  },
  corpFitting: {
    recipe: true,
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.corpFitting;
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        ctx.problem("corpFitting", '{ "name", "ship", "items": [["<type>", <flag>, <quantity>?]] }');
        return { fitting: {}, user: raw.user };
      }
      for (const key of Object.keys(value)) if (!["name", "ship", "items"].includes(key)) ctx.problem(`corpFitting.${key}`, "unknown key; corpFitting takes name, ship and items");
      if (typeof value.name !== "string" || !value.name) ctx.problem("corpFitting.name", "the fitting's name");
      const typeGiven = (type) => (typeof type === "string" && type !== "") || (Number.isSafeInteger(type) && type > 0);
      if (!typeGiven(value.ship)) ctx.problem("corpFitting.ship", "the hull's type name, or its type ID where the name is not unique");
      const items = value.items;
      if (!Array.isArray(items) || items.length === 0) ctx.problem("corpFitting.items", "a list of [type name, flag, quantity?]");
      else items.forEach((item, index) => {
        const [name, flag, quantity = 1] = Array.isArray(item) ? item : [];
        if (!typeGiven(name) || !Number.isSafeInteger(flag) || flag <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
          ctx.problem(`corpFitting.items[${index}]`, "[type name or type ID, flag, quantity?], with a positive whole flag and quantity");
        }
      });
      if (raw.user !== undefined && (typeof raw.user !== "string" || !raw.user)) ctx.problem("user", "the account of the online pilot; default the held character");
      return { fitting: value, user: raw.user };
    },
    describe: (step) => `${step.user || "the held character"}'s corporation saves the fitting ${step.fitting.name} (${step.fitting.ship})`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      const reply = await io.bridge("POST", "/companion/fitting/corp", { characterID, ...step.fitting });
      return { ok: true, text: `corporation ${reply.corporationID} fitting ${reply.fittingID}: ${step.fitting.name}, ${step.fitting.items.length} rows` };
    },
  },
  corpOffice: {
    recipe: true,
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.corpOffice;
      if (value === null || typeof value !== "object" || Array.isArray(value)) ctx.problem("corpOffice", '{ "isk"? }: the ISK paid into the corporation wallet first');
      else {
        for (const key of Object.keys(value)) if (key !== "isk") ctx.problem(`corpOffice.${key}`, "unknown key; corpOffice takes isk");
        if (value.isk !== undefined && !(Number.isSafeInteger(value.isk) && value.isk > 0)) ctx.problem("corpOffice.isk", "a positive whole number of ISK");
      }
      if (raw.user !== undefined && (typeof raw.user !== "string" || !raw.user)) ctx.problem("user", "the account of the online pilot; default the held character");
      return { isk: value && value.isk, user: raw.user };
    },
    describe: (step) => `${step.user || "the held character"}'s corporation rents an office where it is docked`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      const reply = await io.bridge("POST", "/companion/corp/office", { characterID, isk: step.isk });
      return { ok: true, text: `corporation ${reply.corporationID} office ${reply.officeID} at ${reply.stationID}` };
    },
  },
  corpStock: {
    recipe: true,
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.corpStock;
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        ctx.problem("corpStock", '{ "division": 1..7, "items": [["<type>", <quantity>?]] }');
        return { stock: {}, user: raw.user };
      }
      for (const key of Object.keys(value)) if (!["division", "items"].includes(key)) ctx.problem(`corpStock.${key}`, "unknown key; corpStock takes division and items");
      if (!(Number.isSafeInteger(value.division) && value.division >= 1 && value.division <= 7)) ctx.problem("corpStock.division", "a division from 1 to 7");
      if (!Array.isArray(value.items) || value.items.length === 0) ctx.problem("corpStock.items", "a list of [type name or type ID, quantity?]");
      else value.items.forEach((item, index) => {
        const [type, quantity = 1] = Array.isArray(item) ? item : [];
        const typeGiven = (typeof type === "string" && type !== "") || (Number.isSafeInteger(type) && type > 0);
        if (!typeGiven || !Number.isSafeInteger(quantity) || quantity <= 0) ctx.problem(`corpStock.items[${index}]`, "[type name or type ID, quantity?], with a positive whole quantity");
      });
      if (raw.user !== undefined && (typeof raw.user !== "string" || !raw.user)) ctx.problem("user", "the account of the online pilot; default the held character");
      return { stock: value, user: raw.user };
    },
    describe: (step) => `goods in division ${step.stock.division} of ${step.user || "the held character"}'s corporation office`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      const reply = await io.bridge("POST", "/companion/corp/stock", { characterID, ...step.stock });
      return { ok: true, text: `office ${reply.officeID} flag ${reply.flag}: ${reply.placed.join(", ")}` };
    },
  },
  iceLeave: {
    keys: () => ["user", "timeout"],
    parse: (raw, ctx) => {
      if (!(Number.isSafeInteger(raw.iceLeave) && raw.iceLeave >= 0)) ctx.problem("iceLeave", "the ice each chunk keeps, a whole number, 0 or more");
      if (raw.user !== undefined && (typeof raw.user !== "string" || !raw.user)) ctx.problem("user", "the account of a pilot in space on the ice site; default the held character");
      return { quantity: raw.iceLeave, user: raw.user, timeoutMs: timeoutOf(raw, ctx, 0) };
    },
    describe: (step) => `each ice chunk around ${step.user || "the held character"} left with ${step.quantity}`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      // With a timeout, a pilot still on its way to the ice is waited for, every five seconds.
      const deadline = Date.now() + step.timeoutMs;
      let reply;
      for (;;) {
        try {
          reply = await io.bridge("POST", "/companion/ice/leave", { characterID, quantity: step.quantity });
          break;
        } catch (error) {
          if (!/No generated ice chunk is within/.test(String(error && error.message)) || Date.now() + 5_000 > deadline) throw error;
          await new Promise((resolve) => setTimeout(resolve, 5_000));
        }
      }
      return done(io, `${reply.chunks.length} chunk(s) in ${reply.systemID}: ${reply.chunks.map((c) => `${c.itemID} ${c.before}->${c.after}`).join(", ")}`);
    },
  },
  storylineCounter: {
    keys: () => ["user"],
    parse: (raw, ctx) => {
      const value = raw.storylineCounter;
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        ctx.problem("storylineCounter", '{ "factionID": <id>, "level": 1..5, "completed": <count> }');
        return { counter: {}, user: raw.user };
      }
      for (const key of Object.keys(value)) if (!["factionID", "level", "completed"].includes(key)) ctx.problem(`storylineCounter.${key}`, "unknown key; storylineCounter takes factionID, level and completed");
      if (!(Number.isSafeInteger(value.factionID) && value.factionID > 0)) ctx.problem("storylineCounter.factionID", "the agents' faction ID");
      if (!(Number.isSafeInteger(value.level) && value.level >= 1 && value.level <= 5)) ctx.problem("storylineCounter.level", "an agent level from 1 to 5");
      if (!(Number.isSafeInteger(value.completed) && value.completed >= 0)) ctx.problem("storylineCounter.completed", "missions already counted, 0 or more; 15 is one short of an offer");
      if (raw.user !== undefined && (typeof raw.user !== "string" || !raw.user)) ctx.problem("user", "the account of the pilot; default the held character");
      return { counter: value, user: raw.user };
    },
    describe: (step) => `${step.user || "the held character"} at ${step.counter.completed} level ${step.counter.level} missions toward a storyline offer`,
    async run(step, io) {
      const characterID = await colony.characterOf(io, step.user);
      const reply = await io.bridge("POST", "/companion/storyline/counter", { characterID, ...step.counter });
      return done(io, `counter ${reply.key}: ${reply.before} -> ${reply.completed}`);
    },
  },
  pluginSignal: {
    keys: () => ["signal"],
    parse: (raw, ctx) => ({ backend: textField(raw, "pluginSignal", ctx, "the plugin's id"), signal: raw.signal === undefined ? "SIGKILL" : String(raw.signal) }),
    describe: (step) => `${step.signal} to the ${step.backend} plugin's backend`,
    async run(step, io) {
      const count = await web.signalPluginBackend(io, step.backend, step.signal);
      return done(io, `${step.signal} to ${count} process(es)`);
    },
  },
};

// A slash command on a pilot someone else holds (the web client, a bot): the bridge finds its
// session by character. A login here would close theirs.
async function pilotSlash(io, user, command) {
  const characterID = await colony.characterOf(io, user);
  const reply = await io.bridge("POST", "/slash", { characterID, command });
  const refused = reply.handled && reply.success === false;
  const text = `${command} -> ${!reply.handled ? "not a command" : refused ? "refused" : "ok"}${reply.message ? `: ${reply.message}` : ""}`;
  return { ok: Boolean(reply.handled && !refused), text };
}

// ---------- commands ----------

function nodeArg(io, flags) {
  const node = nodeFromFlags(flags);
  if (!node) throw new io.CliError(`name a node: ${NODE_KEYS.filter((key) => key !== "within").map((key) => `--${key}`).join(", ")}`);
  return node;
}

function say(io, text) {
  io.print(text);
  return text;
}

const WEB_COMMANDS = {
  setup: async (_args, flags, io) => say(io, await setupBrowser(io, { bundled: Boolean(flags.bundled) })),
  use: async ([dir], flags, io) => {
    const chosen = web.chooseCheckout(io, { dir, reference: flags.reference, client: flags.client });
    return say(io, `web client ${chosen.checkout}, reference data from ${chosen.reference}, client build ${chosen.client.build} from ${chosen.client.root}`);
  },
  up: async (_args, flags, io) => {
    const { started, browser } = await webUp(io, { dir: flags.dir, reference: flags.reference, client: flags.client, build: !flags["no-build"], image: flags.image });
    say(io, `web client up at ${started.url}, ${started.commit || "?"}${started.dirty ? " plus uncommitted changes" : ""}, image ${started.image}; browser ${browser.channel}`);
  },
  down: async (_args, _flags, io) => {
    await web.stopWebClient(io);
    await stopBrowser(io);
    say(io, "web client and browser stopped");
  },
  status: async (_args, _flags, io) => {
    const settings = web.readSettings(io);
    const status = await web.webClientStatus(io);
    const browser = readBrowserState(io);
    say(io, `checkout   ${settings.dir || "none: gridcheck web use <checkout>"}\nreference  ${settings.reference || "this tree"}\n` +
      `client     ${settings.client || "the one this tree's Play.bat names"}\n` +
      `playwright ${playwrightInstalled(io) ? "installed" : "not installed: gridcheck web setup"}\n` +
      `web client ${status.up ? `up at ${status.url}` : "down"}\nbrowser    ${browser ? `up, pid ${browser.pid}` : "down"}`);
  },
  open: async ([target = "/"], _flags, io) => say(io, (await browserOp(io, "goto", { url: webUrlOf(io, target) })).url),
  login: async ([user], _flags, io) => say(io, await webLogin(io, String(user))),
  fly: async ([user, ...pilot], flags, io) => say(io, await webFly(io, String(user), pilot.join(" "), Number(number(flags.timeout, 240)) * 1000)),
  click: async (_args, flags, io) => {
    await browserOp(io, "click", { node: nodeArg(io, flags) });
    say(io, "clicked");
  },
  fill: async ([value], flags, io) => {
    await browserOp(io, "fill", { node: nodeArg(io, flags), value });
    say(io, "typed");
  },
  select: async ([option], flags, io) => {
    await browserOp(io, "select", { node: nodeArg(io, flags), option });
    say(io, `chose ${option}`);
  },
  press: async ([key], flags, io) => {
    await browserOp(io, "press", { key, node: nodeFromFlags(flags) || undefined });
    say(io, `pressed ${key}`);
  },
  text: async (_args, flags, io) => say(io, (await browserOp(io, "text", { node: nodeArg(io, flags) })).text),
  snapshot: async (_args, flags, io) => say(io, (await browserOp(io, "snapshot", { node: nodeFromFlags(flags) || undefined })).snapshot),
  expect: async (_args, flags, io) => {
    const shown = await browserOp(io, "expect", { node: nodeArg(io, flags), hidden: Boolean(flags.hidden),
      ...(flags.contains === undefined ? {} : { text: flags.contains }), ...(flags.count === undefined ? {} : { count: Number(flags.count) }),
      timeoutMs: Number(number(flags.timeout, 15)) * 1000 });
    say(io, shown.text || "as expected");
  },
  shot: async ([label = "page"], _flags, io) => say(io, (await webShot(io, label)).out),
  errors: async (_args, _flags, io) => {
    const events = await pageEvents(io);
    say(io, events.length ? events.map((event) => JSON.stringify(event)).join("\n") : "no page errors since the last time");
  },
  viewport: async ([width, height], _flags, io) => {
    await browserOp(io, "viewport", { width, height });
    say(io, `${width}x${height}`);
  },
  bot: async ([user], flags, io) => {
    const characterID = await colony.characterOf(io, user);
    const lines = await web.botLog(io, characterID);
    const run = newestRun(lines);
    if (!run) return say(io, "no bot run yet");
    const events = botEvents(lines, run, characterID);
    if (flags.json) return say(io, JSON.stringify(events, null, 2));
    return say(io, events.map((event) => `${new Date(event.atMs).toISOString().slice(11, 19)} ${FORMAT.BOT(event)[0]}`).join("\n"));
  },
  "plugin-signal": async ([plugin, signal = "SIGKILL"], _flags, io) => {
    say(io, `${signal} to ${await web.signalPluginBackend(io, plugin, signal)} process(es)`);
  },
};

const WEB_USAGE = [
  "web setup [--bundled] | use <checkout> [--reference <tree with _local/sde>] [--client <EVE install, or a folder of installs>] | status",
  "web up [--dir <checkout>] [--reference <tree>] [--client <folder>] [--no-build] [--image <tag>] | down",
  "web open [<path>] | login <account> | fly <account> <pilot> [--timeout 240] | snapshot [<node>] | text <node> | shot [<label>] | errors | viewport <w> <h>",
  "web click <node> | fill <value> <node> | select <option> <node> | press <key> [<node>] | expect <node> [--contains <text>] [--count N] [--hidden] [--timeout 15]",
  "web bot <account> [--json] | plugin-signal <plugin> [SIGKILL|SIGSTOP]",
  "  <node>: --role <role> [--name <words>] | --text <words> | --label | --placeholder | --css <selector>, with --exact, --index N",
];

async function cmdWeb(positionals, flags, io) {
  const [sub, ...rest] = positionals;
  const command = WEB_COMMANDS[sub];
  if (!command) throw new io.CliError(`usage:\n  gridcheck ${WEB_USAGE.join("\n  gridcheck ")}`);
  await command(rest, flags, io);
}

async function cmdColony(positionals, flags, io) {
  const [sub, ...rest] = positionals;
  if (sub === "build") {
    const spec = flags.file ? JSON.parse(fs.readFileSync(String(flags.file), "utf8")) : JSON.parse(String(flags.spec || "null"));
    say(io, await colony.buildColony(io, spec));
  } else if (sub === "age") {
    say(io, await colony.ageColonies(io, { user: rest[0], days: Number(flags.days), planetID: flags.planet ? Number(flags.planet) : undefined }));
  } else if (sub === "stock") {
    say(io, await colony.stockColony(io, { user: rest[0], planetID: Number(flags.planet), pin: flags.pin, type: flags.type, quantity: Number(flags.quantity) }));
  } else if (sub === "show") {
    const events = await colony.readColonies(io, rest[0]);
    say(io, events.length ? events.map((event) => FORMAT.COLONY(event)[0]).join("\n") : "no colonies");
  } else {
    throw new io.CliError("usage: gridcheck colony build --spec '<json>' | --file <json> | age [<account>] --days N [--planet ID] | " +
      "stock [<account>] --planet ID --pin launchpad|command --type <name> --quantity N | show [<account>]");
  }
}

async function cmdPilot(positionals, _flags, io) {
  const [user, sub, ...rest] = positionals;
  if (sub === "slash" && rest.length) {
    const result = await pilotSlash(io, user, rest.join(" "));
    say(io, result.text);
    if (!result.ok) io.setExitCode(2);
  } else if (sub === "grid") {
    const characterID = await colony.characterOf(io, user);
    say(io, JSON.stringify((await io.bridge("GET", `/grid?characterID=${characterID}`)).grid, null, 2));
  } else {
    throw new io.CliError("usage: gridcheck pilot <account> slash <command> | grid: on a pilot someone else holds, without logging it in");
  }
}

const COMMANDS = {
  web: {
    usage: WEB_USAGE,
    summary: "The web client under test and a browser: start them, read the page, click, type, and read the bot's flight recorder.",
    booleanFlags: ["exact", "hidden", "bundled", "no-build"],
    run: cmdWeb,
  },
  colony: {
    usage: ["colony build --spec '<json>' | --file <json>", "colony age [<account>] --days N [--planet ID]",
      "colony stock [<account>] --planet ID --pin launchpad|command --type <name> --quantity N", "colony show [<account>]"],
    summary: "Build a colony through the retail call, age it, put goods in it, and read it as the server settles it.",
    needs: "up",
    run: cmdColony,
  },
  pilot: {
    usage: ["pilot <account> slash <command> | grid"],
    summary: "A slash command or a grid read on a pilot someone else holds, without logging it in.",
    needs: "up",
    run: cmdPilot,
  },
};

// ---------- MCP ----------

const str = (description, extra = {}) => ({ type: "string", description, ...extra });

const NODE_PROPERTIES = {
  role: str("ARIA role, e.g. button, tab, combobox."),
  name: str("With role: the accessible name it contains."),
  text: str("Text it contains."),
  label: str("Its label."),
  placeholder: str("Its placeholder."),
  css: str("A CSS selector."),
  exact: { type: "boolean", description: "Match the words exactly." },
  index: { type: "integer", description: "Which of several matches, from 0." },
};

function nodeArgs(params) {
  const args = [];
  for (const key of ["role", "name", "text", "label", "placeholder", "css", "index"]) {
    if (params[key] !== undefined) args.push(`--${key}=${params[key]}`);
  }
  if (params.exact) args.push("--exact");
  return args;
}

const WEB_TOOL = {
  name: "web",
  description: "The web client under test and its browser. Start with action status. setup installs Playwright; use names the checkout; " +
    "up builds it and starts it against this tree's server with a signed-out browser. Read the page with snapshot (roles and names), " +
    "then click, fill, select, press and expect, naming a node by role and name. errors lists page errors; bot prints a pilot's bot run. A scenario does all of this with web steps.",
  inputSchema: {
    type: "object",
    properties: {
      action: str("What to do.", { enum: Object.keys(WEB_COMMANDS) }),
      value: str("up/use: the checkout; open: the path; login, bot: the account; fill: the text; select: the option; press: the key; shot: the label; plugin-signal: the plugin."),
      reference: str("use, up: a tree with _local/sde."),
      client: str("use, up: an EVE client install of the server's build, or a folder holding installs. Default: the one this tree's Play.bat names."),
      contains: str("expect: text the node must contain."),
      count: { type: "integer", description: "expect: how many must show." },
      hidden: { type: "boolean", description: "expect: it must not show." },
      timeout: { type: "number", description: "expect: seconds to wait." },
      noBuild: { type: "boolean", description: "up: use the image already built." },
      ...NODE_PROPERTIES,
    },
    required: ["action"],
    additionalProperties: false,
  },
  args: (params) => {
    const args = ["web", params.action];
    if (params.action === "up") {
      if (params.value) args.push(`--dir=${params.value}`);
    } else if (params.value !== undefined) {
      args.push(String(params.value));
    }
    if (params.reference) args.push(`--reference=${params.reference}`);
    if (params.client) args.push(`--client=${params.client}`);
    if (params.contains !== undefined) args.push(`--contains=${params.contains}`);
    if (params.count !== undefined) args.push(`--count=${params.count}`);
    if (params.timeout !== undefined) args.push(`--timeout=${params.timeout}`);
    if (params.hidden) args.push("--hidden");
    if (params.noBuild) args.push("--no-build");
    return [...args, ...nodeArgs(params)];
  },
};

const COLONY_TOOL = {
  name: "colony",
  description: "Colonies: show one account's as the server settles them, age them by days so production and expiry have happened, " +
    "put goods in a pin, or build one for the held character through the retail call.",
  inputSchema: {
    type: "object",
    properties: {
      action: str("What to do.", { enum: ["show", "age", "stock", "build"] }),
      user: str("The account; default the held character."),
      days: { type: "number", description: "age: how many." },
      planet: { type: "integer", description: "age, stock: one planet." },
      pin: str("stock: which pin.", { enum: ["launchpad", "command"] }),
      type: str("stock: the commodity's name."),
      quantity: { type: "integer", description: "stock: how many." },
      spec: { type: "object", description: 'build: { "planetID": 40161463, "level": 5, "extract": [{ "resource": "Base Metals", "make": "...", "into": "launchpad|command" }] }' },
    },
    required: ["action"],
    additionalProperties: false,
  },
  args: (params) => {
    const args = ["colony", params.action];
    if (params.user) args.push(params.user);
    if (params.days !== undefined) args.push(`--days=${params.days}`);
    if (params.planet !== undefined) args.push(`--planet=${params.planet}`);
    if (params.pin) args.push(`--pin=${params.pin}`);
    if (params.type) args.push(`--type=${params.type}`);
    if (params.quantity !== undefined) args.push(`--quantity=${params.quantity}`);
    if (params.spec) args.push(`--spec=${JSON.stringify(params.spec)}`);
    return args;
  },
};

const PRIMER = `Web client (plugin companion). Tests the EVE.js web companion against this tree's server, in a real browser. docs/gridcheck.md in the web client is the guide.
- Once: web setup (Playwright), web use <checkout> --reference <tree with _local/sde> [--client <EVE install of the server's build>]. A worktree of the client is a checkout. The client defaults to the one this tree's Play.bat names; web up refuses when its build isn't the server's.
- A scenario starts its pilots from the recipe pi-colonies, or its own, and says "watch": { "pilot": "<account>" } to follow the web client's pilot (it may come and go; PILOT lines say so; no client view). Never login as that account: one login closes the other. The implicit login holds e2eagent, which is fine.
- Steps: webUp (builds the image; docker layer cache makes a rebuild quick), { "webLogin": "<account>" }, { "webFly": "<account>", "pilot": "<name>" } (the 3D client), { "webOpen": "/path" }, { "webClick": <node> }, { "webDrag": <node>, "to": <node> }, { "webCalls": "<service>.<method>", "last": <its last argument>, "count"|"atLeast"|"forget": true }, { "webFill": <node>, "value": ... }, { "webSelect": <node>, "option": ... }, { "webPress": "Enter" }, { "webExpect": <node>, "text"|"count"|"hidden", "timeout": 15 }, { "webShot": "label" }, { "botWait": "<account>", "timeout": 600 }, { "pluginSignal": "<plugin>", "signal": "SIGKILL" }.
- A node: { "role": "button", "name": "Refresh" } first; or text, label, placeholder, css; with exact and index; { "within": <node> } narrows it. Two matches are an error that lists them. Find names with web snapshot.
- Colonies: { "colony": { "planetID": 40161463, "extract": [{ "resource": "Base Metals" }] } } (held character, in a recipe), { "colonyAge": 8, "user": "<account>" }, { "colonyStock": { "planetID", "pin": "launchpad|command", "type": "Base Metals", "quantity": 1000 }, "user" }, { "colonyRead": "<account>" }, { "pilotSlash": "/setisk 5000000", "user": "<account>" }. Age moves stored times back, so production and expiry have happened at the next read, against the same wall clock the page uses.
- Fights: { "fleetForm": ["<account>"], "boss": "<account>" } (a fleet with that boss, the held character by default, and an invitation to each member, who answers it: a web client pilot with webClick Yes in the page's invitation; every one online), { "shipHealth": { "armor": 0.4 }, "user": "<account>" } (a ship in space left at those fractions of each layer, through the damage notices; never destroys), { "shipCapacitor": 0.2, "user": "<account>" } (its capacitor left at that fraction).
- Ready Fit (each a recipe step too; "user" names the online pilot, the held character by default): { "corpFitting": { "name": "<fitting>", "ship": "<hull or type ID>", "items": [["<type>", <flag>, <quantity>?]] } } (a fitting in the corporation library, through corpFittingMgr.SaveFitting on the pilot's session), { "corpOffice": { "isk": 100000000 } } (the corporation wallet paid, then officeManager.RentOffice where the pilot is docked), { "corpStock": { "division": 1, "items": [["<type>", <quantity>?]] } } (packaged goods straight into that office division).
- Mining: { "iceLeave": 1, "user": "<account>" } (each chunk of the generated ice site around that pilot's ship left with that much ice, through the server's own mining delta; 0 depletes the site; "timeout": seconds waits for a pilot still on its way).
- Kinds: WEB, WEB_ERROR (what: exception, console, response, dialog), COLONY (extracting, finished, launchpadUnits, commandUnits), BOT (what: issue, result, phase, end; says, why, phase, status, reason, ok), from the steps above. "until": { "any": ["COLONY finished=0"], "from": "start", "timeout": 60 } is the usual stop, since the checks happen in setup; put colonyRead last in setup.
- The web client stops with the run unless --keep-up; then web snapshot and web shot look at where it stopped. The run's web/ folder keeps the BFF log and bot logs.`;

module.exports = {
  kinds: KINDS,
  format: FORMAT,
  steps: STEPS,
  commands: COMMANDS,
  mcpTools: [WEB_TOOL, COLONY_TOOL],
  primer: PRIMER,
  async onStop(io, { runDir }) {
    await web.stopWebClient(io, { runDir });
    await stopBrowser(io);
  },
};
