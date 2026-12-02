import { OBSTACLES, RULES as R, TANKS, WALLS, type Point } from "./config.ts";
import { wallContact } from "./arena-walls.ts";

const solids = [...OBSTACLES, ...TANKS.map((p) => ({ ...p, r: R.tankRadius }))];
const clearance = R.bodyRadius + 0.14;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

function clear(from: Point, to: Point) {
  for (const wall of WALLS) {
    const hit = wallContact(from, to.x, to.z, wall, clearance);
    if (hit >= 1) continue;
    const x = from.x - wall.x;
    const z = from.z - wall.z;
    const hw = wall.w / 2 + clearance;
    const hd = wall.d / 2 + clearance;
    const steppingOut =
      hit === 0 &&
      (hw - Math.abs(x) < hd - Math.abs(z)
        ? Math.sign(x) * (to.x - wall.x) > hw
        : Math.sign(z) * (to.z - wall.z) > hd);
    if (!steppingOut) return false;
  }
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d2 = dx * dx + dz * dz;
  const minX = Math.min(from.x, to.x), maxX = Math.max(from.x, to.x);
  const minZ = Math.min(from.z, to.z), maxZ = Math.max(from.z, to.z);
  for (const obstacle of solids) {
    const radius = obstacle.r + clearance;
    if (obstacle.x + radius < minX || obstacle.x - radius > maxX ||
        obstacle.z + radius < minZ || obstacle.z - radius > maxZ) continue;
    const x = from.x - obstacle.x;
    const z = from.z - obstacle.z;
    const f = d2 ? Math.max(0, Math.min(1, -(x * dx + z * dz) / d2)) : 0;
    if (
      (x + f * dx) ** 2 + (z + f * dz) ** 2 < radius ** 2 &&
      !(f === 0 && Math.hypot(x + dx, z + dz) > radius)
    )
      return false;
  }
  return true;
}

const corners = [
  ...WALLS.flatMap((wall) =>
    [-1, 1].flatMap((x) =>
      [-1, 1].map((z) => ({
        x: wall.x + x * (wall.w / 2 + clearance + 0.37),
        z: wall.z + z * (wall.d / 2 + clearance + 0.37),
      })),
    ),
  ),
  ...solids.flatMap((p) =>
    Array.from({ length: 6 }, (_, i) => {
      const angle = (i * Math.PI) / 3;
      const r = (p.r + clearance) * 1.21;
      return { x: p.x + Math.cos(angle) * r, z: p.z + Math.sin(angle) * r };
    }),
  ),
].filter(
  (p) =>
    Math.abs(p.x) < R.halfX - 1 && Math.abs(p.z) < R.halfZ - 1 && clear(p, p),
);

// Route queries run synchronously on the simulation thread.
const costs = new Float64Array(corners.length);
const first = new Uint16Array(corners.length);
const goalCost = new Float64Array(corners.length);
const closed = new Uint8Array(corners.length);
let links: { i: number; cost: number }[][] | undefined;
const buildLinks = () =>
  corners.map((p) =>
    corners.flatMap((to, i) =>
      p !== to && clear(p, to) ? [{ i, cost: dist(p, to) }] : [],
    ),
  );

export function routeStep(from: Point, goal: Point, failed: readonly Point[] = []): Point | undefined {
  const avoid = (p: Point) => {
    for (const previous of failed) {
      const dx = previous.x - p.x, dz = previous.z - p.z;
      if (dx * dx + dz * dz < 0.8 ** 2) return true;
    }
    return false;
  };
  if (!avoid(goal) && clear(from, goal)) return goal;
  const graph = (links ??= buildLinks());
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i];
    const fromDistance = dist(from, p);
    const blocked = avoid(p);
    costs[i] = !blocked && fromDistance > .55 && clear(from, p) ? fromDistance : Infinity;
    first[i] = i;
    goalCost[i] = dist(p, goal);
    closed[i] = Number(blocked);
  }
  let fallback: Point | undefined;
  let best = dist(from, goal) - 0.7;
  for (let step = 0; step < corners.length; step++) {
    let next = -1;
    let minimum = Infinity;
    for (let i = 0; i < corners.length; i++) {
      if (closed[i]) continue;
      const cost = costs[i] + goalCost[i];
      if (cost >= minimum) continue;
      minimum = cost;
      next = i;
    }
    if (next < 0) break;
    closed[next] = 1;
    const p = corners[next];
    const left = goalCost[next];
    if (left < best) {
      best = left;
      fallback = corners[first[next]];
    }
    if (clear(p, goal)) return corners[first[next]];
    for (const { i, cost } of graph[next]) {
      const total = costs[next] + cost;
      if (total >= costs[i] || closed[i]) continue;
      costs[i] = total;
      first[i] = first[next];
    }
  }
  return fallback;
}
