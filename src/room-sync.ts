import { type Weapon } from "./config.ts";
import { neutral, type Actor, type CrewState, type Event, type Input, type Match } from "./game.ts";
import { validInput } from "./duel-protocol.ts";
import type { RoomLink } from "./room-link.ts";
import { importantEvent, inputEdges, MAX_ROOM_MESSAGE, ROOM_STEP, type RoomSetup, type ShopAction } from "./room-protocol.ts";
import { type Offer } from "./shop.ts";

const actorFields = [
  "x", "z", "angle", "vx", "vz", "weapon", "clips", "clip", "wet", "momentum", "momentumUntil", "burstUntil",
  "slowUntil", "out", "protectedUntil", "weaponReady", "resistance", "pack", "gadget", "uses", "coins",
  "charge", "dry", "shot", "slide", "slideCd", "slideAngle", "boost", "fill", "fillProgress", "swap", "swapFrom",
  "hose", "hoseUntil", "clockwork", "gearLevels", "skillLevels", "weaponLevels",
] as const satisfies readonly (keyof Actor)[];
const skillFields = [
  "ready", "stun", "shield", "swift", "markedBy", "markUntil", "inWater", "waterContact", "waterReady",
  "frost", "action", "veilUntil", "aliveSince",
] as const satisfies readonly (keyof CrewState)[];
const cut = (n: number) => Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null;
type Position = { x: number; z: number };
type Snapshot = {
  seq: number;
  clock: [number, number, number, boolean, number, Match["winner"]];
  scores: Match["scores"];
  actors: unknown[][];
  skills: (number | boolean | null)[][];
  stats?: Actor["stats"][];
  shots: [number, number, number, number, number, number, number, number, Match["shots"][number]["kind"]][];
  beams: Match["beams"];
  zones: Match["zones"];
  balloons: Match["balloons"];
  supply?: Match["supply"];
  hoses: number[];
  applied: number[];
  warps: number[];
  effects: Event[];
  shop?: ["buy" | "ready", number];
};
type Personal = { cards: (Offer | null)[]; weapons: Weapon[]; refresh: boolean; ready: boolean; round: number; version: number };
type Payload =
  | { k: "input"; seq: number; value: Input }
  | { k: "edge"; id: number; value: Input }
  | { k: "action"; id: number; round: number; value: ShopAction }
  | { k: "ack"; id: number }
  | { k: "events"; id: number; values: Event[] }
  | { k: "state"; value: Snapshot }
  | { k: "final"; id: number; value: Snapshot; personal?: Personal }
  | { k: "private"; value: Personal }
  | { k: "sync" };
type Reliable = Extract<Payload, { id: number }>;
type Pending = { packet: string; peer: string; sent: number; expiry: number };

const keepEdges = (target: Input, source: Input) => {
  for (const key of inputEdges) if (source[key]) target[key] = true;
  if (source.gadget) target.gadgetAim = source.gadgetAim;
};
function clearEdges(input: Input) {
  for (const key of inputEdges) input[key] = false;
  input.gadgetAim = undefined;
}
const sensiblePoint = (p: unknown): p is Position => !!p && typeof p === "object" &&
  ["x", "z"].every(key => Number.isFinite((p as Record<string, number>)[key]) && Math.abs((p as Record<string, number>)[key]) <= 256);

export class RoomSync {
  private input: Input = { ...neutral };
  private readonly remote = new Map<number, Input>();
  private readonly remoteEdges = new Map<number, Input[]>();
  private readonly roomInputs = new Map<number, Input>();
  private readonly remoteAt: number[] = [];
  private readonly inputSeq: number[] = [];
  private readonly applied: number[] = [];
  private readonly warps: number[] = [];
  private readonly lastWarps: number[] = [];
  private readonly players: Map<string, number>;
  private readonly pending = new Map<number, Pending>();
  private readonly seen = new Map<string, Set<number>>();
  private readonly privateLast = new Map<string, string>();
  private privateVersion = 0;
  private appliedPrivate = 0;
  private id = 0;
  private seq = 0;
  private lastSnapshot = 0;
  private lastStats = 0;
  private nextInput = 0;
  private nextRequest = 0;
  private nextSnapshot = 0;
  private nextPrivate = 0;
  private updatedAt = 0;
  private receivedAt = -Infinity;
  private interpolation = 50;
  private accumulator = 0;
  private important: Event[] = [];
  private effects: Event[] = [];
  private history: { seq: number; input: Input; dt: number }[] = [];
  private predicted?: Actor;
  private correction = { x: 0, z: 0 };
  private lastFrame?: Snapshot;
  private started = false;
  private finished = false;
  awaitingState = false;
  private inputOffset = Math.floor(Date.now());
  readonly metrics = { simulationMs: 0, steps: 0, encodeMs: 0, encoded: 0, decodeMs: 0, decoded: 0 };

