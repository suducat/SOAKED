import type { Action, Facing, Locomotion } from "./comic-motion.ts";

type DirectionKey = `${Facing}:${Facing}`;
export type PoseAction = Action | "dark" | "entrance" | "return" | "pour";
type Directions = Partial<Record<Facing, WholeBodyClip>>;
type Pairs = Partial<Record<DirectionKey, WholeBodyClip>>;

export type WholeBodyClip = { frames: readonly number[]; mirror?: boolean };
export type WholeBodyClips = {
  idle: Directions;
  aim: Directions;
  jog: Directions;
  run: Pairs;
  verticalRun?: Directions;
  slide: Pairs;
  slideAim?: Pairs;
  slideExit?: Directions;
  slideAimExit?: Pairs;
  darkSlide?: Directions;
  turn?: Pairs;
  start?: Directions;
  stop?: Directions;
  refill?: Directions;
  refillMoving?: Directions;
  reloadMoving?: Directions;
  pourMoving?: Directions;
  pourSlide?: Directions;
  pourSlideAim?: Pairs;
  skill?: Directions;
  special?: Partial<Record<PoseAction | "surrender", Directions>>;
};

export type ClipClock = "idle" | "aim" | "gait" | "start" | "stop" | "turn" | "slide" |
  "refill" | "reload" | "skill" | "surrender" | "entrance" | "return" | "pour" | "darkIdle" | "slideExit" |
  "celebrate" | "passive" | "victory" | "hit";

const reflect = (x: Facing): Facing => x === "left" ? "right" : x === "right" ? "left" : x;
type Selected = { indices: readonly number[]; mirror: boolean; clock: ClipClock; name: string; fallback: string };

function direction(
  entries: Directions | undefined, facing: Facing, name: string, clock: ClipClock,
  fallback = true,
): Selected | undefined {
  if (!entries) return;
  const other = reflect(facing);
  const key = entries[facing] ? facing : entries[other] ? other :
    fallback ? (["right", "front", "back", "left"] as const).find((d) => entries[d]) : undefined;
  const clip = key && entries[key];
  if (!clip?.frames.length) return;
  const mirror = (key === "right" && facing === "left") || (key === "left" && facing === "right");
  return { indices: clip.frames, mirror: mirror !== Boolean(clip.mirror), clock,
    name: `${name}.${key}`, fallback: key === facing ? "" : key === other ? "mirror" : `missing ${facing}` };
}

function pair(entries: Pairs | undefined, travel: Facing, aim: Facing, clock: ClipClock, name: string, approximate = false): Selected | undefined {
  if (!entries) return;
  let key: DirectionKey = `${travel}:${aim}`;
  let clip = entries[key];
  let mirror = false;
  let fallback = "";
  if (!clip) {
    key = `${reflect(travel)}:${reflect(aim)}`;
    clip = entries[key];
    if (clip) { mirror = true; fallback = "mirror"; }
  }
  if (!clip && approximate) {
    fallback = `missing ${travel}:${aim}`;
    const other = reflect(travel);
    const keys: DirectionKey[] = [`${travel}:${travel}`, `${travel}:right`, `${other}:${other}`, `${other}:right`, "right:right"];
    for (const entry of keys) {
      if (!entries[entry]) continue;
      clip = entries[entry];
      key = entry;
      mirror = travel === "left" && entry.startsWith("right:") || travel === "right" && entry.startsWith("left:");
      break;
    }
  }
  if (!clip?.frames.length) return;
  return { indices: clip.frames, mirror: mirror !== Boolean(clip.mirror), clock, name: `${name}.${key}`, fallback };
}

const specialClocks = {
  dark: "darkIdle", entrance: "entrance", return: "return", pour: "pour",
  celebrate: "celebrate", passive: "passive", victory: "victory", hit: "hit", reload: "reload",
} as const;

