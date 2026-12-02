import { neutral, type Event, type Input, type Match } from "./game.ts";
import type { Team } from "./config.ts";
import { INPUT_EDGES, SYNC_INTERVAL, type DuelSnapshot, type RoomSeat, type ServerMessage } from "./duel-protocol.ts";

const endpoint = import.meta.env.VITE_DUEL_URL as string | undefined;
export const duelAvailable = !!endpoint && import.meta.env.MODE !== "offline";

export class DuelLink {
  private socket: WebSocket;
  private heartbeat: number;
  private missedHeartbeats = 0;
  private closed = false;
  seat: Team = 0;
  code = "";
  ping?: number;
  seats: [RoomSeat | null, RoomSeat | null] = [null, null];

  constructor(room: string, receive: (data: ServerMessage, link: DuelLink) => void, ended: (reason: string) => void) {
    const url = new URL(endpoint!);
    if (url.protocol === "https:") url.protocol = "wss:";
    if (url.protocol === "http:") url.protocol = "ws:";
    url.pathname = url.pathname.replace(/\/$/, "") + "/duel/" + room;
    this.socket = new WebSocket(url);
    const fail = (reason?: string) => {
      if (this.closed) return;
      this.close();
      ended(reason ?? (this.code ? "连接已断开。" : "无法连接联机服务。请确认双方打开的是正式游戏网址，再试一次。"));
    };
    this.socket.addEventListener("close", ({ code }) => {
      const reasons: Partial<Record<number, string>> = {
        4004: "房间不存在或房主已离开。请确认房间码，或请房主重新建房。",
        4009: "房间已满。请确认好友席位空着，或请房主重新建房。",
        4010: "这个房间暂时无法加入。请房主重新建房。",
      };
      fail(reasons[code]);
    });
    this.socket.addEventListener("message", (event) => {
      if (this.closed) return;
      const data = JSON.parse(event.data) as ServerMessage;
      this.missedHeartbeats = 0;
      if (data.type === "welcome") {
        this.code = data.code;
        this.seat = data.seat;
      } else if (data.type === "lobby") this.seats = data.seats;
      else if (data.type === "pong") {
        this.ping = Math.round(performance.now() - data.sent);
      } else if (data.type === "ended") {
        fail();
        return;
      }
      receive(data, this);
    });
    this.heartbeat = window.setInterval(() => {
      // Count actual timer callbacks so a stalled renderer cannot skip the grace period.
      if (++this.missedHeartbeats > 6) fail();
      else this.send({ type: "ping", sent: performance.now() });
    }, 2_000);
  }

  send(message: object) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  close() {
    this.closed = true;
    clearInterval(this.heartbeat);
    this.socket.close();
  }
}

function mergeInput(previous: Input, input: Input): Input {
  const next = { ...input, aim: { x: input.aim.x, z: input.aim.z }, gadget: false };
  for (const key of INPUT_EDGES) next[key] = !!(previous[key] || input[key]);
  return next;
}

function clearEdges(input: Input) {
  for (const key of INPUT_EDGES) input[key] = false;
}

const STEP = 1 / 60;

export class DuelSync {
  private input = { ...neutral };
  private remote = { ...neutral };
  private remoteAt = -Infinity;
  private events: Event[] = [];
  private nextSendAt = 0;
  private receivedAt = -Infinity;
  private advancedAt = 0;
  private accumulator = 0;

  constructor(private link: DuelLink, readonly match: Match) {
    this.remote.aim = { x: match.actors[0].x, z: match.actors[0].z };
  }

  get host() { return this.link.seat === 0; }

  receiveInput(input: Input) {
    this.remote = mergeInput(this.remote, input);
    this.remoteAt = performance.now();
  }

  start(now: number) {
    this.advancedAt = now;
  }

  advance(now: number, input: Input, onEvent: (e: Event) => void) {
    if (this.match.winner !== null) return;
    this.input = mergeInput(this.input, input);
    if (this.host) {
      const elapsed = (now - this.advancedAt) / 1000;
      this.accumulator += elapsed;
      if (now - this.remoteAt > 750) this.remote = { ...neutral, aim: this.remote.aim };
      const idle = { ...neutral, aim: input.aim };
      while (this.accumulator >= STEP && this.match.winner === null) {
        // After suspension, spend older steps with neutral inputs before applying current controls.
        const staleStep = elapsed > 1 && this.accumulator > 0.1;
        this.match.step(STEP, staleStep ? idle : this.input, staleStep ? neutral : this.remote);
        if (!staleStep) {
          clearEdges(this.input);
          clearEdges(this.remote);
        }
        this.events.push(...this.match.events);
        this.match.events.forEach(onEvent);
        this.accumulator -= STEP;
      }
    }
    this.advancedAt = now;
    this.flush(now);
  }

  private flush(now: number) {
    if (now < this.nextSendAt && !(this.host && this.match.winner !== null)) return;
    this.nextSendAt = Math.max(this.nextSendAt + SYNC_INTERVAL, now + SYNC_INTERVAL / 2);
    if (!this.host) {
      if (this.match.winner === null) this.link.send({ type: "input", input: this.input });
      clearEdges(this.input);
      return;
    }
    const match = this.match;
    if (match.winner !== null && !this.events.length) return;
    const state: DuelSnapshot = {
      time: match.time,
      remaining: match.remaining,
      scores: match.scores,
      winner: match.winner,
      actors: match.actors.map(({
        gear, contributions, ownedWeapons, storedWater, skillLevels, weaponLevels, resistance,
        aiAt, aiTarget, navAt, navGoal, navPoint, seenTarget, seenAt, aimAt, aimAngle,
        name, crew, team, weapon, ...actor
      }) => actor),
      shots: match.shots,
      beams: match.beams,
      zones: match.zones,
      events: this.events,
    };
    this.link.send({ type: "snapshot", state });
    this.events = [];
  }

  blend(now: number) {
    return this.host ? Math.min(1, this.accumulator / STEP) : Math.max(0, Math.min(1, (now - this.receivedAt) / SYNC_INTERVAL));
  }

  receiveSnapshot(state: DuelSnapshot, now: number) {
    const match = this.match;
    const blend = this.blend(now);
    for (const next of state.actors) {
      const actor = match.actors[next.id];
      const teleport = state.events.some((e) =>
        e.owner === actor.id && ["return", "shadow-return", "time-rewind"].includes(e.kind),
      ) || Math.hypot(next.x - actor.x, next.z - actor.z) > 3;
      const previous = teleport ? { x: next.x, z: next.z } : {
        x: actor.previous.x + (actor.x - actor.previous.x) * blend,
        z: actor.previous.z + (actor.z - actor.previous.z) * blend,
      };
      const { crew, weapon, team, id, name } = actor;
      Object.assign(actor, next, { previous, crew, weapon, team, id, name });
    }
    match.time = state.time;
    match.remaining = state.remaining;
    match.scores = state.scores;
    match.winner = state.winner;
    const previousShots = new Map(match.shots.map((shot) => [shot.id, shot]));
    match.shots = state.shots.map((shot) => {
      const from = previousShots.get(shot.id);
      return from ? { ...shot, previous: {
        x: from.previous.x + (from.x - from.previous.x) * blend,
        z: from.previous.z + (from.z - from.previous.z) * blend,
      } } : shot;
    });
    match.beams = state.beams;
    match.zones = state.zones;
    this.receivedAt = now;
    return state.events;
  }
}
