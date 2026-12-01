import { LinearMipmapLinearFilter, SRGBColorSpace, Texture } from "three";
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

const lanes = Array.from({ length: navigator.hardwareConcurrency >= 6 ? 2 : 1 }, () => Promise.resolve());
let nextLane = 0;
const imageTimeout = 12000;
const requestTimeout = 25000;

function decodeAtlas(blob: Blob) {
  const lane = nextLane++ % lanes.length;
  const decoded = lanes[lane].then(() => new Promise<ImageBitmap>((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error("角色动画解码超时"));
    }, imageTimeout);
    void Promise.resolve().then(() => createImageBitmap(blob, {
      imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
    })).then(bitmap => {
      clearTimeout(timer);
      if (expired) bitmap.close();
      else resolve(bitmap);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  }));
  lanes[lane] = decoded.then(() => {}, () => {});
  return decoded;
}

async function downloadAtlas(url: string) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const received = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), requestTimeout);
  };
  received();
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`图片请求失败 ${response.status}`);
    if (!response.body || typeof TransformStream !== "function") return await response.blob();
    const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, output) {
        received();
        output.enqueue(chunk);
      },
    }));
    return await new Response(stream, { headers: { "Content-Type": response.headers.get("Content-Type") ?? "image/webp" } }).blob();
  } finally {
    clearTimeout(timer!);
  }
}

function decodeImage(url: string) {
  return new Promise<Texture>((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => {
      image.removeAttribute("src");
      reject(new Error("角色图片加载或解码超时"));
    }, imageTimeout);
    image.src = url;
    void image.decode().then(() => {
      clearTimeout(timer);
      const texture = new Texture(image);
      texture.needsUpdate = true;
      resolve(texture);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function loadAtlas(url: string) {
  if (typeof createImageBitmap !== "function" || (location.protocol === "file:" && !url.startsWith("data:")))
    return decodeImage(url);

  // Reuse the downloaded bytes if this browser cannot decode them into a bitmap.
  const blob = await downloadAtlas(url);
  try {
    const bitmap = await decodeAtlas(blob);
    const texture = new Texture(bitmap);
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
  } catch {
    const objectUrl = URL.createObjectURL(blob);
    try {
      return await decodeImage(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function loadCrewReview(id: CrewId): Promise<CrewReview | undefined> {
  const path = `../assets/characters/review/${id}`;
  const loadClips = clips[`${path}-clips.json`];
  const loadMuzzles = muzzles[`${path}-muzzles.json`];
  const atlasUrl = crewAtlas(id);
  if (!loadClips || !loadMuzzles || !atlasUrl) return;
  const metadata = Promise.all([loadClips(), loadMuzzles()]);
  void metadata.catch(() => {});
  const texture = await loadAtlas(atlasUrl);
  let info: AtlasInfo, pins: (number[] | null)[];
  try {
    [info, pins] = await metadata;
  } catch (error) {
    if (typeof ImageBitmap === "function" && texture.image instanceof ImageBitmap) texture.image.close();
    texture.dispose();
    throw error;
  }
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
