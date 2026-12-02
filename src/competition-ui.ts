import { SKILL_PRICES, WEAPON_PRICES, skillBenefit, skillLevel, weaponBenefit, weaponLevel, type GrowthLevel } from "./growth.ts";
import { CREW, CREW_IDS, ECONOMY, GADGETS, GEAR, GEAR_IDS, RULES as R, TEAMS, WEAPONS, gearBenefit, type Gadget, type Gear, type Weapon } from "./config.ts";
import { cardArt } from "./card-art.ts";
import { equipmentImage } from "./equipment-image.ts";
import { resultArt, rosterArt, sceneArt, scenePortrait } from "./scene-art.ts";
import { gearLevel } from "./shop.ts";
import { HIGHLIGHTS, type Highlight } from "./highlights.ts";
import type { Match } from "./game.ts";
import moveArt from "../assets/guide/move.webp?url";
import aimArt from "../assets/guide/aim.webp?url";
import slideArt from "../assets/guide/slide.webp?url";
import skillArt from "../assets/guide/skill.webp?url";
import refillArt from "../assets/guide/refill.webp?url";
import tanksArt from "../assets/guide/tanks.webp?url";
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
    </dl><p>${weaponNotes[id as Weapon]}</p><ol class="lab-levels">${([1, 2, 3] as GrowthLevel[]).map(level =>
      `<li data-level="${level}"><b>LV. ${level}</b><span>${weaponBenefit(id as Weapon, level)}</span><strong>${level === 1 ? "初始" : coin(WEAPON_PRICES[level - 2])}</strong></li>`).join("")}</ol>`;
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

const guideChapters = [
  { title: "基础目标", icon: "⊕", tip: "和队友配合。每轮第 25 秒出现中央补给箱，最后打破的一队每人得 8 币，最后命中额外得 6 币。" },
  { title: "基础操作", icon: "✥", tip: "滑铲适合快速换位。空弹夹时，先找个安全位置补水。" },
  { title: "湿透与爆发", icon: "◒", tip: "湿透值较高时先拉开距离，找机会烘干或恢复。" },
  { title: "角色与技能", icon: "✧", tip: "在训练场可以自由换角色，试出适合自己的技能组合。" },
  { title: "水花币与装备", icon: "◆", tip: "查看卡牌价格和下一等级的效果，再决定要不要升级。" },
  { title: "高光与战绩", icon: "✦", tip: "注水、助攻和守住水箱都能帮队伍赢下比赛。" },
];
const guideCards = (entries: [string, string, string, string?][]) =>
  `<div class="guide-cards">${entries.map(([icon, name, text, illustration]) =>
    `<article>${illustration ? `<img src="${illustration}" alt="">` : `<i aria-hidden="true">${icon}</i>`}
      <h3>${name}</h3><p>${text}</p></article>`).join("")}</div>`;

export function guideScene(chapter: number) {
  const current = guideChapters[chapter];
  const body = [
    () => `<section class="guide-objective">
      <div><h3>⚑ 游戏目标</h3><p>把水射进对方水箱，为全队累积注水分。三轮累计分高的一方获胜，同分为平局。个人连续注水累计达到 60 / 120 后，效率降至 40% / 15%。停注 5 秒后开始恢复。</p>
      <ol class="guide-rounds">${Array.from({ length: R.rounds }, (_, round) => `<li>第 ${round + 1} 轮 <b>${R.roundTime} 秒</b></li>`).join("")}</ol></div>
      <img src="${tanksArt}" alt="碧浪队和珊瑚队的水箱"></section>
      <h3 class="guide-section-title">核心机制</h3>
      ${guideCards([
        ["◒", "喷射与湿透", "对手被喷中会增加湿透值。"], ["⚑", "湿透与回场", "湿透值达到上限会出局，稍后返回比赛。"],
        ["ϟ", "轮末爆发", `每轮最后 ${R.surgeTime} 秒双方加速且水量不限，注水分为平时的 ${R.surgeTankFactor * 100}%。`],
      ])}`,
    () => guideCards([
      ["➜", "移动", "WASD 或触屏左摇杆。", moveArt],
      ["⊕", "瞄准与射击", "鼠标瞄准，左键喷射。触屏推右摇杆瞄准开火。", aimArt],
      ["≋", "滑铲", "Space 或滑铲按钮，沿移动方向快速滑行。", slideArt],
      ["◒", "补给", "R 换弹或在水源装水。靠近固定水管按 E。", refillArt],
      ["✧", "技能", "鼠标右键或技能按钮。注意冷却。", skillArt],
      ["◇", "战术道具", "Q 使用当前道具。没有锁定目标时，可以先瞄准再投水球。", cardArt("balloon")],
    ]),
    () => guideCards([
      ["◒", "湿透恢复", `离开水域并脱战约 ${R.recoveryDelay} 秒后自动恢复，烘干区恢复更快。`],
      ["⚑", "出局与回场", `湿透达到 ${R.wetMax} 后出局，通常 ${R.reset} 秒回场。幻影和超载的技能可改变回场时机。`],
      ["ϟ", "连击爆发", "连续命中能积攒连击能量。充满后短时提高移速和喷射节奏。"],
    ]),
    () => `<div class="guide-crew">${CREW_IDS.map(id => {
      const member = CREW[id];
      return `<article><header><img src="${scenePortrait(id)}" alt=""><b>${member.name}</b></header>
        <p><strong>${member.active}</strong> · ${member.detail}</p><p><strong>${member.passive}</strong> · ${member.trait}</p>
        <details class="skill-growth"><summary>等级数值</summary>
          ${([1, 2, 3] as GrowthLevel[]).map(level =>
            `<span data-level="${level}"><b>LV.${level}</b> 主动 ${skillBenefit(id, "active", level)}<br>被动 ${skillBenefit(id, "passive", level)}</span>`).join("")}
        </details></article>`;
    }).join("")}</div>`,
    () => `<div class="guide-coins">
      ${(["coat", "pack", "goggles"] as const).map(gear => {
        const art = gear === "pack" ? cardArt(gear) : equipmentImage(gear);
        return `<article><img src="${art}" alt=""><h3>${GEAR[gear].name}</h3><p>首购 ◆${GEAR[gear].prices[0]}</p></article>`;
      }).join("")}
      </div>${guideCards([
        ["◆", "获取水花币", `起始 ${ECONOMY.startCoins} 币，出局对手 +${ECONOMY.knockout}，每累计 ${ECONOMY.tankPerCoin} 点注水 +1。高光另有奖励。被对手击倒时转移余额的 ${ECONOMY.transferRate * 100}%，向下取整，最多 ${ECONOMY.transferCap} 币。`],
        ["▤", "随机三卡", "角色成长、水具成长及随机商品各占一个位置。买下卡牌后该卡槽会补入新卡，每轮可免费全刷一次。"],
        ["✧", "技能与水具升级", `主动和被动各花 ${SKILL_PRICES[0]} / ${SKILL_PRICES[1]} 币升级。每把已解锁水具各花 ${WEAPON_PRICES[0]} / ${WEAPON_PRICES[1]} 币升级。`],
        ["◇", "基地武器台", `靠近己方武器台按 F 或触屏按钮，免费切换已解锁水具。换枪保留储水，共享 ${ECONOMY.weaponCooldown} 秒冷却。`],
      ])}`,
    () => guideCards([
      ["⚑", "个人战绩", "K 是使对手出局数，D 是自身出局数，A 是助攻数，TANK 是有效注水量。按 Tab 查看双方数据。"],
      ["◒", "团队贡献", "注水给全队加分。防守时优先阻止刚刚攻击过己方水箱的对手。"],
      ["✦", "高光播报", "快速连击、注水、反超和有效助攻会触发英文播报，并奖励水花币。一次事件只展示优先级最高的高光。"],
    ]),
  ][chapter]();
  return `<div class="guide-scene" aria-labelledby="guide-title">
    <aside class="guide-sidebar">
      <h1 id="guide-title"><span>SOAKED!</span><small>玩法向导</small></h1>
      <nav aria-label="章节">${guideChapters.map(({title, icon}, index) =>
        button(`<i aria-hidden="true">${icon}</i><small>0${index + 1}</small> ${title}`, "guide-chapter", String(index), chapter === index)).join("")}</nav>
      ${button("← 返回主页", "menu")}
    </aside>
    <figure class="guide-coach">
      <img src="${rosterArt("overclock")}" alt="超载">
      <figcaption>${current.tip}</figcaption>
    </figure>
    <section class="guide-lesson" aria-labelledby="lesson-title">
      <header><span aria-hidden="true">0${chapter + 1}</span><h2 id="lesson-title">${current.title}</h2></header>
      <div class="guide-lesson-body">${body}</div>
      <footer><div>${chapter > 0 ? button("← 上一章", "guide-chapter", String(chapter - 1)) : ""}</div>
        <span aria-label="章节进度">${chapter + 1} / ${guideChapters.length}</span>
        ${chapter < guideChapters.length - 1 ? button("下一章 →", "guide-chapter", String(chapter + 1)) : button("前往训练场 →", "training")}</footer>
    </section>
  </div>`;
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
        <img src="${equipmentImage(id)}" alt=""><strong>${WEAPONS[id].name}</strong><small>${current ? "使用中" : owned ? "已解锁" : "未解锁"}${owned ? ` · LV.${weaponLevel(a, id)}` : ""}</small></button>`;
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
  return `<section class="final-panel" data-outcome="${outcome}" aria-labelledby="result-title">
    <div class="final-stage">
      <div class="final-brand">SOAKED<span>!</span><small>水箱大战</small></div>
      ${art ? `<img class="final-artwork" src="${art}" alt="">` : ""}
      <h1 id="result-title">${outcome}</h1>
    </div>
    <div class="final-summary">
      <header class="result-scoreboard">
        <h2>比赛结果</h2>
        <div class="splash-score">${match.scores.map((score, i) => `<span data-team="${i}"><small>${TEAMS[i].name}</small><b>${points(score)}</b></span>`).join("<i>:</i>")}</div>
      </header>
      <section class="result-profile" aria-label="个人战绩">
        <div class="result-member">${a.crew ? `<img src="${scenePortrait(a.crew)}" alt=""><strong>${CREW[a.crew].name}</strong>` : "<strong>个人战绩</strong>"}</div>
        <div class="result-performance"><dl class="result-kda">
          <div><dt>K</dt><dd>${stats.tags}</dd></div><div><dt>D</dt><dd>${stats.deaths}</dd></div>
          <div><dt>A</dt><dd>${stats.assists}</dd></div><div><dt>注水</dt><dd>${points(stats.goal)}</dd></div>
        </dl><label class="result-contribution"><span>团队注水 ${contribution}%</span>
          <meter min="0" max="100" value="${contribution}">${contribution}%</meter></label></div>
      </section>
      <section class="result-moments" aria-labelledby="result-highlights">
        <h2 id="result-highlights">✦ HIGHLIGHTS <small>高光时刻</small></h2>
        ${moments.length ? `<div>${moments.map(key => `<span class="highlight-sticker" data-highlight="${key}"><b>${HIGHLIGHTS[key].title}</b><small>×${stats.highlights[key]}</small></span>`).join("")}</div>` : "<p>本局没有触发高光</p>"}
      </section>
      <dl class="splash-result-stats">
        <div><dt>最高连续出局</dt><dd>${stats.bestStreak}</dd></div>
        <div><dt>获得 / 消耗水花币</dt><dd>${stats.earned} / ${stats.spent}</dd></div>
      </dl>
      <p class="result-loadout">${weapons.filter(id => a.ownedWeapons.has(id)).map(id =>
        `<strong data-level="${weaponLevel(a, id)}">${WEAPONS[id].name} LV.${weaponLevel(a, id)}</strong>`).join(" ")}
        ${a.crew ? `<span class="result-gear" data-level="${skillLevel(a, a.crew, "active")}">主动 LV.${skillLevel(a, a.crew, "active")}</span>
          <span class="result-gear" data-level="${skillLevel(a, a.crew, "passive")}">被动 LV.${skillLevel(a, a.crew, "passive")}</span>` : ""} ${GEAR_IDS.filter(id => gearLevel(a, id)).map(id => `<span class="result-gear" data-level="${gearLevel(a, id)}">${GEAR[id].name} LV.${gearLevel(a, id)}</span>`).join(" ")}</p>
      <footer>${button("团队数据", "team-board")}${match.online ? button("返回房间", "duel-rematch") : button("再来一局", "start")}${button("返回主页", "menu")}</footer>
    </div>
  </section>`;
}
