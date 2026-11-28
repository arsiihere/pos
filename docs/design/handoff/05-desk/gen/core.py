"""Building blocks for the 05-DESK (cash desk) hand-off. Pure string builders: every frame is static HTML at device size,
linking ds/pos/tokens.css + pulse-tk.css (02b-TK, byte-identical) + pulse-desk.css (new, `dk-`). No runtime, no CDN.
The shell (top bar, tabs, context slot, person chip, banners) is the 02b-TK shell as built (build-shots/ShellAnatomy)."""
from strings import tr
from icons import P

L = 'en'

# Branch settings the frames read (examples). Real values come from the billing settings document.
#   TAX: sales-tax % per payment method (tax_rate_by_method). 'qr' is an EXAMPLE: owner is confirming the wallet
#        rate with the accountant (GAPS G-34) - the screen shows whatever the setting gives.
#   PETTY_LIMIT: petty_cash_limit_minor (05 A-1, default Rs 5,000) - out / in up to this record at once.
#   ADV_CAP: advance_daily_cap_minor (05 DG-4, default Rs 5,000 per person per business day, all entries).
#   SERVICE: service-charge % the cashier adds with one tap (logged, no approval - ruling 29 Nov).
#   LARGEST_NOTE: change above this asks "is that right?" (05 DG-8).
TAX = {'cash': 16, 'card': 5, 'qr': 5}
PETTY_LIMIT = 5000
ADV_CAP = 5000
SERVICE = 5
LARGEST_NOTE = 5000
CARD_CODE = '48K291'   # approval codes are 6 characters, letters allowed


def t(key, **kw):
    return tr(key, L, **kw)


def ur():
    return L == 'ur'


def ico(name, cls='ico', style=''):
    ds = ''.join(f'<path d="{d}"/>' for d in P[name])
    st = f' style="{style}"' if style else ''
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true"{st}>{ds}</svg>'


def money(n, cls='money', dec=False):
    if dec:
        sign = '−' if n < 0 else ('+' if n > 0 and dec == 'sign' else '')
        return f'<span class="{cls}" dir="ltr">{sign}Rs {abs(n):,.2f}</span>'
    sign = '−' if n < 0 else ''
    return f'<span class="{cls}" dir="ltr">{sign}Rs {abs(n):,}</span>'


def rs(n):
    """money as plain LTR text inside a sentence"""
    return f'<span class="num" dir="ltr">Rs {n:,}</span>'


def tm(s, cls='time'):
    return f'<span class="{cls}" dir="ltr">{s}</span>'


def num(s, cls='num'):
    return f'<span class="{cls}" dir="ltr">{s}</span>'


def chip(text, tone='', icon=None, lg=False):
    c = 'tk-chip' + (f' tk-chip--{tone}' if tone else '') + (' tk-chip--lg' if lg else '')
    return f'<span class="{c}">{ico(icon) if icon else ""}{text}</span>'


def kbd(k):
    return f'<span class="tk-kbd" dir="ltr">{k}</span>'


NAMES = {'Usman': 'عثمان', 'Ali': 'علی', 'Bilal': 'بلال', 'Hamza': 'حمزہ', 'Saima': 'صائمہ', 'Ayesha': 'عائشہ', 'Kamran': 'کامران',
         'Imran': 'عمران', 'Sana': 'ثنا', 'Zain': 'زین', 'Hira': 'حرا', 'Faisal': 'فیصل', 'Nadia': 'نادیہ', 'Owais': 'اویس', 'Asad': 'اسد',
         'Corolla': 'کرولا', 'Civic': 'سوک', 'Family 2': 'فیملی 2'}


def nm(n):
    return NAMES.get(n, n) if ur() else n


# ------------------------------------------------------------------ page
def page(title, body, kind='kiosk', extra=''):
    d = 'rtl' if ur() else 'ltr'
    return f'''<!doctype html>
<html lang="{L}" dir="{d}">
<head>
<meta charset="utf-8">
<title>{title}</title>
<link rel="stylesheet" href="ds/pos/tokens.css">
<link rel="stylesheet" href="pulse-tk.css">
<link rel="stylesheet" href="pulse-desk.css">
</head>
<body>
<div class="fr fr--{kind} {extra}" data-theme="light" dir="{d}" lang="{L}">
{body}
</div>
</body>
</html>
'''


def sticky(text, style=''):
    """spec note for the builder (yellow, as 05 hand-off D-15) — not UI"""
    return f'<div style="position:absolute; z-index:60; max-width:420px; padding:10px 14px; background:#FFF27A; color:#3A3000; font:600 14px/1.35 var(--font-sans); border-radius:6px; box-shadow:0 4px 14px rgb(0 0 0 / .18); direction:ltr; text-align:left; {style}">{text}</div>'


# ------------------------------------------------------------------ shell (02b-TK as built)
TABS = [('takeaway', 'bag', 'shell.tab.takeaway'), ('parking', 'car', 'shell.tab.parking'), ('dine_in', 'tables', 'shell.tab.dine_in'),
        ('cashier', 'bill', 'shell.tab.cashier'), ('manager', 'shield', 'shell.tab.manager')]


