"""Generate original, clearly labelled sample artwork and editable project fixtures."""
from pathlib import Path
import json
from html import escape

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'public/uploads/samples'
PROJECTS = ROOT / 'content/projects'
ASSETS.mkdir(parents=True, exist_ok=True)
PROJECTS.mkdir(parents=True, exist_ok=True)

INK, PAPER, PINK, GREY = '#222625', '#FAFAFA', '#FF1557', '#6D6D6D'

def text(x, y, value, size=32, fill=INK, weight=500, extra=''):
    return f'<text x="{x}" y="{y}" font-family="Inter,Arial,sans-serif" font-size="{size}" fill="{fill}" font-weight="{weight}" {extra}>{escape(value)}</text>'

def rect(x,y,w,h,fill,extra=''):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" {extra}/>'

def svg(name, body, background=PAPER):
    defs = '<defs><filter id="shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="8" dy="25" stdDeviation="23" flood-color="#000000" flood-opacity=".25"/></filter><pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0V60" fill="none" stroke="#FAFAFA" stroke-opacity=".1" stroke-width="1"/></pattern></defs>'
    (ASSETS / f'{name}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200">{defs}{rect(0,0,1600,1200,background)}{body}</svg>')

# FIELD: a typographic identity on a folded black poster.
body = rect(0,0,1600,1200,'#101211')
body += '<g transform="translate(275 90) rotate(-8 520 500)" filter="url(#shadow)">'
body += rect(0,0,1050,1040,INK) + rect(0,0,1050,1040,'url(#grid)')
body += text(65,100,'FIELD / 001',26,PAPER) + text(65,390,'Ideas',205,PAPER,550, 'letter-spacing="-15"')
body += text(65,590,'take',205,PAPER,550,'letter-spacing="-15"') + text(65,790,'shape.',205,PAPER,550,'letter-spacing="-15"')
body += '<circle cx="900" cy="170" r="76" fill="#FF1557"/>'
body += '<path d="M525 0V1040 M0 520H1050" stroke="#000000" stroke-opacity=".26" stroke-width="3"/>'
body += text(65,970,'A STUDY IN FORM & IDENTITY',21,PAPER) + '</g>'
svg('field',body)

# EDITION: an editorial spread with dramatic typography.
body = '<g transform="translate(130 230) rotate(9 680 380)" filter="url(#shadow)">'
body += rect(0,0,1340,750,PAPER) + rect(670,0,670,750,INK)
body += text(45,62,'EDITION',25,INK,600) + text(45,690,'A journal of considered things. / No. 01',17)
body += text(35,410,'e',490,INK,550,'letter-spacing="-40"')
body += text(720,170,'Less,',130,PAPER,450,'letter-spacing="-9"') + text(720,310,'but',130,PAPER,450,'letter-spacing="-9"') + text(720,450,'better.',130,PAPER,450,'letter-spacing="-9"')
body += '<path d="M670 0V750" stroke="#000000" stroke-width="5" stroke-opacity=".4"/>'
body += text(725,690,'OBSERVATIONS ON DESIGN',18,PAPER) + '</g>'
svg('edition',body,'#d7d7d5')

# FORM: an original packaging mockup made with SVG geometry.
body = '<g filter="url(#shadow)" transform="translate(500 135) rotate(-9 300 500)">'
body += '<path d="M0 90 415 0 640 130 215 220Z" fill="#FAFAFA"/><path d="M0 90 215 220 215 990 0 850Z" fill="#bdbfbd"/><path d="M215 220 640 130 640 890 215 990Z" fill="#222625"/>'
body += '<g transform="matrix(.93 -.2 0 1 255 320)">' + text(0,50,'form',104,PAPER,550,'letter-spacing="-8"')
body += '<circle cx="170" cy="340" r="130" fill="#FF1557"/><circle cx="170" cy="340" r="70" fill="#222625"/>'
body += text(0,590,'EVERYDAY, CONSIDERED.',17,PAPER) + text(0,630,'OBJECT 01 / PACKAGING STUDY',12,PAPER) + '</g></g>'
svg('form',body,'#dedfdd')

# ORBIT: a dark digital identity study.
body = '<g transform="translate(150 180) rotate(-5 650 400)" filter="url(#shadow)">'
body += rect(0,0,1300,820,INK,'rx="28"') + rect(20,20,1260,780,'#101211','rx="18"')
body += text(65,100,'orbit®',45,PAPER,600,'letter-spacing="-3"') + text(1020,90,'EXPLORE ↗',15,PAPER)
for i in range(9):
    body += f'<ellipse cx="840" cy="440" rx="{160+i*26}" ry="{300-i*20}" fill="none" stroke="{PINK if i==4 else PAPER}" stroke-opacity="{.9 if i==4 else .36}" stroke-width="2" transform="rotate({i*14} 840 440)"/>'
