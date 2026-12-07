"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  ARKANOID_LIVES_START,
  classicLaunch,
  classicPause,
  classicStep,
  clientXToCanvas,
  createClassicState,
  initialClassicOverlay,
  type ArkanoidClassicState,
  type ArkanoidOverlay,
} from "@/lib/arkanoid/classic-draft-engine";
import { drawClassicFrame } from "@/lib/arkanoid/classic-draft-draw";
import "./arkanoid-classic-draft.css";

function applyOverlay(
  overlay: ArkanoidOverlay | null | undefined,
  setOverlay: Dispatch<SetStateAction<ArkanoidOverlay>>
) {
  if (!overlay) return;
  if (overlay.visible === false) {
    setOverlay((prev) => ({ ...prev, visible: false }));
    return;
  }
  setOverlay({
    visible: true,
    title: overlay.title,
    message: overlay.message,
    button: overlay.button,
  });
}

export function ArkanoidClassicDraft() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<ArkanoidClassicState>(createClassicState());
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(ARKANOID_LIVES_START);
  const [overlay, setOverlay] = useState<ArkanoidOverlay>(initialClassicOverlay);

  const syncHud = useCallback((state: ArkanoidClassicState) => {
    setScore((prev) => (prev === state.score ? prev : state.score));
    setLives((prev) => (prev === state.lives ? prev : state.lives));
  }, []);

  const doLaunch = useCallback(() => {
    const state = stateRef.current;
    const result = classicLaunch(state);
    if (result && !result.visible) {
      setOverlay((prev) => ({ ...prev, visible: false }));
    } else if (result) {
      setOverlay(result);
    }
    syncHud(state);
  }, [syncHud]);

  const canvasX = useCallback((clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return clientXToCanvas(clientX, rect.left, rect.width);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = stateRef.current;
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") state.keys.l = true;
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") state.keys.r = true;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        doLaunch();
      }
      if (e.key === "p" || e.key === "P" || e.key === "Escape") {
        if (state.mode === "play") {
          const ov = classicPause(state);
          applyOverlay(ov, setOverlay);
        } else if (state.mode === "paused") {
          doLaunch();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const state = stateRef.current;
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") state.keys.l = false;
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") state.keys.r = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [doLaunch]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let last = 0;
    let frameId = 0;

    const frame = (t: number) => {
      const dt = Math.min(0.032, (t - last) / 1000 || 0.016);
      last = t;
      const state = stateRef.current;
      const overlayFromStep = classicStep(state, dt);
      if (overlayFromStep) {
        applyOverlay(overlayFromStep, setOverlay);
      }
      syncHud(state);
      drawClassicFrame(ctx, state);
      frameId = requestAnimationFrame(frame);
    };

    frameId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(frameId);
  }, [syncHud]);

  return (
    <div className="arkanoid-draft-root mx-auto flex w-full max-w-[480px] flex-col">
      <header>
        <div className="title">ARKANOID</div>
        <div className="stat">
          SCORE <b id="score">{score}</b>
        </div>
        <div className="lives" aria-label="LIVES">
          {Array.from({ length: ARKANOID_LIVES_START }, (_, i) => (
            <span key={i} className={`pip${i < lives ? " on" : ""}`} />
          ))}
        </div>
      </header>
      <div className="stage">
        <canvas
          ref={canvasRef}
          id="c"
          width={560}
          height={720}
          onPointerDown={(e) => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            canvas.setPointerCapture(e.pointerId);
            const state = stateRef.current;
            const x = canvasX(e.clientX);
            if (x != null) state.pointerX = x;
            if (
              state.mode === "ready" ||
              state.mode === "start" ||
              state.mode === "paused" ||
              state.mode === "over" ||
              state.mode === "win"
            ) {
              doLaunch();
            }
          }}
          onPointerMove={(e) => {
            const state = stateRef.current;
            const x = canvasX(e.clientX);
            if (x == null) return;
            if (e.buttons || (e.pointerType === "touch" && state.pointerX != null) || true) {
              state.pointerX = x;
            }
          }}
          onPointerUp={() => {
            stateRef.current.pointerX = null;
          }}
          onPointerLeave={() => {
            stateRef.current.pointerX = null;
          }}
        />
        <div className={`overlay${overlay.visible ? "" : " hidden"}`} id="overlay">
          <h2 id="ov-title">{overlay.title ?? "ARKANOID"}</h2>
          <p id="ov-msg">{overlay.message ?? ""}</p>
          <button type="button" id="ov-btn" onClick={doLaunch}>
            {overlay.button ?? "開始"}
          </button>
        </div>
      </div>
      <footer>
        <Link href="https://www.gearupquiz.com/">增分寶 GearUp Quiz</Link>
      </footer>
    </div>
  );
}