import type { ArkanoidBrick, ArkanoidPowerKind } from "@/lib/arkanoid/classic-draft-engine";

/** Soft #268 — target share of bricks that carry a power-up mark. */
export const ARKANOID_TRICK_DENSITY = 0.2;

const COMMON_POWER_KINDS: ArkanoidPowerKind[] = ["widen", "multi", "slow", "fast"];

export function classicTrickTargetCount(
  brickCount: number,
  density = ARKANOID_TRICK_DENSITY
): number {
  return Math.max(COMMON_POWER_KINDS.length + 1, Math.round(brickCount * density));
}

/** Evenly distribute `count` cells across the brick grid (row quotas + staggered columns). */
export function pickSpreadTrickIndices(
  rows: number,
  cols: number,
  count: number
): number[] {
  const rowQuota = Array.from({ length: rows }, () => Math.floor(count / rows));
  let remainder = count - rowQuota.reduce((sum, n) => sum + n, 0);
  for (let i = 0; remainder > 0; i += 1, remainder -= 1) {
    rowQuota[i % rows] += 1;
  }

  const indices: number[] = [];
  for (let r = 0; r < rows; r += 1) {
    const n = rowQuota[r]!;
    for (let i = 0; i < n; i += 1) {
      const baseCol = Math.floor(((i + 1) * (cols + 1)) / (n + 1)) - 1;
      const c = (baseCol + (r % 3)) % cols;
      let idx = r * cols + c;
      let guard = 0;
      while (indices.includes(idx) && guard < cols * rows) {
        idx = (idx + 1) % (rows * cols);
        guard += 1;
      }
      indices.push(idx);
    }
  }
  return indices.slice(0, count);
}

function buildKindMap(
  indices: number[],
  cols: number
): Map<number, ArkanoidPowerKind> {
  const sorted = [...indices].sort((a, b) => a - b);
  const map = new Map<number, ArkanoidPowerKind>();
  const extraIdx =
    sorted.find((i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      return row >= 2 && row <= 5 && col >= 2 && col <= cols - 3;
    }) ?? sorted[Math.floor(sorted.length / 2)]!;

  let commonSlot = 0;
  for (const idx of sorted) {
    if (idx === extraIdx) {
      map.set(idx, "extraLife");
    } else {
      map.set(idx, COMMON_POWER_KINDS[commonSlot % COMMON_POWER_KINDS.length]!);
      commonSlot += 1;
    }
  }
  return map;
}

export function applyClassicPowerBricks(
  bricks: ArkanoidBrick[],
  cols: number,
  rows: number
): void {
  const count = classicTrickTargetCount(bricks.length);
  const indices = pickSpreadTrickIndices(rows, cols, count);
  const kinds = buildKindMap(indices, cols);
  for (const [idx, kind] of kinds) {
    const brick = bricks[idx];
    if (!brick) continue;
    brick.powerUp = kind;
    brick.color = kind === "extraLife" ? "#ffd86b" : "#e8ecf8";
  }
}

export function countClassicTrickBricks(bricks: ArkanoidBrick[]): number {
  return bricks.filter((b) => b.powerUp).length;
}