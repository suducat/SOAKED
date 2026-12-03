import assert from "node:assert/strict";
import { test } from "node:test";
import { GADGETS, RULES } from "../src/config.ts";
import { Match, neutral, type RoomActor } from "../src/game.ts";
import { escapeText, nicknameValue } from "../src/room-protocol.ts";
import { offerKey } from "../src/shop.ts";

const player = (id: number, team: 0 | 1, nickname = "同名"): RoomActor =>
  ({ id, team, nickname, loadout: { crew: "rush", weapon: "manual" } });

test("多人比赛支持珊瑚房主、重复昵称以及同一队的多名真人输入", () => {
  const m = Match.createRoom([player(0, 0), player(4, 1), player(6, 1)], 6, "competitive", false);
  assert.equal(m.player.id, 6);
  assert.equal(m.actors.length, 8);
  assert.equal(m.actors.filter(a => m.nickname(a.id) === "同名").length, 3);
  const away = m.actors[4], start = away.z;
  const input = new Map([[4, { ...neutral, z: 1, aim: { x: 0, z: 9 } }]]);
  for (let i = 0; i < 20; i++) m.step(1 / 60, neutral, neutral, input);
  assert.ok(away.z > start + 1);
  m.setConnected(4, false);
  const before = away.z;
  for (let i = 0; i < 40; i++) m.step(1 / 60, neutral, neutral, input);
  assert.ok(away.z < before + 1);
  m.setConnected(4, true);
  assert.equal(m.actors[4], away);
  assert.equal(m.nickname(4), "同名");
});

test("多人商店独立出牌，旧卡不能重购，全员就绪共享阶段和时钟", () => {
  const m = Match.createRoom([player(0, 0), player(1, 0), player(5, 1)], 5, "extreme", false);
  m.openShop();
  const a = m.actors[0], b = m.actors[1];
  a.coins = 300;
  const aShop = m.playerShop(a)!;
  const bShop = m.playerShop(b)!;
  assert.notEqual(aShop.cards, bShop.cards);
  const skill = aShop.cards[0]!;
  const coins = a.coins;
  assert.equal(m.roomShopAction(a, "buy", 0, "invalid"), false);
  assert.equal(m.roomShopAction(a, "buy", 0, offerKey(skill)), true);
  assert.equal(m.roomShopAction(a, "buy", 0, offerKey(skill)), false);
  assert.equal(a.coins, coins - skill.cost);
  assert.equal(b.coins, 30);
  assert.equal(m.roomShopAction(b, "refresh"), true);
  assert.equal(m.roomShopAction(b, "refresh"), false);
  assert.equal(b.coins, 30);
  assert.equal(m.roomShopAction(b, "ready"), true);
  assert.equal(m.roomShopAction(b, "buy", 0, offerKey(bShop.cards[0]!)), false);
  assert.equal(m.roomShopAction(m.player, "ready"), true);
  m.setConnected(a.id, false);
  m.advanceRoomShop(1 / 60);
  assert.equal(aShop.phase, "ready");
  assert.equal(aShop.remaining, m.shop.remaining);
  assert.equal(bShop.remaining, m.shop.remaining);
});

test("战术道具按两次售卖，已满时拒绝购买", () => {
  const m = new Match(true, undefined, true, "steam");
  for (const id of ["balloon", "soap", "bubble"] as const) {
    m.shop.phase = "play";
    m.openShop();
    const before = m.player.coins;
    assert.equal(m.buy(m.player, "gadget", id), true);
    assert.equal(m.player.uses, 2);
    assert.equal(m.player.coins, before - GADGETS[id].cost);
    assert.equal(m.buy(m.player, "gadget", id), false);
    m.player.uses--;
    assert.equal(m.buy(m.player, "gadget", id), true);
    assert.equal(m.player.uses, 2);
  }
});

test("昵称按可见字符校验，并转义 HTML 特殊字符", () => {
  assert.equal(nicknameValue("  小鲨👩‍👧e\u0301  "), "小鲨👩‍👧é");
  assert.equal(nicknameValue("一二三四五六七八九十甲乙丙"), undefined);
  assert.equal(nicknameValue("\u200b"), undefined);
  assert.equal(nicknameValue("队友\u202E"), undefined);
  assert.equal(escapeText(nicknameValue("<img>&'")!), "&lt;img&gt;&amp;&#39;");
});

