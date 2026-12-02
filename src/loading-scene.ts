import "./loading-scene.css";

const urls = import.meta.glob<string>("../assets/loading/*.webp", {
  query: "?url", eager: true, import: "default",
});

const builtIn = [
  { file: "repair-bench", focus: "49% 40%", pan: "0.6%", title: "工坊小憩" },
  { file: "snack-break", focus: "54% 46%", pan: "-0.6%", title: "补给时间" },
  { file: "race-splash", focus: "58% 41%", pan: "-0.7%", title: "踏浪竞速" },
  { file: "snow-day", focus: "56% 36%", pan: "0.5%", title: "雪怪假日" },
  { file: "bubble-lab", focus: "52% 42%", pan: "0.6%", title: "泡泡实验" },
  { file: "sunset-deck", focus: "41% 43%", pan: "-0.5%", title: "落日甲板" },
];

const gallery = [...builtIn, ...Object.keys(urls).flatMap(path => {
  const file = path.slice(path.lastIndexOf("/") + 1, -5);
  return builtIn.some(art => art.file === file) ? [] : [{ file, focus: "50% 50%", pan: "0.5%", title: "" }];
})];

export const loadingSteps = {
  engine: { weight: 10, label: "正在启动竞技场" },
  map: { weight: 20, label: "正在搭建水上乐园" },
  crew: { weight: 29, label: "正在下载和解码角色动画" },
  equipment: { weight: 8, label: "正在准备水具" },
  effects: { weight: 10, label: "正在加载场景与水花纹理" },
  sound: { weight: 3, label: "正在准备音效" },
  gpu: { weight: 13, label: "正在上传纹理" },
  scene: { weight: 7, label: "正在布置比赛" },
} as const;
export type LoadingStep = keyof typeof loadingSteps;
export type LoadingProgress = { done: number; total: number };
const steps = Object.keys(loadingSteps) as LoadingStep[];

let previous = "";
const seen = new Set<string>();

export function createLoadingScene(reduced: boolean) {
  const available = gallery.filter((art) => art.file !== previous);
  const cached = available.filter((art) => seen.has(art.file));
  const choices = cached.length && Math.random() < 0.35 ? cached : available;
  const art = choices[Math.floor(Math.random() * choices.length)]!;
  previous = art.file;
  const screen = document.createElement("section");
  screen.className = "loading-scene";
  screen.dataset.reduced = String(reduced);
  screen.dataset.illustration = art.file;
  if (!art.title) screen.dataset.fit = "contain";
  screen.style.setProperty("--art-focus", art.focus);
  screen.style.setProperty("--art-pan", art.pan);
  screen.innerHTML = `<div class="loading-illustration"><img alt="" width="1672" height="941"></div>
    <div class="loading-brand front-logo">SOAKED<span>!</span></div>
    <div class="loading-info">
      <div class="loading-caption"><p id="loading-status" role="status">正在启动竞技场</p><output aria-hidden="true">0%</output></div>
      <div class="loading-water" role="progressbar" aria-labelledby="loading-status" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
      <div class="loading-actions" hidden><button type="button" data-action="loading-retry">重试</button><button type="button" data-action="loading-return">返回</button></div>
    </div>`;
  const image = screen.querySelector("img")!;
  image.fetchPriority = "low";
  image.decoding = "async";
  image.addEventListener("load", () => { seen.add(art.file); screen.dataset.ready = "true"; }, { once: true });
  image.src = urls[`../assets/loading/${art.file}.webp`]!;
  const status = screen.querySelector("p")!;
  const bar = screen.querySelector<HTMLElement>(".loading-water")!;
  const output = screen.querySelector("output")!;
  const complete = new Set<LoadingStep>();
  const counts = new Map<LoadingStep, LoadingProgress>();
  const began = new Map<LoadingStep, number>();
  const started = performance.now();
  began.set("sound", started);
  began.set("engine", started);
  const timeline: { step: LoadingStep; milliseconds: number; completedAt: number }[] = [];

  return {
    screen,
    begin(...items: LoadingStep[]) {
      const now = performance.now();
      for (const item of items) began.set(item, now);
    },
    report(step: LoadingStep, count?: LoadingProgress) {
      if (complete.has(step)) return;
      if (count) counts.set(step, count);
      const now = performance.now();
      if (!count || count.done >= count.total) {
        timeline.push({step, milliseconds: Math.round(now - (began.get(step) ?? started)), completedAt: Math.round(now - started)});
        complete.add(step);
        if (step === "scene") {
          performance.measure("SOAKED loading", { start: started, end: now, detail: { stages: timeline, artwork: art.file } });
        }
      }
      const progress = Math.round(steps.reduce((total, item) => {
        const partial = counts.get(item);
        const fraction = complete.has(item) ? 1 : partial ? partial.done / partial.total : 0;
        return total + loadingSteps[item].weight * fraction;
      }, 0));
      const waiting = steps.find((item) => !complete.has(item));
      const remaining = waiting && counts.get(waiting);
      status.textContent = waiting
        ? loadingSteps[waiting].label + (remaining ? `（${remaining.done}/${remaining.total}）` : "")
        : "准备就绪";
      bar.setAttribute("aria-valuenow", String(progress));
      bar.style.setProperty("--progress", String(progress / 100));
      output.value = `${progress}%`;
    },
    fail(message: string) {
      status.textContent = message;
      screen.querySelector<HTMLElement>(".loading-actions")!.hidden = false;
      screen.dataset.reduced = "true";
    },
    leave() {
      if (reduced || !screen.isConnected) return;
      screen.classList.add("loading-leave");
      document.body.append(screen);
      const remove = () => screen.remove();
      screen.addEventListener("animationend", remove, { once: true });
      window.setTimeout(remove, 360);
    },
  };
}
