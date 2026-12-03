import assert from "node:assert/strict";
import { test } from "node:test";
import { HostRoom } from "../src/room-host.ts";
import type { Lobby, RoomMessage } from "../src/room-protocol.ts";

test("房主房间支持八人、同队三人、准备重置、加载、结算及重新开局", () => {
  let lobby: Lobby | undefined;
  const messages: RoomMessage[] = [];
  const room = new HostRoom((_id, message) => {messages.push(message); if (message.type === "lobby") lobby = message.lobby;});
  for (let i = 0; i < 8; i++) assert.equal(room.join(String(i), "玩家" + i), true);
  assert.equal(room.join("extra", "满员"), false);
  assert.equal(room.join("0", "重复"), false);
  assert.equal(lobby!.members.filter(p => p.team === 0).length, 4);
  room.command("0", {type: "ready", ready: true});
  room.command("0", {type: "profile", loadout: {crew: "rush", weapon: "manual"}});
  assert.equal(lobby!.members[0].ready, false);
  room.command("0", {type: "settings", mode: "duel"});
  assert.equal(lobby!.mode, "team");
  for (let i = 0; i < 8; i++) room.command(String(i), {type: "ready", ready: true});
  room.command("1", {type: "start"}); assert.equal(lobby!.phase, "lobby");
  room.command("0", {type: "start"}); assert.equal(lobby!.phase, "loading");
  const prepare = messages.find(m => m.type === "prepare");
  assert.ok(prepare?.type === "prepare");
  assert.equal(prepare.setup.players.length, 8);
  for (let i = 0; i < 8; i++) room.command(String(i), {type: "loaded", game: prepare.setup.game});
  assert.equal(lobby!.phase, "playing");
  room.disconnect("2"); assert.equal(lobby!.members.find(p => p.id === "2")!.connected, false);
  room.command("0", {type: "finish", game: prepare.setup.game});
  room.command("0", {type: "rematch"});
  assert.equal(lobby!.phase, "lobby"); assert.equal(lobby!.members.length, 7);
  assert.equal(room.join("new", "新人"), true);
});

test("自由分队保留三人同队及非对称队伍，单挑不丢失", () => {
  let lobby!: Lobby;
  const room = new HostRoom((_id, m) => {if (m.type === "lobby") lobby = m.lobby;});
  for (let i = 0; i < 3; i++) room.join(String(i), "玩家" + i);
  assert.equal(lobby.members.filter(p => p.team === 0).length, 3);
  room.command("2", {type: "profile", team: 1, slot: 0});
  assert.deepEqual(lobby.members.map(p => p.team), [0, 0, 1]);
  room.disconnect("1");
  room.command("0", {type: "settings", mode: "duel"});
  assert.equal(lobby.mode, "duel"); assert.equal(lobby.capacity, 2);
});