  private readonly link: RoomLink;
  readonly setup: RoomSetup;
  readonly match: Match;
  private readonly onEvent: (e: Event) => void;
  private readonly changedShop: () => void;

  constructor(link: RoomLink, setup: RoomSetup, match: Match, onEvent: (e: Event) => void, changedShop: () => void) {
    this.link = link;
    this.setup = setup;
    this.match = match;
    this.onEvent = onEvent;
    this.changedShop = changedShop;
    this.players = new Map(setup.players.map(p => [p.member, p.id]));
    link.onPacket = (from, packet) => this.receive(from, packet);
  }

  get host() { return this.link.host; }
  get game() { return this.setup.game; }
  get shopReady() { return this.host ? this.match.hasReadiedShop(this.match.player.id) : this.guestShopReady; }
  private guestShopReady = false;

  start(now: number) {
    if (this.started) return;
    this.started = true;
    this.updatedAt = now;
    if (!this.host) {
      this.awaitingState = true;
      this.link.peerSend(this.link.lobby!.host, this.encode({ k: "sync" }), true);
    }
  }

  roster() {
    if (!this.host) return;
    for (const p of this.setup.players) {
      const connected = this.link.lobby?.members.some(m => m.id === p.member && m.connected) ?? false;
      this.match.setConnected(p.id, connected);
      if (!connected) {
        this.remote.delete(p.id);
        this.remoteEdges.delete(p.id);
        this.privateLast.delete(p.member);
      }
    }
  }

  action(value: ShopAction) {
    if (this.host) this.applyAction(this.match.player, value);
    else this.reliable(this.link.lobby!.host, { k: "action", id: ++this.id + this.inputOffset * 1000, round: this.match.shop.round, value });
  }

  private applyAction(actor: Actor, value: ShopAction) {
    if (value.action === "weapon") {
      const count = this.match.events.length;
      this.match.switchWeapon(actor, value.weapon as Weapon);
      for (let i = count; i < this.match.events.length; i++) this.event(this.match.events[i]);
    } else {
      const count = this.match.events.length;
      if (!this.match.roomShopAction(actor, value.action, "slot" in value ? value.slot : undefined, "offer" in value ? value.offer : undefined)) return;
      for (let i = count; i < this.match.events.length; i++) this.event(this.match.events[i]);
      if (actor === this.match.player) this.changedShop();
    }
  }

  private encode(body: Payload) { return JSON.stringify({ game: this.game, ...body }); }
  private reliable(peer: string, body: Reliable) {
    const packet = this.encode(body);
    if (packet.length > MAX_ROOM_MESSAGE) return;
    const now = performance.now();
    if (this.pending.size >= 512) this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(body.id, { peer, packet, sent: now, expiry: now + (body.k === "edge" ? 1800 : 15_000) });
    this.link.peerSend(peer, packet, true);
  }
  private retry(now: number) {
    for (const [id, p] of this.pending) {
      if (now >= p.expiry) this.pending.delete(id);
      else if (now - p.sent >= 600 && this.link.lobby?.members.some(m => m.id === p.peer && m.connected)) {
        p.sent = now;
        this.link.peerSend(p.peer, p.packet, true);
      }
    }
  }

