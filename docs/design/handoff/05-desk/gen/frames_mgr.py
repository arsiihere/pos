"""Manager tools (home, Today so far, Closed days, Money trail, Close the day) and the approver's phone."""
import core as c
from core import t, ico, money, rs, num, tm, chip, kbd
from registry import frame

M = 'Manager'


def mtop(**kw):
    return c.top(tab='manager', ctx=c.ctx_mgr(), me='Imran', **kw)


def back(label):
    return f'<button class="tk-btn tk-btn--lg">{ico("back", "ico flip")}{label}</button>'


@frame('ManagerHome', group=M, state='normal', title='Manager tools: work above, end of day apart')
def mgr_home():
    tools = [('chart', 'mgr.today', 'mgr.today_sub', None), ('trail', 'mgr.trail', 'mgr.trail_sub', chip(num(7), 'brand')),
             ('user', 'mgr.shifts', None, chip(t('mgr.open_n', n=num(2)), 'warn')), ('cal', 'mgr.days', 'mgr.days_sub', None),
             ('qr', 'mgr.verify', 'mgr.verify_sub', chip(num(4), 'warn')), ('list', 'mgr.audit', None, None)]
    cards = ''.join(
        f'<button class="dk-tool"><span class="ic">{ico(i)}</span><span><b>{t(k)}</b><small>{t(s) if s and k != "mgr.shifts" else (t("mgr.shifts_sub", n=num(2)) if k == "mgr.shifts" else "")}</small></span>{ch or ""}{ico("fwd", "ico flip")}</button>'
        for i, k, s, ch in tools)
    kpis = (f'<div class="dk-grid4"><div class="dk-kpi"><small>{t("today.net")}</small>{money(284650)}<span class="sub">{t("today.bills", )} {num(132)}</span></div>'
            f'<div class="dk-kpi"><small>{t("shift.card")}</small>{money(48200)}</div><div class="dk-kpi"><small>{t("today.open")}</small>{money(41950)}<span class="sub">{t("mgr.bills_n", n=num(13))}</span></div>'
            f'<div class="dk-kpi"><small>{t("today.disc")}</small>{money(3940)}<span class="sub">{num(7)} · {t("today.see_trail")}</span></div></div>')
    zone = (f'<div class="dk-zone"><h2>{ico("lock")}{t("mgr.zone")}</h2><p>{t("mgr.zone_p")}</p>'
            f'<div class="row"><span class="tk-chip tk-chip--danger">{t("mgr.blockers", n=num(4))}</span><button class="tk-btn tk-btn--lg" style="margin-inline-start:auto; border-color:var(--danger); color:var(--danger)">{ico("lock")}{t("mgr.close_day")}</button></div></div>')
    reqs = (f'<div class="dk-card"><h2>{ico("shield")}{t("appr.title")}<span class="tk-chip tk-chip--brand num">2</span></h2>'
            f'<div class="dk-kv"><span>{t("appr.discount", n=t("bill.table", n=num(7)))} · {t("disc.r.regular")}</span><small>· {t("req.total_pct", p=num("10%"), n=rs(6624))} · {c.nm("Sana")} · {tm("2:07 PM")}</small>{money(571)}</div>'
            f'<div class="dk-kv"><span>{t("appr.variance", n=c.nm("Ali"))}</span><small>· {tm("12:45 PM")}</small>{money(-550)}</div>'
            f'<div class="tk-hint">{ico("phone", "ico ico--sm")}{t("mgr.answer_phone")}</div></div>')
    body = (f'<main class="dk-page" style="flex-direction:column"><div class="dk-h"><div><h1>{t("mgr.title")}</h1><p>{t("today.sub", d=tm("28 Nov"))}</p></div></div>'
            f'{kpis}<div class="dk-grid3">{cards}</div>{reqs}<span class="grow"></span>{zone}</main>')
    return c.page('ManagerHome', mtop(req=2) + body)


