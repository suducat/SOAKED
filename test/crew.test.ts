import assert from "node:assert/strict";
import { test } from "node:test";
import { CREW, CREW_IDS, RULES as R } from "../src/config.ts";
import type { CrewId } from "../src/config.ts";
import { Match, neutral, shadowed, shadowReady } from "../src/game.ts";
import type { Input } from "../src/game.ts";

const tick = (m: Match, input: Partial<Input> = {}) =>
  m.step(1 / 60, { ...neutral, ...input });
const run = (m: Match, seconds: number, input: Partial<Input> = {}) => {
  for (let i = 0; i < seconds * 60; i++) tick(m, input);
};
const setup = (crew: CrewId) => {
  const m = new Match(true, () => 0.5, true, crew);
  const a = m.player,
    b = m.actors[1];
  b.crew = null;
  return { m, a, b };
};

test("蒸汽清除附近道具和水弹，击退与恢复不会直接增加对手湿透", () => {
  const { m, a, b } = setup("steam");
  Object.assign(a, { x: -4, z: 17, wet: 66, lastHit: 0 });
  Object.assign(b, { x: -2, z: 17, wet: 31, lastHit: 0 });
  tick(m, { gadget: true, aim: b });
  m.zones.push({ kind: "soap", id: 2, owner: 0, x: -4, z: 16, until: 300 });
  tick(m, { skill: true });
  assert.equal(a.wet, 46);
  assert.equal(b.wet, 31);
  assert.ok(b.vx > 0);
  assert.equal(m.balloons.length, 0);
  assert.equal(m.zones.length, 0);
  assert.ok(a.skill.ready > m.time);
  tick(m, { skill: true });
  assert.equal(a.wet, 46);
  b.wet = 99;
  tick(m, { press: true, aim: b });
  run(m, 0.3);
  assert.equal(a.wet, 16);
});

test("蒸汽主动为附近在场队友各减少最多 30 点湿透值", () => {
  const m = new Match(false, () => 0.5, true, "steam");
  const [steam, nearby, lightlyWet, far, enemy] = m.actors;
  for (const a of m.actors.slice(1)) a.crew = null;
  Object.assign(steam, { x: 0, z: 20, wet: 55, lastHit: 0 });
  Object.assign(nearby, { x: 2, z: 20, wet: 57, lastHit: 0 });
  Object.assign(lightlyWet, { x: -2, z: 20, wet: 14, lastHit: 0 });
  Object.assign(far, { x: -6, z: 20, wet: 60, lastHit: 0 });
  Object.assign(enemy, { x: 0, z: 22, wet: 50, lastHit: 0 });
  tick(m, { skill: true });
  assert.deepEqual(
    [steam, nearby, lightlyWet, far, enemy].map((a) => a.wet),
    [35, 27, 0, 60, 50],
  );
  assert.deepEqual(
    m.events
      .filter((e) => e.kind === "steam-heal")
      .map((e) => [e.owner, e.target, e.value]),
    [
      [steam.id, steam.id, 20],
      [steam.id, nearby.id, 30],
      [steam.id, lightlyWet.id, 14],
    ],
  );
  steam.skill.ready = 0;
  nearby.out = R.reset;
  tick(m, { skill: true });
  assert.equal(nearby.wet, 27);
});

test("疾浪直接出局和三秒内标记出局均刷新，闪烁不会越界", () => {
  const { m, a, b } = setup("rush");
  Object.assign(a, { x: -9, z: 21 });
  Object.assign(b, { x: -7, z: 21, wet: 85, lastHit: 0 });
  tick(m, { skill: true, aim: { x: -1, z: 21 } });
  assert.ok(b.out > 0 && a.skill.ready <= m.time);
  Object.assign(a, { x: -9, z: 21, vx: 0, vz: 0 });
  Object.assign(b, {
    x: -3.5,
    z: 21,
    wet: 65,
    out: 0,
    vx: 0,
    vz: 0,
    lastHit: m.time,
  });
  tick(m, { skill: true, aim: { x: -1, z: 21 } });
  assert.ok(b.wet >= 95 && b.skill.markedBy === a.id && a.skill.ready > m.time);
  tick(m, { press: true, aim: b });
  run(m, 0.3);
  assert.ok(b.out > 0 && a.skill.ready <= m.time);
  Object.assign(a, { x: R.halfX - 1, z: 1, vx: 0, vz: 0 });
  tick(m, { skill: true, aim: { x: R.halfX + 10, z: 1 } });
  assert.ok(a.x <= R.halfX - 0.62 + 1e-8);
});

