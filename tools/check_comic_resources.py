"""Check visible cel bounds and hand anchors, using runtime frame metadata."""
import json
from pathlib import Path

from PIL import Image

root = Path("assets/characters")
crew = json.loads((root/"animation.json").read_text())
strides = json.loads((root/"strides.json").read_text())
for name, actor in crew.items():
    with Image.open(root/name/"poses.webp") as atlas:
        assert atlas.mode == "RGBA" and atlas.size == (1024, 1792 if name == "finn" else 1536), (name, atlas.size)
        alpha = atlas.getchannel("A")
        assert len(actor["frames"]) == 24
        for i, frame in enumerate(actor["frames"]):
            col,row = i%4, i//4
            cel = alpha.crop((col*256,row*256,(col+1)*256,(row+1)*256))
            bounds = cel.getbbox()
            assert bounds and bounds[3] == frame["pivot"][1] and 36 < bounds[3]-bounds[1] <= 235, (name,i,bounds)
            for key in ("pivot","main","support","head","pack","chest"):
                assert all(0 <= v < 256 for v in frame[key][:2]), (name,i,key)
            if frame["grip"]:
                assert cel.getpixel(tuple(frame["main"][:2])) >= 120, (name,i,"main")
        for clip, sequence in actor["clips"].items():
            boundaries = [item["until"] for item in sequence]
            assert boundaries == sorted(set(boundaries)), (name,clip)
            assert all(0 <= item["frame"] < 24 for item in sequence), (name,clip)
    print(f"{name}: 24 cel slots and grip pins verified")
    rig = strides[name]
    with Image.open(root/name/"stride.webp") as atlas:
        assert atlas.mode == "RGBA" and atlas.size == (2048, 1280), name

        def cel(i):
            col, row = i % 8, i // 8
            return atlas.crop((col * 256, row * 256, (col + 1) * 256, (row + 1) * 256))

        for direction in range(3):
            seen = set()
            for phase in range(rig["steps"]):
                tile = cel(direction * rig["steps"] + phase)
                bounds = tile.getchannel("A").point(lambda a: 255 if a > 128 else 0).getbbox()
                assert bounds and rig["join"] - 11 <= bounds[1] < rig["join"], (name, direction, phase)
                foot = rig["aim"][direction]["pivot"][1]
                assert foot - 13 < bounds[3] <= foot and 1 < bounds[0] < bounds[2] < 255, (name, bounds)
                seen.add(tile.tobytes())
            assert len(seen) == rig["steps"], (name, direction, "duplicate drawn frames")
            upper = cel(24 + direction).getchannel("A")
            for key in ("main", "support"):
                pin = rig["aim"][direction][key]
                assert upper.getpixel(tuple(pin[:2])) >= 145, (name, direction, key)
    print(f"{name}: 3 x {rig['steps']} distinct gait cels and three two-hand aim cels verified")

with Image.open(root.parent / "effects/bucket-flipbook.webp") as atlas:
    assert atlas.mode == "RGBA" and atlas.size == (1024, 512)
    frames = set()
    for index in range(8):
        x, y = index % 4 * 256, index // 4 * 256
        cel = atlas.crop((x, y, x + 256, y + 256))
        bounds = cel.getchannel("A").getbbox()
        assert bounds and 1 < bounds[0] < bounds[2] < 255 and 210 <= bounds[3] <= 226
        frames.add(cel.tobytes())
    assert len(frames) == 8
    print("bucket: eight distinct illustrated cels")