@frame('TodaySoFar', group=M, state='normal', title='Today so far (was “X report”)')
def today():
    kpis = (f'<div class="dk-grid4"><div class="dk-kpi"><small>{t("today.net")}</small>{money(284650)}</div><div class="dk-kpi"><small>{t("today.bills")}</small>{num(132)}</div>'
            f'<div class="dk-kpi"><small>{t("today.avg")}</small>{money(2156)}</div><div class="dk-kpi"><small>{t("today.open")}</small>{money(41950)}<span class="sub">{t("mgr.bills_n", n=num(13))}</span></div></div>')
    pay = (f'<div class="dk-card"><h2>{ico("cash")}{t("today.by_how")}</h2>'
           f'<div class="dk-kv">{t("pay.cash")}<small>· {t("today.change")} {rs(41380)}</small>{money(236450)}</div><div class="dk-kv">{t("pay.card")}<small>· {num(41)}</small>{money(48200)}</div>'
           f'<div class="dk-kv dk-kv--b">{t("bill.total")}{money(284650)}</div></div>')
    money_cards = (f'<div class="dk-card"><h2>{ico("percent")}{t("today.disc")} · {t("today.free")} · {t("today.voids")}</h2>'
                   f'<div class="dk-kv">{t("today.disc")}<small>· {num(7)}</small>{money(3940)}</div><div class="dk-kv">{t("today.free")}<small>· {num(3)}</small>{money(1290)}</div>'
                   f'<div class="dk-kv">{t("today.voids")}<small>· {num(5)}</small>{money(2310)}</div><div class="dk-kv">{t("today.reopens")}<small>· {num(1)}</small>{money(1682)}</div>'
                   f'<button class="tk-btn tk-btn--block">{ico("trail")}{t("today.see_trail")}</button></div>')
    shifts = (f'<div class="dk-card"><h2>{ico("user")}{t("today.shifts")}</h2>'
              f'<div class="dk-kv">{c.nm("Ali")}<small>· 7:02 AM – 12:45 PM</small>{chip(t("shift.short") + " " + rs(550), "danger")}</div>'
              f'<div class="dk-kv">{c.nm("Sana")}<small>· {t("shell.ctx.shift", t=tm("12:45 PM"))}</small>{chip(t("mgr.open_n", n=""), "info")}</div>'
              f'<div class="dk-kv">{t("today.petty")}<small>· {num(3)}</small>{money(1150)}</div></div>')
    fisc = f'<div class="dk-card"><h2>{ico("checkc")}{t("today.fiscal")}</h2><p>{t("today.fiscal_v", a=num(129), p=num(3), r=num(0))}</p></div>'
    OPEN = [('T3', '11:30 AM', True), ('T12', '12:02 PM', True), ('#66', '12:40 PM', False), ('T4+T5', '1:50 PM', False), ('50', '1:53 PM', False), ('T7', '1:55 PM', False),
            ('LEA 4471', '1:56 PM', False), ('T9', '1:57 PM', False), ('T11', '1:58 PM', False), ('T2', '2:01 PM', False), ('61', '2:04 PM', False), ('Family 2', '2:00 PM', False), ('T14', '2:03 PM', False)]
    rows = ''.join(f'<div class="dk-kv" style="min-height:40px; font-size:15px"><b dir="ltr">{i}</b><small>· {tm(tt)}</small>' + (chip(t("today.open_long"), "danger", "clock") if lng else '') + '</div>' for i, tt, lng in OPEN)
    openl = f'<div class="dk-card" style="grid-row:span 2"><h2>{ico("bill")}{t("today.open_list")}<span class="tk-chip tk-chip--brand num">13</span></h2><div style="display:grid; grid-template-columns:1fr 1fr; column-gap:18px">{rows}</div></div>'
    body = (f'<main class="dk-page" style="flex-direction:column"><div class="dk-h">{back(t("mgr.title"))}<div><h1>{t("today.title")}</h1><p>{t("today.sub", d=tm("28 Nov"))}</p></div>'
            f'<button class="tk-btn tk-btn--lg">{ico("print")}{t("today.print")}</button></div>{kpis}<div class="dk-grid2" style="grid-template-columns:1fr 1fr 1fr">{pay}{money_cards}{openl}{shifts}{fisc}</div></main>')
    return c.page('TodaySoFar', mtop() + body)


