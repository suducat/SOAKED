import { LinearFilter, SRGBColorSpace, type TextureLoader, type Texture } from "three";
import { crewAtlas } from "./comic-assets.ts";
import type { CrewId } from "./config.ts";
import type { Pixel } from "./comic-motion.ts";
import type { WholeBodyClips } from "./whole-body-motion.ts";

type AtlasInfo = {
  clips: WholeBodyClips;
  columns: number;
  rows: number;
};

export type CrewReview = AtlasInfo & {
  texture: Texture;
  muzzles: readonly (Pixel | undefined)[];
};

const clips = import.meta.glob<AtlasInfo>("../assets/characters/review/*-clips.json", {
  import: "default",
});
const muzzles = import.meta.glob<(number[] | null)[]>(
  "../assets/characters/review/*-muzzles.json",
  { import: "default" },
);

export async function loadCrewReview(loader: TextureLoader, id: CrewId): Promise<CrewReview | undefined> {
  const path = `../assets/characters/review/${id}`;
  const loadClips = clips[`${path}-clips.json`];
  const loadMuzzles = muzzles[`${path}-muzzles.json`];
  const atlasUrl = crewAtlas(id);
  if (!loadClips || !loadMuzzles || !atlasUrl) return;
  const [info, pins, texture] = await Promise.all([
    loadClips(),
    loadMuzzles(),
    loader.loadAsync(atlasUrl),
  ]);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return { ...info, texture, muzzles: pins.map((p) => p ? [p[0]!, p[1]!] : undefined) };
}