test("实时快照、独立购买和结算在丢包、重复送达及客机重建后保持一致", async () => {
  const { RoomSync } = await import("../src/room-sync.ts");
  const players = [{ ...player(0, 0), member: "host" }, { ...player(5, 1), member: "guest" }];
  const setup = { game: "test-game", mode: "team", difficulty: "competitive", players } as const;
  const lobby = {
    host: "host", mode: "team", capacity: 8, difficulty: "competitive", phase: "playing",
    members: players.map(p => ({ id: p.member, team: p.team, nickname: p.nickname, slot: p.id % 4,
      connected: true, ready: true, loadout: p.loadout })),
  };
  type Link = import("../src/room-link.ts").RoomLink;
  type Fake = {
    id: string; host: boolean; lobby: typeof lobby; onPacket?: Link["onPacket"];
    send(): void; peerSend(id: string, raw: string): void; broadcast(raw: string): void;
  };
  const links = new Map<string, Fake>();
  function connect(id: string) {
    const link: Fake = {
      id, host: id === "host", lobby, send() {},
      peerSend(to, packet) {
        const recipient = links.get(to);
        recipient?.onPacket?.(id, packet);
        if (JSON.parse(packet).k === "action") recipient?.onPacket?.(id, packet);
      },
      broadcast(packet) {
        if (JSON.parse(packet).value.seq % 3 !== 0) links.get("guest")?.onPacket?.(id, packet);
      },
    };
    links.set(id, link);
    return link as unknown as Link;
  }
  const m = Match.createRoom(players, 0, "competitive", false);
  const host = new RoomSync(connect("host"), setup, m, () => {}, () => {});
  let replica = Match.createRoom(players, 5, "competitive", false);
  let guestsEvents: string[] = [];
  let guest = new RoomSync(connect("guest"), setup, replica, e => guestsEvents.push(e.kind), () => {});
  const now = performance.now();
  let tick = now;
  host.start(tick);
  guest.start(tick);
  function step(n: number) {
    for (let i = 0; i < n; i++) {
      tick += 1000 / 60;
      guest.advance(tick, { ...neutral, x: -1 });
      host.advance(tick, neutral);
    }
  }
  step(12);
  assert.equal(replica.player.id, 5);
  assert.ok(replica.time > 0);
  m.actors[5].coins = 150;
  m.remaining = 1 / 60;
  step(10);
  assert.equal(replica.shop.phase, "buy");
  const offer = replica.shop.cards[0]!;
  guest.action({ action: "buy", slot: 0, offer: offerKey(offer) });
  step(8);
  assert.equal(m.actors[5].coins, 150 - offer.cost);
  assert.equal(replica.player.coins, m.actors[5].coins);
  assert.notEqual(m.shop.cards, replica.shop.cards);
  guest.close();
  replica = Match.createRoom(players, 5, "competitive", false);
  guestsEvents = [];
  guest = new RoomSync(connect("guest"), setup, replica, e => guestsEvents.push(e.kind), () => {});
  guest.start(tick);
  step(10);
  assert.equal(replica.player.coins, m.actors[5].coins);
  assert.deepEqual(replica.player.skillLevels, m.actors[5].skillLevels);
  assert.equal(replica.shop.phase, "buy");
  guest.action({ action: "ready" });
  host.action({ action: "ready" });
  step((RULES.shopReady + 1) * 60);
  assert.equal(replica.shop.phase, "play");
  Object.assign(m, { round: 3, remaining: 1 / 60, scores: [42, 39] });
  step(4);
  assert.equal(replica.winner, 0);
  assert.deepEqual(replica.scores, [42, 39]);
  assert.equal(guestsEvents.filter(kind => kind === "finish").length, 1);
});

