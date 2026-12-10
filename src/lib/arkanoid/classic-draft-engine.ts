/** Ported from GearUp UI ARKANOID-classic-draft.html (Soft #266); Soft #267 power-ups + ball faces; Soft #268 trick density + ball visual scale. */

import { pickRandomBallFaceIndex } from "@/lib/arkanoid/ball-faces";
import { applyClassicPowerBricks } from "@/lib/arkanoid/classic-trick-placement";
import { ARKANOID_DISPLAY_NAME } from "@/lib/arkanoid/meta";

export const ARKANOID_CANVAS_W = 560;
export const ARKANOID_CANVAS_H = 720;
export const ARKANOID_COLS = 14;
export const ARKANOID_ROWS = 8;
export const ARKANOID_LIVES_START = 3;

/** Physics / collision radius — unchanged when visual draw radius scales (Soft #268). */
export const ARKANOID_BALL_COLLISION_R = 6;

/** Second ball from multi power-up moves at this fraction of the source ball speed (persists via speedFactor). */
export const ARKANOID_MULTIBALL_SPAWN_SPEED_RATIO = 0.2;

export const ARKANOID_BRICK_LAYOUT = {
  top: 64,
  left: 16,
  right: 16,
  gap: 3,
  brickH: 16,
  rowGap: 3,
  rows: ARKANOID_ROWS,
} as const;

export const ARKANOID_PADDLE_BASE_W = 88;
export const ARKANOID_PADDLE_WIDE_MUL = 1.5;
export const ARKANOID_PADDLE_WIDE_CAP_MUL = 2;

export const ARKANOID_POWER_LABEL: Record<ArkanoidPowerKind, string> = {
  widen: "擋板變長",
  multi: "兩個球",
  slow: "球變慢",
  fast: "球變快",
  extraLife: "加一命",
};

export const ARKANOID_BRICK_COLORS = [
  "#ff3b4e",
  "#ff6a2b",
  "#ffb000",
  "#ffe14a",
  "#3ddc84",
  "#2ec5e8",
  "#4b7cff",
  "#d45cff",
] as const;

export type ArkanoidGameMode = "start" | "ready" | "play" | "paused" | "over" | "win";

export type ArkanoidPowerKind = "widen" | "multi" | "slow" | "fast" | "extraLife";

export interface ArkanoidBrick {
  x: number;
  y: number;
  w: number;
  h: number;
  live: boolean;
  color: string;
  powerUp?: ArkanoidPowerKind;
}

export interface ArkanoidBall {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  stuck: boolean;
  faceIndex: number;
  /** Per-ball speed tier (1 = normal); paddle cap scales with this so multiball tiers stay separated. */
  speedFactor: number;
}

export interface ArkanoidClassicState {
  mode: ArkanoidGameMode;
  score: number;
  lives: number;
  paddle: { x: number; y: number; w: number; h: number; vx: number };
  balls: ArkanoidBall[];
  bricks: ArkanoidBrick[];
  keys: { l: boolean; r: boolean };
  pointerX: number | null;
  widenRemaining: number;
  widenWidthMul: number;
  slowRemaining: number;
  fastRemaining: number;
  appliedSpeedMul: number;
  powerToast: string | null;
  powerToastRemaining: number;
}

const WIDEN_DURATION_S = 8;
const SPEED_MOD_DURATION_S = 8;
const SLOW_SPEED_MUL = 0.7;
const FAST_SPEED_MUL = 1.3;

function createBall(stuck: boolean, randomUnit: () => number): ArkanoidBall {
  return {
    x: 0,
    y: 0,
    r: ARKANOID_BALL_COLLISION_R,
    vx: 0,
    vy: 0,
    stuck,
    faceIndex: pickRandomBallFaceIndex(randomUnit),
    speedFactor: 1,
  };
}

function speedMulFromTimers(slowRemaining: number, fastRemaining: number): number {
  if (slowRemaining > 0) return SLOW_SPEED_MUL;
  if (fastRemaining > 0) return FAST_SPEED_MUL;
  return 1;
}

function applySpeedMulToBalls(state: ArkanoidClassicState, nextMul: number) {
  const prev = state.appliedSpeedMul;
  if (prev === nextMul) return;
  const ratio = nextMul / prev;
  for (const b of state.balls) {
    if (b.stuck) continue;
    b.vx *= ratio;
    b.vy *= ratio;
  }
  state.appliedSpeedMul = nextMul;
}

