import { CREW, CREW_IDS, WEAPONS, type CrewId, type Weapon } from "./config.ts";
import type { Facing, Locomotion } from "./comic-motion.ts";
import type { PoseAction } from "./whole-body-motion.ts";
import type { View } from "./view.ts";

type Pose = NonNullable<View["animationDebug"]>;
type Trace = Map<string, {
  expected: readonly number[];
  shown: Set<number>;
  sequence: number[];
  samples: { frame: number; ms: number; cycle: number; phase: number; preview: boolean }[];
  lastAt: number;
}>;

export function inspectAnimation(
  getPose: () => Pose | undefined,
  position: () => unknown,
  selectCrew: (id: CrewId) => void,
  hitRange: (enabled: boolean) => void,
  screenPosition: () => unknown,
  nozzlePoint: (visible: boolean) => unknown,
  rehearsal: (command: "fall" | "return") => void,
) {
  const panel = document.createElement("details");
  panel.id = "animation-inspector";
  panel.open = true;
  panel.hidden = true;
  panel.style.cssText = "position:fixed;z-index:200;top:82px;right:12px;max-width:300px;padding:9px;background:#071c35;color:#d3f9ff;border:1px solid #61ddff;font:12px monospace";
  const directions = ["right", "left", "front", "back"];
  const options = (values: string[]) => values.map((value) => `<option>${value}</option>`).join("");
  panel.innerHTML = `<summary>动画检查</summary>
    <label>角色 <select name="crew">${CREW_IDS.map((id) => `<option value="${id}">${CREW[id].name}</option>`).join("")}</select></label>
    <label>装备 <select name="equipment">${Object.entries(WEAPONS).map(([id, item]) => `<option value="${id}">${item.name}</option>`).join("")}<option value="hose">固定水管</option></select></label>
    <label>状态 <select name="state">${options(["run", "idle", "start", "stop", "turn", "burst_run", "slide", "slide_exit", "surrender"])}</select></label>
    <label>动作 <select name="action">${options(["none", "shoot", "reload", "refill", "skill", "pour", "return", "entrance", "dark", "victory"])}</select></label>
    <label>移动 <select name="travel">${options(directions)}</select></label>
    <label>瞄准 <select name="aim">${options(directions)}</select></label>
    <div><button data-step="-1">上一帧</button> <button data-step="1">下一帧</button></div>
    <div><button data-rate="0.25">¼ 速</button> <button data-rate="1">正常</button> <button data-live>跟随实战</button></div>
    <label><input type="checkbox" name="range">受击体积（黄旧 / 青新）</label>
    <label><input type="checkbox" name="nozzle">视觉出水口</label>
    <label><input type="checkbox" name="rim" checked>白边</label>
    <label>采样 <select name="sampling"><option value=".79">清晰</option><option value="1">旧采样</option><option value=".02">停用 Mip</option></select></label>
    <div><button data-rehearsal="fall">测试倒地</button> <button data-rehearsal="return">测试回场</button></div>
    <pre></pre>`;
  panel.style.maxHeight = "68vh";
  panel.style.overflow = "auto";
  document.body.append(panel);
  const output = panel.querySelector("pre")!;
  const traces: Trace = new Map();
  const control = (name: string) => panel.querySelector<HTMLSelectElement>(`[name=${name}]`)!;
  let rate = 0;
  let startedAt = 0;
  let previousPose: Pose | undefined;
  const choose = () => ({
    state: control("state").value as Locomotion,
    action: control("action").value as PoseAction,
    travel: control("travel").value as Facing,
    aim: control("aim").value as Facing,
    equipment: control("equipment").value as Weapon | "hose",
  });
  panel.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.name === "crew") {
      rate = 0;
      selectCrew(input.value as CrewId);
    } else if (input.name === "range") hitRange(input.checked);
    else if (input.name === "nozzle") nozzlePoint(input.checked);
    else if (input.name === "rim" || input.name === "sampling") {
      const pose = getPose();
      if (pose) {
        pose.rim = panel.querySelector<HTMLInputElement>("[name=rim]")!.checked;
        pose.sampling = Number(control("sampling").value);
      }
    } else {
      const pose = getPose();
      if (pose?.preview) {
        pose.preview = choose();
        pose.previewStep = rate ? null : 0;
        pose.previewPhase = null;
        startedAt = performance.now();
      }
    }
  });
  panel.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    const pose = getPose();
    if (!button || !pose) return;
    if (button.dataset.rehearsal) {
      rehearsal(button.dataset.rehearsal as "fall" | "return");
      return;
    }
    if (button.hasAttribute("data-live")) {
      rate = 0;
      pose.preview = null;
      pose.previewStep = null;
      pose.previewPhase = null;
      return;
    }
    const preview = choose();
    const same = Object.entries(preview).every(([key, value]) => pose.preview?.[key as keyof typeof preview] === value);
    pose.preview = preview;
    rate = Number(button.dataset.rate ?? 0);
    startedAt = performance.now();
    pose.previewPhase = rate ? 0 : null;
    pose.previewStep = rate ? null : same ? (pose.previewStep ?? 0) + Number(button.dataset.step) : 0;
  });
  let lastKey = "";
  const inspect = {
    nozzle: nozzlePoint,
    rehearsal,
    current: () => getPose(),
    position,
    screen: screenPosition,
    clear: () => { traces.clear(); lastKey = ""; },
    trace: () => Array.from(traces, ([clip, data]) => ({
      clip, expected: data.expected, shown: [...data.shown], sequence: data.sequence, timing: data.samples,
    })),
    update() {
      const pose = getPose();
      panel.hidden = !pose;
      if (!pose?.frames) return;
      if (pose !== previousPose) {
        control("crew").value = pose.id;
        control("equipment").value = pose.equipment;
        previousPose = pose;
      }
      if (rate && pose.preview)
        pose.previewPhase = (((performance.now() - startedAt) / 1000) * rate / (pose.period || 1)) % 1;
      const key = `${pose.id} ${pose.equipment} ${pose.travel}/${pose.aim} ${pose.state}+${pose.action} [${pose.clip}] ${pose.name} ${pose.clock}`;
      let entry = traces.get(key);
      if (!entry) {
        entry = { expected: pose.clip, shown: new Set(), sequence: [], samples: [], lastAt: 0 };
        traces.set(key, entry);
      }
      const now = performance.now();
      if (entry.samples.length < 512) {
        entry.samples.push({ frame: pose.frame, ms: lastKey === key ? Math.round(now - entry.lastAt) : 0,
          cycle: pose.cycle, phase: pose.phase, preview: Boolean(pose.preview) });
      }
      entry.lastAt = now;
      lastKey = key;
      entry.shown.add(pose.frame);
      if (entry.sequence.at(-1) !== pose.frame && entry.sequence.length < 128)
        entry.sequence.push(pose.frame);
      output.textContent = `${pose.id} · ${pose.equipment}
${pose.state} + ${pose.action}
真实 ${pose.actual}
移动 ${pose.travel} · 瞄准 ${pose.aim}
${pose.name} · ${pose.clock}
${pose.fallback || "方向匹配"}
${pose.interrupted || ""}
图集帧 ${pose.frame} · 有效 ${pose.frames}
循环 ${pose.cycle} · 相位 ${pose.phase.toFixed(2)} · 已显示 ${entry.shown.size}/${pose.frames}
${pose.source.split("/").at(-1)}`;
    },
  };
  Object.assign(window, { soakedAnimation: inspect });
  return inspect;
}
