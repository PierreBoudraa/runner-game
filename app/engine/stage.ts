/**
 * Canvas en résolution logique fixe (W x H), mis à l'échelle pour remplir son parent
 * sans déformation, net sur les écrans haute densité.
 */
export class Stage {
  readonly ctx: CanvasRenderingContext2D;
  scale = 1;
  dpr = 1;
  private ro: ResizeObserver;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly W: number,
    readonly H: number,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D indisponible");
    this.ctx = ctx;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? document.body);
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement ?? document.body;
    const pw = parent.clientWidth;
    const ph = parent.clientHeight;
    this.scale = Math.max(0.1, Math.min(pw / this.W, ph / this.H));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cssW = Math.floor(this.W * this.scale);
    const cssH = Math.floor(this.H * this.scale);
    this.canvas.style.width = cssW + "px";
    this.canvas.style.height = cssH + "px";
    this.canvas.width = Math.floor(cssW * this.dpr);
    this.canvas.height = Math.floor(cssH * this.dpr);
  }

  /** Prépare le contexte pour dessiner en coordonnées logiques. */
  begin() {
    const k = (this.canvas.width / this.W) || 1;
    this.ctx.setTransform(k, 0, 0, k, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = "high";
  }

  toLogical(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / r.width) * this.W,
      y: ((clientY - r.top) / r.height) * this.H,
    };
  }

  destroy() {
    this.ro.disconnect();
  }
}
