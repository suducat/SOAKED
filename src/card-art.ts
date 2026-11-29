// Small, cached equipment illustrations for the three-card shop.
const silhouettes: Record<string, string[]> = {
  goggles: [
    "M12 34 Q28 24 44 36 L56 36 Q72 24 88 34 L86 57 Q71 69 58 55 L56 48 L44 48 L42 55 Q29 69 14 57 Z",
    "M19 42 Q30 33 39 42 L35 54 Q26 61 20 52 Z M62 42 Q73 33 81 42 L79 53 Q71 60 64 54 Z",
  ],
  coat: [
    "M36 28 Q33 13 50 11 Q65 12 64 28 L78 29 L92 60 L76 65 L71 56 L71 81 L28 81 L28 55 L22 65 L8 60 L22 29 Z",
    "M40 25 Q50 32 60 25 M50 34 L50 79 M37 58 L44 58 M57 58 L64 58",
  ],
  shoes: [
    "M14 48 L30 48 L36 26 L57 26 L61 43 L73 54 L88 59 Q96 64 93 77 L12 77 L9 68 Z",
    "M15 69 L88 69 M38 43 L56 42 M36 52 L61 52",
  ],
  pack: [
    "M22 72 L20 35 Q24 23 36 21 L38 13 L62 13 L64 21 Q77 23 80 35 L77 72 Q51 86 22 72 Z",
    "M31 53 Q43 48 50 53 Q63 58 70 51 M34 29 L67 29 M32 65 L68 65",
  ],
  balloon: [
    "M15 52 Q16 23 48 22 Q78 21 78 51 Q78 72 53 77 L49 83 L42 78 Q15 77 15 52 Z",
    "M24 47 Q28 31 45 30 M79 17 L91 12 M86 27 L96 27",
  ],
  soap: [
    "M16 48 L33 25 Q42 18 52 22 L85 32 Q94 37 86 48 L66 71 Q57 78 49 75 L18 65 Q8 60 16 48 Z",
    "M36 40 L50 43 L43 55 M53 38 L66 41 L59 54",
  ],
  bubble: [
    "M20 52 A21 21 0 1 0 62 52 A21 21 0 1 0 20 52 M57 27 A15 15 0 1 0 87 27 A15 15 0 1 0 57 27",
    "M27 50 Q31 40 38 38 M63 25 Q66 20 71 19",
  ],
};
const cache = new Map<string, string>();

export function cardArt(id: string) {
  const cached = cache.get(id);
  if (cached) return cached;
  const art = document.createElement("canvas");
  art.width = 240;
  art.height = 192;
  const context = art.getContext("2d")!;
  const [body, details] = silhouettes[id];
  context.scale(2.02, 2.02);
  context.translate(9, 0);
  context.lineJoin = context.lineCap = "round";
  const outline = new Path2D(body);
  context.save();
  context.translate(0, 5);
  context.fillStyle = "#142f30";
  context.fill(outline);
  context.restore();
  const gradient = context.createLinearGradient(15, 12, 72, 83);
  gradient.addColorStop(0, "#f8e4b1");
  gradient.addColorStop(0.51, "#afcf9d");
  gradient.addColorStop(1, "#76b5a7");
  context.fillStyle = gradient;
  context.fill(outline);
  context.lineWidth = 2.6;
  context.strokeStyle = "#e8f6d7";
  context.stroke(outline);
  context.strokeStyle = "#345758";
  context.lineWidth = 3;
  context.stroke(new Path2D(details));
  const url = art.toDataURL();
  cache.set(id, url);
  return url;
}