def top(tab='cashier', ctx=None, live='on', clock='2:04 PM', req=0, inbox=0, me='Sana', rush_n=None, desk_count=8, tabs=None):
    if ctx is None:
        ctx = ('bill', t('shell.ctx.desk'), t('shell.ctx.shift', t=tm('12:45 PM')))
    h = ['<header class="tk-top">']
    icon, title, sub = ctx
    h.append(f'<div class="tk-ctx"><span class="tk-ctx__ic">{ico(icon)}</span><div><b>{title}</b><small>{sub}</small></div></div>')
    h.append('<nav class="tk-tabs" aria-label="Screens">')
    for k, ic, key in (tabs or TABS):
        sel = ' is-sel' if k == tab else ''
        cnt = f'<span class="tk-count num">{desk_count}</span>' if k == 'cashier' and desk_count and tab != 'cashier' else ''
        h.append(f'<button class="tk-tab{sel}">{ico(ic)}{t(key)}{cnt}</button>')
    h.append('</nav><div class="tk-end">')
    if live == 'off':
        h.append(f'<span class="tk-live tk-live--off">{t("shell.offline")}</span>')
    elif rush_n:
        h.append(f'<span class="tk-live tk-live--rush">{t("shell.rush")} · {num(rush_n)}</span>')
    else:
        h.append(f'<span class="tk-live">{t("shell.live")}</span>')
    h.append(f'<span class="tk-clock" dir="ltr">{clock}</span>')
    if req:
        h.append(f'<button class="tk-ibtn" aria-label="{t("shell.requests")}">{ico("shield")}<span class="tk-count num">{req}</span></button>')
    h.append(f'<button class="tk-ibtn" aria-label="{t("shell.inbox")}">{ico("tray")}' + (f'<span class="tk-count num">{inbox}</span>' if inbox else '') + '</button>')
    h.append(f'<button class="tk-me"><span class="tk-av">{nm(me)[0]}</span>{nm(me)}{ico("down", "ico ico--sm")}</button>')
    h.append('</div></header>')
    return ''.join(h)


def ctx_noshift():
    return ('bill', t('shell.ctx.desk'), t('shell.ctx.no_shift'))


def ctx_mgr():
    return ('shield', t('shell.ctx.manager'), t('shell.ctx.manager_sub', d=tm('28 Nov')))


def banner(kind):
    if kind == 'shift':
        return f'<div class="tk-banner tk-banner--warn">{ico("cash")}<span>{t("shell.shift.closed")}</span><button class="tk-btn tk-btn--primary">{t("shell.shift.open")}</button></div>'
    if kind == 'day':
        return f'<div class="tk-banner tk-banner--warn">{ico("cal")}<span>{t("shell.day.closed")}</span><span class="muted" style="margin-inline-start:auto">{t("shell.day.ask")}</span></div>'
    if kind == 'offline':
        return f'<div class="tk-banner tk-banner--danger">{ico("wifioff")}<span>{t("shell.offline.banner", t=tm("2:01 PM"))}</span><span style="margin-inline-start:auto; font-weight:600">{t("shell.offline.do")}</span></div>'
    return ''


# ------------------------------------------------------------------ data (any restaurant; demo menu = a desi grill, lunch 2:04 PM)
# bill: id, type, title-name, age(min), age_kind, amt (due, cash class), chips
B = {
    'T4': dict(id='T4+T5', type='dine_in', n='4 + 5', who='Hamza', age=14, kind='asked', amt=2192, partly=1462, long=True),
    '50': dict(id='50', type='takeaway', n='50', who='Usman', age=11, kind='counter', amt=1190),
    'T7': dict(id='T7', type='dine_in', n='7', who='Bilal', age=9, kind='asked', amt=6624),
    'LEA': dict(id='LEA 4471', type='parking', n='LEA 4471', who='Corolla', age=8, kind='counter', amt=1450, plate=True),
    'T9': dict(id='T9', type='dine_in', n='9', who='Owais', age=7, kind='asked', amt=2880, card='0:42'),
    'T11': dict(id='T11', type='dine_in', n='11', who='Bilal', age=6, kind='asked', amt=2436, ready=True),
    'T2': dict(id='T2', type='dine_in', n='2', who='Zain', age=3, kind='asked', amt=4280, void=True),
    '61': dict(id='61', type='takeaway', n='61', who='Ali', age=0, kind='counter', amt=740),
    'F2': dict(id='F2', type='dine_in', n='Family 2', who='Hamza', age=4, kind='asked', amt=6784, waiting=True),
    'T3': dict(id='T3', type='dine_in', n='3', who='Zain', age=34, kind='open', amt=5104),
    'T12': dict(id='T12', type='dine_in', n='12', who='Owais', age=22, kind='open', amt=1890),
    'D12': dict(id='D12', type='delivery', n='12', who='Faisal', age=5, kind='counter', amt=1320),
}
ORDER = ['T4', '50', 'T7', 'LEA', 'T9', 'T11', 'T2', '61']


