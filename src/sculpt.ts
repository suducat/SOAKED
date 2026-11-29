// Small authored meshes share one matte vertex-colour material per rigid body part.
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const paint = new T.MeshLambertMaterial({ vertexColors: true });
type Band = [
  height: number,
  radiusX: number,
  radiusZ: number,
  centerX?: number,
  centerZ?: number,
];
type XYZ = [number, number, number];
const cache = new Map<string, T.BufferGeometry>();
const oval = new T.SphereGeometry(1, 12, 8);

export class Sculpt {
  private parts: T.BufferGeometry[] = [];
  private add(source: T.BufferGeometry, tint: number, transform?: T.Matrix4) {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    geometry.deleteAttribute("uv");
    if (transform) geometry.applyMatrix4(transform);
    const count = geometry.getAttribute("position").count;
    const color = new T.Color(tint),
      colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    this.parts.push(geometry);
  }
  oval(tint: number, at: XYZ, scale: XYZ, rotation: XYZ = [0, 0, 0]) {
    const matrix = new T.Matrix4().compose(
      new T.Vector3(...at),
      new T.Quaternion().setFromEuler(new T.Euler(...rotation)),
      new T.Vector3(...scale),
    );
    this.add(oval, tint, matrix);
  }
  band(tint: number, bands: Band[], sides = 20, square = 0.84) {
    const positions: number[] = [],
      indices: number[] = [];
    for (const [y, rx, rz, x = 0, z = 0] of bands) {
      for (let i = 0; i < sides; i++) {
        const angle = (i * Math.PI * 2) / sides,
          c = Math.cos(angle),
          s = Math.sin(angle);
        positions.push(
          x + Math.sign(c) * Math.pow(Math.abs(c), square) * rx,
          y,
          z + Math.sign(s) * Math.pow(Math.abs(s), square) * rz,
        );
      }
    }
    for (let k = 1; k < bands.length; k++)
      for (let i = 0; i < sides; i++) {
        const a = (k - 1) * sides + i,
          b = (k - 1) * sides + ((i + 1) % sides);
        indices.push(a, a + sides, b, b, a + sides, b + sides);
      }
    for (let i = 1; i < sides - 1; i++) {
      const top = (bands.length - 1) * sides;
      indices.push(0, i, i + 1, top, top + i + 1, top + i);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    this.add(g, tint);
    g.dispose();
  }
  stroke(tint: number, path: XYZ[], radius: number) {
    const curve = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)));
    const g = new T.TubeGeometry(
      curve,
      Math.max(4, path.length * 2),
      radius,
      6,
      false,
    );
    this.add(g, tint);
    g.dispose();
  }
  finish(parent: T.Object3D, material: T.Material = paint) {
    const geometry = mergeGeometries(this.parts)!;
    this.parts.forEach((g) => g.dispose());
    const mesh = new T.Mesh(geometry, material);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}
// Pose variations get their own transforms while sharing their baked geometry.
export function piece(
  parent: T.Object3D,
  key: string,
  build: (s: Sculpt) => void,
  material: T.Material = paint,
) {
  const hit = cache.get(key);
  if (hit) {
    const mesh = new T.Mesh(hit, material);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const sculpt = new Sculpt();
  build(sculpt);
  const mesh = sculpt.finish(parent, material);
  cache.set(key, mesh.geometry);
  return mesh;
}
