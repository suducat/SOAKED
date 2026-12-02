import "./match-hud.css";
import { createLoadingScene, type LoadingStep } from "./loading-scene.ts";
import { scenePortrait as crewPortrait } from "./scene-art.ts";
import { equipmentImage } from "./equipment-image.ts";
import "./style.css";
import "./recovered-front.css";
import { guideScene } from "./guide.ts";
import {
  BASES,
  CREW,
  CREW_IDS,
  DRY_ZONES,
  GADGETS,
  GEAR,
  OBSTACLES,
  POOLS,
  PROMENADES,
  RULES as R,
  TANKS,
  TEAMS,
  WEAPONS,
  WALLS,
} from "./config.ts";
import type { CrewId, Point, Weapon } from "./config.ts";
import { dryAt, finnSwimming, Match, neutral, shallow, shadowReady, shadowed } from "./game.ts";
import { cardArt } from "./card-art.ts";
import { unavailable } from "./shop.ts";
import type { Event, Input, Loadout } from "./game.ts";
import { Thumbstick } from "./touch.ts";
import type { View } from "./view.ts";
import { Sound } from "./audio.ts";
import { DuelLink, DuelSync, duelAvailable } from "./duel.ts";
import { ROOM_CODE, type ServerMessage } from "./duel-protocol.ts";
import { poolRadii } from "./pool.ts";
import { lobbyScene, loadoutScene, switchLoadoutMember } from "./front-scenes.ts";

const get = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const overlay = get("overlay"),
  hud = get("hud"),
  canvas = get<HTMLCanvasElement>("arena"),
  reticle = get("reticle"),
  touchControls = get("touch-controls");
const sound = new Sound();
const flash = get("win-flash");
const shockEdge = get("shock-edge");
const drops = get("drops");
let flashAnimation: Animation | undefined;
let view: View | undefined;
let viewModule: Promise<typeof import("./view.ts")> | undefined;
function loadViewModule() {
  viewModule ??= import("./view.ts").catch((err: unknown) => {
    viewModule = undefined;
    throw err;
  });
  return viewModule;
}
const keys = new Set<string>();
const edges = new Set<string>();
const coarsePointer = matchMedia("(pointer: coarse)");
let touchMode = coarsePointer.matches;
let touchFiring = false;
let touchPressed = false;
let touchReleased = false;
let touchDirection: Point | undefined;
let pendingGroundTap: number | undefined;
const leftStick = new Thumbstick(
  get("move-stick"),
  () => {},
  () => {},
);
const rightStick = new Thumbstick(
  get("aim-stick"),
  (vector) => {
    if (mode !== "play" || balloonAim || !(vector.x || vector.z)) return;
    touchDirection = view?.screenDirection(vector);
    if (!touchFiring) {
      sound.init();
      touchPressed = true;
    }
    touchFiring = true;
  },
  (cancelled) => {
    if (cancelled) {
      if (touchFiring && match) match.player.charge = 0;
      touchPressed = touchReleased = false;
    } else if (touchFiring) touchReleased = true;
    touchFiring = false;
  },
);
function updateTouchMode(enabled: boolean) {
  if (touchMode !== enabled && match) match.player.charge = 0;
  touchMode = enabled;
  document.body.classList.toggle("touch-input", enabled);
  touchControls.hidden = !enabled || mode !== "play";
}
const touchAim = (origin: Point, reach = 6): Point => {
  const direction = touchDirection ?? {
    x: Math.cos(match?.player.angle ?? 0),
    z: Math.sin(match?.player.angle ?? 0),
  };
  return {
    x: origin.x + direction.x * reach,
    z: origin.z + direction.z * reach,
  };
};
const controlled = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyB",
  "KeyV",
  "Space",
  "KeyR",
  "KeyE",
  "KeyQ",
  "Tab",
  "Escape",
]);
let momentumCue = 0,
  balloonAim = false,
  throwBalloon: Point | null = null,
  pressed = false,
  released = false,
  fire = false,
  aim: Point = { x: 0, z: 0 },
  mx = innerWidth * 0.62,
  my = innerHeight * 0.5;
let match: Match | null = null;
let selected: CrewId = import.meta.env.MODE === "crew-preview" ? "rush" : "steam";
let selectedWeapon: Weapon = "manual";
let selectionTraining = false;
let duelLink: DuelLink | undefined;
let duelSync: DuelSync | undefined;
let duelNotice = "";
let duelTimer = 0;
let duelCode = "";
let duelLoadout: Loadout = { crew: "steam", weapon: "manual" };
let mode:
  | "duel"
  | "crew"
  | "menu"
  | "play"
  | "countdown"
  | "loading"
  | "shop"
  | "pause"
  | "guide"
  | "lab"
  | "settings"
  | "result" = "menu";
let guideChapter = 0;
let settingsBack: "menu" | "pause" = "menu";
let board = false,
  notice = "",
  noticeUntil = 0,
  hitUntil = 0,
  dropUntil = 0,
  shockAt = 0,
  resultAt = 0,
  streak = 0,
  streakUntil = 0;
let settings = {
  volume: 55,
  shake: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 65,
  blur: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  flash: 65,
  effects: 75,
  trails: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  autoFill: true,
  quality: "standard" as "low" | "standard" | "high",
  dynamic: !matchMedia("(prefers-reduced-motion: reduce)").matches,
};
try {
  const old = localStorage.getItem("soaked.settings");
  if (old) settings = { ...settings, ...JSON.parse(old) };
} catch {
  /* defaults */
}
const syncSettings = () => {
  sound.volume = settings.volume / 100;
  document.body.dataset.dynamic = String(settings.dynamic);
  document.body.dataset.blur = String(settings.blur);
  reticle.style.setProperty("--flash", String(settings.flash / 100));
  if (!view) return;
  view.setQuality(settings.quality);
  view.speedLines = settings.trails;
  view.motion = settings.shake / 100;
  view.dynamicCamera = settings.dynamic;
  view.needsRender = true;
  view.motionBlur = settings.blur;
  view.effects = settings.effects / 100;
};
syncSettings();
const timeText = (sec: number) => {
  const s = Math.ceil(sec);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
const scoreText = (points: number) => String(Math.round(points * 1000) / 1000);
const pct = (x: number, max: number) =>
  Math.min(100, Math.round((x / max) * 100));
const btn = (label: string, action: string, style = "") =>
  `<button type="button" class="${style}" data-action="${action}">${label}</button>`;
const hint = (key: string, text: string) =>
  `<span><kbd>${key}</kbd> ${text}</span>`;

function clearInput() {
  leftStick.reset();
  rightStick.reset();
  pendingGroundTap = undefined;
  touchFiring = touchPressed = touchReleased = false;
  touchDirection = undefined;
  keys.clear();
  edges.clear();
  fire = false;
  pressed = false;
  released = false;
  board = false;
  balloonAim = false;
  throwBalloon = null;
  sound.charge(0);
}
let celebrationUntil = 0;
function go(next: typeof mode) {
  if (mode === "loading" && next !== "loading") loading = undefined;
  celebrationUntil = next === "result" ? performance.now() + 2200 : 0;
  clearInput();
  if (next !== "play") document.body.style.removeProperty("--frost");
  if (match && mode !== "shop" && next !== "shop") match.player.charge = 0;
  mode = next;
  if (view) view.needsRender = true;
  document.body.dataset.mode = mode;
  updateTouchMode(touchMode);
  overlay.hidden = mode === "play";
  hud.hidden =
    !match ||
    mode === "menu" ||
    mode === "duel" ||
    mode === "crew" ||
    (mode === "guide" || mode === "lab") ||
    (mode === "settings" && !match);
  reticle.hidden = mode !== "play";
  paintOverlay();
  if (import.meta.env.DEV) animationInspector?.update();
  if (match && !hud.hidden) paintHUD();
  if (match) scheduleFrame();
}
function leaveDuel() {
  clearInterval(duelTimer);
  duelLink?.close();
  duelLink = undefined;
  duelSync = undefined;
}

function mainMenu() {
  leaveDuel();
  view?.leaveMatch();
  match = null;
  go("menu");
}
let loading: ReturnType<typeof createLoadingScene> | undefined;
async function start(training: boolean, online?: DuelSync) {
  const sequence = createLoadingScene(!settings.dynamic || matchMedia("(prefers-reduced-motion: reduce)").matches);
  loading = sequence;
  sound.init();
  go("loading");
  const active = () => loading === sequence && mode === "loading";
  const report = (step: LoadingStep) => { if (active()) sequence.report(step); };
  report("sound");
  const nextMatch = online?.match ?? new Match(training, Math.random, true, selected, selectedWeapon);
  let timer = 0;
  try {
    const prepare = async () => {
      // Yield a paint before synchronous scene construction on a cold entry.
      const [{ View }] = await Promise.all([
        loadViewModule(),
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ]);
      if (!active()) return;
      sequence.report("engine", "map");
      sequence.begin("map");
      if (!view) {
        view = new View(canvas, get("world"));
        syncSettings();
      }
      sequence.report("map", "crew");
      await view.warmMatch(nextMatch, report, (...steps) => sequence.begin(...steps));
      if (active()) {
        sequence.begin("scene");
        view.attach(nextMatch);
      }
    };
    await Promise.race([
      prepare(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("竞技场资源加载超时。")), 30000);
      }),
    ]);
    if (!active()) return;
  } catch (error) {
    if (!active()) return;
    console.error(error);
    sequence.fail(error instanceof Error ? error.message : "竞技场加载失败，请重试。");
    loading = undefined;
    if (online) endDuel("竞技场加载失败，请重试。");
    return;
  } finally {
    clearTimeout(timer);
  }
  match = nextMatch;
  if (!training && !online) match.countdown = R.matchCountdown;
  if (training) match.player.coins = 999;
  sequence.report("scene");
  hud.replaceChildren();
  mapAt = boardAt = 0;
  clipKey = "";
  hitStreak = 0;
  resultAt = 0;
  streak = 0;
  noticeUntil = 0;
  dropUntil = 0;
  hitUntil = 0;
  momentumCue = 0;
  steamHudUntil = 0;
  if (online) {
    duelLink?.send({ type: "loaded" });
    return;
  }
  announce(
    training
      ? touchMode
        ? "训练场 · 暂停菜单可换成员与试装备"
        : "训练场 · 右键技能 / V 换成员 / B 试装备"
      : "第 1 轮 · 向对方水箱注水",
  );
  sequence.leave();
  go(training ? "play" : "countdown");
}
function endDuel(reason: string) {
  leaveDuel();
  view?.leaveMatch();
  match = null;
  duelNotice = reason;
  go("duel");
}

