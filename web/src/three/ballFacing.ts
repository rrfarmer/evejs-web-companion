// Which way the client draws a flying ball (CCP's destiny, Ball.cpp). A ship does not point where it moves: the park
// keeps a yaw, a pitch and a roll for each ball, eased once a tick toward the way it flies, slower the heavier the ball
// is (Ball::CalculateYawPitchRoll), and the client eases what it draws once more, every frame (ClientBall::GetValueAt).
// So a ship swings round and leans into the turn, also from rest, where its speed points the new way at once.
//
// Not ported: the turn an impact gives a ship (ProcessImpact), and missiles, which have rules of their own.

export interface Vec3 { readonly x: number; readonly y: number; readonly z: number }

/** What is read of a ball of the park (src/gamePort/destiny/ballpark.js). */
export interface FacingBall {
  readonly newPos: Vec3;
  readonly newVel: Vec3;
  readonly goto: Vec3;
  readonly mass: number;
  readonly mode: number;
  readonly effectStamp: number;
  readonly collisions: readonly unknown[];
  readonly oldTime: number;
  readonly newTime: number;
}

export interface FacingPark { readonly currentTime: number; readonly friction: number; readonly tickInterval: number; readonly dt: number }

/** Radians, in the client's own axes: yaw about y, then pitch about x, then roll about z; nought looks along +z. */
export interface Facing { readonly yaw: number; readonly pitch: number; readonly roll: number }

const TAU = Math.PI * 2;
const QUARTER = Math.PI / 2;
const WARP_MODE = 3; // DSTBALL_WARP
/** Ballpark's mRollSpeedAcceleration, mRollSpeedDecay, mRollAcceleration, mRollDecay (Ballpark.cpp 115). */
const ROLL_SPEED_ACCELERATION = -3.0, ROLL_SPEED_DECAY = -0.9, ROLL_ACCELERATION = 1.0, ROLL_DECAY = -0.5;
/** ClientBall::GetValueAt's easing of what is drawn, and how much faster the pitch goes. */
const DRAWN_FRICTION = 0.9, PITCH_FACTOR = 1.3;
/** The page may not draw for a while (a hidden tab); more steps than these change nothing that can be seen. */
const MOST_STEPS = 20;

const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

/** Modulo2pi: `target` as the same angle within half a turn of `from`. */
function nearest(from: number, target: number): number {
  return target - TAU * Math.round((target - from) / TAU);
}

interface State {
  tick: number;
  oldYaw: number; newYaw: number; yawDelta: number;
  oldPitch: number; newPitch: number;
  oldRoll: number; newRoll: number; rollSpeed: number;
  drawn: { yaw: number; pitch: number; roll: number };
  drawnAt: number | null;
}

function wayOf(direction: Vec3): { yaw: number; pitch: number } {
  const length = Math.hypot(direction.x, direction.y, direction.z);
  return {
    yaw: Math.atan2(direction.x, direction.z),
    pitch: length > 0 ? -Math.asin(clamp(direction.y / length, 1)) : 0,
  };
}

const towards = (ball: FacingBall): Vec3 =>
  ({ x: ball.goto.x - ball.newPos.x, y: ball.goto.y - ball.newPos.y, z: ball.goto.z - ball.newPos.z });

function firstState(ball: FacingBall, park: FacingPark): State {
  const v = ball.newVel;
  const { yaw, pitch } = wayOf(v.x || v.y || v.z ? v : towards(ball));
  return {
    tick: park.currentTime, oldYaw: yaw, newYaw: yaw, yawDelta: 0, oldPitch: pitch, newPitch: pitch,
    oldRoll: 0, newRoll: 0, rollSpeed: 0, drawn: { yaw, pitch, roll: 0 }, drawnAt: null,
  };
}