  private receive(from: string, raw: string) {
    const actorId = this.players.get(from);
    if (actorId === undefined || from === this.link.id || !this.link.lobby?.members.some(m => m.id === from && m.connected) ||
        !this.host && from !== this.link.lobby?.host) return;
    const began = performance.now();
    let data: Payload & { game?: string };
    try { data = JSON.parse(raw); } catch { return; }
    if (data?.game !== this.game) return;
    if (data.k === "state" || data.k === "final") {
      this.metrics.decodeMs += performance.now() - began;
      this.metrics.decoded++;
    }
    if (data.k === "ack") {
      if (this.pending.get(data.id)?.peer === from) this.pending.delete(data.id);
      return;
    }
    if (this.host) {
      if (data.k === "sync" && this.lastFrame) {
        if (this.finished) this.sendFinal(from, this.lastFrame);
        else this.link.peerSend(from, this.encode({ k: "state", value: this.lastFrame }), true);
        this.sendPersonal(from, true);
      }
      if (data.k === "input" && validInput(data.value) && Number.isSafeInteger(data.seq) &&
          data.seq > (this.inputSeq[actorId] ?? -1)) {
        this.inputSeq[actorId] = data.seq;
        const input: Input = { ...neutral, x: data.value.x, z: data.value.z, aim: data.value.aim,
          fire: data.value.fire, autoFill: data.value.autoFill };
        this.remote.set(actorId, input);
        this.remoteAt[actorId] = began;
      }
      if (data.k === "edge" && validInput(data.value) && typeof data.value.gadget === "boolean" && this.once(from, data.id)) {
        let queue = this.remoteEdges.get(actorId);
        if (!queue) this.remoteEdges.set(actorId, queue = []);
        if (data.value.gadget && !sensiblePoint(data.value.gadgetAim)) data.value.gadgetAim = undefined;
        if (queue.length < 16 && this.match.shop.phase === "play") queue.push(data.value);
      }
      if (data.k === "action" && data.value && this.once(from, data.id)) {
        const action = data.value;
        if (action.action === "weapon" && typeof action.weapon === "string" ||
          data.round === this.match.shop.round && (action.action === "ready" || action.action === "refresh" ||
            action.action === "buy" && Number.isInteger(action.slot) &&
            action.slot >= 0 && action.slot < 3 && typeof action.offer === "string"))
          this.applyAction(this.match.actors[actorId], action);
      }
      return;
    }
    if (!this.started) return;
    if (data.k === "state") this.receiveSnapshot(data.value, began);
    if (data.k === "events" && Array.isArray(data.values) && this.once(from, data.id))
      for (const event of data.values) this.onEvent(event);
    if (data.k === "private") this.receivePersonal(data.value);
    if (data.k === "final" && this.once(from, data.id)) {
      this.receiveSnapshot(data.value, began);
      if (data.personal) this.receivePersonal(data.personal);
    }
  }

  private once(peer: string, id: number) {
    if (!Number.isSafeInteger(id) || id < 1) return false;
    this.link.peerSend(peer, this.encode({ k: "ack", id }), true);
    let seen = this.seen.get(peer);
    if (!seen) this.seen.set(peer, seen = new Set());
    if (seen.has(id)) return false;
    seen.add(id);
    if (seen.size > 512) seen.delete(seen.values().next().value!);
    return true;
  }

  advance(now: number, input: Input) {
    if (!this.started) return;
    const elapsed = Math.min(.1, Math.max(0, (now - this.updatedAt) / 1000));
    this.updatedAt = now;
    this.retry(now);
    if (this.host) {
      if (this.finished) return;
      const previous = this.input;
      this.input = { ...input };
      keepEdges(this.input, previous);
      this.accumulator = Math.min(this.accumulator + elapsed, 5 * ROOM_STEP);
      const started = performance.now();
      let steps = 0;
      while (this.accumulator >= ROOM_STEP && this.match.winner === null) {
        if (this.match.shop.phase !== "play") {
          this.remoteEdges.clear();
          this.match.advanceRoomShop(ROOM_STEP);
        } else {
          this.roomInputs.clear();
          for (const [id, remote] of this.remote) {
            if (now - (this.remoteAt[id] ?? now) > 750) {
              remote.x = remote.z = 0;
              remote.fire = false;
            }
            this.roomInputs.set(id, remote);
          }
          for (const [id, queue] of this.remoteEdges) {
            const edge = queue.shift();
            if (!edge) continue;
            const controls = { ...(this.remote.get(id) ?? neutral), aim: edge.aim };
            keepEdges(controls, edge);
            this.roomInputs.set(id, controls);
          }
          this.match.step(ROOM_STEP, this.input, neutral, this.roomInputs);
          for (const event of this.match.events) this.event(event);
        }
        clearEdges(this.input);
        for (const id of this.remote.keys()) this.applied[id] = this.inputSeq[id];
        this.accumulator -= ROOM_STEP;
        steps++;
      }
      if (steps) {
        this.metrics.simulationMs += performance.now() - started;
        this.metrics.steps += steps;
      }
      if (now >= this.nextSnapshot || this.match.winner !== null) this.flush(now);
    } else if (this.match.winner === null) {
      if (this.awaitingState && now >= this.nextRequest) {
        this.nextRequest = now + 500;
        this.link.peerSend(this.link.lobby!.host, this.encode({ k: "sync" }), true);
      }
      if (inputEdges.some(key => input[key])) {
        this.reliable(this.link.lobby!.host, { k: "edge", id: ++this.id + this.inputOffset * 1000, value: input });
      }
      if (now >= this.nextInput) {
        this.nextInput = now + 29;
        this.seq++;
        const value = { ...input };
        clearEdges(value);
        this.link.peerSend(this.link.lobby!.host, this.encode({ k: "input", seq: this.inputOffset + this.seq, value }));
      }
      if (this.predicted && !this.awaitingState && this.match.shop.phase === "play") {
        const seq = this.inputOffset + this.seq + (this.nextInput - now > 28 ? 0 : 1);
        this.history.push({ seq, input, dt: elapsed });
        if (this.history.length > 24) this.history.shift();
        this.match.predictActor(this.predicted, elapsed, input);
        this.applyPrediction(elapsed);
      }
    }
  }

