"""Create original sample explorations for the Play gallery, once during setup."""
from pathlib import Path
from html import escape
import json, math

root=Path(__file__).resolve().parent.parent
assets=root/'public/uploads/samples'
assets.mkdir(parents=True,exist_ok=True)
ink,paper,pink,grey='#222625','#FAFAFA','#FF1557','#6D6D6D'

def text(x,y,value,size=32,fill=ink,weight=500,extra=''):
    return f'<text x="{x}" y="{y}" font-family="Inter,Arial,sans-serif" font-size="{size}" font-weight="{weight}" fill="{fill}" {extra}>{escape(value)}</text>'
def artwork(name,body,background=paper):
    (assets/f'play-{name}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1200"><rect width="1000" height="1200" fill="{background}"/>{body}</svg>')

body=text(65,95,'STUDIES IN MOTION',24,paper)
for i in range(19):
    width=100+i*24
    body+=f'<ellipse cx="500" cy="610" rx="{width}" ry="{min(430,60+i*19)}" fill="none" stroke="{pink if i==9 else paper}" stroke-width="2" transform="rotate({i*9} 500 610)"/>'
body+=text(65,1130,'LINES, WITHOUT LIMITS.',18,paper)
artwork('motion',body,ink)

body=text(65,95,'A LITTLE EXPERIMENT.',24)
for row in range(10):
    for col in range(8):
        r=12+16*(1+math.sin(row*.8+col*.7))/2
        body+=f'<circle cx="{115+col*110}" cy="{220+row*82}" r="{r:.2f}" fill="{pink if (row+col)%7==0 else ink}"/>'
body+=text(65,1130,'FIND YOUR OWN RHYTHM.',18)
artwork('dots',body)

body=text(60,95,'TYPE / PLAY / REPEAT',24,paper)
for i,line in enumerate(['Make','some','room.']): body+=text(35,430+i*235,line,216,paper,600,'letter-spacing="-16"')
body+='<circle cx="835" cy="1040" r="74" fill="#FF1557"/>'
artwork('room',body,ink)

body=text(65,95,'OFF THE GRID',24)
for i in range(20):
    y=220+i*35
    body+=f'<path d="M90 {y} C300 {y-170}, 700 {y+170}, 910 {y}" fill="none" stroke="{pink if i==10 else ink}" stroke-width="3"/>'
body+=text(65,1130,'A CHANGE OF DIRECTION.',18)
artwork('waves',body)

body=text(65,95,'THE SPACE BETWEEN',24,paper)
for i in range(15):
    x=100+i*53
    body+=f'<path d="M{x} 230V970" stroke="{pink if i in [6,7] else paper}" stroke-width="{8+i%4*5}"/>'
body+=text(65,1130,'PAUSE / LOOK / REPEAT',18,paper)
artwork('space',body,ink)

body=text(65,95,'SMALL THINGS. BIG IDEAS.',24)
body+='<g transform="translate(500 600)">'
for i in range(12): body+=f'<rect x="-60" y="-325" width="120" height="650" rx="60" fill="{ink if i%2==0 else pink}" transform="rotate({i*15})"/>'
body+='</g>'+text(65,1130,'AN EXERCISE IN MAKING.',18)
artwork('bloom',body)

body=text(65,95,'NOTHING STANDS STILL.',24,paper)
for i in range(12):
    inset=i*30
    body+=f'<rect x="{90+inset}" y="{200+inset}" width="{820-inset*2}" height="{820-inset*2}" rx="{i*6}" fill="none" stroke="{pink if i==5 else paper}" stroke-width="3" transform="rotate({i*3} 500 610)"/>'
body+=text(65,1130,'ORDER, WITH A LITTLE DISORDER.',18,paper)
artwork('frames',body,ink)

body=text(65,95,'THOUGHTS IN PROGRESS',24)
body+=text(15,660,'&',720,ink,500,'letter-spacing="-40"')
body+='<circle cx="820" cy="870" r="110" fill="#FF1557"/>'
body+=text(65,1130,'AND THEN, SOMETHING ELSE.',18)
artwork('ampersand',body)

items=[]
for name,title,format in [('motion','Studies in motion','square'),('dots','Find your rhythm','portrait'),('room','Make some room','portrait'),('waves','Off the grid','landscape'),('space','The space between','portrait'),('bloom','A little making','square'),('frames','Order & disorder','square'),('ampersand','And then…','portrait')]:
    items.append({'title':title,'image':f'/uploads/samples/play-{name}.svg','alt':f'{title}: original sample graphic exploration in black, white and pink.','caption':'Sample exploration · Type, form & movement','format':format})
for name,title,format in [('field','Field / Identity study','portrait'),('edition','Edition / Editorial study','landscape'),('form','Form / Packaging study','portrait'),('orbit','Orbit / Digital study','landscape'),('common','Common / Poster study','square'),('index','Index / Typography study','landscape')]:
    items.append({'title':title,'image':f'/uploads/samples/{name}.svg','alt':f'{title}: original sample project artwork.','caption':'Sample exploration · From the selected work','project':name,'format':format})
(root/'content/play').mkdir(parents=True,exist_ok=True)
(root/'content/play/gallery.json').write_text(json.dumps({'items':items},indent=2)+'\n')
print('Created 8 original Play artworks and a 14-item gallery.')
