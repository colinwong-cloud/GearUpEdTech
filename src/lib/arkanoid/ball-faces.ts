/** Soft #267 — eight cartoon ball-face slots (replace PNGs under public without engine changes). */

export const ARKANOID_BALL_FACE_COUNT = 8;

export const ARKANOID_BALL_FACE_PATHS = [
  "/arkanoid/ball-faces/face-01.svg",
  "/arkanoid/ball-faces/face-02.svg",
  "/arkanoid/ball-faces/face-03.svg",
  "/arkanoid/ball-faces/face-04.svg",
  "/arkanoid/ball-faces/face-05.svg",
  "/arkanoid/ball-faces/face-06.svg",
  "/arkanoid/ball-faces/face-07.svg",
  "/arkanoid/ball-faces/face-08.svg",
] as const;

export function pickRandomBallFaceIndex(randomUnit: () => number = Math.random): number {
  return Math.floor(randomUnit() * ARKANOID_BALL_FACE_COUNT) % ARKANOID_BALL_FACE_COUNT;
}