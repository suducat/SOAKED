import { CREW, CREW_IDS, TEAMS, WEAPONS, type Team } from "./config.ts";
import { DIFFICULTY } from "./season.ts";
import { escapeText } from "./room-protocol.ts";
import { scenePortrait } from "./scene-art.ts";
import { roomAvailable, type RoomLink } from "./room-link.ts";
import "./room-ui.css";

const button = (label: string, action: string, extra = "", style = "secondary") =>
  `<button type="button" class="${style}" data-action="${action}" ${extra}>${label}</button>`;
const options = (values: [string, string][], current: string) =>
  values.map(([id, label]) => `<option value="${id}"${id === current ? " selected" : ""}>${label}</option>`).join("");

export function roomScene(link: RoomLink | undefined, name: string, code: string) {
  const lobby = link?.lobby;
  const me = link?.me;
  const disabled = link ? "disabled" : "";
  const heading = `<div class="dialog-top"><h1>好友联机</h1>${button("返回主页", "menu", "", "plain")}</div>
    <p id="duel-status" role="status"></p><p id="duel-notice" role="status"></p>`;
  const nickname = `<label>昵称 <input id="room-nickname" value="${escapeText(me?.nickname ?? name)}" maxlength="180" autocomplete="nickname" required placeholder="1～12 个可见字符"></label>`;
  if (!lobby || !me) return `<section class="dialog friend-room room-entry">${heading}${roomAvailable ?
    `<form id="duel-join" novalidate>${nickname}
    <label>六位房间码 <input id="duel-code" value="${code}" inputmode="numeric" autocomplete="off" maxlength="32" ${disabled}></label>
    <div class="room-actions"><button type="submit" ${disabled}>加入房间</button>
    ${link ? button("取消", "duel-leave", "", "plain") : button("创建房间", "duel-create", "", "primary")}</div></form>` : ""}</section>`;

  const canConfigure = lobby.phase === "lobby";
  const startable = lobby.members.every(p => p.connected && p.ready) && (lobby.mode === "team" || lobby.members.length === 2);
  const duelAvailable = lobby.members.length <= 2 &&
    lobby.members.filter(p => p.team === 0).length <= 1 && lobby.members.filter(p => p.team === 1).length <= 1;
  const teams = ([0, 1] as Team[]).map(team => `<section class="room-team" data-team="${team}">
    <h2>${TEAMS[team].name} <small>${team === 0 ? "AQUA" : "CORAL"}</small></h2><ol>
    ${Array.from({ length: 4 }, (_, slot) => {
      const player = lobby.members.find(p => p.team === team && p.slot === slot);
      if (!player) {
        if (lobby.mode === "duel" && slot > 0) return `<li class="closed-slot">—</li>`;
        const label = lobby.mode === "team" ? "AI 补位" : "等待玩家";
        return `<li class="open-slot">${button(label, "room-seat", `data-team="${team}" data-slot="${slot}" ${canConfigure ? "" : "disabled"}`, "plain")}</li>`;
      }
      return `<li class="room-member"><img src="${scenePortrait(player.loadout.crew)}" alt="${CREW[player.loadout.crew].name}">
        <div><b dir="auto">${escapeText(player.nickname)}</b><small>${player.id === lobby.host ? "房主 · " : ""}${player.ready ? "已准备" : "未准备"} · ${player.connected ? "已连接" : "等待重连"}</small></div>
        ${link.host && player.id !== me.id && canConfigure ? button("移除", "room-kick", `data-id="${player.id}"`, "plain") : ""}
      </li>`;
    }).join("")}</ol></section>`).join("");
  const mode = lobby.mode === "team" ? "TEAM BATTLE" : "DUEL";
  return `<section class="dialog friend-room">${heading}
    <header class="room-meta"><strong>${link.code}</strong>${button("复制", "duel-copy", "", "plain")}
      <b>${mode} · ${lobby.members.filter(p => p.connected).length}/${lobby.capacity}</b></header>
    <div class="room-teams">${teams}</div>
    <fieldset class="room-profile" ${canConfigure ? "" : "disabled"}>
      ${nickname}
      <label>角色 <select id="duel-crew">${options(CREW_IDS.map(id => [id, CREW[id].name]), me.loadout.crew)}</select></label>
      ${lobby.mode === "duel" ? `<label>水具 <select id="duel-weapon">${options(Object.entries(WEAPONS).map(([id, w]) => [id, w.name]), me.loadout.weapon)}</select></label>` : ""}
      ${link.host ? `<label>模式 <select id="room-mode"><option value="team" ${lobby.mode === "team" ? "selected" : ""}>TEAM BATTLE</option><option value="duel" ${lobby.mode === "duel" ? "selected" : ""} ${duelAvailable ? "" : "disabled"}>DUEL</option></select></label>
      <label>AI 难度 <select id="room-difficulty">${options(Object.entries(DIFFICULTY).map(([id, d]) => [id, d.name]), lobby.difficulty)}</select></label>` : ""}
    </fieldset>
    <footer class="room-actions">
      ${button(me.ready ? "取消准备" : "准备", "duel-ready", canConfigure ? "" : "disabled", "secondary")}
      ${link.host ? button("开始比赛", "room-start", canConfigure && startable ? "" : "disabled", "primary") : ""}
      ${button("离开房间", "duel-leave", "", "plain")}</footer></section>`;
}
