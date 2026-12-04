import { clipPlayback } from "./clip-playback.ts";
import * as T from "three";
import { CREW, RULES, WEAPONS, type CrewId, type Weapon } from "./config.ts";
import { crewStats } from "./growth.ts";
import { finnSwimming, shadowReady, type Actor } from "./game.ts";
import {
  actionOf,
  facing,
  celPoint,
  MotionClock,
  TravelFacing,
  TurnClock,
  turnDuration,
  type Facing,
  type Locomotion,
  type Pixel,
} from "./comic-motion.ts";
import { mountComicKit } from "./comic-grip.ts";
import { ComicWake } from "./comic-wake.ts";
import { SpriteTrigger, selectBodyClip, frameIndex, type PoseAction, type WholeBodyClips } from "./whole-body-motion.ts";
import type { CrewReview } from "./crew-review.ts";
import profiles from "../assets/characters/rendering.json";
import type { GripFrame } from "./comic-grip.ts";

const characterSampling = .63;
let multisampling = true;
export function setComicMultisampling(enabled: boolean) { multisampling = enabled; }
const reviews = new Map<CrewId, CrewReview>();
const reviewPending = new Map<CrewId, Promise<void>>();
function warmReview(id: CrewId) {
  let pending = reviewPending.get(id);
  if (!pending) {
    pending = import("./crew-review.ts").then(async ({ loadCrewReview }) => {
      const review = await loadCrewReview(id);
      if (!review) throw new Error(`缺少角色图集 ${id}`);
      reviews.set(id, review);
    }).catch((error: unknown) => {
      reviewPending.delete(id);
      throw error;
    });
    reviewPending.set(id, pending);
  }
  return pending;
}
export async function prepareComic(id: CrewId) {
  try {
    await warmReview(id);
  } catch (error) {
    throw new Error(`${CREW[id].name}的动画加载失败，请重试。`, { cause: error });
  }
  return reviews.get(id)!.atlas.value;
}

export async function upgradeComic(id: CrewId, maxTextureSize: number, signal: AbortSignal) {
  await warmReview(id);
  const review = reviews.get(id)!;
  if (signal.aborted || review.full || Math.max(review.cellSize[0] * review.columns, review.cellSize[1] * review.rows) > maxTextureSize)
    return false;
  const { upgradeCrewReview } = await import("./crew-review.ts");
  return upgradeCrewReview(id, review, signal);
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
const watchInk = new T.MeshBasicMaterial({ color: 0xffffb0, toneMapped: false });
const watchFloor = new T.BufferGeometry().setFromPoints(
  Array.from({ length: 12 }, (_, index) => {
    const angle = index * Math.PI / 6;
    return [index % 3 ? .76 : .64, .88].map((r) => new T.Vector3(Math.cos(angle) * r, .20, Math.sin(angle) * r));
  }).flat(),
);
const watchFace = new T.RingGeometry(.53, 1, 16);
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
  if (reviews.has(id)) onReady();
  else void warmReview(id).then(onReady, (error: unknown) => {
    console.warn(`角色 ${id} 的图集加载失败`, error);
    fallback?.();
  });
}

