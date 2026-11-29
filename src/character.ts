import * as T from "three";
import { createComic, warmComic } from "./comic-actor.ts";
import { RULES, TEAMS, type CrewId } from "./config.ts";
import { crewImage } from "./comic-assets.ts";
import type { Actor } from "./game.ts";
import { ring } from "./models.ts";
import { piece } from "./sculpt.ts";
import { stickerMaterial } from "./sticker-ink.ts";

const portraitLoader = new T.TextureLoader();
const portraitTextures = new Map<string, T.Texture>();
function portraitTexture(
  crew: CrewId,
  kind: "head" | "entrance",
  onReady?: () => void,
) {
  const key = crew + "/" + kind;
  const cached = portraitTextures.get(key);
  if (cached) return cached;
  const texture = portraitLoader.load(crewImage(crew, kind), onReady);
  texture.colorSpace = T.SRGBColorSpace;
  if (kind === "entrance") texture.repeat.set(1 / 3, 1);
  portraitTextures.set(key, texture);
  return texture;
}
const entrancePlane = new T.PlaneGeometry();

// A single shared soft stamp also works on renderers with shadow maps disabled.
const shadowSize = 32;
const shadowPixels = new Uint8Array(shadowSize * shadowSize * 4);
for (let y = 0; y < shadowSize; y++) {
  for (let x = 0; x < shadowSize; x++) {
    const i = (y * shadowSize + x) * 4;
    const distance = Math.hypot(
      ((x + 0.5) / shadowSize) * 2 - 1,
      ((y + 0.5) / shadowSize) * 2 - 1,
    );
    const alpha = 1 - T.MathUtils.smoothstep(distance, 0.23, 0.98);
    shadowPixels.set([255, 255, 255, 255 * alpha], i);
  }
}
const shadowTexture = new T.DataTexture(shadowPixels, shadowSize, shadowSize);
shadowTexture.magFilter = T.LinearFilter;
shadowTexture.minFilter = T.LinearFilter;
shadowTexture.needsUpdate = true;
const shadowMat = new T.MeshBasicMaterial({
  color: 0x2b4958,
  map: shadowTexture,
  transparent: true,
  opacity: 0.36,
  depthWrite: false,
});
const shadowGeo = new T.PlaneGeometry(1.58, 1.58);
const glassMat = new T.MeshStandardMaterial({
  color: 0xbce9dd,
  transparent: true,
  opacity: 0.26,
  depthWrite: false,
  roughness: 0.47,
});

export function avatar(scene: T.Scene, a: Actor, changed: () => void) {
  const crew = a.crew ?? "rush";
  const root = new T.Group();
  scene.add(root);
  const pack = new T.Group();
  pack.visible = false;
  const ink = 0x25314b,
    dark = 0x294c4b,
    patch = TEAMS[a.team].color;
  piece(pack, "tankFrame" + a.team, (s) => {
    for (const sign of [-1, 1]) {
      s.stroke(
        ink,
        [
          [0, -0.305, sign * 0.242],
          [-0.188, -0.278, sign * 0.253],
          [-0.214, 0.25, sign * 0.25],
          [-0.05, 0.318, sign * 0.24],
        ],
        0.041,
      );
      s.stroke(
        ink,
        [
          [0.022, 0.194, sign * 0.28],
          [0.193, 0.27, sign * 0.29],
          [0.364, 0.241, sign * 0.255],
        ],
        0.041,
      );
    }
    s.band(dark, [
      [-0.352, 0.169, 0.227, -0.095],
      [-0.3, 0.198, 0.266, -0.095],
      [-0.25, 0.19, 0.261, -0.095],
    ]);
    s.band(patch, [
      [0.259, 0.183, 0.247, -0.095],
      [0.326, 0.176, 0.24, -0.095],
      [0.355, 0.098, 0.149, -0.095],
    ]);
  });
  piece(
    pack,
    "tankShell",
    (s) =>
      s.band(0xffffff, [
        [-0.275, 0.171, 0.238, -0.09],
        [-0.21, 0.185, 0.25, -0.09],
        [0.221, 0.185, 0.25, -0.09],
        [0.282, 0.164, 0.228, -0.09],
      ]),
    glassMat,
  );
  const level = piece(pack, "tankLiquid", (s) =>
    s.band(0x259bad, [
      [0, 0.133, 0.213, -0.095],
      [0.05, 0.165, 0.229, -0.095],
      [1, 0.166, 0.23, -0.095],
    ]),
  );
  level.position.y = -0.268;
  const shadow = new T.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.176;
  shadow.scale.y = 0.78;
  root.add(shadow);
  const marker = ring(
    root,
    TEAMS[a.team].color,
    0,
    0.188,
    0,
    a.id === 0 ? 0.7 : 0.54,
  );
  marker.scale.z = 0.095;
  marker.castShadow = false;
  const preview = new T.Sprite(
    new T.SpriteMaterial({
      map: portraitTexture(crew, "head", changed),
      alphaTest: 0.44,
      toneMapped: false,
    }),
  );
  preview.position.y = 1.3;
  preview.scale.set(1.28, 1.28, 1);
  root.add(preview);
  const entrance = new T.Mesh(
    entrancePlane,
    stickerMaterial(
      new T.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
      1.95,
    ),
  );
  entrance.visible = false;
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    entrance.material.map = portraitTexture(crew, "entrance", changed);
  root.add(entrance);
  const v = {
    comic: undefined as ReturnType<typeof createComic>,
    root,
    pack,
    level,
    shadow,
    marker,
    preview,
    entrance,
    hit: 0,
    dispose() {
      v.comic?.dispose();
      preview.material.dispose();
      entrance.material.dispose();
    },
  };
  warmComic(crew, () => {
    if (!root.parent) return;
    v.comic = createComic(crew, root, v);
    if (v.comic) preview.visible = false;
    changed();
  });
  return v;
}
export type Avatar = ReturnType<typeof avatar>;

export function poseAvatar(
  v: Avatar,
  a: Actor,
  dt: number,
  time: number,
  cast = 0,
  matchTime?: number,
  victory = false,
  camera?: T.Camera,
  surge = false,
  reduced = false,
  cursor?: T.Vector3,
  entryAge?: number,
) {
  v.shadow.visible = v.marker.visible = !a.out;
  if (!v.comic) v.preview.visible = !a.out;
  if (v.comic && camera)
    v.comic.pose(
      a,
      dt,
      time,
      matchTime,
      cast,
      v.hit,
      victory,
      camera,
      surge,
      reduced,
      cursor,
    );
  const entering =
    !!camera &&
    entryAge !== undefined &&
    entryAge < 1.04 &&
    ((v.entrance.material.map?.image as HTMLImageElement | undefined)?.width ??
      0) > 0 &&
    !a.out;
  v.entrance.visible = entering;
  if (entering) {
    const cel = entryAge < 0.24 ? 0 : entryAge < 0.5 ? 1 : 2;
    v.entrance.material.map!.offset.x = cel / 3;
    v.entrance.quaternion.copy(camera.quaternion);
    v.entrance.position.set(
      0,
      1.34 + (cel === 0 ? (1 - entryAge / 0.24) * 0.62 : 0),
      0,
    );
    v.entrance.scale.setScalar(a.crew === "finn" ? 2.45 : 2.92);
  }
  if (v.comic) v.comic.card.visible = !entering;
  if (entering) v.preview.visible = false;
  v.hit = Math.max(0, v.hit - dt * 4);
  v.level.scale.y = 0.012 + (0.52 * a.pack) / RULES.packCapacity;
}
