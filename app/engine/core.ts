export type Vec = { x: number; y: number };

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));
export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const chance = (p: number) => Math.random() < p;
export const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);
export const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const STEP = 1 / 120;

/**
 * Boucle à pas fixe : la logique tourne toujours à 120 Hz, quel que soit l'écran,
 * le rendu suit requestAnimationFrame.
 */
export class Loop {
  private raf = 0;
  private last = 0;
  private acc = 0;
  paused = false;
  time = 0;

  constructor(
    private update: (dt: number) => void,
    private render: () => void,
  ) {}

  start() {
    this.last = performance.now();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      const elapsed = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.paused) {
        this.acc += elapsed;
        while (this.acc >= STEP) {
          this.update(STEP);
          this.time += STEP;
          this.acc -= STEP;
        }
      }
      this.render();
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }
}

export interface GameResult {
  score: number;
  won?: boolean;
  title?: string;
  detail?: string;
}

export interface GameHooks {
  gameOver(result: GameResult): void;
}

export interface Game {
  start(choice?: string): void;
  setPaused(paused: boolean): void;
  /** Retour à l'écran titre : le décor rejoue tout seul derrière le menu. */
  idle(): void;
  destroy(): void;
}

export const store = {
  get(key: string, fallback = 0): number {
    try {
      const v = localStorage.getItem("cvd:" + key);
      return v == null ? fallback : Number(v) || fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: number) {
    try {
      localStorage.setItem("cvd:" + key, String(value));
    } catch {
      /* stockage indisponible (navigation privée) */
    }
  },
};