const vertexShader = `
  uniform vec2 cell;
  uniform vec2 grid;
  uniform vec2 cellSize;
  uniform vec2 cellOrigin;
  uniform float mirror;
  uniform vec4 bounds;
  varying vec2 vUv;
  varying vec2 px;
  void main(){
    px=mix(clamp(bounds.xy,0.,256.),clamp(bounds.zw,0.,256.),vec2(uv.x,1.-uv.y));
    vec2 source=px-cellOrigin;
    source.y=cellSize.y-source.y;
    vUv=(source/cellSize+cell)/grid;
    vec2 part=vec2(mix(px.x,256.-px.x,mirror),256.-px.y)/256.-.5;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(part,position.z,1.);
  }
`;
const fragmentShader = `
  uniform sampler2D atlas;
  uniform vec3 tint;
  uniform float wet;
  uniform float highlight;
  uniform float clockGlow;
  uniform float timeEcho;
  uniform vec4 palm;
  uniform vec4 support;
  uniform vec4 bounds;
  uniform float veil;
  uniform float rimBoost;
  uniform float rimEnabled;
  uniform float sampling;
  uniform vec2 cell;
  uniform vec2 grid;
  uniform vec2 cellSize;
  varying vec2 vUv;
  varying vec2 px;
  vec2 sampleDx;
  vec2 sampleDy;
  vec4 cellSample(sampler2D image,vec2 uv){
    vec2 cellPixel=1./(cellSize*grid);
    vec2 first=cell/grid+cellPixel*.5;
    return textureGrad(image,clamp(uv,first,first+(cellSize-1.)*cellPixel),sampleDx,sampleDy);
  }
  void main(){
    vec2 footprint=4./(cellSize*grid);
    // Prevent coarse mip levels from reading the adjacent drawing. Keep
    // anisotropic pixel footprint separate from the outline thickness.
    sampleDx=clamp(dFdx(vUv)*sampling,-footprint,footprint);
    sampleDy=clamp(dFdy(vUv)*sampling,-footprint,footprint);
    if (veil>.01 && fract(dot(mod(floor(gl_FragCoord.xy),vec2(4.)),vec2(.3125,.1875))) < veil*.78) discard;
    if (palm.z>0.) {
      float inside=min(length((px-palm.xy)/palm.zw),length((px-support.xy)/support.zw));
      if (inside>1.) discard;
    }
    vec4 tex=cellSample(atlas,vUv);
    if(timeEcho>0.) {
      if(tex.a<.2) discard;
      gl_FragColor=vec4(1.,.62,.15,timeEcho*tex.a);
      #include <colorspace_fragment>
      return;
    }
    float transition=clamp(fwidth(tex.a)*.55,.11,.24);
    float body=smoothstep(.50-transition,.50+transition,tex.a);
    float outline=0.;
    if (body < .99 && palm.z<=0. && rimEnabled>=.5) {
      vec2 pixel=1./(cellSize*grid);
      vec2 edge=clamp(vec2(length(vec2(sampleDx.x,sampleDy.x)),length(vec2(sampleDx.y,sampleDy.y)))*(.75+rimBoost*.72),pixel*.90,pixel*3.4);
      float alpha=max(max(cellSample(atlas,vUv+vec2(edge.x,0.)).a,cellSample(atlas,vUv-vec2(edge.x,0.)).a),
        max(cellSample(atlas,vUv+vec2(0.,edge.y)).a,cellSample(atlas,vUv-vec2(0.,edge.y)).a));
      outline=smoothstep(.46-transition,.46+transition,alpha);
    }
    float coverage=max(body,outline);
    if (coverage < .035) discard;
    vec3 ink=mix(tex.rgb,tex.rgb*vec3(.76,.90,1.08),wet);
    ink=mix(ink,vec3(.35,.16,.70),veil*.76);
    ink=mix(ink,ink*.73+tint*.40,highlight*.48);
    float gold=smoothstep(.17,.47,tex.r-tex.b)*smoothstep(.32,.65,tex.g)*smoothstep(.04,.29,tex.g-tex.b);
    ink=mix(ink,vec3(1.,.86,.35),clockGlow*gold*.82);
    vec3 paper=mix(vec3(.99,.99,1.),vec3(1.,.68,.07),clockGlow);
    gl_FragColor=vec4(mix(paper,ink,body/max(.001,coverage)),coverage);
    #include <colorspace_fragment>
  }
`;

type Gear = { pack: T.Group };
type PreviewClip = {
  state: Locomotion;
  travel: Facing;
  aim: Facing;
  action: PoseAction;
  equipment?: Weapon | "hose";
};

