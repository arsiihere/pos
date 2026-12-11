# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
from cgen import *
import re, json

def eye_card(rows, right):
    return card(h2('Needs your eye', right) + ''.join(rows), pad='18px 16px 6px', gap=4)
def down(t): return f'<span style="padding: 4px 10px; border-radius: 999px; background: #FFFFFF33; color: #FFF4E8; font-weight: 800">{t}</span>'

# 1 empty
b = header() + tabs('Home')
b += hero('Sales after returns · so far', 'Rs 0', '<span style="padding: 4px 10px; border-radius: 999px; background: #FFFFFF26; font-weight: 800">Day started 9:02 AM</span>no bills yet', chart=False, live='Live · 9:03 AM')
b += card(f'''<div style="display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 18px 6px">
<span style="width: 56px; height: 56px; border-radius: 18px; background: {TILE}; color: {MID}; display: grid; place-items: center">{ic('clock', 28)}</span>
<b style="font: 800 17px {F}">No bills yet today</b><span style="font: 500 13px/1.55 {F}; color: {MUTE}">The first paid bill shows here within a minute.</span></div>''')
b += card(f'<div style="display: flex; align-items: center; gap: 12px; color: {GREEN}">{ic("check", 22, 2.4)}<b style="font: 800 15px {F}">All clear so far today</b></div>', pad='16px')
write('CF-HomeEmpty.dc.html', page('Home · day started, no bills', 390, 640, b))

# 2 busy
rows = [('Cash short · Ali R.’s shift', 'Urgent · counted 4:12 PM · wrong change given', '−4,100', True, 'cash'),
        ('Wallet not received', 'Urgent · 2 payments · marked by Omar F.', '4,500', True, 'qr'),
        ('9 payments to verify', 'Urgent · wallet / bank · oldest 2 h 40 min', '18,750', True, 'qr'),
        ('Cash short · Zara M.’s shift', 'Urgent · counted 7:40 PM · don’t know', '−2,300', True, 'cash'),
        ('PRA refused 2 invoices', 'Urgent · fix on the hub’s Fiscal page', '', True, 'warn'),
        ('Discounts 1.7× usual', 'Rs 64,300 so far · usual day Rs 37,800', '64,300', False, 'pct'),
        ('Bill open too long', 'Table 21 · open 96 min', '7,980', False, 'clock'),
        ('Bill reopened', '#311 · complaint · Omar F.', '3,650', False, 'sync'),
        ('Void after bill printed', 'Table 14 · Grilled fish × 2 · Hina S.', '2,600', False, 'print')]
al = ''.join(alert(t, s, a, u, i, first=(k == 0)) for k, (t, s, a, u, i) in enumerate(rows))
al += f'<button style="margin: 6px 0 10px; min-height: 44px; border: 0; border-radius: 14px; background: {TILE}; font: 700 14px {F}; color: {INK}">6 more</button>'
b = header('City Centre', 'Today · 11 Dec') + tabs('Home')
b += hero('Sales after returns · so far', 'Rs 3,184,600', up('↑ 6%') + 'above a usual Friday by 10:30 PM', live='Live · 10:48 PM', stale=True,
          lines=['Usual Rs 3,004,300 · from 13, 20, 27 Nov and 4 Dec'])
b += kpi3([('Total leakage', '163,990', chip('↑ 1.7× usual', REDT, '#A1231B', 700, 11)), ('Bills paid', '2,046', small('today')), ('Average bill', '1,557', small('net ÷ bills'))])
b += eye_card([al], '5 urgent · 10 to check')
write('CF-HomeBusy.dc.html', page('Home · busy branch', 390, 1500, b))

# 3 second day on a date
b = header(day='Sat 5 Dec · 2nd') + tabs('Home')
b += banner('layers', '2nd day on this date', 'The first day on 5 Dec (DR-0336) closed at 3:12 PM. These figures are for this day only. Pick the first day from the day list.', 'blue')
b += hero('Day closed · 1:02 AM · DR-0337', 'Rs 421,300', up('↑ 3%') + 'above a usual whole Saturday', live='Closed', live_dot='#CDBFB2', chart=False,
          lines=['Usual Rs 409,000 · 7, 14, 21, 28 Nov', '286 bills · started 3:20 PM'])
b += kpi3([('Total leakage', '12,600', chip('= usual', TILE, MID, 700, 11)), ('Bills paid', '286', small('this day')), ('Average bill', '1,473', small('net ÷ bills'))])
b += eye_card([alert('Discounts 1.4× usual', '11 · usual day Rs 6,600', '9,300', icon='pct', first=True)], '1 to check')
write('CF-HomeDay2.dc.html', page('Home · 2nd day on the same date', 390, 960, b))

