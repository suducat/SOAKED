import { DurableObject } from "cloudflare:workers";
import { ROOM_CODE, validLoadout } from "../src/duel-protocol.ts";
import { MAX_ROOM_MESSAGE, RECONNECT_MS, ROOM_CAPACITY, nicknameValue, type Lobby, type Member, type RoomMessage, type RoomSetup } from "../src/room-protocol.ts";
import { DIFFICULTY } from "../src/season.ts";

type Env = { FRIEND_ROOMS: DurableObjectNamespace<FriendRoom>; ROOM_PLAYER_LIMIT?: string };
type StoredMember = Member & { token: string; absentAt?: number; loaded: boolean };
type Room = Omit<Lobby, "members" | "capacity"> & { code: string; members: StoredMember[]; setup?: RoomSetup };
type Attachment = { id?: string; create?: boolean; since: number };

function rejectJoin(code: number, reason: string) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

export async function friendRoom(request: Request, env: Env, key: string) {
  const url = new URL(request.url);
  url.search = "";
  if (key !== "create") return env.FRIEND_ROOMS.getByName(key).fetch(new Request(url, request));
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    url.pathname = "/room/" + code;
    url.search = "?create=1";
    const response = await env.FRIEND_ROOMS.getByName(code).fetch(new Request(url, request));
    if (response.status !== 409) return response;
  }
  return new Response("Try again", { status: 503 });
}

export class FriendRoom extends DurableObject<Env> {
  private room?: Room;
  private readonly limits = new WeakMap<WebSocket, { since: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS friend_room (id INTEGER PRIMARY KEY, data TEXT NOT NULL)");
    const stored = ctx.storage.sql.exec<{ data: string }>("SELECT data FROM friend_room WHERE id = 1").toArray()[0];
    this.room = stored && JSON.parse(stored.data);
  }

  private capacity() {
    const limit = Number(this.env.ROOM_PLAYER_LIMIT);
    return Number.isInteger(limit) && limit >= 2 && limit <= ROOM_CAPACITY ? limit : ROOM_CAPACITY;
  }

  private save() {
    if (this.room) this.ctx.storage.sql.exec("INSERT OR REPLACE INTO friend_room VALUES (1, ?)", JSON.stringify(this.room));
    else this.ctx.storage.sql.exec("DELETE FROM friend_room");
  }

