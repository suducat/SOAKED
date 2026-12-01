import { CREW, CREW_IDS, ECONOMY, GADGETS, GEAR, GEAR_IDS, RULES as R, TEAMS, WEAPONS, gearBenefit, type Gadget, type Gear, type Weapon } from "./config.ts";
import { cardArt } from "./card-art.ts";
import { equipmentImage } from "./equipment-image.ts";
import { resultArt, sceneArt, scenePortrait } from "./scene-art.ts";
import { gearLevel } from "./shop.ts";
import { HIGHLIGHTS, type Highlight } from "./highlights.ts";
import type { Match } from "./game.ts";
import "./competition-ui.css";

const button = (text: string, action: string, value?: string, active?: boolean) =>
  `<button type="button" data-action="${action}"${value === undefined ? "" : ` data-id="${value}"`}${active === undefined ? "" : ` aria-pressed="${active}"`}>${text}</button>`;
const coin = (amount: number) => amount ? `${amount} 水花币` : "免费";
const points = (value: number) => String(Math.round(value * 100) / 100);
const categories = { weapon: "水具", gear: "成长装备", gadget: "战术道具" };
export type Category = keyof typeof categories;
const weapons = Object.keys(WEAPONS) as Weapon[];
const gadgets = Object.keys(GADGETS) as Gadget[];
const ids = { weapon: weapons, gear: GEAR_IDS, gadget: gadgets };
const equipmentNames = { ...WEAPONS, ...GEAR, ...GADGETS };
const weaponNotes: Record<Weapon, string> = {
  manual: "可单点或长按。有多个弹夹，浅水中备用弹夹会缓慢回水。",
  electric: "按住持续快速喷射，换弹频率低。需在水源主动补给。",
  charge: "按住蓄力，松手释放。蓄力影响水束强度及射程，满蓄可以释放持续水束。",
  bucket: "近距离扇形泼洒，可同时命中多个目标。需在水源主动补给。",
};
const gadgetNotes: Record<Gadget, string> = {
  balloon: `爆开半径 ${R.balloonRadius}，基础湿透 ${R.balloonWet}。有目标时锁定最近的对手。`,
  soap: `双方踏中即加速，场地道具持续 ${R.soapDuration} 秒。`,
  bubble: `投放半径 ${R.bubbleRadius} 的泡泡云，持续 ${R.bubbleDuration} 秒，干扰附近视野。`,
};

export function labScene(category: Category, selection: string) {
  const entries: readonly string[] = ids[category];
  const id = entries.includes(selection) ? selection : entries[0];
  const item = equipmentNames[id as keyof typeof equipmentNames];
  const art = category === "weapon" || id === "coat" || id === "goggles" ? equipmentImage(id as Weapon | "coat" | "goggles") : cardArt(id);
  let details: string;
  if (category === "weapon") {
    const weapon = WEAPONS[id as Weapon];
    details = `<p>${weapon.role}</p><dl class="lab-specs">
      <div><dt>解锁价格</dt><dd>${coin(weapon.cost)}</dd></div>
      <div><dt>储水容量</dt><dd>${weapon.capacity} / ${weapon.capacity * weapon.clips} 总载水</dd></div>
      <div><dt>备用弹夹</dt><dd>${weapon.clips - 1} 个</dd></div>
      <div><dt>基础湿透</dt><dd>${weapon.wet} / 次</dd></div>
      <div><dt>基础注水</dt><dd>${weapon.score} / 次</dd></div>
      <div><dt>喷射特性</dt><dd>间隔 ${weapon.interval}s · 基础射程 ${weapon.reach}</dd></div>
      <div><dt>补给</dt><dd>水源主动补水 · ${weapon.fill} 水量/秒</dd></div>
    </dl><p>${weaponNotes[id as Weapon]}</p>`;
  } else if (category === "gear") {
    const gear = id as Gear;
    details = `<p>${GEAR[gear].description}。表中为当前等级的总收益。</p><ol class="lab-levels">${GEAR[gear].prices.map((price, i) =>
      `<li data-level="${i + 1}"><b>LV. ${i + 1}</b><span>${gearBenefit(gear, i + 1)}</span><strong>${coin(price)}</strong></li>`).join("")}</ol>`;
  } else {
    const gadget = id as Gadget;
    details = `<p>${GADGETS[gadget].description}。</p><p>${gadgetNotes[gadget]}</p><p>${coin(GADGETS[gadget].cost)} · ${GADGETS[gadget].uses} 次 · 消耗品</p>`;
  }
  return `<section class="splash-panel lab" aria-labelledby="lab-title">
    <header><h1 id="lab-title">SPLASH LAB <small>装备图鉴</small></h1>${button("返回主页", "menu")}</header>
    <nav class="splash-tabs" aria-label="装备类别">${Object.entries(categories).map(([key, name]) => button(name, "lab-category", key, key === category)).join("")}</nav>
    <div class="lab-grid"><nav class="splash-list" aria-label="${categories[category]}">${entries.map(key =>
      button(equipmentNames[key as keyof typeof equipmentNames].name, "lab-item", key, id === key)).join("")}</nav>
      <div class="lab-art"><img src="${art}" alt="${item.name}"></div>
      <article><h2>${item.name}</h2>${details}
      ${button("前往训练场试用", "lab-train", category === "weapon" ? id : "")}</article>
    </div>
  </section>`;
}

