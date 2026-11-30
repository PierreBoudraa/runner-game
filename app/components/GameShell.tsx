"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { audio } from "../engine/audio";
import { store, type Game, type GameHooks, type GameResult } from "../engine/core";

type Phase = "loading" | "menu" | "playing" | "paused" | "over";

export type Choice = { id: string; label: string; img: string };

type Props = {
  title: string;
  subtitle: string;
  storageKey: string;
  heroes: string[];
  controls: [string, string][];
  choices?: Choice[];
  accent?: string;
  /** Jeu pensé pour l'écran à l'horizontale : conseille de tourner le téléphone. */
  landscape?: boolean;
  create: (canvas: HTMLCanvasElement, hooks: GameHooks) => Game | Promise<Game>;
};

export default function GameShell({ title, subtitle, storageKey, heroes, controls, choices, accent = "#ffcf3f", landscape, create }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const overAt = useRef(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [result, setResult] = useState<GameResult | null>(null);
  const [best, setBest] = useState(0);
  const [newBest, setNewBest] = useState(false);
  const [muted, setMuted] = useState(false);
  const [choice, setChoice] = useState(choices?.[0]?.id);
  const phaseRef = useRef<Phase>("loading");
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    const unsub = audio.subscribe(setMuted);
    let cancelled = false;
    const hooks: GameHooks = {
      gameOver(res) {
        const r = { ...res, score: Math.max(0, Math.floor(res.score)) };
        const prev = store.get(storageKey + ":best");
        const isBest = r.score > prev;
        if (isBest) store.set(storageKey + ":best", r.score);
        setBest(Math.max(prev, r.score));
        setNewBest(isBest && r.score > 0);
        setResult(r);
        overAt.current = performance.now();
        setPhase("over");
      },
    };
    const canvas = canvasRef.current;
    if (!canvas) return;
    Promise.resolve(create(canvas, hooks)).then((g) => {
      if (cancelled) {
        g.destroy();
        return;
      }
      gameRef.current = g;
      setBest(store.get(storageKey + ":best"));
      setMuted(audio.muted);
      setPhase("menu");
    });
    return () => {
      cancelled = true;
      unsub();
      audio.music(null);
      gameRef.current?.destroy();
      gameRef.current = null;
    };
  }, [create, storageKey]);

  const start = useCallback(() => {
    audio.unlock();
    audio.play("click");
    setResult(null);
    setNewBest(false);
    gameRef.current?.start(choice);
    gameRef.current?.setPaused(false);
    setPhase("playing");
  }, [choice]);

  const pause = useCallback((p: boolean) => {
    gameRef.current?.setPaused(p);
    setPhase(p ? "paused" : "playing");
    audio.play("click");
  }, []);

  const toMenu = useCallback(() => {
    gameRef.current?.idle();
    gameRef.current?.setPaused(false);
    audio.music(null);
    setPhase("menu");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ph = phaseRef.current;
      if (e.code === "KeyM") {
        audio.unlock();
        audio.toggleMute();
        return;
      }
      if ((e.code === "Escape" || e.code === "KeyP") && (ph === "playing" || ph === "paused")) {
        e.preventDefault();
        pause(ph === "playing");
        return;
      }
      if ((e.code === "Enter" || e.code === "Space") && !e.repeat) {
        if (ph === "menu" || (ph === "over" && performance.now() - overAt.current > 700)) {
          e.preventDefault();
          start();
        } else if (ph === "paused") {
          e.preventDefault();
          pause(false);
        }
      }
      if (ph === "menu" && choices && (e.code === "ArrowLeft" || e.code === "ArrowRight")) {
        const i = choices.findIndex((c) => c.id === choice);
        const n = (i + (e.code === "ArrowLeft" ? -1 : 1) + choices.length) % choices.length;
        setChoice(choices[n].id);
        audio.unlock();
        audio.play("tick");
      }
    };
    const onVis = () => {
      if (document.hidden && phaseRef.current === "playing") pause(true);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [start, pause, choices, choice]);

  return (
    <main className="shell" style={{ ["--accent" as string]: accent }}>
      <div className="stage">
        <canvas ref={canvasRef} />
      </div>

      {(phase === "playing" || phase === "paused") && (
        <div className="topbar">
          <button className="round" aria-label="Pause" onClick={() => pause(phase === "playing")}>
            {phase === "playing" ? "❚❚" : "▶"}
          </button>
          <button
            className="round"
            aria-label={muted ? "Activer le son" : "Couper le son"}
            onClick={() => {
              audio.unlock();
              audio.toggleMute();
            }}
          >
            {muted ? "🔇" : "🔊"}
          </button>
        </div>
      )}

      {landscape && <div className="rotate-hint">↻ Tourne ton téléphone pour jouer en grand</div>}

      {phase === "loading" && (
        <div className="overlay">
          <p className="loading">Chargement…</p>
        </div>
      )}

      {phase === "menu" && (
        <div className="overlay menu">
          <div className="card">
            <div className="heroes">
              {heroes.map((h, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={h} src={`/art/${h}.png`} alt="" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
            </div>
            <h1 className="title">{title}</h1>
            <p className="subtitle">{subtitle}</p>

            {choices && (
              <div className="choices">
                {choices.map((c) => (
                  <button
                    key={c.id}
                    className={"choice" + (c.id === choice ? " on" : "")}
                    onClick={() => {
                      audio.unlock();
                      audio.play("tick");
                      setChoice(c.id);
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/art/${c.img}.png`} alt="" />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            )}

            <button className="play" onClick={start} autoFocus>
              Jouer
            </button>
            {best > 0 && <p className="best">Record : {best.toLocaleString("fr-FR")}</p>}
            <ul className="controls">
              {controls.map(([k, v]) => (
                <li key={k}>
                  <kbd>{k}</kbd>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
            <button
              className="mute"
              onClick={() => {
                audio.unlock();
                audio.toggleMute();
              }}
            >
              {muted ? "🔇 Son coupé" : "🔊 Son activé"}
            </button>
          </div>
        </div>
      )}

      {phase === "paused" && (
        <div className="overlay">
          <div className="card small">
            <h2 className="title">Pause</h2>
            <button className="play" onClick={() => pause(false)} autoFocus>
              Reprendre
            </button>
            <div className="row">
              <button className="ghost" onClick={start}>
                Recommencer
              </button>
              <button className="ghost" onClick={toMenu}>
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === "over" && result && (
        <div className="overlay">
          <div className="card small pop">
            <h2 className={"title" + (result.won ? " win" : "")}>{result.title ?? (result.won ? "Victoire !" : "Perdu !")}</h2>
            {result.detail && <p className="subtitle">{result.detail}</p>}
            <p className="score">{result.score.toLocaleString("fr-FR")}</p>
            {newBest ? <p className="record">Nouveau record !</p> : best > 0 && <p className="best">Record : {best.toLocaleString("fr-FR")}</p>}
            <button className="play" onClick={start} autoFocus>
              Rejouer
            </button>
            <button className="ghost" onClick={toMenu}>
              Menu
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