function duelStatus() {
  return duelLink?.code
    ? "已连接 · " + (duelLink.ping === undefined ? "Ping …" : `Ping ${duelLink.ping} ms`)
    : duelLink ? "正在连接…" : duelAvailable ? "输入好友房间码或创建房间。" : "当前版本尚未配置联机服务。";
}

function paintDuel() {
  const joined = !!duelLink?.code;
  const seat = duelLink?.seats[duelLink.seat];
  const options = <T extends string>(ids: readonly T[], selected: T, name: (id: T) => string) =>
    ids.map((id) => `<option value="${id}" ${id === selected ? "selected" : ""}>${name(id)}</option>`).join("");
  overlay.innerHTML = `<section class="dialog">
    <div class="dialog-top"><h1>好友单挑 <small>DUEL</small></h1>${btn("返回", "menu", "plain")}</div>
    <p id="duel-status" role="status"></p>
    <p id="duel-notice" role="status"></p>
    ${joined ? `<p>房间码 <strong>${duelLink!.code}</strong></p>
      <label>角色 <select id="duel-crew" ${seat?.ready ? "disabled" : ""}>${options(CREW_IDS, duelLoadout.crew, (id) => CREW[id].name)}</select></label>
      <label>水具 <select id="duel-weapon" ${seat?.ready ? "disabled" : ""}>${options(Object.keys(WEAPONS) as Weapon[], duelLoadout.weapon, (id) => WEAPONS[id].name)}</select></label>
      <p>${duelLink!.seats.map((player, i) => {
        if (!player) return `${i === 0 ? "房主" : "好友"} · 等待加入`;
        return `${i === 0 ? "房主" : "好友"} · ${player.ready ? "已准备" : "未准备"}`;
      }).join("　")}</p>
      ${btn(seat?.ready ? "取消准备" : "准备", "duel-ready", "primary")}
      ${btn("离开房间", "duel-leave", "plain")}`
    : duelAvailable ? `<form id="duel-join"><label>六位房间码 <input id="duel-code" value="${duelCode}" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required ${duelLink ? "disabled" : ""}></label>
      <button class="btn secondary" ${duelLink ? "disabled" : ""}>加入房间</button></form>
      ${duelLink ? btn("取消", "duel-leave", "plain") : btn("创建房间", "duel-create", "primary")}` : ""}
    </section>`;
  write("duel-status", duelStatus());
  write("duel-notice", duelNotice);
}

function receiveDuel(data: ServerMessage, link: DuelLink) {
  if (link !== duelLink) return;
  if (data.type === "welcome" || data.type === "lobby") {
    if (data.type === "lobby" && match?.duel && match.winner !== null) {
      clearInterval(duelTimer);
      duelSync = undefined;
      view?.leaveMatch();
      match = null;
      go("duel");
    } else if (mode === "duel") paintDuel();
  } else if (data.type === "pong") {
    write(mode === "duel" ? "duel-status" : "duel-hud-status", duelStatus());
  } else if (data.type === "prepare") {
    duelSync = new DuelSync(link, Match.createDuel(data.loadouts, link.seat));
    void start(false, duelSync);
  } else if (data.type === "start" && mode === "loading" && match?.duel && duelSync) {
    loading?.leave();
    acc = 0;
    duelSync.start(performance.now());
    duelTimer = window.setInterval(() => {
      const input = mode === "play" && !document.hidden ? sample() : { ...neutral, aim };
      duelSync?.advance(performance.now(), input, onEvent);
    }, 20);
    announce("单挑开始！", 1);
    go("play");
  } else if (data.type === "input") duelSync?.receiveInput(data.input);
  else if (data.type === "snapshot" && duelSync) {
    duelSync.receiveSnapshot(data.state, performance.now()).forEach(onEvent);
  }
}

function connectDuel(room: string) {
  if (!duelAvailable || duelLink) return;
  duelNotice = "";
  try { duelLink = new DuelLink(room, receiveDuel, endDuel); }
  catch { duelNotice = "联机地址无效或不可用。"; }
  paintDuel();
}

overlay.addEventListener("submit", (event) => {
  if ((event.target as HTMLElement).id !== "duel-join") return;
  event.preventDefault();
  const code = get<HTMLInputElement>("duel-code").value.trim();
  if (ROOM_CODE.test(code)) {
    duelCode = code;
    connectDuel(code);
  }
});

overlay.addEventListener("change", (event) => {
  const field = event.target as HTMLSelectElement;
  if (field.id === "duel-crew") duelLoadout.crew = field.value as CrewId;
  if (field.id === "duel-weapon") duelLoadout.weapon = field.value as Weapon;
});

function selectMember(training: boolean) {
  selectionTraining = training;
  // Fetch the engine while the player is choosing, without opening WebGL.
  void loadViewModule().catch(() => {});
  match = null;
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    go("crew");
    return;
  }
  document.startViewTransition(() => go("crew"));
}

