import type { CrewId } from "./config.ts";
import type { Event } from "./game.ts";
import { RULES, type Point } from "./config.ts";

// Render short water textures once and reuse their buffers across voices.
const melody = [392, 0, 494, 587, 0, 494, 440, 0, 370, 440, 0, 554, 494, 0, 440, 0];
type Texture = "mist" | "wash" | "bubbles";
function waterSample(ctx: AudioContext, texture: Texture) {
  const rate = ctx.sampleRate;
  const b = ctx.createBuffer(1, Math.ceil(rate * 1.7), rate);
  const samples = b.getChannelData(0);
  const bubbleDecay = Math.exp(-145 / rate);
  let low = 0,
    slow = 0,
    phase = 0,
    decay = 0,
    frequency = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = 2 * Math.random() - 1;
    low += (white - low) * 0.26;
    slow += (low - slow) * 0.08;
    if (texture === "mist") samples[i] = white * 0.54 + low * 0.46;
    else if (texture === "wash") samples[i] = low * 1.34 + slow * 1.8;
    else {
      // Each tiny air pocket resonates briefly at a different size and pressure.
      if (Math.random() < 37 / rate) {
        decay = 1;
        phase = 0;
        frequency = 330 + Math.random() ** 2 * 1700;
      }
      phase += (2 * Math.PI * frequency * (1.34 - 0.34 * decay)) / rate;
      decay *= bubbleDecay;
      samples[i] = Math.sin(phase) * decay * 0.78 + low * 0.21;
    }
  }
  return b;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private samples: Partial<Record<Texture, AudioBuffer>> = {};
  private lastHit = -10;
  private streak = 0;
  private lastAmbient = -10;
  private lastScore = -10;
  private lastMenu = -10;
  private pressure?: {
    source: AudioBufferSourceNode;
    gain: GainNode;
    filter: BiquadFilterNode;
  };
  musicVolume = .28;
  private musicStep = 0;
  private nextNote = 0;
  private musicScene = "";
  music(scene: "lobby" | "final" | "") {
    const ctx = this.ctx;
    if (scene !== this.musicScene) {
      this.musicScene = scene;
      this.musicStep = 0;
      this.nextNote = 0;
    }
    if (!scene || !ctx || ctx.state !== "running" || !this.musicVolume || !this.level) return;
    const now = ctx.currentTime;
    if (this.nextNote > now + .12) return;
    const beat = scene === "final" ? .22 : .32;
    const at = Math.max(now, this.nextNote);
    const i = this.musicStep++ % 16;

    const volume = this.musicVolume * (now - Math.max(this.lastHit, this.lastScore) < .4 ? .4 : 1);
    if (melody[i]) this.drop(melody[i], melody[i], beat * .86, volume * .16, at - now, true);
    if (i % 4 === 0) {
      const bass = i < 8 ? 196 : 185;
      this.drop(bass, bass, beat * 1.5, volume * .21, at - now, true);
    }
    if (scene === "final" && i % 2 === 0) this.drop(105, 62, .07, volume * .14, at - now);
    this.nextNote = at + beat;
  }
  private level = 0.55;
  get volume() {
    return this.level;
  }
  set volume(value: number) {
    this.level = Math.max(0, Math.min(1, value));
    if (this.bus && this.ctx)
      this.bus.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.012);
  }
  init() {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        const limiter = this.ctx.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.ratio.value = 4;
        this.bus = this.ctx.createGain();
        this.bus.gain.value = this.level;
        this.bus.connect(limiter);
        limiter.connect(this.ctx.destination);
        for (const name of ["mist", "wash", "bubbles"] as const)
          this.samples[name] = waterSample(this.ctx, name);
      }
      if (this.ctx.state === "suspended")
        void this.ctx.resume().catch(() => {});
    } catch {
      /* Silent mode on browsers without audio support. */
    }
  }

  private spray(
    texture: Texture,
    duration: number,
    level: number,
    from: number,
    to: number,
    delay = 0,
    attack = 0.007,
  ) {
    const ctx = this.ctx,
      sample = this.samples[texture];
    if (!ctx || !this.bus || !this.level || !sample) return;
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = sample;
    source.playbackRate.value = 0.91 + Math.random() * 0.18;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.62;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter).connect(gain).connect(this.bus);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(t, Math.random() * 0.7);
    source.stop(t + duration + 0.01);
  }
  private drop(
    f: number,
    end: number,
    duration: number,
    level: number,
    delay = 0,
    tuned = false,
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.bus || !this.level) return;
    const t = ctx.currentTime + delay,
      o = ctx.createOscillator(),
      g = ctx.createGain();
    const variation = tuned ? 1 : 0.965 + Math.random() * 0.07;
    o.frequency.setValueAtTime(f * variation, t);
    o.frequency.exponentialRampToValueAtTime(end * variation, t + duration);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.bus);
    o.onended = () => {
      o.disconnect();
      g.disconnect();
    };
    o.start(t);
    o.stop(t + duration + 0.01);
  }
  menu(action: "move" | "select" = "select") {
    const now = this.ctx?.currentTime ?? 0;
    if (action === "move" && now - this.lastMenu < 0.08) return;
    this.lastMenu = now;
    this.spray("bubbles", 0.085, 0.21, 2600, 950);
    this.drop(action === "select" ? 530 : 790, 1030, 0.063, 0.08);
    if (action === "select") this.drop(710, 1170, 0.09, 0.074, 0.045);
  }
  trigger() {
    this.drop(490, 260, 0.035, 0.10);
  }
  charge(amount: number) {
    const ctx = this.ctx;
    if (!ctx || !this.bus || !this.samples.wash) return;
    if (amount <= 0 || this.level === 0) {
      if (this.pressure) {
        const { source, gain } = this.pressure;
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.009);
        source.stop(ctx.currentTime + 0.045);
        this.pressure = undefined;
      }
      return;
    }
    if (!this.pressure) {
      const source = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      source.buffer = this.samples.wash;
      source.loop = true;
      filter.type = "bandpass";
      filter.Q.value = 0.95;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.bus);
      source.onended = () => {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
      source.start();
      this.pressure = { source, filter, gain };
    }
    const progress = Math.min(1, amount / RULES.chargeMax);
    this.pressure.filter.frequency.setTargetAtTime(
      340 + progress ** 2 * 2000,
      ctx.currentTime,
      0.035,
    );
    this.pressure.gain.gain.setTargetAtTime(
      0.15 + progress * 0.18,
      ctx.currentTime,
      0.035,
    );
  }
  event(e: Event, listener?: Point & { id?: number }, crew?: CrewId) {
    const ctx = this.ctx;
    if (!ctx || !this.level) return;
    const now = ctx.currentTime;
    const localId = listener?.id ?? 0;
    const local = e.owner === localId || e.target === localId;
    let v = 1;
    if (!local && e.kind !== "finish" && !e.kind.startsWith("supply-")) {
      if (
        !listener ||
        (e.kind !== "shot" &&
          e.kind !== "beam" &&
          e.kind !== "bucket" &&
          e.kind !== "burst" &&
          !e.kind.startsWith("skill-"))
      )
        return;
      const distance = Math.hypot(e.x - listener.x, e.z - listener.z);
      if (distance > 12 || now - this.lastAmbient < 0.105) return;
      v = 0.27 * (1 - distance / 14);
      this.lastAmbient = now;
    }
    switch (e.kind) {
      case "supply-drop":
      case "supply-secured":
        this.drop(460, 700, .13, .18);
        this.drop(690, 900, .16, .13, .08);
        this.spray("bubbles", .21, .14, 2100, 4200);
        break;
      case "highlight":
        this.drop(520, 880, 0.14, 0.19);
        this.spray("wash", 0.16, 0.21, 1500, 3600);
        break;
      case "skill-steam":
      case "steam-heal":
        this.spray("mist", 0.48, 0.57, 5500, 1550);
        this.drop(210, 380, 0.19, 0.22);
        break;
      case "skill-rush":
      case "rush-swift":
        this.spray("wash", 0.23, 0.54, 2100, 5900);
        this.drop(360, 940, 0.13, 0.15);
        break;
      case "skill-pulse":
        this.spray("wash", 0.35, 0.48, 6200, 1560);
        this.drop(350, 86, 0.33, 0.25);
        this.drop(780, 255, 0.19, 0.18, 0.044);
        break;
      case "skill-finn":
      case "finn-water":
        this.spray("wash", 0.58, 0.8, 5300, 620);
        this.drop(130, 66, 0.29, 0.36);
        break;
      case "skill-snowball":
        this.spray("mist", 0.61, 0.54, 7200, 2280);
        this.drop(674, 403, 0.2, 0.14);
        break;
      case "skill-shadow":
      case "shadow-return":
      case "shadow-reveal":
        this.spray("mist", 0.36, 0.49, 3200, 880);
        this.drop(210, 420, 0.22, 0.18);
        this.drop(510, 630, 0.18, 0.11, 0.08);
        break;
      case "stun":
        this.spray("wash", 0.2, 0.61, 5100, 1700);
        this.drop(355, 130, 0.2, 0.17);
        break;
      case "shield":
      case "shield-break":
        this.drop(
          e.kind === "shield" ? 410 : 880,
          e.kind === "shield" ? 910 : 330,
          0.23,
          0.22,
        );
        break;
      case "skill-ready":
      case "skill-refresh":
        this.drop(590, 850, 0.15, 0.17);
        if (e.kind === "skill-refresh") this.drop(810, 1170, 0.21, 0.19, 0.085);
        break;
      case "beam":
      case "shot":
        if (e.owner === localId) this.charge(0);
        if (e.weapon === "electric" || e.weapon === "hose") {
          this.spray("wash", 0.18, v * 0.57, 3900, 1500, 0, 0.012);
          this.spray("mist", 0.11, v * 0.17, 4100, 2300);
        } else if (e.weapon === "charge") {
          this.spray("wash", e.value ?? 0.4, v * 1.2, 6200, 680);
          this.drop(190, 55, 0.23, v * 0.24);
          this.spray("bubbles", 0.25, v * 0.48, 3800, 1250, 0.055);
        } else {
          this.spray("wash", 0.165, v * 0.85, 5700, 800);
          this.drop(320, 79, 0.096, v * 0.19);
          this.spray("mist", 0.12, v * 0.25, 5300, 2100, 0.024);
        }
        break;
      case "burst":
        this.spray("bubbles", 0.37, v * 0.76, 5800, 1630);
        this.drop(255, 61, 0.16, v * 0.22);
        this.spray("mist", 0.24, v * 0.52, 7200, 2800, 0.046);
        break;
      case "bucket":
        this.spray("wash", 0.44, v * 1.15, 6200, 900, 0, 0.025);
        this.drop(140, 55, 0.22, v * 0.19);
        this.spray("bubbles", 0.31, v * 0.61, 4100, 750, 0.085);
        break;
      case "hit":
        if (e.owner === localId) {
          this.streak =
            now - this.lastHit < 0.78 ? Math.min(5, this.streak + 1) : 0;
          this.lastHit = now;
          const f = 530 + this.streak * 81;
          this.drop(f, f * 1.58, 0.077, 0.15);
          this.spray("bubbles", 0.122, 0.44 + this.streak * 0.038, 3300, 1400);
          if (this.streak >= 2)
            this.drop(f * 1.45, f * 1.63, 0.065, 0.072, 0.025);
        } else {
          this.drop(208, 76, 0.13, 0.18);
          this.spray("wash", 0.16, 0.78, 4400, 720);
        }
        break;
      case "splash":
        this.spray("mist", .09, .19, 3300, 740);
        break;
      case "goal":
        if (now - this.lastScore < 0.15) break;
        this.lastScore = now;
        this.spray("bubbles", 0.22, 0.38, 3300, 1100);
        this.drop(174, 112, .18, .26);
        this.drop(745, 990, 0.16, 0.14, 0.075);
        break;
      case "flag":
        this.spray("wash", 0.46, 0.98, 5300, 540);
        this.spray("bubbles", 0.36, 0.58, 3100, 750, 0.065);
        const tones = crew
          ? {
              steam: [350, 520, 710],
              rush: [660, 900, 1170],
              pulse: [470, 630, 830],
              finn: [310, 480, 860],
              snowball: [260, 390, 660],
              shadow: [310, 575, 770],
              overclock: [440, 660, 990],
            }[crew]
          : [520, 690, 880];
        tones.forEach((f, i) => this.drop(f, f * 1.18, 0.14, 0.13, 0.065 * i));
        break;
      case "purchase":
        this.spray("mist", 0.07, 0.21, 5700, 1300);
        this.drop(550, 790, 0.1, 0.13);
        this.drop(825, 1030, 0.13, 0.105, 0.065);
        break;
      case "swap":
        this.spray("mist", 0.095, 0.38, 2500, 730);
        this.spray("bubbles", 0.16, 0.5, 1500, 3000, 0.085);
        this.drop(185, 255, 0.07, 0.11, 0.12);
        break;
      case "fill-start":
      case "fill":
        this.spray("wash", 0.3, 0.43, 1800, 800, 0, 0.05);
        this.spray("bubbles", 0.23, 0.4, 3500, 1450, 0.04);
        break;
      case "fill-end":
        this.spray("bubbles", 0.23, 0.67, 3700, 1500);
        this.drop(367, 490, 0.13, 0.14);
        this.drop(550, 735, 0.17, 0.11, 0.08);
        break;
      case "slide":
        this.spray("mist", 0.39, 0.45, 6800, 900, 0, 0.025);
        this.spray("wash", 0.27, 0.58, 2900, 630, 0.045);
        break;
      case "boost":
        this.spray("wash", 0.23, 0.54, 2600, 900);
        this.drop(170, 490, 0.16, 0.18);
        this.spray("mist", 0.38, 0.5, 1300, 7500, 0, 0.06);
        this.spray("bubbles", 0.21, 0.47, 1200, 2800, 0.135);
        break;

      case "empty":
        this.spray("mist", 0.052, 0.26, 1750, 560);
        break;
      case "charge-ready":
        this.drop(780, 1050, 0.12, 0.12);
        break;
      case "charge-full":
        this.drop(1070, 1280, 0.15, 0.14);
        break;
      case "charging":
        this.charge(0.01);
        break;
      case "soap":
      case "bubble":
      case "throw":
        this.spray("bubbles", 0.19, 0.48, 1600, 3400);
        break;
      case "return":
        this.drop(360, 660, 0.17, 0.12);
        break;
      case "momentum": {
        const voice = crew
          ? {
              steam: [120, 390, 760],
              rush: [260, 870, 1320],
              pulse: [290, 620, 1100],
              finn: [150, 490, 1000],
              snowball: [112, 300, 680],
              shadow: [152, 463, 807],
              overclock: [330, 660, 1210],
            }[crew]
          : [170, 540, 970];
        this.spray(
          crew === "steam" || crew === "snowball" ? "mist" : "wash",
          0.24,
          0.74,
          3460,
          6100,
        );
        this.drop(voice[0], voice[1], 0.18, 0.23);
        this.drop(voice[1], voice[2], 0.18, 0.15, 0.061);
        break;
      }
      case "finish":
        this.spray("wash", 0.31, 0.71, 2800, 7100);
        this.drop(170, 540, 0.23, 0.31);
        this.drop(390, 970, 0.25, 0.19, 0.06);
        break;
      case "surge":
        [392, 494, 587, 784].forEach((f, i) =>
          this.drop(f, f * 1.035, 0.3, 0.16, i * 0.105),
        );
        break;
    }
  }
}
