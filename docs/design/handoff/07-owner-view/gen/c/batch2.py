# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
from cgen import *

# ---- Sales 7 days
WEEK = [('Sat', 5, 584200, 561000, ''), ('Sun', 6, 640900, 602300, ''), ('Mon', 7, 401300, 423800, ''), ('Tue', 8, 398700, 410200, ''),
        ('Wed', 9, 433100, 418900, ''), ('Thu', 10, 486920, 502100, ''), ('Fri', 11, 207640, 602800, 'part')]
M = 680000; H = 130
svg = '<path d="M0 140 H326" stroke="#E8E3DD"></path>'
for i, (d, n, v, u, f) in enumerate(WEEK):
    x = 8 + i * 46
    bh = v / M * H; uh = u / M * H
    col = 'fill="#F4A321"' if f else 'fill="#6E140E"'
    svg += f'<rect x="{x}" y="{140-bh:.1f}" width="30" height="{bh:.1f}" rx="6" {col}></rect>'
    svg += f'<path d="M{x-3} {140-uh:.1f} H{x+33}" stroke="#1F1A17" stroke-width="2.2" stroke-linecap="round" opacity="0.55"></path>'
labels = ''.join(f'<span style="width: 46px; text-align: center; display: flex; flex-direction: column"><b style="font: 700 11px {F}">{d}</b><span style="font: 600 10px {F}; color: {MUTE}">{n}</span></span>' for d, n, *_ in WEEK)
total = sum(w[2] for w in WEEK)
rng = ''.join(f'<button style="flex: 1; min-height: 40px; border: 0; border-radius: 12px; background: {"#FFFFFF" if t=="7 days" else "none"}; font: {700 if t=="7 days" else 600} 13px {F}; color: {INK if t=="7 days" else MID}{"; box-shadow: 0 1px 2px #1F1A1714" if t=="7 days" else ""}">{t}</button>' for t in ('Today', 'Yesterday', '7 days', '28 days'))
rng = f'<div role="group" aria-label="Range" style="display: flex; gap: 6px; padding: 4px; border-radius: 16px; background: #E8E3DD">{rng}<button aria-label="Pick dates" style="width: 40px; min-height: 40px; border: 0; border-radius: 12px; background: none; color: {MID}; display: grid; place-items: center">{ic("cal", 18)}</button></div>'
b = header(day='5 – 11 Dec') + tabs('Sales') + rng
b += card(f'''<span style="font: 600 13px {F}; color: {MUTE}">Sales after returns · 7 days</span>
<span class="n" style="font: 800 34px/1.05 {F}; letter-spacing: -0.02em">Rs 3.15 million</span>
<span class="n" style="font: 500 12px {F}; color: {MUTE}">Rs 3,152,760 · 2,241 bills · average Rs 1,407 across days</span>''', gap=4)
b += card(h2('Sales by day', 'best: Sun 6 Dec') + f'<svg viewBox="0 0 326 144" width="326" height="144" role="img" aria-label="Sales per day against each weekday’s usual">{svg}</svg>'
          + f'<div style="display: flex; justify-content: space-between">{labels}</div>'
          + f'<div style="display: flex; flex-wrap: wrap; gap: 8px 14px; font: 600 12px {F}; color: {MID}"><span style="display: flex; align-items: center; gap: 6px"><span style="width: 10px; height: 10px; border-radius: 3px; background: #6E140E"></span>Day</span><span style="display: flex; align-items: center; gap: 6px"><span style="width: 10px; height: 10px; border-radius: 3px; background: #F4A321"></span>Today so far</span><span style="display: flex; align-items: center; gap: 6px"><span style="width: 12px; height: 2px; background: #1F1A17; opacity: 0.55"></span>Usual for that weekday</span></div>'
          + f'<p style="margin: 0; font: 500 12px/1.5 {F}; color: {MUTE}">By-hour is for a single day. Pick Today or Yesterday to see hours.</p>')
pm = [('Cash', 1388400, 44), ('Card', 1104300, 35), ('QR wallet', 293100, 9), ('Bank transfer', total - 1388400 - 1104300 - 293100, 12)]
rows = ''
for name, v, p in pm:
    rows += (f'<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 10px"><span style="font: 600 14px {F}">{name} <span style="color: {MUTE}; font-weight: 500">· {p}%</span></span>'
             f'<span class="n" style="font: 800 14px {F}">Rs {v:,}</span><span style="grid-column: 1 / -1; height: 8px; border-radius: 999px; background: {LINE}"><span style="display: block; width: {round(100*v/1388400)}%; height: 8px; border-radius: 999px; background: {MAROON}"></span></span></div>')
