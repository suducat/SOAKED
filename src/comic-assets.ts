import type { CrewId } from "./config.ts";

const atlases = import.meta.glob<string>([
  "../assets/characters/review/*.webp",
  "!../assets/characters/review/*-*.webp",
], {
  query: "?url",
  eager: true,
  import: "default",
});

export function crewAtlas(id: CrewId) {
  return atlases[`../assets/characters/review/${id}.webp`];
}
