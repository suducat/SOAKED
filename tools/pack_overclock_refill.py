"""Add dedicated still and vertical refill drawings to Overclock's atlas."""
from argparse import ArgumentParser
from pathlib import Path

from PIL import Image

from pack_slide_update import Atlas, clip, extract, side


def pack(previous, reservoir, bucket):
    atlas = Atlas(previous, "overclock")
    for path, use_bucket in [(reservoir, False), (bucket, True)]:
        board = Image.open(path)
        poses = [[atlas.place(extract(board, 4, 3, col, row), atlas.height, athletic=False)
                  for col in range(4 if row or use_bucket else 3)] for row in range(3)]
        for weapon, spec in [("manual", atlas.meta["clips"]), *atlas.meta["equipment"].items()]:
            if (weapon == "bucket") != use_bucket:
                continue
            spec["refill"] = side(*poses[0])
            spec["refillMoving"]["front"] = clip(*poses[1])
            spec["refillMoving"]["back"] = clip(*poses[2])
            if use_bucket:
                # Carry poses cover the stepping sequence while the bucket stays held.
                spec["refillMoving"]["right"] = spec["jog"]["right"].copy()
        atlas.meta.setdefault("stowed", []).extend(n for row in poses for n in row)
    atlas.write()


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("reservoir", type=Path)
    parser.add_argument("bucket", type=Path)
    args = parser.parse_args()
    pack(args.previous, args.reservoir, args.bucket)
