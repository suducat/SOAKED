"""Build Finn's coordinated atlas from one transparent 4×3 character sheet."""
import json
from pathlib import Path
import argparse
from PIL import Image

p = argparse.ArgumentParser()
p.add_argument("image", type=Path)
a = p.parse_args()
base = Path("assets/characters")
config = json.loads((base/"animation.json").read_text())
finn = config["finn"]
sheet = Image.open(a.image).convert("RGBA")
cw,ch = sheet.width/4,sheet.height/3
atlas = Image.new("RGBA",(1024,1536))
# Existing logical frame slots, filled from the same set of original drawings.
source = [0,2,3,8,4,5,6,7,10,8,11,11,0,1,3,3,9,9,1,3,2,2,8,8]
hands = {0:(.82,.67),1:(.87,.67),2:(.83,.67),3:(.81,.66),4:(.87,.65),5:(.86,.64),
         6:(.86,.63),7:(.84,.64),8:(.81,.69)}
for i,slot in enumerate(source):
    x,y=slot%4,slot//4
    cel=sheet.crop((round(x*cw),round(y*ch),round((x+1)*cw),round((y+1)*ch)))
    cel=cel.crop(cel.getchannel("A").point(lambda v:255 if v>44 else 0).getbbox())
    height = 109 if slot in (9,10) else 190 if slot==11 else 184
    cel.thumbnail((223,height),Image.Resampling.LANCZOS)
    ox,oy=(256-cel.width)//2,232-cel.height
    atlas.paste(cel,(i%4*256+ox,i//4*256+oy))
    f=finn["frames"][i]
    f.update(pivot=[128,232],head=[128,oy+round(cel.height*.37)],
             pack=[ox+round(cel.width*.30),oy+round(cel.height*.52)],chest=[128,oy+round(cel.height*.62)])
    f["grip"]=slot not in (9,10,11) and i not in (9,)
    f["carry"]=slot in (0,1,3,8)
    fx,fy=hands.get(slot,(.77,.64))
    px,py=round(cel.width*fx),round(cel.height*fy)
    alpha=cel.getchannel("A")
    if alpha.getpixel((px,py))<120:
        valid=((x,y) for y in range(cel.height) for x in range(cel.width) if alpha.getpixel((x,y))>150)
        px,py=min(valid,key=lambda xy:(xy[0]-px)**2+(xy[1]-py)**2)
    f["main"]=[ox+px,oy+py,10,11]
    f["support"]=[min(ox+cel.width-4,ox+px+(0 if f["carry"] else 15)),oy+py-2,9,9]
    if i in (0,10):
        tile=Image.new("RGBA",(256,256))
        tile.paste(cel,(ox,oy))
        tile.save(base/"finn"/("portrait.webp" if i==0 else "victory.webp"),quality=93)
        if i==0:
            head=cel.crop((0,0,cel.width,round(cel.height*.65)))
            head.thumbnail((108,104),Image.Resampling.LANCZOS)
            head.save(base/"finn/head.webp",quality=93)
atlas.save(base/"finn/poses.webp",quality=92,method=4)
(base/"animation.json").write_text(json.dumps(config,separators=(",",":"))+"\n")