test("固定 Tick 在各帧率、20～800ms 延迟和乱序下维持权威插值", async t => {
  const { RoomSync } = await import("../src/room-sync.ts");
  const players = [{ ...player(0, 0), member: "host" }, { ...player(5, 1), member: "guest" }];
  let maxBacktrackAcrossCases = 0, maxStepAcrossCases = 0, maxPredictionError = 0;
  for (const fps of [30, 60, 120, 144]) for (const rtt of [20, 60, 120, 200, 400, 800]) for (const loss of [.01, .05, .10]) {
    let now = 10, rng = (fps + rtt) >>> 0;
    const random = () => ((rng = (1664525 * rng + 1013904223) >>> 0) / 2 ** 32);
    const setup = { game: "motion", mode: "team", difficulty: "competitive", players } as const;
    const members = players.map(p => ({ id: p.member, connected: true }));
    const queue: { due: number; to: string; from: string; packet: string }[] = [];
    const links = new Map<string, import("../src/room-link.ts").RoomLink>();
    function connect(id: string) {
      function transmit(to: string, packet: string, reliable = false) {
        const p = JSON.parse(packet);
        if (!reliable && p.k === "state" && (random() < loss || now > 2600 && now < 2830)) return;
        queue.push({ due: now + rtt / 2 + (random() - .25) * 58, to, from: id, packet });
      }
      const link = { id, host: id === "host", lobby: { host: "host", members },
        peerSend: transmit, broadcast: (packet: string) => transmit("guest", packet), send() {} };
      links.set(id, link as unknown as import("../src/room-link.ts").RoomLink);
      return links.get(id)!;
    }
    const authority = Match.createRoom(players, 0, "competitive", false);
    const replica = Match.createRoom(players, 5, "competitive", false);
    for (const a of authority.actors) if (a.id !== 5 && a.id !== 0) a.out = 60;
    Object.assign(authority.actors[5], { x: 16, z: -17, burstUntil: 10 });
    Object.assign(authority.actors[0], { x: -15, z: 17 });
    const h = new RoomSync(connect("host"), setup, authority, () => {}, () => {}, () => now);
    const g = new RoomSync(connect("guest"), setup, replica, () => {}, () => {}, () => now);
    h.start(now); g.start(now);
    let nextStep = now, nextFrame = now, previous: number | undefined, maxBacktrack = 0, maxDisplayStep = 0;
    let changed = false, slide = false, skill = false, applied = 0;
    while (now < 3900) {
      const due = queue.reduce((min, packet) => Math.min(min, packet.due), Infinity);
      now = Math.min(nextStep, nextFrame, due);
      for (let i = queue.length - 1; i >= 0; i--) {
        const p = queue[i];
        if (p.due > now) continue;
        queue.splice(i, 1);
        links.get(p.to)!.onPacket?.(p.from, p.packet);
      }
      if (now >= nextStep) {
        const press = now >= 900 && !slide;
        slide ||= press;
        const cast = now >= 3200 && !skill;
        skill ||= cast;
        g.advance(now, { ...neutral, x: now < 2900 ? -1 : 0, slide: press, skill: cast, aim: { x: -30, z: -17 } });
        h.advance(now, { ...neutral, x: 1 });
        nextStep += 1000 / 60;
      }
      if (now >= nextFrame) {
        nextFrame += 1000 / fps;
        const authoritativeX = replica.player.x;
        const pose = g.renderPoses(now)?.[5];
        assert.equal(replica.player.x, authoritativeX, "渲染不能写回权威坐标");
        if (pose && now > 500 && now < 1600) {
          if (previous !== undefined) {
            maxBacktrack = Math.max(maxBacktrack, pose.x - previous);
            maxDisplayStep = Math.max(maxDisplayStep, Math.abs(pose.x - previous));
          }
          previous = pose.x;
          changed ||= Math.abs(pose.x - authoritativeX) > .05;
          applied++;
        }
      }
    }
    assert.ok(changed && applied > 20, `${fps} FPS / ${rtt} ms 无快照插值`);
    assert.ok(maxBacktrack < .5, `${fps} FPS / ${rtt} ms 回弹 ${maxBacktrack}`);
    assert.ok(maxDisplayStep < 2.0, `${fps} FPS / ${rtt} ms 单帧跳动 ${maxDisplayStep}`);
    assert.equal(g.metrics.resets, 0, "纯插值不运行本地预测校正");
    assert.ok(g.metrics.underruns > 0, "断流应计数");
    maxBacktrackAcrossCases = Math.max(maxBacktrackAcrossCases, maxBacktrack);
    maxStepAcrossCases = Math.max(maxStepAcrossCases, maxDisplayStep);
    maxPredictionError = Math.max(maxPredictionError, g.metrics.maxError);
  }
  t.diagnostic(`72 种组合，最大回弹 ${maxBacktrackAcrossCases.toFixed(3)}，最大单帧位移 ${maxStepAcrossCases.toFixed(3)}，含闪烁的最大预测误差 ${maxPredictionError.toFixed(3)}`);
});

