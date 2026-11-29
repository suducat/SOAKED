import type { CrewId } from "./config.ts";

const urls = import.meta.glob<string>("../assets/characters/*/*.webp", {
  query: "?url",
  eager: true,
  import: "default",
});
export function crewImage(
  id: CrewId,
  file:
    | "portrait"
    | "poses"
    | "stride"
    | "victory"
    | "head"
    | "skill"
    | "entrance" = "portrait",
) {
  return urls[`../assets/characters/${id}/${file}.webp`];
}
