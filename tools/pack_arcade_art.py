"""Pack original transparent arcade sheets into aligned sprites and frame sockets.

Requires Pillow, NumPy and SciPy. Input sheet names are grip, move, skills
directions and equipment. Pin coordinates are authored on the indicated review scale.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

args = argparse.ArgumentParser()
args.add_argument("masters", type=Path)
args.add_argument("--output", type=Path, default=Path("assets/characters"))
options = args.parse_args()

NAMES = ["steam", "rush", "pulse", "finn", "snowball"]
TINTS = ["#ffae65", "#b5ed57", "#66dbff", "#a36aff", "#b7eeff"]
SIZES = [3.19, 3.02, 3.13, 2.75, 3.38]
TEMPO = [1.08,1.26,1.11,1.29,.94]
TILT = [.077,.11,.088,.11,.081]
# Left to right pairs are center of near glove and center of supporting hand.
# Measured against 740×740 standing and 592×740 running contact sheets.
STAND = [
    [(141,108,151,105),(303,82,321,70),(510,107,520,102),(686,94,702,83)],
    [(116,251,123,246),(309,229,322,216),(489,253,494,248),(685,245,700,231)],
    [(141,405,151,403),(303,386,321,366),(510,407,520,404),(679,394,695,380)],
    [(147,540,152,536),(303,522,320,516),(514,546,524,544),(675,531,696,527)],
    [(154,711,161,707),(311,687,328,665),(525,705,532,699),(680,692,695,671)],
]
RUN = [
    [(99,99,119,94),(247,103,266,100),(368,95,410,87),(545,99,565,94)],
    [(106,244,115,242),(246,251,259,248),(390,237,409,236),(546,244,562,241)],
    [(95,397,115,391),(239,403,259,396),(381,390,398,387),(547,396,560,391)],
    [(73,543,114,537),(223,544,256,541),(365,531,400,536),(519,543,554,539)],
    [(71,707,127,711),(217,708,260,693),(370,692,401,695),(544,703,565,714)],
]

DIRECTIONS = [
    [(74,86,82,82),(326,77,336,72),(404,94,412,89),(586,95,596,93)],
    [(136,223,146,220),(314,227,322,223),(411,244,420,240),(680,216,687,212)],
    [(71,380,81,372),(313,374,325,374),(414,388,425,386),(594,390,605,385)],
    [(67,525,83,521),(322,522,329,519),(409,519,421,515),(590,538,602,531)],
    [(75,674,83,669),(327,674,339,668),(404,688,419,686),(592,686,603,681)]
]

EQUIPMENT = [
    [(126,91,151,83),(291,84,306,74),(520,125,529,119),(668,132,695,126)],
    [(124,230,146,222),(297,225,311,214),(516,267,526,263),(686,278,704,271)],
    [(124,375,147,368),(296,374,309,365),(512,411,523,406),(681,422,698,418)],
    [(130,528,150,519),(298,516,315,510),(512,557,522,555),(673,568,700,562)],
    [(123,679,151,663),(295,658,318,649),(521,707,534,703),(687,716,709,711)],
]

def clip(sheet, row, col):
    w, h = sheet.size
    x = round(w * col / 4)
    right = round(w * (col+1)/4)
    density = np.count_nonzero(np.asarray(sheet.getchannel("A"))[:,x:right] > 29,axis=1)
    def boundary(i):
        if i == 0: return 0
        if i == 5: return h
        mid = round(h*i/5)
        margin = round(h*.023)
        # Find the transparent gutter. The generated sheets can drift a few
        # pixels vertically, and nominal cuts can clip a raised boot.
        return min(range(mid-margin,mid+margin+1), key=lambda k:(density[k],abs(k-mid)))
    y = boundary(row)
    part = sheet.crop((x,y,right,boundary(row+1)))
    alpha = np.array(part.getchannel("A"))
    labels, n = ndimage.label(alpha > 29, structure=np.ones((3,3)))
    if not n:
        raise ValueError(f"Empty source cell {row}/{col}")
    weights = np.bincount(labels.ravel())
    weights[0] = 0
    main = labels == weights.argmax()
    if sheet is skills:
        neighbour = ndimage.binary_dilation(main, iterations=14)
        # Keep nearby drops and clouds which do not cross a tile boundary.
        edge = set(np.concatenate((labels[0], labels[-1], labels[:,0], labels[:,-1])))
        for k in np.unique(labels[neighbour]):
            if k not in edge and k and weights[k] > 15:
                main |= labels == k
    part.putalpha(Image.fromarray(np.where(ndimage.binary_dilation(main,iterations=2),alpha,0).astype("uint8")))
    left, top, right, bottom = part.getchannel("A").getbbox()
    return part.crop((left,top,right,bottom)),(x+left,y+top)

def place(image, height, width=237):
    w,h=image.size
    ratio=min(height/h,width/w)
    w,h=round(w*ratio),round(h*ratio)
    x,y=(256-w)//2,232-h
    tile=Image.new("RGBA",(256,256))
    tile.paste(image.resize((w,h),Image.Resampling.LANCZOS),(x,y))
    return tile,(x,y,w,h)

def sequences(frames, timings):
    ends = np.cumsum(timings).tolist()
    return [{"frame":i,"until":round(t,4)} for i,t in zip(frames,ends)]

def file(name):
    return Image.open(options.masters / f"{name}.png").convert("RGBA")

grip, move, skills = (file(name) for name in ("grip","move","skills"))
directions = file("directions")
equipment = file("equipment")
profiles = {}
for row,name in enumerate(NAMES):
    folder=options.output/name
    folder.mkdir(parents=True,exist_ok=True)
    grid=Image.new("RGBA",(1024,1536))
    poses=[]
    def push(sheet,col,height,pin=None,dark=False):
        frame = len(poses)
        img, source=clip(sheet,row,col)
        sprite,(x,y,w,h)=place(img,height)
        if dark:
            pixels=np.array(sprite)
            rgb=pixels[:,:,:3].astype(np.float32)
            blue=(rgb[:,:,2]-rgb[:,:,0]>20)&(rgb[:,:,2]-rgb[:,:,1]>12)
            rgb[blue]=np.clip(rgb[blue]*[.61,.48,.81]+[16,2,21],0,255)
            pixels[:,:,:3]=rgb.astype(np.uint8)
            sprite=Image.fromarray(pixels)
        rear = frame in (2,14,15,16)
        if pin is None:
            sx,sy = (x+w*.74,y+h*.52) if rear else (x+w*.62,y+h*.52)
            tx,ty = (x+w*.87,sy-2) if rear else (x+w*.78,sy-6)
        else:
            preview = (592,740) if sheet is move else (740,740)
            vals = [((p*sheet.size[i%2]/preview[i%2]-source[i%2])*((w,h)[i%2]/img.size[i%2])+(x,y)[i%2]) for i,p in enumerate(pin)]
            sx,sy,tx,ty=vals
        # More overlap for wide mechanic and yeti mitts. Drawn pixels above the receiver are clipped to these contours.
        radius = 14 if row in (0,4) else 12 if row==2 else 11
        grip_visible = frame not in (9,10,11)
        carry = frame in (0,2,12,13,14,15,16,17,18,19,22)
        alpha = np.array(sprite.getchannel("A"))
        def ink_pin(px,py):
            px,py=round(px),round(py)
            if 0<=px<256 and 0<=py<256 and alpha[py,px]>145: return [px,py]
            iy,ix=np.nonzero(alpha>145)
            i=((ix-px)**2+(iy-py)**2).argmin()
            return [int(ix[i]),int(iy[i])]
        primary=ink_pin(sx,sy)
        assist=primary if carry else ink_pin(tx,ty)
        poses.append({
            "pivot":[128,232],"main":[*primary,radius,radius-1],
            "support":[*assist,radius-2,radius-3],
            "pack":[round(x+w*(.37 if rear else .29)),round(y+h*.43)],
            "head":[round(x+w*(.54 if not rear else .50)),round(y+h*.29)],
            "chest":[round(x+w*.51),round(y+h*.53)],
            "skill":[round(x+w*.72),round(y+h*.47)],
            "grip":grip_visible,
            "carry":carry,
        })
        grid.paste(sprite,(frame%4*256,frame//4*256))
        if frame==0:
            poster,_=place(img,226)
            poster.save(folder/"portrait.webp",quality=92,method=4)
            bw,bh=img.size
            head=img.crop((round(bw*.19),0,round(bw*.81),round(bh*.55)))
            head.thumbnail((108,108), Image.Resampling.LANCZOS)
            pad=Image.new("RGBA",(112,112))
            pad.paste(head,((112-head.width)//2,(112-head.height)//2))
            pad.save(folder/"head.webp",quality=90,method=4)
        if frame==10:
            poster,_=place(img,232)
            poster.save(folder/"victory.webp",quality=92,method=4)
    for col in range(4): push(grip,col,195 if col!=3 else 169,STAND[row][col])
    for col in range(4): push(move,col,[178,164,178,177][col],RUN[row][col])
    for col in range(4): push(skills,col,[162,111,214,196][col])
    for col in range(4):
        push(directions,col,183 if row!=4 else 178,DIRECTIONS[row][col])
    push(directions,2,187,DIRECTIONS[row][2],dark=name=="finn")
    push(grip,1,195,STAND[row][1],dark=name=="finn")
    push(grip,0,195,STAND[row][0])
    push(grip,2,195,STAND[row][2])
    for col in range(4):
        push(equipment,col,[193,185,181,170][col],EQUIPMENT[row][col])
    grid.save(folder/"poses.webp",quality=90,method=4)
    profiles[name]={
        "size":SIZES[row],"steps":TEMPO[row],"lean":TILT[row],"trail":TINTS[row],
        "frames":poses,"clips":{
            "side":sequences([4,5,6,7],[.23,.24,.25,.28]),
            "front":sequences([12,13],[.5,.5]),
            "back":sequences([14,15],[.5,.5]),
            "start":sequences([5,6,4],[.031,.055,.030]),
            "stop":sequences([3,5,1],[.046,.041,.045]),
            "slide":sequences([5,3],[.045,.51]),
            "surrender":sequences([3,9],[.094,1.5]),
            "skill":sequences([3,11,1],[.13,.69,.18]),
            "celebrate":sequences([5,10,0],[.09,.49,.14]),
            "shoot":sequences([20,21,20],[.022,.087,.12]),
            "reload":sequences([20,22,20],[.030,.168,.045]),
            "refill":sequences([20,23],[.06,10]),
        }
    }
options.output.joinpath("animation.json").write_text(json.dumps(profiles,separators=(",",":"))+"\n")