function syncPaddleWidth(state: ArkanoidClassicState) {
  const mul = state.widenRemaining > 0 ? state.widenWidthMul : 1;
  state.paddle.w = ARKANOID_PADDLE_BASE_W * mul;
}

function showPowerToast(state: ArkanoidClassicState, kind: ArkanoidPowerKind) {
  state.powerToast = ARKANOID_POWER_LABEL[kind];
  state.powerToastRemaining = 1.4;
}

export function applyPowerUp(
  state: ArkanoidClassicState,
  kind: ArkanoidPowerKind,
  randomUnit: () => number = Math.random
) {
  showPowerToast(state, kind);
  switch (kind) {
    case "widen":
      state.widenRemaining = WIDEN_DURATION_S;
      state.widenWidthMul = Math.min(
        ARKANOID_PADDLE_WIDE_CAP_MUL,
        state.widenWidthMul <= 1
          ? ARKANOID_PADDLE_WIDE_MUL
          : state.widenWidthMul * ARKANOID_PADDLE_WIDE_MUL
      );
      syncPaddleWidth(state);
      break;
    case "extraLife":
      state.lives += 1;
      break;
    case "multi": {
      const active = state.balls.filter((b) => !b.stuck);
      const source = active[0] ?? state.balls[0];
      if (!source || state.balls.length >= 2) break;
      const twin = createBall(false, randomUnit);
      twin.x = source.x;
      twin.y = source.y;
      twin.speedFactor = source.speedFactor * ARKANOID_MULTIBALL_SPAWN_SPEED_RATIO;
      twin.vx = source.vx * ARKANOID_MULTIBALL_SPAWN_SPEED_RATIO;
      twin.vy = source.vy * ARKANOID_MULTIBALL_SPAWN_SPEED_RATIO;
      state.balls.push(twin);
      break;
    }
    case "slow":
      state.fastRemaining = 0;
      state.slowRemaining = SPEED_MOD_DURATION_S;
      applySpeedMulToBalls(state, speedMulFromTimers(state.slowRemaining, state.fastRemaining));
      break;
    case "fast":
      state.slowRemaining = 0;
      state.fastRemaining = SPEED_MOD_DURATION_S;
      applySpeedMulToBalls(state, speedMulFromTimers(state.slowRemaining, state.fastRemaining));
      break;
    default:
      break;
  }
}

export function createClassicState(): ArkanoidClassicState {
  const W = ARKANOID_CANVAS_W;
  const H = ARKANOID_CANVAS_H;
  const state: ArkanoidClassicState = {
    mode: "start",
    score: 0,
    lives: ARKANOID_LIVES_START,
    paddle: { x: W / 2, y: H - 36, w: ARKANOID_PADDLE_BASE_W, h: 12, vx: 0 },
    balls: [createBall(true, Math.random)],
    bricks: makeClassicBricks(),
    keys: { l: false, r: false },
    pointerX: null,
    widenRemaining: 0,
    widenWidthMul: 1,
    slowRemaining: 0,
    fastRemaining: 0,
    appliedSpeedMul: 1,
    powerToast: null,
    powerToastRemaining: 0,
  };
  resetClassicBall(state, true);
  return state;
}

export function makeClassicBricks(
  W = ARKANOID_CANVAS_W,
  COLS = ARKANOID_COLS,
  ROWS = ARKANOID_ROWS
): ArkanoidBrick[] {
  const { top, left, right, gap, brickH, rowGap } = ARKANOID_BRICK_LAYOUT;
  const bw = (W - left - right - gap * (COLS - 1)) / COLS;
  const bricks: ArkanoidBrick[] = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      bricks.push({
        x: left + c * (bw + gap),
        y: top + r * (rowGap + brickH),
        w: bw,
        h: brickH,
        live: true,
        color: ARKANOID_BRICK_COLORS[r] ?? "#888",
      });
    }
  }
  applyClassicPowerBricks(bricks, COLS, ROWS);
  return bricks;
}

