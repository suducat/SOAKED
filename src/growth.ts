import { CREW, WEAPONS, type CrewId, type Weapon } from "./config.ts";

export type SkillTrack = "active" | "passive";
export type GrowthLevel = 1 | 2 | 3;
export const SKILL_PRICES = [20, 35] as const;
export const WEAPON_PRICES = [25, 40] as const;

const tiers = <Base extends object, Active extends object, Passive extends object>(
  base: Base, active: readonly Active[], passive: readonly Passive[],
): (Omit<Base, keyof Active | keyof Passive> & Active & Passive)[][] =>
  active.map(a => passive.map(p => ({ ...base, ...a, ...p })));

const skills = {
  steam: tiers(CREW.steam,
    [{ cooldown: 13, heal: 20, allyHeal: 30 }, { cooldown: 12, heal: 24, allyHeal: 34 }, { cooldown: 11, heal: 28, allyHeal: 38 }],
    [{ recovery: 30 }, { recovery: 35 }, { recovery: 40 }]),
  rush: tiers(CREW.rush,
    [{ cooldown: 8, wet: 30 }, { cooldown: 7.5, wet: 34 }, { cooldown: 7, wet: 38 }],
    [{ speed: 1.13, speedTime: 1.05 }, { speed: 1.19, speedTime: 1.2 }, { speed: 1.25, speedTime: 1.35 }]),
  pulse: tiers(CREW.pulse,
    [{ cooldown: 15, reach: 7.4 }, { cooldown: 13.5, reach: 8 }, { cooldown: 12, reach: 8.6 }],
    [{ shield: 20 }, { shield: 25 }, { shield: 30 }]),
  finn: tiers(CREW.finn,
    [{ cooldown: 13.5, radius: 10.5, refill: .3 }, { cooldown: 12.5, radius: 11, refill: .4 }, { cooldown: 11.5, radius: 11.5, refill: .5 }],
    [{ waterSpeed: 1.35, waterCooldown: 5 }, { waterSpeed: 1.42, waterCooldown: 4.5 }, { waterSpeed: 1.5, waterCooldown: 4 }]),
  snowball: tiers(CREW.snowball,
    [{ cooldown: 17, duration: 8 }, { cooldown: 16, duration: 9 }, { cooldown: 15, duration: 10 }],
    [{ chargeRate: 7 }, { chargeRate: 8 }, { chargeRate: 9 }]),
  shadow: tiers(CREW.shadow,
    [{ cooldown: 16, duration: 5 }, { cooldown: 14.5, duration: 5.5 }, { cooldown: 13, duration: 6 }],
    [{ reviveAfter: 20 }, { reviveAfter: 18 }, { reviveAfter: 16 }]),
  overclock: tiers(CREW.overclock,
    [{ cooldown: 24, duration: 5 }, { cooldown: 22, duration: 5.5 }, { cooldown: 20, duration: 6 }],
    [{ recharge: 5 }, { recharge: 4.5 }, { recharge: 4 }]),
};

type SkillLevels = { active: GrowthLevel; passive: GrowthLevel };
type CrewGrowth = { skillLevels?: Partial<Record<CrewId, SkillLevels>> };
export const skillLevel = (a: CrewGrowth, id: CrewId, track: SkillTrack) => a.skillLevels?.[id]?.[track] ?? 1;
export function skillAt<K extends CrewId>(id: K, active: GrowthLevel = 1, passive: GrowthLevel = 1) {
  return skills[id][active - 1][passive - 1] as (typeof skills)[K][number][number];
}
export function crewStats<K extends CrewId>(a: CrewGrowth, id: K) {
  return skillAt(id, skillLevel(a, id, "active"), skillLevel(a, id, "passive"));
}

type WeaponStats = Omit<(typeof WEAPONS)[Weapon], "wet" | "capacity" | "fill"> & {
  wet: number;
  capacity: number;
  fill: number;
  fillMultiplier: number;
};
const multipliers = [[1, 1, 1], [1.07, 1.12, 1.1], [1.15, 1.25, 1.2]];
const weapons = Object.fromEntries(Object.entries(WEAPONS).map(([id, w]) => [
  id, multipliers.map(([wet, capacity, fill]) => ({
    ...w, wet: w.wet * wet, capacity: Math.round(w.capacity * capacity), fill: w.fill * fill, fillMultiplier: fill,
  })),
])) as Record<Weapon, WeaponStats[]>;
type WeaponGrowth = { weapon: Weapon; weaponLevels?: Partial<Record<Weapon, GrowthLevel>> };
export const weaponLevel = (a: WeaponGrowth, id = a.weapon) => a.weaponLevels?.[id] ?? 1;
export const weaponAt = (id: Weapon, level: GrowthLevel) => weapons[id][level - 1];
export const weaponStats = (a: WeaponGrowth, id = a.weapon) => weaponAt(id, weaponLevel(a, id));

const neat = (n: number) => Math.round(n * 100) / 100;
export function weaponBenefit(id: Weapon, level: GrowthLevel) {
  const w = weaponAt(id, level);
  return `湿透 ${neat(w.wet)} · 弹容 ${w.capacity} · 装水 ${neat(w.fill)}/秒`;
}

export function skillBenefit(id: CrewId, track: SkillTrack, level: GrowthLevel) {
  const active = track === "active";
  const levels = [active ? level : 1, active ? 1 : level] as const;
  const cooldown = `冷却 ${skillAt(id, ...levels).cooldown} 秒 · `;
  switch (id) {
    case "steam": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `自身恢复 ${s.heal} · 队友恢复 ${s.allyHeal}` : `使对手出局后恢复 ${s.recovery}`;
    }
    case "rush": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `湿透 ${s.wet}` : `受击移速 ×${s.speed} · 持续 ${s.speedTime} 秒`;
    }
    case "pulse": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `射程 ${s.reach}` : `爆发护盾 ${s.shield}`;
    }
    case "finn": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `射程 ${s.radius} · 补水 ${neat(s.refill * 100)}%` : `水域移速 ×${s.waterSpeed} · 冷却 ${s.waterCooldown} 秒`;
    }
    case "snowball": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `风暴持续 ${s.duration} 秒` : `奔跑每秒充能 ${s.chargeRate}`;
    }
    case "shadow": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `影遁持续 ${s.duration} 秒` : `即时回场准备 ${s.reviveAfter} 秒`;
    }
    case "overclock": {
      const s = skillAt(id, ...levels);
      return active ? cooldown + `超载持续 ${s.duration} 秒` : `腕表充能间隔 ${s.recharge} 秒`;
    }
  }
}
