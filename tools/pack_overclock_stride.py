"""Assemble additional weapon strides from the shipped Overclock drawings."""
from argparse import ArgumentParser
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy import ndimage

from pack_slide_update import Atlas, DESTINATION, clip, side

# Upper cel, lower cel, waist line in each cel, and x alignment in atlas pixels.
FORWARD = [(23, 74, 133, 130, 4), (24, 76, 134, 128, -14),
           (25, 78, 133, 130, -7), (26, 80, 134, 128, -13)]
REVERSE = [(37, 74, 133, 130, 0), (38, 76, 133, 128, 16),
           (39, 78, 133, 130, -2), (40, 80, 133, 128, 13)]
BUCKET = [(30, 74, 134, 131, 0), (31, 76, 134, 129, -13),
          (32, 78, 134, 131, -5), (33, 80, 134, 129, -11)]


def splice(atlas, upper, lower, seam, cut, shift, backwards, bucket):
    torso = atlas.cels[upper]
    legs = atlas.cels[lower].copy()
    if lower in (76, 80):
        # The trailing hand belongs to the running torso, not the legs.
        ImageDraw.Draw(legs).polygon(
            [(0, 0), (114, 0), (112, 125), (111, 141), (105, 147), (0, 147)],
            fill=(0, 0, 0, 0),
        )
    if backwards:
        legs = ImageOps.mirror(legs)
    w, h = torso.size
    overlap = 4
    drawing = legs.crop((0, cut - overlap, w, h)).resize(
        (w, h - seam + overlap), Image.Resampling.LANCZOS)
    lower_layer = Image.new("RGBA", (w, h))
    lower_layer.paste(drawing, (shift, seam - overlap))
    mask = Image.new("L", (w, h))
    brush = ImageDraw.Draw(mask)
    for y in range(seam - overlap, seam + overlap + 1):
        brush.line((0, y, w - 1, y), fill=round(255 * (y - seam + overlap) / (2 * overlap)))
    brush.rectangle((0, seam + overlap + 1, w - 1, h - 1), fill=255)
    if bucket:
        # Keep the bottom lip of the bucket and the hand carrying it.
        brush.polygon([(147, seam - 5), (204, seam - 5), (201, 137),
                       (188, 141), (164, 139), (149, 137)], fill=0)
    pixels = np.array(Image.composite(lower_layer, torso, mask))
    labels, _ = ndimage.label(pixels[:, :, 3] > 72)
    counts = np.bincount(labels.ravel())
    dust = (labels != 0) & (counts[labels] < 110)
    pixels[ndimage.binary_dilation(dust), 3] = 0
    return Image.fromarray(pixels)


def stride(atlas, drawings, backwards=False, bucket=False):
    sequence = []
    for upper, lower, seam, cut, shift in drawings:
        frame = len(atlas.cels)
        atlas.cels.append(splice(atlas, upper, lower, seam, cut, shift, backwards, bucket))
        atlas.pins.append(atlas.pins[upper])
        for key in ("grips", "watches"):
            points = atlas.meta.get(key, {})
            if str(upper) in points:
                points[str(frame)] = points[str(upper)]
        sequence.extend([upper, frame])
    return sequence


def pack(source):
    atlas = Atlas(source, "overclock")
    gear = atlas.meta["equipment"]
    if len(atlas.meta["clips"]["run"]["right:right"]["frames"]) != 4:
        raise ValueError("Use the review atlas before assembly to avoid duplicating the gait")
    forward = stride(atlas, FORWARD)
    backward_aim = stride(atlas, REVERSE, backwards=True)
    carrying = stride(atlas, BUCKET, bucket=True)
    for entry in [atlas.meta["clips"], gear["electric"], gear["charge"], gear["hose"]]:
        entry["run"]["right:right"] = clip(*forward)
        entry["run"]["right:left"] = clip(*backward_aim)

    bucket = gear["bucket"]
    towards, away = range(124, 128), range(128, 132)
    bucket["idle"] = side(122, 123, 120, 123)
    bucket["jog"] = {**side(*carrying), "front": clip(*towards), "back": clip(*away)}
    bucket["run"]["right:right"] = clip(*carrying)
    bucket["verticalRun"] = {"front": clip(*towards), "back": clip(*away)}
    bucket["start"] = {**side(122, 30, carrying[1]), "front": clip(124, 125), "back": clip(128, 129)}
    bucket["stop"]["right"] = clip(33, 30, 122)
    atlas.write()


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help=f"Unmodified review directory (output: {DESTINATION})")
    pack(parser.parse_args().source)
