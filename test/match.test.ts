import { routeStep } from "../src/bot-route.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ECONOMY,
  GEAR,
  WEAPON_STATIONS,
  DRY_ZONES,
  BASES,
  HOSES,
  PROMENADES,
  WALLS,
  OBSTACLES,
  RULES as R,
  TANKS,
  WEAPONS,
} from "../src/config.ts";
import {
  Match,
  neutral,
  gadgetLanding,
  shotSize,
  shotFalloff,
  shallow,
  spreadAngle,
} from "../src/game.ts";
import type { Input } from "../src/game.ts";
const run = (m: Match, seconds: number, input: Partial<Input> = {}) => {
  for (let i = 0; i < Math.round(seconds * 60); i++)
    m.step(1 / 60, { ...neutral, ...input });
};

test("开赛倒计时锁定移动、射击和正式比赛时间", () => {
  const m = new Match(false);
  m.countdown = R.matchCountdown;
  const positions = m.actors.map(({ x, z }) => ({ x, z }));
  const input = { x: 1, press: true, fire: true, aim: { x: 0, z: 7 } };
  run(m, 2, input);
  assert.ok(Math.abs(m.countdown - 1) < 1e-8);
  run(m, 1, input);
  assert.equal(m.countdown, 0);
  assert.equal(m.time, 0);
  assert.equal(m.remaining, R.roundTime);
  assert.deepEqual(
    m.actors.map(({ x, z }) => ({ x, z })),
    positions,
  );
  assert.equal(m.shots.length, 0);
  run(m, 0.1, input);
  assert.ok(m.time > 0 && m.player.x > positions[0].x);
});

test("蓄力持续时降低移速，松开后恢复", () => {
  const m = new Match(true, undefined, false, "steam", "charge");
  const walk = new Match(true, undefined, false, "steam", "charge");
  for (const match of [m, walk]) Object.assign(match.player, { x: 0, z: -20 });
  const aim = { x: 14, z: -20 };
  run(m, 0.75, { x: 1, fire: true, aim });
  run(walk, 0.75, { x: 1, aim });
  assert.ok(m.player.charge > 0);
  assert.ok(m.player.x < walk.player.x * 0.91);
  run(m, 1 / 60, { x: 1, release: true, aim });
  assert.equal(m.player.charge, 0);
  run(m, 0.4, { x: 1, aim });
  assert.ok(m.player.vx > walk.player.vx * 0.98);
});

test("独立弹夹、浅水蓄水与保留旧弹夹", () => {
  const m = new Match(true),
    p = m.player;
  Object.assign(p, { x: 0, z: 0, clips: [6, 8, 16] });
  run(m, 0.5);
  assert.equal(p.clips[0], 6);
  assert.ok(p.clips[1] > 8 && p.clips[2] > 16);
  p.x = -7;
  p.z = 17;
  run(m, 1 / 60, { reload: true });
  assert.equal(p.clip, 2);
  assert.ok(p.clips[0] >= 6 && p.clips[0] < 7);
});

test("水弹在射程末端只落水一次，命中时在接触点炸开", () => {
  const m = new Match(true, () => 0.5);
  const [player, rival] = m.actors;
  Object.assign(player, { x: -9, z: -20 });
  const aim = { x: 30, z: -20 };
  function oneShot() {
    const events: typeof m.events = [];
    for (let i = 0; i < 70; i++) {
      m.step(1 / 60, { ...neutral, aim, press: i === 0, fire: i === 0 });
      events.push(...m.events);
    }
    return events;
  }
  const land = oneShot().filter((e) => e.kind === "shot-land");
  assert.equal(land.length, 1);
  assert.ok(
    Math.abs(land[0].x - (player.x + 0.75 + WEAPONS.manual.reach)) < 0.001,
  );
  Object.assign(rival, { x: 1, z: -20 });
  const contact = oneShot().filter(
    (e) => e.kind === "shot-burst" || e.kind === "shot-land",
  );
  assert.equal(contact.length, 1);
  assert.equal(contact[0].kind, "shot-burst");
  assert.equal(contact[0].target, rival.id);
  assert.ok(contact[0].x < rival.x && rival.wet > 0);
});

