import { RULES as R, WALLS, type Point } from "./config.ts";

type Wall = (typeof WALLS)[number];

export function wallContact(
  from: Point,
  x: number,
  z: number,
  wall: Wall,
  padding: number,
) {
  let enter = 0;
  let leave = 1;
  const dx = x - from.x;
  const dz = z - from.z;
  const hw = wall.w / 2 + padding;
  const hd = wall.d / 2 + padding;
  if (Math.min(from.x, x) > wall.x + hw || Math.max(from.x, x) < wall.x - hw ||
      Math.min(from.z, z) > wall.z + hd || Math.max(from.z, z) < wall.z - hd) return Infinity;
  if (dx) {
    const a = (wall.x - hw - from.x) / dx;
    const b = (wall.x + hw - from.x) / dx;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  if (dz) {
    const a = (wall.z - hd - from.z) / dz;
    const b = (wall.z + hd - from.z) / dz;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter <= leave ? enter : Infinity;
}

export function movePastWalls(
  actor: Point & { vx: number; vz: number },
  x: number,
  z: number,
) {
  const padding = R.bodyRadius;
  // Sliding along a surface only cancels the component toward it.
  for (const wall of WALLS) {
    const hw = wall.w / 2 + padding;
    const hd = wall.d / 2 + padding;
    if (Math.abs(x - wall.x) >= hw || Math.abs(z - wall.z) >= hd) continue;
    const edgeX = hw - Math.abs(x - wall.x);
    const edgeZ = hd - Math.abs(z - wall.z);
    const wasOutsideX = Math.abs(actor.x - wall.x) >= hw;
    const wasOutsideZ = Math.abs(actor.z - wall.z) >= hd;
    if (
      (wasOutsideX && !wasOutsideZ) ||
      (wasOutsideX === wasOutsideZ && edgeX <= edgeZ)
    ) {
      const sign = Math.sign((wasOutsideX ? actor.x : x) - wall.x) || 1;
      x = wall.x + sign * (hw + 1e-4);
      if (actor.vx * sign < 0) actor.vx = 0;
    } else {
      const sign = Math.sign((wasOutsideZ ? actor.z : z) - wall.z) || 1;
      z = wall.z + sign * (hd + 1e-4);
      if (actor.vz * sign < 0) actor.vz = 0;
    }
  }
  return { x, z };
}
