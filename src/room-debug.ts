import type { RoomLink } from "./room-link.ts";
import type { RoomSync } from "./room-sync.ts";
import "./room-debug.css";

let panel: HTMLPreElement | undefined;
let last = 0;
let previous: RoomSync["metrics"] | undefined;
let previousSync: RoomSync | undefined;

export function roomDebug(now: number, sync?: RoomSync, link?: RoomLink, compact = false) {
  if (!sync || !link) {
    panel?.remove();
    panel = undefined;
    previous = previousSync = undefined;
    return;
  }
  if (now - last < 500) return;
  const interval = (now - last) / 1000;
  last = now;
  const data = sync.metrics;
  const prior = previousSync === sync ? previous : undefined;
  const rate = (key: keyof typeof data) => prior ? ((data[key] - prior[key]) / interval).toFixed(1) : "…";
  const mean = (sum: number, count: number) => count ? (sum / count).toFixed(2) : "—";
  if (!panel) {
    panel = document.createElement("pre");
    panel.className = "room-debug";
    document.body.append(panel);
  }
  if (compact) {
    const rtt = link.diagnostics().map(p => p.rtt).filter((n): n is number => n !== undefined);
    const ping = rtt.length ? Math.max(...rtt) + " ms" : "—";
    panel.classList.add("room-debug-compact");
    panel.textContent = `Ping ${ping} · ${rate("frames")} FPS · 快照 ${rate(sync.host ? "encoded" : "decoded")} ${sync.host ? "发" : "收"}/s · 位置修正 ${data.resets}`;
    previousSync = sync;
    previous = { ...data };
    return;
  }
  const paths = link.diagnostics().map(p =>
    `${p.nickname} | ${p.path} | ICE ${p.ice ? p.ice.type + " → " + p.ice.remote + "/" + p.ice.protocol : "—"} | RTT ${p.rtt ?? "—"} ms | 抖动 ${p.jitter.toFixed(1)} ms | 队列 ${p.buffered ?? "—"} B`);
  panel.textContent = [
    sync.host ? "房主 · 快照发出 / 输入接收" : "访客 · 快照接收 / 输入发出",
    ...paths,
    ...(sync.snapshotIssue ? [sync.snapshotIssue] : []),
    `快照 ${rate("encoded")} 发/s、${rate("decoded")} 收/s · 输入 ${rate("inputSent")} 包/s、${rate("inputReceived")} Tick/s · 欠输入 ${data.inputUnderflow}`,
    `快照平均 ${mean(data.snapshotBytes, sync.host ? data.encoded : data.decoded)} B · 最大 ${data.maxSnapshotBytes} B`,
    `序号缺口 ${data.gaps} · 迟到/重复 ${data.reordered} · 发端主动丢弃 ${link.realtime.dropped} · 不可发送 ${link.realtime.unavailable} · RTC / WS 已发 ${link.realtime.direct}/${link.realtime.relay}`,
    `快照解析 ${mean(data.decodeMs, data.decoded)} ms · 应用 ${mean(data.applyMs, data.applied)} ms · 应用 ${data.applied} / 拒绝 ${data.rejected}`,
    `预测误差 ${data.error.toFixed(2)} · 最大 ${data.maxError.toFixed(2)} · 强制校正 ${rate("resets")}/s`,
    `插值缓冲 ${Math.round(data.buffered)} ms · 断流 ${data.underruns} · FPS ${rate("frames")} · >50 ms 长帧 ${data.longFrames}`,
  ].join("\n");
  previousSync = sync;
  previous = { ...data };
}
