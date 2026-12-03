"""Build the smaller crew atlases used to enter a match."""
import json
from pathlib import Path

from PIL import Image


def main():
    art = Path(__file__).resolve().parents[1] / "assets/characters/review"
    for path in sorted(art.glob("*-clips.json")):
        crew = path.name.removesuffix("-clips.json")
        info = json.loads(path.read_text())
        columns, rows = info["columns"], info["rows"]
        width, height = info["cellSize"]
        small_width, small_height = (width + 2) // 3, (height + 2) // 3
        with Image.open(art / f"{crew}.webp") as original:
            source = original.convert("RGBA")
        if source.size != (columns * width, rows * height):
            raise ValueError(f"{crew}: atlas dimensions do not match the clip data")

        # Resize each cell in isolation so its edges never sample a neighboring pose.
        atlas = Image.new("RGBA", (columns * small_width, rows * small_height))
        for row in range(rows):
            for column in range(columns):
                x, y = column * width, row * height
                cell = source.crop((x, y, x + width, y + height))
                cell = cell.resize((small_width, small_height), Image.Resampling.LANCZOS)
                atlas.paste(cell, (column * small_width, row * small_height))
        atlas.save(art / f"{crew}-startup.webp", quality=84, method=6)


if __name__ == "__main__":
    main()
