import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MotionClock,
  actionOf,
  facing,
  frameAt,
  framePoint,
  celPoint,
} from "../src/comic-motion.ts";

const options = {
  dt: 1 / 60,
  x: 0,
  z: 0,
  sliding: false,
  out: false,
  burst: false,
  enabled: true,
  steps: 1,
  stride: 3,
  frames: 8,
  speedLimit: 22 * 1.2,
};
const actions = {
  out: false,
  win: false,
  skill: false,
  reload: false,
  refill: false,
  shooting: false,
  hit: false,
  celebrate: false,
  passive: false,
};

test("从实际位移起跑、急停并回到待机，贴墙不会继续推进步点", () => {
  const clock = new MotionClock();
  clock.update(options);
  for (let i = 1; i <= 35; i++) clock.update({ ...options, x: i * 0.1 });
  assert.equal(clock.base, "run");
  const previous = clock.phase;
  for (let i = 0; i < 19; i++) clock.update({ ...options, x: 3.5 });
  assert.equal(clock.base, "idle");
  assert.ok(Math.abs(clock.phase - previous) < 1e-8);
});

test("商店/暂停不推进动画，长短帧按位移得到相同步点", () => {
  const run = (hz: number) => {
    const clock = new MotionClock();
    clock.update(options);
    for (let i = 1; i <= hz * 2; i++)
      clock.update({ ...options, dt: 1 / hz, x: (i / hz) * 4 });
    const age = clock.age,
      phase = clock.phase;
    clock.update({ ...options, dt: 0, x: 8 });
    assert.equal(clock.age, age);
    assert.equal(clock.phase, phase);
    return phase;
  };
  assert.ok(Math.abs(run(30) - run(120)) < 0.05);
});

test("爆发跑遇到低帧率和长短帧交替时，交叉帧仍按顺序上屏", () => {
  const input = { ...options, stride: 10.2, steps: 1.26 * 1.32, burst: true };
  for (const intervals of [
    [1 / 60],
    [1 / 20],
    [1 / 12],
    [1 / 8],
    [1 / 60, 1 / 12, 1 / 30],
  ]) {
    const clock = new MotionClock();
    clock.update(input);
    let x = 0;
    let previous = 0;
    const shown = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const dt = intervals[i % intervals.length];
      x += 20.9 * dt;
      clock.update({ ...input, x, dt: Math.min(0.1, dt) });
      const frame = Math.floor(clock.phase * input.frames);
      const change = (frame - previous + input.frames) % input.frames;
      assert.ok(change <= 1, `dt=${dt}: ${previous} → ${frame}`);
      shown.add(frame);
      previous = frame;
    }
    assert.equal(shown.size, input.frames);
  }
});

test("顶速移动会推进跑步，传送距离不会推进步点", () => {
  const clock = new MotionClock();
  const input = { ...options, dt: 1 / 25 };
  clock.update(input);
  for (let i = 1; i <= 12; i++) clock.update({ ...input, x: (i * 22) / 25 });
  assert.equal(clock.base, "run");
  const before = clock.phase;
  clock.update({ ...input, x: 18 });
  assert.equal(clock.phase, before);
});

test("动作独立于腿部节奏，技能和装水优先于庆祝", () => {
  assert.equal(
    actionOf({ ...actions, reload: true, celebrate: true }),
    "reload",
  );
  assert.equal(
    actionOf({ ...actions, shooting: true, celebrate: true }),
    "shoot",
  );
  assert.equal(actionOf({ ...actions, skill: true, refill: true }), "skill");
  assert.equal(actionOf({ ...actions, out: true, skill: true }), "none");
});

test("方向迟滞、挂点镜像与独立帧时钟", () => {
  assert.equal(facing(1, 1, "right"), "right");
  assert.equal(facing(1, 1, "back"), "back");
  assert.equal(facing(-1, 0.2, "back"), "left");
  const anchors = { x: 0, y: 0 };
  assert.deepEqual(framePoint([160, 110], [128, 238], false, anchors), {
    x: 0.125,
    y: 0.5,
  });
  assert.deepEqual(framePoint([160, 110], [128, 238], true, anchors), {
    x: -0.125,
    y: 0.5,
  });
  const clip = [
    { frame: 1, until: 0.2 },
    { frame: 2, until: 0.83 },
    { frame: 3, until: 1 },
  ];
  assert.equal(frameAt(clip, 0.23), 2);
  assert.equal(frameAt(clip, 1), 3);
});

test("贴图挂点以画布中心为原点，脚底偏移只应用一次", () => {
  const hand = { x: 0, y: 0 };
  celPoint([168, 154], false, hand);
  assert.deepEqual(hand, { x: 40 / 256, y: -26 / 256 });
  assert.equal(hand.y + (232 - 128) / 256, (232 - 154) / 256);
  celPoint([168, 154], true, hand);
  assert.equal(hand.x, -40 / 256);
});