const guideChapters = ["基础操作", "水箱大战", "湿透与爆发", "成员技能", "水花币与商店", "高光与团队贡献"];
const guides = ["rush", "pulse", "steam", "finn", "overclock", "snowball"] as const;
const guideCards = (entries: [string, string, string][]) => `<div class="guide-cards">${entries.map(([icon, name, text]) =>
  `<article><i aria-hidden="true">${icon}</i><h3>${name}</h3><p>${text}</p></article>`).join("")}</div>`;
export function guideScene(chapter: number) {
  const body = [
    () => guideCards([
      ["➜", "移动", "WASD 或触屏左摇杆。"], ["⊕", "瞄准与射击", "鼠标瞄准，左键喷射。触屏推右摇杆瞄准并开火。"],
      ["≋", "滑铲", "Space 或滑铲按钮，沿移动方向快速滑行。"], ["✧", "技能", "鼠标右键或技能按钮。注意冷却。"],
      ["◒", "补给", "R 换弹，在水源按 R 装水。靠近固定水管按 E。"], ["◇", "战术道具", "Q 使用当前道具。附近无锁定目标时，水球可以先预瞄。"],
    ]),
    () => guideCards([
      ["◒", "冲向对方水箱", "把水射进对方水箱，为全队累积注水分。被干扰时可留队友守住己方水箱。"],
      ["⚑", "三轮定胜负", `4 对 4，每轮 ${R.roundTime} 秒。三轮累计分高的一方获胜，同分为平局。`],
      ["ϟ", "轮末水花爆发", `每轮最后 ${R.surgeTime} 秒双方加速、无限水量，注水分为平时的 ${R.surgeTankFactor * 100}%。`],
    ]),
    () => guideCards([
      ["◒", "湿透恢复", `离开水域并脱战约 ${R.recoveryDelay} 秒后自动恢复，烘干区恢复更快。`],
      ["⚑", "出局与回场", `湿透达到 ${R.wetMax} 后出局，通常 ${R.reset} 秒回场。幻影和超载的技能可改变回场时机。`],
      ["ϟ", "连击爆发", "连续命中能积攒连击能量。充满后短时提高移速和喷射节奏。"],
    ]),
    () => `<div class="guide-crew">${CREW_IDS.map(id => {
      const member = CREW[id];
      return `<article><b>${member.icon} ${member.name}</b><p><strong>${member.active}</strong> · ${member.detail}</p><p><strong>${member.passive}</strong> · ${member.trait}</p></article>`;
    }).join("")}</div>`,
    () => guideCards([
      ["◆", "获取水花币", `起始 ${ECONOMY.startCoins} 币，出局对手 +${ECONOMY.knockout}，每累计 ${ECONOMY.tankPerCoin} 点注水 +1。高光另有奖励。被对手击倒时转移余额的 10%，向下取整，最多 ${ECONOMY.transferCap} 币。`],
      ["▤", "随机三卡", "轮间从三张随机牌买水具、战术道具或下一级成长装备。购买替换当前卡槽，每轮可免费全刷一次。"],
      ["◇", "基地武器台", `靠近己方武器台按 F 或触屏按钮，切换已解锁水具。换枪保留储水，切换共享 ${ECONOMY.weaponCooldown} 秒冷却。`],
    ]),
    () => guideCards([
      ["⚑", "个人战绩", "K 是使对手出局数，D 是自身出局数，A 是助攻数，TANK 是有效注水量。按 Tab 查看双方数据。"],
      ["◒", "团队贡献", "注水给全队加分。防守时优先阻止刚刚攻击过己方水箱的对手。"],
      ["✦", "高光播报", "快速连击、注水、反超和有效助攻会触发英文播报，并奖励水花币。一次事件只展示优先级最高的高光。"],
    ]),
  ][chapter]();
  return `<section class="splash-panel guide-scene" aria-labelledby="guide-title">
    <header><h1 id="guide-title">GUIDE <small>玩法向导</small></h1>${button("返回主页", "menu")}</header>
    <div class="guide-grid"><nav class="splash-list" aria-label="章节">${guideChapters.map((title, index) =>
      button(title, "guide-chapter", String(index), chapter === index)).join("")}</nav>
    <section><h2>${guideChapters[chapter]} <img src="${scenePortrait(guides[chapter])}" alt=""></h2>${body}</section></div>
    <footer>${chapter > 0 ? button("← 上一章", "guide-chapter", String(chapter - 1)) : ""}${chapter < guideChapters.length - 1 ? button("下一章 →", "guide-chapter", String(chapter + 1)) : button("前往训练场", "training")}</footer>
  </section>`;
}

