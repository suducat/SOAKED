"""Pack Overclock's four reference-matched 4 × 4 pose boards in argument order."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "assets/characters/review"
GRID = (8, 8)
CELL = (252, 242)
ORIGIN = (2, 1)
GROUND = 234
# Pelvis / center-of-support x for each row in the original reference boards.
PIVOTS = [
    [168, 463, 777, 1105, 160, 458, 770, 1080, 152, 464, 760, 1092, 164, 458, 774, 1082],
    [159, 465, 788, 1094, 157, 468, 790, 1093, 152, 463, 781, 1103, 151, 458, 783, 1092],
    [157, 460, 777, 1086, 158, 462, 780, 1095, 156, 458, 772, 1091, 153, 456, 770, 1090],
    [147, 460, 791, 1102, 151, 465, 787, 1096, 150, 465, 785, 1099, 165, 471, 778, 1095],
]
# Main grip, support grip, and bucket rim, in art-source pixels.
HANDS = {
    32: [227, 134, 250, 122], 33: [523, 135, 545, 121],
    34: [854, 136, 874, 122], 35: [1166, 133, 1186, 121],
    36: [203, 425, 239, 412], 37: [483, 503, 517, 493],
    38: [813, 445, 844, 425], 39: [1096, 441, 1158, 429],
    48: [74, 143, 61, 111], 49: [398, 142, 375, 110],
    50: [719, 140, 691, 107], 51: [1034, 136, 1006, 104],
    52: [145, 438, 150, 414], 53: [463, 437, 462, 415],
    54: [775, 439, 777, 416], 55: [1087, 438, 1088, 416],
    56: [216, 722, 232, 710], 57: [524, 724, 545, 709],
    58: [840, 723, 859, 707], 59: [1150, 724, 1174, 709],
    60: [215, 1100, 240, 1129], 61: [505, 1100, 531, 1138],
    62: [846, 1091, 853, 1063], 63: [1156, 1089, 1174, 1058],
}
OUTLETS = {
    10: [863, 706], 11: [1182, 767], 13: [565, 1054],
    28: [271, 1069], 29: [581, 1055], 30: [894, 1061], 31: [1208, 1049],
    40: [228, 747], 41: [536, 733], 42: [853, 746], 43: [1154, 741],
    44: [269, 1005], 45: [571, 1045], 46: [845, 1091], 47: [1166, 1179],
    52: [149, 418], 53: [462, 418], 54: [775, 418], 55: [1089, 417],
    56: [240, 708], 57: [551, 708], 58: [865, 708], 59: [1180, 707],
}
# Slides and surrender keep their drawn crouched height.
LOW = {8, 9, 11, 15, 24, 25, 37, 46, 47}


def chroma(tile):
    rgba = np.asarray(tile.convert("RGBA")).copy()
    rgb = rgba[:, :, :3].astype(np.int16)
    green = rgb[:, :, 1] - np.maximum(rgb[:, :, 0], rgb[:, :, 2])
    rgba[:, :, 3] = (np.clip((104 - green) / 72, 0, 1) * 255).astype(np.uint8)
    spill = (rgba[:, :, 3] > 0) & (green > 25)
    rgba[:, :, 1][spill] = np.maximum(rgb[:, :, 0], rgb[:, :, 2])[spill]
    rgba[rgba[:, :, 3] == 0, :3] = 0
    return Image.fromarray(rgba)


def pose_board(path, board, sheets, bounds, grips, pins):
    source = Image.open(path)
    for cell in range(16):
        x, y = cell % 4, cell // 4
        x1, x2 = round(x * source.width / 4), round((x + 1) * source.width / 4)
        y1, y2 = round(y * source.height / 4), round((y + 1) * source.height / 4)
        tile = chroma(source.crop((x1, y1, x2, y2)))
        left, top, right, bottom = tile.getbbox()
        image = tile.crop((left, top, right, bottom))
        index = board * 16 + cell
        height = min(215, image.height) if index not in LOW else round(image.height * .76)
        scale = min(height / image.height, 232 / image.width)
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
        pivot = PIVOTS[board][cell] - x1 - left if board < len(PIVOTS) else (right - left) / 2
        ox = max(7, min(round(128 - pivot * scale), 247 - image.width))
        oy = GROUND - image.height
        def local(points):
            return [round((n - (x1 + left if k % 2 == 0 else y1 + top)) * scale + (ox if k % 2 == 0 else oy)) for k, n in enumerate(points)]
        if index in HANDS:
            grips[str(index)] = local(HANDS[index])
        pins.append(local(OUTLETS[index]) if index in OUTLETS else None)
        canvas = Image.new("RGBA", CELL)
        canvas.paste(image, (ox - ORIGIN[0], oy - ORIGIN[1]))
        bounds.append([v + ORIGIN[i % 2] for i, v in enumerate(canvas.getbbox())])
        sheets.append(canvas)


def clip(*frames):
    return {"frames": frames}


def side(*frames):
    return {"right": clip(*frames)}


def create_clips():
    natural = {
        "idle": {**side(36), "front": clip(1), "back": clip(2)},
        "aim": side(10),
        "jog": {**side(4, 5, 6, 7), "front": clip(16, 17, 18, 19), "back": clip(20, 21, 22, 23)},
        "run": {"right:right": clip(28, 29, 30, 31), "right:left": clip(48, 49, 50, 51),
                "front:front": clip(52, 53, 54, 55), "back:back": clip(56, 57, 58, 59)},
        "turn": {"right:left": clip(3, 25, 1, 4)},
        "slide": {"right:right": clip(11, 37, 11), "right:left": {"frames": [37, 11], "mirror": True},
                  "front:front": clip(8, 9, 24), "back:back": clip(9, 8, 24)},
        "start": side(3, 26, 4),
        "stop": side(7, 3, 0),
        "refill": side(12, 60, 61),
        "refillMoving": side(60, 61),
        "reloadMoving": side(62, 63),
        "skill": side(0, 14, 3),
        "special": {
            "surrender": side(3, 8, 24, 15),
            "return": side(15, 25, 26, 0),
            "entrance": side(26, 27, 0),
            "victory": side(0, 27),
            "celebrate": side(26, 27, 0),
            "passive": side(0, 14),
            "hit": side(3, 0),
            "reload": side(13, 62, 63),
        },
    }
    gear = {**natural,
        "idle": {**side(36), "front": clip(1), "back": clip(2)},
        "aim": side(36),
        "jog": {**natural["jog"], **side(32, 33, 34, 35)},
        "run": {**natural["run"], "right:right": clip(32, 33, 34, 35)},
        "slide": {"right:right": clip(37, 11, 24), "right:left": {"frames": [11, 37, 24], "mirror": True}},
        "refill": side(38, 39),
        "refillMoving": side(38, 34, 39, 35),
        "reloadMoving": side(39, 38),
        "special": {**natural["special"], "reload": side(39, 38, 36)},
    }
    bucket = {**natural,
        "idle": side(40),
        "aim": side(44),
        "jog": side(40, 41, 42, 43),
        "run": {"right:right": clip(40, 41, 42, 43)},
        "start": side(40, 41, 42),
        "stop": side(43, 42, 40),
        "slide": {"right:right": clip(46)},
        "turn": {"right:left": clip(43, 41, 42)},
        "refill": side(47),
        "refillMoving": side(43, 47, 41),
        "reloadMoving": side(47, 40),
        "pourMoving": side(41, 45, 43),
        "pourSlide": side(46),
        "special": {**natural["special"], "pour": side(40, 44, 40), "reload": side(47, 40)},
    }
    hose = {**natural, "aim": side(36), "idle": side(36), "run": {"right:right": clip(32, 33, 34, 35)}}
    return natural, {"electric": gear, "charge": gear, "bucket": bucket, "hose": hose}


def pack(paths):
    sheets, bounds, pins, grips = [], [], [], {}
    cols, rows = GRID
    for board, src in enumerate(paths):
        pose_board(src, board, sheets, bounds, grips, pins)
    atlas = Image.new("RGBA", (cols * CELL[0], rows * CELL[1]))
    for i, drawing in enumerate(sheets):
        atlas.paste(drawing, (CELL[0] * (i % cols), CELL[1] * (i // cols)))
    atlas.save(ART / "overclock.webp", "WEBP", quality=93, alpha_quality=100, method=6, exact=True)
    clips, equipment = create_clips()
    data = {"columns": cols, "rows": rows, "cellSize": CELL, "cellOrigin": ORIGIN,
            "stowed": [1, 2, 16, 17, 18, 19, 20, 21, 22, 23, 24],
            "bounds": bounds, "grips": grips, "clips": clips, "equipment": equipment}
    (ART / "overclock-clips.json").write_text(json.dumps(data, indent=2) + "\n")
    (ART / "overclock-muzzles.json").write_text(json.dumps(pins) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("boards", type=Path, nargs=4)
    pack(parser.parse_args().boards)
