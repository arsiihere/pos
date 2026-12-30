"""Top-down dishes as SVG with lighting filters -> transparent PNG 900px. Stand-ins for real photos."""
import random, math, sys
from playwright.sync_api import sync_playwright
DEF='''<defs>
<filter id="meat" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="4" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="34" result="d"/><feGaussianBlur in="d" stdDeviation="9" result="b"/><feColorMatrix in="b" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="a"/><feComposite in="a" in2="n" operator="arithmetic" k1=".7" k2=".55" k3="0" result="h"/><feSpecularLighting in="h" surfaceScale="11" specularConstant="1.05" specularExponent="24" lighting-color="#ffe2b0" result="s"><feDistantLight azimuth="235" elevation="48"/></feSpecularLighting><feDiffuseLighting in="h" surfaceScale="9" diffuseConstant="1.15" lighting-color="#fff" result="l"><feDistantLight azimuth="235" elevation="55"/></feDiffuseLighting><feComposite in="d" in2="l" operator="arithmetic" k1="1.15" k2=".1" result="c"/><feComposite in="s" in2="d" operator="in" result="si"/><feMerge result="m"><feMergeNode in="c"/><feMergeNode in="si"/></feMerge><feComposite in="m" in2="d" operator="in"/></filter>
<filter id="gravy" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".018 .022" numOctaves="5" seed="9" result="n"/><feDiffuseLighting in="n" surfaceScale="22" diffuseConstant="1.15" lighting-color="#fff" result="l"><feDistantLight azimuth="230" elevation="52"/></feDiffuseLighting><feSpecularLighting in="n" surfaceScale="16" specularConstant=".9" specularExponent="30" lighting-color="#ffd58a" result="s"><feDistantLight azimuth="230" elevation="50"/></feSpecularLighting><feComposite in="SourceGraphic" in2="l" operator="arithmetic" k1="1.1" k2=".05" result="c"/><feComposite in="s" in2="SourceGraphic" operator="in" result="si"/><feMerge result="m"><feMergeNode in="c"/><feMergeNode in="si"/></feMerge><feComposite in="m" in2="SourceGraphic" operator="in"/></filter>
<filter id="cream" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".009" numOctaves="3" seed="21" result="n"/><feDiffuseLighting in="n" surfaceScale="16" diffuseConstant="1.12" lighting-color="#fff" result="l"><feDistantLight azimuth="230" elevation="58"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="l" operator="arithmetic" k1="1.05" k2=".05" result="m"/><feComposite in="m" in2="SourceGraphic" operator="in"/></filter>
<filter id="silk" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".006 .009" numOctaves="2" seed="7" result="n"/><feDiffuseLighting in="n" surfaceScale="13" diffuseConstant="1.15" lighting-color="#fff" result="l"><feDistantLight azimuth="230" elevation="56"/></feDiffuseLighting><feSpecularLighting in="n" surfaceScale="15" specularConstant=".6" specularExponent="22" lighting-color="#fff0c8" result="s"><feDistantLight azimuth="230" elevation="50"/></feSpecularLighting><feComposite in="SourceGraphic" in2="l" operator="arithmetic" k1="1.1" k2=".05" result="c"/><feMerge result="m"><feMergeNode in="c"/><feMergeNode in="s"/></feMerge><feComposite in="m" in2="SourceGraphic" operator="in"/></filter><filter id="bread" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="4" seed="12" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="38" result="d"/><feGaussianBlur in="d" stdDeviation="16" result="b"/><feColorMatrix in="b" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="a"/><feComposite in="a" in2="n" operator="arithmetic" k1=".5" k2=".7" result="h"/><feDiffuseLighting in="h" surfaceScale="20" diffuseConstant="1.1" lighting-color="#fff" result="l"><feDistantLight azimuth="235" elevation="56"/></feDiffuseLighting><feComposite in="d" in2="l" operator="arithmetic" k1="1.12" k2=".06" result="m"/><feComposite in="m" in2="d" operator="in"/></filter>
<filter id="char" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="40"/><feGaussianBlur stdDeviation="3.5"/></filter>
<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="9" dy="13" stdDeviation="11" flood-color="#200500" flood-opacity=".6"/></filter><filter id="ss" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="3" dy="4" stdDeviation="3" flood-color="#200500" flood-opacity=".6"/></filter>
<filter id="iron" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="2" result="n"/><feDiffuseLighting in="n" surfaceScale="2.2" lighting-color="#fff" result="l"><feDistantLight azimuth="230" elevation="60"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="l" operator="arithmetic" k1="1.1" k2=".1" result="m"/><feComposite in="m" in2="SourceGraphic" operator="in"/></filter>
<radialGradient id="wok"><stop offset=".78" stop-color="#17110f"/><stop offset=".9" stop-color="#3b302b"/><stop offset=".95" stop-color="#6d5c52"/><stop offset="1" stop-color="#1d1512"/></radialGradient>
<radialGradient id="gr"><stop offset="0" stop-color="#d4501a"/><stop offset=".7" stop-color="#b8330e"/><stop offset="1" stop-color="#7a1a06"/></radialGradient>
<radialGradient id="gm"><stop offset="0" stop-color="#8e3d14"/><stop offset="1" stop-color="#4a1706"/></radialGradient>
<radialGradient id="gh"><stop offset="0" stop-color="#f0c27a"/><stop offset=".75" stop-color="#dc9c4c"/><stop offset="1" stop-color="#a86322"/></radialGradient>
<radialGradient id="clay"><stop offset=".74" stop-color="#6e2f16"/><stop offset=".86" stop-color="#b65a2e"/><stop offset=".93" stop-color="#d98351"/><stop offset="1" stop-color="#7c371a"/></radialGradient>
<linearGradient id="steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fdfdfb"/><stop offset=".3" stop-color="#b9bcbc"/><stop offset=".5" stop-color="#f3f4f2"/><stop offset=".75" stop-color="#8e9394"/><stop offset="1" stop-color="#e4e6e5"/></linearGradient>
</defs>'''
R=random.Random
def spots(r,n,rad):
    o=[]
    for _ in range(400):
        a=r.random()*6.283; d=rad*math.sqrt(r.random()); p=(450+d*math.cos(a),450+d*math.sin(a))
        o.append(p)
        if len(o)==n: break
    return o