def ident_title(b):
    ty = b['type']
    if ty == 'dine_in':
        name = t('bill.table', n=num(b['n'])) if b['n'][0].isdigit() else nm(b['n'])
    elif ty == 'takeaway':
        name = t('bill.token', n=num(b['n']))
    elif ty == 'parking':
        name = t('bill.car', n=num(b['n']))
    else:
        name = t('desk.type.delivery') + ' ' + num('D' + b['n'])
    return f'{name} · {nm(b["who"])}'


TYPE_ICON = {'dine_in': 'tables', 'takeaway': 'bag', 'parking': 'car', 'delivery': 'bike'}


def age_text(b):
    k, a = b['kind'], b['age']
    if a == 0:
        return t('desk.just_now')
    if k == 'asked':
        return t('desk.asked', n=num(a))
    if k == 'counter':
        return t('desk.at_counter', n=num(a))
    return t('desk.open_for', n=num(a))


def idbadge(b, big=False):
    cls = 'dk-id' + (' dk-id--plate' if b.get('plate') else '') + (' dk-id--long' if b.get('long') else '')
    return f'<span class="{cls}" dir="ltr">{b["id"]}</span>'


def row(b, sel=False, quiet=False, extra_chip=None, dense=False):
    ty = b['type']
    cls = f'dk-row dk-t--{ty}' + (' is-sel' if sel else '') + (' dk-row--wait' if b.get('waiting') else '') + (' dk-row--quiet' if quiet else '')
    a = b['age']
    agecls = 'dk-age dk-age--hot' if a >= 10 and b['kind'] != 'open' else ('dk-age dk-age--warm' if a >= 6 and b['kind'] != 'open' else 'dk-age')
    chips = []
    if b.get('partly'):
        chips.append(chip(t('desk.badge.partly'), 'info', 'split'))
    if b.get('card'):
        chips.append(chip(f'{t("desk.badge.card")} {num(b["card"])}', 'info', 'card'))
    if b.get('waiting'):
        chips.append(chip(f'{t("desk.badge.waiting")} · {num(str(b["age"]) + "′")}', 'info', 'clock'))
    if b.get('approved'):
        chips.append(chip(t('desk.badge.approved'), 'ok', 'check'))
    if b.get('void'):
        chips.append(chip(t('desk.badge.void'), 'warn', 'warn'))
    if b.get('ready'):
        chips.append(chip(t('desk.badge.ready'), 'ok', 'check'))
    if extra_chip:
        chips.append(extra_chip)
    right = money(b['amt'])
    sub = f'<small>{ico(TYPE_ICON[ty])}{t("desk.type." + ty)} · <span class="{agecls}">{age_text(b)}</span></small>'
    chiprow = f'<span class="row" style="gap:6px">{"".join(chips)}</span>' if chips else ''
    dense_chip = chips[0] if chips else ''
    return (f'<button class="{cls}">{idbadge(b)}<span class="dk-row__m"><b>{ident_title(b)}</b>{sub}{chiprow}</span>'
            f'<span class="dk-row__r">{right}' + (f'<small>{t("bill.paid_part")} {rs(b["partly"])}</small>' if b.get('partly') and not dense else '') + (dense_chip if dense else '') + '</span></button>')


def sec(icon, text, count=None, tone=''):
    c = f'<span class="tk-chip {("tk-chip--" + tone) if tone else ""} num">{count}</span>' if count is not None else ''
    return f'<div class="tk-sec">{ico(icon, "ico ico--sm")}{text}{c}</div>'


def search_box(q=None):
    if q:
        return f'<div class="tk-search is-focus">{ico("search")}<span style="color:var(--ink); font-weight:800; font-size:20px" dir="ltr">{q}</span><span style="width:2px;height:26px;background:var(--ink)"></span>{kbd("Esc")}</div>'
    return f'<div class="tk-search is-focus">{ico("search")}{t("desk.search")}{kbd("Esc")}</div>'


def seg(sel='pay', n_pay=8, n_paid=132, riders=None):
    items = [('pay', t('desk.to_pay'), n_pay, 'brand'), ('paid', t('desk.paid_today'), n_paid, '')]
    if riders is not None:
        items.append(('riders', t('desk.riders'), riders, 'ok'))
    return '<div class="dk-seg">' + ''.join(
        f'<button class="{"is-sel" if k == sel else ""}">{lab}<span class="tk-chip {"tk-chip--" + tone if tone else ""} num">{n}</span></button>' for k, lab, n, tone in items) + '</div>'


def takings(hidden=True, card=48200, bills=132, due=41950):
    cash = f'<div><small>{t("desk.take.cash")}</small><span class="hid">{t("desk.take.cash_hidden")}</span></div>' if hidden else ''
    cells = [f'<div><small>{t("desk.take.card")}</small>{money(card)}</div>', f'<div><small>{t("desk.take.bills")}</small>{num(bills)}</div>',
             f'<div><small>{t("desk.take.due")}</small>{money(due)}</div>']
    return '<div class="dk-take">' + ''.join(cells) + '</div>'


