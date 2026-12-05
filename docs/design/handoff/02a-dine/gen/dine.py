"""Building blocks for the 02a-DINE hand-off (dine in, order taker first). Static HTML at device size, linking
ds/pos/tokens.css + pulse-tk.css (02b-TK, byte-identical) + pulse-desk.css (05-DESK, byte-identical, for the desk row and
the pay panel) + pulse-dine.css (new, `dn-`). Strings are registered with s(key, en, ur) so strings-table.md is generated
from exactly what the frames show. Numbers, money, times and table codes are never inside a string: they fill slots and
render LTR. Sample data: a desi grill at dinner, 9:04 PM. Floors Ground / Family Hall / Rooftop. Bilal = the order taker
on this tablet, Owais = the second order taker, Imran = the manager (approves on his own phone), Sana = the cashier."""
from icons import P

P.update({
    'users': ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M2.5 20a6.5 6.5 0 0 1 13 0', 'M16 4.5a3.5 3.5 0 0 1 0 6.5', 'M18 14a6 6 0 0 1 3.5 6'],
    'serve': ['M3 17h18', 'M5 17a7 7 0 0 1 14 0', 'M12 7V5', 'M10 5h4'],
    'move': ['M5 12h14', 'M15 8l4 4-4 4', 'M9 8L5 12l4 4'],
    'join': ['M8 6v12', 'M16 6v12', 'M8 12h8'],
    'dense': ['M4 4h4v4H4z', 'M10 4h4v4h-4z', 'M16 4h4v4h-4z', 'M4 10h4v4H4z', 'M10 10h4v4h-4z', 'M16 10h4v4h-4z', 'M4 16h4v4H4z', 'M10 16h4v4h-4z', 'M16 16h4v4h-4z'],
    'grid': ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
    'broom': ['M14 4l-4 9', 'M6 13h8l2 7H4z'],
    'walk': ['M13 4.5a1.5 1.5 0 1 0 0 .01', 'M10 21l2-6 3 3v3', 'M9 12l2-4 4 2 2 3', 'M12 15l-1-4'],
    'flatbread': ['M4 14c0-4 3.6-7 8-7s8 3 8 7-3.6 4-8 4-8 0-8-4z', 'M9 12v.01', 'M14 11v.01', 'M12 14v.01'],
    'rotate': ['M4 12a8 8 0 0 1 14-5.3', 'M18 3v4h-4', 'M20 12a8 8 0 0 1-14 5.3', 'M6 21v-4h4'],
})

L = 'en'
STR = {}          # key -> (en, ur)  (registered by the frames)
NOW = '9:04 PM'


def s(key, en, ur, **kw):
    """register a string key and return it in the frame's language, slots filled"""
    if key in STR and STR[key] != (en, ur):
        raise SystemExit(f'string {key} registered twice with different text')
    STR[key] = (en, ur)
    out = ur if L == 'ur' else en
    for k, v in kw.items():
        out = out.replace('{' + k + '}', str(v))
    return out


def ur():
    return L == 'ur'


def ico(name, cls='ico', style=''):
    ds = ''.join(f'<path d="{d}"/>' for d in P[name])
    st = f' style="{style}"' if style else ''
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true"{st}>{ds}</svg>'


def money(n, cls='money', dec=False):
    sign = '−' if n < 0 else ''
    if dec:
        return f'<span class="{cls}" dir="ltr">{sign}Rs&nbsp;{abs(n):,.2f}</span>'
    return f'<span class="{cls}" dir="ltr">{sign}Rs&nbsp;{abs(n):,}</span>'


def tm(x, cls='time'):
    return f'<span class="{cls}" dir="ltr">{x}</span>'


def num(x, cls='num'):
    return f'<span class="{cls}" dir="ltr">{x}</span>'


def code(c, cls='dn-code'):
    return f'<span class="{cls}" dir="ltr">{c}</span>'


def chip(text, tone='', icon=None, lg=False):
    c = 'tk-chip' + (f' tk-chip--{tone}' if tone else '') + (' tk-chip--lg' if lg else '')
    return f'<span class="{c}">{ico(icon) if icon else ""}{text}</span>'