test("疾浪普通命中短暂提速，但脉冲控制仍然有效", () => {
  const { m, a, b } = setup("pulse");
  b.crew = "rush";
  Object.assign(a, { x: -5, z: 7 });
  Object.assign(b, { x: 0, z: 7 });
  tick(m, { press: true, aim: b });
  run(m, 0.2);
  assert.ok(b.skill.swift > m.time);
  assert.equal(b.slowUntil, 0);
  tick(m, { aim: b, skill: true });
  assert.ok(b.skill.stun > m.time);
});

test("脉冲按水域 ID 联动，每个目标结算一次；爆发获得 20 点护盾", () => {
  const { m, a, b } = setup("pulse");
  a.momentum = 49;
  Object.assign(a, { x: -5, z: -4 });
  Object.assign(b, { x: -1, z: -4 });
  tick(m, { press: true, aim: b });
  run(m, 0.23, { aim: b });
  assert.equal(a.skill.shield, 20);
  Object.assign(a, { x: -9, z: 4.8 });
  Object.assign(b, { x: 1, z: 6.3, vx: 0, vz: 0, wet: 60 });
  tick(m, { skill: true, aim: { x: 1, z: 4.8 } });
  assert.ok(b.skill.stun > m.time + CREW.pulse.stunMin);
  assert.equal(
    m.events.filter((e) => e.kind === "stun" && e.target === b.id).length,
    1,
  );
  assert.ok(m.events.some((e) => e.kind === "pulse-water" && e.value === 1));
  assert.equal(
    m.events.some((e) => e.kind === "pulse-water" && e.value !== 1),
    false,
  );
  run(m, R.momentumDuration + 0.1);
  assert.equal(a.skill.shield, 0);
});

test("复活保护精确持续两秒，期间免疫水弹和眩晕", () => {
  const { m, a, b } = setup("pulse");
  b.out = 1 / 60;
  tick(m);
  assert.equal(b.protectedUntil, m.time + 2);
  Object.assign(a, { x: -5, z: b.z });
  tick(m, { aim: b, skill: true, press: true });
  run(m, 0.42);
  assert.equal(b.wet, 0);
  assert.equal(b.skill.stun, 0);
  assert.equal(a.stats.hits, 0);
  run(m, 1.6);
  a.skill.ready = 0;
  tick(m, { aim: b, skill: true, press: true });
  assert.ok(b.skill.stun >= m.time + CREW.pulse.stunMin - 1e-8);
  run(m, 0.42);
  assert.ok(a.stats.hits > 0);
});

test("小鲨在水中持续免受环境湿透，巨浪仍仅限水域", () => {
  const { m, a, b } = setup("finn");
  Object.assign(a, { x: -16, z: 0 });
  tick(m, { skill: true });
  assert.equal(a.skill.ready, 0);
  Object.assign(a, { x: 0, z: -6 });
  tick(m);
  assert.equal(a.burstUntil, 0);
  assert.equal(a.momentum, 0);
  assert.ok(a.skill.inWater && m.events.some((e) => e.kind === "finn-water"));
  run(m, 5);
  assert.equal(a.wet, 0);
  Object.assign(b, { x: 1, z: -6, wet: 0 });
  tick(m, { skill: true, aim: b });
  assert.ok(b.wet > 60 && b.vx > 8);
  assert.ok(a.burstUntil > m.time); // The successful active skill still rewards normal combat momentum.
});

