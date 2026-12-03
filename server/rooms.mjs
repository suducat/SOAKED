import { randomInt, randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { HostRoom } from "../src/room-host.ts";
import { MAX_ROOM_MESSAGE, nicknameValue } from "../src/room-protocol.ts";

export function attachRooms(server) {
  const rooms = new Map();
  const wss = new WebSocketServer({noServer: true, maxPayload: MAX_ROOM_MESSAGE * 3});
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/room") return;
    wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws));
  });
  function send(ws, message, reliable = true) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (!reliable && ws.bufferedAmount > 8192) return;
    if (ws.bufferedAmount > 512000) { ws.terminate(); return; }
    ws.send(JSON.stringify(message));
  }
  function end(ws, reason) {
    send(ws, {type: "ended", reason});
    ws.close();
  }
  wss.on("connection", ws => {
    const id = randomUUID();
    let room, code;
    const joinTimeout = setTimeout(() => ws.close(), 10000);
    ws.alive = true;
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => { ws.alive = true; });
    ws.on("message", (raw, binary) => {
      let d;
      try { d = JSON.parse(raw); } catch { ws.close(); return; }
      if (binary || !d || typeof d !== "object") { ws.close(); return; }
      if (!room) {
        if (!nicknameValue(d.nickname)) return end(ws, "昵称无效。");
        if (d.room === "create") {
          if (rooms.size >= 256) return end(ws, "中转房间已满。");
          do { code = String(randomInt(1000000)).padStart(6, "0"); } while (rooms.has(code));
          const clients = new Map();
          const manager = new HostRoom((to, message) => {
            const client = clients.get(to);
            send(client, message);
            if (message.type === "ended") { clients.delete(to); client?.close(); }
          });
          room = {host: id, clients, manager};
          rooms.set(code, room);
        } else {
          code = d.room;
          room = rooms.get(code);
          if (!room) return end(ws, "房间不存在，请核对六位码和游戏网址。");
        }
        clearTimeout(joinTimeout);
        room.clients.set(id, ws);
        send(ws, {type: "welcome", code, id, token: ""});
        if (!room.manager.join(id, d.nickname)) {
          room.clients.delete(id);
          end(ws, "房间已满或比赛已开始。");
        }
        return;
      }
      if (!room.clients.has(id) || ws.readyState !== WebSocket.OPEN) return;
      if (Number.isFinite(d.ping)) send(ws, {pong: d.ping});
      else if (d.command) room.manager.command(id, d.command);
      else if (typeof d.packet === "string" && d.packet.length <= MAX_ROOM_MESSAGE) {
        const message = {from: id, packet: d.packet};
        if (id === room.host && d.to === undefined) {
          for (const [peer, client] of room.clients) if (peer !== id) send(client, message, false);
        } else if ((id === room.host || d.to === room.host) && d.to !== id)
          send(room.clients.get(d.to), message, d.reliable === true);
      }
    });
    ws.on("close", () => {
      clearTimeout(joinTimeout);
      if (!room || !room.clients.delete(id)) return;
      if (id !== room.host) { room.manager.disconnect(id); return; }
      rooms.delete(code);
      for (const client of room.clients.values()) end(client, "房主已离开，比赛结束。");
      room.clients.clear();
    });
  });
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 15000);
  timer.unref();
  server.on("close", () => { clearInterval(timer); wss.close(); });
}
