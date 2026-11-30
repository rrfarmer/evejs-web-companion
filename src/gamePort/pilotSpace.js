"use strict";

// A pilot in space: its ballpark, kept as the retail client keeps one.
//
// The client's `michelle` service makes a ballpark when the session is in a
// solar system and the view is of space, and lets it go when it is not
// (michelle.py UpdateBallpark, AddBallpark, RemoveBallpark):
//
//   AddBallpark(solarsystemID)
//     Park(...)                          and with it, on a thread of its own,
//       InitializeRemoteBallpark         eveMoniker.GetBallPark(solarsystemID).Bind(),
//                                        up to ten tries a second apart
//     sm.RemoteSvc('beyonce').GetFormations()
//     __bp.Start()                       the park begins to tick
//
// A ticking park is called every frame with the client's sim clock, and steps
// once for each second of that clock gone by (Park.onTick). So it steps once a
// second, and more slowly when the server has slowed the pilot's clock
// (pilotClock.js). Its first frame is the next one after Start, before the
// bind below has been answered.
//
// The server answers the bind with the ballpark's state (DoDestinyUpdate), and
// from then on sends what changes. Nothing else passes between the two about
// where things are: the park steps itself (destiny/park.js).
//
// One bound object serves the whole park. Everything the client asks of the
// ballpark (CmdGotoDirection, CmdWarpToStuff, CmdDock, UpdateStateRequest) goes
// to it, through michelle.GetRemotePark().
//
// When the client is told its sim clock has been rebased (DoSimClockRebase,
// with the old reading and the new) michelle moves the park's own times by the
// difference (michelle.DoSimClockRebase, Ballpark::AdjustTimes). eve.js sends
// that as a notice when a pilot enters space and when time dilation changes.
//
// Not here: the formations GetFormations answers with (they feed the FORMATION
// mode, which is not ported).
//
// NOT THE CLIENT'S: a drone of the pilot's own that is in the park with no
// state of its own (park.stateByDroneID) for DRONE_STATE_GRACE_MS. The client
// learns its drones from the state's drone rows and from OnDroneStateChange,
// and only those; a drone that misses both stays in space unrecallable, and
// CmdReconnectToDrones does not help, because the server reconnects only a
// drone nobody controls. Seen 2026-10-10: five drones launched on landing,
// owned and controlled by the pilot's ship on the server, absent from the
// park's states for the whole fight; UpdateStateRequest brought all five back.
// So a pilot's space asks for the whole state for each such drone, and asks
// again while the answer leaves it out: seen 2026-10-10 20:39, an answer with
// no drone rows at all while the server held eighteen controlled drones in the
// bubble; the same question two minutes later was answered in full.
//
// ⚠ AND IT NEVER STOPS ASKING while the drone stays so, only asks less often.
// Seen 2026-10-12 14:31: three asks in 36 s after a landing, all answered
// without the five drones, and then nothing more; a bot flying the pilot could
// not see its own drones for eleven minutes and sent a launch it could not make
// on every tick. After the first DRONE_STATE_ASKS the asking goes on every
// DRONE_STATE_SLOW_RETRY_MS for as long as the drone is in space with no state.
//
// ⚠ BUT A LOST DRONE HAS NO STATE TO GIVE. The server states only the drones a
// ship controls (droneRuntime buildDroneStateRows: controllerID > 0), and when
// a session ends it lets go of every drone that session's ship flew
// (handleControllerLost), telling it with an OnDroneStateChange of owner 0,
// which michelle (1497) answers by dropping the state. So a pilot that signs in
// with drones still out finds them in its park's first state with no row at
// all, as the retail client does, and no asking changes that: they wait to be
// reconnected or scooped. Seen 2026-11-29: a BFF rebuild with five drones out,
// and the asking every 30 s for minutes. A drone already without a state in
// the park's first state is asked about DRONE_STATE_ASKS times, in case the
// first answer left it out, and then left alone. Once it has a state, it is
// treated as any other drone.
//
// ⚠ NOT THE CLIENT'S EITHER: a bound park without a valid state asks for the
// whole state again, and goes on asking until it has one. The client asks once
// when its park loses its place (Park.RequestReset) and never again; if that
// answer is lost, the park drops every update for good. Seen 2026-10-14 12:00:
// a reset in a fight, an answer that joined a tick already queued and was never
// read (destiny/park.js flushState), and a pilot shown an empty grid for ten
// minutes. INVALID_STATE_GRACE_MS after the park goes without a state it asks,
// then every INVALID_STATE_RETRY_MS for INVALID_STATE_ASKS asks, then every
// INVALID_STATE_SLOW_RETRY_MS for as long as it lasts. Each reset and each ask
// is on record (onError, "state").

