import { CREW, RULES } from "./config.ts";
import { turnDuration } from "./comic-motion.ts";
import type { ClipClock } from "./whole-body-motion.ts";

type Timing = {
  gait: number;
  gaitPeriod: number;
  baseAge: number;
  elapsed: number;
  cast: number;
  turnAge: number;
  entryAge: number;
  returnAge: number;
  pourAge: number;
  slide: number;
  fasterRefill?: boolean;
  fasterReturn?: boolean;
};
const once = (age: number, period: number) => ({
  phase: Math.min(1, Math.max(0, age / period)), period, loop: false,
});
const loop = (age: number, period: number) => ({ phase: (age / period) % 1, period, loop: true });

export function clipPlayback(clock: ClipClock, t: Timing) {
  switch (clock) {
    case "gait": return t.fasterRefill ? loop(t.elapsed, .42) : { phase: t.gait, period: t.gaitPeriod, loop: true };
    case "idle": return loop(t.elapsed, 1.38);
    case "aim": return loop(t.elapsed, 0.34);
    case "darkIdle": return loop(t.elapsed, 0.68);
    case "refill": return loop(t.elapsed, t.fasterRefill ? .30 : .64);
    case "victory": return loop(t.elapsed, 1.1);
    case "start": return once(t.baseAge, 0.116);
    case "stop": return once(t.baseAge, 0.132);
    case "turn": return once(t.turnAge, turnDuration);
    case "slide": return once(RULES.slideTime - t.slide, RULES.slideTime);
    case "slideExit": return once(t.baseAge, .095);
    case "reload": return once(t.elapsed, RULES.swapTime);
    case "skill": return once(t.cast * .62, .62);
    case "surrender": return once(t.baseAge, 0.56);
    case "entrance": return once(t.entryAge, 0.82);
    case "return": return once(t.returnAge, t.fasterReturn ? CREW.overclock.returnAnimation : .62);
    case "pour": return once(t.pourAge, 0.38);
    case "hit": return once(t.elapsed, 0.25);
    case "celebrate": return once(t.elapsed, 0.72);
    case "passive": return once(t.elapsed, 0.78);
  }
}
