import { ballDrawCenter, computeBallVisualRadius } from "@/lib/arkanoid/ball-visual";
import type { ArkanoidBrick, ArkanoidClassicState, ArkanoidPowerKind } from "@/lib/arkanoid/classic-draft-engine";
import { ARKANOID_CANVAS_H, ARKANOID_CANVAS_W } from "@/lib/arkanoid/classic-draft-engine";

export type ArkanoidBallFaceImages = (HTMLImageElement | null)[];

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

function drawPowerBrickPattern(
  ctx: CanvasRenderingContext2D,
  br: ArkanoidBrick,
  kind: ArkanoidPowerKind
) {
  const { x, y, w, h } = br;
  ctx.save();
  ctx.strokeStyle = "rgba(20,24,40,0.85)";
  ctx.lineWidth = 1.5;
  switch (kind) {
    case "widen":
      for (let i = 1; i <= 3; i += 1) {
        const yy = y + (h * i) / 4;
        ctx.beginPath();
        ctx.moveTo(x + 2, yy);
        ctx.lineTo(x + w - 2, yy);
        ctx.stroke();
      }
      break;
    case "multi":
      ctx.fillStyle = "rgba(20,24,40,0.75)";
      ctx.beginPath();
      ctx.arc(x + w * 0.35, y + h * 0.5, 2.5, 0, Math.PI * 2);
      ctx.arc(x + w * 0.65, y + h * 0.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "slow": {
      ctx.beginPath();
      const mid = y + h / 2;
      const amp = h * 0.18;
      const steps = 5;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const px = x + 2 + t * (w - 4);
        const py = mid + Math.sin(t * Math.PI * 2) * amp;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    }
    case "fast": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.fillStyle = "rgba(20,24,40,0.85)";
      ctx.beginPath();
      ctx.moveTo(cx + 2, cy - 5);
      ctx.lineTo(cx - 4, cy + 4);
      ctx.lineTo(cx - 1, cy + 1);
      ctx.lineTo(cx - 3, cy + 6);
      ctx.lineTo(cx + 5, cy - 1);
      ctx.lineTo(cx + 1, cy);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "extraLife": {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const outer = Math.min(w, h) * 0.32;
      const inner = outer * 0.42;
      ctx.fillStyle = "rgba(20,24,40,0.85)";
      ctx.beginPath();
      for (let i = 0; i < 10; i += 1) {
        const ang = (Math.PI / 5) * i - Math.PI / 2;
        const r = i % 2 === 0 ? outer : inner;
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function strokeBallRim(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.strokeStyle = "rgba(18,22,32,0.92)";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(x, y, r - 0.25, 0, Math.PI * 2);
  ctx.stroke();
}

function drawBallFallback(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.fillStyle = "#fff";
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = "#9ad0ff";
  ctx.arc(x - 1.5, y - 1.5, r * 0.4, 0, Math.PI * 2);
  ctx.fill();
  strokeBallRim(ctx, x, y, r);
}

function drawBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  faceIndex: number,
  faceImages?: ArkanoidBallFaceImages
) {
  const img = faceImages?.[faceIndex] ?? null;
  if (img && img.complete && img.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
    ctx.restore();
    strokeBallRim(ctx, x, y, r);
    return;
  }
  drawBallFallback(ctx, x, y, r);
}

export function drawClassicFrame(
  ctx: CanvasRenderingContext2D,
  state: ArkanoidClassicState,
  faceImages?: ArkanoidBallFaceImages
) {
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
    if (br.powerUp) drawPowerBrickPattern(ctx, br, br.powerUp);
  }

  const p = state.paddle;
  ctx.fillStyle = "#d7dce8";
  roundRect(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 6);
  ctx.fill();
  ctx.fillStyle = "#8aa0ff";
  const gripW = Math.min(20, p.w * 0.22);
  roundRect(ctx, p.x - gripW / 2, p.y - p.h / 2, gripW, p.h, 4);
  ctx.fill();

  for (const b of state.balls) {
    const visualR = computeBallVisualRadius(b.x, b.y, b.stuck, state.bricks, p, b.vy);
    const { x: drawX, y: drawY } = ballDrawCenter(b, p, visualR);
    drawBall(ctx, drawX, drawY, visualR, b.faceIndex, faceImages);
  }

  if (state.powerToast) {
    ctx.save();
    ctx.font = "600 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(12,16,28,0.72)";
    const tw = ctx.measureText(state.powerToast).width + 24;
    const th = 26;
    const tx = W / 2 - tw / 2;
    const ty = H - 88;
    roundRect(ctx, tx, ty, tw, th, 8);
    ctx.fill();
    ctx.fillStyle = "#e8f0ff";
    ctx.fillText(state.powerToast, W / 2, ty + 18);
    ctx.restore();
  }
}