"""02a-DINE frames. Stems end in __<WxH>__<en|ur> (added by register()). Order taker = Bilal, tablet, dinner 9:04 PM."""
import dine as d
from dine import s, ico, money, tm, num, code, chip, nm, fl, T, tile, zone, nyrow, btn
from registry import FRAMES

SZ = {'tl': '1280x800', 'tp': '800x1280', 'kiosk': '1920x1080', 'phone': '390x844', 'rot': '2640x1400', 'sheet': '1920x1080'}
DEV = {'tl': 'tablet-landscape', 'tp': 'tablet-portrait', 'kiosk': 'kiosk', 'phone': 'phone', 'rot': 'rotation', 'sheet': 'review'}


def register(screen, kind, lang, group, state, title, fn):
    FRAMES.append(dict(stem=f'{screen}__{SZ[kind]}__{lang}', screen=screen, device=DEV[kind], kind=kind, lang=lang, group=group, state=state, title=title, fn=fn))


def both(screen, group, state, title, lang='en'):
    """register a screen for tablet portrait AND landscape (fn(kind) -> html)"""
    def deco(fn):
        for k in ('tp', 'tl'):
            register(screen, k, lang, group, state, title, (lambda kk: (lambda: fn(kk)))(k))
        return fn
    return deco


def one(screen, kind, group, state, title, lang='en'):
    def deco(fn):
        register(screen, kind, lang, group, state, title, fn)
        return fn
    return deco


# ================================================================== data
def floor_mine(sel=None):
    g = [T('G1', 'ordered', g=4, n=tm('9:12 PM'), nl=s('t.food', 'Food', 'کھانا'), who='Bilal', me=1),
         T('G2', 'eating', g=2, ready=1, n=s('t.ready_n', 'Ready · {n}', 'تیار · {n}', n=num(3)), who='Bilal', me=1),
         T('G3', 'free', seats=4),
         T('G4', 'bill', g=6, n=s('t.min', '{n} min', '{n} منٹ', n=num(6)), nl=s('t.bill', 'Bill', 'بل'), who='Bilal', me=1),
         T('G5', 'seated', g=3, n=s('t.min', '{n} min', '{n} منٹ', n=num(4)), nl=s('t.no_order_s', 'No order', 'آرڈر نہیں'), who='Bilal', me=1)]
    f = [T('F1 + F2', 'eating', g=9, wide=1, n=tm('9:15 PM'), nl=s('t.naan', 'Naan', 'نان'), who='Bilal', me=1, flag=chip(s('t.naan_wait', 'Naan waiting', 'نان رُکے ہیں'), 'warn', 'flatbread')),
         T('F3', 'ordered', g=5, late=1, n=s('t.min', '{n} min', '{n} منٹ', n=num(6)), nl=s('t.late', 'Late', 'دیر'), who='Bilal', me=1),
         T('F4', 'bill', g=4, n=s('t.min', '{n} min', '{n} منٹ', n=num(2)), nl=s('t.bill', 'Bill', 'بل'), who='Bilal', me=1),
         T('F5', 'free', seats=6)]
    for x in g + f:
        if sel and x['code'] == sel:
            x['sel'] = 1
    return g, f


COUNTS = {'free': 2, 'seated': 1, 'ordered': 2, 'eating': 2, 'bill': 2, 'clean': 0}


def needs_rows():
    return [
        nyrow('ready', 'G2', s('ny.ready', 'Food ready · {n} dishes', 'کھانا تیار · {n} ڈشیں', n=num(3)), s('ny.ready_sub', 'Chicken tikka, 2 naan · at the pass', 'چکن تکہ، 2 نان · پاس پر'), btn=(s('ny.serve', 'Serve', 'پیش کریں'), 'ok')),
        nyrow('late', 'F3', s('ny.late', 'Late {n} min', '{n} منٹ دیر', n=num(6)), s('ny.late_sub', 'Mutton karahi was due {t}', 'مٹن کڑاہی {t} تک آنی تھی', t=tm('8:58 PM'))),
        nyrow('naan', 'F1+F2', s('ny.naan', 'Naan waiting for you', 'نان آپ کے کہنے پر'), s('ny.naan_sub', 'Karahi lands {t} · send naan now?', 'کڑاہی {t} پر · نان ابھی بھیجیں؟', t=tm('9:12 PM')), btn=(s('ny.send_naan', 'Send naan', 'نان بھیجیں'), 'primary')),
        nyrow('bill', 'G4', s('ny.bill', 'Bill asked {n} min', 'بل مانگے {n} منٹ', n=num(6)), s('ny.bill_sub', 'Ask cash or card · they pay at the counter', 'کیش یا کارڈ پوچھیں · ادائیگی کاؤنٹر پر')),
    ]


# ================================================================== floor
def floor(kind, mode='normal'):
    d.NOW = '9:04 PM'
    live = {'offline': 'off', 'rush': 'rush'}.get(mode, 'on')
    head = d.top(d.ctx_floor(), live=live, inbox=0 if mode == 'empty' else 2)
    ban = d.banner('offline') if mode == 'offline' else (d.banner('day') if mode == 'day' else '')
    g, f = floor_mine()
    if mode == 'empty':
        g = [T(f'G{i}', 'free', seats=[4, 4, 6, 2, 4][i - 1]) for i in range(1, 6)]
        f = [T(f'F{i}', 'free', seats=[8, 8, 6, 4, 6][i - 1]) for i in range(1, 6)]
        counts = {'free': 10}
    else:
        counts = COUNTS
    dense = mode == 'rush'
    if mode == 'rush':
        import random
        random.seed(7)
        def mk(prefix, n, seats):
            out = []
            for i in range(1, n + 1):
                r = random.random()
                c = f'{prefix}{i}'
                if r < 0.30:
                    out.append(T(c, 'free', seats=seats))
                elif r < 0.45:
                    out.append(T(c, 'seated', g=random.randint(2, 6), n=s('t.no_order_s', 'No order', 'آرڈر نہیں')))
                elif r < 0.62:
                    out.append(T(c, 'ordered', g=random.randint(2, 6), n=tm(f'9:{random.randint(10, 40)}')))
                elif r < 0.85:
                    out.append(T(c, 'eating', g=random.randint(2, 8), n=s('t.eating_n', '{n} min', '{n} منٹ', n=num(random.randint(8, 40)))))
                else:
                    out.append(T(c, 'clean'))
            return out
        g, f, r = mk('G', 16, 4), mk('F', 12, 6), mk('R', 12, 4)
        # the brief's rush: 12 seated (no order or cooking), 5 late, 3 bills asked
        for x, m in zip([g[1], g[6], f[2], f[7], r[4]], [9, 6, 12, 4, 7]):
            x.update(st='ordered', late=1, n=s('t.min', '{n} min', '{n} منٹ', n=num(m)), g=4)
        for x, m in zip([g[3], f[5], r[9]], [11, 6, 3]):
            x.update(st='bill', n=s('t.min', '{n} min', '{n} منٹ', n=num(m)), g=5)
        g[10].update(st='eating', ready=1, n=s('t.ready_n', 'Ready · {n}', 'تیار · {n}', n=num(2)), g=3)
        f[0].update(st='ordered', lock='Owais', g=6, n=tm('9:20'))
        counts = {'free': 11, 'seated': 6, 'ordered': 11, 'eating': 7, 'bill': 3, 'clean': 2}
    zones = [zone('Ground', g, dense=dense), zone('Family Hall', f, dense=dense)]
    if mode == 'rush':
        zones.append(zone('Rooftop', r, dense=True))
    if mode == 'offline':
        zones = [z.replace('class="dn-zone"', 'class="dn-zone" style="opacity:.72"') for z in zones]
    mapc = f'<div class="dn-map">{"".join(zones)}</div>'
    rows = needs_rows()
    if mode == 'rush':
        rows = [nyrow('late', 'F3', s('ny.late', 'Late {n} min', '{n} منٹ دیر', n=num(12)), s('ny.late_rush', 'Karahi · 3 more late tables on this floor', 'کڑاہی · اس فلور پر 3 اور میزیں دیر سے'), age=''),
                nyrow('bill', 'G4', s('ny.bill', 'Bill asked {n} min', 'بل مانگے {n} منٹ', n=num(11)), s('ny.bill_rush', 'Ask cash or card · Rs 4,180 cash', 'کیش یا کارڈ پوچھیں')),
                nyrow('ready', 'G11', s('ny.ready', 'Food ready · {n} dishes', 'کھانا تیار · {n} ڈشیں', n=num(2)), s('ny.ready_sub2', 'Seekh kabab, raita · at the pass', 'سیخ کباب، رائتہ · پاس پر'), btn=(s('ny.serve', 'Serve', 'پیش کریں'), 'ok')),
                nyrow('late', 'G2', s('ny.late', 'Late {n} min', '{n} منٹ دیر', n=num(9)), s('ny.late_rush2', 'Seekh kabab · grill is full', 'سیخ کباب · گرل بھری ہے')), rows[2]]
    if mode == 'offline':
        rows = [nyrow('late', 'F3', s('ny.late', 'Late {n} min', '{n} منٹ دیر', n=num(6)), s('ny.as_of', 'as of {t} — may have changed', '{t} تک — بدل چکا ہو سکتا ہے', t=tm('9:02 PM')))]
    sel = 'all'
    fbar = d.floors_bar(sel='all', dense=dense, counts=({'all': 40, 'Ground': 16, 'Family Hall': 12, 'Rooftop': 12} if mode == 'rush' else None), mine='all' if mode == 'rush' else 'mine', portrait=(kind == 'tp'))
    if kind == 'tl':
        side = d.needs_side(rows, counts, empty=(mode == 'empty'))
        body = f'<div class="dn-body">{mapc}{side}</div>'
        return d.page('Floor', head + f'<div class="dn-bannerrow">{ban}</div>' + fbar + body, 'tl')
    strip = '' if mode == 'empty' else d.needs_strip(rows, more=len(rows) - 2)
    if mode == 'empty':
        strip = f'<div class="dn-nys" style="align-items:center; gap:14px; color:var(--ink-muted); font-weight:700">{ico("check")}{s("ny.empty_t", "All your tables are fine", "آپ کی سب میزیں ٹھیک ہیں")}</div>'
    sec = None
    pb = d.pbar(sec=sec, mine='all' if mode == 'rush' else 'mine')
    if mode == 'offline':
        pb = d.pbar(primary=f'{ico("plus")}{s("f.seat", "Seat a table", "میز پر بٹھائیں")}', sec=f'<span class="tk-btn tk-btn--lg">{ico("clock")}{s("f.queue", "Waiting to send", "بھیجنے کا انتظار")} <span class="tk-chip tk-chip--warn num">1</span></span>')
    body = f'<div class="dn-body">{strip}{mapc}</div>'
    return d.page('Floor', head + f'<div class="dn-bannerrow">{ban}</div>' + fbar + body + pb, 'tp')


