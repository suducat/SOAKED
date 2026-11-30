import * as T from "three";
import { stickerCoverage } from "./sticker-ink.ts";
import { CREW, RULES, WEAPONS, type CrewId } from "./config.ts";
import { shadowReady, type Actor } from "./game.ts";
import {
  FRAME,
  actionOf,
  facing,
  frameAt,
  celPoint,
  MotionClock,
  type Facing,
  type Pixel,
} from "./comic-motion.ts";
import { crewImage } from "./comic-assets.ts";
import { mountComicKit } from "./comic-grip.ts";
import { ComicWake } from "./comic-wake.ts";
import { SpriteTrigger, wholeBodyCel } from "./whole-body-motion.ts";
import type { CrewReview } from "./crew-review.ts";
import profiles from "../assets/characters/animation.json";
import type { GripFrame } from "./comic-grip.ts";

const textures = new Map<CrewId, Promise<T.Texture>>();
const ready = new Map<CrewId, T.Texture>();
const sampler = new T.TextureLoader();
const reviews = new Map<CrewId, CrewReview>();
const reviewPending = new Map<CrewId, Promise<void>>();
function warmReview(id: CrewId) {
  let pending = reviewPending.get(id);
  if (!pending) {
    pending = import("./crew-review.ts").then(async ({ loadCrewReview }) => {
      const review = await loadCrewReview(sampler, id);
      if (review) reviews.set(id, review);
    }).catch((error: unknown) => console.warn("全身动画样板加载失败", id, error));
    reviewPending.set(id, pending);
  }
  return pending;
}
const geometry = new T.PlaneGeometry();
const right = new T.Vector3();
const up = new T.Vector3();
const normal = new T.Vector3();
const anchor = new T.Vector3();
const pivotAdjust = new T.Vector3();
const facingSpin = new T.Quaternion();
const zAxis = new T.Vector3(0, 0, 1);
const yAxis = new T.Vector3(0, 1, 0);
const approach = (a: number, b: number, dt: number, f = 18) =>
  a + (b - a) * -Math.expm1(-f * dt);
const shieldInk = new T.RingGeometry(0.78, 0.828, 6).rotateZ(Math.PI / 6);
const shieldMat = new T.MeshBasicMaterial({
  color: 0x88e6ff,
  transparent: true,
  opacity: 0.73,
  depthWrite: false,
  side: T.DoubleSide,
});
const safeRing = new T.RingGeometry(0.76, 0.87, 32).rotateX(-Math.PI / 2);
const safeInk = new T.MeshBasicMaterial({
  color: 0xdbfaff,
  transparent: true,
  opacity: 0.72,
  depthWrite: false,
});
const dizzyStar = new T.Shape();
for (let i = 0; i < 10; i++) {
  const angle = (i * Math.PI) / 5 + Math.PI / 2;
  const r = i % 2 ? 0.45 : 1;
  if (i === 0) dizzyStar.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
  else dizzyStar.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
}
dizzyStar.closePath();
const starGeo = new T.ShapeGeometry(dizzyStar);
const starInk = new T.MeshBasicMaterial({ color: 0xfff293, toneMapped: false });
const starEdge = new T.MeshBasicMaterial({
  color: 0x403587,
  toneMapped: false,
});
const ribbonInk = new T.MeshBasicMaterial({
  color: 0xcde948,
  side: T.DoubleSide,
  transparent: true,
  opacity: 0.92,
  depthWrite: false,
});
const ribbonRim = new T.MeshBasicMaterial({
  color: 0x376755,
  side: T.DoubleSide,
  transparent: true,
  opacity: 0.92,
  depthWrite: false,
});

export function warmComic(
  id: CrewId,
  onReady: () => void,
  fallback?: () => void,
) {
  if (ready.has(id)) {
    const waiting = warmReview(id);
    if (waiting && !reviews.has(id)) void waiting.then(onReady);
    else onReady();
    return;
  }
  let pending = textures.get(id);
  if (!pending) {
    pending = sampler.loadAsync(crewImage(id, "poses")).then((texture) => {
      texture.colorSpace = T.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = T.LinearFilter;
      ready.set(id, texture);
      return texture;
    });
    textures.set(id, pending);
  }
  void Promise.all([pending, warmReview(id)]).then(onReady, () => {
    textures.delete(id);
    console.warn(`漫画角色 ${id} 加载失败。`);
    fallback?.();
  });
}

