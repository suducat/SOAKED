import * as T from "three";
import { stickerCoverage } from "./sticker-ink.ts";
import atlasUrl from "../assets/effects/water-flipbook.webp?url";
import bucketUrl from "../assets/effects/bucket-flipbook.webp?url";

const texture = new T.TextureLoader();
let atlas: T.Texture | undefined;
let bucketAtlas: T.Texture | undefined;

function loadAtlas(url: string) {
  const result = texture.load(url);
  result.colorSpace = T.SRGBColorSpace;
  result.minFilter = T.LinearFilter;
  result.generateMipmaps = false;
  return result;
}

const vertex = `
  varying vec2 cellUv;
  void main(){
    cellUv = uv;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;
const fragment = `
  uniform sampler2D atlas;
  uniform vec2 cell;
  uniform vec2 grid;
  uniform float strength;
  varying vec2 cellUv;
  ${stickerCoverage}
  void main(){
    vec2 uv=(cellUv*.987+.0065+cell)/grid;
    vec4 tex=texture2D(atlas,uv);
    vec2 edge=clamp(fwidth(uv)*.85,vec2(.001),vec2(.003,.0018));
    if(tex.a<.34) {
      if(stickerCoverage(atlas,uv,edge)<.42) discard;
      tex=vec4(.94,.98,1.,.95);
    }
    gl_FragColor=vec4(tex.rgb,tex.a*strength);
    #include <colorspace_fragment>
  }
`;

type Ink =
  | "splash"
  | "hit"
  | "curtain"
  | "ripples"
  | "muzzle"
  | "droplet"
  | "stream"
  | "bucket";
const rows: Record<Ink, number> = {
  splash: 0,
  hit: 1,
  curtain: 2,
  ripples: 3,
  muzzle: 4,
  droplet: 5,
  stream: 6,
  bucket: 0,
};
const geometry = new T.PlaneGeometry();
const zAxis = new T.Vector3(0, 0, 1);
const flat = new T.Quaternion().setFromAxisAngle(
  new T.Vector3(1, 0, 0),
  -Math.PI / 2,
);
const tilt = new T.Quaternion();
const cuts = [0.17, 0.39, 0.71, 1];
export class WaterFlipbook {
  private cursor = 0;
  private items: ReturnType<typeof this.make>[];
  constructor(scene: T.Scene) {
    atlas ??= loadAtlas(atlasUrl);
    bucketAtlas ??= loadAtlas(bucketUrl);
    this.items = Array.from({ length: 32 }, () => this.make(scene));
  }
  private make(scene: T.Scene) {
    const mesh = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        uniforms: {
          atlas: { value: atlas },
          cell: { value: new T.Vector2() },
          grid: { value: new T.Vector2(4, 7) },
          strength: { value: 1 },
        },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
        side: T.DoubleSide,
      }),
    );
    mesh.visible = false;
    scene.add(mesh);
    return {
      mesh,
      row: 0,
      life: 0,
      age: 0,
      radius: 1,
      heading: 0,
      width: 1,
      flat: false,
      bucket: false,
      priority: 0,
    };
  }
  clear() {
    for (const entry of this.items) entry.mesh.visible = false;
  }
  add(
    ink: Ink,
    x: number,
    y: number,
    z: number,
    radius: number,
    duration: number,
    heading = 0,
    width = 1,
    isFlat = false,
  ) {
    const priority =
      ink === "bucket" ||
      ink === "curtain" ||
      ink === "ripples" ||
      ink === "splash"
        ? 2
        : ink === "hit"
          ? 1
          : 0;
    // A rapid sprayer can't evict an important impact already playing.
    let item: (typeof this.items)[number] | undefined;
    for (let i = 0; i < this.items.length; i++) {
      const slot = this.items[this.cursor++ % this.items.length];
      if (
        !slot.mesh.visible ||
        (slot.age > slot.life * 0.48 && slot.priority <= priority)
      ) {
        item = slot;
        break;
      }
    }
    if (!item) return;
    item.mesh.position.set(x, y, z);
    item.mesh.visible = true;
    const bucket = ink === "bucket";
    item.mesh.material.uniforms.atlas.value = bucket ? bucketAtlas : atlas;
    item.mesh.material.uniforms.grid.value.y = bucket ? 2 : 7;
    Object.assign(item, {
      age: 0,
      life: duration,
      radius,
      heading,
      width,
      flat: isFlat,
      bucket,
      priority,
      row: rows[ink],
    });
  }
  render(dt: number, camera: T.Camera, intensity: number) {
    for (const e of this.items) {
      if (!e.mesh.visible) continue;
      e.age += dt;
      const progress = e.age / e.life;
      if (progress >= 1 || intensity <= 0) {
        e.mesh.visible = false;
        continue;
      }
      const frame = e.bucket
        ? Math.floor(progress * 8)
        : cuts.findIndex((limit) => progress < limit);
      e.mesh.material.uniforms.cell.value.set(
        frame % 4,
        e.bucket ? 1 - Math.floor(frame / 4) : 6 - e.row,
      );
      e.mesh.material.uniforms.strength.value =
        Math.min(1, intensity * 1.38) *
        (1 - T.MathUtils.smoothstep(progress, 0.74, 1));
      const scale =
        e.radius *
        (e.flat || e.bucket ? 1 : 0.77 + 0.26 * Math.min(1, progress * 2.3));
      e.mesh.scale.set(scale * e.width, scale, 1);
      e.mesh.quaternion
        .copy(e.flat ? flat : camera.quaternion)
        .multiply(tilt.setFromAxisAngle(zAxis, e.heading));
    }
  }
}