  private event(event: Event) {
    this.onEvent(event);
    if (event.owner !== undefined && (event.kind === "skill-rush" || event.kind === "return" ||
        event.kind === "shadow-return" || event.kind === "time-rewind")) {
      this.warps[event.owner] = (this.warps[event.owner] ?? 0) + 1;
    }
    const list = importantEvent(event) ? this.important : this.effects;
    if (list.length < 192) list.push(event);
  }

  private snapshot(withStats: boolean): Snapshot {
    const m = this.match;
    const actors = m.actors.map(a => actorFields.map(key => {
      const value = a[key];
      return typeof value === "number" ? cut(value) : value;
    }));
    const shots: Snapshot["shots"] = m.shots.map(s => [
      s.id, s.owner, cut(s.x)!, cut(s.z)!, cut(s.vx)!, cut(s.vz)!, cut(s.left)!, s.reach, s.kind,
    ]);
    return {
      seq: ++this.seq,
      clock: [m.time, m.round, m.remaining, m.surge, m.countdown, m.winner],
      scores: m.scores, actors, shots,
      skills: m.actors.map(a => skillFields.map(key => {
        const value = a.skill[key];
        return typeof value === "number" ? cut(value) : value;
      })),
      stats: withStats ? m.actors.map(a => a.stats) : undefined,
      beams: m.beams, zones: m.zones, balloons: m.balloons, supply: m.supply, hoses: m.hoseReady,
      applied: this.applied, warps: this.warps, effects: this.effects,
      shop: m.shop.phase === "play" ? undefined : [m.shop.phase, m.shop.remaining],
    };
  }

  private personal(peer: string): Personal | undefined {
    const id = this.players.get(peer);
    if (id === undefined) return;
    const actor = this.match.actors[id], shop = this.match.playerShop(actor);
    return { cards: shop?.cards.map(card => card ?? null) ?? [], weapons: [...actor.ownedWeapons],
      refresh: shop?.canRefresh ?? false, ready: this.match.hasReadiedShop(id), round: shop?.round ?? 0, version: 0 };
  }
  private sendPersonal(peer: string, force: boolean) {
    const value = this.personal(peer);
    if (!value) return;
    const key = JSON.stringify(value);
    if (!force && key === this.privateLast.get(peer)) return;
    this.privateLast.set(peer, key);
    value.version = ++this.privateVersion;
    this.link.peerSend(peer, this.encode({ k: "private", value }), true);
  }

  private sendFinal(peer: string, value: Snapshot) {
    const personal = this.personal(peer);
    if (personal) personal.version = ++this.privateVersion;
    this.reliable(peer, { k: "final", id: ++this.id, value, personal });
  }

  private flush(now: number) {
    const peers = this.link.lobby?.members.filter(p => p.connected && p.id !== this.link.id) ?? [];
    const interval = peers.length > 4 ? 50 : 44;
    this.nextSnapshot = Math.max(this.nextSnapshot + interval, now + interval / 2);
    if (peers.length || this.match.winner !== null) {
      const regularPrivate = now >= this.nextPrivate;
      if (regularPrivate) this.nextPrivate = now + 1000;
      const started = performance.now();
      const value = this.lastFrame = this.snapshot(regularPrivate || this.match.winner !== null);
      const packet = this.encode({ k: "state", value });
      this.metrics.encodeMs += performance.now() - started;
      this.metrics.encoded++;
      this.link.broadcast(packet);
      for (const p of peers) {
        if (this.important.length) this.reliable(p.id, { k: "events", id: ++this.id, values: this.important });
        this.sendPersonal(p.id, regularPrivate);
        if (value.clock[5] !== null) this.sendFinal(p.id, value);
      }
    }
    this.important = [];
    this.effects = [];
    if (this.match.winner !== null) {
      this.finished = true;
      this.link.send({ type: "finish", game: this.game });
    }
  }

