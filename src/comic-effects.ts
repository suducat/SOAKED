import * as T from "three";
import { arenaTexture } from "./arena-textures.ts";
import { stickerMaterial } from "./sticker-ink.ts";
import { CREW, WEAPONS, RULES, type CrewId } from "./config.ts";
import { WaterFlipbook } from "./water-flipbook.ts";
import type { Actor, Event } from "./game.ts";

const urls = import.meta.glob<string>("../assets/effects/*.webp", {
  query: "?url",
  eager: true,
  import: "default",
});
const angleAxis = new T.Vector3(0, 0, 1);
const shape = new T.PlaneGeometry();
shape.translate(0, 0.28, 0);
const names = [
  "splash",
  "steam-cloud",
  "steam-ring",
  "pulse-arc",
  "pulse-strike",
  "snow",
  "rush-trace",
  "finn-wave",
  "shadow-wake",
  "time-ticks",
  "show-rush",
  "show-finn",
  "show-snowball",
] as const;
type Ink = (typeof names)[number];
const skill: Record<CrewId, Ink> = {
  steam: "steam-cloud",
  rush: "rush-trace",
  pulse: "pulse-arc",
  finn: "finn-wave",
  snowball: "snow",
  shadow: "shadow-wake",
  overclock: "time-ticks",
};

export class ComicEffects {
  private readonly water: WaterFlipbook;
  private readonly textures = new Map<Ink, T.Texture>();
  private readonly images: {
    mesh: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;
    ttl: number;
    time: number;
    size: number;
    length: number;
    tilt: number;
  }[];
  private cursor = 0;
  private readonly rotate = new T.Quaternion();

