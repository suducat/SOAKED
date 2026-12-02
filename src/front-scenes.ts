import { CREW, CREW_IDS, WEAPONS, type CrewId, type Weapon } from "./config.ts";
import { equipmentImage } from "./equipment-image.ts";
import { rosterArt, sceneArt } from "./scene-art.ts";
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

const logo = '<span class="front-logo" aria-label="SOAKED!">SOAKED<span>!</span></span>';
const selectionArt = new Map<CrewId, { image: HTMLImageElement; ready: Promise<void> }>();
const artwork = (id: "lobby" | CrewId) =>
  `<img class="front-art" data-scene="${id}" src="${sceneArt(id)}" alt="" width="1672" height="941" draggable="false">`;

export function lobbyScene(online = true) {
  return `<section class="front-screen front-lobby">
    <div class="front-artwork" aria-hidden="true">${artwork("lobby")}</div>
    <main class="front-navigation">
      <h1>${logo}</h1>
      <p class="front-subtitle">水花小队 <span aria-hidden="true">/</span> 水箱大战</p>
      <nav aria-label="游戏菜单">
        <button type="button" class="front-launch" data-action="start"><i aria-hidden="true">▶</i> 开始比赛</button>
        ${online ? `<button type="button" class="front-link" data-action="duel"><i aria-hidden="true">↔</i> 好友单挑</button>` : ""}
        <button type="button" class="front-link" data-action="training"><i aria-hidden="true">✦</i> 训练场</button>
        <button type="button" class="front-link" data-action="guide"><i aria-hidden="true">▤</i> 装备图鉴</button>
        <button type="button" class="front-link" data-action="settings"><i aria-hidden="true">⚙</i> 设置</button>
      </nav>
    </main>
    <footer class="front-controls"><span>4 对 4</span><span class="desktop-hint">WASD 移动 · 鼠标瞄准</span><span class="touch-hint">左摇杆移动 · 右摇杆瞄准射击</span></footer>
  </section>`;
}

function skillDetails(id: CrewId) {
  const member = CREW[id];
  return `<div class="front-details-copy">
    <p class="front-callsign">${member.code}</p>
    <h2>${member.name}</h2>
    <p class="front-role">${member.role}</p>
    <dl class="front-skills">
      <div><dt><i aria-hidden="true">${member.icon}</i> ${member.active} <small>主动 · 右键</small></dt><dd>${member.detail}</dd></div>
      <div><dt><i aria-hidden="true">◇</i> ${member.passive} <small>被动</small></dt><dd>${member.trait}</dd></div>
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
      <fieldset class="front-weapons"><legend>初始武器</legend>
        ${Object.entries(WEAPONS).map(([id, spec]) => `<button type="button" data-action="crew-weapon" data-id="${id}" aria-pressed="${id === weapon}">
          <img src="${equipmentImage(id as Weapon)}" alt=""><span>${spec.name}</span>
        </button>`).join("")}
      </fieldset>
      <button type="button" class="front-confirm" data-action="crew-confirm">${training ? "进入训练场" : "确认出战"} <i aria-hidden="true">↗</i></button>
    </footer>
  </section>`;
}

export function switchLoadoutMember(overlay: HTMLElement, id: CrewId, onReady: () => void) {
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
    if (scene.lastElementChild?.getAttribute("data-scene") === id) {
      onReady();
      return;
    }
    while (scene.children.length > 1) {
      // A quick A → B → A may already have this exact element in the DOM.
      const oldest = scene.firstElementChild!;
      oldest.remove();
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scene.replaceChildren(next);
      onReady();
      return;
    }
    const prior = scene.lastElementChild;
    scene.append(next);
    onReady();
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
