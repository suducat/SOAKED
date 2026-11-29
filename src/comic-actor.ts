import * as T from "three";
import { stickerCoverage } from "./sticker-ink.ts";
import { CREW, RULES, type CrewId } from "./config.ts";
import { shadowReady, type Actor } from "./game.ts";
import {
  FRAME,
  actionOf,
  facing,
  blendStride,
  frameAt,
  celPoint,
  MotionClock,
  type Facing,
  type Pixel,
} from "./comic-motion.ts";
import { crewImage } from "./comic-assets.ts";
import { mountComicKit } from "./comic-grip.ts";
import { ComicWake } from "./comic-wake.ts";
import profiles from "../assets/characters/animation.json";
import layering from "../assets/characters/strides.json";
import type { GripFrame } from "./comic-grip.ts";

const textures = new Map<CrewId, Promise<T.Texture>>();
const ready = new Map<CrewId, T.Texture>();
const strides = new Map<CrewId, T.Texture>();
const sampler = new T.TextureLoader();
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
    onReady();
    return;
  }
  let pending = textures.get(id);
  if (!pending) {
    const load = async (file: "poses" | "stride") => {
      const tex = await sampler.loadAsync(crewImage(id, file));
      tex.colorSpace = T.SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = T.LinearFilter;
      return tex;
    };
    const movement = load("stride").then(
      (texture) => {
        strides.set(id, texture);
      },
      () => {
        console.warn(`漫画跑步图集 ${id} 加载失败。`);
      },
    );
    pending = Promise.all([load("poses"), movement]).then(([tex]) => {
      ready.set(id, tex);
      return tex;
    });
    textures.set(id, pending);
  }
  void pending.then(onReady, () => {
    console.warn(`漫画角色 ${id} 加载失败，显示角色头像。`);
    fallback?.();
  });
}

