"use strict";

const { isDeepStrictEqual } = require("node:util");
const { marshalDecode, getDecodedNumberKind } = require("../gameProtocol/marshal");
const { InventoryItems } = require("./inventoryItems");
const { createGodmaInventoryRows } = require("./godmaInventoryRows");
const { createGodmaNumericValues } = require("./godmaNumericValues");
const { createGodmaNumericEffects, effectLine } = require("./godmaNumericEffects");
const { createGodmaPrimeChannel } = require("./godmaPrimeChannel");
const { createGodmaAttributeGetter } = require("./godmaAttributeGetter");
const { GodmaAttributeDataNotReadyError } = require("./godmaAttributeData");
const { evaluateGodmaCharge, floatDivideRecords, scaleRealRecords } = require("./godmaChargeValue");
const { GodmaTypeNamesNotReadyError } = require("./godmaTypeNames");
const { ClientDogmaStaticAttributesNotReadyError } = require("./clientDogmaStaticAttributes");
const { ClientDogmaStaticTypeDataNotReadyError } = require("./clientDogmaStaticTypeData");
const { createClientDogmaStaticTypeLookup } = require("./clientDogmaStaticTypeLookup");
const { createClientDogmaValueCollections } = require("./clientDogmaValueCollections");
const { ClientDogmaConstructorPrimitiveNotReadyError } = require("./clientDogmaConstructorPrimitives");
const { orderEntries } = require("./py27");
const { decodedFieldRecord } = require("./clientGodmaFreshness");

// The pilot's own ship as dogma has it: the part of the retail client's
// `godma` that the ship's panel reads.
//
// The ship's panel on the retail client (shipHud/activeShipController.py) takes
// its numbers from the godma item for the ship, not from the ballpark:
//
//   capacitor      charge / capacitorCapacity
//   shield         shieldCharge / shieldCapacity
//   armour         (armorHP - armorDamage) / armorHP
//   hull           (hp - damage) / hp
//
// Godma (eve/client/script/environment/godma.py) gets those attributes from
// the dogma location it has bound, in one call, and is then told of each change:
//
//   GetDogmaLM().GetAllInfo(primeCharacter, primeShip, primeStructure)   Prime (2399), ForcePrimeLocation (2369)
//     ProcessAllInfo -> PrimeLocation -> UpdateItem: each item's attributes, and the time they were true at
//   OnModuleAttributeChanges([(tag, ownerID, itemID, attributeID, time, new, old, ...)])   (1342)
//     ApplyAttributeChange (2526)
//   OnMultiEvent([((tag, ...), time), ...])                                              (206)
//     the same changes, bundled with other events of the same moment; the
//     ballpark's updates carry such a bundle too (michelle.DoDestinyUpdate)
//
// Two attributes are not numbers that stay put. The capacitor and the shield
// recharge by themselves, so godma keeps each as (value, when, tau, capacity)
// and works out what it is now whenever it is read (CreateChargedAttribute 1729,
// GetChargeValue 2037).
//
// Which modules are running is godma's too. Each item's row in GetAllInfo
// lists the effects active on it (RefreshItemEffects 1640), and the server
// reports each start and stop:
//
//   OnGodmaShipEffect(itemID, effectID, time, start, active, environment, startTime, duration, repeat, error)   (1441)
//
// A module is running when an effect of the activation, target or area kind is
// active on it; it is overloaded when one of the overload kind is. Being
// online is an effect as well, and is neither.
//
// What is loaded in a module is godma's as well. A charge in a fitted module
// is not an item with an ID of its own: it is a "sublocation", keyed by the
// tuple (shipID, flagID, typeID), and its row in GetAllInfo has no inventory
// row, only attributes, of which `quantity` is how many are loaded. Changes to
// it arrive like any other, under that tuple (godma.py 1351, 1550 on). The scan
// service finds its launcher and the probes in it this way (scanSvc.py 476 to
// 513): the first module of the launcher group that is online, and the
// sublocation at that module's flag.
//
// The ship's own health is read the same way as its capacitor
// (activeShipController.py 92 to 133), and the panel shows each rounded to
// hundredths:
//
//   shield         shieldCharge / shieldCapacity     (it recharges, like the capacitor)
//   armour         (armorHP - armorDamage) / armorHP
//   hull           (hp - damage) / hp
//
// A module's damage is its own `damage` over its `hp` (shipmodulebutton.py
// 192): heat is what does it, and nothing else tells a client.
//
// Which weapons are grouped is dogma's too, though not an attribute. GetAllInfo
// carries the ship's state, (instances, charges by flag, weapon banks, heat),
// and the client makes the third its banks when the ship becomes its own
// (clientDogmaLocation._MakeShipActive, baseDogmaLocation.SetWeaponBanks):
// {masterID: [slaveID, ...]}. After that it is told, or tells itself from the
// answer to its own call:
//
//   OnWeaponBanksChanged(shipID, banks)     the whole set, anew
//   OnWeaponGroupDestroyed(shipID, itemID)  that master's bank is gone
//
// How hot each rack is running is the dogma location's too, and it is the one
// reading the client works out for itself as time passes
// (dogma/attributes/heatAttribute.py). Each of the ship's three heat
// attributes (heatHi, heatMed, heatLow) holds a value and when it was true,
// and at any later moment is
//
//   with nothing heating it    value x e^(-seconds x dissipationRate), and
//                              nothing once that rounds to nothing
//   with heat coming in        cap - cap x k + value x k,
//                              k = e^(-seconds x incomingHeat x heatGenerationMultiplier)
//
// The server sets the value (an attribute change for one of the three,
// clientDogmaLocation.OnModuleAttributeChanges: SetBaseValue, true from the
// moment it arrives). What is coming in is the sum of the
// heatAbsorbtionRateModifier of each module the client has been told is
// heating that rack (OnHeatAdded(heatID, moduleID), OnHeatRemoved). The panel
// shows value / capacity (shipDogmaItem.GetHeatValues). The heat states in
// GetAllInfo's ship state are unpacked by the client and never used.
//
// The heat belongs to the dogma location's ship item, and the client keeps the
// ship item it has for as long as that ship is its current one: asked to make
// it active again after a dock, an undock or a jump, _MakeShipActive sees it
// is the same ship and does nothing. Godma is flushed and primed again each
// time; the racks' heat, and what is heating them, carry on. A change of ship
// unloads the old one and its heat with it.
//
// An item that turns up after the ship was loaded is told of on its own, in
// the same form as its row in GetAllInfo (godma.py 385, 1289):
//
//   OnGodmaPrimeItem(locationID, row)
//
// which is how a charge loaded into an empty module arrives, the probes
// coming back to an empty launcher among them.
//
// A module fitted, moved to another slot or taken out is told of as any item
// that moves is, by its inventory row as it is now:
//
//   OnItemsChanged(items, change, location)   invCache hands each on as
//   OnItemChange(item, change, location)      one item's
//
// Godma takes the ones in a ship it holds and asks the server what dogma has
// of each, ItemGetInfo(itemID), whose answer is the item's row as GetAllInfo
// lists one (godma.OnItemChange 1208, UpdateItem 1629); it does not ask about
// what is in the hold, the drone bay or a fighter tube. The client's dogma
// location then takes the same ones (clientDogmaIM.GodmaItemChanged,
// clientDogmaLocation.OnItemChange): one it did not hold that is now in a slot
// is fitted, one it held that no longer is is unloaded, and one that is in a
// slot still is where its row says. A module newly fitted it puts online
// itself. The asking and the putting online are the transport's (pilots.js).
//
// Only the ship's items are kept here, and only what the panel and the scanner need.

/** dogma attribute IDs (dogma/const.py). */
/** dogma's maxRange: a module's optimal range, in metres. */
const ATTRIBUTE_MAX_RANGE = 54;
const ATTRIBUTE = Object.freeze({
  IS_ONLINE: 2,
  DAMAGE: 3,
  HP: 9,
  CHARGE: 18,
  RECHARGE_RATE: 55,
  SHIELD_CAPACITY: 263,
  SHIELD_CHARGE: 264,
  ARMOR_HP: 265,
  ARMOR_DAMAGE: 266,
  SHIELD_RECHARGE_RATE: 479,
  CAPACITOR_CAPACITY: 482,
  QUANTITY: 805,
});
/**
 * godma's sublocrd: the columns of an inventory row (itemID, typeID, ownerID, locationID, flagID, quantity, groupID,
 * categoryID, customInfo), the itemID a string for the tuple a charge in a module is keyed by.
 */
const SUBLOCATION_COLUMNS = Object.freeze([["itemID", 129], ["typeID", 3], ["ownerID", 3], ["locationID", 20], ["flagID", 2], ["quantity", 3], ["groupID", 3], ["categoryID", 3], ["customInfo", 129]]);
/** const.ixStackSize: the column a change names a stack's size by. */
const IX_STACKSIZE = 9;
/** dogma/const.py heatAttributes: each rack's heat, with its capacity and its dissipation rate; and the family the snapshot names it by. */
const HEAT = new Map([
  [1175, { capacity: 1178, dissipation: 1179, family: "high" }],
  [1176, { capacity: 1199, dissipation: 1196, family: "mid" }],
  [1177, { capacity: 1200, dissipation: 1198, family: "low" }],
]);
const ATTRIBUTE_HEAT_ABSORBTION_RATE_MODIFIER = 1180;
const ATTRIBUTE_HEAT_GENERATION_MULTIPLIER = 1224;
/** The attributes a rack's heat is worked out from, besides the heat itself. */
const HEAT_INPUTS = new Set([ATTRIBUTE_HEAT_ABSORBTION_RATE_MODIFIER, ATTRIBUTE_HEAT_GENERATION_MULTIPLIER, ...[...HEAT.values()].flatMap(({ capacity, dissipation }) => [capacity, dissipation])]);

/**
 * heatAttribute.CalculateHeat: a rack's heat after `timeDiff` milliseconds.
 * Held to the client's own compiled function in test/gamePortDogma.test.js.
 */
function calculateHeat(currentHeat, timeDiff, incomingHeat, dissipationRate, heatGenerationMul, heatCap) {
  if (incomingHeat < 5e-8) {
    const cooled = currentHeat * Math.exp((-timeDiff / 1000) * dissipationRate);
    return Math.round(cooled) <= 0 ? 0 : cooled;
  }
  const kept = Math.exp((-timeDiff / 1000) * incomingHeat * heatGenerationMul);
  return heatCap - heatCap * kept + currentHeat * kept;
}

/** inventorycommon/const.py categoryModule and categorySubSystem. */
const CATEGORY_MODULE = 7;
const CATEGORY_SUBSYSTEM = 32;
/**
 * inventorycommon/const.py, each range by its two ends: a ship's slots (fittingFlags and flagHiddenModifers, which
 * is IsShipFittingFlag), and where a drone or a fighter is kept ready (flagDroneBay, the fighter tubes). An item at
 * any of them is fitted, as clientDogmaLocation.IsFitted has it.
 */
const SLOTS = Object.freeze([[11, 34], [92, 94], [125, 128], [164, 171], [156, 156]]);
const KEPT_READY = Object.freeze([[87, 87], [159, 163]]);
const within = (ranges, flagID) => ranges.some(([first, last]) => flagID >= first && flagID <= last);
const isFittedAt = (flagID) => within(SLOTS, flagID) || within(KEPT_READY, flagID);
/** A flag that is one of a ship's slots (SLOTS): where a module, a rig or a subsystem is fitted. */
const inASlot = (flagID) => typeof flagID === "number" && within(SLOTS, flagID);
/** godma.chargedAttributeTauCaps: a recharging attribute, the attribute that is its recharge time, and the one that is its capacity. */
const CHARGED = new Map([
  [ATTRIBUTE.CHARGE, [ATTRIBUTE.RECHARGE_RATE, ATTRIBUTE.CAPACITOR_CAPACITY]],
  [ATTRIBUTE.SHIELD_CHARGE, [ATTRIBUTE.SHIELD_RECHARGE_RATE, ATTRIBUTE.SHIELD_CAPACITY]],
]);
/** dogma/const.py: the kinds of effect. */
const EFFECT_CATEGORY = Object.freeze({ PASSIVE: 0, ACTIVATION: 1, TARGET: 2, AREA: 3, ONLINE: 4, OVERLOAD: 5 });
const RUNNING = new Set([EFFECT_CATEGORY.ACTIVATION, EFFECT_CATEGORY.TARGET, EFFECT_CATEGORY.AREA]);
/**
 * const.effectOnline. Being online is an effect too, and the static data files it under the same kind as an afterburner's;
 * godma leaves it out by name wherever it asks what is running (PurgeInventories 2459, requiredEffects).
 */
const EFFECT_ONLINE = 16;
/** godma.py 1009-1016: where things are in an effect's environment. */
const ENV_IDX_TARGET = 3;