// Selection is independent of the time source so missing coverage cannot make
// an unrelated clip inherit an action's elapsed time.
export function selectBodyClip(
  clips: WholeBodyClips, state: Locomotion, travel: Facing, aim: Facing,
  shooting: boolean, action: PoseAction = "none",
): Selected | undefined {
  const moving = state === "start" || state === "run" || state === "burst_run";
  if (state === "surrender") return direction(clips.special?.surrender, aim, "special.surrender", "surrender");
  if (action === "entrance" || action === "return" || action === "victory") {
    const selected = direction(clips.special?.[action], aim, `special.${action}`, action);
    if (selected) return selected;
  }
  if (state === "slide_exit") {
    if (shooting) {
      const aimed = pair(clips.slideAimExit, travel, aim, "slideExit", "slideAimExit", true);
      if (aimed) return aimed;
    }
    const selected = direction(clips.slideExit, travel, "slideExit", "slideExit");
    if (selected) return selected;
  }
  if (action === "skill" && state !== "slide") {
    const selected = direction(clips.skill, moving ? travel : aim, "skill", "skill");
    if (selected) return selected;
  }
  if (state === "slide") {
    if (action === "dark") {
      const selected = direction(clips.darkSlide, travel, "darkSlide", "slide");
      if (selected) return selected;
    }
    if (action === "pour") {
      const paired = pair(clips.pourSlideAim, travel, aim, "slide", "pourSlideAim");
      if (paired) return paired;
      const selected = direction(clips.pourSlide, travel, "pourSlide", "slide");
      if (selected) return selected;
    }
    if (shooting && clips.slideAim) {
      const aimed = pair(clips.slideAim, travel, aim, "slide", "slideAim");
      if (aimed) return aimed;
      // Maintain the athletic pose and allow the held prop to track the target.
      const lateralAim = aim === "left" ? "left" : "right";
      const near = pair(clips.slideAim, lateralAim, lateralAim, "slide", "slideAim");
      if (near) return { ...near, fallback: `missing ${travel}:${aim}` };
    }
    return pair(clips.slide, travel, shooting ? aim : travel, "slide", "slide", true);
  }
  if (action === "pour" && moving) {
    const selected = direction(clips.pourMoving, aim, "pourMoving", "pour");
    if (selected) return selected;
  }
  if (moving && (action === "refill" || action === "reload")) {
    const position = action === "refill" ? "refillMoving" : "reloadMoving";
    const selected = direction(clips[position], travel, position, "gait");
    if (selected) return selected;
  }
  if (action === "refill" && !moving) {
    const selected = direction(clips.refill, aim, "refill", "refill");
    if (selected) return selected;
  }
  if (action === "dark" || action === "pour" || action === "reload" ||
      (!moving && action in specialClocks)) {
    const clock = action === "dark" && moving ? "gait" : specialClocks[action as keyof typeof specialClocks];
    const selected = direction(clips.special?.[action], aim, `special.${action}`, clock);
    if (selected) return selected;
  }
  if (state === "turn") return pair(clips.turn, travel, aim, "turn", "turn");
  if (state === "stop" && !shooting) {
    const selected = direction(clips.stop, travel, "stop", "stop", false);
    if (selected) return selected;
  }
  if (state === "start" && !shooting) {
    const selected = direction(clips.start, travel, "start", "start");
    if (selected) return selected;
  }
  if (moving) {
    if (shooting && (travel === "front" || travel === "back")) {
      const vertical = direction(clips.verticalRun, travel, "verticalRun", "gait", false);
      if (vertical) return vertical;
    }
    const aimed = shooting && pair(clips.run, travel, aim, "gait", "run");
    if (aimed) return aimed;
    const local = !shooting && direction(clips.jog, travel, "jog", "gait", false);
    if (local) return local;
    if (!shooting) return pair(clips.run, travel, travel, "gait", "run") ??
      direction(clips.jog, travel, "jog", "gait") ??
      pair(clips.run, travel, travel, "gait", "run", true);
    return pair(clips.run, travel, aim, "gait", "run", true) ??
      direction(clips.jog, travel, "jog", "gait");
  }
  return (shooting ? direction(clips.aim, aim, "aim", "aim") : undefined) ??
    direction(clips.idle, aim, "idle", "idle");
}

export function frameIndex(indices: readonly number[], phase: number, clock?: ClipClock) {
  if (clock === "slide" && indices.length === 6) {
    return indices[phase < .10 ? 0 : phase < .25 ? 1 : phase < .47 ? 2 : phase < .70 ? 3 : phase < .89 ? 4 : 5]!;
  }
  if (clock === "turn" && indices.length >= 3) {
    // Reserve 80 ms for the planted, compressed second drawing of the turn.
    if (phase < .18) return indices[0]!;
    if (phase < .58) return indices[1]!;
    phase = (2 + (phase - .58) / .42 * (indices.length - 2)) / indices.length;
  }
  return indices[Math.min(indices.length - 1, Math.floor(Math.max(0, phase) * indices.length))]!;
}

export function wholeBodyCel(
  clips: WholeBodyClips, state: Locomotion, travel: Facing, aim: Facing, shooting: boolean,
  phase: number, action: PoseAction = "none",
) {
  const chosen = selectBodyClip(clips, state, travel, aim, shooting, action);
  if (!chosen) return;
  const { indices, mirror } = chosen;
  return { frame: frameIndex(indices, phase, chosen.clock), mirror, count: indices.length, indices };
}

export class SpriteTrigger {
  private until = 0;

  clear() { this.until = 0; }

  update(now: number, dt: number, input: boolean | undefined, lastShot: number, interval: number) {
    if (dt > 0 && input) this.until = now + 0.14;
    const shotTail = input === undefined ? interval + 0.09 : 0.14;
    return now < Math.max(this.until, lastShot + shotTail);
  }
}