export function weaponStationScene(match: Match) {
  const a = match.player;
  const cooldown = Math.max(0, Math.ceil(a.weaponReady - match.time));
  return `<section class="splash-panel station-panel" aria-labelledby="station-title">
    <header><h1 id="station-title">武器台</h1>${button("返回比赛", "resume")}</header>
    <p>${cooldown ? `共享冷却 · ${cooldown} 秒（比赛时间）` : "免费切换已解锁的水具，保留原有储水。"}</p>
    <div class="station-weapons">${weapons.map(id => {
      const owned = match.weaponUnlocked(a, id);
      const current = id === a.weapon;
      return `<button type="button" data-action="weapon-switch" data-id="${id}" ${cooldown || !owned || current ? "disabled" : ""}>
        <img src="${equipmentImage(id)}" alt=""><strong>${WEAPONS[id].name}</strong><small>${current ? "使用中" : owned ? "已解锁" : "未解锁"}</small></button>`;
    }).join("")}</div>
  </section>`;
}

export function resultScene(match: Match) {
  const a = match.player;
  const stats = a.stats;
  const won = match.winner === a.team;
  const outcome = match.winner === "draw" ? "DRAW" : won ? "VICTORY" : "DEFEAT";
  const art = a.crew && (match.winner === "draw" ? sceneArt(a.crew) : resultArt(a.crew, won));
  const contribution = match.scores[a.team] ? Math.round(100 * stats.goal / match.scores[a.team]) : 0;
  const moments = (Object.keys(stats.highlights) as Highlight[]).sort((left, right) => HIGHLIGHTS[right].priority - HIGHLIGHTS[left].priority).slice(0, 3);
  return `<section class="splash-panel final-panel" data-outcome="${outcome}" ${art ? "data-art" : ""} aria-labelledby="result-title">
    ${art ? `<div class="final-art"><img src="${art}" alt="${CREW[a.crew!].name} · ${outcome}"></div>` : ""}
    <div class="final-summary">
      <h1 id="result-title">${outcome}</h1>
      <div class="splash-score">${match.scores.map((score, i) => `<span data-team="${i}"><small>${TEAMS[i].name}</small><b>${points(score)}</b></span>`).join("<i>:</i>")}</div>
      <dl class="splash-result-stats">
        <div><dt>K / D / A</dt><dd>${stats.tags} / ${stats.deaths} / ${stats.assists}</dd></div>
        <div><dt>有效注水 · 团队占比</dt><dd>${points(stats.goal)} · ${contribution}%</dd></div>
        <div><dt>最高连续出局</dt><dd>${stats.bestStreak}</dd></div>
        <div><dt>获得 / 消耗水花币</dt><dd>${stats.earned} / ${stats.spent}</dd></div>
      </dl>
      <p><strong>${WEAPONS[a.weapon].name}</strong> ${GEAR_IDS.filter(id => gearLevel(a, id)).map(id => `<span class="result-gear" data-level="${gearLevel(a, id)}">${GEAR[id].name} LV.${gearLevel(a, id)}</span>`).join(" ")}</p>
      <div class="result-moments" aria-label="代表性高光">${moments.map(key => `<b>${HIGHLIGHTS[key].title} ×${stats.highlights[key]}</b>`).join("")}</div>
      <footer>${button("再来一局", "start")}${button("团队数据", "team-board")}${button("返回主页", "menu")}</footer>
    </div>
  </section>`;
}