function preloadLoadout() {
  const portrait = overlay.querySelector<HTMLImageElement>(".front-loadout .front-art");
  const initial = selected;
  if (!portrait) return;
  const loaded = portrait.complete && portrait.naturalWidth > 0 ? Promise.resolve() : portrait.decode();
  void loaded.then(async () => {
    if (mode !== "crew" || !portrait.isConnected || selected !== initial) return;
    const { preloadMatchArt } = await loadViewModule();
    if (mode === "crew" && selected === initial) await preloadMatchArt([initial]);
  }).catch(() => {});
}
function announce(text: string, seconds = 1.7) {
  notice = text;
  noticeUntil = performance.now() + seconds * 1000;
}
function paintOverlay() {
  if (mode === "play") {
    overlay.innerHTML = "";
    return;
  }
  if (mode === "loading") {
    if (loading) overlay.replaceChildren(loading.screen);
    return;
  }
  if (mode === "countdown") {
    overlay.innerHTML = `<div class="match-countdown" role="status"><strong id="countdown-number">${Math.ceil(match!.countdown)}</strong><span>准备开赛</span></div>`;
    return;
  }
  if (mode === "duel") {
    paintDuel();
    return;
  }
  if (mode === "menu") {
    overlay.innerHTML = lobbyScene(import.meta.env.MODE !== "offline");
    return;
  }
  if (mode === "crew") {
    overlay.innerHTML = loadoutScene(selected, selectedWeapon, selectionTraining);
    preloadLoadout();
    return;
  }
  if (mode === "shop") {
    drawShop();
    return;
  }
  if (mode === "settings") {
    overlay.innerHTML = `<section class="dialog"><div class="dialog-top"><h1>设置</h1>${btn("返回", "back", "plain")}</div>
      <label>音量 <output>${settings.volume}%</output><input type="range" min="0" max="100" value="${settings.volume}" data-setting="volume"></label>
      <label>镜头震动 <output>${settings.shake}%</output><input type="range" min="0" max="100" value="${settings.shake}" data-setting="shake"></label>
      <label>闪光反馈 <output>${settings.flash}%</output><input type="range" min="0" max="100" value="${settings.flash}" data-setting="flash"></label>
      <label>动态水花 <output>${settings.effects}%</output><input type="range" min="0" max="100" value="${settings.effects}" data-setting="effects"></label>
      <label class="toggle">运动模糊 <input type="checkbox" data-setting="blur" ${settings.blur ? "checked" : ""}></label>
      <label class="toggle">动态镜头 <input type="checkbox" data-setting="dynamic" ${settings.dynamic ? "checked" : ""}></label>
      <label class="toggle">爆发速度线 <input type="checkbox" data-setting="trails" ${settings.trails ? "checked" : ""}></label>
      <label class="toggle">自动装水 <input type="checkbox" data-setting="autoFill" ${settings.autoFill ? "checked" : ""}></label>
      <label>画质 <select data-setting="quality">${(["low", "standard", "high"] as const).map((q, i) => `<option value="${q}" ${q === settings.quality ? "selected" : ""}>${["低", "标准", "高"][i]}</option>`).join("")}</select></label></section>`;
    return;
  }
  if (mode === "guide") {
    overlay.innerHTML = guideScene(guideChapter);
    return;
  }
  if (mode === "lab") {
    overlay.innerHTML = `<section class="dialog guide"><div class="dialog-top"><h1>装备图鉴</h1>${btn("返回", "menu", "plain")}</div>
      <p>向对方水箱注水。浅水只为手动及蓄力水枪的备用弹夹缓慢蓄水；其他容器请到水源按 R。</p>
      ${Object.entries(WEAPONS)
        .map(
          ([id, w]) =>
            `<div class="guide-row guide-weapon"><img src="${equipmentImage(id as Weapon)}" alt=""><b style="--accent:#${w.color.toString(16)}">${w.name}</b><span>${w.role} · ${w.clips} × ${w.capacity} 水量</span></div>`,
        )
        .join("")}
      ${[...Object.values(GEAR), ...Object.values(GADGETS)]
        .map(
          (g) =>
            `<div class="guide-row"><b>${g.name}</b><span>${g.description}</span></div>`,
        )
        .join("")}
      <div class="controls-list">${[
        ["左摇杆", "移动"],
        ["右摇杆", "推出瞄准射击，蓄力水枪松手发射"],
        ["WASD", "移动"],
        ["鼠标", "瞄准 / 喷射"],
        ["水花爆发", "每轮最后 10 秒"],
        ["Space", "滑铲"],
        ["R", "换弹 / 水源装水"],
        ["E", "固定水管"],
        ["Q", "战术道具"],
        ["鼠标右键", "主动技能"],
        ["V", "训练场切换成员"],
        ["卡牌", "轮间购买，训练场按 B"],
        ["Q 道具", "锁定最近对手，水球无目标时可预瞄"],
        ["鼠标长按", "持续喷射 / 蓄力"],
        ["Tab", "双方数据"],
        ["Esc", "暂停"],
      ]
        .map(([k, v]) => hint(k, v))
        .join("")}</div>
      ${btn("前往训练场", "training", "primary")}</section>`;
    return;
  }
  if (!match) return;
  if (mode === "pause") {
    overlay.innerHTML = `<section class="dialog pause"><div class="dialog-top"><h1>${match.duel ? "单挑仍在进行" : "比赛暂停"}</h1></div>
      ${btn("继续", "resume", "primary")}${match.training ? btn("切换成员", "cycle-crew", "plain") + btn("试用装备", "training-shop", "plain") : ""}${btn("设置", "settings", "secondary")}${btn("返回主菜单", "menu", "plain")}</section>`;
    return;
  }
  if (match.duel) {
    const local = match.player.team;
    const result = match.winner === "draw" ? "平局" : match.winner === local ? "胜利" : "落败";
    overlay.innerHTML = `<section class="dialog result"><h1>${result}</h1>
      <p>使对手湿透出局次数</p>
      <p>你 ${match.scores[local]} · 好友 ${match.scores[1 - local]}</p>
      <div class="result-actions">${btn("再来一局", "duel-rematch", "primary")}${btn("主菜单", "menu", "secondary")}</div></section>`;
    return;
  }
  const a = match.player,
    s = a.stats,
    won = match.winner === 0;
  overlay.innerHTML = `<section class="dialog result"><div class="edition">水箱大战 · 对局结束</div>
    ${a.crew ? `<img class="result-portrait" src="${crewPortrait(a.crew)}" alt="">` : ""}
    <h1>${match.winner === "draw" ? "平局" : won ? "碧浪胜利！" : "珊瑚胜利！"}</h1>
    <div class="final-score"><span>${scoreText(match.scores[0])}</span><i>:</i><span>${scoreText(match.scores[1])}</span></div>
    <div class="stats">${[
      ["个人注水", Math.round(s.goal)],
      [
        "团队目标贡献",
        Math.round((100 * s.goal) / Math.max(1, match.scores[0])) + "%",
      ],
      ["使对手湿透出局", s.tags],
      ["助攻", s.assists],
      ["投放 / 加速辅助", s.support],
      ["命中水花", s.hits],
      ["消耗水量", Math.round(s.used)],
      ["主动补给", Math.round(s.refilled)],
    ]
      .map(([label, v]) => `<div><b>${v}</b><span>${label}</span></div>`)
      .join("")}</div>
    <div class="result-actions">${btn("重新比赛", "start", "primary")}${btn("主菜单", "menu", "secondary")}</div></section>`;
}

let clipKey = "";
let hitStreak = 0;
let hitAt = 0;
let hitKind = "";