# 4 error
b = header() + tabs('Home')
b += card(f'''<div style="display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; padding: 26px 6px">
<span style="width: 56px; height: 56px; border-radius: 18px; background: {REDT}; color: {RED}; display: grid; place-items: center">{ic('wifi_off', 28)}</span>
<b style="font: 800 18px {F}">Couldn’t load this day</b><span style="font: 500 13px/1.55 {F}; color: {MUTE}">Your phone couldn’t reach the owner app. Nothing is lost at the branch.</span>
<button style="min-height: 48px; padding: 0 28px; border-radius: 16px; border: 0; background: {SAFF}; font: 800 15px {F}; color: #3A0E07">Try again</button></div>''')
write('CF-HomeError.dc.html', page('Home · could not load', 390, 520, b))

# 5 brand skin (white label) from CF-Home
s = open('project/CF-Home.dc.html').read()
for a, c in [('#6E140E33', '#1C2B4A33'), ('#6E140E', '#1C2B4A'), ('#4F0E0A', '#101A30'), ('#F4A321', '#3CC2A0'), ('#3A0E07', '#06261E'), ('#F1CFC0', '#C9D5EA'), ('#FFF4E8', '#F2F6FC')]:
    s = s.replace(a, c)
s = re.sub(r'<title>[^<]*</title>', '<title>Home · another restaurant’s skin</title>', s, count=1)
write('CF-HomeBrand.dc.html', s)

# 6 sources (stickies on Home)
def st(t): return f'<span style="align-self: flex-start; padding: 2px 6px; border-radius: 4px; background: #FFE98A; color: #3D3200; font: 600 10px ui-monospace, Menlo, monospace; border: 1px dashed #B39A00">{t}</span>'
b = header() + st('owner-days · branch picker / session') + tabs('Home')
b += hero('Sales after returns · so far', 'Rs 207,640', up('↑ 10%') + 'above a usual Friday by 2:30 PM', lines=['Usual Rs 188,877 · from 13, 20, 27 Nov and 4 Dec'])
b += st('money.sales_minor · vs baseline.hours (clock, v0.9.2 A3) · baseline.dates[]')
b += kpi3([('Total leakage', '23,000', chip('↑ 1.6× usual', REDT, '#A1231B', 700, 11) + st('Σ leaks[kind].value_minor')), ('Bills paid', '138', small('today') + st('money.bills')), ('Average bill', '1,505', small('net ÷ bills') + st('sales ÷ bills'))])
b += eye_card([alert('Cash short · Bilal A.’s shift', 'Urgent · counted 1:05 PM · don’t know', '−2,400', True, 'cash', first=True) + st('rules[E1] → cash.shifts[].variance_minor'),
               alert('Discounts 1.6× usual', '14 so far · usual day Rs 6,150', '9,840', icon='pct') + st('rules[E4] → leaks.discount (whole day)'),
               alert('Void after bill printed', 'Table 4 · Chicken burger × 2', '1,380', icon='print') + st('rules[E6] → evidence.void[] (v0.9.2 A2)'),
               alert('QR wallet to verify', '2 payments · oldest since 1:51 PM', '3,150', icon='qr') + st('live.to_verify (open day only)')], '1 urgent · 3 to check')
b += card(h2('Open now') + kv('Still open · 6 bills', 'Rs 22,086', True) + st('live.open_bills[].amount_minor (v0.9.2 A6)') + kv('Tax authority · sent / waiting / refused', '131 / 7 / 0') + st('live.fiscal.{acked,pending,rejected}'), gap=4)
write('CF-HomeSources.dc.html', page('Home · where each figure comes from', 390, 1400, b))

# 7 sales custom range > 31
cal = ''
for d in range(1, 31):
    sel = True
    cal += f'<span class="n" style="height: 36px; display: grid; place-items: center; border-radius: 10px; background: {"#F4EBE6" if sel else "none"}; font: 700 13px {F}; color: {MAROON}">{d}</span>'