const vertexShader = `
  uniform vec2 cell;
  uniform vec2 grid;
  uniform float mirror;
  varying vec2 vUv;
  varying vec2 px;
  varying vec2 panel;
  void main(){
    vec2 tile=vec2(mix(uv.x,1.-uv.x,mirror),uv.y);
    panel=vec2(uv.x,1.-uv.y)*256.;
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
  uniform vec2 slice;
  uniform float joined;
  uniform vec2 legCell;
  uniform vec2 legNext;
  uniform float legMix;
  uniform float veil;
  uniform float rimBoost;
  uniform float legMirror;
  uniform float waist;
  uniform vec4 torso;
  uniform vec2 stepStretch;
  varying vec2 vUv;
  varying vec2 px;
  varying vec2 panel;
  uniform vec2 cell;
  uniform vec2 grid;
  uniform float mirror;
  ${stickerCoverage}
  vec4 cel(vec2 p,vec2 tile) {
    if (min(p.x,p.y)<1. || max(p.x,p.y)>255.) return vec4(0.);
    return texture2D(atlas,(vec2(p.x,256.-p.y)/256.*.992+.004+tile)/grid);
  }
  vec4 united(vec2 p) {
    vec2 pivot=vec2(128.,waist);
    vec2 d=p-pivot-torso.xy;
    vec2 q=pivot+vec2(torso.z*d.x-torso.w*d.y,torso.w*d.x+torso.z*d.y);
    q.x=mix(q.x,256.-q.x,mirror);
    vec4 body=q.y>waist+7. ? vec4(0.) : cel(q,cell);
    if (body.a>.99 || p.y<waist-13.) return body;
    float stride=smoothstep(waist+6.,229.,p.y);
    float swing=stepStretch.x*stride;
    p.x-=swing;
    p.y-=stepStretch.y*stride;
    p.x=mix(p.x,256.-p.x,legMirror);
    vec4 legs=cel(p,legCell);
    if (legMix>.015) {
      vec4 next=cel(p,legNext);
      float opacity=mix(legs.a,next.a,legMix);
      legs=vec4(mix(legs.rgb*legs.a,next.rgb*next.a,legMix)/max(opacity,.001),opacity);
    }
    float a=body.a+legs.a*(1.-body.a);
    return vec4((body.rgb*body.a+legs.rgb*legs.a*(1.-body.a))/max(a,.001),a);
  }
  void main(){
    if (veil>.01 && fract(dot(mod(floor(gl_FragCoord.xy),vec2(4.)),vec2(.3125,.1875))) < veil*.78) discard;
    if (px.y < slice.x || px.y > slice.y) discard;
    if (palm.z>0.) {
      float inside=min(length((px-palm.xy)/palm.zw),length((px-support.xy)/support.zw));
      if (inside>1.) discard;
    }
    vec4 tex=joined>.5 ? united(panel) : texture2D(atlas,vUv);
    vec2 edge=clamp(fwidth(vUv)*(1.22+rimBoost*.88),vec2(.00135,.0009),vec2(.0042,.0027));
    if (tex.a < .44) {
      if (palm.z>0.) discard;
      float coverage;
      if(joined>.5) {
        vec2 d=clamp(fwidth(panel)*(1.56+rimBoost*1.05),vec2(1.65),vec2(5.2+rimBoost*2.));
        coverage=max(max(united(panel+vec2(d.x,0.)).a,united(panel-vec2(d.x,0.)).a),
                     max(united(panel+vec2(0.,d.y)).a,united(panel-vec2(0.,d.y)).a));
        if (coverage < .47) {
          d *= .707;
          vec2 e=vec2(d.x,-d.y);
          coverage=max(max(united(panel+d).a,united(panel-d).a),
                       max(united(panel+e).a,united(panel-e).a));
        }
      } else coverage=stickerCoverage(atlas,vUv,edge);
      if(coverage<.47) discard;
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
  const motion = layering[id];
  const strideAtlas = strides.get(id);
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
        joined: { value: 0 },
        legCell: { value: new T.Vector2() },
        legNext: { value: new T.Vector2() },
        legMix: { value: 0 },
        veil: { value: 0 },
        rimBoost: { value: 0 },
        legMirror: { value: 0 },
        stepStretch: { value: new T.Vector2() },
        waist: { value: motion.join },
        torso: { value: new T.Vector4(0, 0, 1, 0) },
        highlight: { value: 0 },
        palm: { value: new T.Vector4() },
        support: { value: new T.Vector4() },
        slice: { value: new T.Vector2(0, 256) },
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
  const upper = new T.Object3D();
  upper.name = "Crew upper pose";
  card.add(upper);
  const palms = make();
  palms.name = "Crew palm occlusion";
  const braceHand = make();
  braceHand.name = "Crew supporting palm";
  const wake = new ComicWake(root, profile.trail);
  const waistPivot = new T.Vector3();
  const upperShift = new T.Vector3();
  const kit = mountComicKit(card);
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
  let direction: Facing = "front",
    flip = false,
    travelDirection: Facing = "front",
    age = 0,
    actionAt = 0;
  let action: ReturnType<typeof actionOf> = "none";
  let finnReturn = 0;
  let wasDark = false;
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
  let torsoPitch = 0,
    torsoSide = 0,
    torsoLift = 0;
  const setFrame = (
    mesh: typeof sprite,
    index: number,
    mirror = flip,
    map = atlas,
    bottom = 256,
  ) => {
    const columns = map === atlas ? 4 : 8;
    const rows = map === atlas ? (id === "finn" ? 7 : 6) : 5;
    mesh.material.uniforms.cell.value.set(
      index % columns,
      rows - 1 - Math.floor(index / columns),
    );
    mesh.material.uniforms.grid.value.set(columns, rows);
    mesh.material.uniforms.mirror.value = +mirror;
    mesh.material.uniforms.atlas.value = map;
    mesh.material.uniforms.slice.value.set(0, bottom);
  };
  const syncDecal = (
    mesh: T.Object3D,
    point: readonly number[],
    w: number,
    h: number,
    depth: number,
  ) => {
    celPoint(point, flip, anchor);
    anchor.multiply(upper.scale).applyQuaternion(upper.quaternion);
    mesh.position
      .copy(upper.position)
      .add(anchor)
      .addScaledVector(normal, depth);
    mesh.quaternion.copy(upper.quaternion);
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
        aimHold = 0.36;
      } else if (
        event === "steam-heal" ||
        event === "shield" ||
        event === "rush-swift" ||
        event === "skill-refresh"
      )
        passive = 0.78;
    },
    nozzle: kit.nozzle,
    meterAnchor(out: T.Vector3) {
      return sprite.localToWorld(out.set(0, 0.325, 0));
    },
    dispose() {
      sprite.material.dispose();
      palms.material.dispose();
      braceHand.material.dispose();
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
      clock.update({
        dt,
        x: root.position.x,
        z: root.position.z,
        burst,
        out: !!a.out,
        sliding: !!a.slide,
        enabled: inMatch,
        steps: profile.steps * (strideAtlas ? 1.32 : 1),
        stride: RULES.baseSpeed,
        frames: strideAtlas ? motion.steps : profile.clips.side.length,
        speedLimit: RULES.speedLimit * 1.2,
      });
      age += dt;
      celebrate = Math.max(0, celebrate - dt);
      passive = Math.max(0, passive - dt);
      evil = Math.max(0, evil - dt);
      burstPop = Math.max(0, burstPop - dt);
      shot *= Math.exp(-dt * 16);
      aimHold = Math.max(0, aimHold - dt);
      // A skill can run while the trigger stays held. Keep the shooting grip
      // in that case; the separate world effect still shows the skill.
      if (aimHold > 0.14 || a.charge > 0) cast = 0;
      refill = approach(refill, a.fill ? 1 : 0, dt, 14);
      const moving =
        clock.base === "run" ||
        clock.base === "start" ||
        clock.base === "burst_run";
      const following =
        !!cursor && !a.fill && !a.swap && !a.slide && !a.out && !cast;
      const aiming = following || aimHold > 0 || !!a.charge || a.hose >= 0;
      const aimAngle = following
        ? Math.atan2(cursor.z - root.position.z, cursor.x - root.position.x)
        : a.angle;
      const locomotionAngle = Math.atan2(clock.dz, clock.dx);
      const targetAngle =
        a.slide && !aiming
          ? a.slideAngle
          : moving && !aiming && !cast
            ? locomotionAngle
            : aimAngle;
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
        shooting: aimHold > 0.18,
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
      if (clock.base === "start" && side && !strideAtlas)
        frame = frameAt(profile.clips.start, clock.age);
      if (clock.base === "stop" && !strideAtlas) {
        frame = frameAt(profile.clips.stop, clock.age);
        if (frame === FRAME.side && rear) frame = FRAME.back;
      }
      if (clock.base === "slide") {
        const progress = 1 - a.slide / RULES.slideTime;
        frame = strideAtlas
          ? progress < 0.19
            ? 30
            : progress < 0.78
              ? 31
              : 32
          : FRAME.slide;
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
      const stopping = clock.base === "stop";
      const joined =
        !!strideAtlas &&
        !a.out &&
        !a.slide &&
        !dark &&
        finnReturn === 0 &&
        cast <= 0 &&
        !win &&
        frame !== FRAME.celebrate;
      const legDirection = moving || stopping ? travelDirection : direction;
      const legRow =
        legDirection === "front" ? 0 : legDirection === "back" ? 2 : 1;
      const stepping = moving || stopping;
      const gaitPhase = clock.phase * motion.steps;
      const legFrame = stepping
        ? legRow * motion.steps + Math.floor(gaitPhase)
        : 27 + legRow;
      const aimKey = rear ? 2 : side ? 1 : 0;
      const slideCel = frame >= 30 && !!strideAtlas;
      const pose: GripFrame = slideCel
        ? profile.frames[3]
        : joined
          ? motion.aim[aimKey]
          : profile.frames[frame >= 24 ? FRAME.darkBack : frame];
      const bodyFrame = joined ? 24 + aimKey : frame;
      const bodyAtlas = joined || slideCel ? strideAtlas : atlas;
      const pivot = pose.pivot as unknown as Pixel;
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
          Math.max(-0.11, Math.min(0.11, -rotation * 0.12)),
        dt,
      );
      setFrame(sprite, bodyFrame, flip, bodyAtlas);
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

      const swap = a.swap
        ? Math.sin(Math.PI * Math.min(1, elapsed / RULES.swapTime))
        : 0;
      // Pivot about the pelvis so recoil and filling keep the waist seated.
      torsoPitch = approach(
        torsoPitch,
        joined ? -sx * (shot * 0.077 - refill * 0.14 - swap * 0.1) : 0,
        dt,
        24,
      );
      torsoSide = approach(torsoSide, joined ? -sx * shot * 2.1 : 0, dt, 28);
      const bob = Math.cos(clock.phase * Math.PI * 4) * 1.8;
      torsoLift = approach(
        torsoLift,
        joined && stepping ? bob * Math.min(1, clock.speed / 6) : 0,
        dt,
        38,
      );
      const uniforms = sprite.material.uniforms;
      uniforms.joined.value = +joined;
      uniforms.veil.value = veil;
      const since = (matchTime ?? age) - a.skill.aliveSince;
      uniforms.rimBoost.value = 1 - T.MathUtils.smoothstep(since, 0.64, 1.1);
      upper.position.copy(sprite.position);
      upper.scale.copy(sprite.scale);
      upper.quaternion.copy(sprite.quaternion);
      if (joined) {
        const sn = Math.sin(torsoPitch),
          cs = Math.cos(torsoPitch);
        uniforms.legCell.value.set(legFrame % 8, 4 - Math.floor(legFrame / 8));
        const legNext = stopping
          ? 27 + legRow
          : legRow * motion.steps +
            ((Math.floor(gaitPhase) + 1) % motion.steps);
        uniforms.legNext.value.set(legNext % 8, 4 - Math.floor(legNext / 8));
        const settle = stopping
          ? T.MathUtils.smoothstep(clock.age, 0.018, 0.115)
          : 0;
        uniforms.legMix.value = stopping
          ? settle
          : moving
            ? blendStride(clock.phase, motion.steps)
            : 0;
        uniforms.legMirror.value = +(legDirection === "left");
        uniforms.torso.value.set(torsoSide, torsoLift, cs, sn);
        const ground = Math.min(1, clock.speed / 7);
        const step = stepping
          ? Math.sin(clock.phase * Math.PI * 2) * (1 - settle)
          : 0;
        uniforms.stepStretch.value.set(
          -moveX * step * 3 * ground,
          moveY * step * 2 * ground,
        );
        waistPivot.set(0, (0.5 - motion.join / 256) * sprite.scale.y, 0);
        const turn = facingSpin.setFromAxisAngle(zAxis, torsoPitch);
        upperShift
          .copy(waistPivot)
          .applyQuaternion(turn)
          .negate()
          .add(waistPivot);
        upperShift.x += (torsoSide * sprite.scale.x) / 256;
        upperShift.y -= (torsoLift * sprite.scale.y) / 256;
        upper.position.add(upperShift.applyQuaternion(sprite.quaternion));
        upper.quaternion.multiply(turn);
      }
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
        upper,
        flip,
        rear,
        a.weapon,
        shot,
        aimSlope - lean,
        active && a.hose < 0 && !slideCel && !dark,
        pose.pack,
        chargeTilt,
        joined,
        cursorTarget,
        camera,
      );

      // A second clipped draw of the authored silhouettes restores the fingers
      // above the toy. Feet/body stay on the depth-writing base sprite.
      palms.visible = kit.gun.visible && (!rear || joined) && pose.grip;
      braceHand.visible = false;
      if (palms.visible) {
        setFrame(palms, bodyFrame, flip, bodyAtlas);
        palms.position.copy(upper.position).addScaledVector(normal, 0.078);
        palms.scale.copy(upper.scale);
        palms.quaternion.copy(upper.quaternion);
        palms.material.uniforms.palm.value.fromArray(pose.main);
        palms.material.uniforms.support.value.fromArray(
          pose.carry ? pose.main : pose.support,
        );
        palms.material.uniforms.wet.value = a.wet / 100;
        palms.material.uniforms.highlight.value = highlight;
        if (joined && !pose.carry && cursorTarget) {
          celPoint(pose.support, flip, anchor);
          anchor.multiply(upper.scale).applyQuaternion(upper.quaternion);
          anchor.add(upper.position);
          kit.brace(upperShift).sub(anchor);
          const span = upperShift.length();
          if (span > 0.045 && span < profile.size * 0.082) {
            braceHand.visible = true;
            setFrame(braceHand, bodyFrame, flip, bodyAtlas);
            braceHand.position.copy(palms.position).add(upperShift);
            braceHand.scale.copy(palms.scale);
            braceHand.quaternion.copy(palms.quaternion);
            palms.material.uniforms.support.value.fromArray(pose.main);
            braceHand.material.uniforms.palm.value.fromArray(pose.support);
            braceHand.material.uniforms.support.value.fromArray(pose.support);
            braceHand.material.uniforms.wet.value = a.wet / 100;
            braceHand.material.uniforms.highlight.value = highlight;
          }
        }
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
        ribbons.mesh.visible = burst && moving;
        syncDecal(ribbons.mesh, pose.pack, 1, 1, -0.042);
        ribbons.update(age, clock.speed, flip, burst, !!a.out);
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
    out: boolean,
  ) {
    this.mesh.visible = !out;
    if (out) return;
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
