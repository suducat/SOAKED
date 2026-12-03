import Peer, { BufferedConnection, type DataConnection } from "peerjs";
import { HostRoom } from "./room-host.ts";
import { MAX_ROOM_MESSAGE, type Lobby, type RoomMessage } from "./room-protocol.ts";
export const roomAvailable = import.meta.env.MODE !== "offline";
type SendResult = "direct" | "dropped" | "unavailable";
const prefix = "soaked-v4-";
export class RoomLink {
  private peer?: Peer;
  private manager?: HostRoom;
  private readonly connections = new Map<string, DataConnection>();
  private readonly lastSeen = new Map<string, number>();
  private readonly paths = new Map<string, string>();
  private heartbeat: number;
  private nextStats = 0;
  private closed = false;
  private attempts = 0;
  private deadline = Date.now() + 20000;
  id = ""; code = ""; lobby?: Lobby; ping?: number; jitter = 0;
  bytes = {sent: 0, received: 0};
  readonly realtime = {direct: 0, dropped: 0, unavailable: 0};
  onPacket?: (from: string, packet: string) => void;
  constructor(private room: string, private nickname: string,
    private receive: (data: RoomMessage, link: RoomLink) => void, private ended: (reason: string) => void) {
    this.heartbeat = window.setInterval(() => this.heart(), 1000);
    this.connect();
  }
  get host() { return !!this.manager; }
  get me() { return this.lobby?.members.find(p => p.id === this.id); }
  get reconnecting() { return !!this.peer?.disconnected; }
  private connect() {
    const creating = this.room === "create";
    const code = creating ? String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0") : this.room;
    const peer = this.peer = creating ? new Peer(prefix + code) : new Peer();
    peer.on("open", id => {
      if (this.closed || this.peer !== peer) return;
      this.id = id; this.code = code;
      if (creating && !this.manager) {
        this.manager = new HostRoom((to, message) => {
          if (to === this.id) this.deliver(message);
          else this.write(to, {lobby: message}, true);
        });
        this.deliver({type: "welcome", code, id, token: ""});
        this.manager.join(id, this.nickname);
      } else if (!creating) {
        const c = peer.connect(prefix + code, {reliable: true, serialization: "raw"});
        this.attach(c, false);
        c.on("open", () => this.write(c.peer, {join: this.nickname}, true));
      }
    });
    peer.on("connection", c => {
      if (!creating || this.connections.size >= 7 || this.connections.has(c.peer)) { c.close(); return; }
      this.attach(c, true);
    });
    peer.on("error", error => {
      if (this.peer !== peer || this.closed) return;
      if (creating && error.type === "unavailable-id" && ++this.attempts < 8) { peer.destroy(); this.connect(); }
      else if (!["network", "disconnected", "socket-error", "socket-closed"].includes(error.type) || ![...this.connections.values()].some(c => c.open) && this.lobby) this.fail("PeerJS 连接失败：" + error.type);
    });
    peer.on("disconnected", () => { /* Existing DataChannels stay alive. Heartbeat restores discovery. */ });
  }
  private deliver(data: RoomMessage) {
    if (data.type === "lobby") this.lobby = data.lobby;
    if (data.type === "welcome") {this.id = data.id; this.code = data.code;}
    if (data.type === "ended") {this.fail(data.reason); return;}
    this.receive(data, this);
  }
  private attach(c: DataConnection, incoming: boolean) {
    this.connections.set(c.peer, c); this.lastSeen.set(c.peer, performance.now());
    const timeout = window.setTimeout(() => {if (!c.open) {c.close(); lost(); if (!this.host) this.fail("连接超时，请重新加入房间。");}}, 15000);
    c.on("open", () => clearTimeout(timeout));
    c.on("data", raw => {
      if (this.closed || this.connections.get(c.peer) !== c || typeof raw !== "string" || raw.length > MAX_ROOM_MESSAGE) return;
      this.bytes.received += raw.length; this.lastSeen.set(c.peer, performance.now());
      let d; try { d = JSON.parse(raw); } catch { return; }
      if (d.join !== undefined && incoming) {
        this.write(c.peer, {lobby: {type: "welcome", code: this.code, id: c.peer, token: ""}}, true);
        if (!this.manager!.join(c.peer, d.join)) this.write(c.peer, {lobby: {type: "ended", reason: "房间已满、比赛已开始或重复加入。"}}, true);
      } else if (d.ping !== undefined && Number.isFinite(d.ping)) this.write(c.peer, {pong: d.ping}, true);
      else if (d.pong !== undefined && Number.isFinite(d.pong)) {
        const rtt = performance.now() - d.pong;
        if (this.ping !== undefined) this.jitter += (Math.abs(rtt - this.ping) - this.jitter) * .2;
        this.ping = Math.round(rtt);
      } else if (d.command && incoming) this.manager!.command(c.peer, d.command);
      else if (d.lobby && !incoming) this.deliver(d.lobby);
      else if (typeof d.packet === "string" && this.lobby?.members.some(p => p.id === c.peer && p.connected)) this.onPacket?.(c.peer, d.packet);
    });
    const lost = () => {
      clearTimeout(timeout);
      if (this.connections.get(c.peer) !== c) return;
      this.connections.delete(c.peer); this.lastSeen.delete(c.peer); this.paths.delete(c.peer);
      if (!this.closed) {if (this.host) this.manager!.disconnect(c.peer); else this.fail("与房主的连接已中断，请重新加入房间。");}
    };
    c.on("close", lost); c.on("error", () => {c.close(); lost();});
  }
  private write(id: string, data: object | string, reliable: boolean): SendResult {
    const c = this.connections.get(id);
    if (!c?.open) return "unavailable";
    const buffered = c.dataChannel.bufferedAmount;
    if (buffered > (reliable ? 256000 : 8000) || (c as BufferedConnection).bufferSize > 0) {
      if (reliable) {c.close(); return "unavailable";}
      return "dropped";
    }
    const packet = typeof data === "string" ? data : JSON.stringify(data);
    const limit = Math.min(MAX_ROOM_MESSAGE, c.peerConnection.sctp?.maxMessageSize || 65536);
    if (packet.length > limit / 3 && new TextEncoder().encode(packet).byteLength > limit) {
      if (reliable) c.close();
      return "dropped";
    }
    try {c.send(packet); this.bytes.sent += packet.length; return "direct";} catch {return "unavailable";}
  }
  private heart() {
    if (this.closed) return;
    if (!this.lobby && Date.now() > this.deadline) {this.fail("建房或加入超时，请重试。"); return;}
    if (this.peer?.disconnected && !this.peer.destroyed) {try {this.peer.reconnect();} catch { /* retry next second */ }}
    const now = performance.now();
    const readStats = now >= this.nextStats;
    if (readStats) this.nextStats = now + 5000;
    for (const [id, c] of this.connections) {
      if (!c.open) continue;
      if (now - (this.lastSeen.get(id) ?? now) > 8000) {c.close(); continue;}
      this.write(id, {ping: now}, true);
      if (c.open && readStats) void c.peerConnection.getStats().then(stats => {
        stats.forEach(r => {
          if (r.type !== "transport" || !r.selectedCandidatePairId) return;
          const pair = stats.get(r.selectedCandidatePairId), local = pair && stats.get(pair.localCandidateId), remote = pair && stats.get(pair.remoteCandidateId);
          if (local && remote) this.paths.set(id, local.candidateType === "relay" || remote.candidateType === "relay" ? "TURN RELAY" : "P2P DIRECT");
        });
      }).catch(() => {});
    }
  }
  send(message: object) {if (this.host) this.manager!.command(this.id, message); else this.write(prefix + this.code, {command: message}, true);}
  direct(id: string) {return !!this.connections.get(id)?.open;}
  controlSend(id: string, packet: string) {return this.peerSend(id, packet, true);}
  peerSend(id: string, packet: string, reliable = false): SendResult {
    const result = this.write(id, {packet}, reliable);
    if (!reliable) this.realtime[result]++;
    return result;
  }
  broadcast(packet: string) {const encoded = JSON.stringify({packet}); for (const id of this.connections.keys()) this.realtime[this.write(id, encoded, false)]++;}
  diagnostics() {return [...this.connections].map(([id, c]) => ({nickname: this.lobby?.members.find(p => p.id === id)?.nickname ?? id, path: this.paths.get(id) ?? "WebRTC 待确认", rtt: this.ping, jitter: this.jitter, buffered: c.dataChannel?.bufferedAmount, ice: undefined as {type: string; protocol: string; remote: string} | undefined, reliableBuffered: c.dataChannel?.bufferedAmount}));}
  status() {return `${[...new Set(this.paths.values())].join(" / ") || "WebRTC 待确认"} · Ping ${this.ping ?? "…"} ms${(this.ping ?? 0) > 200 || this.jitter > 65 ? " · 网络不稳定" : ""}`;}
  forgetToken() {}
  private fail(reason: string) {if (this.closed) return; this.close(); this.ended(reason);}
  close(leave = false) {
    if (this.closed) return;
    if (leave && this.host) for (const id of this.connections.keys()) this.write(id, {lobby: {type: "ended", reason: "房主已离开，比赛结束。"}}, true);
    this.closed = true; clearInterval(this.heartbeat);
    for (const c of this.connections.values()) c.close();
    this.connections.clear(); this.lastSeen.clear(); this.paths.clear(); this.peer?.destroy(); this.onPacket = undefined;
  }
}
