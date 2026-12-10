import { describe, expect, it } from "vitest";
import {
  ARKANOID_BALL_COLLISION_R,
  ARKANOID_BALL_VISUAL_R_NEAR_MIN,
  ARKANOID_BALL_VISUAL_R_OPEN,
  ARKANOID_BRICK_PROXIMITY_PX,
  ballDrawCenter,
  computeBallVisualRadius,
  distancePointToBrickBox,
} from "@/lib/arkanoid/ball-visual";
import type { ArkanoidBrick } from "@/lib/arkanoid/classic-draft-engine";

const sampleBrick: ArkanoidBrick = {
  x: 100,
  y: 80,
  w: 32,
  h: 16,
  live: true,
  color: "#f00",
};

describe("arkanoid ball visual vs collision", () => {
  it("keeps collision radius separate from open visual radius", () => {
    expect(ARKANOID_BALL_COLLISION_R).toBe(6);
    expect(ARKANOID_BALL_VISUAL_R_OPEN).toBe(16);
    expect(computeBallVisualRadius(200, 500, false, [sampleBrick])).toBe(
      ARKANOID_BALL_VISUAL_R_OPEN
    );
  });

  it("shrinks visual radius within 48px of a live brick", () => {
    const onBrick = computeBallVisualRadius(116, 88, false, [sampleBrick]);
    const atEdge = computeBallVisualRadius(
      116,
      80 + 16 + ARKANOID_BRICK_PROXIMITY_PX,
      false,
      [sampleBrick]
    );
    expect(onBrick).toBeCloseTo(ARKANOID_BALL_VISUAL_R_NEAR_MIN, 5);
    expect(atEdge).toBeCloseTo(ARKANOID_BALL_VISUAL_R_OPEN, 5);
    expect(onBrick).toBeLessThan(ARKANOID_BALL_COLLISION_R * 2);
  });

  it("places stuck ball visual on paddle top", () => {
    const center = ballDrawCenter(
      { x: 280, y: 680, r: 6, vx: 0, vy: 0, stuck: true, faceIndex: 0 },
      { x: 280, y: 684, h: 12 }
    );
    const paddleTop = 684 - 6;
    expect(center.y).toBe(paddleTop - ARKANOID_BALL_VISUAL_R_OPEN);
  });

  it("measures distance to brick box for proximity", () => {
    expect(distancePointToBrickBox(116, 88, sampleBrick)).toBe(0);
    expect(distancePointToBrickBox(50, 50, sampleBrick)).toBeGreaterThan(ARKANOID_BRICK_PROXIMITY_PX);
  });
});