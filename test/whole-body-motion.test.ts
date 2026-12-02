import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SpriteTrigger, wholeBodyCel, type WholeBodyClips } from "../src/whole-body-motion.ts";
import { TurnClock, turnDuration } from "../src/comic-motion.ts";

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
  for (const dt of [.04, .075, .02, .055]) {
    clock.update(dt, "left", "right", true);
    shown.push(clock.elapsed / turnDuration);
  }
  assert.deepEqual(shown.map((phase) => wholeBodyCel(clips, "turn", clock.from, clock.to, false, phase)?.frame),
    [40, 41, 41, 42, 43]);
  assert.equal(wholeBodyCel(clips, "turn", "left", "right", false, .55)?.mirror, true);
  clock.update(.5, "right", "right", false);
  clock.update(.12, "left", "right", true);
  clock.update(.12, "right", "right", true);
  assert.equal(wholeBodyCel(clips, "turn", clock.from, clock.to, false, clock.elapsed / turnDuration)?.frame, 41);
});

test("动画片段先确定，再选择对应时钟；滑铲不会借用站立泼水片段", async () => {
  const { selectBodyClip } = await import("../src/whole-body-motion.ts");
  const { clipPlayback } = await import("../src/clip-playback.ts");
  const gear: WholeBodyClips = {
    ...sample,
    special: {
      pour: { right: { frames: [30, 31] } },
      surrender: { right: { frames: [40, 41, 42] } },
      return: { right: { frames: [43, 44, 45] } },
    },
    pourMoving: { right: { frames: [32, 33] } },
    pourSlide: { right: { frames: [34, 35] } },
  };
  const time = {
    gait: .77, gaitPeriod: .7, baseAge: 8, elapsed: 3.1,
    cast: .4, turnAge: .08, entryAge: .2, returnAge: .25, pourAge: .19, slide: .08,
  };
  const slidingPour = selectBodyClip(gear, "slide", "right", "left", true, "pour");
  assert.equal(slidingPour?.name, "pourSlide.right");
  assert.equal(slidingPour?.clock, "slide");
  assert.equal(selectBodyClip(gear, "run", "right", "right", true, "pour")?.name, "pourMoving.right");
  assert.equal(selectBodyClip(gear, "surrender", "right", "right", true, "pour")?.clock, "surrender");
  assert.equal(clipPlayback("surrender", time).phase, 1);
  assert.equal(clipPlayback("pour", time).phase, .5);
  assert.equal(clipPlayback("gait", time).phase, .77);
  assert.ok(clipPlayback("refill", time).loop);
  assert.equal(selectBodyClip(sample, "surrender", "left", "left", true, "shoot"), undefined);
  assert.equal(selectBodyClip(gear, "run", "right", "left", true, "return")?.clock, "return");
});

test("循环和倒地时钟在 30、60 和 144Hz 保持时长并达到关键帧", async () => {
  const { clipPlayback } = await import("../src/clip-playback.ts");
  const { frameIndex } = await import("../src/whole-body-motion.ts");
  for (const fps of [30, 60, 144]) {
    const base = {
      gait: 0, gaitPeriod: .76, baseAge: 0, elapsed: 0,
      cast: 0, turnAge: 0, entryAge: 0, returnAge: 0, pourAge: 0, slide: .5,
    };
    const idle = new Set<number>();
    const fall = new Set<number>();
    for (let i = 0; i <= fps * 2; i++) {
      const time = { ...base, elapsed: i / fps, baseAge: i / fps };
      idle.add(frameIndex([0, 1, 2, 3, 4, 5, 6, 7], clipPlayback("idle", time).phase));
      fall.add(frameIndex([8, 9, 10, 11], clipPlayback("surrender", time).phase));
    }
    assert.equal(idle.size, 8);
    assert.deepEqual([...fall], [8, 9, 10, 11]);
  }
});