test("散射随实际移速变强，所有水具的远端湿透值降低", () => {
  assert.equal(spreadAngle(0, 0.3, 1, "manual"), 0);
  assert.ok(spreadAngle(R.baseSpeed, 0.3, 1, "manual") > 0);
  assert.ok(
    spreadAngle(R.speedLimit, 0.1, 1, "manual") >
      spreadAngle(0, 0.1, 1, "manual") * 3,
  );
  assert.ok(spreadAngle(R.speedLimit, 0.1, 0, "electric") < 0);
  for (const kind of [
    "manual",
    "electric",
    "charge",
    "bucket",
    "hose",
  ] as const) {
    assert.equal(shotFalloff(0, kind), 1);
    assert.ok(shotFalloff(1, kind) < shotFalloff(0.5, kind));
  }
  assert.ok(shotSize(0.5, "hose") > shotSize(0.5));
  assert.equal(WEAPONS.bucket.capacity / WEAPONS.bucket.costWater, 3);
  assert.equal(WEAPONS.charge.clips, 2);
});
test("普通水弹能擦中角色，但超出额外容差的水弹仍落空", () => {
  for (const weapon of ["manual", "electric"] as const) {
    const reach = WEAPONS[weapon].reach;
    const pathDistance = 6;
    const oldRadius = 1.1 + shotSize(pathDistance / reach) + R.shotActorPadding;
    const aim = { x: -8 + 0.75 + pathDistance, z: -20 };
    for (const [offset, hit] of [
      [0.08, true],
      [0.23, false],
    ] as const) {
      const m = new Match(true, () => 0.5, false, "steam", weapon);
      const [player, rival] = m.actors;
      Object.assign(player, { x: -8, z: aim.z });
      Object.assign(rival, { x: aim.x, z: aim.z + oldRadius + offset });
      assert.equal(m.aimTarget(player, aim), hit ? rival : undefined);
      run(m, 1 / 60, { aim, fire: true, press: true });
      run(m, 0.4, { aim });
      assert.equal(player.stats.hits, hit ? 1 : 0);
    }
  }
});

test("水弹连续扫过移动角色，已擦中的水弹不会穿过去", () => {
  const dt = 1 / 60;
  const m = new Match(true, () => 0.5);
  const [a, b] = m.actors;
  Object.assign(a, { x: -8, z: -21 });
  Object.assign(b, { x: 1, z: -21 + 1.53, vz: 16 });
  m.shots.push({
    id: 55,
    owner: 0,
    kind: "manual",
    x: 1,
    z: -21,
    previous: { x: 0, z: -21 },
    vx: 42,
    vz: 0,
    left: 8,
    reach: 14,
    wet: 24,
    score: 6,
  });
  m.step(dt, neutral);
  assert.ok(b.z > -21 + 1.7);
  assert.equal(a.stats.hits, 1);
  assert.equal(m.shots.length, 0);
  assert.ok(
    m.events.some(
      (event) => event.kind === "shot-burst" && event.target === b.id,
    ),
  );
});

