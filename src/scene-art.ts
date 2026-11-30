import type { CrewId } from "./config.ts";

const artworks = import.meta.glob<string>("../assets/scenes/*.{png,webp}", {
  query: "?url",
  eager: true,
  import: "default",
});

export function sceneArt(key: "lobby" | CrewId) {
  return artworks[`../assets/scenes/${key}.png`]!;
}

export function scenePortrait(id: CrewId) {
  return artworks[`../assets/scenes/${id}-head.webp`]!;
}