/** How long a bound park may go without a valid state before the whole state is asked for again. */
const INVALID_STATE_GRACE_MS = 5000;
/** How long after asking it is asked again, while the park still has none; how many times at that pace; and the pace after. */
const INVALID_STATE_RETRY_MS = 15000;
const INVALID_STATE_ASKS = 3;
const INVALID_STATE_SLOW_RETRY_MS = 30000;

/** How long a drone of the pilot's may be in the park with no state before the whole state is asked for. */
const DRONE_STATE_GRACE_MS = 5000;
/** How long after asking it is asked again, while the drone still has no state; and how many times at that pace. */
const DRONE_STATE_RETRY_MS = 15000;
const DRONE_STATE_ASKS = 3;
/** How long after asking it is asked again once those are spent, for as long as the drone stays so. */
const DRONE_STATE_SLOW_RETRY_MS = 30000;
/** invCategories: Drone. */
const CATEGORY_DRONE = 18;

const { Ballpark } = require("./destiny/ballpark");
const { Park } = require("./destiny/park");
const { SimClock } = require("./simClock");

/** InitializeRemoteBallpark: tries, and the wait between them. */
const BIND_TRIES = 10;
const BIND_RETRY_MS = 1000;
/** How often the park is shown the clock. The client does it every frame it draws; a park needs it only often enough to step on time. */
const FRAME_MS = 50;
/** blue counts in 100 ns; the park's clock in milliseconds. */
const BLUE_TICKS_PER_MS = 10_000n;

/** The two readings of a DoSimClockRebase, as a difference in milliseconds; null if they are not two whole numbers. */
function rebaseDelta(times) {
  const pair = Array.isArray(times) ? times : times && Array.isArray(times.items) ? times.items : null;
  if (!pair || pair.length !== 2) return null;
  try {
    const [from, to] = pair.map((value) => BigInt(value));
    return Number(to - from) / Number(BLUE_TICKS_PER_MS);
  } catch {
    return null;
  }
}

/**
 * `session` is the pilot's game-port session. `simTime()` reads the pilot's
 * sim clock, in milliseconds (pilotClock.js); left out, the park has a clock
 * of its own that runs with the real one. `onError(error, what)` is told of
 * anything that goes wrong in the park's own time (a tick, an update, the
 * bind), since nobody is waiting on those.
 */
