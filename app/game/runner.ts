import { audio, type Song } from "../engine/audio";
import { assetsReady, type Images } from "../engine/assets";
import { Loop, approach, chance, clamp, lerp, pick, rand, type Game, type GameHooks } from "../engine/core";
import { Fx } from "../engine/fx";
import { Input, type Dir } from "../engine/input";
import { Stage } from "../engine/stage";
import { C, croquette, star, text, toonRect } from "../engine/toon";
import { RunnerView } from "./runner3d";

const W = 600;
const H = 900;

// distance de génération devant le héros et derrière lui (unités de la simulation)
const FAR = 3200;
const BEHIND = -420;

const LANE = 115;
const LANES = [-LANE, 0, LANE];
const ROAD = 185;
const WALK = 290;

const GRAV = 2700;
const JUMP_V = 950;
const SUPER_V = 1400;
const SLIDE_T = 0.62;

type ObKind = "low" | "high" | "van";
type Ob = { kind: ObKind; lane: number; z: number; len: number; color: string; speed: number; hit: boolean };
type Coin = { lane: number; x: number; z: number; y: number; taken: boolean; fly: number };
type PowerKind = "magnet" | "boots" | "shield" | "x2";
type Power = { lane: number; z: number; kind: PowerKind; taken: boolean };
/** Zone (en distance absolue) qu'une camionnette rend infranchissable dans sa voie. */
type Block = { lane: number; a: number; b: number; group: number };
type Deco = { side: -1 | 1; z: number; kind: "house" | "tree" | "lamp" | "hydrant" | "fence"; w: number; h: number; d: number; color: string; roof: string; variant: number };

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
  { top: "#4aa8ff", bottom: "#cdeeff", grass: "#5cc24a", sun: "#ffe066" }, // jour
  { top: "#ff7f6a", bottom: "#ffd6a0", grass: "#6aa84f", sun: "#ff6b3d" }, // coucher
  { top: "#0d0a33", bottom: "#3a2a78", grass: "#2f6a3a", sun: "#ffe066" }, // nuit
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
  private view: RunnerView;
  private lastFrame = performance.now();

  constructor(
    canvas: HTMLCanvasElement,
    private hooks: GameHooks,
    img: Images,
  ) {
    this.stage = new Stage(canvas, W, H);
    canvas.style.position = "relative";
    canvas.style.zIndex = "1";
    this.view = new RunnerView(canvas, img);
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

  start() {
    this.reset();
    this.mode = "intro";
    this.modeT = 0;
    this.chase = 1;
    this.input.reset();
    audio.play("vacuum");
    audio.play("meow");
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
    this.view.destroy();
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
    const variant = Math.floor(Math.random() * 1000);
    if (r < 0.5) {
      const w = rand(220, 320);
      d = { side, z, kind: "house", w, h: rand(230, 360), d: rand(260, 380), color: "", roof: pick(ROOF_COLORS), variant };
    } else if (r < 0.7) d = { side, z, kind: "tree", w: 120, h: 230, d: 60, color: "", roof: "", variant };
    else if (r < 0.82) d = { side, z, kind: "fence", w: 20, h: 80, d: rand(220, 300), color: "", roof: "", variant };
    else if (r < 0.94) d = { side, z, kind: "lamp", w: 20, h: 260, d: 20, color: "", roof: "", variant };
    else d = { side, z, kind: "hydrant", w: 30, h: 50, d: 30, color: "", roof: "", variant };
    this.deco.push(d);
    const gap = d.kind === "house" || d.kind === "fence" ? d.d + rand(30, 90) : rand(90, 180);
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
        this.view.dustAt(this.px, 0, 5);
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
    this.obs = this.obs.filter((o) => o.z + o.len > BEHIND);
    this.blocks = this.blocks.filter((k) => k.b > this.dist - 100);
    this.coins = this.coins.filter((c) => c.z > BEHIND && !c.taken);
    this.powers = this.powers.filter((p) => p.z > BEHIND && !p.taken);
    this.deco = this.deco.filter((d) => d.z + d.d > BEHIND);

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
        const hit2d = this.view.project(this.px, this.py + 80, 0);
        if (o.kind === "van") this.fx.stars(hit2d.x, hit2d.y, 12);
        else this.fx.burst(hit2d.x, hit2d.y, 12, o.kind === "low" ? ["#c98b4c", "#e8c48a"] : ["#d7263d", "#fff"], { speed: 300, size: 7 });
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
          if (this.kibble % 5 === 0) {
            const p2 = this.view.project(this.px, this.py + 120, 0);
            this.fx.burst(p2.x, p2.y, 4, [C.goldLight, "#fff"], { kind: "star", size: 7, speed: 120, g: 200, life: 0.4 });
          }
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
        this.fx.text(W / 2, 430, label, "#7dff8a", 34);
        if (p.kind === "magnet") this.magnet = 10;
        if (p.kind === "boots") this.boots = 10;
        if (p.kind === "x2") this.x2 = 12;
        if (p.kind === "shield") this.shield = true;
      }
    }
    this.input.endStep();
  }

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
    const dt = Math.min(0.05, Math.max(0.001, (performance.now() - this.lastFrame) / 1000));
    this.lastFrame = performance.now();
    const pal = this.palette();
    this.view.render(
      {
        t: this.t,
        dist: this.dist,
        px: this.px,
        py: this.py,
        vy: this.vy,
        slideT: this.slideT,
        bumpT: this.bumpT,
        running: this.mode !== "over",
        camX: this.camX,
        chase: this.chase,
        caughtT: this.mode === "caught" || this.mode === "over" ? this.modeT + (this.mode === "over" ? 1.6 : 0) : -1,
        shield: this.shield,
        boots: this.boots > 0,
        magnet: this.magnet > 0,
        night: pal.night,
        sky: pal,
        lanes: LANES,
        road: ROAD,
        walk: WALK,
        obs: this.obs,
        coins: this.coins,
        powers: this.powers,
        deco: this.deco,
      },
      dt,
    );

    // calque 2D par-dessus la 3D : HUD, textes, flashs
    const ctx = this.stage.ctx;
    this.stage.begin();
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    this.fx.applyShake(ctx);
    this.fx.draw(ctx);
    ctx.restore();
    if (this.mode !== "idle") this.drawHud(ctx);
    if (this.mode === "intro") {
      const a = Math.min(1, (2.5 - this.modeT) * 2);
      text(ctx, "L'Aspirateur te poursuit !", W / 2, 300, 34, "#ff8080", { alpha: a });
      text(ctx, "Cours !", W / 2, 360, 60, C.goldLight, { alpha: a });
    }
    if (this.stumble > 0 && this.mode === "play") {
      ctx.save();
      ctx.globalAlpha = (Math.sin(this.t * 10) * 0.5 + 0.5) * 0.22;
      const g = ctx.createLinearGradient(0, H - 160, 0, H);
      g.addColorStop(0, "rgba(255,42,42,0)");
      g.addColorStop(1, "#ff2a2a");
      ctx.fillStyle = g;
      ctx.fillRect(0, H - 160, W, 160);
      ctx.restore();
    }
    this.fx.drawFlash(ctx, W, H);
  }
}

export async function createRunner(canvas: HTMLCanvasElement, hooks: GameHooks): Promise<Game> {
  const img = await assetsReady([
    "cat-glasses",
    "cat-beanie",
    "cat-bow",
    "cat-monocle",
    "cat-crown",
    "cat-headphones",
    "cat-moustache",
    "cat-scar",
    "dog-cap",
    "dog-shades",
    "dog-gold",
    "dog-bib",
    "dog-sock",
    "dog-whistle",
  ]);
  return new RunnerGame(canvas, hooks, img);
}