export function createComic(id: CrewId, root: T.Group, gear: Gear) {
  const reviewAtlas = reviews.get(id);
  if (!reviewAtlas) return;
  const profile = profiles[id];
  const card = new T.Group();
  root.add(card);
  const make = () => {
    const material = new T.ShaderMaterial({
      uniforms: {
        atlas: reviewAtlas.atlas,
        cell: { value: new T.Vector2() },
        grid: { value: new T.Vector2(reviewAtlas.columns, reviewAtlas.rows) },
        cellSize: { value: new T.Vector2(...reviewAtlas.cellSize) },
        cellOrigin: { value: new T.Vector2(...reviewAtlas.cellOrigin) },
        mirror: { value: 0 },
        wet: { value: 0 },
        tint: { value: new T.Color(profile.trail) },
        veil: { value: 0 },
        rimBoost: { value: 0 },
        rimEnabled: { value: 1 },
        sampling: { value: characterSampling },
        highlight: { value: 0 },
        clockGlow: { value: 0 },
        timeEcho: { value: 0 },
        palm: { value: new T.Vector4() },
        support: { value: new T.Vector4() },
        bounds: { value: new T.Vector4(0, 0, 256, 256) },
      },
      vertexShader,
      fragmentShader,
      side: T.DoubleSide,
      alphaToCoverage: multisampling,
      transparent: !multisampling,
      depthWrite: multisampling,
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
  const echo = id === "overclock" ? (() => {
    const mesh = make();
    mesh.visible = false;
    mesh.material.transparent = true;
    mesh.material.depthWrite = false;
    mesh.material.alphaToCoverage = false;
    return { mesh, at: -Infinity, origin: new T.Vector3(), offset: new T.Vector3() };
  })() : undefined;
  const dial = id === "overclock" ? new T.Mesh(watchFace, watchInk) : undefined;
  const dialFloor = dial ? new T.LineSegments(watchFloor, watchInk) : undefined;
  if (dial && dialFloor) card.add(dial, dialFloor);
  let rewindAt = -Infinity, flashAt = -Infinity;
  const wake = new ComicWake(root, profile.trail);
  const kit = mountComicKit(card);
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
  const debugPose = {
    id, equipment: "", state: "", action: "", travel: "front", aim: "front",
    frame: 0, frames: 0, phase: 0, source: "", clip: [] as readonly number[],
    preview: null as PreviewClip | null,
    previewStep: null as number | null, previewPhase: null as number | null,
    period: 0, gun: false, actual: "", name: "", clock: "", fallback: "", interrupted: "", cycle: 0,
    rim: true, sampling: characterSampling,
  };
  const clock = new MotionClock();
  const overclockTravel = id === "overclock" ? new TravelFacing() : undefined;
  let refillPoseDirection: Facing = "right";
  let refillPhase = 0;
  const spriteTrigger = new SpriteTrigger();
  const turn = new TurnClock();
  let direction: Facing = "front",
    flip = false,
    travelDirection: Facing = "front",
    slideDirection: Facing = "front",
    age = 0,
    actionAt = 0;
  let action: ReturnType<typeof actionOf> = "none";
  let previousMatchTime: number | undefined;
  let finnReturn = 0;
  let wasDark = false;
  let returnAt = -Infinity;
  let realOut = false;
  let previousClip = "";
  let previousBase = "";
  let cycles = 0;
  let sampledClock = "";
  let previousLoop = false;
  let previousPhase = 0;
  let chosenFrom: WholeBodyClips | undefined;
  let chosenBase: Locomotion | undefined;
  let chosenTravel: Facing | undefined;
  let chosenAim: Facing | undefined;
  let chosenAction: PoseAction | undefined;
  let chosenArmed = false;
  let chosenClip: ReturnType<typeof selectBodyClip>;
  let bucketAt = -Infinity;
  let lastShot = -Infinity;
  let shot = 0,
    burstPop = 0,
    celebrate = 0,
    passive = 0,
    evil = 0;
  let heading = 0,
    lean = 0,
    inkX = 1,
    inkY = 1,
    refill = 0;
  let spriteFrame = -1, spriteMirror = false;
  const setFrame = (
    mesh: typeof sprite,
    index: number,
    mirror = flip,
  ) => {
    mesh.material.uniforms.cell.value.set(
      index % reviewAtlas.columns,
      reviewAtlas.rows - 1 - Math.floor(index / reviewAtlas.columns),
    );
    mesh.material.uniforms.mirror.value = +mirror;
    const bounds = reviewAtlas.bounds[index];
    if (bounds) mesh.material.uniforms.bounds.value.set(
      bounds[0] - 9, bounds[1] - 9, bounds[2] + 9, bounds[3] + 9,
    );
  };
  const anchors: GripFrame = {
    pivot: [128, 232], head: [128, 96], pack: [107, 142], chest: [128, 146],
    main: [146, 156], support: [171, 153], grip: false, carry: false,
  };
  const heldPose = { ...anchors, main: [0, 0], support: [0, 0], grip: true };
  const pivot: Pixel = [128, 232];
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
    debug: debugPose,
    signal(event: string) {
      if (event === "celebrate") celebrate = 0.72;
      else if (event === "return" || event === "shadow-return") returnAt = age;
      else if (event === "finn-water") passive = 0.64;
      else if (event === "time-rewind") rewindAt = age;
      else if (event === "time-accelerate") flashAt = age;
      else if (event === "momentum" || event === "surge") burstPop = 0.38;
      else if (event === "shot" || event === "beam" || event === "bucket") {
        shot = 1;
        lastShot = age;
        if (event === "bucket") bucketAt = age;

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
      echo?.mesh.material.dispose();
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
      beam = false,
    ) {
      const inMatch = matchTime !== undefined;
      // FX can cap their integration step, but a slow frame still covers the
      // full simulation distance. Use the match clock for the gait sample.
      if (dt > 0 && inMatch && previousMatchTime !== undefined)
        dt = Math.max(dt, Math.min(0.35, matchTime - previousMatchTime));
      previousMatchTime = matchTime;
      const veilLeft = a.skill.veilUntil - (matchTime ?? Infinity);
      const veil =
        veilLeft > 0
          ? Math.min(
              1,
              (crewStats(a, "shadow").duration - veilLeft) / CREW.shadow.fade,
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
        speedLimit: RULES.speedLimit * (id === "overclock" ? 1.6 : 1.2),
        minStridePeriod: id === "overclock" ? .56 : .43,
        gaitFrames: id === "overclock" ? 8 : undefined,
      });
      age += dt;
      celebrate = Math.max(0, celebrate - dt);
      passive = Math.max(0, passive - dt);
      burstPop = Math.max(0, burstPop - dt);
      shot *= Math.exp(-dt * 16);

      if (a.out && !realOut) {
        spriteTrigger.clear();
        lastShot = bucketAt = returnAt = -Infinity;
        shot = passive = celebrate = burstPop = refill = finnReturn = 0;
      }
      if (!a.out && realOut) returnAt = age;
      realOut = Boolean(a.out);
      const triggered = !realOut && spriteTrigger.update(
        age, dt, a.weapon === "charge" && a.hose < 0 ? false : trigger,
        lastShot, a.hose >= 0 ? RULES.hoseInterval : WEAPONS[a.weapon].interval,
      );
      const shooting = triggered || beam;
      refill = approach(refill, a.fill ? 1 : 0, dt, 14);
      const moving =
        clock.base === "run" ||
        clock.base === "start" ||
        clock.base === "burst_run";
      const following = !!cursor && !a.fill && !a.swap && !a.out && !cast;
      const aiming = shooting || a.charge > 0 || a.hose >= 0;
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
            : !aiming && !cast && !a.fill ? heading : aimAngle;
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
      const projectedY = clock.dx * up.x + clock.dz * up.z;
      const moveY = id === "overclock" ? projectedY / Math.max(.1, Math.hypot(up.x, up.z)) : projectedY;
      if (inMatch && dt > 0) {
        direction = facing(sx, sy, direction);
        const starting = clock.base === "start";
        const nextTravel = moving
          ? overclockTravel?.update(moveX, moveY, travelDirection, dt, starting && clock.age === 0) ??
            facing(moveX, moveY, travelDirection)
          : travelDirection;
        turn.update(dt, travelDirection, nextTravel, moving && !(overclockTravel && starting) &&
          !aiming && !a.fill && !a.swap && !cast);
        travelDirection = nextTravel;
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
      const overclockRefill = id === "overclock" && next === "refill";
      if (overclockRefill) {
        if (action !== "refill") {
          refillPhase = 0;
          refillPoseDirection = (moving ? travelDirection : direction) === "left" ? "left" : "right";
        }
        refillPhase = (refillPhase + dt / (a.clockwork?.action === "refill" ? .36 : .66)) % 1;
      }
      if (next !== action) {
        action = next;
        actionAt = age;
      }
      const elapsed = age - actionAt;
      const dark = finnSwimming(a, matchTime ?? 0);
      if (wasDark && !dark && !a.out) finnReturn = 0.32;
      wasDark = dark;
      finnReturn = Math.max(0, finnReturn - dt);
      const sliding = clock.base === "slide";
      if (sliding && !wasSliding) {
        slideDirection = facing(
            Math.cos(a.slideAngle) * right.x + Math.sin(a.slideAngle) * right.z,
            Math.cos(a.slideAngle) * up.x + Math.sin(a.slideAngle) * up.z,
            travelDirection,
        );
      }
      const preview = import.meta.env.DEV ? debugPose.preview : null;
      const equipment = preview?.equipment ?? (a.hose >= 0 ? "hose" : a.weapon);
      const equipmentClips = reviewAtlas.equipment?.[equipment];
      const slideExit = clock.base === "slide_exit";
      const turning = !preview && !sliding && !slideExit && turn.elapsed < turnDuration && Boolean((equipmentClips ?? reviewAtlas.clips).turn);
      const travel = preview?.travel ?? (turning ? turn.from : sliding || slideExit ? slideDirection : travelDirection);
      const entering = entryAge !== undefined && entryAge < 0.82 && !a.out;
      const fasterReturn = a.clockwork?.action === "return";
      const returning = !a.out && age - returnAt < (fasterReturn ? CREW.overclock.returnAnimation : .62);
      const pouring = equipment === "bucket" && age - bucketAt < 0.38;
      const poseAction = preview?.action ?? (realOut ? "none" : returning ? "return" :
        entering ? "entrance" : (!sliding && !slideExit && action === "skill") || action === "victory" ? action :
        pouring ? "pour" : dark && !slideExit && action !== "refill" && action !== "reload" ? "dark" : action);
      const aim = preview?.aim ?? (overclockRefill ? refillPoseDirection : turning ? turn.to : direction);
      const base = preview?.state ?? (turning && !returning ? "turn" : clock.base);
      const armed = preview ? preview.action === "shoot" : aiming;
      const identity = base === "surrender" || poseAction === "entrance" ||
        poseAction === "return" || poseAction === "dark" || poseAction === "skill" || poseAction === "victory";
      const kitClips = identity ? undefined : equipmentClips;
      const clips = kitClips ?? reviewAtlas.clips;
      if (clips !== chosenFrom || base !== chosenBase || travel !== chosenTravel ||
          aim !== chosenAim || armed !== chosenArmed || poseAction !== chosenAction) {
        chosenFrom = clips;
        chosenBase = base;
        chosenTravel = travel;
        chosenAim = aim;
        chosenArmed = armed;
        chosenAction = poseAction;
        chosenClip = selectBodyClip(clips, base, travel, aim, armed, poseAction);
      }
      const candidate = chosenClip ??
        (base === "turn" ? selectBodyClip(clips, clock.base, travelDirection, direction, armed) : undefined);
      // Missing surrender art must never display a moving or firing character.
      sprite.visible = Boolean(candidate);
      if (!candidate) {
        muzzle = undefined;
        kit.gun.visible = palms.visible = false;
        return;
      }
      const rear = base !== "turn" && (candidate.name.startsWith("verticalRun.") ? travel : aim) === "back";
      const gaitPeriod = Math.max(id === "overclock" ? .56 : .43,
        RULES.baseSpeed / (Math.max(clock.speed, RULES.baseSpeed * .85) * profile.steps * 1.08));
      const timeline = clipPlayback(candidate.clock, {
        gait: clock.phase, gaitPeriod, baseAge: clock.age,
        elapsed: candidate.clock === "idle" || candidate.clock === "darkIdle" ? age : elapsed, cast,
        turnAge: turn.elapsed, entryAge: entryAge ?? 0, returnAge: age - returnAt,
        pourAge: age - bucketAt, slide: a.slide, fasterReturn, fasterRefill: a.clockwork?.action === "refill",
      });
      const phase = preview && debugPose.previewPhase !== null ? debugPose.previewPhase :
        !preview && overclockRefill && (candidate.name.startsWith("refill.") || candidate.name.startsWith("refillMoving."))
          ? refillPhase : timeline.phase;
      const shownFrame = import.meta.env.DEV && preview && debugPose.previewStep !== null
        ? candidate.indices[((debugPose.previewStep % candidate.indices.length) + candidate.indices.length) % candidate.indices.length]!
        : frameIndex(candidate.indices, phase, candidate.clock);
      muzzle = !a.out && (equipment === "manual" || equipment === "bucket" || id === "overclock" && equipment !== "hose")
        ? reviewAtlas.muzzles[shownFrame] : undefined;
      flip = candidate.mirror;
      const grip = reviewAtlas.grips?.[shownFrame];
      if (grip) {
        heldPose.main[0] = grip[0];
        heldPose.main[1] = grip[1];
        heldPose.support[0] = grip[2];
        heldPose.support[1] = grip[3];
      }
      const pose = grip ? heldPose : anchors;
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
          : 0;
      lean = approach(
        lean,
        (moving ? -moveX * profile.lean : 0) +
          reaction * 0.35 +
          (candidate && moving ? 0 : Math.max(-0.11, Math.min(0.11, -rotation * 0.12))),
        dt,
      );
      if (shownFrame !== spriteFrame || flip !== spriteMirror) {
        setFrame(sprite, shownFrame);
        spriteFrame = shownFrame;
        spriteMirror = flip;
      }
      if (import.meta.env.DEV) {
        debugPose.equipment = equipment;
        debugPose.state = base;
        debugPose.action = poseAction;
        debugPose.travel = travel;
        debugPose.aim = aim;
        debugPose.frame = shownFrame;
        debugPose.frames = candidate.indices.length;
        const name = `${kitClips ? equipment : "crew"}/${candidate.name}`;
        if (name !== previousClip) {
          debugPose.interrupted = previousClip && !previousLoop && previousPhase < 0.98
            ? `${previousClip} → ${name} (${previousBase} → ${base}/${poseAction})` : "";
        }
        if (candidate.clock !== sampledClock) cycles = 0;
        else if (timeline.loop && phase < previousPhase) cycles++;
        sampledClock = candidate.clock;
        previousClip = name;
        previousBase = base;
        previousPhase = phase;
        previousLoop = timeline.loop;
        debugPose.name = name;
        debugPose.actual = clock.base + "/" + action;
        debugPose.clock = candidate.clock;
        debugPose.fallback = candidate.fallback || (
          poseAction === "pour" && candidate.clock !== "pour" && !candidate.name.startsWith("pourSlide") ? "missing pour for locomotion" :
          poseAction === "reload" && !candidate.name.startsWith("reload") && !candidate.name.startsWith("special.reload") ? "missing reload art" : "");
        debugPose.cycle = cycles;
        debugPose.clip = candidate.indices;
        debugPose.phase = phase;
        debugPose.period = timeline.period;
        debugPose.source = `assets/characters/review/${id}.webp`;
      }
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
      if (import.meta.env.DEV) {
        uniforms.rimEnabled.value = Number(debugPose.rim);
        uniforms.sampling.value = debugPose.sampling;
        palms.material.uniforms.sampling.value = debugPose.sampling;
      }
      uniforms.veil.value = veil;
      const since = (matchTime ?? age) - a.skill.aliveSince;
      const watch = a.clockwork;
      const timeGlow = a.out || !watch ? 0 : watch.action || watch.feedbackUntil > (matchTime ?? 0) ? 1 : watch.node || watch.energy === 1 ? .92 : 0;
      uniforms.clockGlow.value = timeGlow || (watch && !a.out ? watch.energy * .28 : 0);
      if (dial && dialFloor) {
        dial.visible = !a.out && (timeGlow > 0 || (watch?.energy ?? 0) > .12);
        dialFloor.visible = !a.out && timeGlow >= .9;
        if (dial.visible) {
          const marker = reviewAtlas.watches?.[shownFrame] ?? (grip ? pose.main : [151, 121]);
          const size = timeGlow > 0 ? (age - flashAt < .19 ? .15 : .105) : .05 + (watch?.energy ?? 0) * .033;
          syncDecal(dial, marker, size, size, .071);
        }
        if (dialFloor.visible) dialFloor.rotation.y = reduced ? 0 : age * (watch?.node ? -3.8 : 1.2);
      }
      const timeMovement = watch?.action === "run" || watch?.action === "slide";
      if (echo) {
        const rewindAge = age - rewindAt;
        const rewinding = rewindAge > 0 && rewindAge < .19;
        const trail = !a.out && !reduced && timeMovement && clock.speed > 4;
        const nearRewind = Boolean(watch?.node && watch.node.until - (matchTime ?? 0) < .16);
        const echoAge = age - echo.at;
        echo.mesh.visible = !a.out && !reduced && (trail || rewinding) && echoAge < .21;
        if (echo.mesh.visible) {
          echo.mesh.position.copy(echo.origin).sub(root.position);
          if (rewinding) echo.mesh.position.multiplyScalar(1 - rewindAge * 4);
          echo.mesh.position.add(echo.offset);
          const fadeAge = rewinding ? rewindAge : echoAge;
          echo.mesh.material.uniforms.timeEcho.value = Math.max(.01, .29 * (1 - fadeAge / .22));
        }
        // Refresh the trail only after drawing its previous snapshot.
        if (!rewinding && (trail || nearRewind) && echoAge >= .095) {
          echo.at = age;
          echo.origin.copy(root.position);
          echo.offset.copy(sprite.position).addScaledVector(normal, -.06);
          echo.mesh.quaternion.copy(sprite.quaternion);
          echo.mesh.scale.copy(sprite.scale);
          setFrame(echo.mesh, shownFrame);
        }
      }
      uniforms.rimBoost.value = Math.max(timeGlow * .88, 1 - T.MathUtils.smoothstep(since, 0.64, 1.1));
      const highlight = Math.min(
        1,
        passive * 0.73 + celebrate * 1.1 + burstPop * 1.3 + (burst ? 0.31 : 0) + timeGlow * .29,
      );
      sprite.material.uniforms.highlight.value = highlight;
      sprite.material.uniforms.wet.value = a.wet / 100;
      const active =
        inMatch &&
        !a.out &&
        !veil &&
        action !== "celebrate" &&
        action !== "skill";
      const chargeTilt =
        refill +
        (action === "reload"
          ? Math.sin(Math.PI * Math.min(1, elapsed / RULES.swapTime)) * 0.78
          : 0);
      const aimSlope = Math.atan2(sy, Math.max(0.6, Math.abs(sx)));
      const cursorTarget = following && !preview && !turning ? cursor : undefined;
      kit.pose(
        pose,
        sprite,
        flip,
        rear,
        equipment === "hose" ? a.weapon : equipment,
        shot,
        aimSlope - lean,
        active && !identity && equipment !== "hose" && equipment !== "bucket" && !!grip && !(id === "overclock" && muzzle),
        pose.pack,
        chargeTilt,
        cursorTarget,
        camera,
      );

      // Paint the hand silhouettes above the independently equipped toy.
      if (import.meta.env.DEV) debugPose.gun = kit.gun.visible;
      palms.visible = kit.gun.visible && !rear;
      if (palms.visible) {
        setFrame(palms, shownFrame);
        palms.material.uniforms.bounds.value.set(
          Math.min(pose.main[0], pose.support[0]) - 13,
          Math.min(pose.main[1], pose.support[1]) - 12,
          Math.max(pose.main[0], pose.support[0]) + 13,
          Math.max(pose.main[1], pose.support[1]) + 12,
        );
        palms.position.copy(sprite.position).addScaledVector(normal, 0.078);
        palms.scale.copy(sprite.scale);
        palms.quaternion.copy(sprite.quaternion);
        palms.material.uniforms.palm.value.set(pose.main[0], pose.main[1], 12, 11);
        palms.material.uniforms.support.value.set(pose.support[0], pose.support[1], 12, 11);
        palms.material.uniforms.wet.value = a.wet / 100;
        palms.material.uniforms.highlight.value = highlight;
        palms.material.uniforms.clockGlow.value = uniforms.clockGlow.value;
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
        !a.out && ((a.slide > 0 && moving) || (moving && (burst || reviveReady || passive > 0.46)) || (timeMovement && clock.speed > 4)),
        reduced,
        a.slide > 0,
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
