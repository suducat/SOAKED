import * as T from "three";

const loader = new T.ImageLoader();
const entries = new Map<string, {
  texture: T.Texture;
  pending?: Promise<void>;
}>();

function load(url: string, entry: NonNullable<ReturnType<typeof entries.get>>) {
  entry.pending ??= loader.loadAsync(url).then(async (image) => {
    await image.decode();
    entry.texture.image = image;
    entry.texture.needsUpdate = true;
  }).catch((error: unknown) => {
    entry.pending = undefined;
    throw new Error(`无法加载竞技场纹理 ${url.split("/").at(-1)}`, { cause: error });
  });
  return entry.pending;
}

export function arenaTexture(url: string) {
  let entry = entries.get(url);
  if (!entry) {
    const texture = new T.Texture();
    texture.colorSpace = T.SRGBColorSpace;
    entry = { texture };
    entries.set(url, entry);
  }
  void load(url, entry).catch(() => {});
  return entry.texture;
}

export async function prepareArenaTextures() {
  await Promise.all(Array.from(entries, ([url, entry]) => load(url, entry)));
  return Array.from(entries.values(), ({ texture }) => texture);
}
