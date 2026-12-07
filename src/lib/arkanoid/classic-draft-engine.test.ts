import { describe, expect, it } from "vitest";
import {
  ARKANOID_COLS,
  ARKANOID_LIVES_START,
  ARKANOID_ROWS,
  classicLaunch,
  classicLoseLife,
  classicMaybeWin,
  classicStep,
  createClassicState,
  makeClassicBricks,
  setClassicPaddleX,
  startClassicGame,
} from "@/lib/arkanoid/classic-draft-engine";

describe("arkanoid classic draft engine", () => {
  it("builds the 14×8 brick grid", () => {
    expect(makeClassicBricks().length).toBe(ARKANOID_COLS * ARKANOID_ROWS);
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
    expect(state.ball.stuck).toBe(true);
    expect(state.lives).toBe(ARKANOID_LIVES_START);
  });

  it("launch unsticks ball with upward vy", () => {
    const state = createClassicState();
    startClassicGame(state);
    classicLaunch(state, () => 0.5);
    expect(state.mode).toBe("play");
    expect(state.ball.stuck).toBe(false);
    expect(state.ball.vy).toBeLessThan(0);
  });

  it("clamps paddle inside inner wall", () => {
    const state = createClassicState();
    setClassicPaddleX(state, 0);
    expect(state.paddle.x).toBeGreaterThan(40);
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
    const y0 = state.ball.y;
    classicStep(state, 0.016);
    expect(state.ball.y).not.toBe(y0);
  });
});