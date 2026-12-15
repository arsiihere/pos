# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
from cgen import *
import re, json

def eye_card(rows, right):
    return card(h2('Needs your eye', right) + ''.join(rows), pad='18px 16px 6px', gap=4)

# ---- 1. split the combined unpaid / not received line in the normal Leakage frames (9 kinds)
for f, line, ur in ()[:0] or (('CF-Leakage', '#F1EEEA', False), ('CF-LeakageNight', '#2A231E', False), ('CF-LeakageUrdu', '#F1EEEA', True)):
    p = f'project/{f}.dc.html'; s = open(p).read()
    if ur:
        old = '<span>بغیر ادائیگی حوالے · والٹ کی رقم نہیں ملی</span><span>آج کوئی نہیں</span></div>'
        new = ('<span>بغیر ادائیگی حوالے</span><span>آج کوئی نہیں</span></div>\n'
               + re.search(r'<div style="display: flex; justify-content: space-between; gap: 10px; padding: 12px 0; border-top: 1px solid #F1EEEA; font: 600 13px [^>]*>', s).group(0)
               + '<span>والٹ کی رقم نہیں ملی</span><span>آج کوئی نہیں</span></div>')
    else:
        old = '<span>Handed over unpaid · Wallet not received</span><span>None today</span></div>'
        div = re.search(r'<div style="display: flex; justify-content: space-between; gap: 10px; padding: 12px 0; border-top: 1px solid ' + line + r'; font: 600 13px [^>]*>(?=<span>Handed)', s).group(0)
        new = '<span>Handed over unpaid</span><span>None today</span></div>\n' + div + '<span>Wallet not received</span><span>None today</span></div>'
    assert s.count(old) == 1, f
    s = s.replace(old, new); open(p, 'w').write(s)

# ---- 2. Leakage busy: 9 kinds; Not received by shift
K = [('Discounts', '64,300', '58 times · 1.7× usual', 'pct', False), ('Free items', '11,200', '19 times', 'box', False),
     ('Bills reopened', '18,450', '12 times', 'sync', False), ('Returns', '9,800', '7 times', 'back', False),
     ('Void value <span style="font-weight: 500; color: #6F6862">(not on the day report)</span>', '21,340', '26 times · 4 after bill printed', 'print', False),
     ('Handed over unpaid', '3,200', '1 time · approved by Omar F.', 'user', False),
     ('Cash short', '7,900', '3 shifts', 'cash', True), ('Wallet not received', '4,500', '2 payments · Ali R.’s shift · marked by Omar F.', 'qr', True),
     ('Waste', '23,300', '14 stock items', 'box', False)]
vals = [int(v.replace(',', '')) for _, v, *_ in K]
assert sum(vals) == 163990 and len(K) == 9
kr = ''.join(alert(t, s, v, u, i, first=(k == 0), hl=(t == 'Wallet not received')) for k, (t, v, s, i, u) in enumerate(K))
hero_l = f'''<section style="border-radius: 28px; background: #231C18; color: #F6EEE6; padding: 20px; display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; justify-content: space-between"><span style="font: 600 13px {F}; color: #CDBFB2">Total leakage · so far</span><span style="font: 600 11px {F}; color: #CDBFB2">as of 10:48 PM</span></div>
<span class="n" style="font: 800 42px/1 {F}; letter-spacing: -0.03em">Rs 163,990</span>
<span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 500 14px {F}"><span style="padding: 4px 10px; border-radius: 999px; background: #FF8C7A; color: #3A0E07; font-weight: 800">↑ 1.7× usual</span>a usual whole Friday is Rs 96,400</span>
<p style="margin: 4px 0 0; font: 500 12px/1.55 {F}; color: #CDBFB2">All the kinds below added up. Void value is food voided before it was billed. It isn’t on the day report, so this total is more than the day report’s losses.</p></section>'''
nr = card(h2('Wallet not received', 'by shift') + f'''
<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; padding: 12px 16px; margin: 0 -16px; background: #FFF3D9; box-shadow: inset 4px 0 0 #F4A321">
<b style="font: 800 15px {F}">Ali R.’s shift</b><span class="n" style="font: 800 15px {F}; color: #A1231B">Rs 4,500</span>
<span style="grid-column: 1 / -1; font: 500 12px/1.5 {F}; color: {MID}">2 wallet payments · marked by Omar F. at 4:40 PM · shift 12:00 – 4:12 PM</span></div>
<span style="font: 500 12px/1.5 {F}; color: {MUTE}">Other shifts: none.</span>''', gap=8)
banner_eye = f'<div style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 16px; background: #FFF3D9; color: #6B4300; font: 600 13px {F}">{ic("eye", 18)}Opened from Needs your eye. The marked shift is the one.</div>'
b = header('City Centre') + tabs('Leakage') + hero_l + card(kr, pad='6px 16px', gap=0)
write('CF-LeakageBusy.dc.html', page('Leakage · busy branch, all 9 kinds', 390, 1100, b))
b = header('City Centre') + tabs('Leakage') + banner_eye + nr + card(kr, pad='6px 16px', gap=0)
write('CF-LeakageNotReceived.dc.html', page('Leakage · Wallet not received, landed from Needs your eye (E3)', 390, 1080, b))

# ---- 3. Home busy: 12 rows + "3 more", severity then Rs
U = [('9 payments to verify', 'Urgent · wallet / bank · oldest 2 h 40 min', '18,750', 'qr', 'leakage:to_verify'),
     ('Wallet not received', 'Urgent · 2 payments · Ali R.’s shift · marked by Omar F.', '4,500', 'qr', 'leakage:not_received:shift'),
     ('Cash short · Ali R.’s shift', 'Urgent · counted 4:12 PM · wrong change given', '−4,100', 'cash', 'leakage:cash:shift'),
     ('Cash short · Zara M.’s shift', 'Urgent · counted 7:40 PM · don’t know', '−2,300', 'cash', 'leakage:cash:shift'),
     ('PRA refused 2 invoices', 'Urgent · fix on the hub’s Fiscal page', '', 'warn', 'home')]
