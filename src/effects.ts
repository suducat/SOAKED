import * as T from "three";
import { CREW, POOLS, RULES as R, WEAPONS } from "./config.ts";
import { balloonHeight, gadgetLanding, shotSize } from "./game.ts";
import type { Point } from "./config.ts";
import type { Actor, Event, Match } from "./game.ts";

const CAPACITY = 225;

function movingWater() {
  const geometry = new T.PlaneGeometry().rotateX(-Math.PI / 2);
  const motion = new T.InstancedBufferAttribute(
    new Float32Array(CAPACITY * 4),
    4,
  );
  motion.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("motion", motion);
  const mesh = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { clock: { value: 0 } },
      vertexShader: `
        attribute vec4 motion;
        varying vec2 surface;
        varying vec4 water;
        void main() {
          surface=uv;
          water=motion;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        uniform float clock;
        varying vec2 surface;
        varying vec4 water;
        void main() {
          float along=surface.x;
          bool hose=water.z>1.5;
          float motionMode=min(water.z,1.);
          float phase=water.x;
          float flow=along*8.-phase*8.+water.y-clock*13.;
          float ribbons=sin(flow*2.4)*.055+sin(flow*.9)*.098;
          float center=ribbons*sin(3.14159*along);
          float edge=abs(surface.y-.50-center)*2.;
          float rounded=(along-.72)/.26;
          float bulb=sqrt(max(0.,1.-rounded*rounded));
          float taper=smoothstep(.06,.83,along)*(1.-smoothstep(.70,.98,along));
          float launch=1.-smoothstep(.03,.25,phase);
          float breakup=smoothstep(.43,.79,phase);
          float wave=smoothstep(.16,.63,phase)*sin(flow*1.91)*.12;
          float pulse=.12*sin(flow*1.75)*smoothstep(.05,.45,phase);
          float tip=max(bulb*(.69+wave-launch*.21-breakup*.12+pulse),
                        taper*(.34+motionMode*.06+launch*.08-breakup*.16));
          // The sheet thins, then sheds peeled ribbons from its wake.
          float streamlet=breakup*.22*smoothstep(.03,.16,along)*(1.-smoothstep(.31,.52,along));
          float strand=abs(surface.y-.29+sin(flow)*.045)*2.;
          if(strand < streamlet && strand-streamlet < edge-tip) {
            edge=strand;
            tip=streamlet;
          }
          if(hose) {
            // A broad jet starts as three strands and rolls into a foamy crown.
            float waveFront=smoothstep(.19,.83,along);
            tip=(.16+waveFront*.51)*smoothstep(.04,.17,along)*(1.-smoothstep(.92,1.,along));
            tip+=sin(flow*2.7)*waveFront*.09;
            float jet=abs(surface.y-.50 + .21*sin(along*2.3)+sin(flow)*.04)*2.;
            float sideJet=.19*smoothstep(.17,.57,along)*(1.-smoothstep(.83,.98,along));
            if (jet-sideJet<edge-tip) { edge=jet; tip=sideJet; }
          }
          float feather=max(fwidth(edge)*.86,.024);
          float rimWidth=.055+.048*(1.-smoothstep(.27,1.,phase));
          if(edge>tip+feather+rimWidth || tip<.02) discard;
          if (edge>tip+.018) {
            gl_FragColor=vec4(1.,1.,1.,1.-smoothstep(tip+rimWidth,tip+rimWidth+feather,edge));
            return;
          }
          vec3 blue=mix(vec3(.014,.27,.73),vec3(.065,.68,.82),motionMode);
          vec3 ink=vec3(.038,.10,.22);
          float split=.18+sin(flow+.7)*.10;
          float sheet=smoothstep(split,split+.059,.58-abs(surface.y-.59)*2.);
          vec3 color=mix(blue,vec3(.24,.80,.98),sheet);
          float gleam=smoothstep(.59,.78,sin(flow*1.72+surface.y*10.))
                      *smoothstep(.14,.33,along)*(1.-smoothstep(.74,.99,along));
          if(hose) color=mix(color,vec3(.90,.99,1.),smoothstep(.67,.96,sin(flow*2.4+edge*9.))*.73);
          color=mix(color,vec3(.96,.995,1.),gleam*(1.-smoothstep(.14,.37,edge)));
          vec2 bead=vec2(fract(along*4.-clock*9.+water.y)-.5,
                         surface.y-.53-sin(flow*.91)*.11);
          float pearl=1.-smoothstep(.04,.15,length(bead*vec2(1.,3.3)));
          color=mix(color,vec3(.75,.97,1.),pearl*.72);
          color=mix(color,ink,smoothstep(tip-.13,tip-.035,edge));
          vec3 rim=mix(vec3(.96,.99,1.),vec3(1.,.78,.51),water.w*.84);
          color=mix(color,rim,smoothstep(tip-.037,tip+.02,edge));
          gl_FragColor=vec4(color,1.);
          #include <colorspace_fragment>
        }`,
    }),
    CAPACITY,
  );
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return { mesh, motion };
}
const PUDDLE = new T.CircleGeometry(1, 28);
const RIPPLE = new T.RingGeometry(0.87, 1, 24);
const WAKE = new T.BufferGeometry();
WAKE.setAttribute(
  "position",
  new T.Float32BufferAttribute(
    [
      -1.4, 0.45, 0, 0.3, 0.22, 0, -0.27, 0.59, 0, -1.05, -0.43, 0, 0.43, -0.13,
      0, 0.12, -0.51, 0, -0.83, 0.04, 0, 0.7, 0.04, 0, 0.28, -0.06, 0,
    ],
    3,
  ),
);
const Y = 1.06;

