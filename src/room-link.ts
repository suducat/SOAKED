import { MAX_ROOM_MESSAGE, RECONNECT_MS, type Lobby, type RoomMessage, type Signal } from "./room-protocol.ts";

export const lanRoom = import.meta.env.MODE === "lan";
const endpoint = lanRoom ? "/" : import.meta.env.VITE_DUEL_URL as string | undefined;
export const roomAvailable = !!endpoint && import.meta.env.MODE !== "offline";
const REALTIME_LIMIT = 8_000;
type SendResult = "direct" | "relay" | "dropped" | "unavailable";
const RELIABLE_LIMIT = 256_000;
const protocol = new URLSearchParams(location.search);

type Peer = {
  rtc: RTCPeerConnection;
  live?: RTCDataChannel;
  reliable?: RTCDataChannel;
  pending: RTCIceCandidateInit[];
  signals: Promise<void>;
  ping?: number;
  lastPong: number;
  pongStreak?: number;
  pathJitter?: number;
  ice?: { type: string; protocol: string; remote: string; rtt?: number };
  readingStats?: boolean;
};

export class RoomLink {
  private socket?: WebSocket;
  private readonly peers = new Map<string, Peer>();
  private readonly routeRtt = new Map<string, { rtt: number; jitter: number }>();
  private retryTimer = 0;
  private readonly heartbeat: number;
  private retryUntil = 0;
  private misses = 0;
  private closed = false;
  private token = "";
  id = "";
  code = "";
  lobby?: Lobby;
  ping?: number;
  onPacket?: (from: string, packet: string) => void;
  bytes = { sent: 0, received: 0 };
  readonly realtime = { direct: 0, relay: 0, dropped: 0, unavailable: 0 };
  diagnostics() {
    const peers = this.lobby?.members.filter(p => p.connected && p.id !== this.id && (this.host || p.id === this.lobby!.host)) ?? [];
    return peers.map(({ id, nickname }) => {
      const peer = this.peers.get(id);
      const direct = this.direct(id);
      const route = this.routeRtt.get(id);
      return { nickname, path: direct ? this.path(peer) : "WebSocket", ice: peer?.ice,
        rtt: direct ? peer?.ping : route?.rtt ?? this.ping, jitter: direct ? peer?.pathJitter ?? 0 : route?.jitter ?? this.jitter,
        buffered: direct ? peer?.live?.bufferedAmount : this.socket?.bufferedAmount,
        reliableBuffered: direct ? peer?.reliable?.bufferedAmount : undefined };
    });
  }

  private path(peer?: Peer) {
    if (!peer?.ice) return "WebRTC";
    return [peer.ice.type, peer.ice.remote].includes("relay") ? "TURN RELAY" : "P2P DIRECT";
  }

  private async readIce(peer: Peer) {
    if (peer.readingStats) return;
    peer.readingStats = true;
    try {
      const stats = await peer.rtc.getStats();
      let selected: string | undefined;
      stats.forEach(report => { if (report.type === "transport") selected = report.selectedCandidatePairId; });
      if (!selected) return;
      const pair = stats.get(selected);
      const local = pair && stats.get(pair.localCandidateId), remote = pair && stats.get(pair.remoteCandidateId);
      if (local && remote) peer.ice = { type: local.candidateType, protocol: local.protocol,
        remote: remote.candidateType, rtt: pair.currentRoundTripTime === undefined ? undefined : pair.currentRoundTripTime * 1000 };
    } catch { /* Optional browser statistics. */ }
    finally { peer.readingStats = false; }
  }
  jitter = 0;
  private lastRtt?: number;

  constructor(room: string, private nickname: string, private receive: (data: RoomMessage, link: RoomLink) => void,
    private ended: (reason: string) => void) {
    this.heartbeat = window.setInterval(() => this.heart(), 1000);
    if (room !== "create") {
      try { this.token = sessionStorage.getItem("soaked.room." + room) ?? ""; } catch { /* optional */ }
    }
    try { this.connect(room); } catch (error) {
      this.close();
      throw error;
    }
  }