function drawShop() {
  const stage = match!.shop;
  overlay.innerHTML = `<section class="deck" aria-labelledby="deck-title">
    <header><div><span class="edition">SOAKED! 装备补给</span>
    <h1 id="deck-title">第 ${stage.round} 轮购买</h1></div>
    <div class="deck-balance"><span id="deck-time"></span><strong id="deck-coins"></strong></div></header>
    <div class="deck-grid">${stage.cards.map((_, i) => `<button type="button" class="deck-card" data-action="offer" data-slot="${i}"></button>`).join("")}</div>
    <footer><span id="deck-note" aria-live="polite">选择一张卡牌购买</span><div class="deck-actions">${btn("全刷 · 1", "refresh", "secondary")}${btn("准备完成", "ready", "primary")}</div></footer>
  </section>`;
  stage.cards.forEach((_, i) => paintCard(i));
  paintShopClock();
}
const types = {
  weapon: "水枪装备",
  gear: "随身装备",
  gadget: "战术道具",
};
function paintCard(index: number, replacement = false) {
  if (!match) return;
  const card = overlay.querySelector<HTMLButtonElement>(
    `[data-slot="${index}"]`,
  )!;
  const o = match.shop.cards[index];
  if (replacement || !card.firstElementChild)
    card.innerHTML = o
      ? `<small>${types[o.type]}</small>
      <i class="card-icon" aria-hidden="true"><img src="${o.type === "weapon" ? equipmentImage(o.id as Weapon) : cardArt(o.id)}" alt=""></i>
      <strong>${o.name}</strong><span>${o.description}</span>
      <footer><b>◆ ${o.cost}</b><em></em></footer>`
      : "<strong>本轮商品已选完</strong>";
  const status = o ? unavailable(match.player, o) : "无商品";
  card.disabled = !!status || match.shop.phase !== "buy";
  const label = card.querySelector("em");
  if (label) label.textContent = status || "可购买";
  if (replacement && settings.dynamic)
    card.animate(
      [
        { transform: "rotateY(-28deg) translateY(5px)", opacity: 0.35 },
        { transform: "rotateY(0)", opacity: 1 },
      ],
      300,
    );
}
function paintShopClock() {
  const stage = match!.shop;
  const seconds = Math.ceil(Math.max(0, stage.remaining));
  write(
    "deck-time",
    stage.phase === "ready"
      ? `继续比赛 · ${seconds}`
      : `购买时间 · ${seconds}s`,
  );
  write("deck-coins", "◆ " + match!.player.coins);
  const refresh = overlay.querySelector<HTMLButtonElement>(
    '[data-action="refresh"]',
  )!;
  refresh.disabled = !stage.canRefresh || stage.phase !== "buy";
  refresh.textContent = stage.canRefresh ? "全刷 · 1" : "全刷 · 0";
}
function readyShop() {
  const stage = match!.shop;
  stage.ready();
  stage.cards.forEach((_, i) => paintCard(i));
  const ready = overlay.querySelector<HTMLButtonElement>(
    '[data-action="ready"]',
  )!;
  ready.disabled = true;
  write("deck-note", "即将返回比赛");
}
function setupHUD() {
  hud.innerHTML = `<span class="hud-brand" aria-hidden="true">SOAKED<i>!</i></span><header class="scoreboard"><div class="team aqua"><div><b><i aria-hidden="true">≋</i> 碧浪</b><strong id="score0"></strong></div><div class="meter"><i id="fill0"></i></div></div>
  <div class="timer"><strong id="clock"></strong><span id="match-type">水箱大战</span><small id="duel-hud-status"></small></div>
  <div class="team coral"><div><b>珊瑚 <i aria-hidden="true">✦</i></b><strong id="score1"></strong></div><div class="meter"><i id="fill1"></i></div></div></header>
  <section class="status match-vitals" aria-label="湿透与连击">
    <div class="hud-liquid"><div class="wet-label"><span><i aria-hidden="true">◒</i> 湿透值</span><b id="wet-value"></b></div>
    <div class="vitals-meter wet"><i id="wet-meter"></i></div></div>
    <div class="hud-combo"><div class="momentum-label"><i aria-hidden="true">ϟ</i><span id="momentum-status"></span><span id="momentum-value"></span></div>
    <div class="vitals-meter momentum"><i id="momentum-meter"></i></div></div>
  </section>
  <aside id="crew-hud" class="crew-hud match-skill">
    <div class="skill-dial"><img id="crew-hud-portrait" alt=""><i id="crew-hud-icon" aria-hidden="true"></i><strong id="crew-hud-seconds"></strong></div>
    <div class="skill-copy"><strong id="crew-hud-name"></strong><span id="crew-hud-state"></span><small id="crew-hud-passive" hidden></small>
      <div id="crew-hud-watch" class="hud-watch" hidden><i aria-hidden="true"></i><small id="crew-hud-watch-label"></small></div></div>
  </aside>
  <section class="kit match-kit" aria-label="水具与道具">
    <img id="hud-weapon-art" alt="" hidden>
    <div class="weapon-row"><b id="weapon"></b><span><strong id="water-count"></strong><small id="water-max"></small></span></div>
    <div id="clips" class="clips"></div><div class="kit-row"><span id="pack"></span><span id="gadget"></span></div>
  </section>
  <canvas id="map" class="minimap" width="225" height="144" aria-label="小地图"></canvas>
  <div class="tipbar" id="prompt"></div><div class="notice" id="notice"></div><div class="overlay-stats" id="tab-board" hidden></div>
  `;
}
const write = (id: string, value: string) => {
  const el = get(id);
  if (el && el.textContent !== value) el.textContent = value;
};
const fillMeter = (id: string, ratio: number) => {
  const el = get(id);
  const size = String(Math.round(ratio * 1000) / 1000);
  if (el.style.getPropertyValue("--fraction") !== size) el.style.setProperty("--fraction", size);
};
let steamHudUntil = 0;
const timeLabels = { return: "回场加速", refill: "装水加速", shoot: "喷射加速", charge: "蓄力加速", slide: "滑铲加速", run: "疾跑加速" };
const width = (id: string, n: number) => {
  const el = get(id);
  const size = n + "%";
  if (el.style.width !== size) el.style.width = size;
};
function paintHUD() {
  if (!match) return;
  if (!get("score0")) {
    setupHUD();
    hud.classList.toggle("duel-hud", match.duel);
    get("gadget").hidden = match.duel;
    get("touch-gadget").hidden = match.duel;
    if (match.duel) {
      hud.querySelectorAll(".scoreboard .team b").forEach((label, i) => {
        label.textContent = i === match!.player.team ? "你 · 击出" : "好友 · 击出";
      });
    }
  }
  const a = match.player,
    w = WEAPONS[a.weapon];
  if (match.duel) write("duel-hud-status", duelStatus());
  for (const i of [0, 1] as const) {
    write("score" + i, scoreText(match.scores[i]));
    width("fill" + i, pct(match.scores[i], R.target));
  }
  write("clock", match.training ? "∞" : timeText(match.remaining));
  write(
    "match-type",
    match.training
      ? "训练场"
      : match.duel ? "好友单挑" : `第 ${match.round} / ${R.rounds} 轮${match.surge ? " · 爆发" : ""}`,
  );
  get("clock").classList.toggle("urgent", match.surge);
  document.body.classList.toggle("surge", match.surge);
  document.body.classList.toggle(
    "burst-player",
    match.surge || (a.burstUntil > match.time && !a.skill.frost),
  );
  const duration = Math.max(0, a.burstUntil - match.time);
  const energy = duration ? duration / R.momentumDuration : a.momentum / R.momentumGoal;
  write("momentum-status", duration ? a.skill.frost ? "爆发受抑" : "连击爆发" : energy > 0.8 ? "即将爆发" : "连击能量");
  write("momentum-value", duration ? duration.toFixed(1) + "s" : "");
  get("momentum-meter").parentElement!.dataset.burst = duration ? "active" : "charge";
  fillMeter("momentum-meter", energy);
  const c = a.crew ? CREW[a.crew] : undefined;
  const skillHud = get("crew-hud");
  skillHud.hidden = !c;
  if (c) {
    const seconds = Math.max(0, a.skill.ready - match.time);
    const issue = match.skillProblem(a);
    skillHud.classList.toggle("skill-ready", !issue);
    const portrait = get<HTMLImageElement>("crew-hud-portrait");
    const url = crewPortrait(a.crew!);
    if (portrait.getAttribute("src") !== url) portrait.src = url;
    const color = "#" + c.color.toString(16).padStart(6, "0");
    if (skillHud.style.getPropertyValue("--crew-ink") !== color) skillHud.style.setProperty("--crew-ink", color);
    write("crew-hud-icon", c.icon);
    write("crew-hud-name", c.active);
    write("crew-hud-seconds", seconds ? String(Math.ceil(seconds)) : "");
    write("crew-hud-state", issue && issue !== "冷却中" ? issue : issue || (touchMode ? "技能键" : "右键 · 就绪"));
    fillMeter("crew-hud", 1 - Math.min(1, seconds / c.cooldown));
    const watch = a.clockwork;
    get("crew-hud-watch").hidden = !watch;
    if (watch) {
      const node = watch.node ? Math.max(0, watch.node.until - match.time) : 0;
      fillMeter("crew-hud-watch", watch.energy);
      const accelerated = watch.action ?? (watch.feedbackUntil > match.time ? watch.recent : undefined);
      const status = accelerated ? timeLabels[accelerated] : watch.energy === 1 ? "腕表就绪" : "腕表充能";
      write("crew-hud-watch-label", node ? `${status} · ${Math.ceil(node)}s` : status);
      get("crew-hud-watch").classList.toggle("charged", watch.energy === 1 || !!accelerated || node > 0);
    }
    const waterTime = Math.max(0, a.skill.waterReady - match.time);
    const passive = a.crew === "finn" ? finnSwimming(a, match.time) ? "≋ 水域疾游" : waterTime ? `≋ 冷却 ${Math.ceil(waterTime)}s` : "≋ 入水就绪" :
      a.crew === "pulse" && a.skill.shield ? "⬡ 护盾 " + Math.ceil(a.skill.shield) :
      a.crew === "rush" && a.skill.swift > match.time ? "➤ 逆浪疾行" :
      a.crew === "shadow" && shadowReady(a, match.time) ? "∞ 影返就绪" :
      a.crew === "shadow" && a.skill.veilUntil > match.time ? "◇ 隐身" :
      a.crew === "snowball" && !duration && a.momentum > 0 && Math.hypot(a.vx, a.vz) >= CREW.snowball.runSpeed ? "❄ 移动充能" :
      a.crew === "steam" && match.time < steamHudUntil ? "♨ 蒸汽循环" :
      a.skill.frost > 0 ? "❄ 冰霜" : "";
    const marker = get("crew-hud-passive");
    marker.hidden = !passive;
    if (passive) write("crew-hud-passive", passive);
    const frost =
      a.skill.frost > 0
        ? (((0.25 + a.skill.frost * 0.65) * settings.effects) / 100).toFixed(2)
        : "0";
    if (document.body.style.getPropertyValue("--frost") !== frost)
      document.body.style.setProperty("--frost", frost);
  }
  write("wet-value", Math.ceil(a.wet) + "%");
  fillMeter("wet-meter", a.wet / R.wetMax);
  get("wet-meter").parentElement!.dataset.wet = a.wet >= 80 ? "danger" : a.wet >= 60 ? "warning" : "fresh";
  write("weapon", a.hose >= 0 ? "固定水管" : w.name);
  const weaponArt = get<HTMLImageElement>("hud-weapon-art");
  weaponArt.hidden = a.hose >= 0;
  const art = equipmentImage(a.weapon);
  if (weaponArt.getAttribute("src") !== art) weaponArt.src = art;
  write(
    "water-count",
    match.surge
      ? "∞"
      : a.hose >= 0
        ? Math.ceil(a.hoseUntil - match.time) + "s"
        : a.swap > R.swapTime * 0.55
          ? String(Math.floor(a.swapFrom ?? a.clips[a.clip]))
          : String(Math.floor(a.clips[a.clip])),
  );
  write("water-max", match.surge || a.hose >= 0 ? "" : " / " + w.capacity);
  const key =
    a.hose + ":" + a.weapon +
    ":" +
    a.clip +
    ":" +
    a.clips.map((v) => pct(v, w.capacity)).join(",");
  if (clipKey !== key) {
    clipKey = key;
    get("clips").innerHTML =
      (a.hose >= 0 ? [] : a.clips)
        .map(
          (v, i) =>
            `<div class="clip ${a.weapon === "bucket" ? "clip-bucket" : ""} ${i === a.clip ? "active" : ""}" title="${a.weapon === "bucket" ? "储水桶" : "弹夹 " + (i + 1)} · ${Math.floor(v)}"><div class="clip-water" style="height:${pct(v, w.capacity)}%"></div></div>`,
        )
        .join("") + (a.hose < 0 && a.clips.length > 1 ? "<kbd>R</kbd>" : "");
  }
  write(
    "pack",
    a.gear.has("pack")
      ? "背包 " + Math.floor(a.pack) + " / " + R.packCapacity
      : "",
  );
  write(
    "gadget",
    { balloon: "●", soap: "◇", bubble: "○" }[a.gadget] + " Q ×" + a.uses,
  );
  get("gadget").title = GADGETS[a.gadget].name;
  const hose = match.nearbyHose(a);
  if (touchMode) {
    const hoseButton = get<HTMLButtonElement>("touch-hose");
    hoseButton.hidden =
      a.hose < 0 &&
      (hose < 0 || shallow(a) || match.hoseReady[hose] > match.time);
    const skill = get("touch-skill");
    const skillProblem = match.skillProblem(a);
    const cooldown = Math.ceil(a.skill.ready - match.time);
    skill.dataset.inactive = String(!!skillProblem);
    write("touch-skill-glyph", c?.icon ?? "✧");
    write("touch-skill-text", cooldown > 0 ? `${cooldown}s` : "技能");
    get("touch-gadget").dataset.inactive = String(!a.uses);
    write("touch-gadget-text", `道具 · ${a.uses}`);
  }
  const text = balloonAim
    ? touchMode
      ? "轻点场地投出 · 再按道具取消"
      : "左键投出 · Q 取消"
    : a.out
      ? "湿透出局 · " + Math.ceil(a.out) + " 秒后回场"
      : a.protectedUntil > match.time
        ? "复活保护 · " + (a.protectedUntil - match.time).toFixed(1) + "s"
        : a.fill
          ? "正在装水 " +
            pct(a.fillProgress, 1) +
            "%" +
            (touchMode ? "" : "　R 取消")
          : a.hose >= 0
            ? "固定水管 · 剩余 " +
              Math.ceil(a.hoseUntil - match.time) +
              " 秒" +
              (touchMode ? "" : "　E 放下")
            : hose >= 0 && !shallow(a) && match.hoseReady[hose] <= match.time
              ? touchMode
                ? "可使用固定水管"
                : "E 使用固定水管"
              : a.swap
                ? "正在换弹"
                : !match.surge && a.dry
                  ? touchMode
                    ? "储水不足 · 到水源补水"
                    : "储水不足 · 到水源按 R"
                  : dryAt(a) && a.wet > 0
                    ? "正在快速烘干"
                    : match.source(a)
                      ? touchMode
                        ? "可补水"
                        : "R 装水"
                      : shallow(a) && w.passive
                        ? "浅水区 · 备用弹夹自动蓄水"
                        : "";
  write("prompt", text);
  get("prompt").hidden = !text;
  const active = performance.now() < noticeUntil;
  get("notice").hidden = !active;
  if (active) write("notice", notice);
  const scores = get("tab-board");
  scores.hidden = !board;
  if (board && match.time >= boardAt) {
    boardAt = match.time + 0.24;
    scores.innerHTML = `<h2>双方数据</h2><table><thead><tr><th>队员</th><th>注水</th><th>出局</th><th>助攻</th><th>辅助</th></tr></thead><tbody>${match.actors.map((o) => `<tr style="color:${TEAMS[o.team].css}"><td>${o.name}</td><td>${Math.floor(o.stats.goal)}</td><td>${o.stats.tags}</td><td>${o.stats.assists}</td><td>${o.stats.support}</td></tr>`).join("")}</tbody></table>`;
  }
  if (match.time >= mapAt) {
    drawMap();
    mapAt = match.time + 0.1;
  }
}
let mapAt = 0,
  boardAt = 0;
