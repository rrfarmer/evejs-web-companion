"use strict";

// The companion plugin's bridge routes. They only read the game's static data and what a colony
// holds, and move stored times: building a colony goes through the character's own session, as a
// retail client's does (tool/colony.js).
//
//   GET  /companion/colonies    ?characterID=         the character's colonies, settled to now
//   GET  /companion/pins        ?characterID=&planetID=   one colony's pins and their kinds
//   POST /companion/colony/plan { spec }              the changes that place a colony's pins
//   POST /companion/colony/age  { characterID, days, planetID? }   as if that many days had passed
//   POST /companion/colony/stock { characterID, planetID, pin, type, quantity }   goods in a pin
//   POST /companion/fleet/form  { bossCharacterID, memberCharacterIDs }   a fleet, and an invitation to each member
//   POST /companion/ship/health { characterID, shield?, armor?, hull? }   a ship in space left at these fractions
//   POST /companion/fitting/corp { characterID, name, ship, items: [[type, flag, quantity?]] }   a corporation fitting
//   POST /companion/corp/office { characterID, isk? }   the corporation's office where the pilot is docked
//   POST /companion/corp/stock  { characterID, division, items: [[type, quantity?]] }   goods in one of its divisions
//   POST /companion/ice/leave   { characterID, quantity }   each chunk of the generated ice site the pilot is on left with that much ice
//   POST /companion/storyline/counter { characterID, factionID, level, completed }   missions counted toward the next storyline offer
//
// Fleets, health, fittings and offices go through the server's own calls and notices, so the pilots' sessions hear of them as
// they would hear of a fleet invitation, or of damage taken.

const { pinTypesFor, planPins, rewindColony, summarize } = require("./colonyPlan");

const FILETIME_EPOCH_OFFSET_MS = 11_644_473_600_000n;

function filetimeNow() {
  return (BigInt(Date.now()) + FILETIME_EPOCH_OFFSET_MS) * 10_000n;
}

function positive(value) {
  const numeric = Math.trunc(Number(value) || 0);
  return numeric > 0 ? numeric : 0;
}

