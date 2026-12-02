import type { CrewId } from "./config.ts";

const atlases = import.meta.glob<string>([
  "../assets/characters/review/*.webp",
  "!../assets/characters/review/*-*.webp",
], {
  query: "?url",
  eager: true,
  import: "default",
});
const startupAtlases = import.meta.glob<string>("../assets/characters/review/*-startup.webp", {
  query: "?url",
  eager: true,
  import: "default",
});

export function crewAtlas(id: CrewId, full: boolean) {
  const path = `../assets/characters/review/${id}`;
  return full ? atlases[`${path}.webp`] : startupAtlases[`${path}-startup.webp`];
}