  private sockets() { return this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN); }
  private attachment(ws: WebSocket) { return ws.deserializeAttachment() as Attachment; }
  private socket(id: string) { return this.sockets().find(ws => this.attachment(ws).id === id); }
  private send(ws: WebSocket, message: RoomMessage) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }
  private broadcast(message: RoomMessage) {
    const data = JSON.stringify(message);
    for (const ws of this.sockets()) if (this.attachment(ws).id) ws.send(data);
  }
  private lobby() {
    const room = this.room!;
    this.save();
    const { host, mode, difficulty, phase } = room;
    const members = room.members.map(({ token, absentAt, loaded, ...member }) => member);
    this.broadcast({ type: "lobby", lobby: { host, mode, difficulty, phase, members, capacity: mode === "duel" ? 2 : this.capacity() } });
  }

  fetch(request: Request) {
    const url = new URL(request.url);
    const code = url.pathname.split("/").pop() ?? "";
    if (!ROOM_CODE.test(code)) return new Response("Invalid room", { status: 404 });
    const create = url.searchParams.get("create") === "1";
    const sockets = this.sockets();
    if (create && (this.room || sockets.length)) return new Response("Room in use", { status: 409 });
    if (!create && !this.room) return rejectJoin(4004, "Room missing");
    if (sockets.length >= ROOM_CAPACITY + 4) return rejectJoin(4009, "Room busy");
    if (create) {
      this.room = { code, host: "", mode: "team", difficulty: "competitive", phase: "lobby", members: [] };
      this.save();
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ create, since: Date.now() } satisfies Attachment);
    void this.ensureAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  private openSlot(team: number) {
    const room = this.room!;
    for (let slot = 0; slot < (room.mode === "duel" ? 1 : 4); slot++)
      if (!room.members.some(member => member.team === team && member.slot === slot)) return slot;
    return -1;
  }

  private hello(ws: WebSocket, data: Record<string, unknown>, attachment: Attachment) {
    const room = this.room!;
    const name = nicknameValue(data.nickname);
    const resume = typeof data.token === "string" && data.token.length > 0;
    let member = resume && room.members.find(p => p.token === data.token &&
      (p.absentAt === undefined || Date.now() - p.absentAt < RECONNECT_MS)) || undefined;
    if (!member) {
      if (resume || room.phase !== "lobby" || (!attachment.create && !room.host)) return ws.close(4010, "Room unavailable");
      if (!name) return ws.close(4002, "Invalid nickname");
      if (room.members.length >= this.capacity()) return ws.close(4009, "Room full");
      const team = this.openSlot(0) >= 0 && (room.mode === "team" || !room.members.length) ? 0 : 1;
      const slot = this.openSlot(team);
      if (slot < 0) return ws.close(4009, "Room full");
      member = { id: crypto.randomUUID(), token: crypto.randomUUID(), nickname: name, team, slot,
        connected: true, ready: false, loaded: false, loadout: { crew: "steam", weapon: "manual" } };
      room.members.push(member);
      if (attachment.create) room.host = member.id;
    }
    const prior = this.socket(member.id);
    ws.serializeAttachment({ ...attachment, id: member.id });
    if (prior && prior !== ws) {
      prior.serializeAttachment({ since: Date.now() });
      prior.close(4008, "Connection replaced");
    }
    member.connected = true;
    delete member.absentAt;
    this.send(ws, { type: "welcome", code: room.code, id: member.id, token: member.token });
    this.lobby();
    if (room.setup) this.send(ws, { type: "prepare", setup: room.setup });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (!this.room || typeof raw !== "string" || raw.length > MAX_ROOM_MESSAGE * 1.25) return;
    const now = Date.now();
    let limit = this.limits.get(ws);
    if (!limit || now - limit.since >= 1000) this.limits.set(ws, limit = { count: 0, since: now });
    if (++limit.count > 320) return;
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (!data || typeof data !== "object") return;
    const attachment = this.attachment(ws);
    if (!attachment.id) {
      if (data.type === "hello") this.hello(ws, data, attachment);
      return;
    }
    const room = this.room;
    const member = room.members.find(p => p.id === attachment.id);
    if (!member) return;
    const host = member.id === room.host;
    if (data.type === "leave") {
      if (host) this.end();
      else {
        this.disconnect(member, true);
        ws.close(1000, "Left");
      }
    } else if (data.type === "ping" && Number.isFinite(data.sent)) {
      this.send(ws, { type: "pong", sent: data.sent });
    } else if (data.type === "signal" && typeof data.to === "string" && data.signal && raw.length < 25_000) {
      if (!host && data.to !== room.host || data.to === member.id) return;
      const peer = this.socket(data.to);
      if (peer) this.send(peer, { type: "signal", signal: data.signal, from: member.id });
    } else if (data.type === "relay" && typeof data.packet === "string" && data.packet.length <= MAX_ROOM_MESSAGE &&
      (room.phase === "playing" || room.phase === "finished")) {
      const output = JSON.stringify({ type: "relay", from: member.id, packet: data.packet });
      if (host && data.to === "*") {
        const direct = Array.isArray(data.direct) ? data.direct.slice(0, ROOM_CAPACITY) : [];
        for (const peer of this.sockets()) {
          const id = this.attachment(peer).id;
          if (id && id !== member.id && !direct.includes(id)) peer.send(output);
        }
      } else if (typeof data.to === "string" && (host ? data.to !== member.id : data.to === room.host)) this.socket(data.to)?.send(output);
    } else if (data.type === "loaded" && data.game === room.setup?.game) {
      member.loaded = true;
      if (room.phase === "loading") this.maybeStart();
      else if (room.phase === "playing" || room.phase === "finished") this.send(ws, { type: "start", game: data.game });
    } else if (host && data.type === "finish" && room.phase === "playing" && data.game === room.setup?.game) {
      room.phase = "finished";
      this.lobby();
    } else if (data.type === "rematch" && room.phase === "finished") {
      this.resetLobby();
    } else if (room.phase === "lobby") {
      if (data.type === "profile") {
        const name = nicknameValue(data.nickname);
        if (name) member.nickname = name;
        if (validLoadout(data.loadout)) member.loadout = { crew: data.loadout.crew, weapon: data.loadout.weapon };
        if ((data.team === 0 || data.team === 1) && Number.isInteger(data.slot) &&
          data.slot >= 0 && data.slot < (room.mode === "duel" ? 1 : 4) &&
          !room.members.some(p => p.team === data.team && p.slot === data.slot)) {
          member.team = data.team;
          member.slot = data.slot;
        }
        member.ready = false;
      } else if (data.type === "ready" && typeof data.ready === "boolean") member.ready = data.ready;
      else if (host && data.type === "settings") {
        if (typeof data.difficulty === "string" && Object.hasOwn(DIFFICULTY, data.difficulty)) room.difficulty = data.difficulty as Lobby["difficulty"];
        if (data.mode === "team") room.mode = "team";
        if (data.mode === "duel" && room.members.length <= 2 && room.members.filter(p => p.team === 0).length <= 1 &&
          room.members.filter(p => p.team === 1).length <= 1) {
          room.mode = "duel";
          for (const p of room.members) p.slot = 0;
        }
        for (const p of room.members) p.ready = false;
      } else if (host && data.type === "kick" && typeof data.id === "string" && data.id !== member.id) {
        room.members = room.members.filter(p => p.id !== data.id);
        this.socket(data.id)?.close(4011, "Removed from room");
      } else if (host && data.type === "start" && room.members.every(p => p.connected && p.ready) &&
        (room.mode === "team" || room.members.length === 2)) {
        room.phase = "loading";
        room.setup = { game: crypto.randomUUID(), mode: room.mode, difficulty: room.difficulty,
          players: room.members.map(p => ({ id: room.mode === "duel" ? p.team : p.team * 4 + p.slot, team: p.team,
            loadout: p.loadout, nickname: p.nickname, member: p.id })) };
        for (const p of room.members) p.loaded = false;
        this.lobby();
        this.broadcast({ type: "prepare", setup: room.setup });
        void this.ctx.storage.setAlarm(Date.now() + 60_000);
        return;
      } else return;
      this.lobby();
    }
  }

  private maybeStart() {
    const room = this.room!;
    if (room.phase === "loading" && room.members.every(p => p.loaded || !p.connected)) {
      room.phase = "playing";
      this.lobby();
      this.broadcast({ type: "start", game: room.setup!.game });
    } else this.save();
  }

  private resetLobby() {
    const room = this.room!;
    room.phase = "lobby";
    delete room.setup;
    room.members = room.members.filter(p => p.connected);
    for (const p of room.members) p.ready = false;
    this.lobby();
  }

  private disconnect(member: StoredMember, left = false) {
    const room = this.room!;
    if (room.phase === "lobby" && left) room.members = room.members.filter(p => p !== member);
    member.connected = member.ready = false;
    member.absentAt = Date.now();
    this.lobby();
    if (room.phase === "loading") this.maybeStart();
    void this.ensureAlarm();
  }

  private end() {
    this.broadcast({ type: "ended", reason: "房主已离开，比赛结束。" });
    for (const ws of this.sockets()) ws.close(4012, "Host left");
    this.room = undefined;
    this.save();
  }

  webSocketClose(ws: WebSocket) {
    const member = this.room?.members.find(p => p.id === this.attachment(ws).id);
    if (!member || this.sockets().some(other => other !== ws && this.attachment(other).id === member.id)) return;
    if (member.id === this.room!.host) this.end();
    else this.disconnect(member);
  }
  webSocketError(ws: WebSocket) { this.webSocketClose(ws); }

  private async ensureAlarm() {
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + 12_000);
  }

  async alarm() {
    const now = Date.now();
    for (const ws of this.sockets()) {
      const attach = this.attachment(ws);
      if (!attach.id && now - attach.since >= 10_000) ws.close(4002, "Handshake expired");
    }
    const room = this.room;
    if (!room) return;
    if (!room.host && !this.sockets().some(ws => this.attachment(ws).create)) { this.end(); return; }
    if (room.phase === "loading") this.resetLobby();
    if (room.phase === "lobby" && room.members.some(p => p.absentAt && now - p.absentAt >= RECONNECT_MS)) {
      room.members = room.members.filter(p => !p.absentAt || now - p.absentAt < RECONNECT_MS);
      this.lobby();
    }
    await this.ctx.storage.setAlarm(now + 12_000);
  }
}