def blob(r,x,y,s,f):
    n=9; pts=[(x+s*(.75+.5*r.random())*math.cos(i/n*6.283)*1.15,y+s*(.75+.5*r.random())*math.sin(i/n*6.283)) for i in range(n)]
    d='M'+' '.join(f'{(pts[i][0]+pts[(i+1)%n][0])/2:.0f} {(pts[i][1]+pts[(i+1)%n][1])/2:.0f} Q{pts[(i+1)%n][0]:.0f} {pts[(i+1)%n][1]:.0f}' for i in range(n))+f' {(pts[0][0]+pts[1][0])/2:.0f} {(pts[0][1]+pts[1][1])/2:.0f}Z'
    return f'<path d="{d}" fill="{f}"/>'
def ginger(r,n,rad):
    s=''
    for x,y in spots(r,n,rad):
        a=r.random()*180; l=r.uniform(26,44); s+=f'<g transform="translate({x:.0f} {y:.0f}) rotate({a:.0f})"><path d="M{-l} 3Q0 {r.uniform(-14,14):.0f} {l} -2" stroke="#c99a3a" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M{-l} 1Q0 {r.uniform(-12,12):.0f} {l} -4" stroke="#ffe9a3" stroke-width="7" fill="none" stroke-linecap="round"/></g>'
    return f'<g filter="url(#ss)">{s}</g>'
def leaf(r,n,rad,sc=1):
    s=''
    for x,y in spots(r,n,rad):
        a=r.random()*360; k=sc*r.uniform(.8,1.3); c=r.choice(['#3f8f2b','#2f7a22','#58a83a'])
        s+=f'<g transform="translate({x:.0f} {y:.0f}) rotate({a:.0f}) scale({k:.2f})"><path d="M0 26Q2 8 0 0" stroke="#5c9a3c" stroke-width="3" fill="none"/>'+''.join(f'<path transform="rotate({t})" d="M0 0C-13 -7 -14 -20 -7 -25C-4 -20 -1 -23 0 -28C2 -23 5 -20 8 -25C14 -19 12 -7 0 0Z" fill="{c}"/><path transform="rotate({t})" d="M0 -2L0 -20" stroke="#9fd37a" stroke-width="1.3"/>' for t in(-68,0,68))+'</g>'
    return f'<g filter="url(#ss)">{s}</g>'
