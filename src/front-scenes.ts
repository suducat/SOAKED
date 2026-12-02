import { skillBenefit, type GrowthLevel } from "./growth.ts";
import { DIFFICULTY, type Difficulty } from "./season.ts";
import { CREW, CREW_IDS, WEAPONS, type CrewId, type Weapon } from "./config.ts";
import { equipmentImage } from "./equipment-image.ts";
import { newLobbyArt, rosterArt, sceneArt } from "./scene-art.ts";
import "./front-scenes.css";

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
  `<img class="front-art" data-scene="${id}" ${id === "lobby" && newLobbyArt ? "data-new-lobby" : ""} src="${sceneArt(id)}" alt="" width="1672" height="941" draggable="false">`;

export function lobbyScene(online = true) {
  const nav = (id: keyof typeof menuIcons, text: string) =>
    `<button type="button" class="${id === "start" ? "front-launch" : "front-link"}" data-action="${id}"><i aria-hidden="true">${menuIcons[id]}</i><span>${text}</span></button>`;
  return `<section class="front-screen front-lobby">
    <div class="front-artwork lobby-artwork" aria-hidden="true">${artwork("lobby")}</div>
    <div class="lobby-settings">${nav("settings", "设置")}</div>
    <main class="front-navigation">
      <h1>${logo}</h1>
      <p class="front-subtitle">水箱大战 4V4</p>
      <nav aria-label="游戏菜单">
        ${nav("start", "开始比赛")}
        ${online ? nav("duel", "好友单挑") : ""}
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
      <div><dt><i aria-hidden="true">${member.icon}</i> ${member.active} <small>主动 · 右键</small></dt><dd>${member.detail}${growth("active")}</dd></div>
      <div><dt><i aria-hidden="true">◇</i> ${member.passive} <small>被动</small></dt><dd>${member.trait}${growth("passive")}</dd></div>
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

export function switchLoadoutMember(overlay: HTMLElement, id: CrewId) {
  const screen = overlay.querySelector<HTMLElement>(".front-loadout");
  if (!screen) return;
  screen.dataset.requestedMember = id;
  const confirm = screen.querySelector<HTMLButtonElement>("[data-action=crew-confirm]")!;
  confirm.disabled = true;

  const scene = screen.querySelector<HTMLElement>(".front-artwork")!;
  if (scene.lastElementChild?.getAttribute("data-scene") === id) {
    confirm.disabled = false;
    return;
  }
  let art = selectionArt.get(id);
  if (!art) {
    const image = new Image(1672, 941);
    image.alt = "";
    image.draggable = false;
    image.className = "front-art";
    image.dataset.scene = id;
    image.src = sceneArt(id);
    const ready = image.decode();
    art = { image, ready };
    selectionArt.set(id, art);
  }
  const { image: next, ready } = art;
  const complete = () => {
    if (!screen.isConnected || screen.dataset.requestedMember !== id) return;
    confirm.disabled = false;
    for (const option of screen.querySelectorAll<HTMLButtonElement>("[data-action=crew-member]"))
      option.setAttribute("aria-pressed", String(option.dataset.id === id));
    const [accent, light] = palette[id];
    screen.style.setProperty("--crew-accent", accent);
    screen.style.setProperty("--crew-light", light);
    screen.dataset.member = id;
    screen.querySelector(".front-details")!.innerHTML = skillDetails(id);
    if (scene.lastElementChild?.getAttribute("data-scene") === id) return;
    while (scene.children.length > 1) {
      // A quick A → B → A may already have this exact element in the DOM.
      const oldest = scene.firstElementChild!;
      oldest.remove();
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scene.replaceChildren(next);
      return;
    }
    const prior = scene.lastElementChild;
    scene.append(next);
    const reveal = next.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 185,
      easing: "ease-out",
    });
    void reveal.finished.then(() => {
      if (scene.lastElementChild === next) prior?.remove();
    }, () => {});
  };
  void ready.then(complete, () => {
    if (!screen.isConnected || screen.dataset.requestedMember !== id) return;
    selectionArt.delete(id);
    screen.dataset.requestedMember = screen.dataset.member;
    confirm.disabled = false;
  });
}
