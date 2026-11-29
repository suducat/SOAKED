"""Original ink drawings for the comic effects atlas. Requires Pillow and Inkscape."""
from math import cos, sin, pi
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
from PIL import Image

INK = "#142b62"
WHITE = "#f5fdff"
CYAN = "#53dfff"
BLUE = "#126cdb"
CELL = 192

def path(d, color, stroke=INK, width=4):
    return f'<path d="{d}" fill="{color}" stroke="{stroke}" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round"/>'

def flare(cx,cy,scale,kind):
    outline = [(0,-81),(11,-23),(64,-56),(34,-10),(81,5),(29,16),(61,61),(12,34),
               (-5,76),(-17,26),(-63,45),(-36,5),(-68,-20),(-20,-19)]
    pts = " ".join(f"{cx+x*scale:.1f},{cy+y*scale:.1f}" for x,y in outline)
    col = "#ffb836" if kind == "flash" else "#36caff"
    return f'<polygon points="{pts}" fill="{col}" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>' + (
      f'<g transform="translate({cx} {cy}) scale({scale})">'+path(
      "M-47-11 0-7 67-69 15 10 49 39 2 24-10 57-12 16-51 26-31 3Z",WHITE,"none")+"</g>")

def droplet(x,y,angle,size,layer=CYAN):
    return f'<g transform="translate({x} {y}) rotate({angle}) scale({size})">'+path(
        "M-26 0Q-15-8 -3-15 11-18 18-8 30 16 6 14-10 12-26 0Z",layer,INK,4)+path(
        "M-9 0Q5-14 15-6 15 1 7 3-4 3-9 0Z",WHITE,"none")+"</g>"

def splatter(stage):
    d=[
      "M28 127Q49 108 69 126 53 114 63 92L79 119Q84 83 100 72L109 121Q121 97 137 103L130 127Q163 113 168 134 109 165 34 146Z",
      "M13 135Q34 104 65 126 35 99 21 64 44 63 80 119 70 53 98 30 120 54 109 112 140 58 165 62 166 85 130 124 155 107 179 122 179 155 134 160 76 171 15 147Z",
      "M9 140Q29 114 64 133L39 103Q44 91 62 105L88 139Q87 111 111 99 121 112 113 139 143 113 166 117 169 126 155 138Q174 130 181 147 148 164 102 165 45 168 9 140Z",
      "M21 144Q39 129 58 137L76 149 95 130 118 146 151 130 169 143 147 155 96 162 47 156Z",
    ][stage]
    foam=[
      "M29 135Q75 146 127 136L151 133 141 145 70 151Z",
      "M24 134Q52 126 70 144 91 132 95 111L98 70 108 111 101 143Q146 120 168 131L160 144 111 155Q67 164 24 141Z",
      "M20 140Q60 130 81 149 132 133 172 147L141 154Q62 165 20 142Z",
      "M27 146Q72 141 98 150 130 141 157 145 96 168 27 146Z",
    ][stage]
    result=path(d,BLUE)+path(foam,WHITE,"none")
    for n,(x,y,a) in enumerate([(26,96,-58),(57,69,-72),(113,58,-95),(151,87,-110),(171,109,-128)]):
        if stage>=1:
            result+=droplet(x+(x-98)*.12*(stage-1),y-(stage-1)*(10+n%2*3),a,.30 if stage==1 else .26)
    return result

def curtain(stage):
    bodies=[
      "M7 143Q29 104 52 111 67 68 106 66 140 61 167 77L155 88Q134 82 123 98 121 119 94 131 56 131 33 159Z",
      "M9 143Q35 94 66 101 78 38 137 30 178 21 183 48 189 66 174 78 166 58 150 72 140 100 108 105 117 139 84 142 67 170 41 166Z",
      "M10 145Q22 111 59 120 71 74 132 70 169 61 178 76 168 87 144 81 146 103 119 107 120 123 99 134 79 166 53 161 33 170Z",
      "M11 150Q44 122 73 135 90 111 112 123 155 98 175 116 156 134 129 133 118 156 97 148 68 175 19 161Z",
    ][stage]
    crests=[
      "M19 146Q49 121 68 125 82 103 111 103 98 117 90 126L56 140 29 155Z",
      "M14 145Q44 104 77 113 90 53 138 38 166 29 177 45 185 58 174 67 167 50 148 56 130 63 126 80 107 72 102 98 94 117 106 117 83 137 57 125 36 151Z",
      "M17 149Q45 115 77 129L88 106 112 96Q124 80 152 76L161 80 141 90 114 112 104 137 79 141 66 158Z",
      "M22 152Q43 135 72 143L103 131 126 137 145 120 158 122 135 135Q88 155 48 158Z",
    ][stage]
    return path(bodies,BLUE)+path(crests,WHITE,"none")+droplet(46+stage*9,100-stage*18,-53,.36)+droplet(141+stage*10,53+stage*11,10,.27)

def ripples(stage):
    result=""
    for j in range(3):
        radius=43+stage*14-j*8
        gap=stage*.44 + j*1.01
        points=[]
        for k in range(21):
            theta=gap+(3.9+(.1*j))*k/20
            jitter=1+.05*sin(9*theta+j)
            points.append(f"{96+radius*cos(theta)*jitter:.1f} {96+radius*sin(theta)*jitter:.1f}")
        d="M"+" ".join(points)
        result+=path(d,"none",INK,6-j)+path(d,"none",CYAN if j%2 else WHITE,3-j*.45)
    return result

def art(row, col):
    if row==0: return splatter(col)
    if row==1:
        return flare(96,93,[.42,.83,.53,.27][col],"hit")+''.join(
          droplet(94+cos(a)*[34,54,75,88][col],92+sin(a)*[24,38,60,69][col],a*180/pi,.22)
          for a in (0.3,1.4,2.5,4.2,5.0))
    if row==2: return curtain(col)
    if row==3: return ripples(col)
    if row==4: return flare(96,96,[.47,1,.65,.32][col],"flash")
    if row==5:
        return '<g transform="translate(96 96) rotate(-7) scale(2.65)">'+droplet(0,0,0,1.15,["#4be8ff","#88eeff","#278fe4","#5ad7ff"][col])+"</g>"
    return ''.join(droplet(x,y,a,s) for x,y,a,s in [(33,104,9,.45),(80,77,-15,.32),(106,105,0,1.5),(170,84,-17,.29)])

atlas=Image.new("RGBA",(CELL*4,CELL*7))
with TemporaryDirectory() as td:
    for row in range(7):
        for col in range(4):
            p=Path(td)/"ink.svg"
            q=Path(td)/"ink.png"
            p.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{CELL}" height="{CELL}">'+art(row,col)+'</svg>')
            run(["inkscape",str(p),"--export-filename="+str(q)],check=True,capture_output=True)
            atlas.paste(Image.open(q).convert("RGBA"),(col*CELL,row*CELL))
atlas.save("assets/effects/water-flipbook.webp","WEBP",lossless=True,method=4)
