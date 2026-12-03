import type { Lobby, RoomMessage } from "./room-protocol.ts";

export class RelayRoomLink {
  id = "";
  code = "";
  lobby?: Lobby;
  ping?: number;
  jitter = 0;
  bytes = {sent: 0, received: 0};
  realtime = {direct: 0, dropped: 0, unavailable: 0};
  onPacket?: (from: string, packet: string) => void;
  private socket: WebSocket;
  private timer: number;
  private closed = false;

  constructor(room: string, nickname: string, receive: (data: RoomMessage, link: RelayRoomLink) => void,
    ended: (reason: string) => void) {
    const url = new URL(import.meta.env.VITE_ROOM_URL || "/room", location.href);
    if (url.protocol === "http:") url.protocol = "ws:";
    if (url.protocol === "https:") url.protocol = "wss:";
    const socket = this.socket = new WebSocket(url);
    const fail = (reason: string) => {
      if (this.closed) return;
      this.close();
      ended(reason);
    };
    let lastMessage = performance.now();
    let lastCheck = lastMessage;
    this.timer = window.setInterval(() => {
      const now = performance.now();
      // A busy renderer or suspended tab can resume before queued socket events run.
      if (now - lastCheck > 5000) lastMessage = now;
      lastCheck = now;
      if (now - lastMessage > 20000) fail("中转连接超时，请检查网络后重新加入。");
      else if (this.lobby) this.write({ping: now});
    }, 2000);
    socket.onopen = () => this.write({room, nickname});
    socket.onmessage = event => {
      if (this.closed) return;
      lastMessage = performance.now();
      const data = JSON.parse(event.data);
      this.bytes.received += event.data.length;
      if (typeof data.pong === "number") {
        const rtt = Math.round(lastMessage - data.pong);
        if (this.ping !== undefined) this.jitter += (Math.abs(rtt - this.ping) - this.jitter) * .2;
        this.ping = rtt;
        receive({type: "pong", sent: data.pong}, this);
      } else if (typeof data.packet === "string") this.onPacket?.(data.from, data.packet);
      else if (data.type === "ended") fail(data.reason);
      else {
        if (data.type === "welcome") { this.id = data.id; this.code = data.code; }
        if (data.type === "lobby") this.lobby = data.lobby;
        receive(data, this);
      }
    };
    socket.onclose = () => fail("中转连接已断开，请重新加入房间。");
    socket.onerror = () => fail("无法连接房间中转，请检查游戏网址和网络。");
  }
  get host() { return !!this.id && this.lobby?.host === this.id; }
  get me() { return this.lobby?.members.find(p => p.id === this.id); }
  private write(data: object, reliable = true) {
    if (this.socket.readyState !== WebSocket.OPEN) return "unavailable";
    if (!reliable && this.socket.bufferedAmount > 8192) return "dropped";
    if (this.socket.bufferedAmount > 512000) { this.socket.close(); return "unavailable"; }
    const raw = JSON.stringify(data);
    this.socket.send(raw);
    this.bytes.sent += raw.length;
    return "direct";
  }
  send(command: object) { this.write({command}); }
  peerSend(to: string, packet: string, reliable = false) {
    const result = this.write({to, packet, reliable}, reliable);
    if (!reliable) this.realtime[result]++;
    return result;
  }
  controlSend(to: string, packet: string) { return this.peerSend(to, packet, true); }
  broadcast(packet: string) { this.realtime[this.write({packet}, false)]++; }
  diagnostics() {
    return [{nickname: "房间中转", path: "WebSocket", rtt: this.ping, jitter: this.jitter,
      buffered: this.socket.bufferedAmount, ice: undefined}];
  }
  status() { return this.lobby ? `WebSocket 中转 · 到中转 Ping ${this.ping ?? "…"} ms` : "正在连接房间中转…"; }
  close(_leave = false) {
    this.closed = true;
    clearInterval(this.timer);
    this.socket.close();
    this.onPacket = undefined;
  }
}
