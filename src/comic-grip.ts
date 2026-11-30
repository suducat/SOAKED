import * as T from "three";
import { stickerMaterial } from "./sticker-ink.ts";
import type { Weapon } from "./config.ts";
import { celPoint } from "./comic-motion.ts";
import sockets from "../assets/weapons/grips.json";

import { equipmentImage } from "./equipment-image.ts";

const textures = new Map<string, T.MeshBasicMaterial>();
const equipmentPending = new Map<string, Promise<T.Texture>>();
const plane = new T.PlaneGeometry();
const loader = new T.TextureLoader();
const zAxis = new T.Vector3(0, 0, 1);
const HALF = 0.5;

export function equipmentInk(id: Weapon | "coat" | "goggles") {
  let mat = textures.get(id);
  if (!mat) {
    let map: T.Texture;
    const ready = new Promise<T.Texture>((resolve, reject) => {
      map = loader.load(equipmentImage(id), resolve, undefined, reject);
    });
    equipmentPending.set(id, ready);
    void ready.catch(() => {
      equipmentPending.delete(id);
      textures.delete(id);
      mat?.dispose();
      map.dispose();
    });
    map!.colorSpace = T.SRGBColorSpace;
    mat = new T.MeshBasicMaterial({
      map: map!,
      alphaTest: 0.42,
      toneMapped: false,
      side: T.DoubleSide,
    });
    stickerMaterial(mat);
    textures.set(id, mat);
  }
  return mat;
}
export function prepareEquipment(id: Weapon | "coat" | "goggles") {
  equipmentInk(id);
  return equipmentPending.get(id)!;
}
export type GripFrame = {
  pivot: readonly number[];
  head: readonly number[];
  pack: readonly number[];
  chest: readonly number[];
  main: readonly number[];
  support: readonly number[];
  grip: boolean;
  carry: boolean;
};
export function mountComicKit(card: T.Group) {
  const gun = new T.Mesh(plane, equipmentInk("manual"));
  const goggles = new T.Mesh(plane, equipmentInk("goggles"));
  const coat = new T.Mesh(plane, equipmentInk("coat"));
  card.add(gun, goggles, coat);
  gun.name = "Held water toy";
  gun.visible = false;
  const front = new T.Vector3(0, 0, 1);
  const hold = new T.Vector3();
  const assist = new T.Vector3();
  const dir = new T.Vector3();
  const localCenter = new T.Vector3();
  const muzzle = new T.Vector3();
  const pack = new T.Vector3();
  const lengthwise = new T.Vector3();
  const crosswise = new T.Vector3();
  const q = new T.Quaternion();
  const target = new T.Vector3();
  const cameraOrigin = new T.Vector3();
  const billboard = new T.Plane();
  const aimRay = new T.Ray();
  const pivotOffset = new T.Vector3();
  const anchor = (
    point: readonly number[],
    flip: boolean,
    scale: T.Vector3,
    out: T.Vector3,
  ) => {
    // sprite.position already contains the feet-to-center offset.
    celPoint(point, flip, out);
    out.set(out.x * scale.x, out.y * scale.y, 0);
  };

  return {
    gun,
    goggles,
    coat,
    nozzle: (out: T.Vector3) =>
      gun.visible ? card.localToWorld(out.copy(muzzle)) : undefined,
    packPoint: () => pack,
    pose(
      frame: GripFrame,
      sprite: T.Object3D,
      flip: boolean,
      rear: boolean,
      key: Weapon,
      recoil: number,
      angle: number,
      show: boolean,
      packPin: readonly number[],
      lowering: number,
      targetWorld?: T.Vector3,
      camera?: T.Camera,
    ) {
      const spec = sockets[key];
      const back = rear ? -0.024 : 0.049;
      front.set(0, 0, 1).applyQuaternion(sprite.quaternion);
      anchor(packPin, flip, sprite.scale, pack);
      pack
        .applyQuaternion(sprite.quaternion)
        .add(sprite.position)
        .addScaledVector(front, -0.035);
      gun.visible = show && frame.grip;
      if (!gun.visible) return;
      anchor(frame.main, flip, sprite.scale, hold);
      anchor(frame.support, flip, sprite.scale, assist);
      const sign = (flip ? -1 : 1) * (frame.support[0] < frame.main[0] ? -1 : 1);
      // Aiming and holding share this origin. For almost vertical screen angles
      // keep a compact visible side profile, hiding the receiver behind the back.
      dir.subVectors(assist, hold);
      const gripX = spec.support[0] - spec.main[0];
      const aspect = sockets.aspect;
      const gripY = (spec.main[1] - spec.support[1]) * aspect;
      const fit = Math.atan2(dir.y, sign * dir.x) - Math.atan2(gripY, gripX);
      // The painted hands define the receiver angle. A small aim correction is
      // possible inside the supporting palm, without pivoting the toy off it.
      const resting = frame.carry ? angle - 0.32 : fit;
      let a = resting + recoil * 0.025 - lowering * 0.045;
      const naturalWidth = dir.length() / Math.hypot(gripX, gripY);
      const width = frame.carry
        ? spec.min * 0.88
        : T.MathUtils.clamp(naturalWidth, spec.min * 0.55, spec.max);
      const height = width * aspect;
      if (targetWorld && camera && lowering < 0.22) {
        // Intersect the cursor ray with the actual toy plane. Orient the
        // water outlet around the main hand, correcting its lateral offset.
        card.worldToLocal(target.copy(targetWorld));
        card.worldToLocal(
          cameraOrigin.setFromMatrixPosition(camera.matrixWorld),
        );
        aimRay.origin.copy(cameraOrigin);
        aimRay.direction.subVectors(target, cameraOrigin).normalize();
        billboard.setFromNormalAndCoplanarPoint(
          front,
          target.copy(sprite.position).addScaledVector(front, back),
        );
        const onCard = aimRay.intersectPlane(billboard, target);
        if (onCard) {
          q.copy(sprite.quaternion).invert();
          target.sub(sprite.position).applyQuaternion(q).sub(hold);
          const d = Math.hypot(target.x, target.y);
          if (d > 0.065) {
            const offset = (spec.main[1] - spec.muzzle[1]) * height;
            const requested = Math.atan2(target.y, sign * target.x) -
              Math.asin(T.MathUtils.clamp(offset / d, -0.85, 0.85));
            const delta = Math.atan2(Math.sin(requested - resting), Math.cos(requested - resting));
            a += T.MathUtils.clamp(delta, -0.19, 0.19);
          }
        }
      }
      lengthwise.set(sign * Math.cos(a), Math.sin(a), 0);
      crosswise.set(-sign * Math.sin(a), Math.cos(a), 0);
      const gunX = (HALF - spec.main[0]) * width;
      const gunY = (spec.main[1] - HALF) * height;
      localCenter
        .copy(hold)
        .addScaledVector(lengthwise, gunX)
        .addScaledVector(crosswise, gunY);
      gun.position
        .copy(localCenter)
        .applyQuaternion(sprite.quaternion)
        .add(sprite.position)
        .addScaledVector(front, back);
      gun.material = equipmentInk(key);
      gun.quaternion
        .copy(sprite.quaternion)
        .multiply(q.setFromAxisAngle(zAxis, sign * a));
      gun.scale.set(width * sign, height, 1);

      pivotOffset
        .copy(hold)
        .addScaledVector(lengthwise, (spec.muzzle[0] - spec.main[0]) * width)
        .addScaledVector(crosswise, (spec.main[1] - spec.muzzle[1]) * height);
      muzzle
        .copy(pivotOffset)
        .applyQuaternion(sprite.quaternion)
        .add(sprite.position)
        .addScaledVector(front, back);
    },
  };
}