export function resetClassicBall(
  state: ArkanoidClassicState,
  stuck: boolean,
  randomUnit: () => number = Math.random
) {
  const p = state.paddle;
  const b = createBall(stuck, randomUnit);
  b.x = p.x;
  b.y = p.y - p.h / 2 - b.r - 1;
  state.balls = [b];
  state.appliedSpeedMul = speedMulFromTimers(state.slowRemaining, state.fastRemaining);
}

export function setClassicPaddleX(state: ArkanoidClassicState, x: number) {
  const W = ARKANOID_CANVAS_W;
  const half = state.paddle.w / 2;
  state.paddle.x = Math.max(half + 8, Math.min(W - half - 8, x));
  for (const b of state.balls) {
    if (b.stuck) {
      b.x = state.paddle.x;
      b.y = state.paddle.y - state.paddle.h / 2 - b.r - 1;
    }
  }
}

export function classicLaunch(
  state: ArkanoidClassicState,
  randomUnit: () => number = Math.random
): ArkanoidOverlay | null {
  if (state.mode === "start" || state.mode === "over" || state.mode === "win") {
    startClassicGame(state, randomUnit);
    return { visible: false };
  }
  if (state.mode === "paused") {
    state.mode = "play";
    return { visible: false };
  }
  if (state.mode !== "ready" && !(state.mode === "play" && state.balls.some((b) => b.stuck))) {
    return null;
  }
  const dir = randomUnit() * 0.6 - 0.3;
  for (const b of state.balls) {
    if (!b.stuck) continue;
    b.stuck = false;
    b.vx = 220 * Math.sin(dir) * state.appliedSpeedMul;
    b.vy = -320 * state.appliedSpeedMul;
    b.faceIndex = pickRandomBallFaceIndex(randomUnit);
  }
  state.mode = "play";
  return { visible: false };
}

export function startClassicGame(
  state: ArkanoidClassicState,
  randomUnit: () => number = Math.random
) {
  const W = ARKANOID_CANVAS_W;
  state.score = 0;
  state.lives = ARKANOID_LIVES_START;
  state.paddle.x = W / 2;
  state.paddle.vx = 0;
  state.widenRemaining = 0;
  state.widenWidthMul = 1;
  state.slowRemaining = 0;
  state.fastRemaining = 0;
  state.appliedSpeedMul = 1;
  state.powerToast = null;
  state.powerToastRemaining = 0;
  syncPaddleWidth(state);
  state.bricks = makeClassicBricks();
  state.mode = "ready";
  resetClassicBall(state, true, randomUnit);
}

export interface ArkanoidOverlay {
  visible: boolean;
  title?: string;
  message?: string;
  button?: string;
}

export function classicPause(state: ArkanoidClassicState): ArkanoidOverlay | null {
  if (state.mode !== "play") return null;
  state.mode = "paused";
  return {
    visible: true,
    title: "PAUSED",
    message: "空白鍵或點擊繼續",
    button: "繼續",
  };
}

export function classicMaybeWin(state: ArkanoidClassicState): ArkanoidOverlay | null {
  if (!state.bricks.every((b) => !b.live)) return null;
  state.mode = "win";
  return {
    visible: true,
    title: "YOU WIN",
    message: `SCORE ${state.score}`,
    button: "再來一次",
  };
}

export function classicLoseLife(
  state: ArkanoidClassicState,
  randomUnit: () => number = Math.random
): ArkanoidOverlay | null {
  state.lives -= 1;
  state.slowRemaining = 0;
  state.fastRemaining = 0;
  state.appliedSpeedMul = 1;
  if (state.lives <= 0) {
    state.mode = "over";
    return {
      visible: true,
      title: "GAME OVER",
      message: `SCORE ${state.score}`,
      button: "再來一次",
    };
  }
  state.mode = "ready";
  resetClassicBall(state, true, randomUnit);
  return null;
}

function tickPowerTimers(state: ArkanoidClassicState, dt: number) {
  if (state.widenRemaining > 0) {
    state.widenRemaining = Math.max(0, state.widenRemaining - dt);
    if (state.widenRemaining <= 0) state.widenWidthMul = 1;
    syncPaddleWidth(state);
  }
  if (state.slowRemaining > 0) {
    state.slowRemaining = Math.max(0, state.slowRemaining - dt);
  }
  if (state.fastRemaining > 0) {
    state.fastRemaining = Math.max(0, state.fastRemaining - dt);
  }
  applySpeedMulToBalls(state, speedMulFromTimers(state.slowRemaining, state.fastRemaining));

  if (state.powerToastRemaining > 0) {
    state.powerToastRemaining = Math.max(0, state.powerToastRemaining - dt);
    if (state.powerToastRemaining <= 0) state.powerToast = null;
  }
}

