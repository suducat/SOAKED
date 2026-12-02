import { skillBenefit, type GrowthLevel } from "./growth.ts";
import { DIFFICULTY, type Difficulty } from "./season.ts";
import { CREW, CREW_IDS, WEAPONS, type CrewId, type Weapon } from "./config.ts";
import { equipmentImage } from "./equipment-image.ts";
import { newLobbyArt, rosterArt, sceneArt } from "./scene-art.ts";
import "./front-scenes.css";
import { skillCopy } from "./skill-copy.ts";

const palette: Record<CrewId, [string, string]> = {
  steam: ["#ffa454", "#ffe298"],
  rush: ["#59f6d3", "#dbff75"],
  pulse: ["#70ceff", "#f2f9ff"],
  finn: ["#64deff", "#ffe55c"],
  snowball: ["#a5e9ff", "#e6d8ff"],
  shadow: ["#cf9bff", "#efe1ff"],
  overclock: ["#ffca52", "#fff1b4"],
};

const menuIcons = {
  duel: "↔",
  start: "▶", training: "⊕", guide: "▤", lab: "◈", settings: "⚙",
};
const logo = '<span class="front-logo" aria-label="SOAKED!">SOAKED<span>!</span></span>';
const selectionArt = new Map<CrewId, { image: HTMLImageElement; ready: Promise<void> }>();
const artwork = (id: "lobby" | CrewId) =>
  `<img class="front-art" data-scene="${id}" ${id === "lobby" && newLobbyArt ? "data-new-lobby" : ""} src="${sceneArt(id)}" decoding="async" alt="" width="1672" height="941" draggable="false">`;

export function lobbyScene(online = true) {
  const nav = (id: keyof typeof menuIcons, text: string) =>
    `<button type="button" class="${id === "start" ? "front-launch" : "front-link"}" data-action="${id}"><i aria-hidden="true">${menuIcons[id]}</i><span>${text}</span></button>`;
  return `<section class="front-screen front-lobby">
    <div class="front-artwork lobby-artwork" aria-hidden="true">${artwork("lobby")}</div>
    <div class="summer-drops" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="lobby-settings">${nav("settings", "设置")}</div>
    <main class="front-navigation">
      <h1>${logo}</h1>
      <p class="front-subtitle">水箱大战 4V4</p>
      <nav aria-label="游戏菜单">
        ${nav("start", "开始比赛")}
        ${online ? nav("duel", "好友联机") : ""}
        ${nav("training", "训练场")}
        ${nav("guide", "玩法向导")}
        ${nav("lab", "装备图鉴")}
      </nav>
    </main>
  </section>`;
}

export function difficultyScene(current: Difficulty) {
  return `<section class="front-screen front-difficulty" aria-labelledby="difficulty-title">
    <div class="front-artwork lobby-artwork" aria-hidden="true">${artwork("lobby")}</div>
    <header class="front-header">${logo}<h1 id="difficulty-title">选择 AI 难度</h1>
      <button type="button" class="front-link" data-action="menu">← 返回</button>
    </header>
    <div class="difficulty-deck" role="group" aria-label="难度">
      ${(Object.entries(DIFFICULTY) as [Difficulty, typeof DIFFICULTY[Difficulty]][]).map(([id, d], i) =>
        `<button type="button" class="difficulty-card" data-action="difficulty-choice" data-id="${id}" aria-pressed="${id === current}">
          <span class="difficulty-splash" aria-hidden="true">${["≈", "ϟ", "✷"][i]}</span>
          <strong>${d.name}</strong><b>${d.code}</b><span>${d.note}</span>
        </button>`).join("")}
    </div>
    <footer class="difficulty-footer">
      <button type="button" class="front-confirm" data-action="difficulty-confirm">继续选角 <i aria-hidden="true">↗</i></button>
    </footer>
  </section>`;
}

function skillDetails(id: CrewId) {
  const member = CREW[id];
  const growth = (track: "active" | "passive") => `<details class="skill-growth"><summary>等级数值</summary>
    ${([1, 2, 3] as GrowthLevel[]).map(l => `<span data-level="${l}"><b>LV.${l}</b> ${skillBenefit(id, track, l)}</span>`).join("")}</details>`;

  return `<div class="front-details-copy">
    <p class="front-callsign">${member.code}</p>
    <h2>${member.name}</h2>
    <p class="front-role">${member.role}</p>
    <dl class="front-skills">
      <div><dt><i aria-hidden="true">${member.icon}</i> ${member.active} <small>主动 · 右键</small></dt><dd>${skillCopy[id].active}${growth("active")}</dd></div>
      <div><dt><i aria-hidden="true">◇</i> ${member.passive} <small>被动</small></dt><dd>${skillCopy[id].passive}${growth("passive")}</dd></div>
    </dl>
  </div>`;
}

function memberTheme(id: CrewId) {
  const [accent, light] = palette[id];
  return `--crew-accent:${accent};--crew-light:${light}`;
}

