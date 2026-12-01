import assert from "node:assert/strict";
import { test } from "node:test";
import { CREW, RULES, WEAPONS } from "../src/config.ts";
import type { Weapon } from "../src/config.ts";
import { Match, neutral } from "../src/game.ts";
import type { Input } from "../src/game.ts";

const c = CREW.overclock;
const dt = 1 / 60;
function setup(weapon: Weapon = "manual") {
  const match = new Match(true, () => .5, true, "overclock", weapon);
  const a = match.player, clock = a.clockwork!;
  Object.assign(a, { x: -6, z: 21 });
  const tick = (input: Partial<Input> = {}) => match.step(dt, { ...neutral, ...input });
  const run = (seconds: number, input: Partial<Input> = {}) => {
    for (let frame = 0; frame < Math.round(seconds / dt); frame++) tick(input);
  };
  return { match, a, clock, tick, run };
}

test("腕表充能封顶，持续有效跑动才消费一次，干地和撞墙不会空耗", () => {
  const { match, a, clock, run } = setup();
  run(4);
  assert.ok(Math.abs(clock.energy - .8) < 1e-9);
  run(2);
  assert.equal(clock.energy, 1);
  Object.assign(a, { x: RULES.halfX - .62, z: 21 });
  run(2, { x: 1 });
  assert.equal(clock.energy, 1);
  assert.equal(clock.run, 0);
  Object.assign(a, { x: -6, z: 21, vx: 0, vz: 0 });
  run(1.2, { x: 1 });
  assert.equal(clock.energy, 1);
  run(.48, { x: 1 });
  assert.equal(clock.action, "run");
  assert.ok(clock.energy < .1);
  assert.equal(a.burstUntil, 0);
  assert.equal(a.momentum, 0);
  assert.ok(match.time > 8);
});

test("有效射击与装水优先于滑铲，空枪和普通换弹不会消耗", () => {
  const shot = setup("electric");
  shot.clock.energy = 1;
  shot.tick({ press: true, fire: true, slide: true, aim: { x: 4, z: 21 } });
  assert.equal(shot.clock.action, "shoot");
  assert.equal(shot.a.stats.shots, 1);
  assert.equal(shot.a.shot, WEAPONS.electric.interval * c.shotFactor);
  assert.ok(shot.a.slide > 0);
  assert.equal(shot.match.events.filter((event) => event.kind === "time-accelerate").length, 1);

  const reload = setup();
  reload.clock.energy = 1;
  reload.a.clips[0] = 0;
  reload.tick({ reload: true, fire: true, press: true });
  assert.equal(reload.clock.action, undefined);
  assert.equal(reload.clock.energy, 1);
  assert.equal(reload.a.swap, RULES.swapTime);
  assert.equal(reload.a.stats.shots, 0);

  const empty = setup();
  empty.clock.energy = 1;
  empty.a.clips.fill(0);
  empty.tick({ press: true });
  assert.equal(empty.clock.energy, 1);
  Object.assign(empty.a, { x: 0, z: -6 });
  empty.tick({ reload: true, slide: true });
  assert.equal(empty.a.fill, true);
  assert.equal(empty.clock.action, "refill");
  assert.equal(empty.a.clips[0], WEAPONS.manual.fill * dt * c.refillMultiplier);
  assert.ok(empty.a.slide > 0);
});

test("装水超频按缺水与实际补给决定，经过水源、补满及取消均不会留下超频", () => {
  const full = setup("electric");
  full.clock.energy = 1;
  Object.assign(full.a, { x: 0, z: -6 });
  full.tick({ reload: true });
  assert.equal(full.a.fill, false);
  assert.equal(full.clock.energy, 1);

  const crossing = setup("electric");
  crossing.clock.energy = 1;
  crossing.a.clips[0] = 0;
  Object.assign(crossing.a, { x: 0, z: -6, vx: 5 });
  crossing.tick({ autoFill: true, x: 1 });
  assert.equal(crossing.a.fill, true);
  assert.equal(crossing.clock.action, "refill");
  assert.ok(crossing.clock.energy < .1);
  assert.equal(crossing.a.clips[0], WEAPONS.electric.fill * dt * c.refillMultiplier);

  const refill = setup("electric");
  refill.clock.energy = 1;
  refill.a.clips[0] = 0;
  Object.assign(refill.a, { x: 0, z: -6 });
  refill.tick({ reload: true });
  assert.equal(refill.clock.action, "refill");
  refill.tick({ reload: true });
  assert.equal(refill.clock.action, undefined);
  assert.equal(refill.a.fill, false);
  assert.ok(refill.clock.energy < .1);
  refill.tick({ reload: true });
  assert.equal(refill.clock.action, undefined);
  assert.equal(refill.a.clips[0], WEAPONS.electric.fill * dt * (c.refillMultiplier + 1));
});

test("蓄力和滑铲加速单独作用，回场拥有最高优先级且只执行一次", () => {
  const charge = setup("charge");
  charge.clock.energy = 1;
  charge.tick({ fire: true, press: true, slide: true });
  assert.equal(charge.clock.action, "charge");
  assert.equal(charge.a.charge, dt * c.chargeMultiplier);
  charge.tick({ fire: true });
  assert.equal(charge.a.charge, dt * c.chargeMultiplier * 2);
  const slide = setup();
  slide.clock.energy = 1;
  slide.tick({ slide: true });
  assert.equal(slide.clock.action, "slide");
  assert.equal(slide.a.slide, RULES.slideTime - dt / c.slideFactor);
  const ret = setup();
  ret.clock.energy = 1;
  ret.clock.action = "run";
  ret.clock.until = 2;
  ret.a.skill.ready = 17;
  ret.a.out = RULES.reset;
  ret.tick({ fire: true, press: true });
  assert.equal(ret.clock.action, "return");
  assert.ok(Math.abs(ret.a.out - (RULES.reset * c.returnFactor - dt)) < 1e-9);
  let returned = 0;
  for (let i = 0; i < 240; i++) {
    ret.tick();
    returned += ret.match.events.filter((event) => event.kind === "return" && event.owner === 0).length;
  }
  assert.equal(returned, 1);
  assert.equal(ret.a.skill.ready, 17);
});

