"""Validate shipped crew atlases and report exact distinct silhouettes by clip."""
import argparse
from hashlib import sha256
import json
import subprocess
from itertools import combinations
from pathlib import Path
from statistics import median

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "assets/characters/review"
CEL = 256
DIRECTIONS = ("right", "left", "front", "back")
ARMS = ("manual", "electric", "charge", "bucket", "hose")
DIRECTIONAL = ("idle", "aim", "jog", "verticalRun", "start", "refill", "refillMoving", "reloadMoving", "pourMoving", "pourSlide", "skill", "stop")
PAIR = ("run", "slide", "slideAim", "slideAimExit", "pourSlideAim", "turn")
THRESHOLDS = {"idle": 6, "aim": 4, "jog": 12, "run": 12, "slide": 6,
              "turn": 4, "stop": 4, "refill": 6, "refillMoving": 6, "reloadMoving": 6, "skill": 6}
REFLECT = {"right": "left", "left": "right", "front": "front", "back": "back"}


def index_refs(obj, prefix=""):
    for key, value in obj.items():
        if key == "frames":
            yield prefix.lstrip("."), value
        elif isinstance(value, dict):
            yield from index_refs(value, prefix + "." + key)


def signature(image):
    # Compare normalized silhouettes and painted regions. This is a review
    # cue rather than declaring mirrored or neighboring gait drawings invalid.
    backdrop = Image.new("RGBA", image.size, "#16334d")
    backdrop.alpha_composite(image)
    return tuple(backdrop.convert("RGB").resize((12, 12), Image.Resampling.BOX).getdata())


def audit(actual=None):
    reachability = json.loads(subprocess.check_output(
        ["node", "--disable-warning=ExperimentalWarning", "--experimental-strip-types", str(ROOT / "tools/trace_crew_clips.mjs")],
        cwd=ROOT, text=True))
    actual = actual or {}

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
        small_width, small_height = (width + 1) // 2, (height + 1) // 2
        with Image.open(ART / f"{name}-startup.webp") as startup:
            if startup.size != (columns * small_width, rows * small_height):
                errors.append(f"{name}: invalid startup atlas dimensions {startup.size}")
            alpha = startup.getchannel("A")
            for index in range(len(pins)):
                x, y = small_width * (index % columns), small_height * (index // columns)
                if not alpha.crop((x, y, x + small_width, y + small_height)).getbbox():
                    errors.append(f"{name}: empty startup sprite {index}")
        if (rows - 1) * columns >= len(pins) or len(pins) > rows * columns:
            errors.append(f"{name}: inconsistent cell count")
        digests, sizes, signs = [], [], []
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
            signs.append(signature(image))
            digests.append(sha256(image.tobytes()).digest())
            sizes.append(bounds[3] - bounds[1] if bounds else 0)
        center = median(sizes)
        for index, height in enumerate(sizes):
            if height < center * 0.42 or height > center * 1.55:
                notes.append(f"{name} #{index}: atypical height {height}px (median {center}px)")
        for index, coordinates in info.get("grips", {}).items():
            if int(index) >= len(pins) or len(coordinates) != 4 or any(not 0 <= x < CEL for x in coordinates):
                errors.append(f"{name}: invalid hands {index}")
        for index, coordinates in info.get("watches", {}).items():
            if int(index) >= len(pins) or len(coordinates) != 2 or any(not 0 <= x < CEL for x in coordinates):
                errors.append(f"{name}: invalid watch {index}")
        lines.extend(["", f"## {name}", "",
                      f"{atlas.width} × {atlas.height}，{len(pins)} 张全身画格，{path.with_name(f'{name}.webp').stat().st_size // 1024} KiB。"])
        refs = {i for _, indices in index_refs(info["clips"]) for i in indices}
        refs.update(i for _, indices in index_refs(info.get("equipment", {})) for i in indices)
        reachable = {i for choice in reachability[name] if "result" in choice for i in choice["result"]["indices"]}
        observed = set(actual.get(name, []))
        unreferenced = sorted(set(range(len(pins))) - refs)
        unreachable = sorted(refs - reachable)
        unseen = sorted(reachable - observed)
        duplicates = [(i, j) for i, j in combinations(range(len(pins)), 2) if digests[i] == digests[j]]
        near = []
        pairs = {(min(a, b), max(a, b)) for _, frames in index_refs(info) for a, b in zip(frames, frames[1:]) if a != b}
        for i, j in sorted(pairs):
            if (i, j) in duplicates:
                continue
            mean_delta = sum(abs(a-b) for lhs, rhs in zip(signs[i], signs[j]) for a,b in zip(lhs,rhs)) / 432
            if mean_delta <= 2.4:
                near.append((i, j))
        lines.extend([
            f"- 有效 {len(pins)} · 引用 {len(refs)} · 选择器可达 {len(reachable)} · 本次实际观察 {len(observed)}。",
            f"- 未引用 {unreferenced}。可达性枚举未选中 {unreachable}，见下方片段分析。",
            f"- 可达、这次未观察 {unseen}。可能是本次输入未覆盖，或渲染采样跳帧。",
            f"- 像素完全相同 {duplicates}。相邻绘画近似 {near}，仅供人工复核。",
            "",
        ])
        for set_name, clips in [("crew", info["clips"]), *info.get("equipment", {}).items()]:
            picked = {choice["result"]["name"] for choice in reachability[name]
                      if choice["set"] in (set_name, "manual" if set_name == "crew" else set_name) and "result" in choice}
            unreachable_clips = [key for key, _ in index_refs(clips) if key not in picked]
            if unreachable_clips:
                lines.append(f"- {set_name} 未选中片段 {', '.join(unreachable_clips)}。优先级、共用动作覆盖或仅通过预览触发。")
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
                for key in ("idle", "aim", "jog", "run", "slide", "slideAim", "slideAimExit", "refill", "refillMoving", "reloadMoving"):
                    for entry in clips.get(key, {}).values():
                        if any(str(i) not in info.get("grips", {}) and not pins[i] and i not in info.get("stowed", []) for i in entry["frames"]):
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
    parser.add_argument("--observed", type=Path, help="JSON mapping of character IDs to actual displayed indices")
    arguments = parser.parse_args()
    actual = json.loads(arguments.observed.read_text()) if arguments.observed else None
    errors, notes, report = audit(actual)
    if arguments.report:
        arguments.report.write_text(report)
    for error in errors:
        print(error)
    print(f"{len(errors)} structural errors, {len(notes)} visual review notes")
    raise SystemExit(bool(errors))