/** Ball::CalculateYawPitchRoll, once a tick. */
function step(state: State, ball: FacingBall, park: FacingPark): void {
  const { x: vx, y: vy, z: vz } = ball.newVel;
  const speed = Math.hypot(vx, vy, vz);
  const goal = towards(ball);
  let ease = ball.mass > 0 ? (100 * park.friction) / ball.mass : 100;
  let way: Vec3;
  if (speed === 0) way = goal;
  else {
    way = ball.newVel;
    if (ball.mode === WARP_MODE) {
      // Lining up, a ship turns to where it will warp, not to where it still drifts, unless it touches something.
      if (ball.effectStamp < 0) way = ball.collisions.length ? ball.newVel : goal;
      else {
        way = { x: 0, y: 0, z: 0 };
        // In warp a heavy ship turns faster as it gains speed.
        const ticks = park.currentTime - ball.effectStamp;
        if (ease < 1 && ticks !== 0) ease = Math.min(1, ease * Math.min(15, ticks * 2));
      }
    }
    // and a little toward its destination
    const far = Math.hypot(goal.x, goal.y, goal.z);
    const pull = far > 0 ? (speed * 0.3) / far : 0;
    way = { x: way.x + goal.x * pull, y: way.y + goal.y * pull, z: way.z + goal.z * pull };
  }
  const asked = wayOf(way);
  state.oldYaw = state.newYaw;
  state.oldPitch = state.newPitch;
  state.oldRoll = state.newRoll;
  const oldRollSpeed = state.rollSpeed;
  const part = ease * 0.5;
  state.newYaw = (state.oldYaw + part * nearest(state.oldYaw, asked.yaw)) / (1 + part);
  state.newPitch = (state.oldPitch + part * nearest(state.oldPitch, asked.pitch)) / (1 + part);
  state.yawDelta = Math.asin(Math.sin(state.newYaw - state.oldYaw));
  state.rollSpeed = clamp(oldRollSpeed + state.yawDelta * ROLL_SPEED_ACCELERATION + oldRollSpeed * ROLL_SPEED_DECAY * park.dt, QUARTER);
  state.newRoll = clamp(state.oldRoll + state.rollSpeed * ROLL_ACCELERATION * park.dt + state.oldRoll * ROLL_DECAY * park.dt, QUARTER);
}

/** The facing of each ball drawn, kept for as long as the park keeps the ball. */
export class BallFacings {
  private readonly states = new WeakMap<FacingBall, State>();

  /** Where `ball` points when the sim clock reads `simTime` (milliseconds). Ask once a frame. */
  at(ball: FacingBall, park: FacingPark, simTime: number): Facing {
    let state = this.states.get(ball);
    if (!state) this.states.set(ball, state = firstState(ball, park));
    for (let due = Math.min(MOST_STEPS, park.currentTime - state.tick); due > 0; due--) step(state, ball, park);
    state.tick = park.currentTime;
    // drawn two ticks back from the clock, as its place is (Ballpark.drawn)
    const shifted = simTime - 2 * park.tickInterval;
    if (ball.newTime === ball.oldTime) return state.drawn;
    const seconds = state.drawnAt === null ? 0 : Math.max(0, (shifted - state.drawnAt) / 1000);
    state.drawnAt = Math.max(shifted, state.drawnAt ?? shifted);
    const fraction = Math.max(0, Math.min(1, (shifted - ball.oldTime) / (ball.newTime - ball.oldTime)));
    const yaw = state.oldYaw + fraction * state.yawDelta;
    const pitch = state.oldPitch + fraction * (state.newPitch - state.oldPitch);
    const roll = state.oldRoll + fraction * (state.newRoll - state.oldRoll);
    const eased = (from: number, to: number, rate: number): number => (from + rate * to) / (1 + rate);
    const rate = DRAWN_FRICTION * seconds;
    state.drawn = {
      yaw: eased(state.drawn.yaw, nearest(state.drawn.yaw, yaw), rate),
      pitch: eased(state.drawn.pitch, nearest(state.drawn.pitch, pitch), rate * PITCH_FACTOR),
      roll: eased(state.drawn.roll, roll, rate),
    };
    return state.drawn;
  }
}
