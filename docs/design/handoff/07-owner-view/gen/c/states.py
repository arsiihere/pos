# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
from cgen import *

def eye_card(rows, right):
    inner = h2('Needs your eye', right) + ''.join(rows)
    return card(inner, pad='18px 16px 6px', gap=4)

# 1 not live
b = header() + tabs('Home') + banner('wifi_off', 'Not live · hub offline since 9:12 PM', 'These figures are as of 9:12 PM, not now. They update by themselves when the branch’s hub is back online.', 'red')
b += hero('Sales after returns · up to 9:12 PM', 'Rs 468,200', up('↓ 6%').replace(SAFF, '#FFFFFF33').replace('#3A0E07', '#FFF4E8') + 'below a usual Friday by 9:12 PM', dim=True, stale=True,
          live='As of 9:12 PM', live_dot='#FF8C7A', lines=['Usual Rs 499,360 · from 13, 20, 27 Nov and 4 Dec'])
b += kpi3([('Total leakage', '31,800', chip('↑ 2.2× usual', REDT, '#A1231B', 700, 11)), ('Bills paid', '309', small('as of 9:12 PM')), ('Average bill', '1,515', small('net ÷ bills'))])
b += eye_card([alert('Not live', 'Hub offline since 9:12 PM', '', True, 'wifi_off', first=True),
               alert('Cash short · Bilal A.’s shift', 'Urgent · counted 1:05 PM · don’t know', '−2,400', True, 'warn'),
               alert('Discounts 1.6× usual', '14 so far · usual day Rs 6,150', '9,840', icon='pct'),
               alert('Void after bill printed', 'Table 4 · Chicken burger × 2', '1,380', icon='print')], '2 urgent · 2 to check')
write('CF-HomeNotLive.dc.html', page('Home · not live', 390, 1240, b))

# 2 morning + yesterday
y = f'''<section style="border-radius: 28px; background: #231C18; color: #F6EEE6; padding: 20px; display: flex; flex-direction: column; gap: 10px">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px"><span style="font: 700 13px {F}; color: #CDBFB2">Yesterday · Thu 10 Dec · DR-0341</span><span style="font: 600 11px {F}; color: #CDBFB2">closed 12:48 AM</span></div>
<span class="n" style="font: 800 36px/1 {F}; letter-spacing: -0.02em">Rs 486,920</span>
<span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 500 14px {F}"><span style="padding: 4px 10px; border-radius: 999px; background: #FFFFFF26; font-weight: 800">↓ 3%</span>below a usual whole Thursday</span>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding-top: 10px; border-top: 1px solid #FFFFFF1F">
<span style="display: flex; flex-direction: column; gap: 2px"><span style="font: 600 11px {F}; color: #CDBFB2">Bills</span><b class="n" style="font: 800 16px {F}">312</b></span>
<span style="display: flex; flex-direction: column; gap: 2px"><span style="font: 600 11px {F}; color: #CDBFB2">Leakage</span><b class="n" style="font: 800 16px {F}">17,400</b></span>
<span style="display: flex; flex-direction: column; gap: 2px"><span style="font: 600 11px {F}; color: #CDBFB2">To look at</span><b class="n" style="font: 800 16px {F}">2</b></span>
</div>
<a href="#" style="min-height: 44px; border-radius: 14px; background: #F6EEE6; color: #231C18; display: flex; align-items: center; justify-content: center; gap: 6px; font: 800 14px {F}; text-decoration: none">Open yesterday {ic('right', 16, 2.4)}</a>
<span style="font: 500 11px {F}; color: #A89A8D">Shown while today is just starting.</span>
</section>'''
b = header(day='Today · 11 Dec') + tabs('Home') + y
b += hero('Today · sales so far', 'Rs 6,300', up('↓ 4%').replace(SAFF, '#FFFFFF33').replace('#3A0E07', '#FFF4E8') + 'vs a usual Friday by 9:00 AM', chart=False, live='Live · 9:14 AM', lines=['7 bills · day started 9:02 AM'])
b += card(f'<div style="display: flex; align-items: center; gap: 12px; color: {GREEN}">{ic("check", 22, 2.4)}<b style="font: 800 15px {F}">All clear so far today</b></div>', pad='16px')
write('CF-HomeMorning.dc.html', page('Home · morning, yesterday on top', 390, 900, b))

# 3 closed day (night theme)
b = header(day='Fri 11 Dec · DR-0342') + tabs('Home')
b += hero('Day closed · 12:41 AM · DR-0342', 'Rs 612,480', up('↑ 2%') + 'above a usual whole Friday', live='Closed', live_dot='#CDBFB2',
          lines=['Usual Rs 602,800 · 13, 20, 27 Nov, 4 Dec', '402 bills · nothing can change now'], link='3 things to look at')
