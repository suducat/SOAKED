import type { CrewId } from "./config.ts";

const artworks = import.meta.glob<string>("../assets/scenes/*.webp", {
  query: "?url",
  eager: true,
  import: "default",
});

export function sceneArt(key: "lobby" | CrewId) {
  return artworks[`../assets/scenes/${key === "lobby" ? "lobby-seven" : key}.webp`]!;
}

export function scenePortrait(id: CrewId) {
  return artworks[`../assets/scenes/${id}-head.webp`]!;
}

export function rosterArt(id: CrewId) {
  return artworks[`../assets/scenes/${id}-roster.webp`]!;
}