NAMES = {'Bilal': 'بلال', 'Owais': 'اویس', 'Imran': 'عمران', 'Sana': 'ثنا', 'Hamza': 'حمزہ', 'Zain': 'زین'}
FLOORS = {'Ground': 'گراؤنڈ', 'Family Hall': 'فیملی ہال', 'Rooftop': 'روف ٹاپ'}
ITEMS = {}  # item names stay English on screen until the menu has Urdu names (owner data, as 02b-TK)


def nm(n):
    return NAMES.get(n, n) if ur() else n


def fl(n):
    return FLOORS.get(n, n) if ur() else n


# ------------------------------------------------------------------ page
CSS = ['ds/pos/tokens.css', 'pulse-tk.css', 'pulse-desk.css', 'pulse-dine.css']


def page(title, body, kind='tl', extra=''):
    d = 'rtl' if ur() else 'ltr'
    cls = {'tl': 'fr--tablet fr--tl', 'tp': 'fr--tp', 'kiosk': 'fr--kiosk', 'phone': 'fr--phone', 'rot': 'fr--rot', 'sheet': 'fr--sheet'}[kind]
    links = ''.join(f'<link rel="stylesheet" href="{c}">' for c in CSS)
    return f'''<!doctype html>
<html lang="{L}" dir="{d}">
<head>
<meta charset="utf-8">
<title>{title}</title>
{links}
</head>
<body>
<div class="fr {cls} {extra}" data-theme="light" dir="{d}" lang="{L}">
{body}
</div>
</body>
</html>
'''


def sticky(text, style=''):
    """spec note for the builder (yellow sticky, as 05-DESK D-20) — not UI"""
    return f'<div style="position:absolute; z-index:60; max-width:380px; padding:10px 14px; background:#FFF27A; color:#3A3000; font:600 14px/1.35 var(--font-sans); border-radius:6px; box-shadow:0 4px 14px rgb(0 0 0 / .18); direction:ltr; text-align:left; {style}">{text}</div>'


# ------------------------------------------------------------------ shell (02b-TK shell, order-taker tablet profile)
def top(ctx, live='on', req=0, inbox=0, me='Bilal', tab='dine_in', kiosk=False, desk_count=None, back=None):
    """ctx = (icon | ('code', 'T7'), title, sub). The order-taker tablet profile shows ONE tab: Dine in (owner 30 Nov)."""
    icon, title, sub = ctx
    ic = code(icon[1]) if isinstance(icon, tuple) else f'<span class="tk-ctx__ic">{ico(icon)}</span>'
    h = ['<header class="tk-top">']
    if back:
        h.append(f'<button class="dn-backb">{ico("back", "ico flip")}{back}</button>')
    h.append(f'<div class="tk-ctx">{ic}<div><b>{title}</b><small>{sub}</small></div></div>')
    tabs = [('dine_in', 'tables', s('shell.tab.dine_in', 'Dine in', 'ڈائن اِن'))]
    if kiosk:
        tabs = [('takeaway', 'bag', s('shell.tab.takeaway', 'Takeaway', 'ٹیک اوے')), ('parking', 'car', s('shell.tab.parking', 'Parking', 'پارکنگ')),
                tabs[0], ('cashier', 'bill', s('shell.tab.cashier', 'Cash desk', 'کیش ڈیسک')), ('manager', 'shield', s('shell.tab.manager', 'Manager tools', 'مینیجر ٹولز'))]
    h.append(f'<nav class="tk-tabs{"" if kiosk else " tk-tabs--one"}" aria-label="Screens">')
    for k, i, label in tabs:
        sel = ' is-sel' if k == tab else ''
        cnt = f'<span class="tk-count num">{desk_count}</span>' if k == 'cashier' and desk_count and tab != 'cashier' else ''
        h.append(f'<button class="tk-tab{sel}">{ico(i)}{label}{cnt}</button>')
    h.append('</nav><div class="tk-end">')
    if live == 'off':
        h.append(f'<span class="tk-live tk-live--off">{s("shell.offline", "Hub offline", "ہب بند ہے")}</span>')
    elif live == 'rush':
        h.append(f'<span class="tk-live tk-live--rush">{s("shell.rush", "Rush", "رش")}</span>')
    else:
        h.append(f'<span class="tk-live">{s("shell.live", "Live", "لائیو")}</span>')
    h.append(f'<span class="tk-clock" dir="ltr">{NOW}</span>')
    if req:
        h.append(f'<button class="tk-ibtn" aria-label="requests">{ico("shield")}<span class="tk-count num">{req}</span></button>')
    h.append(f'<button class="tk-ibtn" aria-label="inbox">{ico("tray")}' + (f'<span class="tk-count num">{inbox}</span>' if inbox else '') + '</button>')
    h.append(f'<button class="tk-me"><span class="tk-av">{nm(me)[0]}</span>{nm(me)}{ico("down", "ico ico--sm")}</button>')
    h.append('</div></header>')
    return ''.join(h)


