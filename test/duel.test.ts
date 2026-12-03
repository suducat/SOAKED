import { parseRoomCode } from "../src/network-validation.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { CREW, ECONOMY, RULES as R, TANKS, WEAPONS } from "../src/config.ts";
import { DUEL_SECONDS, Match, neutral, shotFalloff } from "../src/game.ts";

const dt = 1 / 60;
const duel = () => Match.createDuel([
  { crew: "overclock", weapon: "charge" },
  { crew: "shadow", weapon: "bucket" },
], 0);

test("双人单挑由双方输入驱动，六次击出不提前结束，120 秒后按击出数结算", () => {
  const m = duel();
  const [host, guest] = m.actors;
  const start = guest.x;
  for (let i = 0; i < 30; i++) m.step(dt, neutral, { ...neutral, x: -1, aim: host });
  assert.ok(guest.x < start - 1);
  assert.equal(guest.stats.shots, 0);
  for (let i = 0; i < 6; i++) {
    Object.assign(host, { x: -2, z: 4, out: 0, protectedUntil: 0, wet: 99 });
    Object.assign(guest, { x: 0, z: 4, shot: 0, clips: [36] });
    m.step(dt, neutral, { ...neutral, press: true, aim: host, gadget: true });
  }
  assert.deepEqual(m.scores, [0, 6]);
  assert.equal(m.winner, null);
  assert.ok(m.balloons.length === 0);
  assert.ok(m.actors.every((a) => a.coins === 0));
  m.openShop();
  assert.equal(m.shop.phase, "play");
  for (let i = 0; i < DUEL_SECONDS / dt; i++) m.step(dt, neutral);
  assert.equal(m.remaining, 0);
  assert.ok(Math.abs(m.time - DUEL_SECONDS) < 1e-7);
  assert.equal(m.winner, 1);
  assert.equal(m.surge, false);
});

test("两名真人都能释放技能，幻影即时回场只增加一次比分", () => {
  const m = duel();
  const [host, guest] = m.actors;
  Object.assign(host, { x: -4, z: 4, charge: R.chargeMax });
  Object.assign(guest, { x: -1, z: 4, wet: 99, protectedUntil: 0 });
  m.time = CREW.shadow.reviveAfter + 1;
  m.step(dt, { ...neutral, skill: true, release: true, aim: guest });
  assert.ok(host.clockwork?.node);
  assert.ok(m.events.some((e) => e.kind === "shadow-return" && e.owner === guest.id));
  assert.equal(guest.out, 0);
  assert.deepEqual(m.scores, [1, 0]);
  m.step(dt, neutral, { ...neutral, skill: true });
  assert.ok(guest.skill.veilUntil > m.time);
});

test("满蓄光束实际结算八次，近距离湿透提升约 15% 且水罐总量维持旧版", () => {
  const m = duel(), [a, b] = m.actors;
  Object.assign(a, { x: -4, z: 4, charge: R.chargeMax });
  const aim = { x: -2.5, z: 4 };
  let hits = 0;
  let wet = 0;
  for (let i = 0; i < 61; i++) {
    Object.assign(b, aim, { wet: 0, vx: 0, vz: 0, protectedUntil: 0 });
    m.step(dt, { ...neutral, aim, release: i === 0 });
    for (const e of m.events) if (e.kind === "hit" && e.owner === a.id) {
      hits++;
      wet += e.value!;
    }
  }
  assert.equal(hits, 8);
  const at = Math.max(0, 1.5 - 0.75 - R.hitRadius - R.chargeBeamRadius);
  const previous = 11 * WEAPONS.charge.wet * 0.63 * shotFalloff(at / 15, "charge");
  assert.ok(wet / previous >= 1.15 && wet / previous <= 1.20);

  const tankMatch = new Match(true, undefined, false, "steam", "charge");
  const p = tankMatch.player;
  Object.assign(p, { x: 26, z: 0, charge: R.chargeMax });
  for (let i = 0; i < 61; i++)
    tankMatch.step(dt, { ...neutral, aim: TANKS[1], release: i === 0 });
  const pastTank = 11 * WEAPONS.charge.score * 0.63 * 0.65 *
    shotFalloff((6 - 0.75 - R.tankRadius - R.chargeBeamRadius) / 15, "charge");
  assert.ok(Math.abs(tankMatch.scores[0] - pastTank) < 1e-6);
});

test("小鲨甩尾未命中也只补当前弹夹，遵守最低水耗和上限", () => {
  const m = Match.createDuel([
    { crew: "steam", weapon: "manual" },
    { crew: "finn", weapon: "bucket" },
  ], 1);
  const a = m.player;
  Object.assign(a, { x: 0, z: 4, pack: 0, clips: [0] });
  m.step(dt, { ...neutral, skill: true, aim: { x: 1, z: 4 } });
  assert.equal(a.clips[0], WEAPONS.bucket.costWater);
  assert.equal(a.pack, 0);
  assert.equal(a.skill.ready, CREW.finn.cooldown + dt);
  m.step(dt, { ...neutral, skill: true, aim: { x: 1, z: 4 } });
  assert.equal(a.clips[0], WEAPONS.bucket.costWater);
  a.clips[0] = 35;
  a.skill.ready = 0;
  m.step(dt, { ...neutral, skill: true, aim: { x: 1, z: 4 } });
  assert.equal(a.clips[0], 36);
});

test("正式 4V4 出局扣款按 4% 向下取整、上限 4，并转给击出者", () => {
  for (const [balance, loss] of [[24, 0], [25, 1], [50, 2], [75, 3], [100, 4], [500, 4]]) {
    const m = new Match(false, undefined, false, "steam", "bucket");
    for (const actor of m.actors.slice(1)) actor.out = 20;
    const b = m.actors[4];
    Object.assign(m.player, { x: -3, z: 4, coins: 0 });
    Object.assign(b, { x: -1, z: 4, wet: 99, out: 0, crew: "shadow", coins: balance, protectedUntil: 0 });
    b.skill.aliveSince = -CREW.shadow.reviveAfter;
    m.step(dt, { ...neutral, press: true, aim: b });
    assert.equal(b.coins, balance - loss);
    assert.equal(m.player.coins, ECONOMY.knockout + loss);
    assert.equal(b.out, 0);
  }
});

test("房间码保留前导零，并接收带空格、连字符和全角数字的粘贴", () => {
  assert.equal(parseRoomCode(" ０１２-３４５ "), "012345");
  assert.equal(parseRoomCode("012345"), "012345");
  assert.equal(parseRoomCode("12345"), undefined);
  assert.equal(parseRoomCode("0123456"), undefined);
  assert.equal(parseRoomCode("A12345"), undefined);
});
