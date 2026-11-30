import assert from "node:assert/strict";
import { test } from "node:test";
import { SpriteTrigger, wholeBodyCel, type WholeBodyClips } from "../src/whole-body-motion.ts";
import { TurnClock } from "../src/comic-motion.ts";

const sample = {
  idle: { right: { frames: [0] } },
  aim: { right: { frames: [1, 2] } },
  jog: { right: { frames: [3, 4, 5, 6] } },
  run: {
    "right:right": { frames: [7, 8, 9, 10] },
    "right:left": { frames: [11, 12, 13, 14] },
    "right:front": { frames: [15, 16, 17, 18] },
  },
  slide: { "right:left": { frames: [19, 20, 21] } },
} satisfies WholeBodyClips;

test("跑步的动作相位在切换喷射方向后保持同步", () => {
  assert.deepEqual(wholeBodyCel(sample, "run", "right", "left", false, 0.6), { frame: 5, mirror: false, count: 4, indices: [3, 4, 5, 6] });
  assert.deepEqual(wholeBodyCel(sample, "run", "right", "right", true, 0.6), { frame: 9, mirror: false, count: 4, indices: [7, 8, 9, 10] });
  assert.deepEqual(wholeBodyCel(sample, "burst_run", "right", "left", true, 0.6), { frame: 13, mirror: false, count: 4, indices: [11, 12, 13, 14] });
  assert.deepEqual(wholeBodyCel(sample, "run", "right", "front", true, 0.6), { frame: 17, mirror: false, count: 4, indices: [15, 16, 17, 18] });
});

test("反向滑铲采用完整画帧，镜像时同时反转瞄准和移动", () => {
  assert.deepEqual(wholeBodyCel(sample, "slide", "left", "right", true, 1), { frame: 21, mirror: true, count: 3, indices: [19, 20, 21] });
  assert.equal(wholeBodyCel(sample, "slide", "right", "right", true, 0.5), undefined);
  assert.equal(wholeBodyCel(sample, "surrender", "right", "left", false, 0), undefined);
});

test("一轮循环依次呈现每个全身有效姿态", () => {
  const frames = [0, 0.25, 0.5, 0.75].map((phase) =>
    wholeBodyCel(sample, "run", "right", "right", false, phase)?.frame,
  );
  assert.deepEqual(frames, [3, 4, 5, 6]);
});

test("移动、滑铲和停步缺少朝向时仍使用同一套人物图集", () => {
  const clips: WholeBodyClips = { ...sample, slide: { "right:right": { frames: [19,20,21] } }, stop: { right: { frames: [22,23] } } };
  assert.equal(wholeBodyCel(clips, "run", "back", "front", false, 0.4)?.frame, 4);
  assert.equal(wholeBodyCel(clips, "slide", "right", "back", true, 0.4)?.frame, 20);
  assert.equal(wholeBodyCel(clips, "stop", "right", "back", false, 0.5)?.frame, 23);
  assert.equal(wholeBodyCel(clips, "idle", "right", "back", false, 0.1)?.frame, 0);
});

test("技能、吸水和移动吸水选择各自的全身帧", () => {
  const clips: WholeBodyClips = {
    ...sample,
    refill: { right: { frames: [24,25] } },
    refillMoving: { right: { frames: [26,27] } },
    skill: { right: { frames: [28,29] } },
  };
  assert.equal(wholeBodyCel(clips, "idle", "right", "right", false, 0.5, "refill")?.frame, 25);
  assert.deepEqual(wholeBodyCel(clips, "run", "left", "right", false, 0.5, "refill"), { frame: 27, mirror: true, count: 2, indices: [26, 27] });
  assert.equal(wholeBodyCel(clips, "run", "right", "back", true, 0.5, "skill")?.frame, 29);
});

test("连射跨过发射间隔仍保持姿态，松键后只回落一次", () => {
  const trigger = new SpriteTrigger();
  assert.equal(trigger.update(0, 1/60, false, -Infinity, .28), false);
  for (let i = 1; i < 40; i++) {
    const t = i / 60;
    assert.equal(trigger.update(t, 1/60, true, Math.floor(t / .28) * .28, .28), true);
  }
  assert.equal(trigger.update(.70, 1/60, false, .56, .28), true);
  assert.equal(trigger.update(.87, 1/60, false, .56, .28), false);
  assert.equal(trigger.update(1, 0, true, .56, .28), false);
  assert.equal(trigger.update(1, 1/60, false, 1, .28), true);
});

test("人机只在断开连射后才收枪", () => {
  const trigger = new SpriteTrigger();
  assert.equal(trigger.update(.279, 1/60, undefined, 0, .28), true);
  assert.equal(trigger.update(.57, 1/60, undefined, .28, .28), true);
  assert.equal(trigger.update(.67, 1/60, undefined, .28, .28), false);
});

test("出场和倒下使用同一角色的专用全身帧", () => {
  const clips: WholeBodyClips = {
    ...sample,
    special: {
      entrance: { right: { frames: [30, 31, 32, 33] } },
      surrender: { right: { frames: [34, 35, 36, 37] } },
    },
  };
  assert.equal(wholeBodyCel(clips, "idle", "right", "front", false, 0.5, "entrance")?.frame, 32);
  assert.deepEqual(wholeBodyCel(clips, "surrender", "right", "left", true, 1, "shoot"), {
    frame: 37, mirror: true, count: 4, indices: [34, 35, 36, 37],
  });
});

test("转身播放单次全身过渡，快速反复输入不会重置已播放的帧", () => {
  const clips: WholeBodyClips = { ...sample, turn: { "right:left": { frames: [40, 41, 42, 43] } } };
  const clock = new TurnClock();
  clock.update(.016, "right", "left", true);
  const shown = [0];
  for (let remaining = 3; remaining > 0; remaining--) {
    clock.update(.042, "left", "right", true);
    shown.push(clock.elapsed / .165);
  }
  assert.deepEqual(shown.map((phase) => wholeBodyCel(clips, "turn", clock.from, clock.to, false, phase)?.frame),
    [40, 41, 42, 43]);
  assert.equal(wholeBodyCel(clips, "turn", "left", "right", false, .55)?.mirror, true);
  clock.update(.5, "right", "right", false);
  clock.update(.12, "left", "right", true);
  clock.update(.12, "right", "right", true);
  assert.equal(wholeBodyCel(clips, "turn", clock.from, clock.to, false, clock.elapsed / .165)?.frame, 41);
});