test("3、4、6 名真人同步经历三轮、两次购买和最终结算", async () => {
  const { RoomSync } = await import("../src/room-sync.ts");
  for (const count of [3, 4, 6]) {
    let now = 10;
    const slots = [0, 4, 1, 5, 2, 6];
    const players = slots.slice(0, count).map((id, i) => ({
      ...player(id, id < 4 ? 0 : 1), member: String(i),
    }));
    const setup = { game: "rounds", mode: "team", difficulty: "competitive", players } as const;
    const members = players.map(p => ({ id: p.member, connected: true }));
    const links = new Map<string, import("../src/room-link.ts").RoomLink>();
    const syncs = players.map(p => {
      const send = (to: string, packet: string) => links.get(to)?.onPacket?.(p.member, packet);
      const link = {
        id: p.member, host: p.id === 0, lobby: { host: "0", members }, send() {}, peerSend: send,
        broadcast(packet: string) { for (const guest of players.slice(1)) send(guest.member, packet); },
      } as unknown as import("../src/room-link.ts").RoomLink;
      links.set(p.member, link);
      const game = Match.createRoom(players, p.id, "competitive", false);
      return new RoomSync(link, setup, game, () => {}, () => {}, () => now);
    });
    const [host, ...guests] = syncs;
    for (const sync of syncs) sync.start(now);
    const rounds = new Set<number>();
    for (let tick = 0; tick < 14500 && host.match.winner === null; tick++) {
      now += 1000 / 60;
      for (const guest of guests) guest.advance(now, neutral);
      host.advance(now, neutral);
      if (host.match.shop.phase === "buy" && guests.every(g => g.match.shop.phase === "buy" &&
          g.match.shop.round === host.match.shop.round) && !rounds.has(host.match.shop.round)) {
        rounds.add(host.match.shop.round);
        for (const sync of syncs) sync.action({ action: "ready" });
      }
    }
    assert.equal(host.match.round, 3);
    assert.deepEqual([...rounds], [1, 2]);
    assert.notEqual(host.match.winner, null);
    for (const guest of guests) {
      assert.equal(guest.match.winner, host.match.winner);
      assert.deepEqual(guest.match.scores, host.match.scores);
    }
  }
});

test("访客收到旧快照或确认丢失时房主保持等待，控制通道恢复后才开局", async () => {
  const { RoomSync } = await import("../src/room-sync.ts");
  const players = [{ ...player(0, 0), member: "host" }, { ...player(5, 1), member: "guest" }];
  const setup = { game: "startup", mode: "team", difficulty: "competitive", players } as const;
  const members = players.map(p => ({ id: p.member, connected: true }));
  const links = new Map<string, import("../src/room-link.ts").RoomLink>();
  let now = 10;
  let oldPackets = true, dropAck = true, recoveryRequests = 0;
  const connect = (id: string) => {
    const send = (to: string, raw: string, control = false) => {
      const packet = JSON.parse(raw);
      if (packet.k === "sync" && control) recoveryRequests++;
      if (packet.k === "applied-state" && dropAck) return;
      if (id === "host" && packet.k === "state" && oldPackets) delete packet.value.tick;
      links.get(to)?.onPacket?.(id, JSON.stringify(packet));
    };
    const link = {
      id, host: id === "host", lobby: { host: "host", members },
      send() {}, peerSend: send, controlSend: (to: string, raw: string) => send(to, raw, true),
      broadcast: (raw: string) => send("guest", raw),
    } as unknown as import("../src/room-link.ts").RoomLink;
    links.set(id, link);
    return link;
  };
  const host = new RoomSync(connect("host"), setup, Match.createRoom(players, 0, "competitive", false), () => {}, () => {}, () => now);
  const guest = new RoomSync(connect("guest"), setup, Match.createRoom(players, 5, "competitive", false), () => {}, () => {}, () => now);
  host.match.countdown = guest.match.countdown = 3;
  host.start(now); guest.start(now);
  const step = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      now += 1000 / 60;
      guest.advance(now, neutral);
      host.advance(now, neutral);
    }
  };
  step(720);
  assert.match(guest.snapshotIssue, /不同版本/);
  assert.equal(guest.metrics.applied, 0);
  assert.ok(guest.metrics.rejected > 0 && recoveryRequests > 5);
  assert.equal(host.match.countdown, 3);
  oldPackets = false;
  step(60);
  assert.ok(guest.metrics.applied > 0);
  assert.equal(host.match.countdown, 3, "没有收到确认时继续等待");
  dropAck = false;
  step(290);
  assert.equal(host.match.countdown, 0);
  assert.equal(guest.match.countdown, 0);
  assert.ok(host.match.time > 0 && guest.match.time > 0);
  assert.equal(guest.joining, false);
});

