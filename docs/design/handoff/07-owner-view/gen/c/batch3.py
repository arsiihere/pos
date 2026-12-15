# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
from cgen import *

def hub_top(crumb, title, right=''):
    return f'''<header style="display: flex; align-items: center; gap: 14px; padding: 4px 4px 0">
<span style="width: 44px; height: 44px; border-radius: 14px; background: {MAROON}; color: #FFF4E8; display: grid; place-items: center; font: 800 16px {F}">AC</span>
<div style="flex: 1; display: flex; flex-direction: column; gap: 1px"><span style="font: 500 13px {F}; color: {MUTE}">{crumb}</span><b style="font: 800 22px {F}">{title}</b></div>{right}
</header>'''

def who():
    return f'<span style="display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 16px; border-radius: 999px; background: {CARD}; font: 600 14px {F}; box-shadow: 0 1px 2px #1F1A170F">{ic("user", 18)}Omar F. · Manager</span>'

def tile(icon, title, sub, accent=False):
    return (f'<a href="#" style="border-radius: 24px; background: {MAROON if accent else CARD}; color: {"#FFF4E8" if accent else INK}; padding: 20px; display: flex; flex-direction: column; gap: 10px; min-height: 140px; text-decoration: none; '
            f'{"box-shadow: 0 18px 40px #6E140E33" if accent else SH}"><span style="width: 44px; height: 44px; border-radius: 14px; background: {"#FFFFFF1F" if accent else TILE}; display: grid; place-items: center">{ic(icon, 22)}</span>'
            f'<b style="font: 800 17px {F}">{title}</b><span style="font: 500 13px/1.5 {F}; color: {"#F1CFC0" if accent else MUTE}">{sub}</span></a>')

# ---- hub admin home
grid = ''.join([tile('chart', 'Owner view', 'Sales, leakage and cash for this branch. The owner sees these same figures.', True),
                tile('store', 'Menu & prices', '142 items · 9 categories'), tile('user', 'Staff & roles', '11 people · 3 on shift'),
                tile('print', 'Printers', 'Kitchen, bar, counter · all online'), tile('screen', 'Devices', '4 tablets · 1 kitchen screen'),
                tile('box', 'Stock', '6 items low'), tile('key', 'Day close', 'Day open since 9:02 AM'), tile('lock', 'Audit log', 'Everything that changed')])
sync = f'''<section style="border-radius: 24px; background: {CARD}; padding: 18px 20px; {SH}; display: grid; grid-template-columns: 48px minmax(0, 1fr) auto auto; gap: 16px; align-items: center">
<span style="width: 48px; height: 48px; border-radius: 16px; background: {GREENT}; color: {GREEN}; display: grid; place-items: center">{ic('sync', 24)}</span>
<span style="display: flex; flex-direction: column; gap: 2px"><b style="font: 800 16px {F}">Owner sync · Up to date</b><span style="font: 500 13px {F}; color: {MUTE}">Last sent 2:31 PM · the owner app shows this branch live</span></span>
<a href="#" style="min-height: 44px; padding: 0 16px; border-radius: 14px; display: grid; place-items: center; font: 700 14px {F}; color: {MAROON}; text-decoration: none">Details</a>
<button style="min-height: 44px; padding: 0 18px; border-radius: 14px; border: 1.5px solid #E2DAD2; background: {CARD}; font: 700 14px {F}; color: {INK}">Reset owner sync…</button>
</section>'''
b = hub_top('Arif Chatkhara · Main Boulevard', 'Hub admin', who()) + sync + f'<section style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px">{grid}</section>'
write('CF-HubAdmin.dc.html', page('Hub admin · home', 1366, 768, b, pad='24px 32px', gap=20))

