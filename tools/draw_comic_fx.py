"""Rasterize original ink contours to transparent effect textures."""
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from PIL import Image

ART = {
    "splash": '''
      <path fill="#2798dd" d="M12 191Q39 156 72 161 38 123 10 113 44 92 93 149 70 76 89 31 139 66 131 131 154 78 197 48 197 106 162 149 224 129 245 157 204 171 187 198 139 226 91 210 43 212 12 191Z"/>
      <path fill="#9defff" stroke="none" d="M19 191Q48 168 84 172L109 186 60 188ZM95 46Q118 69 122 153L113 166 103 111ZM186 65Q179 117 142 153L141 135ZM222 155Q198 162 168 181L155 176Z"/>
      <path fill="#fff" stroke="none" d="M15 117Q72 121 104 169L92 166ZM96 44Q120 72 121 123L114 85ZM184 63Q180 96 154 124L170 86ZM122 187Q159 169 186 181 150 191 150 201Q127 210 100 199Z"/>
      <path fill="#9debff" d="M26 62Q52 70 52 97 32 91 26 62ZM208 21Q224 25 208 49 196 47 208 21ZM232 92Q252 90 246 105 230 117 223 108Z"/>''',
    "steam-cloud": '''
      <path fill="#efd0dc" d="M18 182C-3 154 19 122 46 126 30 87 57 69 86 76 84 37 120 23 148 45 169 20 219 43 209 77 247 68 262 110 232 129 261 146 240 191 204 191 194 216 159 223 136 206 104 228 78 213 68 199 50 211 31 202 18 182Z"/>
      <path fill="#fff5e8" stroke="none" d="M24 155Q48 119 75 141 54 107 80 90 96 83 119 94 92 55 124 46 146 41 159 67 193 36 205 77 209 98 183 110 212 98 225 122 239 150 205 151 221 184 191 187 172 193 153 179 135 203 108 198 89 194 85 175 52 207 25 176Z"/>
      <path fill="none" stroke-width="3" d="M89 132Q105 120 123 135M137 105Q145 89 168 92M117 179Q128 165 144 169"/>
      <path stroke="none" fill="#ffbd6b" d="m3 202 27-16 13 28-29-4zm181 23 12-25 15 20z"/>''',
    "pulse-arc": '''
      <path fill="#4ce8ff" d="m12 173 56-43-19-13 75-44-10 30 57-37-12 38 84-48-52 69-34 10 12 17-71 20 18-32-69 36 13-25Z"/>
      <path fill="#fff" stroke="none" d="m42 160 66-40-14 26 68-34-16 29 64-55-70 32 16-23-67 32 9-15z"/>
      <path fill="#615ce4" d="m51 71 32-41 40-7-18 23-30 2zm149 115 28-15 22 12-30 14zM27 205l35-11-16 33z"/>''',
    "snow": '''
      <path fill="#6ab9f8" d="m51 207 12-88 40 39 13-108 42 94 39-68 9 93 28 38-65 24-57-15-30 12Z"/>
      <path fill="#c4f5ff" stroke="none" d="m64 133 10 66 29 1zm55-61 3 122 35-39zm74 20-30 90 38-19z"/>
      <path fill="none" stroke="#f2fdff" stroke-width="7" d="M50 19v66M21 35l57 34M22 68l56-32m143-18v58m-25-44 50 30m0-33-50 33"/>''',
    "rush-trace": '''
      <path fill="#83f9c7" d="M7 173 153 103 110 158 248 87 211 146 249 137 136 205 161 160 43 207 77 171Z"/>
      <path fill="#f6ff9d" stroke="none" d="m44 172 75-33-16 22 95-49-29 32 53-19-70 38 12-26-73 42 7-19z"/>''',
}
out = Path("assets/effects")
out.mkdir(exist_ok=True,parents=True)
for name,paths in ART.items():
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><g stroke="#13264e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">{paths}</g></svg>'
    with TemporaryDirectory() as d:
        source=Path(d)/"ink.svg"
        dest=Path(d)/"ink.png"
        source.write_text(svg)
        subprocess.run(["inkscape",str(source),"--export-filename="+str(dest)],check=True,capture_output=True)
        im=Image.open(dest).convert('RGBA')
        im.save(out/f'{name}.webp','WEBP', lossless=True, method=6)
