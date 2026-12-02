import assert from "node:assert/strict";
import { test } from "node:test";
import { CREW, CREW_IDS, RULES, TANKS, WEAPONS, WEAPON_STATIONS, type Point, type Weapon } from "../src/config.ts";
import { Match, neutral, type Actor, type Input } from "../src/game.ts";
import { crewStats, skillAt, skillLevel, weaponLevel, weaponStats } from "../src/growth.ts";
import { DIFFICULTY, SUPPLY, newResistance, resist, supplyBoost, tankLoad, type Difficulty } from "../src/season.ts";
import { availableOffers, purchaseOffer } from "../src/shop.ts";

const dt = 1 / 60;
const weapons = Object.keys(WEAPONS) as Weapon[];
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
type MatchInternals = {
  goal(actor: Actor, amount: number): void;
  damageSupply(actor: Actor, amount: number): void;
  reenter(actor: Actor): void;
  startBurst(actor: Actor): void;
  botPlan(actor: Actor): { dest: Point; target: number; mode: string };
  bot(actor: Actor): Input;
  botContestsSupply(actor: Actor): boolean;
};
const internals = (m: Match) => m as unknown as MatchInternals;

test("七名角色的主动与被动分别升级，回场保留，其他队员与新局独立", () => {
  for (const id of CREW_IDS) {
    const m = new Match(false, () => .5, false, id);
    const a = m.player;
    const ally = m.actors[1];
    ally.crew = id;
    a.coins = 150;
    for (const track of ["active", "passive"] as const) {
      for (const [next, price] of [[2, 20], [3, 35]]) {
        assert.equal(purchaseOffer(a, "skill", track)?.cost, price);
        assert.ok(m.buy(a, "skill", track));
        assert.equal(skillLevel(a, id, track), next);
      }
      assert.equal(purchaseOffer(a, "skill", track), undefined);
      assert.equal(skillLevel(ally, id, track), 1);
    }
    assert.equal(a.coins, 40);
    internals(m).reenter(a);
    assert.equal(crewStats(a, id), skillAt(id, 3, 3));
    assert.equal(crewStats(ally, id).cooldown, CREW[id].cooldown);
    assert.equal(crewStats(new Match(false, undefined, false, id).player, id), skillAt(id));
  }
});

test("四种水具升级各自计费和储水，装水与回场使用升级后的容量", () => {
  const m = new Match(true, () => .6, false, "finn");
  const a = m.player;
  a.clips[0] = 11;
  for (const id of weapons) {
    if (id !== "manual") assert.ok(m.buy(a, "weapon", id));
    const before = a.clips.slice();
    for (const price of [25, 40]) {
      assert.equal(purchaseOffer(a, "weapon-upgrade", id)?.cost, price);
      assert.ok(m.buy(a, "weapon-upgrade", id));
      assert.deepEqual(a.clips, before);
    }
    assert.equal(weaponLevel(a, id), 3);
    assert.equal(purchaseOffer(a, "weapon-upgrade", id), undefined);
    assert.equal(weaponStats(a).capacity, Math.round(WEAPONS[id].capacity * 1.25));
    near(weaponStats(a).fill, WEAPONS[id].fill * 1.2);
    near(weaponStats(a).wet, WEAPONS[id].wet * 1.15);
    assert.equal(weaponStats(a).score, WEAPONS[id].score);
  }
  Object.assign(a, WEAPON_STATIONS[0]);
  assert.ok(m.switchWeapon(a, "manual"));
  assert.equal(a.clips[0], 11);
  Object.assign(a, { x: 0, z: -7 });
  a.clips.fill(0);
  assert.ok(m.buy(a, "skill", "active"));
  assert.ok(m.buy(a, "skill", "active"));
  m.step(dt, { ...neutral, aim: { x: 0, z: -8 }, skill: true });
  near(a.clips[0], 25);
  near(a.clips[1], RULES.poolFill * 1.2 * dt);
  m.step(dt, { ...neutral, aim: a, reload: true });
  near(a.clips[0], 25 + WEAPONS.manual.fill * 1.2 * dt);
  a.out = 2;
  internals(m).reenter(a);
  assert.ok(a.clips.every(clip => clip === 50));
});

test("补给箱的武器命中与水罐注水、角色湿透分别结算", () => {
  for (const weapon of weapons) {
    const m = new Match(false, () => .5, false, "steam");
    for (const bot of m.actors.slice(1)) bot.out = 200;
    const a = m.player;
    if (weapon !== "manual") {
      a.coins = 150;
      assert.ok(m.buy(a, "weapon", weapon));
    }
    assert.ok(m.buy(a, "weapon-upgrade", weapon));
    m.remaining = RULES.roundTime - SUPPLY.time;
    m.step(dt, neutral);
    assert.equal(m.supply?.durability, SUPPLY.durability);
    Object.assign(a, { x: SUPPLY.x - 4, z: SUPPLY.z });
    a.charge = weapon === "charge" ? RULES.chargeMax : 0;
    for (let i = 0; i < 60; i++) m.step(dt, {
      ...neutral, aim: SUPPLY, press: i === 0, release: i === 0,
    });
    assert.ok(m.supply!.durability < SUPPLY.durability, weapon);
    assert.deepEqual(m.scores, [0, 0]);
    assert.equal(a.stats.hits, 0);
    assert.equal(a.resistance.load, 0);
  }
});