let mapBackground: HTMLCanvasElement | undefined;
const mapScaleX = 105 / R.halfX;
const mapScaleZ = 66 / R.halfZ;
const mapX = (n: number) => 112.5 + n * mapScaleX;
const mapZ = (n: number) => 72 + n * mapScaleZ;
function drawMap() {
  if (!match) return;
  const context = get<HTMLCanvasElement>("map").getContext("2d");
  if (!context) return;
  const x = mapX,
    z = mapZ;
  context.clearRect(0, 0, 225, 144);
  mapBackground ??= paintMapBackground();
  context.drawImage(mapBackground, 0, 0);
  for (const a of match.actors) {
    if (a.out || (a.team !== match.player.team && shadowed(a, match.time)))
      continue;
    context.fillStyle = a.id === match.player.id ? "#fff5ac" : TEAMS[a.team].css;
    context.beginPath();
    context.arc(x(a.x), z(a.z), a.id === match.player.id ? 4 : 2.4, 0, Math.PI * 2);
    context.fill();
  }
}
function paintMapBackground() {
  const background = document.createElement("canvas");
  background.width = 225;
  background.height = 144;
  const context = background.getContext("2d")!;
  const x = mapX,
    z = mapZ;
  context.fillStyle = "#0b3049ef";
  context.fillRect(0, 0, 225, 144);
  context.fillStyle = "#248ca2";
  for (const p of POOLS) {
    context.beginPath();
    context.roundRect(
      x(p.x - p.w / 2),
      z(p.z - p.d / 2),
      p.w * mapScaleX,
      p.d * mapScaleZ,
      poolRadii(p).map((r) => r * Math.min(mapScaleX, mapScaleZ)),
    );
    context.fill();
  }
  for (const [i, p] of BASES.entries()) {
    context.fillStyle = TEAMS[i].css;
    context.fillRect(x(p.x) - 3, z(p.z) - 3, 6, 6);
  }
  for (const p of OBSTACLES) {
    if (p.kind !== "planter") continue;
    context.fillStyle = "#e4e0bf";
    context.beginPath();
    context.ellipse(
      x(p.x),
      z(p.z),
      p.r * mapScaleX,
      p.r * mapScaleZ,
      0,
      0,
      2 * Math.PI,
    );
    context.fill();
  }
  for (const [i, tank] of TANKS.entries()) {
    context.strokeStyle = TEAMS[i].css;
    context.lineWidth = 2;
    context.strokeRect(x(tank.x) - 5, z(tank.z) - 5, 10, 10);
  }
  context.fillStyle = "#f8ca70";
  for (const bridge of PROMENADES)
    context.fillRect(
      x(bridge.x - bridge.w / 2),
      z(bridge.z - bridge.d / 2),
      bridge.w * mapScaleX,
      bridge.d * mapScaleZ,
    );
  for (const zone of DRY_ZONES) {
    context.beginPath();
    context.arc(x(zone.x), z(zone.z), R.dryRadius * mapScaleZ, 0, 2 * Math.PI);
    context.fill();
  }
  context.fillStyle = "#dae8f2";
  for (const wall of WALLS)
    context.fillRect(
      x(wall.x - wall.w / 2),
      z(wall.z - wall.d / 2),
      Math.max(1.25, wall.w * mapScaleX),
      Math.max(1.25, wall.d * mapScaleZ),
    );
  return background;
}
function onEvent(e: Event) {
  if (!match) return;
  view?.event(e, match);
  sound.event(
    e,
    match.player,
    e.owner === undefined
      ? undefined
      : (match.actors[e.owner]?.crew ?? undefined),
  );
  if (e.owner === match.player.id && e.kind === "goal") {
    streak = performance.now() < streakUntil ? streak + 1 : 1;
    streakUntil = performance.now() + 1700;
    announce(
      streak > 1
        ? "连续注水 ×" + streak
        : "目标注水 +" + scoreText(e.value || 0),
      1.15,
    );
    hitUntil = performance.now() + 220;
    hitKind = "goal";
  }
  if (e.owner === match.player.id && e.kind === "hit") {
    const now = performance.now();
    hitStreak = now - hitAt < 780 ? hitStreak + 1 : 1;
    hitAt = now;
    hitUntil = now + 160;
    hitKind = hitStreak >= 3 ? "combo" : "hit";
  }
  if (e.owner === match.player.id && e.kind === "flag") {
    hitUntil = performance.now() + 420;
    hitKind = "flag";
    announce("对手湿透出局！", 1.15);
    flashAnimation?.cancel();
    flashAnimation = flash.animate(
      [{ opacity: (0.14 * settings.flash) / 100 }, { opacity: 0 }],
      {
        duration: 140,
        easing: "ease-out",
      },
    );
    momentumCue = performance.now() + 680;
  }
  if (e.target === match.player.id && e.kind === "hit")
    dropUntil =
      performance.now() + (match.player.gear.has("goggles") ? 215 : 650);
  if (e.target === match.player.id && e.kind === "stun") shockAt = match.time;
  if (e.owner === match.player.id && e.kind === "shadow-return")
    announce("影返 · 已复活", 1.4);
  if (e.owner === match.player.id && e.kind === "flag" && match.player.crew === "steam")
    steamHudUntil = match.time + 1.1;
  if (e.target === match.player.id && e.kind === "steam-heal" && e.value)
    announce("蒸汽恢复 −" + Math.round(e.value) + " 湿透", 1.05);
  if (e.owner === match.player.id && match.player.crew) {
    const c = CREW[match.player.crew];
    if (e.kind === "skill-" + match.player.crew) announce(c.active, 0.9);
    if (e.kind === "skill-refresh") announce("技能已刷新 · 右键", 1.15);
    if (e.kind === "shield") announce("超载护盾 +20", 1);
    if (e.kind === "shield-break") announce("护盾耗尽", 0.9);
    if (e.kind === "rush-swift") announce(c.passive, 0.7);
    if (e.kind === "finn-water") announce(c.passive, 1);
    if (e.kind === "time-arrive") announce("已回到时间节点", 1);
  }
  if (e.owner === match.player.id && e.kind === "fill-end") announce("补给完成");
  if (e.owner === match.player.id && e.kind === "empty") announce("水量不足 · 到水源按 R");
  if (e.kind === "surge")
    announce("最后 10 秒 · 无限水量 · 水箱得分 ×0.7", 2.25);
  if (e.kind === "momentum" && e.owner === match.player.id) {
    momentumCue = performance.now() + 480;
    announce("连击爆发！", 1.1);
  }
  if (e.kind === "finish") {
    resultAt = performance.now() + 1450;
    announce(
      match.duel ? (match.winner === "draw" ? "平局" : match.winner === match.player.team ? "胜利！" : "落败") : match.winner === 0
        ? "碧浪胜利！"
        : match.winner === 1
          ? "珊瑚胜利！"
          : "平局",
      1.5,
    );
  }
}

