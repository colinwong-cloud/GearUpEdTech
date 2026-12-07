/** Soft #267 — eight cartoon ball-face slots under public/arkanoid/ball-faces/. */

export const ARKANOID_BALL_FACE_COUNT = 8;

export const ARKANOID_BALL_FACE_PATHS = [
  "/arkanoid/ball-faces/face-01.png",
  "/arkanoid/ball-faces/face-02.png",
  "/arkanoid/ball-faces/face-03.png",
  "/arkanoid/ball-faces/face-04.png",
  "/arkanoid/ball-faces/face-05.png",
  "/arkanoid/ball-faces/face-06.png",
  "/arkanoid/ball-faces/face-07.png",
  "/arkanoid/ball-faces/face-08.png",
] as const;

export function pickRandomBallFaceIndex(randomUnit: () => number = Math.random): number {
  return Math.floor(randomUnit() * ARKANOID_BALL_FACE_COUNT) % ARKANOID_BALL_FACE_COUNT;
}