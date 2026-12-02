import { arenaTexture } from "./arena-textures.ts";
import { poolRadii } from "./pool.ts";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  BASES,
  DRY_ZONES,
  RULES as R,
  HOSES,
  OBSTACLES,
  POOLS,
  PROMENADES,
  WALLS,
  SOURCES,
  TANKS,
  TEAMS,
  WEAPON_STATIONS,
} from "./config.ts";
import parkSign from "../assets/park/sign.webp?url";
import parkPlanter from "../assets/park/planter.webp?url";
import blueSlide from "../assets/park/blue-slide.webp?url";
import waveSign from "../assets/park/wave-sign.webp?url";
import whale from "../assets/park/whale.webp?url";
import blueKiosk from "../assets/park/blue-kiosk.webp?url";
const materials = new Map<number, T.MeshStandardMaterial>();
export function mat(c: number) {
  if (!materials.has(c))
    materials.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.63 }));
  return materials.get(c)!;
}
export const boxGeo = new T.BoxGeometry(1, 1, 1),
  sphereGeo = new T.SphereGeometry(1, 14, 10),
  cylGeo = new T.CylinderGeometry(1, 1, 1, 24);
export function mesh(
  group: T.Object3D,
  g: T.BufferGeometry,
  m: T.Material | number,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  shadow = true,
) {
  const o = new T.Mesh(g, typeof m === "number" ? mat(m) : m);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.castShadow = shadow;
  o.receiveShadow = true;
  group.add(o);
  return o;
}
export const box = (
  g: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  shadow = true,
) => mesh(g, boxGeo, c, x, y, z, w, h, d, shadow);
export const ball = (
  g: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
  d = w,
) => mesh(g, sphereGeo, c, x, y, z, w, h, d);
export const cylinder = (
  g: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
) => mesh(g, cylGeo, c, x, y, z, r, h, r);
const ringGeo = new T.TorusGeometry(1, 0.13, 6, 28);
export function ring(
  g: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  r: number,
  horizontal = true,
) {
  const o = mesh(g, ringGeo, c, x, y, z, r, r, r);
  if (horizontal) o.rotation.x = Math.PI / 2;
  return o;
}
function tube(g: T.Object3D, points: T.Vector3[], r: number, c: number) {
  return mesh(
    g,
    new T.TubeGeometry(
      new T.CatmullRomCurve3(points),
      points.length < 5 ? 11 : 21,
      r,
      6,
      false,
    ),
    c,
  );
}
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
function textTexture(text: string, fg: string, bg?: string) {
  const el = document.createElement("canvas");
  el.width = 512;
  el.height = 128;
  const ctx = el.getContext("2d")!;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);
  }
  ctx.font = "900 66px system-ui";
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 65);
  const tex = new T.CanvasTexture(el);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
function label(
  g: T.Object3D,
  text: string,
  x: number,
  z: number,
  w: number,
  color: string,
  rotation = 0,
) {
  const o = mesh(
    g,
    new T.PlaneGeometry(w, w / 4),
    new T.MeshBasicMaterial({
      map: textTexture(text, color),
      transparent: true,
      depthWrite: false,
    }),
    x,
    0.087,
    z,
    1,
    1,
    1,
    false,
  );
  o.rotation.set(-Math.PI / 2, 0, rotation);
  return o;
}
const bone = 0xe4d5ae,
  dark = 0x294c4b,
  wood = 0xb27a52,
  ochre = 0xdb9f46;
const foliageClock = { value: 0 };
const simpleWater = { value: false };
const inkRamp = new T.DataTexture(
  new Uint8Array([69, 116, 173, 225, 255]),
  5,
  1,
  T.RedFormat,
);
inkRamp.minFilter = inkRamp.magFilter = T.NearestFilter;
inkRamp.needsUpdate = true;

