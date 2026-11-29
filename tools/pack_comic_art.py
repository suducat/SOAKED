"""Pack transparent illustration sheets into replaceable 256 px game atlas cells."""
from argparse import ArgumentParser
from pathlib import Path
from PIL import Image
import numpy as np
from scipy import ndimage

parser = ArgumentParser()
parser.add_argument('masters', type=Path)
parser.add_argument('--output', type=Path, default=Path('assets'))
args = parser.parse_args()
CELL = 256

def load(name):
    return Image.open(args.masters / f'{name}-master.png').convert('RGBA')

def cell(image, x, y, rows, ink=False):
    scale = image.width / 4
    row_height = image.height / rows
    piece = image.crop((round(x*scale), round(y*row_height), round((x+1)*scale), round((y+1)*row_height)))
    alpha = np.asarray(piece.getchannel('A'))
    labels, count = ndimage.label(alpha > 29, structure=np.ones((3,3)))
    if not count:
        raise ValueError(f'No drawing in {x},{y}')
    weights = np.bincount(labels.ravel())
    weights[0] = 0
    component = int(weights.argmax())
    selected = labels == component
    if ink:
        close = ndimage.binary_dilation(selected, iterations=32)
        edges = set(np.concatenate((labels[0], labels[-1], labels[:,0], labels[:,-1])))
        for idx in np.unique(labels[close]):
            if idx not in edges and idx and weights[idx] >= 22:
                selected |= labels == idx
    soft = ndimage.binary_dilation(selected, iterations=2)
    piece.putalpha(Image.fromarray(np.where(soft,alpha,0).astype(np.uint8),'L'))
    bounds = piece.getchannel('A').getbbox()
    if not bounds:
        raise ValueError(f'No drawing in {x},{y}')
    return piece.crop(bounds)

def place(sprite, limits, bottom=235):
    sprite = sprite.copy()
    sprite.thumbnail(limits, Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA',(CELL,CELL))
    canvas.paste(sprite,((CELL-sprite.width)//2,bottom-sprite.height))
    return canvas

def atlas(name, sprites):
    out = args.output / 'characters' / name
    out.mkdir(parents=True, exist_ok=True)
    poster = place(sprites[0][0], (242,244), 250)
    poster.save(out/'portrait.webp', 'WEBP', quality=91, method=6)
    standing = sprites[0][0]
    w,h = standing.size
    extent = (round(w*.12), 0, round(w*.92), round(h*(.49 if name=='finn' else .41)))
    thumb = standing.crop(extent)
    thumb.thumbnail((110,100), Image.Resampling.LANCZOS)
    head = Image.new('RGBA',(112,104))
    head.paste(thumb,((112-thumb.width)//2,(104-thumb.height)//2))
    head.save(out/'head.webp','WEBP',quality=88,method=6)
    place(sprites[9][0], (242,244), 250).save(out/'victory.webp', 'WEBP', quality=90, method=6)
    grid = Image.new('RGBA',(CELL*4,CELL*5))
    for i,(sprite,w,h) in enumerate(sprites):
        grid.paste(place(sprite,(w,h)), ((i%4)*CELL,(i//4)*CELL))
    grid.save(out/'poses.webp','WEBP',quality=90,method=6)

finn = load('finn')
crew = load('crew')
actions = load('action')
finn_more = load('finn-more')
crew_more = load('crew-more')
f = [cell(finn,i%4,i//4,3,ink=i==11) for i in range(12)]
# Common frame order is declared in src/comic-motion.ts.
atlas('finn',[(f[i],w,h) for i,w,h in [
    (0,185,185),(1,201,183),(2,184,185),(3,197,183),(4,212,173),(5,200,184),
    (6,232,143),(9,226,151),(7,231,125),(8,209,212),(9,233,189),(10,189,189)]]
    + [(cell(finn_more,i%4,i//4,2),225,179) for i in (2,3,0,1,4,5,6,7)])

for row,name in enumerate(('steam','rush','pulse','snowball')):
    c = [cell(crew,i,row,4,ink=i==3) for i in range(4)]
    a = [cell(actions,i,row,4) for i in range(4)]
    atlas(name,[
        (c[0],193,197),(c[1],209,187),(c[2],197,199),(c[0],193,197),
        (c[1],230,183),(a[0],230,185),(c[3] if name=='rush' else a[0],238,174),
        (a[1],237,149),(a[2],239,113),(a[3],220,224),(c[3],243,212),(c[3],243,212),
        *((cell(crew_more,i,row,4),217,191) for i in range(4)),
        (a[1],237,149),(a[3],220,224),(c[2],197,199),(c[1],229,184)
    ])
out = args.output / 'effects'
out.mkdir(parents=True, exist_ok=True)
f[11].save(out/'finn-wave.webp','WEBP',quality=91,method=6)