both('Floor', 'Floor', 'normal', 'Floor: your tables, the one number that matters, Needs you sorted')(lambda k: floor(k))
both('FloorRush', 'Floor', 'rush', 'Rush: 40 tables, 12 seated, 5 late, 3 bills — dense tiles, Everyone')(lambda k: floor(k, 'rush'))
both('FloorEmpty', 'Floor', 'empty', 'Start of service: every table free, Needs you empty state')(lambda k: floor(k, 'empty'))
both('FloorOffline', 'Floor', 'offline', 'Hub offline: floor as of 9:02, orders queue, money off')(lambda k: floor(k, 'offline'))


def floor_ur(k):
    d.L = 'ur'
    try:
        return floor(k)
    finally:
        pass


both('Floor', 'Floor', 'urdu', 'Floor in Urdu (RTL, codes / times / money LTR)', lang='ur')(floor_ur)


@one('FloorKiosk', 'kiosk', 'Floor', 'normal', 'Manager / cashier at the kiosk: every floor, late and waiting tables, payments coming')
def floor_kiosk():
    head = d.top(('tables', s('ctx.dine', 'Dine in', 'ڈائن اِن'), s('ctx.kiosk_sub', 'All floors · 20 tables · 13 seated', 'سب فلور · 20 میزیں · 13 پر لوگ')), kiosk=True, me='Imran', req=1, inbox=3, desk_count=4)
    g, f = floor_mine()
    for x in g + f:
        x.pop('me', None)
    g += [T('G6', 'eating', g=4, n=s('t.eating_n', '{n} min', '{n} منٹ', n=num(31)), who='Owais'), T('G7', 'clean'), T('G8', 'free', seats=2)]
    r = [T('R1', 'eating', g=6, n=s('t.eating_n', '{n} min', '{n} منٹ', n=num(18)), who='Owais'), T('R2', 'ordered', g=2, n=tm('9:18 PM'), nl=s('t.food', 'Food', 'کھانا'), who='Owais'),
         T('R3', 'ordered', g=4, late=1, n=s('t.min', '{n} min', '{n} منٹ', n=num(4)), nl=s('t.late', 'Late', 'دیر'), who='Owais'), T('R4', 'free', seats=4), T('R5', 'bill', g=3, n=s('t.min', '{n} min', '{n} منٹ', n=num(11)), nl=s('t.bill', 'Bill', 'بل'), who='Owais'), T('R6', 'free', seats=4)]
    mapc = '<div class="dn-map" style="display:grid; grid-template-columns:1fr 1fr; align-content:start; gap:18px 24px">' + zone('Ground', g) + zone('Family Hall', f) + zone('Rooftop', r) + '</div>'
    rows = [nyrow('late', 'F3', s('ny.late', 'Late {n} min', '{n} منٹ دیر', n=num(6)), s('ny.late_k', 'Bilal · mutton karahi due {t}', 'بلال · مٹن کڑاہی {t}', t=tm('8:58 PM'))),
            nyrow('late', 'R3', s('ny.late', 'Late {n} min', '{n} منٹ دیر', n=num(4)), s('ny.late_k2', 'Owais · handi due {t}', 'اویس · ہانڈی {t}', t=tm('9:00 PM'))),
            nyrow('bill', 'R5', s('ny.bill', 'Bill asked {n} min', 'بل مانگے {n} منٹ', n=num(11)), s('ny.bill_k', 'Owais · not at the counter yet', 'اویس · ابھی کاؤنٹر پر نہیں')),
            nyrow('ready', 'G2', s('ny.ready', 'Food ready · {n} dishes', 'کھانا تیار · {n} ڈشیں', n=num(3)), s('ny.ready_k', 'Bilal · at the pass {n} min', 'بلال · پاس پر {n} منٹ', n=num(2))),
            nyrow('wait', 'G1', s('ny.void_k', 'Void waiting for you', 'منسوخی آپ کی منظوری کی منتظر'), s('ny.void_k_sub', '1 seekh kabab · approve on your phone', '1 سیخ کباب · اپنے فون پر منظور کریں'))]
    side = d.needs_side(rows, {'free': 4, 'seated': 1, 'ordered': 4, 'eating': 4, 'bill': 3, 'clean': 1}, title=s('ny.floor', 'Floor now', 'فلور ابھی'), sub=s('ny.floor_sub', 'every order taker', 'سب آرڈر لینے والے'))
    return d.page('Floor kiosk', head + d.floors_bar('all', mine='all') + f'<div class="dn-body">{mapc}{side}</div>', 'kiosk')


