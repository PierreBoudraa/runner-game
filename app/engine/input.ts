import type { Stage } from "./stage";

export type Dir = "up" | "down" | "left" | "right";

export type VButton = { id: string; x: number; y: number; r: number; label: string };

const KEYMAP: Record<string, string> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  Space: "action",
  KeyJ: "action",
  KeyX: "fire",
  KeyK: "fire",
  ShiftLeft: "fire",
  ShiftRight: "fire",
  Enter: "action",
};

const PREVENT = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);

/**
 * Clavier + tactile. Les touches physiques sont traduites en actions
 * (up/down/left/right/action/fire) : ZQSD sur AZERTY = WASD (code physique).
 */
export class Input {
  private held = new Map<string, number>();
  private pressedSet = new Set<string>();
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; btn: string | null }>();
  buttons: VButton[] = [];
  touchUsed = false;
  onSwipe: ((d: Dir) => void) | null = null;
  onTap: ((x: number, y: number) => void) | null = null;
  /** Glissé continu (runner) : déclenché dès que le doigt a assez bougé. */
  instantSwipe = false;
  enabled = true;

  constructor(private stage: Stage) {
    window.addEventListener("keydown", this.kd);
    window.addEventListener("keyup", this.ku);
    window.addEventListener("blur", this.clear);
    const c = stage.canvas;
    c.addEventListener("pointerdown", this.pd);
    c.addEventListener("pointermove", this.pm);
    c.addEventListener("pointerup", this.pu);
    c.addEventListener("pointercancel", this.pu);
    c.style.touchAction = "none";
    // sur téléphone / tablette, on affiche les boutons tactiles dès le départ
    this.touchUsed = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  }

  private kd = (e: KeyboardEvent) => {
    const a = KEYMAP[e.code];
    if (!a || !this.enabled) return;
    if (PREVENT.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.press(a);
  };

  private ku = (e: KeyboardEvent) => {
    const a = KEYMAP[e.code];
    if (a) this.release(a);
  };

  private press(a: string) {
    this.held.set(a, (this.held.get(a) ?? 0) + 1);
    this.pressedSet.add(a);
    if (this.onSwipe && (a === "up" || a === "down" || a === "left" || a === "right")) this.onSwipe(a);
  }

  private release(a: string) {
    const n = (this.held.get(a) ?? 1) - 1;
    if (n <= 0) this.held.delete(a);
    else this.held.set(a, n);
  }

  private clear = () => {
    this.held.clear();
  };

  private buttonAt(x: number, y: number) {
    for (const b of this.buttons) {
      if ((x - b.x) ** 2 + (y - b.y) ** 2 <= (b.r * 1.25) ** 2) return b.id;
    }
    return null;
  }

  private pd = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType !== "mouse") this.touchUsed = true;
    this.stage.canvas.setPointerCapture?.(e.pointerId);
    const p = this.stage.toLogical(e.clientX, e.clientY);
    const btn = this.touchUsed ? this.buttonAt(p.x, p.y) : null;
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), btn });
    if (btn) {
      this.held.set(btn, (this.held.get(btn) ?? 0) + 1);
      this.pressedSet.add(btn);
    }
  };

  private pm = (e: PointerEvent) => {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    const p = this.stage.toLogical(e.clientX, e.clientY);
    ptr.x = p.x;
    ptr.y = p.y;
    if (ptr.btn) {
      // glisser d'un bouton à l'autre (gauche <-> droite)
      const nb = this.buttonAt(p.x, p.y);
      if (nb && nb !== ptr.btn) {
        this.release(ptr.btn);
        ptr.btn = nb;
        this.held.set(nb, (this.held.get(nb) ?? 0) + 1);
        this.pressedSet.add(nb);
      }
      return;
    }
    if (this.instantSwipe) {
      const d = this.swipeDir(ptr, 28);
      if (d) {
        this.onSwipe?.(d);
        ptr.sx = p.x;
        ptr.sy = p.y;
        ptr.t = -1; // ce doigt ne compte plus comme un tap
      }
    }
  };

  private swipeDir(ptr: { x: number; y: number; sx: number; sy: number }, min: number): Dir | null {
    const dx = ptr.x - ptr.sx;
    const dy = ptr.y - ptr.sy;
    const k = 1 / this.stage.scale;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < min * Math.min(1, k)) return null;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
    return dy > 0 ? "down" : "up";
  }

  private pu = (e: PointerEvent) => {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    this.pointers.delete(e.pointerId);
    if (ptr.btn) {
      this.release(ptr.btn);
      return;
    }
    if (ptr.t < 0) return;
    const d = this.swipeDir(ptr, 22);
    if (d) this.onSwipe?.(d);
    else if (performance.now() - ptr.t < 350) this.onTap?.(ptr.x, ptr.y);
  };

  /** Doigt (ou souris) actuellement appuyé hors des boutons, en coordonnées logiques. */
  pointer(): { x: number; y: number } | null {
    for (const p of this.pointers.values()) if (!p.btn) return { x: p.x, y: p.y };
    return null;
  }

  down(a: string) {
    return this.held.has(a);
  }

  pressed(a: string) {
    return this.pressedSet.has(a);
  }

  /** À appeler après chaque pas de logique. */
  endStep() {
    this.pressedSet.clear();
  }

  reset() {
    this.held.clear();
    this.pressedSet.clear();
    this.pointers.clear();
  }

  destroy() {
    window.removeEventListener("keydown", this.kd);
    window.removeEventListener("keyup", this.ku);
    window.removeEventListener("blur", this.clear);
    const c = this.stage.canvas;
    c.removeEventListener("pointerdown", this.pd);
    c.removeEventListener("pointermove", this.pm);
    c.removeEventListener("pointerup", this.pu);
    c.removeEventListener("pointercancel", this.pu);
  }

  /** Dessine les boutons tactiles (seulement si l'écran tactile a servi). */
  drawButtons(ctx: CanvasRenderingContext2D) {
    if (!this.touchUsed) return;
    ctx.save();
    for (const b of this.buttons) {
      const on = this.held.has(b.id);
      ctx.globalAlpha = on ? 0.55 : 0.3;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = on ? 0.9 : 0.6;
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#1a1020";
      ctx.stroke();
      ctx.fillStyle = "#1a1020";
      ctx.font = `${Math.round(b.r * 0.8)}px "Luckiest Guy", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.label, b.x, b.y + b.r * 0.06);
    }
    ctx.restore();
  }
}