test("人机导航选择墙边开口，不沿最短直线撞墙", () => {
  const start = { x: -13.8, z: 0 };
  const goal = { x: -20, z: -3.4 };
  const next = routeStep(start, goal);
  assert.notDeepEqual(next, goal);
  assert.ok(Math.abs(next.z) > WALLS[0].d / 2 + R.bodyRadius);
  assert.ok(routeStep(next, goal).x < next.x);
});
test("实体墙阻挡水弹和角色，玩家可沿墙滑动", () => {
  const m = new Match(true);
  const wall = WALLS[0];
  const [player, rival] = m.actors;
  Object.assign(player, { x: wall.x + 4, z: wall.z });
  Object.assign(rival, { x: wall.x - 4.7, z: wall.z + 0.12 });
  let splashed = false;
  for (let i = 0; i < 45; i++) {
    m.step(1 / 60, { ...neutral, aim: rival, press: i === 0, fire: i === 0 });
    splashed ||= m.events.some(
      (e) => e.kind === "splash" && Math.abs(e.x - wall.x) < 2,
    );
  }
  assert.ok(splashed);
  assert.equal(player.stats.hits, 0);
  run(m, 0.65, { x: -1 });
  assert.ok(player.x >= wall.x + wall.w / 2 + R.bodyRadius);
  run(m, 0.1, { x: -1, z: 1 });
  assert.ok(player.z > wall.z + 0.15);
});
test("电动水枪只靠主动装水，取消保留水量；背包同样无法自动补给", () => {
  const m = new Match(true),
    p = m.player;
  assert.equal(m.buy(p, "gear", "pack"), true);
  p.coins = 200;
  assert.equal(m.buy(p, "weapon", "electric"), true);
  Object.assign(p, { x: 0, z: 0, clips: [0] });
  run(m, 0.8);
  assert.deepEqual(p.clips, [0]);
  assert.equal(p.pack, 0);
  run(m, 1 / 60, { interact: true });
  run(m, 0.4);
  const loaded = p.clips[0];
  assert.ok(loaded > 0 && loaded < WEAPONS.electric.capacity);
  run(m, 1 / 60, { interact: true });
  run(m, 0.4);
  assert.equal(p.clips[0], loaded);
  run(m, 1 / 60, { interact: true });
  run(m, 7);
  assert.equal(p.clips[0], WEAPONS.electric.capacity);
  assert.equal(p.pack, GEAR.pack.capacity[0]);
});
test("水枪、水桶和蓄力操作各自生效；固定水管不为水箱加分", () => {
  for (const w of ["manual", "electric", "charge", "bucket"] as const) {
    const m = new Match(true),
      p = m.player;
    if (w !== "manual") assert.ok(m.buy(p, "weapon", w));
    Object.assign(p, { x: 20, z: 3.7 });
    if (w === "charge") {
      run(m, 0.8, { fire: true, aim: TANKS[1] });
      assert.equal(p.stats.shots, 0);
      run(m, 1 / 60, { release: true, aim: TANKS[1] });
    } else run(m, 0.18, { press: true, fire: true, aim: TANKS[1] });
    run(m, 0.65, { aim: TANKS[1] });
    assert.ok(p.stats.goal > 0, w);
    if (w === "electric") assert.ok(p.stats.shots > 1);
  }
  const m = new Match(true),
    p = m.player;
  Object.assign(p, HOSES[1]);
  run(m, 1 / 60, { interact: true });
  run(m, 2, { fire: true, aim: TANKS[1] });
  assert.equal(p.hose, 1);
  assert.equal(m.scores[0], 0);
  run(m, 1 / 60, { interact: true });
  assert.equal(p.hose, -1);
  assert.ok(m.hoseReady[1] > m.time);
});
test("水花命中后举旗，等待后恢复", () => {
  const m = new Match(true),
    p = m.player,
    target = m.actors[1];
  Object.assign(p, { x: -3, z: 3.2, wet: 45, lastHit: 0 });
  for (let i = 0; i < 6; i++) {
    run(m, 1 / 60, { press: true, aim: target });
    run(m, 0.32);
  }
  assert.ok(target.out > 0);
  assert.equal(p.stats.tags, 1);
  run(m, R.reset + 0.1);
  assert.equal(target.out, 0);
  assert.ok(target.wet <= R.poolWetLimit);
});
test("肥皂、泡泡和水球有限次；肥皂作用于双方", () => {
  const m = new Match(true),
    p = m.player,
    enemy = m.actors[1];
  assert.ok(m.buy(p, "gadget", "soap"));
  Object.assign(p, { x: 0, z: 0 });
  Object.assign(enemy, { x: 1.4, z: 0 });
  run(m, 1 / 60, { gadget: true });
  run(m, 0.15);
  assert.equal(p.uses, 1);
  assert.ok(p.boost > 0 && enemy.boost > 0);
  p.coins = 500;
  assert.ok(m.buy(p, "gadget", "bubble"));
  run(m, 1 / 60, { gadget: true, aim: { x: 2, z: 0 } });
  assert.ok(m.zones.some((z) => z.kind === "bubble"));
  assert.ok(m.buy(p, "gadget", "balloon"));
  run(m, 1 / 60, { gadget: true, aim: enemy });
  run(m, R.balloonFlight + 0.1);
  assert.equal(p.uses, 1);
  assert.ok(enemy.wet > 0);
});
test("完整人机局有补给、竞技与目标贡献，且在规则内结束", () => {
  for (const seed of [1, 2, 3]) {
    let r = seed;
    const m = new Match(
      false,
      () => ((r = (Math.imul(r, 1664525) + 1013904223) | 0) >>> 0) / 4294967296,
    );
    for (
      let i = 0;
      i < (R.rounds * R.roundTime + 1) * 60 && m.winner === null;
      i++
    ) {
      m.step(1 / 60, neutral);
    }
    assert.equal(m.actors.length, 8);
    assert.notEqual(m.winner, null);
    assert.ok(m.scores[0] > 0 && m.scores[1] > 0, JSON.stringify(m.scores));
    assert.ok(m.actors.some((a) => a.stats.refilled > 0));
    assert.ok(m.actors.some((a) => a.stats.tags > 0));
  }
});
test("三轮共 180 秒，两次轮间购买，累计计分并允许平局", () => {
  const m = new Match(false, () => 0.5, true);
  for (const a of m.actors.slice(1)) a.out = 1000;
  assert.equal(m.shop.phase, "play");
  for (let round = 1; round <= 3; round++) {
    run(m, 60);
    assert.ok(Math.abs(m.time - round * 60) < 1e-6);
    if (round < 3) {
      assert.equal(m.shop.phase, "buy");
      assert.equal(m.shop.remaining, 10);
      assert.equal(m.round, round + 1);
      m.shop.ready();
      m.shop.advance(R.shopReady);
    }
  }
  assert.equal(m.winner, "draw");
  assert.equal(m.shop.round, 2);
  const leader = new Match();
  leader.scores = [500, 499];
  run(leader, 1 / 60);
  assert.equal(leader.winner, null);
  leader.round = 3;
  leader.remaining = 0.01;
  run(leader, 1 / 60);
  assert.equal(leader.winner, 0);
});