@frame('ClosedDays', group=M, state='normal', title='Closed days (was “Z reports”)')
def closed_days():
    rows = [('27 Nov', 'Z-0213', 412880, 352300, 60580, -120, 'Imran', 'ok'), ('26 Nov', 'Z-0212', 398410, 341990, 56420, 0, 'Imran', 'ok'),
            ('25 Nov', 'Z-0211', 371220, 318900, 52320, 300, 'Kamran', 'ok'), ('24 Nov', 'Z-0210', 452990, 389100, 63890, -550, 'Imran', 'fail'),
            ('23 Nov', 'Z-0209', 433050, 370210, 62840, 0, 'Imran', 'ok'), ('22 Nov', 'Z-0208', 389700, 333400, 56300, 0, 'Kamran', 'ok')]
    head = ''.join(f'<th>{t(k)}</th>' for k in ['days.col.day', 'days.col.no', 'days.col.net', 'days.col.cash', 'days.col.card', 'days.col.diff', 'days.col.by', 'days.col.print'])
    trs = ''.join(
        f'<tr{" class=is-sel" if i == 0 else ""}><td><b dir="ltr">{d}</b></td><td class="mono" dir="ltr">{z}</td><td>{money(n)}</td><td>{money(ca)}</td><td>{money(cd)}</td>'
        f'<td>{chip(("−" if df < 0 else "+") + "Rs " + format(abs(df), ","), "danger" if df < 0 else "warn") if df else chip("0", "ok")}</td><td>{c.nm(by)}</td>'
        f'<td>{chip("✓", "ok", "print") if p == "ok" else chip(t("done.print_to"), "danger", "warn")}</td></tr>'
        for i, (d, z, n, ca, cd, df, by, p) in enumerate(rows))
    body = (f'<main class="dk-page" style="flex-direction:column"><div class="dk-h">{back(t("mgr.title"))}<div><h1>{t("days.title")}</h1><p>{t("days.sub")}</p></div></div>'
            f'<table class="dk-tbl"><thead><tr>{head}</tr></thead><tbody>{trs}</tbody></table></main>')
    return c.page('ClosedDays', mtop() + body)


TRAIL = [('2:09 PM', 'trail.k.reopen', 'T7 · AC1-S000419', 1682, 'reopen.r.returned', 'Sana', 'Kiosk 1', 'Imran', 'Imran’s phone'),
         ('2:07 PM', 'trail.k.discount', 'T7', 571, 'disc.r.regular', 'Sana', 'Kiosk 1', 'Imran', 'Imran’s phone'),
         ('2:02 PM', 'trail.k.drawer', '—', 0, 'drawer.r.change', 'Sana', 'Kiosk 1', None, None),
         ('1:48 PM', 'trail.k.void', 'T2', 900, 'reopen.r.wrong_item', 'Zain', 'Tablet 3', 'Imran', 'Imran’s phone'),
         ('1:31 PM', 'trail.k.free', 'Family 2', 430, 'disc.r.complaint', 'Hamza', 'Tablet 2', 'Kamran', 'Kamran’s phone'),
         ('1:12 PM', 'trail.k.discount', 'T12', 24, 'disc.r.round', 'Ali', 'Kiosk 1', None, None),
         ('12:45 PM', 'trail.k.diff', 'Ali’s shift', 550, 'shift.r.change', 'Ali', 'Kiosk 1', 'Imran', 'Imran’s phone'),
         ('12:20 PM', 'trail.k.payment', 'T5', 2730, 'reopen.r.wrong_mode', 'Ali', 'Kiosk 1', 'Ali', 'Kiosk 1'),
         ('11:58 AM', 'trail.k.service', 'T14 · +5%', 380, 'trail.f.service', 'Sana', 'Kiosk 1', None, None)]


FLAGS = {'2:09 PM': '<br><span class="dk-flag">⚑ ' + 'after bill printed' + '</span>', '12:20 PM': '<br><span class="dk-flag">⚑ payment removed</span>', '1:48 PM': '<br><span class="dk-flag">⚑ after bill printed</span>'}


