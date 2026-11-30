import { audio, type Song } from "../engine/audio";
import { assetsReady, type Images } from "../engine/assets";
import { Loop, approach, chance, clamp, lerp, pick, rand, type Game, type GameHooks } from "../engine/core";
import { Fx } from "../engine/fx";
import { Input, type Dir } from "../engine/input";
import { Stage } from "../engine/stage";
import { C, croquette, sprite, star, text, toonRect } from "../engine/toon";

const W = 600;
const H = 900;

// caméra (unités du monde ≈ pixels à la profondeur du joueur / 2)
const HORIZON = 225;
const CAM_H = 340;
const CAM_Z = -265;
const FOCAL = 400;
const FAR = 3200;
const FADE = 700; // les objets lointains apparaissent en fondu

const LANE = 115;
const LANES = [-LANE, 0, LANE];
const ROAD = 185;
const WALK = 290;

const GRAV = 2700;
const JUMP_V = 950;
const SUPER_V = 1400;
const SLIDE_T = 0.62;

type Kind = "cat" | "dog";
type ObKind = "low" | "high" | "van";
type Ob = { kind: ObKind; lane: number; z: number; len: number; color: string; speed: number; hit: boolean };
type Coin = { lane: number; x: number; z: number; y: number; taken: boolean; fly: number };
type PowerKind = "magnet" | "boots" | "shield" | "x2";
type Power = { lane: number; z: number; kind: PowerKind; taken: boolean };
/** Zone (en distance absolue) qu'une camionnette rend infranchissable dans sa voie. */
type Block = { lane: number; a: number; b: number; group: number };
type Deco = { side: -1 | 1; z: number; kind: "house" | "tree" | "lamp" | "hydrant"; w: number; h: number; d: number; color: string; roof: string };

const HOUSE_COLORS = ["#ffb3c7", "#9fd8ff", "#ffe08a", "#b8f2a6", "#d4b8ff", "#ffc89a"];
const ROOF_COLORS = ["#d7263d", "#5a2399", "#2f6fdb", "#7a4a22"];
const VAN_COLORS = ["#f5f5f5", "#ffd54a", "#7fd1ff", "#ff8a80"];

const POWER_COLORS: Record<PowerKind, string> = { magnet: "#ff9b9b", boots: "#7dff8a", shield: "#7fe0ff", x2: "#ffcf3f" };
const POWER_NAMES: Record<PowerKind, string> = { magnet: "Aimant", boots: "Super saut", shield: "Bouclier", x2: "Score x2" };

const SONG: Song = {
  bpm: 152,
  lead: `E5 . E5 . B4 . E5 . G5 . F#5 . E5 . B4 . D5 . D5 . A4 . D5 . F#5 . E5 . D5 . A4 .
         C5 . C5 . G4 . C5 . E5 . D5 . C5 . G4 . B4 . D5 . F#5 . A5 . G5 - F#5 - E5 - - -`,
  bass: `E2 . E3 . E2 . E3 . E2 . E3 . E2 . E3 . D2 . D3 . D2 . D3 . D2 . D3 . D2 . D3 .
         C2 . C3 . C2 . C3 . C2 . C3 . C2 . C3 . B1 . B2 . B1 . B2 . E2 . E3 . E2 . E3 .`,
  drums: "k.hsk.hsk.hsk.hs",
  bassWave: "sawtooth",
};

const SKY = [
  { top: "#59b6ff", bottom: "#c8ecff", grass: "#5cc24a", sun: "#ffe066" }, // jour
  { top: "#ff8a5c", bottom: "#ffd29a", grass: "#6aa84f", sun: "#ff6b3d" }, // coucher
  { top: "#100a35", bottom: "#3d2a7a", grass: "#2f6a3a", sun: "#ffe066" }, // nuit
];

function mixColor(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + pa.map((v, i) => Math.round(lerp(v, pb[i], t)).toString(16).padStart(2, "0")).join("");
}