# ---- reset confirm
dlg = f'''<div style="position: absolute; inset: 0; background: #1F1A1799"></div>
<section role="dialog" aria-label="Reset owner sync" style="position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 520px; border-radius: 28px; background: {CARD}; padding: 28px; display: flex; flex-direction: column; gap: 16px; box-shadow: 0 30px 80px #0000004D">
<span style="width: 52px; height: 52px; border-radius: 16px; background: #FFF3D9; color: #9A5800; display: grid; place-items: center">{ic('sync', 26)}</span>
<b style="font: 800 22px {F}">Reset owner sync?</b>
<p style="margin: 0; font: 500 15px/1.6 {F}; color: {MID}">The hub will send every day again to the owner app, from the start. Sales, bills and the day report on this hub don’t change. The owner app may show “Preparing older days” for a while.</p>
<div style="display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; border-radius: 16px; background: {TILE}">
<span style="display: flex; justify-content: space-between; font: 600 14px {F}"><span>Days to send again</span><b class="n">412</b></span>
<span style="display: flex; justify-content: space-between; font: 600 14px {F}"><span>About how long</span><b class="n">7 hours</b></span></div>
<div style="display: flex; gap: 12px; justify-content: flex-end; padding-top: 4px">
<button style="min-height: 52px; padding: 0 22px; border-radius: 16px; border: 1.5px solid #E2DAD2; background: {CARD}; font: 700 15px {F}; color: {INK}">Reset sync</button>
<button autofocus style="min-height: 52px; padding: 0 26px; border-radius: 16px; border: 0; background: {SAFF}; font: 800 15px {F}; color: #3A0E07">Keep as is</button></div>
</section>'''
write('CF-HubResetConfirm.dc.html', page('Hub admin · reset confirm', 1366, 768, b + dlg, pad='24px 32px', gap=20))

# ---- sync states board
ST = [('Up to date', 'Last sent 2:31 PM · the owner app shows this branch live', GREENT, GREEN, 'sync', None),
      ('Sending', '38 of 412 days sent · about 6 hours left', '#E5F1FB', '#1D5FA0', 'sync', None),
      ('Delayed', 'Last sent 2:04 PM · will keep trying by itself', '#FFF3D9', '#9A5800', 'clock', None),
      ('Offline', 'The hub can’t reach the internet since 2:04 PM. Sales here are safe.', REDT, RED, 'wifi_off', 'Reset is off while offline'),
      ('Not set up', 'This hub isn’t linked to an owner account yet', TILE, MID, 'key', 'Nothing to reset yet'),
      ('Not allowed', 'The owner account no longer accepts this hub. Ask the owner to link it again.', REDT, RED, 'lock', 'Reset is off until it is linked')]
rows = ''
for t, s, bg, fg, icn, dis in ST:
    btn = (f'<span style="display: flex; flex-direction: column; align-items: flex-end; gap: 4px"><button disabled style="min-height: 44px; padding: 0 18px; border-radius: 14px; border: 1.5px solid #ECE6DF; background: #F7F4F0; font: 700 14px {F}; color: #A39A92">Reset owner sync…</button><span style="font: 500 12px {F}; color: {MUTE}">{dis}</span></span>'
           if dis else f'<button style="min-height: 44px; padding: 0 18px; border-radius: 14px; border: 1.5px solid #E2DAD2; background: {CARD}; font: 700 14px {F}; color: {INK}">Reset owner sync…</button>')
    rows += (f'<section style="border-radius: 22px; background: {CARD}; padding: 16px 20px; {SH}; display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; gap: 16px; align-items: center">'
             f'<span style="width: 48px; height: 48px; border-radius: 16px; background: {bg}; color: {fg}; display: grid; place-items: center">{ic(icn, 24)}</span>'
             f'<span style="display: flex; flex-direction: column; gap: 2px"><b style="font: 800 16px {F}">Owner sync · {t}</b><span style="font: 500 13px {F}; color: {MUTE}">{s}</span></span>{btn}</section>')
cashier = (f'<section style="border-radius: 22px; background: {CARD}; padding: 16px 20px; {SH}; display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 16px; align-items: center">'
           f'<span style="width: 48px; height: 48px; border-radius: 16px; background: {TILE}; color: {MID}; display: grid; place-items: center">{ic("eye", 24)}</span>'
           f'<span style="display: flex; flex-direction: column; gap: 2px"><b style="font: 800 16px {F}">Owner sync · Up to date</b><span style="font: 500 13px {F}; color: {MUTE}">Shown to staff who can view reports only · no Reset button</span></span></section>')