type Accent = {
  x: number;
  z: number;
  age: number;
  duration: number;
  scale: number;
  angle: number;
  color: number;
  mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
};

const liquid = (jet = false) =>
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: {
      life: { value: 0 },
      time: { value: 0 },
      color: { value: new T.Color(0x71e5d5) },
      jet: { value: +jet },
    },
    vertexShader: `varying vec2 surface;
    void main() {
      surface=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
    }`,
    fragmentShader: `varying vec2 surface;
    uniform float life, time, jet;
    uniform vec3 color;
    void main() {
      float x=surface.x, y=surface.y-.5;
      float current=x*23.-time*(jet>.5 ? 31. : 12.);
      float bend=sin(current*.84)*.085 + cos(current*.37)*.105;
      float curl=sin(current*1.77+y*13.);
      float zigzag=sin(current*.99-y*21.);
      float width=.57+curl*.13+zigzag*.087;
      float expanse=jet>.5 ? smoothstep(0.,.13,x)*(1.-.65*smoothstep(.84,1.,x)) : (.29+.71*x);
      width*=.46+.54*expanse;
      float edge=abs(y-bend*(.5+.5*expanse))*2.;
      float mask=1.-smoothstep(width,width+.035,edge);
      float foam=smoothstep(.34,.78, curl*.58+zigzag*.45);
      float inner=abs(y-bend-.07*sin(current*.68));
      float white=(1.-smoothstep(.035,.14,inner))*smoothstep(.03,.61,cos(current*.93));
      float strands=smoothstep(.014,.042,abs(abs(y-bend)-(.23+zigzag*.034)));
      float beads=smoothstep(.58,.92, sin(current*1.64)*cos(y*28.+current*.6))
                  * smoothstep(.21,.37,abs(y));
      vec3 tint=mix(color,vec3(.045,.33,.86),smoothstep(.17,.58,edge)*.65);
      tint=mix(tint,vec3(.80,.97,1.),clamp(white+foam*(1.-strands)*.66,0.,1.));
      tint=mix(tint,vec3(.055,.22,.49),smoothstep(width-.11,width-.03,edge)*.71);
      tint=mix(tint,vec3(.95,.997,1.),smoothstep(width-.045,width+.016,edge)*.8);
      float endFade=jet>.5 ? 1.-smoothstep(.88,1.0,x)*.66 : 1.-smoothstep(.86,1.01,x)*.43;
      gl_FragColor = vec4(tint, max(mask*(.72+.28*foam),beads*.66) * life * endFade);
      #include <colorspace_fragment>
    }`,
  });
const beamGeometry = new T.PlaneGeometry();
const beamTilt = new T.Quaternion().setFromAxisAngle(
  new T.Vector3(1, 0, 0),
  -Math.PI / 2,
);
const waterSector = (arc: number) => {
  const geometry = new T.BufferGeometry();
  const verts: number[] = [],
    uv: number[] = [];
  const slices = 24;
  for (let i = 0; i < slices; i++) {
    const a = arc * ((2 * i) / slices - 1);
    const b = arc * ((2 * (i + 1)) / slices - 1);
    verts.push(
      0,
      0,
      0,
      Math.cos(a),
      0.36,
      Math.sin(a),
      Math.cos(b),
      0.36,
      Math.sin(b),
    );
    uv.push(0, 0.5, 1, i / slices, 1, (i + 1) / slices);
  }
  geometry.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  return geometry;
};
const fanGeometry = waterSector(R.bucketArc);
const pulseFan = waterSector(CREW.pulse.arc);
const finnFan = waterSector(CREW.finn.arc);

