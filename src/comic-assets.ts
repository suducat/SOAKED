import type { CrewId } from "./config.ts";

const urls = import.meta.glob<string>([
  "../assets/characters/*/*.webp",
  "!../assets/characters/*/stride.webp",
], {
  query: "?url",
  eager: true,
  import: "default",
});

export function crewAtlas(id: CrewId) {
  return urls[`../assets/characters/review/${id}.webp`];
}

export function crewImage(
  id: CrewId,
  file:
    | "portrait"
    | "poses"
    | "victory"
    | "head"
    | "skill"
    | "entrance" = "portrait",
) {
  const artwork = file === "victory" ? "portrait" : file;
  return urls[`../assets/characters/review/${id}-${artwork}.webp`] ??
    urls[`../assets/characters/${id}/${file}.webp`];
}