b += card(h2('Money by how it was paid') + rows)
write('CF-SalesWeek.dc.html', page('Sales · 7 days', 390, 1060, b))

# ---- discount drill
def person(name, v, c, mx, med, red=False):
    return (f'<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 10px"><span style="font: 600 14px {F}">{name} <span style="color: {MUTE}; font-weight: 500">· {c} times</span></span>'
            f'<span class="n" style="font: 800 14px {F}{"; color: #A1231B" if red else ""}">Rs {v:,}</span><span style="grid-column: 1 / -1; position: relative; height: 8px; border-radius: 999px; background: {LINE}">'
            f'<span style="display: block; width: {round(100*v/mx)}%; height: 8px; border-radius: 999px; background: {MAROON}"></span>'
            f'<span style="position: absolute; top: -4px; bottom: -4px; left: {round(100*med/mx)}%; width: 2px; background: {INK}"></span></span></div>')
b = back_header('Leakage · Main Boulevard', 'Discounts')
b += card(f'''<span style="font: 600 13px {F}; color: {MUTE}">Discounts · today so far</span>
<span class="n" style="font: 800 34px/1.05 {F}; letter-spacing: -0.02em">Rs 9,840</span>
{chip("↑ 1.6× a usual whole Friday (Rs 6,150)", REDT, "#A1231B", 700, 12)}
<span style="font: 500 12px {F}; color: {MUTE}">14 discounts · usual = 13, 20, 27 Nov, 4 Dec</span>''', gap=6)
b += f'<div style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 16px; background: #FFF3D9; color: #6B4300; font: 600 13px {F}">{ic("eye", 18)}Opened from Needs your eye.</div>'
b += card(h2('Who asked', 'team median Rs 2,750') + person('Ali R.', 3200, 5, 3200, 2750) + person('Hina S.', 1140, 2, 3200, 2750) + person('Omar F.', 2600, 3, 3200, 2750) + person('Sana K.', 2900, 4, 3200, 2750)
          + f'<p style="margin: 0; font: 500 12px {F}; color: {MUTE}">In name order, never ranked. The black line is the team median.</p>')
b += card(h2('Who approved') + person('Omar F.', 8700, 12, 8700, 4920) + person('Zara M.', 1140, 2, 8700, 4920)
          + h2('Reasons') + kv('Regular customer · 6', 'Rs 4,100', True) + kv('Owner guest · 1', 'Rs 2,600') + kv('Complaint · 2', 'Rs 1,660') + kv('Round off · 5', 'Rs 1,480'))
ev = [('2:24 PM', 'Table 7', 980, 'Regular customer', 'Ali R.', 'Omar F.', ''), ('2:02 PM', '#41', 300, 'Round off', 'Sana K.', 'Omar F.', ''),
      ('1:47 PM', 'Table 12', 2600, 'Owner guest', 'Omar F.', 'Omar F.', 'self'), ('1:31 PM', 'Parking SUV', 240, 'Round off', 'Hina S.', 'Zara M.', ''),
      ('1:18 PM', 'Table 3', 1120, 'Complaint', 'Sana K.', 'Omar F.', '')]
er = ''
for i, (t, l, v, r, a, o, fl) in enumerate(ev):
    tag = f'<span style="grid-column: 2 / -1; display: flex"><span style="padding: 4px 10px; border-radius: 999px; background: #FFF3D9; color: #6B4300; font: 700 12px {F}">Self-approved</span></span>' if fl else ''
    er += (f'<div style="display: grid; grid-template-columns: 62px minmax(0, 1fr) auto; gap: 4px 10px; padding: 12px 0; border-top: 1px solid {LINE}">'
           f'<span class="n" style="font: 600 13px {F}; color: {MUTE}">{t}</span><b style="font: 700 14px {F}">{l}</b><span class="n" style="font: 800 14px {F}">{v:,}</span>'
           f'<span style="grid-column: 2 / -1; font: 500 12px/1.5 {F}; color: {MUTE}">{r} · asked by <b style="color: {INK}">{a}</b> · approved by <b style="color: {INK}">{o}</b></span>{tag}</div>')