// A curled, open wall of water. The arc rises and thins as it travels.
const waveGeometry = new T.BufferGeometry();
{
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const rows = 4,
    columns = 20;
  for (let row = 0; row <= rows; row++) {
    const h = row / rows;
    for (let col = 0; col <= columns; col++) {
      const theta = (col / columns - 0.5) * Math.PI * 1.66;
      const taper = (0.8 + 0.2 * Math.cos(theta)) * h;
      const r = 0.92 + Math.sin(h * Math.PI) * 0.13 - h * h * 0.16;
      positions.push(
        Math.cos(theta) * r,
        taper + 0.07 * Math.cos(theta * 6) * h,
        Math.sin(theta) * r,
      );
      uv.push(col / columns, h);
      if (col && row) {
        const n = row * (columns + 1) + col;
        indices.push(
          n - columns - 2,
          n - 1,
          n,
          n - columns - 2,
          n,
          n - columns - 1,
        );
      }
    }
  }
  waveGeometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(positions, 3),
  );
  waveGeometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  waveGeometry.setIndex(indices);
}
export class Effects {
  private waterTime = 0;
  private transform = new T.Object3D();
  private readonly drops = movingWater();
  private readonly shotBounds = new T.Sphere();
  private accents: Accent[];
  private cursor = 0;
  private streams: {
    mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    age: number;
    duration: number;
  }[];
  private streamCursor = 0;
  private skillCursor = 0;
  private skillWaves: {
    mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    life: number;
    duration: number;
    reach: number;
    swell: boolean;
  }[];
  private beamMeshes: T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
  private turn = new T.Quaternion();
  private readonly up = new T.Vector3(0, 1, 0);
  private arc: T.Line;
  private arcPositions = new Float32Array(25 * 3);
  private landing: T.Mesh;
  private landingCenter: T.Mesh;

