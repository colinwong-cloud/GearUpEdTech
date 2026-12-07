import { describe, expect, it } from "vitest";
import {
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

describe("arkanoid classic draft engine", () => {
  it("builds the 14×8 brick grid", () => {
    expect(makeClassicBricks().length).toBe(ARKANOID_COLS * ARKANOID_ROWS);
  });

  it("places five power-up bricks including rare extra life", () => {
    const bricks = makeClassicBricks();
    const power = bricks.filter((b) => b.powerUp);
    expect(power).toHaveLength(5);
    expect(new Set(power.map((b) => b.powerUp))).toEqual(
      new Set(["widen", "multi", "slow", "fast", "extraLife"])
    );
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