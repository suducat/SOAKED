"""Replace Overclock's armed vertical gait with two 4 × 2 pose boards."""
from argparse import ArgumentParser
from copy import deepcopy
from pathlib import Path

import numpy as np
from PIL import Image

from pack_slide_update import Atlas, clip, extract


def nozzle(image, back):
    rgba = np.asarray(image).astype(int)
    red, green, blue, alpha = rgba.transpose(2, 0, 1)
    height, width = red.shape
    y, x = np.indices(red.shape)
    if back:
        # The back-facing nozzle is grouped near the shoulder, at the right edge.
        mask = (x > width * .78) & (y > height * .19) & (y < height * .35) & (alpha > 180)
    else:
        mask = (x > width * .46) & (x < width * .86) & (y > height * .28) & (y < height * .53)
        mask &= (blue > red + 40) & (green > red + 35) & (alpha > 180)
    rows, cols = np.where(mask)
    return [float(np.median(cols)) / width, float(np.median(rows)) / height] if len(rows) else [.70, .36]


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("previous_atlases", type=Path)
    parser.add_argument("front", type=Path)
    parser.add_argument("back", type=Path)
    args = parser.parse_args()
    atlas = Atlas(args.previous_atlases, "overclock")
    # The inserted unarmed cels were drawn with the ponytail on the opposite side.
    for index in (92, 94, 96, 98):
        atlas.cels[index] = atlas.cels[index].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    directions = {}
    for direction, source, sequence in (
        ("front", args.front, [0, 1, 2, 6, 4, 5, 3, 7]),
        ("back", args.back, [0, 1, 2, 3, 4, 5, 6, 7]),
    ):
        board = Image.open(source)
        frames = []
        for i in sequence:
            image = extract(board, 4, 2, i % 4, i // 4)
            frames.append(atlas.place(image, atlas.height, lip=nozzle(image, direction == "back"), athletic=False))
        directions[direction] = clip(*frames)

    for key, entry in [("manual", atlas.meta["clips"]), *atlas.meta["equipment"].items()]:
        if key == "bucket":
            continue
        entry["verticalRun"] = deepcopy(directions)
        for direction, walking in (("front", [12, 13, 92, 14, 15, 94]), ("back", [16, 17, 96, 18, 19, 98])):
            entry["jog"][direction] = clip(*walking)
            idle = atlas.meta["clips"]["idle"][direction]["frames"][0]
            entry["start"][direction] = clip(idle, *walking[:2])
            entry["run"].pop(f"{direction}:{direction}")
        # Old inserted cels alternate between empty-handed and armed poses.
        entry["run"]["right:right"] = clip(24, 25, 26, 27)
        entry["run"]["right:left"] = clip(38, 39, 40, 41)
    atlas.write()


if __name__ == "__main__":
    main()
