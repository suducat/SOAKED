import { Shop, availableOffers, gearLevel, purchaseOffer, unavailable, type Offer } from "./shop.ts";
import {
  BASES,
  CREW,
  CREW_IDS,
  DRY_ZONES,
  ECONOMY,
  GADGETS,
  GEAR,
  HOSES,
  OBSTACLES,
  POOLS,
  PROMENADES,
  RULES as R,
  SOURCES,
  TANKS,
  WEAPONS,
  WEAPON_STATIONS,
  WALLS,
} from "./config.ts";
import type { CrewId, Gadget, Gear, Point, Team, Weapon } from "./config.ts";
import { insidePool } from "./pool.ts";
import { movePastWalls, wallContact } from "./arena-walls.ts";
import { routeStep } from "./bot-route.ts";

import { HIGHLIGHTS, HIGHLIGHT_RULES, MatchHighlights, type Highlight } from "./highlights.ts";

export interface Stats {
  goal: number;
  shots: number;
  hits: number;
  tags: number;
  deaths: number;
  bestStreak: number;
  earned: number;
  spent: number;
  highlights: Partial<Record<Highlight, number>>;
  assists: number;
  support: number;
  used: number;
  refilled: number;
}
export interface CrewState {
  ready: number;
  stun: number;
  shield: number;
  swift: number;
  markedBy: number;
  markUntil: number;
  inWater: boolean;
  waterContact: boolean;
  waterReady: number;
  frost: number;
  action: number;
  veilUntil: number;
  aliveSince: number;
}
type TimeAction = "return" | "refill" | "shoot" | "charge" | "slide" | "run";
type TimeNode = Point & { until: number; wet: number; weapon: Weapon; clips: number[]; clip: number; pack: number };
export type Clockwork = {
  energy: number; run: number; action?: TimeAction; until: number; node?: TimeNode;
  recent?: TimeAction; feedbackUntil: number;
};
const newClockwork = (): Clockwork => ({ energy: 0, run: 0, until: 0, feedbackUntil: 0 });
const newCrewState = (): CrewState => ({
  ready: 0,
  stun: 0,
  shield: 0,
  swift: 0,
  markedBy: -1,
  markUntil: 0,
  inWater: false,
  waterContact: false,
  waterReady: 0,
  frost: 0,
  action: 0,
  veilUntil: 0,
  aliveSince: 0,
});
export interface Actor extends Point {
  crew: CrewId | null;
  clockwork?: Clockwork;
  skill: CrewState;
  id: number;
  team: Team;
  name: string;
  angle: number;
  vx: number;
  vz: number;
  weapon: Weapon;
  clips: number[];
  clip: number;
  wet: number;
  lastHit: number;
  momentum: number;
  momentumUntil: number;
  burstUntil: number;
  slowUntil: number;
  out: number;
  protectedUntil: number;
  gear: Set<Gear>;
  gearLevels: Partial<Record<Gear, number>>;
  ownedWeapons: Set<Weapon>;
  storedWater: Map<Weapon, { clips: number[]; clip: number }>;
  weaponReady: number;
  tankCoinRemainder: number;
  pack: number;
  gadget: Gadget;
  uses: number;
  coins: number;
  stats: Stats;
  shot: number;
  charge: number;
  dry: boolean;
  swap: number;
  slide: number;
  slideCd: number;
  slideAngle: number;
  boost: number;
  fill: boolean;
  fillProgress: number;
  fillSound: number;
  refillHold?: boolean;
  autoFillAt: number;
  swapFrom?: number;
  hose: number;
  hoseUntil: number;
  contributions: Map<number, number>;
  aiAt: number;
  aiTarget: Point;
  previous: Point;
  navAt: number;
  navGoal: Point;
  navPoint: Point;
  seenTarget: number;
  seenAt: number;
  aimAt: number;
  aimAngle: number;
}
export interface Shot extends Point {
  previous: Point;
  id: number;
  owner: number;
  vx: number;
  vz: number;
  left: number;
  reach: number;
  wet: number;
  score: number;
  kind: Weapon | "hose";
}
export interface Beam extends Point {
  owner: number;
  to: Point;
  end: number;
  duration: number;
  reach: number;
  power: number;
  next: number;
  tankPower: number;
  tankReach: number;
}
export interface Zone extends Point {
  id: number;
  kind: "soap" | "bubble" | "storm" | "shadow" | "time";
  dx?: number;
  dz?: number;
  until: number;
  born?: number;
  owner: number;
}
export interface Balloon extends Point {
  id: number;
  owner: number;
  from: Point;
  to: Point;
  age: number;
}
export interface Event extends Point {
  kind: string;
  owner?: number;
  target?: number;
  value?: number;
  team?: Team;
  weapon?: Weapon | "hose";
  to?: Point;
  angle?: number;
  shotId?: number;
  hoseId?: number;
  highlight?: Highlight;
}
export interface Input {
  x: number;
  z: number;
  aim: Point;
  fire: boolean;
  press: boolean;
  release: boolean;
  slide: boolean;
  reload: boolean;
  autoFill?: boolean;
  interact: boolean;
  gadget: boolean;
  skill?: boolean;
  gadgetAim?: Point;
}
export const neutral: Input = {
  x: 0,
  z: 0,
  aim: { x: 0, z: 0 },
  fire: false,
  press: false,
  release: false,
  slide: false,
  reload: false,
  interact: false,
  gadget: false,
};
type BotPlan = { at: number; dest: Point; target: number; mode: "fill" | "retreat" | "fight" };
type BotNav = { blocked: number; failed: Point[]; resetAt: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const other = (t: Team): Team => (t === 0 ? 1 : 0);
const spawn = (team: Team, index: number) => ({
  x: BASES[team].x + (team === 0 ? 1 : -1) * (index % 2 ? 2.45 : 0.1),
  z: BASES[team].z + (team === 0 ? -1 : 1) * (index < 2 ? 1 : 3.2),
});
const total = (a: Actor) => a.clips.reduce((sum, v) => sum + v, 0) + a.pack;
export const capacity = (a: Actor) =>
  a.clips.length * WEAPONS[a.weapon].capacity +
  packCapacity(a);
export const packCapacity = (a: Actor) => GEAR.pack.capacity[gearLevel(a, "pack") - 1] ?? 0;
const onBridge = (p: Point) =>
  PROMENADES.some(
    (bridge) =>
      Math.abs(p.x - bridge.x) <= bridge.w / 2 &&
      Math.abs(p.z - bridge.z) <= bridge.d / 2,
  );
const waterAt = (p: Point) =>
  onBridge(p) ? -1 : POOLS.findIndex((pool) => insidePool(p, pool));
export const shallow = (p: Point) => waterAt(p) >= 0;
export const finnSwimming = (a: Actor, time: number) =>
  a.crew === "finn" && a.skill.inWater && !a.out && a.skill.frost === 0 && a.skill.stun <= time && shallow(a);
export const shadowReady = (a: Actor, time: number) =>
  a.crew === "shadow" &&
  !a.out &&
  time - a.skill.aliveSince >= CREW.shadow.reviveAfter;
export const shadowed = (a: Actor, time: number) =>
  a.skill.veilUntil > time &&
  a.skill.veilUntil - time <= CREW.shadow.duration - CREW.shadow.fade;
const blockers = [
  ...OBSTACLES,
  ...TANKS.map((p) => ({ ...p, r: R.tankRadius })),
];

function contact(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  c: Point,
  r: number,
) {
  const dx = bx - ax,
    dz = bz - az,
    ox = ax - c.x,
    oz = az - c.z,
    a = dx * dx + dz * dz,
    b = ox * dx + oz * dz;
  const q = ox * ox + oz * oz - r * r;
  if (q <= 0) return 0;
  const d = b * b - a * q;
  if (d < 0 || a === 0) return Infinity;
  const t = (-b - Math.sqrt(d)) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}

function wetOrigin(a: Actor, dx: number, dz: number) {
  const x = a.x + dx * 0.75;
  const z = a.z + dz * 0.75;
  return WALLS.some((wall) => wallContact(a, x, z, wall, 0.16) < 1)
    ? { x: a.x, z: a.z }
    : { x, z };
}

function makeActor(id: number, team: Team, index: number): Actor {
  const p = spawn(team, index);
  return {
    ...p,
    crew: null,
    skill: newCrewState(),
    id,
    team,
    name:
      id === 0
        ? "你"
        : ["潮汐", "泡芙", "浪仔", "柑橘", "海星", "苏打", "椰子"][id - 1],
    angle: team === 0 ? 0 : Math.PI,
    vx: 0,
    vz: 0,
    weapon: "manual",
    clips: Array(WEAPONS.manual.clips).fill(WEAPONS.manual.capacity),
    clip: 0,
    wet: 0,
    lastHit: -100,
    momentum: 0,
    momentumUntil: 0,
    burstUntil: 0,
    slowUntil: 0,
    out: 0,
    protectedUntil: 0,
    gear: new Set(),
    gearLevels: {},
    ownedWeapons: new Set(["manual"]),
    storedWater: new Map(),
    weaponReady: 0,
    tankCoinRemainder: 0,
    pack: 0,
    gadget: "balloon",
    uses: 1,
    coins: ECONOMY.startCoins,
    stats: {
      goal: 0,
      shots: 0,
      hits: 0,
      tags: 0,
      deaths: 0,
      bestStreak: 0,
      earned: 0,
      spent: 0,
      highlights: {},
      assists: 0,
      support: 0,
      used: 0,
      refilled: 0,
    },
    shot: 0,
    charge: 0,
    dry: false,
    swap: 0,
    slide: 0,
    slideCd: 0,
    slideAngle: 0,
    boost: 0,
    fill: false,
    fillProgress: 0,
    fillSound: 0,
    autoFillAt: 0,
    hose: -1,
    hoseUntil: 0,
    contributions: new Map(),
    aiAt: 0,
    aiTarget: p,
    previous: { ...p },
    navAt: 0,
    navGoal: p,
    navPoint: p,
    seenTarget: -2,
    seenAt: 0,
    aimAt: 0,
    aimAngle: 0,
  };
}
export function gadgetLanding(
  from: Point,
  aim: Point,
  reach = R.balloonReach as number,
): Point {
  const d = distance(from, aim);
  const f = d ? Math.min(1, reach / d) : 0;
  return {
    x: clamp(from.x + (aim.x - from.x) * f, -R.halfX + 1, R.halfX - 1),
    z: clamp(from.z + (aim.z - from.z) * f, -R.halfZ + 1, R.halfZ - 1),
  };
}
export const balloonHeight = (t: number) =>
  0.18 + 0.93 * (1 - t) + Math.sin(Math.PI * t) * 2.65;

export const dryAt = (p: Point) =>
  DRY_ZONES.some((zone) => distance(p, zone) <= R.dryRadius);
export const shotSize = (progress: number, kind?: Shot["kind"]) =>
  (R.shotRadius + R.shotSpread * clamp(progress, 0, 1)) *
  (kind === "hose" ? R.hoseWidth : 1);
const farWet = {
  manual: R.shotFarWet,
  electric: 0.42,
  charge: 0.49,
  bucket: 0.32,
  hose: 0.57,
};
export const shotFalloff = (progress: number, kind: Shot["kind"] = "manual") =>
  1 - (1 - farWet[kind]) * clamp(progress, 0, 1);
export const spreadAngle = (
  speed: number,
  roll: number,
  offset: number,
  kind: Shot["kind"],
) => {
  const movement = clamp(speed / R.speedLimit, 0, 1);
  const chance = 0.22 + movement * 0.68;
  if (roll >= chance) return 0;
  const width = R.standingSpread + R.movingSpread * movement;
  return (
    (offset * 2 - 1) *
    width *
    (kind === "hose" ? 0.52 : kind === "electric" ? 1.15 : 1)
  );
};
type Impact = { at: number; target?: Actor; tank: boolean };

export type Loadout = { crew: CrewId; weapon: Weapon };
export const DUEL_SECONDS = 120;

export class Match {
  private duelPlayer?: Team;
  get duel() { return this.duelPlayer !== undefined; }

  static createDuel(loadouts: readonly [Loadout, Loadout], local: Team) {
    const match = new Match(true);
    match.duelPlayer = local;
    match.remaining = DUEL_SECONDS;
    match.actors = loadouts.map(({ crew, weapon }, team) => {
      const actor = makeActor(team, team as Team, 0);
      actor.name = team === local ? "你" : "好友";
      actor.crew = crew;
      actor.weapon = weapon;
      actor.clips = Array(WEAPONS[weapon].clips).fill(WEAPONS[weapon].capacity);
      actor.uses = actor.coins = 0;
      if (crew === "overclock") actor.clockwork = newClockwork();
      return actor;
    });
    return match;
  }

  private human(a: Actor) {
    return this.duel || a.id === this.player.id;
  }
  time = 0;
  remaining: number = R.roundTime;
  round = 1;
  countdown = 0;
  surge = false;
  scores: [number, number] = [0, 0];
  actors: Actor[];
  shots: Shot[] = [];
  beams: Beam[] = [];
  zones: Zone[] = [];
  balloons: Balloon[] = [];
  events: Event[] = [];
  hoseReady = [0, 0];
  winner: Team | "draw" | null = null;
  private readonly highlights = new MatchHighlights((a, highlights) => {
    let coins = 0;
    for (const key of highlights) {
      a.stats.highlights[key] = (a.stats.highlights[key] ?? 0) + 1;
      coins += HIGHLIGHTS[key].coins;
    }
    this.credit(a, coins);
    this.events.push({ kind: "highlight", x: a.x, z: a.z, owner: a.id, highlight: highlights[0], value: coins });
  });
  sequence = 0;
  private readonly practice: boolean;
  get training() { return this.practice && !this.duel; }
  readonly shop: Shop;
  readonly timedShop: boolean;
  constructor(
    training = false,
    random = Math.random,
    timedShop = false,
    crew: CrewId | null = null,
    weapon: Weapon = "manual",
  ) {
    this.timedShop = timedShop;
    this.shop = new Shop(random);
    this.practice = training;
    this.random = random;
    this.actors = [makeActor(0, 0, 0)];
    if (training) {
      const dummy = makeActor(1, 1, 2);
      dummy.x = 0;
      dummy.z = 3.2;
      dummy.previous.x = dummy.x;
      dummy.previous.z = dummy.z;
      this.actors.push(dummy);
      this.player.coins = 999;
      this.player.ownedWeapons.add(weapon);
      this.equipWeapon(this.player, weapon);
    } else
      for (const team of [0, 1] as const)
        for (let i = team === 0 ? 1 : 0; i < R.playersPerTeam; i++)
          this.actors.push(makeActor(this.actors.length, team, i));
    if (crew) {
      this.player.crew = crew;
      for (const a of this.actors.slice(1))
        a.crew = CREW_IDS[(a.id + CREW_IDS.indexOf(crew)) % CREW_IDS.length];
      for (const a of this.actors)
        if (a.crew === "overclock") a.clockwork = newClockwork();
    }
  }
  private random: () => number;
  get player() {
    return this.actors[this.duelPlayer ?? 0];
  }
  selectCrew(id: CrewId) {
    if (!this.training) return;
    const a = this.player;
    a.crew = id;
    a.clockwork = id === "overclock" ? newClockwork() : undefined;
    a.skill = newCrewState();
    a.skill.aliveSince = this.time;
    a.momentum = a.burstUntil = 0;
    this.zones = this.zones.filter(
      (z) => (z.kind !== "storm" && z.kind !== "shadow" && z.kind !== "time") || z.owner !== a.id,
    );
  }
  skillProblem(a: Actor) {
    if (!a.crew || a.out) return "不可用";
    if (a.skill.stun > this.time) return "眩晕";
    if (a.skill.frost > 0) return "风暴中不可用";
    if (a.crew === "finn" && !shallow(a)) return "仅限水域";
    if (a.skill.ready > this.time) return "冷却中";
    return "";
  }
  private startBurst(a: Actor) {
    if (a.skill.frost > 0 || a.burstUntil > this.time)
      return false;
    a.burstUntil = this.time + R.momentumDuration;
    a.momentum = R.momentumGoal;
    if (a.crew === "pulse") {
      a.skill.shield = CREW.pulse.shield;
      this.emit("shield", a, a.id, a.skill.shield);
    }
    this.emit("momentum", a, a.id);
    return true;
  }
  private chargeBurst(a: Actor, value: number) {
    if (a.burstUntil > this.time || a.skill.frost > 0) return;
    a.momentum = Math.min(
      R.momentumGoal,
      (a.burstUntil ? 0 : a.momentum) + value,
    );
    a.burstUntil = 0;
    a.momentumUntil = this.time + R.momentumHold;
    if (a.momentum >= R.momentumGoal) this.startBurst(a);
  }

  private useSkill(a: Actor) {
    if (!a.crew || this.skillProblem(a)) return;
    const c = CREW[a.crew],
      enemies = this.actors.filter(
        (o) => !o.out && o.team !== a.team && o.protectedUntil <= this.time,
      );
    const x = a.x,
      z = a.z,
      angle = a.angle,
      dx = Math.cos(angle),
      dz = Math.sin(angle);
    a.skill.ready = this.time + c.cooldown;
    a.skill.action = this.time + 0.62;
    const event: Event = {
      kind: "skill-" + a.crew,
      x,
      z,
      owner: a.id,
      angle,
      team: a.team,
    };
    this.events.push(event);
    if (a.crew === "steam") {
      const { radius, push, heal, allyHeal } = CREW.steam;
      const near = (p: Point) => distance(a, p) <= radius;
      this.shots = this.shots.filter((p) => !near(p));
      this.balloons = this.balloons.filter((p) => !near(p));
      this.zones = this.zones.filter((p) => p.kind === "shadow" || p.kind === "time" || !near(p));
      for (const o of enemies) if (near(o)) this.push(o, a, push);
      this.healSteam(a, heal);
      for (const ally of this.actors)
        if (ally !== a && ally.team === a.team && !ally.out && near(ally))
          this.healSteam(ally, allyHeal, a);
    } else if (a.crew === "rush") {
      const { reach, width, wet, mark } = CREW.rush;
      let end: number = reach;
      // Sweep the whole path in small increments, matching movement's collision footprints.
      for (const wall of WALLS) {
        const hit = wallContact(
          a,
          x + dx * reach,
          z + dz * reach,
          wall,
          R.bodyRadius,
        );
        if (hit < 1) end = Math.min(end, Math.max(0, hit * reach - 0.09));
      }
      for (let r = 0.18; r <= end; r += 0.18) {
        const p = { x: x + dx * r, z: z + dz * r };
        if (
          Math.abs(p.x) > R.halfX - 0.62 ||
          Math.abs(p.z) > R.halfZ - 0.62 ||
          blockers.some((o) => distance(o, p) < o.r + R.bodyRadius)
        ) {
          end = Math.max(0, r - 0.18);
          break;
        }
      }
      const landing = { x: x + dx * end, z: z + dz * end };
      for (const o of enemies) {
        if (contact(x, z, landing.x, landing.z, o, width) === Infinity)
          continue;
        o.skill.markedBy = a.id;
        o.skill.markUntil = this.time + mark;
        this.hit(o, a, wet, a, 5, false);
      }
      for (const o of this.actors) {
        if (o === a || o.out) continue;
        if (distance(o, landing) < R.bodyRadius * 1.55) {
          const t = contact(x, z, landing.x, landing.z, o, R.bodyRadius * 1.55);
          end = Math.max(0, end * t - 0.09);
          landing.x = x + dx * end;
          landing.z = z + dz * end;
        }
      }
      Object.assign(a, landing);
      Object.assign(a.previous, landing);
      a.vx = dx * R.baseSpeed;
      a.vz = dz * R.baseSpeed;
      event.to = landing;
    } else if (a.crew === "pulse") {
      const c = CREW.pulse;
      const inCone = (p: Point) => {
        const d = Math.atan2(p.z - z, p.x - x) - angle;
        return (
          distance(a, p) <= c.reach &&
          Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) <= c.arc
        );
      };
      const pools = new Set<number>();
      for (let ray = -3; ray <= 3; ray++) {
        const bearing = angle + (ray * c.arc) / 3;
        for (let d = 0; d <= c.reach; d += 0.5) {
          const p = {
            x: x + Math.cos(bearing) * d,
            z: z + Math.sin(bearing) * d,
          };
          const id = waterAt(p);
          if (id >= 0) pools.add(id);
        }
      }
      for (const id of pools) this.emit("pulse-water", POOLS[id], a.id, id);
      for (const o of enemies) {
        if (
          !inCone(o) &&
          (onBridge(o) ||
            !POOLS.some((pool, id) => pools.has(id) && insidePool(o, pool)))
        )
          continue;
        o.skill.stun = Math.max(
          o.skill.stun,
          this.time + c.stunMin + (c.stunBonus * o.wet) / R.wetMax,
        );
        o.charge = o.slide = 0;
        this.emit("stun", o, a.id, undefined, o.id);
      }
    } else if (a.crew === "finn") {
      const c = CREW.finn, w = WEAPONS[a.weapon];
      a.clips[a.clip] = Math.min(w.capacity, a.clips[a.clip] + Math.max(w.capacity * 0.3, w.costWater));
      for (const o of enemies) {
        const d = distance(a, o);
        if (
          d < c.radius &&
          (d === 0 || (dx * (o.x - x) + dz * (o.z - z)) / d >= Math.cos(c.arc))
        )
          this.hit(
            o,
            a,
            c.wet * (1 - d / c.radius),
            a,
            c.push * (1 - (d / c.radius) * 0.65),
            false,
          );
      }
    } else if (a.crew === "shadow") {
      const until = this.time + CREW.shadow.duration;
      a.skill.veilUntil = until;
      a.fill = false;
      a.charge = 0;
      this.departHose(a);
      this.zones.push({
        kind: "shadow",
        x,
        z,
        owner: a.id,
        id: ++this.sequence,
        until,
      });
    } else if (a.crew === "overclock") {
      const until = this.time + CREW.overclock.duration;
      (a.clockwork ??= newClockwork()).node = { x, z, until, wet: a.wet, weapon: a.weapon, clips: [...a.clips], clip: a.clip, pack: a.pack };
      this.zones.push({ kind: "time", x, z, owner: a.id, id: ++this.sequence, until });
    } else if (a.crew === "snowball") {
      const c = CREW.snowball;
      this.zones.push({
        kind: "storm",
        id: ++this.sequence,
        owner: a.id,
        x: x + dx * 2,
        z: z + dz * 2,
        until: this.time + c.duration,
        dx,
        dz,
      });
    }
  }
  private push(target: Actor, from: Point, power: number) {
    const angle = Math.atan2(target.z - from.z, target.x - from.x);
    target.vx += Math.cos(angle) * power;
    target.vz += Math.sin(angle) * power;
  }
  private healSteam(target: Actor, amount: number, caster = target) {
    const heal = Math.min(amount, target.wet);
    if (!heal) return;
    target.wet -= heal;
    this.emit("steam-heal", target, caster.id, heal, target.id);
  }
  openShop() {
    if (this.duel || this.shop.phase !== "play" || this.winner !== null) return;
    for (const a of this.actors) this.clearTimeNode(a);
    this.shop.open(this.player);
    if (this.training) return;
    for (const a of this.actors.slice(1)) {
      const weapons = ["electric", "bucket", "charge"];
      const gear = a.id % 2 ? ["coat", "shoes", "pack", "goggles"] : ["shoes", "pack", "coat", "goggles"];
      const preferred = a.ownedWeapons.size === 1
        ? [weapons[a.id % weapons.length], ...weapons, ...gear, "soap"]
        : [...gear, ...weapons, "soap"];
      const items = availableOffers(a);
      const item = preferred.map(id => items.find(offer => offer.id === id))
        .find(offer => offer && !unavailable(a, offer));
      if (item) this.buy(a, item.type, item.id);
    }
  }
  buyOffer(index: number) {
    const item = this.shop.cards[index];
    if (this.shop.phase !== "buy" || !item || unavailable(this.player, item))
      return false;
    if (!this.buy(this.player, item.type, item.id)) return false;
    this.shop.replace(index, this.player);
    return true;
  }
  private wetStepAt: number[] = [];
  private credit(a: Actor, coins: number) {
    a.coins += coins;
    a.stats.earned += coins;
  }
  buy(a: Actor, type: Offer["type"], id: string): boolean {
    if (this.duel || this.winner !== null || (this.timedShop && this.shop.phase !== "buy"))
      return false;
    const item = purchaseOffer(a, type, id);
    if (!item || a.coins < item.cost) return false;
    a.coins -= item.cost;
    a.stats.spent += item.cost;
    if (type === "weapon") {
      a.ownedWeapons.add(id as Weapon);
      this.equipWeapon(a, id as Weapon);
    } else if (type === "gear") {
      a.gearLevels[id as Gear] = item.level!;
      a.gear.add(id as Gear);
    } else {
      a.gadget = id as Gadget;
      a.uses = GADGETS[a.gadget].uses;
    }
    if (a.id === 0) this.emit("purchase", a, a.id);
    return true;
  }
  atWeaponStation(a: Actor) {
    return !this.duel && !a.out && a.hose < 0 && distance(a, WEAPON_STATIONS[a.team]) <= ECONOMY.stationRange;
  }
  weaponUnlocked(a: Actor, id: Weapon) {
    return Object.hasOwn(WEAPONS, id) && (a.ownedWeapons.has(id) || (this.training && a === this.player));
  }
  switchWeapon(a: Actor, id: Weapon) {
    if (this.winner !== null || this.shop.phase !== "play" || !this.atWeaponStation(a) ||
        !this.weaponUnlocked(a, id) || a.weapon === id || a.weaponReady > this.time) return false;
    a.ownedWeapons.add(id);
    this.equipWeapon(a, id);
    a.weaponReady = this.time + ECONOMY.weaponCooldown;
    this.emit("weapon-switch", a, a.id);
    return true;
  }
  private equipWeapon(a: Actor, id: Weapon) {
    if (id === a.weapon) return;
    a.storedWater.set(a.weapon, { clips: a.clips, clip: a.clip });
    const saved = a.storedWater.get(id);
    a.storedWater.delete(id);
    a.weapon = id;
    a.clips = saved?.clips ?? Array(WEAPONS[id].clips).fill(WEAPONS[id].capacity);
    a.clip = saved?.clip ?? 0;
    a.swap = a.charge = 0;
    a.fill = a.dry = false;
    this.departHose(a);
    this.beams = this.beams.filter(beam => beam.owner !== a.id);
  }
  source(a: Actor) {
    return (
      shallow(a) ||
      SOURCES.some(
        (s) =>
          s.type !== "pool" &&
          this.sourceAllowed(a, s) &&
          distance(a, s) < R.waterSourceRange,
      )
    );
  }
  private sourceAllowed(a: Actor, source: (typeof SOURCES)[number]) {
    return source.type !== "base" || source.team === a.team;
  }
  nearbyHose(a: Actor) {
    return this.duel ? -1 : HOSES.findIndex((h) => distance(a, h) < R.hoseRadius);
  }
  emit(
    kind: string,
    p: Point,
    owner?: number,
    value?: number,
    target?: number,
    team?: Team,
    weapon?: Weapon | "hose",
  ) {
    this.events.push({
      kind,
      x: p.x,
      z: p.z,
      owner,
      value,
      target,
      team,
      weapon,
    });
  }
  step(dt: number, input: Input, remote: Input = neutral) {
    this.events.length = 0;
    if (this.winner !== null || this.shop.phase !== "play") return;
    if (this.countdown > 0) {
      this.countdown = Math.max(0, this.countdown - dt);
      if (this.countdown < 1e-8) this.countdown = 0;
      return;
    }
    if (!this.training) {
      dt = Math.min(dt, this.remaining);
      this.remaining = Math.max(0, this.remaining - dt);
      if (this.remaining < 1e-8) this.remaining = 0;
      if (!this.duel && !this.surge && this.remaining <= R.surgeTime + 1e-8) {
        this.surge = true;
        this.emit("surge", this.player);
      }
    }
    this.time += dt;
    for (let i = this.zones.length - 1; i >= 0; i--)
      if (this.zones[i].until <= this.time) this.zones.splice(i, 1);
    for (const zone of this.zones) {
      if (zone.kind !== "storm") continue;
      zone.x = clamp(
        zone.x + zone.dx! * CREW.snowball.drift * dt,
        -R.halfX,
        R.halfX,
      );
      zone.z = clamp(
        zone.z + zone.dz! * CREW.snowball.drift * dt,
        -R.halfZ,
        R.halfZ,
      );
    }
    for (const a of this.actors) {
      if (
        this.human(a) &&
        a.crew &&
        a.skill.ready > this.time - dt &&
        a.skill.ready <= this.time
      )
        this.emit("skill-ready", a, a.id);
      if (a.burstUntil <= this.time) a.skill.shield = 0;
      const storm = a.protectedUntil <= this.time
        ? this.zones.find(z => z.kind === "storm" && this.actors[z.owner].team !== a.team &&
            distance(z, a) < CREW.snowball.radius)
        : undefined;
      if (storm && !a.skill.frost) this.emit("frozen", a, storm.owner, undefined, a.id);
      a.skill.frost = storm ? Math.min(1, a.skill.frost + dt / CREW.snowball.slowRamp) : 0;
      a.previous.x = a.x;
      a.previous.z = a.z;
      if (a.clockwork) this.advanceClockwork(a, dt);
      if (a.out) {
        a.out = Math.max(0, a.out - dt);
        if (!a.out) this.reenter(a);
        continue;
      }
      if (!this.duel) this.highlights.survival(a, this.time);
      if (this.human(a)) this.updateActor(a, dt, a.id === this.player.id ? input : remote);
      else if (!this.training) {
        const i = this.bot(a);
        this.updateActor(a, dt, i);
        this.trackBotMovement(a, i, dt);
      }
      else this.updateActor(a, dt, { ...neutral, aim: this.player });
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const beam = this.beams[i],
        a = this.actors[beam.owner];
      if (
        a.out ||
        a.weapon !== "charge" ||
        a.skill.veilUntil > this.time ||
        a.fill ||
        this.time > beam.end + 1e-6
      )
        this.beams.splice(i, 1);
      else this.updateBeam(beam, a);
    }
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.previous.x = s.x;
      s.previous.z = s.z;
      const speed = Math.hypot(s.vx, s.vz),
        step = Math.min(dt, s.left / speed);
      const nx = s.x + s.vx * step,
        nz = s.z + s.vz * step;
      if (this.impact(s, nx, nz, speed * step, step / dt)) {
        this.shots.splice(i, 1);
      } else if (
        s.left <= speed * dt ||
        Math.abs(nx) > R.halfX ||
        Math.abs(nz) > R.halfZ
      ) {
        const ground = {
          x: clamp(nx, -R.halfX, R.halfX),
          z: clamp(nz, -R.halfZ, R.halfZ),
        };
        this.emit(
          "shot-land",
          ground,
          s.owner,
          undefined,
          undefined,
          undefined,
          s.kind,
        );
        this.shots.splice(i, 1);
      } else {
        s.x = nx;
        s.z = nz;
        s.left -= speed * step;
      }
    }
    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const b = this.balloons[i];
      b.age += dt;
      const t = Math.min(1, b.age / R.balloonFlight);
      b.x = b.from.x + (b.to.x - b.from.x) * t;
      b.z = b.from.z + (b.to.z - b.from.z) * t;
      if (t === 1) {
        this.emit("burst", b, b.owner);
        const owner = this.actors[b.owner];
        for (const a of this.actors)
          if (
            !a.out &&
            a.team !== owner.team &&
            distance(a, b) < R.balloonRadius
          )
            this.hit(
              a,
              owner,
              R.balloonWet,
              b,
              R.balloonPush * (1 - (0.45 * distance(a, b)) / R.balloonRadius),
            );
        this.balloons.splice(i, 1);
      }
    }
    if (!this.training && this.remaining === 0) {
      if (this.duel || this.round === R.rounds) {
        const [a, b] = this.scores.map((score) => Math.round(score * 1000));
        this.finish(a === b ? "draw" : a > b ? 0 : 1);
      } else {
        this.round++;
        this.remaining = R.roundTime;
        this.surge = false;
        if (this.timedShop) this.openShop();
      }
    }
  }
  private finish(winner: Team | "draw") {
    this.winner = winner;
    this.emit(
      "finish",
      winner === "draw" ? this.player : this.duel ? this.actors[winner] : TANKS[other(winner)],
      undefined,
      undefined,
      undefined,
      winner === "draw" ? undefined : winner,
    );
  }
  private reenter(a: Actor) {
    this.botPlans.delete(a.id);
    this.botNav.delete(a.id);
    a.navAt = 0;
    const preservedReady = a.skill.ready;
    const waterReady = a.skill.waterReady;
    const p =
      this.training && a.id !== 0 ? { x: 0, z: 3.2 } : spawn(a.team, this.duel ? 0 : a.id % 4);
    Object.assign(a, p, {
      out: 0,
      vx: 0,
      vz: 0,
      wet: 0,
      lastHit: -100,
      momentum: 0,
      momentumUntil: 0,
      burstUntil: 0,
      slowUntil: 0,
      protectedUntil: this.time + R.respawnProtection,
      navAt: 0,
      seenTarget: -2,
      aimAt: 0,
      charge: 0,
      dry: false,
      slide: 0,
      boost: 0,
      shot: 0,
      swap: 0,
      fill: false,
      refillHold: false,
      hose: -1,
    });
    a.skill = newCrewState();
    if (a.crew === "finn") a.skill.waterReady = waterReady;
    if (a.clockwork) {
      a.skill.ready = preservedReady;
      if (a.clockwork.action === "return") a.clockwork.until = this.time + CREW.overclock.returnAnimation + .02;
      else {
        a.clockwork.action = undefined;
        a.clockwork.until = 0;
      }
    }
    a.skill.aliveSince = this.time;
    Object.assign(a.previous, p);
    a.clips.fill(WEAPONS[a.weapon].capacity);
    a.clip = 0;
    a.contributions.clear();
    this.emit("return", a, a.id);
  }
  private departHose(a: Actor) {
    if (a.hose >= 0) this.hoseReady[a.hose] = this.time + R.hoseCooldown;
    a.hose = -1;
  }
  private advanceClockwork(a: Actor, dt: number) {
    const c = a.clockwork!, config = CREW.overclock;
    const node = c.node;
    if (node && this.time >= node.until) {
      c.node = undefined;
      this.emit("time-rewind", a, a.id);
      this.departHose(a);
      a.x = node.x;
      a.z = node.z;
      Object.assign(a.previous, { x: node.x, z: node.z });
      a.wet = node.wet;
      if (a.weapon === node.weapon) {
        a.clips.splice(0, a.clips.length, ...node.clips);
        a.clip = node.clip;
        a.pack = node.pack;
      }
      a.vx = a.vz = a.charge = a.slide = 0;
      a.fill = false;
      c.run = 0;
      this.emit("time-arrive", a, a.id);
    }
    if (c.action && (this.time >= c.until || (c.action === "charge" && (a.charge <= 0 || a.charge >= R.chargeMax)) ||
      (c.action === "refill" && !a.fill) ||
      (c.action === "slide" && a.slide <= 0))) c.action = undefined;
    const interval = c.node ? config.activeRecharge : config.recharge;
    const charged = c.energy === 1;
    c.energy = Math.min(1, c.energy + dt / interval);
    if (c.energy > 1 - 1e-7) c.energy = 1;
    if (!charged && c.energy === 1) this.emit("time-charged", a, a.id);
    if (a.out && c.energy === 1 && c.action !== "return") {
      this.chooseTimeAction(a, "return", false, dt);
      a.out *= config.returnFactor;
    }
  }
  private clearTimeNode(a: Actor) {
    if (!a.clockwork?.node) return;
    a.clockwork.node = undefined;
    this.zones = this.zones.filter((z) => z.kind !== "time" || z.owner !== a.id);
  }
  private chooseTimeAction(a: Actor, primary: TimeAction | undefined, slide: boolean, dt: number) {
    const c = a.clockwork, config = CREW.overclock;
    if (!c || c.energy < 1 || (c.action && primary !== "return")) return;
    const action = primary ?? (slide ? "slide" : c.run >= config.runThreshold ? "run" : undefined);
    if (!action) return;
    const periods: Record<TimeAction, number> = {
      return: a.out * config.returnFactor + dt,
      refill: Infinity,
      shoot: config.shotDuration,
      charge: R.chargeMax / config.chargeMultiplier + dt,
      slide: R.slideTime * config.slideFactor,
      run: config.runDuration,
    };
    c.action = action;
    c.until = this.time + periods[action];
    c.recent = action;
    c.feedbackUntil = this.time + .48;
    c.energy = c.run = 0;
    this.emit("time-accelerate", a, a.id);
    return action;
  }
  private updateFinnWater(a: Actor) {
    if (a.crew !== "finn") return;
    const water = shallow(a);
    const blocked = a.skill.frost > 0 || a.skill.stun > this.time;
    if (!water || blocked) a.skill.inWater = false;
    else if (!a.skill.waterContact && this.time >= a.skill.waterReady) {
      a.skill.inWater = true;
      a.skill.waterReady = this.time + CREW.finn.waterCooldown;
      this.emit("finn-water", a, a.id);
    }
    a.skill.waterContact = water;
  }
  private updateActor(a: Actor, dt: number, i: Input) {
    const w = WEAPONS[a.weapon];
    const moving = Math.hypot(i.x, i.z);
    if (this.surge && i.fire) a.fill = false;
    const runningBurst = a.burstUntil > this.time;
    const momentum = runningBurst && a.skill.frost === 0;
    if (!runningBurst && a.burstUntil) {
      a.burstUntil = 0;
      a.momentum = 0;
    }
    if (!runningBurst && this.time > a.momentumUntil)
      a.momentum = Math.max(0, a.momentum - dt * R.momentumDecay);
    const rateBoost = momentum ? R.momentumFire : 1;
    a.shot = a.shot <= dt + 1e-7 ? 0 : a.shot - dt;
    a.swap = Math.max(0, a.swap - dt);
    a.slideCd = Math.max(0, a.slideCd - dt);
    a.boost = Math.max(0, a.boost - dt);
    if (distance(a, i.aim) > 0.1)
      a.angle = Math.atan2(i.aim.z - a.z, i.aim.x - a.x);
    if (a.skill.stun > this.time) {
      if (a.clockwork) {
        a.clockwork.run = 0;
        if (a.clockwork.action === "refill" && !this.source(a)) {
          a.fill = false;
          a.clockwork.action = undefined;
        }
      }
      a.vx *= Math.exp(-16 * dt);
      a.vz *= Math.exp(-16 * dt);
      this.move(a, dt);
      this.updateFinnWater(a);
      return;
    }
    const wasVeiled = a.skill.veilUntil > this.time;
    if (i.skill && !wasVeiled) this.useSkill(a);
    if (wasVeiled && (i.press || i.fire)) {
      a.skill.veilUntil = 0;
      this.zones = this.zones.filter(
        (z) => z.kind !== "shadow" || z.owner !== a.id,
      );
      this.emit("shadow-reveal", a, a.id);
    }
    const veiled = a.skill.veilUntil > this.time;
    if (veiled)
      i = {
        ...i,
        fire: false,
        press: false,
        release: false,
        reload: false,
        interact: false,
        gadget: false,
        autoFill: false,
      };
    if (a.hose >= 0 && this.time >= a.hoseUntil) this.departHose(a);
    if (
      i.gadget &&
      a.gadget === "balloon" &&
      !a.fill &&
      a.hose < 0 &&
      a.uses > 0
    )
      this.deploy(a, i.gadgetAim ?? i.aim);
    const canFill = this.source(a);
    if (!canFill) a.refillHold = false;
    const startFill = () => {
      a.fill = true;
      a.fillProgress = total(a) / capacity(a);
      a.fillSound = 0;
      a.charge = 0;
      this.emit("fill-start", a, a.id);
    };
    const fillKey = i.reload && (a.fill || canFill);
    if (i.interact || fillKey) {
      if (a.hose >= 0) this.departHose(a);
      else if (a.fill) {
        a.fill = false;
        a.refillHold = true;
      } else {
        const hose = this.nearbyHose(a);
        if (
          i.interact &&
          !shallow(a) &&
          hose >= 0 &&
          this.hoseReady[hose] <= this.time &&
          !this.actors.some((o) => o.hose === hose)
        ) {
          a.hose = hose;
          a.hoseUntil = this.time + R.hoseTime;
          a.charge = 0;
        } else if (a.swap === 0 && canFill && total(a) < capacity(a) - 0.01) {
          a.refillHold = false;
          if (!i.fire && !i.press) startFill();
        }
      }
    }
    const pool = shallow(a);
    for (const z of this.zones)
      if (
        z.kind === "soap" &&
        distance(z, a) < R.soapRadius &&
        a.boost < R.soapBoost * 0.6
      ) {
        a.boost = R.soapBoost;
        const owner = this.actors[z.owner];
        if (owner.id !== a.id && owner.team === a.team) {
          owner.stats.support++;
        }
        this.emit("boost", a, a.id);
      }
    const startSlide = i.slide && a.slideCd === 0 && a.hose < 0;
    const c = a.clockwork, timing = CREW.overclock;
    const hasBeam = this.beams.some((beam) => beam.owner === a.id);
    const wantsAutoFill = Boolean(i.autoFill && this.time >= a.autoFillAt &&
      !i.fire && !i.press && !i.release && !a.refillHold && a.hose < 0 &&
      !a.swap && !a.charge && !hasBeam && total(a) < capacity(a) - .01);
    const refillCandidate = a.fill || wantsAutoFill && canFill;
    if (c) {
      if (moving < .65 || a.slide || startSlide || a.fill || a.hose >= 0 || a.skill.frost) c.run = 0;
      const fireInput = i.fire || i.press;
      const finishingCharge = i.release || (!i.fire && a.charge > 0);
      const low = a.clips[a.clip] < w.costWater - 1e-6;
      const reloadIntent = i.reload && !fillKey;
      const usable = this.surge || a.clips[a.clip] + a.pack >= w.costWater - 1e-6;
      let weaponAction: TimeAction | undefined;
      if (c.action === "refill" && (!a.fill || fireInput)) c.action = undefined;
      if (a.hose >= 0) {
        if (i.fire && !a.shot) weaponAction = "shoot";
      } else if (!hasBeam && (!a.fill || fireInput) && (this.surge || !a.swap)) {
        const replacing = !this.surge && (reloadIntent || low) && this.reloadChoice(a, !i.reload);
        if (!replacing && usable && a.weapon === "charge" && finishingCharge && a.charge >= R.chargeMin) weaponAction = "shoot";
        else if (!replacing && usable && a.weapon === "charge" && i.fire && !finishingCharge && !a.shot && a.charge < R.chargeMax) weaponAction = "charge";
        else if (!replacing && usable && a.weapon !== "charge" && !a.shot && (i.press || (i.fire && (this.human(a) || a.weapon === "electric")))) weaponAction = "shoot";
      }
      if (weaponAction || !refillCandidate) this.chooseTimeAction(a, weaponAction, startSlide, dt);
    }
    if (startSlide) {
      a.slide = R.slideTime;
      a.slideCd = R.slideCooldown;
      a.slideAngle = moving > 0.1 ? Math.atan2(i.z, i.x) : a.angle;
      this.emit("slide", a, a.id);
      this.events[this.events.length - 1].angle = a.slideAngle;
    }
    this.updateFinnWater(a);
    const shoes = gearLevel(a, "shoes") - 1;
    const slowResistance = GEAR.shoes.slow[shoes] ?? 0;
    const reserveCapacity = packCapacity(a);
    let speed =
      R.baseSpeed *
      (this.surge ? R.surgeSpeed : 1) *
      (momentum ? R.momentumSpeed : 1) *
      (a.boost ? R.soapSpeed : 1) *
      (1 + (GEAR.shoes.speed[shoes] ?? 0)) *
      (pool ? 1 - (1 - R.shallowFactor) * (1 - slowResistance) : 1);
    if (finnSwimming(a, this.time)) speed *= CREW.finn.waterSpeed;
    if (reserveCapacity) speed *= 1 - R.packPenalty * (a.pack / GEAR.pack.capacity[2]);
    if (a.slowUntil > this.time) speed *= 1 - (1 - R.hitSlow) * (1 - slowResistance);
    if (a.skill.swift > this.time) speed *= CREW.rush.speed;
    if (veiled) speed *= CREW.shadow.speed;
    if (shadowReady(a, this.time)) speed *= CREW.shadow.readySpeed;
    const timeRun = c?.action === "run";
    if (timeRun) speed += Math.min(speed, R.baseSpeed) * (timing.runMultiplier - 1);
    const charging =
      a.weapon === "charge" &&
      a.hose < 0 &&
      (a.charge > 0 ||
        (i.fire &&
          !a.swap &&
          !a.fill &&
          a.shot === 0 &&
          (this.surge || a.clips[a.clip] + a.pack >= w.costWater))) &&
      !this.beams.some((beam) => beam.owner === a.id);
    if (charging && !i.release) speed *= R.chargeMoveFactor;
    const frostFactor = 1 - CREW.snowball.maxSlow * a.skill.frost;
    speed *= frostFactor;
    speed = Math.min(speed, R.speedLimit);
    const inputScale = speed / Math.max(1, moving);
    let tx = i.x * inputScale,
      tz = i.z * inputScale;
    const wasSliding = a.slide > 0;
    if (wasSliding) {
      speed =
        R.slideSpeed *
        (0.63 + (0.37 * a.slide) / R.slideTime) *
        (a.boost ? R.slideSoapFactor : 1) *
        (this.surge ? 1.15 : 1);
      const fasterSlide = c?.action === "slide";
      if (fasterSlide) speed *= timing.slideMultiplier;
      speed = Math.min(speed, R.speedLimit * 1.18) * frostFactor;
      a.slide = Math.max(0, a.slide - dt / (fasterSlide ? timing.slideFactor : 1));
      tx = Math.cos(a.slideAngle) * speed;
      tz = Math.sin(a.slideAngle) * speed;
      a.vx = tx;
      a.vz = tz;
      if (!a.slide) this.emit("slide-end", a, a.id);
    } else {
      const current = Math.hypot(a.vx, a.vz);
      const alignment =
        moving && current > 0.01
          ? (a.vx * i.x + a.vz * i.z) / (current * moving)
          : 1;
      const inertia =
        1 -
        R.turnInertia *
          Math.min(1, current / R.speedLimit) *
          (1 - alignment) *
          0.5;
      const rate =
        1 -
        Math.exp(-(moving ? R.acceleration * inertia : R.deceleration) * dt);
      a.vx += (tx - a.vx) * rate;
      a.vz += (tz - a.vz) * rate;
      if (timeRun) {
        const actual = Math.hypot(a.vx, a.vz);
        if (actual > R.speedLimit) {
          a.vx *= R.speedLimit / actual;
          a.vz *= R.speedLimit / actual;
        }
      }
    }
    const previousX = a.x,
      previousZ = a.z;
    this.move(a, dt);
    if (c)
      c.run = moving >= .65 && !wasSliding && !a.fill && a.hose < 0 && !c.action && !a.skill.frost &&
        Math.hypot(a.x - previousX, a.z - previousZ) >= timing.runMinSpeed * dt ? c.run + dt : 0;
    if (
      a.crew === "snowball" &&
      moving > 0 &&
      Math.hypot(a.x - previousX, a.z - previousZ) / dt >=
        CREW.snowball.runSpeed
    )
      this.chargeBurst(a, CREW.snowball.chargeRate * dt);
    const underWaterSource = this.source(a);
    if (!underWaterSource) a.refillHold = false;
    if (
      i.fire ||
      i.press ||
      i.release ||
      a.charge ||
      this.beams.some((beam) => beam.owner === a.id)
    )
      a.autoFillAt = this.time + R.autoFillDelay;
    if (a.fill && (i.fire || i.press || !underWaterSource)) a.fill = false;
    if (wantsAutoFill && underWaterSource && !a.fill) startFill();
    if (c && a.fill && total(a) < capacity(a) - .01)
      this.chooseTimeAction(a, "refill", false, dt);
    if (c?.action === "refill" && !a.fill) c.action = undefined;
    const filling = a.fill;
    const wetGround = shallow(a);
    this.updateFinnWater(a);
    const fillClip = a.fill
      ? a.clips[a.clip] < w.capacity
        ? a.clip
        : a.clips.findIndex((water) => water < w.capacity)
      : -1;
    if (wetGround && w.passive)
      for (let index = 0; index < a.clips.length; index++)
        if (index !== a.clip && index !== fillClip)
          a.clips[index] = Math.min(
            w.capacity,
            a.clips[index] + R.poolFill * dt,
          );
    if (a.fill) {
      const before = total(a);
      const fillDt = dt * (c?.action === "refill" ? timing.refillMultiplier : 1);
      const clip = fillClip;
      if (clip >= 0)
        a.clips[clip] = Math.min(w.capacity, a.clips[clip] + w.fill * fillDt);
      else if (reserveCapacity)
        a.pack = Math.min(reserveCapacity, a.pack + R.packFill * fillDt);
      a.stats.refilled += total(a) - before;
      a.fillProgress = total(a) / capacity(a);
      a.fillSound -= dt;
      if (a.fillProgress >= 1 - 1e-9) {
        a.fill = false;
        if (c?.action === "refill") c.action = undefined;
        this.emit("fill-end", a, a.id);
      } else if (a.fillSound <= 0) {
        a.fillSound = 0.27;
        this.emit("fill", a, a.id);
      }
    }

    if (
      this.human(a) &&
      pool &&
      moving &&
      !a.slide &&
      Math.hypot(a.vx, a.vz) > 2.4 &&
      this.time >= (this.wetStepAt[a.id] ?? 0)
    ) {
      this.wetStepAt[a.id] = this.time + (speed > R.baseSpeed ? 0.18 : 0.24);
      this.emit("step", a, a.id);
    }
    if (dryAt(a)) a.wet = Math.max(0, a.wet - R.dryRate * dt);
    else if (wetGround) {
      if (
        a.protectedUntil <= this.time &&
        !a.skill.inWater &&
        a.wet < R.poolWetLimit
      )
        a.wet = Math.min(R.poolWetLimit, a.wet + dt * R.poolWetRate * (1 - (GEAR.goggles.wetRate[gearLevel(a, "goggles") - 1] ?? 0)));
    } else if (this.time - a.lastHit > R.recoveryDelay)
      a.wet = Math.max(0, a.wet - R.recoveryRate * dt);
    if (
      i.gadget &&
      a.gadget !== "balloon" &&
      !a.fill &&
      a.hose < 0 &&
      a.uses > 0
    )
      this.deploy(a, i.gadgetAim ?? i.aim);
    if (filling) return;

    if (a.hose >= 0) {
      if (i.fire && a.shot === 0) {
        this.launch(a, "hose", R.hoseWet, 0, 40, R.hoseReach);
        a.shot = R.hoseInterval / rateBoost * (c?.action === "shoot" ? timing.shotFactor : 1);
      }
      return;
    }
    if (a.weapon === "charge" && this.beams.some((beam) => beam.owner === a.id))
      return;
    if (!this.surge && a.swap > 0) return;
    const belowMinimum = a.clips[a.clip] < w.costWater - 1e-6;
    if (
      !this.surge &&
      ((i.reload && !fillKey) || belowMinimum) &&
      this.reload(a, !i.reload)
    )
      return;
    a.dry = !this.surge && a.clips[a.clip] + a.pack < w.costWater - 1e-6;
    if (a.dry) return;
    if (a.weapon === "charge") {
      const previous = a.charge;
      if (i.fire && a.shot === 0) {
        a.charge = Math.min(R.chargeMax, a.charge + dt * rateBoost * (c?.action === "charge" ? timing.chargeMultiplier : 1));
        if (
          previous < R.chargeMax * R.chargeCue &&
          a.charge >= R.chargeMax * R.chargeCue
        )
          this.emit("charge-ready", a, a.id);
        if (previous < R.chargeMax && a.charge >= R.chargeMax)
          this.emit("charge-full", a, a.id);
        if (previous === 0)
          this.emit(
            "charging",
            a,
            a.id,
            undefined,
            undefined,
            a.team,
            a.weapon,
          );
      }
      if (i.release || (!i.fire && previous > 0)) {
        const power =
          1 +
          R.chargeBonus *
            clamp((previous - R.chargeMin) / (R.chargeMax - R.chargeMin), 0, 1);
        if (previous >= R.chargeMin) this.fire(a, power);
        a.charge = 0;
      }
    } else if (
      a.shot === 0 &&
      (i.press || (i.fire && (this.human(a) || a.weapon === "electric")))
    )
      this.fire(a, 1);
  }
  private move(a: Actor, dt: number) {
    let x = clamp(a.x + a.vx * dt, -R.halfX + 0.62, R.halfX - 0.62),
      z = clamp(a.z + a.vz * dt, -R.halfZ + 0.62, R.halfZ - 0.62);
    if (a.hose >= 0) {
      const h = HOSES[a.hose],
        d = distance({ x, z }, h);
      if (d > R.hoseRadius) {
        x = h.x + ((x - h.x) * R.hoseRadius) / d;
        z = h.z + ((z - h.z) * R.hoseRadius) / d;
      }
    }
    const resolve = (b: Point, r: number) => {
      const dx = x - b.x,
        dz = z - b.z;
      const squared = dx * dx + dz * dz;
      if (squared >= r * r) return;
      const d = Math.sqrt(squared);
      const nx = d > 1e-7 ? dx / d : Math.cos(a.angle);
      const nz = d > 1e-7 ? dz / d : Math.sin(a.angle);
      x = b.x + nx * r;
      z = b.z + nz * r;
      const inward = a.vx * nx + a.vz * nz;
      if (inward < 0) {
        a.vx -= inward * nx;
        a.vz -= inward * nz;
      }
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const b of blockers) resolve(b, b.r + R.bodyRadius);
      for (const b of this.actors)
        if (b !== a && !b.out) resolve(b, R.bodyRadius * 1.55);
      x = clamp(x, -R.halfX + 0.62, R.halfX - 0.62);
      z = clamp(z, -R.halfZ + 0.62, R.halfZ - 0.62);
    }
    ({ x, z } = movePastWalls(a, x, z));
    a.x = x;
    a.z = z;
  }
  private reloadChoice(a: Actor, automatic: boolean) {
    const best = a.clips.reduce(
      (j, v, k) => (k !== a.clip && (j < 0 || v > a.clips[j]) ? k : j),
      -1,
    );
    const spare = a.clips[best] ?? 0;
    const current = a.clips[a.clip];
    if (
      spare > 0 &&
      (!automatic ||
        current <= 1e-6 ||
        (spare > current && spare + a.pack >= WEAPONS[a.weapon].costWater))
    ) {
      return { best, amount: 0 };
    } else if (!automatic && a.pack > 0 && current < WEAPONS[a.weapon].capacity) {
      return { best: a.clip, amount: Math.min(a.pack, WEAPONS[a.weapon].capacity - current) };
    }
  }
  private reload(a: Actor, automatic: boolean) {
    const choice = this.reloadChoice(a, automatic);
    if (!choice) return false;
    a.swapFrom = a.clips[a.clip];
    a.clip = choice.best;
    if (!choice.amount) a.charge = 0;
    a.pack -= choice.amount;
    a.clips[a.clip] += choice.amount;
    a.swap = R.swapTime;
    this.emit("swap", a, a.id);
    return true;
  }
  private fire(a: Actor, power: number) {
    const w = WEAPONS[a.weapon];
    const available = a.clips[a.clip] + a.pack;
    if (!this.surge && a.weapon === "charge" && available >= w.costWater)
      power = Math.min(power, 4 * (available / w.costWater - 0.75));
    const water = w.costWater * (0.75 + power * 0.25);
    if (!this.surge && available + 1e-6 < water) {
      a.shot = 0.2;
      this.emit("empty", a, a.id);
      return;
    }
    if (!this.surge) {
      const reserve = Math.max(0, water - a.clips[a.clip]);
      a.pack = Math.max(0, a.pack - reserve);
      a.clips[a.clip] = Math.max(0, a.clips[a.clip] - water);
      a.stats.used += water;
    }
    a.stats.shots++;
    a.shot =
      w.interval /
      (a.burstUntil > this.time && !a.skill.frost ? R.momentumFire : 1) *
      (a.clockwork?.action === "shoot" ? CREW.overclock.shotFactor : 1);
    if (a.weapon === "bucket") {
      const points = [
        ...this.actors
          .filter(
            (b) => b.team !== a.team && !b.out && b.protectedUntil <= this.time,
          )
          .map((b) => ({ p: b, actor: b })),
        { p: TANKS[other(a.team)], actor: undefined },
      ];
      for (const { p, actor } of points) {
        const d = distance(p, a),
          angle = Math.atan2(p.z - a.z, p.x - a.x) - a.angle;
        if (
          d > w.reach ||
          Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) >
            R.bucketArc ||
          OBSTACLES.some((o) => contact(a.x, a.z, p.x, p.z, o, o.r) < 1) ||
          WALLS.some((wall) => wallContact(a, p.x, p.z, wall, 0) < 1)
        )
          continue;
        const strength = shotFalloff(d / w.reach, "bucket");
        if (actor) this.hit(actor, a, w.wet * strength);
        else this.goal(a, w.score * strength);
      }
      this.emit("bucket", a, a.id, undefined, undefined, a.team, "bucket");
      this.events[this.events.length - 1].angle = a.angle;
    } else if (a.weapon === "charge") this.beam(a, power);
    else
      this.launch(
        a,
        a.weapon,
        w.wet * power,
        w.score * power,
        w.speed,
        w.reach * (0.9 + 0.1 * power),
      );
  }
  private beam(a: Actor, power: number) {
    const fraction = (power - 1) / R.chargeBonus;
    const duration =
      R.chargeBeamMin + (R.chargeBeamMax - R.chargeBeamMin) * fraction;
    const beam: Beam = {
      owner: a.id,
      x: a.x,
      z: a.z,
      to: { x: a.x, z: a.z },
      duration,
      end: this.time + duration,
      next: this.time,
      reach:
        R.chargeReachMin + (WEAPONS.charge.reach - R.chargeReachMin) * fraction,
      // Preserve old total tank output and falloff over the previous reach.
      tankPower: (0.30 + (0.63 - 0.30) * fraction) *
        ((1 + Math.floor((0.38 + (1.24 - 0.38) * fraction) / R.chargeBeamTick)) /
          (1 + Math.floor((duration + 1e-6) / R.chargeBeamTick))),
      tankReach: 6 + (15 - 6) * fraction,
      power:
        R.chargeBeamPowerMin +
        (R.chargeBeamPowerMax - R.chargeBeamPowerMin) * fraction,
    };
    this.beams.push(beam);
    this.emit("beam", a, a.id, duration, undefined, a.team, "charge");
  }
  private updateBeam(beam: Beam, a: Actor) {
    const dx = Math.cos(a.angle),
      dz = Math.sin(a.angle);
    const origin = wetOrigin(a, dx, dz);
    beam.x = origin.x;
    beam.z = origin.z;
    const length = Math.max(
      0,
      Math.min(
        beam.reach,
        dx ? ((dx > 0 ? R.halfX : -R.halfX) - beam.x) / dx : Infinity,
        dz ? ((dz > 0 ? R.halfZ : -R.halfZ) - beam.z) / dz : Infinity,
      ),
    );
    const hit = this.trace(
      beam,
      beam.x + dx * length,
      beam.z + dz * length,
      R.chargeBeamRadius,
      a,
    );
    beam.to.x = beam.x + dx * length * (hit?.at ?? 1);
    beam.to.z = beam.z + dz * length * (hit?.at ?? 1);
    if (this.time + 1e-6 >= beam.next) {
      beam.next += R.chargeBeamTick;
      const falloff = shotFalloff(
        (length * (hit?.at ?? 1)) / beam.reach,
        "charge",
      );
      const intensity = beam.power * falloff;
      if (hit?.target) this.hit(hit.target, a, WEAPONS.charge.wet * intensity);
      else if (hit?.tank && length * hit.at <= beam.tankReach)
        this.goal(a, WEAPONS.charge.score * beam.tankPower *
          shotFalloff(length * hit.at / beam.tankReach, "charge") * 0.65);
      if (hit) this.emit("beam-contact", beam.to, a.id);
    }
  }
  aimTarget(a: Actor, aim: Point): Actor | undefined {
    if (a.out || a.fill || a.skill.veilUntil > this.time) return;
    const angle = Math.atan2(aim.z - a.z, aim.x - a.x);
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const reach =
      a.weapon === "charge" && a.charge
        ? R.chargeReachMin +
          (WEAPONS.charge.reach - R.chargeReachMin) *
            clamp((a.charge - R.chargeMin) / (R.chargeMax - R.chargeMin), 0, 1)
        : a.hose >= 0
          ? R.hoseReach
          : WEAPONS[a.weapon].reach;
    const d = distance(a, aim);
    if (d > reach + R.hitRadius) return;
    const origin = wetOrigin(a, dx, dz);
    const beam = a.hose < 0 && a.weapon === "charge";
    const actorPadding =
      a.hose >= 0 || a.weapon === "manual" || a.weapon === "electric"
        ? R.shotActorPadding
        : 0;
    const radius = beam
      ? R.chargeBeamRadius
      : shotSize(d / reach, a.hose >= 0 ? "hose" : a.weapon);
    const hit = this.trace(
      origin,
      aim.x + dx * 0.5,
      aim.z + dz * 0.5,
      radius,
      a,
      actorPadding,
    );
    if (
      hit?.target &&
      !shadowed(hit.target, this.time) &&
      distance(hit.target, aim) <= R.hitRadius + radius + actorPadding + 0.25
    )
      return hit.target;
  }
  private launch(
    a: Actor,
    kind: Shot["kind"],
    wet: number,
    score: number,
    speed: number,
    reach: number,
  ) {
    if (this.shots.length > 220) return;
    const angle =
      a.angle +
      spreadAngle(Math.hypot(a.vx, a.vz), this.random(), this.random(), kind);

    const vx = Math.cos(angle),
      vz = Math.sin(angle),
      p = wetOrigin(a, vx, vz);
    const projectileSpeed = speed * R.waterShotSpeed;
    this.shots.push({
      id: ++this.sequence,
      owner: a.id,
      previous: { ...p },
      ...p,
      vx: vx * projectileSpeed,
      vz: vz * projectileSpeed,
      left: reach,
      reach,
      wet,
      score,
      kind,
    });
    this.emit("shot", p, a.id, undefined, undefined, a.team, kind);
    const event = this.events[this.events.length - 1];
    event.shotId = this.sequence;
    event.hoseId = a.hose;
    event.angle = angle;
  }
  private trace(
    s: Point,
    x: number,
    z: number,
    radius: number,
    a: Actor,
    actorPadding = 0,
    targetMotion = 0,
  ): Impact | undefined {
    let best = Infinity,
      target: Actor | undefined,
      tank = false;
    for (const p of blockers) {
      const t = contact(s.x, s.z, x, z, p, p.r + radius);
      if (t < best) {
        best = t;
        tank = p.x === TANKS[other(a.team)].x && p.z === 0;
        target = undefined;
      }
    }
    for (const wall of WALLS) {
      const at = wallContact(s, x, z, wall, radius);
      if (at >= best) continue;
      best = at;
      tank = false;
      target = undefined;
    }
    for (const b of this.actors) {
      if (b.out || b.team === a.team || b.protectedUntil > this.time) continue;
      const hitRadius = R.hitRadius + radius + actorPadding;
      let t: number;
      if (targetMotion > 0) {
        // Sweep in the target's frame so a crossing counts even when the
        // target has already moved away by the end of the simulation step.
        t = contact(
          s.x,
          s.z,
          x - (b.x - b.previous.x) * targetMotion,
          z - (b.z - b.previous.z) * targetMotion,
          b.previous,
          hitRadius,
        );
      } else t = contact(s.x, s.z, x, z, b, hitRadius);
      if (t < best) {
        best = t;
        target = b;
        tank = false;
      }
    }
    return Number.isFinite(best) ? { at: best, target, tank } : undefined;
  }
  private impact(
    s: Shot,
    x: number,
    z: number,
    step: number,
    tickFraction: number,
  ) {
    const a = this.actors[s.owner];
    const hit = this.trace(
      s,
      x,
      z,
      shotSize(1 - (s.left - step * 0.5) / s.reach, s.kind),
      a,
      R.shotActorPadding,
      // Shots created during this tick start at the muzzle's current position.
      s.left === s.reach ? 0 : tickFraction,
    );
    if (!hit) return false;
    const progress = 1 - (s.left - step * hit.at) / s.reach;
    const strength = shotFalloff(progress, s.kind);
    const contact = {
      x: s.x + (x - s.x) * hit.at,
      z: s.z + (z - s.z) * hit.at,
    };
    if (hit.target) {
      this.hit(hit.target, a, s.wet * strength, a, 2.7, true, s.kind);
      this.emit(
        "shot-burst",
        contact,
        a.id,
        progress,
        hit.target.id,
        a.team,
        s.kind,
      );
      this.events[this.events.length - 1].angle = Math.atan2(s.vz, s.vx);
    } else if (hit.tank && s.score > 0) this.goal(a, s.score);
    else this.emit("splash", contact, a.id);
    return true;
  }
  private hit(
    b: Actor,
    a: Actor,
    wet: number,
    from: Point = a,
    push = 2.7,
    ordinary = true,
    weapon?: Shot["kind"],
  ) {
    if (b.out || b.protectedUntil > this.time) return;
    a.stats.hits++;
    const wetBefore = b.wet;
    let received = wet * (1 - (GEAR.coat.reduction[gearLevel(b, "coat") - 1] ?? 0));
    if (b.burstUntil > this.time && b.skill.shield > 0) {
      const blocked = Math.min(b.skill.shield, received);
      b.skill.shield -= blocked;
      received -= blocked;
      if (b.skill.shield === 0) this.emit("shield-break", b, b.id);
    }
    b.wet = Math.min(R.wetMax, b.wet + received);
    this.chargeBurst(a, b.wet - wetBefore);
    this.push(b, from, push);
    if (ordinary && b.crew === "rush") {
      if (b.skill.swift <= this.time) this.emit("rush-swift", b, b.id);
      b.skill.swift = this.time + CREW.rush.speedTime;
    } else b.slowUntil = this.time + R.hitSlowTime;
    b.lastHit = this.time;
    const effective = b.wet - wetBefore;
    if (effective > 0 && a.team !== b.team) {
      b.contributions.set(a.id, this.time);
      if (!this.duel) this.highlights.hit(a, b, effective, this.time);
    }
    this.emit("hit", b, a.id, wet, b.id, a.team, weapon);
    if (b.wet < R.wetMax) return;
    const shadowReturn = shadowReady(b, this.time);
    b.stats.deaths++;
    if (this.duel) {
      a.stats.tags++;
      this.scores[a.team]++;
    } else if (a.team !== b.team) {
      this.highlights.knockout(a, b, this.time, distance(b, TANKS[a.team]) <= HIGHLIGHT_RULES.guardianRange, this.surge);
      a.stats.tags++;
      const transfer = this.training ? 0 : Math.min(ECONOMY.transferCap, Math.floor(b.coins * ECONOMY.transferRate));
      b.coins -= transfer;
      this.credit(a, ECONOMY.knockout + transfer);
      for (const [id, at] of b.contributions) {
        const ally = this.actors[id];
        if (ally.team === a.team && id !== a.id && this.time - at < R.assistWindow) {
          ally.stats.assists++;
          this.highlights.assist(ally, this.time);
        }
      }
    }
    if (!this.duel) this.highlights.death(b);
    const skillReady = b.skill.ready, waterReady = b.skill.waterReady;
    b.out = R.reset;
    b.burstUntil = 0;
    b.momentum = 0;
    b.fill = false;
    this.departHose(b);
    if (a.crew === "steam") this.healSteam(a, CREW.steam.recovery);
    if (
      a.crew === "rush" &&
      b.skill.markedBy === a.id &&
      b.skill.markUntil > this.time
    ) {
      a.skill.ready = this.time;
      this.emit("skill-refresh", a, a.id);
    }
    b.skill = newCrewState();
    if (b.crew === "finn") b.skill.waterReady = waterReady;
    if (b.clockwork) {
      b.clockwork.action = undefined;
      b.clockwork.run = 0;
      b.clockwork.feedbackUntil = 0;
      this.clearTimeNode(b);
      b.skill.ready = skillReady;
    }
    this.emit("flag", b, a.id, undefined, b.id, b.team);
    if (shadowReturn) {
      this.reenter(b);
      this.emit("shadow-return", b, b.id);
    }
  }
  private goal(a: Actor, value: number) {
    if (this.duel) return;
    if (this.surge) value *= R.surgeTankFactor;
    const rival = this.scores[other(a.team)];
    const before = this.scores[a.team];
    this.scores[a.team] += value;
    a.stats.goal += value;
    a.tankCoinRemainder += value;
    const coins = Math.floor((a.tankCoinRemainder + 1e-9) / ECONOMY.tankPerCoin);
    if (coins) {
      a.tankCoinRemainder = Math.max(0, a.tankCoinRemainder - coins * ECONOMY.tankPerCoin);
      this.credit(a, coins);
    }
    const comeback = this.round === R.rounds && this.remaining <= HIGHLIGHT_RULES.comebackTime &&
      before < rival - 1e-8 && this.scores[a.team] > rival + 1e-8;
    this.highlights.goal(a, this.time, value, comeback);
    this.emit("goal", TANKS[other(a.team)], a.id, value, undefined, a.team);
  }
  lockGadget(a: Actor) {
    if (a.gadget === "soap") return;
    let nearest: Actor | undefined;
    let best =
      a.gadget === "balloon" ? (R.balloonReach as number) : R.bubbleReach;
    for (const enemy of this.actors) {
      if (
        enemy.team === a.team ||
        enemy.out ||
        enemy.protectedUntil > this.time ||
        shadowed(enemy, this.time)
      )
        continue;
      const d = distance(a, enemy);
      if (d <= best) {
        nearest = enemy;
        best = d;
      }
    }
    return nearest;
  }
  private deploy(a: Actor, aim: Point) {
    a.uses--;
    const to = gadgetLanding(
      a,
      aim,
      a.gadget === "balloon" ? R.balloonReach : R.bubbleReach,
    );
    if (a.gadget === "balloon") {
      this.balloons.push({
        id: ++this.sequence,
        owner: a.id,
        from: { x: a.x, z: a.z },
        to,
        x: a.x,
        z: a.z,
        age: 0,
      });
      this.emit("throw", a, a.id);
    } else {
      this.zones.push({
        id: ++this.sequence,
        kind: a.gadget,
        owner: a.id,
        born: this.time,
        until:
          this.time + (a.gadget === "soap" ? R.soapDuration : R.bubbleDuration),
        ...(a.gadget === "soap" ? { x: a.x, z: a.z } : to),
      });
      if (a.gadget === "bubble") {
        a.stats.support++;
      }
      this.emit(a.gadget, a.gadget === "soap" ? a : to, a.id);
    }
  }
  private botPlans = new Map<number, BotPlan>();
  private botNav = new Map<number, BotNav>();
  private defense = [new Set<number>(), new Set<number>()];
  private defenseAt = [-1, -1];

  private trackBotMovement(a: Actor, input: Input, dt: number) {
    let nav = this.botNav.get(a.id);
    if (!nav) {
      nav = { blocked: 0, failed: [], resetAt: 0 };
      this.botNav.set(a.id, nav);
    }
    const intendsToMove = Math.hypot(input.x, input.z) >= 0.25;
    const interrupted = a.out || a.fill || a.slide || a.hose >= 0 ||
      a.skill.frost > 0 || a.skill.stun > this.time;
    const progress = distance(a, a.previous);
    nav.blocked = intendsToMove && !interrupted && progress < 0.6 * dt ? nav.blocked + dt : 0;
    if (nav.blocked >= 0.6) {
      nav.failed = [...nav.failed.slice(-1), { ...a.navPoint }];
      nav.resetAt = this.time + 3;
      nav.blocked = 0;
      a.navAt = this.time;
    }
  }

  private botVisible(a: Actor, enemy: Actor) {
    return enemy.team !== a.team && !enemy.out && enemy.protectedUntil <= this.time &&
      !shadowed(enemy, this.time);
  }

  private clearLane(from: Point, to: Point, padding: number) {
    return !OBSTACLES.some((o) => contact(from.x, from.z, to.x, to.z, o, o.r + padding) < 1) &&
      !WALLS.some((wall) => wallContact(from, to.x, to.z, wall, padding) < 1);
  }

  private botDefends(a: Actor) {
    if (this.time >= this.defenseAt[a.team]) {
      const home = TANKS[a.team];
      const threats = this.actors.filter((enemy) =>
        this.botVisible(a, enemy) && distance(enemy, home) < 13 &&
        (this.clearLane(enemy, home, 0.2) || distance(enemy, home) < 7));
      const candidates = this.actors.filter((ally) =>
        ally.team === a.team && !this.human(ally) && !ally.out &&
        ally.wet < R.botWetRetreatAt && total(ally) >= WEAPONS[ally.weapon].costWater);
      candidates.sort((left, right) => distance(left, home) - distance(right, home));
      this.defense[a.team] = new Set(candidates.slice(0, Math.min(2, threats.length)).map((ally) => ally.id));
      this.defenseAt[a.team] = this.time + 0.58;
    }
    return this.defense[a.team].has(a.id);
  }

  private botPlan(a: Actor): BotPlan {
    const at = this.time + 0.23 + a.id * 0.019;
    const home = TANKS[a.team], tank = TANKS[other(a.team)];
    const w = WEAPONS[a.weapon];
    const allies = this.actors.filter((ally) => ally.team === a.team && !this.human(ally));
    const lane = allies.indexOf(a);
    const enemies = this.actors.filter((enemy) => this.botVisible(a, enemy));
    const nearest = (points: readonly Point[]) =>
      points.reduce((best, p) => distance(a, p) < distance(a, best) ? p : best);
    if ((a.wet > R.botWetRetreatAt && this.time - a.lastHit < 6) ||
      (this.botPlans.get(a.id)?.mode === "retreat" && a.wet > 40)) {
      const dest = nearest(DRY_ZONES.filter((p) => Math.sign(p.x) === Math.sign(home.x)));
      return { at, dest, target: -2, mode: "retreat" };
    }
    const water = total(a);
    const station = WEAPON_STATIONS[a.team];
    if (!this.surge && water < w.costWater * 2 && a.weaponReady <= this.time && distance(a, station) < 8) {
      const spare = [...a.ownedWeapons].find(id => {
        if (id === a.weapon) return false;
        const weapon = WEAPONS[id];
        const stored = a.storedWater.get(id);
        return (stored?.clips.reduce((sum, amount) => sum + amount, 0) ??
          weapon.capacity * weapon.clips) >= weapon.costWater * 2;
      });
      if (spare) {
        if (this.switchWeapon(a, spare)) return { at, dest: a, target: -2, mode: "fight" };
        return { at, dest: station, target: -2, mode: "fight" };
      }
    }
    const danger = enemies.some((enemy) => distance(a, enemy) < 6.5 && this.clearLane(a, enemy, 0.2));
    if (!this.surge && (water < w.costWater * 2.25 || (a.fill && !danger) ||
      (this.source(a) && water < capacity(a) * 0.65 && !danger))) {
      const safe = SOURCES.filter((p) => this.sourceAllowed(a, p) &&
        distance(p, BASES[other(a.team)]) > 8 &&
        !enemies.some((enemy) => distance(enemy, p) < 5));
      return { at, dest: nearest([BASES[a.team], ...safe]), target: -2, mode: "fill" };
    }
    const defend = this.botDefends(a);
    const candidates = enemies.filter((enemy) =>
      (!defend || distance(enemy, home) < 14) &&
      (defend || distance(enemy, BASES[other(a.team)]) > 5.5) &&
      distance(a, enemy) < Math.min(R.botEngageRange, w.reach * 0.94) &&
      this.clearLane(a, enemy, 0.21));
    candidates.sort((left, right) => distance(a, left) - distance(a, right));
    const enemy = candidates[0];
    const toward = a.team === 0 ? 1 : -1;
    const side = lane % 2 ? -1 : 1;
    const flanks = [2.7, 4.25, 5.55, 1.3];
    const lateral = flanks[lane] ?? 3;
    const forward = a.weapon === "bucket" ? 2.15 : 4.4;
    const positions = [
      { x: tank.x - toward * forward, z: side * lateral },
      { x: tank.x + toward * forward, z: side * lateral },
      { x: tank.x - toward * (forward + 0.9), z: -side * 2.9 },
    ].filter((p) => distance(p, tank) < w.reach - 0.25 && this.clearLane(p, tank, 0.28));
    const attack = positions[0] ?? { x: tank.x - toward * 4, z: side * 2 };
    const tankOpen = !defend && distance(a, tank) <
      Math.min(R.botGoalRange, (a.weapon === "charge" ? 15 : w.reach) - 0.2) && this.clearLane(a, tank, 0.22);
    const target = enemy && (defend || distance(a, enemy) < 5 || !tankOpen) ? enemy.id : tankOpen ? -1 : -2;
    let dest: Point = defend
      ? { x: home.x + toward * (4 + lane % 2), z: side * (2.4 + lateral * 0.4) }
      : attack;
    if (enemy && target === enemy.id && (defend || distance(enemy, home) >= 12)) {
      const range = distance(a, enemy);
      const ideal = a.weapon === "bucket" ? 3.3 : Math.min(7.5, w.reach * 0.57);
      if (range > ideal + 0.8) {
        const approach = (range - ideal) / range;
        const chase = { x: a.x + (enemy.x - a.x) * approach, z: a.z + (enemy.z - a.z) * approach };
        if (!defend || distance(chase, home) < 10.5) dest = chase;
      }
      else if (range < ideal - 1) {
        dest = { x: a.x + (a.x - enemy.x) * 0.42, z: a.z + (a.z - enemy.z) * 0.42 };
      } else dest = { x: a.x, z: a.z };
    } else if (tankOpen && distance(a, tank) < w.reach * 0.67) dest = { x: a.x, z: a.z };
    return { at, dest, target, mode: "fight" };
  }

  private botSkill(a: Actor, target?: Actor) {
    if (!a.crew || this.skillProblem(a)) return false;
    const range = target ? distance(a, target) : Infinity;
    switch (a.crew) {
      case "steam":
        return a.wet > 36 || (range < CREW.steam.radius && a.wet > 17) ||
          this.actors.some((ally) => ally.team === a.team && !ally.out &&
            ally.wet > 40 && distance(a, ally) <= CREW.steam.radius);
      case "rush": return range < CREW.rush.reach && range > 2.1 && a.wet < 68;
      case "pulse": return range < CREW.pulse.reach && !!target && (target.wet > 29 || range < 4.5);
      case "snowball": return range < CREW.snowball.radius + 4 && range > 2;
      case "finn":
        return range < CREW.finn.radius * 0.85 ||
          (a.clips[a.clip] < WEAPONS[a.weapon].costWater && range < 12);
      case "shadow": return a.wet > 63 || (a.wet > 32 && range < 4);
      case "overclock":
        return a.wet < 55 && (range < 10 || (a.fill && a.fillProgress < 0.5));
    }
  }

  private bot(a: Actor): Input {
    const i: Input = { ...neutral, aim: a.aiTarget };
    const w = WEAPONS[a.weapon];
    if (a.clips[a.clip] < w.costWater && Math.max(...a.clips) >= w.costWater && !a.fill && !this.source(a))
      i.reload = true;
    let plan = this.botPlans.get(a.id);
    if (!plan || this.time >= plan.at) {
      plan = this.botPlan(a);
      this.botPlans.set(a.id, plan);
    }
    if (plan.mode === "fill" && this.source(a)) {
      i.reload = !a.fill && total(a) < capacity(a) - 0.01;
      i.skill = a.fill && a.crew === "overclock" && this.botSkill(a);
      return i;
    }
    if (plan.mode === "retreat" && dryAt(a)) {
      i.skill = a.crew === "steam" && this.botSkill(a);
      return i;
    }
    const target = plan.target >= 0 ? this.actors[plan.target] : undefined;
    const destination = plan.dest;
    const visible = target && this.botVisible(a, target) ? target : undefined;
    const aim = visible ?? (plan.target === -1 ? TANKS[other(a.team)] : undefined);
    i.aim = aim ?? destination;
    if (plan.target !== a.seenTarget) {
      a.seenTarget = plan.target;
      a.seenAt = this.time;
      a.aimAt = 0;
    }
    const reacted = this.time - a.seenAt >= R.botReact;
    i.skill = (reacted || plan.mode === "retreat") && this.botSkill(a, visible);
    const available = this.surge || a.clips[a.clip] + a.pack >= w.costWater;
    if (aim && reacted && available && !i.skill && a.skill.veilUntil <= this.time) {
      const range = distance(a, aim);
      if (this.time >= a.aimAt) {
        a.aimAt = this.time + 0.24;
        const error = visible ? Math.max(R.botAccuracy, Math.atan2(0.95, range)) : R.botAccuracy * 0.32;
        a.aimAngle = Math.atan2(aim.z - a.z, aim.x - a.x) + (this.random() * 2 - 1) * error;
      }
      const dx = Math.cos(a.aimAngle), dz = Math.sin(a.aimAngle);
      i.aim = { x: a.x + dx * 12, z: a.z + dz * 12 };
      const trigger = a.shot <= 1 / 60 && this.time >= a.aiAt;
      const held = a.weapon === "electric" && this.time > a.aiAt - 0.23;
      const reach = a.weapon === "charge" && !visible ? 15 : w.reach;
      const padding = a.weapon === "charge" ? R.chargeBeamRadius :
        a.weapon === "bucket" ? 0 : shotSize(range / reach, a.weapon);
      const end = { x: a.x + dx * Math.min(range, reach), z: a.z + dz * Math.min(range, reach) };
      const origin = a.weapon === "bucket" ? a : wetOrigin(a, dx, dz);
      const impact = a.weapon === "bucket" ? undefined : this.trace(origin, end.x, end.z, padding, a);
      const clear = range <= reach && this.clearLane(origin, aim, padding) &&
        (!impact || !!impact.target || !!impact.tank) && this.clearLane(origin, end, padding);
      if (a.weapon === "charge") {
        i.fire = a.charge > 0 || (clear && trigger);
        if (clear && a.charge >= R.chargeMax) {
          i.fire = false;
          i.release = true;
        }
      } else if (clear) {
        i.fire = held;
        i.press = trigger;
      }
      if (i.press || i.release)
        a.aiAt = this.time + R.botThinkDelay * (0.93 + this.random() * 0.23);
    }
    // Hold an existing charge until a clear shot returns. Refill cancels it.
    if (a.weapon === "charge" && a.charge && !i.release && plan.mode !== "fill") i.fire = true;
    if (visible && reacted && a.uses && this.clearLane(a, visible, 0.2)) {
      const range = distance(a, visible);
      i.gadget = a.gadget === "soap" ? range > 4 && range < 8 :
        a.wet > 32 && range < (a.gadget === "balloon" ? R.balloonReach : R.bubbleReach);
    }

    a.aiTarget = destination;
    if (distance(a, destination) > 0.68) {
      if (this.time >= a.navAt) {
        const nav = this.botNav.get(a.id);
        if (nav && this.time >= nav.resetAt) nav.failed = [];
        const next = routeStep(a, destination, nav?.failed);
        a.navAt = this.time + (next ? 0.36 + 0.022 * a.id : 0.7);
        a.navPoint = next ?? { x: a.x, z: a.z };
      }
      const angle = Math.atan2(a.navPoint.z - a.z, a.navPoint.x - a.x);
      const pace = Math.min(i.fire || i.press ? 0.67 : 1, distance(a, a.navPoint) / 0.95);
      i.x = Math.cos(angle) * pace;
      i.z = Math.sin(angle) * pace;
      if (a.boost > 0 && !i.fire && distance(a, a.navPoint) > 6)
        i.slide = a.slideCd === 0;
    }
    return i;
  }
}
