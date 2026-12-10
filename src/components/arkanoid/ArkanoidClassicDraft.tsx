"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ARKANOID_LIVES_START,
  classicLaunch,
  classicPause,
  classicStep,
  clientXToCanvas,
  createClassicState,
  type ArkanoidClassicState,
  type ArkanoidOverlay,
} from "@/lib/arkanoid/classic-draft-engine";
import { ARKANOID_BALL_FACE_PATHS } from "@/lib/arkanoid/ball-faces";
import { drawClassicFrame, type ArkanoidBallFaceImages } from "@/lib/arkanoid/classic-draft-draw";
import { ARKANOID_DISPLAY_NAME } from "@/lib/arkanoid/meta";
import "./arkanoid-classic-draft.css";

export function ArkanoidClassicDraft() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const ovTitleRef = useRef<HTMLHeadingElement>(null);
  const ovMsgRef = useRef<HTMLParagraphElement>(null);
  const ovBtnRef = useRef<HTMLButtonElement>(null);
  const stateRef = useRef<ArkanoidClassicState>(createClassicState());
  const faceImagesRef = useRef<ArkanoidBallFaceImages>([]);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(ARKANOID_LIVES_START);

  const showOverlay = useCallback((title: string, message: string, button: string) => {
    if (ovTitleRef.current) ovTitleRef.current.textContent = title;
    if (ovMsgRef.current) ovMsgRef.current.textContent = message;
    if (ovBtnRef.current) ovBtnRef.current.textContent = button;
    overlayRef.current?.classList.remove("hidden");
  }, []);

  const hideOverlay = useCallback(() => {
    overlayRef.current?.classList.add("hidden");
  }, []);

  const applyOverlayResult = useCallback(
    (overlay: ArkanoidOverlay | null | undefined) => {
      if (!overlay) return;
      if (overlay.visible) {
        showOverlay(overlay.title ?? ARKANOID_DISPLAY_NAME, overlay.message ?? "", overlay.button ?? "開始");
      } else {
        hideOverlay();
      }
    },
    [hideOverlay, showOverlay]
  );

  const syncHud = useCallback((state: ArkanoidClassicState) => {
    setScore((prev) => (prev === state.score ? prev : state.score));
    setLives((prev) => (prev === state.lives ? prev : state.lives));
  }, []);

  const doLaunch = useCallback(() => {
    const state = stateRef.current;
    const result = classicLaunch(state);
    applyOverlayResult(result);
    syncHud(state);
  }, [applyOverlayResult, syncHud]);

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
          applyOverlayResult(classicPause(state));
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
  }, [applyOverlayResult, doLaunch]);

  useEffect(() => {
    const btn = ovBtnRef.current;
    if (!btn) return;
    btn.addEventListener("click", doLaunch);
    return () => btn.removeEventListener("click", doLaunch);
  }, [doLaunch]);

  useEffect(() => {
    const images: ArkanoidBallFaceImages = ARKANOID_BALL_FACE_PATHS.map((src) => {
      const img = new Image();
      img.src = src;
      return img;
    });
    faceImagesRef.current = images;
  }, []);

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
      applyOverlayResult(classicStep(state, dt));
      syncHud(state);
      drawClassicFrame(ctx, state, faceImagesRef.current);
      frameId = requestAnimationFrame(frame);
    };

    frameId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(frameId);
  }, [applyOverlayResult, syncHud]);

  return (
    <div className="arkanoid-draft-root mx-auto flex w-full max-w-[480px] flex-col">
      <header>
        <div className="title">{ARKANOID_DISPLAY_NAME}</div>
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
        <div ref={overlayRef} className="overlay" id="overlay">
          <h2 ref={ovTitleRef} id="ov-title">
            {ARKANOID_DISPLAY_NAME}
          </h2>
          <p ref={ovMsgRef} id="ov-msg">
            空白鍵或點擊發射
          </p>
          <button ref={ovBtnRef} type="button" id="ov-btn">
            開始
          </button>
        </div>
      </div>
      <footer>
        <Link href="https://www.gearupquiz.com/">增分寶 GearUp Quiz</Link>
      </footer>
    </div>
  );
}