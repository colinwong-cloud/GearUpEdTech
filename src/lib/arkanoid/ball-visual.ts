import type { ArkanoidBall, ArkanoidBrick } from "@/lib/arkanoid/classic-draft-engine";
import { ARKANOID_BALL_COLLISION_R } from "@/lib/arkanoid/classic-draft-engine";

/** Open play / paddle — diameter 32 per Soft #268 SoT. */
export const ARKANOID_BALL_VISUAL_R_OPEN = 16;

/** Shrink target at a live brick surface (collision radius stays {@link ARKANOID_BALL_COLLISION_R}). */
export const ARKANOID_BALL_VISUAL_R_NEAR_MIN = 7;

/** Visual radius at the edge of the brick proximity band. */
export const ARKANOID_BALL_VISUAL_R_NEAR_MAX = 8;

/** Start shrinking within this distance of a live brick AABB. */
export const ARKANOID_BRICK_PROXIMITY_PX = 48;

export function distancePointToBrickBox(
  x: number,
  y: number,
  br: Pick<ArkanoidBrick, "x" | "y" | "w" | "h">
): number {
  const cx = Math.max(br.x, Math.min(x, br.x + br.w));
  const cy = Math.max(br.y, Math.min(y, br.y + br.h));
  return Math.hypot(x - cx, y - cy);
}

export function nearestLiveBrickDistance(
  x: number,
  y: number,
  bricks: readonly ArkanoidBrick[]
): number {
  let min = Infinity;
  for (const br of bricks) {
    if (!br.live) continue;
    min = Math.min(min, distancePointToBrickBox(x, y, br));
  }
  return min;
}

/**
 * Visual radius only — physics / paddle collisions always use {@link ARKANOID_BALL_COLLISION_R}.
 */
export function computeBallVisualRadius(
  ballX: number,
  ballY: number,
  stuck: boolean,
  bricks: readonly ArkanoidBrick[]
): number {
  if (stuck) return ARKANOID_BALL_VISUAL_R_OPEN;

  const minDist = nearestLiveBrickDistance(ballX, ballY, bricks);
  if (!Number.isFinite(minDist) || minDist >= ARKANOID_BRICK_PROXIMITY_PX) {
    return ARKANOID_BALL_VISUAL_R_OPEN;
  }

  const t = minDist / ARKANOID_BRICK_PROXIMITY_PX;
  return (
    ARKANOID_BALL_VISUAL_R_NEAR_MIN +
    t * (ARKANOID_BALL_VISUAL_R_OPEN - ARKANOID_BALL_VISUAL_R_NEAR_MIN)
  );
}

/** Stuck/serve: visual centre on paddle top, not sinking through the paddle face. */
export function ballDrawCenter(
  ball: ArkanoidBall,
  paddle: { x: number; y: number; h: number }
): { x: number; y: number } {
  if (!ball.stuck) {
    return { x: ball.x, y: ball.y };
  }
  const paddleTop = paddle.y - paddle.h / 2;
  return { x: ball.x, y: paddleTop - ARKANOID_BALL_VISUAL_R_OPEN };
}

export { ARKANOID_BALL_COLLISION_R };