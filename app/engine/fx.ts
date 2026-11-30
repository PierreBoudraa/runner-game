import { rand, pick } from "./core";
import { C, FONT, star } from "./toon";

type P = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: "dot" | "star" | "ring" | "puff" | "text" | "spark";
  rot: number;
  vr: number;
  text?: string;
};

/** Particules, textes flottants et tremblement d'écran. */
export class Fx {
  parts: P[] = [];
  shakeAmt = 0;
  flashAmt = 0;
  flashColor = "#fff";
  hitstop = 0;

  burst(x: number, y: number, n: number, colors: string[], o: { speed?: number; size?: number; g?: number; life?: number; kind?: P["kind"]; up?: number } = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(0.3, 1) * (o.speed ?? 220);
      this.parts.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - (o.up ?? 0),
        g: o.g ?? 500,
        life: 0,
        max: rand(0.6, 1) * (o.life ?? 0.7),
        size: rand(0.6, 1.2) * (o.size ?? 6),
        color: pick(colors),
        kind: o.kind ?? "dot",
        rot: rand(0, 6),
        vr: rand(-8, 8),
      });
    }
  }

  stars(x: number, y: number, n = 6) {
    this.burst(x, y, n, [C.goldLight, "#fff"], { kind: "star", size: 9, speed: 200, g: 300, life: 0.6 });
  }

  puff(x: number, y: number, n = 6, color = "#ffffff") {
    this.burst(x, y, n, [color], { kind: "puff", size: 12, speed: 70, g: -30, life: 0.5 });
  }

  ring(x: number, y: number, color = "#fff", size = 30) {
    this.parts.push({ x, y, vx: 0, vy: 0, g: 0, life: 0, max: 0.35, size, color, kind: "ring", rot: 0, vr: 0 });
  }

  text(x: number, y: number, str: string, color = "#fff", size = 26) {
    this.parts.push({ x, y, vx: 0, vy: -70, g: 60, life: 0, max: 0.9, size, color, kind: "text", rot: 0, vr: 0, text: str });
  }

  shake(a: number) {
    this.shakeAmt = Math.max(this.shakeAmt, a);
  }

  flash(color = "#fff", a = 0.6) {
    this.flashColor = color;
    this.flashAmt = Math.max(this.flashAmt, a);
  }

  update(dt: number) {
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 40);
    this.flashAmt = Math.max(0, this.flashAmt - dt * 3);
    for (const p of this.parts) {
      p.life += dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.kind === "puff") {
        p.vx *= 0.96;
        p.vy *= 0.96;
      }
    }
    this.parts = this.parts.filter((p) => p.life < p.max);
  }

  applyShake(ctx: CanvasRenderingContext2D) {
    if (this.shakeAmt > 0.1) ctx.translate(rand(-1, 1) * this.shakeAmt, rand(-1, 1) * this.shakeAmt);
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.parts) {
      const t = p.life / p.max;
      ctx.save();
      ctx.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      switch (p.kind) {
        case "dot":
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1 - t * 0.5), 0, Math.PI * 2);
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = C.ink;
          ctx.stroke();
          break;
        case "spark":
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size * 0.5;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
          ctx.stroke();
          break;
        case "star":
          star(ctx, p.x, p.y, p.size * (1 - t * 0.4), p.color, p.rot, 2);
          break;
        case "puff":
          ctx.globalAlpha *= 0.85;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.6 + t), 0, Math.PI * 2);
          ctx.fill();
          break;
        case "ring":
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 5 * (1 - t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.3 + t * 1.2), 0, Math.PI * 2);
          ctx.stroke();
          break;
        case "text": {
          const s = t < 0.15 ? 0.5 + (t / 0.15) * 0.7 : 1.2 - Math.min(0.2, (t - 0.15) * 0.5);
          ctx.translate(p.x, p.y);
          ctx.scale(s, s);
          ctx.font = `${p.size}px ${FONT}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineJoin = "round";
          ctx.lineWidth = p.size * 0.22;
          ctx.strokeStyle = C.ink;
          ctx.strokeText(p.text ?? "", 0, 0);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text ?? "", 0, 0);
          break;
        }
      }
      ctx.restore();
    }
  }

  drawFlash(ctx: CanvasRenderingContext2D, W: number, H: number) {
    if (this.flashAmt <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = this.flashAmt;
    ctx.fillStyle = this.flashColor;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  clear() {
    this.parts = [];
    this.shakeAmt = 0;
    this.flashAmt = 0;
  }
}