function flat(
  g: T.Object3D,
  shape: T.Shape,
  material: T.Material | number,
  x: number,
  y: number,
  z: number,
) {
  const part = mesh(
    g,
    new T.ShapeGeometry(shape, 12),
    material,
    x,
    y,
    z,
    1,
    1,
    1,
    false,
  );
  part.rotation.x = -Math.PI / 2;
  return part;
}
function roundPlan(w: number, d: number, radii: readonly number[], extra = 0) {
  const shape = new T.Shape(),
    x = w / 2 + extra,
    z = d / 2 + extra;
  const [a, b, c, e] = radii.map((r) => r + extra);
  shape.moveTo(-x + a, z);
  shape.lineTo(x - b, z);
  shape.absarc(x - b, z - b, b, Math.PI / 2, 0, true);
  shape.lineTo(x, -z + c);
  shape.absarc(x - c, -z + c, c, 0, -Math.PI / 2, true);
  shape.lineTo(-x + e, -z);
  shape.absarc(-x + e, -z + e, e, -Math.PI / 2, -Math.PI, true);
  shape.lineTo(-x, z - a);
  shape.absarc(-x + a, z - a, a, Math.PI, Math.PI / 2, true);
  shape.closePath();
  return shape;
}
function terrace(
  g: T.Object3D,
  x: number,
  z: number,
  w: number,
  d: number,
  y: number,
  radius: number,
  color: number,
) {
  return flat(
    g,
    roundPlan(w, d, [radius, radius, radius, radius]),
    color,
    x,
    y,
    z,
  );
}
function posts(
  g: T.Object3D,
  points: T.Vector3[],
  color: number,
  radius = 0.055,
) {
  tube(g, points, radius, color);
}
function stamp(
  g: T.Object3D,
  x: number,
  y: number,
  z: number,
  text: string,
  fg: string,
  w: number,
) {
  const sign = mesh(
    g,
    new T.PlaneGeometry(w, w / 4),
    new T.MeshBasicMaterial({
      map: textTexture(text, fg),
      transparent: true,
      depthWrite: false,
    }),
    x,
    y,
    z,
    1,
    1,
    1,
    false,
  );
  return sign;
}
const plankInk = new T.MeshToonMaterial();
function arenaTint(c: T.Color) {
  const mid = .213 * c.r + .715 * c.g + .072 * c.b;
  c.r += (mid - c.r) * .13;
  c.g += (mid - c.g) * .13;
  c.b += (mid - c.b) * .13;
  return c;
}
function planks(
  g: T.Object3D,
  x: number,
  z: number,
  w: number,
  d: number,
  rotate = false,
) {
  const deck = new T.Group();
  g.add(deck);
  deck.position.set(x, 0, z);
  if (rotate) deck.rotation.y = Math.PI / 2;
  const colors = [0xab7957, 0xb68760, 0xb2815e, 0xb88763];
  box(deck, 0x865f47, 0, 0.012, 0, w, 0.035, d, false);
  const rows = Math.ceil(d / 0.39),
    h = d / rows;
  const sectors = new Map<number, { x: number; z: number; width: number; color: number }[]>();
  for (let i = 0; i < rows; i++) {
    for (let start = -w / 2 - (i % 3) * 1.87; start < w / 2; start += 5.61) {
      const left = Math.max(-w / 2, start), right = Math.min(w / 2, start + 5.61);
      if (right - left < .05) continue;
      const x = (left + right) / 2, sector = Math.floor(x / 18);
      if (!sectors.has(sector)) sectors.set(sector, []);
      sectors.get(sector)!.push({
        x, z: -d / 2 + h * (i + .5), width: right - left - .02,
        color: colors[(i + Math.round(start + 50)) % colors.length],
      });
    }
  }
  plankInk.gradientMap = inkRamp;
  const plank = new T.Object3D(), color = new T.Color();
  for (const entries of sectors.values()) {
    const strip = new T.InstancedMesh(boxGeo, plankInk, entries.length);
    strip.receiveShadow = true;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      plank.position.set(entry.x, .04, entry.z);
      plank.scale.set(entry.width, .04, h - .021);
      plank.updateMatrix();
      strip.setMatrixAt(i, plank.matrix);
      strip.setColorAt(i, arenaTint(color.setHex(entry.color)));
    }
    strip.computeBoundingSphere();
    deck.add(strip);
  }
}
function garden(
  g: T.Object3D,
  x: number,
  z: number,
  extent: number,
  horizontal: boolean,
) {
  const bed = new T.Group();
  g.add(bed);
  bed.position.set(x, 0, z);
  bed.rotation.y = horizontal ? 0 : Math.PI / 2;
  for (const side of [-1, 1])
    box(bed, wood, 0, 0.03, side * 0.62, extent, 0.28, 0.14);
  const leafGeo = new T.IcosahedronGeometry(1, 0);
  for (let n = 0; n < Math.ceil(extent / 0.8); n++) {
    const u = -extent / 2 + 0.35 + n * 0.8,
      j = Math.sin(n * 7.4);
    for (let k = 0; k < 4; k++) {
      const leaf = mesh(
        bed,
        leafGeo,
        [0x3d7763, 0x718650, 0x506e52, 0x639478][(k + n) % 4],
        u + Math.cos(k) * 0.26,
        0.34 + j * 0.06,
        Math.sin(k * 2.04) * 0.32,
        0.18,
        0.42,
        0.14,
      );
      leaf.rotation.z = Math.cos(k * 2.04) * 0.59;
      leaf.rotation.x = Math.sin(k * 2.04) * 0.59;
    }
    if (n % 3 === 0)
      for (let q = 0; q < 3; q++)
        mesh(
          bed,
          leafGeo,
          q === 1 ? 0xdeb66b : 0xca845f,
          u + Math.sin(q * 3.1) * 0.22,
          0.63 + q * 0.06,
          q * 0.12 - 0.1,
          0.12,
          0.13,
          0.11,
        );
  }
}
const leaves = new T.MeshLambertMaterial({
  color: 0xffffff,
  vertexColors: true,
  side: T.DoubleSide,
});
leaves.onBeforeCompile = (shader) => {
  shader.uniforms.breeze = foliageClock;
  shader.vertexShader =
    "uniform float breeze;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n transformed.z += sin(breeze*1.3+position.x*.61+position.z*.34)*uv.y*.12; transformed.y += cos(breeze*1.45+position.z*.4)*uv.y*.075;",
    );
};
function palm(g: T.Object3D, x: number, z: number, scale: number) {
  const tree = new T.Group();
  g.add(tree);
  tree.position.set(x, 0, z);
  tree.scale.setScalar(scale);
  cylinder(tree, 0x976e4f, 0, 0.12, 0, 0.7, 0.24);
  const trunk = new T.CatmullRomCurve3([
    v(0, 0, 0),
    v(-0.08, 1.2, 0.02),
    v(0.06, 2.7, -0.04),
    v(0.46, 4.28, -0.16),
  ]);
  mesh(tree, new T.TubeGeometry(trunk, 13, 0.17, 8, false), wood);
  for (let i = 1; i < 9; i++) {
    const p = trunk.getPoint(i / 10);
    mesh(
      tree,
      new T.CylinderGeometry(0.173, 0.198, 0.085, 8),
      0x966745,
      p.x,
      p.y,
      p.z,
    );
  }
  const verts: number[] = [],
    uv: number[] = [],
    colors: number[] = [];
  const c = new T.Color();
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.39996,
      len = i % 2 ? 2.85 : 2.05,
      rise = i % 2 ? 1.3 : 1.65,
      fall = i % 2 ? 2.2 : 1.63;
    const point = (u: number, side: number, width: number) => {
      const w = width * side;
      const y =
        4.28 +
        rise * Math.sin(u * Math.PI * 0.82) -
        fall * u * u -
        Math.abs(w) * 0.57;
      return [
        0.46 + Math.cos(angle) * len * u - Math.sin(angle) * w,
        y,
        -0.16 + Math.sin(angle) * len * u + Math.cos(angle) * w,
      ];
    };
    const tri = (ps: number[][], us: number[], color: number) => {
      c.setHex(color);
      ps.forEach((p, k) => {
        verts.push(...p);
        uv.push(0, us[k]);
        colors.push(c.r, c.g, c.b);
      });
    };
    for (let n = 0; n < 11; n++) {
      const u = n / 11,
        next = (n + 1) / 11;
      const width = (f: number) =>
        Math.pow(Math.max(0, Math.sin(Math.PI * f)), 0.65) * 0.48;
      for (const side of [-1, 1]) {
        const tint =
          side === 1
            ? i % 2
              ? 0x698d57
              : 0x81a368
            : i % 2
              ? 0x3a7455
              : 0x56855c;
        tri(
          [point(u, 0, 0), point(next, 0, 0), point(next, side, width(next))],
          [u, next, next],
          tint,
        );
        tri(
          [
            point(u, 0, 0),
            point(next, side, width(next)),
            point(u, side, width(u) * 0.62),
          ],
          [u, next, u],
          tint,
        );
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  mesh(tree, geo, leaves);
}
function umbrella(g: T.Object3D, x: number, z: number, color: number) {
  cylinder(g, wood, x, 1, z, 0.07, 2);
  const geo = new T.BufferGeometry(),
    pos: number[] = [],
    col: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5,
      b = ((i + 1) * Math.PI) / 5,
      m = (a + b) / 2;
    const rim = (t: number, y: number, r: number) => [
      Math.cos(t) * r,
      y,
      Math.sin(t) * r,
    ];
    const vertices = [
      rim(a, 0, 0),
      rim(a, -0.56, 1.38),
      rim(m, -0.62, 1.47),
      rim(a, 0, 0),
      rim(m, -0.62, 1.47),
      rim(b, -0.56, 1.38),
      rim(a, -0.56, 1.38),
      rim(m, -0.62, 1.47),
      rim(m, -0.8, 1.46),
      rim(m, -0.8, 1.46),
      rim(b, -0.56, 1.38),
      rim(m, -0.62, 1.47),
    ];
    const c = new T.Color(i % 2 ? color : bone);
    for (const p of vertices) {
      pos.push(...p);
      col.push(c.r, c.g, c.b);
    }
  }
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const canopy = mesh(
    g,
    geo,
    new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 1,
    }),
    x,
    2.68,
    z,
  );
  canopy.userData.occluder = { x, z };
  cylinder(g, wood, x, 2.71, z, 0.07, 0.14);
}
function makePool(g: T.Object3D, p: (typeof POOLS)[number]) {
  const radii = poolRadii(p);
  for (const [e, y, c] of [
    [0.63, 0.066, 0x6babcc],
    [0.49, 0.082, 0xe8fcff],
    [0.16, 0.097, 0x438cc5],
    [0.08, 0.1, 0xa7e6ec],
  ]) {
    flat(g, roundPlan(p.w, p.d, radii, e), c, p.x, y, p.z);
  }
  const path = roundPlan(p.w, p.d, radii, 0.31),
    n = Math.floor(path.getLength() / 1.1);
  for (let i = 0; i < n; i++) {
    const pos = path.getPointAt(i / n),
      tangent = path.getTangentAt(i / n);
    const seam = box(
      g,
      0x94bed2,
      p.x + pos.x,
      0.094,
      p.z - pos.y,
      0.022,
      0.01,
      0.28,
      false,
    );
    seam.rotation.y = Math.atan2(tangent.y, tangent.x);
  }
  const shader = new T.ShaderMaterial({
    uniforms: {
      clock: foliageClock,
      simpleWater,
      dimensions: { value: new T.Vector2(p.w, p.d) },
      radii: { value: new T.Vector4(...radii) },
      small: { value: p.w < 10 ? 1 : 0 },
    },
    vertexShader: `varying vec2 xy; void main(){xy=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 xy; uniform vec2 dimensions; uniform vec4 radii; uniform float small,clock; uniform bool simpleWater;
    float curve(vec2 p){float r=p.y>0.?(p.x<0.?radii.x:radii.y):(p.x<0.?radii.w:radii.z);
      vec2 q=abs(p)-dimensions*.5+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
    float waves(vec2 p,float t){return sin(p.x*2.+sin(p.y*2.1+t*.8)*1.15+t)+cos(p.y*2.3+sin(p.x*1.6-t*.73)*1.2-t*.8);}
    void main(){float dist=-curve(xy); vec2 uv=xy/dimensions+.5;
      vec3 deep=mix(vec3(.07,.45,.78),vec3(.11,.62,.82),small);
      vec3 col=mix(vec3(.40,.85,.87),deep,smoothstep(.1,1.75,dist));
      float steps=1.-smoothstep(.026,.065,abs(fract(dist/.44+.5)-.5));
      col+=vec3(.084,.082,.056)*steps*(1.-smoothstep(1.3,1.5,dist))*smoothstep(.28,.5,uv.x);
      vec2 q=xy;
      if (simpleWater) {
        float ripple=sin(xy.x*1.81+clock*.86)+sin(xy.y*2.02-clock*.61);
        col+=vec3(.06,.10,.09)*(1.-smoothstep(.04,.25,abs(ripple)));
      } else {
        q+=.042*vec2(sin(xy.y*2.+clock),cos(xy.x*2.-clock*.77));
        float w=waves(q*.84,clock*.65);float refract=waves(q*1.39+2.15,-clock*.41);
        float caustic=(1.-smoothstep(.04,.26,abs(w)))*(.55+.45*cos(refract));
        col+=vec3(.124,.14,.135)*smoothstep(.33,.54,caustic)+vec3(.03,.039,.036)*smoothstep(.88,1.99,refract);
      }
      vec2 lines=abs(fract((q+vec2(.11,.45))*.91)-.5);
      col-=.016*max(smoothstep(.479,.498,lines.x),smoothstep(.479,.498,lines.y));
      col+=vec3(.10,.13,.105)*(1.-smoothstep(.022,.095,abs(dist-.14-.04*sin(xy.x*2.+clock))));
      gl_FragColor=vec4(col,1.);}`,
  });
  const surface = flat(g, roundPlan(p.w, p.d, radii), shader, p.x, 0.11, p.z);
  // Small depth marks and paired stainless rails mark the stepped entrance.
  const side = p.x < 0 ? -1 : 1,
    rx = p.x + side * p.w * 0.19,
    rz = p.z + p.d / 2;
  for (const offset of [-0.54, 0.54])
    posts(
      g,
      [
        v(rx + offset, 0.13, rz + 0.31),
        v(rx + offset, 0.65, rz + 0.31),
        v(rx + offset, 0.69, rz - 0.25),
        v(rx + offset, 0.26, rz - 0.55),
      ],
      0x91a59c,
      0.046,
    );
  return surface;
}
function refillStation(g: T.Object3D, x: number, z: number, team: number) {
  const color = team === 0 ? 0x3b9d99 : 0xc8785d;
  terrace(g, x, z, 3.6, 3, 0.066, 0.72, 0xb6a286);
  terrace(g, x, z, 3.4, 2.82, 0.074, 0.62, bone);
  const station = new T.Group();
  g.add(station);
  station.position.set(x, 0, z);
  box(station, dark, 0, 0.67, -0.91, 1.55, 1.27, 0.46);
  box(station, color, 0, 0.77, -0.645, 1.36, 0.96, 0.11);
  box(station, bone, 0, 1.26, -0.64, 1.46, 0.16, 0.14);
  for (const u of [-0.43, 0.43]) {
    posts(
      station,
      [
        v(u, 0.78, -0.57),
        v(u, 0.91, -0.5),
        v(u, 0.92, -0.26),
        v(u, 0.76, -0.21),
      ],
      bone,
      0.055,
    );
    cylinder(station, 0x618b87, u, 0.49, -0.26, 0.22, 0.07);
  }
  for (const u of [-0.91, 0.91])
    box(station, wood, u, 1.24, -0.89, 0.1, 2.44, 0.13);
  const sail = box(station, color, 0, 2.37, -0.76, 2.14, 0.12, 1.0);
  sail.rotation.x = -0.12;
  box(station, bone, 0, 2.27, -0.24, 2.15, 0.21, 0.075);
  box(station, dark, 0, 1.62, -0.89, 1.78, 0.44, 0.13);
  stamp(station, 0, 1.62, -0.804, "REFILL", "#f2e8c8", 1.75);
  ring(station, 0xb8d5bc, 0, 0.11, 0.48, 0.53).scale.z = 0.1;
  label(
    g,
    team === 0 ? "A · REFILL" : "B · REFILL",
    x,
    z + 1.7,
    2.9,
    "#446f69",
  );
}
function tankHouse(g: T.Object3D, i: number) {
  const t = TANKS[i],
    c = i ? 0xcc7959 : 0x509a98;
  cylinder(g, dark, t.x, 0.17, t.z, 2.03, 0.32);
  cylinder(g, c, t.x, 0.37, t.z, 1.92, 0.18);
  ring(g, 0xfffbeb, t.x, 0.444, t.z, 1.76).scale.z = 0.1;
  ring(g, bone, t.x, 0.45, t.z, 1.62);
  const glass = new T.MeshStandardMaterial({
    color: i ? 0xffdbba : 0xb2ded9,
    transparent: true,
    opacity: 0.21,
    roughness: 0.58,
    depthWrite: false,
  });
  const vessel = mesh(
    g,
    new T.CylinderGeometry(1.59, 1.59, 2.94, 32, 1, true),
    glass,
    t.x,
    1.96,
    t.z,
    1,
    1,
    1,
    false,
  );
  vessel.renderOrder = 2;
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3,
      x = t.x + Math.cos(a) * 1.61,
      z = t.z + Math.sin(a) * 1.61;
    const rib = box(g, dark, x, 1.96, z, 0.1, 2.98, 0.105);
    rib.rotation.y = -a;
    cylinder(g, ochre, x, 3.46, z, 0.09, 0.16);
  }
  for (let k = 0; k < 5; k++)
    box(
      g,
      bone,
      t.x + 0.28,
      0.79 + k * 0.47,
      t.z + 1.58,
      k % 2 ? 0.21 : 0.36,
      0.047,
      0.035,
    );
  for (const [y, r] of [
    [0.61, 1.57],
    [3.29, 1.58],
    [3.49, 1.59],
  ])
    ring(g, y > 3 ? c : dark, t.x, y, t.z, r).scale.z = 0.5;
  const lip = mat(bone).clone();
  lip.side = T.DoubleSide;
  mesh(
    g,
    new T.CylinderGeometry(1.71, 1.48, 0.24, 36, 1, true),
    lip,
    t.x,
    3.51,
    t.z,
  );
  const plate = box(g, dark, t.x, 1.92, t.z + 1.54, 1.05, 0.84, 0.16);
  const badge = stamp(
    g,
    t.x,
    1.96,
    plate.position.z + 0.087,
    i ? "B" : "A",
    "#f5dfad",
    1.58,
  );
  badge.scale.y = 2.4;
  const name = i ? "CORAL" : "TIDE";
  label(g, name, t.x, t.z + 3.0, 4.55, i ? "#945645" : "#256090");
  const feed = [
    v(t.x, 3.52, t.z - 1.53),
    v(t.x, 3.89, t.z - 1.78),
    v(t.x, 3.79, t.z - 2.38),
    v(t.x, 0.55, t.z - 2.46),
    v(t.x + (i ? 0.95 : -0.95), 0.31, t.z - 2.7),
  ];
  tube(g, feed, 0.19, 0xe0a321);
  for (const p of feed.slice(1, -1))
    cylinder(g, 0xfde48c, p.x, p.y, p.z, 0.23, 0.13);
}
function parkFlume(
  g: T.Object3D,
  x: number,
  z: number,
  facing: number,
  color: number,
) {
  const path = [
    v(x, 4.7, z - 1),
    v(x + facing * 2.6, 4.56, z),
    v(x + facing * 4, 3.6, z + 1.7),
    v(x + facing * 2.7, 2.57, z + 3),
    v(x + facing * 0.8, 1.64, z + 3.5),
    v(x + facing * 0.1, 0.64, z + 4.15),
  ];
  for (const point of path.slice(0, 4))
    box(
      g,
      0x42658f,
      point.x,
      point.y / 2 - 0.4,
      point.z,
      0.23,
      point.y + 0.45,
      0.24,
    );
  tube(g, path, 0.56, color);
  cylinder(g, 0x208ab4, x, -0.2, z + 4.25, 1.76, 0.24);
  ring(g, 0xeffafe, x, -0.06, z + 4.25, 1.69).scale.z = 0.3;
}
function exterior(g: T.Object3D) {
  // Pale sand, a low retaining wall and a darker tide shelf frame the playable deck.
  box(g, 0x498780, 0, -1.37, 0, 180, 0.52, 146, false);
  terrace(g, 0, 0, 64, 46, -0.98, 7.5, 0x819c80);
  terrace(g, 0, 0, 61, 43, -0.97, 6.6, 0xd3b68a);
  box(g, 0x967e65, 0, -0.49, 0, 49.4, 0.93, 33.4);
  for (const z of [-16, 16]) {
    box(g, bone, 0, 0.13, z, 48.4, 0.3, 0.23);
    for (let x = -23; x < 24; x += 4) {
      box(g, wood, x, 0.46, z, 0.15, 0.86, 0.15);
      if (x < 21) box(g, 0x918a70, x + 2, 0.57, z, 4, 0.065, 0.065);
    }
  }
  for (const x of [-24, 24]) box(g, bone, x, 0.1, 0, 0.21, 0.24, 32);
  for (const [x, z, s] of [
    [-26, -14, 1.42],
    [-25, 10, 1],
    [-20, -18, 1.28],
    [-9, -17.6, 1.2],
    [1, -19.5, 1.18],
    [9, -17.5, 1.32],
    [20, -18, 1.5],
    [25, -6, 1.04],
    [25, 12, 1.25],
    [-15, 18, 1.02],
    [3, 18.7, 0.88],
    [15, 18.1, 0.86],
  ])
    palm(g, x, z, s);
  for (const [x, z, l, h] of [
    [-14, -17, 8, 1],
    [6, -17.1, 9, 1],
    [19, -17.2, 7, 1],
    [-25.1, -5, 10, 0],
    [24.9, 5, 9, 0],
    [-8, 17.4, 8, 1],
    [10, 17.4, 8, 1],
  ])
    garden(g, x, z, l, !!h);
  // Pier-side beach club, beyond the far boundary and below the sightline of play.
  const cafe = new T.Group();
  g.add(cafe);
  cafe.position.set(12, 0, -20.2);
  box(cafe, 0xa88c72, 0, -0.44, 0, 12, 0.45, 4.7);
  box(cafe, 0xd0b88d, 0, 0.58, -0.6, 8.4, 2.2, 1.3);
  for (let j = -6; j <= 6; j++)
    box(cafe, j % 2 ? wood : 0xb58763, j * 0.58, 0.66, 0.11, 0.54, 1.95, 0.12);
  box(cafe, dark, 0, 1.52, 0.35, 8.42, 0.2, 0.67);
  for (const u of [-4.58, 0, 4.58])
    box(cafe, wood, u, 1.42, 0.87, 0.14, 3.63, 0.14);
  for (let j = 0; j < 18; j++) {
    const roof = box(
      cafe,
      j % 2 ? 0xca805f : bone,
      (j - 8.5) * 0.56,
      3.05,
      -0.34,
      0.56,
      0.095,
      3.4,
    );
    roof.rotation.x = 0.118;
    box(
      cafe,
      j % 2 ? 0xca805f : bone,
      (j - 8.5) * 0.56,
      2.78,
      1.34,
      0.56,
      0.22,
      0.08,
    );
  }
  box(cafe, 0x3e6961, 0, 2.15, 0.94, 5.35, 0.68, 0.12);
  stamp(cafe, 0, 2.16, 1.011, "MARÉ CLUB", "#efdfb8", 4.7);
  for (const [x, z] of [
    [-20, -19],
    [-16, -19],
    [-12, -19],
    [24.9, 1],
    [1, 18.6],
    [5, 18.6],
  ]) {
    const chair = new T.Group();
    g.add(chair);
    chair.position.set(x, -0.3, z);
    chair.rotation.y = x * 0.074;
    box(chair, wood, 0, 0.26, 0, 1.01, 0.18, 2.0);
    box(chair, bone, 0, 0.39, 0, 0.9, 0.13, 1.35);
    const back = box(chair, 0x949e77, 0, 0.65, -0.65, 0.9, 0.12, 0.95);
    back.rotation.x = 0.68;
  }
}
const stickerGeometry = new T.PlaneGeometry();
type Sticker = readonly [x: number, z: number, width: number, height: number];