test("按住单发武器遵守喷射间隔，最快自动换入水量最多的备用夹", () => {
  const m = new Match(true),
    p = m.player;
  const aim = { x: -4, z: p.z };
  p.clips = [4, 12, 20];
  const shots: number[] = [];
  let swaps = 0;
  for (let tick = 0; tick < 65; tick++) {
    m.step(1 / 60, {
      ...neutral,
      aim,
      fire: true,
      press: tick === 0,
      reload: tick === 2,
    });
    for (const event of m.events) {
      if (event.owner !== 0) continue;
      if (event.kind === "shot") shots.push(m.time);
      if (event.kind === "swap") swaps++;
    }
  }
  assert.equal(swaps, 1);
  assert.equal(p.clip, 2);
  assert.equal(p.clips[0], 0);
  assert.equal(p.clips[1], 12);
  assert.equal(shots.length, 4);
  assert.ok(
    shots.every(
      (at, i) => !i || at - shots[i - 1] >= WEAPONS.manual.interval - 1e-6,
    ),
  );
});

test("点击仅喷射一次，空枪不循环换夹，蓄力依旧在松开时发射", () => {
  const m = new Match(true),
    p = m.player;
  run(m, 1 / 60, { press: true });
  run(m, 0.75);
  assert.equal(p.stats.shots, 1);
  p.clips = [0, 1, 2];
  run(m, 1, { fire: true });
  assert.equal(p.clip, 2);
  assert.equal(p.dry, true);
  assert.deepEqual(p.clips, [0, 1, 2]);
  assert.ok(m.buy(p, "weapon", "charge"));
  run(m, 1.5, { fire: true });
  assert.equal(p.stats.shots, 1);
  run(m, 1 / 60, { release: true });
  assert.equal(p.stats.shots, 2);
});

test("轮间解锁水具和升级，基地按冷却切换并保留各水具水量", () => {
  const m = new Match(false, () => 0, true), p = m.player;
  Object.assign(p, { x: 0, z: -7, clips: [3, 5, 7], clip: 1, coins: 200 });
  assert.equal(m.buy(p, "weapon", "electric"), false);
  m.openShop();
  assert.ok(m.buy(p, "gear", "pack"));
  assert.ok(m.buy(p, "gear", "pack"));
  assert.equal(p.pack, 0);
  assert.ok(m.buy(p, "weapon", "electric"));
  assert.equal(m.buy(p, "weapon", "manual"), false);
  assert.equal(m.buy(p, "weapon", "electric"), false);
  assert.equal(p.coins, 200 - 25 - 35 - 45);
  p.clips[0] = 11;
  m.shop.ready();
  m.shop.advance(R.shopReady);
  assert.equal(m.switchWeapon(p, "manual"), false);
  Object.assign(p, WEAPON_STATIONS[1]);
  assert.equal(m.switchWeapon(p, "manual"), false);
  Object.assign(p, WEAPON_STATIONS[0]);
  assert.equal(m.switchWeapon(p, "electric"), false);
  assert.equal(p.weaponReady, 0);
  assert.equal(m.switchWeapon(p, "bucket"), false);
  assert.ok(m.switchWeapon(p, "manual"));
  assert.deepEqual(p.clips, [3, 5, 7]);
  assert.equal(p.clip, 1);
  assert.equal(p.weaponReady, ECONOMY.weaponCooldown);
  assert.equal(m.switchWeapon(p, "electric"), false);
  m.time = p.weaponReady;
  assert.ok(m.switchWeapon(p, "electric"));
  assert.deepEqual(p.clips, [11]);
  assert.equal(p.stats.spent, 25 + 35 + 45);
});

test("三张卡牌、单槽换卡，购买和准备阶段完全冻结模拟", () => {
  const m = new Match(true, () => 0, true),
    p = m.player;
  m.openShop();
  assert.equal(m.shop.phase, "buy");
  assert.equal(m.time, 0);
  assert.equal(new Set(m.shop.cards).size, 3);
  p.coins = 400;
  const [first, second, third] = m.shop.cards;
  assert.ok(first && m.buyOffer(0));
  assert.equal(p.coins, 400 - first.cost);
  assert.notEqual(m.shop.cards[0], first);
  assert.equal(m.shop.cards[1], second);
  assert.equal(m.shop.cards[2], third);
  m.shop.ready();
  assert.equal(m.buyOffer(1), false);
  run(m, 0.8, { x: 1 });
  assert.equal(m.time, 0);
  m.shop.advance(R.shopReady);
  p.coins = 400;
  run(m, 60);
  m.openShop();
  Object.assign(p, {
    wet: 55,
    shot: 0.2,
    swap: 0.1,
    fill: true,
    charge: 0.6,
    clips: [10],
    x: 0,
    z: 0,
  });
  const snapshot = [
    m.time,
    m.remaining,
    p.wet,
    p.shot,
    p.swap,
    p.charge,
    p.clips[0],
    p.x,
  ];
  run(m, 1, { x: 1, fire: true });
  assert.equal(m.shop.round, 2);
  assert.deepEqual(
    [m.time, m.remaining, p.wet, p.shot, p.swap, p.charge, p.clips[0], p.x],
    snapshot,
  );
  m.shop.advance(R.shopDuration);
  assert.equal(m.shop.phase, "ready");
  m.shop.advance(R.shopReady);
  run(m, 0.12, { x: 1 });
  assert.ok(m.time > 60 && p.x > 0);
});

