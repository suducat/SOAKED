import { GADGETS, GEAR, RULES as R, WEAPONS } from "./config.ts";
import type { Gear, Gadget } from "./config.ts";
import type { Actor } from "./game.ts";

export type Offer = {
  id: string;
  type: "weapon" | "gear" | "gadget";
  name: string;
  cost: number;
  description: string;
};

export const offers: Offer[] = [
  ...Object.entries(WEAPONS).map(([id, w]) => ({
    id,
    type: "weapon" as const,
    name: w.name,
    cost: w.cost,
    description: w.role,
  })),
  ...Object.entries(GEAR).map(([id, g]) => ({
    id,
    type: "gear" as const,
    ...g,
  })),
  ...Object.entries(GADGETS).map(([id, g]) => ({
    id,
    type: "gadget" as const,
    ...g,
  })),
];

export function unavailable(a: Actor, o: Offer) {
  if (o.type === "gear" && a.gear.has(o.id as Gear)) return "已装备";
  if (o.type === "weapon" && a.weapon === o.id) return "已装备";
  if (
    o.type === "gadget" &&
    a.gadget === o.id &&
    a.uses >= GADGETS[o.id as Gadget].uses
  )
    return "道具已满";
  return a.coins < o.cost ? "水花币不足" : "";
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
    this.cards = [];
    for (let i = 0; i < 3; i++) this.replace(i, a);
  }
  refresh(a: Actor) {
    if (this.phase !== "buy" || !this.canRefresh) return false;
    this.canRefresh = false;
    const previous = this.cards;
    this.cards = [];
    for (let i = 0; i < 3; i++) this.replace(i, a, previous);
    return true;
  }
  replace(index: number, a: Actor, excluded: (Offer | undefined)[] = []) {
    const needsWeapon = !this.cards.some(
      (o, slot) => slot !== index && o?.type === "weapon",
    );
    const current = this.cards[index];
    const pool = offers.filter(
      (o) =>
        needsWeapon === (o.type === "weapon") &&
        !this.cards.some((card, slot) => slot !== index && card === o) &&
        !(o.type === "gear" && a.gear.has(o.id as Gear)) &&
        !(o.type === "weapon" && a.weapon === o.id),
    );
    const fresh = pool.filter(
      (offer) => offer !== current && !excluded.includes(offer),
    );
    const eligible = fresh.length ? fresh : pool;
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