function createPilotSpace({
  session,
  solarSystemID,
  frameMs = FRAME_MS,
  simTime = null,
  startTicking = (tick, ms) => setInterval(tick, ms),
  stopTicking = (timer) => clearInterval(timer),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onError = () => {},
  onPost = null,
  // michelle.AddBallpark's own asking for the formations; a pilot's transport gives it one that asks the server once.
  askFormations = () => session.call("beyonce", "GetFormations", []),
  now = () => Date.now(),
} = {}) {
  let timer = null;
  let released = false;
  let remotePark = null;
  let formations = null;
  let bound = null;
  const park = new Park({
    ballpark: new Ballpark({ onPost }),
    // Whose drones the park keeps the states of: the session's character's, and those its ship controls.
    pilot: () => ({ charID: session.attributes?.charid ?? null, shipID: session.attributes?.shipid ?? null }),
    // Park.RequestReset: the park has lost its place and asks for the whole state again.
    requestState: () => {
      if (remotePark === null) return; // not bound yet, or let go
      Promise.resolve(session.callBound(remotePark, "UpdateStateRequest", [])).catch((error) => onError(error, "UpdateStateRequest"));
    },
  });
  // An entry the park could not apply is not thrown: the park goes on to the next, as the client does. It is still worth knowing.
  park.onFail = (name, error) => onError(error ?? new Error("the entry could not be applied"), `entry ${name}`);
  // The client logs a reset ("Failed to synchronize to ... Requesting new state"); so is it here.
  park.onReset = (reason) => onError(new Error(`the park lost its place (${reason ?? "no reason given"}); ${remotePark === null ? "not bound, nobody to ask" : "the whole state was asked for"}`), "state");
  const ownClock = simTime === null ? new SimClock(Date.now()) : null;
  const readClock = simTime ?? (() => ownClock.frame(Date.now()));
  /** One frame: the park is shown the clock, and steps if a second of it has gone by. */
  const frame = () => {
    guard("tick", () => park.onTick(readClock()));
    guard("drone state", lostDrones);
    guard("state", noState);
  };

  /** Since when the bound park has had no valid state, and how often and when last the whole state was asked for. */
  let stateless = null;
  /** See "NOT THE CLIENT'S EITHER" above: a bound park without a valid state asks for one until it has one. */
  function noState() {
    if (park.validState || remotePark === null) {
      stateless = null;
      return;
    }
    const at = now();
    stateless ??= { since: at, asks: 0, askedAt: null };
    const wait = stateless.asks === 0 ? INVALID_STATE_GRACE_MS
      : stateless.asks < INVALID_STATE_ASKS ? INVALID_STATE_RETRY_MS : INVALID_STATE_SLOW_RETRY_MS;
    if (at - (stateless.askedAt ?? stateless.since) < wait) return;
    stateless.asks += 1;
    stateless.askedAt = at;
    park.requestState();
    const pace = stateless.asks <= INVALID_STATE_ASKS ? `ask ${stateless.asks} of ${INVALID_STATE_ASKS}`
      : `ask ${stateless.asks}, every ${INVALID_STATE_SLOW_RETRY_MS / 1000} s while it lasts`;
    onError(new Error(`the park has had no valid state for ${Math.round((at - stateless.since) / 1000)} s; the whole state was asked for again (${pace})`), "state");
  }

  // The pilot's drones the park has no state for, each with since when, and how often and when last the whole state was asked for.
  const strays = new Map();
  // See "A LOST DRONE HAS NO STATE TO GIVE" above: the pilot's drones that had no state in the park's first state and
  // have had none since. Null until the park has had a state.
  let lostAtStart = null;
  // Whether it has been said that the asking about them stopped, so that it is said once.
  let lostAtStartTold = false;
  /** The pilot's own drones in the park (its slim items) that have no state of their own. */
  function statelessDrones() {
    const charID = Number(session.attributes?.charid);
    if (!park.validState || !Number.isFinite(charID) || !park.slimItems) return [];
    const stray = [];
    for (const [id, slim] of park.slimItems) {
      if (Number(slim.get("categoryID")) !== CATEGORY_DRONE || Number(slim.get("ownerID")) !== charID) continue;
      if (park.ballpark.balls.has(id) && !park.stateByDroneID.has(id)) stray.push(id);
    }
    return stray;
  }
  /** See "NOT THE CLIENT'S" above: a drone stateless past the grace asks for the whole state, and asks again while it stays so. */
  function lostDrones() {
    const stray = new Set(statelessDrones());
    if (park.validState) {
      lostAtStart ??= new Set(stray);
      // One that has had a state, or has gone, is no longer one of them.
      for (const id of lostAtStart) if (!stray.has(id)) lostAtStart.delete(id);
    }
    // A drone that has its state again, or has gone, starts over if it strays again.
    for (const id of strays.keys()) if (!stray.has(id)) strays.delete(id);
    const at = now();
    const due = [];
    const leftAlone = [];
    for (const id of stray) {
      if (!strays.has(id)) strays.set(id, { since: at, asks: 0, askedAt: null });
      const each = strays.get(id);
      const wait = each.asks === 0 ? DRONE_STATE_GRACE_MS
        : each.asks < DRONE_STATE_ASKS ? DRONE_STATE_RETRY_MS : DRONE_STATE_SLOW_RETRY_MS;
      if (at - (each.askedAt ?? each.since) < wait) continue;
      if (lostAtStart !== null && lostAtStart.has(id) && each.asks >= DRONE_STATE_ASKS) leftAlone.push(id);
      else due.push(id);
    }
    if (leftAlone.length > 0 && !lostAtStartTold) {
      lostAtStartTold = true;
      onError(new Error(`${leftAlone.length} of the pilot's drones in space have had no state since the park's first state (${leftAlone.join(", ")}), after ${DRONE_STATE_ASKS} asks: no ship controls them (left in space when a session ended), and they are not asked about again`), "drone state");
    }
    if (due.length === 0 || remotePark === null) return;
    for (const id of due) {
      const each = strays.get(id);
      each.asks += 1;
      each.askedAt = at;
    }
    // ⚠ ASKED FOR, NOT RESET. Park.RequestReset would also mark the park invalid until the state comes, and
    // every update meanwhile is dropped; seen 2026-10-10 20:01, two pilots blind for minutes when the answer
    // did not come. The park the pilot has is good but for these drones: it keeps flying on it, and the
    // state replaces it whenever the server sends one.
    park.requestState();
    // Told as the park's other troubles are, so that each time it happens is on record.
    const asks = Math.max(...due.map((id) => strays.get(id).asks));
    const pace = asks <= DRONE_STATE_ASKS ? `ask ${asks} of ${DRONE_STATE_ASKS}`
      : `ask ${asks}, every ${DRONE_STATE_SLOW_RETRY_MS / 1000} s while it lasts`;
    onError(new Error(`${due.length} of the pilot's drones in space had no state (${due.join(", ")}); the whole state was asked for (${pace})`), "drone state");
  }
  const guard = (what, action) => {
    try {
      action();
    } catch (error) {
      onError(error, what);
    }
  };

  async function bind() {
    for (let tries = BIND_TRIES; tries > 0 && !released; tries -= 1) {
      try {
        remotePark = (await session.bind("beyonce", solarSystemID)).objectID;
        return remotePark;
      } catch (error) {
        onError(error, "bind");
        if (tries > 1) await sleep(BIND_RETRY_MS);
      }
    }
    return null;
  }

  /** Michelle.AddBallpark. Resolves once the park is ticking and the remote ballpark is bound, or cannot be. */
  function start() {
    bound ??= (async () => {
      try {
        formations = await askFormations();
      } catch (error) {
        onError(error, "GetFormations");
      }
      if (released) return null;
      timer = startTicking(frame, frameMs);
      frame();
      return bind();
    })();
    return bound;
  }

  /** A notification from the session. True when it was the ballpark's. */
  function feed(notification) {
    if (released) return false;
    if (notification.method === "DoDestinyUpdate") {
      guard("DoDestinyUpdate", () => park.doDestinyUpdate(notification.args[0], notification.args[1], notification.args[2]));
      return true;
    }
    if (notification.method === "DoDestinyUpdates") {
      guard("DoDestinyUpdates", () => park.doDestinyUpdates(notification.args[0]));
      return true;
    }
    if (notification.method === "DoSimClockRebase") {
      const delta = rebaseDelta(Array.isArray(notification.args) ? notification.args[0] : null);
      if (delta !== null) park.adjustTimes(delta);
      return true;
    }
    // michelle.OnDroneStateChange and OnDroneActivityChange (265, 270): a drone's notice of its own goes to the
    // park, as the entry of a ballpark update does. The notice is the page's to hear as well.
    if (notification.method === "OnDroneStateChange" && Array.isArray(notification.args)) {
      guard("OnDroneStateChange", () => park.OnDroneStateChange(...notification.args));
    }
    if (notification.method === "OnDroneActivityChange" && Array.isArray(notification.args)) {
      guard("OnDroneActivityChange", () => park.OnDroneActivityChange(...notification.args));
    }
    return false;
  }

  /** Michelle.RemoveBallpark: the park stops, and its remote ballpark is let go. */
  function release() {
    if (released) return;
    released = true;
    if (timer !== null) stopTicking(timer);
    timer = null;
    remotePark = null;
    stateless = null;
  }

  return {
    solarSystemID,
    park,
    /** The reading of the clock the park is stepped by, in milliseconds: what a ball is drawn at (Ballpark.drawn). */
    simTime: readClock,
    start,
    feed,
    release,
    /** The bound remote ballpark's "N=...", once it is bound; null if it could not be. */
    remote: () => start(),
    get remotePark() {
      return remotePark;
    },
    get formations() {
      return formations;
    },
    get released() {
      return released;
    },
  };
}

module.exports = { BIND_TRIES, FRAME_MS, INVALID_STATE_GRACE_MS, INVALID_STATE_RETRY_MS, INVALID_STATE_ASKS, INVALID_STATE_SLOW_RETRY_MS, createPilotSpace, rebaseDelta };