  private receivePersonal(value: Personal) {
    if (value.version <= this.appliedPrivate) return;
    this.appliedPrivate = value.version;
    const shop = this.match.shop;
    const cards = value.cards.map(o => o ?? undefined);
    const changed = shop.round !== value.round || this.guestShopReady !== value.ready ||
      JSON.stringify(shop.cards) !== JSON.stringify(cards) || shop.canRefresh !== value.refresh;
    shop.cards = cards;
    shop.round = value.round;
    shop.canRefresh = value.refresh;
    this.guestShopReady = value.ready;
    this.match.player.ownedWeapons = new Set(value.weapons);
    if (changed) this.changedShop();
  }

  private receiveSnapshot(value: Snapshot, now: number) {
    if (value.stats && value.seq > this.lastStats) {
      this.lastStats = value.seq;
      value.stats.forEach((stats, id) => { this.match.actors[id].stats = stats; });
    }
    if (value.seq <= this.lastSnapshot) return;
    this.lastSnapshot = value.seq;
    this.awaitingState = false;
    const m = this.match;
    const blend = this.blend(now);
    const previous = m.actors.map(a => ({ x: a.previous.x + (a.x - a.previous.x) * blend, z: a.previous.z + (a.z - a.previous.z) * blend }));
    [m.time, m.round, m.remaining, m.surge, m.countdown, m.winner] = value.clock;
    m.scores = value.scores;
    const stage = value.shop;
    m.shop.phase = stage?.[0] ?? "play";
    m.shop.remaining = stage?.[1] ?? 0;
    let localWarp = false;
    value.actors.forEach((fields, i) => {
      const actor = m.actors[i];
      actorFields.forEach((key, index) => {
        (actor as unknown as Record<string, unknown>)[key] = fields[index] ?? undefined;
      });
      const skill = actor.skill as unknown as Record<string, number | boolean>;
      for (const [index, key] of skillFields.entries()) skill[key] = value.skills[i][index] ?? 0;
      const warp = (value.warps[i] ?? 0) !== (this.lastWarps[i] ?? 0);
      this.lastWarps[i] = value.warps[i];
      if (actor === m.player) localWarp = warp;
      actor.previous = !warp && Math.hypot(actor.x - previous[i].x, actor.z - previous[i].z) < 2.4
        ? previous[i] : { x: actor.x, z: actor.z };
    });
    const shots = new Map(m.shots.map(s => [s.id, s]));
    m.shots = value.shots.map(([id, owner, x, z, vx, vz, left, reach, kind]) => {
      const old = shots.get(id);
      return { id, owner, x, z, vx, vz, left, reach, kind, wet: 0, score: 0,
        previous: old ? { x: old.previous.x + (old.x - old.previous.x) * blend, z: old.previous.z + (old.z - old.previous.z) * blend } : { x, z } };
    });
    m.beams = value.beams;
    m.zones = value.zones;
    m.balloons = value.balloons;
    m.hoseReady = value.hoses;
    m.supply = value.supply;
    if (this.receivedAt > 0) this.interpolation += (Math.max(30, Math.min(130, now - this.receivedAt)) - this.interpolation) * .15;
    this.receivedAt = now;
    const p = m.player;
    const ack = value.applied[p.id] ?? -1;
    this.history = this.history.filter(entry => entry.seq > ack);
    const prior = this.predicted;
    const next = this.predicted = { ...p };
    const snap = !prior || localWarp || p.out !== 0 || Math.hypot(prior.x - next.x, prior.z - next.z) >= 2.4 ||
      p.hose >= 0 || m.countdown > 0 || m.shop.phase !== "play";
    if (snap) this.history = [];
    else for (const entry of this.history) m.predictActor(next, entry.dt, entry.input);
    this.correction.x = snap ? 0 : previous[p.id].x - next.x;
    this.correction.z = snap ? 0 : previous[p.id].z - next.z;
    this.applyPrediction(0);
    for (const event of value.effects) this.onEvent(event);
  }

  private applyPrediction(dt: number) {
    const next = this.predicted;
    if (!next) return;
    const a = this.match.player;
    const decay = Math.exp(-dt * 22);
    this.correction.x *= decay;
    this.correction.z *= decay;
    a.x = a.previous.x = next.x + this.correction.x;
    a.z = a.previous.z = next.z + this.correction.z;
  }

  blend(now: number) {
    return this.host ? Math.min(1, this.accumulator / ROOM_STEP) : Math.max(0, Math.min(1, (now - this.receivedAt) / this.interpolation));
  }

  close() {
    this.link.onPacket = undefined;
    this.pending.clear();
  }
}