def dock():
    return (f'<div class="dk-dock"><button class="tk-btn">{ico("drawer")}{t("desk.tool.drawer")}</button>'
            f'<button class="tk-btn">{ico("cash")}{t("desk.tool.petty")}</button><button class="tk-btn">{ico("user")}{t("desk.tool.shift")}</button></div>')


def rail(mode='normal', sel='T7', q=None, seg_sel='pay', order=None, waiting=('F2',), riders=None, body=None, n_pay=None):
    """mode: normal | empty | rush | offline | error | search | paid | riders"""
    order = order if order is not None else ORDER
    h = ['<aside class="dk-rail"><div class="dk-rail__top">', search_box(q), seg(seg_sel, n_pay if n_pay is not None else len(order), riders=riders), '</div>']
    dense = mode == 'rush'
    h.append(f'<div class="dk-list{" dk-list--dense" if dense else ""}">')
    if body is not None:
        h.append(body)
    elif mode == 'empty':
        h.append(f'<div class="tk-empty" style="padding-top:120px"><div class="tk-empty__ic">{ico("bill")}</div><b>{t("desk.empty_t")}</b><p>{t("desk.empty_p")}</p></div>')
    elif mode == 'error':
        h.append(f'<div class="tk-empty" style="padding-top:110px"><div class="tk-empty__ic" style="background:var(--danger-tint); color:var(--danger)">{ico("warn")}</div><b>{t("desk.failed")}</b><p>{t("desk.as_of", t=tm("2:01 PM"))}</p><button class="tk-btn tk-btn--lg">{ico("repeat")}{t("desk.retry")}</button></div>')
    elif mode == 'search':
        h.append(sec('search', t('desk.found', n=num(3))))
        for k in ['T7', 'LEA']:
            h.append(row(B[k], sel=(k == 'T7')))
        h.append(row(dict(id='57', type='takeaway', n='57', who='Saima', age=2, kind='counter', amt=980)))
        h.append(f'<div class="tk-hint">{ico("info", "ico ico--sm")}{kbd("Enter")} {t("desk.keys.open")} · {kbd("↓")} {kbd("↑")}</div>')
    else:
        rows = order
        if mode == 'rush':
            h.append(sec('clock', t('desk.g.asked'), 25, 'danger'))
            extra = []
            ids = [('T14', 'dine_in', 12, 3180), ('63', 'takeaway', 10, 860), ('T6', 'dine_in', 10, 5420), ('LEB 902', 'parking', 9, 2110), ('T15', 'dine_in', 9, 1960),
                   ('64', 'takeaway', 8, 540), ('T8', 'dine_in', 8, 3740), ('T1', 'dine_in', 6, 2290), ('65', 'takeaway', 5, 1120), ('T10', 'dine_in', 4, 6310),
                   ('66', 'takeaway', 3, 700), ('T13', 'dine_in', 2, 2650)]
            names = ['Ali', 'Asad', 'Zain', 'Civic', 'Owais', 'Kamran', 'Hamza', 'Bilal', 'Nadia', 'Zain', 'Hira', 'Owais']
            base = [B[k] for k in ['T4', '50', 'T7', 'LEA', 'T9', 'T11']]
            for b in base:
                bb = dict(b); bb['age'] = bb['age'] + 8
                extra.append(bb)
            for (i, ty, a, amt), w in zip(ids, names):
                n = i[1:] if i.startswith('T') else i
                extra.append(dict(id=i, type=ty, n=n, who=w, age=a, kind='asked' if ty == 'dine_in' else 'counter', amt=amt, plate=(ty == 'parking')))
            extra.sort(key=lambda x: -x['age'])
            for b in extra[:13]:
                h.append(row(b, sel=(b['id'] == sel), dense=True))
            h.append(f'<div class="tk-sec"><span class="tk-sec__end">{t("desk.g.more", n=num(12))} ↓</span></div>')
        else:
            if mode == 'offline':
                h.append(f'<div class="tk-hint" style="background:var(--danger-tint); color:var(--danger)">{ico("wifioff", "ico ico--sm")}{t("desk.as_of", t=tm("2:01 PM"))}</div>')
            h.append(sec('clock', t('desk.g.asked'), len(rows), 'danger'))
            for k in rows:
                h.append(row(B[k] if isinstance(k, str) else k, sel=((k if isinstance(k, str) else k['id']) == sel)))
            if waiting:
                h.append(sec('shield', t('desk.g.manager'), len(waiting), 'info'))
                for k in waiting:
                    h.append(row(B[k] if isinstance(k, str) else k, sel=False))
            h.append(sec('tables', t('desk.g.not_asked'), 5))
            h.append(row(B['T3'], quiet=True))
    h.append('</div>')
    h.append(takings())
    h.append(dock())
    h.append('</aside>')
    return ''.join(h)


