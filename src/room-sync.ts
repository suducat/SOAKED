import { type Weapon } from "./config.ts";
import { neutral, type Actor, type CrewState, type Event, type Input, type Match } from "./game.ts";
import { validInput } from "./duel-protocol.ts";
import type { RoomLink } from "./room-link.ts";
import { importantEvent, inputEdges, MAX_ROOM_MESSAGE, ROOM_STEP, type RoomSetup, type ShopAction } from "./room-protocol.ts";
import { type Offer } from "./shop.ts";

const actorFields = [
  "x", "z", "angle", "vx", "vz", "weapon", "clips", "clip", "wet", "momentum", "momentumUntil", "burstUntil",
  "slowUntil", "out", "protectedUntil", "pack", "gadget", "uses",
  "charge", "dry", "shot", "slide", "slideCd", "slideAngle", "boost", "fill", "fillProgress", "swap", "swapFrom",
  "hose", "hoseUntil", "clockwork",
] as const satisfies readonly (keyof Actor)[];
const slowFields = ["weaponReady", "resistance", "coins", "gearLevels", "skillLevels", "weaponLevels", "stats"] as const;
const skillFields = [
  "ready", "stun", "shield", "swift", "markedBy", "markUntil", "inWater", "waterContact", "waterReady",
  "frost", "action", "veilUntil", "aliveSince",
] as const satisfies readonly (keyof CrewState)[];
const cut = (n: number) => Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null;
type Position = { x: number; z: number };
type Snapshot = {
  seq: number;
  tick: number;
  waiting?: boolean;
  clock: [number, number, number, boolean, number, Match["winner"]];
  scores: Match["scores"];
  actors: unknown[][];
  skills: (number | boolean | null)[][];
  slow?: unknown[][];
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
  | { k: "input-ticks"; ticks: WireInput[] }
  | { k: "slow"; seq: number; values: unknown[][] }
  | { k: "edge"; id: number; value: Input }
  | { k: "action"; id: number; round: number; value: ShopAction }
  | { k: "ack"; id: number }
  | { k: "events"; id: number; values: Event[] }
  | { k: "state"; value: Snapshot }
  | { k: "final"; id: number; value: Snapshot; personal?: Personal }
  | { k: "private"; value: Personal }
  | { k: "sync"; version: 2 }
  | { k: "applied-state"; seq: number };
type WireInput = [seq: number, x: number, z: number, aimX: number, aimZ: number, flags: number];
type InputTick = { seq: number; input: Input };
export type VisualPose = { x: number; z: number; vx: number; vz: number; angle: number };
type PoseFrame = { tick: number; poses: VisualPose[]; warps: number[] };
const MAX_HISTORY = 120;
const TICK_MS = ROOM_STEP * 1000;
const poseOf = ({ x, z, vx, vz, angle }: VisualPose): VisualPose => ({ x, z, vx, vz, angle });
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
  private readonly remote = new Map<number, Map<number, Input>>();
  private readonly remoteEdges = new Map<number, Input[]>();
  private readonly roomInputs = new Map<number, Input>();
  private readonly expected: number[] = [];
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
  private clientTick = 0;
  private serverTick = 0;
  private predictAt = 0;
  private nextRequest = 0;
  private nextSnapshot = 0;
  private nextPrivate = 0;
  private slowDirty = true;
  private stageKey = "";
  private hostWaiting = false;
  private nextStartupAck = 0;
  private readonly obsoleteGuests = new Set<string>();
  private readonly initialized = new Set<string>();
  private updatedAt = 0;
  private receivedAt = -Infinity;
  private interpolation = 100;
  private clockOffset?: number;
  private renderTick = -Infinity;
  private renderAt = 0;
  private starving = false;
  private readonly timeline: PoseFrame[] = [];
  private readonly visual: VisualPose[] = [];
  private readonly activeShots = new Set<number>();
  private readonly shotCache = new Map<number, Match["shots"][number]>();
  private readonly seenGaps = new Set<number>();
  private accumulator = 0;
  private important: Event[] = [];
  private effects: Event[] = [];
  private history: InputTick[] = [];
  private predicted?: Actor;
  private correction = { x: 0, z: 0 };
  private lastFrame?: Snapshot;
  private started = false;
  private finished = false;
  awaitingState = false;
  snapshotIssue = "";
  private inputOffset = Math.floor(Date.now());
  readonly metrics = { simulationMs: 0, steps: 0, encodeMs: 0, encoded: 0, decodeMs: 0, decoded: 0, rejected: 0, applyMs: 0, applied: 0, gaps: 0, reordered: 0, snapshotBytes: 0,
    maxSnapshotBytes: 0, inputSent: 0, inputReceived: 0, inputUnderflow: 0, error: 0, maxError: 0,
    resets: 0, buffered: 0, underruns: 0, frames: 0, longFrames: 0 };

  private readonly link: RoomLink;
  readonly setup: RoomSetup;
  readonly match: Match;
  private readonly onEvent: (e: Event) => void;
  private readonly changedShop: () => void;
  private readonly clock: () => number;

  constructor(link: RoomLink, setup: RoomSetup, match: Match, onEvent: (e: Event) => void, changedShop: () => void, clock = () => performance.now()) {
    this.link = link;
    this.setup = setup;
    this.match = match;
    this.onEvent = onEvent;
    this.changedShop = changedShop;
    this.clock = clock;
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
      this.sendControl(this.link.lobby!.host, { k: "sync", version: 2 });
    }
  }

  get waitingForGuests() {
    return this.host && (this.link.lobby?.members.some(p =>
      p.id !== this.link.id && p.connected && this.players.has(p.id) && !this.initialized.has(p.id)) ?? false);
  }

  get joining() { return this.host ? this.waitingForGuests && this.match.time === 0 : this.awaitingState || this.hostWaiting; }

  private sendControl(peer: string, body: Payload) {
    const packet = this.encode(body);
    if (this.link.controlSend) this.link.controlSend(peer, packet);
    else this.link.peerSend(peer, packet, true);
  }

  roster() {
    if (!this.host) return;
    for (const p of this.setup.players) {
      const connected = this.link.lobby?.members.some(m => m.id === p.member && m.connected) ?? false;
      this.match.setConnected(p.id, connected);
      if (!connected) {
        this.initialized.delete(p.member);
        this.obsoleteGuests.delete(p.member);
        this.remote.delete(p.id);
        delete this.expected[p.id];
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
      this.slowDirty = true;
      if (actor === this.match.player) this.changedShop();
    }
  }

  private encode(body: Payload) { return JSON.stringify({ game: this.game, ...body }); }
  private reliable(peer: string, body: Reliable) {
    const packet = this.encode(body);
    if (packet.length > MAX_ROOM_MESSAGE) return;
    const now = this.clock();
    if (this.pending.size >= 512) this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(body.id, { peer, packet, sent: now, expiry: now + (body.k === "edge" ? 1800 : 15_000) });
    this.link.peerSend(peer, packet, true);
  }
  private retry(now: number) {
    for (const [id, p] of this.pending) {
      if (now >= p.expiry) this.pending.delete(id);
      else if (now - p.sent >= 1200 && this.link.lobby?.members.some(m => m.id === p.peer && m.connected)) {
        p.sent = now;
        this.link.peerSend(p.peer, p.packet, true);
      }
    }
  }

  private receive(from: string, raw: string) {
    const actorId = this.players.get(from);
    if (actorId === undefined || from === this.link.id || !this.link.lobby?.members.some(m => m.id === from && m.connected) ||
        !this.host && from !== this.link.lobby?.host) return;
    const began = this.clock();
    const parseAt = performance.now();
    let data: Payload & { game?: string };
    try { data = JSON.parse(raw); } catch { return; }
    if (data?.game !== this.game) return;
    if (data.k === "state") {
      this.metrics.decodeMs += performance.now() - parseAt;
      this.metrics.decoded++;
    }
    if (data.k === "ack") {
      if (this.pending.get(data.id)?.peer === from) this.pending.delete(data.id);
      return;
    }
    if (this.host) {
      if (data.k === "applied-state" && Number.isSafeInteger(data.seq) && data.seq > 0 && data.seq <= this.seq)
        this.initialized.add(from);
      if (data.k === "sync" && this.match.time === 0) {
        if (data.version !== 2) this.obsoleteGuests.add(from);
        else this.obsoleteGuests.delete(from);
        this.snapshotIssue = this.obsoleteGuests.size ? "有访客使用旧版本，请双方刷新游戏后重新建房" : "";
      }
      if (data.k === "sync" && this.lastFrame) {
        if (this.finished) this.sendFinal(from, this.lastFrame);
        else this.sendControl(from, { k: "state", value: { ...this.lastFrame, slow: this.slowState(), effects: [] } });
        this.sendPersonal(from, true);
      }
      if (data.k === "input-ticks" && Array.isArray(data.ticks) && data.ticks.length <= 8) {
        let queue = this.remote.get(actorId);
        if (!queue) this.remote.set(actorId, queue = new Map());
        for (const tick of data.ticks) {
          if (!Array.isArray(tick) || tick.length !== 6) continue;
          const [seq, x, z, aimX, aimZ, flags] = tick;
          if (!Number.isSafeInteger(seq) || seq <= (this.applied[actorId] ?? 0) || queue.has(seq) ||
              !Number.isInteger(flags) || flags < 0 || flags > 7) continue;
          const input = { ...neutral, x, z, aim: { x: aimX, z: aimZ },
            fire: !!(flags & 1), autoFill: !!(flags & 2), slide: !!(flags & 4) };
          if (!validInput(input)) continue;
          queue.set(seq, input);
          this.metrics.inputReceived++;
        }
        if (queue.size > 24) {
          const sorted = [...queue.keys()].sort((a, b) => a - b);
          for (const seq of sorted.slice(0, -8)) queue.delete(seq);
          this.expected[actorId] = sorted.at(-8)!;
        }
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
    if (data.k === "state") {
      this.metrics.snapshotBytes += raw.length;
      this.metrics.maxSnapshotBytes = Math.max(this.metrics.maxSnapshotBytes, raw.length);
      this.acceptSnapshot(data.value, began);
    }
    if (data.k === "events" && Array.isArray(data.values) && this.once(from, data.id))
      for (const event of data.values) this.onEvent(event);
    if (data.k === "slow") this.receiveSlow(data.seq, data.values);
    if (data.k === "private") this.receivePersonal(data.value);
    if (data.k === "final" && this.once(from, data.id)) {
      this.acceptSnapshot(data.value, began);
      if (data.personal) this.receivePersonal(data.personal);
    }
  }

  private acceptSnapshot(value: Snapshot, now: number) {
    if (!Number.isSafeInteger(value?.tick)) {
      this.metrics.rejected++;
      this.snapshotIssue = "检测到不同版本，请双方刷新游戏后重新建房";
      return;
    }
    if (!Number.isSafeInteger(value.seq) || !Array.isArray(value.clock) || value.clock.length !== 6 || !Number.isFinite(value.clock[4]) ||
        !Array.isArray(value.shots) || !Array.isArray(value.applied) || !Array.isArray(value.warps) ||
        !Array.isArray(value.effects) || !Array.isArray(value.actors) || !Array.isArray(value.skills) ||
        value.actors?.length !== this.match.actors.length ||
        value.skills?.length !== this.match.actors.length ||
        !value.actors.every(fields => Array.isArray(fields) && Array.isArray(fields[6]))) {
      this.metrics.rejected++;
      this.snapshotIssue = "收到不完整的比赛状态，正在重新同步";
      return;
    }
    try {
      const first = this.awaitingState;
      this.receiveSnapshot(value, now);
      if (!this.awaitingState && (first || this.hostWaiting && now >= this.nextStartupAck)) {
        this.nextStartupAck = now + 500;
        this.sendControl(this.link.lobby!.host, { k: "applied-state", seq: this.lastSnapshot });
      }
      this.snapshotIssue = "";
    } catch (error) {
      this.metrics.rejected++;
      this.snapshotIssue = "比赛状态应用失败，正在重新同步";
      console.warn(this.snapshotIssue, error);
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
        if (this.waitingForGuests && this.match.time === 0) {
          this.accumulator -= ROOM_STEP;
          this.serverTick++;
          continue;
        }
        if (this.match.shop.phase !== "play") {
          this.remoteEdges.clear();
          for (const [id, queue] of this.remote) { queue.clear(); delete this.expected[id]; }
          this.match.advanceRoomShop(ROOM_STEP);
        } else {
          this.roomInputs.clear();
          for (const [id, queue] of this.remote) {
            if (this.match.countdown > 0) {
              queue.clear();
              continue;
            }
            const first = queue.size ? Math.min(...queue.keys()) : undefined;
            if (this.expected[id] === undefined && queue.size < 3) continue;
            const seq = this.expected[id] ?? first!;
            const remote = queue.get(seq);
            if (remote) {
              this.roomInputs.set(id, remote);
              queue.delete(seq);
              this.applied[id] = seq;
              this.expected[id] = seq + 1;
            } else {
              this.metrics.inputUnderflow++;
              if (first !== undefined && first > seq) {
                // A later tick proves there was a gap. Consume no input for this step.
                this.expected[id] = first;
              }
            }
          }
          for (const [id, queue] of this.remoteEdges) {
            const edge = queue.shift();
            if (!edge) continue;
            const controls = { ...(this.roomInputs.get(id) ?? neutral), aim: edge.aim };
            keepEdges(controls, edge);
            this.roomInputs.set(id, controls);
          }
          this.match.step(ROOM_STEP, this.input, neutral, this.roomInputs);
          for (const event of this.match.events) this.event(event);
        }
        clearEdges(this.input);
        this.serverTick++;
        this.accumulator -= ROOM_STEP;
        steps++;
      }
      if (steps) {
        this.metrics.simulationMs += performance.now() - started;
        this.metrics.steps += steps;
      }
      if (now >= this.nextSnapshot || this.match.winner !== null) this.flush(now);
    } else if (this.match.winner === null) {
      if ((this.awaitingState || now - this.receivedAt > 650) && now >= this.nextRequest) {
        this.nextRequest = now + 500;
        this.sendControl(this.link.lobby!.host, { k: "sync", version: 2 });
      }
      const edge = { ...input, slide: false };
      if (inputEdges.some(key => edge[key])) {
        this.reliable(this.link.lobby!.host, { k: "edge", id: ++this.id + this.inputOffset * 1000, value: edge });
      }
      if (!this.predicted || this.match.countdown > 0 || this.match.shop.phase !== "play") {
        this.history.length = 0;
        this.accumulator = 0;
        clearEdges(this.input);
        return;
      }
      const slide = this.input.slide || input.slide;
      this.input = { ...input, slide };
      this.accumulator = Math.min(this.accumulator + elapsed, 6 * ROOM_STEP);
      while (this.accumulator + 1e-8 >= ROOM_STEP) {
        this.accumulator = Math.max(0, this.accumulator - ROOM_STEP);
        const value = { ...this.input };
        clearEdges(value);
        value.slide = this.input.slide;
        this.input.slide = false;
        const tick = { seq: this.inputOffset * 1000 + ++this.clientTick, input: value };
        this.history.push(tick);
        if (this.history.length > MAX_HISTORY) this.history.shift();
        this.predictAt += ROOM_STEP;
        this.match.predictActor(this.predicted, ROOM_STEP, value, this.predictAt);
        if (this.clientTick % 2 === 0 || value.slide) {
          const packet = this.encode({ k: "input-ticks", ticks: this.history.slice(-8).map(({ seq, input: i }) =>
            [seq, i.x, i.z, i.aim.x, i.aim.z, +i.fire | (i.autoFill ? 2 : 0) | (i.slide ? 4 : 0)]) });
          const host = this.link.lobby!.host;
          this.link.peerSend(host, packet);
          if (value.slide) this.link.peerSend(host, packet, true);
          this.metrics.inputSent++;
        }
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

  private slowState() { return this.match.actors.map(actor => slowFields.map(key => actor[key])); }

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
      seq: ++this.seq, tick: this.serverTick, waiting: this.joining,
      clock: [m.time, m.round, m.remaining, m.surge, m.countdown, m.winner],
      scores: m.scores, actors, shots,
      skills: m.actors.map(a => skillFields.map(key => {
        const value = a.skill[key];
        return typeof value === "number" ? cut(value) : value;
      })),
      slow: withStats ? this.slowState() : undefined,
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
      const value = this.lastFrame = this.snapshot(regularPrivate || this.slowDirty || this.match.winner !== null);
      this.slowDirty = false;
      const packet = this.encode({ k: "state", value: { ...value, slow: undefined } });
      const keyframe = value.slow && this.encode({ k: "slow", seq: value.seq, values: value.slow });
      this.metrics.encodeMs += performance.now() - started;
      this.metrics.encoded++;
      this.metrics.snapshotBytes += packet.length;
      this.metrics.maxSnapshotBytes = Math.max(this.metrics.maxSnapshotBytes, packet.length);
      this.link.broadcast(packet);
      const stageKey = `${value.waiting}:${this.match.round}:${this.match.shop.phase}:${!!this.match.countdown}`;
      const stageChanged = stageKey !== this.stageKey;
      this.stageKey = stageKey;
      for (const p of peers) {
        if (keyframe) this.link.peerSend(p.id, keyframe, true);
        if (stageChanged && value.clock[5] === null)
          this.sendControl(p.id, { k: "state", value: { ...value, slow: this.slowState(), effects: [] } });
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

  private receiveSlow(seq: number, values: unknown[][]) {
    if (seq <= this.lastStats) return;
    this.lastStats = seq;
    values.forEach((fields, i) => {
      const actor = this.match.actors[i] as unknown as Record<string, unknown>;
      for (let j = 0; j < slowFields.length; j++) actor[slowFields[j]] = fields[j];
    });
  }

  private receiveSnapshot(value: Snapshot, now: number) {
    if (value.slow) this.receiveSlow(value.seq, value.slow);
    const started = performance.now();
    const frame = {
      tick: value.tick,
      warps: value.warps,
      poses: value.actors.map(([x, z, angle, vx, vz]) => ({ x, z, angle, vx, vz } as VisualPose)),
    };
    if (!Number.isFinite(frame.tick)) return;
    if (!this.timeline.some(f => f.tick === frame.tick)) {
      const index = this.timeline.findIndex(f => f.tick > frame.tick);
      if (index < 0) this.timeline.push(frame);
      else this.timeline.splice(index, 0, frame);
      if (this.timeline.length > 20) this.timeline.shift();
    }
    if (value.seq <= this.lastSnapshot) {
      if (this.seenGaps.delete(value.seq)) this.metrics.gaps--;
      this.metrics.reordered++;
      return;
    }
    if (this.lastSnapshot) {
      this.metrics.gaps += value.seq - this.lastSnapshot - 1;
      for (let seq = Math.max(this.lastSnapshot + 1, value.seq - 64); seq < value.seq; seq++) this.seenGaps.add(seq);
      for (const seq of this.seenGaps) if (seq < value.seq - 64) this.seenGaps.delete(seq);
    }

    const m = this.match;
    const shotBlend = this.blend(now);
    const arrivalInterval = now - this.receivedAt;
    if (Number.isFinite(arrivalInterval)) {
      const wanted = Math.min(170, 92 + Math.max(0, arrivalInterval - 42) * 1.25);
      this.interpolation += (wanted - this.interpolation) * (wanted > this.interpolation ? .22 : .035);
    }
    const offset = now - frame.tick * TICK_MS;
    this.clockOffset = this.clockOffset === undefined ? offset : this.clockOffset + (offset - this.clockOffset) * .08;
    this.receivedAt = now;
    [m.time, m.round, m.remaining, m.surge, m.countdown, m.winner] = value.clock;
    m.scores = value.scores;
    const stage = value.shop;
    m.shop.phase = stage?.[0] ?? "play";
    m.shop.remaining = stage?.[1] ?? 0;
    let localWarp = false;
    for (let i = 0; i < m.actors.length; i++) {
      const actor = m.actors[i], fields = value.actors[i];
      for (let j = 0; j < actorFields.length; j++)
        (actor as unknown as Record<string, unknown>)[actorFields[j]] = fields[j] ?? undefined;
      const skill = actor.skill as unknown as Record<string, number | boolean>;
      for (let j = 0; j < skillFields.length; j++) skill[skillFields[j]] = value.skills[i][j] ?? 0;
      actor.previous.x = actor.x;
      actor.previous.z = actor.z;
      const warp = (value.warps[i] ?? 0) !== (this.lastWarps[i] ?? 0);
      this.lastWarps[i] = value.warps[i];
      if (actor === m.player) localWarp = warp;
    }
    m.shots.length = 0;
    this.activeShots.clear();
    for (const [id, owner, x, z, vx, vz, left, reach, kind] of value.shots) {
      let shot = this.shotCache.get(id);
      if (!shot) {
        shot = { id, owner, x, z, vx, vz, left, reach, kind, wet: 0, score: 0, previous: { x, z } };
        this.shotCache.set(id, shot);
      } else {
        shot.previous.x += (shot.x - shot.previous.x) * shotBlend;
        shot.previous.z += (shot.z - shot.previous.z) * shotBlend;
        shot.x = x; shot.z = z; shot.vx = vx; shot.vz = vz; shot.left = left;
      }
      m.shots.push(shot);
      this.activeShots.add(id);
    }
    if (this.shotCache.size !== m.shots.length) {
      for (const id of this.shotCache.keys()) if (!this.activeShots.has(id)) this.shotCache.delete(id);
    }
    m.beams = value.beams;
    m.zones = value.zones;
    m.balloons = value.balloons;
    m.hoseReady = value.hoses;
    m.supply = value.supply;
    const p = m.player;
    const ack = value.applied[p.id] ?? -1;
    while (this.history.length && this.history[0].seq <= ack) this.history.shift();
    const prior = this.predicted;
    const next = this.predicted = {
      ...p, previous: { ...p.previous }, clips: [...p.clips], skill: { ...p.skill },
      clockwork: p.clockwork && { ...p.clockwork, node: p.clockwork.node && { ...p.clockwork.node, clips: [...p.clockwork.node.clips] } },
      gearLevels: { ...p.gearLevels }, skillLevels: Object.fromEntries(Object.entries(p.skillLevels).map(([id, levels]) => [id, { ...levels }])) as Actor["skillLevels"], weaponLevels: { ...p.weaponLevels },
    };
    this.predictAt = m.time;
    const suspended = !!p.out || m.countdown > 0 || m.shop.phase !== "play";
    if (localWarp || suspended) this.history.length = 0;
    for (const entry of this.history) {
      this.predictAt += ROOM_STEP;
      m.predictActor(next, ROOM_STEP, entry.input, this.predictAt);
    }
    const dx = prior ? prior.x - next.x : 0, dz = prior ? prior.z - next.z : 0;
    const error = Math.hypot(dx, dz);
    this.metrics.error = error;
    this.metrics.maxError = Math.max(error, this.metrics.maxError);
    if (!prior || localWarp || error > 8) {
      this.correction.x = this.correction.z = 0;
      if (prior) this.metrics.resets++;
    } else {
      this.correction.x += dx;
      this.correction.z += dz;
    }
    this.metrics.applyMs += performance.now() - started;
    this.lastSnapshot = value.seq;
    this.hostWaiting = !!value.waiting;
    this.awaitingState = false;
    this.metrics.applied++;
    for (const event of value.effects) this.onEvent(event);
  }

  recordFrame(elapsed: number) {
    this.metrics.frames++;
    if (elapsed > .05) this.metrics.longFrames++;
  }

  renderPoses(now: number): readonly VisualPose[] | undefined {
    if (this.host || !this.timeline.length || this.clockOffset === undefined) return;
    const dt = this.renderAt ? Math.min(.1, Math.max(0, (now - this.renderAt) / 1000)) : 0;
    this.renderAt = now;
    const latest = this.timeline[this.timeline.length - 1];
    const first = this.timeline[0];
    const target = (now - this.clockOffset - this.interpolation) / TICK_MS;
    this.renderTick = Math.max(this.renderTick, first.tick, Math.min(target, latest.tick + 6));
    const starving = target > latest.tick + 6;
    if (starving && !this.starving) this.metrics.underruns++;
    this.starving = starving;
    this.metrics.buffered = Math.max(0, (latest.tick - this.renderTick) * TICK_MS);
    let a = first, b = latest;
    for (const frame of this.timeline) {
      if (frame.tick <= this.renderTick) a = frame;
      else { b = frame; break; }
    }
    const t = b.tick > a.tick ? Math.min(1, (this.renderTick - a.tick) / (b.tick - a.tick)) : 0;
    const ahead = a === latest && this.match.shop.phase === "play" && !this.match.countdown && this.match.winner === null
      ? Math.min(.1, (this.renderTick - latest.tick) * ROOM_STEP) : 0;
    const decay = Math.exp(-dt * 9);
    this.correction.x *= decay;
    this.correction.z *= decay;
    for (let i = 0; i < a.poses.length; i++) {
      const left = a.poses[i], right = b.poses[i];
      const visual = this.visual[i] ??= poseOf(left);
      const mix = (a.warps[i] ?? 0) === (b.warps[i] ?? 0) ? t : 0;
      visual.x = left.x + (right.x - left.x) * mix + left.vx * ahead;
      visual.z = left.z + (right.z - left.z) * mix + left.vz * ahead;
      visual.vx = left.vx + (right.vx - left.vx) * mix;
      visual.vz = left.vz + (right.vz - left.vz) * mix;
      const angle = right.angle - left.angle;
      visual.angle = left.angle + Math.atan2(Math.sin(angle), Math.cos(angle)) * mix;
    }
    if (this.predicted) {
      const p = this.predicted, visual = this.visual[p.id];
      const partial = this.history.length ? Math.min(ROOM_STEP, (now - this.updatedAt) / 1000 + this.accumulator) : 0;
      visual.x = p.x + this.correction.x + p.vx * Math.max(0, partial);
      visual.z = p.z + this.correction.z + p.vz * Math.max(0, partial);
      visual.vx = p.vx;
      visual.vz = p.vz;
      visual.angle = p.angle;
    }
    return this.visual;
  }

  blend(now: number) {
    return this.host ? Math.min(1, this.accumulator / ROOM_STEP) : Math.max(0, Math.min(1, (now - this.receivedAt) / 45));
  }

  close() {
    this.link.onPacket = undefined;
    this.pending.clear();
  }
}