b += card(h2('Every discount', 'newest first') + er + f'<button style="min-height: 44px; border: 0; border-radius: 14px; background: {TILE}; font: 700 14px {F}; color: {INK}">9 more</button>', gap=0)
write('CF-LeakageDiscount.dc.html', page('Leakage · discounts, landed from Needs your eye', 390, 1720, b))

# ---- cash drill
b = back_header('Leakage · Main Boulevard', 'Cash per shift')
b += f'<div style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 16px; background: #FFF3D9; color: #6B4300; font: 600 13px {F}">{ic("eye", 18)}Opened from Needs your eye. The marked shift is the one.</div>'
sh = f'''<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 10px; padding: 14px 16px; margin: 0 -16px; background: #FFF3D9; box-shadow: inset 4px 0 0 #F4A321; align-items: center">
<b style="font: 800 16px {F}">Bilal A.</b>{chip("Short Rs 2,400", REDT, "#A1231B")}
<span style="grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 8px 0">
<span style="display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: {MUTE}">Expected</span><b class="n" style="font: 800 15px {F}">64,820</b></span>
<span style="display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: {MUTE}">Counted</span><b class="n" style="font: 800 15px {F}">62,420</b></span>
<span style="display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: {MUTE}">Difference</span><b class="n" style="font: 800 15px {F}; color: #A1231B">−2,400</b></span></span>
<span style="grid-column: 1 / -1; font: 500 12px/1.5 {F}; color: {MID}">9:00 AM – 1:05 PM · reason: don’t know · sign-off waiting</span></div>
<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; padding: 14px 0; border-top: 1px solid {LINE}; align-items: center"><b style="font: 700 15px {F}">Hina S.</b>{chip("✓ Exact", GREENT, GREEN)}<span style="grid-column: 1 / -1; font: 500 12px {F}; color: {MUTE}">9:00 AM – 12:00 PM · Rs 18,300</span></div>
<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; padding: 14px 0; border-top: 1px solid {LINE}; align-items: center"><b style="font: 700 15px {F}">Sana K.</b>{chip("Still open", TILE, MID, 700)}<span style="grid-column: 1 / -1; font: 500 12px {F}; color: {MUTE}">Since 1:05 PM</span></div>
<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; padding: 14px 0; border-top: 1px solid {LINE}; align-items: center"><b style="font: 700 15px {F}">Zara M.</b>{chip("Still open", TILE, MID, 700)}<span style="grid-column: 1 / -1; font: 500 12px {F}; color: {MUTE}">Since 12:00 PM</span></div>'''
b += card(h2('Today’s shifts', 'cash difference') + sh, gap=4)
b += card(h2('Wallet not received') + f'<span style="font: 600 14px {F}; color: {MUTE}">None today</span>', gap=6)
write('CF-LeakageCash.dc.html', page('Leakage · cash per shift, landed from Needs your eye', 390, 880, b))

# ---- all branches (15)
CH = [('Airport', 412300, 'up', 6, 18200, 2, 'live'), ('City Centre', 1184300, 'up', 4, 41200, 4, 'live'), ('Harbour', 233800, 'down', 9, 9800, 1, 'live'),
      ('Hilltop', 156200, 'down', 2, 6100, 0, 'live'), ('Lakeside', 298700, 'up', 1, 11300, 1, 'live'), ('Main Boulevard', 207640, 'up', 10, 23000, 5, 'live'),
      ('Mall Road', 655400, 'up', 12, 27900, 3, 'offline'), ('Market Square', 341900, 'same', 0, 12800, 0, 'live'), ('North Park', 187600, 'down', 14, 15400, 2, 'delayed'),
      ('Old Town', 264300, 'up', 3, 8700, 0, 'live'), ('Riverside', 61900, 'new', 0, 2100, 0, 'live'), ('Station', 501200, 'up', 7, 19800, 2, 'live'),
      ('Tech Park', 145800, 'down', 5, 5200, 1, 'live'), ('University', 219400, 'up', 18, 7600, 0, 'live'), ('West End', 377100, 'down', 1, 14900, 1, 'live')]
