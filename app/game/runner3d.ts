import * as THREE from "three";
import type { Images } from "../engine/assets";

/**
 * Rendu 3D de « La Grande Course » (three.js).
 * La simulation (runner.ts) travaille dans ses propres unités ; ici on convertit :
 * x et y sont multipliés par K, et une distance « devant » z devient -z * K.
 */

export const K = 1 / 52;

export type ViewOb = { kind: "low" | "high" | "van"; lane: number; z: number; len: number; color: string; speed: number };
export type ViewCoin = { x: number; z: number; y: number };
export type ViewPower = { lane: number; z: number; kind: "magnet" | "boots" | "shield" | "x2" };
export type ViewDeco = { side: -1 | 1; z: number; kind: "house" | "tree" | "lamp" | "hydrant" | "fence"; w: number; h: number; d: number; color: string; roof: string; variant: number };

export type ViewState = {
  t: number;
  dist: number;
  px: number;
  py: number;
  vy: number;
  slideT: number;
  bumpT: number;
  running: boolean;
  camX: number;
  chase: number; // 0 = loin, 1 = sur les talons, > 1 = aspiration
  caughtT: number; // < 0 si pas attrapé
  shield: boolean;
  boots: boolean;
  magnet: boolean;
  night: number;
  sky: { top: string; bottom: string; grass: string };
  lanes: number[];
  road: number;
  walk: number;
  obs: ViewOb[];
  coins: ViewCoin[];
  powers: ViewPower[];
  deco: ViewDeco[];
};

const INK = 0x1a1020;
const OUT = 0.045; // épaisseur des contours

// ---------- utilitaires ----------

