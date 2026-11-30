"""Append new full-body slide/stride art to a clean copy of the published atlases.

Supply the previously shipped review directory and isolated, evenly spaced
green-screen boards. This keeps source drawings and game coordinates separate.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from pack_overclock import chroma, clip, side

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "assets/characters/review"
GEAR = ("electric", "charge", "hose")


def extract(source, columns, rows, column, row):
    width, height = source.size
    cel = chroma(source.crop((round(column * width / columns), round(row * height / rows),
                             round((column + 1) * width / columns), round((row + 1) * height / rows))))
    rgba = np.array(cel)
    # Omit detached specks along a neighboring cell boundary. Eyes, fingers,
    # ribbons and other designed shapes remain in the central component.
    labels, _ = ndimage.label(rgba[:, :, 3] > 96)
    counts = np.bincount(labels.ravel())
    counts[0] = 0
    isolated = (labels != 0) & (counts[labels] < 26)
    rgba[ndimage.binary_dilation(isolated, iterations=2), 3] = 0
    cel = Image.fromarray(rgba)
    crop = cel.getbbox()
    if not crop:
        raise ValueError("Empty cel in the source contact sheet")
    return cel.crop(crop)


class Atlas:
    def __init__(self, previous, crew):
        self.crew = crew
        self.meta = json.loads((previous / f"{crew}-clips.json").read_text())
        self.pins = json.loads((previous / f"{crew}-muzzles.json").read_text())
        original = Image.open(previous / f"{crew}.webp").convert("RGBA")
        self.w, self.h = self.meta["cellSize"]
        self.x, self.y = self.meta["cellOrigin"]
        self.cels = []
        cols = self.meta["columns"]
        for index in range(len(self.pins)):
            left, top = index % cols * self.w, index // cols * self.h
            self.cels.append(original.crop((left, top, left + self.w, top + self.h)))
        idle = self.meta["clips"]["idle"]["right"]["frames"][0]
        bounds = self.meta["bounds"][idle]
        self.height = bounds[3] - bounds[1]
        self.floor = min(self.y + self.h - 3, 233)
        self.first = len(self.cels)
        self.meta.setdefault("grips", {})

    def place(self, image, height, hands=None, lip=None, watch=None, athletic=True):
        scale = min(height / image.height, (self.w - 13) / image.width, 1)
        drawing = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
        # The center of support stays on the game contact point during the
        # sliding lunge. Run poses have less asymmetric empty space.
        pivot = .54 if athletic else .49
        x = max(4, min(round(128 - self.x - drawing.width * pivot), self.w - drawing.width - 4))
        y = min(self.h - drawing.height - 3, self.floor - self.y - drawing.height)
        y = max(3, y)
        canvas = Image.new("RGBA", (self.w, self.h))
        canvas.paste(drawing, (x, y))

        def point(coords):
            return [round(value * (drawing.width if index % 2 == 0 else drawing.height) +
                          (x + self.x if index % 2 == 0 else y + self.y))
                    for index, value in enumerate(coords)]

        index = len(self.cels)
        self.cels.append(canvas)
        self.pins.append(point(lip) if lip else None)
        if hands:
            self.meta["grips"][str(index)] = point(hands)
        if watch:
            self.meta.setdefault("watches", {})[str(index)] = point(watch)
        return index

    def slide(self, path):
        source = Image.open(path)
        scale = [1, .86, .75, .70, .75, .89]
        # Relative sockets within the isolated drawing. The low poses crouch
        # to a different point on each of the six cels.
        palm_sockets = [[.67, .50, .85, .46], [.68, .53, .87, .49], [.68, .47, .87, .42],
                        [.68, .41, .86, .37], [.69, .49, .88, .43], [.66, .48, .87, .42]]
        centers = {"steam": 0, "rush": 0, "pulse": .04, "finn": .10,
                   "snowball": -.05, "shadow": -.04, "overclock": -.01}
        fel = centers[self.crew]
        sequences = []
        for row in range(3):
            frames = []
            for col in range(6):
                drawing = extract(source, 6, 3, col, row)
                hands = [v + fel if i % 2 else v for i, v in enumerate(palm_sockets[col])] if row == 1 else None
                lip = [.89, [.57, .57, .54, .58, .53, .56][col] + fel] if row == 2 else None
                watch = hands[:2] if hands and self.crew == "overclock" else None
                frames.append(self.place(drawing, self.height * scale[col], hands, lip, watch))
            sequences.append(frames)
        natural, armed, bucket = sequences
        kits = self.meta["equipment"]
        # Equipped and swimming overlays select the same one-shot slide clock.
        # An independently tracked aim moves the prop without restarting the clip.
        for name, entry in [("manual", self.meta["clips"]), *kits.items()]:
            slide_frames = bucket if name == "bucket" else natural
            entry["slide"] = {"right:right": clip(*slide_frames)}
            entry["slideExit"] = side(*slide_frames[-2:])
            if name != "bucket":
                entry["slideAim"] = {"right:right": clip(*armed)}
                entry["slideAimExit"] = {"right:right": clip(*armed[-2:])}
            else:
                entry["pourSlide"] = side(*bucket)
                entry["slideExit"] = side(*bucket[-2:])
        self.meta.setdefault("stowed", []).extend(natural)

    def swim_slide(self, path):
        source = Image.open(path)
        sequence = [self.place(extract(source, 6, 1, i, 0), self.height * .57) for i in range(6)]
        self.meta["clips"]["darkSlide"] = side(*sequence)

    def reverse_slide(self, path):
        source = Image.open(path)
        scale = [1, .86, .75, .70, .75, .89]
        arms = []
        buckets = []
        for col in range(6):
            arms.append(self.place(extract(source, 6, 2, col, 0), self.height * scale[col],
                                   hands=[.32, .55, .14, .50],
                                   watch=[.31, .54] if self.crew == "overclock" else None))
            buckets.append(self.place(extract(source, 6, 2, col, 1), self.height * scale[col], lip=[.13, .57]))
        for name, entry in [("manual", self.meta["clips"]), *self.meta["equipment"].items()]:
            if name == "bucket":
                entry["pourSlideAim"] = {"right:left": clip(*buckets)}
            else:
                entry["slideAim"]["right:left"] = clip(*arms)
                entry["slideAimExit"]["right:left"] = clip(*arms[-2:])

    def stride(self, paths):
        ids = {}
        for kind, path in zip(("side", "vertical", "reverse", "fill"), paths):
            source = Image.open(path)
            ids[kind] = []
            for row in range(2):
                for col in range(4):
                    image = extract(source, 4, 2, col, row)
                    hands = None
                    if kind == "reverse":
                        left = col >= 2
                        hands = [.30, .48, .16, .45] if left else [.69, .45, .84, .42]
                    ids[kind].append(self.place(image, self.height * .97, hands, watch=hands[:2] if hands else None, athletic=False))
        side_run, vertical, reverse, refill = (ids[k] for k in ("side", "vertical", "reverse", "fill"))
        base = self.meta["clips"]
        def alternate(old, new):
            return [frame for i, j in zip(old, new) for frame in (i, j)]
        toward = alternate([16, 17, 18, 19], vertical[:4])
        away = alternate([20, 21, 22, 23], vertical[4:])
        opposite = alternate([48, 49, 50, 51], [reverse[2], reverse[3], reverse[6], reverse[7]])
        forward = alternate([32, 33, 34, 35], [reverse[0], reverse[1], reverse[4], reverse[5]])
        for name, entry in [("manual", base), *self.meta["equipment"].items()]:
            if name == "bucket":
                continue
            entry["jog"] = {**side(*side_run), "front": clip(*toward), "back": clip(*away)}
            entry["run"]["right:left"] = clip(*opposite)
            entry["run"]["right:right"] = clip(*forward)
            entry["run"]["front:front"] = clip(*alternate([52, 53, 54, 55], vertical[:4]))
            entry["run"]["back:back"] = clip(*alternate([56, 57, 58, 59], vertical[4:]))
            entry["refillMoving"] = side(*refill)
        self.meta.setdefault("stowed", []).extend(side_run + vertical + refill)

    def write(self):
        meta = self.meta
        def frame_paths(node):
            if "frames" in node:
                yield node
            else:
                for value in node.values():
                    if isinstance(value, dict):
                        yield from frame_paths(value)

        clips = list(frame_paths(meta["clips"])) + list(frame_paths(meta["equipment"]))
        used = sorted({n for pose in clips for n in pose["frames"]})
        remap = {n: i for i, n in enumerate(used)}
        for pose in clips:
            pose["frames"] = [remap[n] for n in pose["frames"]]
        for key in ("grips", "watches"):
            if key in meta:
                meta[key] = {str(remap[int(n)]): pin for n, pin in meta[key].items() if int(n) in remap}
        meta["stowed"] = sorted({remap[n] for n in meta.get("stowed", []) if n in remap})
        self.cels = [self.cels[n] for n in used]
        self.pins = [self.pins[n] for n in used]
        count = len(self.cels)
        choices = [(columns, (count + columns - 1) // columns) for columns in range(1, 4096 // self.w + 1)]
        columns, rows = min((p for p in choices if p[1] * self.h <= 4096),
                            key=lambda p: (p[0] * p[1] + abs(p[0] * self.w - p[1] * self.h) / 1300))
        atlas = Image.new("RGBA", (columns * self.w, rows * self.h))
        for index, image in enumerate(self.cels):
            atlas.paste(image, (index % columns * self.w, index // columns * self.h))
        meta["columns"], meta["rows"] = columns, rows
        meta["bounds"] = [[v + (self.x, self.y)[i % 2] for i, v in enumerate(image.getbbox())]
                          for image in self.cels]
        atlas.save(DESTINATION / f"{self.crew}.webp", "WEBP", quality=94, alpha_quality=100, method=6, exact=True)
        (DESTINATION / f"{self.crew}-clips.json").write_text(json.dumps(meta, indent=2) + "\n")
        (DESTINATION / f"{self.crew}-muzzles.json").write_text(json.dumps(self.pins, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous", type=Path, required=True)
    parser.add_argument("--crew", required=True)
    parser.add_argument("--slide", type=Path, required=True)
    parser.add_argument("--dark-slide", type=Path)
    parser.add_argument("--reverse-slide", type=Path)
    parser.add_argument("--stride", type=Path, nargs=4)
    args = parser.parse_args()
    atlas = Atlas(args.previous, args.crew)
    atlas.slide(args.slide)
    if args.dark_slide:
        atlas.swim_slide(args.dark_slide)
    if args.reverse_slide:
        atlas.reverse_slide(args.reverse_slide)
    if args.stride:
        atlas.stride(args.stride)
    atlas.write()