base = header(day='1 Nov – 11 Dec') + tabs('Sales')
sheet = f'''<div style="position: absolute; inset: 0; background: #1F1A1780"></div>
<section role="dialog" aria-label="Pick dates" style="position: absolute; left: 0; right: 0; bottom: 0; border-radius: 28px 28px 0 0; background: {CARD}; padding: 10px 20px 20px; display: flex; flex-direction: column; gap: 14px">
<span style="width: 44px; height: 5px; border-radius: 3px; background: #D9D1C8; align-self: center"></span>
<div style="display: flex; justify-content: space-between; align-items: center"><b style="font: 800 20px {F}">Pick dates</b><button style="min-height: 40px; padding: 0 16px; border-radius: 999px; border: 0; background: {TILE}; font: 700 14px {F}; color: {INK}">Close</button></div>
<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px">
<span style="border-radius: 16px; background: {TILE}; padding: 10px 14px; display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: {MUTE}">From</span><b style="font: 800 15px {F}">Sun 1 Nov</b></span>
<span style="border-radius: 16px; background: {TILE}; padding: 10px 14px; display: flex; flex-direction: column"><span style="font: 600 11px {F}; color: {MUTE}">To</span><b style="font: 800 15px {F}">Fri 11 Dec</b></span></div>
<b style="font: 800 15px {F}">November</b>
<div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px">{cal}</div>
<div role="alert" style="display: flex; gap: 10px; align-items: center; padding: 12px 14px; border-radius: 16px; background: {REDT}; color: #8F1D16; font: 700 14px {F}">{ic('warn', 18)}Pick 31 days or fewer. These are 41 days.</div>
<button disabled style="min-height: 52px; border-radius: 16px; border: 0; background: #EFEAE4; font: 800 15px {F}; color: #A39A92">Show 41 days</button>
<span style="font: 500 12px {F}; color: {MUTE}; text-align: center">Up to 31 days at a time.</span></section>'''
write('CF-SalesCustom.dc.html', page('Sales · pick dates, too many days', 390, 844, base + sheet))

# 8 leakage busy
K = [('Discounts', '64,300', '58 times · 1.7× usual', 'pct', True), ('Free items', '11,200', '19 times', 'box', False), ('Bills reopened', '18,450', '12 times', 'sync', False),
     ('Returns', '9,800', '7 times', 'back', False), ('Void value', '21,340', '26 times · 4 after bill printed', 'print', True), ('Cash short', '7,900', '3 shifts', 'cash', True),
     ('Handed over unpaid', '4,500', '2 times · wallet not received', 'qr', True), ('Waste', '26,500', '14 stock items', 'box', False)]
kr = ''
for i, (t, v, sub, icn, hot) in enumerate(K):
    lab = t if t != 'Void value' else 'Void value <span style="font-weight: 500; color: #6F6862">(not on the day report)</span>'
    kr += alert(lab, sub, v, hot and t in ('Cash short', 'Handed over unpaid'), icn, first=(i == 0))
b = header('City Centre') + tabs('Leakage')
b += f'''<section style="border-radius: 28px; background: #231C18; color: #F6EEE6; padding: 20px; display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; justify-content: space-between"><span style="font: 600 13px {F}; color: #CDBFB2">Total leakage · so far</span><span style="font: 600 11px {F}; color: #CDBFB2">as of 10:48 PM</span></div>
<span class="n" style="font: 800 42px/1 {F}; letter-spacing: -0.03em">Rs 163,990</span>
<span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 500 14px {F}"><span style="padding: 4px 10px; border-radius: 999px; background: #FF8C7A; color: #3A0E07; font-weight: 800">↑ 1.7× usual</span>a usual whole Friday is Rs 96,400</span>
<p style="margin: 4px 0 0; font: 500 12px/1.55 {F}; color: #CDBFB2">All the kinds below added up. Void value is food voided before it was billed. It isn’t on the day report, so this total is more than the day report’s losses.</p></section>'''
b += card(kr, pad='6px 16px', gap=0)
write('CF-LeakageBusy.dc.html', page('Leakage · busy branch, every kind', 390, 1120, b))

# ---- hub
def hub_top(crumb, title, right=''):
    return f'''<header style="display: flex; align-items: center; gap: 14px; padding: 4px 4px 0">
<span style="width: 44px; height: 44px; border-radius: 14px; background: {MAROON}; color: #FFF4E8; display: grid; place-items: center; font: 800 16px {F}">AC</span>
<div style="flex: 1; display: flex; flex-direction: column; gap: 1px"><span style="font: 500 13px {F}; color: {MUTE}">{crumb}</span><b style="font: 800 22px {F}">{title}</b></div>{right}</header>'''
src = open('project/CF-HubAdmin.dc.html').read()
fail = (f'<div role="alert" style="position: absolute; left: 50%; bottom: 32px; transform: translateX(-50%); width: 620px; display: flex; gap: 12px; align-items: flex-start; padding: 16px 18px; border-radius: 20px; background: {CARD}; box-shadow: 0 20px 50px #1F1A1733, inset 0 0 0 1.5px #E8B4AA">'
        f'<span style="width: 40px; height: 40px; flex: none; border-radius: 14px; background: {REDT}; color: {RED}; display: grid; place-items: center">{ic("wifi_off", 20)}</span>'
        f'<span style="flex: 1; display: flex; flex-direction: column; gap: 2px"><b style="font: 800 15px {F}">Reset didn’t happen</b><span style="font: 500 13px/1.5 {F}; color: {MID}">Couldn’t reach the cloud. Nothing changed. Try again when the internet is back.</span></span>'
        f'<button style="min-height: 40px; padding: 0 16px; border-radius: 12px; border: 0; background: {TILE}; font: 700 14px {F}; color: {INK}">OK</button></div>')
