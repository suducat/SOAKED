"""Bundle compiled static files and emitted assets in one offline HTML file."""
import argparse
import base64
from pathlib import Path
import re

parser = argparse.ArgumentParser()
parser.add_argument("dist", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
index = (args.dist / "index.html").read_text()
if list((args.dist / "assets").glob("view-*.js")):
    parser.error("Use npm run build:offline and pass .offline-dist to keep the game self-contained.")


def source(path):
    return (args.dist / path.removeprefix(".").lstrip("/")).read_text()


def inline_script(match):
    code = source(match[1])
    mime = {".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}
    for media in (args.dist / "assets").rglob("*"):
        if media.suffix not in mime:
            continue
        path = media.relative_to(args.dist).as_posix()
        encoded = base64.b64encode(media.read_bytes()).decode("ascii")
        code = code.replace("/" + path, f"data:{mime[media.suffix]};base64,{encoded}")
    return "<script type=\"module\">\n" + re.sub(r"</script", r"<\\/script", code, flags=re.I) + "\n</script>"


index = re.sub(r'<script type="module"[^>]*src="([^"]+)"[^>]*></script>', inline_script, index)
index = re.sub(r'<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>', lambda m: "<style>" + source(m[1]) + "</style>", index)
args.destination.write_text(index)