@frame('MoneyTrail', group=M, state='normal', title='Money trail: who gave what, from which device')
def trail():
    filters = ''.join(f'<button class="{"is-sel" if k == "trail.all" else ""}">{t(k)}</button>' for k in ['trail.all', 'trail.flags', 'trail.k.discount', 'trail.k.free', 'trail.k.void', 'trail.k.reopen', 'trail.f.returns', 'trail.k.payment', 'trail.k.service', 'trail.f.advances', 'trail.k.diff', 'trail.k.drawer'])
    head = ''.join(f'<th>{t(k)}</th>' for k in ['trail.col.time', 'trail.col.what', 'trail.col.bill', 'trail.col.amount', 'trail.col.reason', 'trail.col.asked', 'trail.col.ok'])
    trs = ''.join(
        f'<tr><td>{tm(tt)}</td><td><b>{t(k)}</b>{FLAGS.get(tt, "")}</td><td dir="ltr">{bill}</td><td>{money(a) if a else "—"}</td><td>{t(r)}</td>'
        f'<td><span class="who"><b>{c.nm(who)}</b><small>{dev}</small></span></td>'
        f'<td>{(f"<span class=who><b>{c.nm(ok)}</b><small>{okdev}</small></span>") if ok else chip(t("trail.self"), "")}</td></tr>'
        for tt, k, bill, a, r, who, dev, ok, okdev in TRAIL)
    side = (f'<div class="dk-card"><h2>{ico("user")}{t("trail.by_person")}</h2>'
            f'<div class="dk-kv">{c.nm("Sana")}<small>· 3</small>{money(2253)}</div><div class="dk-kv">{c.nm("Ali")}<small>· 3</small>{money(3304)}</div>'
            f'<div class="dk-kv">{c.nm("Zain")}<small>· 1</small>{money(900)}</div><div class="dk-kv">{c.nm("Hamza")}<small>· 1</small>{money(430)}</div><div class="dk-kv">{c.nm("Owais")}<small>· 1</small>{money(380)}</div></div>')
    body = (f'<main class="dk-page"><div class="dk-main"><div class="dk-h">{back(t("mgr.title"))}<div><h1>{t("trail.title")}</h1><p>{t("trail.sub")}</p></div></div>'
            f'<div class="dk-filters">{filters}</div><table class="dk-tbl"><thead><tr>{head}</tr></thead><tbody>{trs}</tbody></table></div><div class="dk-side" style="width:420px; padding-top:96px">{side}</div></main>')
    return c.page('MoneyTrail', mtop() + body)


def checklist(done=False):
    if done:
        items = [('ok', 'close.voids', 'close.voids_ok', None), ('ok', 'close.shifts', 'close.shifts_ok', None), ('ok', 'close.diffs', 'close.diffs_ok', None),
                 ('ok', 'close.unbilled', 'close.unbilled_ok', None), ('ok', 'close.card', 'close.card', None), ('warn', 'close.verify', 'close.verify_warn', None),
                 ('warn', 'close.fiscal', 'close.fiscal_warn', None)]
    else:
        items = [('ok', 'close.voids', 'close.voids_ok', None), ('bad', 'close.shifts', 'close.shifts_bad', 'shifts'), ('bad', 'close.diffs', 'close.diffs_bad', 'diffs'),
                 ('bad', 'close.unbilled', 'close.unbilled_bad', 'unbilled'), ('bad', 'close.card', 'close.card_bad', 'card'),
                 ('warn', 'close.verify', 'close.verify_warn', None), ('warn', 'close.fiscal', 'close.fiscal_warn', None)]
    h = []
    for st, k, sub, det in items:
        icn = {'ok': 'check', 'bad': 'x', 'warn': 'clock'}[st]
        n = {'shifts': 1, 'diffs': 1, 'unbilled': 3, 'card': 1, None: 2 if k == 'close.verify' else 3}[det]
        h.append(f'<div class="dk-check dk-check--{st}"><span class="dk-check__ic">{ico(icn)}</span><div><b>{t(k)}</b><small>{t(sub, n=num(n))}</small></div></div>')
        if det == 'shifts':
            h.append(f'<div class="dk-sub"><div>{c.nm("Sana")} · {t("shell.ctx.shift", t=tm("12:45 PM"))}<button class="tk-btn" style="margin-inline-start:auto; min-height:48px">{t("close.fix.close_shift")}</button></div></div>')
        if det == 'diffs':
            h.append(f'<div class="dk-sub"><div>{c.nm("Ali")} · {t("shift.short")} {rs(550)} · {t("shift.r.change")}<button class="tk-btn tk-btn--primary" style="margin-inline-start:auto; min-height:48px">{t("close.fix.answer")}</button></div></div>')
        if det == 'card':
            h.append(f'<div class="dk-sub"><div>{t("close.card_pos")} {money(48200)}<span class="muted" style="margin-inline-start:24px">{t("close.card_machine")}</span><span class="dk-in is-focus" style="min-height:44px; margin-inline-start:12px; padding:0 12px">{money(47600)}</span>{chip(t("shift.short") + " " + rs(600), "danger")}</div></div>')
        if det == 'unbilled':
            rows = [('T3', 5104, '34 min'), ('T12', 1890, '22 min'), ('#66', 700, '6 min')]
            h.append('<div class="dk-sub"><div class="dk-sub__inline">' + ''.join(f'<b dir="ltr">{a}</b>{money(b)}<span class="muted" style="margin-inline-end:18px">{num(cc)}</span>' for a, b, cc in rows)
                     + f'<button class="tk-btn" style="margin-inline-start:auto">{ico("cal")}{t("close.fix.carry")}</button></div></div>')
    return ''.join(h)


