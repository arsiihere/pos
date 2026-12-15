"""07 Owner View frame generator.

python3 gen/build.py            -> design/*.dc.html, frames.json, INDEX.html
python3 gen/build.py --png      -> + design/screens/*.png (headless Chrome via Playwright)

Every figure is built from the fixtures below, so totals add up, and every figure carries data-src = the OwnerDay /
read field it comes from (spec 07 v0.9.1 §5.3, §6, plus v0.9.2 rows A1-A7). Sample data is neutral: any restaurant.
"""
import html
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from icons_base import P as BASE_ICONS  # noqa: E402
from strings import S, WD, WD_SHORT_UR, MONTH_UR  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESIGN = os.path.join(ROOT, 'design')

ICONS = dict(BASE_ICONS)
ICONS.update({
    'menu': ['M4 6h16', 'M4 12h16', 'M4 18h16'],
    'chart': ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'],
    'cal': ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
    'grid': ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
    'home': ['M4 11l8-7 8 7', 'M6 9.5V20h12V9.5'],
    'sync': ['M20 12a8 8 0 0 1-14 5.3', 'M4 12a8 8 0 0 1 14-5.3', 'M18 3v4h-4', 'M6 21v-4h4'],
    'up': ['M12 19V5', 'M6 11l6-6 6 6'],
    'dn': ['M12 5v14', 'M6 13l6 6 6-6'],
    'eq': ['M5 9h14', 'M5 15h14'],
    'eye': ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
    'gift': ['M4 10h16v10H4z', 'M3 7h18v3H3z', 'M12 7v13', 'M12 7c-2-4-6-3-5 0', 'M12 7c2-4 6-3 5 0'],
    'undo': ['M9 7L4 12l5 5', 'M4 12h11a5 5 0 0 1 0 10h-3'],
    'percent': ['M19 5L5 19', 'M7 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
    'ret': ['M4 8h12a4 4 0 0 1 0 8H8', 'M8 4L4 8l4 4'],
    'void': ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M6 6l12 12'],
    'handunpaid': ['M3 12h4l3-3h5l2 2-4 1', 'M7 15h8l5-4', 'M3 16h4'],
    'drop': ['M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z'],
    'store': ['M3 9l2-5h14l2 5', 'M4 9v11h16V9', 'M3 9h18', 'M9 20v-6h6v6'],
    'wifi_off': ['M2 8.5a15 15 0 0 1 20 0', 'M5 12a10 10 0 0 1 14 0', 'M8.5 15.5a5 5 0 0 1 7 0', 'M12 19v.01', 'M3 3l18 18'],
    'cloud': ['M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z'],
    'key': ['M14 10a4 4 0 1 0-4 4', 'M14 10l7 7', 'M18 14l2-2'],
    'layers': ['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5'],
    'sliders': ['M4 6h10', 'M18 6h2', 'M4 12h4', 'M12 12h8', 'M4 18h12', 'M20 18h0', 'M16 4v4', 'M10 10v4', 'M18 16v4'],
    'tag': ['M3 12l9-9h9v9l-9 9z', 'M16 8h.01'],
    'pot': ['M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z', 'M2 10h20', 'M9 6h6'],
    'box': ['M3 7l9-4 9 4-9 4z', 'M3 7v10l9 4 9-4V7', 'M12 11v10'],
    'team': ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3 20a6 6 0 0 1 12 0', 'M17 11a3 3 0 1 0 0-6', 'M21 20a6 6 0 0 0-4-5.6'],
    'forward': ['M5 12h14', 'M13 6l6 6-6 6'],
    'clipboard': ['M8 4h8v3H8z', 'M6 5H5v16h14V5h-1'],
    'screen': ['M3 4h18v12H3z', 'M8 20h8', 'M12 16v4'],
    'gauge': ['M4 18a8 8 0 1 1 16 0', 'M12 18l4-6'],
    'reload': ['M20 12a8 8 0 1 1-2.3-5.7', 'M20 4v5h-5'],
    'chev': ['M9 5l7 7-7 7'],
    'chevd': ['M6 9l6 6 6-6'],
    'list': ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
    'person': ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
})


# ============================================================ language + formatting
class L:
    lang = 'en'


def ur():
    return L.lang == 'ur'


def t(key, **kw):
    en, u, _src = S[key]
    s = html.escape(u if ur() else en)
    for k, v in kw.items():
        s = s.replace('{' + k + '}', str(v))
    return s


def esc(s):
    return html.escape(str(s))


def ic(name, cls='pos-icon'):
    paths = ''.join(f'<path d="{d}"/>' for d in ICONS[name])
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true">{paths}</svg>'


def src(field):
    return f' data-src="{esc(field)}"' if field else ''


def num(n, field=None):
    return f'<span class="ov-num"{src(field)}>{n:,}</span>'


def rs(v, field=None):
    sign = '−' if v < 0 else ''
    return f'<span class="ov-money"{src(field)}>{sign}Rs {abs(v):,}</span>'


def rsc(v, field=None):
    """Short form (PA-2): K / million; never lakh."""
    if v >= 1_000_000:
        n = f'{v / 1_000_000:.2f}'.rstrip('0').rstrip('.')
        word = ' ملین' if ur() else ' million'
        return f'<span class="ov-money"{src(field)}>Rs {n}</span>{word}'
    return rs(v, field)


def tm(s, field=None):
    return f'<span class="ov-num"{src(field)}>{esc(s)}</span>'


def pct(p):
    return f'<span class="ov-num">{p}</span>'


def wd(code):
    return WD[code][1] if ur() else WD[code][0]


def dlabel(code, day, mon, short=False):
    """'Fri 11 Dec' / 'جمعہ 11 دسمبر' (digits LTR)."""
    if ur():
        return f'{WD_SHORT_UR[code]} <span class="ov-num">{day}</span> {MONTH_UR[mon]}'
    return f'{code} <span class="ov-num">{day}</span> {mon}' if not short else f'<span class="ov-num">{day}</span> {mon}'


def dshort(day, mon):
    return f'<span class="ov-num">{day}</span> {MONTH_UR[mon] if ur() else mon}'


def dr(n, field='meta.z_no'):
    return f'<span class="ov-num"{src(field)}>DR-{n:04d}</span>'


def dates_list(items):
    """[(13,'Nov'),(20,'Nov'),...] -> '13, 20, 27 Nov, 4 Dec' (A7)."""
    out, cur, group = [], None, []
    for d, m in items:
        if m != cur and group:
            out.append(', '.join(f'<span class="ov-num">{x}</span>' for x in group) + ' ' + (MONTH_UR[cur] if ur() else cur))
            group = []
        cur = m
        group.append(d)
    out.append(', '.join(f'<span class="ov-num">{x}</span>' for x in group) + ' ' + (MONTH_UR[cur] if ur() else cur))
    return f'<span data-src="baseline.dates[] (v0.9.2 A7)">{", ".join(out)}</span>'


# ============================================================ fixtures (neutral; any restaurant)
OWNER = 'Ayesha Khan'
BRANCHES3 = ['Main Boulevard', 'City Centre', 'Riverside']
STAFF = {'ali': 'Ali R.', 'bilal': 'Bilal A.', 'hina': 'Hina S.', 'omar': 'Omar F.', 'sana': 'Sana K.', 'zara': 'Zara M.'}

USUAL_FRI = {9: 7900, 10: 15600, 11: 24100, 12: 44800, 13: 69300, 14: 52600, 15: 38200, 16: 29700, 17: 33100,
             18: 41900, 19: 58400, 20: 71200, 21: 62800, 22: 38900, 23: 14300}
USUAL_FRI_DATES = [(13, 'Nov'), (20, 'Nov'), (27, 'Nov'), (4, 'Dec')]
STALE_HOURS = {9: 8400, 10: 14900, 11: 22700, 12: 51300, 13: 78600, 14: 55100, 15: 37600, 16: 30400, 17: 32900, 18: 40700, 19: 57600, 20: 35300, 21: 2700}
TODAY_HOURS = {9: 8400, 10: 14900, 11: 22700, 12: 51300, 13: 78600, 14: 31740}  # 14 = 2:00-2:31 PM so far

MAIN = dict(
    branch='Main Boulevard', wd='Fri', day=11, mon='Dec', now='2:31 PM', now_h=14 + 31 / 60, opened='9:02 AM',
    sales=sum(TODAY_HOURS.values()), bills=138, tax=25610, sc=6420,
    order_type=[('shell.tab.dine_in', 112300, 64), ('shell.tab.takeaway', 71840, 58), ('shell.tab.parking', 23500, 16)],
    by_mode=[('Cash', 98210), ('Card', 76930), ('QR wallet', 26400), ('Bank transfer', 6100)],
    open_bills=dict(due=22086, n=6, long=1), verify=dict(n=2, rs=3150, oldest='1:51 PM'),
    fiscal=dict(a=131, p=7, r=0),
)
MAIN['usual_now'] = round(sum(v for h, v in USUAL_FRI.items() if h < 14) + USUAL_FRI[14] * 31 / 60)
assert sum(v for _, v, _ in MAIN['order_type']) == MAIN['sales']
assert sum(b for _, _, b in MAIN['order_type']) == MAIN['bills']
assert sum(v for _, v in MAIN['by_mode']) == MAIN['sales']

KINDS = ['discount', 'comp', 'reopen', 'return', 'void', 'unpaid', 'cash_short', 'not_received', 'waste']
KIND_KEY = {'discount': 'today.disc', 'comp': 'today.free', 'reopen': 'today.reopens', 'return': 'owner_view.k.return',
            'void': 'owner_view.k.void', 'unpaid': 'owner_view.k.unpaid', 'cash_short': 'owner_view.k.cash_short',
            'not_received': 'desk.s5.wallet_not_received', 'waste': 'owner_view.k.waste'}
KIND_ICON = {'discount': 'percent', 'comp': 'gift', 'reopen': 'undo', 'return': 'ret', 'void': 'void',
             'unpaid': 'handunpaid', 'cash_short': 'cash', 'not_received': 'qr', 'waste': 'drop'}
MAIN_LEAKS = {'discount': (9840, 14), 'comp': (1650, 3), 'reopen': (2280, 2), 'return': (1150, 1), 'void': (3720, 5),
              'unpaid': (0, 0), 'cash_short': (2400, 1), 'not_received': (0, 0), 'waste': (1960, 4)}
MAIN_LEAK_USUAL = 14700
BUSY_LEAKS = {'discount': (64300, 88), 'comp': (12900, 21), 'reopen': (18450, 9), 'return': (9800, 6), 'void': (27640, 47),
              'unpaid': (3200, 2), 'cash_short': (7900, 3), 'not_received': (4500, 2), 'waste': (15300, 19)}

DISC_BY_REQ = [('ali', 3200, 5), ('hina', 1140, 2), ('omar', 2600, 3), ('sana', 2900, 4)]
DISC_BY_OK = [('omar', 8700, 12), ('zara', 1140, 2)]
DISC_BY_WHY = [('disc.r.regular', 4100, 6), ('disc.r.round', 1480, 5), ('disc.r.owner', 2600, 1), ('disc.r.complaint', 1660, 2)]
for split in (DISC_BY_REQ, DISC_BY_OK, DISC_BY_WHY):
    assert sum(v for _, v, _ in split) == MAIN_LEAKS['discount'][0] and sum(c for _, _, c in split) == MAIN_LEAKS['discount'][1]

DISC_EV = [  # (time, label, value, reason, asked, approved, flags)
    ('2:24 PM', ('t', 7), 980, 'disc.r.regular', 'ali', 'omar', []),
    ('2:02 PM', ('k', 41), 300, 'disc.r.round', 'sana', 'omar', []),
    ('1:47 PM', ('t', 12), 2600, 'disc.r.owner', 'omar', 'omar', ['self']),
    ('1:31 PM', ('p', 'SUV'), 240, 'disc.r.round', 'hina', 'zara', []),
    ('1:18 PM', ('t', 3), 1120, 'disc.r.complaint', 'sana', 'omar', []),
    ('12:56 PM', ('k', 22), 900, 'disc.r.regular', 'hina', 'zara', []),
]
VOID_EV = [
    ('2:10 PM', ('k', 57), 'Masala fries', 1, 480, 'Customer changed mind', 'ali', 'omar', []),
    ('1:12 PM', ('t', 4), 'Chicken burger', 2, 1380, 'Wrong item', 'sana', 'omar', ['after_print']),
    ('12:40 PM', ('t', 9), 'Club sandwich', 1, 920, 'Kitchen mistake', 'ali', 'omar', []),
    ('11:21 AM', ('k', 18), 'Cappuccino', 2, 640, 'Too late', 'hina', 'omar', []),
    ('10:05 AM', ('t', 2), 'Mint lemonade', 1, 300, 'Customer changed mind', 'sana', None, ['no_ok']),
]
assert sum(v[4] for v in VOID_EV) == MAIN_LEAKS['void'][0]
SHIFTS = [  # staff, from, to, expected, counted, state
    ('bilal', '9:00 AM', '1:05 PM', 64820, 62420, 'wait', 'shift.r.unknown'),
    ('hina', '9:00 AM', '12:00 PM', 18300, 18300, 'ok', None),
    ('sana', '1:05 PM', None, None, None, 'open', None),
    ('zara', '12:00 PM', None, None, None, 'open', None),
]
WASTE = [('Chicken (kg)', 1120), ('Bread buns', 480), ('Milk', 360)]
assert sum(v for _, v in WASTE) == MAIN_LEAKS['waste'][0]

ITEMS = [  # name, category, units, item sales, cost (None = not costed)
    ('Chicken burger', 'Burgers', 86, 47300, 19780), ('Chicken biryani', 'Rice', 41, 26650, 11070),
    ('Club sandwich', 'Sandwiches', 38, 20900, 8360), ('Masala fries', 'Sides', 97, 19400, 5820),
    ('Grilled fish', 'Mains', 14, 18200, 9100), ('Cappuccino', 'Drinks', 52, 15600, 3640),
    ('Mint lemonade', 'Drinks', 61, 12200, 2440), ('Daal', 'Mains', 22, 6600, None),
    ('Garlic naan', 'Breads', 64, 3840, 1280), ('Brownie', 'Desserts', 19, 3990, 1330),
]
ITEMS_TOTAL = sum(i[3] for i in ITEMS)
TAX = [('Standard · 16%', 18930), ('Card rate · 5%', 3940), ('Drinks · 16%', 2740), ('Exempt · 0%', 0)]
assert sum(v for _, v in TAX) == MAIN['tax']
TAKINGS = [('ali', 41230), ('bilal', 62420 - 3610), ('hina', 18300), ('sana', 47920), ('zara', 41160)]
TAKINGS[-1] = ('zara', MAIN['sales'] - sum(v for _, v in TAKINGS[:-1]))
WEEK = [  # code, day, mon, sales, usual, flags
    ('Sat', 5, 'Dec', 584200, 561000, ''), ('Sun', 6, 'Dec', 640900, 602300, ''), ('Mon', 7, 'Dec', 401300, 423800, ''),
    ('Tue', 8, 'Dec', 398700, 410200, ''), ('Wed', 9, 'Dec', 433100, 418900, ''), ('Thu', 10, 'Dec', 486920, 502100, ''),
    ('Fri', 11, 'Dec', MAIN['sales'], sum(USUAL_FRI.values()), 'part'),
]

# All branches (3) — today, 2:31 PM
ALL3 = [
    dict(name='Main Boulevard', sales=MAIN['sales'], delta=('up', 10), leak=23000, eye=5, state='live', asof='2:31 PM'),
    dict(name='City Centre', sales=1184300, delta=('up', 4), leak=41200, eye=4, state='live', asof='2:30 PM'),
    dict(name='Riverside', sales=61900, delta=None, leak=2100, eye=0, state='live', asof='2:31 PM', new=True),
]
CHAIN15 = [
    ('Airport', 412300, ('up', 6), 18200, 2, 'live'), ('City Centre', 1184300, ('up', 4), 41200, 4, 'live'),
    ('Harbour', 233800, ('down', 9), 9800, 1, 'live'), ('Hilltop', 156200, ('down', 2), 6100, 0, 'live'),
    ('Lakeside', 298700, ('up', 1), 11300, 1, 'live'), ('Main Boulevard', MAIN['sales'], ('up', 10), 23000, 5, 'live'),
    ('Mall Road', 655400, ('up', 12), 27900, 3, 'offline'), ('Market Square', 341900, ('same', 0), 12800, 0, 'live'),
    ('North Park', 187600, ('down', 14), 15400, 2, 'delayed'), ('Old Town', 264300, ('up', 3), 8700, 0, 'live'),
    ('Riverside', 61900, None, 2100, 0, 'live'), ('Station', 501200, ('up', 7), 19800, 2, 'live'),
    ('Tech Park', 145800, ('down', 5), 5200, 1, 'live'), ('University', 219400, ('up', 18), 7600, 0, 'live'),
    ('West End', 377100, ('down', 1), 14900, 1, 'live'),
]


def label(lbl):
    kind, v = lbl
    if kind == 't':
        return t('bill.table', n=f'<span class="ov-num">{v}</span>')
    if kind == 'k':
        return f'<span class="ov-num">#{v}</span>'
    return t('shell.tab.parking') + f' <span class="ov-num">{v}</span>'


def staff(k):
    return f'<bdi>{esc(STAFF[k])}</bdi>'


# ============================================================ components
def pct_of(a, b):
    return round(100 * (a / b - 1))


def delta(kind, p, good_when_up=True, note=None):
    if kind is None:
        return f'<span class="ov-delta ov-delta--none">{t("owner_view.no_history")}</span>'
    if kind == 'same':
        return f'<span class="ov-delta ov-delta--flat">{ic("eq")}{t("owner_view.delta.same")}</span>'
    good = (kind == 'up') == good_when_up
    tone = 'good' if good else 'bad'
    arrow = 'up' if kind == 'up' else 'dn'
    txt = t('owner_view.delta.up' if kind == 'up' else 'owner_view.delta.down', p=pct(p))
    return f'<span class="ov-delta ov-delta--{tone}">{ic(arrow)}{txt}</span>'


def kpi(label_html, value_html, delta_html='', ctx='', lead=False, extra='', wide=False):
    return (f'<div class="ov-kpi{" ov-kpi--lead" if lead else ""}{" ov-kpi--wide" if wide else ""}"><span class="ov-kpi__l">{label_html}</span>'
            f'<span class="ov-kpi__v">{value_html}</span>{delta_html}'
            f'{f"<span class=ov-kpi__c>{ctx}</span>" if ctx else ""}{extra}</div>')


def stamp(branch, dhtml, asof):
    return f'<span class="ov-stamp">{t("owner_view.as_of_stamp", b=esc(branch), d=dhtml, t=tm(asof))}</span>'


def appbar_phone(title, end='', back=None):
    start = (f'<button class="pos-more" aria-label="back">{ic("back", "pos-icon pos-icon--flip")}</button>' if back
             else f'<button class="pos-more" aria-label="menu">{ic("menu")}</button>')
    return (f'<header class="pos-appbar pos-appbar--phone">{start}<h1 class="pos-appbar__title">{title}</h1>'
            f'<div class="pos-appbar__end">{end}</div></header>')


def branch_select(name, n=3):
    if n < 2:
        return ''
    return (f'<label class="pos-row pos-appbar__branch"><span class="pos-field__label">{t("owner_view.branch")}</span>'
            f'<select class="pos-select" name="branch"><option>{esc(name)}</option></select></label>')


def branch_pill(name):
    return (f'<button class="ov-session" aria-label="branch">{ic("store")}<bdi>{esc(name)}</bdi>{ic("chevd")}</button>')


def ctx_bar(session_html, fresh='live', asof='2:31 PM', chips='', since=None):
    if fresh == 'live':
        f = f'<span class="ov-fresh" data-src="owner_days.as_of / built_at"><i class="ov-dot"></i>{t("owner_view.live")} · {t("owner_view.as_of", t=tm(asof))}</span>'
    elif fresh == 'closed':
        f = f'<span class="ov-fresh" data-src="owner_days.as_of">{ic("lock")}{t("owner_view.as_of", t=tm(asof))}</span>'
    else:
        key = 'owner_view.not_live.offline' if fresh == 'offline' else 'owner_view.not_live.delayed'
        f = f'<span class="ov-fresh ov-fresh--stale" data-src="E15′: last_push_at, last_hub_time − open_as_of"><i class="ov-dot"></i>{t(key, t=tm(since or asof))}</span>'
    return f'<div class="ov-ctx">{session_html}{f}{chips}</div>'


def session_btn(main_html, sub_html=''):
    return (f'<button class="ov-session" data-src="owner-days / days: business_date, z_no, closed">{ic("cal")}<span>{main_html}'
            f'{f" <small>· {sub_html}</small>" if sub_html else ""}</span>{ic("chevd")}</button>')


def tabs(active):
    out = []
    for k in ('home', 'sales', 'leakage'):
        out.append(f'<button class="pos-seg__opt" aria-pressed="{"true" if k == active else "false"}">{t("owner_view.tab." + k)}</button>')
    return f'<div class="ov-tabs"><div class="pos-seg pos-seg--block" role="tablist">{"".join(out)}</div></div>'


def earlier_chip(not_closed=False):
    key = 'owner_view.not_closed_earlier' if not_closed else 'owner_view.earlier_hub'
    return f'<span class="pos-chip pos-chip--info" data-src="days[].earlier_hub">{ic("layers")}{t(key)}</span>'


def one_line(text_html, sub_html='', quiet=False, st=''):
    return (f'<section class="ov-line{" ov-line--quiet" if quiet else ""}">{st}<p class="ov-line__t">{text_html}</p>'
            f'{f"<p class=ov-line__s>{sub_html}</p>" if sub_html else ""}</section>')


def line_live(sales, kind, p, wdc, eye_n):
    cmp_ = {'up': lambda: t('owner_view.line.up', p=pct(p), wd=wd(wdc)), 'down': lambda: t('owner_view.line.down', p=pct(p), wd=wd(wdc)),
            'same': lambda: t('owner_view.line.same', wd=wd(wdc)), None: lambda: t('owner_view.line.first', wd=wd(wdc))}[kind]()
    cls = {'up': 'ov-up', 'down': 'ov-down'}.get(kind, '')
    eye = t('owner_view.line.eye_0') if eye_n == 0 else t('owner_view.line.eye_1') if eye_n == 1 else t('owner_view.line.eye_n', n=pct(eye_n))
    return t('owner_view.line.live', rs=rs(sales, 'money.sales_minor'), cmp=f'<span class="{cls}">{cmp_}</span>',
             eye=f'<span class="{"ov-attn" if eye_n else "ov-up"}">{eye}</span>')


def eye_block(rows, more=0, clear=False):
    head = f'<div class="ov-eye__h">{ic("eye")}{t("owner_view.eye.title")}'
    if rows:
        head += f' <span class="ov-eye__n">{len(rows) + more}</span>'
    head += '</div>'
    if clear:
        return f'<section class="ov-eye">{head}<div class="ov-clear">{ic("checkc")}{t("owner_view.eye.clear")}</div></section>'
    body = ''
    for sev, title, sub, amount, rule in rows:
        sv = (f'<span class="ov-sev ov-sev--{sev}">{ic("warn" if sev == "high" else "info")}'
              f'{t("owner_view.eye.high" if sev == "high" else "owner_view.eye.med")}</span>')
        body += (f'<a class="ov-rule" href="#" data-src="rules[{rule}] → ref (v0.9.2 A2)">{sv}<span><span class="ov-rule__t">{title}</span>'
                 f'<span class="ov-rule__s">{sub}</span></span><span class="ov-rule__rs">{amount}</span>{ic("chev", "pos-icon pos-icon--flip")}</a>')
    if more:
        body += f'<button class="ov-more">{t("owner_view.eye.more", n=pct(more))}{ic("chevd")}</button>'
    return f'<section class="ov-eye">{head}{body}</section>'


def main_rules():
    return [
        ('high', t('owner_view.e1', rs=rs(2400, 'cash.shifts[].variance_minor')),
         t('owner_view.e1_s', who=staff('bilal'), t=tm('1:05 PM'), why=t('shift.r.unknown')), '', 'E1'),
        ('med', t('owner_view.e4', x=pct('1.6'), wd=wd('Fri')),
         t('owner_view.e4_s', rs=rs(9840, 'leaks.discount.value_minor'), u=rs(6150, 'baseline: leaks.discount (whole day)')), '', 'E4'),
        ('med', t('owner_view.e6_void'),
         t('owner_view.e6_s', label=label(('t', 4)), item=f'Chicken burger × <span class="ov-num">2</span>', who=staff('sana')),
         rs(1380, 'evidence.void[].value_minor'), 'E6'),
        ('med', t('today.open_long'), t('owner_view.e7_s', label=label(('t', 9)), m=pct(74)), rs(4320, 'live.open_bills[].due_minor (v0.9.2 A6)'), 'E7'),
        ('med', t('owner_view.e2', n=pct(2)), t('owner_view.e2_s', d=tm('40 min')), rs(3150, 'live.to_verify.value_minor'), 'E2'),
    ]


def busy_rules():
    r = []
    r.append(('high', t('owner_view.e1', rs=rs(4100)), t('owner_view.e1_s', who=staff('ali'), t=tm('4:12 PM'), why=t('shift.r.change')), '', 'E1'))
    r.append(('high', t('desk.s5.wallet_not_received'), t('owner_view.e3_s', n=pct(2), who=staff('omar')), rs(4500), 'E3'))
    r.append(('high', t('owner_view.e2', n=pct(9)), t('owner_view.e2_s', d=tm('2 h 40 min')), rs(18750), 'E2'))
    r.append(('high', t('owner_view.e1', rs=rs(2300)), t('owner_view.e1_s', who=staff('zara'), t=tm('7:40 PM'), why=t('shift.r.unknown')), '', 'E1'))
    r.append(('high', t('owner_view.e10', n=pct(2)), t('owner_view.e10_s'), '', 'E10'))
    r.append(('med', t('owner_view.e4', x=pct('1.7'), wd=wd('Fri')), t('owner_view.e4_s', rs=rs(64300), u=rs(37800)), '', 'E4'))
    r.append(('med', t('today.open_long'), t('owner_view.e7_s', label=label(('t', 21)), m=pct(96)), rs(7980), 'E7'))
    r.append(('med', t('owner_view.e6_reopen'), t('owner_view.e6_s', label=label(('k', 311)), item=t('disc.r.complaint'), who=staff('omar')), rs(3650), 'E6'))
    r.append(('med', t('owner_view.e6_void'), t('owner_view.e6_s', label=label(('t', 14)), item='Grilled fish × <span class="ov-num">2</span>', who=staff('hina')), rs(2600), 'E6'))
    r.append(('med', t('today.open_long'), t('owner_view.e7_s', label=label(('t', 6)), m=pct(81)), rs(5420), 'E7'))
    r.append(('med', t('owner_view.e6_void'), t('owner_view.e6_s', label=label(('k', 288)), item='Club sandwich × <span class="ov-num">3</span>', who=staff('ali')), rs(1650), 'E6'))
    r.append(('med', t('owner_view.e1', rs=rs(1500)), t('owner_view.e1_s', who=staff('sana'), t=tm('9:55 PM'), why=t('shift.r.unknown')), '', 'E1'))
    return r


def chart_sofar(today, usual, now_h, open_h=9, close_h=24, w=358, h=176):
    def cum(d, upto):
        out, c = [(open_h, 0)], 0
        for hr in range(open_h, close_h):
            v = d.get(hr, 0)
            if hr + 1 <= upto:
                c += v
                out.append((hr + 1, c))
            elif hr < upto:
                c += v
                out.append((upto, c))
                break
        return out
    tl = cum(today, now_h)
    ul = cum(usual, close_h)
    ymax = max(ul[-1][1], tl[-1][1]) * 1.08
    px = lambda x: 34 + (x - open_h) / (close_h - open_h) * (w - 44)  # noqa: E731
    py = lambda y: h - 22 - y / ymax * (h - 34)  # noqa: E731
    grid = ''
    for k in range(0, 4):
        yv = ymax / 3 * k
        lab = f'{int(yv / 1000)}K' if yv < 1e6 else f'{yv / 1e6:.1f}M'
        grid += f'<line class="c-grid" x1="34" x2="{w - 6}" y1="{py(yv):.1f}" y2="{py(yv):.1f}"/><text class="c-axis" x="2" y="{py(yv) + 4:.1f}">{lab}</text>'
    for hr, lab in ((9, '9 AM'), (12, '12 PM'), (15, '3 PM'), (18, '6 PM'), (21, '9 PM'), (24, '12 AM')):
        if open_h <= hr <= close_h:
            anchor = 'end' if hr == close_h else 'middle'
            grid += f'<text class="c-axis" text-anchor="{anchor}" x="{px(hr):.1f}" y="{h - 4}">{lab}</text>'
    up = ' '.join(f'{px(x):.1f},{py(y):.1f}' for x, y in ul)
    tp = ' '.join(f'{px(x):.1f},{py(y):.1f}' for x, y in tl)
    area = f'{px(open_h):.1f},{py(0):.1f} ' + tp + f' {px(tl[-1][0]):.1f},{py(0):.1f}'
    nx, ny = px(tl[-1][0]), py(tl[-1][1])
    return (f'<svg class="ov-chart" viewBox="0 0 {w} {h}" role="img" aria-label="sales so far vs usual" direction="ltr">'
            f'{grid}<polygon class="c-today-area" points="{area}"/><polyline class="c-usual" points="{up}"/>'
            f'<polyline class="c-today" points="{tp}"/><line class="c-now" x1="{nx:.1f}" x2="{nx:.1f}" y1="10" y2="{h - 22}"/>'
            f'<circle class="c-nowdot" cx="{nx:.1f}" cy="{ny:.1f}" r="5"/></svg>')


def chart_hours(today, usual, w=358, h=190, open_h=9, close_h=24, now_h=None):
    hours = list(range(open_h, close_h))
    ymax = max(max(today.values()), max(usual.values())) * 1.12
    bw = (w - 40) / len(hours)
    px = lambda i: 36 + i * bw  # noqa: E731
    py = lambda y: h - 22 - y / ymax * (h - 32)  # noqa: E731
    out = ''
    for k in range(0, 4):
        yv = ymax / 3 * k
        out += f'<line class="c-grid" x1="34" x2="{w - 4}" y1="{py(yv):.1f}" y2="{py(yv):.1f}"/><text class="c-axis" x="2" y="{py(yv) + 4:.1f}">{int(yv / 1000)}K</text>'
    for i, hr in enumerate(hours):
        v = today.get(hr)
        part = now_h is not None and hr < now_h < hr + 1
        if v:
            out += f'<rect class="c-bar{" c-bar--part" if part else ""}" x="{px(i) + 2:.1f}" y="{py(v):.1f}" width="{bw - 4:.1f}" height="{py(0) - py(v):.1f}" rx="2"/>'
        u = usual.get(hr, 0)
        out += f'<line class="c-mark" x1="{px(i) + 1:.1f}" x2="{px(i) + bw - 1:.1f}" y1="{py(u):.1f}" y2="{py(u):.1f}"/>'
        if hr % 3 == 0:
            lab = f'{hr % 12 or 12}{"AM" if hr < 12 or hr == 24 else "PM"}'
            out += f'<text class="c-axis" x="{px(i) - 2:.1f}" y="{h - 4}">{lab}</text>'
    return f'<svg class="ov-chart" viewBox="0 0 {w} {h}" role="img" direction="ltr">{out}</svg>'


def chart_days(days, w=358, h=200):
    ymax = max(max(d[3], d[4]) for d in days) * 1.12
    bw = (w - 40) / len(days)
    px = lambda i: 36 + i * bw  # noqa: E731
    py = lambda y: h - 30 - y / ymax * (h - 40)  # noqa: E731
    out = ''
    for k in range(0, 4):
        yv = ymax / 3 * k
        out += f'<line class="c-grid" x1="34" x2="{w - 4}" y1="{py(yv):.1f}" y2="{py(yv):.1f}"/><text class="c-axis" x="2" y="{py(yv) + 4:.1f}">{int(yv / 1000)}K</text>'
    for i, (code, day, mon, sales, usual, flag) in enumerate(days):
        cls = 'c-bar--part' if flag == 'part' else 'c-bar--earlier' if flag == 'earlier' else ''
        out += f'<rect class="c-bar {cls}" x="{px(i) + 4:.1f}" y="{py(sales):.1f}" width="{bw - 8:.1f}" height="{py(0) - py(sales):.1f}" rx="3"/>'
        out += f'<line class="c-mark" x1="{px(i) + 2:.1f}" x2="{px(i) + bw - 2:.1f}" y1="{py(usual):.1f}" y2="{py(usual):.1f}"/>'
        out += f'<text class="c-axis" x="{px(i) + bw / 2 - 9:.1f}" y="{h - 16}">{code}</text><text class="c-axis" x="{px(i) + bw / 2 - 5:.1f}" y="{h - 3}">{day}</text>'
    return f'<svg class="ov-chart" viewBox="0 0 {w} {h}" role="img" direction="ltr">{out}</svg>'


def split_rows(rows, total=None, fld=''):
    mx = max(v for _, v, _ in rows) or 1
    out = ''
    tot = sum(v for _, v, _ in rows)
    for name, v, sub in rows:
        p = round(100 * v / tot) if tot else 0
        out += (f'<div class="ov-split__r"><span class="ov-split__n">{name} <small>· {pct(p)}%{(" · " + sub) if sub else ""}</small></span>'
                f'<span class="ov-split__v">{rs(v, fld)}</span><span class="ov-split__bar"><i style="width:{100 * v / mx:.0f}%"></i></span></div>')
    if total:
        out += f'<div class="ov-split__r ov-split__r--total"><span class="ov-split__n">{total}</span><span class="ov-split__v">{rs(tot)}</span></div>'
    return f'<div class="ov-split">{out}</div>'


def card(title, icon, body, small='', cls=''):
    return (f'<section class="ov-card {cls}"><h2 class="ov-card__h">{ic(icon)}<span>{title}</span>{f"<small>{small}</small>" if small else ""}</h2>{body}</section>')


# ============================================================ HOME blocks
def home_kpis(m, kpis4=False, stale=False, leak=23000, leak_usual=MAIN_LEAK_USUAL, no_hist=False, closed=False, usual=None, at='2:30 PM'):
    usual = usual if usual is not None else m['usual_now']
    p = pct_of(m['sales'], usual)
    vs = t('owner_view.vs_day', wd=wd(m['wd'])) if closed else t('owner_view.vs_time', wd=wd(m['wd']), t=tm(at))
    d_sales = delta(None, 0) if no_hist else delta('up' if p >= 0 else 'down', abs(p))
    u_line = '' if no_hist else f'<span class="ov-usual">{t("owner_view.usual_dates", dates=dates_list(USUAL_FRI_DATES))} · <b>{rs(usual, "baseline.hours (clock, v0.9.2 A3)")}</b></span>'
    avg = round(m['sales'] / m['bills'])
    lp = round(leak / leak_usual, 1)
    d_leak = (delta(None, 0) if no_hist else
              f'<span class="ov-delta ov-delta--bad">{ic("up")}{t("owner_view.delta.times", x=pct(lp))}</span>' if lp >= 1.2 else delta('same', 0))
    k = [
        kpi(t('today.net'), rs(m['sales'], 'money.sales_minor'), d_sales, (vs if not no_hist else '') + ('<br>' + u_line if u_line else ''), lead=True),
        kpi(t('today.bills'), num(m['bills'], 'money.bills'), '', ''),
        kpi(t('today.avg'), rs(avg, 'money.bills_average_minor (whole Rs)'), '', t('owner_view.avg_note')),
        kpi(t('owner_view.kpi.leakage'), rs(leak, 'Σ leaks[kind].value_minor'), d_leak,
            '' if no_hist else t('owner_view.leak_whole_day', wd=wd(m['wd'])) + f' · {rs(leak_usual, "baseline: Σ leaks (whole day)")}', wide=True),
    ]
    return f'<div class="ov-kpis{" ov-kpis--4" if kpis4 else ""}">{"".join(k)}</div>'


def sales_help(m, unrefunded=None):
    s = t('owner_view.sales_help', tax=rs(m['tax'], 'money.sale_tax_minor'), sc=rs(m['sc'], 'money.sale_service_charge_minor'))
    if unrefunded:
        s += ' ' + t('owner_view.unrefunded', rs=rs(unrefunded, 'money.unrefunded_credits_minor'))
    return f'<div class="ov-help">{ic("info")}<span>{s}</span></div>'


def home_chart(m, hours=None, now_h=None):
    hours = hours or TODAY_HOURS
    now_h = now_h or m['now_h']
    take = t('owner_view.take.ahead', wd=wd(m['wd']), t=tm('1 PM'))
    legend = (f'<div class="ov-legend"><span><i></i>{t("owner_view.chart.today")}</span><span><i class="u"></i>'
              f'{t("owner_view.chart.usual", wd=wd(m["wd"]))}</span></div>')
    return card(t('owner_view.chart.so_far'), 'chart',
                f'<p class="ov-take">{take}</p><div data-src="money.hours[] (clock) vs baseline">{chart_sofar(hours, USUAL_FRI, now_h)}</div>{legend}')


def home_splits(m):
    ot = [(t(k), v, t('mgr.bills_n', n=pct(b))) for k, v, b in m['order_type']]
    dine_p = round(100 * m['order_type'][0][1] / m['sales'])
    cash_p = round(100 * m['by_mode'][0][1] / m['sales'])
    pm = [(esc(n) if n not in ('Cash', 'Card') else t('pay.cash' if n == 'Cash' else 'pay.card'), v, '') for n, v in m['by_mode']]
    a = card(t('owner_view.order_type'), 'grid', f'<p class="ov-take">{t("owner_view.order_type_take", p=pct(dine_p))}</p>' + split_rows(ot, fld='money.order_type'))
    b = card(t('today.by_how'), 'cash', f'<p class="ov-take">{t("owner_view.pay_take", p=pct(cash_p))}</p>' + split_rows(pm, total=t('today.net'), fld='money.by_mode[].net_minor'))
    return a, b


def home_open(m):
    o = m['open_bills']
    v = m['verify']
    f = m['fiscal']
    body = (f'<div class="ov-kv">{t("today.open")} <small>· {t("mgr.bills_n", n=num(o["n"], "live.open_bills.length"))} · '
            f'{t("owner_view.open_long_n", n=pct(o["long"]))}</small><span>{rs(o["due"], "Σ live.open_bills[].due_minor (v0.9.2 A6)")}</span></div>'
            f'<div class="ov-kv">{t("mgr.verify")} <small>· {t("owner_view.verify_n", n=num(v["n"], "live.to_verify.count"), t=tm(v["oldest"], "live.to_verify.oldest_at"))}</small>'
            f'<span>{rs(v["rs"], "live.to_verify.value_minor")}</span></div>'
            f'<div class="ov-kv">{t("today.fiscal")} <small>· {t("today.fiscal_v", a=num(f["a"], "live.fiscal (sent)"), p=num(f["p"], "live.fiscal.pending"), r=num(f["r"], "live.fiscal.rejected"))}</small><span></span></div>')
    return card(t('owner_view.open_now'), 'bill', body)


def yday_card():
    st = stamp('Main Boulevard', dlabel('Thu', 10, 'Dec'), '12:48 AM')
    v = (f'<div class="ov-kpis">{kpi(t("today.net"), rs(486920, "yesterday: money.sales_minor"), delta("down", 3), t("owner_view.vs_day", wd=wd("Thu")))}'
         f'{kpi(t("owner_view.kpi.leakage"), rs(17400, "yesterday: Σ leaks"), "", t("owner_view.line.eye_n", n=pct(2)))}</div>')
    return (f'<section class="ov-card ov-card--yday">{st}<h2 class="ov-card__h">{ic("cal")}<span>{t("owner_view.yday.title", d=dlabel("Thu", 10, "Dec"))} · {dr(341)}</span></h2>'
            f'{v}<p class="ov-card__p">{t("mgr.bills_n", n=num(312, "money.bills"))} · {t("owner_view.yday.why")}</p>'
            f'<a class="pos-btn pos-btn--block" href="#">{ic("forward", "pos-icon pos-icon--flip")}{t("owner_view.yday.open")}</a></section>')


def night_card():
    st = stamp('Main Boulevard', dlabel('Fri', 11, 'Dec'), '12:41 AM')
    s = (f'<p class="ov-line__t">{t("owner_view.line.closed", d=dlabel("Fri", 11, "Dec"), rs=rsc(612480, "money.sales_minor"), cmp="<span class=ov-up>" + t("owner_view.line.up", p=pct(pct_of(612480, sum(USUAL_FRI.values()))), wd=wd("Fri")) + "</span>", eye="<span class=ov-attn>" + t("owner_view.line.eye_n", n=pct(3)) + "</span>")}</p>'
         f'<p class="ov-line__s">{t("today.closed", d=dshort(11, "Dec"), n=dr(342))} · {t("owner_view.night.cash", rs=rs(2400), n=pct(1))}</p>')
    return f'<section class="ov-line">{st}{s}</section>'


# ============================================================ page shells
def phone_page(content, title=None, ctx='', tab='home', branch='Main Boulevard', n_branches=3, back=False):
    title = title or t('owner_view.nav.dashboard')
    if ctx and n_branches > 1:
        ctx = ctx.replace('<div class="ov-ctx">', '<div class="ov-ctx">' + branch_pill(branch), 1)
    tb = tabs(tab) if tab else ''
    return f'<div class="pos-page">{appbar_phone(title, "", back)}{ctx}{tb}<main class="ov-page">{content}</main></div>'


def sidenav(current='dashboard', admin=False):
    if admin:
        items = [('grid', 'admin.title', False), ('screen', None, False)]
    groups = [
        (t('owner_view.nav.group'), [('chart', t('owner_view.nav.dashboard'), current == 'dashboard')]),
        ('Menu' if not ur() else 'مینو', [('list', 'Items' if not ur() else 'آئٹم', False), ('layers', 'Size groups' if not ur() else 'سائز گروپ', False),
                                          ('sliders', 'Choice groups' if not ur() else 'چوائس گروپ', False), ('tag', 'Deals' if not ur() else 'ڈیلز', False),
                                          ('pot', 'Stock items' if not ur() else 'اسٹاک آئٹم', False), ('box', 'Recipes' if not ur() else 'ترکیبیں', False)]),
        ('Restaurant' if not ur() else 'ریسٹورنٹ', [('grid', 'Floors' if not ur() else 'فلور', False), ('flame', 'Stations' if not ur() else 'اسٹیشن', False),
                                                    ('person', 'People' if not ur() else 'لوگ', False), ('home', 'Branches' if not ur() else 'برانچیں', False)]),
    ]
    out = (f'<nav class="pos-sidenav"><div class="pos-sidenav__brand"><strong><bdi>{OWNER}</bdi></strong>'
           f'<span>{t("owner_view.brand_sub")}</span></div>')
    for g, its in groups:
        out += f'<span class="caption">{g}</span>'
        for icn, lab, cur in its:
            out += f'<a class="pos-sidenav__item" href="#"{" aria-current=page" if cur else ""}>{ic(icn)}{lab}</a>'
    out += f'<div class="pos-sidenav__foot"><span class="pos-sidenav__who">{OWNER}</span><button class="pos-btn pos-btn--block">{ic("logout")}{"Sign out" if not ur() else "سائن آؤٹ"}</button></div></nav>'
    return out


def tablet_page(content, ctx='', tab='home', branch='Main Boulevard', landscape=True, title=None):
    title = title or t('owner_view.nav.dashboard')
    bar = (f'<header class="pos-appbar">{"" if landscape else "<button class=pos-more aria-label=menu>" + ic("menu") + "</button>"}<h1 class="pos-appbar__title">{title}</h1>'
           f'<div class="pos-appbar__end">{branch_select(branch)}</div></header>')
    tb = tabs(tab) if tab else ''
    main = f'{bar}{ctx}{tb}<main class="ov-page ov-page--wide">{content}</main>'
    if landscape:
        return f'<div class="pos-page"><div class="pos-shell">{sidenav()}<div class="pos-shell__main">{main}</div></div></div>'
    return f'<div class="pos-page">{main}</div>'


def hub_owner_page(content, ctx='', tab='home', phone=False):
    back = (f'<a class="pos-btn" href="/admin/">{ic("back", "pos-icon pos-icon--flip")}{t("admin.owner.back")}</a>')
    if phone:
        bar = (f'<header class="pos-appbar pos-appbar--phone"><a class="pos-more" href="/admin/" aria-label="back">{ic("back", "pos-icon pos-icon--flip")}</a>'
               f'<h1 class="pos-appbar__title">{t("admin.nav_owner_view")}</h1></header>')
    else:
        bar = (f'<header class="pos-appbar">{back}<h1 class="pos-appbar__title">{t("admin.nav_owner_view")} · <bdi>Main Boulevard</bdi></h1>'
               f'<div class="pos-appbar__end"><span class="caption">{t("admin.owner.same")}</span></div></header>')
    return f'<div class="pos-page">{bar}{ctx}{tabs(tab) if tab else ""}<main class="ov-page{"" if phone else " ov-page--wide"}">{content}</main></div>'


# ============================================================ screens
def today_session():
    return session_btn(t('owner_view.session.today'), dshort(11, 'Dec'))


def home_main(layout='phone', stale=False, unrefunded=None):
    m = MAIN
    st = stamp(m['branch'], dlabel('Fri', 11, 'Dec'), m['now'])
    p = pct_of(m['sales'], m['usual_now'])
    line = one_line(line_live(m['sales'], 'up', p, 'Fri', 5), t('owner_view.line.sub_live'), st=st)
    kp = home_kpis(m, kpis4=(layout != 'phone'))
    eye = eye_block(main_rules())
    ch = home_chart(m)
    a, b = home_splits(m)
    op = home_open(m)
    hp = sales_help(m, unrefunded)
    if layout == 'phone':
        return line + kp + hp + eye + ch + op + a + b
    if layout == 'tp':
        return line + kp + hp + f'<div class="ov-cols ov-cols--2"><div class="ov-stack">{eye}{op}</div><div class="ov-stack">{ch}{a}{b}</div></div>'
    return line + kp + f'<div class="ov-cols ov-cols--3"><div class="ov-stack">{eye}{hp}</div><div class="ov-stack">{ch}{op}</div><div class="ov-stack">{a}{b}</div></div>'


def home_stale():
    m = MAIN
    nl = (f'<div class="ov-notlive" role="alert">{ic("wifi_off")}<div><b>{t("owner_view.not_live.offline", t=tm("9:12 PM"))}</b>'
          f'<span>{t("owner_view.not_live.body", t=tm("9:12 PM"))}</span></div></div>')
    st = stamp(m['branch'], dlabel('Fri', 11, 'Dec'), '9:12 PM')
    line = one_line(t('owner_view.line.stale', t=tm('9:12 PM'), rs=rs(468200, 'money.sales_minor')), st=st, quiet=True)
    assert sum(STALE_HOURS.values()) == 468200
    usual_912 = round(sum(v for h, v in USUAL_FRI.items() if h < 21) + USUAL_FRI[21] * 12 / 60)
    mm = dict(m, sales=468200, bills=309)
    kp = home_kpis(mm, leak=31800, usual=usual_912, at='9:12 PM')
    rows = [('high', t('owner_view.not_live.short'), t('owner_view.not_live.offline', t=tm('9:12 PM')), '', 'E15′')] + main_rules()[:3]
    return f'<div class="is-stale">{nl}{line}{kp}{eye_block(rows)}{home_chart(m, STALE_HOURS, 21.2)}</div>'


def home_yesterday():
    m = dict(MAIN, sales=6300, bills=7, now='9:14 AM')
    st = stamp(m['branch'], dlabel('Fri', 11, 'Dec'), '9:14 AM')
    line = one_line(line_live(6300, 'down', 4, 'Fri', 0), t('owner_view.line.sub_live'), quiet=True, st=st)
    kp = (f'<div class="ov-kpis">{kpi(t("today.net"), rs(6300, "money.sales_minor"), delta("down", 4), t("owner_view.vs_time", wd=wd("Fri"), t=tm("9:14 AM")))}'
          f'{kpi(t("today.bills"), num(7, "money.bills"))}</div>')
    return yday_card() + line + kp + eye_block([], clear=True)


def home_closed():
    m = dict(MAIN, sales=612480, bills=402)
    kp = home_kpis(m, leak=38900, closed=True, usual=sum(USUAL_FRI.values()))
    a, b = home_splits(dict(m, order_type=[('shell.tab.dine_in', 331200, 198), ('shell.tab.takeaway', 214080, 172), ('shell.tab.parking', 67200, 32)],
                                by_mode=[('Cash', 288100, ''), ('Card', 236480, ''), ('QR wallet', 71200, ''), ('Bank transfer', 16700, '')] and
                                [('Cash', 288100), ('Card', 236480), ('QR wallet', 71200), ('Bank transfer', 16700)]))
    rows = main_rules()[:3]
    return night_card() + kp + eye_block(rows) + a + b


def home_new_branch():
    st = stamp('Riverside', dlabel('Fri', 11, 'Dec'), '2:31 PM')
    line = one_line(line_live(61900, None, 0, 'Fri', 0), t('owner_view.new_branch'), quiet=True, st=st)
    kp = (f'<div class="ov-kpis">{kpi(t("today.net"), rs(61900, "money.sales_minor"), delta(None, 0), t("owner_view.no_history_n", have=pct(0), wd=wd("Fri"), d=dlabel("Fri", 25, "Dec")), lead=True)}'
          f'{kpi(t("today.bills"), num(52, "money.bills"))}{kpi(t("today.avg"), rs(1190))}{kpi(t("owner_view.kpi.leakage"), rs(2100), delta(None, 0))}</div>')
    days = [('Sat', 5, 38400), ('Sun', 6, 52700), ('Mon', 7, 41200), ('Tue', 8, 44900), ('Wed', 9, 49800), ('Thu', 10, 57300), ('Fri', 11, 61900)]
    mx = max(d[2] for d in days)
    bars = ''.join(f'<div class="{"is-today" if i == len(days) - 1 else ""}"><span class="ov-num">{v // 1000}K</span><i style="height:{56 * v / mx:.0f}px"></i>'
                   f'<span>{WD_SHORT_UR[c] if ur() else c}</span></div>' for i, (c, d, v) in enumerate(days))
    ds = card(t('owner_view.days_so_far'), 'cal', f'<p class="ov-take">{t("owner_view.take.range", n=pct(7), rs=rs(346200, "Σ days[].sales"), d=dlabel("Fri", 11, "Dec"), b=rs(61900))}</p><div class="ov-days" data-src="owner-days / days: Sales per session">{bars}</div>')
    return line + kp + ds + eye_block([], clear=True)


def home_building():
    b = (f'<section class="ov-card"><div class="ov-building">{ic("sync")}<h2 class="ov-card__h">{t("owner_view.building", n=pct(14))}</h2>'
         f'<p class="ov-card__p">{t("owner_view.building_body", n=pct(14))}</p><div class="ov-progress"><i style="width:38%"></i></div></div></section>')
    sk = '<div class="ov-kpis">' + ''.join('<div class="ov-kpi"><div class="ov-skel" style="height:18px;width:60%"></div><div class="ov-skel" style="height:30px;width:80%"></div></div>' for _ in range(4)) + '</div>'
    return b + sk


def home_earlier():
    body = (f'<div class="ov-help">{ic("layers")}<span>{t("owner_view.earlier_hub_body", t=tm("4:18 PM"))}</span></div>')
    m = dict(MAIN, sales=289400, bills=196)
    kp = (f'<div class="ov-kpis">{kpi(t("today.net"), rs(289400, "money.sales_minor (earlier hub)"), "", t("owner_view.as_of", t=tm("4:18 PM")), lead=True)}'
          f'{kpi(t("today.bills"), num(196))}{kpi(t("today.avg"), rs(1477))}{kpi(t("owner_view.kpi.leakage"), rs(9300))}</div>')
    rows = [('high', t('owner_view.e1', rs=rs(800)), t('owner_view.e1_s', who=staff('zara'), t=tm('3:02 PM'), why=t('shift.r.unknown')), '', 'E1')]
    a, b = home_splits(dict(m, order_type=[('shell.tab.dine_in', 151400, 96), ('shell.tab.takeaway', 108300, 82), ('shell.tab.parking', 29700, 18)],
                                by_mode=[('Cash', 139900), ('Card', 112300), ('QR wallet', 37200)]))
    return body + kp + eye_block(rows) + a


def home_empty():
    st = stamp('Main Boulevard', dlabel('Fri', 11, 'Dec'), '9:08 AM')
    line = one_line(t('owner_view.line.empty', t=tm('9:02 AM')), quiet=True, st=st)
    e = (f'<section class="ov-card"><div class="pos-empty"><div class="ov-building">{ic("bill")}<h2 class="ov-card__h">{t("owner_view.empty_day")}</h2></div></div></section>')
    kp = (f'<div class="ov-kpis">{kpi(t("today.net"), rs(0, "money.sales_minor"), delta(None, 0) if False else "", t("owner_view.vs_time", wd=wd("Fri"), t=tm("9:08 AM")) + " · " + rs(1050))}'
          f'{kpi(t("today.bills"), num(0, "money.bills"))}</div>')
    return yday_card() + line + kp + e


def home_error():
    b = (f'<div class="pos-banner pos-banner--warn" role="alert">{ic("wifi_off")}<p>{t("owner_view.cloud_down", t=tm("2:31 PM"))}</p>'
         f'<button class="pos-btn pos-banner__action">{ic("reload")}{t("owner_view.retry")}</button></div>')
    return b + home_main('phone')


def home_day2():
    st = stamp('Main Boulevard', dlabel('Sat', 5, 'Dec'), '12:55 AM')
    line = one_line(t('owner_view.line.closed', d=dlabel('Sat', 5, 'Dec') + ' · ' + dr(337), rs=rsc(421300, 'money.sales_minor'),
                      cmp='<span class="ov-down">' + t('owner_view.line.down', p=pct(25), wd=wd('Sat')) + '</span>',
                      eye='<span class="ov-attn">' + t('owner_view.line.eye_1') + '</span>'),
                    t('owner_view.picker.second') + ' · ' + t('today.closed', d=dshort(5, 'Dec'), n=dr(337)), st=st)
    help_ = (f'<div class="ov-help">{ic("info")}<span>' + ('The day was closed at 3:12 PM (' + dr(336) + ') and started again. This is the second day on 5 Dec; the first is in the picker. Comparisons use the whole date.'
             if not ur() else 'دن 3:12 PM پر بند ہوا (' + dr(336) + ') اور پھر شروع ہوا۔ یہ 5 دسمبر کا دوسرا دن ہے؛ پہلا چننے والی فہرست میں ہے۔ موازنہ پوری تاریخ سے ہوتا ہے۔') + '</span></div>')
    kp = (f'<div class="ov-kpis">{kpi(t("today.net"), rs(421300), delta("down", 25), t("owner_view.vs_day", wd=wd("Sat")))}{kpi(t("today.bills"), num(266))}'
          f'{kpi(t("today.avg"), rs(1584))}{kpi(t("owner_view.kpi.leakage"), rs(12900))}</div>')
    return line + help_ + kp + eye_block([('med', t('owner_view.e6_reopen'), t('owner_view.e6_s', label=label(('t', 6)), item=t('disc.r.complaint'), who=staff('omar')), rs(2280), 'E6')])


def picker_sheet():
    rows = [
        (True, t('owner_view.session.today') + ' · ' + dlabel('Fri', 11, 'Dec'), f'<span class="ov-fresh"><i class="ov-dot"></i>{t("owner_view.picker.live")}</span>', rs(207640)),
        (False, dlabel('Thu', 10, 'Dec'), dr(341), rs(486920)),
        (False, dlabel('Wed', 9, 'Dec'), dr(340), rs(433100)),
        (False, dlabel('Tue', 8, 'Dec'), dr(339), rs(398700)),
        (False, dlabel('Mon', 7, 'Dec'), dr(338), rs(401300)),
        (False, dlabel('Sat', 5, 'Dec') + ' · ' + dr(337), f'<span class="pos-chip pos-chip--accent">{t("owner_view.picker.second")}</span>', rs(421300)),
        (False, dlabel('Sat', 5, 'Dec') + ' · ' + dr(336), t('owner_view.picker.first', t=tm('3:12 PM')), rs(162900)),
        (False, dlabel('Fri', 4, 'Dec'), dr(335), rs(598300)),
        (False, dlabel('Mon', 2, 'Nov'), f'<span class="pos-chip pos-chip--info">{ic("sync")}{t("owner_view.picker.preparing")}</span>', '—'),
    ]
    body = ''
    for sel, a, b, v in rows:
        body += f'<div class="ov-srow{" is-sel" if sel else ""}"><span class="ov-srow__t">{a}</span><span class="ov-srow__v">{v}</span><span class="ov-srow__s">{b}</span></div>'
    return (f'<div class="ov-scrim"></div><div class="ov-sheet" role="dialog"><div class="ov-sheet__grab"></div>'
            f'<div class="ov-sheet__h">{t("owner_view.picker.title")}<button class="pos-btn">{t("owner_view.picker.close")}</button></div>'
            f'<div data-src="owner-days / days (newest 62)">{body}</div></div>')


# ---------- SALES
def range_chips(sel):
    out = ''
    for k in ('today', 'yesterday', '7', '28', 'custom'):
        icon = ic('cal') if k == 'custom' else ''
        out += f'<button class="pos-chip" aria-pressed="{"true" if k == sel else "false"}">{icon}{t("owner_view.range." + k)}</button>'
    return f'<div class="ov-range">{out}</div>'


def sales_summary(sales, bills, rng=False):
    avg = round(sales / bills)
    return (f'<div class="ov-kpis">{kpi(t("today.net"), rs(sales, "Σ money.sales_minor"), "", "", lead=True)}'
            f'{kpi(t("today.bills"), num(bills, "Σ money.bills"))}{kpi(t("today.avg"), rs(avg, "Σ sales ÷ Σ bills"), "", t("owner_view.avg_days") if rng else t("owner_view.avg_note"))}</div>')


def items_card(limit=6, phone=False):
    if phone:
        rows = ''
        for name, cat, units, sales, cost in ITEMS[:limit]:
            mg = (f'<span class="pos-chip pos-chip--warn">{t("owner_view.items.no_cost", n=pct(units))}</span>' if cost is None
                  else f'<span class="ov-num">{round(100 * (sales - cost) / sales)}%</span><small>{rs(cost, "items[].cost_minor")}</small>')
            rows += (f'<tr><td><bdi>{esc(name)}</bdi><small>{esc(cat)} · {num(units, "items[].units")} {t("owner_view.items.col.units").lower()}</small></td>'
                     f'<td class="r">{rs(sales, "items[].sales_minor")}</td><td class="r">{mg}</td></tr>')
        rows += f'<tr class="tot"><td>{t("owner_view.items.all", n=pct(len(ITEMS) + 38))}</td><td class="r">{rs(171280, "Σ items[].sales_minor")}</td><td></td></tr>'
        hd = f'<th>{t("owner_view.items.col.item")}</th><th class="r">{t("owner_view.items.col.sales")}</th><th class="r">{t("owner_view.items.col.margin")}</th>'
        return card(t('owner_view.items'), 'list', f'<div class="ov-help">{ic("info")}<span>{t("owner_view.items_help")}</span></div><table class="ov-table"><tr>{hd}</tr>{rows}</table>')
    rows = ''
    for name, cat, units, sales, cost in ITEMS[:limit]:
        if cost is None:
            mg = f'<span class="pos-chip pos-chip--warn">{t("owner_view.items.no_cost", n=pct(units))}</span>'
            cs = '—'
        else:
            mg = f'<span class="ov-num">{round(100 * (sales - cost) / sales)}%</span>'
            cs = rs(cost, 'items[].cost_minor')
        rows += (f'<tr><td><bdi>{esc(name)}</bdi><small>{esc(cat)}</small></td><td class="r">{num(units, "items[].units")}</td>'
                 f'<td class="r">{rs(sales, "items[].sales_minor")}</td><td class="r">{cs}</td><td class="r">{mg}</td></tr>')
    rows += f'<tr class="tot"><td>{t("owner_view.items.all", n=pct(len(ITEMS) + 38))}</td><td></td><td class="r">{rs(171280, "Σ items[].sales_minor")}</td><td></td><td></td></tr>'
    hd = ''.join(f'<th{" class=r" if i else ""}>{t("owner_view.items.col." + c)}</th>' for i, c in enumerate(('item', 'units', 'sales', 'cost', 'margin')))
    return card(t('owner_view.items'), 'list', f'<div class="ov-help">{ic("info")}<span>{t("owner_view.items_help")}</span></div><table class="ov-table"><tr>{hd}</tr>{rows}</table>')


def categories_card():
    cats = [('Burgers', 47300), ('Rice', 26650), ('Drinks', 27800), ('Sandwiches', 20900), ('Sides', 19400), ('Mains', 24800), ('Other', 4430 + 3840)]
    return card(t('owner_view.categories'), 'layers', split_rows([(esc(c), v, '') for c, v in cats], fld='items[] by category_id'))


def tax_card():
    rows = ''.join(f'<div class="ov-kv">{esc(n)}<span>{rs(v, "money.taxes[].tax_minor")}</span></div>' for n, v in TAX)
    rows += f'<div class="ov-kv ov-kv--b">{"Total tax" if not ur() else "کل ٹیکس"}<span>{rs(MAIN["tax"])}</span></div>'
    return card(t('owner_view.tax'), 'clipboard', f'<p class="ov-card__p">{t("owner_view.tax_note")}</p>' + rows)


def takings_card():
    return card(t('owner_view.takings'), 'person', f'<p class="ov-card__p">{t("owner_view.takings_note")}</p>' +
                split_rows([(staff(k), v, '') for k, v in TAKINGS], total=t('today.net'), fld='money.takings[].net_minor'))


def sales_today(layout='phone'):
    m = MAIN
    chips = range_chips('today')
    summ = sales_summary(m['sales'], m['bills'])
    take = t('owner_view.take.busiest', h=tm('1–2 PM'), rs=rs(78600), u=rs(69300))
    legend = (f'<div class="ov-legend"><span><i class="b"></i>{t("owner_view.chart.today")}</span><span><i class="p"></i>{t("owner_view.so_far_bar")}</span>'
              f'<span><i class="m"></i>{t("owner_view.usual_mark")} · {dates_list(USUAL_FRI_DATES)}</span></div>')
    ch = card(t('owner_view.by_hour'), 'chart', f'<p class="ov-take">{take}</p><div data-src="money.hours[] (clock, A3) + baseline">{chart_hours(TODAY_HOURS, USUAL_FRI, now_h=m["now_h"])}</div>{legend}')
    a, b = home_splits(m)
    if layout == 'phone':
        return chips + summ + sales_help(m) + ch + a + b + takings_card() + tax_card() + items_card(6, True) + categories_card()
    return (chips + summ + f'<div class="ov-cols ov-cols--main"><div class="ov-stack">{ch}{items_card(10)}</div>'
            f'<div class="ov-stack">{sales_help(m)}{a}{b}{takings_card()}{tax_card()}{categories_card()}</div></div>')


def sales_range(layout='phone'):
    total = sum(d[3] for d in WEEK)
    bills = 2241
    chips = range_chips('7')
    best = max(WEEK, key=lambda d: d[3])
    take = t('owner_view.take.range', n=pct(7), rs=rsc(total, 'Σ money.sales_minor'), d=dlabel(best[0], best[1], best[2]), b=rs(best[3]))
    legend = (f'<div class="ov-legend"><span><i class="b"></i>{t("today.net")}</span><span><i class="p"></i>{t("owner_view.so_far_bar")}</span>'
              f'<span><i class="m"></i>{t("owner_view.usual_mark")}</span></div>')
    ch = card(t('owner_view.by_day'), 'chart', f'<p class="ov-take">{take}</p><div data-src="per date: money.sales_minor + baseline">{chart_days(WEEK)}</div>{legend}')
    summ = sales_summary(total, bills, rng=True)
    rows = [(t('shell.tab.dine_in'), 1612800, ''), (t('shell.tab.takeaway'), 1022700, ''), (t('shell.tab.parking'), total - 1612800 - 1022700, '')]
    ot = card(t('owner_view.order_type'), 'grid', split_rows(rows, fld='Σ money.order_type'))
    pm = card(t('today.by_how'), 'cash', split_rows([(t('pay.cash'), 1388400, ''), (t('pay.card'), 1104300, ''), ('QR wallet', 293100, ''), ('Bank transfer', total - 1388400 - 1104300 - 293100, '')], total=t('today.net'), fld='Σ money.by_mode'))
    if layout == 'phone':
        return chips + summ + ch + ot + pm + items_card(5, True)
    return chips + summ + f'<div class="ov-cols ov-cols--main"><div class="ov-stack">{ch}{items_card(10)}</div><div class="ov-stack">{ot}{pm}{tax_card()}</div></div>'


def sales_custom():
    chips = range_chips('custom')
    err = (f'<div class="pos-banner pos-banner--warn">{ic("warn")}<p>{t("owner_view.range_err")}<small>{t("owner_view.range.max")}</small></p></div>')
    f = (f'<section class="ov-card"><div class="pos-field"><span class="pos-field__label">{"From" if not ur() else "سے"}</span><input class="pos-input" value="1 Nov 2026" dir="ltr"></div>'
         f'<div class="pos-field pos-field--error"><span class="pos-field__label">{"To" if not ur() else "تک"}</span><input class="pos-input" value="11 Dec 2026" dir="ltr">'
         f'<span class="pos-field__error">{t("owner_view.range_err")}</span></div><button class="pos-btn pos-btn--primary pos-btn--block" aria-disabled="true">{"Show" if not ur() else "دکھائیں"}</button></section>')
    return chips + err + f


# ---------- LEAKAGE
def kinds_list(leaks, sel=None, usual=None):
    out = ''
    for k in KINDS:
        v, n = leaks[k]
        zero = v == 0
        sub = t('owner_view.k.none') if zero else t('owner_view.k.n', n=pct(n))
        if k == 'cash_short' and not zero:
            sub = t('owner_view.e1_s', who=staff('bilal'), t=tm('1:05 PM'), why=t('shift.r.unknown')) if leaks is MAIN_LEAKS else t('owner_view.k.n', n=pct(n))
        if k == 'void':
            sub += ' · ' + t('trail.f.after_print') + ' ' + pct(1) if leaks is MAIN_LEAKS else ''
        out += (f'<a class="ov-kind{" is-zero" if zero else ""}{" is-sel" if sel == k else ""}" href="#">{ic(KIND_ICON[k])}<span><span class="ov-kind__t">{t(KIND_KEY[k])}</span>'
                f'<span class="ov-kind__s">{sub}</span></span><span class="ov-kind__v">{rs(v, f"leaks.{k}.value_minor")}</span>{ic("chev", "pos-icon pos-icon--flip")}</a>')
    return f'<section class="ov-kinds">{out}</section>'


def leak_total(total, usual, wdc='Fri', st=''):
    x = round(total / usual, 1)
    d = f'<span class="ov-delta ov-delta--bad">{ic("up")}{t("owner_view.delta.times", x=pct(x))}</span>'
    return (f'<section class="ov-card">{st}<div class="ov-kpi" style="border:0;padding:0"><span class="ov-kpi__l">{t("owner_view.kpi.leakage")}</span>'
            f'<span class="ov-kpi__v">{rs(total, "Σ leaks[kind].value_minor")}</span>{d}<span class="ov-kpi__c">{t("owner_view.leak_whole_day", wd=wd(wdc))} · {rs(usual)}</span></div>'
            f'<div class="ov-help">{ic("info")}<span>{t("owner_view.leak.help")}</span></div></section>')


def people_split(rows, title_key, fld):
    vals = sorted(v for _, v, _ in rows)
    n = len(vals)
    med = vals[n // 2] if n % 2 else (vals[n // 2 - 1] + vals[n // 2]) // 2
    mx = max(vals)
    out = ''
    for k, v, c in rows:
        out += (f'<div class="ov-split__r"><span class="ov-split__n">{staff(k)} <small>· {t("owner_view.k.n", n=pct(c))}</small></span>'
                f'<span class="ov-split__v">{rs(v, fld)}</span><span class="ov-split__bar"><i style="width:{100 * v / mx:.0f}%"></i>'
                f'<b style="inset-inline-start:{100 * med / mx:.0f}%"></b></span></div>')
    return (f'<div class="ov-people"><h3 class="ov-card__h">{t(title_key)}<small>{t("owner_view.median", rs=rs(med))}</small></h3>'
            f'<div class="ov-split">{out}</div></div>')


def ev_row(at, lbl_html, what, value, why, asked, ok, flags, hl=False, fld='evidence[kind][]'):
    tags = ''
    if 'after_print' in flags:
        tags += f'<span class="pos-chip pos-chip--danger" data-src="evidence.void[].after_print (v0.9.2 A2)">{ic("print")}{t("trail.f.after_print")}</span>'
    if 'self' in flags:
        tags += f'<span class="pos-chip pos-chip--warn">{ic("person")}{t("owner_view.self_ok")}</span>'
    if 'no_ok' in flags:
        tags += f'<span class="pos-chip pos-chip--danger">{ic("warn")}{t("owner_view.no_ok")}</span>'
    who = t('owner_view.who_line', a='<b>' + staff(asked) + '</b>', b='<b>' + (staff(ok) if ok else '—') + '</b>')
    return (f'<div class="ov-evr{" is-hl" if hl else ""}"><span class="ov-evr__at">{tm(at, fld + ".at")}</span>'
            f'<span class="ov-evr__w">{lbl_html}{(" · " + what) if what else ""}</span><span class="ov-evr__rs">{rs(value, fld + ".value_minor")}</span>'
            f'<span class="ov-evr__who">{why} · {who}</span>{f"<span class=ov-evr__tags>{tags}</span>" if tags else ""}</div>')


def leak_discount(landed=True):
    st = stamp('Main Boulevard', dlabel('Fri', 11, 'Dec'), '2:31 PM')
    head = (f'<section class="ov-card ov-card--accent">{st}<h2 class="ov-card__h">{ic("percent")}{t("today.disc")}</h2>'
            f'<div class="ov-kpi" style="border:0;padding:0;background:none"><span class="ov-kpi__v">{rs(9840, "leaks.discount.value_minor")}</span>'
            f'<span class="ov-delta ov-delta--bad">{ic("up")}{t("owner_view.delta.times", x=pct("1.6"))}</span>'
            f'<span class="ov-kpi__c">{t("owner_view.k.n", n=pct(14))} · {t("owner_view.leak_whole_day", wd=wd("Fri"))} · {rs(6150)} · {t("owner_view.usual_dates", dates=dates_list(USUAL_FRI_DATES))}</span></div></section>')
    land = f'<div class="ov-landed">{ic("eye")}{t("owner_view.landed")}</div>' if landed else ''
    req = people_split(DISC_BY_REQ, 'trail.col.asked', 'leaks.discount.by_requester')
    ok = people_split(DISC_BY_OK, 'trail.col.ok', 'leaks.discount.by_approver')
    why = f'<h3 class="ov-card__h">{t("owner_view.reasons")}</h3>' + split_rows([(t(k), v, t("owner_view.k.n", n=pct(c))) for k, v, c in DISC_BY_WHY], fld='leaks.discount.by_reason')
    other = f'<div class="ov-kv">{t("owner_view.other")}<span>{rs(0, "leaks.discount.unattributed_minor")}</span></div>'
    splits = f'<section class="ov-card">{req}<p class="ov-people__note">{t("owner_view.name_order")}</p>{ok}{why}{other}</section>'
    ev = ''.join(ev_row(a, label(l), '', v, t(w), q, o, f, fld='evidence.discount[]') for a, l, v, w, q, o, f in DISC_EV)
    evc = (f'<section class="ov-eye"><div class="ov-eye__h">{ic("list")}{t("owner_view.evidence")}</div>{ev}'
           f'<button class="ov-more ov-evnote">{t("owner_view.eye.more", n=pct(8))}{ic("chevd")}</button></section>')
    return head, land, splits, evc


def leak_void():
    st = stamp('Main Boulevard', dlabel('Fri', 11, 'Dec'), '2:31 PM')
    head = (f'<section class="ov-card ov-card--accent">{st}<h2 class="ov-card__h">{ic("void")}{t("owner_view.k.void")}</h2>'
            f'<div class="ov-kpi" style="border:0;padding:0;background:none"><span class="ov-kpi__v">{rs(3720, "leaks.void.value_minor")}</span>'
            f'<span class="ov-kpi__c">{t("owner_view.k.n", n=pct(5))} · {t("owner_view.leak_whole_day", wd=wd("Fri"))} · {rs(2900)}</span></div>'
            f'<div class="ov-help">{ic("info")}<span>{t("owner_view.void_help")}</span></div></section>')
    land = f'<div class="ov-landed">{ic("eye")}{t("owner_view.landed")}</div>'
    ev = ''.join(ev_row(a, label(l), f'<bdi>{esc(item)}</bdi> × <span class="ov-num">{u}</span>', v, esc(w) if not ur() else esc(w), q, o, f,
                        hl=('after_print' in f), fld='evidence.void[]') for a, l, item, u, v, w, q, o, f in VOID_EV)
    evc = f'<section class="ov-eye"><div class="ov-eye__h">{ic("list")}{t("owner_view.evidence")}</div>{ev}</section>'
    return head, land, evc


def cash_card(hl=True):
    out = ''
    for k, fr, to, e, c, state, why in SHIFTS:
        if state == 'open':
            out += (f'<div class="ov-shift"><span class="ov-shift__n">{t("owner_view.e1_s", who=staff(k), t="", why="").split(" · ")[0]}</span>'
                    f'<span class="pos-chip pos-chip--info">{t("owner_view.shift_open", t=tm(fr))}</span></div>')
            continue
        diff = c - e
        chip = (f'<span class="pos-chip pos-chip--danger">{t("shift.short")} {rs(-diff, "cash.shifts[].variance_minor")}</span>' if diff < 0 else
                f'<span class="pos-chip pos-chip--ok">{ic("check")}{t("owner_view.exact")}</span>')
        sub = t('owner_view.shift_line', **{'from': tm(fr), 'to': tm(to), 'e': rs(e, 'cash.shifts[].expected_minor'), 'c': rs(c, 'cash.shifts[].counted_minor')})
        if diff < 0:
            sub += f' · {t("trail.col.reason")}: {t(why)} · {t("owner_view.signoff_wait")}'
        out += (f'<div class="ov-shift{" is-hl" if (hl and diff < 0) else ""}"><span class="ov-shift__n">{t("owner_view.e1_s", who=staff(k), t="", why="").split(" · ")[0]}</span>'
                f'{chip}<span class="ov-shift__s">{sub}</span></div>')
    nr = f'<div class="ov-kv">{t("desk.s5.wallet_not_received")}<span>{rs(0, "leaks.not_received.value_minor")}</span></div>'
    return card(t('owner_view.cash_shifts'), 'cash', out + nr, small=t('shift.diff'))


def verify_card(closed=False):
    if closed:
        return card(t('mgr.verify'), 'qr', f'<p class="ov-card__p">{t("owner_view.verify_closed")}</p>')
    v = MAIN['verify']
    return card(t('mgr.verify'), 'qr', f'<div class="ov-kv">{t("owner_view.verify_n", n=num(v["n"], "live.to_verify.count"), t=tm(v["oldest"], "live.to_verify.oldest_at"))}<span>{rs(v["rs"], "live.to_verify.value_minor")}</span></div>')


def waste_card():
    return card(t('owner_view.waste_items'), 'drop', split_rows([(esc(n), v, '') for n, v in WASTE], fld='waste.by_item'))


def leakage_overview(layout='phone'):
    st = stamp('Main Boulevard', dlabel('Fri', 11, 'Dec'), '2:31 PM')
    tot = leak_total(23000, MAIN_LEAK_USUAL, st=st)
    kl = kinds_list(MAIN_LEAKS)
    if layout == 'phone':
        return tot + kl + cash_card(hl=False) + verify_card() + waste_card()
    head, land, splits, evc = leak_discount(landed=False)
    return tot + f'<div class="ov-cols ov-cols--main"><div class="ov-stack">{head}{splits}{evc}</div><div class="ov-stack">{kinds_list(MAIN_LEAKS, sel="discount")}{cash_card(hl=False)}{verify_card()}{waste_card()}</div></div>'


# ---------- ALL BRANCHES
def bcard(name, sales, d, leak, eye, state, small=False, new=False, asof='2:31 PM'):
    cls = 'ov-bcard' + (' ov-bcard--sm' if small else '') + (' is-stale' if state != 'live' else '')
    if state == 'live':
        fresh = f'<span class="ov-fresh"><i class="ov-dot"></i>{t("owner_view.live")} · {tm(asof)}</span>'
    else:
        key = 'owner_view.not_live.offline' if state == 'offline' else 'owner_view.not_live.delayed'
        fresh = f'<span class="ov-fresh ov-fresh--stale"><i class="ov-dot"></i>{t(key, t=tm("9:12 PM" if state == "offline" else "2:04 PM"))}</span>'
    dl = delta(None, 0) if d is None else delta(d[0], d[1])
    eye_c = (f'<span class="pos-chip pos-chip--warn">{ic("eye")}{t("owner_view.all.things", n=pct(eye))}</span>' if eye else
             f'<span class="pos-chip pos-chip--ok">{ic("check")}{t("owner_view.line.eye_0")}</span>')
    return (f'<a class="{cls}" href="#" data-src="branches[]: sales, vs usual, Σ leaks, rules count, E15′"><span class="ov-bcard__h">{ic("store")}<bdi>{esc(name)}</bdi>{ic("chev", "pos-icon pos-icon--flip")}</span>'
            f'<span class="ov-bcard__v">{rs(sales)}</span><span class="ov-bcard__row">{dl}</span>'
            f'<span class="ov-bcard__row">{t("owner_view.kpi.leakage")} {rs(leak)}</span><span class="ov-bcard__row">{eye_c}</span><span class="ov-bcard__row">{fresh}</span></a>')


def all_branches(n=3, layout='phone'):
    if n == 3:
        data = [(b['name'], b['sales'], b['delta'], b['leak'], b['eye'], b['state'], b.get('new', False)) for b in ALL3]
    else:
        data = [(a, s, d, l_, e, st, a == 'Riverside') for a, s, d, l_, e, st in CHAIN15]
    tot = sum(d[1] for d in data)
    leak = sum(d[3] for d in data)
    eye = sum(d[4] for d in data)
    nl = sum(1 for d in data if d[5] != 'live')
    nl_txt = t('owner_view.all.nl_n', n=pct(nl)) if nl else t('owner_view.all.nl_0')
    line = one_line(t('owner_view.all.line', n=pct(n), rs=rsc(tot, 'Σ branches[].sales'), eye=t('owner_view.line.eye_n', n=pct(eye)), nl=nl_txt),
                    t('owner_view.all.order'), st=f'<span class="ov-stamp">{t("owner_view.all.date")} · {tm("2:31 PM")}</span>')
    total = (f'<section class="ov-total" data-src="branches: combined total"><span class="ov-total__h">{t("owner_view.all.total", n=pct(n))}</span>'
             f'<span><small>{t("today.net")}</small><b>{rsc(tot)}</b></span><span><small>{t("owner_view.kpi.leakage")}</small><b>{rs(leak)}</b></span>'
             f'<span><small>{t("owner_view.eye.title")}</small><b><span class="ov-num">{eye}</span></b></span></section>')
    small = n > 3
    cards = ''.join(bcard(d[0], d[1], d[2], d[3], d[4], d[5], small=small, new=d[6]) for d in data)
    cols = 'ov-bcards' + (' ov-bcards--4' if (layout != 'phone' and n > 3) else ' ov-bcards--3' if layout != 'phone' else ' ov-bcards--2' if n > 3 else '')
    date = f'<div class="ov-ctx" style="border:0;padding:0;background:none">{session_btn(t("owner_view.session.today"), dlabel("Fri", 11, "Dec"))}</div>'
    return date + line + total + f'<div class="{cols}">{cards}</div>'


# ---------- HUB ADMIN HOME
def hub_admin_home(state='ok', dialog=None, result=None, phone=False):
    tiles = [('screen', 'Screens and phones' if not ur() else 'اسکرین اور فون', '7 paired', ''),
             ('qr', 'Add a phone for staff' if not ur() else 'عملے کا فون شامل کریں', 'Make a QR one person scans', ''),
             ('user', 'Signed in now' if not ur() else 'ابھی سائن ان', '4 people and kitchen screens', ''),
             ('lock', 'Locked out' if not ur() else 'لاک آؤٹ', 'After 5 wrong PINs', '')]
    sync = {
        'ok': ('ok', 'check', t('admin.owner_sync.ok', n=pct(2)), t('admin.owner_sync.ok_b')),
        'offline': ('warn', 'wifi_off', t('admin.owner_sync.offline', t=tm('9:12 PM')), t('admin.owner_sync.offline_b')),
        'unauthorized': ('danger', 'key', t('admin.owner_sync.unauthorized'), t('admin.owner_sync.unauthorized_b')),
        'reset_required': ('danger', 'sync', t('admin.owner_sync.reset_required'), t('admin.owner_sync.reset_required_b')),
        'not_accepted': ('warn', 'warn', t('admin.owner_sync.not_accepted', n=pct(2)), t('admin.owner_sync.not_accepted_b')),
        'stale': ('warn', 'warn', t('admin.owner_sync.stale'), t('admin.owner_sync.not_accepted_b')),
    }[state]
    tone, icn, line, body = sync
    tl = ''.join(f'<a class="pos-tile" href="#"><span class="pos-tile__head">{ic(i)}{a}</span><small>{b}</small></a>' for i, a, b, _ in tiles)
    ov_tile = (f'<a class="pos-tile" href="/admin/owner/"><span class="pos-tile__head">{ic("chart")}{t("admin.nav_owner_view")}</span><small>{t("admin.owner_view_sub")}</small>'
               f'<div class="pos-tile__foot"><span class="pos-chip pos-chip--{tone}" data-src="GET /admin/owner-sync/status (v0.9.2 A1)">{ic(icn)}{line}</span></div></a>')
    other = (f'<a class="pos-tile" href="#"><span class="pos-tile__head">{ic("box")}{"Stock" if not ur() else "اسٹاک"}</span><small>Morning count, fresh batches</small></a>'
             f'<a class="pos-tile" href="#"><span class="pos-tile__head">{ic("gauge")}{t("admin.nav_food_cost")}</span></a>{ov_tile}')
    warn = ''
    if state == 'reset_required':
        warn = (f'<div class="pos-banner pos-banner--danger" role="alert">{ic("sync")}<p>{t("admin.owner_sync.reset_required")}<small>{t("admin.owner_sync.reset_required_b")}</small></p>'
                f'<button class="pos-btn pos-btn--danger pos-banner__action">{t("admin.owner_sync.confirm_go")}</button></div>')
    if result == 'done':
        warn = f'<div class="pos-banner pos-banner--ok" role="status">{ic("check")}<p>{t("admin.owner_sync.done")}</p></div>'
    if result == 'failed':
        warn = f'<div class="pos-banner pos-banner--danger" role="alert">{ic("cloud")}<p>{t("admin.owner_sync.failed")}</p></div>'
    syncrow = (f'<section class="ov-sync" data-src="GET /admin/owner-sync/status (v0.9.2 A1)">{ic(icn, "pos-icon pos-icon--lg")}<div class="ov-sync__t"><b>{t("admin.owner_sync")} · {line}</b><span>{body}</span></div>'
               f'{reset_btn(state)}</section>')
    content = (f'{warn}<p class="caption">Branch hub · 192.168.1.20:8790</p><div class="pos-tiles--home">{tl}</div>'
               f'<h2 class="heading">{t("admin.nav_other")}</h2><div class="pos-tiles--home">{other}</div>{syncrow}')
    dlg = ''
    if dialog == 'confirm':
        dlg = (f'<div class="pos-scrim"><div class="pos-dialog pos-dialog--confirm" role="dialog"><h2 class="pos-dialog__title">{t("admin.owner_sync.confirm_t")}</h2>'
               f'<p class="pos-dialog__body">{t("admin.owner_sync.confirm_b")}</p><p class="pos-dialog__body"><small>{t("admin.owner_sync.confirm_note")}</small></p>'
               f'<div class="pos-dialog__actions"><button class="pos-btn pos-btn--primary">{t("admin.owner_sync.confirm_keep")}</button>'
               f'<button class="pos-btn pos-btn--danger">{ic("sync")}{t("admin.owner_sync.confirm_go")}</button></div></div></div>')
    if dialog == 'working':
        dlg = (f'<div class="pos-scrim"><div class="pos-dialog pos-dialog--confirm" role="dialog"><h2 class="pos-dialog__title">{t("admin.owner_sync.confirm_t")}</h2>'
               f'<p class="pos-dialog__body">{t("admin.owner_sync.working")}</p><div class="ov-progress"><i style="width:55%"></i></div>'
               f'<div class="pos-dialog__actions"><button class="pos-btn is-busy" aria-disabled="true">{t("admin.owner_sync.working")}</button></div></div></div>')
    nav = ''
    if not phone:
        nav = (f'<nav class="pos-sidenav"><div class="pos-sidenav__brand"><strong>Main Boulevard</strong><span>{t("admin.title")}</span></div>'
               f'<a class="pos-sidenav__item" aria-current="page" href="#">{ic("grid")}{t("admin.title")}</a><a class="pos-sidenav__item" href="#">{ic("screen")}Screens and phones<small>7</small></a>'
               f'<a class="pos-sidenav__item" href="#">{ic("user")}Signed in now<small>4</small></a><a class="pos-sidenav__item" href="#">{ic("lock")}Locked out<small>0</small></a>'
               f'<span class="caption">{t("admin.nav_other")}</span><a class="pos-sidenav__item" href="#">{ic("box")}Stock</a><a class="pos-sidenav__item" href="#">{ic("gauge")}{t("admin.nav_food_cost")}</a>'
               f'<a class="pos-sidenav__item" href="#">{ic("chart")}{t("admin.nav_owner_view")}</a>'
               f'<div class="pos-sidenav__foot"><span class="pos-sidenav__who">Usman (manager)</span><button class="pos-btn pos-btn--block">{ic("logout")}Sign out</button></div></nav>')
    bar = f'<header class="pos-appbar{" pos-appbar--phone" if phone else ""}"><h1 class="pos-appbar__title">{t("admin.title")}</h1><div class="pos-appbar__end"><a class="pos-btn pos-btn--primary">{ic("plus")}Approve a screen</a></div></header>'
    main = f'{bar}<main class="pos-content pos-admin__content">{content}</main>'
    if phone:
        return f'<div class="pos-page">{main}</div>{dlg}'
    return f'<div class="pos-page"><div class="pos-shell">{nav}<div class="pos-shell__main">{main}</div></div></div>{dlg}'


def reset_btn(state):
    if state in ('offline', 'unauthorized'):
        why = t('admin.owner_sync.reset_off_net') if state == 'offline' else t('admin.owner_sync.reset_off_key')
        return f'<span class="ov-stack" style="gap:4px;margin-inline-start:auto;align-items:flex-end"><button class="pos-btn" aria-disabled="true">{ic("sync")}{t("admin.owner_sync.reset")}</button><small class="caption">{why}</small></span>'
    return f'<button class="pos-btn{" pos-btn--danger" if state == "reset_required" else ""}">{ic("sync")}{t("admin.owner_sync.reset")}</button>'


def hub_status_board():
    out = ''
    for st in ('ok', 'offline', 'unauthorized', 'reset_required', 'not_accepted', 'stale'):
        tone, icn, line, body = {
            'ok': ('ok', 'check', t('admin.owner_sync.ok', n=pct(2)), t('admin.owner_sync.ok_b')),
            'offline': ('warn', 'wifi_off', t('admin.owner_sync.offline', t=tm('9:12 PM')), t('admin.owner_sync.offline_b')),
            'unauthorized': ('danger', 'key', t('admin.owner_sync.unauthorized'), t('admin.owner_sync.unauthorized_b')),
            'reset_required': ('danger', 'sync', t('admin.owner_sync.reset_required'), t('admin.owner_sync.reset_required_b')),
            'not_accepted': ('warn', 'warn', t('admin.owner_sync.not_accepted', n=pct(2)), t('admin.owner_sync.not_accepted_b')),
            'stale': ('warn', 'warn', t('admin.owner_sync.stale'), t('admin.owner_sync.not_accepted_b')),
        }[st]
        out += (f'<div class="ov-stack"><span class="pos-chip pos-chip--{tone}">{ic(icn)}{line}</span>'
                f'<section class="ov-sync">{ic(icn, "pos-icon pos-icon--lg")}<div class="ov-sync__t"><b>{t("admin.owner_sync")} · {line}</b><span>{body}</span></div>'
                f'{reset_btn(st)}</section><span class="caption">status = {st}</span></div>')
    perm = f'<div class="ov-stack"><section class="ov-sync">{ic("check", "pos-icon pos-icon--lg")}<div class="ov-sync__t"><b>{t("admin.owner_sync")} · {t("admin.owner_sync.ok", n=pct(2))}</b><span>{t("admin.owner_sync.no_perm")}</span></div></section><span class="caption">view-reports only (no close-business-day): no button</span></div>'
    return f'<div class="pos-page"><main class="ov-page ov-page--wide"><h1 class="pos-appbar__title">{t("admin.owner_sync")} — every status line (A1)</h1><div class="ov-cols ov-cols--2">{out}{perm}</div></main></div>'


def hub_no_perm():
    return (f'<div class="pos-page"><header class="pos-appbar"><a class="pos-btn" href="/admin/">{ic("back", "pos-icon pos-icon--flip")}{t("admin.owner.back")}</a>'
            f'<h1 class="pos-appbar__title">{t("admin.nav_owner_view")}</h1></header><main class="pos-content pos-admin__content">'
            f'<div class="pos-banner pos-banner--warn">{ic("lock")}<p>{t("admin.owner.no_perm")}<small>{t("admin.owner.no_perm_b")}</small></p></div></main></div>')


def owner_nav_drawer():
    return (f'<div class="pos-page">{appbar_phone(t("owner_view.nav.dashboard"))}<main class="ov-page">{home_main("phone")}</main></div>'
            f'<div class="ov-scrim"></div><div class="pos-drawer" style="z-index:21;position:absolute;inset-block:0;inset-inline-start:0;width:300px;background:var(--surface-raised);overflow:hidden">{sidenav()}</div>')


def hostile_review():
    rows = [
        ('Sales vs Item sales', 'Two "sales" figures; Item sales Rs 171,280 next to Sales Rs 207,640 reads as missing money.',
         'Item sales always carry their full label "(by order day, before tax)" and the §3.3 help text sits right above the table; the Sales tab never shows the two side by side as KPIs.'),
        ('Tax incl / excl', '"Sales" with no hint whether tax is in.',
         'KPI says "Sales after returns" (the desk words) and the help line under it gives the tax and service charge inside it.'),
        ('Today so far vs whole day', 'Leakage "2.4× usual" compared a part day with past whole days; looked like a crisis at noon.',
         'Leakage deltas say "so far, vs a usual whole Friday" and only flag at ≥ 1.2×; Sales compares at the same clock time (A3) and names the time "by 2:30 PM".'),
        ('Clock granularity (A3)', 'Hourly buckets can\'t say what a usual Friday had "by 2:31 PM".',
         'Label says "by 2:30 PM"; GAPS G-3 asks v0.9.2 to fix the rule (completed hours + the current hour pro rata, or 15-min buckets).'),
        ('Two sessions on one date', '"5 Dec" twice in the picker; Day 2 looked like a duplicate.',
         'Each row carries its day report number ("5 Dec · DR-0337" + chip "2nd day on this date"); the header shows the same text as the desk\'s dayHeader.'),
        ('Stale number looks live', 'A 9:12 PM figure at 10:40 PM looked like a dead dinner.',
         'Not live: red banner on every tab, every figure dimmed, each card stamped "as of 9:12 PM", the one line starts "Up to 9:12 PM"; nothing zeroed.'),
        ('Earlier hub looks current', 'A replaced hub\'s last day read like today.',
         'Chip "From an earlier hub" / "Not closed (earlier hub)" in the header and picker, plus a one-line explanation with the last time.'),
        ('Private data', 'Evidence labels risk plates or customer names.',
         'Only fixed templates: "Table 4", "#41", "Parking SUV", "<item> × 2", "<staff> shift". No note, phone or plate field exists in any frame.'),
        ('Disagreeing with the desk', 'Free items gross vs desk net; "Voids" Rs 0 on desk vs Rs 3,720 here.',
         'Free items = desk net figure (A5); void is "Void value (not on the day report)" with the help line; average bill in whole rupees like the desk.'),
        ('Screenshot without context', 'Forwarded crop has no date, branch or time.',
         'Every card that can be cropped carries "Main Boulevard · Fri 11 Dec · as of 2:31 PM" in its corner (idea 7).'),
        ('Wedding, one hand, 20 s', 'Answer needed reading 4 KPIs + a chart.',
         'The one line answers yes/no + Rs + "5 things to look at" in the first 300 px; rows ≥ 64 px; Urdu sentence on Urdu phones.'),
        ('Stale frame compared at the wrong time', 'Not live figures as of 9:12 PM said "vs a usual Friday by 2:30 PM"; the chart stopped at 2:31 PM.',
         'A stale frame compares at its own time ("by 9:12 PM", usual Rs 499,360) and the chart runs to 9:12 PM.'),
        ('Line and KPI disagreed', 'After close the one line said "1% above" while the KPI said "2% above".',
         'Both come from one computed figure; no hand-written percent anywhere.'),
        ('Void help said the wrong thing', 'The void card reused the Total leakage help.',
         'Its own help: "Food voided before it was billed, at its menu price. It is not on the day report, so the desk’s “Voids” line shows less."'),
        ('Reset offered when it can’t work', 'Reset sat active while the hub was offline or its key refused (→ 503 / 401).',
         'Disabled with the reason; re-enabled on the next status read (G-14).'),
        ('Leakage under the fold', 'On 390×844 Total leakage started below the fold; branch and day pills took two rows.',
         'Pills on one row; phone KPI order Sales → Total leakage → Bills · Average.'),
        ('Manager at 11 PM', 'Couldn\'t tell if the owner already sees tonight\'s numbers.',
         'Hub page header says "The owner sees these same figures"; hub home shows "Owner sync · Up to date · 2 min ago".'),
    ]
    out = ''
    for title, b, a in rows:
        out += f'<div class="rv-card"><h2>{esc(title)}</h2><div class="rv-ba"><div class="rv-b">{esc(b)}</div><div class="rv-a">{esc(a)}</div></div></div>'
    taps = ('<div class="rv-card rv-taps"><h2>Taps, spec-as-written → this design (phone, 1 branch / 3 branches)</h2><p>'
            'J1 yesterday 2/3 → <b>1/2</b> · J2 today normal 0/1 → <b>0/1</b> · J3 cash short 1/2 → <b>1/2</b> (lands on the shift) · '
            'J4 discounts 2/3 → <b>1/2</b> (lands on the kind with splits + evidence) · J5 void after print 2/3 (no exact row) → <b>1/2</b> (row marked) · '
            'J6 weak branch –/1 → <b>–/1</b> · J7 7 days 2/3 → <b>2/3</b> · J8 offline 0 → <b>0</b>; hub reset 2 → <b>2</b>. Totals 9/16 → <b>6/13</b>.</p></div>')
    return f'<div class="rv"><h1>Hostile review · owner at a wedding (20 s, one hand) + manager on the hub at 11 PM<small>Every place a number could be misread, look live when stale, leak private data or disagree with the desk — and what the frames do about it.</small></h1>{out}{taps}</div>'


# ============================================================ frame registry
FRAMES = []


def F(stem, w, h, lang, state, title, build, theme='light', brand=None, srcmode=False, full=True, group=None):
    FRAMES.append(dict(stem=stem, w=w, h=h, lang=lang, state=state, title=title, build=build, theme=theme, brand=brand, src=srcmode, full=full, group=group or stem.split('__')[0]))


PH, TP, TL, DK, LAP = (390, 844), (800, 1280), (1280, 800), (1920, 1080), (1366, 768)


def ctx_today(**k):
    return ctx_bar(today_session(), **k)


def reg():
    # ---- owner app, phone
    for lang in ('en', 'ur'):
        F(f'Home__390x844__{lang}', *PH, lang, 'normal', 'Home: one line, 4 KPIs vs usual (dates named), Needs your eye, so far vs usual, splits',
          lambda: phone_page(home_main('phone'), ctx=ctx_today(), tab='home'))
    F('HomeSources__390x844__en', *PH, 'en', 'sources', 'Home with every figure\'s source field', lambda: phone_page(home_main('phone'), ctx=ctx_today()), srcmode=True)
    F('HomeYesterday__390x844__en', *PH, 'en', 'morning', '9:14 AM: Yesterday card on top while today is quiet (ON-3, journey 1 = 1 tap)',
      lambda: phone_page(home_yesterday(), ctx=ctx_today(asof='9:14 AM')))
    F('HomeBusy__390x844__en', *PH, 'en', 'busy', 'Busy day: 2,046 bills, 9 leakage kinds, 15 rules → 12 + "3 more"',
      lambda: phone_page(one_line(line_live(3184600, 'up', 6, 'Fri', 15), t('owner_view.line.sub_live'), st=stamp('City Centre', dlabel('Fri', 11, 'Dec'), '10:48 PM')) +
                         home_kpis(dict(MAIN, sales=3184600, bills=2046), leak=sum(v for v, _ in BUSY_LEAKS.values()), leak_usual=96400, usual=3004300) +
                         eye_block(busy_rules(), more=3), ctx=ctx_today(asof='10:48 PM'), branch='City Centre'))
    F('HomeNotLive__390x844__en', *PH, 'en', 'not-live', 'Not live: banner, figures dimmed and stamped "as of 9:12 PM", never zeroed',
      lambda: phone_page(home_stale(), ctx=ctx_today(fresh='offline', since='9:12 PM')))
    F('HomeNotLive__390x844__ur', *PH, 'ur', 'not-live', 'Not live, Urdu', lambda: phone_page(home_stale(), ctx=ctx_today(fresh='offline', since='9:12 PM')))
    F('HomeNight__390x844__en', *PH, 'en', 'closed', 'After day close: night summary card (closed day, whole-day comparison), dark theme',
      lambda: phone_page(home_closed(), ctx=ctx_bar(session_btn(dlabel('Fri', 11, 'Dec'), dr(342)), fresh='closed', asof='12:41 AM')), theme='dark')
    F('HomeClosed__390x844__en', *PH, 'en', 'closed', 'Closed day, light theme', lambda: phone_page(home_closed(), ctx=ctx_bar(session_btn(dlabel('Fri', 11, 'Dec'), dr(342)), fresh='closed', asof='12:41 AM')))
    F('HomeNewBranch__390x844__en', *PH, 'en', 'no-history', 'New branch: "Not enough history yet" done well, days so far', lambda: phone_page(home_new_branch(), ctx=ctx_today(), branch='Riverside'))
    F('HomeBuilding__390x844__en', *PH, 'en', 'building', 'Building: "Preparing older days (14 left)"',
      lambda: phone_page(home_building(), ctx=ctx_bar(session_btn(dlabel('Mon', 2, 'Nov'), ''), fresh='closed', asof='—')))
    F('HomeEarlierHub__390x844__en', *PH, 'en', 'earlier-hub', 'A day from the replaced hub that never closed',
      lambda: phone_page(home_earlier(), ctx=ctx_bar(session_btn(dlabel('Tue', 1, 'Dec'), ''), fresh='closed', asof='4:18 PM', chips=earlier_chip(True)), branch='City Centre'))
    F('HomeDay2__390x844__en', *PH, 'en', 'day-2', 'Two sessions on one date: "5 Dec · DR-0337" (the desk\'s dayHeader)',
      lambda: phone_page(home_day2(), ctx=ctx_bar(session_btn(dlabel('Sat', 5, 'Dec'), dr(337)), fresh='closed', asof='12:55 AM')))
    F('HomeEmpty__390x844__en', *PH, 'en', 'empty', 'Day open, no bills yet (+ Yesterday card)', lambda: phone_page(home_empty(), ctx=ctx_today(asof='9:08 AM')))
    F('HomeError__390x844__en', *PH, 'en', 'error', 'The phone has no internet: last view kept with its time, Try again', lambda: phone_page(home_error(), ctx=ctx_today()))
    F('SessionPicker__390x844__en', *PH, 'en', 'picker', 'Pick a day: live, closed, 2nd day on a date, preparing',
      lambda: phone_page(home_main('phone'), ctx=ctx_today()) + picker_sheet(), full=False)
    F('SessionPicker__390x844__ur', *PH, 'ur', 'picker', 'Pick a day, Urdu', lambda: phone_page(home_main('phone'), ctx=ctx_today()) + picker_sheet(), full=False)
    F('OwnerNav__390x844__en', *PH, 'en', 'nav', 'Owner app nav: new "Business → Dashboard" entry (A4)', owner_nav_drawer, full=False)
    F('HomeBrand__390x844__en', *PH, 'en', 'white-label', 'Same frame, another brand\'s tokens (no layout change)',
      lambda: phone_page(home_main('phone'), ctx=ctx_today()), brand={'--brand-primary': '#2BB5A0', '--brand-on-primary': '#04211C', '--brand-secondary': '#1F2A44', '--brand-on-secondary': '#EEF3FF'})

    for lang in ('en', 'ur'):
        F(f'Sales__390x844__{lang}', *PH, lang, 'normal', 'Sales, today: by hour vs usual, splits, staff takings (name order), tax, items, categories',
          lambda: phone_page(sales_today('phone'), ctx=ctx_today(), tab='sales'))
    F('SalesSources__390x844__en', *PH, 'en', 'sources', 'Sales with sources', lambda: phone_page(sales_today('phone'), ctx=ctx_today(), tab='sales'), srcmode=True)
    F('SalesRange__390x844__en', *PH, 'en', 'range', '7 days: per-date bars vs usual (no by-hour across days, deferred)',
      lambda: phone_page(sales_range('phone'), ctx=ctx_bar(session_btn('<span class="ov-num">5</span>–<span class="ov-num">11</span> Dec', ''), fresh='live'), tab='sales'))
    F('SalesCustom__390x844__en', *PH, 'en', 'error', 'Pick dates: more than 31 days refused in place', lambda: phone_page(sales_custom(), ctx=ctx_today(), tab='sales'))

    for lang in ('en', 'ur'):
        F(f'Leakage__390x844__{lang}', *PH, lang, 'normal', 'Leakage: total + help (void not on the day report), 9 kinds, cash per shift, to verify, waste',
          lambda: phone_page(leakage_overview('phone'), ctx=ctx_today(), tab='leakage'))
    F('LeakageSources__390x844__en', *PH, 'en', 'sources', 'Leakage with sources', lambda: phone_page(leakage_overview('phone'), ctx=ctx_today(), tab='leakage'), srcmode=True)

    def disc():
        h, l_, s, e = leak_discount()
        return h + l_ + s + e
    F('LeakageDiscount__390x844__en', *PH, 'en', 'drill', 'From E4: discounts by who asked / approved (name order, team median), reasons, every bill',
      lambda: phone_page(disc(), ctx=ctx_today(), tab='leakage', back=True, title=t('today.disc')))

    def void():
        h, l_, e = leak_void()
        return l_ + h + e
    F('LeakageVoid__390x844__en', *PH, 'en', 'drill', 'From E6: lands on the void row marked "after bill printed" (A2); self-approved / no-approver chips',
      lambda: phone_page(void(), ctx=ctx_today(), tab='leakage', back=True, title=t('owner_view.k.void')))
    F('LeakageCash__390x844__en', *PH, 'en', 'drill', 'From E1: lands on the short shift with expected, counted, reason, sign-off',
      lambda: phone_page(f'<div class="ov-landed">{ic("eye")}{t("owner_view.landed")}</div>' + cash_card(True) + verify_card(), ctx=ctx_today(), tab='leakage', back=True, title=t('owner_view.cash_shifts')))
    F('LeakageBusy__390x844__en', *PH, 'en', 'busy', 'Busy day: all 9 kinds non-zero',
      lambda: phone_page(leak_total(sum(v for v, _ in BUSY_LEAKS.values()), 96400, st=stamp('City Centre', dlabel('Fri', 11, 'Dec'), '10:48 PM')) + kinds_list(BUSY_LEAKS), ctx=ctx_today(asof='10:48 PM'), tab='leakage', branch='City Centre'))

    for lang in ('en', 'ur'):
        F(f'AllBranches__390x844__{lang}', *PH, lang, 'normal', 'All branches (3): one line, combined total, cards in your order, no ranking', lambda: phone_page(all_branches(3), title=t('owner_view.all.title'), tab=None, n_branches=1))
    F('AllBranches15__390x844__en', *PH, 'en', 'chain', '15 branches: 2 not live, 1 new; compact cards', lambda: phone_page(all_branches(15), title=t('owner_view.all.title'), tab=None, n_branches=1))
    F('AllBranchesSources__390x844__en', *PH, 'en', 'sources', 'All branches with sources', lambda: phone_page(all_branches(3), title=t('owner_view.all.title'), tab=None, n_branches=1), srcmode=True)

    # ---- tablets
    F('Home__800x1280__en', *TP, 'en', 'normal', 'Home, tablet portrait', lambda: tablet_page(home_main('tp'), ctx=ctx_today(), landscape=False))
    for lang in ('en', 'ur'):
        F(f'Home__1280x800__{lang}', *TL, lang, 'normal', 'Home, tablet landscape with the owner shell (Dashboard in the nav)', lambda: tablet_page(home_main('tl'), ctx=ctx_today()))
    F('Sales__1280x800__en', *TL, 'en', 'normal', 'Sales, landscape', lambda: tablet_page(sales_today('tl'), ctx=ctx_today(), tab='sales'))
    F('SalesRange__1280x800__en', *TL, 'en', 'range', '7 days, landscape', lambda: tablet_page(sales_range('tl'), ctx=ctx_bar(session_btn('<span class="ov-num">5</span>–<span class="ov-num">11</span> Dec', ''), fresh='live'), tab='sales'))
    F('Leakage__1280x800__en', *TL, 'en', 'normal', 'Leakage, landscape: kinds beside the open kind', lambda: tablet_page(leakage_overview('tl'), ctx=ctx_today(), tab='leakage'))
    F('AllBranches__800x1280__en', *TP, 'en', 'chain', '15 branches, tablet portrait', lambda: tablet_page(all_branches(15, 'tp'), tab=None, landscape=False, title=t('owner_view.all.title')))
    F('AllBranches__1280x800__en', *TL, 'en', 'chain', '15 branches, landscape', lambda: tablet_page(all_branches(15, 'tl'), tab=None, title=t('owner_view.all.title')))

    # ---- hub
    F('HubHome__1920x1080__en', *DK, 'en', 'normal', 'Hub admin home: Owner view tile with sync status (A1) + Owner sync row with Reset', lambda: hub_admin_home('ok'))
    F('HubHomeSources__1920x1080__en', *DK, 'en', 'sources', 'Hub admin home with sources', lambda: hub_admin_home('ok'), srcmode=True)
    F('HubHome__1920x1080__ur', *DK, 'ur', 'normal', 'Hub admin home, Urdu', lambda: hub_admin_home('ok'))
    F('HubHomeResetRequired__1920x1080__en', *DK, 'en', 'reset-required', 'Reset required: banner on top with the action', lambda: hub_admin_home('reset_required'))
    F('HubResetConfirm__1920x1080__en', *DK, 'en', 'confirm', 'Reset confirm: the safe answer is primary', lambda: hub_admin_home('reset_required', dialog='confirm'))
    F('HubResetWorking__1920x1080__en', *DK, 'en', 'working', 'Reset working (up to 25 s lock + 20 s cloud)', lambda: hub_admin_home('reset_required', dialog='working'))
    F('HubResetDone__1920x1080__en', *DK, 'en', 'done', 'Reset done', lambda: hub_admin_home('ok', result='done'))
    F('HubResetFailed__1920x1080__en', *DK, 'en', 'error', 'Reset failed: cloud unreachable, nothing changed (503)', lambda: hub_admin_home('reset_required', result='failed'))
    F('HubSyncStates__1366x768__en', *LAP, 'en', 'states', 'Every owner-sync status line + the view-reports-only case', hub_status_board)
    F('HubHome__390x844__en', *PH, 'en', 'normal', 'Hub admin home on the manager\'s phone', lambda: hub_admin_home('offline', phone=True))
    F('HubOwner__1920x1080__en', *DK, 'en', 'normal', '/admin/owner/ Home on the restaurant PC (same screens as the app)', lambda: hub_owner_page(home_main('tl'), ctx=ctx_today()))
    F('HubOwner__1920x1080__ur', *DK, 'ur', 'normal', '/admin/owner/ Home, Urdu', lambda: hub_owner_page(home_main('tl'), ctx=ctx_today()))
    F('HubOwnerLeakage__1366x768__en', *LAP, 'en', 'normal', 'Manager at 11 PM: Leakage at 1366', lambda: hub_owner_page(leakage_overview('tl'), ctx=ctx_today(asof='10:58 PM'), tab='leakage'))
    F('HubOwner__390x844__en', *PH, 'en', 'normal', '/admin/owner/ on the manager\'s phone (Wi-Fi)', lambda: hub_owner_page(home_main('phone'), ctx=ctx_today(), phone=True))
    F('HubOwnerNoPermission__1366x768__en', *LAP, 'en', 'no-permission', 'Signed in without View reports', hub_no_perm)

    F('HostileReview__1920x1080__en', *DK, 'en', 'review', 'Hostile review: misreads → fixes, taps before/after', hostile_review)


# ============================================================ write
HEAD = ('<!doctype html><html lang="{lang}" dir="{dir}"><head><meta charset="utf-8"><title>{title}</title>'
        '<link rel="stylesheet" href="ds/pos/tokens.css"><link rel="stylesheet" href="ds/pos/components/bundle.css">'
        '<link rel="stylesheet" href="pulse-07-owner.css"><link rel="stylesheet" href="frames.css">{extra}</head><body>')


def write_all(png=False):
    reg()
    meta = []
    for f in FRAMES:
        L.lang = f['lang']
        d = 'rtl' if f['lang'] == 'ur' else 'ltr'
        extra = ''
        if f['brand']:
            extra = '<style>.fr{' + ';'.join(f'{k}:{v}' for k, v in f['brand'].items()) + '}</style>'
        body = f['build']()
        fold = f'<div class="fr-fold" style="top:{f["h"]}px"><span>fold · {f["w"]}×{f["h"]}</span></div>' if f['full'] and f['stem'] != 'HostileReview__1920x1080__en' else ''
        cls = 'fr' + (' fr--src' if f['src'] else '')
        style = f'width:{f["w"]}px;min-height:{f["h"]}px' + ('' if f['full'] else f';height:{f["h"]}px')
        doc = (HEAD.format(lang=f['lang'], dir=d, title=esc(f['stem']), extra=extra) +
               f'<div class="{cls}" data-theme="{f["theme"]}" lang="{f["lang"]}" dir="{d}" style="{style}">{body}{fold}</div></body></html>')
        with open(os.path.join(DESIGN, f['stem'] + '.dc.html'), 'w', encoding='utf-8') as fh:
            fh.write(doc)
        meta.append({k: f[k] for k in ('stem', 'w', 'h', 'lang', 'state', 'title', 'theme', 'group')})
    with open(os.path.join(ROOT, 'frames.json'), 'w', encoding='utf-8') as fh:
        json.dump(meta, fh, indent=1, ensure_ascii=False)
    idx = ['<!doctype html><meta charset="utf-8"><title>07 Owner View frames</title><style>body{font:14px system-ui;margin:24px;background:#f4efe8}'
           'figure{display:inline-block;margin:0 16px 24px 0;vertical-align:top;width:300px}img{width:300px;border:1px solid #ccc;background:#fff}'
           'figcaption{font-size:12px;line-height:16px}</style><h1>07 Owner View · frames</h1>']
    group = None
    for m in meta:
        if m['group'] != group:
            group = m['group']
            idx.append(f'<h2>{esc(group)}</h2>')
        idx.append(f'<figure><a href="design/{m["stem"]}.dc.html"><img loading="lazy" src="design/screens/{m["stem"]}.png"></a>'
                   f'<figcaption><b>{esc(m["stem"])}</b><br>{esc(m["title"])}</figcaption></figure>')
    with open(os.path.join(ROOT, 'INDEX.html'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(idx))
    print(f'{len(meta)} frames written')
    if png:
        render(meta)


def render(meta):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for m in meta:
            pg = b.new_page(viewport={'width': m['w'], 'height': m['h']}, device_scale_factor=1)
            pg.goto('file://' + os.path.join(DESIGN, m['stem'] + '.dc.html'))
            pg.evaluate('document.fonts.ready')
            pg.wait_for_timeout(150)
            el = pg.query_selector('.fr')
            el.screenshot(path=os.path.join(DESIGN, 'screens', m['stem'] + '.png'))
            pg.close()
        b.close()
    print('png done')


if __name__ == '__main__':
    write_all(png='--png' in sys.argv)
