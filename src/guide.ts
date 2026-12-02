import { CREW, CREW_IDS, RULES as R } from "./config.ts";
import { rosterArt, scenePortrait } from "./scene-art.ts";
import move from "../assets/guide/move.webp";
import aim from "../assets/guide/aim.webp";
import slide from "../assets/guide/slide.webp";
import refill from "../assets/guide/refill.webp";
import skill from "../assets/guide/skill.webp";
import tanks from "../assets/guide/tanks.webp";

const chapters = [
  ["基础目标", "⊕", "和队友配合。有人守住己方水箱，其他人就能放心推进。"],
  ["基础操作", "✥", "滑铲适合快速换位。空弹夹时，先找个安全位置补水。"],
  ["湿透与爆发", "◒", "湿透值较高时先拉开距离，找机会烘干或恢复。"],
  ["角色与技能", "✧", "在训练场可以自由换角色，试出适合自己的技能组合。"],
  ["水花币与装备", "◆", "查看卡牌价格和装备效果，再决定要买什么。"],
  ["对局与战绩", "✦", "注水、助攻和守住水箱都能帮队伍赢下比赛。"],
] as const;

type Card = [icon: string, title: string, copy: string, image?: string];
const cards = (items: Card[]) => `<div class="guide-cards">${items.map(([icon, title, copy, image]) =>
  `<article>${image ? `<img src="${image}" alt="">` : `<i aria-hidden="true">${icon}</i>`}<h3>${title}</h3><p>${copy}</p></article>`,
).join("")}</div>`;

const lessons = [
  () => `<section class="guide-objective">
    <div><h3>⚑ 游戏目标</h3><p>把水射进对方水箱，为全队累积注水分。三轮累计分高的一方获胜，同分为平局。</p>
    <ol class="guide-rounds">${Array.from({ length: R.rounds }, (_, index) =>
      `<li>第 ${index + 1} 轮 <b>${R.roundTime} 秒</b></li>`,
    ).join("")}</ol></div><img src="${tanks}" alt="碧浪队和珊瑚队的水箱"></section>
    <h3 class="guide-section-title">核心机制</h3>
    ${cards([
      ["◒", "喷射与湿透", "对手被喷中会增加湿透值。"],
      ["⚑", "湿透与回场", "湿透值达到上限会出局，稍后返回比赛。"],
      ["ϟ", "轮末爆发", `每轮最后 ${R.surgeTime} 秒双方加速且水量不限，注水分为平时的 ${R.surgeTankFactor * 100}%。`],
    ])}`,
  () => cards([
    ["➜", "移动", "WASD 或触屏左摇杆。", move],
    ["⊕", "瞄准与射击", "鼠标瞄准，左键喷射。触屏推右摇杆瞄准开火。", aim],
    ["≋", "滑铲", "Space 或滑铲按钮，沿移动方向快速滑行。", slide],
    ["◒", "补给", "R 换弹或在水源装水。4V4 中靠近固定水管按 E。", refill],
    ["✧", "技能", "鼠标右键或技能按钮。注意冷却。", skill],
    ["◇", "战术道具", "Q 使用当前道具。没有锁定目标时，可以先瞄准再投水球。"],
  ]),
  () => cards([
    ["◒", "湿透恢复", `离开水域并脱战约 ${R.recoveryDelay} 秒后自动恢复，烘干区恢复更快。`],
    ["⚑", "出局与回场", `湿透达到 ${R.wetMax} 后出局，通常 ${R.reset} 秒回场。幻影的被动和超载的腕表可改变回场时机。`],
    ["ϟ", "连击爆发", "连续命中能积攒连击能量。充满后短时提高移速和喷射节奏。"],
  ]),
  () => `<div class="guide-crew">${CREW_IDS.map((id) => {
    const member = CREW[id];
    return `<article><header><img src="${scenePortrait(id)}" alt=""><b>${member.name}</b></header>
      <p><strong>${member.active}</strong> · ${member.detail}</p><p><strong>${member.passive}</strong> · ${member.trait}</p></article>`;
  }).join("")}</div>`,
  () => cards([
    ["◆", "获取水花币", `起始 ${R.startCoins} 币，击出对手奖励 ${R.resetCoins} 币。被对手击出时转移余额的 4%，向下取整，最多 4 币。`],
    ["▤", "随机三卡", "轮间可购买水具、装备或道具。买下一张牌后会补入新牌，每轮可以免费刷新一次。"],
    ["◒", "背包储水", `背包额外提供 ${R.packCapacity} 储水容量。装水越多，负重越明显。`],
  ]),
  () => cards([
    ["⚑", "个人战绩", "按 Tab 查看双方注水、击出、助攻和辅助数据。"],
    ["◒", "团队贡献", "注水给全队加分，也可以保护己方水箱或支援队友。"],
    ["↔", "好友单挑", "创建房间并分享六位码。120 秒后，击出对手次数更多的一方获胜，同分为平局。"],
  ]),
];

export function guideScene(chapter: number) {
  const [title, , tip] = chapters[chapter];
  const tab = (label: string, index: number) =>
    `<button data-action="guide-chapter" data-id="${index}" aria-pressed="${index === chapter}">${label}</button>`;
  return `<div class="guide-scene" aria-labelledby="guide-title">
    <aside class="guide-sidebar">
      <h1 id="guide-title"><span>SOAKED!</span><small>玩法向导</small></h1>
      <nav aria-label="章节">${chapters.map(([name, icon], index) =>
        tab(`<i aria-hidden="true">${icon}</i><small>0${index + 1}</small> ${name}`, index),
      ).join("")}</nav>
      <button data-action="menu">← 返回主页</button>
    </aside>
    <figure class="guide-coach"><img src="${rosterArt("overclock")}" alt="超载"><figcaption>${tip}</figcaption></figure>
    <section class="guide-lesson" aria-labelledby="lesson-title">
      <header><span aria-hidden="true">0${chapter + 1}</span><h2 id="lesson-title">${title}</h2></header>
      <div class="guide-lesson-body">${lessons[chapter]()}</div>
      <footer><div>${chapter > 0 ? tab("← 上一章", chapter - 1) : ""}</div>
      <span aria-label="章节进度">${chapter + 1} / ${chapters.length}</span>
      ${chapter + 1 < chapters.length ? tab("下一章 →", chapter + 1) : '<button data-action="training">前往训练场 →</button>'}</footer>
    </section>
  </div>`;
}