def chili(x,y,a,l=120,c=('#1f6b1c','#4fae35')):
    return f'<g filter="url(#sh)" transform="translate({x} {y}) rotate({a})"><path d="M{-l} 0C{-l*.5} -30 {l*.4} -26 {l} 14C{l*.4} 14 {-l*.5} 22 {-l} 0Z" fill="{c[0]}"/><path d="M{-l*.85} -4C{-l*.4} -21 {l*.3} -18 {l*.8} 6" stroke="{c[1]}" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M{-l*.6} -11Q{-l*.1} -20 {l*.3} -11" stroke="#d9f5bd" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M{-l} 0q-18 -4 -26 -16" stroke="#6b8f3a" stroke-width="8" fill="none" stroke-linecap="round"/></g>'
def karahi(seed,g,cols,n):
    r=R(seed); h='<g fill="none" stroke="#2a211d" stroke-width="30"><path d="M70 370C-10 380 -10 520 70 530"/><path d="M830 370C910 380 910 520 830 530"/></g><g fill="none" stroke="#75655b" stroke-width="5"><path d="M66 360C-22 372 -22 528 66 540"/><path d="M834 360C922 372 922 528 834 540"/></g>'
    m=''.join(blob(r,450+rr*math.cos(t),450+rr*math.sin(t),r.uniform(62,84),r.choice(cols)) for rr,t in [(0,0)]+[(150,i*6.283/6+.3) for i in range(6)]+[(265,i*6.283/n) for i in range(n)])
    return h+f'<circle cx="450" cy="450" r="400" fill="url(#wok)" filter="url(#iron)"/><circle cx="450" cy="450" r="352" fill="#120c0a"/><circle cx="450" cy="450" r="340" fill="url(#{g})" filter="url(#gravy)"/><g filter="url(#sh)"><g filter="url(#meat)">{m}</g></g>'+ginger(r,13,215)+leaf(r,11,250,1.15)+chili(330,300,-28)+chili(585,560,150,105)
def handi():
    r=R(5); m=''.join(blob(r,x,y,r.uniform(52,72),r.choice(['#c98a48','#b87436','#d79a58'])) for x,y in((340,360),(520,320),(610,470),(440,520),(320,540),(520,620)))
    sw='<path d="M260 430C330 330 480 360 470 450S600 600 660 480" stroke="#fff6e2" stroke-width="17" fill="none" stroke-linecap="round" opacity=".92"/><path d="M300 610C380 560 430 660 540 650" stroke="#fff6e2" stroke-width="12" fill="none" stroke-linecap="round" opacity=".85"/>'
    return f'<circle cx="450" cy="450" r="410" fill="url(#clay)" filter="url(#iron)"/><circle cx="450" cy="450" r="320" fill="#4a1d0a"/><circle cx="450" cy="450" r="308" fill="url(#gh)" filter="url(#silk)"/><g filter="url(#sh)"><g filter="url(#meat)">{m}</g></g><g filter="url(#ss)">{sw}</g>'+leaf(r,9,215,1.1)+ginger(r,7,190)+chili(600,350,60,85,('#8f1409','#e0412a'))