test("全水域允许移动主动装水，出水保留水量，电动水枪无被动补给", () => {
  const m = new Match(true),
    p = m.player;
  assert.ok(m.buy(p, "weapon", "electric"));
  Object.assign(p, { x: 12, z: 5, clips: [0] });
  run(m, 0.4);
  assert.equal(p.clips[0], 0);
  run(m, 1 / 60, { interact: true, z: 1 });
  run(m, 0.4, { z: 1 });
  assert.ok(p.fill && p.z > 6 && p.clips[0] > 10);
  run(m, 0.55, { x: 1 });
  assert.equal(p.fill, false);
  const stored = p.clips[0];
  run(m, 0.4);
  assert.equal(p.clips[0], stored);
  Object.assign(p, { x: -13.84, z: -15.35, clips: [0] });
  run(m, 1 / 60, { interact: true });
  assert.equal(p.fill, false);
});

test("蓄力水流止于首个命中点，持续结算，不生成普通水弹", () => {
  const m = new Match(true),
    p = m.player,
    opponent = m.actors[1];
  p.coins = 1000;
  assert.ok(m.buy(p, "weapon", "charge"));
  Object.assign(p, { x: -5, z: 3.2 });
  run(m, R.chargeMax + 0.05, { aim: opponent, fire: true });
  assert.equal(p.stats.hits, 0);
  run(m, 1 / 60, { aim: opponent, release: true });
  const beam = m.beams[0];
  assert.ok(
    beam?.to &&
      beam.to.x < opponent.x &&
      beam.to.x > -(R.hitRadius + R.chargeBeamRadius + 0.03),
  );
  assert.ok(opponent.wet > 0);
  assert.equal(m.shots.length, 0);
  run(m, 0.6, { aim: opponent });
  assert.ok(p.stats.hits >= 4);
  run(m, R.chargeBeamMax);
  assert.equal(m.beams.length, 0);
});

test("水球落点与预览共用钳制，范围以内增加湿透值", () => {
  const m = new Match(true),
    p = m.player,
    enemy = m.actors[1];
  Object.assign(p, { x: 0, z: 18 });
  const aim = { x: 100, z: 18 };
  const to = gadgetLanding(p, aim);
  Object.assign(enemy, { x: to.x, z: to.z + R.balloonRadius - 0.02 });
  run(m, 1 / 60, { gadget: true, aim });
  assert.deepEqual(m.balloons[0].to, to);
  run(m, R.balloonFlight + 0.1);
  assert.equal(enemy.wet, R.balloonWet);
});

test("擦过圆形障碍时消除向内速度并保留平行运动", () => {
  const m = new Match(true),
    p = m.player;
  Object.assign(p, { x: -20 + R.tankRadius + R.bodyRadius + 0.02, z: -0.1 });
  const trail: number[] = [];
  for (let i = 0; i < 42; i++) {
    m.step(1 / 60, { ...neutral, x: -0.78, z: 0.65 });
    assert.ok(Math.hypot(p.x + 20, p.z) >= R.tankRadius + R.bodyRadius - 1e-6);
    trail.push(p.z);
  }
  assert.ok(p.z > 3);
  assert.ok(trail.every((z, i) => i === 0 || z >= trail[i - 1]));
});

test("满级装备不进入卡池，余额不足不换卡", () => {
  const m = new Match(true, () => 0.75, true);
  m.player.gearLevels.pack = 3;
  m.player.gearLevels.shoes = 3;
  m.player.gearLevels.coat = 3;
  m.player.gearLevels.goggles = 3;
  m.player.coins = 0;
  m.openShop();
  assert.ok(m.shop.cards.every((o) => o?.type !== "gear"));
  const cards = m.shop.cards.slice();
  const slot = cards.findIndex((o) => (o?.cost ?? 0) > 0);
  assert.ok(slot >= 0);
  assert.equal(m.buyOffer(slot), false);
  assert.deepEqual(m.shop.cards, cards);
});

