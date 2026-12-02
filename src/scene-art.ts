import type { CrewId } from "./config.ts";

const artworks = import.meta.glob<string>("../assets/scenes/*.webp", {
  query: "?url",
  eager: true,
  import: "default",
});

export const newLobbyArt = artworks["../assets/scenes/lobby-seven.webp"];

export function sceneArt(key: "lobby" | CrewId) {
  return (key === "lobby" ? newLobbyArt : undefined) ??
    artworks[`../assets/scenes/${key}.webp`]!;
}

export function scenePortrait(id: CrewId) {
  return artworks[`../assets/scenes/${id}-head.webp`]!;
}

export function rosterArt(id: CrewId) {
  return artworks[`../assets/scenes/${id}-roster.webp`]!;
}


const results = import.meta.glob<string>("../assets/results/*.webp", {
  query: "?url",
  eager: true,
  import: "default",
});

export function resultArt(id: CrewId, victory: boolean) {
  return results[`../assets/results/${id}-${victory ? "victory" : "defeat"}.webp`];
}
