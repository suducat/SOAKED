import type { Action, Facing, Locomotion } from "./comic-motion.ts";

type DirectionKey = `${Facing}:${Facing}`;
type PoseAction = Action | "dark" | "entrance" | "pour";

export type WholeBodyClip = {
  frames: readonly number[];
  mirror?: boolean;
};

export type WholeBodyClips = {
  idle: Partial<Record<Facing, WholeBodyClip>>;
  aim: Partial<Record<Facing, WholeBodyClip>>;
  jog: Partial<Record<Facing, WholeBodyClip>>;
  run: Partial<Record<DirectionKey, WholeBodyClip>>;
  slide: Partial<Record<DirectionKey, WholeBodyClip>>;
  turn?: Partial<Record<DirectionKey, WholeBodyClip>>;
  stop?: Partial<Record<Facing, WholeBodyClip>>;
  refill?: Partial<Record<Facing, WholeBodyClip>>;
  refillMoving?: Partial<Record<Facing, WholeBodyClip>>;
  reloadMoving?: Partial<Record<Facing, WholeBodyClip>>;
  skill?: Partial<Record<Facing, WholeBodyClip>>;
  special?: Partial<Record<PoseAction | "surrender", Partial<Record<Facing, WholeBodyClip>>>>;
};

const reflect = (direction: Facing): Facing =>
  direction === "left" ? "right" : direction === "right" ? "left" : direction;

// The sprite keeps its grip between shots. A press/release entirely between
// paints is still represented by its shot event.
export class SpriteTrigger {
  private until = 0;

  update(now: number, dt: number, input: boolean | undefined, lastShot: number, interval: number) {
    if (dt > 0 && input) this.until = now + 0.14;
    const shotTail = input === undefined ? interval + 0.09 : 0.14;
    return now < Math.max(this.until, lastShot + shotTail);
  }
}

// Resolve travel and aim together before mirroring. Mirroring just the aim
// would also reverse the feet on a backwards-firing cel.
export function wholeBodyCel(
  clips: WholeBodyClips,
  state: Locomotion,
  travel: Facing,
  aim: Facing,
  shooting: boolean,
  phase: number,
  action: PoseAction = "none",
) {
  const moving = state === "start" || state === "run" || state === "burst_run";
  let clip: WholeBodyClip | undefined;
  let mirrored = false;
  const movingAction = moving && (action === "refill" ? clips.refillMoving : action === "reload" ? clips.reloadMoving : undefined);
  const authored = state === "surrender" ? clips.special?.surrender : movingAction ||
    (action === "refill" ? clips.refill : action === "skill" ? clips.skill : clips.special?.[action]);
  if (authored) {
    const direction = movingAction || (action === "skill" && moving) ? travel : aim;
    clip = authored[direction] ?? authored[reflect(direction)];
    if (!clip) clip = authored.right ?? authored.front ?? authored.back ?? authored.left;
    mirrored = direction === "left" && !authored.left;
  } else if (state === "surrender") return;
  else if (state === "turn") {
    clip = clips.turn?.[`${travel}:${aim}`];
    if (!clip) {
      clip = clips.turn?.[`${reflect(travel)}:${reflect(aim)}`];
      mirrored = true;
    }
  }
  else if (state === "stop" && !shooting && clips.stop) {
    clip = clips.stop[travel] ?? clips.stop[reflect(travel)] ?? clips.idle[travel] ?? clips.idle.right;
    mirrored = travel === "left" && !clips.stop.left;
  } else if (moving && !shooting) {
    clip = clips.jog[travel] ?? clips.run[`${travel}:${travel}`];
    if (!clip) {
      const reverse = reflect(travel);
      clip = clips.jog[reverse] ?? clips.run[`${reverse}:${reverse}`];
      mirrored = true;
    }
    if (!clip) {
      clip = clips.jog.right ?? clips.run["right:right"];
      mirrored = travel === "left";
    }
  } else if (moving || state === "slide") {
    const entries = state === "slide" ? clips.slide : clips.run;
    const direction = shooting ? aim : travel;
    clip = entries[`${travel}:${direction}`];
    if (!clip) {
      clip = entries[`${reflect(travel)}:${reflect(direction)}`];
      mirrored = true;
    }
    if (!clip) {
      // Missing angles keep the same movement clip instead of changing artist,
      // scale and weapon artwork at an aim boundary.
      clip = entries[`${travel}:${travel}`] ?? entries[`${travel}:right`];
      mirrored = false;
      if (!clip) {
        const reverse = reflect(travel);
        clip = entries[`${reverse}:${reverse}`] ?? entries[`${reverse}:right`] ?? entries["right:right"];
        mirrored = travel === "left";
      }
    }
  } else {
    const entries = shooting ? clips.aim : clips.idle;
    clip = entries[aim];
    if (!clip) {
      clip = entries[reflect(aim)];
      mirrored = true;
    }
    if (!clip) {
      clip = entries.right ?? entries.front ?? clips.idle.right;
      mirrored = aim === "left";
    }
  }
  if (!clip?.frames.length) return;
  const step = Math.min(clip.frames.length - 1, Math.floor(Math.max(0, phase) * clip.frames.length));
  return { frame: clip.frames[step]!, mirror: mirrored !== Boolean(clip.mirror), count: clip.frames.length, indices: clip.frames };
}
