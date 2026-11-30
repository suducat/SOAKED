import type { CrewId } from "./config.ts";
import { scenePortrait } from "./scene-art.ts";

const portraits = new Map<CrewId, string>();
const palette: Record<CrewId, [string, string, string]> = {
  steam: ["#794e44", "#f0b483", "#ed8d48"],
  rush: ["#315d57", "#f2c294", "#effcf2"],
  pulse: ["#5b4482", "#e8b3a8", "#b282ec"],
  finn: ["#336583", "#f2bda5", "#58a3dc"],
  snowball: ["#4f819b", "#84cee6", "#edfaff"],
  shadow: ["#282146", "#d5b4d9", "#9871e3"],
  overclock: ["#352639", "#d59258", "#ffcb6c"],
};

export function crewPortrait(id: CrewId) {
  if (id === "overclock") return scenePortrait(id);
  const cached = portraits.get(id);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 80;
  const ctx = canvas.getContext("2d")!;
  const [dark, skin, style] = palette[id];
  const ink = "#28394f";
  const oval = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    angle = 0,
  ) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    ctx.fill();
  };
  const polygon = (color: string, ...points: [number, number][]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  };
  const goggles = (y: number, rim: string, glass: string) => {
    oval(40, y, 25, 7, ink);
    for (const x of [28, 52]) {
      oval(x, y, 11, 9, rim);
      oval(x, y, 8, 6, glass);
      oval(x - 2, y - 2, 3, 1.4, "#c9fbff", -0.25);
    }
  };

  oval(40, 40, 37, 36, dark);
  if (id === "finn") {
    polygon("#4a90cb", [19, 31], [24, 8], [42, 22]);
    oval(40, 41, 31, 28, style);
    oval(40, 47, 24, 20, "#fff5e7");
  } else if (id === "snowball") {
    for (const [x, y] of [
      [22, 33],
      [25, 48],
      [41, 57],
      [55, 52],
      [60, 35],
      [41, 35],
    ])
      oval(x, y, 14, 15, style);
    oval(40, 24, 24, 11, "#6fb6e1");
    oval(47, 13, 8, 8, style);
  } else if (id === "pulse") {
    for (const x of [20, 61]) {
      oval(x, 25, 13, 13, "#9364d5");
      oval(x - 2, 22, 10, 10, "#c792f4");
    }
    oval(40, 37, 25, 19, style);
  }

  oval(40, 45, id === "finn" ? 18 : 20, 19, skin);
  if (id === "steam") {
    for (let i = 0; i < 5; i++)
      oval(
        21 + i * 8,
        22 + (i - 2) ** 2 * 0.9,
        5,
        15,
        i % 2 ? "#f8a355" : style,
        -0.55 + i * 0.29,
      );
    goggles(33, "#d9d7cc", "#f8bf54");
  } else if (id === "rush") {
    for (let i = 0; i < 4; i++) {
      oval(22 + i * 10, 26 - i * 3, 13, 6, "#4ebcb2", -0.32);
      oval(25 + i * 9, 27 - i * 2, 13, 5, style, -0.42);
    }
    goggles(35, "#73deb7", "#4daac2");
    oval(39, 62, 20, 5, "#b3dd74", -0.07);
  } else if (id === "pulse") {
    oval(40, 35, 22, 6, "#d5b8f7");
    oval(40, 31, 6, 3, "#a0f4f2");
    for (const x of [20, 60]) oval(x, 43, 4, 8, "#96edef");
  } else if (id === "finn") {
    goggles(25, "#ffc65c", "#368fbe");
    for (const x of [26, 36, 46, 56])
      polygon("#fff4e4", [x - 4, 33], [x + 4, 33], [x, 39]);
  } else {
    goggles(30, "#b6e3fa", "#468ac3");
  }

  for (const x of [31, 49]) {
    if (id === "finn" || (id === "steam" && x === 49)) {
      polygon(ink, [x - 5, 45], [x, 40], [x + 5, 45], [x, 43]);
    } else {
      oval(x, 45, 3.5, 5, ink);
      oval(x + 1, 43, 1.2, 1.4, "#fff7ec");
    }
  }
  oval(40, 54, 6, id === "finn" || id === "snowball" ? 4 : 2.5, dark);
  const portrait = canvas.toDataURL();
  portraits.set(id, portrait);
  return portrait;
}