export function loadoutScene(member: CrewId, weapon: Weapon, training: boolean) {
  return `<section class="front-screen front-loadout" aria-labelledby="crew-title" data-member="${member}" style="${memberTheme(member)}">
    <div class="front-artwork" aria-hidden="true">${artwork(member)}</div>
    <header class="front-header">${logo}<h1 id="crew-title">成员与装备</h1>
      <button type="button" class="front-link" data-action="crew-back">← 返回</button>
    </header>
    <nav class="front-roster" aria-label="选择成员" style="--roster-count:${CREW_IDS.length}">
      ${CREW_IDS.map((id) => `<button type="button" data-action="crew-member" data-id="${id}" aria-pressed="${id === member}" style="${memberTheme(id)}">
        <span class="front-roster-art"><img src="${rosterArt(id)}" width="176" height="322" alt=""></span>
        <span class="front-roster-copy"><i aria-hidden="true">${CREW[id].icon}</i><strong>${CREW[id].name}</strong><small>${CREW[id].code}</small></span>
      </button>`).join("")}
    </nav>
    <section class="front-details" aria-label="角色技能" aria-live="polite">${skillDetails(member)}</section>
    <footer class="front-loadout-footer">
      ${training ? `<fieldset class="front-weapons"><legend>训练水具</legend>
        ${Object.entries(WEAPONS).map(([id, spec]) => `<button type="button" data-action="crew-weapon" data-id="${id}" aria-pressed="${id === weapon}">
          <img src="${equipmentImage(id as Weapon)}" alt=""><span>${spec.name}</span>
        </button>`).join("")}
      </fieldset>` : `<p class="front-starter"><img src="${equipmentImage("manual")}" alt=""> 免费起始水具 · ${WEAPONS.manual.name}</p>`}
      <button type="button" class="front-confirm" data-action="crew-confirm">${training ? "进入训练场" : "确认出战"} <i aria-hidden="true">↗</i></button>
    </footer>
  </section>`;
}

const artLimit = 4;
type SelectionArt = { image: HTMLImageElement; ready: Promise<void> };
let artworkQueue: Promise<unknown> = Promise.resolve();

function rememberArtwork(id: CrewId, image: HTMLImageElement): SelectionArt {
  image.decoding = "async";
  const ready = image.decode();
  const artwork = { image, ready };
  selectionArt.set(id, artwork);
  while (selectionArt.size > artLimit) selectionArt.delete(selectionArt.keys().next().value!);
  void ready.catch(() => {
    if (selectionArt.get(id) === artwork) selectionArt.delete(id);
  });
  return artwork;
}

function selectionImage(id: CrewId) {
  const cached = selectionArt.get(id);
  if (cached) {
    selectionArt.delete(id);
    selectionArt.set(id, cached);
    return cached;
  }
  const image = new Image(1672, 941);
  image.alt = "";
  image.draggable = false;
  image.className = "front-art";
  image.dataset.scene = id;
  image.src = sceneArt(id);
  return rememberArtwork(id, image);
}

export function preloadSelectionArtwork(overlay: HTMLElement, id: CrewId) {
  const screen = overlay.querySelector<HTMLElement>(".front-loadout");
  const initial = screen?.querySelector<HTMLImageElement>(".front-art");
  if (!screen || !initial) return;
  if (!selectionArt.has(id)) rememberArtwork(id, initial);
  const prepare = () => {
    if (!screen.isConnected || screen.dataset.requestedMember) return;
    const nearby = CREW_IDS[(CREW_IDS.indexOf(id) + 1) % CREW_IDS.length];
    artworkQueue = artworkQueue.then(() => {
      if (screen.isConnected && !screen.dataset.requestedMember)
        return selectionImage(nearby).ready.catch(() => {});
    });
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(prepare);
  else setTimeout(prepare, 200);
}

export function switchLoadoutMember(overlay: HTMLElement, id: CrewId) {
  const screen = overlay.querySelector<HTMLElement>(".front-loadout");
  if (!screen) return;
  screen.dataset.requestedMember = id;
  for (const option of screen.querySelectorAll<HTMLButtonElement>("[data-action=crew-member]"))
    option.setAttribute("aria-pressed", String(option.dataset.id === id));
  const [accent, light] = palette[id];
  screen.style.setProperty("--crew-accent", accent);
  screen.style.setProperty("--crew-light", light);
  screen.dataset.member = id;
  screen.querySelector(".front-details")!.innerHTML = skillDetails(id);

  const scene = screen.querySelector<HTMLElement>(".front-artwork")!;
  const current = () => screen.isConnected && screen.dataset.requestedMember === id;
  artworkQueue = artworkQueue.then(async () => {
    if (!current() || scene.firstElementChild?.getAttribute("data-scene") === id) return;
    const art = selectionImage(id);
    try { await art.ready; } catch { return; }
    if (!current()) return;
    art.image.getAnimations().forEach(animation => animation.cancel());
    scene.replaceChildren(art.image);
    if (document.body.dataset.dynamic === "true" && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      art.image.animate([{ opacity: .8 }, { opacity: 1 }], { duration: 125, easing: "ease-out" });
  });
}