test("轮末爆发对所有角色开放，零水量仍出水，水箱得分减三成", () => {
  const m = new Match(false);
  for (const actor of m.actors.slice(1)) actor.out = 1000;
  const a = m.player;
  a.x = 16.7;
  a.z = 0;
  a.clips.fill(0);
  m.remaining = 10;
  run(m, 0.35, { aim: TANKS[1], fire: true });
  assert.equal(m.surge, true);
  assert.equal(
    a.clips.reduce((sum, clip) => sum + clip, 0),
    0,
  );
  assert.ok(a.stats.shots > 0);
  assert.ok(
    Math.abs(
      m.scores[0] - WEAPONS.manual.score * R.surgeTankFactor * a.stats.shots,
    ) < 1e-6,
  );
  m.remaining = 1 / 60;
  run(m, 1 / 60);
  assert.equal(m.surge, false);
  const before = a.stats.shots;
  run(m, 0.5, { aim: TANKS[1], fire: true });
  assert.equal(a.stats.shots, before);
});

test("卡牌全刷每个购买阶段仅一次，余额与倒计时保持原值", () => {
  const m = new Match(true, () => 0);
  m.openShop();
  const prev = m.shop.cards.slice();
  const coins = m.player.coins;
  m.shop.advance(3);
  assert.ok(m.shop.refresh(m.player));
  assert.equal(m.shop.remaining, 7);
  assert.equal(m.player.coins, coins);
  assert.equal(new Set(m.shop.cards).size, 3);
  assert.ok(m.shop.cards.every((card) => !prev.includes(card)));
  assert.equal(m.shop.refresh(m.player), false);
  m.shop.ready();
  m.shop.advance(R.shopReady);
  m.openShop();
  assert.equal(m.shop.canRefresh, true);
});

test("泳池湿透值到 50 为止，命中累积爆发并随有效时间衰减", () => {
  const m = new Match(true),
    a = m.player,
    enemy = m.actors[1];
  Object.assign(a, { x: -3.7, z: 3.2 });
  run(m, 12);
  assert.equal(a.wet, 50);
  a.wet = 72;
  run(m, 0.25);
  assert.equal(a.wet, 72);
  run(m, 0.78, { fire: true, aim: enemy });
  assert.ok(a.momentum >= R.momentumGoal);
  assert.ok(a.shot < WEAPONS.manual.interval);
  run(m, 16);
  assert.equal(a.momentum, 0);
});

test("道具锁定最近对手的当前位置，排除出局及超出射程的对手", () => {
  const m = new Match(true),
    a = m.player,
    enemy = m.actors[1];
  assert.equal(m.lockGadget(a), undefined);
  Object.assign(a, { x: -3, z: 3.2 });
  enemy.vx = 8;
  assert.equal(m.lockGadget(a), enemy);
  const spot = { x: enemy.x, z: enemy.z };
  run(m, 1 / 60, { gadget: true, aim: spot });
  assert.deepEqual(m.balloons[0].to, spot);
  enemy.out = 1;
  assert.equal(m.lockGadget(a), undefined);
});

test("长蓄力有更长射程和喷射时长，换方向会更新水流端点", () => {
  const launch = (hold: number) => {
    const m = new Match(true);
    assert.ok(m.buy(m.player, "weapon", "charge"));
    Object.assign(m.player, { x: -8, z: 3 });
    run(m, hold, { aim: { x: 15, z: 3 }, fire: true });
    run(m, 1 / 60, { aim: { x: 15, z: 3 }, release: true });
    return m;
  };
  const short = launch(0.25),
    long = launch(R.chargeMax + 0.04);
  assert.ok(long.beams[0].reach > short.beams[0].reach);
  assert.ok(long.beams[0].duration > short.beams[0].duration);
  const before = long.beams[0].to.z;
  run(long, 0.15, { aim: { x: -8, z: -14 } });
  assert.ok(long.beams[0].to.z < before - 3);
});

test("R 在水源开始和取消装填，四个烘干区抵消湿透，自然恢复仍受冷却限制", () => {
  const m = new Match(true),
    a = m.player;
  a.coins = 200;
  assert.ok(m.buy(a, "weapon", "electric"));
  Object.assign(a, { x: 0, z: 0, clips: [0] });
  run(m, 1 / 60, { reload: true });
  assert.equal(a.fill, true);
  run(m, 0.25, { x: 1 });
  assert.ok(a.x > 0 && a.clips[0] > 5);
  run(m, 1 / 60, { reload: true });
  assert.equal(a.fill, false);
  assert.equal(DRY_ZONES.length, 4);
  for (const zone of DRY_ZONES) {
    Object.assign(a, zone, { vx: 0, vz: 0, wet: 70, lastHit: m.time });
    run(m, 0.5);
    assert.ok(a.wet < 54);
  }
});

test("远端水弹体积增大，湿透增量变小，命中暂时减速", () => {
  const fired = (x: number) => {
    const m = new Match(true),
      p = m.player,
      e = m.actors[1];
    m.player.x = x;
    p.z = 20;
    e.x = 5.7;
    e.z = 20;
    run(m, 1 / 60, { aim: e, press: true });
    run(m, (e.x - x) / 29);
    assert.ok(e.slowUntil > m.time);
    return e.wet;
  };
  assert.ok(shotSize(1) > shotSize(0));
  assert.ok(shotFalloff(1) < shotFalloff(0));
  assert.ok(fired(2) > fired(-8) + 3);
});