test("小鲨水域速度提升 35%，离水、暴风雪和眩晕立即取消", () => {
  const measure = (crew: "finn" | "pulse", z: number) => {
    const { m, a } = setup(crew);
    Object.assign(a, { x: 1, z });
    tick(m, { x: 1 });
    return { speed: a.vx, swimming: a.skill.inWater };
  };
  const ordinary = measure("pulse", -5.7).speed;
  assert.ok(Math.abs(measure("finn", -5.7).speed - 1.35 * ordinary) < 1e-9);
  assert.equal(measure("finn", -19).speed, measure("pulse", -19).speed);
  assert.equal(measure("finn", -19).swimming, false);
  const { m, a, b } = setup("finn");
  Object.assign(a, { x: 1, z: -5.7 });
  tick(m);
  assert.ok(a.skill.inWater);
  m.zones.push({
    id: 1, kind: "storm", owner: b.id, x: a.x, z: a.z,
    dx: 0, dz: 0, until: m.time + 1,
  });
  tick(m, { x: 1 });
  assert.ok(a.skill.frost > 0);
  assert.equal(a.skill.inWater, false);
  m.zones.length = 0;
  tick(m);
  assert.equal(a.skill.inWater, false);
  Object.assign(a, { x: -5, z: -20 });
  run(m, CREW.finn.waterCooldown);
  Object.assign(a, { x: 1, z: -5.7 });
  tick(m);
  assert.ok(a.skill.inWater);
  a.vx = a.vz = 0;
  a.skill.stun = m.time + 0.5;
  tick(m, { x: 1 });
  assert.equal(a.vx, 0);
  assert.equal(a.skill.inWater, false);
});

test("雪球按实际位移充能；风暴有位移、限制爆发，在商店冻结", () => {
  const { m, a, b } = setup("snowball");
  Object.assign(a, { x: R.halfX - 0.62, z: 8 });
  run(m, 0.5, { x: 1 });
  assert.equal(a.momentum, 0);
  run(m, 0.5, { x: -1 });
  assert.ok(a.momentum > 0);
  Object.assign(a, { x: -5, z: 7, vx: 0, vz: 0 });
  Object.assign(b, { x: 0, z: 7 });
  tick(m, { skill: true, aim: b });
  const storm = m.zones[0],
    x = storm.x;
  run(m, 0.6);
  assert.ok(storm.x > x && b.skill.frost > 0);
  b.crew = "pulse";
  assert.equal(m.skillProblem(b), "风暴中不可用");
  assert.equal(a.skill.frost, 0);
  const now = m.time,
    ready = a.skill.ready,
    position = storm.x,
    frost = b.skill.frost;
  m.openShop();
  run(m, 1);
  assert.deepEqual(
    [m.time, a.skill.ready, storm.x, b.skill.frost],
    [now, ready, position, frost],
  );
  m.shop.ready();
  m.shop.advance(R.shopReady);
  b.z = 13;
  tick(m);
  assert.equal(b.skill.frost, 0);
  const target = { z: storm.z, x: storm.x };
  // Follow the storm for this timing check so its drift cannot end the effect early.
  storm.dx = storm.dz = 0;
  Object.assign(b, target);
  run(m, 4);
  assert.ok(m.zones.includes(storm));
  assert.ok(b.skill.frost > 0);
  run(m, storm.until - m.time + 0.05);
  assert.ok(!m.zones.includes(storm));
  assert.equal(b.skill.frost, 0);
});

test("正式比赛七名成员均以泡沫手炮出场；AI 使用技能并正常完成全局", () => {
  for (const id of CREW_IDS) {
    const m = new Match(false, () => 0.53, true, id, "bucket");
    assert.equal(m.player.crew, id);
    assert.ok(m.actors.every(a => a.weapon === "manual" && a.coins === 30));
    m.selectCrew("finn");
    assert.equal(m.player.crew, id);
  }
  const m = new Match(false, () => 0.51, true, "steam", "manual");
  let used = 0;
  for (let i = 0; i < 11000 && m.winner === null; i++) {
    tick(m);
    used += m.events.filter(
      (e) => e.kind.startsWith("skill-") && (e.owner ?? 0) > 0,
    ).length;
    if (m.shop.phase === "buy") {
      m.shop.ready();
      m.shop.advance(R.shopReady);
    }
  }
  assert.ok(used > 0);
  assert.notEqual(m.winner, null);
});

test("小鲨离水立即退出形态，冷却期间反复入水无效，下一次有效入水重新触发", () => {
  const { m, a } = setup("finn");
  const enter = () => { Object.assign(a, { x: 0, z: -5.7 }); tick(m); };
  const leave = () => { Object.assign(a, { x: -5, z: -20 }); tick(m); };
  enter();
  assert.ok(a.skill.inWater);
  const cooldown = a.skill.waterReady;
  assert.equal(cooldown - m.time, 5);
  leave();
  assert.equal(a.skill.inWater, false);
  enter();
  assert.equal(a.skill.inWater, false);
  assert.equal(a.skill.waterReady, cooldown);
  run(m, 5);
  assert.equal(a.skill.inWater, false);
  leave();
  enter();
  assert.ok(a.skill.inWater);
  assert.equal(a.momentum, 0);
  assert.equal(a.burstUntil, 0);
  run(m, 5);
  assert.ok(a.skill.inWater);
});

