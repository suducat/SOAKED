import assert from "node:assert/strict";
import { test } from "node:test";
import { CREW, ECONOMY, GEAR, RULES, WEAPON_STATIONS, WEAPONS } from "../src/config.ts";
import { Match, neutral, type Actor } from "../src/game.ts";
import { HIGHLIGHT_RULES, HIGHLIGHTS } from "../src/highlights.ts";
import { purchaseOffer } from "../src/shop.ts";

function game() {
  const match = new Match(false, () => .5, true, "steam", "charge");
  const events = match as unknown as { hit(target: Actor, source: Actor, wet: number): void; goal(source: Actor, points: number): void };
  return { match, events, player: match.player, rival: match.actors[4] };
}

test("注水碎分跨事件保留，出局货币转移守恒，普通助攻不分币", () => {
  const { match, events, player, rival } = game();
  const ally = match.actors[1];
  assert.ok(match.actors.every(a => a.coins === ECONOMY.startCoins && a.weapon === "manual"));
  match.step(3.2, neutral);
  assert.equal(player.coins, 15);
  events.goal(player, 1.25);
  events.goal(player, 2.5);
  assert.equal(player.coins, 15);
  events.goal(player, 1.25);
  assert.equal(player.coins, 16);
  assert.equal(player.tankCoinRemainder, 1);
  match.surge = true;
  events.goal(player, 2);
  assert.equal(player.coins, 16);
  assert.ok(Math.abs(player.tankCoinRemainder - 2.4) < 1e-8);
  rival.coins = 29;
  rival.wet = 50;
  events.hit(rival, ally, 10);
  events.hit(rival, player, 40);
  assert.equal(player.coins, 16 + 15 + 2);
  assert.equal(rival.coins, 27);
  assert.equal(ally.coins, 15);
  assert.equal(player.stats.tags, 1);
  assert.equal(rival.stats.deaths, 1);
  assert.equal(ally.stats.assists, 1);
  events.hit(rival, player, 120);
  assert.equal(rival.stats.deaths, 1);
});

test("幻影即时回场计为一次出局，同时符合多个高光时只播报优先级最高的一个", () => {
  const { match, events, player, rival } = game();
  rival.crew = "shadow";
  match.time = CREW.shadow.reviveAfter + 1;
  const victims = [rival, match.actors[5], match.actors[6], match.actors[7]];
  for (const target of victims) {
    events.hit(target, player, 110);
    match.time += .5;
  }
  assert.equal(rival.out, 0);
  assert.equal(rival.stats.deaths, 1);
  assert.equal(player.stats.tags, 4);
  assert.equal(player.stats.bestStreak, 4);
  assert.deepEqual(match.events.filter(e => e.kind === "highlight").map(e => e.highlight), ["instant", "double", "triple", "quad"]);
  assert.equal(player.stats.highlights.instant, 1);
  assert.equal(player.coins, 15 + 4 * (15 + 1) + 5 + 5 + 10 + 15);
});

test("装备总收益、满级卡池、实战防水与换枪冷却跨出局和轮间保持", () => {
  const { match, events, player, rival } = game();
  player.coins = 350;
  match.openShop();
  for (let i = 0; i < 3; i++) {
    const offer = purchaseOffer(player, "gear", "coat");
    assert.equal(offer?.level, i + 1);
    assert.equal(offer?.cost, GEAR.coat.prices[i]);
    assert.ok(match.buy(player, "gear", "coat"));
  }
  assert.equal(purchaseOffer(player, "gear", "coat"), undefined);
  assert.ok(match.buy(player, "weapon", "electric"));
  match.shop.ready();
  match.shop.advance(RULES.shopReady);
  Object.assign(player, WEAPON_STATIONS[0]);
  assert.ok(match.switchWeapon(player, "manual"));
  const ready = player.weaponReady;
  events.hit(player, rival, 50);
  assert.equal(player.wet, 50 * .87);
  events.hit(player, rival, 100);
  for (let i = 0; i < (RULES.reset + .2) * 60; i++) match.step(1 / 60, neutral);
  assert.equal(player.out, 0);
  match.remaining = 1 / 60;
  match.step(1 / 60, neutral);
  assert.equal(match.shop.phase, "buy");
  match.shop.ready();
  match.shop.advance(RULES.shopReady);
  Object.assign(player, WEAPON_STATIONS[0]);
  assert.equal(player.weaponReady, ready);
  assert.equal(match.switchWeapon(player, "electric"), false);
  assert.equal(player.gearLevels.coat, 3);
  assert.equal(WEAPONS[player.weapon].name, WEAPONS.manual.name);
});

test("水箱高光可覆盖同一事件并遵守单次存活限制", () => {
  const { match, player, events } = game();
  match.round = RULES.rounds;
  match.remaining = HIGHLIGHT_RULES.comebackTime;
  match.scores[1] = 55;
  events.goal(player, 19);
  events.goal(player, 2);
  events.goal(player, 39);
  assert.equal(player.stats.highlights.tidal, 1);
  assert.equal(player.stats.highlights.master, 1);
  assert.equal(player.stats.highlights.comeback, 1);
  assert.deepEqual(match.events.filter(e => e.kind === "highlight").map(e => e.highlight), ["tidal", "comeback"]);
  assert.equal(player.stats.earned, 15 + HIGHLIGHTS.tidal.coins + HIGHLIGHTS.master.coins + HIGHLIGHTS.comeback.coins);
});