s = src.replace('\n</div>\n</x-dc>', '\n' + fail + '\n</div>\n</x-dc>', 1)
s = re.sub(r'<title>[^<]*</title>', '<title>Hub admin · reset failed</title>', s, count=1)
assert fail in s
write('CF-HubResetFailed.dc.html', s)
b = hub_top('Arif Chatkhara · Main Boulevard', 'Owner view', f'<span style="display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 16px; border-radius: 999px; background: {CARD}; font: 600 14px {F}">{ic("user", 18)}Ali R. · Cashier</span>')
b += f'''<section style="align-self: center; margin-top: 60px; width: 520px; border-radius: 28px; background: {CARD}; padding: 32px; {SH}; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px">
<span style="width: 60px; height: 60px; border-radius: 20px; background: {TILE}; color: {MID}; display: grid; place-items: center">{ic('lock', 30)}</span>
<b style="font: 800 22px {F}">You can’t see the owner view</b><span style="font: 500 15px/1.6 {F}; color: {MID}">It needs the “View reports” permission. Ask the owner to add it to your role.</span>
<a href="#" style="margin-top: 6px; min-height: 48px; padding: 0 22px; border-radius: 16px; background: {TILE}; display: flex; align-items: center; gap: 6px; font: 700 15px {F}; color: {INK}; text-decoration: none">{ic('back', 18, 2.2)}Hub admin</a></section>'''
write('CF-HubOwnerNoPermission.dc.html', page('Hub · owner page, no permission', 1366, 768, b, pad='24px 32px', gap=20))

# fix hub owner chart width: scale x by 1.8 into a 558-wide viewBox
f = 'project/CF-HubOwnerPage.dc.html'; s = open(f).read()
m = re.search(r'<svg viewBox="0 0 310 96" width="310" height="96".*?</svg>', s, re.S)
sv = m.group(0)
sv2 = re.sub(r'([ML]) ?(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)', lambda q: f'{q.group(1)}{float(q.group(2))*1.8:g} {float(q.group(3))*1.25:g}', sv)
sv2 = re.sub(r'cx="(\d+)" cy="(\d+)"', lambda q: f'cx="{int(q.group(1))*1.8:g}" cy="{int(q.group(2))*1.25:g}"', sv2)
sv2 = sv2.replace('viewBox="0 0 310 96" width="310" height="96"', 'viewBox="0 0 558 120" width="100%" height="120" preserveAspectRatio="xMidYMid meet"')
s = s.replace(sv, sv2); open(f, 'w').write(s)

Y = 12300
place([('CF-HomeEmpty.dc.html', 0, Y, 390, 640, 'Home · no bills yet'), ('CF-HomeBusy.dc.html', 470, Y, 390, 1500, 'Home · busy branch'),
       ('CF-HomeDay2.dc.html', 940, Y, 390, 960, 'Home · 2nd day on a date'), ('CF-HomeError.dc.html', 1410, Y, 390, 520, 'Home · could not load'),
       ('CF-HomeBrand.dc.html', 1880, Y, 390, 1560, 'Home · another restaurant’s skin'), ('CF-HomeSources.dc.html', 2350, Y, 390, 1400, 'Home · sources'),
       ('CF-SalesCustom.dc.html', 2820, Y, 390, 844, 'Sales · pick dates (> 31)'), ('CF-LeakageBusy.dc.html', 3290, Y, 390, 1120, 'Leakage · busy, every kind'),
       ('CF-HubResetFailed.dc.html', 0, Y + 1800, 1366, 768, 'Hub admin · reset failed'), ('CF-HubOwnerNoPermission.dc.html', 1446, Y + 1800, 1366, 768, 'Hub · no permission')])
c = json.load(open('project/canvas.json'))
c['notes']['cf_rest'] = {'x': 0, 'y': Y - 300, 'text': 'Edge states · white label · sources', 'kind': 'title1', 'maxW': 3600, 'page': 'final'}
json.dump(c, open('project/canvas.json', 'w'), indent=1)
print('ok')
