import type { ArkanoidBrick, ArkanoidPowerKind } from "@/lib/arkanoid/classic-draft-engine";

/** Soft #268 SoT — exactly 22 marked bricks on the 14×8 grid (band 20–24). */
export const ARKANOID_TRICK_COUNT = 22;

export const ARKANOID_TRICK_KIND_QUOTA: Record<ArkanoidPowerKind, number> = {
  widen: 5,
  multi: 5,
  slow: 5,
  fast: 5,
  extraLife: 2,
};

/** Interleaved kinds: 5× each common + 2× rare 加一命, no adjacent duplicate when mapped to spread cells. */
const TRICK_KIND_SEQUENCE: ArkanoidPowerKind[] = [
  "widen",
  "multi",
  "slow",
  "fast",
  "extraLife",
  "widen",
  "multi",
  "slow",
  "fast",
  "widen",
  "multi",
  "slow",
  "fast",
  "extraLife",
  "widen",
  "multi",
  "slow",
  "fast",
  "widen",
  "multi",
  "slow",
  "fast",
];

/** Deterministic spread across 8 rows × 14 columns (row-major cell indices). */
const TRICK_CELL_INDICES: number[] = [
  1, 6, 10, 17, 22, 27, 33, 38, 43, 49, 54, 59, 65, 70, 75, 81, 86, 91, 97, 102, 105, 109,
];

function indexToRowCol(idx: number, cols: number): { row: number; col: number } {
  return { row: Math.floor(idx / cols), col: idx % cols };
}

function areNeighbors(a: number, b: number, cols: number): boolean {
  const ar = indexToRowCol(a, cols);
  const br = indexToRowCol(b, cols);
  return Math.abs(ar.row - br.row) <= 1 && Math.abs(ar.col - br.col) <= 1;
}

/** Swap kinds between two placement slots so identical marks are not orthogonally adjacent. */
function decoupleAdjacentSameKinds(cols: number): ArkanoidPowerKind[] {
  const kinds = [...TRICK_KIND_SEQUENCE];
  const cells = [...TRICK_CELL_INDICES];
  for (let pass = 0; pass < 48; pass += 1) {
    let fixed = true;
    for (let i = 0; i < cells.length; i += 1) {
      for (let j = i + 1; j < cells.length; j += 1) {
        if (!areNeighbors(cells[i]!, cells[j]!, cols)) continue;
        if (kinds[i] !== kinds[j]) continue;
        const swapAt = (j + 3) % kinds.length;
        if (kinds[swapAt] === kinds[i]) continue;
        [kinds[j], kinds[swapAt]] = [kinds[swapAt]!, kinds[j]!];
        fixed = false;
      }
    }
    if (fixed) break;
  }
  return kinds;
}

export function classicTrickTargetCount(brickCount: number): number {
  return brickCount === 112 ? ARKANOID_TRICK_COUNT : ARKANOID_TRICK_COUNT;
}

export function applyClassicPowerBricks(
  bricks: ArkanoidBrick[],
  cols: number,
  rows: number
): void {
  if (bricks.length < rows * cols) return;
  const kinds = decoupleAdjacentSameKinds(cols);
  for (let i = 0; i < TRICK_CELL_INDICES.length; i += 1) {
    const idx = TRICK_CELL_INDICES[i]!;
    const kind = kinds[i]!;
    const brick = bricks[idx];
    if (!brick) continue;
    brick.powerUp = kind;
    brick.color = kind === "extraLife" ? "#ffd86b" : "#e8ecf8";
  }
}

export function countClassicTrickBricks(bricks: ArkanoidBrick[]): number {
  return bricks.filter((b) => b.powerUp).length;
}

export function countClassicTrickKinds(bricks: ArkanoidBrick[]): Record<ArkanoidPowerKind, number> {
  const tally: Record<ArkanoidPowerKind, number> = {
    widen: 0,
    multi: 0,
    slow: 0,
    fast: 0,
    extraLife: 0,
  };
  for (const b of bricks) {
    if (b.powerUp) tally[b.powerUp] += 1;
  }
  return tally;
}