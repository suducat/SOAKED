import type { VisualPose } from "./room-sync.ts";
import { crewStats } from "./growth.ts";
import { avatar, poseAvatar, type Avatar } from "./character.ts";
import { prepareComic, setComicMultisampling, upgradeComic } from "./comic-actor.ts";
import { prepareArenaTextures } from "./arena-textures.ts";
import type { LoadingProgress, LoadingStep } from "./loading-scene.ts";
import { prepareEquipment } from "./comic-grip.ts";
import { ComicEffects } from "./comic-effects.ts";
import * as T from "three";
import { Effects } from "./effects.ts";
import { balloonHeight, type Match, shallow, shadowed } from "./game.ts";
import { CREW, HOSES, POOLS, RULES as R, TANKS, TEAMS, WEAPONS } from "./config.ts";
import type { CrewId, Point } from "./config.ts";
import type { Actor, Event } from "./game.ts";
import { ball, box, makeArena, mesh, ring, sphereGeo } from "./models.ts";

type Spark = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  color: number;
};
const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
const softwareAdapter = /swiftshader|llvmpipe|software rasterizer/i;

function adapterName(context: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = context.getExtension("WEBGL_debug_renderer_info");
  return info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
}

function hardwareAntialias() {
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  const context = probe.getContext("webgl2", { powerPreference: "high-performance" });
  if (!context) return false;
  const name = adapterName(context);
  context.getExtension("WEBGL_lose_context")?.loseContext();
  return name !== "" && !softwareAdapter.test(name);
}