def naan():
    r=R(8); b='<path d="M450 60C660 70 800 260 790 480C780 700 640 850 450 850C250 850 115 700 112 480C110 260 240 55 450 60Z"'
    ch=''.join(f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="{r.uniform(16,48):.0f}" ry="{r.uniform(12,32):.0f}" fill="{r.choice(["#7a4015","#5f2c0c","#a86325"])}" opacity="{r.uniform(.35,.75):.2f}"/>' for x,y in spots(r,30,300))
    se=''.join(f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="8" ry="5" transform="rotate({r.random()*180:.0f} {x:.0f} {y:.0f})" fill="#fff3cf"/>' for x,y in spots(r,60,290))
    return f'<g filter="url(#sh)"><g filter="url(#bread)">{b} fill="#d08a3a"/><path transform="translate(450 455) scale(.88) translate(-450 -455)" d="M450 60C660 70 800 260 790 480C780 700 640 850 450 850C250 850 115 700 112 480C110 260 240 55 450 60Z" fill="#f0cb86"/></g></g><g filter="url(#char)">{ch}</g><g filter="url(#ss)">{se}</g>'+leaf(r,8,250,.7)
def raita():
    r=R(3); cu=''.join(f'<g transform="translate({x:.0f} {y:.0f}) rotate({r.random()*90:.0f})"><rect x="-17" y="-17" width="34" height="34" rx="8" fill="#cfe6a8"/><path d="M-17 13h34v4q0 0-6 0h-22z" fill="#4c8c35"/></g>' for x,y in spots(r,11,215))
    pw=''.join(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r.uniform(1.5,5):.1f}" fill="{r.choice(["#b0451a","#7a2c10","#5b2a12"])}" opacity=".8"/>' for x,y in spots(r,150,150))
    return f'<circle cx="450" cy="450" r="400" fill="url(#steel)"/><circle cx="450" cy="450" r="372" fill="#7d8283"/><circle cx="450" cy="450" r="345" fill="url(#steel)"/><circle cx="450" cy="450" r="326" fill="#fbf7ec" filter="url(#cream)"/><g filter="url(#ss)">{cu}</g>{pw}'+leaf(r,7,190,1.25)
def seekh():
    r=R(6); s=''
    for i,y in enumerate((210,370,530,690)):
        sp=''.join(f'<circle cx="{r.uniform(130,770):.0f}" cy="{y+r.uniform(-42,42):.0f}" r="{r.uniform(4,10):.0f}" fill="{r.choice(["#3b7a22","#2a0f05","#e0a050"])}"/>' for _ in range(34))
        s+=f'<g transform="rotate({(-3,2,-2,3)[i]} 450 {y})"><rect x="20" y="{y-6}" width="860" height="12" rx="6" fill="url(#steel)"/><g filter="url(#sh)"><g filter="url(#meat)"><rect x="105" y="{y-54}" width="690" height="108" rx="54" fill="#8a3a14"/></g></g><g filter="url(#char)" opacity=".75">'+''.join(f'<ellipse cx="{x}" cy="{y+r.uniform(-20,20):.0f}" rx="34" ry="17" fill="#2b0d04"/>' for x in(190,330,480,610,720))+f'</g>{sp}</g>'
    return s+leaf(r,6,260,1.2)
def lassi():
    r=R(2); return '<circle cx="450" cy="450" r="380" fill="url(#steel)"/><circle cx="450" cy="450" r="345" fill="#6f7475"/><circle cx="450" cy="450" r="330" fill="#fffaf0" filter="url(#cream)"/>'+''.join(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r.uniform(5,22):.0f}" fill="#fff" stroke="#e8dcc4" stroke-width="3"/>' for x,y in spots(r,60,300))+''.join(f'<path transform="translate({x:.0f} {y:.0f}) rotate({r.random()*180:.0f})" d="M-24 0Q0 -13 24 0Q0 13 -24 0Z" fill="{r.choice(["#8db24c","#b9cf73","#e7c98d"])}"/>' for x,y in spots(r,22,170))
D=dict(chicken=lambda:karahi(1,'gr',['#c2521c','#a83e12','#d2702c','#b4481a'],10),mutton=lambda:karahi(14,'gm',['#7a3212','#5e220a','#8f4319'],9),handi=handi,naan=naan,raita=raita,seekh=seekh,lassi=lassi)
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport=dict(width=900,height=900))
    for k,f in D.items():
        pg.set_content(f'<body style="margin:0;background:transparent"><svg id=s width=900 height=900 viewBox="-30 -10 960 960">{DEF}{f()}</svg>'); pg.locator('#s').screenshot(path=f'{k}.png',omit_background=True)
    b.close()
from PIL import Image
im=Image.new('RGB',(1600,800),'#e9e3d6')
for i,k in enumerate(D): a=Image.open(k+'.png').resize((390,390)); im.paste(a,(i%4*400+5,i//4*400+5),a)
im.save('sheet.png')