test("滑铲六个有效姿势在 30、60、144 Hz 都能按序播放，结束仍可继续持枪", async () => {
  const { selectBodyClip, frameIndex } = await import("../src/whole-body-motion.ts");
  const clips: WholeBodyClips = {
    ...sample,
    slide: { "right:right": { frames: [1, 2, 3, 4, 5, 6] } },
    slideAim: { "right:left": { frames: [11, 12, 13, 14, 15, 16] } },
    slideAimExit: { "right:left": { frames: [15, 16] } },
    slideExit: { right: { frames: [5, 6] } },
    pourSlideAim: { "right:left": { frames: [21, 22, 23, 24, 25, 26] } },
  };
  const spray = selectBodyClip(clips, "slide", "right", "left", true, "shoot")!;
  assert.equal(spray.name, "slideAim.right:left");
  assert.equal(spray.mirror, false);
  assert.equal(selectBodyClip(clips, "slide", "left", "right", true, "shoot")?.mirror, true);
  for (const hz of [30, 60, 144]) {
    const rendered = new Set<number>();
    for (let t = 0; t < 0.46; t += 1 / hz) rendered.add(frameIndex(spray.indices, t / .46, spray.clock));
    assert.deepEqual([...rendered], spray.indices);
  }
  assert.equal(selectBodyClip(clips, "slide_exit", "right", "left", true, "shoot")?.clock, "slideExit");
  assert.equal(selectBodyClip(clips, "slide", "right", "left", true, "pour")?.name, "pourSlideAim.right:left");
  assert.equal(selectBodyClip(clips, "surrender", "right", "left", true, "shoot"), undefined);
});

test("上下跑射由实际移动方向选择片段，鼠标换边时步态和朝向不会互跳", async () => {
  const { selectBodyClip } = await import("../src/whole-body-motion.ts");
  const clips: WholeBodyClips = { ...sample, verticalRun: {
    front: { frames: [10, 11, 12, 13] }, back: { frames: [20, 21, 22, 23] },
  } };
  for (const move of ["front", "back"] as const) {
    for (const aim of ["left", "right", "front", "back"] as const) {
      const clip = selectBodyClip(clips, "run", move, aim, true, "shoot")!;
      assert.equal(clip.name, "verticalRun." + move);
      assert.equal(clip.clock, "gait");
      assert.equal(clip.mirror, false);
    }
  }
});


test("超载左右跑射和持桶跑步有八个姿势，待机使用独立的站立循环", () => {
  const path = new URL("../assets/characters/review/overclock-clips.json", import.meta.url);
  const atlas = JSON.parse(readFileSync(path, "utf8")) as {
    clips: WholeBodyClips;
    equipment: Record<string, WholeBodyClips>;
  };
  for (const clips of [atlas.clips, atlas.equipment.electric, atlas.equipment.charge, atlas.equipment.hose]) {
    for (const [move, aim] of [["right", "right"], ["right", "left"], ["left", "left"], ["left", "right"]] as const) {
      const poses = Array.from({ length: 8 }, (_, step) =>
        wholeBodyCel(clips, "run", move, aim, true, step / 8)?.frame,
      );
      assert.equal(new Set(poses).size, 8);
      assert.ok(poses.every(frame => frame !== undefined));
    }
  }

  const bucket = atlas.equipment.bucket;
  const idle = [0, .25, .5, .75].map(phase =>
    wholeBodyCel(bucket, "idle", "right", "right", false, phase)?.frame,
  );
  const running = Array.from({ length: 8 }, (_, step) =>
    wholeBodyCel(bucket, "run", "right", "right", false, step / 8)?.frame,
  );
  assert.equal(new Set(idle).size, 3);
  assert.equal(new Set(running).size, 8);
  assert.ok(idle.every(frame => frame !== undefined && !running.includes(frame)));
  assert.equal(wholeBodyCel(bucket, "run", "front", "right", true, .5)?.mirror, false);
  assert.equal(wholeBodyCel(bucket, "run", "back", "left", true, .5)?.mirror, false);
});
