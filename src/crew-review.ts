import { LinearMipmapLinearFilter, SRGBColorSpace, Texture, type TextureLoader } from "three";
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
  watches?: Record<number, Pixel>;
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

let decodeQueue = Promise.resolve();
function decodeAtlas(blob: Blob) {
  const bitmap = decodeQueue.then(() => createImageBitmap(blob, {
    imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
  }));
  decodeQueue = bitmap.then(() => {}, () => {});
  return bitmap;
}

async function loadAtlas(loader: TextureLoader, url: string) {
  if (typeof createImageBitmap === "function") {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`图片请求失败 ${response.status}`);
      const image = await decodeAtlas(await response.blob());
      const texture = new Texture(image);
      texture.flipY = false;
      texture.needsUpdate = true;
      return texture;
    } catch {
      // Image loading still works when bitmap decode or the fetch protocol is unavailable.
    }
  }
  const texture = await loader.loadAsync(url);
  if (typeof texture.image.decode === "function") await texture.image.decode();
  return texture;
}

export async function loadCrewReview(loader: TextureLoader, id: CrewId): Promise<CrewReview | undefined> {
  const path = `../assets/characters/review/${id}`;
  const loadClips = clips[`${path}-clips.json`];
  const loadMuzzles = muzzles[`${path}-muzzles.json`];
  const atlasUrl = crewAtlas(id);
  if (!loadClips || !loadMuzzles || !atlasUrl) return;
  const [info, pins, loadedTexture] = await Promise.all([
    loadClips(),
    loadMuzzles(),
    loadAtlas(loader, atlasUrl),
  ]);
  const texture: Texture = loadedTexture;
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  const source = texture.image as HTMLImageElement;
  if (source.width !== info.columns * info.cellSize[0] || source.height !== info.rows * info.cellSize[1]) {
    if (typeof ImageBitmap === "function" && source instanceof ImageBitmap) source.close();
    texture.dispose();
    throw new Error(`角色图集尺寸与配置不符 ${id}`);
  }
  return { ...info, texture, muzzles: pins.map((p) => p ? [p[0]!, p[1]!] : undefined) };
}
