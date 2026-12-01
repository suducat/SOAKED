export const FRAME = {
  front: 0,
  side: 1,
  back: 2,
  slide: 3,
  contact: 4,
  compression: 5,
  passing: 6,
  opposite: 7,
  burst: 8,
  surrender: 9,
  celebrate: 10,
  skill: 11,
  frontContact: 12,
  frontOpposite: 13,
  backContact: 14,
  backOpposite: 15,
  darkBack: 16,
  darkIdle: 17,
} as const;

export type Locomotion =
  "idle" | "start" | "run" | "stop" | "turn" | "burst_run" | "slide" | "slide_exit" | "surrender";
export type Action =
  | "none"
  | "shoot"
  | "reload"
  | "refill"
  | "skill"
  | "celebrate"
  | "passive"
  | "hit"
  | "victory";
export type Facing = "front" | "right" | "back" | "left";
export const turnDuration = 0.2;

export class TurnClock {
  from: Facing = "front";
  to: Facing = "front";
  elapsed = turnDuration;
  private lock = 0;

  update(dt: number, from: Facing, to: Facing, allowed: boolean) {
    if (dt <= 0) return;
    this.lock = Math.max(0, this.lock - dt);
    if (!allowed) {
      this.elapsed = turnDuration;
      return;
    }
    const reversal = (from === "left" && to === "right") || (from === "right" && to === "left");
    if (reversal && this.lock === 0 && this.elapsed === turnDuration) {
      this.from = from;
      this.to = to;
      this.elapsed = 0;
      this.lock = turnDuration + 0.075;
      return;
    }
    // Slow paints may omit one drawing, but keep the central twist visible.
    this.elapsed = Math.min(turnDuration, this.elapsed + Math.min(dt, 0.075));
  }
}

export function facing(x: number, y: number, previous: Facing): Facing {
  const side = previous === "left" || previous === "right";
  if (Math.abs(x) > Math.abs(y) * (side ? 0.88 : 1.19))
    return x < 0 ? "left" : "right";
  return y > 0 ? "back" : "front";
}

// A vertically moving silhouette should not mirror when a wall deflects
// its velocity briefly or the camera swings while the player aims.
export class TravelFacing {
  private candidate?: Facing;
  private age = 0;
  update(x: number, y: number, previous: Facing, dt: number, starting = false): Facing {
    const vertical = previous === "front" || previous === "back";
    const threshold = starting ? 1 : vertical ? 1.65 : .90;
    const next = Math.abs(x) > Math.abs(y) * threshold
      ? x < 0 ? "left" : "right"
      : y > 0 ? "back" : "front";
    if (starting || next === previous) { this.candidate = undefined; return next; }
    if (next !== this.candidate) { this.candidate = next; this.age = 0; }
    this.age += dt;
    return this.age >= .085 ? next : previous;
  }
}

type LocomotionInput = {
  dt: number;
  x: number;
  z: number;
  sliding: boolean;
  out: boolean;
  burst: boolean;
  steps: number;
  stride: number;
  speedLimit: number;
  minStridePeriod?: number;
  gaitFrames?: number;
  enabled: boolean;
};

export class MotionClock {
  base: Locomotion = "idle";
  age = 0;
  phase = 0;
  speed = 0;
  dx = 0;
  dz = 0;
  private moving = false;
  private lastX = 0;
  private lastZ = 0;
  private initialized = false;
  private noTravel = 0;

  update(input: LocomotionInput) {
    const { dt, x, z, burst, out, sliding, enabled } = input;
    if (!this.initialized) {
      this.lastX = x;
      this.lastZ = z;
      this.initialized = true;
    }
    if (dt <= 0) return;

    const dx = x - this.lastX,
      dz = z - this.lastZ;
    const distance = Math.hypot(dx, dz);
    this.lastX = x;
    this.lastZ = z;
    // Ignore the displacement in a teleport/respawn. Sample only rendered travel,
    // so pressing into a wall never advances the running animation.
    const travel =
      enabled && distance <= Math.max(0.55, dt * input.speedLimit)
        ? distance
        : 0;
    if (travel > dt * 0.23) {
      const blend = this.moving ? -Math.expm1(-dt * 35) : 1;
      this.dx += (dx / travel - this.dx) * blend;
      this.dz += (dz / travel - this.dz) * blend;
    }
    const measured = travel / dt;
    this.speed += (measured - this.speed) * -Math.expm1(-dt * 21);
    this.noTravel = measured < 0.23 ? this.noTravel + dt : 0;
    this.moving =
      this.noTravel < 0.11 && this.speed > (this.moving ? 0.53 : 1.1);

    let next: Locomotion;
    if (out) next = "surrender";
    else if (sliding) next = "slide";
    else if (this.base === "slide" || this.base === "slide_exit" && this.age < .095) next = "slide_exit";
    else if (this.moving) {
      next =
        this.base === "idle" ||
        this.base === "stop" ||
        (this.base === "start" && this.age < 0.116)
          ? "start"
          : burst
            ? "burst_run"
            : "run";
      // Sample actual travel. If the atlas needs every gait cel to be visible,
      // limit the phase advance to at most one cel per rendered update.
      const steps = travel / input.stride * input.steps;
      const frameStep = input.gaitFrames === undefined ? Infinity : (1 - 1e-6) / input.gaitFrames;
      this.phase = (this.phase + Math.min(steps, dt / (input.minStridePeriod ?? .001), frameStep)) % 1;
    } else {
      next =
        this.base === "run" ||
        this.base === "burst_run" ||
        this.base === "start" ||
        (this.base === "stop" && this.age < 0.132)
          ? "stop"
          : "idle";
    }
    if (next !== this.base) {
      this.age = 0;
      this.base = next;
    } else this.age += dt;
  }
}

export function actionOf(opts: {
  out: boolean;
  win: boolean;
  skill: boolean;
  reload: boolean;
  refill: boolean;
  shooting: boolean;
  hit: boolean;
  celebrate: boolean;
  passive: boolean;
}): Action {
  if (opts.out) return "none";
  if (opts.win) return "victory";
  if (opts.skill) return "skill";
  if (opts.refill) return "refill";
  if (opts.reload) return "reload";
  if (opts.shooting) return "shoot";
  if (opts.hit) return "hit";
  if (opts.celebrate) return "celebrate";
  if (opts.passive) return "passive";
  return "none";
}

export type Pixel = readonly [number, number];
export function framePoint(
  point: Pixel,
  pivot: Pixel,
  mirror: boolean,
  out: { x: number; y: number },
) {
  out.x = ((point[0] - pivot[0]) * (mirror ? -1 : 1)) / 256;
  out.y = (pivot[1] - point[1]) / 256;
  return out;
}

export function celPoint(
  point: readonly number[],
  mirror: boolean,
  out: { x: number; y: number },
) {
  framePoint(point as Pixel, [128, 128], mirror, out);
}

export function frameAt(
  clip: readonly { frame: number; until: number }[],
  position: number,
) {
  return (
    clip.find((item) => position < item.until)?.frame ??
    clip[clip.length - 1].frame
  );
}