overlay.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(
    "button[data-action]",
  );
  if (!b) return;
  sound.init();
  if (b.dataset.action !== "offer")
    sound.menu(b.dataset.action === "crew-weapon" ? "move" : "select");
  switch (b.dataset.action) {
    case "refresh":
      if (mode === "shop" && match?.shop.refresh(match.player)) {
        match.shop.cards.forEach((_, i) => paintCard(i, true));
        write("deck-note", "三张卡牌已刷新");
        paintShopClock();
      }
      break;
    case "ready":
      if (mode === "shop") readyShop();
      break;
    case "offer": {
      if (!match || mode !== "shop") break;
      const slot = Number(b.dataset.slot);
      const name = match.shop.cards[slot]?.name;
      if (match.buyOffer(slot)) {
        sound.event(match.events.pop()!, match.player);
        write("deck-note", "已购买 · " + name);
        match.shop.cards.forEach((_, i) => paintCard(i, i === slot));
        paintShopClock();
      }
      break;
    }
    case "duel":
      duelNotice = "";
      go("duel");
      break;
    case "duel-create":
      connectDuel("create");
      break;
    case "duel-ready":
      if (duelLink) duelLink.send({ type: "ready", ready: !duelLink.seats[duelLink.seat]?.ready, loadout: duelLoadout });
      break;
    case "duel-rematch":
      duelLink?.send({ type: "rematch" });
      break;
    case "duel-leave":
      endDuel("");
      break;
    case "start":
      selectMember(false);
      break;
    case "training":
      selectMember(true);
      break;
    case "crew-back":
      mainMenu();
      break;
    case "crew-member":
      if (selected !== b.dataset.id) {
        selected = b.dataset.id as CrewId;
        switchLoadoutMember(overlay, selected, preloadLoadout);
      }
      break;
    case "crew-weapon":
      if (selectedWeapon === b.dataset.id) break;
      selectedWeapon = b.dataset.id as Weapon;
      for (const option of overlay.querySelectorAll(
        '[data-action="crew-weapon"]',
      ))
        option.setAttribute("aria-pressed", String(option === b));
      break;
    case "crew-confirm":
      void start(selectionTraining);
      break;
    case "menu":
      mainMenu();
      break;
    case "guide":
      guideChapter = 0;
      go("guide");
      break;
    case "guide-chapter":
      if (mode === "guide") {
        guideChapter = Number(b.dataset.id);
        paintOverlay();
        overlay.querySelector<HTMLButtonElement>('.guide-sidebar button[aria-pressed="true"]')?.focus();
      }
      break;
    case "lab":
      go("lab");
      break;
    case "settings":
      settingsBack = mode === "pause" ? "pause" : "menu";
      go("settings");
      break;
    case "back":
      go(settingsBack);
      break;
    case "cycle-crew":
      if (match?.training) {
        go("play");
        queueAction("KeyV");
      }
      break;
    case "training-shop":
      if (match?.training) {
        match.openShop();
        go("shop");
      }
      break;
    case "resume":
      go("play");
      break;
  }
});
overlay.addEventListener("pointerover", (e) => {
  const button = (e.target as HTMLElement).closest("button");
  if (
    button &&
    !(e.relatedTarget instanceof Node && button.contains(e.relatedTarget))
  )
    sound.menu("move");
});
overlay.addEventListener("input", (e) => {
  const input = e.target as HTMLInputElement,
    k = input.dataset.setting as keyof typeof settings | undefined;
  if (!k) return;
  if (k === "quality") {
    const q = input.value;
    if (q === "low" || q === "standard" || q === "high") settings.quality = q;
  } else if (
    k === "autoFill" ||
    k === "trails" ||
    k === "dynamic" ||
    k === "blur"
  )
    settings[k] = input.checked;
  else {
    settings[k] = Number(input.value);
    const o = input.parentElement?.querySelector("output");
    if (o) o.textContent = input.value + "%";
  }
  syncSettings();
  try {
    localStorage.setItem("soaked.settings", JSON.stringify(settings));
  } catch {
    /* optional */
  }
});
window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement && e.code !== "Escape") return;
  if (controlled.has(e.code) && (mode === "play" || e.code === "Escape"))
    e.preventDefault();
  if (e.repeat) return;
  if (e.code === "Escape") {
    if (mode === "play") go("pause");
    else if (mode === "pause") go("play");
    else if (mode === "settings") go(settingsBack);
    else if (mode === "guide" || mode === "lab" || mode === "duel" || mode === "crew" || mode === "loading")
      mainMenu();
    return;
  }
  if (mode !== "play") return;
  keys.add(e.code);
  queueAction(e.code);
});
function queueAction(code: string) {
  if (mode !== "play") return;
  if (code === "KeyV" && match?.training) {
    selected = CREW_IDS[(CREW_IDS.indexOf(selected) + 1) % CREW_IDS.length];
    match.selectCrew(selected);
    view?.replacePlayer(match);
    announce("训练场 · " + CREW[selected].name, 1);
    return;
  }
  if (code === "Skill" && match) {
    const problem = match.skillProblem(match.player);
    if (problem) announce(problem, 0.7);
  }
  if (code === "KeyB" && match?.training) {
    match.openShop();
    go("shop");
    return;
  }
  if (match?.duel && (code === "KeyQ" || code === "KeyE")) return;
  if (code === "KeyQ" && match && match.player.gadget !== "soap") {
    const a = match.player;
    if (a.uses && !a.out && !a.fill && a.hose < 0) {
      if (balloonAim) balloonAim = false;
      else {
        const lock = match.lockGadget(a);
        if (lock) {
          throwBalloon = { x: lock.x, z: lock.z };
          sound.menu("move");
        } else if (a.gadget === "balloon") balloonAim = true;
        else
          throwBalloon = touchMode
            ? touchAim(a, R.bubbleReach)
            : (view?.pick(mx, my, true) ?? aim);
      }
    }
    return;
  }
  if (code === "Tab") {
    if (match?.duel) return;
    board = true;
    paintHUD();
    return;
  }
  edges.add(code);
}
function touchAction(event: globalThis.Event) {
  if (mode !== "play") return;
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
    "[data-touch-action]",
  );
  if (!button) return;
  event.preventDefault();
  sound.init();
  const action = button.dataset.touchAction;
  if (action === "pause" && match?.winner === null) go("pause");
  else if (action) queueAction(action);
}
touchControls.addEventListener("pointerdown", (event) => {
  if (event.button === 0) touchAction(event);
});
touchControls.addEventListener("click", (event) => {
  if (event.detail === 0) touchAction(event);
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (e.code === "Tab") {
    board = false;
    if (mode === "play") paintHUD();
  }
});
window.addEventListener("blur", () => {
  if (mode === "play" && match?.winner === null && !match.duel) go("pause");
  else clearInput();
});
window.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  releaseMouse(e.buttons);
  mx = e.clientX;
  my = e.clientY;
});
window.addEventListener(
  "pointerdown",
  (event) => {
    if (event.pointerType === "touch" && !touchMode) {
      clearInput();
      updateTouchMode(true);
    }
  },
  { capture: true },
);
coarsePointer.addEventListener("change", (event) => {
  clearInput();
  updateTouchMode(event.matches);
});
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") {
    if (mode === "play" && balloonAim && pendingGroundTap === undefined)
      pendingGroundTap = e.pointerId;
    return;
  }
  if (touchMode) {
    clearInput();
    updateTouchMode(false);
  }
  if (e.pointerType !== "mouse" && e.button === 0) pressMouse(e);
});
function pressMouse(e: MouseEvent) {
  mx = e.clientX;
  my = e.clientY;
  if (mode !== "play") return;
  sound.init();
  if (balloonAim) {
    throwBalloon = view?.pick(e.clientX, e.clientY, true) ?? null;
    balloonAim = false;
    return;
  }
  pressed = true;
  fire = true;
}
// Mouse events report each changed button, including a right press while
// the pointer is already down on the left button.
canvas.addEventListener("mousedown", (e) => {
  if (mode !== "play" || touchMode) return;
  if (e.button === 0) {
    if (!fire) pressMouse(e);
    return;
  }
  if (e.button !== 2) return;
  releaseMouse(e.buttons);
  e.preventDefault();
  sound.init();
  mx = e.clientX;
  my = e.clientY;
  queueAction("Skill");
});
window.addEventListener("mouseup", (e) => {
  releaseMouse(e.button === 0 ? 0 : e.buttons);
});
function releaseMouse(buttons: number) {
  if (fire && !(buttons & 1)) {
    fire = false;
    released = true;
  }
}
window.addEventListener("pointerup", (e) => {
  if (e.pointerType === "touch") {
    if (e.pointerId === pendingGroundTap) {
      pendingGroundTap = undefined;
      if (mode === "play" && balloonAim) {
        throwBalloon = view?.pick(e.clientX, e.clientY, true) ?? null;
        balloonAim = false;
      }
    }
    return;
  }
  releaseMouse(e.buttons);
});
window.addEventListener("pointercancel", (event) => {
  if (pendingGroundTap === event.pointerId) pendingGroundTap = undefined;
  if (event.pointerType !== "touch") releaseMouse(0);
});
document.addEventListener("pointerout", (e) => {
  if (!e.relatedTarget && e.pointerType !== "touch") releaseMouse(0);
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (mode === "play" && match?.winner === null && !match.duel) go("pause");
  else clearInput();
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("resize", () => view?.resize());
function sample(): Input {
  const move = leftStick.value;
  const joystick = touchMode && !!(move.x || move.z);
  const input = {
    ...neutral,
    x: joystick ? move.x : Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
    z: joystick ? move.z : Number(keys.has("KeyS")) - Number(keys.has("KeyW")),
    aim: touchMode && match ? touchAim(match.player) : aim,
    gadgetAim: throwBalloon ?? undefined,
    fire: fire || touchFiring,
    autoFill: settings.autoFill,
    press: pressed || touchPressed,
    release: released || touchReleased,
    slide: edges.has("Space"),
    reload: edges.has("KeyR"),
    interact: edges.has("KeyE"),
    gadget: !!throwBalloon || edges.has("KeyQ"),
    skill: edges.has("Skill"),
  };
  edges.clear();
  touchPressed = touchReleased = false;
  throwBalloon = null;
  pressed = false;
  released = false;
  return input;
}
const FIXED_STEP = 1 / 60;
let last = performance.now(),
  acc = 0,
  hudAt = 0,
  reticleAt = 0,
  lastPaint = 0;
let framePending = false;
function scheduleFrame() {
  if (framePending || !match || !view) return;
  framePending = true;
  last = performance.now();
  requestAnimationFrame(tick);
}
const tick = (now: number) => {
  framePending = false;
  if (!match || !view) return;
  framePending = true;
  requestAnimationFrame(tick);
  const realElapsed = (now - last) / 1000;
  const elapsed = Math.min(0.5, realElapsed);
  last = now;
  if (mode === "countdown" && match) {
    if (!document.hidden) match.step(realElapsed, neutral);
    if (!match.countdown) {
      announce("开始！", 0.72);
      go("play");
      return;
    }
    write("countdown-number", String(Math.ceil(match.countdown)));
    if (match.countdown > R.matchCountdown - 1.12) view.needsRender = true;
  }
  const wasShopping = mode === "shop";
  if (wasShopping && match) {
    const was = match.shop.phase;
    match.shop.advance(realElapsed);
    if (match.shop.phase === "play") {
      match.player.charge = 0;
      announce(
        match.training ? "返回训练场" : `第 ${match.round} 轮 · 开始交锋`,
      );
      go("play");
    } else {
      if (was !== match.shop.phase) readyShop();
      paintShopClock();
    }
  }
  const playingDuel = !!duelSync && match.duel &&
    (mode === "play" || mode === "pause" || mode === "settings");
  if ((mode === "play" || playingDuel) && match) {
    if (!touchMode) aim = view.pick(mx, my);
    if (!playingDuel) {
      acc += wasShopping ? 0 : elapsed;
      while (acc >= FIXED_STEP) {
        match.step(FIXED_STEP, sample());
        acc -= FIXED_STEP;
        match.events.forEach(onEvent);
        if (match.shop.phase !== "play") {
          go("shop");
          break;
        }
      }
    }
    if (match.player.out || match.player.fill || match.player.hose >= 0)
      balloonAim = false;
    if (now >= hudAt) {
      paintHUD();
      hudAt = now + 72;
    }
    const shock =
      match.player.skill.stun > match.time && shockAt > 0
        ? ((0.42 + 0.58 * Math.exp(-(match.time - shockAt) * 7)) *
            settings.effects) /
          100
        : 0;
    const shockStyle = shockEdge.style;
    const strength = (Math.round(shock * 24) / 24).toFixed(2);
    if (shockStyle.getPropertyValue("--shock") !== strength)
      shockStyle.setProperty("--shock", strength);
    if (resultAt && now > resultAt) {
      resultAt = 0;
      go("result");
    }

    const feedback = now < hitUntil ? hitKind : "";
    if (reticle.dataset.feedback !== feedback)
      reticle.dataset.feedback = feedback;

    sound.charge(match.shop.phase === "play" ? match.player.charge : 0);
    const bubble = match.zones.some(
      (z) =>
        z.kind === "bubble" &&
        Math.hypot(z.x - match!.player.x, z.z - match!.player.z) <
          R.bubbleRadius,
    );
    drops.classList.toggle("success", now < momentumCue && now >= dropUntil);
    const dropOpacity =
      now < dropUntil
        ? String(
            (Math.min(1, (dropUntil - now) / 430) *
              (match.player.gear.has("goggles") ? 0.3 : 0.82) *
              settings.flash) /
              100,
          )
        : now < momentumCue
          ? String(
              (Math.min(1, (momentumCue - now) / 420) * settings.flash) / 100,
            )
          : bubble
            ? ".46"
            : "0";
    if (drops.style.opacity !== dropOpacity) drops.style.opacity = dropOpacity;
  } else {
    acc = 0;
    if (drops.style.opacity !== "0") drops.style.opacity = "0";
  }
  // A paused screen keeps its last frame unless an action or resize changes it.
  const paused =
    mode === "countdown" ||
    mode === "crew" ||
    mode === "pause" ||
    mode === "settings" ||
    mode === "result" ||
    mode === "shop";
  const blend = playingDuel ? duelSync!.blend(performance.now()) : acc / FIXED_STEP;
  if (!paused) view.updateQuality(realElapsed, now);
  if (view.needsRender || now < celebrationUntil || !paused) {
    const renderDt = Math.min(0.1, (now - lastPaint) / 1000);
    if (!paused || match.time === 0)
      view.prepareCamera(paused ? 0 : renderDt, match, blend);
    const aimPoint = touchMode ? touchAim(match.player) : view.pick(mx, my);
    if (!paused) {
      const cursor = touchMode ? view.aimScreen(aimPoint) : undefined;
      const position = `translate3d(${cursor?.x ?? mx}px,${cursor?.z ?? my}px,0)`;
      if (reticle.style.transform !== position)
        reticle.style.transform = position;
    }
    if (mode === "play" && now >= reticleAt) {
      const target = balloonAim ? undefined : match.aimTarget(match.player, aimPoint);
      reticle.classList.toggle("on-target", !!target);
      view.aimedAt = target?.id;
      reticleAt = now + 38;
    } else if (mode !== "play") view.aimedAt = undefined;
    const preview =
      balloonAim && !paused
        ? touchMode
          ? touchAim(match.player, 8)
          : view.pick(mx, my, true)
        : null;
    view.render(
      renderDt,
      match,
      paused,
      paused ? 1 : blend,
      preview,
      mode === "result",
      aimPoint,
      mode === "play" && (fire || touchFiring),
    );
    if (import.meta.env.DEV) animationInspector?.update();
    lastPaint = now;
  }
};
let animationInspector: ReturnType<typeof import("./animation-inspector.ts")["inspectAnimation"]> | undefined;
if (import.meta.env.DEV && new URLSearchParams(location.search).has("animation")) {
  void import("./animation-inspector.ts").then(({ inspectAnimation }) => {
    animationInspector = inspectAnimation(
      () => match?.training && mode === "play" ? view?.animationDebug : undefined,
      () => {
        if (!match?.training) return;
        const { x, z, hose, out, wet } = match.player;
        return { x, z, hose, out, wet };
      },
      (id) => {
        if (!match?.training || mode !== "play") return;
        match.selectCrew(id);
        view?.replacePlayer(match);
      },
      (enabled) => view?.debugHitRange(enabled),
      () => view?.debugScreen(),
      (visible) => view?.debugNozzle(visible),
      (command) => {
        if (!match?.training || mode !== "play") return;
        if (command === "fall") match.player.out = R.reset;
        else if (match.player.out) match.player.out = FIXED_STEP;
      },
    );
    animationInspector.update();
  });
}
mainMenu();
