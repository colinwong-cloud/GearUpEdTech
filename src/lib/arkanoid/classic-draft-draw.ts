import type { ArkanoidClassicState } from "@/lib/arkanoid/classic-draft-engine";
import { ARKANOID_CANVAS_H, ARKANOID_CANVAS_W } from "@/lib/arkanoid/classic-draft-engine";

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawClassicFrame(ctx: CanvasRenderingContext2D, state: ArkanoidClassicState) {
  const W = ARKANOID_CANVAS_W;
  const H = ARKANOID_CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#07080c";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#2a2e3a";
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, W - 12, H - 12);

  for (const br of state.bricks) {
    if (!br.live) continue;
    ctx.fillStyle = br.color;
    roundRect(ctx, br.x, br.y, br.w, br.h, 2);
    ctx.fill();
  }

  const p = state.paddle;
  ctx.fillStyle = "#d7dce8";
  roundRect(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 6);
  ctx.fill();
  ctx.fillStyle = "#8aa0ff";
  roundRect(ctx, p.x - 10, p.y - p.h / 2, 20, p.h, 4);
  ctx.fill();

  const b = state.ball;
  ctx.beginPath();
  ctx.fillStyle = "#fff";
  ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = "#9ad0ff";
  ctx.arc(b.x - 1.5, b.y - 1.5, b.r * 0.4, 0, Math.PI * 2);
  ctx.fill();
}