import type { Point, Team } from "./config.ts";

export const DIFFICULTY = {
  casual: { name: "休闲", code: "CASUAL", reaction: .55, aim: .30, decision: 1, plan: .66, dodge: 0, note: "适合新手 · 从容练习水具和走位" },
  competitive: { name: "竞技", code: "COMPETITIVE", reaction: .22, aim: .13, decision: .48, plan: .36, dodge: .58, note: "默认难度 · 会协防、走位和争夺补给" },
  extreme: { name: "极限", code: "EXTREME", reaction: .12, aim: .06, decision: .22, plan: .22, dodge: .9, note: "高难度警告 · 对手实力非常强劲" },
} as const;
export type Difficulty = keyof typeof DIFFICULTY;

export const SUPPLY = { x: 0, z: -1.9, time: 25, duration: 25, durability: 700, radius: 1.35, reward: 10, lastHit: 8 } as const;
export type Supply = Point & { durability: number; until: number; boost: [number, number] };

export function supplyBoost(economy: readonly [number, number]): [number, number] {
  const trailing: Team = economy[0] < economy[1] ? 0 : 1;
  const leading = economy[1 - trailing];
  const gap = (leading - economy[trailing]) / Math.max(1, leading);
  const boost: [number, number] = [0, 0];
  boost[trailing] = gap >= .3 ? .3 : gap >= .2 ? .2 : gap >= .1 ? .1 : 0;
  return boost;
}

export type Resistance = { load: number; last: number; stage: number };
export const newResistance = (): Resistance => ({ load: 0, last: -Infinity, stage: 0 });
const RESISTANCE_CAP = 180;
export function tankLoad(state: Resistance, time: number) {
  return state.load * (1 - Math.min(1, Math.max(0, time - state.last - 5) / 5));
}
export const tankStage = (load: number) => load >= 120 ? 2 : load >= 60 ? 1 : 0;
export const tankEfficiency = (load: number) => [1, .4, .15][tankStage(load)];
export function resist(state: Resistance, time: number, raw: number) {
  const load = tankLoad(state, time);
  const first = Math.min(raw, Math.max(0, 60 - load));
  const second = Math.min(raw - first, Math.max(0, 120 - Math.max(load, 60)));
  state.load = Math.min(RESISTANCE_CAP, load + raw);
  state.last = time;
  return first + second * .4 + (raw - first - second) * .15;
}