def ctx_floor(n_mine=9):
    return ('tables', s('ctx.dine', 'Dine in', 'ڈائن اِن'),
            s('ctx.dine_sub', 'All floors · your {n} tables', 'سب فلور · آپ کی {n} میزیں', n=num(n_mine)))


def back_floor():
    return s('sh.back', 'Floor', 'فلور')


def ctx_table(c, floor, guests, who='Bilal', adding=None):
    sub = s('ctx.table_sub', '{floor} · {g} guests · {who}', '{floor} · {g} مہمان · {who}', floor=fl(floor), g=num(guests), who=nm(who))
    title = s('ctx.table', 'Table {c}', 'میز {c}', c=num(c)) if adding is None else s('ctx.adding', 'Adding to {c}', '{c} میں اضافہ', c=num(c))
    return (('code', c), title, sub)


def banner(kind):
    if kind == 'shift':
        return f'<div class="tk-banner tk-banner--warn">{ico("warn")}{s("ban.shift", "No shift open — the counter can’t take this table’s money from you", "شفٹ نہیں کھلی — کاؤنٹر اس میز کے پیسے آپ سے نہیں لے سکتا")}</div>'
    if kind == 'offline':
        return (f'<div class="tk-banner tk-banner--danger">{ico("wifioff")}{s("ban.offline", "Hub offline — orders wait here and go when it’s back. Floor as of {t}.", "ہب بند ہے — آرڈر یہیں رُکیں گے اور واپسی پر جائیں گے۔ فلور {t} تک کا ہے۔", t=tm("9:02 PM"))}</div>')
    if kind == 'day':
        return f'<div class="tk-banner tk-banner--warn">{ico("warn")}{s("ban.day", "Day not started — orders can’t be sent", "دن شروع نہیں ہوا — آرڈر نہیں جا سکتے")}<span class="muted">{s("ban.day_ask", "Ask a manager to start the day", "مینیجر سے دن شروع کروائیں")}</span></div>'
    return ''


# ------------------------------------------------------------------ floor data
# tile: code, seats, st (free|seated|ordered|eating|bill|clean), g (guests), n (big line), nl (its label), who, me,
#       late, ready, going, held, wide, sel
def T(code_, st='free', seats=4, **k):
    d = dict(code=code_, st=st, seats=seats)
    d.update(k)
    return d


ST_ICON = {'free': 'plus', 'seated': 'users', 'ordered': 'flame', 'eating': 'check', 'bill': 'bill', 'clean': 'broom'}


def st_word(st):
    return {'free': s('st.free', 'Free', 'خالی'), 'seated': s('st.seated', 'Seated', 'بیٹھے ہیں'), 'ordered': s('st.ordered', 'Cooking', 'بن رہا ہے'),
            'eating': s('st.eating', 'Eating', 'کھا رہے ہیں'), 'bill': s('st.bill', 'Bill asked', 'بل مانگا'), 'clean': s('st.clean', 'To clean', 'صفائی')}[st]