class RunnerGame implements Game {
  private stage: Stage;
  private input: Input;
  private loop: Loop;
  private fx = new Fx();
  private mode: "idle" | "intro" | "play" | "caught" | "over" = "idle";
  private modeT = 0;
  private t = 0;
  private hero: Kind = "cat";
  // joueur
  private lane = 1;
  private prevLane = 1;
  private px = 0;
  private py = 0;
  private vy = 0;
  private slideT = 0;
  private stumble = 0; // > 0 : l'Aspirateur colle aux talons
  private chase = 1; // 0..1 : présence de l'Aspirateur à l'écran
  private bumpT = 0;
  private dist = 0;
  private speed = 560;
  private score = 0;
  private kibble = 0;
  // monde
  private obs: Ob[] = [];
  private coins: Coin[] = [];
  private powers: Power[] = [];
  private deco: Deco[] = [];
  private nextRow = 900;
  private blocks: Block[] = [];
  private rowId = 0;
  private nextDeco = [0, 0];
  // bonus
  private magnet = 0;
  private boots = 0;
  private x2 = 0;
  private shield = false;
  private camX = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private hooks: GameHooks,
    private img: Images,
  ) {
    this.stage = new Stage(canvas, W, H);
    this.input = new Input(this.stage);
    this.input.instantSwipe = true;
    this.input.onSwipe = (d) => this.command(d);
    this.loop = new Loop(
      (dt) => this.update(dt),
      () => this.render(),
    );
    this.reset();
    this.loop.start();
  }

  private reset() {
    this.lane = 1;
    this.prevLane = 1;
    this.px = 0;
    this.py = 0;
    this.vy = 0;
    this.slideT = 0;
    this.stumble = 0;
    this.dist = 0;
    this.speed = 560;
    this.score = 0;
    this.kibble = 0;
    this.obs = [];
    this.coins = [];
    this.powers = [];
    this.deco = [];
    this.nextRow = 1500;
    this.blocks = [];
    this.nextDeco = [0, 0];
    this.magnet = 0;
    this.boots = 0;
    this.x2 = 0;
    this.shield = false;
    this.fx.clear();
    // décor initial
    for (const side of [-1, 1] as const) {
      while (this.nextDeco[side < 0 ? 0 : 1] < FAR) this.spawnDeco(side, this.nextDeco[side < 0 ? 0 : 1]);
    }
  }

  start(choice?: string) {
    this.hero = choice === "dog" ? "dog" : "cat";
    this.reset();
    this.mode = "intro";
    this.modeT = 0;
    this.chase = 1;
    this.input.reset();
    audio.play("vacuum");
    audio.play(this.hero === "cat" ? "meow" : "bark");
    audio.music(SONG);
  }

  idle() {
    this.reset();
    this.mode = "idle";
    this.chase = 0;
    audio.music(null);
  }

  setPaused(p: boolean) {
    this.loop.paused = p && this.mode !== "idle";
    if (this.mode === "play" || this.mode === "intro") audio.music(p ? null : SONG);
  }

  destroy() {
    this.loop.stop();
    this.input.destroy();
    this.stage.destroy();
  }

  // ---------- commandes ----------

  private command(d: Dir) {
    if (this.mode !== "play" && this.mode !== "intro") return;
    this.act(d);
  }

  private act(d: Dir) {
    if (d === "left" || d === "right") {
      const nl = clamp(this.lane + (d === "left" ? -1 : 1), 0, 2);
      if (nl === this.lane) {
        this.sideBump();
        return;
      }
      // une camionnette déjà à côté : on rebondit
      if (this.blockedSide(nl)) {
        this.sideBump();
        return;
      }
      this.prevLane = this.lane;
      this.lane = nl;
      audio.play("whoosh");
    } else if (d === "up") {
      if (this.py <= 0.01) {
        this.vy = this.boots > 0 ? SUPER_V : JUMP_V;
        this.slideT = 0;
        audio.play("jump", this.boots > 0 ? 1.3 : 1);
      }
    } else if (d === "down") {
      if (this.py > 0.01) this.vy = -1600;
      this.slideT = SLIDE_T;
      audio.play("slide");
    }
  }

  private blockedSide(lane: number) {
    return this.obs.some((o) => o.lane === lane && o.kind === "van" && o.z < 40 && o.z + o.len > -40 && this.py < 170);
  }

  private sideBump() {
    if (this.mode !== "play") return;
    this.bumpT = 0.25;
    audio.play("bump");
    this.fx.shake(6);
    this.trip();
  }

  /** Trébuchement : l'Aspirateur se rapproche. Deux fois de suite = attrapé. */
  private trip() {
    if (this.stumble > 0) {
      this.caught();
      return;
    }
    this.stumble = 5;
    audio.play("vacuum");
  }

  private caught() {
    if (this.mode !== "play") return;
    if (this.shield) {
      this.shield = false;
      this.stumble = 0;
      audio.play("power");
      this.fx.flash("#7fe0ff", 0.4);
      return;
    }
    this.mode = "caught";
    this.modeT = 0;
    audio.music(null);
    audio.play("hit");
    audio.play("vacuum");
    this.fx.shake(16);
    this.fx.flash("#ffffff", 0.5);
  }

  // ---------- génération ----------

  private spawnDeco(side: -1 | 1, z: number) {
    const r = Math.random();
    let d: Deco;
    if (r < 0.62) {
      const w = rand(220, 320);
      d = { side, z, kind: "house", w, h: rand(220, 340), d: rand(260, 380), color: pick(HOUSE_COLORS), roof: pick(ROOF_COLORS) };
    } else if (r < 0.85) d = { side, z, kind: "tree", w: 120, h: 230, d: 60, color: "#3fae49", roof: "" };
    else if (r < 0.95) d = { side, z, kind: "lamp", w: 20, h: 260, d: 20, color: "#3a3550", roof: "" };
    else d = { side, z, kind: "hydrant", w: 30, h: 50, d: 30, color: C.red, roof: "" };
    this.deco.push(d);
    const gap = d.kind === "house" ? d.d + rand(30, 90) : rand(90, 180);
    this.nextDeco[side < 0 ? 0 : 1] = z + gap;
  }

  /**
   * Une camionnette n'est ajoutée que si elle laisse toujours une voie libre :
   * au plus deux camionnettes par rangée, et jamais de chevauchement (marge comprise)
   * avec celles d'une autre rangée. Pour une camionnette qui roule vers nous, on compte
   * toute la distance qu'elle balaie avant de nous croiser.
   */
  private tryVan(lane: number, z: number, len: number, speed: number, group: number) {
    const meet = speed > 0 ? (z * this.speed) / (this.speed + speed) : z;
    const a = this.dist + meet - 60;
    const b = this.dist + z + len + 40;
    const MARGIN = 420; // de quoi changer deux fois de voie à pleine vitesse
    // rien d'autre ne doit se trouver dans la zone que la camionnette occupe ou balaie
    if (this.obs.some((o) => o.lane === lane && o.z < z + len + 60 && o.z + o.len > meet - 60)) return false;
    const same = this.blocks.filter((k) => k.group === group);
    if (same.length >= 2 || same.some((k) => k.lane === lane)) return false;
    if (this.blocks.some((k) => k.group !== group && k.a < b + MARGIN && k.b > a - MARGIN)) return false;
    this.blocks.push({ lane, a, b, group });
    this.coins = this.coins.filter((c) => !(c.lane === lane && c.z > meet - 60 && c.z < z + len + 60));
    this.powers = this.powers.filter((pw) => !(pw.lane === lane && pw.z > meet - 60 && pw.z < z + len + 60));
    this.obs.push({ kind: "van", lane, z, len, color: pick(VAN_COLORS), speed, hit: false });
    return true;
  }

  /** Vrai si une camionnette occupe (ou balaiera) cette portion de voie. */
  private vanAt(lane: number, z0: number, z1: number) {
    return this.blocks.some((k) => k.lane === lane && k.a < this.dist + z1 + 40 && k.b > this.dist + z0 - 40);
  }

  private addOb(kind: ObKind, lane: number, z: number, len: number, color: string) {
    if (this.vanAt(lane, z, z + len)) return;
    this.obs.push({ kind, lane, z, len, color, speed: 0, hit: false });
  }

  private spawnRow(z: number) {
    const lvl = clamp(this.dist / 6000, 0, 1);
    const r = Math.random();
    const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
    const free = lanes[0];
    const coinLine = (lane: number, z0: number, n: number, yFn: (i: number) => number = () => 0) => {
      for (let i = 0; i < n; i++) {
        const cz = z0 + i * 70;
        if (!this.vanAt(lane, cz, cz)) this.coins.push({ lane, x: LANES[lane], z: cz, y: 35 + yFn(i), taken: false, fly: 0 });
      }
    };
    if (r < 0.22) {
      // carton à sauter, croquettes en arc par-dessus
      const l = lanes[1];
      this.addOb("low", l, z, 50, "#c98b4c");
      coinLine(l, z - 140, 5, (i) => Math.sin((i / 4) * Math.PI) * 120);
      if (chance(0.4 + lvl * 0.4)) this.addOb("low", lanes[2], z, 50, "#c98b4c");
    } else if (r < 0.42) {
      // corde à linge : on roule dessous
      const l = lanes[1];
      this.addOb("high", l, z, 30, "#ffe066");
      if (chance(0.5)) this.addOb(chance(0.5) ? "high" : "low", lanes[2], z, 40, "#c98b4c");
      coinLine(free, z - 100, 4);
    } else if (r < 0.72) {
      // camionnettes : une ou deux voies bloquées sur une longue distance
      const n = chance(0.35 + lvl * 0.35) ? 2 : 1;
      const group = ++this.rowId;
      for (let i = 1; i <= n; i++) {
        // deux camionnettes côte à côte restent immobiles pour que la voie libre reste lisible
        const moving = n === 1 && chance(0.3 + lvl * 0.3);
        this.tryVan(lanes[i], z + (i - 1) * rand(0, 160), 380, moving ? rand(160, 260) : 0, group);
      }
      coinLine(free, z, 7);
    } else if (r < 0.9) {
      // ligne de croquettes en zigzag
      const l = lanes[0];
      coinLine(l, z, 8);
      if (chance(0.5 + lvl * 0.3)) this.addOb("low", lanes[1], z + 200, 50, "#c98b4c");
    } else {
      this.addOb("low", lanes[1], z, 50, "#c98b4c");
      this.addOb("high", lanes[2], z, 30, "#ffe066");
      coinLine(free, z - 60, 4);
    }
    if (chance(0.09) && !this.vanAt(free, z + 260, z + 260)) {
      const kind = pick(["magnet", "boots", "shield", "x2"] as const);
      this.powers.push({ lane: free, z: z + 260, kind, taken: false });
    }
  }

  // ---------- logique ----------

  private aiStep() {
    // pilote auto de l'écran titre
    const ahead = this.obs.filter((o) => o.z > 0 && o.z < 520);
    const inLane = ahead.find((o) => o.lane === this.lane);
    if (!inLane) return;
    if (inLane.kind === "low" && inLane.z < 260 && this.py <= 0) this.act("up");
    else if (inLane.kind === "high" && inLane.z < 220 && this.slideT <= 0) this.act("down");
    else if (inLane.kind === "van") {
      const options = [this.lane - 1, this.lane + 1].filter((l) => l >= 0 && l <= 2 && !this.obs.some((o) => o.lane === l && o.z < 700 && o.z + o.len > -60));
      if (options.length) this.act(options[0] < this.lane ? "left" : "right");
    }
  }

  private update(dt: number) {
    this.t += dt;
    this.modeT += dt;
    this.fx.update(dt);
    if (this.mode === "over") {
      this.input.endStep();
      return;
    }
    if (this.mode === "caught") {
      this.speed = approach(this.speed, 0, 2000 * dt);
      this.chase = approach(this.chase, 1.6, dt * 2);
      if (this.modeT > 1.6) {
        this.mode = "over";
        this.hooks.gameOver({
          score: Math.floor(this.score),
          title: "Aspiré !",
          detail: `${Math.floor(this.dist / 10)} m parcourus · ${this.kibble} croquettes`,
        });
      }
      this.input.endStep();
      return;
    }
    if (this.mode === "intro" && this.modeT > 2.5) {
      this.mode = "play";
      this.modeT = 0;
    }
    const playing = this.mode === "play" || this.mode === "intro";
    if (this.mode === "idle") this.aiStep();

    // vitesse et distance
    if (playing) this.speed = Math.min(1150, this.speed + dt * 9);
    else this.speed = 600;
    const dz = this.speed * dt;
    this.dist += dz;
    if (playing) this.score += dz * 0.1 * (this.x2 > 0 ? 2 : 1);

    // joueur
    const target = LANES[this.lane];
    this.px = approach(this.px, target, 1500 * dt);
    if (this.py > 0 || this.vy > 0) {
      this.vy -= GRAV * dt;
      this.py += this.vy * dt;
      if (this.py <= 0) {
        this.py = 0;
        this.vy = 0;
        const f = this.proj(this.px, 0, 0);
        this.fx.puff(f.x, f.y, 3);
      }
    }
    this.slideT = Math.max(0, this.slideT - dt);
    this.bumpT = Math.max(0, this.bumpT - dt);
    this.stumble = Math.max(0, this.stumble - dt);
    this.magnet = Math.max(0, this.magnet - dt);
    this.boots = Math.max(0, this.boots - dt);
    this.x2 = Math.max(0, this.x2 - dt);
    const wantChase = this.mode === "intro" ? 1 - clamp((this.modeT - 1.5) / 1, 0, 1) : this.stumble > 0 ? 1 : 0;
    this.chase = approach(this.chase, wantChase, dt * 1.5);
    this.camX = lerp(this.camX, this.px * 0.55, 1 - Math.pow(0.002, dt));

    // le monde avance vers nous
    for (const o of this.obs) o.z -= dz + o.speed * dt;
    for (const c of this.coins) c.z -= dz;
    for (const p of this.powers) p.z -= dz;
    for (const d of this.deco) d.z -= dz;
    this.nextRow -= dz;
    this.nextDeco[0] -= dz;
    this.nextDeco[1] -= dz;
    while (this.nextRow < FAR) {
      this.spawnRow(this.nextRow);
      const gap = lerp(720, 470, clamp(this.dist / 20000, 0, 1));
      this.nextRow += gap + rand(0, 160);
    }
    for (const side of [-1, 1] as const) {
      const i = side < 0 ? 0 : 1;
      while (this.nextDeco[i] < FAR) this.spawnDeco(side, this.nextDeco[i]);
    }
    this.obs = this.obs.filter((o) => o.z + o.len > CAM_Z);
    this.blocks = this.blocks.filter((k) => k.b > this.dist - 100);
    this.coins = this.coins.filter((c) => c.z > CAM_Z && !c.taken);
    this.powers = this.powers.filter((p) => p.z > CAM_Z && !p.taken);
    this.deco = this.deco.filter((d) => d.z + d.d > CAM_Z);

    // collisions avec les obstacles
    const sliding = this.slideT > 0;
    const myLaneX = this.px;
    for (const o of this.obs) {
      if (o.hit) continue;
      const lx = LANES[o.lane];
      if (Math.abs(myLaneX - lx) > 60) continue;
      if (o.z > 30 || o.z + o.len < -30) continue;
      let hit = false;
      if (o.kind === "low") hit = this.py < 55;
      else if (o.kind === "high") hit = !sliding;
      else hit = this.py < 175;
      if (!hit) continue;
      if (this.mode === "idle") continue;
      // de face ou de côté ?
      const front = o.z > -10 && Math.abs(myLaneX - lx) < 30;
      o.hit = true;
      if (front) {
        if (o.kind === "van") this.fx.stars(W / 2, H - 260, 12);
        else this.fx.burst(W / 2, H - 200, 12, o.kind === "low" ? ["#c98b4c", "#e8c48a"] : [o.color, "#fff"], { speed: 300, size: 7 });
        if (o.kind === "van" || this.stumble > 0) this.caught();
        else {
          audio.play("hit");
          this.fx.shake(10);
          this.trip();
        }
      } else {
        // retour dans la voie d'où l'on vient
        this.lane = this.prevLane;
        this.sideBump();
      }
    }

    // croquettes
    for (const c of this.coins) {
      if (c.taken) continue;
      const near = c.z < 600 && c.z > -40;
      if (this.magnet > 0 && near && c.fly === 0) c.fly = 0.0001;
      if (c.fly > 0) {
        c.fly += dt * 4;
        c.x = lerp(c.x, this.px, clamp(c.fly, 0, 1));
        c.y = lerp(c.y, this.py + 60, clamp(c.fly, 0, 1));
        c.z = lerp(c.z, 0, clamp(c.fly * 0.6, 0, 1));
      }
      if (Math.abs(c.z) < 34 && Math.abs(c.x - this.px) < 60 && Math.abs(c.y - (this.py + 45)) < 70) {
        c.taken = true;
        if (playing) {
          this.kibble++;
          this.score += 10 * (this.x2 > 0 ? 2 : 1);
          audio.play("eat", 1 + (this.kibble % 8) * 0.04);
        }
      }
    }
    // bonus
    for (const p of this.powers) {
      if (Math.abs(p.z) < 40 && Math.abs(LANES[p.lane] - this.px) < 60 && this.py < 160) {
        p.taken = true;
        if (!playing) continue;
        audio.play("power");
        const label = { magnet: "Aimant à croquettes !", boots: "Super saut !", shield: "Collier bouclier !", x2: "Score x2 !" }[p.kind];
        this.fx.text(W / 2, H - 360, label, "#7dff8a", 30);
        if (p.kind === "magnet") this.magnet = 10;
        if (p.kind === "boots") this.boots = 10;
        if (p.kind === "x2") this.x2 = 12;
        if (p.kind === "shield") this.shield = true;
      }
    }
    this.input.endStep();
  }

  // ---------- projection ----------

  private proj(x: number, y: number, z: number) {
    const dz = Math.max(1, z - CAM_Z);
    const s = FOCAL / dz;
    return { x: W / 2 + (x - this.camX) * s, y: HORIZON + (CAM_H - y) * s, s };
  }

  private quad(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], fill: string, stroke = true, lw = 3) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = C.ink;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  /** Boîte en perspective : ne dessine que les faces visibles. */
  private box(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, front: string, side: string, top: string, lw = 3) {
    const zz0 = Math.max(z0, CAM_Z + 30);
    if (z1 <= zz0) return null;
    const P = (x: number, y: number, z: number) => this.proj(x, y, z);
    const camX = this.camX;
    if (y1 < CAM_H) this.quad(ctx, [P(x0, y1, zz0), P(x1, y1, zz0), P(x1, y1, z1), P(x0, y1, z1)], top, true, lw);
    if (x0 > camX) this.quad(ctx, [P(x0, y0, zz0), P(x0, y1, zz0), P(x0, y1, z1), P(x0, y0, z1)], side, true, lw);
    if (x1 < camX) this.quad(ctx, [P(x1, y0, zz0), P(x1, y1, zz0), P(x1, y1, z1), P(x1, y0, z1)], side, true, lw);
    if (z0 >= CAM_Z + 30) this.quad(ctx, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], front, true, lw);
    return { tl: P(x0, y1, z0), br: P(x1, y0, z0) };
  }

  // ---------- rendu ----------

  private palette() {
    const ph = (this.dist / 14000) % 3;
    const i = Math.floor(ph);
    const k = clamp((ph - i - 0.75) / 0.25, 0, 1);
    const a = SKY[i];
    const b = SKY[(i + 1) % 3];
    return {
      top: mixColor(a.top, b.top, k),
      bottom: mixColor(a.bottom, b.bottom, k),
      grass: mixColor(a.grass, b.grass, k),
      sun: mixColor(a.sun, b.sun, k),
      night: (i === 2 ? 1 - k : i === 1 ? k : 0) as number,
    };
  }

  private drawWorld(ctx: CanvasRenderingContext2D) {
    const pal = this.palette();
    const g = ctx.createLinearGradient(0, 0, 0, HORIZON + 20);
    g.addColorStop(0, pal.top);
    g.addColorStop(1, pal.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, HORIZON + 20);
    if (pal.night > 0.2) {
      ctx.fillStyle = "#fff";
      for (let i = 0; i < 50; i++) {
        ctx.globalAlpha = pal.night * (0.5 + Math.sin(this.t * 2 + i) * 0.3);
        ctx.fillRect((i * 97) % W, (i * 41) % (HORIZON - 30), 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    // soleil / lune
    ctx.fillStyle = pal.sun;
    ctx.beginPath();
    ctx.arc(W * 0.78 - this.camX * 0.05, 110, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(26,16,32,0.4)";
    ctx.stroke();
    // collines au loin
    ctx.fillStyle = mixColor(pal.grass, pal.bottom, 0.45);
    ctx.beginPath();
    ctx.moveTo(0, HORIZON + 10);
    for (let x = 0; x <= W; x += 30) ctx.lineTo(x, HORIZON - 30 - Math.sin((x - this.camX * 0.1) * 0.012) * 18 - Math.sin(x * 0.031) * 8);
    ctx.lineTo(W, HORIZON + 10);
    ctx.fill();

    // sol : herbe, trottoirs, route, avec bandes qui défilent
    ctx.fillStyle = pal.grass;
    ctx.fillRect(0, HORIZON, W, H - HORIZON);
    const seg = 120;
    const off = this.dist % (seg * 2);
    for (let z = FAR - (FAR % seg) - off + seg * 2; z > CAM_Z + 10; z -= seg) {
      const za = Math.max(z - seg, CAM_Z + 10);
      const odd = Math.floor((z + this.dist) / seg) % 2 === 0;
      const P = (x: number, zz: number) => this.proj(x, 0, zz);
      // trottoirs
      for (const s of [-1, 1]) {
        this.quad(ctx, [P(s * ROAD, z), P(s * WALK, z), P(s * WALK, za), P(s * ROAD, za)], odd ? "#d9d2e6" : "#cbc3db", false);
      }
      this.quad(ctx, [P(-ROAD, z), P(ROAD, z), P(ROAD, za), P(-ROAD, za)], odd ? "#5b5670" : "#544f68", false);
      // pointillés des voies
      if (odd) {
        for (const lx of [-LANE / 2, LANE / 2]) {
          this.quad(ctx, [P(lx - 4, z - 20), P(lx + 4, z - 20), P(lx + 4, za + 20), P(lx - 4, za + 20)], "rgba(255,255,255,0.75)", false);
        }
      }
    }
    // bordures
    for (const s of [-1, 1]) {
      const a = this.proj(s * ROAD, 0, FAR);
      const b = this.proj(s * ROAD, 0, CAM_Z + 20);
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // brume de l'horizon
    const fog = ctx.createLinearGradient(0, HORIZON - 10, 0, HORIZON + 60);
    fog.addColorStop(0, pal.bottom);
    fog.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = fog;
    ctx.fillRect(0, HORIZON - 10, W, 70);
  }

  private drawDeco(ctx: CanvasRenderingContext2D, d: Deco, night: number) {
    const x0 = d.side < 0 ? -WALK - 40 - d.w : WALK + 40;
    const x1 = x0 + d.w;
    if (d.kind === "house") {
      this.box(ctx, x0, x1, 0, d.h, d.z, d.z + d.d, d.color, mixColor(d.color, "#000000", 0.18), mixColor(d.color, "#ffffff", 0.2));
      // toit en pignon sur la façade côté route
      const fx = d.side < 0 ? x1 : x0;
      const P = (y: number, z: number) => this.proj(fx, y, z);
      const zz0 = Math.max(d.z, CAM_Z + 30);
      if (d.z + d.d > zz0) {
        // fenêtres sur la face qui longe la route
        const nWin = Math.floor(d.d / 110);
        for (let i = 0; i < nWin; i++) {
          const wz0 = d.z + 40 + i * 110;
          const wz1 = wz0 + 60;
          if (wz0 < CAM_Z + 30) continue;
          for (const wy of [d.h * 0.3, d.h * 0.65]) {
            this.quad(ctx, [P(wy, wz0), P(wy + 55, wz0), P(wy + 55, wz1), P(wy, wz1)], night > 0.4 ? "#ffd36e" : "#9fdcff", true, 2);
          }
        }
        // toit
        const peak = d.h + 90;
        this.quad(ctx, [P(d.h, zz0), P(peak, zz0 + 20), P(peak, d.z + d.d - 20), P(d.h, d.z + d.d)], d.roof, true, 3);
      }
    } else if (d.kind === "tree") {
      const cx = d.side < 0 ? -WALK - 20 : WALK + 20;
      const base = this.proj(cx, 0, d.z);
      const top = this.proj(cx, d.h, d.z);
      if (d.z < CAM_Z + 30) return;
      const s = base.s;
      toonRect(ctx, base.x - 10 * s, top.y + 60 * s, 20 * s, base.y - top.y - 60 * s, 4 * s, "#7a4a22", Math.max(1, 3 * s));
      ctx.lineWidth = Math.max(1, 4 * s);
      ctx.strokeStyle = C.ink;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(base.x, top.y + 50 * s, 60 * s, 0, Math.PI * 2);
      ctx.arc(base.x - 40 * s, top.y + 90 * s, 44 * s, 0, Math.PI * 2);
      ctx.arc(base.x + 40 * s, top.y + 90 * s, 44 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.beginPath();
      ctx.arc(base.x - 18 * s, top.y + 30 * s, 20 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (d.kind === "lamp") {
      if (d.z < CAM_Z + 30) return;
      const cx = d.side < 0 ? -ROAD - 40 : ROAD + 40;
      const base = this.proj(cx, 0, d.z);
      const top = this.proj(cx, d.h, d.z);
      const s = base.s;
      ctx.fillStyle = d.color;
      ctx.fillRect(base.x - 4 * s, top.y, 8 * s, base.y - top.y);
      const lx = base.x - d.side * 30 * s;
      ctx.fillRect(Math.min(lx, base.x), top.y, Math.abs(lx - base.x), 6 * s);
      ctx.fillStyle = night > 0.4 ? "#ffe066" : "#fff6cc";
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = Math.max(1, 3 * s);
      ctx.beginPath();
      ctx.arc(lx, top.y + 10 * s, 10 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (night > 0.4) {
        ctx.fillStyle = "rgba(255,224,102,0.18)";
        ctx.beginPath();
        ctx.arc(lx, top.y + 10 * s, 40 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const cx = d.side < 0 ? -ROAD - 30 : ROAD + 30;
      this.box(ctx, cx - 14, cx + 14, 0, d.h, d.z, d.z + 28, d.color, C.redDark, "#ff6b6b", 2);
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, o: Ob) {
    const lx = LANES[o.lane];
    if (o.kind === "low") {
      const r = this.box(ctx, lx - 48, lx + 48, 0, 55, o.z, o.z + o.len, "#c98b4c", "#a96f36", "#e0b07a");
      if (r) {
        const s = this.proj(lx, 0, Math.max(o.z, CAM_Z + 30)).s;
        ctx.fillStyle = "#e8c48a";
        ctx.fillRect((r.tl.x + r.br.x) / 2 - 7 * s, r.tl.y, 14 * s, r.br.y - r.tl.y);
        ctx.fillStyle = "rgba(60,30,10,0.4)";
        ctx.font = `${Math.max(6, 16 * s)}px "Luckiest Guy", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText("FRAGILE", r.tl.x + (r.br.x - r.tl.x) * 0.27, (r.tl.y + r.br.y) / 2 + 5 * s);
      }
    } else if (o.kind === "high") {
      if (o.z < CAM_Z + 30) return;
      // barrière de chantier rayée posée haut : on roule dessous
      this.box(ctx, lx - 60, lx - 50, 0, 160, o.z, o.z + 10, "#6b6f7a", "#4a4f58", "#8a8f9a", 2);
      this.box(ctx, lx + 50, lx + 60, 0, 160, o.z, o.z + 10, "#6b6f7a", "#4a4f58", "#8a8f9a", 2);
      const tl = this.proj(lx - 62, 150, o.z);
      const br = this.proj(lx + 62, 90, o.z);
      const s = tl.s;
      const w = br.x - tl.x;
      const h = br.y - tl.y;
      ctx.save();
      ctx.beginPath();
      ctx.rect(tl.x, tl.y, w, h);
      ctx.clip();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(tl.x, tl.y, w, h);
      ctx.fillStyle = C.red;
      const step = 26 * s;
      for (let x = tl.x - h; x < br.x + h; x += step * 2) {
        ctx.beginPath();
        ctx.moveTo(x, br.y);
        ctx.lineTo(x + step, br.y);
        ctx.lineTo(x + step + h, tl.y);
        ctx.lineTo(x + h, tl.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.lineWidth = Math.max(1, 4 * s);
      ctx.strokeStyle = C.ink;
      ctx.strokeRect(tl.x, tl.y, w, h);
      // feux clignotants
      const on = Math.floor(this.t * 4 + o.lane) % 2 === 0;
      for (const x of [tl.x, br.x]) {
        ctx.beginPath();
        ctx.arc(x, tl.y - 8 * s, 8 * s, 0, Math.PI * 2);
        ctx.fillStyle = on ? "#ffb020" : "#7a5a20";
        ctx.fill();
        ctx.lineWidth = Math.max(1, 2 * s);
        ctx.stroke();
      }
    } else {
      // camionnette de livraison
      const front = o.color;
      const r = this.box(ctx, lx - 54, lx + 54, 0, 170, o.z, o.z + o.len, front, mixColor(front, "#000000", 0.15), mixColor(front, "#ffffff", 0.3));
      if (r) {
        const s = this.proj(lx, 0, Math.max(o.z, CAM_Z + 30)).s;
        const w = r.br.x - r.tl.x;
        const h = r.br.y - r.tl.y;
        // pare-brise
        toonRect(ctx, r.tl.x + w * 0.1, r.tl.y + h * 0.12, w * 0.8, h * 0.32, 6 * s, "#9fdcff", Math.max(1, 3 * s));
        ctx.fillStyle = "rgba(255,255,255,0.5)";
        ctx.fillRect(r.tl.x + w * 0.15, r.tl.y + h * 0.16, w * 0.15, h * 0.2);
        // calandre + phares
        toonRect(ctx, r.tl.x + w * 0.3, r.tl.y + h * 0.62, w * 0.4, h * 0.14, 3 * s, "#4a4f58", Math.max(1, 2 * s));
        const lights = o.speed > 0 && Math.floor(this.t * 6) % 2 === 0 ? "#fff6a0" : "#ffe066";
        for (const k of [0.15, 0.85]) {
          ctx.beginPath();
          ctx.arc(r.tl.x + w * k, r.tl.y + h * 0.68, 9 * s, 0, Math.PI * 2);
          ctx.fillStyle = lights;
          ctx.fill();
          ctx.lineWidth = Math.max(1, 2 * s);
          ctx.strokeStyle = C.ink;
          ctx.stroke();
        }
        // logo patte
        const px = r.tl.x + w / 2;
        const py = r.tl.y + h * 0.88;
        ctx.fillStyle = C.red;
        ctx.beginPath();
        ctx.arc(px, py, 6 * s, 0, Math.PI * 2);
        for (const [dx, dy] of [
          [-7, -7],
          [0, -10],
          [7, -7],
        ]) {
          ctx.moveTo(px + dx * s + 3 * s, py + dy * s);
          ctx.arc(px + dx * s, py + dy * s, 3 * s, 0, Math.PI * 2);
        }
        ctx.fill();
        if (o.speed > 0) {
          ctx.save();
          ctx.globalAlpha = 0.25;
          ctx.fillStyle = "#fff6a0";
          ctx.beginPath();
          ctx.moveTo(r.tl.x + w * 0.1, r.tl.y + h * 0.68);
          ctx.lineTo(r.tl.x - w * 0.3, r.br.y + h * 0.4);
          ctx.lineTo(r.br.x + w * 0.3, r.br.y + h * 0.4);
          ctx.lineTo(r.tl.x + w * 0.9, r.tl.y + h * 0.68);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  private drawCoin(ctx: CanvasRenderingContext2D, c: Coin) {
    if (c.z < CAM_Z + 40) return;
    const p = this.proj(c.x, c.y, c.z);
    croquette(ctx, p.x, p.y, 16 * p.s, this.t * 3 + c.z * 0.01);
  }

  private powerIcon(ctx: CanvasRenderingContext2D, kind: PowerKind, x: number, y: number, r: number) {
    const lw = Math.max(1.5, r * 0.14);
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    // pastille de fond
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = POWER_COLORS[kind];
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    if (kind === "magnet") {
      // aimant en fer à cheval
      ctx.beginPath();
      ctx.moveTo(-r * 0.38, -r * 0.45);
      ctx.lineTo(-r * 0.38, -r * 0.05);
      ctx.arc(0, -r * 0.05, r * 0.38, Math.PI, 0, true);
      ctx.lineTo(r * 0.38, -r * 0.45);
      ctx.lineWidth = r * 0.42;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
      ctx.lineWidth = r * 0.26;
      ctx.strokeStyle = "#e8323f";
      ctx.stroke();
      ctx.fillStyle = "#e6ecf5";
      ctx.lineWidth = lw * 0.7;
      ctx.strokeStyle = C.ink;
      for (const sd of [-1, 1]) {
        ctx.fillRect(sd * r * 0.38 - r * 0.17, -r * 0.66, r * 0.34, r * 0.2);
        ctx.strokeRect(sd * r * 0.38 - r * 0.17, -r * 0.66, r * 0.34, r * 0.2);
      }
    } else if (kind === "boots") {
      // ressort + flèche vers le haut
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = lw * 1.2;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) ctx.lineTo((i % 2 ? 1 : -1) * r * 0.32, r * 0.6 - i * r * 0.12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.78);
      ctx.lineTo(r * 0.44, -r * 0.22);
      ctx.lineTo(-r * 0.44, -r * 0.22);
      ctx.closePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
    } else if (kind === "shield") {
      // collier à pics
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
      ctx.lineWidth = r * 0.34;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
      ctx.lineWidth = r * 0.22;
      ctx.strokeStyle = C.red;
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.09, 0, Math.PI * 2);
        ctx.fillStyle = "#e6e6e6";
        ctx.fill();
      }
    } else {
      star(ctx, 0, 0, r * 0.72, C.goldLight, 0, lw);
      text(ctx, "x2", 0, r * 0.06, r * 0.62, C.ink, { lw: 0 });
    }
    ctx.restore();
  }

  private drawPower(ctx: CanvasRenderingContext2D, pw: Power) {
    if (pw.z < CAM_Z + 40) return;
    const p = this.proj(LANES[pw.lane], 70 + Math.sin(this.t * 4) * 10, pw.z);
    const s = p.s;
    const base = ctx.globalAlpha;
    ctx.save();
    ctx.globalAlpha = base * (0.45 + Math.sin(this.t * 8) * 0.15);
    star(ctx, p.x, p.y, 58 * s, "#ffffff", this.t * 2, 0);
    ctx.restore();
    this.powerIcon(ctx, pw.kind, p.x, p.y, 34 * s);
    if (pw.z < 1600) text(ctx, POWER_NAMES[pw.kind], p.x, p.y + 52 * s, Math.max(11, 22 * s), "#fff");
  }

  /** Héros vu de dos, dessiné à la main (pattes, cape ou collier, queue). */
  private drawHero(ctx: CanvasRenderingContext2D) {
    const p = this.proj(this.px, this.py, 0);
    const s = p.s * 0.42;
    const cat = this.hero === "cat";
    const body = cat ? C.catPurple : C.dogYellow;
    const dark = cat ? C.catDark : "#c98a0a";
    const sliding = this.slideT > 0;
    const air = this.py > 1;
    const run = air || sliding ? 0 : Math.sin(this.t * 22);
    const shadow = this.proj(this.px, 0, 0);
    ctx.save();
    ctx.globalAlpha = clamp(0.35 - this.py / 600, 0.08, 0.35);
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, 70 * s, 18 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(p.x, p.y);
    const lean = clamp((LANES[this.lane] - this.px) / LANE, -1, 1) * 0.25;
    ctx.rotate(lean + (this.bumpT > 0 ? Math.sin(this.t * 60) * 0.15 : 0));
    ctx.scale(s, s);
    const lw = 7;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = C.ink;

    if (sliding) {
      // en boule qui roule
      const r = 70;
      ctx.translate(0, -r);
      ctx.rotate(this.t * 18);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = body;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.55, 0.3, 2.4);
      ctx.stroke();
      if (cat) {
        ctx.fillStyle = C.red;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    const legUp = (k: number) => (air ? -30 : Math.max(0, k) * -34);
    // pattes arrière
    for (const sd of [-1, 1]) {
      const lift = legUp(sd * run);
      ctx.beginPath();
      ctx.ellipse(sd * 34, -26 + lift, 24, 30, 0, 0, Math.PI * 2);
      ctx.fillStyle = dark;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(sd * 34, -6 + lift, 26, 14, 0, 0, Math.PI * 2);
      ctx.fillStyle = cat ? C.catBelly : C.dogLight;
      ctx.fill();
      ctx.stroke();
    }
    // queue
    const wag = Math.sin(this.t * (cat ? 5 : 14)) * (cat ? 0.5 : 0.8);
    ctx.save();
    ctx.translate(0, -70);
    ctx.rotate(wag);
    ctx.beginPath();
    if (cat) {
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(20, 40, 70, 30, 60, -40);
      ctx.bezierCurveTo(55, -70, 30, -80, 40, -95);
    } else {
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(30, -30, 20, -80);
    }
    ctx.lineWidth = 30;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    ctx.lineWidth = 18;
    ctx.strokeStyle = body;
    ctx.stroke();
    ctx.restore();
    // corps
    ctx.beginPath();
    ctx.ellipse(0, -95, 62, 70, 0, 0, Math.PI * 2);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    // bras qui balancent
    for (const sd of [-1, 1]) {
      const sw = air ? -0.9 : sd * run * 0.6;
      ctx.save();
      ctx.translate(sd * 52, -130);
      ctx.rotate(sd * 0.35 + sw);
      ctx.beginPath();
      ctx.ellipse(0, 30, 17, 36, 0, 0, Math.PI * 2);
      ctx.fillStyle = body;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.restore();
    }
    if (cat) {
      // cape rouge qui flotte
      const fl = Math.sin(this.t * 12) * 8;
      ctx.beginPath();
      ctx.moveTo(-44, -158);
      ctx.lineTo(44, -158);
      ctx.quadraticCurveTo(70, -90, 78 + fl, -30);
      ctx.quadraticCurveTo(40, -20 - fl, 0, -34);
      ctx.quadraticCurveTo(-40, -20 + fl, -78 - fl, -30);
      ctx.quadraticCurveTo(-70, -90, -44, -158);
      ctx.closePath();
      ctx.fillStyle = C.red;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.strokeStyle = C.redDark;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-10, -140);
      ctx.quadraticCurveTo(-20, -90, -30, -40);
      ctx.moveTo(18, -140);
      ctx.quadraticCurveTo(28, -90, 34, -42);
      ctx.stroke();
      // col haut
      ctx.beginPath();
      ctx.moveTo(-52, -150);
      ctx.lineTo(-60, -190);
      ctx.lineTo(0, -168);
      ctx.lineTo(60, -190);
      ctx.lineTo(52, -150);
      ctx.closePath();
      ctx.fillStyle = C.red;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
    } else {
      // collier rouge à pics
      ctx.beginPath();
      ctx.ellipse(0, -158, 50, 16, 0, 0, Math.PI * 2);
      ctx.fillStyle = C.red;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        const x = i * 22;
        ctx.beginPath();
        ctx.moveTo(x - 7, -150);
        ctx.lineTo(x, -136);
        ctx.lineTo(x + 7, -150);
        ctx.closePath();
        ctx.fillStyle = "#e6e6e6";
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
    // tête
    ctx.beginPath();
    ctx.ellipse(0, -210, 58, 52, 0, 0, Math.PI * 2);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    if (cat) {
      for (const sd of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sd * 18, -252);
        ctx.lineTo(sd * 50, -290);
        ctx.lineTo(sd * 54, -228);
        ctx.closePath();
        ctx.fillStyle = body;
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sd * 28, -250);
        ctx.lineTo(sd * 46, -276);
        ctx.lineTo(sd * 48, -240);
        ctx.closePath();
        ctx.fillStyle = C.catBelly;
        ctx.fill();
      }
      // touffes de poils
      ctx.fillStyle = dark;
      for (const sd of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sd * 54, -215);
        ctx.lineTo(sd * 72, -205);
        ctx.lineTo(sd * 56, -198);
        ctx.fill();
      }
      // bout de la moustache recourbée qui dépasse
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(56, -196);
      ctx.quadraticCurveTo(84, -200, 80, -222);
      ctx.quadraticCurveTo(76, -232, 70, -224);
      ctx.stroke();
    } else {
      // oreilles brunes tombantes (la gauche retournée)
      for (const sd of [-1, 1]) {
        ctx.save();
        ctx.translate(sd * 46, -236);
        const flap = Math.sin(this.t * 22 + sd) * (air ? 0.5 : 0.2);
        ctx.rotate(sd * (0.5 + flap) + (sd < 0 ? -0.9 : 0));
        ctx.beginPath();
        ctx.ellipse(sd * 18, 22, 20, 42, sd * 0.2, 0, Math.PI * 2);
        ctx.fillStyle = C.dogBrown;
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = C.ink;
        ctx.stroke();
        ctx.restore();
      }
      // touffe sur le crâne
      ctx.fillStyle = C.dogLight;
      ctx.beginPath();
      ctx.moveTo(-20, -256);
      ctx.lineTo(-8, -280);
      ctx.lineTo(4, -258);
      ctx.lineTo(16, -276);
      ctx.lineTo(22, -254);
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    ctx.restore();

    if (this.shield) {
      ctx.save();
      ctx.globalAlpha = 0.3 + Math.sin(this.t * 6) * 0.1;
      ctx.strokeStyle = "#7fe0ff";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 150 * s, 110 * s, 170 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (this.boots > 0 && !air) {
      for (const sd of [-1, 1]) star(ctx, p.x + sd * 34 * s, p.y - 4, 10 * s * 2, "#7dff8a", this.t * 6, 2);
    }
  }

  private drawChaser(ctx: CanvasRenderingContext2D) {
    if (this.chase <= 0.01) return;
    const k = clamp(this.chase, 0, 1.6);
    const h = 280 + (k > 1 ? (k - 1) * 600 : 0);
    const y = H + 50 + (1 - Math.min(1, k)) * 340 - (k > 1 ? (k - 1) * 250 : 0);
    // l'Aspirateur arrive à côté du héros (pas devant lui) pour ne pas le cacher
    const heroX = this.proj(this.px, 0, 0).x;
    const side = this.px <= 0 ? 1 : -1;
    const x = lerp(heroX + side * 175, W / 2, clamp(k - 1, 0, 1)) + Math.sin(this.t * 3) * 12;
    // lignes d'aspiration
    ctx.save();
    ctx.globalAlpha = Math.min(1, k) * 0.6;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI - Math.PI;
      const r = 60 + ((this.t * 300 + i * 40) % 160);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 2, y - h * 0.6 + Math.sin(a) * r);
      ctx.lineTo(x + Math.cos(a) * (r * 2 - 30), y - h * 0.6 + Math.sin(a) * (r - 15));
      ctx.stroke();
    }
    ctx.restore();
    sprite(ctx, this.img["hero-aspirateur"], x, y, h, { ay: 1, rot: Math.sin(this.t * 8) * 0.04 });
    if (k > 0.5 && this.mode === "play") {
      ctx.save();
      ctx.globalAlpha = (Math.sin(this.t * 10) * 0.5 + 0.5) * 0.25;
      ctx.fillStyle = "#ff2a2a";
      ctx.fillRect(0, H - 40, W, 40);
      ctx.restore();
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D) {
    toonRect(ctx, 12, 12, 330, 60, 20, "rgba(26,16,32,0.55)", 0);
    text(ctx, Math.floor(this.score).toLocaleString("fr-FR"), 28, 44, 30, "#fff", { align: "left" });
    croquette(ctx, 200, 42, 13, this.t);
    text(ctx, String(this.kibble), 220, 44, 24, "#ffd29a", { align: "left" });
    text(ctx, `${Math.floor(this.dist / 10)} m`, 28, 92, 18, "#fff", { align: "left", alpha: 0.85 });
    let y = 136;
    const active: [PowerKind, number, number][] = [];
    if (this.magnet > 0) active.push(["magnet", this.magnet, 10]);
    if (this.boots > 0) active.push(["boots", this.boots, 10]);
    if (this.x2 > 0) active.push(["x2", this.x2, 12]);
    if (this.shield) active.push(["shield", 1, 1]);
    for (const [kind, v, max] of active) {
      const ending = v < 2 && kind !== "shield" && Math.floor(this.t * 8) % 2 === 0;
      toonRect(ctx, 14, y - 20, 196, 40, 20, "rgba(26,16,32,0.6)", 0);
      toonRect(ctx, 56, y + 6, 144 * (v / max), 8, 4, ending ? "#ffffff" : POWER_COLORS[kind], 0);
      this.powerIcon(ctx, kind, 34, y, 17);
      text(ctx, kind === "shield" ? "Bouclier (1 choc)" : POWER_NAMES[kind], 58, y - 5, 16, "#fff", { align: "left" });
      y += 48;
    }
  }

  private render() {
    const ctx = this.stage.ctx;
    this.stage.begin();
    ctx.save();
    this.fx.applyShake(ctx);
    const night = this.palette().night;
    this.drawWorld(ctx);

    // end : bout arrière de l'objet ; une fois dépassé par le héros, il s'efface vite
    type D = { z: number; end?: number; draw: () => void };
    const list: D[] = [];
    // maisons : triées par leur fond, pour passer derrière ce qui est plus près de la route
    for (const d of this.deco) list.push({ z: d.z + d.d, draw: () => this.drawDeco(ctx, d, night) });
    // un obstacle qui longe le héros est dessiné derrière lui
    for (const o of this.obs) list.push({ z: o.z < 0 && o.z + o.len > 0 ? 1 : o.z + Math.min(o.len, 60) * 0.5, end: o.z + o.len, draw: () => this.drawObstacle(ctx, o) });
    for (const c of this.coins) list.push({ z: c.z, end: c.z, draw: () => this.drawCoin(ctx, c) });
    for (const p of this.powers) list.push({ z: p.z, end: p.z, draw: () => this.drawPower(ctx, p) });
    list.push({ z: 0, draw: () => (this.mode === "caught" ? this.drawCaughtHero(ctx) : this.drawHero(ctx)) });
    list
      .sort((a, b) => b.z - a.z)
      .forEach((d) => {
        const passed = d.end === undefined ? 1 : clamp((d.end + 50) / 90, 0, 1);
        ctx.globalAlpha = clamp((FAR - d.z) / FADE, 0, 1) * passed;
        if (ctx.globalAlpha <= 0.01) return;
        d.draw();
      });
    ctx.globalAlpha = 1;

    this.drawChaser(ctx);
    this.fx.draw(ctx);
    ctx.restore();

    if (this.mode !== "idle") this.drawHud(ctx);
    if (this.mode === "intro") {
      const a = Math.min(1, (2.5 - this.modeT) * 2);
      text(ctx, "L'Aspirateur te poursuit !", W / 2, 330, 34, "#ff8080", { alpha: a });
      text(ctx, "Cours !", W / 2, 390, 60, C.goldLight, { alpha: a });
    }
    this.fx.drawFlash(ctx, W, H);
  }

  private drawCaughtHero(ctx: CanvasRenderingContext2D) {
    const k = clamp(this.modeT / 1.2, 0, 1);
    const p = this.proj(this.px, this.py, 0);
    const img = this.img[this.hero === "cat" ? "cat-scar" : "dog-dizzy"];
    sprite(ctx, img, lerp(p.x, W / 2, k), lerp(p.y - 90, H - 140, k), 160 * (1 - k * 0.7), { rot: k * 12 });
  }
}

export async function createRunner(canvas: HTMLCanvasElement, hooks: GameHooks): Promise<Game> {
  const img = await assetsReady(["hero-aspirateur", "hero-moustache", "hero-brutus", "cat-scar", "dog-dizzy"]);
  return new RunnerGame(canvas, hooks, img);
}
