/**
 * Dessin « cartoon » : gros contours sombres, aplats vifs, ombres simples —
 * le même style que les planches de personnages.
 */

export const C = {
  ink: "#1a1020",
  white: "#fffaf0",
  catPurple: "#8a3fd6",
  catDark: "#5a2399",
  catBelly: "#e2a3f2",
  dogYellow: "#f6b40e",
  dogLight: "#ffd54a",
  dogBrown: "#8b4a1f",
  red: "#d7263d",
  redDark: "#9e1b2a",
  gold: "#f5b700",
  goldLight: "#ffe066",
  pink: "#f07ca6",
  blue: "#2f6fdb",
  sky: "#7ec8ff",
  grass: "#5cc24a",
  grassDark: "#3a8f33",
  wood: "#b9773f",
  woodDark: "#7a4a22",
  metal: "#4a4f58",
  vacuumRed: "#ff2a2a",
};

export const FONT = '"Luckiest Guy", "Arial Black", system-ui, sans-serif';

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function toonRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, lw = 4, stroke = C.ink) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

export function toonCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, lw = 4, stroke = C.ink) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

export function toonEllipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, lw = 4, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
  }
}

/** Petit reflet blanc (donne du volume aux aplats). */
export function shine(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, alpha = 0.45) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function groundShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, alpha = 0.25) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, w / 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function text(
  ctx: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  size: number,
  fill = "#fff",
  opts: { align?: CanvasTextAlign; stroke?: string; lw?: number; baseline?: CanvasTextBaseline; alpha?: number } = {},
) {
  ctx.save();
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = opts.align ?? "center";
  ctx.textBaseline = opts.baseline ?? "middle";
  ctx.globalAlpha *= opts.alpha ?? 1;
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  const lw = opts.lw ?? Math.max(3, size * 0.18);
  if (lw > 0) {
    ctx.strokeStyle = opts.stroke ?? C.ink;
    ctx.lineWidth = lw;
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export type DrawOpts = {
  flip?: boolean;
  rot?: number;
  sx?: number;
  sy?: number;
  alpha?: number;
  /** ancre horizontale (0 = gauche, 0.5 = centre) */
  ax?: number;
  /** ancre verticale (0 = haut, 1 = bas) */
  ay?: number;
};

/** Dessine une image à une hauteur donnée, avec ancre, miroir, rotation et étirement. */
export function sprite(ctx: CanvasRenderingContext2D, img: CanvasImageSource | undefined, x: number, y: number, h: number, o: DrawOpts = {}) {
  if (!img) return;
  const iw = (img as HTMLImageElement).width;
  const ih = (img as HTMLImageElement).height;
  if (!iw || !ih) return;
  const w = (iw / ih) * h;
  ctx.save();
  ctx.translate(x, y);
  if (o.rot) ctx.rotate(o.rot);
  ctx.scale((o.flip ? -1 : 1) * (o.sx ?? 1), o.sy ?? 1);
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  ctx.drawImage(img, -w * (o.ax ?? 0.5), -h * (o.ay ?? 0.5), w, h);
  ctx.restore();
}

/** Version teintée d'une image (pour les ennemis effrayés, les flashs de dégâts…). */
export function tinted(img: HTMLImageElement, color: string, amount: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = "source-atop";
  g.globalAlpha = amount;
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Version en niveaux de gris/assombrie (silhouette). */
export function silhouette(img: HTMLImageElement, color: string): HTMLCanvasElement {
  return tinted(img, color, 1);
}

// ---------- objets récurrents de l'univers ----------

export function croquette(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  // forme de petite étoile arrondie (croquette)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rr2 = i % 2 ? r * 0.78 : r;
    ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2);
  }
  ctx.closePath();
  ctx.fillStyle = "#b5651d";
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.32);
  ctx.strokeStyle = C.ink;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.fillStyle = "#e09a4f";
  ctx.beginPath();
  ctx.arc(-r * 0.2, -r * 0.2, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function bone(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, rot = 0, fill = C.white, lw?: number) {
  const r = len * 0.17;
  const hl = len / 2 - r;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  // os : une barre + 4 boules, contour dessiné d'abord pour qu'il entoure l'ensemble
  ctx.lineJoin = "round";
  const w = lw ?? Math.max(2, len * 0.09);
  const shapes = () => {
    ctx.beginPath();
    ctx.rect(-hl, -r * 0.55, hl * 2, r * 1.1);
    ctx.moveTo(-hl + r, -r * 0.7);
    ctx.arc(-hl, -r * 0.7, r, 0, Math.PI * 2);
    ctx.moveTo(-hl + r, r * 0.7);
    ctx.arc(-hl, r * 0.7, r, 0, Math.PI * 2);
    ctx.moveTo(hl + r, -r * 0.7);
    ctx.arc(hl, -r * 0.7, r, 0, Math.PI * 2);
    ctx.moveTo(hl + r, r * 0.7);
    ctx.arc(hl, r * 0.7, r, 0, Math.PI * 2);
  };
  shapes();
  ctx.lineWidth = w * 2;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
  shapes();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(-hl, r * 0.1, hl * 2, r * 0.45);
  ctx.restore();
}

export function fish(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, color = "#4fb3ff", rot = 0, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (flip) ctx.scale(-1, 1);
  const h = len * 0.42;
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, len * 0.07);
  ctx.strokeStyle = C.ink;
  // queue
  ctx.beginPath();
  ctx.moveTo(-len * 0.32, 0);
  ctx.lineTo(-len * 0.55, -h * 0.55);
  ctx.lineTo(-len * 0.5, 0);
  ctx.lineTo(-len * 0.55, h * 0.55);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  // corps
  ctx.beginPath();
  ctx.ellipse(len * 0.05, 0, len * 0.4, h / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // ventre
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(-len * 0.4, h * 0.05, len, h);
  ctx.restore();
  // oeil
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(len * 0.25, -h * 0.08, len * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = Math.max(1, len * 0.03);
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(len * 0.27, -h * 0.08, len * 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Médaillon d'or en croissant de lune (la « pièce » de l'univers). */
export function moonCoin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin = 0) {
  const sx = Math.max(0.15, Math.abs(Math.cos(spin)));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, 1);
  toonCircle(ctx, 0, 0, r, C.gold, Math.max(2, r * 0.22));
  ctx.fillStyle = C.goldLight;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
  ctx.fill();
  // croissant
  ctx.fillStyle = "#c98a00";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.48, Math.PI * 0.25, Math.PI * 1.75);
  ctx.arc(r * 0.2, -r * 0.05, r * 0.38, Math.PI * 1.6, Math.PI * 0.4, true);
  ctx.closePath();
  ctx.fill();
  shine(ctx, -r * 0.35, -r * 0.4, r * 0.18, r * 0.1, 0.8);
  ctx.restore();
}

export function heart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, fill = C.red) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s * 0.6, -s * 0.05, -s * 0.5, -s * 0.6, 0, -s * 0.3);
  ctx.bezierCurveTo(s * 0.5, -s * 0.6, s * 0.6, -s * 0.05, 0, s * 0.35);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(2, s * 0.12);
  ctx.strokeStyle = C.ink;
  ctx.lineJoin = "round";
  ctx.stroke();
  shine(ctx, -s * 0.22, -s * 0.22, s * 0.1, s * 0.06, 0.7);
  ctx.restore();
}

/** Boule de poils / pelote (projectile des chats). */
export function hairball(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color = C.catPurple, t = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t);
  ctx.beginPath();
  const n = 9;
  for (let i = 0; i <= n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const rr2 = i % 2 ? r : r * 0.78;
    ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.22);
  ctx.strokeStyle = C.ink;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.45, 0.4, 2.2);
  ctx.stroke();
  ctx.restore();
}

/** Pelote de laine (bonus). */
export function yarnBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color = "#ff5fa2", t = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t);
  toonCircle(ctx, 0, 0, r, color, Math.max(2, r * 0.18));
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = Math.max(1, r * 0.1);
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.95, r * Math.abs(i) * 0.22 + 0.01, 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  shine(ctx, -r * 0.35, -r * 0.4, r * 0.25, r * 0.14, 0.6);
  ctx.restore();
}

export function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill = C.goldLight, rot = 0, lw?: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const rr2 = i % 2 ? r * 0.45 : r;
    ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lw ?? Math.max(1.5, r * 0.18);
  ctx.strokeStyle = C.ink;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

/** Petit tapis de bouton « pause / son » dessiné dans le canvas. */
export function badge(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = "rgba(26,16,32,0.55)") {
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