/** dogma/const.py dgmTauConstant: the clock's units (100 ns) in a millisecond. Recharge times are in milliseconds. */
const DGM_TAU_CONSTANT = 10000;
/** The clock's zero (1601) in the Unix epoch's milliseconds. */
const FILETIME_EPOCH_MS = 11644473600000n;
// EveJS reannounces a launch while updating the drone window shortly after it.
const DRONE_LAUNCH_REPEAT_MS = 3000;

const text = (value) => (Buffer.isBuffer(value) ? value.toString("utf8") : typeof value === "string" ? value : null);
const number = (value) => (typeof value === "bigint" ? Number(value) : typeof value === "number" ? value : null);
/** An item's ID as a key: a number when a number holds it; for a charge in a module, its tuple (ship, flag, type) as "ship/flag/type". */
const key = (value) => {
  if (Array.isArray(value)) return value.map(String).join("/");
  return typeof value === "bigint" && value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= 0n ? Number(value) : value;
};
/** An inventory row's fields by name, however the codec spells the row; null when it is not a row. */
const rowFields = (row) => {
  if (!row || typeof row !== "object") return null;
  if (row.fields && typeof row.fields === "object") return row.fields;
  if (Array.isArray(row.columns) && Array.isArray(row.values)) return Object.fromEntries(row.columns.map((column, index) => [text(column[0]) ?? column[0], row.values[index]]));
  return null;
};
const clock = (value) => (typeof value === "bigint" ? value : typeof value === "number" && Number.isFinite(value) ? BigInt(Math.trunc(value)) : null);
const fieldsOf = (value) => {
  const dict = value && value.type === "object" ? value.args : value;
  return new Map((dict && Array.isArray(dict.entries) ? dict.entries : []).map(([name, entry]) => [text(name) ?? name, entry]));
};
const items = (value) => (Array.isArray(value) ? value : value && Array.isArray(value.items) ? value.items : []);
/** A KeyVal (or a dict) with one field given in place of its own, its name kept as it came; added where it has none. */
const withField = (value, name, given) => {
  const dict = value && value.type === "object" ? value.args : value;
  if (!dict || !Array.isArray(dict.entries)) return value;
  let found = false;
  const entries = dict.entries.map(([field, old]) => {
    if ((text(field) ?? field) !== name) return [field, old];
    found = true;
    return [field, given];
  });
  if (!found) entries.push([name, given]);
  const replaced = { ...dict, entries };
  return value && value.type === "object" ? { ...value, args: replaced } : replaced;
};

/** A reading of the server's clock (100 ns since 1601) from this machine's. */
const filetimeNow = (nowMs = Date.now()) => (BigInt(Math.trunc(nowMs)) + FILETIME_EPOCH_MS) * BigInt(DGM_TAU_CONSTANT);

/**
 * godma.GetChargeValue: what a recharging attribute is at `newTime`, given
 * that it was `oldVal` at `oldTime`. `tau` is the recharge time over five, in
 * milliseconds, and `Ec` the capacity. Times are the clock's (100 ns).
 */
function chargeValue(oldVal, oldTime, tau, Ec, newTime) {
  if (Ec === 0) return 0;
  const sq = Math.sqrt(Math.max(oldVal / Ec, 0));
  const timePassed = Math.min(Number(oldTime - newTime), 0) / DGM_TAU_CONSTANT;
  const exp = Math.exp(timePassed / tau);
  return (1.0 + (sq - 1.0) * exp) ** 2 * Ec;
}

/**
 * `characterID` is whose items these are: a change for anyone else's is
 * refused, as godma refuses it. `now()` reads the clock. `effectCategory(effectID)`
 * says what kind an effect is, from the game's static data; without it no
 * module can be told to be running. Of an item the server says has moved, while
 * its ship is held: `onSlotted({ itemID, typeID, flagID, locationID })` is told
 * of each module in a slot, which godma asks the server about, and `onFitted`
 * of each item newly fitted, after it.
 */
