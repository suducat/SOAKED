import { GADGETS, GEAR, GEAR_IDS, gearBenefit, RULES as R, WEAPONS } from "./config.ts";
import type { Gear, Gadget, Weapon } from "./config.ts";
import type { Actor } from "./game.ts";

export type Offer = {
  id: string;
  type: "weapon" | "gear" | "gadget";
  name: string;
  cost: number;
  description: string;
  level?: number;
};

export function gearLevel(a: Actor, id: Gear) {
  return a.gearLevels[id] ?? Number(a.gear.has(id));
}

export function purchaseOffer(a: Actor, type: Offer["type"], id: string): Offer | undefined {
  if (type === "weapon" && Object.hasOwn(WEAPONS, id)) {
    const weapon = WEAPONS[id as Weapon];
    if (!a.ownedWeapons.has(id as Weapon)) return { id, type, name: weapon.name, cost: weapon.cost, description: weapon.role };
  }
  if (type === "gear" && Object.hasOwn(GEAR, id)) {
    const gear = id as Gear;
    const level = gearLevel(a, gear) + 1;
    const item = GEAR[gear];
    if (level <= item.prices.length) return { id, type, level, name: item.name, cost: item.prices[level - 1], description: gearBenefit(gear, level) };
  }
  if (type === "gadget" && Object.hasOwn(GADGETS, id) &&
      (a.gadget !== id || a.uses < GADGETS[id as Gadget].uses)) return { id, type, ...GADGETS[id as Gadget] };
}

export function availableOffers(a: Actor) {
  return [
    ...Object.keys(WEAPONS).map(id => purchaseOffer(a, "weapon", id)),
    ...GEAR_IDS.map(id => purchaseOffer(a, "gear", id)),
    ...Object.keys(GADGETS).map(id => purchaseOffer(a, "gadget", id)),
  ].filter((offer): offer is Offer => offer !== undefined);
}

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
    const weapons = pool.filter(o => o.type === "weapon" && o.cost <= a.coins);
    const reserveWeapon = weapons.length > 0 && !others.some(o => o?.type === "weapon" && o.cost <= a.coins);
    const otherItems = pool.filter(o => o.type !== "weapon");
    const candidates = reserveWeapon ? weapons : otherItems.some(o => o.cost <= a.coins) ? otherItems : pool;
    const affordable = candidates.filter(o => o.cost <= a.coins);
    const choices = affordable.length ? affordable : candidates;
    const previous = [this.cards[index], ...excluded];
    const fresh = choices.filter(o => !previous.some(p => p?.id === o.id && p.level === o.level));
    const eligible = fresh.length ? fresh : choices;
    this.cards[index] = eligible[Math.floor(this.random() * eligible.length)];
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
