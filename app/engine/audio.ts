/**
 * Sons et musique 100 % synthétisés (Web Audio) : aucun fichier à charger.
 */

type Osc = OscillatorType;

export type Song = {
  bpm: number;
  /** Notes par double-croche, "-" = tenue, "." = silence. Ex: "C4 . E4 - G4 ." */
  lead: string;
  bass: string;
  drums?: string; // k = grosse caisse, s = caisse claire, h = charleston
  leadWave?: Osc;
  bassWave?: Osc;
};

const NOTE: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };

function freq(n: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(n);
  if (!m) return 0;
  const midi = NOTE[m[1]] + (Number(m[2]) + 1) * 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

class AudioEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;
  private song: Song | null = null;
  private step = 0;
  private nextTime = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(m: boolean) => void>();

  constructor() {
    if (typeof window !== "undefined") {
      try {
        this.muted = localStorage.getItem("cvd:muted") === "1";
      } catch {
        /* ignore */
      }
    }
  }

  /** À appeler sur un geste utilisateur (clic, touche). */
  unlock() {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.55;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.32;
      this.musicBus.connect(this.master);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  subscribe(fn: (m: boolean) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem("cvd:muted", m ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
    this.listeners.forEach((f) => f(m));
  }

  toggleMute() {
    this.setMuted(!this.muted);
  }

  tone(o: { wave?: Osc; f0: number; f1?: number; dur: number; vol?: number; delay?: number; bus?: "sfx" | "music"; attack?: number }) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.musicBus) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.wave ?? "square";
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
    const v = o.vol ?? 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g).connect(o.bus === "music" ? this.musicBus : this.sfxBus);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
  }

  noise(o: { dur: number; vol?: number; f?: number; f1?: number; q?: number; delay?: number; type?: BiquadFilterType; bus?: "sfx" | "music" }) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf || !this.sfxBus || !this.musicBus) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = o.type ?? "lowpass";
    filt.frequency.setValueAtTime(o.f ?? 2000, t);
    if (o.f1) filt.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    filt.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol ?? 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(filt).connect(g).connect(o.bus === "music" ? this.musicBus : this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.02);
  }

  play(name: string, pitch = 1) {
    if (!this.ctx || this.muted) return;
    const p = pitch;
    switch (name) {
      case "coin":
        this.tone({ f0: 988 * p, dur: 0.07, vol: 0.18 });
        this.tone({ f0: 1319 * p, dur: 0.18, vol: 0.18, delay: 0.06 });
        break;
      case "eat":
        this.tone({ wave: "triangle", f0: 420 * p, f1: 640 * p, dur: 0.07, vol: 0.3 });
        break;
      case "jump":
        this.tone({ f0: 260 * p, f1: 620 * p, dur: 0.16, vol: 0.16 });
        break;
      case "glide":
        this.noise({ dur: 0.25, vol: 0.08, f: 800, f1: 2400, type: "bandpass", q: 2 });
        break;
      case "stomp":
        this.tone({ wave: "triangle", f0: 500 * p, f1: 90, dur: 0.18, vol: 0.4 });
        this.noise({ dur: 0.1, vol: 0.2, f: 1200 });
        break;
      case "hit":
        this.noise({ dur: 0.25, vol: 0.35, f: 1600, f1: 200 });
        this.tone({ wave: "sawtooth", f0: 220, f1: 60, dur: 0.3, vol: 0.2 });
        break;
      case "shoot":
        this.tone({ f0: 880 * p, f1: 220 * p, dur: 0.1, vol: 0.1 });
        break;
      case "explode":
        this.noise({ dur: 0.5, vol: 0.45, f: 2500, f1: 80 });
        this.tone({ wave: "sine", f0: 120, f1: 40, dur: 0.4, vol: 0.4 });
        break;
      case "power":
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone({ f0: f * p, dur: 0.12, vol: 0.14, delay: i * 0.06 }));
        break;
      case "lose":
        [392, 330, 262, 196].forEach((f, i) => this.tone({ wave: "triangle", f0: f, f1: f * 0.94, dur: 0.26, vol: 0.3, delay: i * 0.2 }));
        break;
      case "win":
        [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
          this.tone({ wave: i % 2 ? "square" : "triangle", f0: f, dur: i === 5 ? 0.6 : 0.16, vol: 0.18, delay: i * 0.12 }),
        );
        break;
      case "meow": {
        const ctx = this.ctx;
        if (!this.sfxBus) return;
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(520 * p, t);
        osc.frequency.linearRampToValueAtTime(820 * p, t + 0.12);
        osc.frequency.linearRampToValueAtTime(480 * p, t + 0.38);
        const f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.Q.value = 4;
        f.frequency.setValueAtTime(900, t);
        f.frequency.linearRampToValueAtTime(1800, t + 0.15);
        f.frequency.linearRampToValueAtTime(700, t + 0.38);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
        osc.connect(f).connect(g).connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 0.42);
        break;
      }
      case "bark":
        for (let i = 0; i < 2; i++) {
          this.tone({ wave: "square", f0: 300 * p, f1: 160 * p, dur: 0.11, vol: 0.25, delay: i * 0.16 });
          this.noise({ dur: 0.08, vol: 0.25, f: 1400, type: "bandpass", q: 1.5, delay: i * 0.16 });
        }
        break;
      case "whoosh":
        this.noise({ dur: 0.22, vol: 0.18, f: 400, f1: 3000, type: "bandpass", q: 1.2 });
        break;
      case "slide":
        this.noise({ dur: 0.3, vol: 0.15, f: 3000, f1: 500, type: "bandpass", q: 1 });
        break;
      case "click":
        this.tone({ f0: 660, dur: 0.05, vol: 0.12 });
        break;
      case "bump":
        this.tone({ wave: "triangle", f0: 160, f1: 70, dur: 0.12, vol: 0.4 });
        break;
      case "vacuum":
        this.noise({ dur: 0.9, vol: 0.18, f: 300, f1: 1800, type: "bandpass", q: 0.8 });
        this.tone({ wave: "sawtooth", f0: 90, f1: 160, dur: 0.9, vol: 0.08 });
        break;
      case "extra":
        [784, 988, 1175, 1568].forEach((f, i) => this.tone({ f0: f, dur: 0.1, vol: 0.15, delay: i * 0.08 }));
        break;
      case "tick":
        this.tone({ wave: "triangle", f0: 1200 * p, dur: 0.03, vol: 0.1 });
        break;
    }
  }

  music(song: Song | null) {
    if (this.song === song) return;
    this.song = song;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!song || !this.ctx) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.05;
    const lead = song.lead.trim().split(/\s+/);
    const bass = song.bass.trim().split(/\s+/);
    const drums = (song.drums ?? "").replace(/\s+/g, "");
    const sixteenth = 60 / song.bpm / 4;
    const len = (arr: string[], i: number) => {
      let n = 1;
      while (arr[(i + n) % arr.length] === "-" && n < arr.length) n++;
      return n;
    };
    this.timer = setInterval(() => {
      const ctx = this.ctx;
      if (!ctx || this.song !== song) return;
      while (this.nextTime < ctx.currentTime + 0.15) {
        const delay = Math.max(0, this.nextTime - ctx.currentTime);
        if (!this.muted) {
          const li = this.step % lead.length;
          const l = lead[li];
          if (l !== "-" && l !== ".") {
            this.tone({ wave: song.leadWave ?? "square", f0: freq(l), dur: sixteenth * len(lead, li) * 0.95, vol: 0.12, delay, bus: "music", attack: 0.01 });
          }
          const bi = this.step % bass.length;
          const b = bass[bi];
          if (b !== "-" && b !== ".") {
            this.tone({ wave: song.bassWave ?? "triangle", f0: freq(b), dur: sixteenth * len(bass, bi) * 0.9, vol: 0.3, delay, bus: "music", attack: 0.01 });
          }
          if (drums.length) {
            const d = drums[this.step % drums.length];
            if (d === "k") this.tone({ wave: "sine", f0: 150, f1: 45, dur: 0.12, vol: 0.5, delay, bus: "music" });
            else if (d === "s") this.noise({ dur: 0.1, vol: 0.22, f: 1800, type: "bandpass", q: 0.7, delay, bus: "music" });
            else if (d === "h") this.noise({ dur: 0.03, vol: 0.08, f: 7000, type: "highpass", delay, bus: "music" });
          }
        }
        this.nextTime += sixteenth;
        this.step++;
      }
    }, 25);
  }
}

export const audio = new AudioEngine();