test("时空超载一秒充能，五秒后只恢复自身白名单，不重放计分与道具", () => {
  const { match, a, clock, tick, run } = setup("electric");
  const b = match.actors[1];
  a.wet = 22;
  a.lastHit = match.time;
  a.clips[0] = 11;
  a.pack = 3;
  tick({ skill: true });
  assert.ok(clock.node);
  assert.ok(match.zones.some((zone) => zone.kind === "time"));
  const ready = a.skill.ready;
  run(1);
  assert.equal(clock.energy, 1);
  a.wet = 48;
  a.clips[0] = 4;
  a.pack = 0;
  a.coins = 54;
  a.uses = 0;
  b.wet = 45;
  b.lastHit = match.time + 5;
  match.scores[0] = 12;
  Object.assign(a, { x: 2, z: 21 });
  run(4.05);
  assert.equal(clock.node, undefined);
  assert.deepEqual([a.x, a.z], [-6, 21]);
  assert.ok(a.wet <= 22 && a.wet >= 21.5);
  assert.equal(a.clips[0], 11);
  assert.equal(a.pack, 3);
  assert.equal(a.skill.ready, ready);
  assert.equal(a.coins, 54);
  assert.equal(a.uses, 0);
  assert.notEqual(b.wet, 22);
  assert.equal(match.scores[0], 12);
  assert.ok(match.time > 5);
  assert.ok(!match.zones.some((zone) => zone.kind === "time"));
});

test("超载期间被击败取消回溯并保留冷却，进入商店也不跨轮回溯", () => {
  const { match, a, clock, tick } = setup();
  const b = match.actors[1];
  a.wet = 98;
  tick({ skill: true });
  const ready = a.skill.ready;
  match.shots.push({
    id: 998, owner: b.id, x: a.x - 1, z: a.z, previous: { x: a.x - 1, z: a.z },
    vx: 42, vz: 0, left: 10, reach: 10, wet: 20, score: 0, kind: "manual",
  });
  tick();
  assert.ok(a.out);
  assert.equal(clock.node, undefined);
  assert.ok(match.zones.every((zone) => zone.kind !== "time"));
  assert.equal(a.skill.ready, ready);
  assert.equal(b.stats.tags, 1);

  const shop = setup();
  shop.tick({ skill: true });
  assert.ok(shop.clock.node);
  shop.match.openShop();
  assert.equal(shop.clock.node, undefined);
});

test("一次喷射超频覆盖配置时段内的多次喷射，并恢复原始间隔", () => {
  const { match, a, clock, tick } = setup("manual");
  const input = { fire: true, aim: { x: RULES.halfX, z: 21 } };
  clock.energy = 1;
  tick(input);
  const end = clock.until;
  assert.ok(Math.abs(end - match.time - c.shotDuration) < 1e-8);
  const base = WEAPONS.manual.interval;
  let quick = 0, normal = 0;
  for (let i = 0; i < Math.ceil((c.shotDuration + .6) / dt); i++) {
    const shots = a.stats.shots;
    tick(input);
    if (a.stats.shots === shots) continue;
    if (match.time < end - 1e-7) {
      assert.equal(a.shot, base * c.shotFactor);
      quick++;
    } else {
      assert.equal(a.shot, base);
      normal++;
    }
  }
  assert.ok(quick > 1 && normal > 0);
  assert.equal(clock.action, undefined);
  assert.equal(a.stats.used, a.stats.shots * WEAPONS.manual.costWater);
});

test("进行中的装水可在腕表就绪时进入超频，出水立即结束", () => {
  const { a, clock, tick } = setup("electric");
  Object.assign(a, { x: 0, z: -6 });
  a.clips[0] = 0;
  tick({ reload: true, x: 1 });
  assert.equal(clock.action, undefined);
  clock.energy = 1;
  tick({ x: 1 });
  assert.equal(clock.action, "refill");
  assert.equal(a.clips[0], WEAPONS.electric.fill * dt * (1 + c.refillMultiplier));
  Object.assign(a, { x: -5, z: -20 });
  tick();
  assert.equal(a.fill, false);
  assert.equal(clock.action, undefined);
});

test("超频跑步叠加其他加速时不会突破移速上限，也会收住继承的超速", () => {
  const { match, a, clock, tick } = setup();
  match.surge = true;
  clock.energy = 1;
  clock.run = c.runThreshold;
  a.boost = 2;
  a.burstUntil = 2;
  a.vx = RULES.speedLimit * 1.4;
  for (let i = 0; i < 12; i++) {
    const x = a.x;
    tick({ x: 1 });
    assert.equal(clock.action, "run");
    assert.ok(Math.hypot(a.vx, a.vz) <= RULES.speedLimit + 1e-8);
    assert.ok(a.x - x <= RULES.speedLimit * dt + 1e-8);
  }
});

test("超频滑铲保留加成，叠加肥皂和爆发时与普通滑铲共用上限", () => {
  const { match, a, clock, tick } = setup();
  match.surge = true;
  a.boost = 2;
  clock.energy = 1;
  const x = a.x;
  tick({ x: 1, slide: true });
  assert.equal(clock.action, "slide");
  assert.ok(a.x > x);
  assert.ok(Math.hypot(a.vx, a.vz) <= RULES.speedLimit * 1.18 + 1e-8);
});