  constructor(scene: T.Scene) {
    this.water = new WaterFlipbook(scene);
    for (const key of names)
      this.textures.set(key, arenaTexture(urls[`../assets/effects/${key}.webp`]));
    this.images = Array.from({ length: 28 }, () => {
      const mesh = new T.Mesh(
        shape,
        stickerMaterial(
          new T.MeshBasicMaterial({
            transparent: true,
            depthWrite: false,
            alphaTest: 0.06,
            toneMapped: false,
          }),
        ),
      );
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, ttl: 0, time: 0, size: 0, length: 1, tilt: 0 };
    });
  }
  clear() {
    this.water.clear();
    for (const e of this.images) e.mesh.visible = false;
  }
  private emit(
    kind: Ink,
    x: number,
    z: number,
    y: number,
    size: number,
    ttl: number,
    tilt = 0,
    length = 1,
  ) {
    const tex = this.textures.get(kind);
    if (!tex) return;
    const e = this.images[this.cursor++ % this.images.length];
    if (e.mesh.material.map !== tex) {
      if (!e.mesh.material.map) e.mesh.material.needsUpdate = true;
      e.mesh.material.map = tex;
    }
    e.mesh.position.set(x, y, z);
    e.mesh.material.opacity = 1;
    e.mesh.visible = true;
    e.ttl = ttl;
    e.size = size;
    e.length = length;
    e.tilt = tilt;
    e.time = 0;
  }
  event(e: Event, a?: Actor, outlet?: T.Vector3) {
    const { x, z } = e,
      direction = e.angle ?? a?.angle ?? 0;
    if (e.kind === "skill-overclock" || e.kind === "time-accelerate" || e.kind === "time-arrive" || e.kind === "time-rewind") {
      const rewind = e.kind === "time-rewind";
      const action = a?.clockwork?.recent;
      const low = e.kind === "time-accelerate" && action === "slide";
      const cast = e.kind === "skill-overclock" || e.kind === "time-arrive";
      this.emit("time-ticks", x, z, low ? .18 : .76, cast ? 3.1 : 2.6,
        rewind ? .23 : .41, rewind ? -.39 : .17, low ? 1.45 : 1);
      return;
    }
    if (a?.crew && e.kind === "skill-" + a.crew) {
      const facing = Math.cos(direction) < 0 ? Math.PI : 0;
      if (a.crew === "rush") {
        const dx = (e.to?.x ?? x) - x,
          dz = (e.to?.z ?? z) - z;
        for (let i = 0; i < 4; i++) {
          const t = (i + 0.25) / 4;
          this.emit(
            "show-rush",
            x + dx * t,
            z + dz * t,
            0.25,
            3.35,
            0.43 + i * 0.035,
            facing + 0.1 * i,
            1.38,
          );
        }
      } else if (a.crew === "steam") {
        this.emit(
          "steam-ring",
          x,
          z,
          -0.91,
          CREW.steam.radius * 1.62,
          CREW.steam.linger,
          0,
          1.38,
        );
        this.water.add(
          "ripples",
          x,
          0.19,
          z,
          CREW.steam.radius * 2,
          0.56,
          0,
          1,
          true,
        );
      } else if (a.crew === "snowball") {
        this.emit(
          "show-snowball",
          x + Math.cos(direction) * 2,
          z + Math.sin(direction) * 2,
          0.43,
          7.0,
          0.96,
          0.06,
          1.22,
        );
        this.water.add("ripples", x, 0.21, z, 6, 0.54, 0, 1, true);
      } else if (a.crew === "pulse") {
        const { arc } = CREW.pulse, reach = e.value ?? CREW.pulse.reach;
        const dx = Math.cos(direction);
        const dz = Math.sin(direction);
        const facing = dx < 0 ? -1 : 1;
        this.emit(
          "pulse-strike",
          x + dx * reach * 0.46,
          z + dz * reach * 0.46,
          0.57,
          4.5,
          0.48,
          -dz * facing * 0.49,
          facing * 1.76,
        );
        for (const edge of [-0.68, 0.68]) {
          const heading = direction + edge * arc;
          this.emit(
            "pulse-arc",
            x + Math.cos(heading) * reach * 0.69,
            z + Math.sin(heading) * reach * 0.69,
            0.29,
            2.1,
            0.53,
            edge * 0.26,
          );
        }
        this.water.add("ripples", x, 0.21, z, 4.8, 0.43, 0, 1, true);
        this.water.add("hit", x + dx * 0.82, 0.81, z + dz * 0.82, 1.75, 0.24);
      } else if (a.crew === "shadow") {
        this.emit("shadow-wake", x, z, 1.26, 3.2, 0.58, 0, 1.15);
        this.water.add("ripples", x, 0.224, z, 2.65, 0.52, 0, 1, true);
      } else {
        const { arc } = CREW.finn, reach = e.value ?? CREW.finn.radius;
        for (const offset of [-0.62, 0, 0.62]) {
          const heading = direction + offset * arc;
          const scale = offset ? 3.75 : 5.5;
          this.emit(
            "show-finn",
            x + Math.cos(heading) * reach * 0.52,
            z + Math.sin(heading) * reach * 0.52,
            0.45,
            scale,
            0.66,
            facing + offset * 0.32,
            1.27,
          );
        }
      }
      return;
    }
    if (e.kind === "bucket") {
      const front = Math.cos(direction);
      const side = Math.sin(direction);
      const facing = front < 0 ? -1 : 1;
      const reach = WEAPONS.bucket.reach;
      this.water.add(
        "bucket",
        (outlet?.x ?? x) + front * reach * 0.29,
        outlet?.y ?? 1.55,
        (outlet?.z ?? z) + side * reach * 0.29,
        reach * 0.85,
        0.69,
        -side * facing * 0.33,
        facing * 1.19,
      );
      this.water.add(
        "ripples",
        x + front * reach * 0.46,
        0.21,
        z + side * reach * 0.46,
        3.8,
        0.6,
        -direction,
        1.24,
        true,
      );
    }
    if (e.kind === "flag" || e.kind === "burst") {
      const radius = e.kind === "burst" ? RULES.balloonRadius : 1.42;
      this.water.add(
        "ripples",
        x,
        0.203,
        z,
        radius * 2,
        0.51,
        direction,
        1,
        true,
      );
      this.water.add("splash", x, 0.64, z, radius * 1.49, 0.43, 0, 1.4);
    }
    if (e.kind === "beam-contact")
      this.water.add("hit", x, 0.88, z, 1.52, 0.21, -direction * 0.13, 1.24);
    if (e.kind === "splash") this.water.add("splash", x, 0.39, z, 1.12, 0.29);
    if (e.kind === "shot-land") {
      this.water.add("splash", x, 0.29, z, 0.79, 0.22);
      this.water.add("ripples", x, 0.19, z, 1.08, 0.34, direction, 1, true);
    }
    if (e.kind === "shot-burst") {
      const scale = e.weapon === "electric" || e.weapon === "hose" ? 1.1 : 1.52;
      const facing = Math.cos(direction) < 0 ? Math.PI : 0;
      const height =
        0.98 - T.MathUtils.smoothstep(e.value ?? 0, 0.69, 1) * 0.69;
      this.water.add("hit", x, height, z, scale, 0.22, facing);
      this.water.add(
        "splash",
        x + Math.cos(direction) * 0.24,
        Math.max(0.25, height - 0.27),
        z + Math.sin(direction) * 0.24,
        scale * 1.35,
        0.37,
        facing - 0.24,
        1.2,
      );
      this.water.add("ripples", x, 0.2, z, scale * 1.16, 0.36, 0, 1, true);
    }
    if (e.kind === "hit" && !e.weapon)
      this.water.add(
        "hit",
        x,
        0.91,
        z,
        e.target === 0 ? 1.12 : 0.92,
        0.21,
        -direction * 0.26,
      );
    if (e.kind === "steam-heal") this.emit("steam-cloud", x, z, 1.1, 2.2, 0.56);
    if (e.kind === "pulse-water" || e.kind === "shield-break")
      this.emit("pulse-arc", x, z, 0.68, 2.8, 0.48);
    if (e.kind === "stun")
      this.emit("pulse-strike", x, z, 0.86, 1.85, 0.42, 0.3, 1.13);
    if (e.kind === "shadow-return" || e.kind === "shadow-reveal")
      this.emit("shadow-wake", x, z, 0.92, 3.8, 0.74, -0.24);
    if (e.kind === "finn-water" || e.kind === "fill-end" || e.kind === "goal")
      this.emit("splash", x, z, 0.28, 2.45, 0.43);
    if (e.kind === "momentum" && a?.crew)
      this.emit(skill[a.crew], x, z, 0.16, 2.85, 0.43, -0.13);
    if (e.kind === "slide")
      this.emit("rush-trace", x, z, 0.16, 2.3, 0.29, -Math.sin(direction) * .16, Math.cos(direction) < 0 ? -1.2 : 1.2);
    if (e.kind === "rush-swift" && a) {
      const heading = Math.atan2(a.vz, a.vx);
      this.emit(
        "rush-trace",
        x - Math.cos(heading),
        z - Math.sin(heading),
        0.28,
        3.9,
        0.54,
        -Math.sin(heading) * 0.24,
        Math.cos(heading) < 0 ? -1.34 : 1.34,
      );
    }
    if (e.kind === "step")
      this.emit("splash", x, z, 0.17, 0.86, 0.25, -0.21, 1.1);
    if (e.kind === "charge-ready" || e.kind === "charge-full") {
      const s = e.kind === "charge-full" ? 1.35 : 0.89;
      this.emit(
        "splash",
        x + Math.cos(direction) * 0.74,
        z + Math.sin(direction) * 0.74,
        0.78,
        s,
        0.29,
        0.74,
      );
    }
  }
  nozzle(at: T.Vector3, kind: Event["weapon"], angle: number) {
    const flow = kind === "electric" || kind === "hose";
    this.water.add(
      "muzzle",
      at.x,
      at.y,
      at.z,
      flow ? 0.47 : 0.68,
      flow ? 0.1 : 0.15,
      angle * 0.22,
    );
    if (flow)
      this.water.add(
        "stream",
        at.x + Math.cos(angle) * 0.36,
        at.y,
        at.z + Math.sin(angle) * 0.36,
        0.83,
        0.15,
        Math.cos(angle) < 0 ? Math.PI : 0,
        1.55,
      );
  }
  render(dt: number, camera: T.Camera, intensity: number) {
    this.water.render(dt, camera, intensity);
    for (const e of this.images) {
      if (!e.mesh.visible) continue;
      e.time += dt;
      const t = e.time / e.ttl;
      if (t >= 1 || intensity === 0) {
        e.mesh.visible = false;
        continue;
      }
      const ease = 1 - (1 - t) ** 3;
      const size = e.size * (0.52 + ease * 0.54);
      e.mesh.scale.set(size * e.length, size, 1);
      e.mesh.quaternion
        .copy(camera.quaternion)
        .multiply(
          this.rotate.setFromAxisAngle(angleAxis, e.tilt * (1 + ease * 0.4)),
        );
      e.mesh.material.opacity =
        intensity *
        (1 -
          T.MathUtils.smoothstep(
            t,
            e.mesh.material.map === this.textures.get("steam-ring")
              ? 0.68
              : 0.49,
            1,
          ));
    }
  }
}