test("连续注水逐区间计分，恢复中断保留进度，回场保留且轮间重置", () => {
  const state = newResistance();
  near(resist(state, 2, 150), 60 + 60 * .4 + 30 * .15);
  near(tankLoad(state, 7), 150);
  near(tankLoad(state, 9), 90);
  near(resist(state, 9, 60), 30 * .4 + 30 * .15);
  near(tankLoad(state, 9), 150);
  near(tankLoad(state, 19), 0);
  resist(state, 20, 100000);
  near(tankLoad(state, 30), 0);

  const m = new Match(false, () => .5, true, "steam");
  const a = m.player;
  const game = internals(m);
  game.goal(a, 60);
  game.goal(a, 60);
  game.goal(a, 20);
  near(a.stats.goal, 87);
  near(m.scores[0], 87);
  assert.deepEqual(m.events.filter(e => e.kind.startsWith("tank-")).map(e => e.kind), ["tank-resist", "tank-heavy"]);
  game.reenter(a);
  near(a.resistance.load, 140);
  for (const actor of m.actors.slice(1)) actor.out = 20;
  for (let i = 0; i < 600; i++) m.step(dt, neutral);
  assert.ok(m.events.some(e => e.kind === "tank-ready"));
  game.goal(a, 100);
  m.remaining = dt;
  m.step(dt, neutral);
  near(a.resistance.load, 0);
  assert.equal(m.round, 2);
});

test("补给每轮只刷新一次，锁定经济增益，一次性结算出局中的队员", () => {
  assert.deepEqual([9, 10, 19, 20, 29, 30].map(gap => supplyBoost([100, 100 - gap])[1]), [0, .1, .1, .2, .2, .3]);
  const m = new Match(false, () => .5, false, "steam");
  const game = internals(m);
  for (const a of m.actors) a.out = 250;
  m.player.stats.spent = 30;
  m.player.coins -= 25;
  m.actors[4].coins += 40;
  m.step(24.8, neutral);
  assert.equal(m.supply, undefined);
  m.step(.2, neutral);
  assert.equal(m.events.filter(e => e.kind === "supply-drop").length, 1);
  assert.deepEqual(m.supply?.boost, [.2, 0]);
  m.player.coins += 100;
  const balances = m.actors.map(a => a.coins);
  game.damageSupply(m.player, 100);
  near(m.supply!.durability, 580);
  game.damageSupply(m.player, 500);
  game.damageSupply(m.actors[4], 200);
  assert.deepEqual(m.actors.map((a, idx) => a.coins - balances[idx]), [18, 10, 10, 10, 0, 0, 0, 0]);
  assert.equal(m.events.filter(e => e.kind === "supply-secured").length, 1);
  m.step(35, neutral);
  assert.equal(m.supply, undefined);
  m.step(25, neutral);
  assert.ok(m.supply);
  m.step(25, neutral);
  assert.equal(m.supply, undefined);
  m.step(10, neutral);
  m.step(25, neutral);
  assert.ok(m.supply);
});

test("正式难度读取实际远距离注水告警并保留攻防分工", () => {
  const m = new Match(false, () => .5, false, "steam", "manual", "extreme");
  const game = internals(m);
  const bots = m.actors.filter(a => a.team === 1);
  Object.assign(m.player, { x: 5, z: 6 });
  assert.ok(Math.hypot(m.player.x - TANKS[1].x, m.player.z) > 14);
  game.goal(m.player, 2.15);
  const plans = bots.map(a => game.botPlan(a));
  assert.ok(plans.some(p => Math.hypot(p.dest.x - m.player.x, p.dest.z - m.player.z) < 3));
  assert.ok(plans.some(p => p.dest.x < -8));
  m.player.crew = "shadow";
  m.player.skill.veilUntil = 2;
  assert.ok(bots.map(a => game.botPlan(a)).every(p => p.target !== m.player.id &&
    Math.hypot(p.dest.x - m.player.x, p.dest.z - m.player.z) >= 3));
});

test("三档难度的瞄准和动作节奏分化，单挑保持基础数值及 120 秒规则", () => {
  const delays = (Object.keys(DIFFICULTY) as Difficulty[]).map(difficulty => {
    const m = new Match(false, () => .99, false, "steam", "manual", difficulty);
    const bot = m.actors[4];
    Object.assign(bot, { x: 3, z: 20, crew: null });
    Object.assign(m.player, { x: -4, z: 20 });
    for (const a of m.actors) if (a !== bot && a !== m.player) a.out = 200;
    let delay = 0;
    for (; delay < 100; delay++) {
      m.time += dt;
      if (internals(m).bot(bot).press) break;
    }
    return [delay, Math.abs(bot.aimAngle), bot.aiAt - m.time];
  });
  for (let i = 0; i < 3; i++) assert.ok(delays[0][i] > delays[1][i] && delays[1][i] > delays[2][i]);
  const duel = Match.createDuel([{ crew: "finn", weapon: "charge" }, { crew: "overclock", weapon: "bucket" }], 0);
  assert.equal(duel.remaining, 120);
  duel.step(25, neutral);
  assert.equal(duel.supply, undefined);
  assert.equal(availableOffers(duel.player).some(o => duel.buy(duel.player, o.type, o.id)), false);
  assert.equal(weaponLevel(duel.player), 1);
});

