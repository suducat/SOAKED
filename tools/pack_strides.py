"""Normalize the original layered cels and park stickers for the Three.js game."""
import argparse
import json
from pathlib import Path

from PIL import Image

CREW = ("finn", "pulse", "rush", "snowball", "steam")
# Join above the old foot anchor. Each costume has its own waist height.
WAIST = {"finn": 181, "pulse": 164, "rush": 157, "snowball": 170, "steam": 164}
HIP_WIDTH = {"finn": 43, "pulse": 53, "rush": 43, "snowball": 56, "steam": 56}
# Main/support pairs are painted fist centers, in coordinates of the 580 px review.
GRIPS = [
    [(75, 78, 103, 79), (201, 76, 229, 77), (337, 75, 355, 76)],
    [(76, 190, 105, 187), (201, 190, 226, 190), (346, 190, 358, 187)],
    [(79, 302, 105, 302), (210, 300, 231, 300), (349, 302, 356, 299)],
    [(78, 418, 107, 417), (203, 418, 232, 414), (347, 417, 355, 412)],
    [(74, 542, 107, 538), (204, 540, 229, 538), (350, 540, 359, 536)],
]
AXIS_GRIPS = [
    [(156, 139, 178, 154), (548, 143, 567, 117)],
    [(154, 111, 177, 129), (549, 119, 563, 103)],
    [(157, 114, 177, 137), (550, 104, 557, 91)],
    [(159, 119, 178, 139), (553, 109, 565, 85)],
    [(153, 102, 175, 126), (553, 77, 559, 55)],
]


def tiles(path, columns, rows):
    with Image.open(path) as sprite_sheet:
        image = sprite_sheet.convert("RGBA")
    for row in range(rows):
        for column in range(columns):
            x = round(image.width * column / columns)
            y = round(image.height * row / rows)
            crop = image.crop((
                x, y,
                round(image.width * (column + 1) / columns),
                round(image.height * (row + 1) / rows),
            ))
            alpha = crop.getchannel("A").point(lambda a: 1 if a > 126 else 0)
            bounds = alpha.getbbox()
            if not bounds:
                raise ValueError(f"Missing sprite at row {row} column {column} of {path}")
            # Ignore tiny detached ink specks so they cannot become the waist
            # seam or shift the template's normalization.
            occupied = [sum(alpha.crop((0, y, crop.width, y + 1)).tobytes())
                        for y in range(bounds[1], bounds[3])]
            rows_of_ink = [bounds[1] + i for i, count in enumerate(occupied)
                           if count >= max(4, max(occupied) * 0.06)]
            if rows_of_ink:
                runs = [[rows_of_ink[0]]]
                for line in rows_of_ink[1:]:
                    if line - runs[-1][-1] > 3:
                        runs.append([])
                    runs[-1].append(line)
                core = max(runs, key=lambda lines: sum(occupied[y - bounds[1]] for y in lines))
                solid = alpha.crop((0, core[0], crop.width, core[-1] + 1)).getbbox()
                bounds = (solid[0], core[0], solid[2], core[-1] + 1)
            yield crop.crop(bounds), (x + bounds[0], y + bounds[1])


def waist_center(cel, top):
    """Use the middle of the laced waist, excluding arms, hems and boots."""
    alpha = cel.getchannel("A")
    first = min(cel.height - 1, max(1, round(cel.height * 0.07)))
    row = first if top else cel.height - 1 - first
    samples = [x for x in range(cel.width) if alpha.getpixel((x, row)) > 130]
    return (samples[0] + samples[-1]) / 2 if samples else cel.width / 2


def fit(cel, height):
    width = min(222, round(cel.width * height / cel.height))
    return cel.resize((width, height), Image.Resampling.LANCZOS)


def seated_hips(cel, width):
    """Align the costume through the waist before the legs separate."""
    height = cel.height
    alpha = cel.getchannel("A")
    baseline = min(height - 1, 6)
    span = alpha.crop((0, baseline, cel.width, baseline + 1)).getbbox()
    scale = width / (span[2] - span[0]) if span else 1
    scale = max(.76, min(1.23, scale))
    result = Image.new("RGBA", (246, height))
    center = waist_center(cel, True)
    for y in range(height):
        weight = max(0, 1 - y / 24) ** 2
        row = cel.crop((0, y, cel.width, y + 1))
        fitted = round(cel.width * (1 + (scale - 1) * weight))
        row = row.resize((fitted, 1), Image.Resampling.BICUBIC)
        result.paste(row, (max(0, round(123 - center * fitted / cel.width)), y))
    return result


