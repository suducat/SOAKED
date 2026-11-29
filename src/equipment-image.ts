import type { Weapon } from "./config.ts";

const urls = import.meta.glob<string>("../assets/weapons/*.webp", {
  query: "?url",
  eager: true,
  import: "default",
});

export function equipmentImage(id: Weapon | "coat" | "goggles") {
  return urls[`../assets/weapons/${id}.webp`];
}