  get host() { return !!this.id && this.lobby?.host === this.id; }
  get me() { return this.lobby?.members.find(p => p.id === this.id); }
  get reconnecting() { return !!this.retryUntil; }

  private connect(room: string) {
    const url = new URL(endpoint!, location.origin);
    url.protocol = url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
    url.pathname = url.pathname.replace(/\/$/, "") + "/room/" + room;
    url.search = "";
    const ws = this.socket = new WebSocket(url);
    ws.addEventListener("open", () => this.send({ type: "hello", nickname: this.nickname, token: this.token }));
    ws.addEventListener("message", event => {
      if (this.closed || ws !== this.socket || typeof event.data !== "string") return;
      let data: RoomMessage;
      try { data = JSON.parse(event.data); } catch { return; }
      this.misses = 0;
      if (data.type === "welcome") {
        this.code = data.code;
        this.id = data.id;
        this.token = data.token;
        this.retryUntil = 0;
        this.retryTimer = 0;
        try { sessionStorage.setItem("soaked.room." + this.code, data.token); } catch { /* optional */ }
      } else if (data.type === "lobby") {
        this.lobby = data.lobby;
        this.updatePeers();
      } else if (data.type === "ended") {
        this.fail(data.reason);
        return;
      } else if (data.type === "signal") {
        this.signal(data.from, data.signal);
        return;
      } else if (data.type === "relay") {
        this.packet(data.from, data.packet);
        return;
      } else if (data.type === "pong") {
        const rtt = performance.now() - data.sent;
        if (Number.isFinite(rtt)) {
          if (this.lastRtt !== undefined) this.jitter += (Math.abs(rtt - this.lastRtt) - this.jitter) * .2;
          this.lastRtt = rtt;
          this.ping = Math.round(rtt);
        }
      }
      this.receive(data, this);
    });
    ws.addEventListener("close", ({ code }) => {
      if (this.closed || ws !== this.socket) return;
      if (this.code && !this.host && (this.reconnecting || code === 1006 || code === 1012 || code === 1013)) {
        for (const id of this.peers.keys()) this.dropPeer(id);
        this.retryUntil ||= Date.now() + RECONNECT_MS;
        if (Date.now() < this.retryUntil) {
          this.retryTimer = window.setTimeout(() => this.connect(this.code), 750);
          return;
        }
      }
      const reasons: Record<number, string> = {
        4002: "昵称需包含 1～12 个可见字符。",
        4004: "房间不存在或房主已离开。",
        4008: "本设备的房间连接已被替换。",
        4009: "房间已满。",
        4010: "比赛已经开始或重连凭证已过期。",
        4011: "房主已将你移出房间。",
        4012: "房主已离开，比赛结束。",
      };
      this.fail(reasons[code] ?? "联机连接已断开。");
    });
  }

  private heart() {
    if (!this.reconnecting && ++this.misses > 14) {
      this.socket?.close();
      if (!this.code || this.host) this.fail("联机服务没有响应。");
      else this.retryUntil = Date.now() + RECONNECT_MS;
      return;
    }
    const now = performance.now();
    this.send({ type: "ping", sent: now });
    const peers = this.lobby?.members.filter(p => p.connected && p.id !== this.id &&
      (this.host || p.id === this.lobby!.host)) ?? [];
    const packet = JSON.stringify({ net: "ping", sent: now });
    for (const { id } of peers) {
      const peer = this.peers.get(id);
      const live = peer?.live;
      if (peer && live?.readyState === "open") void this.readIce(peer);
      if (live?.readyState === "open" && live.bufferedAmount < 1024) live.send(packet);
      if (this.lobby?.phase === "playing") this.controlSend(id, packet);
    }
  }

  direct(id: string) {
    const peer = this.peers.get(id);
    return peer?.live?.readyState === "open" && peer.reliable?.readyState === "open" &&
      (peer.pongStreak ?? 0) >= 2 && performance.now() - peer.lastPong < 4500 &&
      (peer.ping ?? Infinity) < 300 && (peer.pathJitter ?? Infinity) < 120;
  }