function stepBall(state: ArkanoidClassicState, b: ArkanoidBall, dt: number): ArkanoidOverlay | null {
  if (b.stuck) return null;

  const W = ARKANOID_CANVAS_W;
  const H = ARKANOID_CANVAS_H;
  const p = state.paddle;

  b.x += b.vx * dt;
  b.y += b.vy * dt;

  if (b.x - b.r < 8) {
    b.x = 8 + b.r;
    b.vx = Math.abs(b.vx);
  }
  if (b.x + b.r > W - 8) {
    b.x = W - 8 - b.r;
    b.vx = -Math.abs(b.vx);
  }
  if (b.y - b.r < 8) {
    b.y = 8 + b.r;
    b.vy = Math.abs(b.vy);
  }
  if (b.y - b.r > H + 20) {
    return null;
  }

  if (
    b.vy > 0 &&
    b.y + b.r >= p.y - p.h / 2 &&
    b.y - b.r <= p.y + p.h / 2 &&
    b.x >= p.x - p.w / 2 &&
    b.x <= p.x + p.w / 2
  ) {
    const hit = (b.x - p.x) / (p.w / 2);
    const ang = hit * 1.05;
    const tierCap = 460 * b.speedFactor;
    const tierAccel = 8 * b.speedFactor;
    const spd = Math.min(tierCap, Math.hypot(b.vx, b.vy) + tierAccel);
    b.vx = spd * Math.sin(ang);
    b.vy = -Math.abs(spd * Math.cos(ang));
    b.y = p.y - p.h / 2 - b.r;
  }

  for (const br of state.bricks) {
    if (!br.live) continue;
    if (
      b.x + b.r < br.x ||
      b.x - b.r > br.x + br.w ||
      b.y + b.r < br.y ||
      b.y - b.r > br.y + br.h
    ) {
      continue;
    }
    br.live = false;
    state.score += 10;
    const power = br.powerUp;
    const overlapX = Math.min(b.x + b.r - br.x, br.x + br.w - (b.x - b.r));
    const overlapY = Math.min(b.y + b.r - br.y, br.y + br.h - (b.y - b.r));
    if (overlapX < overlapY) b.vx *= -1;
    else b.vy *= -1;
    if (power) applyPowerUp(state, power);
    const win = classicMaybeWin(state);
    if (win) return win;
    break;
  }

  return null;
}

export function classicStep(state: ArkanoidClassicState, dt: number): ArkanoidOverlay | null {
  if (state.mode !== "play" && state.mode !== "ready") return null;

  tickPowerTimers(state, dt);

  const p = state.paddle;
  const speed = 420;
  if (state.keys.l) setClassicPaddleX(state, p.x - speed * dt);
  if (state.keys.r) setClassicPaddleX(state, p.x + speed * dt);
  if (state.pointerX != null) setClassicPaddleX(state, state.pointerX);

  if (state.mode === "ready") return null;

  const lost: ArkanoidBall[] = [];
  let overlay: ArkanoidOverlay | null = null;

  for (const b of state.balls) {
    const result = stepBall(state, b, dt);
    if (result) overlay = result;
    if (b.y - b.r > ARKANOID_CANVAS_H + 20) lost.push(b);
  }

  if (lost.length) {
    state.balls = state.balls.filter((ball) => !lost.includes(ball));
    if (state.balls.length === 0) {
      return classicLoseLife(state);
    }
  }

  return overlay;
}

export function initialClassicOverlay(): ArkanoidOverlay {
  return {
    visible: true,
    title: ARKANOID_DISPLAY_NAME,
    message: "空白鍵或點擊發射",
    button: "開始",
  };
}

export function clientXToCanvas(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  canvasLogicalW = ARKANOID_CANVAS_W
): number {
  return (clientX - rectLeft) * (canvasLogicalW / rectWidth);
}

/** @deprecated Use state.balls — kept for tests migrating gradually */
export function primaryBall(state: ArkanoidClassicState): ArkanoidBall {
  return state.balls[0];
}