"""Pack three hand-illustrated entrance poses per crew member."""
import argparse
from pathlib import Path
from PIL import Image
from pack_strides import tiles

ROOT = Path(__file__).resolve().parents[1] / "assets/characters"
SHEETS = {
    "steam-rush": ("steam", "rush"),
    "pulse-finn": ("pulse", "finn"),
    "snow-shadow": ("snowball", "shadow"),
}
SIZE = 256
# Anticipation, landing and final stance align to a common ground line.
HEIGHTS = (190, 167, 190)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("masters", type=Path)
    args = parser.parse_args()
    for key, pair in SHEETS.items():
        cels = list(tiles(args.masters / (key + ".png"), 3, 2))
        for row, crew in enumerate(pair):
            atlas = Image.new("RGBA", (3 * SIZE, SIZE))
            for col, height in enumerate(HEIGHTS):
                cel = cels[row * 3 + col][0].copy()
                cel.thumbnail((218, height), Image.Resampling.LANCZOS)
                atlas.alpha_composite(cel, (col * SIZE + (SIZE - cel.width) // 2,
                                            232 - cel.height))
            atlas.save(ROOT / crew / "entrance.webp", quality=91, method=6)


if __name__ == "__main__":
    main()
