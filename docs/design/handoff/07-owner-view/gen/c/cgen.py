# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
"""Direction C artboard generator: the same styles as the hand-written CF-*.dc.html artboards."""
import json, os

P = os.path.join(os.path.dirname(__file__), 'project')
F = "'Plus Jakarta Sans', sans-serif"
INK, MUTE, MID, BG, CARD, LINE, TILE = '#1F1A17', '#6F6862', '#4A433D', '#F1EEEA', '#FFFFFF', '#F1EEEA', '#F4F1ED'
MAROON, SAFF, RED, REDT, GREEN, GREENT = '#6E140E', '#F4A321', '#B3261E', '#FCE8E3', '#1F7A50', '#E4F3EB'
SH = 'box-shadow: 0 1px 2px #1F1A170D'

ICON = {
    'menu': '<path d="M4 7h16M4 12h16M4 17h10"></path>',
    'down': '<path d="M6 9l6 6 6-6"></path>',
    'right': '<path d="M9 6l6 6-6 6"></path>',
    'back': '<path d="M15 5l-7 7 7 7"></path>',
    'cal': '<path d="M4 6h16v14H4z"></path><path d="M4 10h16M8 3v4M16 3v4"></path>',
    'warn': '<path d="M12 3l10 18H2z"></path><path d="M12 10v5M12 18v.01"></path>',
    'pct': '<path d="M19 5L5 19"></path><circle cx="7" cy="7" r="2"></circle><circle cx="17" cy="17" r="2"></circle>',
    'print': '<path d="M7 9V3h10v6"></path><path d="M5 17H3v-7h18v7h-2"></path><path d="M7 14h10v7H7z"></path>',
    'clock': '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
    'qr': '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z"></path>',
    'cash': '<path d="M3 7h18v10H3z"></path><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"></path>',
    'wifi_off': '<path d="M2 8.5a15 15 0 0 1 20 0"></path><path d="M5 12a10 10 0 0 1 14 0"></path><path d="M8.5 15.5a5 5 0 0 1 7 0"></path><path d="M12 19v.01"></path><path d="M3 3l18 18"></path>',
    'sync': '<path d="M20 12a8 8 0 0 1-14 5.3"></path><path d="M4 12a8 8 0 0 1 14-5.3"></path><path d="M18 3v4h-4"></path><path d="M6 21v-4h4"></path>',
    'layers': '<path d="M12 3l9 5-9 5-9-5z"></path><path d="M3 13l9 5 9-5"></path>',
    'check': '<path d="M5 12.5l4.5 4.5L19 7.5"></path>',
    'eye': '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle>',
    'key': '<path d="M14 10a4 4 0 1 0-4 4"></path><path d="M14 10l7 7"></path><path d="M18 14l2-2"></path>',
    'chart': '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"></path>',
    'screen': '<path d="M3 4h18v12H3z"></path><path d="M8 20h8M12 16v4"></path>',
    'user': '<circle cx="12" cy="8.5" r="4"></circle><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"></path>',
    'lock': '<path d="M6 11h12v10H6z"></path><path d="M8 11V8a4 4 0 0 1 8 0v3"></path>',
    'box': '<path d="M3 7l9-4 9 4-9 4z"></path><path d="M3 7v10l9 4 9-4V7"></path><path d="M12 11v10"></path>',
    'gauge': '<path d="M4 18a8 8 0 1 1 16 0"></path><path d="M12 18l4-6"></path>',
    'store': '<path d="M3 9l2-5h14l2 5"></path><path d="M4 9v11h16V9"></path><path d="M3 9h18"></path>',
}


def ic(name, size=20, sw=2, color='currentColor'):
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="{sw}" '
            f'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICON[name]}</svg>')


def page(title, w, h, body, lang='en', bg=BG, pad='14px 16px 32px', gap=16, dirattr=''):
    fonts = 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800'
    if lang == 'ur':
        fonts += '&family=Noto+Nastaliq+Urdu:wght@400;600;700'
    return f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?{fonts}&display=swap" rel="stylesheet">
