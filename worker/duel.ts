import { DurableObject } from "cloudflare:workers";
import { ROOM_CODE, validInput, validLoadout, type RoomSeat, type ServerMessage } from "../src/duel-protocol.ts";
import { FriendRoom, friendRoom } from "./room.ts";
export { FriendRoom };
import type { Team } from "../src/config.ts";

interface Env {
  ROOM_PLAYER_LIMIT?: string;
  FRIEND_ROOMS: DurableObjectNamespace<FriendRoom>;
  DUEL_ROOMS: DurableObjectNamespace<DuelRoom>;
}

type Seat = RoomSeat & { index: Team; loaded: boolean; session: string };
function rejectJoin(code: number, reason: string) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

type Phase = "lobby" | "loading" | "playing" | "finished" | "ended";

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    const room = /^\/room\/(create|[0-9]{6})$/.exec(url.pathname);
    if (room) return friendRoom(request, env, room[1]);
    const match = /^\/duel\/(create|[0-9]{6})$/.exec(url.pathname);
    if (!match) return new Response("Invalid room", { status: 404 });
    if (match[1] !== "create") {
      url.search = "";
      return env.DUEL_ROOMS.getByName(match[1]).fetch(new Request(url, request));
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      url.pathname = "/duel/" + code;
      url.search = "?create=1";
      const response = await env.DUEL_ROOMS.getByName(code).fetch(new Request(url, request));
      if (response.status !== 409) return response;
    }
    return new Response("Try again", { status: 503 });
  },
} satisfies ExportedHandler<Env>;

export class DuelRoom extends DurableObject<Env> {
  private phase: Phase;
  private session: string;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY CHECK (id = 1), phase TEXT NOT NULL, session TEXT NOT NULL)");
    const room = ctx.storage.sql.exec<{ phase: Phase; session: string }>(
      "SELECT phase, session FROM room WHERE id = 1",
    ).toArray()[0];
    this.phase = room?.phase ?? "lobby";
    this.session = room?.session ?? "";
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO room (id, phase, session) VALUES (1, ?, ?)", phase, this.session);
  }

  private send(socket: WebSocket, value: ServerMessage) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
  }

  private sockets() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private broadcast(value: ServerMessage) {
    for (const socket of this.sockets()) this.send(socket, value);
  }

  private lobby() {
    const seats: [RoomSeat | null, RoomSeat | null] = [null, null];
    for (const ws of this.sockets()) {
      const { index, ready, loadout } = ws.deserializeAttachment() as Seat;
      seats[index] = { ready, loadout };
    }
    this.broadcast({ type: "lobby", seats });
    if (seats[0]?.ready && seats[1]?.ready) {
      this.setPhase("loading");
      this.broadcast({ type: "prepare", loadouts: [seats[0].loadout, seats[1].loadout] });
    }
  }

  async fetch(request: Request) {
    const url = new URL(request.url);
    const code = url.pathname.split("/").pop() ?? "";
    if (!ROOM_CODE.test(code)) return new Response("Invalid room", { status: 404 });
    const creating = url.searchParams.get("create") === "1";
    const sockets = this.sockets();
    if (creating && sockets.length) return new Response("Room in use", { status: 409 });
    if (!creating && !sockets.length) return rejectJoin(4004, "Room missing");
    if (!creating && sockets.length !== 1) return rejectJoin(4009, "Room full");
    if (!creating && this.phase !== "lobby") return rejectJoin(4010, "Room unavailable");
    const index = creating ? 0 : 1;
    if (creating) this.session = crypto.randomUUID();
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ index, session: this.session, ready: false, loaded: false, loadout: { crew: "steam", weapon: "manual" } } satisfies Seat);
    if (creating) this.setPhase("lobby");
    this.send(server, { type: "welcome", code, seat: index });
    this.lobby();
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 96_000) {
      socket.close(1009, "Message too large");
      return;
    }
    let data;
    try { data = JSON.parse(message); } catch { return; }
    if (!data || typeof data !== "object") return;
    const seat = socket.deserializeAttachment() as Seat;
    if (seat.session !== this.session) return;
    if (data.type === "ping" && Number.isFinite(data.sent)) {
      this.send(socket, { type: "pong", sent: data.sent });
    } else if (this.phase === "lobby" && data.type === "ready" &&
      typeof data.ready === "boolean" && validLoadout(data.loadout)) {
      seat.ready = data.ready;
      seat.loadout = data.loadout;
      socket.serializeAttachment(seat);
      this.lobby();
    } else if (this.phase === "loading" && data.type === "loaded") {
      seat.loaded = true;
      socket.serializeAttachment(seat);
      const sockets = this.sockets();
      if (sockets.length === 2 && sockets.every((ws) => (ws.deserializeAttachment() as Seat).loaded)) {
        this.setPhase("playing");
        this.broadcast({ type: "start" });
      }
    } else if (this.phase === "playing") {
      const peer = this.sockets().find((ws) => ws !== socket);
      if (!peer) return;
      if (seat.index === 1 && data.type === "input" && validInput(data.input))
        this.send(peer, { type: "input", input: data.input });
      if (seat.index === 0 && data.type === "snapshot" && data.state &&
        Number.isFinite(data.state.time) && Number.isFinite(data.state.remaining) &&
        data.state.remaining >= 0 && data.state.remaining <= 120 &&
        ([null, 0, 1, "draw"].includes(data.state.winner)) &&
        Array.isArray(data.state.scores) && data.state.scores.length === 2 &&
        data.state.scores.every(Number.isSafeInteger) &&
        Array.isArray(data.state.actors) && data.state.actors.length === 2 &&
        data.state.actors.every((actor: unknown, index: number) => {
          const a = actor as { id: number; x: number; z: number; skill: unknown; clips: unknown };
          return !!a && a.id === index && Number.isFinite(a.x) && Number.isFinite(a.z) &&
            !!a.skill && Array.isArray(a.clips);
        }) &&
        ["shots", "beams", "zones", "events"].every((key) =>
          Array.isArray(data.state[key]) && data.state[key].every((item: unknown) => item && typeof item === "object"))) {
        this.send(peer, { type: "snapshot", state: data.state });
        if (data.state.remaining === 0) this.setPhase("finished");
      }
    } else if (this.phase === "finished" && data.type === "rematch") {
      this.setPhase("lobby");
      for (const ws of this.sockets()) {
        const current = ws.deserializeAttachment() as Seat;
        ws.serializeAttachment({ ...current, ready: false, loaded: false });
      }
      this.lobby();
    }
  }

  webSocketClose(socket: WebSocket) {
    if (this.phase === "ended" || (socket.deserializeAttachment() as Seat).session !== this.session) return;
    this.setPhase("ended");
    for (const peer of this.sockets()) {
      if (peer === socket) continue;
      this.send(peer, { type: "ended" });
      peer.close(1000, "Peer disconnected");
    }
  }

  webSocketError(socket: WebSocket) {
    this.webSocketClose(socket);
  }
}