  status() {
    if (this.reconnecting) return "正在重连…";
    if (!this.code || !this.lobby) return "正在连接…";
    const peers = this.lobby.members.filter(p => p.id !== this.id && p.connected && (this.host || p.id === this.lobby!.host));
    const rtts = peers.map(p => this.direct(p.id) ? this.peers.get(p.id)?.ping ?? this.ping : this.routeRtt.get(p.id)?.rtt ?? this.ping).filter((p): p is number => p !== undefined);
    const rtt = rtts.length ? Math.max(...rtts) : this.ping;
    const paths = new Set(peers.map(p => this.direct(p.id) ? this.path(this.peers.get(p.id)) : lanRoom ? "LAN WS" : "CLOUD RELAY"));
    const path = [...paths].join(" / ") || (lanRoom ? "LAN WS" : "CLOUD RELAY");
    const jitter = Math.max(this.jitter, ...peers.map(p => this.routeRtt.get(p.id)?.jitter ?? 0));
    return `${path} · Ping ${rtt === undefined ? "…" : rtt + " ms"}${(rtt ?? 0) > 200 || jitter > 65 ? " · 网络不稳定" : ""}`;
  }

  private updatePeers() {
    if (!this.lobby) return;
    const others = this.lobby.members.filter(p => p.connected && p.id !== this.id && (this.host || p.id === this.lobby!.host));
    for (const id of this.peers.keys()) if (!others.some(p => p.id === id)) this.dropPeer(id);
    if (this.host) for (const { id } of others) if (!this.peers.has(id)) this.newPeer(id, true);
  }

  private dropPeer(id: string) {
    const peer = this.peers.get(id);
    this.peers.delete(id);
    this.routeRtt.delete(id);
    peer?.rtc.close();
  }