def tile(d):
    st = d['st']
    cls = f'dn-t dn-t--{st}'
    for f in ('late', 'ready', 'going', 'held', 'wide', 'sel'):
        if d.get(f):
            cls += {'sel': ' is-sel'}.get(f, f' dn-t--{f}')
    g = f'<span class="dn-t__g">{ico("users")}{num(d["g"])}</span>' if d.get('g') else ''
    word = st_word(st)
    icon = ST_ICON[st]
    if d.get('ready'):
        word, icon = s('st.ready', 'Food ready', 'کھانا تیار'), 'serve'
    if d.get('late'):
        word, icon = s('st.late', 'Late', 'دیر'), 'clock'
    if d.get('going'):
        word, icon = s('st.going', 'Paying', 'ادائیگی'), 'walk'
    n = d.get('n', '')
    nl = d.get('nl', '')
    if st == 'free' and not n:
        n = s('t.seats', '{n} seats', '{n} نشستیں', n=num(d['seats']))
    big = f'<span class="dn-t__n">' + (f'<small>{nl}</small>' if nl else '') + f'{n}</span>' if n else ''
    who = ''
    if d.get('who'):
        me = d.get('me')
        who = f'<span class="dn-t__who{" is-me" if me else ""}">{ico("user")}{s("t.you", "You", "آپ") if me else nm(d["who"])}</span>'
    if d.get('lock'):
        who = f'<span class="dn-t__who">{ico("lock")}{s("t.ordering", "{name} ordering", "{name} آرڈر لے رہے ہیں", name=nm(d["lock"]))}</span>'
    flag = f'<span class="dn-t__flag">{d["flag"]}</span>' if d.get('flag') else ''
    return (f'<button class="{cls}" dir="ltr"><span class="dn-t__top"><span class="dn-t__code">{d["code"]}</span>{g}</span>'
            f'<span class="dn-t__st" {"dir=rtl" if ur() else ""}>{ico(icon)}<span>{word}</span></span>{big}{who}{flag}</button>')


def zone(floor, tiles, zone_=None, dense=False, note=None):
    title = fl(floor) + (f' · {zone_}' if zone_ else '')
    free = sum(1 for x in tiles if x['st'] == 'free')
    end = s('z.count', '{n} tables · {f} free', '{n} میزیں · {f} خالی', n=num(len(tiles)), f=num(free))
    return (f'<section class="dn-zone"><div class="dn-zone__h"><b>{title}</b>' + (f'<small>{note}</small>' if note else '') +
            f'<span class="end">{end}</span></div><div class="dn-tiles{" dn-tiles--dense" if dense else ""}">' + ''.join(tile(x) for x in tiles) + '</div></section>')


def nyrow(kind, c, title, sub, age=None, btn=None):
    a = f'<span class="dn-nyr__age">{age}</span>' if age else ''
    b = f'<span class="tk-btn tk-btn--{btn[1]}">{btn[0]}</span>' if btn else ''
    icon = {'late': 'clock', 'ready': 'serve', 'bill': 'bill', 'going': 'walk', 'change': 'cash', 'naan': 'flatbread', 'wait': 'shield', 'clean': 'broom'}[kind]
    return (f'<button class="dn-nyr dn-nyr--{kind}">{code(c, "dn-code dn-code--sm")}<span class="dn-nyr__m"><b>{ico(icon)}{title}</b><small>{sub}</small></span>{a}{b}</button>')


def floors_bar(sel='all', counts=None, dense=False, mine='mine', portrait=False):
    counts = counts or {'all': 20, 'Ground': 8, 'Family Hall': 6, 'Rooftop': 6}
    alerts = {'Ground': 1, 'Family Hall': 2}
    b = [f'<div class="dn-fbar"><div class="dn-floors">']
    b.append(f'<button class="{"is-sel" if sel == "all" else ""}">{s("f.all", "All floors", "سب فلور")} <small>{num(counts["all"])}</small></button>')
    for f in ('Ground', 'Family Hall', 'Rooftop'):
        cnt = f'<span class="tk-count num">{alerts[f]}</span>' if alerts.get(f) and sel != f else ''
        b.append(f'<button class="{"is-sel" if sel == f else ""}">{fl(f)} <small>{num(counts[f])}</small>{cnt}</button>')
    b.append('</div>')
    if portrait:
        b.append('</div>')
        return ''.join(b)
    b.append(seg(mine))
    b.append(f'<button class="dn-icb{" is-sel" if dense else ""}" aria-label="dense">{ico("dense")}</button></div>')
    return ''.join(b)


def legend(counts, sel=None):
    items = [('free', '--st-free'), ('seated', '--st-seated'), ('ordered', '--st-ordered'), ('eating', '--st-eating'), ('bill', '--st-bill'), ('clean', '--st-clean')]
    return '<div class="dn-lgd">' + ''.join(f'<button class="{"is-sel" if sel == k else ""}" style="--c:var({v})"><i></i>{st_word(k)} <b class="num">{counts.get(k, 0)}</b></button>' for k, v in items) + '</div>'


