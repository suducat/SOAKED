import { CREW, GADGETS, GEAR, GEAR_IDS, gearBenefit, RULES as R, WEAPONS } from "./config.ts";
import type { Gear, Gadget, Weapon } from "./config.ts";
import { SKILL_PRICES, WEAPON_PRICES, skillBenefit, skillLevel, weaponBenefit, weaponLevel, type GrowthLevel, type SkillTrack } from "./growth.ts";
import type { Actor } from "./game.ts";

export type Offer = {
  id: string;
  type: "weapon" | "gear" | "gadget" | "skill" | "weapon-upgrade";
  name: string;
  cost: number;
  description: string;
  level?: number;
  from?: string;
};

export function gearLevel(a: Actor, id: Gear) {
  return a.gearLevels[id] ?? Number(a.gear.has(id));
}

export function purchaseOffer(a: Actor, type: Offer["type"], id: string): Offer | undefined {
  if (type === "weapon" && Object.hasOwn(WEAPONS, id)) {
    const weapon = WEAPONS[id as Weapon];
    if (!a.ownedWeapons.has(id as Weapon)) return { id, type, level: 1, name: weapon.name, cost: weapon.cost, description: weapon.role };
  }
  if (type === "skill" && a.crew && (id === "active" || id === "passive")) {
    const track: SkillTrack = id;
    const current = skillLevel(a, a.crew, track);
    if (current < 3) {
      const level = (current + 1) as GrowthLevel;
      return { id, type, level, name: CREW[a.crew][track], cost: SKILL_PRICES[current - 1],
        from: skillBenefit(a.crew, track, current), description: skillBenefit(a.crew, track, level) };
    }
  }
  if (type === "weapon-upgrade" && Object.hasOwn(WEAPONS, id) && a.ownedWeapons.has(id as Weapon)) {
    const weapon = id as Weapon;
    const current = weaponLevel(a, weapon);
    if (current < 3) {
      const level = (current + 1) as GrowthLevel;
      return { id, type, level, name: WEAPONS[weapon].name, cost: WEAPON_PRICES[current - 1],
        from: weaponBenefit(weapon, current), description: weaponBenefit(weapon, level) };
    }
  }
  if (type === "gear" && Object.hasOwn(GEAR, id)) {
    const gear = id as Gear;
    const level = gearLevel(a, gear) + 1;
    const item = GEAR[gear];
    if (level <= item.prices.length) return { id, type, level, name: item.name, cost: item.prices[level - 1], from: level > 1 ? gearBenefit(gear, level - 1) : undefined, description: gearBenefit(gear, level) };
  }
  if (type === "gadget" && Object.hasOwn(GADGETS, id) &&
      (a.gadget !== id || a.uses < GADGETS[id as Gadget].uses)) return { id, type, ...GADGETS[id as Gadget] };
}

export function availableOffers(a: Actor) {
  return [
    ...Object.keys(WEAPONS).map(id => purchaseOffer(a, "weapon", id)),
    ...Array.from(a.ownedWeapons, id => purchaseOffer(a, "weapon-upgrade", id)),
    purchaseOffer(a, "skill", "active"), purchaseOffer(a, "skill", "passive"),
    ...GEAR_IDS.map(id => purchaseOffer(a, "gear", id)),
    ...Object.keys(GADGETS).map(id => purchaseOffer(a, "gadget", id)),
  ].filter((offer): offer is Offer => offer !== undefined);
}

export const offerKey = (offer: Offer) => `${offer.type}:${offer.id}:${offer.level ?? 0}`;

export function unavailable(a: Actor, o: Offer) {
  const current = purchaseOffer(a, o.type, o.id);
  if (!current || current.level !== o.level) return "商品已变更";
  return a.coins < current.cost ? "水花币不足" : "";
}

export class Shop {
  round = 0;
  canRefresh = false;
  phase: "play" | "buy" | "ready" = "play";
  remaining = 0;
  cards: (Offer | undefined)[] = [];
  private readonly random: () => number;
  constructor(random: () => number) {
    this.random = random;
  }

  open(a: Actor) {
    this.round++;
    this.canRefresh = true;
    this.phase = "buy";
    this.remaining = R.shopDuration;
    this.deal(a);
  }
  refresh(a: Actor) {
    if (this.phase !== "buy" || !this.canRefresh) return false;
    this.canRefresh = false;
    this.deal(a, this.cards);
    return true;
  }
  private deal(a: Actor, previous: (Offer | undefined)[] = []) {
    this.cards = [];
    for (let i = 0; i < 3; i++) this.replace(i, a, previous);
  }
  replace(index: number, a: Actor, excluded: (Offer | undefined)[] = []) {
    const others = this.cards.filter((card, slot) => card && slot !== index);
    const pool = availableOffers(a).filter(offer => !others.some(card => card?.id === offer.id));
    const category = pool.filter(o => index === 0 ? o.type === "skill" :
      index === 1 ? o.type === "weapon" || o.type === "weapon-upgrade" : true);
    const choices = category.length ? category : pool;
    const previous = [this.cards[index], ...excluded];
    const fresh = choices.filter(o => !previous.some(p => p?.id === o.id && p.level === o.level));
    const eligible = fresh.length ? fresh : choices;
    const weight = (o: Offer) => (o.cost <= a.coins ? 3 : 1) *
      (o.type === "weapon-upgrade" && o.id === a.weapon ? 2 : o.type === "gadget" ? 3 : 1);
    let roll = this.random() * eligible.reduce((sum, o) => sum + weight(o), 0);
    this.cards[index] = eligible.find(o => (roll -= weight(o)) < 0) ?? eligible.at(-1);
  }
  ready() {
    if (this.phase !== "buy") return;
    this.phase = "ready";
    this.remaining = R.shopReady;
  }
  advance(seconds: number) {
    if (this.phase === "play") return;
    this.remaining -= seconds;
    if (this.remaining > 0) return;
    if (this.phase === "buy") this.ready();
    else this.phase = "play";
  }
}