test("连击爆发约三秒后清空，命中无法续期；水球有向外击退", () => {
  const m = new Match(true),
    a = m.player,
    e = m.actors[1];
  Object.assign(a, { x: -3, z: 3.2 });
  e.x = 0;
  e.z = 3.2;
  run(m, 1 / 60, { gadget: true, aim: { x: -1.5, z: 3.2 } });
  run(m, Math.ceil(R.balloonFlight * 60) / 60 - 1 / 60);
  assert.ok(e.vx > 8);
  assert.ok(a.burstUntil - m.time > 2.9);
  const end = a.burstUntil;
  run(m, 0.55, { fire: true, aim: e });
  assert.equal(a.burstUntil, end);
  run(m, 3.2);
  assert.equal(a.burstUntil, 0);
  assert.equal(a.momentum, 0);
});

test("摇杆线性控制移速，键盘斜向输入仍保持速度上限", () => {
  const travel = (x: number, z: number) => {
    const match = new Match(true);
    Object.assign(match.player, { x: 1, z: -24 });
    run(match, 0.8, { x, z });
    return Math.hypot(match.player.vx, match.player.vz);
  };
  const full = travel(1, 0);
  assert.ok(full > R.baseSpeed * 0.98);
  assert.ok(Math.abs(travel(0.4, 0) - full * 0.4) < 0.01);
  assert.ok(Math.abs(travel(1, 1) - full) < 0.01);
});

test("中央泳池的木桥保持干地，桥侧相邻水面仍可补给", () => {
  const m = new Match(true);
  for (const bridge of PROMENADES) {
    Object.assign(m.player, bridge);
    assert.equal(shallow(m.player), false);
    assert.equal(m.source(m.player), false);
    if (bridge.w > 20) m.player.z += bridge.d / 2 + 0.28;
    else m.player.x += bridge.w / 2 + 0.2;
    assert.equal(shallow(m.player), true);
    assert.equal(m.source(m.player), true);
  }
});

test("自动装水可以边走边进行，喷射暂缓，松开恢复，手动取消后留在原地不重启", () => {
  const m = new Match(true, () => 0.5, false, "steam", "electric");
  const a = m.player;
  Object.assign(a, { x: 3, z: 2, clips: [10] });
  const aim = { x: 8, z: 2 };
  run(m, 0.2, { autoFill: true, z: 1 });
  assert.ok(a.fill && a.z > 2 && a.clips[0] > 10);
  run(m, 1 / 60, { autoFill: true, fire: true, press: true, aim });
  assert.equal(a.fill, false);
  assert.ok(m.events.some((e) => e.kind === "shot"));
  run(m, 0.12, { autoFill: true, fire: true, aim });
  assert.equal(a.fill, false);
  run(m, R.autoFillDelay - 0.12, { autoFill: true, aim });
  assert.equal(a.fill, false);
  run(m, 0.15, { autoFill: true, aim });
  assert.equal(a.fill, true);
  run(m, 1 / 60, { autoFill: true, reload: true });
  const saved = a.clips[0];
  run(m, 0.1, { autoFill: true });
  assert.equal(a.fill, false);
  assert.equal(a.clips[0], saved);
  Object.assign(a, { x: 30, z: -4, vx: 0, vz: 0 });
  run(m, 0.15, { autoFill: true });
  assert.equal(a.clips[0], saved);
});

test("浅水主动装水和后备蓄水不会同时作用于同一个弹夹", () => {
  const m = new Match(true, undefined, false, "steam", "manual");
  const a = m.player;
  Object.assign(a, { x: 3, z: 2, clips: [WEAPONS.manual.capacity, 0, 0] });
  run(m, 1 / 60, { autoFill: true });
  assert.ok(a.fill);
  assert.ok(Math.abs(a.clips[1] - WEAPONS.manual.fill / 60) < 1e-8);
  assert.ok(Math.abs(a.clips[2] - R.poolFill / 60) < 1e-8);
});

test("所有飞行水弹统一提速，射程和基础湿透值沿用原配置", () => {
  for (const weapon of ["manual", "electric"] as const) {
    const match = new Match(true, () => 0.5, false, "rush", weapon);
    const origin = { x: -7, z: -20 };
    const aim = { x: 7, z: -20 };
    const config = WEAPONS[weapon];
    Object.assign(match.player, origin);
    match.step(1 / 60, { ...neutral, aim, fire: true, press: true });
    const shot = match.shots[0];
    assert.ok(shot);
    assert.equal(Math.hypot(shot.vx, shot.vz), config.speed * R.waterShotSpeed);
    assert.equal(shot.reach, config.reach);
    assert.equal(shot.wet, config.wet);
  }
  const training = new Match(true);
  Object.assign(training.player, HOSES[1]);
  run(training, 1 / 60, { interact: true });
  run(training, 1 / 60, {
    fire: true,
    aim: { x: HOSES[1].x - 3, z: HOSES[1].z },
  });
  assert.ok(training.shots[0]?.kind === "hose");
  assert.ok(Math.abs(Math.hypot(training.shots[0].vx, training.shots[0].vz) - 40 * R.waterShotSpeed) < 1e-8);
});