# ================================================================== seat a party (no ghost tables)
def seat(kind, lang='en'):
    d.L = lang
    g, f = floor_mine(sel='G3')
    head = d.top(d.ctx_floor())
    mapc = f'<div class="dn-map">{zone("Ground", g)}{zone("Family Hall", f)}</div>'
    guests = ''.join(f'<button class="{"is-sel" if n == 6 else ""}">{n}</button>' for n in range(1, 13))
    body = (f'<p class="muted" style="margin:0;font-size:16px">{s("seat.q", "How many guests?", "کتنے مہمان؟")}</p><div class="dn-guests">{guests}</div>'
            + f'<div class="dn-lock" style="background:var(--warn-tint)">{ico("warn")}<div><b>{s("seat.big", "{g} guests · {n} seats · Use {t} instead", "{g} مہمان · {n} نشستیں · {t} استعمال کریں", g=num(6), n=num(4), t=num("F5"))}</b><small>{s("seat.big_sub", "A warning only — you can still seat here and send.", "صرف انتباہ — آپ پھر بھی یہیں بٹھا کر بھیج سکتے ہیں۔")}</small></div></div>'
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("seat.note", "Nothing is booked until you send or tap Seat now — leave and the table stays free.", "بھیجنے یا ‘ابھی بٹھائیں’ تک کچھ بُک نہیں ہوتا — واپس جائیں تو میز خالی رہے گی۔")}</div>')
    foot = (f'<span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("plus")}{s("seat.start", "Start order · 6 guests", "آرڈر شروع · 6 مہمان")}</span>'
            + f'<div class="tk-grid2"><span class="tk-btn tk-btn--lg">{ico("users")}{s("seat.only", "Seat now, order later", "ابھی بٹھائیں، آرڈر بعد میں")}</span><span class="tk-btn tk-btn--lg">{ico("move")}{s("seat.pick_f5", "Use F5 instead", "F5 استعمال کریں")}</span></div>')
    sh = (f'<div class="dn-sh__h">{code("G3", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("seat.title", "Seat at G3", "G3 پر بٹھائیں")}</b><small>{fl("Ground")} · {s("t.seats", "{n} seats", "{n} نشستیں", n=num(4))} · {s("st.free", "Free", "خالی")}</small></div><button class="tk-x">{ico("x")}</button></div>'
          f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>')
    if kind == 'tl':
        return d.page('Seat', head + d.floors_bar() + f'<div class="dn-body">{mapc}<section class="dn-sh dn-sh--side">{sh}</section></div>', 'tl')
    return d.page('Seat', head + d.floors_bar(portrait=True) + f'<div class="dn-body">{mapc}</div>' + d.scrim() + f'<section class="dn-sh dn-sh--bottom" style="height:64%">{sh}</section>', 'tp')


both('SeatParty', 'Seat + order', 'normal', 'Tap a free table → guests → Start order. Nothing booked until Send (no ghost tables). Party bigger than the seats: a warning at the guest count only (owner 3 Dec)')(lambda k: seat(k))


# ================================================================== order screen
MENU = [  # name, price, wait (min or 'now'), split
    ('Mutton karahi', None, 18, [('Half', 2400), ('Full', 4600)]),
    ('Chicken karahi', None, 16, [('Half', 1450), ('Full', 2700)]),
    ('Roghni naan', 80, 'now', None), ('Naan', 40, 'now', None), ('Raita', 120, 'now', None), ('Salad', 150, 'now', None),
    ('Soft drink', 150, 'now', None), ('Lassi', 250, 'now', None), ('Seekh kabab ×6', 1100, 12, None),
    ('Chicken tikka', 650, 14, None), ('Daal mash', 450, 6, None), ('Kheer', 250, 'now', None),
    ('Chai', 110, 'now', None), ('Gulab jamun', 200, 'now', None), ('Handi chicken', 1650, 22, None),
]


def mtile(name, price, wait, split, qty=None, hue=0):
    w = chip(s('m.now', 'Now', 'ابھی'), 'ok') if wait == 'now' else chip(s('m.min', '{n} min', '{n} منٹ', n=num(wait)), 'warn' if wait >= 20 else '')
    q = f'<span class="tk-qty num">{qty}</span>' if qty else ''
    sel = ' is-sel' if qty else ''
    if split:
        sp = ''.join(f'<button>{v}<small dir="ltr">Rs {p:,}</small></button>' for v, p in split)
        return f'<div class="tk-tile{sel}">{q}<div class="tk-tile__top"><span class="tk-ph" style="--ph1:#C77B3A;--ph2:#6B2A10"></span><div><div class="tk-tile__n">{name}</div><div class="tk-tile__s">{w}</div></div></div><div class="tk-split">{sp}</div></div>'
    return f'<div class="tk-tile{sel}">{q}<div class="tk-tile__top"><span class="tk-ph" style="--ph1:#E9C27A;--ph2:#9A5A1C"></span><div><div class="tk-tile__n">{name}</div></div></div><div class="tk-tile__b"><span class="tk-tile__p" dir="ltr">Rs {price:,}</span>{w}</div></div>'


def menu_col(kind, qtys=None, cat='Top now'):
    qtys = qtys or {}
    cats = [s('m.top_now', 'Top now', 'ابھی سب سے زیادہ'), 'Karahi', 'Tandoor', 'BBQ', s('m.drinks', 'Drinks', 'مشروبات'), 'Sides', 'Sweet']
    c = ''.join(f'<span class="tk-cat{" is-sel" if i == 0 else ""}">{x}</span>' for i, x in enumerate(cats[:6 if kind == 'tl' else 5]))
    n = 12 if kind == 'tl' else 15
    tiles = ''.join(mtile(nm_, p, w, sp, qtys.get(nm_)) for nm_, p, w, sp in MENU[:n])
    srch = f'<div class="tk-mtop"><div class="tk-search">{ico("search")}{s("m.search", "Type item — e.g. 4n for 4 naan", "آئٹم لکھیں — مثلاً 4n یعنی 4 نان")}</div></div>'
    pin = f'<div class="tk-pinned">{ico("star", "ico ico--sm")}{s("m.pinned", "Most ordered at dinner", "رات کے کھانے پر سب سے زیادہ")}</div>'
    return f'<section class="tk-mid">{srch}<div class="tk-cats">{c}</div>{pin}<div class="tk-grid">{tiles}</div></section>'


def cline(q, name, price, sub='', eta=None, sel=False, qchips=False, after=False, sugg=None):
    e = ''
    if eta == 'now':
        e = f'<span class="tk-eta tk-eta--now">{ico("check")}{s("c.now", "now", "ابھی")}</span>'
    elif eta:
        e = f'<span class="tk-eta">{ico("clock")}{tm(eta)}</span>'
    st = f'<span class="tk-step tk-step--sm" dir="ltr"><button>{ico("minus")}</button><b>{q}</b><button>{ico("plus")}</button></span>'
    extra = ''
    if after:
        extra = f'<span class="dn-after">{ico("flatbread", "ico ico--sm")}{s("c.after", "after karahi · you send it", "کڑاہی کے بعد · آپ بھیجیں گے")}</span>'
    qc = ''
    if qchips:
        qc = '<div class="tk-qchips">' + ''.join(f'<button class="num">×{n}</button>' for n in (2, 4, 6, 8)) + f'<button>{ico("flatbread", "ico ico--sm")}{s("c.after_btn", "After karahi", "کڑاہی کے بعد")}</button></div>'
    sg = ''
    if sugg:
        sg = f'<div class="tk-addon-sugg"><button>{ico("plus", "ico ico--sm")}{sugg}</button></div>'
    return (f'<div class="tk-line{" is-sel" if sel else ""}">{st}<div><div class="tk-line__n">{name}</div>' + (f'<div class="tk-line__s">{sub}</div>' if sub else '') + f'{extra}</div>'
            f'<div class="tk-line__r">{money(price)}{e}</div>{qc}{sg}</div>')


def cart_col(c='G5', state='new', kind='tl'):
    """state: new | naan | sent_err"""
    grp_now = f'<div class="tk-grp">{ico("check", "ico ico--sm")}{s("c.grp_now", "Now · from the counter", "ابھی · کاؤنٹر سے")}</div>'
    grp_food = f'<div class="tk-grp">{ico("flame", "ico ico--sm")}{s("c.grp_food", "Food together", "کھانا ایک ساتھ")}<span class="time" dir="ltr">8:27 PM</span></div>'
    grp_after = f'<div class="tk-grp" style="color:var(--warn)">{ico("flatbread", "ico ico--sm")}{s("c.grp_after", "After karahi · hot", "کڑاہی کے بعد · گرم")}<span class="time" dir="ltr">~8:29 PM</span></div>'
    if state == 'naan':
        lines = (grp_now + cline(6, 'Soft drink', 900, eta='now') + cline(2, 'Raita', 240, eta='now')
                 + grp_food + cline(1, 'Mutton karahi', 4600, 'Full', eta='8:27 PM')
                 + grp_after + cline(6, 'Roghni naan', 480, eta=None, sel=True, qchips=True, after=True))
    else:
        lines = (grp_now + cline(6, 'Soft drink', 900, eta='now') + cline(2, 'Raita', 240, eta='now')
                 + grp_food + cline(1, 'Mutton karahi', 4600, 'Full', eta='8:27 PM', sugg=s('c.sugg', 'Full karahi usually: 6 naan', 'پوری کڑاہی کے ساتھ عموماً: 6 نان'))
                 + cline(6, 'Roghni naan', 480, eta='8:27 PM', sel=True, qchips=True))
    head = (f'<div class="tk-cust" style="flex-direction:row; align-items:center; gap:12px">{code(c, "dn-code")}<div class="grow"><b style="font-size:18px">'
            + s('c.for', 'Order for {c} · {g} guests', '{c} کا آرڈر · {g} مہمان', c=num(c), g=num(6)) + f'</b><small class="muted" style="display:block;font-size:15px">{s("c.first", "1st order · nothing sent yet", "پہلا آرڈر · ابھی کچھ نہیں گیا")}</small></div>'
            + f'<span class="tk-btn">{ico("note")}{s("c.note", "Note", "نوٹ")}</span></div>')
    ask = (f'<div class="dn-ask"><b>{s("c.ask", "Drinks first?", "پہلے مشروبات؟")}</b><div class="tk-pick"><button class="is-sel">{s("c.ask_now", "Drinks now, food {t}", "مشروبات ابھی، کھانا {t}", t=tm("8:27 PM"))}</button>'
           f'<button>{s("c.ask_all", "All together {t}", "سب ایک ساتھ {t}", t=tm("8:27 PM"))}</button></div></div>')
    rb = (f'<div class="tk-readyby"><span class="tk-readyby__ic">{ico("clock")}</span><div class="tk-readyby__t"><small>{s("c.together", "Food together at · tell the table", "کھانا ایک ساتھ · میز کو بتائیں")}</small>'
          f'<b dir="ltr">8:27 PM</b><span class="sub">{s("c.reason", "Mutton karahi sets the time · 18 min", "مٹن کڑاہی سے وقت طے · 18 منٹ")}</span></div></div>')
    total = 6220
    if state == 'naan':
        rb = rb.replace('8:27 PM</b>', '8:27 PM</b><span class="sub" style="color:var(--warn)">' + s('c.naan_note', 'Naan: you tap Send naan when the karahi is ready', 'نان: کڑاہی تیار ہو تو ‘نان بھیجیں’ دبائیں') + '</span>')
    tot = f'<div class="tk-total"><span>{s("c.items", "{n} items", "{n} آئٹم", n=num(15))}</span>{money(total)}</div>'
    send = f'<span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("send")}{s("c.send_to", "Send to {c}", "{c} کو بھیجیں", c=num(c))}</span>'
    foot = f'<div class="tk-foot">{ask}{rb}{tot}{send}</div>'
    return f'<aside class="tk-cart">{head}<div class="tk-lines">{lines}</div>{foot}</aside>'


def order(kind, state='new', lang='en'):
    d.L = lang
    head = d.top(d.ctx_table('G5', 'Ground', 6), back=d.back_floor())
    q = {'Mutton karahi': 1, 'Roghni naan': 6, 'Raita': 2, 'Soft drink': 6}
    if kind == 'tl':
        return d.page('Order', head + f'<div class="tk-body">{menu_col(kind, q)}{cart_col("G5", state, kind)}</div>', 'tl')
    # portrait: menu full, a bottom summary (thumb zone) with Cart and Send
    psum = (f'<div class="dn-psum"><div class="dn-psum__m"><b>{money(6220)} · {s("c.items", "{n} items", "{n} آئٹم", n=num(15))}</b><small>{ico("clock", "ico ico--sm")} {s("c.food_at", "Food together {t}", "کھانا ایک ساتھ {t}", t=tm("8:27 PM"))}</small></div>'
            f'<span class="tk-btn tk-btn--lg">{ico("list")}{s("c.cart", "Cart", "کارٹ")} <span class="tk-chip num">4</span></span><span class="tk-btn tk-btn--primary tk-btn--xl">{ico("send")}{s("c.send_to", "Send to {c}", "{c} کو بھیجیں", c=num("G5"))}</span></div>')
    return d.page('Order', head + f'<div class="tk-body" style="flex-direction:column">{menu_col(kind, q)}</div>' + psum, 'tp')


both('OrderNew', 'Order', 'normal', 'Dine-in order: table in the bar, Food together 8:27 PM, ×chips, Drinks first?, Send to G5')(lambda k: order(k))


@one('OrderCart', 'tp', 'Order', 'normal', 'Portrait: the cart as a bottom sheet over the menu, Send in the thumb zone')
def order_cart_p():
    head = d.top(d.ctx_table('G5', 'Ground', 6), back=d.back_floor())
    cart = cart_col('G5', 'new', 'tp').replace('<aside class="tk-cart">', '<aside class="tk-cart" style="position:absolute; z-index:30; inset-inline:0; bottom:0; width:auto; height:82%; border-radius:26px 26px 0 0; box-shadow:var(--shadow-pop)">')
    return d.page('Cart', head + f'<div class="tk-body" style="flex-direction:column">{menu_col("tp", {"Mutton karahi": 1, "Roghni naan": 6, "Raita": 2, "Soft drink": 6})}</div>' + d.scrim() + cart, 'tp')


@one('OrderNaanAfter', 'tl', 'Order', 'normal', 'Naan in waves (manual for the pilot): "After karahi" on the line → held, you send it')
def order_naan():
    return order('tl', 'naan')


@one('OrderNaanAfter', 'tp', 'Order', 'normal', 'Naan in waves, portrait cart')
def order_naan_p():
    head = d.top(d.ctx_table('G5', 'Ground', 6), back=d.back_floor())
    cart = cart_col('G5', 'naan', 'tp').replace('<aside class="tk-cart">', '<aside class="tk-cart" style="position:absolute; z-index:30; inset-inline:0; bottom:0; width:auto; height:86%; border-radius:26px 26px 0 0; box-shadow:var(--shadow-pop)">')
    return d.page('Cart', head + f'<div class="tk-body" style="flex-direction:column">{menu_col("tp")}</div>' + d.scrim() + cart, 'tp')


def leave(kind):
    head = d.top(d.ctx_table('G5', 'Ground', 6), back=d.back_floor())
    base = (f'<div class="tk-body">{menu_col(kind)}{cart_col("G5", "new", kind)}</div>' if kind == 'tl' else f'<div class="tk-body" style="flex-direction:column">{menu_col(kind)}</div>')
    body = d.dlg(s('l.title', '{c}’s order isn’t sent', '{c} کا آرڈر نہیں گیا', c=num('G5')), s('l.body', '{n} items · {m}. The table isn’t booked until you send.', '{n} آئٹم · {m}۔ بھیجنے تک میز بُک نہیں۔', n=num(15), m=money(6220)), '',
                 btn(s('l.stay', 'Stay here', 'یہیں رہیں'), '', None, 'lg') + btn(s('l.hold', 'Keep it for {c}', '{c} کیلئے رکھیں', c=num('G5')), 'primary', 'hold', 'lg'), width=640 if kind == 'tl' else 680)
    body += f'<div style="position:absolute; z-index:31; left:50%; transform:translateX(-50%); top:{"62%" if kind == "tl" else "58%"}"><span class="tk-btn tk-btn--quiet tk-btn--lg">{ico("trash")}{s("l.discard", "Throw it away", "ختم کریں")}</span></div>'
    return d.page('Leave', head + base + d.scrim() + body, kind)


both('LeaveGuard', 'Order', 'normal', 'Leaving with an unsent cart (any exit: tab, map, Needs you row, lock): Keep it for G5 / Stay')(leave)


@one('OrderNew', 'tp', 'Order', 'urdu', 'Order screen in Urdu: RTL, item names English (owner data), numbers LTR', lang='ur')
def order_ur():
    return order('tp', lang='ur')


@one('OrderRefused', 'tl', 'Order', 'error', 'Send refused: the table changed (moved / given away while ordering). The cart is kept as held; “Send it to Owais” only with take-order-anywhere (not shown)')
def order_refused():
    head = d.top(d.ctx_table('G5', 'Ground', 6), back=d.back_floor())
    base = f'<div class="tk-body">{menu_col("tl")}{cart_col("G5", "new", "tl")}</div>'
    body = d.dlg(s('err.moved_t', 'G5 was given to Owais', 'G5 اویس کو دے دی گئی'), s('err.moved_p', 'Imran gave this table to Owais at {t}. Nothing was sent. Your 15 items are kept on this tablet.', 'عمران نے {t} پر یہ میز اویس کو دے دی۔ کچھ نہیں گیا۔ آپ کے 15 آئٹم اس ٹیبلٹ پر محفوظ ہیں۔', t=tm('9:03 PM')), '',
                 btn(s('err.keep', 'Keep as held', 'رُکا ہوا رکھیں'), 'primary', 'hold', 'lg')
                 # owner 3 Dec ruling 7: "Send it to Owais" only with take-order-anywhere (02a §8); the frame shows the default taker (no grant)
                 + f'<small class="muted" style="display:block;margin-top:8px;font-size:14px">{s("err.no_grant", "Only a manager can send to someone else’s table.", "کسی اور کی میز پر صرف مینیجر بھیج سکتا ہے۔")}</small>')
    return d.page('Refused', head + base + d.scrim() + body, 'tl')


# ================================================================== table sheet
def map_bg(kind, sel):
    g, f = floor_mine(sel=sel)
    return f'<div class="dn-map">{zone("Ground", g)}{zone("Family Hall", f)}</div>'


def sheet_frame(kind, c, inner, sel=None, top_ctx=None, height='80%', lang='en', live='on', ban='', over=''):
    head = d.top(top_ctx or d.ctx_floor(), live=live)
    mp = map_bg(kind, sel or c)
    if kind == 'tl':
        return d.page('Sheet', head + f'<div class="dn-bannerrow">{ban}</div>' + d.floors_bar() + f'<div class="dn-body">{mp}<section class="dn-sh dn-sh--side">{inner}</section></div>{over}', 'tl')
    return d.page('Sheet', head + f'<div class="dn-bannerrow">{ban}</div>' + d.floors_bar(portrait=True) + f'<div class="dn-body">{mp}</div>' + d.scrim() + f'<section class="dn-sh dn-sh--bottom" style="height:{height}">{inner}</section>{over}', 'tp')


def sh_cooking():
    body = (d.prom('ok', s('p.together', 'Food together at', 'کھانا ایک ساتھ'), tm('9:12 PM'), s('p.in', 'in {n} min · on time', '{n} منٹ میں · وقت پر', n=num(8)))
            + '<div class="dn-rd">' + d.ord_head(1, '8:41 PM', 'Bilal', d.stage('served', '')) + d.ln(4, 'Soft drink', d.stage('served')) + '</div>'
            + '<div class="dn-rd">' + d.ord_head(2, '8:54 PM', 'Bilal', tm('9:12 PM')) + d.ln(1, 'Chicken karahi · Full', d.stage('cook')) + d.ln(1, 'Daal mash', d.stage('ready')) + d.ln(4, 'Naan', d.stage('cook')) + '</div>'
            + f'<div class="dn-tot"><span>{s("sh.total", "Bill so far", "اب تک بل")}</span>{money(4210)}</div>')
    foot = d.slots(serve=('on', s('sl.serve_n', '1 ready', '1 تیار')))
    return d.sheet_head('G1', 'Ground', 4, 'Bilal', ('8:39 PM', 25), chip(d.st_word('ordered'), 'info', 'flame')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


both('SheetCooking', 'Table', 'normal', 'Table sheet: promise on top, orders with stages, 4 fixed slots (Add · Serve · Bill · More)')(lambda k: sheet_frame(k, 'G1', sh_cooking()))


def sh_ready():
    body = (d.prom('ready', s('p.ready', 'Food ready at the pass', 'کھانا پاس پر تیار'), s('p.ready_n', '{n} dishes · {m} min', '{n} ڈشیں · {m} منٹ', n=num(3), m=num(1)), s('p.ready_who', 'Take it now, or let Owais (free) take it', 'ابھی لے جائیں، یا اویس (فارغ) لے جائے'))
            + '<div class="dn-rd">' + d.ord_head(1, '8:47 PM', 'Bilal', chip(s('rd.ready', '3 ready', '3 تیار'), 'solid-ok', 'serve'))
            + d.ln(1, 'Chicken tikka', d.stage('ready')) + d.ln(2, 'Roghni naan', d.stage('ready')) + d.ln(2, 'Lassi', d.stage('served', f' · {nm("Owais")}')) + '</div>')
    foot = (f'<span class="tk-btn tk-btn--ok tk-btn--xl tk-btn--block">{ico("serve")}{s("sv.serve_all", "Served all 3 to G2", "تینوں G2 کو دے دیے")}</span>' + d.slots(serve=('on', s('sl.serve_n3', '3 ready', '3 تیار'))))
    return d.sheet_head('G2', 'Ground', 2, 'Bilal', ('8:45 PM', 19), chip(s('st.ready', 'Food ready', 'کھانا تیار'), 'solid-ok', 'serve')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


both('SheetReady', 'Serve', 'normal', 'Food ready → one tap "Served all 3 to G2"; who served each line is kept')(lambda k: sheet_frame(k, 'G2', sh_ready()))


def sh_late():
    body = (d.prom('late', s('p.late', 'Late — was due {t}', 'دیر — {t} تک آنا تھا', t=tm('8:58 PM')), s('p.late_n', '{n} min late', '{n} منٹ دیر', n=num(6)), s('p.late_sub', 'Kitchen now says {t}. Tell the table.', 'کچن اب کہتا ہے {t}۔ گاہک کو بتائیں۔', t=tm('9:10 PM')))
            + '<div class="dn-rd">' + d.ord_head(1, '8:31 PM', 'Bilal', d.stage('late', '6')) + d.ln(1, 'Mutton karahi · Full', d.stage('cook')) + d.ln(1, 'Salad', d.stage('ready')) + d.ln(6, 'Roghni naan', d.stage('hold')) + '</div>'
            + f'<div class="tk-grid2"><span class="tk-btn tk-btn--lg">{ico("bolt")}{s("lt.hurry", "Hurry the kitchen", "کچن کو جلدی")}</span><span class="tk-btn tk-btn--lg">{ico("serve")}{s("lt.send_ready", "Send what’s ready (salad)", "جو تیار ہے بھیجیں (سلاد)")}</span></div>')
    foot = d.slots(serve=('on', s('sl.serve_n', '1 ready', '1 تیار')))
    return d.sheet_head('F3', 'Family Hall', 5, 'Bilal', ('8:29 PM', 35), chip(s('st.late', 'Late', 'دیر'), 'danger', 'clock')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


both('SheetLate', 'Table', 'normal', 'A late table: how late, the new time to say, Hurry / Send what’s ready')(lambda k: sheet_frame(k, 'F3', sh_late()))


def sh_naan():
    body = (d.prom('ok', s('p.karahi', 'Karahi lands', 'کڑاہی آئے گی'), tm('9:12 PM'), s('p.naan_now', 'Naan takes 3 min — send it now and it comes hot with the karahi', 'نان میں 3 منٹ — ابھی بھیجیں تو کڑاہی کے ساتھ گرم آئے گا'))
            + '<div class="dn-rd">' + d.ord_head(1, '8:52 PM', 'Bilal', tm('9:12 PM')) + d.ln(1, 'Chicken karahi · Full', d.stage('cook')) + d.ln(2, 'Raita', d.stage('served')) + '</div>'
            # held rounds (02b v1.0.38 S6b): the naan is its OWN round, sent in the same Send with hold: true; "Send naan" = SendHeldOrder
            + '<div class="dn-rd">' + d.ord_head(2, '8:52 PM', 'Bilal', d.stage('hold')) + d.ln(8, 'Roghni naan', f'<span class="tk-btn tk-btn--primary">{ico("flatbread")}{s("nn.send", "Send naan", "نان بھیجیں")}</span>', 'dn-ln--hold', s('nn.held', 'held — after karahi', 'رُکا ہوا — کڑاہی کے بعد')) + '</div>')
    foot = d.slots()
    return d.sheet_head('F1 + F2', 'Family Hall', 9, 'Bilal', ('8:40 PM', 24), chip(s('t.naan_wait', 'Naan waiting', 'نان رُکے ہیں'), 'warn', 'flatbread')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


both('SheetNaan', 'Serve', 'normal', 'Naan as its own held round (S6b), chip “Held · after karahi”, button “Send naan” (SendHeldOrder) when the karahi is ~3 min away (manual pilot)')(lambda k: sheet_frame(k, 'F1 + F2', sh_naan()))


def quick(kind):
    rows = [('Roghni naan', 'Rs 80 · 8 on this table', 4), ('Soft drink', 'Rs 150 · 6 on this table', 2), ('Chai', 'Rs 110', None), ('Raita', 'Rs 120 · 2 on this table', None), ('Kheer', 'Rs 250 · dessert time', None)]
    r = ''
    for n_, sub, q in rows:
        qx = ''.join(f'<button class="{"is-sel" if q == x else ""} num">×{x}</button>' for x in (1, 2, 4))
        r += f'<div class="dn-qar{" is-sel" if q else ""}"><div class="dn-qar__n"><b>{n_}</b><small>{sub}</small></div><div class="dn-qx">{qx}</div></div>'
    body = (f'<p class="muted" style="margin:0;font-size:16px">{s("qa.lead", "What this table orders, and what goes with it now", "یہ میز کیا منگواتی ہے، اور ابھی کیا ساتھ جاتا ہے")}</p><div class="dn-qa">{r}</div>'
            + f'<span class="tk-btn tk-btn--lg tk-btn--block">{ico("list")}{s("qa.menu", "Full menu", "پورا مینو")}</span>')
    foot = (f'<div class="tk-total"><span>{s("qa.sum", "4 naan + 2 drinks · naan {t}", "4 نان + 2 مشروبات · نان {t}", t=tm("9:09 PM"))}</span>{money(620)}</div>'
            + f'<span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("send")}{s("qa.send", "Send to {c} · 2nd order", "{c} کو بھیجیں · دوسرا آرڈر", c=num("G1"))}</span>')
    inner = (f'<div class="dn-sh__h">{code("G1", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("qa.title", "Add to G1 — aur?", "G1 میں اضافہ — اور؟")}</b><small>{fl("Ground")} · {s("qa.sub", "4 guests · bill not asked", "4 مہمان · بل نہیں مانگا")}</small></div><button class="tk-x">{ico("x")}</button></div>'
             f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>')
    return sheet_frame(kind, 'G1', inner, height='76%')


both('QuickAdd', 'Order', 'normal', '“Aur 4 naan, 2 drinks” from the floor: this table’s items with ×1 ×2 ×4 → Send (4 taps)')(quick)


def sh_bill():
    """Pilot (owner + lead 3 Dec 2026): the Bill slot only ASKS (R7-4: an ask never prints). Paper is a separate
    "Print check bill" tap that prints at the counter / floor bill printer (05 PrintCheckBill). The guest pays at the counter;
    collect and carry (CollectCash / Card / Split, DeskCarry, ChangeBack) is post-pilot."""
    # ⚠️ DN-G20 (02a v1.1.15 §3.13 DN-19c, owner Option 1): drawn the moment after the one-tap ask — the 5 s "Bill asked
    # for G4 · Undo" toast; RequestBill goes when the 5 s end (at once if the sheet closes); only Undo drops it
    body = (d.prom('info', s('p.bill', 'Bill asked {t} · the counter has it', 'بل {t} پر مانگا · کاؤنٹر کے پاس ہے', t=tm('9:04 PM')), s('p.bill_n', 'waiting {n} min', '{n} منٹ سے انتظار', n=num(0)), s('p.bill_sub', 'Nothing printed. Ask: cash or card? The totals differ.', 'کچھ پرنٹ نہیں ہوا۔ پوچھیں: کیش یا کارڈ؟ کیش اور کارڈ کی رقم الگ ہے۔'))
            + f'<div class="dn-meth" style="grid-template-columns:1fr 1fr"><button>{s("pm.cash", "Cash", "کیش")}{money(6624)}<small>{s("pm.tax16", "tax 16%", "ٹیکس 16%")}</small></button><button>{s("pm.card", "Card", "کارڈ")}{money(5996, dec=False)}<small>{s("pm.tax5", "tax 5%", "ٹیکس 5%")}</small></button></div>'
            + f'<div class="dn-carry">{ico("walk", "ico ico--lg")}<div><b>{s("bl.counter", "Pay at the counter", "ادائیگی کاؤنٹر پر")}</b><small>{s("bl.counter_sub", "Sana has G4 at the top of her queue. Cash {m} · card {c}.", "ثنا کی فہرست میں G4 سب سے اوپر ہے۔ کیش {m} · کارڈ {c}۔", m=money(6624), c=money(5996, dec=False))}</small></div></div>'
            + '<div class="dn-rd">' + d.ord_head(1, '8:12 PM', 'Bilal', d.stage('served')) + d.ln(1, 'Mutton karahi · Full', money(4600)) + d.ln(8, 'Roghni naan', money(640)) + d.ln(6, 'Soft drink', money(900)) + '</div>'
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("bl.asked_again", "Asked again? Nothing to send — the counter already has it.", "دوبارہ؟ کچھ بھیجنا نہیں — کاؤنٹر کے پاس پہلے سے ہے۔")}</div>')
    foot = (f'<span class="tk-btn tk-btn--lg tk-btn--block">{ico("print")}{s("bl.print", "Print check bill", "چیک بل پرنٹ کریں")}<small style="font-weight:600;margin-inline-start:8px">{s("bl.print_where", "at the counter printer", "کاؤنٹر پرنٹر پر")}</small></span>'
            + d.slots(bill=('on', s('sl.bill_asked', 'asked · {n} min', 'مانگا · {n} منٹ', n=num(0)))))
    return d.sheet_head('G4', 'Ground', 6, 'Bilal', ('8:02 PM', 62), chip(d.st_word('bill'), 'danger', 'bill')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


def bill_undo_toast(kind):
    # the toast sits over the sheet, above its foot (Print check bill + slots), so neither is covered
    pos = 'right:16px; width:528px;' if kind == 'tl' else 'left:50%; transform:translateX(-50%); width:min(92%,720px);'
    return d.toast(s('bl.asked_toast', 'Bill asked for {c}', '{c} کا بل مانگا', c='<span dir="ltr">G4</span>'), 'ok', s('bl.undo', 'Undo', 'واپس'),
                   style='bottom:196px; ' + pos)


both('SheetBill', 'Bill + pay', 'normal', 'Bill asked (one tap, never prints, R7-4) with the 5 s Undo toast (DN-G20, 02a v1.1.15 DN-19c): age, cash vs card totals, Pay at the counter; separate Print check bill at the counter printer')(lambda k: sheet_frame(k, 'G4', sh_bill(), over=bill_undo_toast(k)))


def collect(kind, mode='cash'):
    if mode == 'cash':
        meth = f'<div class="dn-meth"><button class="is-sel">{s("pm.cash", "Cash", "کیش")}{money(6624)}</button><button>{s("pm.card", "Card", "کارڈ")}{money(5996)}</button><button>{ico("split")}{s("pm.split", "Split", "تقسیم")}<small>{s("pm.split_sub", "2–6 people", "2–6 لوگ")}</small></button></div>'
        gave = f'<p class="muted" style="margin:0;font-weight:700">{s("cl.gave", "Guest gave", "مہمان نے دیے")}</p><div class="tk-notes" style="padding:0"><button>{s("cl.exact", "Exact", "پورے")}<small dir="ltr">6,624</small></button><button dir="ltr">7,000</button><button class="is-sel" dir="ltr">10,000</button><button>{s("cl.other", "Other", "دیگر")}</button></div>'
        carry = f'<div class="dn-carry">{ico("walk", "ico ico--lg")}<div><b>{s("cl.take", "Take {m} to the counter", "{m} کاؤنٹر پر لے جائیں", m=money(10000))}</b><small>{s("cl.take_sub", "Sana sees it coming with the amount; change comes back to you here.", "ثنا کو رقم سمیت اطلاع جائے گی؛ بقایا یہاں آپ کو دکھے گا۔")}</small></div></div>'
        body = meth + gave + carry
        go = s('cl.go', 'Taking {m} cash to the counter', '{m} کیش کاؤنٹر پر لے جا رہا ہوں', m=money(10000))
    elif mode == 'card':
        meth = f'<div class="dn-meth"><button>{s("pm.cash", "Cash", "کیش")}{money(6624)}</button><button class="is-sel">{s("pm.card", "Card", "کارڈ")}{money(5996)}</button><button>{ico("split")}{s("pm.split", "Split", "تقسیم")}<small>{s("pm.split_sub", "2–6 people", "2–6 لوگ")}</small></button></div>'
        carry = f'<div class="dn-carry">{ico("card", "ico ico--lg")}<div><b>{s("cl.card", "Take the card to a counter machine", "کارڈ کاؤنٹر مشین پر لے جائیں")}</b><small>{s("cl.card_sub", "Say {m} — card total. Bring back the card and the slip.", "{m} بتائیں — کارڈ کی رقم۔ کارڈ اور سلپ واپس لائیں۔", m=money(5996))}</small></div></div>'
        body = meth + carry
        go = s('cl.go_card', 'Taking the card to the counter', 'کارڈ کاؤنٹر پر لے جا رہا ہوں')
    else:  # split plan
        meth = f'<div class="dn-meth"><button>{s("pm.cash", "Cash", "کیش")}{money(6624)}</button><button>{s("pm.card", "Card", "کارڈ")}{money(5996)}</button><button class="is-sel">{ico("split")}{s("pm.split", "Split", "تقسیم")}<small>{s("pm.split3", "3 people", "3 لوگ")}</small></button></div>'
        eq = '<div class="tk-pick">' + ''.join(f'<button class="{"is-sel" if n == 3 else ""} num">{n}</button>' for n in range(2, 7)) + f'<button>{s("sp.items", "By items", "آئٹم کے حساب سے")}</button></div>'
        ppl = ''
        for i, (m, amt) in enumerate([('cash', 2208), ('card', 1999), ('cash', 2208)], 1):
            pk = f'<div class="tk-pick"><button class="{"is-sel" if m == "cash" else ""}">{s("pm.cash", "Cash", "کیش")}</button><button class="{"is-sel" if m == "card" else ""}">{s("pm.card", "Card", "کارڈ")}</button></div>'
            ppl += f'<div class="dn-person"><b>{s("sp.person", "Person {n}", "فرد {n}", n=num(i))}</b>{pk}{money(amt)}</div>'
        body = meth + eq + ppl + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("sp.hub", "Amounts from the hub; the last person takes the rounding.", "رقم ہب سے؛ آخری فرد راؤنڈنگ لیتا ہے۔")}</div>'
        go = s('cl.go_split', 'Taking 2 cash + 1 card to the counter', '2 کیش + 1 کارڈ کاؤنٹر پر لے جا رہا ہوں')
    foot = f'<span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("walk")}{go}</span>'
    inner = (f'<div class="dn-sh__h">{code("G4", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("cl.title", "G4 is paying", "G4 ادائیگی")}</b><small>{s("cl.sub", "6 guests · bill {m} cash / {c} card", "6 مہمان · بل {m} کیش / {c} کارڈ", m=money(6624), c=money(5996))}</small></div><button class="tk-x">{ico("x")}</button></div>'
             f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>')
    return sheet_frame(kind, 'G4', inner, height='78%')


both('CollectCash', 'Post-pilot · collect and carry', 'post-pilot', 'POST-PILOT · Collect and carry · cash: method first (own total), notes, "Take Rs 10,000 to the counter"')(lambda k: collect(k, 'cash'))
one('CollectCard', 'tl', 'Post-pilot · collect and carry', 'post-pilot', 'POST-PILOT · Collect and carry · card: the card total to say, take the card to a counter machine')(lambda: collect('tl', 'card'))
one('CollectSplit', 'tp', 'Post-pilot · collect and carry', 'post-pilot', 'POST-PILOT · Split planned at the table: 3 people, method each, the desk gets the plan')(lambda: collect('tp', 'split'))


def change_back(kind):
    body = (f'<div class="dn-back"><small>{s("cb.paid", "G4 paid at the counter · Sana · {t}", "G4 کاؤنٹر پر ادا · ثنا · {t}", t=tm("9:07 PM"))}</small>'
            f'<span style="font-size:22px;font-weight:800">{s("cb.take", "Take back to the table", "میز پر واپس لے جائیں")}</span>{money(3376)}'
            f'<div class="dn-notes"><span dir="ltr">1,000 × 3</span><span dir="ltr">100 × 3</span><span dir="ltr">50 × 1</span><span dir="ltr">20 × 1</span><span dir="ltr">5 × 1</span><span dir="ltr">1 × 1</span></div></div>'
            + f'<div class="tk-facts"><div class="tk-fact"><small>{s("cb.gave", "Guest gave", "مہمان نے دیے")}</small><b>{money(10000)}</b></div><div class="tk-fact"><small>{s("cb.bill", "Bill · cash", "بل · کیش")}</small><b>{money(6624)}</b></div><div class="tk-fact tk-fact--paid"><small>{s("cb.receipt", "Receipt", "رسید")}</small><b style="font-size:18px">{s("cb.printed", "Printed", "پرنٹ")}</b></div></div>')
    foot = f'<span class="tk-btn tk-btn--ok tk-btn--xl tk-btn--block">{ico("check")}{s("cb.done", "Change given to G4", "G4 کو بقایا دے دیا")}</span>'
    inner = (f'<div class="dn-sh__h">{code("G4", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("cb.title", "Change for G4", "G4 کا بقایا")}</b><small>{s("cb.sub", "from the counter · amount from the hub", "کاؤنٹر سے · رقم ہب سے")}</small></div></div>'
             f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>')
    return sheet_frame(kind, 'G4', inner, height='70%')


both('ChangeBack', 'Post-pilot · collect and carry', 'post-pilot', 'POST-PILOT · Paid at the counter → the tablet shows the change to take back, in notes')(change_back)


@one('DeskCarry', 'kiosk', 'Post-pilot · collect and carry', 'post-pilot', 'POST-PILOT · Cash desk (05-DESK as designed): the row says what is coming — "Bilal bringing Rs 10,000 cash", gave pre-filled')
def desk_carry():
    import desk_core as c
    c.L = d.L
    b = dict(c.B['T7']); b.update(id='G4', n='G4', who='Bilal', age=6)
    others = [x for x in c.ORDER if x != 'T7']
    ch = c.chip(s('dk.carry', 'Bilal bringing {m} cash', 'بلال {m} کیش لا رہے ہیں', m=c.rs(10000)), 'info', 'cash')
    body = c.sec('clock', c.t('desk.g.asked'), 8, 'danger') + c.row(b, sel=True, extra_chip=ch) + ''.join(c.row(c.B[k]) for k in others[:6])
    rail = c.rail(body=body)
    head = c.top('cashier', req=1)
    bill = c.bill_col(dict(b, id='G4'), method='cash')
    pay = c.pay_cash(due=6624, gave=10000, sel=10000)
    note = d.sticky('02a-DINE: the order taker’s “Guest is paying” sets a hint on the bill (method + Rs given). The desk opens with Cash picked and Customer gave = 10,000. Nothing is booked until Sana taps Paid (GAPS DN-G6).', 'bottom:96px; left:600px')
    html = c.page('Desk carry', head + f'<main class="dk-body">{rail}{bill}{pay}</main>' + note, 'kiosk')
    return html.replace('2:04 PM', '9:04 PM').replace('1:55 PM', '8:58 PM').replace('12:45 PM', '6:30 PM')


def sh_locked():
    body = (f'<div class="dn-lock">{ico("lock", "ico ico--lg")}<div><b>{s("lk.t", "Owais is taking an order here", "اویس یہاں آرڈر لے رہے ہیں")}</b><small>{s("lk.s", "on Tablet 2 · since {t}. You can look, serve and ask for the bill.", "ٹیبلٹ 2 پر · {t} سے۔ آپ دیکھ، پیش اور بل مانگ سکتے ہیں۔", t=tm("9:01 PM"))}</small></div></div>'
            + '<div class="dn-rd">' + d.ord_head(1, '8:50 PM', 'Owais', d.stage('cook')) + d.ln(1, 'Handi chicken', d.stage('cook')) + d.ln(4, 'Naan', d.stage('cook')) + '</div>')
    foot = d.slots(add='add', serve=('off', s('sl.serve_none', 'nothing ready', 'کچھ تیار نہیں'))).replace(f'{s("sl.add_sub", "aur 4 naan…", "اور 4 نان…")}', s('sl.add_locked', 'Owais is ordering', 'اویس آرڈر لے رہے ہیں')).replace('<button class="dn-slot ">', '<button class="dn-slot " aria-disabled="true">', 1)
    return d.sheet_head('F6', 'Family Hall', 3, 'Owais', ('8:48 PM', 16), chip(s('lk.chip', 'Owais ordering', 'اویس آرڈر لے رہے ہیں'), 'warn', 'lock')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


both('SheetLocked', 'Table', 'locked', 'Someone else’s table, locked by their device: same 4 slots, Add greyed with the reason')(lambda k: sheet_frame(k, 'F5', sh_locked()))


def sh_approval():
    body = (f'<div class="dn-wait"><span class="dn-wait__ring">{ico("phone")}</span><div><b>{s("ap.t", "Waiting for Imran · void 1 seekh kabab", "عمران کا انتظار · 1 سیخ کباب منسوخ")}</b><small>{s("ap.s", "He answers on his own phone. Keep working — this table comes back to Needs you.", "وہ اپنے فون پر جواب دیں گے۔ کام جاری رکھیں — یہ میز ‘آپ کی ضرورت’ میں واپس آئے گی۔")}</small></div><span class="tk-btn">{s("ap.take_back", "Take back", "واپس لیں")}</span></div>'
            + '<div class="dn-rd">' + d.ord_head(1, '8:20 PM', 'Bilal', d.stage('served')) + d.ln(2, 'Seekh kabab ×6', d.stage('void') + f' {money(2200)}', '', s('ap.line', '1 of 2 to void · price kept until approved', '2 میں سے 1 منسوخ · منظوری تک قیمت برقرار')) + d.ln(1, 'Raita', money(120)) + '</div>'
            + f'<div class="dn-tot"><span>{s("sh.total_desk", "Bill (same as the cash desk)", "بل (کیش ڈیسک جیسا)")}</span>{money(3086)}</div>')
    foot = d.slots()
    return d.sheet_head('G1', 'Ground', 4, 'Bilal', ('8:18 PM', 46), chip(s('ap.chip', 'Manager asked', 'مینیجر سے پوچھا'), 'info', 'shield')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'


both('SheetApproval', 'Table', 'waiting', 'Void waiting for the manager’s phone: price kept, same total as the desk (05 DB-41), keep working')(lambda k: sheet_frame(k, 'G1', sh_approval()))


def sh_more(kind):
    items = [('move', s('mo.move', 'Move to another table', 'دوسری میز پر منتقل'), s('mo.move_s', 'same party, bigger / quieter table', 'وہی لوگ، بڑی میز')),
             ('join', s('mo.join', 'Join a table', 'میز جوڑیں'), s('mo.join_s', 'push two tables together · same floor', 'دو میزیں ملائیں · ایک ہی فلور')),
             ('split', s('mo.split', 'Split the party', 'لوگ الگ کریں'), s('mo.split_s', 'needs an order to split', 'الگ کرنے کیلئے آرڈر چاہیے')),
             ('user', s('mo.give', 'Give the table to…', 'میز کسی اور کو دیں'), s('mo.give_s', 'another order taker takes it over', 'دوسرا آرڈر لینے والا سنبھالے')),
             ('bell', s('mo.call', 'Call a helper', 'مددگار بلائیں'), s('mo.call_s', 'water, plates, clean-up', 'پانی، پلیٹیں، صفائی')),
             ('broom', s('mo.release', 'Guests left — free the table', 'مہمان چلے گئے — میز خالی کریں'), s('mo.release_s', 'only when nothing was ordered', 'صرف جب کچھ آرڈر نہ ہوا')),
             ('trash', s('mo.cancel', 'Cancel this table’s order', 'اس میز کا آرڈر منسوخ'), s('mo.cancel_s', 'your table only · a manager approves', 'صرف آپ کی میز · مینیجر منظور کرے'))]
    rows = ''
    for i, (ic, t_, sub) in enumerate(items):
        off = ' aria-disabled="true" style="opacity:.55"' if ic == 'split' else ''
        danger = ' style="color:var(--danger)"' if ic == 'trash' else ''
        rows += f'<button class="tk-mi"{off}><span{danger}>{ico(ic)}</span><span class="grow"><b{danger}>{t_}</b><small>{sub}</small></span>{ico("fwd", "ico flip")}</button>'
    inner = (f'<div class="dn-sh__h">{code("G5", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("mo.title", "More for G5", "G5 کیلئے مزید")}</b><small>{s("mo.sub", "3 guests · seated 4 min · no order yet", "3 مہمان · 4 منٹ · ابھی آرڈر نہیں")}</small></div><button class="tk-x">{ico("x")}</button></div>'
             f'<div class="dn-sh__b" style="gap:6px">{rows}</div>')
    return sheet_frame(kind, 'G5', inner, height='74%')


both('SheetMore', 'Party', 'normal', 'More as its own sheet (never pushes the orders): plain names, off rows say why, Cancel = own table + manager')(sh_more)


def pick(kind, mode='move'):
    def grp(floor, items):
        b = ''.join(f'<button class="{cls}"{" aria-disabled=\"true\"" if dis else ""}><b>{c}</b><small>{sub}</small></button>' for c, sub, cls, dis in items)
        return f'<div class="dn-pick__f">{ico("tables", "ico ico--sm")}{fl(floor)}</div><div class="dn-pickt">{b}</div>'
    seats = lambda n: s('t.seats', '{n} seats', '{n} نشستیں', n=num(n))
    if mode == 'move':
        body = (f'<p class="muted" style="margin:0">{s("mv.lead", "Free tables · 6 guests need 6 seats", "خالی میزیں · 6 مہمانوں کو 6 نشستیں")}</p>'
                + grp('Ground', [('G3', seats(4) + ' · ' + s('mv.small', 'too small', 'چھوٹی'), '', True), ('G8', seats(2) + ' · ' + s('mv.small', 'too small', 'چھوٹی'), '', True)])
                + grp('Family Hall', [('F5', seats(6), 'is-sel', False)])
                + grp('Rooftop', [('R4', seats(4), '', True), ('R6', seats(4), '', True)])
                + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("mv.note", "Orders, bill and the kitchen tickets move with the party.", "آرڈر، بل اور کچن ٹکٹ لوگوں کے ساتھ منتقل ہوں گے۔")}</div>')
        title, go = s('mv.title', 'Move G4 to…', 'G4 کو منتقل کریں…'), s('mv.go', 'Move to F5', 'F5 پر منتقل کریں')
    else:
        body = (f'<p class="muted" style="margin:0">{s("jn.lead", "Join a free table next to F1 · same floor only", "F1 کے ساتھ خالی میز جوڑیں · صرف یہی فلور")}</p>'
                + grp('Family Hall', [('F2', seats(4) + ' · ' + s('jn.total', '9 seats together', 'ملا کر 9'), 'is-sel', False), ('F5', seats(6), '', False), ('F6', s('jn.busy', 'Owais · eating', 'اویس · کھا رہے'), '', True)])
                + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("jn.other_floor", "Tables on other floors can’t be joined.", "دوسرے فلور کی میزیں نہیں جُڑ سکتیں۔")}</div>')
        title, go = s('jn.title', 'Join to F1', 'F1 سے جوڑیں'), s('jn.go', 'Join F1 + F2 · 9 seats', 'F1 + F2 جوڑیں · 9 نشستیں')
    inner = (f'<div class="dn-sh__h">{code("G4" if mode == "move" else "F1", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{title}</b><small>{s("mv.sub", "pick a table", "میز چنیں")}</small></div><button class="tk-x">{ico("x")}</button></div>'
             f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f"><span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("move" if mode == "move" else "join")}{go}</span></div>')
    return sheet_frame(kind, 'G4' if mode == 'move' else 'F1 + F2', inner, height='70%')


both('MovePick', 'Party', 'normal', 'Move: free tables grouped by floor, seats shown, too-small ones off with the reason')(lambda k: pick(k, 'move'))
both('JoinPick', 'Party', 'normal', 'Join: same floor only, seats together shown')(lambda k: pick(k, 'join'))


def give(kind):
    ppl = [('Owais', s('gv.working', 'working · 5 tables', 'کام پر · 5 میزیں'), True), ('Hamza', s('gv.working3', 'working · 3 tables', 'کام پر · 3 میزیں'), False), ('Zain', s('gv.off', 'not signed in', 'سائن اِن نہیں'), False)]
    rows = ''.join(f'<button class="tk-mi{" is-sel" if sel else ""}"{" aria-disabled=\"true\" style=\"opacity:.55\"" if "not" in sub or "نہیں" in sub else ""}><span class="tk-av" style="background:var(--accent-tint);color:var(--accent-ink)">{nm(n)[0]}</span><span class="grow"><b>{nm(n)}</b><small>{sub}</small></span>{ico("check") if sel else ""}</button>' for n, sub, sel in ppl)
    body = (f'<p class="muted" style="margin:0">{s("gv.lead", "Who takes G4 from Bilal?", "بلال سے G4 کون لے گا؟")}</p>{rows}'
            + f'<p class="muted" style="margin:0;font-weight:700">{s("gv.why", "Why", "کیوں")}</p><div class="tk-pick"><button class="is-sel">{s("gv.r1", "Shift ended", "شفٹ ختم")}</button><button>{s("gv.r2", "Too many tables", "زیادہ میزیں")}</button><button>{s("gv.r3", "Guest asked", "مہمان نے کہا")}</button></div>'
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("gv.cart", "An unsent cart on Bilal’s tablet stays there as held — it is never lost.", "بلال کے ٹیبلٹ پر نہ بھیجا گیا کارٹ رُکا ہوا رہے گا — ضائع نہیں ہوگا۔")}</div>')
    inner = (f'<div class="dn-sh__h">{code("G4", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("gv.title", "Give G4 to…", "G4 دیں…")}</b><small>{s("gv.sub", "Bilal’s table · you are the manager", "بلال کی میز · آپ مینیجر ہیں")}</small></div><button class="tk-x">{ico("x")}</button></div>'
             f'<div class="dn-sh__b" style="gap:8px">{body}</div><div class="dn-sh__f"><span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("user")}{s("gv.go", "Give G4 to Owais", "G4 اویس کو دیں")}</span></div>')
    return sheet_frame(kind, 'G4', inner, height='72%', top_ctx=('tables', s('ctx.dine', 'Dine in', 'ڈائن اِن'), s('ctx.mgr_sub', 'Ground · Imran (manager)', 'گراؤنڈ · عمران (مینیجر)')))


both('GiveTable', 'Party', 'normal', '“Force move” renamed: Give the table to… (who is working, why, the cart is kept)')(give)


def clean(kind):
    body = (f'<div class="dn-lock" style="background:var(--danger-tint);color:var(--danger)">{ico("warn", "ico ico--lg")}<div><b>{s("cl2.t", "{n} items still in the kitchen", "{n} آئٹم ابھی کچن میں ہیں", n=num(2))}</b><small>{s("cl2.s", "Chicken karahi (cooking), 4 naan. If you clean now the next party could get them.", "چکن کڑاہی (بن رہی)، 4 نان۔ ابھی صاف کیا تو اگلی پارٹی کو مل سکتی ہیں۔")}</small></div></div>'
            # owner 3 Dec ruling 3: D1-2 / D1-8 — no packed / cancel choices; a manager approves on their own device. TO REDRAW in U3 with the fix lane's exact wording.
            + f'<div class="tk-hint">{ico("shield", "ico ico--sm")}{s("cl2.mgr", "A manager must approve on their own phone.", "مینیجر اپنے فون پر منظور کرے۔")}</div>'
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{s("cl2.note", "The kitchen ticket says “G7 · party of 8:05 PM”, so a new party at G7 never looks like its owner.", "کچن ٹکٹ پر ‘G7 · 8:05 PM کی پارٹی’ ہوگا، تاکہ نئی پارٹی مالک نہ لگے۔")}</div>')
    inner = (f'<div class="dn-sh__h">{code("G7", "dn-code dn-code--xl")}<div class="dn-sh__t"><b>{s("cl2.title", "Clean G7?", "G7 صاف کریں؟")}</b><small>{s("cl2.sub", "Paid {t} · Owais", "{t} پر ادا · اویس", t=tm("8:59 PM"))}</small></div><button class="tk-x">{ico("x")}</button></div>'
             f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f"><span class="tk-btn tk-btn--primary tk-btn--xl tk-btn--block">{ico("shield")}{s("cl2.go_mgr", "Ask a manager to clean G7", "G7 صاف کرنے کیلئے مینیجر سے پوچھیں")}</span></div>')
    return sheet_frame(kind, 'G1', inner, height='60%')


both('CleanWarn', 'Party', 'to-redraw', 'TO REDRAW (U3, after the fix lane’s wording) · Clean with food still in the kitchen (D1-2 / D1-8): “N items still in the kitchen” + a manager approves on their own device')(clean)


def offline_sheet(kind):
    body = (f'<div class="dn-lock" style="background:var(--danger-tint);color:var(--danger)">{ico("wifioff", "ico ico--lg")}<div><b>{s("of.t", "Hub offline · this is G1 as of {t}", "ہب بند · یہ G1 {t} تک کا", t=tm("9:02 PM"))}</b><small>{s("of.s", "Send and Bill wait on this tablet for G1’s seating only. Money, moves and cleaning need the hub.", "بھیجنا اور بل صرف G1 کیلئے یہاں رُکیں گے۔ پیسے، منتقلی اور صفائی کیلئے ہب چاہیے۔")}</small></div></div>'
            + '<div class="dn-rd" style="border-style:dashed">' + d.ord_head(3, '9:03 PM', 'Bilal', chip(s('of.waiting', 'Waiting to send', 'بھیجنے کا انتظار'), 'warn', 'clock')) + d.ln(2, 'Chai', '') + '</div>'
            + '<div class="dn-rd">' + d.ord_head(2, '8:54 PM', 'Bilal', tm('9:12 PM')) + d.ln(1, 'Chicken karahi · Full', d.stage('cook')) + '</div>')
    foot = d.slots(bill=('on', s('sl.bill_q', 'queued', 'قطار میں'))).replace('more · ', '')
    inner = d.sheet_head('G1', 'Ground', 4, 'Bilal', ('8:39 PM', 25), chip(s('of.chip', 'as of 9:02', '9:02 تک'), 'danger', 'wifioff')) + f'<div class="dn-sh__b">{body}</div><div class="dn-sh__f">{foot}</div>'
    return sheet_frame(kind, 'G1', inner, live='off', ban=d.banner('offline'))


both('SheetOffline', 'Table', 'offline', 'Offline: “G1 as of 9:02”, the queued order pinned to that seating, hub-only actions off (QA D5)')(offline_sheet)


def sheet_ur(kind):
    d.L = 'ur'
    return sheet_frame(kind, 'G1', sh_cooking())


both('SheetCooking', 'Table', 'urdu', 'Table sheet in Urdu', lang='ur')(sheet_ur)


def bill_ur(kind):
    d.L = 'ur'
    return collect(kind, 'cash')


one('CollectCash', 'tp', 'Post-pilot · collect and carry', 'urdu', 'POST-PILOT · Collect cash in Urdu (money LTR)', lang='ur')(lambda: bill_ur('tp'))


# ================================================================== phone (waiter)
def phone_ready(lang='en'):
    d.L = lang
    head = f'<header class="dn-ph"><div><b>{s("ph.title", "Food ready", "کھانا تیار")}</b><small>{s("ph.sub", "Owais · Ground + Family Hall", "اویس · گراؤنڈ + فیملی ہال")}</small></div><button class="tk-ibtn">{ico("tray")}<span class="tk-count num">2</span></button></header>'
    rows = [nyrow('ready', 'G2', s('ph.r1', '3 dishes · Bilal’s table', '3 ڈشیں · بلال کی میز'), s('ny.ready_sub', 'Chicken tikka, 2 naan · at the pass', 'چکن تکہ، 2 نان · پاس پر')),
            nyrow('ready', 'F6', s('ph.r2', '2 dishes · your table', '2 ڈشیں · آپ کی میز'), s('ph.r2s', 'Handi chicken, 4 naan · at the pass', 'ہانڈی چکن، 4 نان · پاس پر')),
            nyrow('naan', 'F1+F2', s('ph.r3', 'Naan coming in 3 min', 'نان 3 منٹ میں'), s('ph.r3s', 'for the karahi · Bilal sent it', 'کڑاہی کیلئے · بلال نے بھیجے'))]
    serve = f'<span class="tk-btn tk-btn--ok tk-btn--xl tk-btn--block">{ico("serve")}{s("ph.serve", "I served G2 · 3 dishes", "میں نے G2 کو دے دیا · 3 ڈشیں")}</span>'
    body = f'<div class="dn-ny__b" style="padding-top:12px">{"".join(rows)}</div>'
    foot = f'<div class="dn-pbar" style="flex-direction:column; align-items:stretch">{serve}<small class="muted" style="text-align:center;font-size:14px">{s("ph.who", "Bilal sees “Served by Owais”", "بلال کو ‘اویس نے دیا’ دکھے گا")}</small></div>'
    return d.page('Phone', head + body + foot, 'phone')


one('WaiterReady', 'phone', 'Serve', 'normal', 'Waiter’s phone: food ready (any table on my floors), one tap Served, the owner sees who')(lambda: phone_ready())
one('WaiterReady', 'phone', 'Serve', 'urdu', 'Waiter’s phone in Urdu', lang='ur')(lambda: phone_ready('ur'))


@one('WaiterEmpty', 'phone', 'Serve', 'empty', 'Waiter’s phone, nothing ready: empty state')
def phone_empty():
    head = f'<header class="dn-ph"><div><b>{s("ph.title", "Food ready", "کھانا تیار")}</b><small>{s("ph.sub", "Owais · Ground + Family Hall", "اویس · گراؤنڈ + فیملی ہال")}</small></div><button class="tk-ibtn">{ico("tray")}</button></header>'
    return d.page('Phone', head + f'<div class="tk-empty" style="flex:1">{"<span class=tk-empty__ic>" + ico("serve") + "</span>"}<b>{s("ph.empty_t", "Nothing at the pass", "پاس پر کچھ نہیں")}</b><p>{s("ph.empty_p", "When food is ready for your floors it rings here with the table number.", "آپ کے فلور کا کھانا تیار ہو تو میز نمبر کے ساتھ یہاں بجے گا۔")}</p></div>', 'phone')