test("持续输入租期、释放、迟到包与断流冻结（纯插值和轻预测）", async () => {
  const {RoomSync} = await import("../src/room-sync.ts");
  const players = [{...player(0, 0), member: "host"}, {...player(5, 1), member: "guest"}];
  const setup = {game: "lease", mode: "team", difficulty: "competitive", players} as const;
  const members = players.map(p => ({id: p.member, connected: true}));
  for (const prediction of [false, true]) {
    Object.defineProperty(globalThis, "location", {value: {search: prediction ? "" : "?netprediction=0"}, configurable: true});
    let now = 10, deliver = true;
    const links = new Map<string, import("../src/room-link.ts").RoomLink>();
    const connect = (id: string) => {
      const send = (to: string, raw: string) => {if (deliver) links.get(to)?.onPacket?.(id, raw);};
      const link = {id, host: id === "host", lobby: {host: "host", members}, send() {}, peerSend: send,
        broadcast: (raw: string) => send("guest", raw)} as unknown as import("../src/room-link.ts").RoomLink;
      links.set(id, link); return link;
    };
    const h = new RoomSync(connect("host"), setup, Match.createRoom(players, 0, "competitive", false), () => {}, () => {}, () => now);
    const g = new RoomSync(connect("guest"), setup, Match.createRoom(players, 5, "competitive", false), () => {}, () => {}, () => now);
    h.match.countdown = 0; h.start(now); g.start(now);
    const step = (n: number, x: number) => {for (let i = 0; i < n; i++) {now += 1000 / 60; g.advance(now, {...neutral, x}); h.advance(now, neutral);}};
    step(15, 1);
    const start = h.match.actors[5].x;
    step(6, 1); assert.ok(h.match.actors[5].x > start, "输入状态维持连续移动");
    const movingSpeed = h.match.actors[5].vx;
    step(2, 0); assert.ok(h.match.actors[5].vx < movingSpeed, "松键立即应用游戏原有减速");
    step(6, 1); deliver = false;
    step(80, 1);
    assert.ok(Math.abs(h.match.actors[5].vx) < .01, "失联超过租期停止持续移动");
    const frozen = g.renderPoses(now)![5].x;
    step(60, 1);
    assert.equal(g.renderPoses(now)![5].x, frozen, "断流后不能无限视觉移动");
    assert.match(g.snapshotIssue, /网络不稳定/);
    h.close(); g.close();
  }
  Reflect.deleteProperty(globalThis, "location");
});

test("800ms 往返延迟下访客在房主收到按键前移动，触屏朝向与延迟坐标无关", async t => {
  const { RoomSync } = await import("../src/room-sync.ts");
  Object.defineProperty(globalThis, "location", {value: {search: ""}, configurable: true});
  t.after(() => Reflect.deleteProperty(globalThis, "location"));
  const players = [{...player(0, 0), member: "host"}, {...player(1, 1), member: "guest"}];
  const setup = {game: "responsive", mode: "duel", difficulty: "competitive", players} as const;
  const members = players.map(p => ({id: p.member, connected: true}));
  const links = new Map<string, import("../src/room-link.ts").RoomLink>();
  const packets: {due: number; from: string; to: string; raw: string}[] = [];
  let now = 0;
  function connect(id: string) {
    const send = (to: string, raw: string) => packets.push({due: now + 400, from: id, to, raw});
    const link = {id, host: id === "host", lobby: {host: "host", members}, peerSend: send,
      broadcast: (raw: string) => send("guest", raw), send() {}} as unknown as import("../src/room-link.ts").RoomLink;
    links.set(id, link);
    return link;
  }
  const host = new RoomSync(connect("host"), setup, Match.createRoom(players, 0, "competitive", true), () => {}, () => {}, () => now);
  const guest = new RoomSync(connect("guest"), setup, Match.createRoom(players, 1, "competitive", true), () => {}, () => {}, () => now);
  host.start(now); guest.start(now);
  function step(count: number, z = 0, aimAngle?: number) {
    for (let i = 0; i < count; i++) {
      now += 1000 / 60;
      while (packets[0]?.due <= now) {
        const packet = packets.shift()!;
        links.get(packet.to)!.onPacket?.(packet.from, packet.raw);
      }
      guest.advance(now, {...neutral, z, aimAngle});
      host.advance(now, neutral);
      guest.renderPoses(now);
    }
  }
  step(120);
  assert.equal(guest.joining, false);
  const initialPose = {...guest.renderPoses(now)![1]};
  const initialHostZ = host.match.actors[1].z;
  step(3, 1, 1.25);
  const predicted = guest.renderPoses(now)![1];
  assert.ok(Math.abs(predicted.z - initialPose.z) > .01);
  assert.equal(predicted.angle, 1.25);
  assert.equal(host.match.actors[1].z, initialHostZ);
  step(36, 1, 1.25);
  assert.equal(host.match.actors[1].angle, 1.25);
  step(72, 0, 1.25);
  assert.ok(Math.abs(guest.renderPoses(now)![1].z - host.match.actors[1].z) < .5);
});
