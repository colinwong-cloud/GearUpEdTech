import { describe, expect, it } from "vitest";
import {
  ARKANOID_BALL_COLLISION_R,
  ARKANOID_COLS,
  ARKANOID_LIVES_START,
  ARKANOID_PADDLE_BASE_W,
  ARKANOID_PADDLE_WIDE_CAP_MUL,
  ARKANOID_PADDLE_WIDE_MUL,
  ARKANOID_ROWS,
  applyPowerUp,
  classicLaunch,
  classicLoseLife,
  classicMaybeWin,
  classicStep,
  createClassicState,
  makeClassicBricks,
  primaryBall,
  setClassicPaddleX,
  startClassicGame,
} from "@/lib/arkanoid/classic-draft-engine";
import { ARKANOID_BALL_FACE_COUNT } from "@/lib/arkanoid/ball-faces";
import {
  ARKANOID_BALL_VISUAL_R_NEAR_BRICK,
  ARKANOID_BALL_VISUAL_R_OPEN,
  computeBallVisualRadius,
} from "@/lib/arkanoid/ball-visual";
import {
  ARKANOID_TRICK_DENSITY,
  classicTrickTargetCount,
  countClassicTrickBricks,
} from "@/lib/arkanoid/classic-trick-placement";

describe("arkanoid classic draft engine", () => {
  it("builds the 14×8 brick grid", () => {
    expect(makeClassicBricks().length).toBe(ARKANOID_COLS * ARKANOID_ROWS);
  });

  it("places ~20% trick bricks with all five kinds and rare extra life", () => {
    const bricks = makeClassicBricks();
    const power = bricks.filter((b) => b.powerUp);
    const total = bricks.length;
    expect(countClassicTrickBricks(bricks)).toBe(classicTrickTargetCount(total));
    expect(power.length / total).toBeCloseTo(ARKANOID_TRICK_DENSITY, 2);
    expect(new Set(power.map((b) => b.powerUp))).toEqual(
      new Set(["widen", "multi", "slow", "fast", "extraLife"])
    );
    expect(power.filter((b) => b.powerUp === "extraLife")).toHaveLength(1);
  });

  it("spreads trick marks across rows instead of one corner", () => {
    const bricks = makeClassicBricks();
    const power = bricks.filter((b) => b.powerUp);
    const perRow = new Map<number, number>();
    for (const b of power) {
      perRow.set(b.y, (perRow.get(b.y) ?? 0) + 1);
    }
    expect(perRow.size).toBeGreaterThanOrEqual(6);
    expect(Math.max(...perRow.values())).toBeLessThanOrEqual(4);
  });

  it("keeps collision radius fixed while visual radius grows in open play", () => {
    expect(primaryBall(createClassicState()).r).toBe(ARKANOID_BALL_COLLISION_R);
    const nearBrickY = 180;
    const openY = 520;
    expect(computeBallVisualRadius(nearBrickY, false)).toBe(ARKANOID_BALL_VISUAL_R_NEAR_BRICK);
    expect(computeBallVisualRadius(openY, false)).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
    expect(computeBallVisualRadius(openY, false)).toBeGreaterThan(ARKANOID_BALL_COLLISION_R);
    expect(computeBallVisualRadius(openY, true)).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
  });

  it("start overlay flow moves to ready and signals hide", () => {
    const state = createClassicState();
    const overlay = classicLaunch(state);
    expect(overlay).toEqual({ visible: false });
    expect(state.mode).toBe("ready");
  });

  it("starts ready with ball stuck on paddle", () => {
    const state = createClassicState();
    startClassicGame(state);
    expect(state.mode).toBe("ready");
    expect(primaryBall(state).stuck).toBe(true);
    expect(state.lives).toBe(ARKANOID_LIVES_START);
  });

  it("launch unsticks ball with upward vy", () => {
    const state = createClassicState();
    startClassicGame(state);
    classicLaunch(state, () => 0.5);
    expect(state.mode).toBe("play");
    expect(primaryBall(state).stuck).toBe(false);
    expect(primaryBall(state).vy).toBeLessThan(0);
  });

  it("assigns ball face index within eight slots on launch", () => {
    const state = createClassicState();
    startClassicGame(state);
    classicLaunch(state, () => 0);
    expect(primaryBall(state).faceIndex).toBeGreaterThanOrEqual(0);
    expect(primaryBall(state).faceIndex).toBeLessThan(ARKANOID_BALL_FACE_COUNT);
  });

  it("clamps paddle inside inner wall", () => {
    const state = createClassicState();
    setClassicPaddleX(state, 0);
    expect(state.paddle.x).toBeGreaterThan(40);
  });

  it("widen power-up expands paddle to 1.5× base", () => {
    const state = createClassicState();
    applyPowerUp(state, "widen");
    expect(state.paddle.w).toBeCloseTo(ARKANOID_PADDLE_BASE_W * ARKANOID_PADDLE_WIDE_MUL);
    expect(state.widenRemaining).toBe(8);
  });

  it("stacked widen refreshes timer and caps width at 2×", () => {
    const state = createClassicState();
    applyPowerUp(state, "widen");
    applyPowerUp(state, "widen");
    expect(state.paddle.w).toBeCloseTo(ARKANOID_PADDLE_BASE_W * ARKANOID_PADDLE_WIDE_CAP_MUL);
    applyPowerUp(state, "widen");
    expect(state.paddle.w).toBeCloseTo(ARKANOID_PADDLE_BASE_W * ARKANOID_PADDLE_WIDE_CAP_MUL);
  });

  it("multi power-up adds a second ball with its own face", () => {
    const state = createClassicState();
    startClassicGame(state);
    classicLaunch(state, () => 0.5);
    applyPowerUp(state, "multi", () => 0.99);
    expect(state.balls.length).toBe(2);
    expect(state.balls[1].faceIndex).toBeGreaterThanOrEqual(0);
    expect(state.balls[1].faceIndex).toBeLessThan(ARKANOID_BALL_FACE_COUNT);
  });

  it("extra life increments lives", () => {
    const state = createClassicState();
    const before = state.lives;
    applyPowerUp(state, "extraLife");
    expect(state.lives).toBe(before + 1);
  });

  it("detects win when all bricks cleared", () => {
    const state = createClassicState();
    state.bricks.forEach((b) => {
      b.live = false;
    });
    const overlay = classicMaybeWin(state);
    expect(state.mode).toBe("win");
    expect(overlay?.title).toBe("YOU WIN");
  });

  it("game over when lives exhausted", () => {
    const state = createClassicState();
    state.lives = 1;
    const overlay = classicLoseLife(state);
    expect(state.mode).toBe("over");
    expect(overlay?.title).toBe("GAME OVER");
  });

  it("steps ball position while playing", () => {
    const state = createClassicState();
    startClassicGame(state);
    classicLaunch(state, () => 0.5);
    const y0 = primaryBall(state).y;
    classicStep(state, 0.016);
    expect(primaryBall(state).y).not.toBe(y0);
  });

  it("resets paddle base width after new game", () => {
    const state = createClassicState();
    applyPowerUp(state, "widen");
    startClassicGame(state);
    expect(state.paddle.w).toBe(ARKANOID_PADDLE_BASE_W);
  });
});