const vertexShader = `
  uniform vec2 cell;
  uniform vec2 grid;
  uniform float mirror;
  varying vec2 vUv;
  varying vec2 px;
  void main(){
    vec2 tile=vec2(mix(uv.x,1.-uv.x,mirror),uv.y);
    px=vec2(tile.x,1.-tile.y)*256.;
    vUv=(tile*.992+.004+cell)/grid;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;
const fragmentShader = `
  uniform sampler2D atlas;
  uniform vec3 tint;
  uniform float wet;
  uniform float highlight;
  uniform vec4 palm;
  uniform vec4 support;
  uniform float veil;
  uniform float rimBoost;
  uniform vec2 grid;
  varying vec2 vUv;
  varying vec2 px;
  ${stickerCoverage}
  void main(){
    if (veil>.01 && fract(dot(mod(floor(gl_FragCoord.xy),vec2(4.)),vec2(.3125,.1875))) < veil*.78) discard;
    if (palm.z>0.) {
      float inside=min(length((px-palm.xy)/palm.zw),length((px-support.xy)/support.zw));
      if (inside>1.) discard;
    }
    vec4 tex=texture2D(atlas,vUv);
    if (tex.a < .44) {
      if (palm.z>0.) discard;
      vec2 pixel=1./(256.*grid);
      vec2 edge=clamp(fwidth(vUv)*(1.22+rimBoost*.88),pixel*1.35,pixel*4.5);
      if(stickerCoverage(atlas,vUv,edge)<.47) discard;
      gl_FragColor=vec4(1.,1.,1.,1.);
      #include <colorspace_fragment>
      return;
    }
    vec3 ink=mix(tex.rgb,tex.rgb*vec3(.76,.90,1.08),wet);
    ink=mix(ink,vec3(.35,.16,.70),veil*.76);
    ink=mix(ink,ink*.73+tint*.40,highlight*.48);
    gl_FragColor=vec4(ink,1.);
    #include <colorspace_fragment>
  }