function createCompanionServer({ require: serverRequire, log, seams }) {
  const store = () => serverRequire("services/planet/planetRuntimeStore");
  const statics = () => serverRequire("services/planet/planetStaticData");
  const gameStore = () => serverRequire("gameStore");
  const world = () => serverRequire("space/worldData");

  const refused = (error) => ({ statusCode: 400, body: { ok: false, error } });
  const typeNamed = (name) => {
    const wanted = String(name).toLowerCase();
    const row = statics().listPITypeInfos().find((info) => info.typeName.toLowerCase() === wanted);
    if (!row) throw new Error(`no planetary type named ${name}`);
    return row.typeID;
  };
  const entityOf = (typeID) => statics().getPinEntityType(typeID);

  function colonies({ query }) {
    const characterID = positive(query && query.characterID);
    if (!characterID) return refused("A positive characterID is required.");
    const rows = store().listColoniesForCharacter(characterID).map((colony) => ({
      ...summarize(colony, { entityOf, filetimeNow: filetimeNow() }),
      planetName: (() => {
        const planet = world().getCelestialByID(Number(colony.planetID));
        return planet ? String(planet.itemName || planet.name || "") : "";
      })(),
    }));
    return { statusCode: 200, body: { ok: true, characterID, colonies: rows } };
  }

  function pins({ query }) {
    const characterID = positive(query && query.characterID);
    const planetID = positive(query && query.planetID);
    if (!characterID || !planetID) return refused("characterID and planetID are required.");
    const colony = store().getColony(planetID, characterID);
    if (!colony) return { statusCode: 404, body: { ok: false, error: "That character has no colony on that planet." } };
    return { statusCode: 200, body: { ok: true, pins: colony.pins.map((pin) => ({ pinID: pin.pinID, typeID: pin.typeID, kind: entityOf(pin.typeID) })) } };
  }

  function plan({ body }) {
    const spec = body && body.spec;
    const planet = spec && positive(spec.planetID) ? world().getCelestialByID(spec.planetID) : null;
    if (!planet) return refused(`no planet with ID ${spec && spec.planetID}`);
    try {
      const planned = planPins(spec, {
        pinTypes: pinTypesFor(Number(planet.typeID), statics().listPITypeInfos()),
        typeIDOf: typeNamed,
        schematicFor: (name) => {
          const typeID = typeNamed(name);
          const [schematic] = statics().getSchematicsByOutputTypeID(typeID);
          if (!schematic) throw new Error(`nothing makes ${name}`);
          const output = schematic.outputs.find((row) => row.typeID === typeID);
          return { schematicID: schematic.schematicID, typeID, quantity: output.quantity };
        },
      });
      return { statusCode: 200, body: { ok: true, ...planned, solarSystemID: Number(planet.solarSystemID) } };
    } catch (error) {
      return refused(error.message);
    }
  }

  function age({ body }) {
    const characterID = positive(body && body.characterID);
    const days = Number(body && body.days);
    const planetID = positive(body && body.planetID);
    if (!characterID) return refused("A positive characterID is required.");
    if (!(days > 0)) return refused("days: a number above 0.");
    const table = store().TABLE_NAME;
    const read = gameStore().read(table, "/");
    if (!read.success) return { statusCode: 500, body: { ok: false, error: read.errorMsg || "READ_ERROR" } };
    const state = read.data;
    let colonyCount = 0;
    let moved = 0;
    for (const colony of Object.values(state.coloniesByKey || {})) {
      if (Number(colony.ownerID) !== characterID || (planetID && Number(colony.planetID) !== planetID)) continue;
      moved += rewindColony(colony, days);
      colonyCount += 1;
    }
    const written = gameStore().write(table, "/", state, { force: true });
    if (!written.success) return { statusCode: 500, body: { ok: false, error: written.errorMsg || "WRITE_ERROR" } };
    if (log && log.debug) log.debug(`[AgentBridge] companion aged ${colonyCount} colonies of ${characterID} by ${days} days`);
    return { statusCode: 200, body: { ok: true, colonies: colonyCount, times: moved } };
  }

  function stock({ body }) {
    const characterID = positive(body && body.characterID);
    const planetID = positive(body && body.planetID);
    const quantity = positive(body && body.quantity);
    if (!characterID || !planetID || !quantity) return refused("characterID, planetID and quantity are required.");
    const colony = store().getColony(planetID, characterID);
    if (!colony) return { statusCode: 404, body: { ok: false, error: "That character has no colony on that planet." } };
    const kind = body.pin === "command" ? "command" : body.pin === "launchpad" ? "spaceport" : null;
    if (!kind) return refused("pin: launchpad or command");
    const pin = colony.pins.find((row) => entityOf(row.typeID) === kind);
    if (!pin) return refused(`that colony has no ${body.pin} pin`);
    let added;
    try {
      added = store().addCommodityToColonyPin({ planetID, ownerID: characterID, pinID: pin.pinID, typeID: typeNamed(body.type), quantity });
    } catch (error) {
      return refused(error.message);
    }
    // The store says no by returning it, not by throwing.
    if (!added || !added.success) return refused(`the colony refused the goods: ${(added && added.errorMsg) || "no reason given"}`);
    return { statusCode: 200, body: { ok: true, pinID: pin.pinID } };
  }

  const sessionOf = (characterID) => (seams && typeof seams.findSession === "function" ? seams.findSession(characterID) : null);

  // A refusal the server raised as a user error carries its message key, not words.
  const reasonOf = (error) => (error && (error.msgKey || error.message || (error.args && error.args[0]))) || String(error);

  function formFleet({ body }) {
    const bossID = positive(body && body.bossCharacterID);
    const memberIDs = Array.isArray(body && body.memberCharacterIDs) ? [...new Set(body.memberCharacterIDs.map(positive))] : [];
    if (!bossID || memberIDs.length === 0 || memberIDs.includes(0)) return refused("bossCharacterID and memberCharacterIDs are required.");
    // The server sends no invitation to the inviter, and says so only by returning false.
    if (memberIDs.includes(bossID)) return refused(`the boss ${bossID} cannot be invited to its own fleet`);
    const fleets = serverRequire("services/fleets/fleetRuntime");
    const sessions = new Map([bossID, ...memberIDs].map((id) => [id, sessionOf(id)]));
    const offline = [...sessions].filter(([, session]) => !session).map(([id]) => id);
    if (offline.length) return refused(`not online: ${offline.join(", ")}`);
    const inFleet = [...sessions.keys()].filter((id) => fleets.getFleetForCharacter(id));
    if (inFleet.length) return refused(`already in a fleet: ${inFleet.join(", ")}`);
    const boss = sessions.get(bossID);
    let fleet;
    try {
      fleet = fleets.createFleetRecord(boss);
      fleets.initFleet(boss, fleet.fleetID, {});
      // Invited, not joined: the web client holds a fleet only through the call it made itself to
      // join it, so the page answers the invitation as a player does.
      for (const memberID of memberIDs) {
        if (!fleets.inviteCharacter(boss, fleet.fleetID, memberID, null, null, null)) throw new Error(`no invitation sent to ${memberID}`);
      }
    } catch (error) {
      // A fleet half made is taken down again, or the boss stays in it and the next try is refused.
      if (fleet) {
        try {
          if (fleets.getFleetForCharacter(bossID)) fleets.disbandFleet(boss, fleet.fleetID);
          else fleets.runtimeState.fleets.delete(fleet.fleetID);
        } catch (cleanupError) {
          if (log && log.warn) log.warn(`[AgentBridge] companion fleet ${fleet.fleetID} left standing: ${reasonOf(cleanupError)}`);
        }
      }
      return refused(`the fleet refused: ${reasonOf(error)}`);
    }
    if (log && log.debug) log.debug(`[AgentBridge] companion formed fleet ${fleet.fleetID}: boss ${bossID}, invited ${memberIDs.join(", ")}`);
    return { statusCode: 200, body: { ok: true, fleetID: fleet.fleetID } };
  }

  // Each layer given is left at that fraction of its whole, the others as they are. It is set, so a
  // fraction above the layer's own raises it; it is meant for damage, and /heal is the way back up.
  // Committed as the server commits a repair cycle (localCycleRuntime): stored, told to the
  // pilot at the scene's own time, and shown to the grid.
  function shipHealth({ body }) {
    const characterID = positive(body && body.characterID);
    if (!characterID) return refused("A positive characterID is required.");
    const wanted = {};
    for (const layer of ["shield", "armor", "hull"]) {
      if (body[layer] === undefined) continue;
      const fraction = Number(body[layer]);
      if (!(fraction >= 0 && fraction <= 1)) return refused(`${layer}: a fraction from 0 to 1.`);
      wanted[layer] = fraction;
    }
    if (Object.keys(wanted).length === 0) return refused("Name at least one of shield, armor, hull.");
    if (wanted.hull === 0) return refused("hull: above 0. This sets health; it does not destroy ships.");
    const session = sessionOf(characterID);
    if (!session) return refused(`not online: ${characterID}`);
    const runtime = serverRequire("space/runtime");
    const shipID = positive(session._space && session._space.shipID);
    const scene = shipID ? runtime.getSceneForSession(session) : null;
    const entity = scene ? scene.getEntityByID(shipID) : null;
    if (!entity || entity.kind !== "ship") return refused("That pilot is not in a ship in space.");
    const health = serverRequire("space/runtime/shipHealthState");
    const { normalizeShipConditionState } = serverRequire("services/inventory/itemStore");
    const before = normalizeShipConditionState(entity.conditionState);
    entity.conditionState = normalizeShipConditionState({
      ...before,
      ...(wanted.shield === undefined ? {} : { shieldCharge: wanted.shield }),
      ...(wanted.armor === undefined ? {} : { armorDamage: 1 - wanted.armor }),
      ...(wanted.hull === undefined ? {} : { damage: 1 - wanted.hull }),
    });
    const transition = health.buildShipHealthTransitionResult(entity, before);
    serverRequire("space/runtime/entitySpacePersistence").persistDynamicEntity(entity);
    health.notifyShipHealthAttributesToSession(session, entity, transition, scene.getCurrentSimTimeMs());
    health.broadcastDamageStateChange(scene, entity);
    return { statusCode: 200, body: { ok: true, shipID, layers: transition.data.afterLayers } };
  }

  // The ship's capacitor left at a fraction of its whole, as /heal me capac=1 restores it
  // (shipHealth.js): set on the entity, stored, and told to the pilot at the scene's own time.
  function shipCapacitor({ body }) {
    const characterID = positive(body && body.characterID);
    if (!characterID) return refused("A positive characterID is required.");
    const fraction = Number(body.fraction);
    if (!(fraction >= 0 && fraction <= 1)) return refused("fraction: a number from 0 to 1.");
    const session = sessionOf(characterID);
    if (!session) return refused(`not online: ${characterID}`);
    const runtime = serverRequire("space/runtime");
    const shipID = positive(session._space && session._space.shipID);
    const scene = shipID ? runtime.getSceneForSession(session) : null;
    const entity = scene ? scene.getEntityByID(shipID) : null;
    if (!entity || entity.kind !== "ship") return refused("That pilot is not in a ship in space.");
    const cap = serverRequire("space/runtime/entityCapacitor");
    const previousRatio = cap.getEntityCapacitorRatio(entity);
    const previousAmount = cap.getEntityCapacitorAmount(entity);
    cap.setEntityCapacitorRatio(entity, fraction);
    if (!cap.persistEntityCapacitorRatio(entity)) {
      cap.setEntityCapacitorRatio(entity, previousRatio);
      return refused("The capacitor could not be stored.");
    }
    serverRequire("space/runtime/attributeChangeNotification").notifyCapacitorChangeToSession(
      session, entity, scene.getCurrentSimTimeMs(), previousAmount,
    );
    return { statusCode: 200, body: { ok: true, shipID, ratio: cap.getEntityCapacitorRatio(entity) } };
  }

  // A fitting saved to the pilot's corporation library, through corpFittingMgr.SaveFitting on the
  // pilot's own session, so the server's rules about who may save one still apply. Types go by name,
// or by type ID where a name is not unique (the server knows three types named Bestower).
  function corpFitting({ body }) {
    const characterID = positive(body && body.characterID);
    if (!characterID) return refused("A positive characterID is required.");
    const items = Array.isArray(body.items) ? body.items : [];
    if (!body.name || !body.ship || items.length === 0) return refused("name, ship and items are required.");
    const session = sessionOf(characterID);
    if (!session) return refused(`not online: ${characterID}`);
    const types = serverRequire("services/inventory/itemTypeRegistry");
    const typeOf = (name) => {
      const found = types.resolveItemByName(String(name));
      if (!found.success) throw new Error(`no single item type named ${name}`);
      return Number(found.match.typeID);
    };
    let fitting;
    try {
      fitting = { name: String(body.name), description: "", shipTypeID: typeOf(body.ship),
        fitData: items.map(([name, flag, quantity = 1]) => [typeOf(name), positive(flag), positive(quantity)]) };
    } catch (error) {
      return refused(reasonOf(error));
    }
    const CorpFittingMgr = serverRequire("services/fitting/corpFittingMgrService");
    let fittingID;
    try {
      // An owner of 0 is the session's own corporation, as the fitting window sends it.
      fittingID = new CorpFittingMgr().Handle_SaveFitting([0, fitting], session);
    } catch (error) {
      return refused(`the fitting was refused: ${reasonOf(error)}`);
    }
    const corporationID = positive(session.corpid || session.corporationID);
    return { statusCode: 200, body: { ok: true, fittingID, corporationID, shipTypeID: fitting.shipTypeID } };
  }

  const officeHere = (corporationID, stationID) => Object.values(
    (serverRequire("services/corporation/corporationRuntimeState").getCorporationRuntime(corporationID) || {}).offices || {},
  ).find((office) => positive(office.stationID) === stationID && !office.impounded) || null;
  // The office's ID as GetMyCorporationsOffices hands it to the client, which is where its hangars' goods are.
  const officeIDOf = (office) => positive(office.itemID) || positive(office.officeID);

  // An office for the pilot's corporation at the station the pilot is docked in. The corporation's
  // wallet is paid that much ISK first, then officeManager.RentOffice runs on the pilot's own
  // session, so the role a rent needs and the price are the server's.
  async function corpOffice({ body }) {
    const characterID = positive(body && body.characterID);
    if (!characterID) return refused("A positive characterID is required.");
    const session = sessionOf(characterID);
    if (!session) return refused(`not online: ${characterID}`);
    const corporationID = positive(session.corpid || session.corporationID);
    const stationID = positive(session.stationid || session.stationID);
    if (!corporationID || !stationID) return refused("The pilot must be docked in a station, in a corporation.");
    // The wallet finds a corporation through its saved record, which a corporation made a moment ago
    // (/corpcreate in the same recipe) does not have until the table is next written out.
    // A server that saves only in its own group refuses flushTableSync; there the next group is waited for.
    if (typeof gameStore().flushDurable === "function") await gameStore().flushDurable();
    else gameStore().flushTableSync("corporationRuntime");
    const isk = positive(body.isk);
    if (isk) {
      const wallet = serverRequire("services/corporation/corpWalletState");
      const paid = await wallet.adjustCorporationWalletDivisionBalanceAsync(corporationID, wallet.CORPORATION_WALLET_KEY_START, isk,
        { description: "Gridcheck setup" });
      if (paid && paid.success === false) return refused(`the corporation wallet refused ${isk} ISK: ${paid.errorMsg || "no reason given"}`);
    }
    if (!officeHere(corporationID, stationID)) {
      const OfficeManager = serverRequire("services/corporation/officeManagerService");
      try {
        await new OfficeManager().Handle_RentOffice([], session);
      } catch (error) {
        return refused(`the rent was refused: ${reasonOf(error)}`);
      }
    }
    const office = officeHere(corporationID, stationID);
    if (!office) return refused(`no office was rented for corporation ${corporationID} at ${stationID}`);
    return { statusCode: 200, body: { ok: true, corporationID, stationID, officeID: officeIDOf(office) } };
  }

  // Goods put straight into a division of the pilot's corporation office here, as colonyStock puts
  // goods in a pin: packaged, owned by the corporation. Division n is flag 114 + n (flagCorpSAG1..7).
  function corpStock({ body }) {
    const characterID = positive(body && body.characterID);
    const division = positive(body && body.division);
    const items = Array.isArray(body && body.items) ? body.items : [];
    if (!characterID || !(division >= 1 && division <= 7) || items.length === 0) return refused("characterID, a division from 1 to 7 and items are required.");
    const session = sessionOf(characterID);
    if (!session) return refused(`not online: ${characterID}`);
    const corporationID = positive(session.corpid || session.corporationID);
    const stationID = positive(session.stationid || session.stationID);
    const office = corporationID && stationID ? officeHere(corporationID, stationID) : null;
    if (!office) return refused("The pilot's corporation has no office where the pilot is docked: rent one with corpOffice first.");
    const types = serverRequire("services/inventory/itemTypeRegistry");
    const itemStore = serverRequire("services/inventory/itemStore");
    const placed = [];
    for (const [name, quantity = 1] of items) {
      const found = types.resolveItemByName(String(name));
      if (!found.success) return refused(`no single item type named ${name}`);
      const granted = itemStore.grantItemToOwnerLocation(corporationID, officeIDOf(office), 114 + division, found.match, positive(quantity), { singleton: 0 });
      if (!granted || !granted.success) return refused(`the item store refused ${name}: ${(granted && granted.errorMsg) || "no reason given"}`);
      placed.push(`${positive(quantity)} ${found.match.name}`);
    }
    return { statusCode: 200, body: { ok: true, corporationID, officeID: officeIDOf(office), flag: 114 + division, placed } };
  }

  // Each chunk of the generated ice site around the pilot's ship left with that much ice, through
  // applyMiningDelta, the call a mining cycle makes: the chunk's notices go to the grid, and a chunk
  // left with none is removed, completing the site when it was the last. Generated ice chunks are
  // the site's anchor ID plus one to 99, the anchor being 5_100_000_000_000 + systemID * 10_000, plus 100 for each later site.
  function iceLeave({ body }) {
    const characterID = positive(body && body.characterID);
    const quantity = Math.trunc(Number(body && body.quantity));
    if (!characterID) return refused("A positive characterID is required.");
    if (!(quantity >= 0)) return refused("quantity: the ice each chunk keeps, 0 or more.");
    const session = sessionOf(characterID);
    if (!session) return refused(`not online: ${characterID}`);
    const runtime = serverRequire("space/runtime");
    const shipID = positive(session._space && session._space.shipID);
    const scene = shipID ? runtime.getSceneForSession(session) : null;
    const ship = scene ? scene.getEntityByID(shipID) : null;
    if (!ship || ship.kind !== "ship") return refused("That pilot is not in a ship in space.");
    const mining = serverRequire("services/mining/miningRuntimeState");
    const cache = mining.ensureSceneMiningState(scene);
    const anchorBase = 5_100_000_000_000 + Number(scene.systemID) * 10_000;
    const near = (entity) => entity && entity.position && ship.position &&
      Math.hypot(entity.position.x - ship.position.x, entity.position.y - ship.position.y, entity.position.z - ship.position.z) < 150_000;
    const chunks = [];
    for (const entityID of [...cache.byEntityID.keys()]) {
      const offset = Number(entityID) - anchorBase;
      if (!(offset > 0 && offset < 10_000 && offset % 100 !== 0)) continue;
      const entity = scene.getEntityByID(Number(entityID));
      const state = mining.getMineableState(scene, entityID);
      if (!near(entity) || !state) continue;
      const before = Number(state.remainingQuantity);
      if (before > quantity) {
        const applied = mining.applyMiningDelta(scene, entity, before - quantity, 0, { broadcast: true, nowMs: Date.now() });
        if (!applied || applied.success === false) return refused(`chunk ${entityID} refused: ${(applied && applied.errorMsg) || "no reason given"}`);
      }
      chunks.push({ itemID: Number(entityID), before, after: Math.min(before, quantity) });
    }
    if (chunks.length === 0) return refused("No generated ice chunk is within 150 km of that pilot's ship.");
    return { statusCode: 200, body: { ok: true, systemID: Number(scene.systemID), chunks } };
  }

  // The count of ordinary missions completed for one faction and agent level. The server issues a
  // storyline offer when a completion makes the count a multiple of 16, so 15 puts a pilot one
  // completion short of one. Only the count is written: the completion that follows fills in the rest.
  function storylineCounter({ body }) {
    const characterID = positive(body && body.characterID);
    const factionID = positive(body && body.factionID);
    const level = positive(body && body.level);
    const completed = Math.trunc(Number(body && body.completed));
    if (!characterID || !factionID || !(level >= 1 && level <= 5)) return refused("characterID, factionID and a level from 1 to 5 are required.");
    if (!(completed >= 0)) return refused("completed: the missions already counted, 0 or more.");
    const missions = serverRequire("services/agent/missionRuntimeState");
    const key = missions.getStorylineCounterKey(factionID, level);
    const result = missions.mutateCharacterState(characterID, (characterState) => {
      const progress = missions.normalizeStorylineProgress(characterState.storylineProgress);
      const before = progress.countersByFactionAndLevel[key];
      progress.countersByFactionAndLevel[key] = {
        factionID,
        missionLevel: level,
        completedCount: completed,
        lastMissionSequence: null,
        lastAgentID: null,
        lastSolarSystemID: null,
        lastContentID: null,
        lastMissionTemplateID: "",
        lastCompletedAtFileTime: "",
        lastUpdatedAtMs: Date.now(),
        ...(before && typeof before === "object" ? { lastSolarSystemID: before.lastSolarSystemID ?? null } : {}),
      };
      characterState.storylineProgress = progress;
      return { before: before ? before.completedCount : 0 };
    });
    if (!result || result.success === false) return refused(`the mission state refused the write: ${(result && result.errorMsg) || "no reason given"}`);
    const data = result.data !== undefined ? result.data : result;
    return { statusCode: 200, body: { ok: true, characterID, key, before: data && data.before, completed } };
  }

  return {
    routes: {
      "GET /companion/colonies": colonies,
      "GET /companion/pins": pins,
      "POST /companion/colony/plan": plan,
      "POST /companion/colony/age": age,
      "POST /companion/colony/stock": stock,
      "POST /companion/fleet/form": formFleet,
      "POST /companion/ship/health": shipHealth,
      "POST /companion/ship/capacitor": shipCapacitor,
      "POST /companion/fitting/corp": corpFitting,
      "POST /companion/corp/office": corpOffice,
      "POST /companion/corp/stock": corpStock,
      "POST /companion/ice/leave": iceLeave,
      "POST /companion/storyline/counter": storylineCounter,
    },
  };
}

module.exports = { createCompanionServer };