test("幻影留下标记，1.5 秒内渐隐，开火立即现身", () => {
  const { m, a, b } = setup("shadow");
  Object.assign(a, { x: -8, z: -20 });
  Object.assign(b, { x: 28, z: -20 });
  const origin = { x: a.x, z: a.z };
  tick(m, { x: 1, skill: true, fire: true, press: true, aim: b });
  const marker = m.zones.find((z) => z.kind === "shadow")!;
  assert.deepEqual({ x: marker.x, z: marker.z }, origin);
  assert.equal(a.stats.shots, 0);
  assert.equal(shadowed(a, m.time), false);
  run(m, 1.54, { x: 1, aim: b });
  assert.ok(a.x > origin.x);
  assert.equal(shadowed(a, m.time), true);
  assert.equal(a.stats.shots, 0);
  tick(m, { fire: true, press: true, aim: b });
  assert.equal(shadowed(a, m.time), false);
  assert.equal(m.zones.length, 0);
  assert.equal(a.stats.shots, 1);
});

test("影返二十秒就绪，轻微提高陆地移动速度", () => {
  for (const ready of [false, true]) {
    const { m, a } = setup("shadow");
    m.time = ready ? CREW.shadow.reviveAfter : CREW.shadow.reviveAfter - 2;
    Object.assign(a, { x: 0, z: -23 });
    assert.equal(shadowReady(a, m.time), ready);
    run(m, 0.8, { x: 1 });
    const factor = ready ? CREW.shadow.readySpeed : 1;
    assert.ok(Math.abs(a.vx / R.baseSpeed - factor) < 0.01);
  }
});
test("幻影影返正常计入对手出局，一次回场后须重新等待", () => {
  const { m, a, b } = setup("steam");
  b.crew = "shadow";
  run(m, CREW.shadow.reviveAfter);
  const splashOut = () => {
    Object.assign(a, { x: -8, z: -20 });
    Object.assign(b, { x: -3, z: -20, wet: 99 });
    tick(m, { press: true, aim: b });
    run(m, 0.32);
  };
  splashOut();
  assert.equal(a.stats.tags, 1);
  assert.equal(b.out, 0);
  assert.ok(b.protectedUntil > m.time);
  run(m, 2.1);
  splashOut();
  assert.equal(a.stats.tags, 2);
  assert.ok(b.out > 0);
});

test("小鲨水域被动与真实连击爆发独立", () => {
  const { m, a, b } = setup("finn");
  Object.assign(a, {
    x: -5,
    z: -20,
    momentum: R.momentumGoal - 1,
    momentumUntil: 5,
  });
  Object.assign(b, { x: 0, z: -20 });
  tick(m, { press: true, aim: b });
  run(m, 0.3);
  assert.ok(a.burstUntil > m.time);
  assert.equal(a.skill.inWater, false);
  const previousBurst = a.burstUntil;
  Object.assign(a, { x: 0, z: 0 });
  tick(m);
  assert.ok(m.events.some((e) => e.kind === "finn-water"));
  assert.equal(a.burstUntil, previousBurst);
  assert.ok(a.skill.inWater);
  assert.ok(!m.events.some((e) => e.kind === "momentum"));
  Object.assign(a, { x: -5, z: -20 });
  tick(m);
  assert.equal(a.skill.inWater, false);
  assert.equal(a.burstUntil, previousBurst);
});

test("小鲨巨浪只命中瞄准扇形，能扫到原范围外的前方目标", () => {
  const scenario = (x: number, z: number) => {
    const { m, a, b } = setup("finn");
    Object.assign(a, { x: -2, z: 0 });
    Object.assign(b, { x, z });
    tick(m, { skill: true, aim: { x: 10, z: 0 } });
    return b.lastHit === m.time;
  };
  assert.equal(scenario(6, 0), true);
  assert.equal(scenario(-6, 0), false);
  assert.equal(scenario(-2, 4), false);
});
