import type { CrewId } from "./config.ts";

export const skillCopy: Record<CrewId, { active: string; passive: string }> = {
  steam: { active: "清除周围水弹和道具，击退对手，为自己和队友烘干。", passive: "使对手出局时降低自身湿透值。" },
  rush: { active: "闪烁并标记沿途对手，击败标记目标刷新技能。", passive: "被水花命中时短暂加速。" },
  pulse: { active: "释放电弧眩晕对手，可沿水域扩散。", passive: "触发爆发时获得护盾。" },
  finn: { active: "在水中释放巨浪，击退对手并补充当前弹夹。", passive: "就绪时入水变成黑暗鲨，加速并免受环境湿透。" },
  snowball: { active: "释放移动风暴，减速对手并限制技能和爆发。", passive: "持续奔跑可积攒爆发能量。" },
  shadow: { active: "逐渐隐身并加速，开火时立即现身。", passive: "持续存活后加速，下次出局时立即回场。" },
  overclock: { active: "进入超频，结束后回到时间节点并恢复当时的湿透和储水状态。", passive: "腕表定时充能，加速下一次有效动作。" },
};
