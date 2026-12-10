import type { ArkanoidBall, ArkanoidBrick } from "@/lib/arkanoid/classic-draft-engine";
import { ARKANOID_BALL_COLLISION_R } from "@/lib/arkanoid/classic-draft-engine";

/** Open mid-court play — 5× Soft #268 readable size (diameter 160). */
export const ARKANOID_BALL_VISUAL_R_OPEN = 80;

/** Shrink target at brick / paddle contact (collision radius stays {@link ARKANOID_BALL_COLLISION_R}). */
export const ARKANOID_BALL_VISUAL_R_NEAR_MIN = 7;

/** Visual radius at the edge of a proximity band (legacy naming; lerp uses {@link ARKANOID_BALL_VISUAL_R_NEAR_MIN}). */
export const ARKANOID_BALL_VISUAL_R_NEAR_MAX = 8;

/**
 * Shrink band for live bricks — short enough that open mid-court (~144px below the brick
 * field at the owner screenshot) stays at {@link ARKANOID_BALL_VISUAL_R_OPEN}.
 */
export const ARKANOID_BRICK_PROXIMITY_PX = 120;

/** Same band when vy > 0 toward the paddle (open mid-court above the band stays large). */
export const ARKANOID_PADDLE_PROXIMITY_PX = 120;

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

function distancePointToPaddleBox(
  x: number,
  y: number,
  paddle: { x: number; y: number; w: number; h: number }
): number {
  const left = paddle.x - paddle.w / 2;
  const top = paddle.y - paddle.h / 2;
  return distancePointToBrickBox(x, y, { x: left, y: top, w: paddle.w, h: paddle.h });
}

function lerpVisualFromProximity(distance: number, proximityPx: number): number {
  if (!Number.isFinite(distance) || distance >= proximityPx) {
    return ARKANOID_BALL_VISUAL_R_OPEN;
  }
  const t = Math.max(0, distance) / proximityPx;
  return (
    ARKANOID_BALL_VISUAL_R_NEAR_MIN +
    t * (ARKANOID_BALL_VISUAL_R_OPEN - ARKANOID_BALL_VISUAL_R_NEAR_MIN)
  );
}

/**
 * Visual radius only — physics / paddle collisions always use {@link ARKANOID_BALL_COLLISION_R}.
 * Side walls may clip the large sprite; open mid-court does not shrink for horizontal position.
 */
export function computeBallVisualRadius(
  ballX: number,
  ballY: number,
  stuck: boolean,
  bricks: readonly ArkanoidBrick[],
  paddle: { x: number; y: number; w: number; h: number },
  vy = 0
): number {
  if (stuck) {
    return ARKANOID_BALL_VISUAL_R_NEAR_MIN;
  }

  const brickR = lerpVisualFromProximity(
    nearestLiveBrickDistance(ballX, ballY, bricks),
    ARKANOID_BRICK_PROXIMITY_PX
  );

  let paddleR = ARKANOID_BALL_VISUAL_R_OPEN;
  if (vy > 0) {
    paddleR = lerpVisualFromProximity(
      distancePointToPaddleBox(ballX, ballY, paddle),
      ARKANOID_PADDLE_PROXIMITY_PX
    );
  }

  return Math.min(brickR, paddleR);
}

/** Stuck/serve: small visual centred on paddle top, not sinking through the paddle face. */
export function ballDrawCenter(
  ball: ArkanoidBall,
  paddle: { x: number; y: number; h: number },
  visualR: number
): { x: number; y: number } {
  if (!ball.stuck) {
    return { x: ball.x, y: ball.y };
  }
  const paddleTop = paddle.y - paddle.h / 2;
  return { x: ball.x, y: paddleTop - visualR };
}

export { ARKANOID_BALL_COLLISION_R };