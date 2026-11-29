"""Pack the illustrated loadout art, Shadow cels and their two-hand anchors."""
import argparse
import json
from pathlib import Path

from PIL import Image

from pack_strides import fit, keep_on_ink, rounded_hem, seated_hips, stamp, tiles


def write(image, path, quality=92):
    image.save(path, quality=quality, method=6)


def thumb(cel, path, size):
    copy = cel.copy()
    copy.thumbnail(size, Image.Resampling.LANCZOS)
    write(copy, path)


def pack(root, source):
    characters = root / "assets/characters"
    dest = characters / "shadow"
    dest.mkdir(exist_ok=True)
    effects = root / "assets/effects"
    cels = [cel for cel, _ in tiles(source / "shadow.png", 4, 4)]
    grips = [cel for cel, _ in tiles(source / "grips.png", 3, 1)]
    parts = [cel for cel, _ in tiles(source / "legs.png", 4, 3)]
    motions = (0, 2, 1, 3, 4, 5, 6, 7, 6, 10, 11, 12, 4, 6, 4, 6, 13, 13, 14, 8, 1, 9, 9, 15)
    atlas = Image.new("RGBA", (1024, 1536))
    frames = []
    for i, index in enumerate(motions):
        cel = fit(cels[index], (126 if i == 3 else 95 if i == 9 else 192))
        x, y = (256 - cel.width) // 2, 232 - cel.height
        if i in (4, 6, 8, 12, 14):
            y -= 2
        atlas.alpha_composite(cel, (i % 4 * 256 + x, i // 4 * 256 + y))
        frames.append({
            "pivot": [128, y + cel.height], "main": [128, 138, 8, 8],
            "support": [145, 135, 8, 8], "pack": [103, 119], "head": [133, 82],
            "chest": [128, 142], "skill": [128, 123], "grip": False, "carry": False,
        })
    write(atlas, dest / "poses.webp")
    thumb(cels[0], dest / "portrait.webp", (360, 420))
    thumb(cels[12], dest / "skill.webp", (360, 420))
    thumb(cels[15], dest / "victory.webp", (360, 420))
    head = cels[0].crop((0, 0, cels[0].width, round(cels[0].height * .53)))
    thumb(head, dest / "head.webp", (160, 160))
    thumb(cels[13], effects / "shadow-wake.webp", (320, 360))

    join = 168
    strides = Image.new("RGBA", (2048, 1280))
    aim = []
    order = [(0, 0), (2, 1), (1, 2)]
    # Pin the rear and profile to the visible leading sleeve and glove.
    # Cel-space coordinates preserve the original compact projection.
    gloves = [((151, 163), (172, 152)), ((166, 122), (193, 118)),
              ((150, 132), (166, 112))]
    for direction, (standing, grip) in enumerate(order):
        for phase in range(4):
            legs = fit(parts[direction * 4 + phase], 232 - (join - 9) - (phase % 2) * 4)
            stamp(strides, seated_hips(legs, 54), direction * 4 + phase, 5, join - 9)
        cel = grips[grip]
        # Front and rear art share the same waist height as the side grip.
        # Crop without recentering its cape or arms relative to the waist.
        crop = cel.crop((0, 0, cel.width, round(cel.height * 0.69)))
        body = fit(crop, 125)
        x, y = (256 - body.width) // 2, join - body.height
        stamp(strides, rounded_hem(body), 24 + direction, x, y)
        hands = []
        for u, v in gloves[direction]:
            px, py = keep_on_ink(body, u - x, v - y)
            hands.append([x + px, y + py, 8, 8])
        aim.append(dict(pivot=[128, 232], main=hands[0], support=hands[1],
                        head=[132, 83], chest=[128, 141], pack=[98, 113], grip=True, carry=False))
        standing_art = cels[standing]
        pants = standing_art.crop((0, round(standing_art.height * .71),
                                   standing_art.width, standing_art.height))
        pants = pants.crop(pants.getchannel("A").getbbox())
        stamp(strides, seated_hips(fit(pants, 232 - (join - 9)), 54), 27 + direction, 5, join - 9)
    for phase in range(3):
        pose = fit(cels[3], (112, 126, 116)[phase])
        stamp(strides, pose, 30 + phase, (256 - pose.width) // 2, 232 - pose.height)
    write(strides, dest / "stride.webp")

    def clip(*points):
        return [dict(frame=i, until=t) for i, t in points]

    metadata = characters / "animation.json"
    profiles = json.loads(metadata.read_text())
    profiles["shadow"] = dict(size=2.91, steps=1.52, lean=.13, trail="#9667f2", frames=frames, clips={
        "side": clip((4, .25), (5, .50), (6, .75), (7, 1)),
        "front": clip((0, .5), (12, 1)), "back": clip((2, .5), (14, 1)),
        "start": clip((1, .04), (4, .22)), "stop": clip((7, .06), (1, .2)),
        "shoot": clip((19, .15), (1, 1)), "reload": clip((21, .24), (20, 1)),
        "refill": clip((21, .10), (22, .25), (21, 1)),
        "skill": clip((17, .24), (16, .42), (11, 1)),
        "surrender": clip((18, .10), (9, 1)),
        "celebrate": clip((10, .38), (23, 1)),
    })
    metadata.write_text(json.dumps(profiles, separators=(",", ":")) + "\n")
    metadata = characters / "strides.json"
    rigs = json.loads(metadata.read_text())
    rigs["shadow"] = dict(join=join, steps=4, aim=aim)
    metadata.write_text(json.dumps(rigs, indent=2) + "\n")

    with Image.open(source / "steam.png") as steam:
        steam = steam.convert("RGBA")
        thumb(steam.crop(steam.getchannel("A").getbbox()), effects / "steam-ring.webp", (512, 380))
    with Image.open(source / "park.png") as park:
        thumb(park.convert("RGB"), root / "assets/park/loadout-park.webp", (1600, 950))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("masters", type=Path)
    pack(Path(__file__).resolve().parents[1], parser.parse_args().masters)