b = hub_top('Hub admin', 'Owner sync row · every state') + rows + f'<span style="font: 700 13px {F}; color: {MUTE}; padding: 6px 4px 0">View reports only</span>' + cashier
write('CF-HubSyncStates.dc.html', page('Hub admin · owner sync states', 1366, 900, b, pad='24px 32px', gap=12))

# ---- hub owner page (1366 landscape)
left = hero('Sales after returns · so far', 'Rs 207,640', up('↑ 10%') + 'above a usual Friday by 2:30 PM', lines=['Usual Rs 188,877 · from 13, 20, 27 Nov and 4 Dec'])
left += kpi3([('Total leakage', '23,000', chip('↑ 1.6× usual', REDT, '#A1231B', 700, 11)), ('Bills paid', '138', small('avg Rs 1,505')), ('Open bills', '22,086', small('6 bills'))])
eye = card(h2('Needs your eye', '1 urgent · 4 to check') + alert('Cash short · Bilal A.’s shift', 'Urgent · counted 1:05 PM · don’t know', '−2,400', True, 'cash', first=True)
           + alert('Discounts 1.6× usual', '14 so far · usual day Rs 6,150', '9,840', icon='pct') + alert('Void after bill printed', 'Table 4 · Chicken burger × 2', '1,380', icon='print')
           + alert('Bill open too long', 'Table 9 · 2 h 14 min', '4,320', icon='clock') + alert('QR wallet to verify', '2 payments', '3,150', icon='qr'), pad='18px 20px 6px', gap=4)
pay = card(h2('How it was paid') + kv('Cash', 'Rs 98,210', True) + kv('Card', 'Rs 76,930') + kv('QR wallet', 'Rs 26,400') + kv('Bank transfer', 'Rs 6,100'), gap=4)
top = f'''<header style="display: flex; align-items: center; gap: 14px">
<a href="#" style="min-height: 44px; padding: 0 16px 0 10px; border-radius: 999px; background: {CARD}; display: flex; align-items: center; gap: 6px; font: 700 14px {F}; color: {INK}; text-decoration: none; box-shadow: 0 1px 2px #1F1A170F">{ic('back', 18, 2.2)}Hub admin</a>
<div style="flex: 1; display: flex; flex-direction: column"><span style="font: 500 12px {F}; color: {MUTE}">Main Boulevard · this hub</span><b style="font: 800 20px {F}">Owner view</b></div>
<span style="font: 500 13px {F}; color: {MUTE}">The owner sees these same figures.</span>
<button style="min-height: 44px; padding: 0 14px; border-radius: 999px; border: 0; background: {CARD}; font: 600 13px {F}; display: flex; align-items: center; gap: 6px; box-shadow: 0 1px 2px #1F1A170F">{ic('cal', 16)}Today · 11 Dec</button></header>'''
body = top + tabs('Home') + f'<div style="display: grid; grid-template-columns: 1.15fr 1fr; gap: 20px; align-items: start"><div style="display: flex; flex-direction: column; gap: 16px">{left}</div><div style="display: flex; flex-direction: column; gap: 16px">{eye}{pay}</div></div>'
write('CF-HubOwnerPage.dc.html', page('Hub · owner page at 1366', 1366, 820, body, pad='24px 32px', gap=16))

Y = 6900
place([('CF-HubAdmin.dc.html', 0, Y, 1366, 768, 'Hub admin · home (1366)'),
       ('CF-HubResetConfirm.dc.html', 1446, Y, 1366, 768, 'Hub admin · reset confirm'),
       ('CF-HubSyncStates.dc.html', 0, Y + 868, 1366, 900, 'Owner sync row · every state'),
       ('CF-HubOwnerPage.dc.html', 1446, Y + 868, 1366, 820, 'Hub · owner page (1366)')])
import json
c = json.load(open('project/canvas.json'))
c['notes']['cf_hub'] = {'x': 0, 'y': Y - 300, 'text': 'Hub admin (restaurant Wi-Fi)', 'kind': 'title1', 'maxW': 3200, 'page': 'final'}
json.dump(c, open('project/canvas.json', 'w'), indent=1)
print('ok')
