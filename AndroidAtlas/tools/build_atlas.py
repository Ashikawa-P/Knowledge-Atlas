"""Generate offline glyph textures using the bundled font and SVG fallbacks.
Dependencies for regeneration only: Pillow, fontTools, inkscape.
The app itself needs no Python tooling.
"""
import json, tempfile, subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from fontTools.ttLib import TTFont
ROOT=Path(__file__).resolve().parents[1]/'assets'
TILE=48;COLS=42;ROWS=42;PER=COLS*ROWS
nodes=json.loads((ROOT/'graph.json').read_text())['nodes']
with tempfile.TemporaryDirectory() as t:
    temp=Path(t); f=TTFont(ROOT/'kanji.woff'); f.flavor=None; f.save(temp/'font.otf')
    cmap=f.getBestCmap(); font=ImageFont.truetype(str(temp/'font.otf'),34)
    for page,start in enumerate(range(0,len(nodes),PER)):
        batch=nodes[start:start+PER]; height=((len(batch)+COLS-1)//COLS)*TILE
        img=Image.new('RGBA',(COLS*TILE,height),(255,255,255,0)); draw=ImageDraw.Draw(img)
        for i,n in enumerate(batch):
            ch=n['c']; x=i%COLS*TILE;y=i//COLS*TILE
            if ord(ch) in cmap:
                left,top,right,bottom=font.getbbox(ch)
                draw.text((x+(TILE-(right-left))/2-left,y+(TILE-(bottom-top))/2-top),ch,font=font,fill=(255,255,255,255))
            else:
                svg=ROOT/f'glyph-{ord(ch):x}.svg'; p=temp/f'{i}.png'
                subprocess.run(['inkscape',str(svg),'--export-filename='+str(p),'--export-width=34','--export-height=34'],check=True,capture_output=True)
                glyph=Image.open(p).convert('RGBA'); img.paste(glyph,(x+7,y+7))
        img.save(ROOT/f'atlas-{page}.png',optimize=True)
        print(page,img.size,len(batch))
