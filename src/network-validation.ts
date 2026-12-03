import { CREW_IDS, WEAPONS } from "./config.ts";
import type { Input, Loadout } from "./game.ts";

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
    (input.aimAngle === undefined || Number.isFinite(input.aimAngle) && Math.abs(input.aimAngle) <= Math.PI) &&
    ["fire", ...INPUT_EDGES.filter((key) => key !== "skill")].every((key) =>
      typeof input[key as keyof Input] === "boolean",
    ) && (input.skill === undefined || typeof input.skill === "boolean") &&
    (input.autoFill === undefined || typeof input.autoFill === "boolean");
}