# ------------------------------------------------------------------ bill column
T7_LINES = [(1, 'Chicken Karahi · Full', 2200, None), (1, 'Seekh Kabab ×6', 900, None), (6, 'Naan', 360, None), (2, 'Raita', 240, None),
            (1, 'Paye', 1450, None), (4, 'Soft drink', 560, None)]
UR_ITEMS = {'Chicken Karahi · Full': 'چکن کڑاہی · فُل', 'Seekh Kabab ×6': 'سیخ کباب ×6', 'Naan': 'نان', 'Raita': 'رائتہ', 'Paye': 'پائے',
            'Soft drink': 'سافٹ ڈرنک', 'Mineral water': 'منرل واٹر', 'Chicken Tikka': 'چکن تکہ', 'Lassi': 'لسی'}


def iname(s):
    return UR_ITEMS.get(s, s) if ur() else s


def ln(q, name, amt, tag=None, off=False, sel=False):
    tg = ''
    if tag == 'comp':
        tg = chip(t('bill.tag.comp'), 'ok', 'gift')
    elif tag == 'void':
        tg = chip(t('bill.tag.void'), 'warn', 'warn')
    elif tag == 'new':
        tg = chip(t('bill.tag.new'), 'info')
    return f'<div class="dk-ln{" dk-ln--off" if off else ""}{" is-sel" if sel else ""}"><span class="q" dir="ltr">{q}×</span><span class="n">{iname(name)}{tg}</span>{money(amt)}</div>'


def bill_total(sub, method, disc=0, service=0):
    base = sub - disc + service
    return int(base * (100 + TAX[method]) / 100 + 0.5)


def svc_amt(sub, disc=0):
    return int((sub - disc) * SERVICE / 100 + 0.5)


def totals(method=None, sub=5710, disc=None, service=None, already=None, big=True):
    """service: None (no row) | 'off' (one-tap Add) | 'on' (row with amount + Remove)."""
    h = ['<div class="dk-tot">']
    h.append(f'<div class="dk-tot__r">{t("bill.subtotal")}{money(sub)}</div>')
    base = sub
    if disc:
        h.append(f'<div class="dk-tot__r dk-tot__r--minus">{t("bill.discount", r=disc[1])}{money(-disc[0])}</div>')
        base -= disc[0]
    if service == 'on':
        sv = svc_amt(sub, disc[0] if disc else 0)
        h.append(f'<div class="dk-tot__r dk-svc is-on">{t("bill.service_pct", n=num(str(SERVICE) + "%"))}<button class="dk-svc__b">{ico("x", "ico ico--sm")}{t("bill.svc_remove")}</button>{money(sv)}</div>')
        base += sv
    elif service == 'off':
        h.append(f'<div class="dk-tot__r dk-svc"><button class="dk-svc__b">{ico("plus", "ico ico--sm")}{t("bill.svc_add", n=num(str(SERVICE) + "%"))}</button></div>')
    if method is None:
        rates = ' · '.join(sorted({f"{v}%" for v in TAX.values()}, key=lambda x: -int(x[:-1])))
        h.append(f'<div class="dk-tot__r">{t("bill.tax_pick")}<span class="muted" style="margin-inline-start:auto; font-weight:700">{rates}</span></div>')
    else:
        rate = TAX[method] / 100
        tax = round(base * rate, 2)
        tot = int(base + tax + 0.5)
        rnd = round(tot - base - tax, 2)
        key = {'cash': 'bill.tax_cash', 'card': 'bill.tax_card', 'qr': 'bill.tax_qr'}[method]
        h.append(f'<div class="dk-tot__r">{t(key, n=num(str(TAX[method]) + "%"))}{money(tax, dec=True)}</div>')
        if abs(rnd) > 0.001:
            h.append(f'<div class="dk-tot__r">{t("bill.round")}<small dir="ltr">{"+" if rnd > 0 else "−"}{abs(rnd):.2f}</small></div>')
        if already:
            h.append(f'<div class="dk-tot__r dk-tot__r--minus">{t("bill.paid_part")}{money(-already)}</div>')
            tot -= already
        if big:
            h.append(f'<div class="dk-tot__r dk-tot__r--big">{t({"cash": "bill.total_cash", "card": "bill.total_card", "qr": "bill.total_qr"}[method])}{money(tot)}</div>')
    h.append('</div>')
    return ''.join(h)


def fisc(kind='ok'):
    if kind == 'wait':
        return f'<div class="dk-fisc dk-fisc--warn">{ico("clock")}{t("bill.fiscal_wait", n=num(3))}</div>'
    return f'<div class="dk-fisc dk-fisc--ok">{ico("checkc")}{t("bill.fiscal_ok")}</div>'


def bill_head(b, meta=True, state_chip=None):
    ty = b['type']
    m = ''
    if meta:
        bits = [f'<span>{ico(TYPE_ICON[ty])}{t("desk.type." + ty)}</span>', f'<span>{ico("user")}{t("bill.waiter", n=nm(b["who"]))}</span>']
        if b['kind'] == 'asked':
            bits.append(f'<span>{ico("clock")}{t("bill.asked_at", t=tm("1:55 PM"))}</span>')
        bits.append(f'<span>{ico("print")}{t("bill.check_printed", t=tm("1:55 PM"))}</span>')
        if state_chip:
            bits.append(state_chip)
        m = f'<div class="dk-bh__m">{"".join(bits)}</div>'
    return f'<div class="dk-bh dk-t--{ty}">{idbadge(b, True)}<div><h1>{ident_title(b).split(" · ")[0]}</h1>{m}</div></div>'