@frame('DayCloseChecklist', group=M, state='error', title='Close the day: every blocker at once')
def day_close():
    main = (f'<div class="dk-h">{back(t("mgr.title"))}<div><h1>{t("close.title")} · {tm("28 Nov")}</h1><p>{t("close.sub")}</p></div></div>{checklist()}'
            f'<span class="grow"></span><button class="tk-btn tk-btn--xl tk-btn--block tk-btn--danger" aria-disabled="true">{ico("lock")}{t("close.btn_off", n=num(4))}</button>')
    side = (f'<div class="dk-card"><h2>{ico("chart")}{t("today.title")}</h2><div class="dk-kv">{t("today.net")}{money(284650)}</div><div class="dk-kv">{t("today.bills")}{num(132)}</div>'
            f'<div class="dk-kv">{t("shift.card")}{money(48200)}</div><div class="dk-kv">{t("today.open")}{money(7694)}</div></div>')
    return c.page('DayCloseChecklist', mtop(req=1) + f'<main class="dk-page"><div class="dk-main">{main}</div><div class="dk-side" style="width:480px; padding-top:96px">{side}</div></main>')


@frame('DayCloseReady', group=M, state='normal', title='All green · confirm closing')
def day_close_ready():
    main = (f'<div class="dk-h">{back(t("mgr.title"))}<div><h1>{t("close.title")} · {tm("28 Nov")}</h1><p>{t("close.sub")}</p></div></div>{checklist(done=True)}'
            f'<span class="grow"></span><div class="dk-zone"><h2>{ico("lock")}{t("mgr.zone")}</h2><p>{t("mgr.zone_p")}</p>'
            f'<div class="dk-fld"><label>{t("close.confirm")}</label><div class="dk-in is-focus"><b class="mono" dir="ltr" style="font-size:26px; letter-spacing:.1em">CLOSE</b></div></div>'
            f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--danger">{ico("lock")}{t("close.btn", d=tm("28 Nov"))}</button></div>')
    return c.page('DayCloseReady', mtop() + f'<main class="dk-page"><div class="dk-main">{main}</div></main>')


@frame('DayCloseDone', group=M, state='normal', title='Day closed · report printing')
def day_close_done():
    body = (f'<main class="dk-page" style="align-items:center; justify-content:center"><div class="tk-empty" style="max-width:720px">'
            f'<div class="tk-empty__ic" style="background:var(--ok-tint); color:var(--ok)">{ico("checkc")}</div><b>{t("close.done_t", d=tm("28 Nov"))}</b>'
            f'<p style="max-width:620px">{t("close.done_p", n="<span class=mono dir=ltr>Z-0214</span>")}</p>'
            f'<div class="row"><button class="tk-btn tk-btn--lg">{ico("eye")}{t("days.title")}</button><button class="tk-btn tk-btn--lg">{ico("print")}{t("done.reprint")}</button></div></div></main>')
    return c.page('DayCloseDone', mtop() + body)


@frame('DayCloseUrdu', lang='ur', group=M, state='urdu', title='Close the day · Urdu RTL')
def day_close_ur():
    return day_close().replace('DayCloseChecklist', 'DayCloseUrdu')


@frame('ManagerHomeUrdu', lang='ur', group=M, state='urdu', title='Manager tools · Urdu RTL')
def mgr_ur():
    return mgr_home().replace('ManagerHome', 'ManagerHomeUrdu')


@frame('ManagerOffline', group=M, state='offline', title='Manager tools · hub offline')
def mgr_offline():
    return mgr_home().replace('<span class="tk-live">' + t('shell.live') + '</span>', '<span class="tk-live tk-live--off">' + t('shell.offline') + '</span>').replace(
        '<main class="dk-page"', c.banner('offline') + '<main class="dk-page"', 1).replace('ManagerHome', 'ManagerOffline')


# ------------------------------------------------------------------ phone: approvals on the approver's own listed device
def ptop(title, sub):
    return f'<header class="ph-top2"><button class="tk-ibtn" style="margin:0; width:48px; height:48px">{ico("back", "ico flip")}</button><div><b>{title}</b><small>{sub}</small></div><button class="tk-ibtn">{ico("tray")}<span class="tk-count num">3</span></button></header>'


def phone_card(pin=False):
    head = (f'<div class="ph-card"><div class="row">{chip(t("trail.k.discount"), "brand", "percent")}<span class="muted" style="margin-inline-start:auto">{tm("2:07 PM")}</span></div>'
            f'<h2>{t("appr.discount", n=t("bill.table", n=num(7)))}</h2><span class="ph-amt" dir="ltr">− Rs 571</span>'
            f'<div class="dk-kv">{t("appr.bill_total", n=rs(6624), m=rs(5961))}</div>'
            f'<div class="dk-kv">{t("appr.reason")}<b style="margin-inline-start:auto">{t("disc.r.regular")} · 10%</b></div>'
            f'<div class="dk-kv" style="font-size:15px">{t("appr.asked_by", n=c.nm("Sana"), t=tm("2:07 PM"))}</div>'
            f'<div class="dk-kv" style="font-size:15px; border:0">{t("appr.history", n=c.nm("Sana"), m=rs(24))}</div>')
    if pin:
        head += (f'<b style="text-align:center">{t("appr.pin")}</b><div class="ph-pin"><span class="on"></span><span class="on"></span><span></span><span></span></div>'
                 f'<div class="tk-keypad" dir="ltr">' + ''.join(f'<button>{k}</button>' for k in ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']) + '</div>')
    else:
        head += f'<div class="ph-acts"><button class="tk-btn tk-btn--lg">{t("appr.reject")}</button><button class="tk-btn tk-btn--lg tk-btn--ok">{ico("check")}{t("appr.approve")}</button></div>'
    return head + '</div>'


@frame('PhoneApprove', device='phone', group='Devices', state='waiting', title='Manager’s phone: discount request')
def phone_approve():
    body = ptop(t('appr.title'), t('appr.waiting_n', n=num(2))) + f'<div class="ph-b">{phone_card()}' + \
        f'<div class="ph-card" style="padding:12px 16px">{chip(t("shift.diff"), "danger")}<b>{t("appr.variance", n=rs(550))}</b><small class="muted">{t("appr.variance_sub", n=c.nm("Ali"), m=rs(550))}</small></div></div>'
    return c.page('PhoneApprove', body, kind='phone')


@frame('PhoneApprovePin', device='phone', group='Devices', state='waiting', title='Approve with own PIN')
def phone_pin():
    return c.page('PhoneApprovePin', ptop(t('appr.title'), t('appr.waiting_n', n=num(2))) + f'<div class="ph-b">{phone_card(pin=True)}</div>', kind='phone')


@frame('PhoneVariance', device='phone', group='Devices', state='waiting', title='Sign off a cash difference')
def phone_var():
    card = (f'<div class="ph-card">{chip(t("shift.diff"), "danger", "cash")}<h2>{t("appr.variance", n=c.nm("Ali"))}</h2><span class="ph-amt" dir="ltr" style="color:var(--danger)">− Rs 550</span>'
            f'<div class="dk-kv">{t("shift.counted")}{money(51230)}</div><div class="dk-kv">{t("shift.expected")}{money(51780)}</div>'
            f'<div class="dk-kv">{t("appr.reason")}<b style="margin-inline-start:auto">{t("shift.r.change")}</b></div>'
            f'<div class="dk-kv" style="font-size:15px; border:0">“Gave 1000 instead of 500 at T6, I think”</div>'
            f'<div class="ph-acts"><button class="tk-btn tk-btn--lg">{t("appr.dispute")}</button><button class="tk-btn tk-btn--lg tk-btn--ok">{ico("check")}{t("appr.signoff")}</button></div></div>')
    return c.page('PhoneVariance', ptop(t('appr.title'), t('appr.waiting_n', n=num(1))) + f'<div class="ph-b">{card}</div>', kind='phone')


@frame('PhoneApproveUrdu', device='phone', lang='ur', group='Devices', state='urdu', title='Phone approval · Urdu RTL')
def phone_ur():
    return phone_approve().replace('PhoneApprove', 'PhoneApproveUrdu')


# ------------------------------------------------------------------ hostile review sheet
ROWS = [
    ('Paid tapped twice / reply lost', 'second AddPayment could follow a lost reply', 'same command_id kept until the hub answers; a split whose payment is in shows “Payment already taken · close the bill”, never a second Add'),
    ('Told card total, customer pays cash', 'cash total is higher (16% vs 5%) — short in drawer', 'no amount is shown big until cash or card is picked; the row shows the cash total; Paid is off while “Short by” shows'),
    ('Change misread at the window', 'change only after Add; middle split change in a toast', 'change live while typing, in notes; the Paid screen keeps the hub’s change huge; next bill waits for Enter when change is due'),
    ('Next bill opens under the cashier’s fingers', 'typing for the old customer lands on the new bill', 'next bill opens with no method picked; keys ignored 600 ms after it opens; a fresh-bill flash on the header'),
    ('One card machine, two card bills', 'cashier sends the second card while the first is out', 'card lane: “Machine with T9 · 1:20”, Paid off; offer cash or wait'),
    ('Card declined vs approved', '“declined” tapped though the slip says APPROVED → customer charged, bill unpaid', 'Declined asks “Did the slip say APPROVED?” first; the code field stays'),
    ('Wrong card code typed', 'wrong ref stored; fixing needed remove + reason', '6 characters, letters allowed; code shown big on Paid; “Fix code” asks a manager (own cash undo within 2 min only)'),
    ('Two desks pay the same bill', 'both take money', 'hub is the single writer; the second gets the bill’s new state → “Already paid by Ali at 2:05 — nothing was taken here”'),
    ('Bill changes while paying (void approved)', 'customer pays the old total', 'Paid sends the shown total (rule 7); BILL_TOTAL_CHANGED → red banner with the new total, Paid off until re-read'),
    ('Reopen after payment', 'payments lost or paid twice', 'payments stay on the bill (spec); give-back screen shows new total vs already paid; reopened bill sits on top of To pay with “Reopened”'),
    ('Discount approved while cashier is elsewhere', 'old total charged', 'bill returns to the top with “Approved”; totals re-read; close checks the shown total'),
    ('Hub offline', 'half-taken payments, ghost money', 'payments off, nothing queued (B12); red banner tells what to say; list marked “as of 2:01”'),
    ('Pay on a void-waiting bill', 'customer leaves, void later', 'row says “Void waiting” before the bill is opened; Paid off with the reason'),
    ('Drawer short at close', 'no reason, owner can’t trace', 'note count, reason required above the threshold, money trail lists every drawer open and petty cash'),
]


@frame('HostileReview', device='sheet', group='Review', state='review', title='Hostile review: 2 PM, 8 bills, one card machine')
def hostile():
    cells = ['<div class="h">Risk (cashier at 2 PM, 8 bills, 1 card machine)</div><div class="h">Before (as built) → After (this design)</div>']
    for a, b, d in ROWS:
        cells.append(f'<div><b>{a}</b></div><div><span class="bad">✗ {b}</span><br><span class="good">✓ {d}</span></div>')
    taps = [('1 Dine-in cash', '6 + digits · 3 screens', '4 (row · Cash · note · Paid) · 0 screens · keys: 7⏎ C 10000⏎'),
            ('2 Takeaway card + code', '6 + ref · 3 screens', '3 + 6 digits (row · Card · Paid)'),
            ('3 Split 3 ways, cash/card/cash', '≈18 + digits · 4 screens', '12 (row · Split · 3 · Split into 3 · 3+2+3 per person)'),
            ('4 Discount, manager approves', 'cashier ≈5 and stuck; manager inbox broken', 'cashier 4 and keeps working; manager 2 + PIN; round-off 2 taps to ask*'),
            ('5 Shift close with difference', '≈4 + a calculator, no reason', '≈10 (note rows) · no calculator · reason captured')]
    t2 = '<div class="h">Journey</div><div class="h">Before → After (taps)</div>' + ''.join(f'<div><b>{a}</b></div><div><span class="bad">{b}</span> → <span class="good">{d}</span></div>' for a, b, d in taps)
    body = (f'<div class="dk-sheet"><h1>Hostile review · cashier at 2 PM, 8 bills, one card machine</h1>'
            f'<div class="dk-ba">{"".join(cells)}</div><div class="dk-ba">{t2}</div>'
            f'<p class="muted">* cashier discount limit is 0 (owner OA-7): round-off is one tap to ASK, a manager says yes. Details: CHANGES §6, TAPS.md.</p></div>')
    return c.page('HostileReview', body, kind='sheet')
