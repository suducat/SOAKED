import type { Actor } from "./game.ts";

export const HIGHLIGHT_RULES = {
  chainWindow: 5, unstoppable: 5,
  instantWindow: 1.1, instantWet: 80,
  lastDropWet: 85, lastDropWindow: 5,
  speed: 12.4, guardianRange: 10, guardianWindow: 5,
  tidalWindow: 5, tidalTank: 20, tankMaster: 60,
  survivorTime: 45, survivorTank: 8, survivorWet: 35,
  assistWindow: 14, assists: 3,
  comebackTime: 15, cooldown: 25,
} as const;
export const HIGHLIGHTS = {
  double: { title: "DOUBLE SPLASH", coins: 7, priority: 70 },
  triple: { title: "TRIPLE SPLASH", coins: 12, priority: 90 },
  quad: { title: "QUAD SPLASH", coins: 18, priority: 130 },
  unstoppable: { title: "UNSTOPPABLE", coins: 10, priority: 120 },
  instant: { title: "INSTANT SOAK", coins: 5, priority: 80 },
  lastDrop: { title: "LAST DROP", coins: 5, priority: 65 },
  speed: { title: "SPEED SPLASH", coins: 5, priority: 50 },
  guardian: { title: "TANK GUARDIAN", coins: 5, priority: 85 },
  tidal: { title: "TIDAL RUSH", coins: 5, priority: 60 },
  master: { title: "TANK MASTER", coins: 8, priority: 105 },
  survivor: { title: "SURVIVOR", coins: 5, priority: 40 },
  team: { title: "TEAM PLAYER", coins: 5, priority: 66 },
  comeback: { title: "COMEBACK", coins: 5, priority: 140 },
} as const;
export type Highlight = keyof typeof HIGHLIGHTS;
type Sample = { at: number; value: number; owner?: number };
type Life = {
  chain: Sample[]; assists: Sample[]; goals: Sample[]; received: Sample[];
  lastHighlight: Map<Highlight, number>; awarded: Set<Highlight>;
  tags: number; wet: number; tank: number; lastGoal: number;
};
const rules = HIGHLIGHT_RULES;
function add(samples: Sample[], time: number, seconds: number, value = 1, owner?: number) {
  while (samples.length && time - samples[0].at > seconds) samples.shift();
  samples.push({ at: time, value, owner });
}

export class MatchHighlights {
  private states = new Map<number, Life>();
  private life(a: Actor) {
    let life = this.states.get(a.id);
    if (!life) {
      life = { chain: [], assists: [], goals: [], received: [], lastHighlight: new Map(), awarded: new Set(), tags: 0, wet: 0, tank: 0, lastGoal: -Infinity };
      this.states.set(a.id, life);
    }
    return life;
  }
  private readonly award: (a: Actor, highlights: Highlight[]) => void;
  constructor(award: (a: Actor, highlights: Highlight[]) => void) {
    this.award = award;
  }

  hit(a: Actor, target: Actor, effective: number, time: number) {
    if (effective <= 0) return;
    if (!a.out) this.life(a).wet += effective;
    add(this.life(target).received, time, rules.instantWindow, effective, a.id);
  }

  knockout(a: Actor, target: Actor, time: number, defending: boolean, surge: boolean) {
    if (a.out) return;
    const life = this.life(a);
    const victim = this.life(target);
    const candidates: Highlight[] = [];
    add(life.chain, time, rules.chainWindow);
    a.stats.bestStreak = Math.max(a.stats.bestStreak, life.chain.length);
    const chain = ([undefined, undefined, "double", "triple", "quad"] as const)[life.chain.length];
    if (chain) candidates.push(chain);
    if (++life.tags === rules.unstoppable) candidates.push("unstoppable");
    if (victim.received.every(hit => hit.owner === a.id) &&
        victim.received.reduce((total, hit) => total + hit.value, 0) >= rules.instantWet) candidates.push("instant");
    if (a.wet >= rules.lastDropWet && time - (a.contributions.get(target.id) ?? -Infinity) <= rules.lastDropWindow)
      candidates.push("lastDrop");
    if (Math.hypot(a.vx, a.vz) >= rules.speed &&
        (surge || a.slide || a.boost || a.burstUntil > time || a.skill.swift > time || a.skill.inWater ||
          a.skill.veilUntil > time || a.clockwork?.action === "run"))
      candidates.push("speed");
    if (defending && time - victim.lastGoal <= rules.guardianWindow) candidates.push("guardian");
    this.submit(a, life, time, candidates);
  }

  assist(a: Actor, time: number) {
    if (a.out) return;
    const life = this.life(a);
    add(life.assists, time, rules.assistWindow);
    if (life.assists.length < rules.assists) return;
    life.assists.length = 0;
    this.submit(a, life, time, ["team"]);
  }

  death(a: Actor) {
    const life = this.life(a);
    this.states.delete(a.id);
    // Keep cooldowns across lives, while all progress for a single life resets.
    this.life(a).lastHighlight = life.lastHighlight;
  }

  goal(a: Actor, time: number, amount: number, comeback: boolean) {
    if (a.out) return;
    const life = this.life(a);
    life.lastGoal = time;
    const previous = life.tank;
    life.tank += amount;
    add(life.goals, time, rules.tidalWindow, amount);
    const candidates: Highlight[] = [];
    if (life.goals.reduce((total, hit) => total + hit.value, 0) >= rules.tidalTank) {
      candidates.push("tidal");
      life.goals.length = 0;
    }
    if (previous < rules.tankMaster && life.tank >= rules.tankMaster) candidates.push("master");
    if (comeback) candidates.push("comeback");
    this.submit(a, life, time, candidates);
  }

  survival(a: Actor, time: number) {
    if (time - a.skill.aliveSince < rules.survivorTime) return;
    const life = this.life(a);
    if (!life.awarded.has("survivor") && (life.tags || life.wet >= rules.survivorWet || life.tank >= rules.survivorTank))
      this.submit(a, life, time, ["survivor"]);
  }

  private submit(a: Actor, life: Life, time: number, candidates: Highlight[]) {
    const valid = candidates.filter(key => {
      if (key === "double" || key === "triple" || key === "quad") return true;
      if (key === "survivor" || key === "unstoppable" || key === "master") {
        if (life.awarded.has(key)) return false;
        life.awarded.add(key);
      } else {
        if (time - (life.lastHighlight.get(key) ?? -Infinity) < rules.cooldown) return false;
        life.lastHighlight.set(key, time);
      }
      return true;
    });
    if (valid.length) this.award(a, valid.sort((left, right) => HIGHLIGHTS[right].priority - HIGHLIGHTS[left].priority));
  }
}