def rounded_hem(cel):
    """Remove the solid horizontal outline at the crop under the costume."""
    top = cel.height - 5
    faded = cel.copy()
    lower = faded.crop((0, top, cel.width, cel.height))
    alpha = lower.getchannel("A")
    for y in range(lower.height):
        opacity = (lower.height - y) / (lower.height + 1)
        row = alpha.crop((0, y, alpha.width, y + 1)).point(lambda a: round(a * opacity))
        alpha.paste(row, (0, y))
    lower.putalpha(alpha)
    faded.paste(lower, (0, top))
    return faded


def keep_on_ink(cel, x, y):
    alpha = cel.getchannel("A")
    return min(
        ((u, v) for v in range(cel.height) for u in range(cel.width)
         if alpha.getpixel((u, v)) > 155),
        key=lambda point: (point[0] - x) ** 2 + (point[1] - y) ** 2,
    )


def stamp(atlas, cel, index, x, y):
    assert 0 <= x <= 256 - cel.width and 0 <= y <= 256 - cel.height, index
    atlas.alpha_composite(cel, (index % 8 * 256 + x, index // 8 * 256 + y))


def pack(root, source):
    art = root / "assets/characters"
    poses = list(tiles(source / "aim.png", 3, 5))
    axes = list(tiles(source / "axis.png", 2, 5))
    rest = list(tiles(source / "stand.png", 3, 5))
    with Image.open(source / "axis.png") as image:
        axis_height = image.height
    settings = {}
    for row, name in enumerate(CREW):
        join = WAIST[name]
        atlas = Image.new("RGBA", (2048, 1024))
        contacts = list(tiles(source / f"{name}-legs.png", 4, 3))
        intermediate = source / f"{name}-between.png"
        strips = (contacts, list(tiles(intermediate, 4, 3))) if intermediate.exists() else (contacts,)
        steps = 4 * len(strips)
        for index, cels in enumerate(zip(*strips)):
            direction, contact = divmod(index, 4)
            for offset, (cel, _) in enumerate(cels):
                lift = ((0, 1), (3, 6), (0, 1), (3, 6))[contact][offset]
                fitted = fit(cel, 232 - lift - (join - 9))
                fitted = seated_hips(fitted, HIP_WIDTH[name])
                stamp(atlas, fitted, direction * steps + contact * len(strips) + offset, 5, join - 9)
        aim = []
        for direction in range(3):
            if direction == 1:
                cel, (sx, sy) = poses[row * 3 + direction]
                points = [v * 1536 / 580 for v in GRIPS[row][direction]]
            else:
                index = direction // 2
                cel, (sx, sy) = axes[row * 2 + index]
                row_start = round(row * axis_height / 5)
                factor = (round((row + 1) * axis_height / 5) - row_start) / 200
                points = [v * factor + (row_start if i % 2 else 0)
                          for i, v in enumerate(AXIS_GRIPS[row][index])]
            fitted = fit(cel, join - 51)
            x, y = round(128 - waist_center(fitted, False)), join - fitted.height
            stamp(atlas, rounded_hem(fitted), 24 + direction, x, y)
            hands = []
            for i in (0, 2):
                u, v = keep_on_ink(
                    fitted, (points[i] - sx) * fitted.width / cel.width,
                    (points[i + 1] - sy) * fitted.height / cel.height,
                )
                hands.append([x + u, y + v, 8 if name != "finn" else 7, 8])
            aim.append(dict(pivot=[128, 232], main=hands[0], support=hands[1],
                            head=[128, 83], chest=[128, join - 33],
                            pack=[x + round(fitted.width * 0.29), y + round(fitted.height * .50)],
                            grip=True, carry=False))
        for direction in range(3):
            cel, _ = rest[row * 3 + direction]
            fitted = seated_hips(fit(cel, 232 - (join - 9)), HIP_WIDTH[name])
            stamp(atlas, fitted, 27 + direction, 5, join - 9)
        atlas.save(art / name / "stride.webp", quality=92, method=5)
        settings[name] = dict(join=join, steps=steps, aim=aim)
    (art / "strides.json").write_text(json.dumps(settings, indent=2) + "\n")

    park = root / "assets/park"
    park.mkdir(exist_ok=True)
    for name, (cel, _) in zip(("apricot", "mint", "sign", "planter"), tiles(source / "park.png", 2, 2)):
        cel.thumbnail((384, 384), Image.Resampling.LANCZOS)
        cel.save(park / (name + ".webp"), quality=91, method=5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("masters", type=Path)
    args = parser.parse_args()
    pack(Path(__file__).resolve().parents[1], args.masters)