  constructor(scene: T.Scene) {
    this.streams = Array.from({ length: 20 }, () => {
      const mesh = new T.Mesh(beamGeometry, liquid());
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, age: 0, duration: 1 };
    });
    this.skillWaves = Array.from({ length: 8 }, () => {
      const mesh = new T.Mesh(waveGeometry, liquid());
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, life: 0, duration: 1, reach: 1, swell: false };
    });
    this.beamMeshes = Array.from({ length: R.playersPerTeam * 2 }, () => {
      const mesh = new T.Mesh(beamGeometry, liquid(true));
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });
    const path = new T.BufferGeometry();
    path.setAttribute(
      "position",
      new T.BufferAttribute(this.arcPositions, 3).setUsage(T.DynamicDrawUsage),
    );
    this.arc = new T.Line(
      path,
      new T.LineBasicMaterial({
        color: 0xf5ffe1,
        depthTest: false,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.arc.frustumCulled = false;
    this.arc.renderOrder = 10;
    scene.add(this.arc);
    const ring = new T.Mesh(
      new T.RingGeometry(R.balloonRadius - 0.065, R.balloonRadius, 64),
      new T.MeshBasicMaterial({
        color: 0xffebae,
        depthWrite: false,
        transparent: true,
        opacity: 0.9,
        side: T.DoubleSide,
      }),
    );
    const center = new T.Mesh(
      new T.CircleGeometry(R.balloonRadius, 64),
      new T.MeshBasicMaterial({
        color: 0xa8c8f2,
        depthWrite: false,
        transparent: true,
        opacity: 0.16,
        side: T.DoubleSide,
      }),
    );
    this.landing = ring;
    this.landingCenter = center;
    for (const marker of [ring, center]) {
      marker.rotation.x = -Math.PI / 2;
      scene.add(marker);
    }
    this.preview(null);
    scene.add(this.drops.mesh);
    this.accents = Array.from({ length: 40 }, () => {
      const mesh = new T.Mesh(
        RIPPLE,
        new T.MeshBasicMaterial({
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          toneMapped: false,
        }),
      );
      mesh.visible = false;
      scene.add(mesh);
      return {
        x: 0,
        z: 0,
        age: 0,
        duration: 0,
        scale: 1,
        angle: 0,
        color: 0xffffff,
        mesh,
      };
    });
  }

  clear() {
    this.drops.mesh.count = 0;
    for (const accent of this.accents) accent.mesh.visible = false;
    for (const stream of this.streams) stream.mesh.visible = false;
    for (const w of this.skillWaves) w.mesh.visible = false;
    for (const mesh of this.beamMeshes) mesh.visible = false;
    this.preview(null);
  }

  preview(from: Point | null, aim?: Point, inFlight = false) {
    this.arc.visible = !!from && !inFlight;
    this.landing.visible = this.landingCenter.visible = !!from;
    if (!from || !aim) return;
    const to = inFlight ? aim : gadgetLanding(from, aim);
    this.landing.position.set(to.x, 0.21, to.z);
    this.landingCenter.position.set(to.x, 0.206, to.z);
    if (inFlight) return;
    for (let i = 0; i < 25; i++) {
      const t = i / 24;
      this.arcPositions[i * 3] = from.x + (to.x - from.x) * t;
      this.arcPositions[i * 3 + 1] = balloonHeight(t);
      this.arcPositions[i * 3 + 2] = from.z + (to.z - from.z) * t;
    }
    this.arc.geometry.getAttribute("position").needsUpdate = true;
  }

  private waterFan(event: Event, outlet?: T.Vector3) {
    const stream = this.streams[this.streamCursor++ % this.streams.length];
    const mesh = stream.mesh;
    stream.age = 0;
    stream.duration = 0.67;
    mesh.visible = true;
    mesh.material.uniforms.color.value.setHex(event.team ? 0xf1b584 : 0x63d9d7);
    mesh.geometry = fanGeometry;
    mesh.position.set(outlet?.x ?? event.x, outlet?.y ?? 0.25, outlet?.z ?? event.z);
    mesh.rotation.set(0, -(event.angle ?? 0), 0);
    mesh.scale.setScalar(0.2);
  }

  private skillWave(e: Event, reach: number, color: number, swell: boolean) {
    const w = this.skillWaves[this.skillCursor++ % this.skillWaves.length];
    w.mesh.geometry = swell
      ? waveGeometry
      : e.kind === "skill-finn"
        ? finnFan
        : pulseFan;
    w.mesh.position.set(e.x, 0.21, e.z);
    w.mesh.rotation.y = -(e.angle ?? 0);
    w.mesh.material.uniforms.color.value.setHex(color);
    w.life = 0;
    w.duration = swell ? 0.73 : 0.41;
    w.reach = reach;
    w.swell = swell;
    w.mesh.visible = true;
  }
  event(event: Event, actor: Actor | undefined, outlet?: T.Vector3) {
    switch (event.kind) {
      case "momentum":
        this.accent(event.x, event.z, 0.43, 2.3, 0xe5fd8d);
        this.accent(event.x, event.z, 0.27, 1.65, 0xa6ffdc);
        break;
      case "skill-steam":
        this.accent(event.x, event.z, 0.61, CREW.steam.radius, 0xfff5de);
        this.skillWave(event, CREW.steam.radius, 0xf7ead5, true);
        break;
      case "skill-rush":
        for (let i = 0; event.to && i < 5; i++)
          this.accent(
            event.x + ((event.to.x - event.x) * i) / 5,
            event.z + ((event.to.z - event.z) * i) / 5,
            0.31,
            0.83,
            0xe4fa79,
            event.angle,
          );
        break;
      case "skill-pulse":
        this.skillWave(event, event.value ?? CREW.pulse.reach, 0x39c9ff, false);
        break;
      case "pulse-water": {
        const pool = POOLS[event.value ?? -1];
        if (pool)
          this.accent(
            event.x,
            event.z,
            0.75,
            Math.min(pool.w, pool.d) * 0.48,
            0x78cdff,
          );
        break;
      }
      case "skill-finn":
        this.skillWave(event, event.value ?? CREW.finn.radius, 0x51cfff, false);
        break;
      case "skill-snowball":
      case "shield":
      case "shield-break":
      case "rush-swift":
      case "finn-water":
        this.accent(
          event.x,
          event.z,
          0.35,
          1.55,
          event.kind === "rush-swift" ? 0xe4fa79 : 0xc0eeff,
        );
        break;
      case "bucket":
        this.waterFan(event, outlet);
        this.accent(
          event.x + Math.cos(event.angle ?? 0) * 2.5,
          event.z + Math.sin(event.angle ?? 0) * 2.5,
          0.66,
          1.8,
          0xaae9de,
        );
        break;
      case "burst":
        this.accent(event.x, event.z, 0.64, R.balloonRadius, 0xe5f9ef);
        this.accent(event.x, event.z, 0.37, R.balloonRadius * 1.12, 0x9fe6f2);
        break;
      case "goal":
        this.accent(event.x, event.z, 0.59, 2.8, 0xe4f958);
        break;
      case "flag":
        this.accent(event.x, event.z, 1.7, 1.5, 0xf3f8d4);
        this.accent(event.x, event.z, 0.48, 2.6, 0xa6eadf);
        this.accent(event.x, event.z, 0.27, 1.85, 0xffffff);
        break;
      case "fill-end":
        this.accent(event.x, event.z, 0.52, 1.4, 0x5de5cd);
        break;
      case "slide":
      case "slide-end":
        if (actor)
          this.trail(actor, event.kind === "slide" ? 0.95 : 0.55, 0xd5ebe6);
        break;
      case "boost":
        if (actor) this.trail(actor, 1.2, 0xe4fa79);
        break;
    }
  }

  trail(actor: Actor, size: number, color: number) {
    this.accent(
      actor.x,
      actor.z,
      0.29,
      size,
      color,
      Math.atan2(actor.vz, actor.vx),
    );
  }

  step(actor: Actor) {
    this.accent(actor.x, actor.z, 0.39, 0.57, 0xc0e5dd);
  }

  private accent(
    x: number,
    z: number,
    duration: number,
    scale: number,
    color: number,
    angle = 0,
  ) {
    const a = this.accents[this.cursor++ % this.accents.length];
    Object.assign(a, { x, z, duration, scale, color, angle, age: 0 });
    a.mesh.visible = true;
    a.mesh.material.color.setHex(color);
    a.mesh.geometry =
      color === 0xe4fa79 || color === 0xd5ebe6
        ? WAKE
        : color === 0xf3f8d4
          ? PUDDLE
          : RIPPLE;
  }

  render(
    dt: number,
    match: Match | null,
    frustum: T.Frustum,
    blend = 1,
    nozzles: (T.Vector3 | undefined)[] = [],
    outlets?: ReadonlyMap<number, T.Vector3>,
  ) {
    for (const w of this.skillWaves) {
      if (!w.mesh.visible) continue;
      w.life += dt;
      const t = w.life / w.duration;
      w.mesh.visible = t < 1;
      const radius = w.reach * Math.min(1, 0.14 + t * 1.29);
      w.mesh.scale.set(
        radius,
        w.swell ? Math.max(0.08, Math.sin(t * Math.PI) * 1.65) : (1 - t) * 1.35,
        radius,
      );
      w.mesh.material.uniforms.life.value = Math.max(0, 1 - t) ** 0.78;
      w.mesh.material.uniforms.time.value = w.life;
    }
    for (const stream of this.streams) {
      if (!stream.mesh.visible) continue;
      stream.age += dt;
      const t = stream.age / stream.duration;
      stream.mesh.visible = t < 1;
      stream.mesh.material.uniforms.life.value = (1 - Math.min(1, t)) ** 0.7;
      stream.mesh.material.uniforms.time.value = stream.age;
      const radius = WEAPONS.bucket.reach * Math.min(1, 0.2 + t * 3);
      stream.mesh.scale.set(
        radius,
        Math.max(0.08, Math.sin(t * Math.PI) * 1.92),
        radius,
      );
    }
    for (const mesh of this.beamMeshes) mesh.visible = false;
    for (const beam of match?.beams ?? []) {
      const mesh = this.beamMeshes[beam.owner];
      const nozzle = nozzles[beam.owner];
      const start =
        nozzle &&
        (beam.to.x - nozzle.x) * (beam.to.x - beam.x) +
          (beam.to.z - nozzle.z) * (beam.to.z - beam.z) >
          0
          ? nozzle
          : undefined;
      const x = start?.x ?? beam.x,
        z = start?.z ?? beam.z;
      const dx = beam.to.x - x,
        dz = beam.to.z - z;
      const length = Math.hypot(dx, dz);
      if (length < 0.02) continue;
      mesh.visible = true;
      mesh.material.uniforms.color.value.setHex(
        match!.actors[beam.owner].team ? 0xf1b584 : 0x63d9d7,
      );
      mesh.material.uniforms.life.value = Math.min(
        1,
        Math.max(0.18, (beam.end - match!.time) * 9),
      );
      mesh.material.uniforms.time.value =
        beam.duration - (beam.end - match!.time);
      mesh.position.set(x + dx / 2, start?.y ?? Y, z + dz / 2);
      mesh.quaternion
        .copy(this.turn.setFromAxisAngle(this.up, -Math.atan2(dz, dx)))
        .multiply(beamTilt);
      mesh.scale.set(length, R.chargeBeamRadius * 3.8, 1);
    }
    for (const a of this.accents) {
      if (!a.mesh.visible) continue;
      a.age += dt;
      const t = a.age / a.duration;
      a.mesh.visible = t < 1;
      if (!a.mesh.visible) continue;
      const stretched = a.mesh.geometry === WAKE;
      const offset = stretched ? 0.41 + t * 0.75 : 0;
      a.mesh.position.set(
        a.x - Math.cos(a.angle) * offset,
        0.21 + (a.color === 0xe4f958 ? 0.15 : 0),
        a.z - Math.sin(a.angle) * offset,
      );
      a.mesh.rotation.set(-Math.PI / 2, 0, -a.angle);
      const s = a.scale * (0.38 + t * 0.62);

      a.mesh.scale.set(
        s * (stretched ? 1.43 : 1),
        s * (stretched ? 0.67 : 1),
        1,
      );
      a.mesh.material.opacity =
        (a.mesh.geometry === PUDDLE ? 0.3 : 0.7) * (1 - t) ** 1.4;
    }

    const { mesh, motion } = this.drops;
    this.waterTime += dt;
    mesh.material.uniforms.clock.value = this.waterTime;
    let index = 0;
    for (const shot of match?.shots ?? []) {
      const shotX = T.MathUtils.lerp(shot.previous.x, shot.x, blend);
      const shotZ = T.MathUtils.lerp(shot.previous.z, shot.z, blend);
      const nozzle = outlets?.get(shot.id);
      const distance = shot.reach - shot.left;
      const join = nozzle ? 1 - T.MathUtils.smoothstep(distance, 0, 2.5) : 0;
      const angle = Math.atan2(shot.vz, shot.vx);
      const vx = Math.cos(angle), vz = Math.sin(angle);
      const visualX = nozzle ? T.MathUtils.lerp(shotX, nozzle.x + vx * distance, join) : shotX;
      const visualZ = nozzle ? T.MathUtils.lerp(shotZ, nozzle.z + vz * distance, join) : shotZ;
      const progress = distance / shot.reach;
      const fall = T.MathUtils.smoothstep(progress, 0.69, 1);
      const fast = shot.kind === "electric" || shot.kind === "hose";
      const radius = shotSize(progress, shot.kind);
      const length =
        radius *
        (shot.kind === "hose" ? 6.5 : fast ? 7.1 : 6.0) *
        T.MathUtils.lerp(1.13, 0.72, fall);
      const width = radius * (shot.kind === "electric" ? 0.66 : 1) *
        T.MathUtils.lerp(1.25, 1.75, fall);
      const bounds = this.shotBounds;
      bounds.center.set(
        visualX - vx * length * 0.41,
        T.MathUtils.lerp(Y, nozzle?.y ?? Y, join) * (1 - fall) + 0.23 * fall,
        visualZ - vz * length * 0.41,
      );
      bounds.radius = Math.hypot(length, width) * .5 + .1;
      if (!frustum.intersectsSphere(bounds)) continue;
      const o = this.transform;
      o.position.copy(bounds.center);
      o.rotation.y = -angle;
      o.scale.set(length, 1, width);
      o.updateMatrix();
      mesh.setMatrixAt(index, o.matrix);
      motion.setXYZW(
        index,
        progress,
        (shot.id % 13) * 0.47,
        shot.kind === "hose" ? 2 : fast ? 1 : 0,
        match!.actors[shot.owner].team,
      );
      index++;
    }
    mesh.count = index;
    if (index) {
      mesh.instanceMatrix.addUpdateRange(0, index * mesh.instanceMatrix.itemSize);
      motion.addUpdateRange(0, index * motion.itemSize);
      mesh.instanceMatrix.needsUpdate = true;
      motion.needsUpdate = true;
    }
  }
}
