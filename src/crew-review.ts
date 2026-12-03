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
  atlas: { value: Texture };
  full: boolean;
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

function decodeAtlas(blob: Blob, signal?: AbortSignal) {
  const lane = nextLane++ % lanes.length;
  const decoded = lanes[lane].then(() => new Promise<ImageBitmap>((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error("角色动画解码超时"));
    }, imageTimeout);
    void Promise.resolve().then(() => {
      signal?.throwIfAborted();
      return createImageBitmap(blob, {
        imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
      });
    }).then(bitmap => {
      clearTimeout(timer);
      if (expired) bitmap.close();
      else if (signal?.aborted) {
        bitmap.close();
        reject(signal.reason);
      }
      else resolve(bitmap);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  }));
  lanes[lane] = decoded.then(() => {}, () => {});
  return decoded;
}

async function downloadAtlas(url: string, priority: RequestPriority, signal?: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  let timer: ReturnType<typeof setTimeout>;
  const received = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), requestTimeout);
  };
  received();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const response = await fetch(url, { signal: controller.signal, priority });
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
    signal?.removeEventListener("abort", cancel);
  }
}

function decodeImage(url: string, priority: RequestPriority, signal?: AbortSignal) {
  return new Promise<Texture>((resolve, reject) => {
    const image = new Image();
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    };
    const fail = (error: unknown) => {
      cleanup();
      image.removeAttribute("src");
      reject(error);
    };
    const cancel = () => fail(signal?.reason);
    const timer = setTimeout(() => fail(new Error("角色图片加载或解码超时")), imageTimeout);
    signal?.addEventListener("abort", cancel, { once: true });
    image.fetchPriority = priority;
    image.src = url;
    void image.decode().then(() => {
      cleanup();
      const texture = new Texture(image);
      texture.needsUpdate = true;
      resolve(texture);
    }, fail);
  });
}

async function loadAtlas(url: string, priority: RequestPriority, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (typeof createImageBitmap !== "function" || (location.protocol === "file:" && !url.startsWith("data:")))
    return decodeImage(url, priority, signal);

  // Reuse the downloaded bytes if this browser cannot decode them into a bitmap.
  const blob = await downloadAtlas(url, priority, signal);
  try {
    const bitmap = await decodeAtlas(blob, signal);
    const texture = new Texture(bitmap);
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
  } catch {
    signal?.throwIfAborted();
    const objectUrl = URL.createObjectURL(blob);
    try {
      return await decodeImage(objectUrl, priority, signal);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function disposeAtlas(texture: Texture) {
  texture.dispose();
  if (typeof ImageBitmap === "function" && texture.image instanceof ImageBitmap) texture.image.close();
}

function configureAtlas(id: CrewId, info: AtlasInfo, texture: Texture, full: boolean) {
  const size = (pixels: number) => full ? pixels : Math.ceil(pixels / 3);
  const source = texture.image as ImageBitmap | HTMLImageElement;
  if (source.width !== info.columns * size(info.cellSize[0]) || source.height !== info.rows * size(info.cellSize[1])) {
    disposeAtlas(texture);
    throw new Error(`角色图集尺寸与配置不符 ${id}`);
  }
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
}

export async function loadCrewReview(id: CrewId): Promise<CrewReview | undefined> {
  const path = `../assets/characters/review/${id}`;
  const loadClips = clips[`${path}-clips.json`];
  const loadMuzzles = muzzles[`${path}-muzzles.json`];
  const startup = crewAtlas(id, false);
  const original = crewAtlas(id, true);
  if (!loadClips || !loadMuzzles || !startup || !original) return;
  const metadata = Promise.all([loadClips(), loadMuzzles()]);
  void metadata.catch(() => {});
  let full = false;
  const texture = await loadAtlas(startup, "high").catch(() => {
    full = true;
    return loadAtlas(original, "high");
  });
  let info: AtlasInfo, pins: (number[] | null)[];
  try {
    [info, pins] = await metadata;
  } catch (error) {
    disposeAtlas(texture);
    throw error;
  }
  configureAtlas(id, info, texture, full);
  return { ...info, atlas: { value: texture }, full, muzzles: pins.map((p) => p ? [p[0]!, p[1]!] : undefined) };
}

export async function upgradeCrewReview(id: CrewId, review: CrewReview, signal: AbortSignal) {
  const original = crewAtlas(id, true);
  if (!original) return false;
  const texture = await loadAtlas(original, "low", signal);
  if (signal.aborted) {
    disposeAtlas(texture);
    return false;
  }
  configureAtlas(id, review, texture, true);
  const startup = review.atlas.value;
  review.atlas.value = texture;
  review.full = true;
  disposeAtlas(startup);
  return true;
}