def bill_acts(disabled=False, needs_disc=True):
    d = ' aria-disabled="true"' if disabled else ''
    tag = f'<span class="tk-chip tk-chip--warn" style="height:24px; font-size:13px">{ico("shield")}</span>' if needs_disc else ''
    return (f'<div class="dk-acts"><button class="tk-btn"{d}>{ico("split")}{t("bill.act.split")} {kbd("S")}</button>'
            f'<button class="tk-btn"{d}>{ico("percent")}{t("bill.act.discount")}{tag}</button>'
            f'<button class="tk-btn"{d}>{ico("print")}{t("bill.act.check")}</button>'
            f'<button class="tk-btn"{d}>{ico("more")}{t("bill.act.more")}</button></div>')


def bill_col(b=None, method=None, lines=None, disc=None, already=None, acts=True, acts_disabled=False, fiscal='ok', head_chip=None, sub=None, extra_top='', count=None, service='auto'):
    b = b or B['T7']
    if service == 'auto':
        service = 'off' if (b['type'] == 'dine_in' and acts and not acts_disabled) else None
    lines = lines if lines is not None else T7_LINES
    sub = sub if sub is not None else sum(x[2] for x in lines if not (len(x) > 4 and x[4]))
    body = ''.join(ln(*x[:4]) if len(x) <= 4 else ln(x[0], x[1], x[2], x[3], x[4]) for x in lines)
    n_items = count if count is not None else sum(x[0] for x in lines)
    h = [f'<section class="dk-bill">{bill_head(b, state_chip=head_chip)}{extra_top}']
    if acts:
        h.append(bill_acts(acts_disabled))
    h.append(f'<div class="dk-lines"><div class="dk-lines__h"><span>{t("bill.on_bill")}</span><span>{t("bill.items", n=num(n_items))}</span></div>{body}</div>')
    h.append(totals(method, sub=sub, disc=disc, service=service, already=already))
    h.append(fisc(fiscal))
    h.append('</section>')
    return ''.join(h)


def idle_col():
    keys = [('7', 'desk.keys.type'), ('Enter', 'desk.keys.open'), ('/ * −', 'desk.keys.method3'), ('0–9', 'desk.keys.given'), ('Enter', 'desk.keys.paid'), ('S', 'desk.keys.split'), ('▮▯▮', 'desk.keys.scan')]
    k = ''.join(f'{kbd(a)}<span>{t(b)}</span>' for a, b in keys)
    return (f'<section class="dk-bill"><div class="dk-idle"><div class="tk-empty__ic">{ico("bill")}</div><b>{t("desk.idle_t")}</b>'
            f'<p>{t("desk.idle_p")}</p><div class="dk-keys">{k}</div></div></section>')


# ------------------------------------------------------------------ pay column
def methods(sel=None, cash=6624, card=5996, compact=False, disabled=False, qr=True, qramt=None):
    d = ' aria-disabled="true"' if disabled else ''
    c = ' dk-method--compact' if compact else ''
    pc = lambda m: num(str(TAX[m]) + '%')
    items = [('cash', 'cash', 'pay.cash', '/', cash, t('pay.cash_sub', n=pc('cash'))), ('card', 'card', 'pay.card', '*', card, t('pay.card_sub', n=pc('card')))]
    if qr:
        items.append(('qr', 'qr', 'pay.qr', '−', qramt if qramt is not None else card, t('pay.qr_sub', n=pc('qr'))))
    h = [f'<div class="dk-how{" dk-how--3" if qr else ""}">']
    for k, ic, lab, key, amt, sub in items:
        h.append(f'<button class="dk-method{c}{" is-sel" if sel == k else ""}"{d}><span class="lab">{ico(ic)}{t(lab)}{kbd(key)}</span>{money(amt)}'
                 + ('' if compact else f'<small>{sub}</small>') + '</button>')
    h.append('</div>')
    return ''.join(h)