def needs_side(rows, counts, empty=False, title=None, sub=None):
    h = title or s('ny.title', 'Needs you', 'آپ کی ضرورت')
    n = len(rows)
    head = f'<div class="dn-ny__h"><h2>{h}</h2>' + (f'<span class="tk-chip tk-chip--danger num">{n}</span>' if n else '') + (f'<small>{sub}</small>' if sub else '') + '</div>'
    if empty:
        body = (f'<div class="dn-ny__b"><div class="tk-empty"><span class="tk-empty__ic">{ico("check")}</span><b>{s("ny.empty_t", "All your tables are fine", "آپ کی سب میزیں ٹھیک ہیں")}</b>'
                f'<p>{s("ny.empty_p", "Food ready, late food, bills and payments show here the moment they happen.", "تیار کھانا، دیر، بل اور ادائیگی یہاں فوراً دکھیں گے۔")}</p></div></div>')
    else:
        body = '<div class="dn-ny__b">' + ''.join(rows) + '</div>'
    return f'<aside class="dn-side">{head}{body}{legend(counts)}</aside>'


def needs_strip(rows, more=0):
    m = f'<span class="dn-nys__more num">+{more}</span>' if more else ''
    return '<div class="dn-nys">' + ''.join(rows[:2]) + m + '</div>'


def seg(mine='mine'):
    return f'<div class="dn-seg"><button class="{"is-sel" if mine == "mine" else ""}">{ico("user", "ico ico--sm")}{s("f.mine", "Mine", "میری")}</button><button class="{"is-sel" if mine == "all" else ""}">{s("f.everyone", "Everyone", "سب کی")}</button></div>'


def pbar(primary=None, sec=None, mine='mine'):
    p = primary or f'{ico("plus")}{s("f.seat", "Seat a table", "میز پر بٹھائیں")}'
    sc = sec if sec is not None else f'<span class="tk-btn tk-btn--lg">{ico("clock")}{s("f.held", "Held", "رُکے آرڈر")} <span class="tk-chip num">1</span></span>'
    return f'<div class="dn-pbar">{seg(mine)}{sc}<span class="tk-btn tk-btn--primary tk-btn--xl">{p}</span></div>'


# ------------------------------------------------------------------ sheet parts
def sheet_head(c, floor, guests, who, since, state_chip='', close=True):
    t = s('sh.title', 'Table {c} · {floor}', 'میز {c} · {floor}', c=num(c), floor=fl(floor))
    sub = s('sh.sub', '{g} guests · {who} · seated {t} ({m} min)', '{g} مہمان · {who} · {t} سے ({m} منٹ)', g=num(guests), who=nm(who), t=tm(since[0]), m=num(since[1]))
    x = f'<button class="tk-x">{ico("x")}</button>' if close else ''
    return f'<div class="dn-sh__h">{code(c, "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{t}</b><small>{sub}</small></div>{state_chip}{x}</div>'


def prom(kind, label, big, sub=''):
    icon = {'ok': 'clock', 'late': 'warn', 'ready': 'serve', 'info': 'walk'}[kind]
    cls = 'dn-prom' + ({'ok': ''}.get(kind, f' dn-prom--{kind}'))
    return f'<div class="{cls}"><span class="dn-prom__ic">{ico(icon)}</span><div class="dn-prom__t"><small>{label}</small><b>{big}</b>' + (f'<span class="sub">{sub}</span>' if sub else '') + '</div></div>'


def ord_head(n, at, who, right=''):
    nth = {1: s('rd.1', '1st order', 'پہلا آرڈر'), 2: s('rd.2', '2nd order', 'دوسرا آرڈر'), 3: s('rd.3', '3rd order', 'تیسرا آرڈر')}[n]
    return f'<div class="dn-rd__h">{nth}<small>{tm(at)} · {nm(who)}</small><span class="end">{right}</span></div>'


def ln(q, name, right='', cls='', sub=''):
    sb = f'<small>{sub}</small>' if sub else ''
    return f'<div class="dn-ln {cls}"><span class="dn-ln__q num">{q}×</span><span class="dn-ln__n">{name}{sb}</span>{right}</div>'


