"""Render equipment cel art used by the independent actor attachments."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from PIL import Image

OUT = Path("assets/weapons")
OUT.mkdir(exist_ok=True)
frame = lambda content: f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 168" width="256" height="168"><g stroke="#16264c" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">{content}</g></svg>'
body = '<path fill="{shell}" d="M34 61l24-17h65l43 12 18 52H84l-20 32-28-9 9-33-17-17Z"/><path fill="#35577a" d="M155 67h66l14 24-19 14h-49Z"/><path fill="{cap}" d="M210 51l27 4 12 29-7 27-28 4-8-27Z"/><path fill="#3e5c9b" d="M228 62l13 5 4 18-7 16-9-3-5-19Z"/><path fill="#173359" d="M233 71l7 5 2 11-6 6-4-6Z"/><path fill="#3d9cce" d="M70 47l9-23 27-7 38 7 14 24-16 15-64-4Z"/><path fill="#9bf1f5" stroke="none" d="M82 35l24-10 27 7 10 13-13 7-49-4Z"/><path fill="#fff4d3" stroke="none" d="M57 72l87-7 11 12-97 9Z"/><path fill="#24395a" stroke="none" d="M50 104l16 5-8 18-13-2Z"/><path stroke="#ecffff" stroke-width="4" d="m91 36 37-2"/>{vent}'
weapons = {
    "manual": body.format(shell="#f5ac43",cap="#ffe497",vent='<path fill="none" d="m118 87 20-2"/>'),
    "electric":body.format(shell="#41c896",cap="#cef687",vent='<path fill="none" d="m99 88 1 7m17-9 1 7m16-9 1 7"/>'),
    "charge":body.format(shell="#777be4",cap="#9eeaff",vent='<path fill="#a3edff" d="m96 78 19-2-6 13 16-3-23 15 6-14-14 2Z"/>'),
    "bucket":'<path fill="#d28c4c" d="M59 47h144l-19 95q-52 21-102 0Z"/><path fill="#8f593d" stroke="none" d="M66 64h36l13 86-33-8Z"/><path fill="#5bd3f2" d="M57 40q17-25 73-25t77 25q-12 17-77 17T57 40Z"/><path fill="none" stroke="#ffe3a1" stroke-width="13" d="M66 76q45 69 103 26l26-34"/><path stroke="#eeffff" d="M94 31q51-14 75 3"/>',
    "goggles":'<path fill="#173151" d="M17 91q-5-26 27-32l153-1q38 1 35 34l-10 13-189 4Z"/><path fill="#fdbb5e" d="M33 81q3-34 48-34l93 1q48 3 50 37t-34 34q-37-4-53-28-7-7-15 0-12 18-43 23-38 7-46-33Z"/><path fill="#5be3f7" d="M49 75q11-18 37-17l89-2q40 7 36 30-8 22-32 17l-35-27-25-3q-15 27-43 27-27 1-27-25Z"/><path stroke="#fff3d8" d="m63 73 24-7m79 0 19 6"/>',
    "coat":'<path fill="#e0b2fc" d="M95 15l-47 30-20 81 46 14 8-22 9 36 95-4 4-44 18 32 29-26-28-66-58-30-17 44Z"/><path fill="#a370cd" stroke="none" d="m151 55 5 94 28-12 8-77zm-89 12-19 50 27 11 12-45Z"/><path fill="none" d="m95 17 21 49 17-8 14 94M90 101l26 14"/><path fill="#caf3e6" stroke-width="3" d="m158 85 20 3-4 17-22-6Z"/>',
}
with TemporaryDirectory() as temp:
    for id, art in weapons.items():
        src, dest = (Path(temp)/f"part.{ext}" for ext in ("svg", "png"))
        src.write_text(frame(art))
        run(["inkscape", str(src), "--export-filename="+str(dest)], check=True,capture_output=True)
        Image.open(dest).save(OUT/f"{id}.webp", "WEBP",lossless=True,method=6)