tot = sum(c[1] for c in CH); lk = sum(c[4] for c in CH); ey = sum(c[5] for c in CH)
cards = ''
for name, v, d, p, l, e, st in CH:
    if d == 'up': dl = chip(f'↑ {p}%', GREENT, GREEN, 800, 11)
    elif d == 'down': dl = chip(f'↓ {p}%', REDT, '#A1231B', 800, 11)
    elif d == 'same': dl = chip('= usual', TILE, MID, 700, 11)
    else: dl = chip('New', TILE, MID, 700, 11)
    stale = st != 'live'
    status = (f'<span style="font: 700 11px {F}; color: #A1231B">{"Hub offline · 9:12 PM" if st=="offline" else "Delayed · 2:04 PM"}</span>' if stale else
              f'<span style="font: 600 11px {F}; color: {MUTE}">{"✓ all clear" if e==0 else f"{e} to look at"}</span>')
    cards += (f'<a href="#" style="border-radius: 20px; background: {CARD}; padding: 14px; display: flex; flex-direction: column; gap: 6px; text-decoration: none; color: inherit; '
              f'{"box-shadow: inset 0 0 0 2px #E8B4AA" if stale else SH}"><b style="font: 800 14px {F}">{name}</b>'
              f'<span class="n" style="font: 800 17px {F}{"; opacity: 0.55" if stale else ""}">Rs {v:,}</span>{dl}{status}</a>')
b = f'''<header style="display: flex; align-items: center; gap: 10px">
<button aria-label="Menu" style="width: 44px; height: 44px; border-radius: 50%; border: 0; background: {CARD}; display: grid; place-items: center; box-shadow: 0 1px 2px #1F1A170F">{ic("menu", 20, 1.9)}</button>
<div style="flex: 1; display: flex; flex-direction: column; gap: 1px"><span style="font: 500 12px {F}; color: {MUTE}">15 branches</span><b style="font: 700 17px {F}">All branches</b></div>
<button style="min-height: 44px; padding: 0 14px; border-radius: 999px; border: 0; background: {CARD}; font: 600 13px {F}; display: flex; align-items: center; gap: 6px; box-shadow: 0 1px 2px #1F1A170F">{ic("cal", 16)}Today · 11 Dec</button></header>'''
b += f'''<section style="border-radius: 28px; background: {MAROON}; color: #FFF4E8; padding: 20px; display: flex; flex-direction: column; gap: 12px; box-shadow: 0 18px 40px #6E140E33">
<span style="font: 600 13px {F}; color: #F1CFC0">15 branches together · so far</span>
<span class="n" style="font: 800 40px/1 {F}; letter-spacing: -0.03em">Rs {tot/1e6:.2f} million</span>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px">
<span style="border-radius: 16px; background: #FFFFFF14; padding: 10px; display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: #F1CFC0">Leakage</span><b class="n" style="font: 800 15px {F}">Rs {lk:,}</b></span>
<span style="border-radius: 16px; background: #FFFFFF14; padding: 10px; display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: #F1CFC0">To look at</span><b class="n" style="font: 800 15px {F}">{ey}</b></span>
<span style="border-radius: 16px; background: #FF8C7A33; padding: 10px; display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: #F1CFC0">Not live</span><b class="n" style="font: 800 15px {F}">2</b></span>
</div></section>'''
b += f'<p style="margin: 0; padding: 0 4px; font: 600 12px {F}; color: {MUTE}">In your branch order · not ranked</p>'
b += f'<section style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">{cards}</section>'
write('CF-AllBranches15.dc.html', page('All branches · 15', 390, 1460, b))

Y = 4800
place([('CF-SalesWeek.dc.html', 0, Y, 390, 1060, 'Sales · 7 days'),
       ('CF-LeakageDiscount.dc.html', 470, Y, 390, 1720, 'Leakage · discounts (from E4)'),
       ('CF-LeakageCash.dc.html', 940, Y, 390, 880, 'Leakage · cash per shift (from E1)'),
       ('CF-AllBranches15.dc.html', 1410, Y, 390, 1460, 'All branches · 15')])
import json
c = json.load(open('project/canvas.json'))
c['notes']['cf_more'] = {'x': 0, 'y': Y - 300, 'text': 'Sales range · drills · chain', 'kind': 'title1', 'maxW': 3200, 'page': 'final'}
json.dump(c, open('project/canvas.json', 'w'), indent=1)
print('ok', tot, lk, ey)
