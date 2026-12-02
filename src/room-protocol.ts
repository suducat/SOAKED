import type { Team } from "./config.ts";
import type { Event, Loadout, RoomActor } from "./game.ts";
import type { Difficulty } from "./season.ts";

export type RoomMode = "team" | "duel";
export type RoomPhase = "lobby" | "loading" | "playing" | "finished";
export type Member = {
  id: string;
  nickname: string;
  team: Team;
  slot: number;
  ready: boolean;
  connected: boolean;
  loadout: Loadout;
};
export type Lobby = {
  host: string;
  mode: RoomMode;
  difficulty: Difficulty;
  phase: RoomPhase;
  capacity: number;
  members: Member[];
};
export type RoomSetup = {
  game: string;
  mode: RoomMode;
  difficulty: Difficulty;
  players: (RoomActor & { member: string })[];
};
export type Signal = { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit };
export type RoomMessage =
  | { type: "welcome"; code: string; id: string; token: string }
  | { type: "lobby"; lobby: Lobby }
  | { type: "prepare"; setup: RoomSetup }
  | { type: "start"; game: string }
  | { type: "ended"; reason: string }
  | { type: "pong"; sent: number }
  | { type: "signal"; from: string; signal: Signal }
  | { type: "relay"; from: string; packet: string };

export const MAX_ROOM_MESSAGE = 240_000;
export const ROOM_CAPACITY = 8;
export const RECONNECT_MS = 90_000;
export const ROOM_STEP = 1 / 60;
export const inputEdges = ["press", "release", "slide", "reload", "interact", "skill", "gadget"] as const;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function nicknameValue(value: unknown) {
  if (typeof value !== "string" || value.length > 180) return;
  const name = value.normalize("NFC").trim();
  if (/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(name)) return;
  const visible = [...segmenter.segment(name)].filter(({ segment }) => /[^\p{White_Space}\p{Cf}\p{M}]/u.test(segment));
  if (!visible.length || [...segmenter.segment(name)].length > 12) return;
  return name;
}

export const escapeText = (name: string) => name.replace(/[&<>"']/g, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export type ShopAction =
  | { action: "buy"; slot: number; offer: string }
  | { action: "refresh" | "ready" }
  | { action: "weapon"; weapon: string };

export function importantEvent(event: Event) {
  return event.kind.startsWith("supply-") || ["highlight", "finish", "surge", "flag", "return", "shadow-return", "time-rewind", "skill-rush", "purchase"].includes(event.kind);
}