b += kpi3([('Total leakage', '38,900', chip('↑ 2.6× usual', REDT, '#A1231B', 700, 11)), ('Bills paid', '402', small('whole day')), ('Average bill', '1,524', small('net ÷ bills'))])
b += eye_card([alert('Cash short · Bilal A.’s shift', 'Urgent · counted 1:05 PM · don’t know', '−2,400', True, 'cash', first=True),
               alert('Discounts 1.6× usual', '22 today · usual day Rs 6,150', '13,700', icon='pct'),
               alert('Void after bill printed', 'Table 4 · Chicken burger × 2', '1,380', icon='print')], '1 urgent · 2 to check')
write('CF-HomeClosedNight.dc.html', night(page('Home · closed day', 390, 1190, b), 'Home · after day close · night theme'))

# 4 new branch
bars = ''
days = [('Sat', 38400), ('Sun', 52700), ('Mon', 41200), ('Tue', 44900), ('Wed', 49800), ('Thu', 57300), ('Fri', 61900)]
for i, (d, v) in enumerate(days):
    today = i == len(days) - 1
    bars += (f'<div style="flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px"><span class="n" style="font: 700 11px {F}; color: {MUTE}">{v//1000}K</span>'
             f'<span style="width: 100%; height: {round(70*v/61900)}px; border-radius: 8px; background: {SAFF if today else MAROON}"></span><span style="font: 700 11px {F}; color: {MUTE}">{d}</span></div>')
b = header('Riverside') + tabs('Home')
b += hero('Sales after returns · so far', 'Rs 61,900', '<span style="padding: 4px 10px; border-radius: 999px; background: #FFFFFF26; font-weight: 800">New branch</span>no comparison yet', chart=False,
          lines=['Comparisons start after 2 of each weekday · Fridays from 25 Dec'])
b += card(h2('This branch’s days so far', '7 days · Rs 346,200') + f'<div style="display: flex; align-items: flex-end; gap: 8px; height: 110px">{bars}</div>'
          + f'<p style="margin: 0; font: 600 13px {F}">Best day so far: today, Rs 61,900.</p>')
b += kpi3([('Total leakage', '2,100', small('no usual yet')), ('Bills paid', '52', small('today')), ('Average bill', '1,190', small('net ÷ bills'))])
b += card(f'<div style="display: flex; align-items: center; gap: 12px; color: {GREEN}">{ic("check", 22, 2.4)}<b style="font: 800 15px {F}">All clear so far today</b></div>', pad='16px')
write('CF-HomeNewBranch.dc.html', page('Home · new branch', 390, 980, b))

# 5 building
sk = ''.join(f'<div style="border-radius: 22px; background: {CARD}; padding: 14px; display: flex; flex-direction: column; gap: 10px; {SH}"><span style="height: 12px; width: 60%; border-radius: 6px; background: #EFEAE4"></span><span style="height: 22px; width: 80%; border-radius: 8px; background: #EFEAE4"></span></div>' for _ in range(3))
b = header(day='Mon 2 Nov') + tabs('Home')
b += card(f'''<div style="display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; padding: 20px 6px">
<span style="width: 56px; height: 56px; border-radius: 18px; background: #E5F1FB; color: #1D5FA0; display: grid; place-items: center">{ic('sync', 28)}</span>
<b style="font: 800 18px {F}">Preparing older days (14 left)</b>
<span style="font: 500 13px/1.55 {F}; color: {MUTE}">The branch’s hub prepares one past day a minute. Mon 2 Nov will be ready in about 14 minutes. Nothing is lost.</span>
<span style="width: 220px; height: 8px; border-radius: 999px; background: #EFEAE4"><span style="display: block; width: 38%; height: 8px; border-radius: 999px; background: #1D5FA0"></span></span>
</div>''')
b += f'<section style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px">{sk}</section>'
write('CF-HomeBuilding.dc.html', page('Home · preparing older days', 390, 700, b))

# 6 earlier hub
b = header('City Centre', day='Tue 1 Dec') + tabs('Home')
b += banner('layers', 'From an earlier hub · not closed', 'This day was recorded by the branch’s earlier hub before it was replaced. It never closed there, so these are its figures up to 4:18 PM.', 'blue')
b += hero('Sales after returns · up to 4:18 PM', 'Rs 289,400', '<span style="padding: 4px 10px; border-radius: 999px; background: #FFFFFF26; font-weight: 800">Earlier hub</span>no comparison for an unclosed day', chart=False, live='As of 4:18 PM', live_dot='#9CC4F0',
          lines=['196 bills · average Rs 1,477'])