def notes(due, sel=None):
    opts = []
    for size in (100, 500, 1000, 5000, 10000):
        if size * 10 < due:
            continue
        v = -(-due // size) * size
        if v > due and v not in opts:
            opts.append(v)
    opts = opts[:3]
    b = [f'<button class="{"is-sel" if sel == "exact" else ""}">{t("pay.exact")}<small dir="ltr">Rs {due:,}</small></button>']
    for v in opts:
        b.append(f'<button class="{"is-sel" if sel == v else ""}" dir="ltr">Rs {v:,}</button>')
    while len(b) < 4:
        b.append('<button aria-disabled="true" style="visibility:hidden"></button>')
    return '<div class="tk-notes">' + ''.join(b) + '</div>'


PK_NOTES = [5000, 1000, 500, 100, 50, 20, 10, 5, 2, 1]


def breakdown(n):
    out = []
    for v in PK_NOTES:
        c, n = divmod(n, v)
        if c:
            out.append(chip(f'{c} × {v:,}'))
    return out


def pad(alpha=False):
    keys = ['7', '8', '9', '⌫', '4', '5', '6', 'A–Z' if alpha else '00', '1', '2', '3', '0']
    return '<div class="dk-pad" dir="ltr">' + ''.join(f'<button>{k}</button>' for k in keys) + '</div>'


def pay_shell(body, foot):
    return f'<section class="dk-pay"><div class="dk-pay__b">{body}</div><div class="dk-pay__f">{foot}</div></section>'


def pay_pick(disabled=False, why=None, cash=6624, card=5996):
    body = f'<h2 class="dk-q">{t("pay.how")}</h2>{methods(None, cash, card, disabled=disabled)}'
    body += f'<div class="tk-hint">{ico("info", "ico ico--sm")}{t("pay.say")}</div>'
    body += f'<button class="tk-btn tk-btn--quiet" style="align-self:flex-start"{" aria-disabled=\"true\"" if disabled else ""}>{ico("split")}{t("pay.mixed")}</button>'
    w = ''
    if why:
        w = f'<div class="dk-why{" dk-why--danger" if why == "pay.why.offline" else ""}">{ico("warn")}{t(why)}</div>'
    foot = w + f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid" aria-disabled="true">{ico("check")}{t("pay.pick_first")}</button>'
    return pay_shell(body, foot)


def pay_cash(due=6624, gave=10000, sel=10000, round_hint=True, why=None, card=5996, show_pad=True, err=None, done_disabled=False):
    body = methods('cash', due, card, compact=True)
    body += f'<div class="dk-due"><span>{t("pay.to_pay")}<small>{t("pay.say")}</small></span>{money(due)}</div>'
    body += notes(due, sel)
    gv = money(gave) if gave is not None else '<span class="money" dir="ltr" style="color:var(--ink-faint)">Rs 0</span>'
    body += f'<div class="tk-tendered"><span>{t("pay.gave")} {kbd("type")}</span>{gv}</div>'
    if gave is not None and gave < due:
        body += f'<div class="tk-change tk-change--short"><span>{t("pay.short")}</span>{money(due - gave)}</div>'
    elif gave is not None:
        ch = gave - due
        body += f'<div class="tk-change"><span>{t("pay.change")}</span>{money(ch)}</div>'
        hint = chip(t('pay.big_note'), 'warn', 'warn') if gave >= 5000 else ''
        body += f'<div class="dk-give">{t("pay.notes")} {"".join(breakdown(ch))}{hint}</div>'
        if round_hint and due % 100:
            body += round_change(due, gave)
    if show_pad:
        body += pad()
    if err:
        body = f'<div class="tk-banner tk-banner--danger" style="border-radius:14px">{ico("warn")}<span>{err}</span></div>' + body
    w = f'<div class="dk-why{" dk-why--danger" if why == "pay.why.offline" else ""}">{ico("warn")}{t(why)}</div>' if why else ''
    if gave is not None and gave < due:
        btn = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid" aria-disabled="true">{t("pay.short_btn", n=rs(due - gave))}</button>'
    else:
        dis = ' aria-disabled="true"' if (why or done_disabled) else ''
        btn = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid"{dis}>{ico("check")}{t("pay.paid")} {kbd("Enter")}</button>'
    return pay_shell(body, w + btn)


def round_change(due, gave):
    """Change-rounding helper (NOT a tip): the customer may hand over the odd rupees so the change is whole hundreds.
    Nothing is recorded except a bigger "customer gave"; the cashier taps it only if the customer agrees."""
    ask = due % 100
    return f'<div class="dk-tip">{ico("cash")}<span>{t("pay.round_change", n=rs(ask), m=rs(gave - due + ask))}</span><button class="tk-btn">{t("pay.round_use", n=rs(gave + ask))}</button></div>'


def pay_card(state='on', code=None, due=5996, cash=6624, err=False):
    code = code or CARD_CODE
    body = methods('card', cash, due, compact=True)
    body += f'<div class="dk-due"><span>{t("pay.to_pay")}<small>{t("pay.say")}</small></span>{money(due)}</div>'
    if state == 'on':
        body += (f'<div class="dk-lane dk-lane--on"><div class="dk-lane__h">{ico("card")}{t("card.on")}<span class="num">0:42</span></div>'
                 f'<p>{t("card.on_p")}</p></div>')
        cls = 'dk-ref dk-ref--err' if err else 'dk-ref'
        val = code
        body += f'<div class="dk-fld"><label>{t("card.code")}</label><div class="{cls}"><span>{ico("card")}</span><b dir="ltr">{val}</b><span class="cur"></span></div><small class="muted" style="font-size:15px; font-weight:600">{t("card.code_bad") if err else t("card.code_hint")}</small></div>'
        body += pad(alpha=True)
        dis = ' aria-disabled="true"' if err else ''
        foot = f'<button class="tk-btn tk-btn--lg" style="align-self:stretch">{ico("x")}{t("card.failed")}</button><button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid"{dis}>{ico("check")}{t("pay.paid")} {kbd("Enter")}</button>'
    else:  # busy
        body += (f'<div class="dk-lane"><div class="dk-lane__h">{ico("card")}<span>{t("card.busy", n=num("T9"), t=num("1:20"))}</span></div>'
                 f'<p>{t("card.busy_p")}</p><div class="row"><button class="tk-btn tk-btn--lg grow">{ico("cash")}{t("pay.cash")} {money(cash)}</button><button class="tk-btn tk-btn--lg grow">{ico("clock")}{t("card.wait_q")}</button></div></div>')
        foot = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid" aria-disabled="true">{ico("card")}{t("card.busy", n=num("T9"), t=num("1:20"))}</button>'
    return pay_shell(body, foot)


def pay_done(method='cash', due=6624, gave=10000, next_id='T4+T5', printed='ok', change_wait=True, inv='AC1-S000419'):
    ch = gave - due if method == 'cash' else 0
    h = ['<section class="dk-pay"><div class="dk-done">']
    h.append(f'<div class="dk-done__hero">{ico("checkc")}<b>{t("done.paid", n=rs(due))} · {t("pay.cash") if method == "cash" else t("pay.card")}</b></div>')
    if ch:
        h.append(f'<div class="dk-done__change"><span>{t("pay.change")}</span>{money(ch)}<div class="dk-give">{"".join(breakdown(ch))}</div></div>')
    pr = (chip(t('done.receipt'), 'ok', 'print') if printed == 'ok' else chip(t('done.receipt_failed'), 'danger', 'warn'))
    facts = [(t('done.invoice'), f'<span class="mono" dir="ltr">{inv}</span>'), (t('done.fiscal'), f'<span class="mono" dir="ltr">PRA-7F3K-2291</span>'),
             (t('done.method'), f'{t("pay.cash")} · {t("pay.gave")} {rs(gave)}' if method == 'cash' else t('card.check_ref', n=num(CARD_CODE)))]
    h.append('<dl class="dk-facts">' + ''.join(f'<dt>{a}</dt><dd>{b}</dd>' for a, b in facts) + f'<dt>{ico("print", "ico ico--sm")}</dt><dd>{pr}' + (f'<button class="tk-btn" style="min-height:48px">{t("done.print_to")}</button>' if printed != 'ok' else '') + '</dd></dl>')
    h.append('<span class="grow"></span>')
    sub = t('done.next_change') if ch and change_wait else t('done.next_sub', n=num(3))
    h.append(f'<div class="dk-next">{ico("info")}<span class="grow">{sub}</span><button class="tk-btn">{ico("print")}{t("done.reprint")}</button></div>')
    h.append(f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--primary">{t("done.next", n=num(next_id))} {kbd("Enter")}</button>')
    h.append('</div></section>')
    return ''.join(h)


# ------------------------------------------------------------------ overlays
def scrim():
    return '<div class="tk-scrim"></div>'


def sheet(title, sub, body, foot, width=880, top=76):
    return (f'<div class="tk-sheet" style="width:{width}px; top:{top}px">'
            f'<div class="tk-sheet__h"><div class="grow"><h2>{title}</h2><small>{sub}</small></div><button class="tk-btn">{ico("x")}{t("common.close")}</button></div>'
            f'<div class="tk-sheet__b">{body}</div><div class="tk-sheet__f">{foot}</div></div>')


def dlg(title, p, body, acts, width=620):
    return f'<div class="tk-dlg" style="width:{width}px"><h2>{title}</h2><p>{p}</p>{body}<div class="tk-dlg__acts">{acts}</div></div>'


def toast(text, tone='ok', btn=None, style='bottom:24px; inset-inline-start:560px; width:760px;'):
    b = f'<button class="tk-btn">{btn}</button>' if btn else ''
    return f'<div class="tk-toast{" tk-toast--ok" if tone == "ok" else ""}" style="{style}"><span class="grow">{text}</span>{b}</div>'


def reasons(items, sel=None, cols=3):
    return f'<div class="dk-reasons" style="grid-template-columns:repeat({cols}, 1fr)">' + ''.join(
        f'<button class="{"is-sel" if k == sel else ""}">{t(k)}</button>' for k in items) + '</div>'


def qr_svg(payload, px, fill='#141414'):
    import qrcode
    q = qrcode.QRCode(border=0, error_correction=qrcode.constants.ERROR_CORRECT_M)
    q.add_data(payload); q.make(fit=True)
    m = q.get_matrix(); n = len(m)
    r = ''.join(f'<rect x="{x}" y="{y}" width="1" height="1"></rect>' for y in range(n) for x in range(n) if m[y][x])
    return f'<svg width="{px}" height="{px}" viewBox="0 0 {n} {n}" shape-rendering="crispEdges" aria-hidden="true"><g fill="{fill}">{r}</g></svg>'
