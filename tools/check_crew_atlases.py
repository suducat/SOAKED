"""Validate shipped crew atlases and report exact distinct silhouettes by clip."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from statistics import median

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "assets/characters/review"
CEL = 256
DIRECTIONS = ("right", "left", "front", "back")
ARMS = ("manual", "electric", "charge", "bucket", "hose")
DIRECTIONAL = ("idle", "aim", "jog", "refill", "refillMoving", "reloadMoving", "skill", "stop")
PAIR = ("run", "slide", "turn")
THRESHOLDS = {"idle": 6, "aim": 4, "jog": 12, "run": 12, "slide": 6,
              "turn": 4, "stop": 4, "refill": 6, "refillMoving": 6, "reloadMoving": 6, "skill": 6}
REFLECT = {"right": "left", "left": "right", "front": "front", "back": "back"}


def audit():
    errors, notes, lines = [], [], ["# SOAKED! 2.1 角色图集覆盖",
        "", "每项列出解码后不同的全身画格数。括号为可水平镜像复用的画格数。"
        "未列出的方向没有专用资源，运行时会使用同一角色和装备的近似姿态。",
        "", "数字统计完全重复的画格。相似姿态、服装一致性和左右步态需要人工核查。"]
    for path in sorted(ART.glob("*-clips.json")):
        name = path.name.removesuffix("-clips.json")
        info = json.loads(path.read_text())
        pins = json.loads((ART / f"{name}-muzzles.json").read_text())
        atlas = Image.open(ART / f"{name}.webp").convert("RGBA")
        columns, rows = info["columns"], info["rows"]
        width, height = info.get("cellSize", [CEL, CEL])
        origin_x, origin_y = info.get("cellOrigin", [0, 0])
        if atlas.size != (width * columns, height * rows) or max(atlas.size) > 4096:
            errors.append(f"{name}: invalid dimensions {atlas.size}")
        if (rows - 1) * columns >= len(pins) or len(pins) > rows * columns:
            errors.append(f"{name}: inconsistent cell count")
        digests, sizes = [], []
        for index, pin in enumerate(pins):
            x, y = width * (index % columns), height * (index // columns)
            image = atlas.crop((x, y, x + width, y + height))
            bounds = image.getbbox()
            if not bounds:
                errors.append(f"{name}: empty sprite {index}")
            logical_bounds = [v + (origin_x if i % 2 == 0 else origin_y) for i, v in enumerate(bounds or ())]
            if index >= len(info.get("bounds", [])) or logical_bounds != info["bounds"][index]:
                errors.append(f"{name}: stale alpha bounds for cel {index}")
            if pin and (len(pin) != 2 or any(not 0 <= value < CEL for value in pin)):
                errors.append(f"{name}: invalid nozzle point {index}")
            digests.append(sha256(image.tobytes()).digest())
            sizes.append(bounds[3] - bounds[1] if bounds else 0)
        center = median(sizes)
        for index, height in enumerate(sizes):
            if height < center * 0.42 or height > center * 1.55:
                notes.append(f"{name} #{index}: atypical height {height}px (median {center}px)")
        for index, coordinates in info.get("grips", {}).items():
            if int(index) >= len(pins) or len(coordinates) != 4 or any(not 0 <= x < CEL for x in coordinates):
                errors.append(f"{name}: invalid hands {index}")
        lines.extend(["", f"## {name}", "",
                      f"{atlas.width} × {atlas.height}，{len(pins)} 张全身画格，{path.with_name(f'{name}.webp').stat().st_size // 1024} KiB。"])
        for weapon in ARMS:
            clips = info["clips"] if weapon == "manual" else info.get("equipment", {}).get(weapon)
            if not clips:
                errors.append(f"{name}: missing {weapon}")
                continue
            lines.extend(["", f"### {weapon}", "", "| 动作 | 方向与有效帧 |", "|---|---|"])
            for action in (*DIRECTIONAL, *PAIR, *clips.get("special", {})):
                entries = clips.get(action, clips.get("special", {}).get(action, {}))
                exact = {}
                for direction, clip in entries.items():
                    frames = clip["frames"]
                    if not frames or any(not 0 <= index < len(digests) for index in frames):
                        errors.append(f"{name}/{weapon}/{action}/{direction}: invalid frame indices")
                        continue
                    exact[direction] = len({digests[index] for index in frames})
                    if exact[direction] < len(frames):
                        notes.append(f"{name}/{weapon}/{action}/{direction}: repeated image")
                    if exact[direction] < THRESHOLDS.get(action, 1):
                        notes.append(f"{name}/{weapon}/{action}/{direction}: {exact[direction]} unique authored cels")
                directions = [f"{move}:{aim}" for move in DIRECTIONS for aim in DIRECTIONS] if action in PAIR else DIRECTIONS
                coverage = []
                for direction in directions:
                    mirror = ":".join(REFLECT[d] for d in direction.split(":"))
                    if direction in exact:
                        coverage.append(f"{direction} {exact[direction]}")
                    elif mirror in exact:
                        coverage.append(f"{direction} ({exact[mirror]})")
                contents = " · ".join(coverage) or "缺少专用画格"
                lines.append(f"| {action} | {contents} |")
            if weapon in ("electric", "charge"):
                for key in ("idle", "aim", "jog", "run", "slide", "refill", "refillMoving", "reloadMoving"):
                    for entry in clips.get(key, {}).values():
                        if any(str(i) not in info.get("grips", {}) for i in entry["frames"]):
                            errors.append(f"{name}/{weapon}/{key}: missing grip data")
    actor = (ROOT / "src/comic-actor.ts").read_text()
    if 'crewImage(' in actor or '/poses.webp' in actor:
        errors.append("Runtime actor references retired character art")
    lines.extend(["", "## 自动检查提示", ""])
    lines.extend(f"- {note}" for note in notes)
    return errors, notes, "\n".join(lines) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path)
    arguments = parser.parse_args()
    errors, notes, report = audit()
    if arguments.report:
        arguments.report.write_text(report)
    for error in errors:
        print(error)
    print(f"{len(errors)} structural errors, {len(notes)} visual review notes")
    raise SystemExit(bool(errors))