C = [('Discounts 1.7× usual', 'Rs 64,300 so far · usual day Rs 37,800', '64,300', 'pct'),
     ('Bill open too long', 'Table 21 · open 96 min', '7,980', 'clock'),
     ('Bill open too long', 'Table 6 · open 81 min', '5,420', 'clock'),
     ('Bill reopened', '#311 · complaint · Omar F.', '3,650', 'sync'),
     ('Void after bill printed', 'Table 14 · Grilled fish × 2 · Hina S.', '2,600', 'print'),
     ('Void after bill printed', '#288 · Club sandwich × 3 · Ali R.', '1,650', 'print'),
     ('Cash short · Sana K.’s shift', 'counted 9:55 PM · don’t know', '−1,500', 'cash')]
al = ''
for k, (t, s, a, i, tg) in enumerate(U):
    al += alert(t, s, a, True, i, first=(k == 0)).replace('<a href="#"', f'<a href="#" data-target="{tg}"', 1)
for t, s, a, i in C:
    al += alert(t, s, a, False, i)
assert al.count('<a href') == 12
al += f'<button style="margin: 6px 0 10px; min-height: 44px; border: 0; border-radius: 14px; background: {TILE}; font: 700 14px {F}; color: {INK}">3 more</button>'
b = header('City Centre', 'Today · 11 Dec') + tabs('Home')
b += hero('Sales after returns · so far', 'Rs 3,184,600', up('↑ 6%') + 'above a usual Friday by 10:30 PM', live='Live · 10:48 PM', stale=True,
          lines=['Usual Rs 3,004,300 · from 13, 20, 27 Nov and 4 Dec'])
b += kpi3([('Total leakage', '163,990', chip('↑ 1.7× usual', REDT, '#A1231B', 700, 11)), ('Bills paid', '2,046', small('today')), ('Average bill', '1,557', small('net ÷ bills'))])
b += eye_card([al], '5 urgent · 10 to check')
write('CF-HomeBusy.dc.html', page('Home · busy branch', 390, 1680, b))

# ---- 4. Leakage at 1280 (tablet landscape), normal day, 9 kinds
K2 = [('Discounts', '9,840', '14 times · 1.6× usual', 'pct', False), ('Free items', '1,650', '3 times', 'box', False), ('Bills reopened', '2,280', '2 times', 'sync', False),
      ('Returns', '1,150', '1 time', 'back', False), ('Void value <span style="font-weight: 500; color: #6F6862">(not on the day report)</span>', '3,720', '5 times · 1 after bill printed', 'print', False),
      ('Handed over unpaid', '0', 'None today', 'user', False), ('Cash short', '2,400', '1 shift · Bilal A.', 'cash', True),
      ('Wallet not received', '0', 'None today', 'qr', False), ('Waste', '1,960', '4 times', 'box', False)]
assert sum(int(v.replace(',', '')) for _, v, *_ in K2) == 23000
kr2 = ''.join(alert(t, s, ('—' if v == '0' else v), u, i, first=(k == 0)) for k, (t, v, s, i, u) in enumerate(K2))
hero2 = hero_l.replace('Rs 163,990', 'Rs 23,000').replace('as of 10:48 PM', 'as of 2:31 PM').replace('↑ 1.7× usual', '↑ 1.6× usual').replace('Rs 96,400', 'Rs 14,700')
cashc = card(h2('Cash per shift', 'cash difference') + kv('Bilal A. · 9:00 AM – 1:05 PM', '<span style="color: #A1231B">−2,400</span>', True) + kv('Hina S. · 9:00 AM – 12:00 PM', '<span style="color: #1F7A50">Exact</span>') + kv('Sana K. · Zara M.', 'Still open'), gap=4)
side = cashc + card(h2('To verify') + kv('2 wallet payments · oldest since 1:51 PM', 'Rs 3,150', True), gap=4) + card(h2('Waste by stock item') + kv('Chicken', '1,120', True) + kv('Bread buns', '480') + kv('Milk', '360'), gap=4)
body = header() + tabs('Leakage') + f'<div style="display: grid; grid-template-columns: 1.1fr 1fr; gap: 20px; align-items: start"><div style="display: flex; flex-direction: column; gap: 16px">{hero2}{card(kr2, pad="6px 16px", gap=0)}</div><div style="display: flex; flex-direction: column; gap: 16px">{side}</div></div>'
write('CF-LeakageTablet.dc.html', page('Leakage · tablet landscape', 1280, 1000, body, pad='20px 28px', gap=16))

c = json.load(open('project/canvas.json'))
c['boards']['CF-LeakageBusy.dc.html']['h'] = 1100
c['boards']['CF-HomeBusy.dc.html']['h'] = 1680
json.dump(c, open('project/canvas.json', 'w'), indent=1)
place([('CF-LeakageNotReceived.dc.html', 3760, 12300, 390, 1080, 'Leakage · Wallet not received (from E3)'),
       ('CF-LeakageTablet.dc.html', 2892, 14100, 1280, 1000, 'Leakage · tablet landscape (1280)')])
c = json.load(open('project/canvas.json'))
c['notes']['cf_e3'] = {'x': 470, 'y': 12300 + 1700, 'text': 'Wallet not received (E3) → opens CF-LeakageNotReceived on that shift', 'kind': 'note', 'maxW': 390, 'page': 'final'}
json.dump(c, open('project/canvas.json', 'w'), indent=1)
print('ok')