  private newPeer(id: string, initiate: boolean) {
    if (lanRoom || typeof RTCPeerConnection === "undefined" || protocol.has("relay")) return;
    const rtc = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }] });
    const peer: Peer = { rtc, pending: [], signals: Promise.resolve(), lastPong: -Infinity };
    this.peers.set(id, peer);
    const signal = (data: Signal) => {
      if (this.peers.get(id) === peer) this.send({ type: "signal", to: id, signal: data });
    };
    rtc.onicecandidate = e => { if (e.candidate) signal({ candidate: e.candidate.toJSON() }); };
    rtc.ondatachannel = ({ channel }) => this.channel(id, peer, channel);
    if (initiate) {
      this.channel(id, peer, rtc.createDataChannel("live", { ordered: false, maxRetransmits: 0 }));
      this.channel(id, peer, rtc.createDataChannel("reliable"));
      peer.signals = rtc.setLocalDescription().then(() => {
        if (rtc.localDescription) signal({ description: rtc.localDescription.toJSON() });
      }).catch(() => {});
    }
    return peer;
  }

  private signal(id: string, signal: Signal) {
    if (this.host ? !this.lobby?.members.some(p => p.id === id && p.connected) : id !== this.lobby?.host) return;
    const peer = this.peers.get(id) ?? (!this.host ? this.newPeer(id, false) : undefined);
    if (!peer) return;
    peer.signals = peer.signals.then(async () => {
      if (this.peers.get(id) !== peer) return;
      if ("description" in signal) {
        await peer.rtc.setRemoteDescription(signal.description);
        for (const candidate of peer.pending.splice(0)) await peer.rtc.addIceCandidate(candidate).catch(() => {});
        if (signal.description.type === "offer") {
          await peer.rtc.setLocalDescription();
          if (peer.rtc.localDescription) this.send({ type: "signal", to: id, signal: { description: peer.rtc.localDescription.toJSON() } });
        }
      } else if (peer.rtc.remoteDescription) {
        await peer.rtc.addIceCandidate(signal.candidate);
      } else if (peer.pending.length < 64) peer.pending.push(signal.candidate);
    }).catch(() => {});
  }

  private channel(id: string, peer: Peer, channel: RTCDataChannel) {
    if (channel.label === "live") peer.live = channel;
    else if (channel.label === "reliable") peer.reliable = channel;
    else { channel.close(); return; }
    channel.addEventListener("message", event => {
      if (this.peers.get(id) === peer && typeof event.data === "string") this.packet(id, event.data, peer);
    });
  }

  private packet(from: string, packet: string, peer?: Peer) {
    if (packet.length > MAX_ROOM_MESSAGE) return;
    this.bytes.received += packet.length;
    if (packet.startsWith('{"net"')) {
      try {
        const { net, sent } = JSON.parse(packet);
        if (!Number.isFinite(sent)) return;
        if (net === "ping") {
          const pong = JSON.stringify({ net: "pong", sent });
          if (peer?.live?.readyState === "open") peer.live.send(pong);
          else this.controlSend(from, pong);
        } else if (net === "pong") {
          const rtt = Math.round(performance.now() - sent);
          if (rtt < 0 || rtt > 15_000) return;
          if (peer) {
            peer.pathJitter = peer.ping === undefined ? 0 : (peer.pathJitter ?? 0) * .75 + Math.abs(rtt - peer.ping) * .25;
            const now = performance.now();
            peer.pongStreak = now - peer.lastPong > 4500 ? 1 : Math.min(2, (peer.pongStreak ?? 0) + 1);
            peer.lastPong = now;
            peer.ping = rtt;
          } else {
            const previous = this.routeRtt.get(from);
            this.routeRtt.set(from, { rtt, jitter: previous ? previous.jitter * .8 + Math.abs(rtt - previous.rtt) * .2 : 0 });
          }
        }
      } catch { /* dropped */ }
    } else this.onPacket?.(from, packet);
  }

  send(message: object) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private transmit(id: string, packet: string, reliable: boolean): SendResult {
    const peer = this.peers.get(id);
    const channel = reliable ? peer?.reliable : peer?.live;
    if (!channel || !this.direct(id)) return "unavailable";
    if (channel.bufferedAmount >= (reliable ? RELIABLE_LIMIT : REALTIME_LIMIT)) return "dropped";
    try { channel.send(packet); this.bytes.sent += packet.length; return "direct"; }
    catch { return "unavailable"; }
  }

  private relay(to: string, packet: string, reliable: boolean, direct?: string[]): SendResult {
    if (this.socket?.readyState !== WebSocket.OPEN) return "unavailable";
    if (this.socket.bufferedAmount >= (reliable ? RELIABLE_LIMIT : REALTIME_LIMIT)) return "dropped";
    this.send({ type: "relay", to, direct, packet });
    this.bytes.sent += packet.length;
    return "relay";
  }

  controlSend(id: string, packet: string): SendResult {
    return this.relay(id, packet, true);
  }

  peerSend(id: string, packet: string, reliable = false): SendResult {
    if (!id || id === this.id || packet.length > MAX_ROOM_MESSAGE) return "unavailable";
    let result = this.transmit(id, packet, reliable);
    if (result === "unavailable" || result === "dropped" && reliable) result = this.relay(id, packet, reliable);
    if (!reliable) this.realtime[result]++;
    return result;
  }

  broadcast(packet: string) {
    const excluded: string[] = [];
    let relayPeers = 0;
    for (const p of this.lobby?.members ?? []) {
      if (p.id === this.id || !p.connected) continue;
      const result = packet.length > MAX_ROOM_MESSAGE ? "dropped" : this.transmit(p.id, packet, false);
      if (result === "unavailable") relayPeers++;
      else {
        excluded.push(p.id);
        this.realtime[result]++;
      }
    }
    if (relayPeers) this.realtime[this.relay("*", packet, false, excluded)] += relayPeers;
  }

  forgetToken() {
    if (!this.code) return;
    try { sessionStorage.removeItem("soaked.room." + this.code); } catch { /* optional */ }
  }

  private fail(reason: string) {
    this.forgetToken();
    this.close();
    this.ended(reason);
  }

  close(leave = false) {
    if (leave) {
      this.send({ type: "leave" });
      this.forgetToken();
    }
    this.closed = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.heartbeat);
    for (const id of this.peers.keys()) this.dropPeer(id);
    this.socket?.close();
  }
}
