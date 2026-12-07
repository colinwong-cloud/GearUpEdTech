/** Ported from GearUp UI ARKANOID-classic-draft.html (Soft #266 source of truth). */

export const ARKANOID_CANVAS_W = 560;
export const ARKANOID_CANVAS_H = 720;
export const ARKANOID_COLS = 14;
export const ARKANOID_ROWS = 8;
export const ARKANOID_LIVES_START = 3;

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

export interface ArkanoidBrick {
  x: number;
  y: number;
  w: number;
  h: number;
  live: boolean;
  color: string;
}

export interface ArkanoidClassicState {
  mode: ArkanoidGameMode;
  score: number;
  lives: number;
  paddle: { x: number; y: number; w: number; h: number; vx: number };
  ball: { x: number; y: number; r: number; vx: number; vy: number; stuck: boolean };
  bricks: ArkanoidBrick[];
  keys: { l: boolean; r: boolean };
  pointerX: number | null;
}

export function createClassicState(): ArkanoidClassicState {
  const W = ARKANOID_CANVAS_W;
  const H = ARKANOID_CANVAS_H;
  const state: ArkanoidClassicState = {
    mode: "start",
    score: 0,
    lives: ARKANOID_LIVES_START,
    paddle: { x: W / 2, y: H - 36, w: 88, h: 12, vx: 0 },
    ball: { x: W / 2, y: H - 52, r: 6, vx: 0, vy: 0, stuck: true },
    bricks: makeClassicBricks(),
    keys: { l: false, r: false },
    pointerX: null,
  };
  resetClassicBall(state, true);
  return state;
}

export function makeClassicBricks(
  W = ARKANOID_CANVAS_W,
  COLS = ARKANOID_COLS,
  ROWS = ARKANOID_ROWS
): ArkanoidBrick[] {
  const gap = 3;
  const top = 64;
  const left = 16;
  const right = 16;
  const bw = (W - left - right - gap * (COLS - 1)) / COLS;
  const bh = 16;
  const bricks: ArkanoidBrick[] = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      bricks.push({
        x: left + c * (bw + gap),
        y: top + r * (bh + gap),
        w: bw,
        h: bh,
        live: true,
        color: ARKANOID_BRICK_COLORS[r] ?? "#888",
      });
    }
  }
  return bricks;
}

export function resetClassicBall(state: ArkanoidClassicState, stuck: boolean) {
  const p = state.paddle;
  const b = state.ball;
  b.x = p.x;
  b.y = p.y - p.h / 2 - b.r - 1;
  b.vx = 0;
  b.vy = 0;
  b.stuck = stuck;
}

export function setClassicPaddleX(state: ArkanoidClassicState, x: number) {
  const W = ARKANOID_CANVAS_W;
  const half = state.paddle.w / 2;
  state.paddle.x = Math.max(half + 8, Math.min(W - half - 8, x));
  if (state.ball.stuck) resetClassicBall(state, true);
}

export function classicLaunch(
  state: ArkanoidClassicState,
  randomUnit: () => number = Math.random
): ArkanoidOverlay | null {
  if (state.mode === "start" || state.mode === "over" || state.mode === "win") {
    startClassicGame(state);
    return { visible: false };
  }
  if (state.mode === "paused") {
    state.mode = "play";
    return { visible: false };
  }
  if (state.mode !== "ready" && !(state.mode === "play" && state.ball.stuck)) {
    return null;
  }
  const dir = randomUnit() * 0.6 - 0.3;
  state.ball.stuck = false;
  state.ball.vx = 220 * Math.sin(dir);
  state.ball.vy = -320;
  state.mode = "play";
  return { visible: false };
}

export function startClassicGame(state: ArkanoidClassicState) {
  const W = ARKANOID_CANVAS_W;
  state.score = 0;
  state.lives = ARKANOID_LIVES_START;
  state.paddle.x = W / 2;
  state.paddle.vx = 0;
  state.bricks = makeClassicBricks();
  state.mode = "ready";
  resetClassicBall(state, true);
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

export function classicLoseLife(state: ArkanoidClassicState): ArkanoidOverlay | null {
  state.lives -= 1;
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
  resetClassicBall(state, true);
  return null;
}

export function classicStep(state: ArkanoidClassicState, dt: number): ArkanoidOverlay | null {
  if (state.mode !== "play" && state.mode !== "ready") return null;

  const p = state.paddle;
  const speed = 420;
  if (state.keys.l) setClassicPaddleX(state, p.x - speed * dt);
  if (state.keys.r) setClassicPaddleX(state, p.x + speed * dt);
  if (state.pointerX != null) setClassicPaddleX(state, state.pointerX);

  const b = state.ball;
  if (b.stuck) return null;

  const W = ARKANOID_CANVAS_W;
  const H = ARKANOID_CANVAS_H;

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
    return classicLoseLife(state);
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
    const spd = Math.min(460, Math.hypot(b.vx, b.vy) + 8);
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
    const overlapX = Math.min(b.x + b.r - br.x, br.x + br.w - (b.x - b.r));
    const overlapY = Math.min(b.y + b.r - br.y, br.y + br.h - (b.y - b.r));
    if (overlapX < overlapY) b.vx *= -1;
    else b.vy *= -1;
    return classicMaybeWin(state);
  }

  return null;
}

export function initialClassicOverlay(): ArkanoidOverlay {
  return {
    visible: true,
    title: "ARKANOID",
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