body += text(65,385,'A different',70,PAPER,450,'letter-spacing="-4"') + text(65,470,'perspective.',70,PAPER,450,'letter-spacing="-4"') + text(65,730,'DIGITAL EXPLORATIONS / 2026',15,GREY) + '</g>'
svg('orbit',body,'#000000')

# COMMON: type-led poster pair.
body = '<g transform="translate(140 170) rotate(-9 330 450)" filter="url(#shadow)">'
body += rect(0,0,650,900,PINK) + text(40,70,'COMMON GROUND',24,INK,550)
for i,line in enumerate(['Good','things','happen','together.']):
    body += text(35,300+i*145,line,122,INK,600,'letter-spacing="-9"')
body += text(40,855,'AN EXERCISE IN CONNECTION',17) + '</g>'
body += '<g transform="translate(830 150) rotate(7 300 450)" filter="url(#shadow)">' + rect(0,0,610,870,INK)
for x,y in [(210,340),(390,340),(210,520),(390,520)]:
    body += f'<circle cx="{x}" cy="{y}" r="125" fill="#FAFAFA"/>'
body += '<circle cx="300" cy="430" r="70" fill="#FF1557"/>' + text(35,70,'MAKE ROOM FOR EACH OTHER.',20,PAPER) + text(35,825,'COMMON / 002',18,PAPER) + '</g>'
svg('common',body,'#d3d4d2')

# INDEX: restrained typographic system specimen.
body = text(95,125,'INDEX / TYPE STUDIES',24,INK,500)
body += text(68,565,'Aa',540,INK,550,'letter-spacing="-50"') + text(910,460,'01',270,PINK,450,'letter-spacing="-20"')
body += '<path d="M95 680H1505 M800 730V1090" stroke="#222625" stroke-opacity=".2"/>'
body += text(95,780,'ABCDEFGHIJKLMNOPQRSTUVWXYZ',40) + text(95,855,'abcdefghijklmnopqrstuvwxyz',40)
body += text(95,930,'0123456789 !?&@',40) + text(95,1080,'A SYSTEM WITH ROOM TO BREATHE.',18)
body += text(860,790,'Weight. Space.',42,INK,450,'letter-spacing="-2"') + text(860,855,'Rhythm. Detail.',42,INK,450,'letter-spacing="-2"')
body += text(860,1080,'TYPE / LAYOUT / EXPLORATION',18)
svg('index',body,'#e8e8e6')

fixtures = [
    ('Field', 'field', 'Brand identity', 'A study in ideas taking shape.', 'edition', 'common'),
    ('Edition', 'edition', 'Editorial design', 'A little room for a different perspective.', 'index', 'field'),
    ('Form', 'form', 'Packaging + identity', 'Everyday objects, carefully considered.', 'common', 'edition'),
    ('Orbit', 'orbit', 'Digital + identity', 'An exploration of movement, space and connection.', 'field', 'index'),
    ('Common', 'common', 'Art direction + print', 'Good things happen together.', 'edition', 'form'),
    ('Index', 'index', 'Typography + layout', 'Finding the rhythm between form and function.', 'field', 'orbit')
]

for order,(title,slug,category,intro,second,third) in enumerate(fixtures,1):
    image = f'/uploads/samples/{slug}.svg'
    data = {
        'title': title, 'slug': slug, 'category': category, 'year': '2026', 'order': order,
        'published': True, 'sample': True, 'thumbnail': image,
        'thumbnailAlt': f'{title}: original sample artwork for the portfolio layout',
        'introduction': intro, 'hero': image, 'heroAlt': f'{title} sample design presentation',
        'overviewImage': image, 'overviewAlt': f'{title} sample artwork detail',
        'overview': 'This is a sample project, created to demonstrate the portfolio layout. Replace these images and this text with your own work in the project editor.',
        'problem': 'Use this space to describe the brief, the challenge and what the project needed to achieve.',
        'solution': 'Explain your approach, the decisions behind the design and how the final outcome answers the brief.',
        'links': [],
        'sections': [
            {'type':'text','heading':'The idea','text':'A place for the thinking behind the work. Use this section to tell the story, explain a detail or give the images a little more context.'},
            {'type':'image','heading':'In detail','image':image,'alt':f'{title} sample artwork','caption':'Original sample artwork — replace with your project imagery.'},
            {'type':'pair','heading':'Explorations','items':[{'src':f'/uploads/samples/{second}.svg','alt':'Sample supporting artwork, first layout'},{'src':f'/uploads/samples/{third}.svg','alt':'Sample supporting artwork, second layout'}]},
            {'type':'gallery','heading':'A closer look','items':[{'src':image,'alt':f'{title} sample design','caption':'01 — Sample project presentation'},{'src':f'/uploads/samples/{second}.svg','alt':'Alternative sample presentation','caption':'02 — Supporting visual'},{'src':f'/uploads/samples/{third}.svg','alt':'Another sample presentation','caption':'03 — Supporting visual'}]}
        ]
    }
    (PROJECTS/f'{slug}.json').write_text(json.dumps(data,indent=2)+'\n')

print('Created six original sample projects and SVG artwork.')
