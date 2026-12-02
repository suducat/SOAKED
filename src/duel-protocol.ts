import { CREW_IDS, WEAPONS } from "./config.ts";
import type { Actor, Beam, Event, Input, Loadout, Shot, Zone } from "./game.ts";
import type { Team } from "./config.ts";

export const SYNC_INTERVAL = 50;
export const ROOM_CODE = /^[0-9]{6}$/;
export function parseRoomCode(value: string) {
  const code = value.normalize("NFKC").replace(/[\s-]+/g, "");
  return ROOM_CODE.test(code) ? code : undefined;
}

export const INPUT_EDGES = ["press", "release", "slide", "reload", "interact", "skill"] as const;

export function validLoadout(value: unknown): value is Loadout {
  if (!value || typeof value !== "object") return false;
  const { crew, weapon } = value as Loadout;
  return CREW_IDS.includes(crew) && typeof weapon === "string" && Object.hasOwn(WEAPONS, weapon);
}

export function validInput(value: unknown): value is Input {
  if (!value || typeof value !== "object") return false;
  const input = value as Input;
  return [input.x, input.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) &&
    !!input.aim && [input.aim.x, input.aim.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 256) &&
    ["fire", ...INPUT_EDGES.filter((key) => key !== "skill")].every((key) =>
      typeof input[key as keyof Input] === "boolean",
    ) && (input.skill === undefined || typeof input.skill === "boolean") &&
    (input.autoFill === undefined || typeof input.autoFill === "boolean");
}

export type RoomSeat = { ready: boolean; loadout: Loadout };
type DuelActor = Omit<Actor, "gear" | "contributions" | "ownedWeapons" | "storedWater" | "skillLevels" |
  "weaponLevels" | "resistance" | "aiAt" | "aiTarget" | "navAt" | "navGoal" | "navPoint" |
  "seenTarget" | "seenAt" | "aimAt" | "aimAngle" | "name" | "crew" | "team" | "weapon">;

export type DuelSnapshot = {
  time: number;
  remaining: number;
  scores: [number, number];
  winner: Team | "draw" | null;
  actors: DuelActor[];
  shots: Shot[];
  beams: Beam[];
  zones: Zone[];
  events: Event[];
};

export type ServerMessage =
  | { type: "welcome"; seat: Team; code: string }
  | { type: "lobby"; seats: [RoomSeat | null, RoomSeat | null] }
  | { type: "prepare"; loadouts: [Loadout, Loadout] }
  | { type: "start" }
  | { type: "pong"; sent: number }
  | { type: "input"; input: Input }
  | { type: "snapshot"; state: DuelSnapshot }
  | { type: "ended" };