function makeGradient() {
  const data = new Uint8Array([70, 150, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}

function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Prisme triangulaire (toit à deux pans) le long de z, base en y = 0. */
function prism(w: number, h: number, d: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return g;
}

export class RunnerView {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(58, 600 / 900, 0.1, 200);
  private gradient = makeGradient();
  private mats = new Map<string, THREE.MeshToonMaterial>();
  private inkMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  private canvas: HTMLCanvasElement;
  private size = { w: 0, h: 0, l: 0, t: 0 };
  /** Distance du bord de la route au début des jardins (unités 3D). */
  private walkX = 6.4;

  // décor fixe
  private skyMat: THREE.ShaderMaterial;
  private stars: THREE.Points;
  private sun: THREE.Sprite;
  private hemi: THREE.HemisphereLight;
  private dir: THREE.DirectionalLight;
  private roadTex: THREE.Texture;
  private walkTex: THREE.Texture;
  private grassTex: THREE.Texture;
  private grassMat: THREE.MeshToonMaterial;

  // objets dynamiques
  private live = new Map<object, THREE.Object3D>();
  private seen = new Set<object>();
  private houseTex: { side: THREE.Texture; front: THREE.Texture; glow: THREE.Texture; frontGlow: THREE.Texture }[] = [];
  private fenceTex: THREE.Texture[] = [];
  private nightMats: THREE.MeshToonMaterial[] = [];
  private lampMats: THREE.MeshBasicMaterial[] = [];
  private coinMesh: THREE.InstancedMesh;
  private coinInk: THREE.InstancedMesh;
  private powerTex: Record<string, THREE.Texture> = {};
  private blink: THREE.MeshBasicMaterial[] = [];

  // personnages
  private hero = new THREE.Group();
  private heroPivot = new THREE.Group();
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private tail: THREE.Mesh[] = [];
  private cape: THREE.Mesh;
  private capeBase: Float32Array;
  private blob: THREE.Mesh;
  private bubble: THREE.Mesh;
  private sparkles: THREE.Mesh[] = [];
  private vac = new THREE.Group();
  private vacLight: THREE.PointLight;
  private dust: { m: THREE.Mesh; life: number; v: THREE.Vector3 }[] = [];
  private dustGeo = new THREE.IcosahedronGeometry(0.22, 0);
  private dustMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });

  constructor(
    private overlay: HTMLCanvasElement,
    private img: Images,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "gl-layer";
    overlay.parentElement!.insertBefore(this.canvas, overlay);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // ciel dégradé
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color("#59b6ff") }, bottom: { value: new THREE.Color("#c8ecff") } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader:
        "uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float k = smoothstep(-0.05, 0.45, vP.y); gl_FragColor = vec4(mix(bottom, top, k), 1.0); }",
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 24, 12), this.skyMat);
    sky.renderOrder = -1;
    this.scene.add(sky);
    const starGeo = new THREE.BufferGeometry();
    const sp: number[] = [];
    for (let i = 0; i < 300; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = 0.12 + Math.random() * 0.8;
      sp.push(Math.cos(a) * Math.cos(e) * 140, Math.sin(e) * 140, Math.sin(a) * Math.cos(e) * 140);
    }
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.9, transparent: true, opacity: 0, fog: false, sizeAttenuation: true }));
    this.scene.add(this.stars);
    const sunTex = canvasTex(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 20, 64, 64, 64);
      r.addColorStop(0, "rgba(255,240,170,1)");
      r.addColorStop(0.45, "rgba(255,224,102,1)");
      r.addColorStop(0.5, "rgba(255,224,102,0.35)");
      r.addColorStop(1, "rgba(255,224,102,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
    });
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, fog: false, depthWrite: false }));
    this.sun.scale.set(26, 26, 1);
    this.sun.position.set(40, 40, -120);
    this.scene.add(this.sun);

    this.scene.fog = new THREE.Fog(0xc8ecff, 28, 64);

    // lumières
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x6a5a8a, 1.6);
    this.scene.add(this.hemi);
    this.dir = new THREE.DirectionalLight(0xffffff, 2.2);
    this.dir.position.set(-6, 14, 6);
    this.dir.castShadow = true;
    this.dir.shadow.mapSize.set(1024, 1024);
    const sc = this.dir.shadow.camera;
    sc.left = -9;
    sc.right = 9;
    sc.top = 14;
    sc.bottom = -10;
    sc.near = 1;
    sc.far = 50;
    this.dir.shadow.bias = -0.0015;
    this.scene.add(this.dir);
    this.scene.add(this.dir.target);

    // sol
    this.roadTex = canvasTex(256, 512, (g) => {
      g.fillStyle = "#57536c";
      g.fillRect(0, 0, 256, 512);
      for (let i = 0; i < 1400; i++) {
        g.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)";
        g.fillRect(Math.random() * 256, Math.random() * 512, 2, 2);
      }
      // pointillés entre les voies
      for (const u of [0.345, 0.655]) {
        g.fillStyle = "#fff8e6";
        g.fillRect(u * 256 - 4, 40, 8, 200);
      }
      // bandes de bord
      g.fillStyle = "#ffcf3f";
      g.fillRect(6, 0, 6, 512);
      g.fillRect(244, 0, 6, 512);
    }, true);
    this.roadTex.repeat.set(1, 85 / 8);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(7.12, 85), new THREE.MeshToonMaterial({ map: this.roadTex, gradientMap: this.gradient }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -27);
    road.receiveShadow = true;
    this.scene.add(road);

    this.walkTex = canvasTex(128, 128, (g) => {
      g.fillStyle = "#e3dcef";
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = "#c4b9d8";
      g.lineWidth = 4;
      g.strokeRect(2, 2, 62, 62);
      g.strokeRect(66, 2, 60, 62);
      g.strokeRect(2, 66, 62, 60);
      g.strokeRect(66, 66, 60, 60);
    }, true);
    this.walkTex.repeat.set(1, 85 / 2);
    for (const s of [-1, 1]) {
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 85), new THREE.MeshToonMaterial({ map: this.walkTex, gradientMap: this.gradient }));
      walk.rotation.x = -Math.PI / 2;
      walk.position.set(s * 4.6, 0.14, -27);
      walk.receiveShadow = true;
      this.scene.add(walk);
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 85), this.toon("#cfc6e0"));
      curb.position.set(s * 3.58, 0.07, -27);
      curb.receiveShadow = true;
      this.scene.add(curb);
      const curbInk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 85), new THREE.MeshBasicMaterial({ color: INK }));
      curbInk.position.set(s * 3.5, 0.165, -27);
      this.scene.add(curbInk);
    }
    this.grassTex = canvasTex(128, 128, (g) => {
      g.fillStyle = "#5cc24a";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "rgba(0,0,0,0.07)";
      g.fillRect(0, 0, 128, 64);
      for (let i = 0; i < 120; i++) {
        g.fillStyle = "rgba(255,255,255,0.10)";
        g.fillRect(Math.random() * 128, Math.random() * 128, 2, 5);
      }
    }, true);
    this.grassTex.repeat.set(20, 85 / 4);
    this.grassMat = new THREE.MeshToonMaterial({ map: this.grassTex, gradientMap: this.gradient });
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(80, 85), this.grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.02, -27);
    grass.receiveShadow = true;
    this.scene.add(grass);

    this.buildHouseTextures();
    this.buildFenceTextures();
    this.buildPowerTextures();

    // croquettes (instanciées)
    const kib = new THREE.DodecahedronGeometry(0.3, 0);
    kib.scale(1, 0.62, 1);
    this.coinMesh = new THREE.InstancedMesh(kib, new THREE.MeshToonMaterial({ color: "#d98a3d", gradientMap: this.gradient, emissive: "#5a2a00" }), 400);
    this.coinInk = new THREE.InstancedMesh(kib, this.inkMat, 400);
    this.coinMesh.castShadow = true;
    this.coinMesh.frustumCulled = false;
    this.coinInk.frustumCulled = false;
    this.scene.add(this.coinMesh, this.coinInk);

    // personnages
    this.cape = this.buildHero();
    this.capeBase = (this.cape.geometry.attributes.position.array as Float32Array).slice();
    this.blob = new THREE.Mesh(new THREE.CircleGeometry(0.75, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2;
    this.scene.add(this.blob);
    this.bubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    this.bubble.position.y = 1.3;
    this.hero.add(this.bubble);
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0x7dff8a }));
      this.hero.add(s);
      this.sparkles.push(s);
    }
    this.vacLight = new THREE.PointLight(0xff2a2a, 0, 9, 1.5);
    this.buildVacuum();
  }

  // ---------- matériaux ----------

  private toon(color: string) {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color, gradientMap: this.gradient });
      this.mats.set(color, m);
    }
    return m;
  }

  /** Ajoute un contour noir (coque inversée) à un mesh dont la géométrie est convexe. */
  private ink(mesh: THREE.Mesh, t = OUT) {
    const g = mesh.geometry;
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const size = new THREE.Vector3();
    const c = new THREE.Vector3();
    b.getSize(size);
    b.getCenter(c);
    const o = new THREE.Mesh(g, this.inkMat);
    const sx = (size.x + 2 * t) / Math.max(size.x, 1e-3);
    const sy = (size.y + 2 * t) / Math.max(size.y, 1e-3);
    const sz = (size.z + 2 * t) / Math.max(size.z, 1e-3);
    o.scale.set(sx, sy, sz);
    o.position.set(c.x * (1 - sx), c.y * (1 - sy), c.z * (1 - sz));
    mesh.add(o);
    return mesh;
  }

  /** Contour pour une forme lisse non convexe (tube) : on gonfle le long des normales. */
  private inkSmooth(mesh: THREE.Mesh, t = OUT) {
    const g = mesh.geometry.clone();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * t, p.getY(i) + n.getY(i) * t, p.getZ(i) + n.getZ(i) * t);
    mesh.add(new THREE.Mesh(g, this.inkMat));
    return mesh;
  }

  private part(geo: THREE.BufferGeometry, color: string, outline = true, shadow = true) {
    const m = new THREE.Mesh(geo, this.toon(color));
    m.castShadow = shadow;
    if (outline) this.ink(m);
    return m;
  }

  // ---------- textures ----------

  private buildHouseTextures() {
    const cats = ["cat-glasses", "cat-beanie", "cat-bow", "cat-monocle", "cat-crown", "cat-headphones", "cat-moustache", "cat-scar"];
    const colors = ["#ffb3c7", "#9fd8ff", "#ffe08a", "#b8f2a6", "#d4b8ff", "#ffc89a", "#ff9e9e", "#a8e6dc"];
    for (let v = 0; v < 8; v++) {
      const wall = colors[v];
      const catA = this.img[cats[v]];
      const catB = this.img[cats[(v + 3) % cats.length]];
      const windows: [number, number][] = [];
      const side = canvasTex(512, 256, (g) => {
        g.fillStyle = wall;
        g.fillRect(0, 0, 512, 256);
        // bardage
        g.fillStyle = "rgba(0,0,0,0.05)";
        for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 512, 3);
        // soubassement
        g.fillStyle = "rgba(60,30,60,0.25)";
        g.fillRect(0, 226, 512, 30);
        for (let i = 0; i < 3; i++) {
          for (const row of [0, 1]) {
            const x = 40 + i * 160;
            const y = 34 + row * 100;
            windows.push([x, y]);
            g.fillStyle = "#fffaf0";
            rrect(g, x - 8, y - 8, 96, 76, 10);
            g.fill();
            g.lineWidth = 5;
            g.strokeStyle = "#1a1020";
            g.stroke();
            g.fillStyle = "#9fdcff";
            g.fillRect(x, y, 80, 60);
            // un chat de la bande à la fenêtre
            const cat = (i + row + v) % 3 === 0 ? catA : (i * 2 + row + v) % 5 === 0 ? catB : null;
            if (cat && cat.width) {
              g.save();
              g.beginPath();
              g.rect(x, y, 80, 60);
              g.clip();
              const ch = 70;
              const cw = (cat.width / cat.height) * ch;
              g.drawImage(cat, x + 40 - cw / 2, y + 8, cw, ch);
              g.restore();
            }
            // rideaux
            g.fillStyle = v % 2 ? "#ff6b6b" : "#ffffff";
            g.fillRect(x, y, 14, 60);
            g.fillRect(x + 66, y, 14, 60);
            g.strokeStyle = "#1a1020";
            g.lineWidth = 4;
            g.strokeRect(x, y, 80, 60);
            g.beginPath();
            g.moveTo(x + 40, y);
            g.lineTo(x + 40, y + 60);
            g.stroke();
            // jardinière
            g.fillStyle = "#c98b4c";
            g.fillRect(x - 6, y + 64, 92, 10);
            g.fillStyle = ["#ff5fa2", "#ffcf3f", "#ff7a3d"][(i + v) % 3];
            for (let f = 0; f < 6; f++) {
              g.beginPath();
              g.arc(x + 2 + f * 15, y + 62, 5, 0, Math.PI * 2);
              g.fill();
            }
          }
        }
      });
      const glow = canvasTex(512, 256, (g) => {
        g.fillStyle = "#000";
        g.fillRect(0, 0, 512, 256);
        g.fillStyle = "#ffcf6e";
        for (const [x, y] of windows) g.fillRect(x + 14, y, 52, 60);
      });
      const front = canvasTex(256, 256, (g) => {
        g.fillStyle = wall;
        g.fillRect(0, 0, 256, 256);
        g.fillStyle = "rgba(0,0,0,0.05)";
        for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 256, 3);
        // grande fenêtre ronde
        g.fillStyle = "#fffaf0";
        g.beginPath();
        g.arc(128, 80, 52, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 6;
        g.strokeStyle = "#1a1020";
        g.stroke();
        g.fillStyle = "#9fdcff";
        g.beginPath();
        g.arc(128, 80, 42, 0, Math.PI * 2);
        g.fill();
        const cat = this.img[cats[(v + 5) % cats.length]];
        if (cat && cat.width) {
          g.save();
          g.beginPath();
          g.arc(128, 80, 42, 0, Math.PI * 2);
          g.clip();
          const ch = 82;
          g.drawImage(cat, 128 - ((cat.width / cat.height) * ch) / 2, 46, (cat.width / cat.height) * ch, ch);
          g.restore();
        }
        g.beginPath();
        g.arc(128, 80, 42, 0, Math.PI * 2);
        g.lineWidth = 5;
        g.stroke();
        // porte
        g.fillStyle = ["#7a4a22", "#2f6fdb", "#d7263d", "#5a2399"][v % 4];
        rrect(g, 92, 150, 72, 106, 30);
        g.fill();
        g.lineWidth = 6;
        g.stroke();
        g.fillStyle = "#f5b700";
        g.beginPath();
        g.arc(148, 206, 6, 0, Math.PI * 2);
        g.fill();
        // chatière
        g.fillStyle = "#1a1020";
        rrect(g, 112, 226, 32, 24, 8);
        g.fill();
      });
      const frontGlow = canvasTex(64, 64, (g) => {
        g.fillStyle = "#000";
        g.fillRect(0, 0, 64, 64);
        g.fillStyle = "#ffcf6e";
        g.beginPath();
        g.arc(32, 20, 10.5, 0, Math.PI * 2);
        g.fill();
      });
      this.houseTex.push({ side, front, glow, frontGlow });
    }
  }

  private buildFenceTextures() {
    const dogs = ["dog-cap", "dog-shades", "dog-gold", "dog-bib", "dog-sock", "dog-whistle"];
    for (let v = 0; v < 3; v++) {
      this.fenceTex.push(
        canvasTex(512, 160, (g) => {
          g.clearRect(0, 0, 512, 160);
          // un chien de Brutus passe la tête par-dessus la palissade
          for (const [k, dx] of [
            [0, 120],
            [1, 360],
          ] as const) {
            if (v === 2 && k === 1) continue;
            const dog = this.img[dogs[(v * 2 + k) % dogs.length]];
            if (dog && dog.width) {
              const h = 110;
              g.drawImage(dog, dx - ((dog.width / dog.height) * h) / 2, 4, (dog.width / dog.height) * h, h);
            }
          }
          for (let x = 4; x < 512; x += 36) {
            g.fillStyle = "#fffaf0";
            g.beginPath();
            g.moveTo(x, 160);
            g.lineTo(x, 78);
            g.lineTo(x + 14, 62);
            g.lineTo(x + 28, 78);
            g.lineTo(x + 28, 160);
            g.closePath();
            g.fill();
            g.lineWidth = 4;
            g.strokeStyle = "#1a1020";
            g.stroke();
          }
          g.fillStyle = "#fffaf0";
          g.fillRect(0, 96, 512, 12);
          g.fillRect(0, 136, 512, 12);
          g.strokeRect(0, 96, 512, 12);
          g.strokeRect(0, 136, 512, 12);
        }),
      );
    }
  }

  private buildPowerTextures() {
    const draw = (kind: string) =>
      canvasTex(128, 128, (g) => {
        g.translate(64, 64);
        const r = 54;
        const col = { magnet: "#ff9b9b", boots: "#7dff8a", shield: "#7fe0ff", x2: "#ffcf3f" }[kind]!;
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.fillStyle = col;
        g.fill();
        g.lineWidth = 8;
        g.strokeStyle = "#1a1020";
        g.stroke();
        g.lineCap = "round";
        g.lineJoin = "round";
        if (kind === "magnet") {
          g.beginPath();
          g.moveTo(-20, -24);
          g.lineTo(-20, -2);
          g.arc(0, -2, 20, Math.PI, 0, true);
          g.lineTo(20, -24);
          g.lineWidth = 22;
          g.strokeStyle = "#1a1020";
          g.stroke();
          g.lineWidth = 13;
          g.strokeStyle = "#e8323f";
          g.stroke();
          g.fillStyle = "#e6ecf5";
          g.fillRect(-29, -38, 18, 12);
          g.fillRect(11, -38, 18, 12);
          g.lineWidth = 4;
          g.strokeRect(-29, -38, 18, 12);
          g.strokeRect(11, -38, 18, 12);
        } else if (kind === "boots") {
          g.lineWidth = 7;
          g.beginPath();
          for (let i = 0; i <= 6; i++) g.lineTo((i % 2 ? 1 : -1) * 16, 32 - i * 7);
          g.stroke();
          g.beginPath();
          g.moveTo(0, -40);
          g.lineTo(24, -12);
          g.lineTo(-24, -12);
          g.closePath();
          g.fillStyle = "#fff";
          g.fill();
          g.lineWidth = 6;
          g.stroke();
        } else if (kind === "shield") {
          g.beginPath();
          g.arc(0, 0, 26, 0, Math.PI * 2);
          g.lineWidth = 18;
          g.strokeStyle = "#1a1020";
          g.stroke();
          g.lineWidth = 11;
          g.strokeStyle = "#d7263d";
          g.stroke();
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            g.fillStyle = "#e6e6e6";
            g.beginPath();
            g.arc(Math.cos(a) * 26, Math.sin(a) * 26, 5, 0, Math.PI * 2);
            g.fill();
          }
        } else {
          g.beginPath();
          for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
            const rr = i % 2 ? 18 : 40;
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          g.closePath();
          g.fillStyle = "#ffe066";
          g.fill();
          g.lineWidth = 6;
          g.stroke();
          g.fillStyle = "#1a1020";
          g.font = '30px "Luckiest Guy", sans-serif';
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText("x2", 0, 4);
        }
      });
    for (const k of ["magnet", "boots", "shield", "x2"]) this.powerTex[k] = draw(k);
    for (const k of ["magnet", "boots", "shield", "x2"]) {
      const name = { magnet: "AIMANT", boots: "SUPER SAUT", shield: "BOUCLIER", x2: "SCORE X2" }[k]!;
      this.powerTex["label-" + k] = canvasTex(256, 64, (g) => {
        g.font = '38px "Luckiest Guy", sans-serif';
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineJoin = "round";
        g.lineWidth = 10;
        g.strokeStyle = "#1a1020";
        g.strokeText(name, 128, 34);
        g.fillStyle = "#ffffff";
        g.fillText(name, 128, 34);
      });
    }
  }

  // ---------- personnages ----------

  private buildHero() {
    const purple = "#8a3fd6";
    const paw = "#c991f0";
    const p = this.heroPivot;
    p.position.y = 0.9;
    this.hero.add(p);
    const at = (m: THREE.Object3D, x: number, y: number, z: number) => {
      m.position.set(x, y - 0.9, z);
      p.add(m);
      return m;
    };
    // jambes
    for (const s of [-1, 1]) {
      const hip = new THREE.Group();
      at(hip, s * 0.24, 0.78, 0);
      const leg = this.part(new THREE.CapsuleGeometry(0.16, 0.34, 4, 10), purple);
      leg.position.y = -0.28;
      hip.add(leg);
      const foot = this.part(new THREE.SphereGeometry(0.19, 14, 10), paw);
      foot.scale.set(1, 0.75, 1.25);
      foot.position.set(0, -0.6, -0.04);
      hip.add(foot);
      this.legs.push(hip);
    }
    // corps
    const body = this.part(new THREE.SphereGeometry(1, 20, 16), purple);
    body.scale.set(0.58, 0.66, 0.46);
    at(body, 0, 1.18, 0);
    // bras
    for (const s of [-1, 1]) {
      const sh = new THREE.Group();
      at(sh, s * 0.52, 1.52, 0);
      const arm = this.part(new THREE.CapsuleGeometry(0.12, 0.38, 4, 10), purple);
      arm.position.y = -0.28;
      sh.add(arm);
      const hand = this.part(new THREE.SphereGeometry(0.15, 12, 10), paw);
      hand.position.y = -0.56;
      sh.add(hand);
      sh.rotation.z = s * 0.25;
      this.arms.push(sh);
    }
    // tête
    const head = this.part(new THREE.SphereGeometry(0.55, 22, 16), purple);
    head.scale.set(1.05, 0.93, 0.96);
    at(head, 0, 2.08, 0);
    for (const s of [-1, 1]) {
      const ear = this.part(new THREE.ConeGeometry(0.22, 0.48, 12), purple);
      ear.rotation.z = -s * 0.32;
      at(ear, s * 0.33, 2.56, 0.02);
      const tuft = this.part(new THREE.ConeGeometry(0.12, 0.34, 8), purple);
      tuft.rotation.z = s * 1.75;
      at(tuft, s * 0.6, 2.0, 0.02);
      // la moustache en crochet, bien visible de dos
      const pts = [
        new THREE.Vector3(s * 0.38, 1.92, -0.42),
        new THREE.Vector3(s * 0.7, 1.86, -0.36),
        new THREE.Vector3(s * 0.98, 1.95, -0.22),
        new THREE.Vector3(s * 1.02, 2.14, -0.14),
        new THREE.Vector3(s * 0.86, 2.18, -0.16),
        new THREE.Vector3(s * 0.84, 2.06, -0.2),
      ];
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.065, 8), this.toon("#3a1666"));
      tube.position.y = -0.9;
      this.inkSmooth(tube, 0.03);
      p.add(tube);
    }
    // haut col rouge
    // (theta = 0 pointe vers +z, c'est-à-dire vers la caméra : le col entoure l'arrière de la tête)
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.42, 0.38, 20, 1, true, -Math.PI * 0.58, Math.PI * 1.16),
      new THREE.MeshToonMaterial({ color: "#d7263d", gradientMap: this.gradient, side: THREE.DoubleSide }),
    );
    at(collar, 0, 1.7, 0.04);
    const collarInk = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.45, 0.42, 20, 1, true, -Math.PI * 0.6, Math.PI * 1.2), this.inkMat);
    collar.add(collarInk);
    // cape qui flotte (sommets animés)
    const capeGeo = new THREE.PlaneGeometry(1.0, 1.15, 8, 10);
    capeGeo.translate(0, -0.575, 0);
    const capeMat = new THREE.MeshToonMaterial({ color: "#d7263d", gradientMap: this.gradient, side: THREE.DoubleSide });
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.castShadow = true;
    at(cape, 0, 1.66, 0.5);
    const capeInk = new THREE.Mesh(capeGeo, new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide }));
    capeInk.scale.set(1.06, 1.03, 1);
    capeInk.position.z = -0.03;
    cape.add(capeInk);
    // doublure plus sombre
    const lining = new THREE.Mesh(capeGeo, new THREE.MeshToonMaterial({ color: "#9e1b2a", gradientMap: this.gradient, side: THREE.BackSide }));
    lining.position.z = -0.015;
    cape.add(lining);
    // queue
    for (let i = 0; i < 16; i++) {
      const r = 0.12 - i * 0.003;
      const s = this.part(new THREE.SphereGeometry(r, 10, 8), purple, true, true);
      p.add(s);
      this.tail.push(s);
    }
    this.hero.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === this.inkMat) o.castShadow = false;
    });
    this.scene.add(this.hero);
    return cape;
  }

  private buildVacuum() {
    const v = this.vac;
    const gray = "#5b616c";
    const dark = "#2c2f36";
    const body = this.part(new THREE.CapsuleGeometry(0.85, 1.4, 6, 18), gray);
    body.rotation.x = Math.PI / 2;
    body.position.set(0, 1.0, 0);
    v.add(body);
    const band = this.part(new THREE.CylinderGeometry(0.9, 0.9, 0.3, 24), "#d7263d", false);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 1.0, 0.2);
    v.add(band);
    const top = this.part(new THREE.SphereGeometry(0.7, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), "#7a808c");
    top.position.set(0, 1.55, -0.2);
    v.add(top);
    for (const s of [-1, 1]) {
      const wheel = this.part(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 18), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(s * 0.9, 0.42, 0.6);
      v.add(wheel);
      // yeux rouges qui brillent, sur le dessus (visibles depuis la caméra)
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
      eye.scale.set(1.2, 0.7, 1);
      eye.position.set(s * 0.32, 1.85, -0.55);
      this.ink(eye, 0.03);
      v.add(eye);
      const brow = this.part(new THREE.BoxGeometry(0.42, 0.08, 0.12), dark, false);
      brow.position.set(s * 0.3, 2.02, -0.55);
      brow.rotation.z = s * 0.45;
      v.add(brow);
    }
    // tuyau en arc jusqu'à la brosse
    const hose = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.7, -0.3),
      new THREE.Vector3(0, 2.9, -0.8),
      new THREE.Vector3(0, 2.7, -1.7),
      new THREE.Vector3(0, 1.2, -2.25),
      new THREE.Vector3(0, 0.35, -2.45),
    ]);
    const ribs = canvasTex(64, 256, (g) => {
      g.fillStyle = "#3a3f48";
      g.fillRect(0, 0, 64, 256);
      g.fillStyle = "#23262c";
      for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 64, 7);
    }, true);
    ribs.repeat.set(1, 6);
    const hoseMesh = new THREE.Mesh(new THREE.TubeGeometry(hose, 48, 0.2, 10), new THREE.MeshToonMaterial({ map: ribs, gradientMap: this.gradient }));
    hoseMesh.castShadow = true;
    this.inkSmooth(hoseMesh, 0.04);
    v.add(hoseMesh);
    const brush = this.part(new THREE.BoxGeometry(1.6, 0.26, 0.5), dark);
    brush.position.set(0, 0.16, -2.5);
    v.add(brush);
    this.vacLight.position.set(0, 1.2, -1.8);
    v.add(this.vacLight);
    v.scale.setScalar(1.0);
    this.scene.add(v);
  }

  // ---------- fabrication des objets du monde ----------

  private makeDeco(d: ViewDeco): THREE.Object3D {
    const g = new THREE.Group();
    const w = d.w * K;
    const h = d.h * K;
    const dd = d.d * K;
    if (d.kind === "house") {
      const tex = this.houseTex[d.variant % this.houseTex.length];
      const wall = d.color;
      const plain = new THREE.MeshToonMaterial({ color: wall, gradientMap: this.gradient });
      const sideMat = new THREE.MeshToonMaterial({ map: tex.side, gradientMap: this.gradient, emissive: 0xffffff, emissiveMap: tex.glow, emissiveIntensity: 0 });
      const frontMat = new THREE.MeshToonMaterial({ map: tex.front, gradientMap: this.gradient, emissive: 0xffffff, emissiveMap: tex.frontGlow, emissiveIntensity: 0 });
      this.nightMats.push(sideMat, frontMat);
      // ordre des faces : +x, -x, +y, -y, +z, -z
      const roadSide = d.side < 0 ? 0 : 1;
      const mats = [plain, plain, plain, plain, frontMat, plain];
      mats[roadSide] = sideMat;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mats);
      body.position.y = h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      this.ink(body, 0.06);
      g.add(body);
      const roof = this.part(prism(w + 0.6, 1.6 + w * 0.12, dd + 0.6), d.roof);
      roof.position.y = h;
      g.add(roof);
      const chim = this.part(new THREE.BoxGeometry(0.5, 1.1, 0.5), "#b05a3c");
      chim.position.set(-d.side * w * 0.2, h + 1.2, -dd * 0.2);
      g.add(chim);
      g.position.set(d.side * (this.walkX + w / 2), 0, 0);
      g.userData.zOff = -dd / 2;
    } else if (d.kind === "tree") {
      const trunk = this.part(new THREE.CylinderGeometry(0.18, 0.26, 2.2, 10), "#7a4a22");
      trunk.position.y = 1.1;
      g.add(trunk);
      const greens = ["#3fae49", "#5cc24a", "#2f8f3a"];
      const blobs: [number, number, number, number][] = [
        [0, 3.0, 0, 1.3],
        [-0.7, 2.4, 0.2, 0.9],
        [0.75, 2.5, -0.1, 0.95],
      ];
      blobs.forEach(([x, y, z, r], i) => {
        const b = this.part(new THREE.IcosahedronGeometry(r, 1), greens[(i + d.variant) % 3]);
        b.position.set(x, y, z);
        g.add(b);
      });
      g.position.set(d.side * (this.walkX - 0.9), 0, 0);
      g.scale.setScalar(0.9 + (d.variant % 3) * 0.12);
    } else if (d.kind === "lamp") {
      const pole = this.part(new THREE.CylinderGeometry(0.07, 0.1, 4.6, 8), "#3a3550");
      pole.position.y = 2.3;
      g.add(pole);
      const arm = this.part(new THREE.BoxGeometry(0.9, 0.08, 0.08), "#3a3550");
      arm.position.set(-d.side * 0.4, 4.55, 0);
      g.add(arm);
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff6cc });
      this.lampMats.push(bulbMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), bulbMat);
      bulb.position.set(-d.side * 0.82, 4.42, 0);
      this.ink(bulb, 0.04);
      g.add(bulb);
      g.position.set(d.side * 3.85, 0, 0);
    } else if (d.kind === "hydrant") {
      const b = this.part(new THREE.CylinderGeometry(0.22, 0.26, 0.7, 12), "#d7263d");
      b.position.y = 0.35;
      g.add(b);
      const t = this.part(new THREE.SphereGeometry(0.24, 12, 8), "#d7263d");
      t.position.y = 0.72;
      g.add(t);
      const s = this.part(new THREE.CylinderGeometry(0.08, 0.08, 0.62, 8), "#9e1b2a");
      s.rotation.z = Math.PI / 2;
      s.position.y = 0.45;
      g.add(s);
      g.position.set(d.side * 4.0, 0.14, 0);
    } else {
      // palissade avec un chien qui regarde passer
      const tex = this.fenceTex[d.variant % this.fenceTex.length];
      const mat = new THREE.MeshToonMaterial({ map: tex, gradientMap: this.gradient, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      const len = dd;
      const fence = new THREE.Mesh(new THREE.PlaneGeometry(len, len * (160 / 512)), mat);
      fence.rotation.y = d.side < 0 ? Math.PI / 2 : -Math.PI / 2;
      fence.position.y = (len * (160 / 512)) / 2;
      fence.castShadow = true;
      g.add(fence);
      g.position.set(d.side * (this.walkX + 0.4), 0.14, 0);
      g.userData.zOff = -len / 2;
    }
    return g;
  }

  private cardboard?: THREE.Material[];
  private stripes?: THREE.Texture;

  private makeOb(o: ViewOb): THREE.Object3D {
    const g = new THREE.Group();
    if (o.kind === "low") {
      if (!this.cardboard) {
        const sideTex = canvasTex(256, 128, (c) => {
          c.fillStyle = "#c98b4c";
          c.fillRect(0, 0, 256, 128);
          c.fillStyle = "#e8c48a";
          c.fillRect(112, 0, 32, 128);
          c.fillStyle = "rgba(60,30,10,0.55)";
          c.font = '26px "Luckiest Guy", sans-serif';
          c.fillText("FRAGILE", 10, 78);
          c.strokeStyle = "rgba(60,30,10,0.55)";
          c.lineWidth = 4;
          c.beginPath();
          c.moveTo(200, 90);
          c.lineTo(214, 70);
          c.lineTo(228, 90);
          c.stroke();
        });
        const topTex = canvasTex(128, 128, (c) => {
          c.fillStyle = "#d9a064";
          c.fillRect(0, 0, 128, 128);
          c.fillStyle = "#e8c48a";
          c.fillRect(50, 0, 28, 128);
          c.strokeStyle = "rgba(60,30,10,0.4)";
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(0, 64);
          c.lineTo(128, 64);
          c.stroke();
        });
        const side = new THREE.MeshToonMaterial({ map: sideTex, gradientMap: this.gradient });
        const top = new THREE.MeshToonMaterial({ map: topTex, gradientMap: this.gradient });
        this.cardboard = [side, side, top, side, side, side];
      }
      // deux cartons empilés de travers, plus vivant qu'un seul cube
      const a = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.75, 0.9), this.cardboard);
      a.position.y = 0.375;
      a.castShadow = true;
      this.ink(a, 0.05);
      g.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.45, 0.7), this.cardboard);
      b.position.set(0.25, 0.97, 0.02);
      b.rotation.y = 0.25;
      b.castShadow = true;
      this.ink(b, 0.05);
      g.add(b);
      g.userData.zOff = -0.48;
    } else if (o.kind === "high") {
      if (!this.stripes) {
        this.stripes = canvasTex(256, 64, (c) => {
          c.fillStyle = "#fff";
          c.fillRect(0, 0, 256, 64);
          c.fillStyle = "#d7263d";
          for (let x = -64; x < 256; x += 48) {
            c.beginPath();
            c.moveTo(x, 64);
            c.lineTo(x + 24, 64);
            c.lineTo(x + 88, 0);
            c.lineTo(x + 64, 0);
            c.closePath();
            c.fill();
          }
        });
      }
      for (const s of [-1, 1]) {
        const post = this.part(new THREE.BoxGeometry(0.18, 3.0, 0.18), "#6b6f7a");
        post.position.set(s * 1.12, 1.5, 0);
        g.add(post);
        const foot = this.part(new THREE.BoxGeometry(0.5, 0.14, 0.7), "#4a4f58");
        foot.position.set(s * 1.12, 0.07, 0);
        g.add(foot);
        const lm = new THREE.MeshBasicMaterial({ color: 0xffb020 });
        this.blink.push(lm);
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), lm);
        light.position.set(s * 1.12, 3.12, 0);
        this.ink(light, 0.03);
        g.add(light);
      }
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.1, 0.14), [
        this.toon("#ffffff"),
        this.toon("#ffffff"),
        this.toon("#ffffff"),
        this.toon("#ffffff"),
        new THREE.MeshToonMaterial({ map: this.stripes, gradientMap: this.gradient }),
        new THREE.MeshToonMaterial({ map: this.stripes, gradientMap: this.gradient }),
      ]);
      board.position.y = 2.3;
      board.castShadow = true;
      this.ink(board, 0.05);
      g.add(board);
    } else {
      const len = o.len * K;
      const col = o.color;
      // caisse de livraison
      const box = this.part(new THREE.BoxGeometry(2.1, 2.5, len - 1.3), col);
      box.position.set(0, 1.65, -(len - 1.3) / 2 - 1.3);
      box.receiveShadow = true;
      g.add(box);
      // cabine à l'avant (côté joueur)
      const cab = this.part(new THREE.BoxGeometry(2.1, 1.9, 1.4), col);
      cab.position.set(0, 1.35, -0.7);
      g.add(cab);
      const wind = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.8), new THREE.MeshBasicMaterial({ color: 0x9fdcff }));
      wind.position.set(0, 1.85, 0.011);
      this.ink(wind, 0.04);
      g.add(wind);
      const grill = this.part(new THREE.BoxGeometry(1.0, 0.3, 0.06), "#4a4f58", false, false);
      grill.position.set(0, 0.9, 0.02);
      g.add(grill);
      const lightMat = new THREE.MeshBasicMaterial({ color: o.speed > 0 ? 0xfff6a0 : 0xffe066 });
      if (o.speed > 0) this.blink.push(lightMat);
      for (const s of [-1, 1]) {
        const hl = new THREE.Mesh(new THREE.CircleGeometry(0.17, 14), lightMat);
        hl.position.set(s * 0.75, 0.9, 0.02);
        this.ink(hl, 0.04);
        g.add(hl);
        for (const wz of [-1.0, -(len - 1.0)]) {
          const wheel = this.part(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 16), "#2c2f36");
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(s * 1.05, 0.42, wz);
          g.add(wheel);
        }
      }
      // gyrophare de la livraison express
      const beacon = this.part(new THREE.CylinderGeometry(0.18, 0.22, 0.25, 12), "#ff7a3d");
      beacon.position.set(0, 2.45, -0.5);
      g.add(beacon);
    }
    return g;
  }

  private makePower(p: ViewPower): THREE.Object3D {
    const g = new THREE.Group();
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.powerTex[p.kind], depthWrite: false }));
    icon.scale.set(1.3, 1.3, 1);
    g.add(icon);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
    g.add(ring);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.powerTex["label-" + p.kind], depthWrite: false }));
    label.scale.set(2.2, 0.55, 1);
    label.position.y = -1.15;
    g.add(label);
    g.userData.ring = ring;
    return g;
  }

  // ---------- image ----------

  private sync<T extends object>(list: T[], make: (o: T) => THREE.Object3D, place: (o: T, obj: THREE.Object3D) => void) {
    for (const o of list) {
      let obj = this.live.get(o);
      if (!obj) {
        obj = make(o);
        this.live.set(o, obj);
        this.scene.add(obj);
      }
      place(o, obj);
      this.seen.add(o);
    }
  }

  private resize() {
    const o = this.overlay;
    const w = o.clientWidth;
    const h = o.clientHeight;
    const l = o.offsetLeft;
    const t = o.offsetTop;
    if (w === this.size.w && h === this.size.h && l === this.size.l && t === this.size.t) return;
    this.size = { w, h, l, t };
    this.canvas.style.left = l + "px";
    this.canvas.style.top = t + "px";
    this.renderer.setSize(Math.max(1, w), Math.max(1, h), true);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** Position écran (coordonnées logiques 600 x 900) d'un point de la simulation. */
  project(x: number, y: number, z: number) {
    const v = new THREE.Vector3(x * K, y * K, -z * K).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * 600, y: (-v.y * 0.5 + 0.5) * 900 };
  }

  dustAt(x: number, z: number, n = 6, color = 0xffffff) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.dustGeo, color === 0xffffff ? this.dustMat : new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.set(x * K + (Math.random() - 0.5) * 0.6, 0.2, -z * K + (Math.random() - 0.5) * 0.4);
      this.scene.add(m);
      this.dust.push({ m, life: 0.5, v: new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, 1 + Math.random() * 2) });
    }
  }

  render(s: ViewState, dt: number) {
    this.resize();
    const t = s.t;

    // ciel, lumière, jour / nuit
    (this.skyMat.uniforms.top.value as THREE.Color).set(s.sky.top);
    (this.skyMat.uniforms.bottom.value as THREE.Color).set(s.sky.bottom);
    (this.scene.fog as THREE.Fog).color.set(s.sky.bottom);
    (this.stars.material as THREE.PointsMaterial).opacity = s.night;
    const dim = 1 - s.night * 0.5;
    this.grassMat.color.setRGB(dim, dim, dim * 1.1);
    this.hemi.intensity = 1.6 - s.night * 0.9;
    this.dir.intensity = 2.3 - s.night * 1.7;
    this.dir.color.set(s.night > 0.5 ? "#9fa8ff" : "#fff4e0");
    (this.sun.material as THREE.SpriteMaterial).color.set(s.night > 0.5 ? "#e8ecff" : "#ffffff");
    for (const m of this.nightMats) m.emissiveIntensity = s.night * 0.9;
    for (const m of this.lampMats) m.color.set(s.night > 0.4 ? "#ffe066" : "#fff6cc");
    const blinkOn = Math.floor(t * 4) % 2 === 0;
    for (const m of this.blink) m.color.set(blinkOn ? "#ffb020" : "#7a5a20");

    // défilement du sol
    const run = s.dist * K;
    this.roadTex.offset.y = (run / 8) % 1;
    this.walkTex.offset.y = (run / 2) % 1;
    this.grassTex.offset.y = (run / 4) % 1;

    // décor, obstacles, bonus
    this.seen.clear();
    this.walkX = s.walk * K + 0.8;
    this.sync(
      s.deco,
      (d) => this.makeDeco(d),
      (d, obj) => {
        obj.position.z = -d.z * K + (obj.userData.zOff ?? 0);
      },
    );
    this.sync(
      s.obs,
      (o) => this.makeOb(o),
      (o, obj) => {
        obj.position.x = s.lanes[o.lane] * K;
        obj.position.z = -o.z * K + (obj.userData.zOff ?? 0);
        obj.visible = o.z + o.len > (o.kind === "van" ? -60 : -15);
      },
    );
    this.sync(
      s.powers,
      (p) => this.makePower(p),
      (p, obj) => {
        obj.position.set(s.lanes[p.lane] * K, 1.6 + Math.sin(t * 4 + p.z) * 0.15, -p.z * K);
        obj.visible = p.z > -40;
        (obj.userData.ring as THREE.Mesh).rotation.set(Math.PI / 2 + Math.sin(t * 3) * 0.3, 0, t * 2);
      },
    );
    for (const [o, obj] of this.live) {
      if (!this.seen.has(o)) {
        this.scene.remove(obj);
        this.live.delete(o);
      }
    }

    // croquettes
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const big = new THREE.Vector3(1.16, 1.22, 1.16);
    const pos = new THREE.Vector3();
    let n = 0;
    for (const c of s.coins) {
      if (n >= 400) break;
      if (c.z < -40) continue;
      e.set(0.4, t * 3 + c.z * 0.02, 0);
      q.setFromEuler(e);
      pos.set(c.x * K, c.y * K + 0.15 + Math.sin(t * 5 + c.z * 0.05) * 0.08, -c.z * K);
      m4.compose(pos, q, one);
      this.coinMesh.setMatrixAt(n, m4);
      m4.compose(pos, q, big);
      this.coinInk.setMatrixAt(n, m4);
      n++;
    }
    this.coinMesh.count = n;
    this.coinInk.count = n;
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.coinInk.instanceMatrix.needsUpdate = true;

    // héros
    const hx = s.px * K;
    const hy = s.py * K;
    this.hero.position.set(hx, hy, 0);
    const sliding = s.slideT > 0;
    const air = s.py > 1;
    const caught = s.caughtT >= 0;
    const phase = t * 13;
    const runK = air || sliding || caught ? 0 : 1;
    this.legs.forEach((l, i) => {
      const sgn = i === 0 ? 1 : -1;
      l.rotation.x = air ? -0.9 : sliding ? -1.4 : Math.sin(phase) * 0.9 * sgn * runK;
    });
    this.arms.forEach((a, i) => {
      const sgn = i === 0 ? -1 : 1;
      a.rotation.x = air ? -2.2 : sliding ? -0.6 : Math.sin(phase) * 0.8 * sgn * runK;
      a.rotation.z = (i === 0 ? -1 : 1) * (air ? 0.9 : 0.25);
    });
    const bob = runK * Math.abs(Math.sin(phase)) * 0.12;
    const laneLean = ((s.px - (this.hero.userData.prevX ?? s.px)) / Math.max(dt, 1e-3)) * K * -0.03;
    this.hero.userData.prevX = s.px;
    this.hero.rotation.z = THREE.MathUtils.lerp(this.hero.rotation.z, THREE.MathUtils.clamp(laneLean, -0.35, 0.35), 0.2) + (s.bumpT > 0 ? Math.sin(t * 60) * 0.12 : 0);
    if (sliding) {
      this.heroPivot.rotation.x -= dt * 16;
      this.heroPivot.scale.setScalar(0.62);
      this.heroPivot.position.y = 0.62;
    } else {
      this.heroPivot.rotation.x = air ? -0.15 : -0.12 - bob * 0.3;
      this.heroPivot.scale.set(1, air && s.vy > 0 ? 1.06 : 1, 1);
      this.heroPivot.position.y = 0.9 + bob;
    }
    if (caught) {
      const k = Math.min(1, s.caughtT / 1.1);
      this.heroPivot.scale.setScalar(1 - k * 0.85);
      this.heroPivot.rotation.z += dt * 14;
      this.hero.position.z = k * 3.2;
      this.hero.position.y = hy + Math.sin(k * Math.PI) * 1.2;
    } else this.heroPivot.rotation.z = 0;
    // cape
    const pa = this.cape.geometry.attributes.position as THREE.BufferAttribute;
    const base = this.capeBase;
    const flare = air ? 1.6 : sliding ? 0.4 : 1;
    for (let i = 0; i < pa.count; i++) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const down = -by / 1.15; // 0 aux épaules, 1 en bas
      const wave = Math.sin(t * 12 - down * 4 + bx * 3) * 0.09 * down;
      // étroite aux épaules, évasée en bas, arrondie autour du dos, soulevée par la course
      const x = bx * (0.62 + 0.5 * down * flare);
      const z = 0.06 - x * x * 0.45 + down * down * 0.5 * flare + wave;
      pa.setXYZ(i, x, by * (air ? 0.85 : 1), z);
    }
    pa.needsUpdate = true;
    this.cape.geometry.computeVertexNormals();
    // queue
    this.tail.forEach((b, i) => {
      const u = i / (this.tail.length - 1);
      const sway = Math.sin(t * 5 - u * 2.5) * 0.35 * u;
      b.position.set(0.32 + u * 0.55 + sway, 0.78 - 0.9 + u * 1.25 - u * u * 0.35, 0.42 + u * 0.25);
    });
    this.blob.position.set(hx, 0.16, 0);
    this.blob.scale.setScalar(Math.max(0.4, 1 - hy * 0.12));
    (this.blob.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.3 - hy * 0.05);
    this.bubble.visible = s.shield;
    if (s.shield) this.bubble.scale.setScalar(1 + Math.sin(t * 6) * 0.03);
    this.sparkles.forEach((sp, i) => {
      sp.visible = s.boots;
      const a = t * 6 + (i / 6) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.5, 0.15 + ((t * 2 + i / 6) % 1) * 0.7, Math.sin(a) * 0.5);
      sp.rotation.y = t * 8;
    });

    // l'Aspirateur
    const ch = THREE.MathUtils.clamp(s.chase, 0, 1.6);
    this.vac.visible = ch > 0.01;
    // de loin derrière la caméra jusqu'à la hauteur du héros (sa brosse arrive à ses talons)
    const vz = THREE.MathUtils.lerp(15, 1.8, Math.min(1, ch)) - Math.max(0, ch - 1) * 2;
    // l'Aspirateur arrive à côté du héros (pas pile derrière) pour ne pas le cacher
    const side = s.px <= 0 ? 1 : -1;
    const vx = caught ? hx : hx + side * 2.2;
    this.vac.position.set(THREE.MathUtils.lerp(this.vac.position.x, vx, 0.08), Math.abs(Math.sin(t * 9)) * 0.06, vz);
    this.vac.rotation.z = Math.sin(t * 7) * 0.04;
    this.vacLight.intensity = Math.min(1, ch) * (14 + Math.sin(t * 20) * 4);
    if (ch > 0.3 && Math.random() < 0.3) this.dustAt(this.vac.position.x / K + (Math.random() - 0.5) * 60, -this.vac.position.z / K - 60, 1, 0xd8d0e8);

    // poussière
    for (const d of this.dust) {
      d.life -= dt;
      d.m.position.addScaledVector(d.v, dt);
      d.m.scale.setScalar(Math.max(0.01, 0.6 + (0.5 - d.life) * 2));
      if (d.m.material !== this.dustMat) (d.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, d.life * 2);
    }
    for (const d of this.dust.filter((x) => x.life <= 0)) this.scene.remove(d.m);
    this.dust = this.dust.filter((x) => x.life > 0);

    // caméra : derrière et au-dessus, suit doucement le héros
    const cx = s.camX * K * 0.75;
    this.camera.position.set(cx, 6.3 + hy * 0.25, 10.2);
    this.camera.lookAt(cx, 1.0 + hy * 0.4, -9);
    this.dir.position.set(hx - 5, 14, 4);
    this.dir.target.position.set(hx, 0, -6);
    this.sun.position.set(cx + 40, 34, -120);

    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    for (const obj of this.live.values()) this.scene.remove(obj);
    this.live.clear();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
