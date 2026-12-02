// Each pool stays inside the original lane footprint. The four radii describe
// the coves clockwise in world coordinates, starting in the (-x,-z) corner.
type Pool = { x: number; z: number; w: number; d: number };
type Position = { x: number; z: number };
const mainCorners = [5.2, 5.2, 5.2, 5.2] as const;
const westCorners = [2.35, 1.35, 2.35, 1.35] as const;
const eastCorners = [1.35, 2.35, 1.35, 2.35] as const;
export function poolRadii(pool: Pool): readonly number[] {
  if (pool.w > 20) return mainCorners;
  return pool.x < 0 ? westCorners : eastCorners;
}
export function insidePool(point: Position, pool: Pool) {
  const x = point.x - pool.x,
    z = point.z - pool.z;
  const side = Math.abs(x) - pool.w / 2;
  const end = Math.abs(z) - pool.d / 2;
  if (side >= 0 || end >= 0) return false;
  const radius = poolRadii(pool)[z < 0 ? (x < 0 ? 0 : 1) : x < 0 ? 3 : 2];
  const dx = side + radius;
  const dz = end + radius;
  return dx <= 0 || dz <= 0 || dx * dx + dz * dz < radius * radius;
}
