import { describe, expect, it } from "vitest";
import {
  ARKANOID_BALL_COLLISION_R,
  ARKANOID_BALL_VISUAL_R_NEAR_MIN,
  ARKANOID_BALL_VISUAL_R_OPEN,
  ARKANOID_BRICK_PROXIMITY_PX,
  ARKANOID_PADDLE_PROXIMITY_PX,
  ballDrawCenter,
  computeBallVisualRadius,
  distancePointToBrickBox,
  nearestLiveBrickDistance,
} from "@/lib/arkanoid/ball-visual";
import type { ArkanoidBrick } from "@/lib/arkanoid/classic-draft-engine";
import { createClassicState, makeClassicBricks } from "@/lib/arkanoid/classic-draft-engine";

const sampleBrick: ArkanoidBrick = {
  x: 250,
  y: 80,
  w: 32,
  h: 16,
  live: true,
  color: "#f00",
};

const samplePaddle = { x: 280, y: 684, w: 88, h: 12 };

/** Owner screenshot mapped onto the 560×720 canvas (open mid-court, left side). */
const OWNER_SCREENSHOT_X = 72;
const OWNER_SCREENSHOT_Y = 357;

describe("arkanoid ball visual vs collision", () => {
  it("keeps collision radius separate from open visual radius", () => {
    expect(ARKANOID_BALL_COLLISION_R).toBe(6);
    expect(ARKANOID_BALL_VISUAL_R_OPEN).toBe(80);
    expect(ARKANOID_BRICK_PROXIMITY_PX).toBe(120);
    expect(ARKANOID_PADDLE_PROXIMITY_PX).toBe(120);
    expect(computeBallVisualRadius(280, 500, false, [sampleBrick], samplePaddle, -120)).toBe(
      ARKANOID_BALL_VISUAL_R_OPEN
    );
  });

  it("draws radius 80 at the owner screenshot open-middle position", () => {
    const bricks = makeClassicBricks();
    const paddle = createClassicState().paddle;
    expect(nearestLiveBrickDistance(OWNER_SCREENSHOT_X, OWNER_SCREENSHOT_Y, bricks)).toBeCloseTo(
      144,
      0
    );
    expect(
      computeBallVisualRadius(OWNER_SCREENSHOT_X, OWNER_SCREENSHOT_Y, false, bricks, paddle, -120)
    ).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
    expect(
      computeBallVisualRadius(OWNER_SCREENSHOT_X, OWNER_SCREENSHOT_Y, false, bricks, paddle, 120)
    ).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
  });

  it("stays large on the left edge of open mid-court (no side-wall shrink)", () => {
    const bricks = makeClassicBricks();
    const paddle = createClassicState().paddle;
    expect(
      computeBallVisualRadius(OWNER_SCREENSHOT_X, OWNER_SCREENSHOT_Y, false, bricks, paddle, 0)
    ).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
  });

  it("shrinks visual radius within the brick proximity band", () => {
    const onBrick = computeBallVisualRadius(266, 88, false, [sampleBrick], samplePaddle, -80);
    const atEdge = computeBallVisualRadius(
      266,
      80 + 16 + ARKANOID_BRICK_PROXIMITY_PX,
      false,
      [sampleBrick],
      samplePaddle,
      -80
    );
    expect(onBrick).toBeCloseTo(ARKANOID_BALL_VISUAL_R_NEAR_MIN, 5);
    expect(atEdge).toBeCloseTo(ARKANOID_BALL_VISUAL_R_OPEN, 5);
    expect(onBrick).toBeLessThan(ARKANOID_BALL_COLLISION_R * 2);
  });

  it("shrinks toward the paddle when moving down within the band", () => {
    const nearPaddle = computeBallVisualRadius(280, 678, false, [], samplePaddle, 200);
    const farAbovePaddle = computeBallVisualRadius(
      280,
      samplePaddle.y - samplePaddle.h / 2 - ARKANOID_PADDLE_PROXIMITY_PX - 20,
      false,
      [],
      samplePaddle,
      200
    );
    expect(nearPaddle).toBeCloseTo(ARKANOID_BALL_VISUAL_R_NEAR_MIN, 5);
    expect(farAbovePaddle).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
  });

  it("does not paddle-shrink while moving upward through mid-court", () => {
    const mid = computeBallVisualRadius(280, 500, false, [], samplePaddle, -200);
    expect(mid).toBe(ARKANOID_BALL_VISUAL_R_OPEN);
  });

  it("uses small visual for stuck ball on paddle", () => {
    expect(computeBallVisualRadius(280, 680, true, [], samplePaddle)).toBe(
      ARKANOID_BALL_VISUAL_R_NEAR_MIN
    );
    const center = ballDrawCenter(
      { x: 280, y: 680, r: 6, vx: 0, vy: 0, stuck: true, faceIndex: 0, speedFactor: 1 },
      samplePaddle,
      ARKANOID_BALL_VISUAL_R_NEAR_MIN
    );
    const paddleTop = samplePaddle.y - samplePaddle.h / 2;
    expect(center.y).toBe(paddleTop - ARKANOID_BALL_VISUAL_R_NEAR_MIN);
  });

  it("measures distance to brick box for proximity", () => {
    expect(distancePointToBrickBox(266, 88, sampleBrick)).toBe(0);
    expect(distancePointToBrickBox(10, 10, sampleBrick)).toBeGreaterThan(ARKANOID_BRICK_PROXIMITY_PX);
  });
});