`;

type Gear = { pack: T.Group };
export function createComic(id: CrewId, root: T.Group, gear: Gear) {
  const atlas = ready.get(id);
  if (!atlas) return;
  const profile = profiles[id];
  const card = new T.Group();
  root.add(card);
  const make = () => {
    const material = new T.ShaderMaterial({
      uniforms: {
        atlas: { value: atlas },
        cell: { value: new T.Vector2() },
        grid: { value: new T.Vector2(4, 6) },
        mirror: { value: 0 },
        wet: { value: 0 },
        tint: { value: new T.Color(profile.trail) },
        veil: { value: 0 },
        rimBoost: { value: 0 },
        highlight: { value: 0 },
        palm: { value: new T.Vector4() },
        support: { value: new T.Vector4() },
      },
      vertexShader,
      fragmentShader,
      side: T.DoubleSide,
      forceSinglePass: true,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.frustumCulled = false;
    card.add(mesh);
    return mesh;
  };
  const sprite = make();
  sprite.name = "Crew cel";
  const palms = make();
  palms.name = "Crew palm occlusion";
  const wake = new ComicWake(root, profile.trail);
  const kit = mountComicKit(card);
  const reviewAtlas = reviews.get(id);
  let muzzle: Pixel | undefined;
  const shield = id === "pulse" ? new T.Mesh(shieldInk, shieldMat) : null;
  if (shield) card.add(shield);
  const safety = new T.Mesh(safeRing, safeInk);
  const shadowEcho =
    id === "shadow"
      ? new T.Mesh(
          safeRing,
          new T.MeshBasicMaterial({
            color: 0xba84ff,
            transparent: true,
            opacity: 0.56,
            depthWrite: false,
          }),
        )
      : undefined;
  if (shadowEcho) card.add(shadowEcho);
  safety.position.y = 0.22;
  const dizzy = new T.Group();
  dizzy.name = "Stun stars";
  for (let i = 0; i < 3; i++) {
    const star = new T.Mesh(starGeo, starInk);
    const rim = new T.Mesh(starGeo, starEdge);
    rim.position.z = -0.012;
    rim.scale.setScalar(1.24);
    star.add(rim);
    dizzy.add(star);
  }
  card.add(safety, dizzy);
  const ribbons = id === "rush" ? new RibbonTrails(card) : null;
  root.add(gear.pack);
  gear.pack.scale.setScalar(0.58);
  const clock = new MotionClock();
  const spriteTrigger = new SpriteTrigger();
  let gaitFrames = 4;
  let direction: Facing = "front",
    flip = false,
    travelDirection: Facing = "front",
    slideDirection: Facing = "front",
    age = 0,
    actionAt = 0;
  let action: ReturnType<typeof actionOf> = "none";
  let finnReturn = 0;
  let wasDark = false;
  let lastShot = -Infinity;
  let shot = 0,
    burstPop = 0,
    celebrate = 0,
    passive = 0,
    evil = 0;
  let heading = 0,
    lookX = 1,
    lean = 0,
    inkX = 1,
    inkY = 1,
    refill = 0,
    aimHold = 0;
  const setFrame = (
    mesh: typeof sprite,
    index: number,
    mirror = flip,
    map = atlas,
    columns = 4,
    rows = id === "finn" ? 7 : 6,
  ) => {
    mesh.material.uniforms.cell.value.set(
      index % columns,
      rows - 1 - Math.floor(index / columns),
    );
    mesh.material.uniforms.grid.value.set(columns, rows);
    mesh.material.uniforms.mirror.value = +mirror;
    mesh.material.uniforms.atlas.value = map;
  };
  const syncDecal = (
    mesh: T.Object3D,
    point: readonly number[],
    w: number,
    h: number,
    depth: number,
  ) => {
    celPoint(point, flip, anchor);
    anchor.multiply(sprite.scale).applyQuaternion(sprite.quaternion);
    mesh.position
      .copy(sprite.position)
      .add(anchor)
      .addScaledVector(normal, depth);
    mesh.quaternion.copy(sprite.quaternion);
    mesh.scale.set(w, h, 1);
  };
  return {
    card,
    signal(event: string) {
      if (event === "celebrate") celebrate = 0.72;
      else if (event === "shadow-return") celebrate = 0.56;
      else if (event === "finn-water") {
        evil = 0.32;
        passive = 0.64;
      } else if (event === "momentum" || event === "surge") burstPop = 0.38;
      else if (event === "shot" || event === "beam" || event === "bucket") {
        shot = 1;
        lastShot = age;
        aimHold = 0.36;
      } else if (
        event === "steam-heal" ||
        event === "shield" ||
        event === "rush-swift" ||
        event === "skill-refresh"
      )
        passive = 0.78;
    },
    nozzle(out: T.Vector3) {
      if (!muzzle) return kit.nozzle(out);
      celPoint(muzzle, flip, out);
      out.z = 0;
      return sprite.localToWorld(out);
    },
    meterAnchor(out: T.Vector3) {
      return sprite.localToWorld(out.set(0, 0.325, 0));
    },
    dispose() {
      sprite.material.dispose();
      palms.material.dispose();
      wake.dispose();
      ribbons?.dispose();
      shadowEcho?.material.dispose();
      card.removeFromParent();
      gear.pack.removeFromParent();
    },
    pose(
      a: Actor,
      dt: number,
      time: number,
      matchTime: number | undefined,
      cast: number,
      hit: number,
      win: boolean,
      camera: T.Camera,
      surge: boolean,
      reduced: boolean,
      cursor?: T.Vector3,
      trigger?: boolean,
      entryAge?: number,
    ) {
      const inMatch = matchTime !== undefined;
      const veilLeft = a.skill.veilUntil - (matchTime ?? Infinity);
      const veil =
        veilLeft > 0
          ? Math.min(
              1,
              (CREW.shadow.duration - veilLeft) / CREW.shadow.fade,
              veilLeft / 0.26,
            )
          : 0;
      const reviveReady = inMatch && shadowReady(a, matchTime);
      if (shadowEcho) {
        shadowEcho.visible = reviveReady && !reduced;
        shadowEcho.position.set(
          Math.sin(age * 5) * 0.19,
          0.225,
          Math.cos(age * 5) * 0.19,
        );
        shadowEcho.scale.setScalar(1.08 + Math.sin(age * 8) * 0.18);
        shadowEcho.material.opacity = 0.44 + Math.sin(age * 8) * 0.17;
      }
      const swift = a.skill.swift > (matchTime ?? Infinity);
      const safetyLeft = a.protectedUntil - (matchTime ?? Infinity);
      safety.visible = !a.out && safetyLeft > 0;
      if (safety.visible)
        safety.scale.setScalar(1.13 + Math.sin(safetyLeft * 9) * 0.06);
      dizzy.visible = !a.out && a.skill.stun > (matchTime ?? Infinity);
      const burst =
        inMatch &&
        !a.skill.frost &&
        (surge || swift || veil > 0 || a.burstUntil > matchTime);
      const wasSliding = clock.base === "slide";
      clock.update({
        dt,
        x: root.position.x,
        z: root.position.z,
        burst,
        out: !!a.out,
        sliding: !!a.slide,
        enabled: inMatch,
        steps: profile.steps * 1.08,
        stride: RULES.baseSpeed,
        frames: gaitFrames,
        speedLimit: RULES.speedLimit * 1.2,
      });
      age += dt;
      celebrate = Math.max(0, celebrate - dt);
      passive = Math.max(0, passive - dt);
      evil = Math.max(0, evil - dt);
      burstPop = Math.max(0, burstPop - dt);
      shot *= Math.exp(-dt * 16);
      aimHold = Math.max(0, aimHold - dt);
      const authored = reviewAtlas && a.weapon === "manual" && a.hose < 0;
      // These characters' previous atlases show a different character design.
      const fixedIdentity = reviewAtlas && (id === "pulse" || id === "finn");
      const shooting = spriteTrigger.update(
        age, dt, a.weapon === "charge" && a.hose < 0 ? false : trigger,
        lastShot, a.hose >= 0 ? RULES.hoseInterval : WEAPONS[a.weapon].interval,
      );
      // A skill can run while the trigger stays held. Keep the shooting grip
      // for existing cels. The authored atlas has a dedicated casting clip.
      if (!fixedIdentity && ((!authored && aimHold > 0.14) || a.charge > 0)) cast = 0;
      refill = approach(refill, a.fill ? 1 : 0, dt, 14);
      const moving =
        clock.base === "run" ||
        clock.base === "start" ||
        clock.base === "burst_run";
      const following = !!cursor && !a.fill && !a.swap && !a.out && !cast;
      const aiming = (authored ? shooting : following || aimHold > 0) || !!a.charge || a.hose >= 0;
      const aimX = following ? cursor.x - root.position.x : 0;
      const aimZ = following ? cursor.z - root.position.z : 0;
      const aimAngle = following
        ? aimX * aimX + aimZ * aimZ > 0.36 ? Math.atan2(aimZ, aimX) : heading
        : a.angle;
      const locomotionAngle = Math.atan2(clock.dz, clock.dx);
      const targetAngle =
        a.slide && !aiming
          ? a.slideAngle
          : moving && !aiming && !cast
            ? locomotionAngle
            : authored && !aiming && !cast && !a.fill ? heading : aimAngle;
      const rotation = Math.atan2(
        Math.sin(targetAngle - heading),
        Math.cos(targetAngle - heading),
      );
      heading += rotation * -Math.expm1(-dt * 22);
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      normal.setFromMatrixColumn(camera.matrixWorld, 2);
      const cx = Math.cos(aiming ? aimAngle : heading),
        cz = Math.sin(aiming ? aimAngle : heading);
      const sx = cx * right.x + cz * right.z;
      const sy = cx * up.x + cz * up.z;
      const moveX = clock.dx * right.x + clock.dz * right.z;
      const moveY = clock.dx * up.x + clock.dz * up.z;
      if (inMatch && dt > 0) {
        direction = facing(sx, sy, direction);
        if (moving) travelDirection = facing(moveX, moveY, travelDirection);
        if (Math.abs(sx) > 0.17) lookX = Math.sign(sx);
        flip =
          direction === "left" ||
          ((direction === "back" || direction === "front") && lookX < 0);
      }
      const next = actionOf({
        out: !!a.out,
        win,
        skill: cast > 0,
        reload: !!a.swap,
        refill: a.fill,
        shooting,
        hit: hit > 0.78,
        celebrate: celebrate > 0,
        passive: passive > 0,
      });
      if (next !== action) {
        action = next;
        actionAt = age;
      }
      const elapsed = age - actionAt;
      const rear = direction === "back";
      const side = direction === "left" || direction === "right";
      const dark =
        id === "finn" &&
        !a.out &&
        a.skill.frost === 0 &&
        (a.skill.waterBurstUntil > (matchTime ?? Infinity) || evil > 0);
      if (wasDark && !dark && !a.out) finnReturn = 0.32;
      wasDark = dark;
      finnReturn = Math.max(0, finnReturn - dt);
      const cycle = rear
        ? profile.clips.back
        : side
          ? profile.clips.side
          : profile.clips.front;
      let frame: number = rear
        ? FRAME.back
        : inMatch && (side || aiming)
          ? FRAME.side
          : FRAME.front;
      if (moving) {
        frame = frameAt(cycle, clock.phase);
        if (clock.base === "burst_run" && side && clock.phase < 0.24)
          frame = FRAME.burst;
        if (dark)
          frame = rear
            ? FRAME.darkBack
            : clock.phase < 0.72
              ? FRAME.burst
              : FRAME.darkIdle;
      } else if (dark) frame = FRAME.darkIdle;
      if (clock.base === "start" && side)
        frame = frameAt(profile.clips.start, clock.age);
      if (clock.base === "stop" && side)
        frame = frameAt(profile.clips.stop, clock.age);
      if (clock.base === "slide") {
        frame = a.slide / RULES.slideTime > 0.85 ? FRAME.compression : FRAME.slide;
        const slideX =
          Math.cos(a.slideAngle) * right.x + Math.sin(a.slideAngle) * right.z;
        flip = slideX < -0.06 || (Math.abs(slideX) <= 0.06 && lookX < 0);
      }
      if (action === "skill") frame = frameAt(profile.clips.skill, cast);
      if (
        action === "victory" ||
        (action === "celebrate" && !moving && !aiming && clock.base === "idle")
      )
        frame = frameAt(profile.clips.celebrate, elapsed);
      if (clock.base === "surrender")
        frame = frameAt(profile.clips.surrender, clock.age);
      if (!moving && !rear && !dark && clock.base === "idle") {
        if (action === "shoot") frame = frameAt(profile.clips.shoot, elapsed);
        else if (action === "reload")
          frame = frameAt(profile.clips.reload, elapsed);
        else if (action === "refill")
          frame = frameAt(profile.clips.refill, elapsed);
      }
      if (
        id === "finn" &&
        !moving &&
        !side &&
        !rear &&
        !aiming &&
        action === "none" &&
        age % 3.5 > 3.27
      )
        frame = 18;
      if (dark && cast <= 0 && !a.slide) {
        const swim = moving ? travelDirection : direction;
        frame =
          swim === "back"
            ? 24 + (Math.floor(age * 9) % 3)
            : swim === "front"
              ? FRAME.darkIdle
              : FRAME.burst;
        if (swim === "left" || swim === "right") flip = swim === "left";
      }
      if (finnReturn > 0 && cast <= 0 && !a.out) frame = FRAME.celebrate;
      const sliding = clock.base === "slide";
      if (sliding && !wasSliding) {
        slideDirection = facing(
            Math.cos(a.slideAngle) * right.x + Math.sin(a.slideAngle) * right.z,
            Math.cos(a.slideAngle) * up.x + Math.sin(a.slideAngle) * up.z,
            travelDirection,
        );
      }
      const travel = sliding ? slideDirection : travelDirection;
      const transition = clock.base === "stop" && !shooting;
      const entering = entryAge !== undefined && entryAge < 0.82 && !a.out;
      const poseAction = entering ? "entrance" : dark && !sliding && action !== "skill" && action !== "refill" ? "dark" : action;
      const phase = clock.base === "surrender" ? Math.min(1, clock.age / 0.38) :
        entering ? entryAge / 0.82 : action === "skill" ? cast :
        action === "refill" ? (moving && reviewAtlas?.clips.refillMoving ? clock.phase : Math.min(0.999, elapsed / 0.46)) :
        transition ? Math.min(0.999, clock.age / 0.13) :
        sliding ? 1 - a.slide / RULES.slideTime :
        moving ? clock.phase :
        (elapsed / (shooting ? 0.34 : 1.38)) % 1;
      const candidate = (authored || fixedIdentity || (entering && reviewAtlas)) &&
        (poseAction !== "dark" || reviewAtlas.clips.special?.dark)
        ? wholeBodyCel(reviewAtlas.clips, clock.base, travel, direction, shooting, phase, poseAction)
        : undefined;
      if (moving) gaitFrames = candidate?.count ?? 4;
      muzzle = candidate && reviewAtlas?.muzzles[candidate.frame];
      if (candidate) flip = candidate.mirror;
      const pose: GripFrame = profile.frames[frame === 24 || frame === 25 || frame === 26 ? FRAME.darkBack : frame];
      const pivot: Pixel = candidate ? [128, 232] : pose.pivot as unknown as Pixel;
      const compression =
        clock.base === "start"
          ? Math.max(0, 0.09 - clock.age) * 0.66
          : clock.base === "stop"
            ? Math.max(0, 0.1 - clock.age) * 0.51
            : 0;
      const reaction =
        action === "hit" ? Math.max(0, 0.14 - elapsed) * 0.61 : 0;
      const breath =
        clock.base === "idle" ? Math.sin(age * 4.1 + a.id) * 0.019 : 0;
      inkX = approach(inkX, 1 + compression + reaction + burstPop * 0.12, dt);
      inkY = approach(inkY, 1 - compression - reaction + breath, dt);
      const lift =
        finnReturn > 0
          ? Math.sin((finnReturn / 0.32) * Math.PI) * 0.26
          : frame === FRAME.celebrate
            ? Math.sin(Math.min(1, elapsed / 0.64) * Math.PI) * 0.18
            : 0;
      lean = approach(
        lean,
        (moving ? -moveX * profile.lean : 0) +
          reaction * 0.35 +
          (candidate && moving ? 0 : Math.max(-0.11, Math.min(0.11, -rotation * 0.12))),
        dt,
      );
      if (candidate && reviewAtlas) {
        setFrame(sprite, candidate.frame, flip, reviewAtlas.texture, reviewAtlas.columns, reviewAtlas.rows);
      } else setFrame(sprite, frame);
      sprite.quaternion
        .copy(camera.quaternion)
        .multiply(facingSpin.setFromAxisAngle(zAxis, lean));
      sprite.scale.set(profile.size * inkX, profile.size * inkY, 1);
      pivotAdjust
        .set((0.5 - pivot[0] / 256) * (flip ? -1 : 1), pivot[1] / 256 - 0.5, 0)
        .multiply(sprite.scale)
        .applyQuaternion(sprite.quaternion);
      sprite.position.copy(pivotAdjust).addScaledVector(up, lift);
      sprite.position.y += 0.147;
      if (dizzy.visible) {
        dizzy.position
          .copy(sprite.position)
          .addScaledVector(up, sprite.scale.y * 0.39);
        dizzy.quaternion.copy(camera.quaternion);
        for (const [i, star] of dizzy.children.entries()) {
          const orbit = age * 7 + (i * Math.PI * 2) / 3;
          star.position.set(
            Math.cos(orbit) * 0.46,
            0.17 + Math.sin(orbit) * 0.13,
            0.32 + Math.sin(orbit) * 0.1,
          );
          star.rotation.z = Math.sin(orbit) * 0.55;
          star.scale.setScalar(0.115 + i * 0.022);
        }
      }

      const uniforms = sprite.material.uniforms;
      uniforms.veil.value = veil;
      const since = (matchTime ?? age) - a.skill.aliveSince;
      uniforms.rimBoost.value = 1 - T.MathUtils.smoothstep(since, 0.64, 1.1);
      const highlight = Math.min(
        1,
        passive * 0.73 + celebrate * 1.1 + burstPop * 1.3 + (burst ? 0.31 : 0),
      );
      sprite.material.uniforms.highlight.value = highlight;
      sprite.material.uniforms.wet.value = a.wet / 100;
      const active =
        inMatch &&
        !a.out &&
        !veil &&
        frame !== FRAME.celebrate &&
        frame !== FRAME.skill;
      const chargeTilt =
        refill +
        (action === "reload"
          ? Math.sin(Math.PI * Math.min(1, elapsed / RULES.swapTime)) * 0.78
          : 0);
      const aimSlope = Math.atan2(sy, Math.max(0.6, Math.abs(sx)));
      const cursorTarget = following ? cursor : undefined;
      kit.pose(
        pose,
        sprite,
        flip,
        rear,
        a.weapon,
        shot,
        aimSlope - lean,
        active && a.hose < 0 && !dark && !candidate,
        pose.pack,
        chargeTilt,
        cursorTarget,
        camera,
      );

      // Paint the hand silhouettes above the independently equipped toy.
      palms.visible = kit.gun.visible && !rear;
      if (palms.visible) {
        setFrame(palms, frame);
        palms.position.copy(sprite.position).addScaledVector(normal, 0.078);
        palms.scale.copy(sprite.scale);
        palms.quaternion.copy(sprite.quaternion);
        palms.material.uniforms.palm.value.fromArray(pose.main);
        palms.material.uniforms.support.value.fromArray(pose.carry ? pose.main : pose.support);
        palms.material.uniforms.wet.value = a.wet / 100;
        palms.material.uniforms.highlight.value = highlight;
      }
      kit.goggles.visible = active && !rear && a.gear.has("goggles");
      kit.coat.visible = active && a.gear.has("coat");
      if (kit.goggles.visible)
        syncDecal(kit.goggles, pose.head, 0.66, 0.38, 0.031);
      if (kit.coat.visible)
        syncDecal(
          kit.coat,
          pose.chest,
          profile.size * 0.31,
          profile.size * 0.24,
          0.022,
        );
      gear.pack.visible = active && a.gear.has("pack");
      // Purchased tank follows the painted harness rather than an absolute height.
      if (gear.pack.visible) {
        gear.pack.position.copy(kit.packPoint());
        gear.pack.quaternion.setFromAxisAngle(yAxis, -a.angle);
      }
      if (shield) {
        shield.visible = a.skill.shield > 0 && !a.out;
        shield.position.set(0, 1.16, 0);
        shield.quaternion.copy(camera.quaternion);
        shield.scale.setScalar(1.35 + Math.sin(time * 8) * 0.049);
      }
      wake.update(
        dt,
        root.position,
        camera,
        clock.speed,
        moving && !a.out && (burst || reviveReady || passive > 0.46),
        reduced,
      );
      if (ribbons) {
        ribbons.mesh.visible = moving && burst && !a.out;
        if (ribbons.mesh.visible) {
          syncDecal(ribbons.mesh, pose.pack, 1, 1, -0.042);
          ribbons.update(age, clock.speed, flip, burst);
        }
      }
    },
  };
}

// Two bent triangles strips taper in opposite phases. Vertex buffers are reused.
class RibbonTrails {
  readonly mesh = new T.Group();
  private readonly strokes: {
    ribbon: T.Mesh;
    outline: T.Mesh;
    vertices: Float32Array;
  }[];
  constructor(parent: T.Group) {
    parent.add(this.mesh);
    this.strokes = Array.from({ length: 2 }, () => {
      const geometry = new T.BufferGeometry();
      const vertices = new Float32Array(11 * 2 * 3);
      geometry.setAttribute(
        "position",
        new T.BufferAttribute(vertices, 3).setUsage(T.DynamicDrawUsage),
      );
      const indices: number[] = [];
      for (let i = 0; i < 10; i++)
        indices.push(
          i * 2,
          i * 2 + 1,
          i * 2 + 2,
          i * 2 + 2,
          i * 2 + 1,
          i * 2 + 3,
        );
      geometry.setIndex(indices);
      const outline = new T.Mesh(geometry, ribbonRim);
      outline.position.z = -0.008;
      outline.scale.y = 1.22;
      const ribbon = new T.Mesh(geometry, ribbonInk);
      ribbon.frustumCulled = outline.frustumCulled = false;
      this.mesh.add(outline, ribbon);
      return { ribbon, outline, vertices };
    });
  }
  update(
    time: number,
    speed: number,
    flip: boolean,
    burst: boolean,
  ) {
    const length = 0.6 + Math.min(1, speed / 8) * 0.51;
    for (const [index, stroke] of this.strokes.entries()) {
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const curve =
          Math.sin(t * 4.8 - time * (burst ? 16 : 7) + index * 0.86) * t * 0.19;
        const y =
          curve - (1 - Math.min(1, speed / 6)) * t * 0.34 + index * t * 0.27;
        const width = (0.14 - 0.095 * t) * Math.min(1, t * 7);
        const x = -t * length * (index ? 0.91 : 1) * (flip ? -1 : 1);
        stroke.vertices.set([x, y - width, 0, x, y + width, 0], i * 6);
      }
      stroke.ribbon.geometry.attributes.position.needsUpdate = true;
    }
  }
  dispose() {
    for (const stroke of this.strokes) stroke.ribbon.geometry.dispose();
  }
}
