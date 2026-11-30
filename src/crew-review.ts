import { LinearMipmapLinearFilter, SRGBColorSpace, type TextureLoader, type Texture } from "three";
import { crewAtlas } from "./comic-assets.ts";
import type { CrewId, Weapon } from "./config.ts";
import type { Pixel } from "./comic-motion.ts";
import type { WholeBodyClips } from "./whole-body-motion.ts";

type AtlasInfo = {
  clips: WholeBodyClips;
  columns: number;
  rows: number;
  cellSize: Pixel;
  cellOrigin: Pixel;
  equipment?: Partial<Record<Weapon | "hose", WholeBodyClips>>;
  grips?: Record<number, readonly [number, number, number, number]>;
  bounds: readonly (readonly [number, number, number, number])[];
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
  const [info, pins, loadedTexture] = await Promise.all([
    loadClips(),
    loadMuzzles(),
    loader.loadAsync(atlasUrl),
  ]);
  const texture: Texture = loadedTexture;
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  const source = texture.image as HTMLImageElement;
  if (source.width !== info.columns * info.cellSize[0] || source.height !== info.rows * info.cellSize[1]) {
    texture.dispose();
    throw new Error(`角色图集尺寸与配置不符 ${id}`);
  }
  // Decode away from the first WebGL paint and hand the GPU a pre-oriented
  // image. Browsers without this option keep the original loader image.
  if (typeof createImageBitmap === "function") {
    try {
      texture.image = await createImageBitmap(source, {
        imageOrientation: "flipY",
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      texture.flipY = false;
    } catch {
      await source.decode();
    }
  }
  return { ...info, texture, muzzles: pins.map((p) => p ? [p[0]!, p[1]!] : undefined) };
}