b += kpi3([('Total leakage', '9,300', small('up to 4:18 PM')), ('Bills paid', '196', small('up to 4:18 PM')), ('Average bill', '1,477', small('net ÷ bills'))])
b += eye_card([alert('Cash short · Zara M.’s shift', 'Urgent · counted 3:02 PM · don’t know', '−800', True, 'cash', first=True)], '1 urgent')
write('CF-HomeEarlierHub.dc.html', page('Home · day from an earlier hub', 390, 1000, b))

# 7 session picker (sheet over a dimmed Home)
rows = [('Today · Fri 11 Dec', '<span style="color: #1F7A50; font-weight: 700">● live</span>', 'Rs 207,640', True),
        ('Thu 10 Dec', 'DR-0341', 'Rs 486,920', False), ('Wed 9 Dec', 'DR-0340', 'Rs 433,100', False), ('Tue 8 Dec', 'DR-0339', 'Rs 398,700', False),
        ('Mon 7 Dec', 'DR-0338', 'Rs 401,300', False),
        ('Sat 5 Dec · DR-0337', '<span style="padding: 2px 8px; border-radius: 999px; background: #F4E3C8; color: #6B4300; font-weight: 700">2nd day on this date</span>', 'Rs 421,300', False),
        ('Sat 5 Dec · DR-0336', '1st day on this date · closed 3:12 PM', 'Rs 162,900', False),
        ('Fri 4 Dec', 'DR-0335', 'Rs 598,300', False),
        ('Mon 2 Nov', '<span style="color: #1D5FA0; font-weight: 700">Preparing…</span>', '—', False)]
lst = ''
for t, s, v, sel in rows:
    lst += (f'<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; min-height: 56px; padding: 8px 20px; {"background: #F4EBE6; box-shadow: inset 4px 0 0 #6E140E; " if sel else ""}border-top: 1px solid {LINE}">'
            f'<b style="font: 700 15px {F}">{t}</b><span class="n" style="grid-row: 1 / 3; grid-column: 2; font: 800 15px {F}">{v}</span><span style="font: 500 12px {F}; color: {MUTE}">{s}</span></div>')
base = header() + tabs('Home') + hero('Sales after returns · so far', 'Rs 207,640', up('↑ 10%') + 'above a usual Friday by 2:30 PM')
sheet = (f'<div style="position: absolute; inset: 0; background: #1F1A1780"></div>'
         f'<section role="dialog" aria-label="Pick a day" style="position: absolute; left: 0; right: 0; bottom: 0; border-radius: 28px 28px 0 0; background: {CARD}; padding: 10px 0 16px; display: flex; flex-direction: column">'
         f'<span style="width: 44px; height: 5px; border-radius: 3px; background: #D9D1C8; align-self: center; margin-bottom: 10px"></span>'
         f'<div style="display: flex; justify-content: space-between; align-items: center; padding: 0 20px 12px"><b style="font: 800 20px {F}">Pick a day</b>'
         f'<button style="min-height: 40px; padding: 0 16px; border-radius: 999px; border: 0; background: {TILE}; font: 700 14px {F}; color: {INK}">Close</button></div>{lst}</section>')
write('CF-SessionPicker.dc.html', page('Pick a day', 390, 844, base + sheet))

X0, Y = 0, 3400
place([('CF-HomeNotLive.dc.html', 0, Y, 390, 1240, 'Home · not live'),
       ('CF-HomeMorning.dc.html', 470, Y, 390, 900, 'Home · 9 AM, yesterday on top'),
       ('CF-HomeClosedNight.dc.html', 940, Y, 390, 1190, 'Home · after day close (night)'),
       ('CF-HomeNewBranch.dc.html', 1410, Y, 390, 980, 'Home · new branch'),
       ('CF-HomeBuilding.dc.html', 1880, Y, 390, 700, 'Home · preparing older days'),
       ('CF-HomeEarlierHub.dc.html', 2350, Y, 390, 1000, 'Home · day from an earlier hub'),
       ('CF-SessionPicker.dc.html', 2820, Y, 390, 844, 'Pick a day')])
import json
c = json.load(open('project/canvas.json'))
c['notes']['cf_states'] = {'x': 0, 'y': Y - 300, 'text': 'Home · every state', 'kind': 'title1', 'maxW': 3200, 'page': 'final'}
json.dump(c, open('project/canvas.json', 'w'), indent=1)
print('ok')