<style>
body{{margin:0}}
a{{color:#6E140E}}a:hover{{color:#4F0E0A}}
.n{{font-variant-numeric:tabular-nums}}
</style>
</helmet>
<div{dirattr} style="width: {w}px; height: {h}px; box-sizing: border-box; background: {bg}; color: {INK}; font-family: 'Plus Jakarta Sans', system-ui, sans-serif; display: flex; flex-direction: column; gap: {gap}px; padding: {pad}; position: relative; overflow: hidden">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''


def header(branch='Main Boulevard', day='Today · 11 Dec', label='Branch'):
    return f'''<header style="display: flex; align-items: center; gap: 10px">
<button aria-label="Menu" style="width: 44px; height: 44px; border-radius: 50%; border: 0; background: {CARD}; color: {INK}; display: grid; place-items: center; box-shadow: 0 1px 2px #1F1A170F">{ic('menu', 20, 1.9)}</button>
<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px">
<span style="font: 500 12px {F}; color: {MUTE}">{label}</span>
<button style="align-self: flex-start; border: 0; background: none; padding: 0; min-height: 24px; font: 700 17px {F}; color: {INK}; display: flex; align-items: center; gap: 4px">{branch} {ic('down', 16, 2.2)}</button>
</div>
<button style="min-height: 44px; padding: 0 14px; border-radius: 999px; border: 0; background: {CARD}; font: 600 13px {F}; color: {INK}; display: flex; align-items: center; gap: 6px; box-shadow: 0 1px 2px #1F1A170F">{ic('cal', 16)}{day}</button>
</header>'''


def back_header(top, title):
    return f'''<header style="display: flex; align-items: center; gap: 10px">
<a href="#" aria-label="Back" style="width: 44px; height: 44px; border-radius: 50%; background: {CARD}; color: {INK}; display: grid; place-items: center; box-shadow: 0 1px 2px #1F1A170F">{ic('back', 20, 2.2)}</a>
<div style="display: flex; flex-direction: column; gap: 1px"><span style="font: 500 12px {F}; color: {MUTE}">{top}</span><b style="font: 700 17px {F}">{title}</b></div>
</header>'''


def tabs(active='Home', names=('Home', 'Sales', 'Leakage')):
    out = ''
    for n in names:
        on = n == active
        out += (f'<a href="#" style="min-height: 40px; padding: 0 18px; display: grid; place-items: center; border-radius: 999px; '
                f'background: {INK if on else CARD}; color: {"#FFFFFF" if on else MID}; font: {700 if on else 600} 14px {F}; text-decoration: none">{n}</a>')
    return f'<nav aria-label="Dashboard" style="display: flex; gap: 8px">{out}</nav>'


def card(inner, pad='18px 16px', gap=12, extra=''):
    return f'<section style="border-radius: 26px; background: {CARD}; padding: {pad}; {SH}; display: flex; flex-direction: column; gap: {gap}px{extra}">{inner}</section>'


def h2(t, right=''):
    r = f'<span style="font: 700 12px {F}; color: {MUTE}">{right}</span>' if right else ''
    return f'<div style="display: flex; justify-content: space-between; align-items: baseline; gap: 10px"><h2 style="margin: 0; font: 800 18px {F}">{t}</h2>{r}</div>'


def chip(text, bg, fg, weight=800, size=12):
    return f'<span style="align-self: flex-start; padding: 4px 10px; border-radius: 999px; background: {bg}; color: {fg}; font: {weight} {size}px {F}; white-space: nowrap">{text}</span>'


def alert(title, sub, amount='', urgent=False, icon='pct', first=False, hl=False):
    bt = '' if first else f'border-top: 1px solid {LINE}; '
    tile = f'background: {REDT}; color: {RED}' if urgent else f'background: {TILE}; color: {MID}'
    subc = RED if urgent else MUTE
    amt = f'<span class="n" style="font: 800 14px {F}; color: {RED if urgent else INK}">{amount}</span>' if amount else '<span></span>'
    bg = 'background: #FFF3D9; box-shadow: inset 4px 0 0 #F4A321; margin: 0 -16px; padding-inline: 16px; ' if hl else ''
    return (f'<a href="#" style="display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 12px 2px; {bt}{bg}text-decoration: none; color: inherit">'
            f'<span style="width: 40px; height: 40px; border-radius: 14px; {tile}; display: grid; place-items: center">{ic(icon)}</span>'
            f'<span style="display: flex; flex-direction: column; gap: 2px"><b style="font: 700 14px {F}">{title}</b><span style="font: 500 12px/1.45 {F}; color: {subc}">{sub}</span></span>{amt}</a>')


def kpi3(items):
    out = ''
    for label, val, foot in items:
        out += (f'<div style="border-radius: 22px; background: {CARD}; padding: 14px; display: flex; flex-direction: column; gap: 6px; {SH}">'
                f'<span style="font: 600 12px {F}; color: {MUTE}">{label}</span><span class="n" style="font: 800 19px {F}">{val}</span>{foot}</div>')
    return f'<section style="display: grid; grid-template-columns: repeat({len(items)}, minmax(0, 1fr)); gap: 10px">{out}</section>'


def small(t, color=MUTE):
    return f'<span style="font: 600 11px {F}; color: {color}">{t}</span>'


def kv(left, right, first=False, bold=False):
    bt = '' if first else f'border-top: 1px solid {LINE}; '
    return (f'<div style="display: flex; justify-content: space-between; gap: 10px; padding: 10px 0; {bt}font: {800 if bold else 600} 14px {F}">'
            f'<span>{left}</span><span class="n" style="font-weight: 800">{right}</span></div>')


def banner(icon, title, body, tone='red'):
    bg, fg, bd = {'red': (REDT, '#8F1D16', '#E8B4AA'), 'amber': ('#FFF3D9', '#6B4300', '#F0D08A'), 'blue': ('#E5F1FB', '#1D4F86', '#B9D3EE'), 'green': (GREENT, '#17603F', '#B5DBC6')}[tone]
    return (f'<div role="status" style="display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border-radius: 20px; background: {bg}; color: {fg}; box-shadow: inset 0 0 0 1.5px {bd}">'
            f'<span style="flex: none; margin-top: 1px">{ic(icon, 20)}</span><span style="display: flex; flex-direction: column; gap: 2px"><b style="font: 800 14px {F}">{title}</b>'
            f'<span style="font: 500 13px/1.5 {F}">{body}</span></span></div>')


def hero(label, value, delta_html, chart=True, dim=False, live='Live · 2:31 PM', live_dot='#7FE3AE', lines=(), link='', stale=False):
    op = 'opacity: 0.55; ' if dim else ''
    ch = ''
    if chart:
        ch = ('<svg viewBox="0 0 310 96" width="310" height="96" role="img" aria-label="Sales so far against a usual Friday" style="margin-top: 8px; ' + op + '">'
              '<path d="M0 94 L31 92 L62 88 L93 81 L124 70 L155 56 L186 48 L217 42 L248 33 L279 23 L310 15" fill="none" stroke="#F1CFC0" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="4 5"></path>'
              + ('<path d="M0 94 L31 91 L62 86 L93 77 L124 65 L155 50 L186 41 L217 35 L248 28 L262 26" fill="none" stroke="#F4A321" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path><circle cx="262" cy="26" r="5.5" fill="#F4A321" stroke="#6E140E" stroke-width="3"></circle>'
                 if stale else
                 '<path d="M0 94 L31 91 L62 86 L93 77 L124 65 L137 61" fill="none" stroke="#F4A321" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path><circle cx="137" cy="61" r="5.5" fill="#F4A321" stroke="#6E140E" stroke-width="3"></circle>')
              + '</svg>')
    ls = ''.join(f'<p class="n" style="margin: 2px 0 0; font: 500 12px/1.5 {F}; color: #F1CFC0">{l}</p>' for l in lines)
    lk = (f'<a href="#" style="margin-top: 8px; min-height: 44px; padding: 0 14px; border-radius: 14px; background: #FFFFFF1A; color: #FFF4E8; display: flex; align-items: center; justify-content: space-between; font: 700 14px {F}; text-decoration: none">{link}{ic("down", 18, 2.2)}</a>' if link else '')
    return f'''<section style="border-radius: 28px; background: {MAROON}; color: #FFF4E8; padding: 20px 20px 18px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 18px 40px #6E140E33">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px"><span style="font: 600 13px {F}; color: #F1CFC0">{label}</span><span style="display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; background: #FFFFFF1F; font: 600 11px {F}; white-space: nowrap"><span style="width: 6px; height: 6px; border-radius: 50%; background: {live_dot}"></span>{live}</span></div>
<p class="n" style="margin: 4px 0 0; font: 800 44px/1 {F}; letter-spacing: -0.03em; {op}">{value}</p>
<p style="margin: 6px 0 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font: 500 14px {F}; {op}">{delta_html}</p>
{ch}{ls}{lk}
</section>'''


def up(t):
    return f'<span style="padding: 4px 10px; border-radius: 999px; background: {SAFF}; color: #3A0E07; font-weight: 800">{t}</span>'


def write(name, html):
    with open(os.path.join(P, name), 'w') as fh:
        fh.write(html)


def place(entries):
    """entries: [(file, x, y, w, h, title)] on page final."""
    c = json.load(open(os.path.join(P, 'canvas.json')))
    for f, x, y, w, h, t in entries:
        c['boards'][f] = {'x': x, 'y': y, 'w': w, 'h': h, 'title': t, 'page': 'final'}
        if f not in c['order']:
            c['order'].append(f)
    json.dump(c, open(os.path.join(P, 'canvas.json'), 'w'), indent=1)


NIGHT = [('border-top: 1px solid #F1EEEA', 'border-top: 1px solid #2A231E'), ('#F1EEEA', '#110E0C'), ('background: #FFFFFF;', 'background: #1C1714;'),
         ('#1F1A170F', '#00000000'), ('#1F1A170D', '#00000000'), ('#1F1A1714', '#00000000'), ('#1F1A17', '#F3ECE3'), ('#6F6862', '#A99D91'), ('#4A433D', '#D4C8BC'), ('#F4F1ED', '#2A231E'),
         ('#FCE8E3', '#3A1A14'), ('#B3261E', '#FF8C7A'), ('#A1231B', '#FF8C7A'), ('#E8E3DD', '#241E1A'), ('#5F5852', '#8F8479'), ('#E9E3DC', '#3A322C'), ('#D5CCC2', '#4A403A'),
         ('#E4F3EB', '#10291C'), ('#1F7A50', '#82E8B9'), ('#FFF3D9', '#33270F'), ('#6B4300', '#F4C26A'), ('#9A5800', '#F4C26A'),
         ('box-shadow: 0 18px 40px #6E140E33', 'box-shadow: 0 18px 40px #00000066'), ('#231C18', '#2A1F1A')]


def night(src_html, title):
    n = src_html
    # active pills: dark ink pill → light pill
    n = n.replace('background: #1F1A17; color: #FFFFFF;', 'background: @@LIGHT@@; color: #110E0C;')
    for a, b in NIGHT:
        n = n.replace(a, b)
    n = n.replace('@@LIGHT@@', '#F3ECE3')
    import re
    n = re.sub(r'<title>[^<]*</title>', f'<title>{title}</title>', n, count=1)
    return n