test("脉冲枪每次结算随蓄力增长并随距离衰减，超出射程时停止", () => {
  function measure(held: number, range: number) {
    const m = new Match(true, () => 0.5, false, "rush", "charge");
    const a = m.player,
      b = m.actors[1];
    Object.assign(a, { x: -10, z: -20 });
    Object.assign(b, { x: a.x + range, z: a.z });
    run(m, held, { fire: true, aim: b });
    run(m, 1 / 60, { release: true, aim: b });
    const beam = m.beams[0];
    assert.ok(beam && beam.reach <= WEAPONS.charge.reach);
    assert.ok(
      Math.hypot(beam.to.x - beam.x, beam.to.z - beam.z) <= beam.reach + 1e-6,
    );
    return b.wet;
  }
  assert.ok(measure(1.2, 4) > measure(0.3, 4) * 1.45);
  assert.ok(measure(1.2, 13) > 0);
  assert.ok(measure(1.2, 5) > measure(1.2, 13) * 1.2);
  assert.equal(measure(0.25, 15), 0);
  assert.equal(measure(1.2, 27), 0);
});

test("卡池开场、购买替换和每轮一次免费全刷都保留水具成长位置", () => {
  const m = new Match(true, () => 0.97, true, "steam");
  m.openShop();
  assert.equal(m.shop.cards.length, 3);
  const index = m.shop.cards.findIndex((card) => card?.type === "weapon" || card?.type === "weapon-upgrade");
  assert.ok(index >= 0);
  assert.ok(m.buyOffer(index));
  assert.ok(m.shop.cards.some((card) => card?.type === "weapon" || card?.type === "weapon-upgrade"));
  assert.ok(m.shop.refresh(m.player));
  assert.ok(m.shop.cards.some((card) => card?.type === "weapon" || card?.type === "weapon-upgrade"));
  assert.equal(m.shop.refresh(m.player), false);
  m.shop.ready();
  m.shop.advance(R.shopReady);
  m.openShop();
  assert.ok(m.shop.canRefresh);
});

test("持续喷射时释放技能，不清除左键持有或蓄力", () => {
  for (const weapon of ["manual", "charge"] as const) {
    const m = new Match(true, () => 0.5, false, "steam", weapon);
    const aim = { x: 10, z: -20 };
    Object.assign(m.player, { x: 0, z: -20 });
    run(m, 0.32, { fire: true, aim });
    const charged = m.player.charge,
      shots = m.player.stats.shots;
    run(m, 1 / 60, { fire: true, skill: true, aim });
    assert.ok(m.events.some((e) => e.kind === "skill-steam"));
    run(m, 0.6, { fire: true, aim });
    if (weapon === "charge")
      assert.ok(m.player.charge > charged && !m.beams.length);
    else assert.ok(m.player.stats.shots > shots + 1);
  }
});

test("敌营的补给池不出水，己方补给池和公共水域可用", () => {
  const m = new Match(true, undefined, false, "steam", "electric");
  const a = m.player;
  Object.assign(a, BASES[1], { clips: [0] });
  assert.equal(m.source(a), false);
  run(m, 2, { autoFill: true, reload: true });
  assert.equal(a.clips[0], 0);
  Object.assign(a, BASES[0]);
  assert.ok(m.source(a));
  run(m, 0.1, { autoFill: true });
  assert.ok(a.clips[0] > 0);
  Object.assign(a, { x: 0, z: 0 });
  assert.ok(m.source(a));
});

test("有入侵者时适量留守水箱，威胁解除后重新进攻", () => {
  const m = new Match(false, () => 0.5, false, "steam");
  for (const a of m.actors.slice(4)) a.out = 20;
  run(m, 1);
  const nearTank = (a: typeof m.player) =>
    Math.hypot(a.aiTarget.x - TANKS[a.team].x, a.aiTarget.z) < 13;
  assert.ok(m.actors.slice(1, 4).every((a) => !nearTank(a)));

  Object.assign(m.actors[4], { x: -16, z: 3.4, out: 0, protectedUntil: 0 });
  run(m, 0.7);
  const defenders = m.actors.slice(1, 4).filter(nearTank);
  assert.equal(defenders.length, 1);
  m.actors[4].out = 20;
  run(m, 1);
  assert.ok(m.actors.slice(1, 4).filter(nearTank).length < defenders.length);
});
