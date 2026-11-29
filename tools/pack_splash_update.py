"""Pack the lobby, illustrated effects and short Finn stride cels."""
import argparse
import json
from pathlib import Path

from PIL import Image


def pack_art(assets, source):
    with Image.open(source / "lobby.png") as original:
        lobby = original.convert("RGB")
        lobby.thumbnail((1600, 1000), Image.Resampling.LANCZOS)
        lobby.save(assets / "park/splash-lobby.webp", quality=89, method=6)
    with Image.open(source / "pulse.png") as original:
        pulse = original.convert("RGBA")
        pulse = pulse.crop(pulse.getchannel("A").getbbox())
        pulse.thumbnail((560, 350), Image.Resampling.LANCZOS)
        padded = Image.new("RGBA", (pulse.width + 24, pulse.height + 24))
        padded.alpha_composite(pulse, (12, 12))
        padded.save(assets / "effects/pulse-strike.webp", quality=91, method=6)

    animation = Image.new("RGBA", (1024, 512))
    with Image.open(source / "bucket.png") as original:
        sheet = original.convert("RGBA")
        for index, height in enumerate((66, 112, 149, 183, 192, 153, 112, 56)):
            col, row = index % 4, index // 4
            cel = sheet.crop((
                round(sheet.width * col / 4), round(sheet.height * row / 2),
                round(sheet.width * (col + 1) / 4), round(sheet.height * (row + 1) / 2),
            ))
            bounds = cel.getchannel("A").getbbox()
            if not bounds:
                raise ValueError(f"Missing bucket cel {index + 1}")
            cel = cel.crop(bounds)
            cel = cel.resize((min(236, round(cel.width * height / cel.height)), height),
                             Image.Resampling.LANCZOS)
            animation.alpha_composite(cel, (col * 256 + (256 - cel.width) // 2,
                                             row * 256 + 226 - height))
    animation.save(assets / "effects/bucket-flipbook.webp", quality=91, method=6)


def shorten_finn(assets, original_stride):
    """Keep the hip seam and all hand positions in their original coordinates."""
    metadata = assets / "characters/strides.json"
    rigs = json.loads(metadata.read_text())
    rig = rigs["finn"]
    top = rig["join"] - 9
    sample_bottom = 232
    height = round((sample_bottom - top) * 0.74)
    with Image.open(original_stride) as original:
        atlas = original.convert("RGBA")
    for index in (*range(3 * rig["steps"]), 27, 28, 29):
        x, y = index % 8 * 256, index // 8 * 256
        legs = atlas.crop((x, y + top, x + 256, y + sample_bottom))
        legs = legs.resize((256, height), Image.Resampling.LANCZOS)
        atlas.paste((0, 0, 0, 0), (x, y + top, x + 256, y + 256))
        for row in range(height):
            width = round(256 * (1 + 0.085 * row / (height - 1)))
            band = legs.crop((0, row, 256, row + 1))
            band = band.resize((width, 1), Image.Resampling.BICUBIC)
            pad = (width - 256) // 2
            atlas.paste(band.crop((pad, 0, pad + 256, 1)), (x, y + top + row))
    atlas.save(assets / "characters/finn/stride.webp", quality=94, method=6)
    for aim in rig["aim"]:
        aim["pivot"][1] = top + height
    metadata.write_text(json.dumps(rigs, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="directory with lobby.png, bucket.png, pulse.png")
    parser.add_argument("--finn-stride", type=Path, help="original unshortened Finn stride atlas")
    args = parser.parse_args()
    assets = Path(__file__).resolve().parents[1] / "assets"
    pack_art(assets, args.source)
    if args.finn_stride:
        shorten_finn(assets, args.finn_stride)
