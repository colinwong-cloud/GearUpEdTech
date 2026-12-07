import {
  ARKANOID_BALL_COLLISION_R,
  ARKANOID_BRICK_LAYOUT,
  ARKANOID_CANVAS_H,
} from "@/lib/arkanoid/classic-draft-engine";

/** Draw radius in open play / on paddle — face should stay readable. */
export const ARKANOID_BALL_VISUAL_R_OPEN = 13;

/** Draw radius when the ball is in the brick band (collision radius unchanged). */
export const ARKANOID_BALL_VISUAL_R_NEAR_BRICK = ARKANOID_BALL_COLLISION_R;

export function brickZoneBottomY(): number {
  const { top, brickH, rowGap, rows } = ARKANOID_BRICK_LAYOUT;
  return top + (rows - 1) * (brickH + rowGap) + brickH;
}

/**
 * Visual radius scales with vertical position; physics always use {@link ARKANOID_BALL_COLLISION_R}.
 */
export function computeBallVisualRadius(
  ballY: number,
  stuck: boolean,
  canvasH = ARKANOID_CANVAS_H,
  brickBottom = brickZoneBottomY()
): number {
  if (stuck) return ARKANOID_BALL_VISUAL_R_OPEN;

  const nearY = brickBottom + 32;
  const openY = canvasH * 0.58;
  if (ballY <= nearY) return ARKANOID_BALL_VISUAL_R_NEAR_BRICK;
  if (ballY >= openY) return ARKANOID_BALL_VISUAL_R_OPEN;

  const t = (ballY - nearY) / (openY - nearY);
  return (
    ARKANOID_BALL_VISUAL_R_NEAR_BRICK +
    t * (ARKANOID_BALL_VISUAL_R_OPEN - ARKANOID_BALL_VISUAL_R_NEAR_BRICK)
  );
}