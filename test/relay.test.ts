import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import { attachRooms } from "../server/rooms.mjs";

test("relay routes host snapshots and guest inputs inside their room and closes guests on host exit", {timeout: 8000}, async t => {
  const server = createServer();
  attachRooms(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const sockets: WebSocket[] = [];
  t.after(() => { for (const socket of sockets) socket.terminate(); server.close(); });
  async function join(room: string, nickname: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/room`);
    sockets.push(socket);
    await once(socket, "open");
    const welcome = once(socket, "message");
    socket.send(JSON.stringify({room, nickname}));
    const [raw] = await welcome;
    return {socket, data: JSON.parse(raw.toString())};
  }
  const host = await join("create", "房主");
  assert.match(host.data.code, /^\d{6}$/);
  const guest = await join(host.data.code, "同学甲");
  const third = await join(host.data.code, "同学乙");
  const other = await join("create", "独立房间");
  const guests = [guest, third];
  const packets = guests.map(g => once(g.socket, "message"));
  host.socket.send(JSON.stringify({packet: "snapshot"}));
  for (const [raw] of await Promise.all(packets))
    assert.deepEqual(JSON.parse(raw.toString()), {from: host.data.id, packet: "snapshot"});
  const unexpected: string[] = [];
  for (const g of [third, other]) g.socket.on("message", raw => {
    if (JSON.parse(raw.toString()).packet) unexpected.push(raw.toString());
  });
  for (const target of [third, other, host])
    guest.socket.send(JSON.stringify({to: target.data.id, from: host.data.id, packet: "input"}));
  const [input] = await once(host.socket, "message");
  assert.deepEqual(JSON.parse(input.toString()), {from: guest.data.id, packet: "input"});
  const endings = guests.map(g => once(g.socket, "message"));
  host.socket.close();
  for (const [raw] of await Promise.all(endings)) assert.equal(JSON.parse(raw.toString()).type, "ended");
  assert.deepEqual(unexpected, []);
  assert.equal((await join(host.data.code, "再加入")).data.type, "ended");
});