function parkStickers(g: T.Object3D, url: string, entries: Sticker[]) {
  const material = new T.MeshBasicMaterial({
    map: arenaTexture(url), alphaTest: 0.4, toneMapped: false,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
      vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
      mvPosition.xy += (transformed.xy + vec2(0., .4)) * vec2(instanceMatrix[0].x, instanceMatrix[1].y);
      gl_Position = projectionMatrix * mvPosition;
    `);
  };
  const batch = new T.InstancedMesh(stickerGeometry, material, entries.length);
  const matrix = new T.Matrix4();
  for (const [index, [x, z, width, height]] of entries.entries()) {
    matrix.makeScale(width, height, 1).setPosition(x, .13, z);
    batch.setMatrixAt(index, matrix);
  }
  batch.computeBoundingSphere();
  batch.boundingSphere!.radius += Math.max(...entries.map(entry => entry[3]));
  g.add(batch);
  const bounds = entries.map(([x, z, width, height]) =>
    new T.Sphere(new T.Vector3(x, .13 + .4 * height, z), Math.hypot(width, height) / 2));
  return { batch, bounds };
}
function playSculpture(g: T.Object3D, o: (typeof OBSTACLES)[number]) {
  if (o.kind === "planter") {
    const color = o.x < 0 ? 0x319acd : 0xee775c;
    const height = 0.62;
    terrace(g, o.x, o.z, o.r * 1.92, o.r * 1.48, height, 0.34, 0xf6e8dc);
    box(g, 0xb8b4c4, o.x, 0.29, o.z, o.r * 1.76, 0.53, o.r * 1.21);
    box(g, color, o.x, 0.49, o.z + o.r * 0.61, o.r * 1.27, 0.16, 0.055);
    {
      for (const dx of [-0.55, 0.05, 0.57]) {
        const shrub = mesh(
          g,
          new T.IcosahedronGeometry(1, 0),
          dx < 0 ? 0x35966a : 0x86b73a,
          o.x + dx,
          0.82,
          o.z,
          0.54,
          0.43,
          0.64,
        );
        shrub.rotation.y = dx;
      }
    }
    return;
  }
  if (o.kind === "umbrella") {
    umbrella(g, o.x, o.z, o.x < 0 ? 0x619e96 : 0xcb8369);
    return;
  }
  const prop = new T.Group();
  g.add(prop);
  prop.position.set(o.x, 0, o.z);
  prop.rotation.y = o.x < 0 ? -0.21 : Math.PI - 0.21;
  if (o.kind === "float") {
    cylinder(prop, 0x768477, 0, 0.15, 0, 1.38, 0.28);
    for (let k = 0; k < 10; k++) {
      const arc = new T.TorusGeometry(1.05, 0.39, 9, 9, Math.PI * 0.2 + 0.006);
      const segment = mesh(
        prop,
        arc,
        k % 5 === 0 ? bone : k % 2 ? 0xc17c50 : 0xcf8d62,
        0,
        0.59,
        0,
      );
      segment.rotation.set(Math.PI / 2, 0, (k * Math.PI) / 5);
    }
    // A low, folded canvas fin gives the inflatable its own silhouette.
    const fin = new T.Shape();
    fin.moveTo(-0.36, 0);
    fin.quadraticCurveTo(-0.16, 0.57, 0.27, 0.66);
    fin.quadraticCurveTo(0.0, 0.33, 0.36, 0);
    fin.closePath();
    mesh(
      prop,
      new T.ExtrudeGeometry(fin, {
        depth: 0.14,
        bevelEnabled: true,
        bevelSize: 0.04,
        bevelThickness: 0.04,
        bevelSegments: 2,
        steps: 1,
      }),
      ochre,
      0,
      0.85,
      -1.03,
    );
  } else {
    const profile = new T.Shape();
    profile.moveTo(-1.15, 1.64);
    profile.lineTo(-0.68, 1.64);
    profile.bezierCurveTo(0.1, 1.64, 0.21, 0.44, 0.92, 0.38);
    profile.lineTo(1.5, 0.38);
    profile.lineTo(1.5, 0.25);
    profile.lineTo(0.9, 0.25);
    profile.bezierCurveTo(0.1, 0.31, 0.0, 1.51, -0.68, 1.51);
    profile.lineTo(-1.15, 1.51);
    profile.closePath();
    mesh(
      prop,
      new T.ExtrudeGeometry(profile, {
        depth: 1.25,
        bevelEnabled: true,
        bevelSize: 0.028,
        bevelThickness: 0.035,
        bevelSegments: 2,
      }),
      0xd8a35e,
      0,
      0,
      -0.625,
    );
    for (const s of [-0.65, 0.65]) {
      posts(
        prop,
        [
          v(-1.16, 1.83, s),
          v(-0.63, 1.81, s),
          v(0.17, 0.99, s),
          v(0.84, 0.53, s),
          v(1.48, 0.52, s),
        ],
        0xa76049,
        0.083,
      );
      box(prop, dark, -1.06, 0.77, s, 0.1, 1.55, 0.09);
    }
    for (let k = 0; k < 3; k++)
      box(prop, wood, -1.2 + 0.12 * k, 0.4 + 0.36 * k, 0, 0.27, 0.082, 1.13);
  }
}
export function makeArena(scene: T.Scene, lightWater = false) {
  const g = new T.Group();
  scene.add(g);
  const perimeter = new T.Group();
  g.add(perimeter);
  exterior(perimeter);
  parkFlume(perimeter, 17, -23.8, 1, 0xf7b334);
  const blueFlume = new T.Group();
  perimeter.add(blueFlume);
  blueFlume.rotation.y = Math.PI;
  parkFlume(blueFlume, 17, -23.8, 1, 0x20b9e2);
  perimeter.scale.set(R.halfX / 24, 1, R.halfZ / 16);
  box(g, 0xb7dde8, 0, -0.14, 0, R.halfX * 2, 0.29, R.halfZ * 2, false);
  // Shell-flecked terrazzo stamp, produced once locally with a seeded pattern.
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const ctx = tile.getContext("2d")!;
  let seed = 31;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 4; col++) {
      const shades = ["#ffe3cf", "#f4ceba", "#f9d9c4", "#f5d6c9"];
      ctx.fillStyle = shades[Math.floor(random() * shades.length)];
      ctx.fillRect(col * 64, row * 64, 64, 64);
      ctx.fillStyle = "#bb9da04d";
      ctx.fillRect(col * 64, row * 64, 2, 64);
      ctx.fillRect(col * 64, row * 64, 64, 2);
    }
  for (let k = 0; k < 680; k++) {
    const x = random() * 256,
      y = random() * 256,
      s = 0.3 + random() * 1.4;
    ctx.fillStyle = ["#fff7ee", "#eac7ba", "#fff0dc", "#ebbcaa"][k % 4];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s, y + s * 0.4);
    ctx.lineTo(x + s * 0.3, y + s * 1.4);
    ctx.fill();
  }
  const tex = new T.CanvasTexture(tile);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(12, 8);
  tex.colorSpace = T.SRGBColorSpace;
  const floor = mesh(
    g,
    new T.PlaneGeometry(R.halfX * 2, R.halfZ * 2),
    new T.MeshLambertMaterial({ map: tex }),
    0,
    0.018,
    0,
    1,
    1,
    1,
    false,
  );
  floor.rotation.x = -Math.PI / 2;
  planks(g, 0, R.halfZ - 1.9, R.halfX * 2 - 0.3, 3.42);
  planks(g, 0, -R.halfZ + 1.9, R.halfX * 2 - 0.3, 3.42);
  for (const i of [0, 1]) {
    const x = i ? 20 : -20;
    terrace(g, x, 0, 7.45, 22.5, 0.032, 3.45, i ? 0xc6a9bf : 0x72b4d9);
    terrace(g, x, 0, 7.18, 22.22, 0.036, 3.32, i ? 0xf1dce7 : 0xc5e5f2);
  }
  for (const k of [-1, 1]) {
    // Tonal painted inlays outline the dry lanes, with space for silhouettes.
    for (const side of [-1, 1])
      box(g, 0x84b8d9, k * 7.35, 0.041, side * 8, 10.7, 0.009, 0.08, false);
  }
  for (const p of POOLS) makePool(g, p);
  for (const bridge of PROMENADES) {
    box(
      g,
      0x9e7158,
      bridge.x,
      0.142,
      bridge.z,
      bridge.w,
      0.083,
      bridge.d,
      false,
    );
    const rows = Math.ceil(bridge.d / 0.48);
    for (let j = 0; j < rows; j++) {
      const depth = bridge.d / rows;
      box(
        g,
        j % 2 ? 0xffc375 : 0xf5ad66,
        bridge.x,
        0.183,
        bridge.z - bridge.d / 2 + (j + 0.5) * depth,
        bridge.w - 0.06,
        0.022,
        depth - 0.018,
        false,
      );
    }
  }
  for (const wall of WALLS) {
    const paint =
      wall.team === 0 ? 0x3d80b6 : wall.team === 1 ? 0xdb7567 : 0x447aa8;
    box(g, 0x354b63, wall.x, wall.h / 2, wall.z, wall.w, wall.h, wall.d);
    box(
      g,
      0xd9e3e6,
      wall.x,
      wall.h * 0.55,
      wall.z,
      wall.w + 0.024,
      wall.h * 0.62,
      wall.d + 0.024,
    );
    box(g, 0xfff0d9, wall.x, wall.h, wall.z, wall.w + 0.1, 0.14, wall.d + 0.1);
    const long = wall.w > wall.d;
    for (const sign of [-1, 1]) {
      const x = wall.x + (long ? sign * (wall.w / 2 - 0.15) : 0);
      const z = wall.z + (long ? 0 : sign * (wall.d / 2 - 0.15));
      box(
        g,
        paint,
        x,
        wall.h / 2,
        z,
        long ? 0.28 : wall.w + 0.12,
        wall.h,
        long ? wall.d + 0.12 : 0.28,
      );
    }
    box(
      g,
      paint,
      wall.x,
      wall.h * 0.36,
      wall.z,
      wall.w + 0.035,
      0.14,
      wall.d + 0.035,
    );
  }
  for (const [i, b] of BASES.entries()) refillStation(g, b.x, b.z, i);
  for (const [i, station] of WEAPON_STATIONS.entries()) {
    const { x, z } = station;
    box(g, 0x228cd6, x, .37, z, 1.65, .74, .95);
    box(g, 0xfff8e5, x, .78, z, 1.94, .17, 1.16);
    box(g, 0x5eddfb, x, 1.02, z - .35, 1.7, .45, .16);
    box(g, TEAMS[i].color, x, .39, z + .49, 1.36, .12, .05);
    for (const sign of [-1, 1]) {
      box(g, 0xfdf7e5, x + .72 * sign, .43, z + .49, .13, .56, .07);
      box(g, 0x1669a9, x + .45 * sign, .91, z, .51, .09, .24);
    }
  }
  for (const i of [0, 1]) tankHouse(g, i);
  for (const zone of DRY_ZONES) {
    const { x, z } = zone;
    const pad = flat(
      g,
      new T.Shape().absarc(0, 0, R.dryRadius, 0, Math.PI * 2, false),
      x < 0 ? 0x377bbb : 0xca655e,
      x,
      0.11,
      z,
    );
    pad.castShadow = false;
    ring(g, 0xffead3, x, 0.155, z, R.dryRadius).scale.z = 0.095;
    for (const offset of [-0.62, 0, 0.62]) {
      const stripe = box(
        g,
        0xffe7a2,
        x + offset,
        0.131,
        z,
        0.15,
        0.025,
        1.18,
        false,
      );
      stripe.rotation.y = 0.3;
    }
    label(g, "烘干区", x, z + 1.27, 2.1, "#ffffff");
  }
  const streams: T.Mesh[] = [];
  for (const s of SOURCES) {
    if (s.type === "base") continue;
    if (s.type === "pool") {
      if (Math.abs(s.x) > 1) {
        ring(g, 0xc5f5fe, s.x, 0.138, s.z, 0.66).scale.z = 0.1;
        continue;
      }
      cylinder(g, 0xc9865b, s.x, 0.132, s.z, 1.72, 0.09);
      cylinder(g, 0xf7d092, s.x, 0.184, s.z, 1.6, 0.04);
      umbrella(g, s.x, s.z, 0xea7655);
      cylinder(g, 0x507d77, s.x, 0.16, s.z, 0.6, 0.16);
      ring(g, bone, s.x, 0.25, s.z, 0.51).scale.z = 0.53;
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3;
        streams.push(
          postsMesh(g, [
            v(s.x, 0.31, s.z),
            v(s.x + 0.24 * Math.cos(a), 0.91, s.z + 0.24 * Math.sin(a)),
            v(s.x + 0.52 * Math.cos(a), 0.25, s.z + 0.52 * Math.sin(a)),
          ]),
        );
      }
    } else {
      const marker = ring(g, 0x78eaff, s.x, 0.145, s.z, 1.24);
      marker.scale.z = 0.14;
      ring(g, 0xfffef0, s.x, 0.13, s.z, 0.9).scale.z = 0.1;
      cylinder(g, dark, s.x, 0.2, s.z, 0.75, 0.33);
      ring(g, bone, s.x, 0.39, s.z, 0.63).scale.z = 0.64;
      box(g, 0x6f9590, s.x - 0.26, 0.83, s.z, 0.43, 1.13, 0.4);
      posts(
        g,
        [
          v(s.x - 0.24, 0.99, s.z),
          v(s.x - 0.23, 1.47, s.z),
          v(s.x + 0.27, 1.5, s.z),
          v(s.x + 0.33, 1.21, s.z),
        ],
        ochre,
        0.085,
      );
      streams.push(
        postsMesh(g, [
          v(s.x + 0.33, 1.21, s.z),
          v(s.x + 0.34, 0.87, s.z),
          v(s.x + 0.38, 0.39, s.z),
        ]),
      );
    }
  }
  for (const h of HOSES) {
    cylinder(g, dark, h.x, 0.14, h.z, 0.83, 0.25);
    const reel = cylinder(g, wood, h.x, 0.72, h.z, 0.48, 0.66);
    reel.rotation.x = Math.PI / 2;
    for (const i of [-1, 0, 1])
      ring(g, 0xc87d54, h.x, 0.73, h.z + i * 0.18, 0.43, false);
    posts(
      g,
      [
        v(h.x + 0.22, 0.39, h.z + 0.4),
        v(h.x + 0.54, 0.64, h.z + 0.56),
        v(h.x + 0.41, 1.22, h.z + 0.24),
        v(h.x + 0.12, 1.29, h.z),
      ],
      dark,
      0.103,
    );
    label(g, "HOSE", h.x, h.z + 1.28, 2.25, "#716247");
  }
  for (const o of OBSTACLES) playSculpture(g, o);
  const paired = (x: number, z: number, width: number, height: number): Sticker[] =>
    [[-x, -z, width, height], [x, z, width, height]];
  const stickers = [
    parkStickers(g, parkSign, paired(31, 17.6, 2.5, 2.7)),
    parkStickers(g, parkPlanter, [...paired(13.5, 19.65, 2.1, 2.1), ...paired(32.5, 6.8, 1.9, 1.9)]),
    parkStickers(g, blueSlide, paired(4.5, 24.7, 5.7, 5.4)),
    parkStickers(g, blueKiosk, paired(-25, 24, 4.7, 4.3)),
    parkStickers(g, waveSign, paired(14.5, -21.8, 2.8, 2.6)),
    parkStickers(g, whale, paired(30.8, 21.7, 3.3, 2.5)),
  ];
  batchPark(g);
  const prune = (group: T.Object3D) => {
    for (let i = group.children.length - 1; i >= 0; i--) {
      const child = group.children[i];
      prune(child);
      if (child instanceof T.Group && !child.children.length)
        group.remove(child);
      else {
        child.updateMatrix();
        child.matrixAutoUpdate = false;
      }
    }
  };
  prune(g);
  g.updateMatrixWorld(true);
  g.traverse((o) => {
    o.matrixWorldAutoUpdate = false;
  });
  return {
    animate(time: number, simple = lightWater, frustum?: T.Frustum) {
      if (frustum) for (const { batch, bounds } of stickers)
        batch.visible = bounds.some(bound => frustum.intersectsSphere(bound));
      foliageClock.value = time;
      simpleWater.value = simple;
      for (let i = 0; i < streams.length; i++)
        (streams[i].material as T.MeshBasicMaterial).opacity =
          0.47 + 0.19 * Math.sin(time * 5.2 + i * 1.73);
    },
  };
}
function postsMesh(g: T.Object3D, points: T.Vector3[]) {
  return mesh(
    g,
    new T.TubeGeometry(new T.CatmullRomCurve3(points), 9, 0.036, 4, false),
    new T.MeshBasicMaterial({
      color: 0xbbdbcb,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    }),
    0,
    0,
    0,
    1,
    1,
    1,
    false,
  );
}

// Group scenery by its rendering requirements. Vertex colors retain the palette
// in a single draw for opaque paint, timber and stone, even with many trim pieces.
function batchPark(park: T.Group) {
  park.updateMatrixWorld(true);
  const groups = new Map<
    string,
    {
      material: T.Material;
      cast: boolean;
      parts: T.Mesh[];
      tint: boolean;
    }
  >();
  const at = new T.Vector3();
  const palette = new Map<T.Side, T.MeshToonMaterial>();
  park.traverse((o) => {
    if (
      !(o instanceof T.Mesh) ||
      !(
        o.material instanceof T.MeshStandardMaterial || o.material === leaves
      ) ||
      o.material.transparent ||
      o.userData.occluder ||
      o.material.map
    )
      return;
    const source = o.material,
      tint = source !== leaves;
    // Bound each static batch to a sector so the camera can skip unseen scenery.
    at.setFromMatrixPosition(o.matrixWorld);
    const sector =
      Math.floor((at.x + 9) / 18) + ":" + Math.floor((at.z + 7.5) / 15);
    const key =
      (tint ? "palette" : source.uuid) +
      ":" +
      o.castShadow +
      ":" +
      source.side +
      ":" +
      sector;
    let set = groups.get(key);
    if (!set) {
      let material: T.Material = source;
      if (tint) {
        const cached = palette.get(source.side);
        if (cached) material = cached;
        else {
          material = new T.MeshToonMaterial({
            vertexColors: true,
            side: source.side,
            gradientMap: inkRamp,
          });
          palette.set(source.side, material as T.MeshToonMaterial);
        }
      }
      set = { material, cast: o.castShadow, parts: [], tint };
      groups.set(key, set);
    }
    set.parts.push(o);
  });
  for (const { parts, tint, material, cast } of groups.values()) {
    const geometries = parts.map((part) => {
      const geo = part.geometry.clone();
      if (!geo.index) {
        const count = geo.getAttribute("position").count;
        const indices = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
        for (let i = 0; i < count; i++) indices[i] = i;
        geo.setIndex(new T.BufferAttribute(indices, 1));
      }
      geo.applyMatrix4(part.matrixWorld);
      if (tint) {
        const c = arenaTint((part.material as T.MeshStandardMaterial).color.clone());
        const count = geo.getAttribute("position").count,
          colors = new Float32Array(count * 3);
        for (let i = 0; i < colors.length; i += 3) {
          colors[i] = c.r;
          colors[i + 1] = c.g;
          colors[i + 2] = c.b;
        }
        geo.setAttribute("color", new T.BufferAttribute(colors, 3));
      }
      return geo;
    });
    const merged = mergeGeometries(geometries);
    for (const geo of geometries) geo.dispose();
    if (!merged) continue;
    for (const part of parts) part.removeFromParent();
    mesh(park, merged, material, 0, 0, 0, 1, 1, 1, cast);
  }
}