test("三级超载回溯保留永久成长、余额与衰减，三级雪球和脉冲保留技能约束", () => {
  const m = new Match(false, () => .5, false, "overclock");
  const a = m.player;
  for (const bot of m.actors.slice(1)) bot.out = 200;
  a.coins = 999;
  for (let i = 0; i < 2; i++) {
    assert.ok(m.buy(a, "skill", "active"));
    assert.ok(m.buy(a, "skill", "passive"));
  }
  m.step(dt, { ...neutral, aim: a, skill: true });
  assert.ok(a.clockwork?.node);
  near(a.clockwork.node.until - m.time, 6);
  near(a.skill.ready - m.time, 20);
  a.clips[0] = 1;
  internals(m).goal(a, 100);
  assert.ok(m.buy(a, "weapon-upgrade", "manual"));
  const balance = a.coins;
  for (let i = 0; i < 361; i++) m.step(dt, { ...neutral, aim: a });
  assert.equal(a.clips[0], WEAPONS.manual.capacity);
  assert.equal(a.coins, balance);
  assert.equal(weaponLevel(a), 2);
  assert.equal(skillLevel(a, "overclock", "active"), 3);
  assert.ok(tankLoad(a.resistance, m.time) > 0);

  const training = new Match(true, () => .5, false, "snowball");
  const p = training.player;
  assert.ok(training.buy(p, "skill", "active"));
  assert.ok(training.buy(p, "skill", "active"));
  training.step(dt, { ...neutral, aim: { x: p.x + 2, z: p.z }, skill: true });
  near(training.zones[0].until - training.time, 10);
  assert.equal(crewStats(p, "snowball").maxSlow, .9);
  training.selectCrew("pulse");
  assert.ok(training.buy(p, "skill", "passive"));
  assert.ok(training.buy(p, "skill", "passive"));
  internals(training).startBurst(p);
  assert.equal(p.skill.shield, 30);
});

test("三级深水脉冲的湿透倍率对每次水束结算只应用一次", () => {
  const beamWet = (upgraded: boolean) => {
    const m = new Match(true, () => .5, false, "steam", "charge");
    const a = m.player;
    const b = m.actors[1];
    Object.assign(a, { x: -6, z: -21, charge: RULES.chargeMax });
    Object.assign(b, { x: -1, z: -21, crew: null });
    if (upgraded) {
      assert.ok(m.buy(a, "weapon-upgrade", "charge"));
      assert.ok(m.buy(a, "weapon-upgrade", "charge"));
    }
    for (let frame = 0; frame < 18; frame++) {
      m.step(dt, { ...neutral, release: frame === 0, aim: { x: b.x, z: b.z } });
    }
    assert.ok(b.wet > 0 && b.wet < RULES.wetMax);
    return b.wet;
  };
  near(beamWet(true), beamWet(false) * 1.15);
});


test("补给临近消失时，经济增益改变 AI 对剩余争夺窗口的判断", () => {
  const contests = (boost: number) => {
    const m = new Match(false, () => .5, false, "steam");
    const a = m.actors[1];
    for (const ally of m.actors) if (ally !== a) ally.out = 20;
    Object.assign(a, { x: -6, z: SUPPLY.z });
    m.supply = { x: SUPPLY.x, z: SUPPLY.z, durability: SUPPLY.durability, until: 5.8, boost: [boost, 0] };
    return internals(m).botContestsSupply(a);
  };
  assert.equal(contests(0), false);
  assert.equal(contests(.3), true);
});


test("升级后的脉冲与小鲨将实际技能范围传给特效，幻影按升级后的时长渐隐", () => {
  for (const [crew, reach] of [["pulse", 8.6], ["finn", 11.5]] as const) {
    const m = new Match(true, () => .5, false, crew);
    const a = m.player;
    Object.assign(a, { x: 0, z: -7 });
    assert.ok(m.buy(a, "skill", "active"));
    assert.ok(m.buy(a, "skill", "active"));
    m.step(dt, { ...neutral, skill: true });
    assert.equal(m.events.find(e => e.kind === "skill-" + crew)?.value, reach);
  }
  const m = new Match(true, () => .5, false, "shadow");
  const a = m.player;
  assert.ok(m.buy(a, "skill", "active"));
  assert.ok(m.buy(a, "skill", "active"));
  m.step(dt, { ...neutral, skill: true });
  near(a.skill.veilUntil - m.time, 6);
});