export async function preloadMatchArt(crews: readonly (keyof typeof CREW)[]) {
  await Promise.all(crews.map(prepareComic));
}
const CAMERA_SHAKE_SCALE = 0.5;
const DROPLET_GEOMETRY = new T.SphereGeometry(1, 6, 4);
const soapEdge = new T.RingGeometry(R.soapRadius - 0.05, R.soapRadius, 40);
const soapEdgeMat = new T.MeshBasicMaterial({
  color: 0xd7ec91,
  opacity: 0.6,
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
});
const gadgetRim = new T.MeshBasicMaterial({
  color: 0xffffff,
  side: T.BackSide,
  toneMapped: false,
});
const soapBar = new T.CapsuleGeometry(0.57, 1.1, 5, 16);
const zoneCrystal = new T.OctahedronGeometry(1);
const clockDial = new T.BufferGeometry().setFromPoints([
  ...Array.from({ length: 12 }, (_, i) => {
    const angle = i * Math.PI / 6;
    return [i % 3 ? .79 : .7, .96].map((r) => new T.Vector3(r * Math.sin(angle), .24, r * Math.cos(angle)));
  }).flat(),
  new T.Vector3(0, .24, 0), new T.Vector3(0, .24, -.62),
  new T.Vector3(0, .24, 0), new T.Vector3(.38, .24, .23),
]);
const clockGold = new T.LineBasicMaterial({ color: 0xfff5a3, toneMapped: false });
const stormDeck = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const stormRim = new T.RingGeometry(0.974, 1, 56).rotateX(-Math.PI / 2);
const stormRimInk = new T.MeshBasicMaterial({
  color: 0xc5f3ff,
  transparent: true,
  opacity: 0.58,
  depthWrite: false,
});
const stormClock = { value: 0 };
const stormInk = new T.ShaderMaterial({
  uniforms: { clock: stormClock },
  transparent: true,
  depthWrite: false,
  vertexShader: `varying vec2 p; void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `
    varying vec2 p; uniform float clock;
    void main(){
      float r=length(p), a=atan(p.y,p.x);
      if(r>1.) discard;
      float spin=a-r*5.4+clock*2.1;
      float sweep=sin(spin*3.+sin(r*11.+clock)*.8);
      float plates=smoothstep(.69,.93,sweep)*smoothstep(.26,.65,r);
      float rim=1.-smoothstep(.014,.033,abs(r-.945));
      float teeth=smoothstep(.27,.84,sin(a*19.-clock*4.));
      vec3 ink=mix(vec3(.13,.43,.88),vec3(.83,.96,1.),plates);
      gl_FragColor=vec4(ink, .18*(1.-r*r)+plates*.61+rim*teeth*.83);
    }`,
});

export class View {
  scene = new T.Scene();
  renderer: T.WebGLRenderer;
  camera = new T.PerspectiveCamera(39, 1, 0.2, 155);
  private groundAim = new T.Plane(new T.Vector3(0, 1, 0), -0.21);
  aimPlane = new T.Plane(new T.Vector3(0, 1, 0), -1.06);
  ray = new T.Raycaster();
  avatars: Avatar[] = [];
  water: ReturnType<typeof makeArena>;
  occluders: T.Mesh[] = [];
  private fillStream: T.Mesh<T.TubeGeometry, T.MeshBasicMaterial>;
  private actionBar = document.createElement("span");
  private pointer = new T.Vector2();
  private weaponAim = new T.Vector3();
  private bounds: DOMRect | undefined;
  tanks: T.Mesh[] = [];
  particles: Spark[];
  particleMesh: T.InstancedMesh;
  feedback: Effects;
  private footAt: number[] = [];
  private trailAt: number[] = [];
  zoneMeshes: T.Group[] = [];
  private timeMarkers: T.Group[] = [];
  private supplyCrate?: T.Group;
  balloons: T.Mesh[] = [];
  focus = new T.Vector3();
  point = new T.Vector3();
  shake = 0;
  clock = 0;
  effects = 1;
  motion = 0.35;
  dynamicCamera = true;
  motionBlur = true;
  aimedAt?: number;
  private targetMarker: T.Mesh;
  private suction: T.InstancedMesh;
  private smear: T.InstancedMesh;
  private readonly suctionColor = new T.Color(0xb4ffef);
  private speedFade = -1;
  private recoilCamera = 0;
  private distance = 28;
  needsRender = true;
  private frameMean = 1 / 60;
  private qualityAt = 0;
  private goodFramesSince = 0;
  private constrained: boolean;
  private comicFx: ComicEffects;
  private readonly nozzlePoint = new T.Vector3();
  private readonly nozzles: Event[] = [];
  private readonly shotOutlets = new Map<number, T.Vector3>();
  private readonly outletPool: T.Vector3[] = [];
  private readonly liveOutlets = new Set<number>();
  private readonly activeNozzles: (T.Vector3 | undefined)[] = [];
  private readonly beamOwners = new Set<number>();
  private readonly muzzleCache = new Map<number, T.Vector3>();
  private readonly actorBounds = new T.Sphere(new T.Vector3(), 2.1);
  private hitRings?: T.Group;
  private debugOutlet?: T.Mesh;
  private readonly zoneBounds = new T.Sphere(new T.Vector3(), 5);
  private resolution: number;
  private scaleLimit: number;
  private quality = "standard";
  speedLines = true;
  private edgePower = 0;
  private readonly software: boolean;
  private lastSpeedAngle = "";
  private readonly viewFrustum = new T.Frustum();
  private readonly cameraMatrix = new T.Matrix4();
  private readonly effectBounds = new T.Sphere(new T.Vector3(), 5);
  light: T.DirectionalLight;
  dummy = new T.Object3D();
  shade = new T.Color();
  meshCursor = 0;
  markers: HTMLElement;
  private readonly posedActors: Actor[] = [];
  private nicknameWidth = 0;
  private nicknameHeight = 0;
  private readonly nicknames: (HTMLElement | undefined)[] = [];
  constructor(
    readonly canvas: HTMLCanvasElement,
    markers: HTMLElement,
  ) {
    this.markers = markers;
    canvas.addEventListener("webglcontextrestored", () => { this.uploaded = new WeakMap(); });
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: hardwareAntialias(),
      powerPreference: "high-performance",
    });
    this.software = softwareAdapter.test(adapterName(this.renderer.getContext()));
    const gl = this.renderer.getContext();
    setComicMultisampling(gl.getParameter(gl.SAMPLES) > 0);
    this.constrained = this.software;
    this.scaleLimit = this.software ? 0.68 : 1;
    this.resolution = this.scaleLimit;
    // Bake the static park shadow once. Players already have ground contact shadows.
    this.renderer.shadowMap.enabled = !this.software;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = !this.software;
    this.renderer.shadowMap.type = T.BasicShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.scene.background = new T.Color(0x7eb4dd);
    this.scene.fog = new T.Fog(0x98bdd8, 50, 125);
    this.scene.add(new T.HemisphereLight(0xfff5e6, 0x7093c3, 1.62));
    this.light = new T.DirectionalLight(0xffe2b4, 2.1);
    this.light.position.set(-14, 30, 12);
    this.light.castShadow = true;
    Object.assign(this.light.shadow.camera, {
      left: -35,
      right: 35,
      bottom: -27,
      top: 27,
      near: 1,
      far: 84,
    });
    this.light.shadow.mapSize.set(768, 768);
    this.light.shadow.normalBias = 0.035;
    this.light.shadow.bias = -0.00016;
    this.scene.add(this.light);
    this.water = makeArena(this.scene, this.software);
    this.feedback = new Effects(this.scene);
    this.comicFx = new ComicEffects(this.scene);
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh && o.userData.occluder) this.occluders.push(o);
    });
    this.fillStream = new T.Mesh(
      new T.TubeGeometry(
        new T.CatmullRomCurve3([
          new T.Vector3(1.05, 0.14, 0),
          new T.Vector3(0.94, 0.47, 0.1),
          new T.Vector3(0.75, 0.82, 0.04),
          new T.Vector3(0.58, 1.12, 0),
        ]),
        12,
        0.045,
        5,
      ),
      new T.MeshBasicMaterial({
        color: 0xa0efe2,
        transparent: true,
        depthWrite: false,
        opacity: 0.64,
      }),
    );
    const mistLayer = (size: number, opacity: number) => {
      const layer = new T.InstancedMesh(
        DROPLET_GEOMETRY,
        new T.MeshBasicMaterial({
          color: 0xf0fff3,
          transparent: true,
          opacity,
          depthWrite: false,
          toneMapped: false,
        }),
        size,
      );
      layer.instanceMatrix.setUsage(T.DynamicDrawUsage);
      layer.frustumCulled = false;
      layer.count = 0;
      this.scene.add(layer);
      return layer;
    };
    this.suction = mistLayer(15, 0.83);
    this.smear = new T.InstancedMesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexShader: `varying vec2 t;
          void main() { t=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec2 t;
          void main() {
            float mask = 1.-smoothstep(0.,1.,dot(t,t));
            gl_FragColor=vec4(.73,.98,.91, mask*mask*.30);
          }`,
      }),
      7,
    );
    this.smear.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.smear.frustumCulled = false;
    this.smear.count = 0;
    this.scene.add(this.smear);
    this.targetMarker = ring(this.scene, 0xffcb79, 0, 0.23, 0, 0.82);
    this.targetMarker.scale.z = 0.075;
    this.targetMarker.visible = false;
    this.targetMarker.castShadow = false;
    this.fillStream.visible = false;
    this.scene.add(this.fillStream);
    this.actionBar.className = "actor-meter";
    this.actionBar.innerHTML = "<i></i>";
    this.markers.after(this.actionBar);
    for (const t of TANKS) {
      const level = mesh(
        this.scene,
        new T.CylinderGeometry(1.5, 1.5, 1, 30),
        new T.MeshStandardMaterial({
          color: 0x56aeb8,
          roughness: 0.26,
          metalness: 0.15,
          emissive: 0x05788f,
          emissiveIntensity: 0.17,
        }),
        t.x,
        0.5,
        t.z,
        1,
        0.02,
        1,
        false,
      );
      this.tanks.push(level);
    }
    this.particles = Array.from({ length: 620 }, () => ({
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      max: 1,
      size: 0,
      color: 0xffffff,
    }));
    this.particleMesh = new T.InstancedMesh(
      DROPLET_GEOMETRY,
      new T.MeshBasicMaterial({ color: 0xffffff }),
      this.particles.length,
    );
    this.particleMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    this.nicknameWidth = w;
    this.nicknameHeight = h;
    const ratio = w / Math.max(1, h);
    if (ratio !== this.camera.aspect) this.camera.aspect = ratio;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.applyResolution();
    this.needsRender = true;
    this.bounds = this.canvas.getBoundingClientRect();
  }
  private applyResolution() {
    const maxPixels =
      this.quality === "high"
        ? 3200000
        : this.quality === "low"
          ? 820000
          : 2300000;
    const area = Math.max(
      1,
      this.canvas.clientWidth * this.canvas.clientHeight,
    );
    const ratio =
      Math.min(
        devicePixelRatio,
        this.quality === "high" ? 2 : 1.65,
        Math.sqrt(maxPixels / area),
      ) * this.resolution;
    const quantized = Math.round(ratio * 16) / 16;
    if (this.renderer.getPixelRatio() !== quantized)
      this.renderer.setPixelRatio(quantized);
  }

  setQuality(value: "low" | "standard" | "high") {
    if (this.quality === value) return;
    this.quality = value;
    this.scaleLimit = this.software
      ? value === "high"
        ? 0.82
        : value === "low"
          ? 0.53
          : 0.68
      : value === "low"
        ? 0.83
        : 1;
    this.resolution = this.scaleLimit;
    this.constrained = this.software || value === "low";
    this.renderer.shadowMap.enabled = !this.software && value !== "low";
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled;
    this.applyResolution();
  }

  updateQuality(elapsed: number, now: number) {
    if (document.hidden) return;
    elapsed = Math.min(0.12, elapsed);
    this.frameMean += (elapsed - this.frameMean) * (1 - Math.exp(-elapsed * 3));
    if (this.frameMean > 0.022) this.goodFramesSince = now;
    if (now < this.qualityAt) return;
    this.qualityAt = now + 620;
    if (!this.software && this.frameMean > 0.024 && !this.constrained) {
      // Lower work that isn't visible before lowering canvas sharpness.
      this.constrained = true;
      return;
    }
    const recover = this.frameMean < 0.019 && now - this.goodFramesSince > 3600;
    const change =
      this.frameMean > 0.041
        ? -0.105
        : this.frameMean > 0.024
          ? -0.055
          : recover
            ? 0.045
            : 0;
    const next = clamp(
      this.resolution + change,
      this.quality === "high" ? (this.software ? .70 : .88) :
        this.software ? .49 : this.quality === "low" ? .64 : .75,
      this.scaleLimit,
    );
    if (Math.abs(next - this.resolution) >= 0.006) {
      if (next > this.resolution) this.goodFramesSince = now - 1700;
      this.resolution = next;
      this.applyResolution();
    } else if (
      recover &&
      next === this.scaleLimit &&
      !this.software &&
      this.quality !== "low"
    ) {
      this.constrained = false;
    }
  }
  private clearAvatars() {
    for (const a of this.avatars) {
      a.dispose();
      this.scene.remove(a.root);
    }
  }
  private makeAvatar(actor: Actor) {
    return avatar(this.scene, actor, () => {
      this.needsRender = true;
    });
  }
  private uploaded = new WeakMap<T.Texture, number>();
  private artController?: AbortController;
  private fullArtQueue: CrewId[] = [];
  private upgradingArt = false;

  private async upgradeMatchArt() {
    if (this.upgradingArt) return;
    this.upgradingArt = true;
    try {
      while (this.artController && this.fullArtQueue.length) {
        // Keep atlas upgrades out of consecutive render frames.
        await new Promise<void>(resolve => {
          if ("requestIdleCallback" in window) window.requestIdleCallback(() => resolve(), { timeout: 1400 });
          else setTimeout(resolve, 350);
        });
        const signal = this.artController?.signal;
        const crew = this.fullArtQueue.shift();
        if (!signal || !crew) continue;
        const upgraded = await upgradeComic(crew, this.renderer.capabilities.maxTextureSize, signal).catch(() => false);
        if (upgraded) this.needsRender = true;
      }
    } finally {
      this.upgradingArt = false;
    }
  }

  async warmMatch(
    match: Match,
    report: (step: LoadingStep, count?: LoadingProgress) => void,
    begin: (...steps: LoadingStep[]) => void,
    active: () => boolean,
  ) {
    const crews = [...new Set(match.actors.map(actor => actor.crew ?? "rush"))];
    const startingWeapons = [...new Set(match.actors.map(actor => actor.weapon))];
    const crewCount = crews.length;
    const uploadCount = crewCount + 1;
    let next = 0;
    let decoded = 0;
    let uploaded = 0;
    begin("crew", "equipment", "effects", "gpu");
    report("crew", { done: 0, total: crewCount });
    report("gpu", { done: 0, total: uploadCount });

    const upload = (texture: T.Texture) => {
      if (this.uploaded.get(texture) === texture.version) return;
      this.renderer.initTexture(texture);
      this.uploaded.set(texture, texture.version);
    };
    const prepareCrew = async () => {
      while (active() && next < crewCount) {
        const texture = await prepareComic(crews[next++]!);
        if (!active()) return;
        report("crew", { done: ++decoded, total: crewCount });
        const { width, height } = texture.image as ImageBitmap | HTMLImageElement;
        if (Math.max(width, height) > this.renderer.capabilities.maxTextureSize)
          throw new Error("角色图集超过当前设备支持的纹理尺寸");
        if (this.uploaded.get(texture) !== texture.version) {
          // Let the browser paint progress between large mipmap uploads, even after a tab switch.
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          if (!active()) return;
          upload(texture);
        }
        report("gpu", { done: ++uploaded, total: uploadCount });
      }
    };
    const prepareOtherTextures = async () => {
      const ready = async (step: LoadingStep, task: Promise<T.Texture[]>) => {
        const textures = await task;
        if (active()) report(step);
        return textures;
      };
      const [gear, effects] = await Promise.all([
        ready("equipment", Promise.all(startingWeapons.map(prepareEquipment))),
        ready("effects", prepareArenaTextures()),
      ]);
      if (!active()) return;
      for (const texture of [...gear, ...effects]) upload(texture);
      report("gpu", { done: ++uploaded, total: uploadCount });
    };
    await Promise.all([prepareOtherTextures(), ...Array.from({ length: Math.min(3, crewCount) }, prepareCrew)]);
  }
  get animationDebug() {
    return import.meta.env.DEV ? this.avatars[0]?.comic?.debug : undefined;
  }
  debugScreen() {
    if (!import.meta.env.DEV || !this.avatars[0]) return;
    const { x, z } = this.avatars[0].root.position;
    return this.aimScreen({ x, z });
  }
  debugNozzle(visible: boolean) {
    if (!import.meta.env.DEV) return;
    if (visible && !this.debugOutlet) {
      this.debugOutlet = new T.Mesh(DROPLET_GEOMETRY,
        new T.MeshBasicMaterial({ color: 0xff76df, depthTest: false }));
      this.debugOutlet.scale.setScalar(.14);
      this.debugOutlet.renderOrder = 60;
      this.scene.add(this.debugOutlet);
    }
    if (this.debugOutlet) {
      this.debugOutlet.userData.enabled = visible;
      this.debugOutlet.visible = visible;
    }
  }
  debugHitRange(enabled: boolean) {
    if (!import.meta.env.DEV) return;
    if (!this.hitRings) {
      if (!enabled) return;
      const rings = new T.Group();
      for (const [radius, color] of [[1.1, 0xffde60], [R.hitRadius, 0x50ffff]]) {
        const vertices = Array.from({ length: 48 }, (_, i) => {
          const angle = (i * Math.PI) / 24;
          return new T.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
        });
        const line = new T.LineLoop(new T.BufferGeometry().setFromPoints(vertices),
          new T.LineBasicMaterial({ color, depthTest: false, toneMapped: false }));
        line.renderOrder = 50;
        rings.add(line);
      }
      this.scene.add(rings);
      this.hitRings = rings;
    }
    this.hitRings.visible = enabled;
  }
  attach(match: Match) {
    this.clearAvatars();
    this.avatars = match.actors.map((a) => this.makeAvatar(a));
    this.shake = 0;
    this.recoilCamera = 0;
    this.particles.forEach((p) => (p.life = 0));
    this.markers.replaceChildren();
    this.feedback.clear();
    this.comicFx.clear();
    this.nozzles.length = 0;
    this.shotOutlets.clear();
    this.muzzleCache.clear();
    for (const tank of this.tanks) tank.scale.y = 0.05;
    this.needsRender = true;
    this.footAt = [];
    this.trailAt = [];
    this.focus.set(match.player.x * 0.85, 0, match.player.z * 0.9);
    this.distance = 28;
    this.artController?.abort();
    this.artController = new AbortController();
    this.fullArtQueue = [...new Set(match.actors.map(actor => actor.crew ?? "rush"))];
    void this.upgradeMatchArt();
    if (!match.duel) {
      const signal = this.artController.signal;
      window.setTimeout(() => {
        if (signal.aborted) return;
        for (const id of ["manual", "bucket", "electric", "charge", "coat", "goggles"] as const)
          void prepareEquipment(id).catch(() => {});
      }, 200);
    }
  }
  replacePlayer(match: Match) {
    const id = match.player.id;
    this.avatars[id].dispose();
    this.scene.remove(this.avatars[id].root);
    this.avatars[id] = this.makeAvatar(match.player);
    this.needsRender = true;
    const crew = match.player.crew ?? "rush";
    this.fullArtQueue = [crew, ...this.fullArtQueue.filter(queued => queued !== crew)];
    void this.upgradeMatchArt();
  }
  leaveMatch() {
    this.artController?.abort();
    this.artController = undefined;
    this.fullArtQueue = [];
    this.debugHitRange(false);
    this.debugNozzle(false);
    this.clearAvatars();
    this.avatars = [];
    this.posedActors.length = 0;
    this.markers.replaceChildren();
    for (const node of this.nicknames) node?.remove();
    this.nicknames.length = 0;
    this.actionBar.dataset.state = "";
    if (this.supplyCrate) this.supplyCrate.visible = false;
    this.feedback.clear();
    this.comicFx.clear();
    this.nozzles.length = 0;
    for (const outlet of this.shotOutlets.values())
      if (this.outletPool.length < 128) this.outletPool.push(outlet);
    this.shotOutlets.clear();
    this.muzzleCache.clear();
  }

  prepareCamera(dt: number, match: Match, blend = 1, pose?: VisualPose) {
    const p = match.player;
    const motion = pose ?? p;
    const dynamic = this.dynamicCamera;
    const speed = Math.hypot(motion.vx, motion.vz);
    const rush = clamp(
      (speed - R.baseSpeed * 0.9) / (R.speedLimit - R.baseSpeed),
      0,
      1,
    );
    const swift = p.skill.swift > match.time;
    const burst =
      !p.out && (match.surge || (p.burstUntil > match.time && !p.skill.frost));
    const targetEdge =
      burst || swift ? Math.max(swift ? 0.76 : 0.44, rush) : rush * 0.32;
    this.edgePower += (targetEdge - this.edgePower) * -Math.expm1(-dt * 10);
    const streakStrength = Math.round(this.edgePower * 14) / 14;
    this.markers.classList.toggle(
      "burst-edges",
      this.speedLines && streakStrength > 0 && !!p && !p.out,
    );
    this.markers.classList.toggle(
      "burst-smear",
      !this.constrained && this.motionBlur && (burst || swift),
    );
    if (streakStrength !== this.speedFade) {
      this.markers.style.setProperty("--speed-fade", String(streakStrength));
      this.markers.style.setProperty("--edge-power", String(streakStrength));
      this.speedFade = streakStrength;
    }
    if (streakStrength && p) {
      const angle = `${(Math.round(Math.atan2(motion.vz * 0.82, motion.vx) * 8) / 8).toFixed(3)}rad`;
      if (angle !== this.lastSpeedAngle) {
        this.markers.style.setProperty("--speed-angle", angle);
        this.lastSpeedAngle = angle;
      }
    }
    const fast = dynamic ? rush * 5.1 : 0;
    const slide = dynamic && p?.slide ? 2.1 : 0;
    const burstZoom = dynamic && burst ? 2.3 : 0;
    const distance = 28 + fast + slide + burstZoom;
    const lead = dynamic ? 0.19 + rush * 0.13 : 0;
    const targetX =
      (pose?.x ?? T.MathUtils.lerp(p.previous.x, p.x, blend)) * 0.83 + motion.vx * lead;
    const targetZ =
      (pose?.z ?? T.MathUtils.lerp(p.previous.z, p.z, blend)) * 0.86 + motion.vz * lead;
    const alpha = 1 - Math.exp(-dt * 7.2);
    this.focus.x += (targetX - this.focus.x) * alpha;
    this.focus.z += (targetZ - this.focus.z) * alpha;
    this.distance += (distance - this.distance) * (1 - Math.exp(-dt * 5.3));
    this.shake = Math.max(0, this.shake - dt * 4.3);
    this.recoilCamera *= Math.exp(-dt * 18);
    const j = this.shake * this.motion * CAMERA_SHAKE_SCALE;
    const kick = this.recoilCamera * this.motion * CAMERA_SHAKE_SCALE;
    const pitch = (55 * Math.PI) / 180;
    const horizontal = Math.cos(pitch) * this.distance;
    this.camera.position.set(
      this.focus.x +
        Math.sin(this.clock * 48) * j -
        Math.cos(motion.angle) * kick,
      this.focus.y +
        Math.sin(pitch) * this.distance +
        Math.cos(this.clock * 39) * j * 0.54,
      this.focus.z + horizontal,
    );
    this.camera.lookAt(this.focus);
    if (p && dynamic && this.motion > 0) {
      const lean = clamp(motion.vx / R.speedLimit, -1, 1) * rush * 0.039;
      this.camera.rotateZ(
        lean * this.motion + Math.sin(this.clock * 42) * j * 0.042,
      );
    }
    this.camera.updateMatrixWorld();
    this.cameraMatrix.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this.viewFrustum.setFromProjectionMatrix(this.cameraMatrix);
  }

  screenDirection(vector: Point): Point {
    const bounds = this.bounds!;
    const x = bounds.left + bounds.width / 2,
      y = bounds.top + bounds.height / 2;
    const a = this.pick(x, y),
      b = this.pick(x + vector.x * 40, y + vector.z * 40);
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const length = Math.hypot(dx, dz) || 1;
    return { x: dx / length, z: dz / length };
  }
  aimScreen(aim: Point): Point {
    const bounds = this.bounds!;
    const cursor = this.point.set(aim.x, 1.06, aim.z).project(this.camera);
    return {
      x: bounds.left + ((cursor.x + 1) * bounds.width) / 2,
      z: bounds.top + ((1 - cursor.y) * bounds.height) / 2,
    };
  }
  pick(clientX: number, clientY: number, ground = false): Point {
    const rect = this.bounds!;
    this.pointer.set(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      1 - ((clientY - rect.top) / Math.max(1, rect.height)) * 2,
    );
    this.ray.setFromCamera(this.pointer, this.camera);
    return this.ray.ray.intersectPlane(
      ground ? this.groundAim : this.aimPlane,
      this.point,
    )
      ? { x: this.point.x, z: this.point.z }
      : { x: 0, z: 0 };
  }
  trigger() {
    this.recoilCamera = Math.max(this.recoilCamera, 0.11);
  }
  event(e: Event, match: Match) {
    const a = e.owner === undefined ? undefined : this.avatars[e.owner];
    if (e.owner === match.player.id) {
      if (e.kind === "shot" || e.kind === "beam" || e.kind === "bucket") {
        const force =
          e.weapon === "electric" || e.weapon === "hose"
            ? 0.29
            : e.kind === "shot"
              ? 0.71
              : 1.03;
        this.shake = Math.max(this.shake, force);
        this.recoilCamera = Math.max(this.recoilCamera, force * 0.63);
      } else if (
        e.kind === "flag" ||
        e.kind === "surge" ||
        e.kind === "momentum"
      ) {
        this.shake = Math.max(this.shake, e.kind === "flag" ? 1.22 : 0.92);
      } else if (e.kind === "hit" || e.kind === "boost") {
        this.shake = Math.max(this.shake, e.kind === "boost" ? 0.8 : 0.44);
      } else if (e.kind === "skill-" + match.player.crew) {
        this.shake = Math.max(
          this.shake,
          e.kind === "skill-overclock" ? .28 : e.kind === "skill-pulse" || e.kind === "skill-finn" ? 1.05 : 0.81,
        );
      }
    }
    const actor = e.owner === undefined ? undefined : match.actors[e.owner];
    const ally = actor && actor !== match.player && actor.team === match.player.team;
    if (e.kind !== "bucket") this.feedback.event(e, actor);
    const animated =
      e.kind === "steam-heal" && e.target !== undefined
        ? this.avatars[e.target]
        : a;
    animated?.comic?.signal(e.kind);
    if (e.kind === "flag") a?.comic?.signal("celebrate");
    if (e.kind === "surge")
      for (const v of this.avatars) v.comic?.signal("surge");
    const discharge = e.owner !== undefined && (e.kind === "shot" || e.kind === "beam" || e.kind === "bucket");
    if (discharge) {
      if (this.nozzles.length === 128) this.nozzles.shift();
      this.nozzles.push(e);
    }
    else if (this.effects > 0) this.comicFx.event(e, actor);
    if (e.owner === match.player.id && e.kind === "goal") this.pop("SPLASH!", e, "#b6ebff");
    if (e.owner === match.player.id && e.kind === "fill-end") this.pop("FULL!", e, "#fff39a");
    if (
      e.kind.startsWith("skill-") &&
      e.kind !== "skill-overclock" &&
      !["skill-ready", "skill-refresh"].includes(e.kind) &&
      actor?.crew
    )
      this.splash(e.x, e.z, 0.5, 18, CREW[actor.crew].color, 3.6, e.angle);
    if (e.kind === "steam-heal" && e.value) this.splash(e.x, e.z, 1.45, 12, 0xfff0d4, 2.8);
    if (e.kind === "shield-break")
      this.splash(e.x, e.z, 0.95, 18, 0xc4b3ff, 4.3);
    if (e.kind === "finn-water") this.splash(e.x, e.z, 0.35, 22, 0xa2eeff, 5);
    if (e.kind === "momentum" && e.owner === match.player.id)
      this.shake = Math.max(this.shake, 0.82);
    switch (e.kind) {
      case "supply-drop":
      case "supply-secured":
        this.splash(e.x, e.z, .6, 20, e.kind === "supply-drop" ? 0x83f2ff : 0xffda57, 4.8);
        break;
      case "beam":
        this.splash(e.x, e.z, 1.06, 9, 0xa6dad7, 4);

        if (e.owner === match.player.id) this.shake = Math.max(this.shake, 0.15);
        break;
      case "shot":
        if (!a?.comic || e.weapon === "hose")
          this.splash(e.x, e.z, 1.13, ally ? 1 : 3, 0x9bf4ff, 2.9);
        if (e.owner === match.player.id && e.weapon === "charge")
          this.shake = Math.max(this.shake, 0.11);
        break;
      case "goal":
        this.splash(e.x, e.z, 2.4, 17, 0x71eaff, 5.2);
        if (e.owner === match.player.id)
          this.pop("+" + Math.round(e.value || 0), e, "#eaff79");
        break;
      case "hit":
        if (e.target !== undefined && this.avatars[e.target])
          this.avatars[e.target].hit = 1.4;
        this.splash(
          e.x,
          e.z,
          1,
          ally ? 2 : e.weapon === "charge" ? 12 : e.weapon ? 5 : 12,
          e.team ? 0xffce9e : 0xb1eedf,
          4.4,
          actor ? Math.atan2(e.z - actor.z, e.x - actor.x) : undefined,
        );
        if (e.target === match.player.id)
          this.shake = Math.max(
            this.shake,
            Math.min(1.38, 0.64 + (e.value ?? 0) * 0.012),
          );
        break;
      case "stun":
        if (e.target === match.player.id) this.shake = Math.max(this.shake, 1.22);
        break;
      case "step":
        if (actor) {
          this.feedback.step(actor);
          this.splash(
            e.x,
            e.z,
            0.23,
            4,
            0xb2ede2,
            2.4,
            Math.atan2(-actor.vz, -actor.vx),
          );
        }
        break;
      case "splash":
        this.splash(e.x, e.z, .28, ally ? 2 : 5, 0x98f2ff, 1.8, e.angle);
        break;
      case "burst":
        this.splash(e.x, e.z, 0.45, 52, 0x8af5ff, 9.5);
        if (e.owner === match.player.id) this.shake = Math.max(this.shake, 0.13);
        break;
      case "bucket":
        this.splash(e.x, e.z, 0.75, 22, 0xb2faff, WEAPONS.bucket.reach, e.angle);
        break;
      case "flag":
        this.splash(e.x, e.z, 0.9, 48, 0xe8fdff, 8.2);
        this.splash(e.x, e.z, 0.35, 15, 0x87ebe9, 5.8);
        break;
      case "return":
      case "surge":
      case "momentum":
      case "boost":
      case "fill-end":
        this.splash(
          e.x,
          e.z,
          0.33,
          21,
          e.kind === "boost" ? 0xc5ff64 : 0x7dffff,
          4,
        );
        break;
      case "fill":
        this.splash(e.x, e.z, 0.78, 5, 0x77edff, 1.9);
        break;
      case "finish":
        if (e.team !== undefined) {
          this.splash(e.x, e.z, 3.1, 185, TEAMS[e.team].color, 12);
          this.shake = 0.28;
        }
        break;
    }
  }
  private pop(text: string, p: Point, color: string) {
    const node = document.createElement("span");
    node.className = "score-pop";
    node.textContent = text;
    node.style.color = color;
    node.dataset.x = String(p.x);
    node.dataset.z = String(p.z);
    this.markers.append(node);
    while (this.markers.childElementCount > 7)
      this.markers.firstElementChild?.remove();
    window.setTimeout(() => node.remove(), 740);
  }
  splash(
    x: number,
    z: number,
    y: number,
    count: number,
    color: number,
    speed: number,
    direction?: number,
  ) {
    this.effectBounds.center.set(x, y, z);
    if (
      this.effects <= 0 ||
      !this.viewFrustum.intersectsSphere(this.effectBounds)
    )
      return;
    const density = this.resolution < 0.39 ? 0.43 : this.constrained ? 0.66 : 1;
    const particles = Math.max(
      1,
      Math.floor(count * this.effects * density * 0.53),
    );
    for (let i = 0; i < particles; i++) {
      const p = this.particles[this.meshCursor++ % this.particles.length];
      const angle =
        direction === undefined
          ? Math.random() * Math.PI * 2
          : direction + (Math.random() - 0.5) * 1.75;
      const force = speed * (0.15 + Math.random() * 0.85),
        life = 0.24 + Math.random() * 0.53;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(angle) * force;
      p.vz = Math.sin(angle) * force;
      p.vy = 1 + Math.random() * speed * 0.82;
      p.life = p.max = life;
      p.size = 0.045 + Math.random() * 0.098;
      p.color = i % 4 ? color : 0xf0ffef;
    }
  }
  render(
    dt: number,
    match: Match,
    paused = false,
    blend = 1,
    preview: Point | null = null,
    celebrate = false,
    cursor?: Point,
    trigger = false,
    poses?: readonly VisualPose[],
  ) {
    this.needsRender = false;
    if (!paused) this.clock += dt;
    const time = this.clock;
    this.water.animate(
      time * this.effects,
      this.constrained,
      this.viewFrustum,
    );
    const p = match?.player;
    this.beamOwners.clear();
    if (match) for (const beam of match.beams) this.beamOwners.add(beam.owner);
    if (import.meta.env.DEV && this.hitRings?.visible && p) {
      this.hitRings.position.set(p.x, 0.22, p.z);
    }
    for (const canopy of this.occluders) {
      const m = canopy.material as T.MeshStandardMaterial,
        at = canopy.userData.occluder as Point;
      const fade = !!p && Math.hypot(p.x - at.x, p.z - at.z + 1.28) < 1.95;
      if (m.transparent !== fade) {
        m.transparent = fade;
        m.depthWrite = !fade;
        m.opacity = fade ? 0.27 : 1;
        m.needsUpdate = true;
      }
    }
    for (let i = 0; i < this.avatars.length; i++) {
      const a = match.actors[i];
      if (!a) continue;
      const v = this.avatars[i];
      v.root.position.set(
        poses?.[i]?.x ?? T.MathUtils.lerp(a.previous.x, a.x, blend),
        0,
        poses?.[i]?.z ?? T.MathUtils.lerp(a.previous.z, a.z, blend),
      );
      const pos = v.root.position;
      this.actorBounds.center.set(pos.x, 1.15, pos.z);
      const hidden =
        match && a.team !== match.player.team && shadowed(a, match.time);
      const visible =
        !hidden &&
        (i === p?.id || this.viewFrustum.intersectsSphere(this.actorBounds));
      v.root.visible = visible;
      const nickname = match.nickname(a.id);
      if (nickname) {
        let name = this.nicknames[i];
        if (!name) {
          name = this.nicknames[i] = document.createElement("span");
          name.className = "arena-nickname";
          name.textContent = nickname;
          name.dir = "auto";
          name.style.setProperty("--nickname-color", TEAMS[a.team].css);
          this.markers.after(name);
        }
        name.hidden = !visible || !!a.out;
        if (!name.hidden) {
          this.point.set(pos.x, 3.12, pos.z).project(this.camera);
          name.style.transform = `translate3d(${(this.point.x + 1) * this.nicknameWidth / 2}px,${(1 - this.point.y) * this.nicknameHeight / 2}px,0) translate(-50%,-100%)`;
        }
      }
      if (!visible) continue;
      const speed = Math.hypot(a.vx, a.vz);
      const cast = a.out
        ? 0
        : match
          ? a.skill.action > match.time
            ? 1 - (a.skill.action - match.time) / 0.62
            : 0
          : 0;
      const winner = celebrate && match?.winner === a.team && !a.out;
      const pose = poses?.[i];
      const animated = pose ? Object.assign(this.posedActors[i] ??= { ...a }, a, pose) : a;
      poseAvatar(
        v,
        animated,
        !paused || winner ? dt : 0,
        time,
        cast,
        match?.time,
        winner,
        this.camera,
        !!match?.surge,
        !this.speedLines || this.constrained,
        i === p?.id && cursor
          ? this.weaponAim.set(cursor.x, 1.06, cursor.z)
          : undefined,
        match && match.countdown > 0
          ? R.matchCountdown - match.countdown
          : undefined,
        i === p?.id ? trigger : undefined,
        this.beamOwners.has(a.id),
      );
      if (visible && !paused && !a.out && this.effects > 0) {
        if (
          i !== 0 &&
          speed > 2.4 &&
          !a.slide &&
          shallow(a) &&
          time > (this.footAt[i] ?? 0)
        ) {
          this.footAt[i] =
            time + (this.constrained ? 0.31 : speed > 9 ? 0.19 : 0.25);
          this.feedback.step(a);
          this.splash(
            a.x,
            a.z,
            0.22,
            4,
            0xb3eee4,
            1.8,
            Math.atan2(-a.vz, -a.vx),
          );
        }
        const timeRun = a.clockwork?.action === "run";
        const timeSlide = a.clockwork?.action === "slide";
        if (a.slide && time > (this.trailAt[i] ?? 0)) {
          this.trailAt[i] = time + (this.constrained ? .21 : .12);
          this.feedback.trail(a, .82, timeSlide ? 0xffe486 : 0xe5f7ff);
        } else if (
          !a.slide && (speed > R.baseSpeed * 1.12 ||
            (timeRun && speed > 4) ||
            ((a.burstUntil > (match?.time ?? 0) ||
              a.skill.swift > (match?.time ?? 0)) &&
              speed > 2)) &&
          time > (this.trailAt[i] ?? 0)
        ) {
          const swift = a.skill.swift > (match?.time ?? 0);
          this.trailAt[i] =
            time + (this.constrained ? .24 : timeRun ? .16 : swift ? .074 : .12);
          this.feedback.trail(
            a,
            0.75 + speed * 0.035,
            timeRun ? 0xffe996 : swift
              ? 0x6effcf
              : a.boost || match?.surge || a.burstUntil > (match?.time ?? 0)
                ? 0xe4fa79
                : 0xd5ebe6,
          );
        }
        if (
          a.crew === "snowball" &&
          speed > R.baseSpeed * 0.85 &&
          Math.random() < dt * 9
        )
          this.splash(
            a.x,
            a.z,
            0.28,
            1,
            0xd5f5ff,
            1.35,
            Math.atan2(-a.vz, -a.vx),
          );
        if (
          a.crew === "steam" &&
          a.skill.action > (match?.time ?? 0) &&
          Math.random() < dt * 13
        )
          this.splash(
            a.x - Math.cos(a.angle) * 0.66,
            a.z - Math.sin(a.angle) * 0.66,
            1.53,
            2,
            0xffedd0,
            1.9,
          );
        if (a.fill && Math.random() < dt * 12) {
          const fx = a.x + Math.cos(a.angle) * 0.78,
            fz = a.z + Math.sin(a.angle) * 0.78;
          this.splash(fx, fz, 0.53, 2, 0xa1f3d2, 1.3);
        }
        if (a.slide && Math.random() < dt * 42)
          this.splash(a.x, a.z, 0.23, 4, 0x93ecff, 4.3, a.slideAngle + Math.PI);
        if (a.wet > 45 && Math.random() < dt * 3)
          this.splash(a.x, a.z, 0.8, 1, 0x78cfff, 0.8);
        if (a.charge && Math.random() < dt * 23)
          this.splash(
            a.x + Math.cos(a.angle) * 1.04,
            a.z + Math.sin(a.angle) * 1.04,
            1.05,
            3,
            0xb73cff,
            1 + a.charge * 2.0,
          );
        if (a.boost && speed > 4 && Math.random() < dt * 24)
          this.splash(a.x, a.z, 0.23, 2, 0xb5f75b, 3);
      }
    }
    const target =
      this.aimedAt === undefined ? undefined : this.avatars[this.aimedAt];
    this.targetMarker.visible = !!target && !paused;
    if (target)
      this.targetMarker.position.set(
        target.root.position.x,
        0.24,
        target.root.position.z,
      );
    this.suction.count = this.smear.count = 0;
    if (!paused && p && this.avatars[p?.id ?? 0]) {
      const at = this.avatars[p?.id ?? 0].root.position;
      const speed = Math.hypot(p.vx, p.vz);
      const angle = Math.atan2(p.vz, p.vx);
      if (p.fill) {
        const nozzle = this.avatars[p?.id ?? 0].comic?.nozzle(this.nozzlePoint);
        const fillAngle = nozzle
          ? Math.atan2(nozzle.z - at.z, nozzle.x - at.x)
          : p.angle;
        const endX = nozzle?.x ?? at.x + Math.cos(fillAngle) * 0.58;
        const endY = nozzle?.y ?? 1.12;
        const endZ = nozzle?.z ?? at.z + Math.sin(fillAngle) * 0.58;
        this.fillStream.rotation.y = -fillAngle;
        this.fillStream.scale.z = 0.85 + Math.sin(time * 16) * 0.2;
        this.fillStream.position.set(
          endX - Math.cos(fillAngle) * 0.58,
          endY - 1.12,
          endZ - Math.sin(fillAngle) * 0.58,
        );
        for (let i = 0; i < 15; i++) {
          const t = (time * 2 + i / 15) % 1;
          const wave = (1 - t) * 0.58;
          const theta = time * 3 + i * 2.4;
          this.dummy.position.set(
            endX +
              Math.cos(fillAngle) * (1 - t) * 0.72 +
              Math.cos(theta) * wave,
            T.MathUtils.lerp(0.17, endY, t),
            endZ +
              Math.sin(fillAngle) * (1 - t) * 0.72 +
              Math.sin(theta) * wave,
          );
          this.dummy.rotation.set(0, -fillAngle, -0.62);
          this.dummy.scale.set(0.08 + t * 0.075, 0.045, 0.045);
          this.dummy.updateMatrix();
          this.suction.setMatrixAt(i, this.dummy.matrix);
          this.suction.setColorAt(i, this.suctionColor);
        }
        this.suction.count = 15;
        this.suction.instanceMatrix.needsUpdate = true;
        if (this.suction.instanceColor)
          this.suction.instanceColor.needsUpdate = true;
      }
      if (
        !this.constrained &&
        p.clockwork?.action !== "run" && p.clockwork?.action !== "slide" &&
        this.motionBlur &&
        this.dynamicCamera &&
        (!this.avatars[p?.id ?? 0].comic ||
          !this.speedLines ||
          (!match?.surge && p.burstUntil <= match!.time)) &&
        speed > R.baseSpeed * 1.03
      ) {
        // Velocity-aligned traces use a single draw and leave the sharp scene in place.
        for (let i = 0; i < 7; i++) {
          const behind = 0.56 + i * 0.21;
          const side = ((i % 3) - 1) * 0.27;
          this.dummy.position.set(
            at.x - Math.cos(angle) * behind + Math.sin(angle) * side,
            0.37 + i * 0.096,
            at.z - Math.sin(angle) * behind - Math.cos(angle) * side,
          );
          this.dummy.rotation.set(0, -angle, 0);
          this.dummy.scale.set(
            0.48 + speed * 0.041,
            0.07 + 0.09 * (1 - i / 7),
            1,
          );
          this.dummy.updateMatrix();
          this.smear.setMatrixAt(i, this.dummy.matrix);
        }
        this.smear.count = 7;
        this.smear.instanceMatrix.needsUpdate = true;
      }
    }
    this.fillStream.visible = !!p?.fill;
    if (this.fillStream.visible && p && this.avatars[p?.id ?? 0]) {
      this.fillStream.material.opacity =
        0.54 + Math.sin(time * 12) * 0.14 * this.effects;
    }
    const level = p?.swap
      ? Math.max(0.035, 1 - p.swap / R.swapTime)
      : p?.fill
        ? p.fillProgress
        : (p?.charge ?? 0) / R.chargeMax;
    const actionState =
      paused || !level
        ? ""
        : p?.swap
          ? "reload"
          : p?.fill
            ? "fill"
            : level >= 1
              ? "full"
              : level >= R.chargeCue
                ? "ready"
                : "charge";
    if (this.actionBar.dataset.state !== actionState)
      this.actionBar.dataset.state = actionState;
    if (level && !paused && this.avatars[p?.id ?? 0]) {
      const avatar = this.avatars[p?.id ?? 0];
      const at = avatar.root.position;
      this.point.set(at.x, 2.6, at.z);
      avatar.comic?.meterAnchor(this.point);
      this.point.project(this.camera);
      this.actionBar.style.left = (this.point.x + 1) * 50 + "%";
      this.actionBar.style.top = (1 - this.point.y) * 50 + "%";
      this.actionBar.style.setProperty("--level", String(level));
    }
    const flying = match?.balloons.find((b) => b.owner === match.player.id);
    if (preview && p) this.feedback.preview(p, preview);
    else if (flying) this.feedback.preview(flying.from, flying.to, true);
    else this.feedback.preview(null);
    for (let i = 0; i < 2; i++) {
      const fill = match
        ? match.duel ? 0 : clamp(match.scores[i === 0 ? 1 : 0] / R.target, 0, 1)
        : 0.13;
      if (!paused)
        this.tanks[i].scale.y = T.MathUtils.lerp(
          this.tanks[i].scale.y,
          0.05 + fill * 2.88,
          1 - Math.exp(-dt * 10),
        );
      this.tanks[i].position.y = 0.5 + this.tanks[i].scale.y / 2;
    }
    for (const e of this.nozzles) {
      const id = e.owner!;
      const actor = match?.actors[id];
      if (!this.avatars[id]?.root.visible) continue;
      const hose = e.hoseId !== undefined && e.hoseId >= 0 ? HOSES[e.hoseId] : undefined;
      const point = hose ? this.nozzlePoint.set(hose.x + 0.12, 1.29, hose.z) :
        this.avatars[id]?.comic?.nozzle(this.nozzlePoint) ?? this.nozzlePoint.set(e.x, 1.02, e.z);
      if (e.shotId !== undefined) {
        const outlet = this.outletPool.pop() ?? new T.Vector3();
        this.shotOutlets.set(e.shotId, outlet.copy(point));
      }
      if (e.kind === "bucket") {
        this.feedback.event(e, actor, point);
        if (this.effects > 0) this.comicFx.event(e, actor, point);
      } else if (this.effects > 0) this.comicFx.nozzle(point, e.weapon, e.angle ?? actor?.angle ?? 0);
    }
    this.nozzles.length = 0;
    this.activeNozzles.fill(undefined);
    // Continuous beams track the hands. Discrete shots keep their launch outlet.
    for (const id of this.beamOwners) {
      const avatar = this.avatars[id];
      if (!avatar?.root.visible || match.actors[id].hose >= 0) continue;
      let cached = this.muzzleCache.get(id);
      if (!cached) {
        cached = new T.Vector3();
        this.muzzleCache.set(id, cached);
      }
      this.activeNozzles[id] = avatar.comic?.nozzle(cached);
    }
    if (import.meta.env.DEV && this.debugOutlet) {
      const hose = match && match.player.hose >= 0 ? HOSES[match.player.hose] : undefined;
      const anchor = hose ? this.debugOutlet.position.set(hose.x + .12, 1.29, hose.z) :
        this.avatars[p?.id ?? 0]?.comic?.nozzle(this.debugOutlet.position);
      this.debugOutlet.visible = Boolean(this.debugOutlet.userData.enabled && anchor);
    }
    this.feedback.render(paused ? 0 : dt, match, this.viewFrustum, blend, this.activeNozzles, this.shotOutlets);
    if (this.shotOutlets.size) {
      this.liveOutlets.clear();
      if (match) for (const shot of match.shots)
        if (shot.reach - shot.left < 2.5) this.liveOutlets.add(shot.id);
      for (const [id, outlet] of this.shotOutlets) {
        if (this.liveOutlets.has(id)) continue;
        this.shotOutlets.delete(id);
        if (this.outletPool.length < 128) this.outletPool.push(outlet);
      }
    }
    this.comicFx.render(paused ? 0 : dt, this.camera, this.effects);
    this.drawZones(match);
    this.drawSupply(match);
    if (!paused) this.integrate(dt);
    for (const node of this.markers.children as HTMLCollectionOf<HTMLElement>) {
      this.point
        .set(Number(node.dataset.x), 3.3, Number(node.dataset.z))
        .project(this.camera);
      node.style.left = (this.point.x + 1) * 50 + "%";
      node.style.top = (1 - this.point.y) * 50 + "%";
    }
    this.renderer.render(this.scene, this.camera);
  }
  private drawSupply(match: Match) {
    const boxState = match.supply;
    if (!boxState) {
      if (this.supplyCrate) this.supplyCrate.visible = false;
      return;
    }
    if (!this.supplyCrate) {
      const crate = this.supplyCrate = new T.Group();
      box(crate, 0x083957, 0, .78, 0, 2.75, 1.52, 2.38);
      box(crate, 0x09b9dc, 0, .83, 0, 2.65, 1.38, 2.29);
      box(crate, 0x71eff3, 0, 1.55, 0, 2.83, .29, 2.45);
      for (const x of [-.98, .98])
        box(crate, 0xffd043, x, 1.56, 0, .25, .31, 2.52);
      for (const side of [-1, 1]) {
        const token = box(crate, 0xffda52, 0, .91, side * 1.18, .59, .59, .12);
        token.rotation.z = Math.PI / 4;
        const center = box(crate, 0xfffbac, 0, .91, side * 1.25, .25, .25, .07);
        center.rotation.z = Math.PI / 4;
      }
      ring(crate, 0x76ecfa, 0, .225, 0, 1.86);
      this.scene.add(crate);
    }
    this.supplyCrate.visible = true;
    this.supplyCrate.position.set(boxState.x, 0, boxState.z);
  }

  private drawZones(match: Match | null) {
    const zones = match?.zones ?? [];
    let clockMarkers = 0, zoneIndex = 0;
    for (const z of zones) {
      if (z.kind !== "time") continue;
      let marker = this.timeMarkers[clockMarkers++];
      if (!marker) {
        marker = new T.Group();
        this.scene.add(marker);
        ring(marker, 0xffa626, 0, .211, 0, 1.26).scale.z = .20;
        ring(marker, 0xffef84, 0, .238, 0, 1.11).scale.z = .15;
        marker.add(new T.LineSegments(clockDial, clockGold));
        this.timeMarkers.push(marker);
      }
      this.zoneBounds.center.set(z.x, 1, z.z);
      marker.visible = this.viewFrustum.intersectsSphere(this.zoneBounds);
      marker.position.set(z.x, 0, z.z);
      marker.rotation.y = -((z.until - (match?.time ?? 0)) / (match ? crewStats(match.actors[z.owner], "overclock").duration : CREW.overclock.duration)) * Math.PI * 2;
    }
    for (let i = clockMarkers; i < this.timeMarkers.length; i++) this.timeMarkers[i].visible = false;
    stormClock.value = this.clock;
    for (let i = 0; ; i++) {
      while (zones[zoneIndex]?.kind === "time") zoneIndex++;
      const z = zones[zoneIndex++];
      let root = this.zoneMeshes[i];
      if (!z) {
        if (!root) break;
        root.visible = false;
        continue;
      }
      if (!root) {
        root = new T.Group();
        this.scene.add(root);
        this.zoneMeshes.push(root);
        const pad = mesh(root, soapBar, 0xaac86d, 0, 0.14, 0, 1, 1, 0.16);
        pad.rotation.set(Math.PI / 2, 0, 0.6);
        const edge = mesh(
          root,
          soapEdge,
          soapEdgeMat,
          0,
          0.157,
          0,
          1,
          1,
          1,
          false,
        );
        edge.rotation.x = -Math.PI / 2;
        const radius = CREW.snowball.radius;
        mesh(root, stormRim, stormRimInk, 0, 0.25, 0, radius, 1, radius, false);
        for (let k = 0; k < 13; k++) {
          const a = k * 2.4,
            r = Math.sqrt(k / 13) * R.bubbleRadius;
          const o = mesh(
            root,
            zoneCrystal,
            new T.MeshToonMaterial({
              color: k % 2 ? 0x90dfff : 0xeee0ff,
              opacity: 0.58,
              transparent: true,
              depthWrite: false,
            }),
            Math.cos(a) * r,
            0.34 + (k % 4) * 0.49,
            Math.sin(a) * r,
            0.19 + (k % 5) * 0.075,
            0.19 + (k % 5) * 0.075,
            0.19 + (k % 5) * 0.075,
            false,
          );
          const rim = new T.Mesh(o.geometry, gadgetRim);
          rim.scale.setScalar(1.16);
          o.add(rim);
          o.userData.height = o.position.y;
          o.userData.orbit = a;
          o.userData.distance = r;
        }
        const deck = mesh(
          root,
          stormDeck,
          stormInk,
          0,
          0.228,
          0,
          CREW.snowball.radius,
          1,
          CREW.snowball.radius,
          false,
        );
        const mark = ring(root, 0xbf66ff, 0, 0.252, 0, 0.93);
        mark.scale.z = 0.135;
        const padRim = new T.Mesh(soapBar, gadgetRim);
        padRim.position.copy(pad.position);
        padRim.rotation.copy(pad.rotation);
        padRim.scale.copy(pad.scale).multiplyScalar(1.13);
        root.add(padRim);
        root.userData.padRim = padRim;
        root.userData.storm = deck;
        root.userData.mark = mark;
      }
      this.zoneBounds.center.set(z.x, 1, z.z);
      root.visible = this.viewFrustum.intersectsSphere(this.zoneBounds);
      if (!root.visible) continue;
      root.position.set(z.x, 0, z.z);
      root.children.forEach((o, k) => {
        if (o === root.userData.padRim) {
          o.visible =
            z.kind === "soap" &&
            (match?.time ?? Infinity) - (z.born ?? -Infinity) < 1;
          return;
        }
        if (o === root.userData.storm) {
          o.visible = z.kind === "storm" && this.effects > 0;
          return;
        }
        if (o === root.userData.mark) {
          o.visible = z.kind === "shadow";
          return;
        }
        o.visible =
          z.kind === "soap"
            ? k < 2
            : z.kind === "storm"
              ? k >= 2
              : z.kind === "bubble" && k >= 3;
        if (k >= 3 && this.constrained && k % 2 === 0) o.visible = false;
        if (k >= 3 && o.visible) {
          o.children[0].visible =
            z.kind === "bubble" &&
            (match?.time ?? Infinity) - (z.born ?? -Infinity) < 1;
          const storm = z.kind === "storm";
          const t =
            o.userData.orbit + this.clock * (storm ? 2.7 + k * 0.027 : 0.16);
          const r = storm
            ? (o.userData.distance / R.bubbleRadius) * CREW.snowball.radius
            : o.userData.distance;
          o.position.x = Math.cos(t) * r;
          o.position.z = Math.sin(t) * r;
          o.position.y =
            o.userData.height +
            Math.sin(this.clock * (storm ? 7 : 2) + k) * 0.24;
          o.rotation.set(0.5, t * 2, 0.54);
        }
      });
    }
    const balloons = match?.balloons ?? [];
    for (let i = 0; i < Math.max(balloons.length, this.balloons.length); i++) {
      const b = balloons[i];
      let o = this.balloons[i];
      if (!b) {
        o.visible = false;
        continue;
      }
      if (!o) {
        o = ball(this.scene, 0xd478ee, 0, 0, 0, 0.24, 0.3, 0.24);
        const rim = new T.Mesh(o.geometry, gadgetRim);
        rim.scale.setScalar(1.15);
        o.add(rim);
        this.balloons.push(o);
      }
      o.visible = true;
      o.children[0].visible = b.age < 1;
      const travel = b.age / R.balloonFlight;
      o.position.set(b.x, balloonHeight(travel), b.z);
      const squeeze = Math.sin(travel * Math.PI * 3) * 0.2;
      o.scale.set(
        0.24 * (1 + squeeze),
        0.3 * (1 - squeeze),
        0.24 * (1 + squeeze),
      );
      o.rotation.y = travel * 3.3;
    }
  }
  private integrate(dt: number) {
    this.dummy.rotation.set(0, 0, 0);
    let count = 0;
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt;
      p.vy -= 12.7 * dt;
      if (p.y < 0.2) {
        p.life = 0;
        continue;
      }
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(p.size * Math.max(0.18, p.life / p.max));
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(count, this.dummy.matrix);
      this.particleMesh.setColorAt(count++, this.shade.setHex(p.color));
    }
    this.particleMesh.count = count;
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor)
      this.particleMesh.instanceColor.needsUpdate = true;
  }
}