def stage(k, extra=''):
    return {'cook': chip(s('stg.cook', 'Cooking', 'بن رہا ہے') + extra, 'info', 'flame'),
            'ready': chip(s('stg.ready', 'Ready', 'تیار'), 'solid-ok', 'serve'),
            'served': chip(s('stg.served', 'Served', 'دے دیا') + extra, 'ok', 'check'),
            'wait': chip(s('stg.later', 'Waiting', 'انتظار') + extra, '', 'clock'),
            'hold': chip(s('stg.hold', 'Held · after karahi', 'رُکا ہوا · کڑاہی کے بعد'), 'warn', 'flatbread'),  # owner 3 Dec ruling 5 (matches 02b S6b-4 "Held")
            'void': chip(s('stg.void', 'Void waiting', 'منسوخی کا انتظار'), 'warn', 'shield'),
            'late': chip(s('stg.late', 'Late {n} min', '{n} منٹ دیر', n=num(extra)), 'danger', 'clock')}[k]


def slots(sel=None, serve=None, bill=None, more=True, add='add', kind='normal'):
    """the 4 fixed slots: Add (primary) · Serve · Bill · More. Never re-ordered by who owns the table."""
    add_l = {'add': (ico('plus'), s('sl.add', 'Add', 'اور منگوائیں'), s('sl.add_sub', 'aur 4 naan…', 'اور 4 نان…')),
             'order': (ico('plus'), s('sl.order', 'Order', 'آرڈر'), s('sl.order_sub', 'first order', 'پہلا آرڈر'))}[add]
    def slot(icon, label, sub, cls='', off=False):
        dis = ' aria-disabled="true"' if off else ''
        return f'<button class="dn-slot {cls}"{dis}>{icon}{label}<small>{sub}</small></button>'
    a = slot(add_l[0], add_l[1], add_l[2], 'dn-slot--ok' if kind == 'add_primary' else '')
    sv = serve or ('off', s('sl.serve_none', 'nothing ready', 'کچھ تیار نہیں'))
    if sv[0] == 'off':
        b = slot(ico('serve'), s('sl.serve', 'Serve', 'سرو کریں'), sv[1], off=True)
    else:
        b = slot(ico('serve'), s('sl.serve', 'Serve', 'سرو کریں'), sv[1], 'dn-slot--ok')
    bl = bill or ('on', s('sl.bill_sub', 'ask · no print', 'مانگیں · پرنٹ نہیں'))  # R7-4: the Bill slot only asks
    if bl[0] == 'off':
        c = slot(ico('bill'), s('sl.bill', 'Bill', 'بل'), bl[1], off=True)
    elif bl[0] == 'pay':
        c = slot(ico('cash'), s('sl.pay', 'Guest pays', 'ادائیگی'), bl[1], 'dn-slot--bill')
    else:
        c = slot(ico('bill'), s('sl.bill', 'Bill', 'بل'), bl[1])
    d = slot(ico('more'), s('sl.more', 'More', 'مزید اختیارات'), s('sl.more_sub', 'move · join · give', 'منتقل · جوڑیں · دیں'))
    return f'<div class="dn-slots">{a}{b}{c}{d}</div>'


def toast(text, tone='ok', btn=None, style='bottom:120px; left:50%; transform:translateX(-50%); width:min(92%,720px);'):
    b = f'<span class="tk-btn">{btn}</span>' if btn else ''
    return f'<div class="tk-toast tk-toast--{tone}" style="{style}">{ico("check")}<span class="grow">{text}</span>{b}</div>'


def scrim():
    return '<div class="tk-scrim"></div>'


def dlg(title, p, body, acts, width=620):
    return f'<div class="tk-dlg" style="width:{width}px"><h2>{title}</h2>' + (f'<p class="muted" style="margin:0;font-size:17px">{p}</p>' if p else '') + f'{body}<div class="tk-dlg__acts">{acts}</div></div>'


def btn(label, kind='', icon=None, size='lg', block=False, off=False):
    c = 'tk-btn' + (f' tk-btn--{kind}' if kind else '') + (f' tk-btn--{size}' if size else '') + (' tk-btn--block' if block else '')
    d = ' aria-disabled="true"' if off else ''
    return f'<span class="{c}"{d}>{ico(icon) if icon else ""}{label}</span>'
