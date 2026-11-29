"""Pack side-run cels, blue park props, and the four illustrated water toys."""
import argparse
import json
from pathlib import Path

from PIL import Image
from pack_strides import CREW, HIP_WIDTH, WAIST, fit, seated_hips, stamp, tiles


def pack(source, root):
    for name in CREW:
        file = root / "assets/characters" / name / "stride.webp"
        with Image.open(file) as texture:
            atlas = texture.convert("RGBA")
        atlas.paste((0, 0, 0, 0), (0, 256, 2048, 512))
        for ix, (cel, _) in enumerate(tiles(source / f"{name}-side.png", 4, 2)):
            lift = (0, 0, 4, 7, 0, 0, 4, 7)[ix]
            fitted = fit(cel, 232 - lift - (WAIST[name] - 9))
            stamp(atlas, seated_hips(fitted, HIP_WIDTH[name]), 8 + ix, 5, WAIST[name] - 9)
        atlas.save(file, quality=93, method=5)

    props = root / "assets/park"
    keys = ("blue-slide", "wave-sign", "whale", "blue-kiosk")
    for key, (cel, _) in zip(keys, tiles(source / "park-blue.png", 2, 2)):
        cel.thumbnail((420, 390), Image.Resampling.LANCZOS)
        cel.save(props / f"{key}.webp", quality=92, method=5)

    # Coordinates of the outlet and two hand positions measured on a
    # 768x512 copy of the toy sheet. The atlas itself contains no baked hands.
    anchors = {
        "manual": ((107, 165), (219, 147), (333, 131), (0.69, 1.24)),
        "electric": ((432, 172), (554, 147), (747, 128), (0.85, 1.48)),
        "charge": ((94, 417), (216, 399), (354, 368), (0.77, 1.33)),
        "bucket": ((421, 388), (541, 420), (733, 321), (0.77, 1.12)),
    }
    settings = {"aspect": 168 / 256}
    props = root / "assets/weapons"
    for (key, (main, support, nozzle, limits)), (cel, origin) in zip(anchors.items(), tiles(source / "toys.png", 2, 2)):
        scale = min(240 / cel.width, 150 / cel.height)
        new_size = (round(cel.width * scale), round(cel.height * scale))
        x, y = (256 - new_size[0]) // 2, (168 - new_size[1]) // 2
        canvas = Image.new("RGBA", (256, 168))
        canvas.alpha_composite(cel.resize(new_size, Image.Resampling.LANCZOS), (x, y))
        canvas.save(props / f"{key}.webp", quality=95, method=5)

        def uv(point):
            return [round((pad + (p * 2 - start) * scale) / full, 4)
                    for p, pad, start, full in zip(point, (x, y), origin, (256, 168))]

        settings[key] = dict(main=uv(main), support=uv(support), muzzle=uv(nozzle),
                             min=limits[0], max=limits[1])
    (props / "grips.json").write_text(json.dumps(settings, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("masters", type=Path)
    args = parser.parse_args()
    pack(args.masters, Path(__file__).resolve().parents[1])
