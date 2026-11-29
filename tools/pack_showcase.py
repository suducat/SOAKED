"""Pack transparent movement/VFX sheets and the character-select artwork."""
import argparse
from pathlib import Path
from PIL import Image
from pack_strides import CREW, tiles

def cel_at(image, index, columns, size=256):
    x, y = index % columns * size, index // columns * size
    image = image.convert("RGBA").crop((x, y, x + size, y + size))
    return image.crop(image.getchannel("A").getbbox())

def stamp(image, cel, index, columns, height, width=226):
    cel.thumbnail((width, height), Image.Resampling.LANCZOS)
    pos = (index % columns * 256 + (256 - cel.width) // 2, index // columns * 256 + 232 - cel.height)
    image.alpha_composite(cel, pos)

def pack(masters, root):
    art = root / "assets/characters"
    slides = list(tiles(masters / "slide.png", 3, 5))
    for row, name in enumerate(CREW):
        track = art / name / "stride.webp"
        with Image.open(track) as previous:
            atlas = previous.convert("RGBA")
        atlas.paste((0, 0, 0, 0), (1536, 768, 2048, 1024))
        for phase, height in enumerate((156, 126, 163)):
            slot = 30 + phase
            if slot >= 32:
                padded = Image.new("RGBA", (2048, 1280))
                padded.alpha_composite(atlas)
                atlas = padded
            stamp(atlas, slides[row * 3 + phase][0], slot, 8, height)
        atlas.save(track, quality=93, method=5)
        with Image.open(art / name / "poses.webp") as poses:
            hero = cel_at(poses, 11, 4)
            hero.save(art / name / "skill.webp", quality=95, method=5)
    finn = art / "finn/poses.webp"
    with Image.open(finn) as original:
        canvas = Image.new("RGBA", (1024, 1792))
        canvas.alpha_composite(original.convert("RGBA").crop((0, 0, 1024, 1536)))
    for i, (cel, _) in enumerate(tiles(masters / "finn.png", 3, 1)):
        stamp(canvas, cel, 24 + i, 4, 111, 221)
    canvas.save(finn, quality=93, method=5)
    names = ("steam", "rush", "pulse", "finn", "snowball", "bucket")
    for name, (cel, _) in zip(names, tiles(masters / "effect.png", 3, 2)):
        cel.thumbnail((420, 360), Image.Resampling.LANCZOS)
        padded = Image.new("RGBA", (cel.width + 18, cel.height + 18))
        padded.alpha_composite(cel, (9, 9))
        padded.save(root / "assets/effects" / ("show-" + name + ".webp"), quality=93)
    with Image.open(masters / "backdrop.png") as picture:
        picture = picture.convert("RGB")
        picture.thumbnail((1440, 1000), Image.Resampling.LANCZOS)
        picture.save(root / "assets/park/crew-stage.webp", quality=87, method=5)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("masters", type=Path)
    pack(parser.parse_args().masters, Path(__file__).resolve().parents[1])