function createPilotDogma({
  characterID = null,
  now = filetimeNow,
  effectCategory = () => null,
  onSlotted = () => {},
  onFitted = () => {},
  // sm.ScatterEvent('OnItemChange', item, change, location), as godma scatters it: (row, change).
  onItemChange = () => {},
  // A type's { groupID, categoryID } (evetypes.GetGroupID, GetCategoryID), or null.
  typeFacts = () => null,
  // ProcessAllInfo's registered numeric inventories; no second binding store.
  registeredLocations = () => [],
  // Native numeric notice metadata needs the actual session, not inferred
  // fitting/attribute membership. Raw recording readers leave this absent.
  sessionState = null,
  onMetadataUnregistered = () => {},
  // Demanded by numeric UpdateItem, independent of the fitted-item projection.
  fetchItemInfo = null,
  // Installed definitions for native numeric named effect rows. Raw recording
  // readers keep their existing summary without claiming native effect state.
  nativeEffectData = null,
  // Installed attribute ID/name identity; raw readers retain their ID cache.
  nativeAttributeData = null,
  nativeTypeAttributes = null,
  nativeClientStaticTypeData = null,
  createNativeClientStaticAttributeData = null,
  createNativeClientStaticEffectData = null,
  createNativeClientStaticGroupData = null,
  createNativeClientStaticLoadData = null,
  createNativeClientClock = null,
  createNativeClientLog = null,
  createNativeClientLogModule = null,
  createNativeClientTaskletTimer = null,
  createNativeClientStaticConstructor = null,
  createNativeClientGodmaHeaders = null,
  createNativeClientPreferences = null,
  nativeTypeNames = null,
  onNumericChargeError = () => {},
  onNumericEffectActivated = () => {},
} = {}) {
  const clientStaticAttributeData = createNativeClientStaticAttributeData ? createNativeClientStaticAttributeData() : null;
  const clientStaticEffectData = createNativeClientStaticEffectData ? createNativeClientStaticEffectData() : null;
  const clientStaticGroupData = createNativeClientStaticGroupData ? createNativeClientStaticGroupData() : null;
  const clientStaticLoadData = createNativeClientStaticLoadData ? createNativeClientStaticLoadData({ groupData: clientStaticGroupData, definitionData: clientStaticAttributeData, typeData: nativeClientStaticTypeData }) : null;
  let clientClock = null, pendingClientClock = null;
  let clientLog = null, pendingClientLog = null;
  let clientLogModule = null, pendingClientLogModule = null;
  let clientTaskletTimer = null, pendingClientTaskletTimer = null;
  let clientStaticConstructor = null, pendingClientStaticConstructor = null;
  let clientPreferences = null, pendingClientPreferences = null;
  let godmaHeaders = null, pendingGodmaHeaders = null;
  let nativeFreshness = null, pendingNativeFreshness = null;
  let nativeInventoryRows = null;
  let nativeEffectRows = null;
  let nativeDefaultGetter = null, pendingNativeDefaultGetter = null;
  function initializeNativeDefaultGetter() {
    return pendingNativeDefaultGetter ??= initializeNativeGodmaHeaders().then(owner => owner.prepareTypeWrappers()).then(owner => {
      nativeDefaultGetter = owner; return owner;
    });
  }
  let nativeChargeMappings = null, pendingNativeChargeMappings = null;
  let nativeNumericValues = null, pendingNativeNumericValues = null;
  function initializeNativeNumericValues() {
    return pendingNativeNumericValues ??= initializeNativeGodmaHeaders().then(owner => owner.prepareNumericValues()).then(owner => {
      nativeNumericValues = owner; return owner;
    });
  }
  function initializeNativeChargeMappings() {
    return pendingNativeChargeMappings ??= initializeNativeGodmaHeaders().then(owner => owner.prepareChargeMappings()).then(owner => {
      nativeChargeMappings = owner; return owner;
    });
  }
  function initializeNativeFreshness() {
    if (!createNativeClientGodmaHeaders) return Promise.resolve(null);
    if (nativeFreshness) return Promise.resolve(nativeFreshness);
    return pendingNativeFreshness ??= initializeNativeGodmaHeaders().then(owner => Promise.all([owner.prepareFreshness(), owner.prepareInventoryRows(), owner.prepareEffectRows()])).then(([freshness, rows, effects]) => {
      nativeInventoryRows = rows; nativeEffectRows = effects; nativeFreshness = freshness; return freshness;
    });
  }
  function withFreshness(work) {
    if (createNativeClientGodmaHeaders && !nativeFreshness) return initializeNativeFreshness().then(() => work(nativeFreshness.captureWarm()));
    return work(nativeFreshness?.captureWarm() ?? null);
  }
  function initializeNativeGodmaHeaders() {
    if (godmaHeaders !== null) return Promise.resolve(godmaHeaders);
    if (pendingGodmaHeaders !== null) return pendingGodmaHeaders;
    if (typeof createNativeClientGodmaHeaders !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("original Godma header properties");
    pendingGodmaHeaders = Promise.resolve().then(createNativeClientGodmaHeaders).then(owner => {
      if (!owner?.instance || typeof owner.read !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("original Godma header owner");
      godmaHeaders = owner; return owner;
    });
    return pendingGodmaHeaders; // Preserve a failed native constructor prefix.
  }
  function initializeNativeClientPreferences() {
    if (clientPreferences !== null) return Promise.resolve(clientPreferences);
    if (pendingClientPreferences !== null) return pendingClientPreferences;
    if (typeof createNativeClientPreferences !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("installed client preference owner");
    const reading = Promise.resolve().then(createNativeClientPreferences).then(preferences => {
      if (!preferences || typeof preferences.GetValue !== "function" || !preferences.handler) throw new ClientDogmaConstructorPrimitiveNotReadyError("actual installed preference owner");
      clientPreferences = preferences;
      return preferences;
    });
    pendingClientPreferences = reading;
    const forget = () => { if (pendingClientPreferences === reading) pendingClientPreferences = null; };
    reading.then(forget, forget); return reading;
  }
  function initializeNativeClientLog() {
    if (clientLog !== null) return Promise.resolve(clientLog);
    if (pendingClientLog !== null) return pendingClientLog;
    if (typeof createNativeClientLog !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("native client log backend");
    const reading = Promise.resolve().then(createNativeClientLog).then(log => {
      if (!log || typeof log.domain?.createChannel !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("native client log backend");
      clientLog = log;
      return log;
    });
    pendingClientLog = reading;
    const forget = () => { if (pendingClientLog === reading) pendingClientLog = null; };
    reading.then(forget, forget); return reading;
  }
  function initializeNativeClientLogModule() {
    if (clientLogModule !== null) return Promise.resolve(clientLogModule);
    if (pendingClientLogModule !== null) return pendingClientLogModule;
    if (typeof createNativeClientLogModule !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("installed client logmodule namespace");
    const reading = initializeNativeClientLog().then(log => createNativeClientLogModule({ log })).then(owner => {
      if (!owner || typeof owner.GetChannel !== "function" || !owner.module) throw new ClientDogmaConstructorPrimitiveNotReadyError("actual installed logmodule namespace");
      clientLogModule = owner;
      return owner;
    });
    pendingClientLogModule = reading;
    const forget = () => { if (pendingClientLogModule === reading) pendingClientLogModule = null; };
    reading.then(forget, forget); return reading;
  }
  function initializeNativeClientTaskletTimer() {
    if (clientTaskletTimer !== null) return Promise.resolve(clientTaskletTimer);
    if (pendingClientTaskletTimer !== null) return pendingClientTaskletTimer;
    if (typeof createNativeClientTaskletTimer !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("real inactive client tasklet timer");
    const reading = Promise.all([initializeNativeClientClock(), initializeNativeClientLog()])
      .then(([clock, log]) => createNativeClientTaskletTimer({ clock, log }))
      .then(owner => {
        if (!owner || !owner.Timer || !owner.backend || typeof owner.timesliceReset !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("actual native inactive tasklet timer");
        clientTaskletTimer = owner;
        return owner;
      });
    pendingClientTaskletTimer = reading;
    const forget = () => { if (pendingClientTaskletTimer === reading) pendingClientTaskletTimer = null; };
    reading.then(forget, forget); return reading;
  }
  function initializeNativeClientStaticConstructor() {
    if (clientStaticConstructor !== null) return Promise.resolve(clientStaticConstructor);
    if (pendingClientStaticConstructor !== null) return pendingClientStaticConstructor;
    if (typeof createNativeClientStaticConstructor !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static constructor types");
    const reading = Promise.all([initializeNativeClientClock(), initializeNativeClientLogModule(), initializeNativeClientPreferences(), initializeNativeClientTaskletTimer()])
      .then(([clock, logging, preferences, taskletTimer]) => createNativeClientStaticConstructor({ clock, logging, preferences, taskletTimer }))
      .then(owner => {
        if (!owner || typeof owner.create !== "function" || !owner.types) throw new ClientDogmaConstructorPrimitiveNotReadyError("actual installed static constructor types");
        clientStaticConstructor = owner;
        return owner;
      });
    pendingClientStaticConstructor = reading;
    const forget = () => { if (pendingClientStaticConstructor === reading) pendingClientStaticConstructor = null; };
    reading.then(forget, forget); return reading;
  }
  function initializeNativeClientClock() {
    if (clientClock !== null) return Promise.resolve(clientClock);
    if (pendingClientClock !== null) return pendingClientClock;
    if (typeof createNativeClientClock !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("native Windows wallclock");
    const reading = Promise.resolve().then(createNativeClientClock).then(clock => {
      if (!clock || typeof clock.getWallclockTimeNow !== "function" || typeof clock.rebaseWallclock !== "function") throw new ClientDogmaConstructorPrimitiveNotReadyError("native adaptive wallclock");
      clientClock = clock;
      return clock;
    });
    pendingClientClock = reading;
    const forget = () => { if (pendingClientClock === reading) pendingClientClock = null; };
    reading.then(forget, forget); return reading;
  }
  // One pilot's local lookup prerequisite. Creating this facade is not native
  // service Run/LoadTypeAttributes, service acquisition or IM publication.
  const clientStaticTypeLookup = nativeClientStaticTypeData ? createClientDogmaStaticTypeLookup({
    ...nativeClientStaticTypeData,
    valueCollections: createClientDogmaValueCollections(),
    // This installed-input adapter emits explicit readiness/type/field errors,
    // never native KeyError. Do not infer Python classes from JS error names.
    errorPolicy: { isKeyError: () => false },
  }) : null;
  /** itemID -> Map(attributeID -> value). */
  const attributes = new Map();
  /** itemID -> Map(attributeID -> [value, time, tau, capacity]). */
  const charged = new Map();
  // Raw recording readers alone retain the legacy projection. Configured
  // pilots have NO second populated timestamp store beside the native dict.
  const lastChange = createNativeClientGodmaHeaders ? null : new Map();
  function isRelevant(scope, item, attribute, wallclock) {
    if (scope) return scope.relevant(item, attribute, wallclock);
    const stamp = clock(wallclock.value), last = lastChange.get(`${key(item.value)}:${number(attribute.value)}`);
    return !stamp || last === undefined || last <= stamp;
  }
  const numericValues = createGodmaNumericValues({
    fieldsOf, number, clock, now, chargeValue, chargedPairs: CHARGED, lastChange, isRelevant,
    numberKind: getDecodedNumberKind,
    nativeStore: createNativeClientGodmaHeaders ? {
      get: () => nativeNumericValues,
      capture: () => {
        if (!nativeFreshness) throw new Error("Original numeric storage requires a prepared manager capture.");
        return nativeFreshness.captureWarm();
      },
    } : null,
    ...(nativeAttributeData ? {
      attributeKey: id => nativeAttributeData.name(id),
      readAttribute: (itemID, attributeID, scope) => nativeAttributeRecord(itemID, attributeID, undefined, scope).value,
      readAttributeRecord: (itemID, name, scope) => nativeAttributeRecord(itemID, nativeAttributeData.definitionByName(name).attributeID, undefined, scope),
      evaluateCharge: evaluateGodmaCharge,
      floatDivide: floatDivideRecords,
      scaleReal: scaleRealRecords,
      // Blue Marshal.ReadObjectDict1330-1345 inserts into a new Python dict;
      // RefreshItemAttributes iterates that receiving table, not wire order.
      attributeEntries: entries => orderEntries(entries.map(([id, value, kind, idKind]) => [number(id), value, kind, idKind])),
    } : {}),
  });
  const numericEffects = nativeEffectData ? createGodmaNumericEffects({ data: nativeEffectData, fieldsOf, number, key, onActivated: onNumericEffectActivated,
    nativeStore: createNativeClientGodmaHeaders ? { get: () => nativeEffectRows, capture: () => nativeFreshness.captureWarm() } : null,
  }) : null;
  const primeChannel = createGodmaPrimeChannel();
  const withAttributes = (work, captured) => {
    const run = scope => {
      if (createNativeClientGodmaHeaders && !nativeAttributeData) throw new GodmaAttributeDataNotReadyError("Native charge mappings require installed numeric attribute definitions.");
      const apply = () => {
        scope?.assertCurrent();
        return work(scope, nativeChargeMappings ? nativeChargeMappings.forManager(scope.manager) : null);
      };
      const pending = [];
      if (nativeAttributeData && !nativeAttributeData.isReady()) pending.push(nativeAttributeData.ready());
      if (createNativeClientGodmaHeaders && !nativeChargeMappings) pending.push(initializeNativeChargeMappings());
      if (createNativeClientGodmaHeaders && !nativeNumericValues) pending.push(initializeNativeNumericValues());
      if (createNativeClientGodmaHeaders && !nativeDefaultGetter) pending.push(initializeNativeDefaultGetter());
      return pending.length ? Promise.all(pending).then(apply) : apply();
    };
    return captured === undefined ? withFreshness(run) : run(captured);
  };
  /** itemID -> Map(effectID -> { isActive, startTime, duration, repeat, targetID }). */
  const effects = new Map();
  const nativeEffectItem = itemID => createNativeClientGodmaHeaders && !Array.isArray(itemID) && (Number.isSafeInteger(key(itemID)) || typeof key(itemID) === "bigint");
  function rememberEffectEnvironments(itemID, listed, merge) {
    if (!nativeEffectItem(itemID)) return;
    const held = new Map(merge ? effects.get(key(itemID)) ?? [] : []);
    for (const [effectID, encoded] of listed?.entries ?? []) {
      const line = effectLine(encoded);
      if (line) held.set(number(effectID), { environment: line.slice(0, 7) });
    }
    effects.set(key(itemID), held);
  }
  // Configured numeric entries in effects retain ONLY environment projection
  // data, never a second active/timing authority. All row fields come from the
  // original manager; raw/tuple readers keep their existing separate domain.
  function effectNow(itemID, effectID) {
    if (!nativeEffectItem(itemID)) return effects.get(key(itemID))?.get(effectID) ?? null;
    const row = numericEffects?.byID(itemID, effectID);
    if (!row) return null;
    const environment = effects.get(key(itemID))?.get(Number(effectID))?.environment;
    const line = environment ? [...environment, row.startTime, row.duration, row.repeat] : null;
    if (line) line[ENV_IDX_TARGET] = row.targetID;
    return { ...row, line };
  }
  /** item key -> { typeID, groupID, categoryID, flagID, locationID }: what each held item is and where. A charge in a module has no group. */
  const identity = new Map();
  /** item key -> { itemID, row }: each held item's GET-INFO row as GetAllInfo, OnGodmaPrimeItem or ItemGetInfo last gave it. */
  const rows = new Map();
  // One completed refresh per item can satisfy one repeated launch notice.
  const droneLaunchReads = new Map();
  // Numeric backing metadata is independent of refreshed GET-INFO rows and of
  // clientDogmaLocation loaded nodes. GetItem's fresh wrapper is not stored here.
  const primeInventory = createGodmaInventoryRows({ rowFields, registeredLocations,
    nativeStore: createNativeClientGodmaHeaders ? {
      get: () => nativeInventoryRows,
      capture: () => {
        if (!nativeFreshness) throw new Error("Original inventory storage requires a prepared manager capture.");
        return nativeFreshness.captureWarm();
      },
    } : null,
  });
  const nativeAttributeGetter = nativeAttributeData ? createGodmaAttributeGetter({
    data: nativeAttributeData,
    cacheRecord: (itemID, attributeID, at, scope) => numericValues.record(itemID, attributeID, at, scope),
    inventoryItem: (itemID, scope) => primeInventory.get(itemID, scope),
    defaultRecord: createNativeClientGodmaHeaders ? (itemID, attributeID, scope) => numericValues.defaultRecord(itemID, attributeID, scope) : null,
    typeFacts: typeID => typeFacts(number(typeID)),
    fieldsOf: row => new Map(Object.entries(rowFields(row) ?? {})),
    typeName: typeID => {
      if (!nativeTypeNames) throw new GodmaTypeNamesNotReadyError();
      return nativeTypeNames.name(typeID);
    },
    logException: onNumericChargeError,
  }) : null;
  function nativeAttributeRecord(itemID, attributeID, at, scope) {
    if (!nativeAttributeGetter) throw new GodmaAttributeDataNotReadyError("Native numeric getter requires installed attribute definitions.");
    const captured = scope ?? nativeFreshness?.captureWarm();
    return nativeAttributeGetter.record(key(itemID), attributeID, at, captured);
  }
  /** ship key -> Map(masterID -> Set(slaveID)): baseDogmaLocation.slaveModulesByMasterModule. */
  const banks = new Map();
  /** item key -> Map(heatID -> { value, at, sources: Set(moduleID) }): the item's HeatAttributes. */
  const heat = new Map();
  /** godma's `session.charid in self.invByID`: whether a priming has brought the character. */
  let characterPrimed = false;
  /**
   * The brain the client's dogma location holds (clientDogmaLocation.brain): (version, charEffects, shipEffects,
   * structureEffects), what the pilot's skills and implants do, as the server worked it out. Null until a priming
   * brings it.
   */
  let brain = null;

  /** godma.GetAttribute. */
  function attribute(itemID, attributeID, at = now()) {
    const id = key(itemID);
    if (nativeNumericValues && (Number.isSafeInteger(id) || typeof id === "bigint") && numericValues.has(id)) {
      // Existing HUD/GET-INFO readers are projections of the canonical store,
      // including original native charge evaluation, never a second simulator.
      return number(numericValues.value(id, attributeID, at));
    }
    const recharging = charged.get(id)?.get(attributeID);
    if (recharging) return chargeValue(...recharging, at);
    return attributes.get(id)?.get(attributeID) ?? null;
  }

  /** Every attribute held of an item, each as it is now (godma.GetAttribute of each), in the order the item's row gave them. */
  function attributesOf(itemID, at = now()) {
    const held = attributes.get(key(itemID));
    return held ? [...held.keys()].map((attributeID) => [attributeID, attribute(itemID, attributeID, at)]) : [];
  }

  /** godma.CreateChargedAttribute. */
  function createCharged(id, attributeID, value, time) {
    const [tau, cap] = CHARGED.get(attributeID);
    if (!charged.has(id)) charged.set(id, new Map());
    charged.get(id).set(attributeID, [value, time, attribute(id, tau, time) / 5.0, attribute(id, cap, time)]);
  }

  /** godma.UpdateAttribute: an item's attributes, all at once, true at `time`. */
  function updateAttributes(itemID, values, time, freshness = null) {
    const id = key(itemID);
    attributes.set(id, values);
    charged.delete(id);
    if (nativeNumericValues && (Number.isSafeInteger(id) || typeof id === "bigint") && numericValues.has(id, freshness)) return;
    for (const attributeID of values.keys()) {
      if (!CHARGED.has(attributeID)) continue;
      const [tau, cap] = CHARGED.get(attributeID);
      if (values.get(tau) && values.get(cap)) createCharged(id, attributeID, values.get(attributeID), time);
    }
  }

  /**
   * godma.RefreshItemAttributes(itemID, info, doUpdate=True) (1686): the attributes `info` lists, laid over what is
   * held of the item. (The client leaves one be where it has taken a later change of it already; godma here is
   * flushed before it is primed, and has taken none.)
   */
  function refreshAttributes(itemID, info, freshness = null) {
    const fields = fieldsOf(info);
    const given = fields.get("attributes");
    if (!given || !Array.isArray(given.entries)) return;
    const values = new Map(attributes.get(key(itemID)) ?? []);
    for (const [attributeID, value] of given.entries) values.set(number(attributeID), number(nativeNumericValues && freshness
      ? numericValues.scalarRecord(key(itemID), number(attributeID), freshness)?.value : value));
    updateAttributes(itemID, values, clock(fields.get("time")) ?? now(), freshness);
  }

  /**
   * Synchronous attribute/effect reader for retained recording consumers.
   * Production priming uses processAllInfo for native admission and bindings;
   * this raw reader does not model UpdateItem metadata or inventory guards.
   */
  function loadAllInfo(allInfo) {
    const all = fieldsOf(allInfo);
    const shipInfo = all.get("shipInfo");
    const held = [];
    for (const [itemID, row] of shipInfo && Array.isArray(shipInfo.entries) ? shipInfo.entries : []) {
      loadRow(itemID, row);
      held.push(key(itemID));
    }
    // 2443: the character's own items, the first of charInfo's two. (The second is the brain, which the client's
    // dogma location works the character's values out of. Here each value held is the server's own, as the row
    // gave it and as its notices change it.)
    const characters = items(all.get("charInfo"))[0];
    for (const [itemID, row] of characters && Array.isArray(characters.entries) ? characters.entries : []) {
      loadRow(itemID, row);
      held.push(key(itemID));
    }
    // 2443: `if allInfo.charInfo`, and the character's inventory is primed. An answer with none of it (an empty
    // one, as Tranquility's and this server's are to a later priming in space) primes nothing of the character.
    if (items(all.get("charInfo")).length > 0) characterPrimed = true;
    return finishAllInfo(all, held);
  }

  /** Post-ProcessAllInfo state retained by the existing godma attribute/effect reader. */
  function finishAllInfo(all, held, freshness = null) {
    // 2427 to 2430: the brain, charInfo's second, given to the client's dogma location when it is made
    // (clientDogmaIM.GetDogmaLocation: once, so a later priming's is not taken), its version -1
    // (clientDogmaLocation.__init__: `initialBrain = (-1,) + charBrain[1:]`) so that any update the server sends
    // after it is taken.
    const charBrain = items(all.get("charInfo"))[1];
    if (brain === null && Array.isArray(charBrain) && charBrain.length >= 4) brain = [-1, ...charBrain.slice(1)];
    // 2446: the character's attributes the ship changes, laid over what is held of the character.
    if (characterID !== null) refreshAttributes(characterID, all.get("shipModifiedCharAttribs"), freshness);
    // The ship item the client has is kept when that ship is loaded again; any other was unloaded, and its
    // heat with it. A module that is no longer among the ship's items heats nothing.
    for (const [id, racks] of [...heat]) {
      if (!held.includes(id)) heat.delete(id);
      else for (const state of racks.values()) for (const moduleID of [...state.sources]) if (!held.includes(moduleID)) state.sources.delete(moduleID);
    }
    // clientDogmaLocation._MakeShipActive: the ship's state is (instances, charges by flag, weapon banks, heat),
    // and the third is the active ship's banks.
    const shipState = all.get("shipState");
    const activeShip = all.get("activeShipID");
    if (Array.isArray(shipState) && shipState.length >= 3 && activeShip !== undefined && activeShip !== null) setWeaponBanks(activeShip, shipState[2]);
    return held;
  }

  /**
   * ProcessAllInfo2435-2448 / PrimeLocation2380-2397: update each location BEFORE its passive inventory registration.
   * The caller owns invByID reuse/force and lifetime, and invokes updateRows only when that location is new/forced.
   * This does not fill inventory.cachedItems/listed or initialize clientDogmaLocation registration/effects.
   */
  async function processAllInfo(allInfo, { shipID, structureID, solarSystemID, stationID, primeLocation }) {
    const preparedFreshness = withFreshness(scope => scope);
    const freshness = preparedFreshness && typeof preparedFreshness.then === "function" ? await preparedFreshness : preparedFreshness;
    freshness?.assertCurrent();
    const all = fieldsOf(allInfo), held = [];
    const nonempty = value => Boolean(value && Array.isArray(value.entries) && value.entries.length);
    async function location(itemID, contents, locationID, priority, force = false) {
      await primeLocation({ itemID, locationID, priority, force }, async () => {
        // The receiving Python dictionary's table order, followed by PrimeLocation's stable priority moves.
        const table = new InventoryItems();
        for (const [id, row] of contents && Array.isArray(contents.entries) ? contents.entries : []) table.set(key(id), { id, row });
        const keys = [...table.values()].map(({ id }) => key(id));
        for (const id of [...priority].reverse()) {
          const at = keys.indexOf(key(id));
          if (at >= 0) keys.unshift(...keys.splice(at, 1));
        }
        for (const id of keys) {
          const entry = table.get(id);
          freshness?.assertCurrent();
          const updated = await updatePrimeRow(entry.id, entry.row, freshness);
          if (updated !== null) held.push(updated);
        }
      });
    }
    const structure = all.get("structureInfo"), ship = all.get("shipInfo"), character = items(all.get("charInfo"));
    if (nonempty(structure)) await location(structureID, structure, solarSystemID, [structureID, shipID, characterID]);
    if (nonempty(ship)) await location(shipID, ship, solarSystemID ?? stationID, [shipID, characterID], shipID === structureID);
    if (character.length > 0) {
      await location(characterID, character[0], shipID, [characterID]);
      characterPrimed = true;
    }
    freshness?.assertCurrent();
    const modified = all.get("shipModifiedCharAttribs");
    if (freshness && characterID !== null && modified && (modified.type !== "dict" || modified.entries.length)) {
      await withAttributes((scope, mappings) => numericValues.refresh(characterID, modified, true, scope,
        { native: scope.character() }, mappings), freshness);
      freshness.assertCurrent();
    }
    return finishAllInfo(all, held, freshness);
  }

  /** Numeric UpdateItem1553-1657 within ProcessAllInfo only. The tuple path
   * remains the existing sublocation reader, not numeric invitems readiness. */
  function updatePrimeRow(dictionaryID, row, freshness) {
    const fields = fieldsOf(row);
    if (!fields.has("itemID")) throw new TypeError("Godma GET-INFO row is missing itemID.");
    const invItem = fields.get("invItem"), inventory = rowFields(invItem);
    if (Array.isArray(fields.get("itemID")) || Array.isArray(inventory?.itemID)) {
      loadRow(fields.get("itemID") ?? dictionaryID, row);
      return key(fields.get("itemID") ?? dictionaryID);
    }
    const inventoryID = key(inventory?.itemID);
    const launchRead = droneLaunchReads.get(inventoryID);
    droneLaunchReads.delete(inventoryID);
    const updated = primeInventory.update(invItem, freshness);
    if (!updated.accepted) return primeInventory.has(updated.itemID, freshness) ? updated.itemID : null;
    const primeAt = clock(fields.get("wallclockTime"));
    // EveJS can prime the same in-space row before its launch read replies.
    // Keep that read eligible only if its reply is newer than this prime.
    if (launchRead && !launchRead.complete && primeAt !== null &&
        text(fields.get("description")) === "drone" &&
        isDeepStrictEqual(launchRead.transition.fields, inventory)) {
      if (launchRead.primeAt === null || primeAt > launchRead.primeAt) launchRead.primeAt = primeAt;
      droneLaunchReads.set(inventoryID, launchRead);
    }
    const id = updated.itemID;
    const rawItem = decodedFieldRecord(invItem, "itemID");
    identity.set(id, { typeID: number(inventory.typeID), groupID: number(inventory.groupID), categoryID: number(inventory.categoryID), flagID: number(inventory.flagID), locationID: key(inventory.locationID) });
    if (updated.refresh) {
      return withAttributes((scope, mappings) => {
        numericValues.refresh(id, row, updated.doUpdate, scope, rawItem, mappings);
        if (numericEffects) return numericEffects.refresh(inventory.itemID, number(inventory.typeID), row, updated.doUpdate, {
          scope, item: rawItem, type: decodedFieldRecord(invItem, "typeID"),
          onPublished: () => rememberEffectEnvironments(inventory.itemID, fields.get("activeEffects"), updated.doUpdate),
        }).then(() => {
          scope?.assertCurrent();
          loadRow(id, row, { mergeAttributes: updated.doUpdate, nativeAttributes: true, freshness: scope, rawItem });
          return id;
        });
        loadRow(id, row, { mergeAttributes: updated.doUpdate, nativeAttributes: true, freshness: scope, rawItem });
        return id;
      }, freshness);
    }
    return id;
  }

  /** baseDogmaLocation.SetWeaponBanks: a ship's banks, replacing what was held. {masterID: [slaveID, ...]}, or nothing. */
  function setWeaponBanks(shipID, data) {
    const held = new Map();
    for (const [masterID, slaves] of data && Array.isArray(data.entries) ? data.entries : []) {
      const master = key(masterID);
      if (!held.has(master)) held.set(master, new Set());
      for (const slaveID of items(slaves)) held.get(master).add(key(slaveID));
    }
    banks.set(key(shipID), held);
  }

  /** clientDogmaLocation.UngroupModule, once the server has answered with the slave it took out: a bank left empty is gone. */
  function unlinkModule(shipID, masterID, slaveID) {
    const held = banks.get(key(shipID));
    const slaves = held ? held.get(key(masterID)) : null;
    if (!slaves) return;
    slaves.delete(key(slaveID));
    if (slaves.size === 0) held.delete(key(masterID));
  }

  /** What is heating one of an item's racks: the sum of its sources' heatAbsorbtionRateModifier. */
  const incomingHeat = (state, at) => [...state.sources].reduce((sum, moduleID) => sum + (attribute(moduleID, ATTRIBUTE_HEAT_ABSORBTION_RATE_MODIFIER, at) ?? 0), 0);

  /** HeatAttribute.Update: bring a rack's heat to the moment `at`. */
  function updateHeat(id, heatID, at) {
    const state = heat.get(id)?.get(heatID);
    if (!state) return null;
    const { capacity, dissipation } = HEAT.get(heatID);
    const elapsed = Number(at - state.at) / DGM_TAU_CONSTANT;
    state.value = calculateHeat(state.value, elapsed, incomingHeat(state, at), attribute(id, dissipation, at) ?? 0, attribute(id, ATTRIBUTE_HEAT_GENERATION_MULTIPLIER, at) ?? 0, attribute(id, capacity, at) ?? 0);
    state.at = at;
    return state;
  }

  /**
   * Something a rack's heat is worked out from is about to change on this item: bring to `at` the racks it
   * enters, a ship's own three or the ones a module is heating. The client's gauges have them there already,
   * so what went before the change is reckoned by what was true before it.
   */
  function settleHeat(id, at) {
    const shipID = heat.has(id) ? id : identity.get(id)?.locationID;
    for (const [heatID, state] of heat.get(shipID) ?? []) if (shipID === id || state.sources.has(id)) updateHeat(shipID, heatID, at);
  }

  /** Existing attribute/effect reader. ProcessAllInfo performs numeric UpdateItem
   * admission first; legacy notice readers have their own narrower lifetime. */
  function loadRow(itemID, row, { mergeAttributes = false, nativeAttributes = false, freshness = null, rawItem = { value: itemID } } = {}) {
    rows.set(key(itemID), { itemID, row });
    const fields = fieldsOf(row);
    const values = new Map(mergeAttributes ? attributes.get(key(itemID)) ?? [] : []);
    const given = fields.get("attributes");
    if (nativeAttributes && (!fields.has("time") || !fields.has("wallclockTime") || !given || !Array.isArray(given.entries))) {
      throw new TypeError("Godma attribute refresh requires time, wallclockTime and an attribute dictionary.");
    }
    const wallclock = decodedFieldRecord(row, "wallclockTime");
    for (const pair of given && Array.isArray(given.entries) ? given.entries : []) {
      const [attributeID, value] = pair, id = number(attributeID);
      if (nativeAttributes && !isRelevant(freshness, rawItem, { value: attributeID, kind: getDecodedNumberKind(pair, 0) }, wallclock)) continue;
      values.set(id, number(nativeAttributes && nativeNumericValues && !Array.isArray(itemID)
        ? numericValues.scalarRecord(key(itemID), id, freshness)?.value : value));
    }
    updateAttributes(itemID, values, clock(fields.get("time")) ?? now(), freshness);
    // HeatAttribute.__init__, for an item that has racks to heat and is not held already: what the row says of
    // each, no more than its capacity, true from now, with nothing coming in.
    if (!heat.has(key(itemID)) && [...HEAT.values()].some(({ capacity }) => values.has(capacity))) {
      const racks = new Map();
      for (const [heatID, { capacity }] of HEAT) racks.set(heatID, { value: Math.min(values.get(capacity) ?? 0, values.get(heatID) ?? 0), at: now(), sources: new Set() });
      heat.set(key(itemID), racks);
    }
    // What the item is: its inventory row, or for a charge in a module the tuple it is keyed by.
    const inventory = rowFields(fields.get("invItem"));
    if (Array.isArray(itemID)) {
      identity.set(key(itemID), { typeID: number(itemID[2]), groupID: null, categoryID: null, flagID: number(itemID[1]), locationID: key(itemID[0]) });
    } else if (inventory) {
      identity.set(key(itemID), { typeID: number(inventory.typeID), groupID: number(inventory.groupID), categoryID: number(inventory.categoryID), flagID: number(inventory.flagID), locationID: key(inventory.locationID) });
    }
    // godma.RefreshItemEffects: the effects active on the item, each with when it began, how long a cycle is and how many are left.
    const active = new Map(nativeEffectItem(itemID) && mergeAttributes ? effects.get(key(itemID)) ?? [] : []);
    const listed = fields.get("activeEffects");
    for (const [effectID, encoded] of listed && Array.isArray(listed.entries) ? listed.entries : []) {
      const line = effectLine(encoded);
      if (!line) continue;
      active.set(number(effectID), nativeEffectItem(itemID) ? { environment: line.slice(0, 7) }
        : { isActive: true, startTime: clock(line[7]), duration: number(line[8]), repeat: number(line[9]), targetID: line[ENV_IDX_TARGET] ?? null, line });
    }
    effects.set(key(itemID), active);
  }

  /** Numeric StateManager.OnGodmaPrimeItem creates a cold location bucket.
   * Tuple state and the service wrapper's local inventory event are separate. */
  function primeItem(args) {
    return withFreshness(freshness => {
    const [locationID, row] = args;
    const itemID = fieldsOf(row).get("itemID");
    if (itemID === undefined || itemID === null) return false;
    if (!Array.isArray(itemID)) {
      // StateManager.OnGodmaPrimeItem1289 creates the bucket even when
      // UpdateItem will reject the row. It does not bind an inventory.
      primeInventory.ensureLocation(locationID, freshness);
      const updated = updatePrimeRow(itemID, row, freshness);
      if (updated && typeof updated.then === "function") return updated.then(() => true);
      return true;
    }
    // The existing tuple reader remains separate from numeric metadata and
    // the service wrapper's DBRow/OnItemChange emission.
    if (!attributes.has(key(locationID))) return false;
    loadRow(itemID, row);
    return true;
    });
  }

  function numericMetadataChanged(row, change, freshness = null, refreshOnLaunch = false) {
    const fields = rowFields(row);
    if (!sessionState || Array.isArray(fields?.itemID)) return;
    const id = key(fields?.itemID);
    const previous = droneLaunchReads.get(id);
    droneLaunchReads.delete(id);
    const session = sessionState();
    const changes = new Map((change?.entries ?? []).map(([index, value]) => [number(index), value]));
    // Metadata first. processItemChange executes demanded RPC/value refresh;
    // the raw synchronous reader only follows backing metadata. Native effect
    // rows, charge-type invalidation and scatter delivery remain separate.
    const result = primeInventory.notice(row, changes, session, freshness);
    if (!refreshOnLaunch || !result.refresh?.droneLaunch || result.refresh.dontGetInfo) return result;

    const at = performance.now();
    const transition = { session, fields, changes };
    if (previous?.complete && at - previous.at <= DRONE_LAUNCH_REPEAT_MS &&
        isDeepStrictEqual(previous.transition, transition)) {
      result.refresh.dontGetInfo = true;
    } else {
      for (const [itemID, prior] of droneLaunchReads) {
        if (at - prior.at > DRONE_LAUNCH_REPEAT_MS) droneLaunchReads.delete(itemID);
      }
      const read = { at, transition, complete: false, primeAt: null };
      droneLaunchReads.set(id, read);
      result.refresh.launchRead = read;
    }
    return result;
  }

  /** Numeric demanded RPC, cached attributes and configured named effect rows.
   * Native deferred effect events, charge-type cache and wrapper/scatter delivery stay separate.
   * Metadata replacement precedes the await; None skips refresh, an exception
   * still reaches the existing IM projection through Godma569's finally. */
  async function processItemChange(row, change) {
    const preparedFreshness = withFreshness(scope => scope);
    const freshness = preparedFreshness && typeof preparedFreshness.then === "function" ? await preparedFreshness : preparedFreshness;
    freshness?.assertCurrent();
    let info = null;
    let launchRead;
    try {
      const result = numericMetadataChanged(row, change, freshness, true), refresh = result?.refresh;
      launchRead = refresh?.launchRead;
      if (refresh && !refresh.dontGetInfo) {
        if (!fetchItemInfo) throw new TypeError("A numeric godma ItemGetInfo provider is required.");
        info = await fetchItemInfo(refresh.itemID);
        freshness?.assertCurrent();
        if (info !== null) {
          await withAttributes((scope, mappings) => {
            numericValues.refresh(refresh.itemID, info, refresh.doUpdate, scope, decodedFieldRecord(refresh.row, "itemID"), mappings);
            if (numericEffects) {
              const captured = rowFields(refresh.row);
              return numericEffects.refresh(captured.itemID, number(captured.typeID), info, refresh.doUpdate, {
                scope, item: decodedFieldRecord(refresh.row, "itemID"), type: decodedFieldRecord(refresh.row, "typeID"),
                onPublished: () => rememberEffectEnvironments(captured.itemID, fieldsOf(info).get("activeEffects"), refresh.doUpdate),
              });
            }
          }, freshness);
        }
      }
    } finally {
      // Share the one real reply with the old projection; do not ingest its
      // invItem into metadata or infer native loaded-node/effect completion.
      freshness?.assertCurrent();
      await itemChanged(row, { requestInfo: false, info, freshness });
    }
    if (launchRead && info !== null) {
      const repliedAt = clock(fieldsOf(info).get("wallclockTime"));
      launchRead.complete = launchRead.primeAt === null || repliedAt !== null && repliedAt > launchRead.primeAt;
    }
  }

  function flushNumericMetadata(locationID, freshness = null) {
    const { dropped, unregistered } = primeInventory.flush(locationID, freshness);
    numericValues.drop(dropped, freshness);
    numericEffects?.drop(dropped, freshness);
    for (const id of dropped) {
      droneLaunchReads.delete(id);
      attributes.delete(id);
      charged.delete(id);
      effects.delete(id);
      identity.delete(id);
      rows.delete(id);
    }
    if (characterID !== null && unregistered.has(key(characterID))) characterPrimed = false;
    for (const id of unregistered) onMetadataUnregistered(id);
    // Pending primes, tuple cleanup, profile flush and capacity-event listeners
    // are separate native lifetimes, not inferred from numeric cleanup.
  }

  /**
   * clientDogmaLocation.OnItemChange, for one item by its inventory row as it is now. Fitted is in one of the
   * places above, in something that is held, with something in the stack; the only things held that anything
   * is in are ships. The ship's own row is neither: what it is in is not held.
   */
  function itemChanged(row, { requestInfo = true, info = null, freshness = null } = {}) {
    const item = rowFields(row);
    const id = item ? key(item.itemID) : null;
    if (typeof id !== "number") return;
    const location = key(item.locationID);
    const known = identity.get(id);
    const was = known !== undefined && attributes.has(known.locationID);
    const is = attributes.has(location) && isFittedAt(number(item.flagID)) && number(item.stacksize) > 0;
    if (was && !is) {
      // UnfitItem: unloaded, and nothing the server says of it after is about anything held.
      identity.delete(id);
      attributes.delete(id);
      effects.delete(id);
      rows.delete(id);
      return;
    }
    if (!is) return;
    const [flagID, categoryID] = [number(item.flagID), number(item.categoryID)];
    const here = { itemID: id, typeID: number(item.typeID), flagID, locationID: location };
    identity.set(id, { typeID: here.typeID, groupID: number(item.groupID), categoryID, flagID, locationID: location });
    if (!was) {
      // Held from here on, with nothing known of it until the server says.
      attributes.set(id, new Map());
      effects.set(id, new Map());
    }
    // godma.UpdateItem: a module or a subsystem in one of the ship's slots is asked about.
    if (requestInfo && within(SLOTS, flagID) && (categoryID === CATEGORY_MODULE || categoryID === CATEGORY_SUBSYSTEM)) onSlotted(here);
    if (info !== null) loadRow(id, info, { mergeAttributes: true, nativeAttributes: true, freshness, rawItem: decodedFieldRecord(row, "itemID") });
    // FitItem.
    if (!was) return onFitted(here);
  }

  /**
   * An item's GET-INFO row as godma holds it now: the row last given, its attributes each as godma has it now
   * (godma.GetAttribute of each), and its active effects as godma holds them now (effectsByItemEffect, which each
   * OnGodmaShipEffect sets: one stopped is no longer among them, one started is, with the line its notice gave; one
   * the client started itself keeps the line its row had, where it had one). Null for an item whose row was not given.
   */
  function infoNow(itemID, at = now()) {
    const kept = rows.get(key(itemID));
    if (!kept) return null;
    const nowAttributes = { type: "dict", entries: attributesOf(itemID, at) };
    const withAttributes = withField(kept.row, "attributes", nowAttributes);
    const held = effects.get(key(itemID));
    if (!held) return withAttributes;
    const given = fieldsOf(kept.row).get("activeEffects");
    const lineGiven = new Map((given && Array.isArray(given.entries) ? given.entries : []).map(([effectID, line]) => [number(effectID), line]));
    const entries = [];
    const current = nativeEffectItem(itemID) ? [...numericEffects.entries(itemID)].map(row => [Number(row.effectID), effectNow(itemID, Number(row.effectID))]) : held;
    for (const [effectID, effect] of current) {
      if (!effect.isActive) continue;
      const line = effect.line ?? effectLine(lineGiven.get(effectID));
      if (Array.isArray(line)) entries.push([effectID, line]);
    }
    return withField(withAttributes, "activeEffects", { type: "dict", entries });
  }

  /**
   * godma's GetAllInfo answered from what godma holds: `allInfo` the priming's answer, with its ship's items as godma
   * holds them now (the ship and what is in its slots, each its row with its attributes now) and the ship its active
   * one. Each item's active effects are as godma holds them now (infoNow). The ship's weapon banks in its state are
   * the ones held now (the client's dogma location keeps them from its own calls' answers and the server's notices:
   * OnWeaponBanksChanged, UngroupModule), where the priming's answer has them as they were when it was asked.
   */
  function allInfoNow(allInfo, shipID) {
    const ship = key(shipID);
    const state = fieldsOf(allInfo).get("shipState");
    const heldBanks = banks.get(ship);
    if (Array.isArray(state) && state.length >= 3 && heldBanks) {
      const entries = [...heldBanks].map(([masterID, slaves]) => [masterID, { type: "list", items: [...slaves] }]);
      allInfo = withField(allInfo, "shipState", [state[0], state[1], { type: "dict", entries }, ...state.slice(3)]);
    }
    // The character is in the ship, and is charInfo's, never shipInfo's.
    const mine = characterID === null ? null : key(characterID);
    const entries = [];
    for (const [id, kept] of rows) {
      if (id === mine || (id !== ship && identity.get(id)?.locationID !== ship)) continue;
      const info = infoNow(id);
      if (info) entries.push([kept.itemID, info]);
    }
    const answer = withField(withField(allInfo, "shipInfo", { type: "dict", entries }), "activeShipID", shipID);
    if (brain === null) return answer;
    // charInfo as the client holds it now: the character godma holds (its row, with its attributes now) and the
    // brain its dogma location holds, which the server's OnServerBrainUpdated keeps. A later priming's answer has
    // neither (the character is not asked for again), and the client has both all the same.
    const own = mine !== null && rows.has(mine) ? infoNow(mine) : null;
    const characters = own
      ? { type: "dict", entries: [[rows.get(mine).itemID, own]] }
      : (items(fieldsOf(allInfo).get("charInfo"))[0] ?? { type: "dict", entries: [] });
    return withField(answer, "charInfo", [characters, brain]);
  }

  /**
   * clientDogmaLocation.OnServerBrainUpdated(brainData) (1313): a brain no newer than the one held is let go
   * ("Update cancelled!"); otherwise ProcessBrainData: (version, grayMatter), the gray matter a marshal stream of
   * (charEffects, shipEffects, structureEffects), and none where it is empty.
   */
  function brainUpdated(brainData) {
    const [version, grayMatter] = Array.isArray(brainData) ? brainData : [];
    const newVersion = number(version);
    if (newVersion === null) return;
    if (brain !== null && number(brain[0]) >= newVersion) return;
    if (!Buffer.isBuffer(grayMatter) || grayMatter.length === 0) return;
    const effects = marshalDecode(grayMatter);
    if (Array.isArray(effects) && effects.length >= 3) brain = [newVersion, effects[0], effects[1], effects[2]];
  }

  /** godma.UpdateItem with what the server answered ItemGetInfo: the row of an item that is still held, in place of what was known of it. */
  function updateItem(itemID, row) {
    if (!row || !attributes.has(key(itemID))) return false;
    loadRow(itemID, row);
    return true;
  }

  /** clientDogmaLocation.Activate and StopEffect: an effect the client starts or stops itself, on an item that is held. */
  function setEffect(itemID, effectID, isActive) {
    if (nativeEffectItem(itemID)) return numericEffects.setActive(itemID, effectID, isActive);
    const held = effects.get(key(itemID));
    if (!held) return false;
    held.set(effectID, { isActive, startTime: now(), duration: null, repeat: null, targetID: null });
    return true;
  }

  /** godma.ApplyAttributeChange. */
  function applyAttributeChange(itemID, attributeID, time, newValue, freshness = null) {
    const id = key(itemID);
    const values = attributes.get(id);
    if (!values) return false; // "item not found"
    if (nativeNumericValues && (Number.isSafeInteger(id) || typeof id === "bigint") && numericValues.has(id, freshness)) {
      const before = values.get(attributeID);
      const after = number(numericValues.scalarRecord(id, attributeID, freshness)?.value);
      values.set(attributeID, after);
      return before !== after;
    }
    const oldValue = attribute(id, attributeID);
    if (oldValue === newValue) return false; // "Reduntant update"
    values.set(attributeID, newValue);
    if (CHARGED.has(attributeID)) {
      createCharged(id, attributeID, newValue, time);
      return true;
    }
    for (const [chargeID, [tau, cap]] of CHARGED) {
      const held = charged.get(id)?.has(chargeID);
      if (attributeID === cap) {
        // The capacity changed: a charge that was full stays full, and none is ever over.
        if (held) {
          let charge = attribute(id, chargeID);
          if (charge === oldValue) charge *= newValue / oldValue;
          if (charge > newValue) charge = newValue;
          createCharged(id, chargeID, charge, time);
        } else if (values.get(tau) && values.get(cap)) {
          createCharged(id, chargeID, values.get(chargeID), time);
        }
      } else if (attributeID === tau && held) {
        // The recharge time changed: carry on from what the charge is now.
        createCharged(id, chargeID, attribute(id, chargeID), time);
      }
    }
    return true;
  }

  /**
   * godma.OnModuleAttributeChange_: one change, as it arrives inside
   * OnModuleAttributeChanges: (tag, ownerID, itemID, attributeID, time, new, old[, wallclockTime]).
   */
  function acceptChange(each, freshness, source = each, offset = 0) {
    const itemKey = each[2], attributeID = each[3], wallclock = each[7];
    const item = { value: itemKey, kind: getDecodedNumberKind(source, 2 + offset) };
    const attribute = { value: attributeID, kind: getDecodedNumberKind(source, 3 + offset) };
    const wall = { value: wallclock, kind: getDecodedNumberKind(source, 7 + offset) };
    if (freshness) {
      if (!freshness.notice(item, attribute, wall)) return false;
    } else {
      if (!isRelevant(null, item, attribute, wall)) return false;
      const stamp = clock(wallclock);
      if (stamp) lastChange.set(`${key(itemKey)}:${number(attributeID)}`, stamp);
    }
    return true;
  }

  function change(each, kind = getDecodedNumberKind(each, 5), freshness = null, mappings = null, source = each, offset = 0) {
    freshness?.assertCurrent();
    const [, , itemKey, attributeID, time, newValue] = each;
    // Freshness was accepted BEFORE any definition provider could yield.
    const id = key(itemKey), attribute_ = number(attributeID);
    if (!Array.isArray(itemKey) && primeInventory.has(id, freshness)) numericValues.change(id, attribute_, createNativeClientGodmaHeaders ? time : clock(time) ?? now(), newValue, kind, mappings, {
      item: { value: source[2 + offset], kind: getDecodedNumberKind(source, 2 + offset) },
      attribute: { value: source[3 + offset], kind: getDecodedNumberKind(source, 3 + offset) },
      time: { value: source[4 + offset], kind: getDecodedNumberKind(source, 4 + offset) },
    }, freshness);
    // clientDogmaLocation.OnModuleAttributeChanges: a rack's heat is set to what the server says, as of now
    // (HeatAttribute.SetBaseValue). The client leaves it alone when it is that already, going by the value its
    // gauges last worked out; here that is the heat as of now, which in space is the same to within a gauge's
    // refresh. So the same number sent again later is news: the rack had cooled, or climbed, since.
    if (HEAT.has(attribute_) && number(newValue) !== null) {
      const rack = updateHeat(id, attribute_, now());
      if (rack) rack.value = number(newValue);
    }
    if (HEAT_INPUTS.has(attribute_)) settleHeat(id, now());
    const ofACharge = Array.isArray(itemKey) && attribute_ === ATTRIBUTE.QUANTITY && attributes.has(id);
    const before = ofACharge ? attribute(id, attribute_) : null;
    const changed = applyAttributeChange(id, attribute_, clock(time) ?? now(), number(newValue), freshness);
    if (changed && ofACharge) chargeQuantityChanged(itemKey, id, number(newValue), before);
    return changed;
  }

  /**
   * godma.ApplyAttributeChange of a charge in a module's quantity, once it has changed (2589 to 2602): nothing where
   * another type is loaded in that slot now; a charge emptied is let go (out of sublocationsByLocationFlag and
   * sublocationsByKey, so nothing the server says of it after is about anything held); and the inventory cache told
   * of it as an item (OnItemChange), its row godma's own (the tuple, no owner, the new quantity) and the change its
   * stack before.
   */
  function chargeQuantityChanged(itemKey, id, newValue, oldValue) {
    const [shipID, flagID, typeID] = itemKey;
    for (const [held, what] of identity) {
      if (held !== id && typeof held === "string" && what.locationID === key(shipID) && what.flagID === number(flagID) && what.typeID !== number(typeID)) return;
    }
    if (newValue === 0) {
      identity.delete(id);
      attributes.delete(id);
      effects.delete(id);
      rows.delete(id);
    }
    onItemChange(sublocationRow(itemKey, null, newValue), { type: "dict", entries: [[IX_STACKSIZE, oldValue]] });
  }

  function sublocationRow(itemKey, ownerID, quantity) {
    const [shipID, flagID, typeID] = itemKey;
    const facts = typeFacts(number(typeID)) ?? {};
    const values = [itemKey, typeID, ownerID, shipID, flagID, quantity, facts.groupID ?? null, facts.categoryID ?? null, null];
    if (nativeInventoryRows) return nativeInventoryRows.sublocation(values);
    const fields = Object.fromEntries(SUBLOCATION_COLUMNS.map(([name], index) => [name, values[index]]));
    return { type: "packedrow", header: null, columns: SUBLOCATION_COLUMNS, values, fields };
  }

  // invCacheContainer.List and ListByFlags add subloc.invItem from the loaded
  // location after taking the real rows. Unlike a quantity notice, this first
  // row carries its location's owner (godma.GetAttribute, invItem).
  function sublocationsFor(locationID) {
    const location = key(locationID), held = rows.get(location);
    if (!held) return [];
    const ownerID = rowFields(fieldsOf(held.row).get("invItem"))?.ownerID;
    if (ownerID == null) return [];
    const result = [];
    for (const [id, item] of identity) {
      if (typeof id !== "string" || item.locationID !== location) continue;
      const quantity = attribute(id, ATTRIBUTE.QUANTITY);
      if (quantity > 0) result.push(sublocationRow(rows.get(id).itemID, ownerID, quantity));
    }
    return result;
  }

  /**
   * godma.OnGodmaShipEffect: an effect on one of the pilot's items has started
   * or stopped. One for an item that is not held is nothing, as on the client.
   */
  function readerShipEffect(args, scope) {
    const [itemID, effectID, , , active, environment, startTime, duration, repeat] = args;
    const held = effects.get(key(itemID));
    if (!held) return false;
    if (nativeEffectItem(itemID)) {
      if (!numericEffects.byID(itemID, effectID, scope)) return false;
      held.set(number(effectID), { environment: Array.isArray(environment) ? environment.slice(0, 7) : null });
      return true;
    }
    held.set(number(effectID), {
      isActive: Boolean(active),
      startTime: clock(startTime),
      duration: number(duration),
      repeat: typeof repeat === "boolean" ? Number(repeat) : number(repeat),
      targetID: Array.isArray(environment) ? environment[ENV_IDX_TARGET] ?? null : null,
      // The item's activeEffects line for it as a GET-INFO row gives one: the environment's item, owner, location,
      // target, other, area and effect, then when it began, how long a cycle is and how many are left.
      line: Array.isArray(environment) ? [...environment.slice(0, 7), startTime, duration, repeat] : null,
    });
    return true;
  }

  function shipEffect(args, source = args, offset = 0) {
    if (createNativeClientGodmaHeaders) return withFreshness(scope => primeChannel.receive(() => withAttributes(() =>
      numericEffects.apply(args, { scope, source, offset }).then(result => {
        if (result) readerShipEffect(args, scope);
        return result;
      }), scope)));
    return primeChannel.receive(() => {
      if (numericEffects) return numericEffects.apply(args).finally(() => readerShipEffect(args));
      return readerShipEffect(args);
    });
  }

  function attributeChanges(changes) {
    return withFreshness(freshness => primeChannel.receive(() => {
      // The batch receives once, then calls OnModuleAttributeChange_ directly.
      const ofACharge = each => Array.isArray(each) && Array.isArray(each[2]);
      const emptied = new Set(changes.filter(each => ofACharge(each) && number(each[3]) === ATTRIBUTE.QUANTITY && number(each[5]) === 0).map(each => key(each[2])));
      function action(from) {
        for (let index = from; index < changes.length; index++) {
          const each = changes[index];
          if (ofACharge(each) && emptied.has(key(each[2])) && number(each[3]) !== ATTRIBUTE.QUANTITY) continue;
          try {
            if (!acceptChange(each, freshness) || !ownsChange(each, freshness)) continue;
            const work = withAttributes((scope, mappings) => change(each, getDecodedNumberKind(each, 5), scope, mappings), freshness);
            if (work && typeof work.then === "function") return work.catch(() => {}).then(() => action(index + 1));
          } catch {
            // Native ExceptionEater isolates each change inside this receiver.
          }
        }
      }
      return action(0);
    }));
  }

  function ownsChange(each, freshness, source = each, offset = 0) {
    if (freshness) return freshness.owns(
      { value: each[2], kind: getDecodedNumberKind(source, 2 + offset) },
      { value: each[1], kind: getDecodedNumberKind(source, 1 + offset) });
    return characterID === null || number(each[1]) === characterID || key(each[2]) === characterID;
  }

  /**
   * godma.OnMultiEvent: events of several kinds, each paired with its moment.
   * They are taken a moment at a time, in order; of the attribute changes in
   * one moment only the last for each item's attribute counts
   * (BroadcastFilteredMAC), and those are applied oldest first. The same goes
   * for the effects' starts and stops (BroadcastFilteredGSF).
   */
  function multiEvent(events) {
    const moments = new Map();
    const pending = [];
    for (const pair of items(events)) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const moment = clock(pair[pair.length - 1]) ?? 0n;
      if (!moments.has(moment)) moments.set(moment, []);
      moments.get(moment).push(pair[0]);
    }
    for (const moment of [...moments.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      const byTime = (a, b) => {
        const [x, y] = [clock(a[4]) ?? 0n, clock(b[4]) ?? 0n];
        return x < y ? -1 : x > y ? 1 : 0;
      };
      const changes = moments.get(moment).filter((event) => Array.isArray(event) && text(event[0]) === "OnModuleAttributeChange").sort(byTime);
      const last = new Map();
      for (const each of changes) last.set(`${each[1]}:${Array.isArray(each[2]) ? each[2].join("/") : each[2]}:${each[3]}`, each);
      // BroadcastFilteredGSF: sorted by time, and the last one for each item's effect is the one that is told.
      const byEffectTime = (a, b) => {
        const [x, y] = [clock(a[3]) ?? 0n, clock(b[3]) ?? 0n];
        return x < y ? -1 : x > y ? 1 : 0;
      };
      // OnMultiEvent_ 230 to 235: an event of a name it does not file is scattered as it is, before the effects and the
      // attribute changes, and godma hears one of them itself: OnModuleAttributeChanges, a list of changes, which a
      // server may send beside the singular ones (EveJS did until ea8e0760a: B37, a capacitor's drain never read).
      for (const event of moments.get(moment)) {
        if (!Array.isArray(event) || text(event[0]) !== "OnModuleAttributeChanges") continue;
        const work = attributeChanges(items(event[1]));
        if (work && typeof work.then === "function") pending.push(work);
      }
      const lastEffect = new Map();
      for (const event of moments.get(moment).filter((each) => Array.isArray(each) && text(each[0]) === "OnGodmaShipEffect").sort(byEffectTime)) {
        lastEffect.set(`${event[1]}:${event[2]}`, event);
      }
      for (const event of lastEffect.values()) {
        const work = shipEffect(event.slice(1), event, 1);
        if (work && typeof work.then === "function") pending.push(work);
      }
      // OnMultiEvent_238-245 invokes the effect scatter before the attribute
      // batch scatter. This is receiver submission order, not a guarantee of
      // completion order after a static-data provider yields.
      if (last.size) {
        const work = attributeChanges([...last.values()].sort(byTime));
        if (work && typeof work.then === "function") pending.push(work);
      }
    }
    if (pending.length) return Promise.all(pending);
  }

  /** A notification from the session. Raw readers return recognition at once;
   * configured native local-data work returns a completion promise instead. */
  function feed(notification) {
    if (notification.method === "OnMultiEvent") {
      const work = multiEvent(notification.args[0]);
      if (work) return work.then(() => true);
      return true;
    }
    if (notification.method === "OnModuleAttributeChanges") {
      const work = attributeChanges(items(notification.args[0]));
      if (work && typeof work.then === "function") return work.then(() => true);
      return true;
    }
    if (notification.method === "OnModuleAttributeChange") {
      const kind = getDecodedNumberKind(notification.args, 4);
      const work = withFreshness(freshness => primeChannel.receive(() => {
        const each = ["OnModuleAttributeChange", ...notification.args];
        if (!acceptChange(each, freshness, notification.args, -1) || !ownsChange(each, freshness, notification.args, -1)) return false;
        return withAttributes((scope, mappings) => change(each, kind, scope, mappings, notification.args, -1), freshness);
      }));
      if (work && typeof work.then === "function") return work.then(() => true);
      return true;
    }
    if (notification.method === "OnGodmaShipEffect") {
      const work = shipEffect(notification.args);
      if (work && typeof work.then === "function") return work.then(() => true);
      return true;
    }
    if (notification.method === "OnGodmaEffectInfo" && numericEffects) {
      const [itemID, typeID, activeEffects, time] = notification.args;
      return withFreshness(scope => withAttributes(() => numericEffects.refresh(itemID, number(typeID),
        { type: "dict", entries: [["activeEffects", activeEffects], ["time", time]] }, true, {
          scope, item: { value: itemID, kind: getDecodedNumberKind(notification.args, 0) },
          type: { value: typeID, kind: getDecodedNumberKind(notification.args, 1) },
          time: { value: time, kind: getDecodedNumberKind(notification.args, 3) },
          onPublished: () => rememberEffectEnvironments(itemID, activeEffects, true),
        }), scope)).then(() => true);
    }
    if (notification.method === "OnHeatAdded" || notification.method === "OnHeatRemoved") {
      // clientDogmaLocation.OnHeatAdded, OnHeatRemoved(heatID, moduleID). The client's ship is its current one;
      // here it is the ship the module is fitted to, which for a module that can heat a rack is the same ship.
      const [heatID, moduleID] = Array.isArray(notification.args) ? notification.args : [];
      const module = identity.get(key(moduleID));
      const state = module ? updateHeat(module.locationID, number(heatID), now()) : null;
      if (state && notification.method === "OnHeatAdded") state.sources.add(key(moduleID));
      else if (state) state.sources.delete(key(moduleID));
      return true;
    }
    if (notification.method === "OnWeaponBanksChanged") {
      if (Array.isArray(notification.args) && notification.args.length >= 1) setWeaponBanks(notification.args[0], notification.args[1]);
      return true;
    }
    if (notification.method === "OnWeaponGroupDestroyed") {
      const [shipID, masterID] = Array.isArray(notification.args) ? notification.args : [];
      const held = banks.get(key(shipID));
      if (held) held.delete(key(masterID));
      return true;
    }
    if (notification.method === "OnGodmaPrimeItem") {
      const work = primeItem(Array.isArray(notification.args) ? notification.args : []);
      if (work && typeof work.then === "function") return work.then(() => true);
      return true;
    }
    if (notification.method === "OnGodmaFlushLocation") {
      const work = withFreshness(scope => flushNumericMetadata((notification.args ?? [])[0], scope));
      if (work && typeof work.then === "function") return work.then(() => true);
      return true;
    }
    if (notification.method === "OnServerBrainUpdated") {
      try {
        brainUpdated(Array.isArray(notification.args) ? notification.args[0] : null);
      } catch {
        // A brain that will not decode leaves the one held.
      }
      return true;
    }
    if (notification.method === "OnItemsChanged" || notification.method === "OnItemChange") {
      const first = Array.isArray(notification.args) ? notification.args[0] : null;
      for (const row of notification.method === "OnItemsChanged" ? items(first) : [first]) {
        // Godma.OnItemChange569 forwards to clientDogmaIM in finally even
        // when StateManager metadata raises. This reader's client-node work
        // remains narrower than the native clientDogmaLocation implementation.
        try {
          numericMetadataChanged(row, notification.args?.[1]);
        } finally {
          itemChanged(row);
        }
      }
      return true;
    }
    return false;
  }

  function* projectedActiveCategories(held) {
    for (const [effectID, effect] of held) {
      if (effect.isActive && effectID !== EFFECT_ONLINE) yield effectCategory(effectID);
    }
  }

  /** Classify each held module once. A running module can also be overheated. */
  function moduleActivity(shipID) {
    const ship = key(shipID);
    const activeModuleIDs = [];
    const overloadedModuleIDs = [];
    for (const [itemID, projected] of effects) {
      if (itemID === ship || typeof itemID !== "number") continue;
      const categories = nativeEffectItem(itemID)
        ? numericEffects.activeCategories(itemID, EFFECT_ONLINE)
        : projectedActiveCategories(projected);
      let running = false;
      let overloaded = false;
      for (const category of categories) {
        if (RUNNING.has(category)) running = true;
        if (category === EFFECT_CATEGORY.OVERLOAD) overloaded = true;
        if (running && overloaded) break;
      }
      if (running) activeModuleIDs.push(itemID);
      if (overloaded) overloadedModuleIDs.push(itemID);
    }
    return {
      activeModuleIDs: activeModuleIDs.sort((a, b) => a - b),
      overloadedModuleIDs: overloadedModuleIDs.sort((a, b) => a - b),
    };
  }

  /**
   * What each running module of `shipID` is cycling on: [moduleID, targetID] pairs, by module, for the modules with
   * a running effect that names a target (OnGodmaShipEffect's environment[3], as the client's godma keeps it). A
   * tractor beam or a salvager is told apart from its fellows by this alone.
   */
  function moduleTargets(shipID, kinds) {
    const ship = key(shipID);
    const pairs = [];
    for (const [itemID, held] of effects) {
      if (itemID === ship || typeof itemID !== "number") continue;
      for (const [effectID, effect] of held) {
        if (!effect.isActive || effectID === EFFECT_ONLINE || !kinds.has(effectCategory(effectID))) continue;
        const targetID = number(effect.targetID);
        if (targetID !== null && targetID > 0) {
          pairs.push([itemID, targetID]);
          break;
        }
      }
    }
    return pairs.sort((a, b) => a[0] - b[0]);
  }

  /**
   * How far each of `shipID`'s fitted modules with an optimal range reaches (maxRange, attribute 54), as dogma has
   * it now: ship, skill and hull bonuses applied, which the static type data does not say. [moduleID, metres]
   * pairs, by module. A tractor beam's and a salvager's reach is read from here.
   */
  function moduleRanges(shipID) {
    const ship = key(shipID);
    const pairs = [];
    for (const itemID of effects.keys()) {
      if (itemID === ship || typeof itemID !== "number") continue;
      const range = attribute(itemID, ATTRIBUTE_MAX_RANGE);
      if (typeof range === "number" && Number.isFinite(range) && range > 0) pairs.push([itemID, range]);
    }
    return pairs.sort((a, b) => a[0] - b[0]);
  }

  /** What is left of something as a fraction of its whole, or null when either is not known or there is no whole. */
  const fraction = (left, whole) => (left === null || whole === null || !(whole > 0) ? null : Math.min(1, Math.max(0, left / whole)));

  /**
   * How damaged each of the ship's fitted modules is, {itemID: 0..1}: its
   * damage over its hp, and only the ones that are damaged at all, so an empty
   * answer means every module is whole.
   */
  function moduleDamage(shipID, at = now()) {
    const ship = key(shipID);
    const damaged = {};
    for (const [itemID, item] of identity) {
      if (typeof itemID !== "number" || item.locationID !== ship || item.categoryID !== CATEGORY_MODULE) continue;
      const ratio = fraction(attribute(itemID, ATTRIBUTE.DAMAGE, at), attribute(itemID, ATTRIBUTE.HP, at));
      if (ratio !== null && ratio > 0) damaged[String(itemID)] = ratio;
    }
    return damaged;
  }

  /** The ship's weapon banks, {masterID: [slaveID, ...]} with the slaves in order, or null when its state was never loaded. */
  function weaponBanks(shipID) {
    const held = banks.get(key(shipID));
    if (!held) return null;
    const out = {};
    for (const [masterID, slaves] of held) {
      if (typeof masterID !== "number") continue;
      out[String(masterID)] = [...slaves].filter((slaveID) => typeof slaveID === "number" && slaveID !== masterID).sort((a, b) => a - b);
    }
    return out;
  }

  /**
   * shipDogmaItem.GetHeatValues: how hot each rack is at `at`, as a fraction of its capacity,
   * { high, mid, low }; null for an item that has no racks or was never loaded.
   */
  function rackHeat(shipID, at = now()) {
    const id = key(shipID);
    const racks = attributes.has(id) ? heat.get(id) : null;
    if (!racks) return null;
    const out = {};
    for (const [heatID, { capacity, dissipation, family }] of HEAT) {
      const state = racks.get(heatID);
      const maxHeat = attribute(id, capacity, at) ?? 0;
      const incoming = incomingHeat(state, at);
      if (maxHeat === 0 || (state.value === 0 && incoming === 0)) {
        out[family] = 0;
        continue;
      }
      const elapsed = Number(at - state.at) / DGM_TAU_CONSTANT;
      out[family] = calculateHeat(state.value, elapsed, incoming, attribute(id, dissipation, at) ?? 0, attribute(id, ATTRIBUTE_HEAT_GENERATION_MULTIPLIER, at) ?? 0, maxHeat) / maxHeat;
    }
    return out;
  }

  /**
   * What the ship's panel shows that the ballpark does not know: the capacitor
   * and the three kinds of health as fractions, the three capacities, and what
   * its modules are doing. Null until the ship is loaded.
   */
  function shipReadings(shipID, at = now()) {
    const id = key(shipID);
    if (!attributes.has(id)) return null;
    const capacity = attribute(id, ATTRIBUTE.CAPACITOR_CAPACITY, at);
    const charge = attribute(id, ATTRIBUTE.CHARGE, at);
    const armor = attribute(id, ATTRIBUTE.ARMOR_HP, at);
    const armorDamage = attribute(id, ATTRIBUTE.ARMOR_DAMAGE, at);
    const hull = attribute(id, ATTRIBUTE.HP, at);
    const hullDamage = attribute(id, ATTRIBUTE.DAMAGE, at);
    const { activeModuleIDs, overloadedModuleIDs } = moduleActivity(id);
    return {
      capacitorRatio: capacity > 0 && charge !== null ? Math.min(1, Math.max(0, charge / capacity)) : null,
      // activeShipController: what is left of each, of its whole.
      shieldRatio: fraction(attribute(id, ATTRIBUTE.SHIELD_CHARGE, at), attribute(id, ATTRIBUTE.SHIELD_CAPACITY, at)),
      armorRatio: fraction(armor === null || armorDamage === null ? null : armor - armorDamage, armor),
      hullRatio: fraction(hull === null || hullDamage === null ? null : hull - hullDamage, hull),
      shieldCapacity: attribute(id, ATTRIBUTE.SHIELD_CAPACITY, at),
      armorCapacity: attribute(id, ATTRIBUTE.ARMOR_HP, at),
      hullCapacity: attribute(id, ATTRIBUTE.HP, at),
      // Which of its modules are running, and which are overloaded.
      activeModuleIDs,
      activeModuleTargets: moduleTargets(id, RUNNING),
      moduleRanges: moduleRanges(id),
      overloadedModuleIDs,
      moduleDamage: moduleDamage(id, at),
      weaponBanks: weaponBanks(id),
      rackHeat: rackHeat(id, at),
    };
  }

  /**
   * scanSvc.GetProbeLauncher and GetChargesInProbeLauncher: the ship's first
   * module of `groupID` that is online (godma's module.isOnline is the
   * attribute), in the order the server listed them, and what is loaded at its
   * flag. Null when the ship has none.
   */
  function onlineModule(shipID, groupID) {
    const ship = key(shipID);
    for (const [itemID, item] of identity) {
      if (typeof itemID !== "number" || item.locationID !== ship || item.groupID !== groupID) continue;
      if (!attribute(itemID, ATTRIBUTE.IS_ONLINE)) continue;
      return { moduleID: itemID, typeID: item.typeID, flagID: item.flagID, charge: chargeAt(ship, item.flagID) };
    }
    return null;
  }

  /** What is loaded at a flag of a ship: { typeID, quantity }, or null when nothing is. */
  function chargeAt(ship, flagID) {
    let charge = null;
    for (const [chargeKey, loaded] of identity) {
      if (typeof chargeKey !== "string" || loaded.locationID !== ship || loaded.flagID !== flagID) continue;
      const quantity = attribute(chargeKey, ATTRIBUTE.QUANTITY);
      // One that has run out is still listed until the server takes it away; it is not a charge any more.
      if (quantity > 0) charge = { typeID: loaded.typeID, quantity };
    }
    return charge;
  }

  /** shipmodulebutton's self.charge: what is loaded in a fitted module, { typeID, quantity }, or null. */
  function chargeIn(moduleID) {
    const item = identity.get(key(moduleID));
    return item ? chargeAt(item.locationID, item.flagID) : null;
  }

  /**
   * clientDogmaLocation.GetOnlineModules(shipID): the ship's fitted modules
   * whose online effect is running, as [flagID, moduleID] in the order the
   * server listed them. The client hands this over when it undocks.
   */
  function onlineModules(shipID) {
    const ship = key(shipID);
    const found = [];
    for (const [itemID, item] of identity) {
      if (typeof itemID !== "number" || item.locationID !== ship) continue;
      if (effectNow(itemID, EFFECT_ONLINE)?.isActive) found.push([item.flagID, itemID]);
    }
    return found;
  }

  return {
    attribute,
    applyAttributeChange,
    onlineModule,
    onlineModules,
    chargeIn,
    sublocationsFor,
    /** What a held item is: its type, or null for one godma was not told of. */
    typeOf: (itemID) => identity.get(key(itemID))?.typeID ?? null,
    /** What a held item is and where: { typeID, groupID, categoryID, flagID, locationID }, or null for one godma was not told of. */
    item: (itemID) => identity.get(key(itemID)) ?? null,
    attributesOf,
    infoNow,
    allInfoNow,
    setEffect,
    updateItem,
    setWeaponBanks,
    unlinkModule,
    weaponBanks,
    rackHeat,
    /** What is known of one effect on one item, or null. */
    effect: effectNow,
    feed,
    loadAllInfo,
    processAllInfo,
    initializeNativeFreshness,
    captureInventorySessionCheck: names => createNativeClientGodmaHeaders
      ? initializeNativeGodmaHeaders().then(owner => owner.prepareInventorySessionChecks()).then(checks => checks.capture(names)) : null,
    createInventoryManager: which => createNativeClientGodmaHeaders
      ? initializeNativeGodmaHeaders().then(owner => owner.prepareInventorySessionChecks()).then(checks => checks.manager(which)) : null,
    processSessionFreshness(changes, charid) {
      if (!charid || !["stationid", "solarsystemid", "shipid", "charid", "structureid"].some(name => Object.hasOwn(changes, name))) return;
      droneLaunchReads.clear();
      return withFreshness(scope => scope ? scope.replace() : lastChange.clear());
    },
    beginPrime: primeChannel.begin,
    // Prime prepares the original InitializeData relationships BEFORE the
    // remote GetAllInfo demand. This is not original whole-Prime readiness.
    initializeNativeAttributes: () => withAttributes(() => undefined),
    // Explicit local preparation only. Native activation/loaded-node admission
    // must choose its own types; GetAllInfo does not seed that registry here.
    initializeNativeTypeAttributes: typeID => {
      if (!nativeTypeAttributes) throw new ClientDogmaStaticAttributesNotReadyError(typeID);
      return nativeTypeAttributes.ready(typeID);
    },
    initializeNativeClientStaticType: typeID => {
      if (!nativeClientStaticTypeData) throw new ClientDogmaStaticTypeDataNotReadyError(typeID);
      return nativeClientStaticTypeData.ready(typeID);
    },
    initializeNativeClientStaticAttributes: async world => {
      if (!clientStaticAttributeData) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static definition helpers");
      await clientStaticAttributeData.ready();
      return clientStaticAttributeData.loadAttributes(world);
    },
    nativeClientStaticAttributeData: () => {
      if (!clientStaticAttributeData) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static definition helpers");
      return clientStaticAttributeData;
    },
    initializeNativeClientStaticEffects: async world => {
      if (!clientStaticEffectData) throw new ClientDogmaConstructorPrimitiveNotReadyError("complete installed effect helpers");
      await clientStaticEffectData.prepareEffects();
      return clientStaticEffectData.loadEffects(world);
    },
    initializeNativeClientStaticTypeEffects: async (world, run) => {
      if (!clientStaticEffectData) throw new ClientDogmaConstructorPrimitiveNotReadyError("complete installed type-effect helpers");
      await clientStaticEffectData.prepareTypeEffects();
      return clientStaticEffectData.loadTypeEffects(world, run);
    },
    nativeClientStaticEffectData: () => {
      if (!clientStaticEffectData) throw new ClientDogmaConstructorPrimitiveNotReadyError("complete installed effect helpers");
      return clientStaticEffectData;
    },
    initializeNativeClientStaticGroups: async () => {
      if (!clientStaticGroupData) throw new ClientDogmaConstructorPrimitiveNotReadyError("complete installed type/group/English inputs");
      return clientStaticGroupData.ready();
    },
    nativeClientStaticGroupData: () => {
      if (!clientStaticGroupData) throw new ClientDogmaConstructorPrimitiveNotReadyError("complete installed type/group/English inputs");
      return clientStaticGroupData;
    },
    // Explicit prerequisite only: no CoreService construction, server clock
    // synchronization, cached frame clock or simulation-time publication.
    initializeNativeClientClock,
    // Backend prerequisite only. logmodule's GetChannel/ChannelWrapper and
    // real prefs ownership must precede CoreService construction.
    initializeNativeClientLog,
    initializeNativeClientLogModule,
    initializeNativeClientTaskletTimer,
    nativeClientTaskletTimer: () => {
      if (clientTaskletTimer === null) throw new ClientDogmaConstructorPrimitiveNotReadyError("real inactive client tasklet timer");
      return clientTaskletTimer;
    },
    initializeNativeClientStaticConstructor,
    initializeNativeGodmaHeaders,
    nativeClientStaticConstructor: () => {
      if (clientStaticConstructor === null) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static constructor types");
      return clientStaticConstructor;
    },
    nativeClientLogModule: () => {
      if (clientLogModule === null) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed client logmodule namespace");
      return clientLogModule;
    },
    initializeNativeClientPreferences,
    nativeClientPreferences: () => {
      if (clientPreferences === null) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed client preference owner");
      return clientPreferences;
    },
    nativeClientLog: () => {
      if (clientLog === null) throw new ClientDogmaConstructorPrimitiveNotReadyError("native client log backend");
      return clientLog;
    },
    nativeClientClock: () => {
      if (clientClock === null) throw new ClientDogmaConstructorPrimitiveNotReadyError("native Windows wallclock");
      return clientClock;
    },
    nativeClientStaticLoadData: () => {
      if (!clientStaticLoadData) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static-load tail inputs");
      return clientStaticLoadData;
    },
    initializeNativeClientStaticTypeLookup: world => {
      if (!clientStaticLoadData) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static type lookup phase");
      return clientStaticLoadData.loadTypeAttributes(world);
    },
    initializeNativeClientStaticLoadTail: async world => {
      if (!clientStaticLoadData) throw new ClientDogmaConstructorPrimitiveNotReadyError("installed static-load tail inputs");
      await clientStaticLoadData.ready();
      return clientStaticLoadData.loadTail(world);
    },
    nativeClientStaticTypeLookup: () => {
      if (!clientStaticTypeLookup) throw new ClientDogmaStaticTypeDataNotReadyError();
      return clientStaticTypeLookup;
    },
    nativeTypeAttributeRecord: (typeID, attributeID) => {
      if (!nativeTypeAttributes) throw new ClientDogmaStaticAttributesNotReadyError(typeID);
      return nativeTypeAttributes.record(typeID, attributeID);
    },
    nativeTypeAttributeEntries: typeID => {
      if (!nativeTypeAttributes) throw new ClientDogmaStaticAttributesNotReadyError(typeID);
      return nativeTypeAttributes.entries(typeID);
    },
    initializeNativeTypeNames: () => nativeTypeNames?.ready(),
    nativeTypeName: typeID => {
      if (!nativeTypeNames) throw new GodmaTypeNamesNotReadyError();
      return nativeTypeNames.name(typeID);
    },
    cancelPrime: primeChannel.cancel,
    releasePrimeReceivers: primeChannel.release,
    primeState: primeChannel.state,
    processItemChange,
    // Raw numeric backing row, not GetItem's freshly allocated ItemWrapper or
    // a clientDogmaLocation loaded-node/index. Tuple metadata is separate.
    inventoryItem: (itemID) => primeInventory.get(itemID),
    inventoryLocationLoaded: (locationID) => primeInventory.locationLoaded(locationID),
    // Cache-only numeric value lookup; undefined is a cache miss. Static
    // defaults and the complete native ItemWrapper GetAttribute are separate.
    numericValue: (itemID, attributeID, at) => numericValues.value(key(itemID), attributeID, at),
    // Internal immutable source records, never bridge JSON or a guessed class
    // from Number.isInteger. Native recharge results have derived source kinds.
    numericValueRecord: (itemID, attributeID, at) => numericValues.record(key(itemID), attributeID, at),
    numericChargeInputs: (itemID, attributeID) => numericValues.chargeInputs(key(itemID), attributeID),
    // Synchronous known numeric attributes only: native cached/default getter.
    // No implicit ready(), typeDogma/RPC, loaded node or wrapper computation.
    getAttributeValueByID: (itemID, attributeID, at) => nativeAttributeRecord(itemID, attributeID, at).value,
    getAttributeRecordByID: nativeAttributeRecord,
    // Named backing fields only, not EffectWrapper methods, native eventbus
    // completion or clientDogmaLocation passive/registered-node state.
    numericEffectRow: (itemID, effectName) => numericEffects?.get(itemID, effectName) ?? null,
    numericEffectTableLoaded: itemID => numericEffects?.has(itemID) ?? false,
    multiEvent,
    shipReadings,
    has: (itemID) => attributes.has(key(itemID)),
    /**
     * Whether godma holds the character: `session.charid in self.invByID`, by which Prime (2405) asks for the
     * character or does not. True from the priming that brought it, until everything is let go.
     */
    holdsCharacter: () => characterID !== null && characterPrimed,
    /**
     * godma.ProcessSessionChange (1154 to 1170), before it primes again at a change of place or of ship: every
     * inventory it holds is let go but the character's (`keepList`, PurgeInventories), and the ship's own is let
     * go by name just after (`del self.invByID[session.shipid]`), so that Prime asks for the ship again and never
     * for the character. What is kept here is the character's own row and what is in the character; when each
     * attribute last changed is reset by ProcessSessionChange before Prime,
     * independently of this purge (1168).
     *
     * Not the ship's weapon banks: they are the dogma location's (slaveModulesByMasterModule), which no purge of
     * godma's touches. The answer to the priming that follows has the ship's state, in space as docked, and that
     * replaces them (setWeaponBanks); an answer with no state leaves them. Nor the racks' heat, as in clear().
     */
    purge({ keepShipID = null } = {}) {
      droneLaunchReads.clear();
      return withFreshness(freshness => {
      // Numeric prime metadata follows the supplied keep list. The older
      // attribute/effect reader below still retains only character scope.
      const { dropped } = primeInventory.purge([characterID, keepShipID].filter(id => id !== null), freshness);
      numericValues.drop(dropped, freshness);
      numericEffects?.drop(dropped, freshness);
      for (const [id, racks] of heat) for (const heatID of racks.keys()) updateHeat(id, heatID, now());
      const mine = characterID === null ? null : key(characterID);
      const kept = new Set();
      if (mine !== null) for (const id of attributes.keys()) if (id === mine || identity.get(id)?.locationID === mine) kept.add(id);
      for (const held of [attributes, charged, effects, identity, rows]) for (const id of [...held.keys()]) if (!kept.has(id)) held.delete(id);
      });
    },
    clear() {
      droneLaunchReads.clear();
      return withFreshness(freshness => {
      // Not the racks' heat: that is the ship item's, which outlives godma's flush (see the top of the file).
      // It is brought to now first, so what went before is reckoned by what was known before; loadAllInfo
      // lets go of it if the ship is not among what it loads.
      for (const [id, racks] of heat) for (const heatID of racks.keys()) updateHeat(id, heatID, now());
      attributes.clear();
      charged.clear();
      // Explicit local reader teardown only; ProcessSessionChange owns the
      // actual gameplay reset before Prime/GetAllInfo, never generic purge.
      if (freshness) freshness.replace();
      else lastChange.clear();
      effects.clear();
      identity.clear();
      rows.clear();
      primeInventory.clear(freshness);
      numericValues.clear(freshness);
      numericEffects?.clear(freshness);
      banks.clear();
      characterPrimed = false;
      });
    },
  };
}

module.exports = { ATTRIBUTE, CHARGED, DGM_TAU_CONSTANT, EFFECT_CATEGORY, EFFECT_ONLINE, HEAT, calculateHeat, chargeValue, createPilotDogma, filetimeNow, inASlot, rowFields };
