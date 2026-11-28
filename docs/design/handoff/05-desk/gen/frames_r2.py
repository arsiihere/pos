"""29 Nov 2026 round 2 (owner answers + desk-guard DG rulings): service charge one tap, return from a closed bill,
phone search, strict staff advance + settle, cash-given confirm, drawer of another person, shift close confirm."""
import core as c
from core import t, ico, money, rs, num, tm, chip, kbd, B
from registry import frame
import frames_flows as ff

F = 'Owner round 2'


def base(pay=None, rail=None, bill=None, top=None, extra='', pre=''):
    top = top or {}
    return c.top(**top) + pre + '<main class="dk-body">' + (rail or c.rail()) + (bill or c.bill_col()) + (pay or c.pay_pick()) + '</main>' + extra


SHIELD = '<span class="tk-chip tk-chip--warn" style="height:24px; font-size:13px">' + ico('shield') + '</span>'


# ------------------------------------------------------------------ U1 service charge: one tap, logged, no manager
@frame('DeskServiceCharge', group=F, state='normal', title='Service charge: cashier adds with one tap · written in the money trail')
def desk_service():
    sv = c.svc_amt(5710)
    cash, card = c.bill_total(5710, 'cash', service=sv), c.bill_total(5710, 'card', service=sv)
    toast = c.toast(f'{ico("check")} {t("svc.added", n=num("T7"))}', btn=t('bill.svc_remove'), style='bottom:120px; inset-inline-end:24px; width:620px;')
    return c.page('DeskServiceCharge', base(bill=c.bill_col(service='on'), pay=c.pay_pick(cash=cash, card=card), extra=toast))


# ------------------------------------------------------------------ U2 return from a closed bill (one approval)
RET_LINES = [(1, 'Chicken Karahi · Full', 2200, 0), (1, 'Seekh Kabab ×6', 900, 0), (6, 'Naan', 360, 0), (2, 'Raita', 240, 0), (1, 'Paye', 1450, 1), (4, 'Soft drink', 560, 0)]


def ret_rows():
    h = []
    for q, name, amt, back in RET_LINES:
        on = back > 0
        h.append(f'<div class="dk-ln" style="grid-template-columns:56px 1fr auto auto; min-height:64px{"; background:var(--warn-tint)" if on else ""}">'
                 f'<span class="q" dir="ltr">{q}×</span><span class="n">{c.iname(name)}</span>{money(amt)}'
                 f'<span class="row" style="gap:6px" dir="ltr"><button class="tk-btn" style="min-height:52px; min-width:56px">{ico("minus")}</button>'
                 f'<b style="min-width:40px; text-align:center; font-size:22px">{back}</b><button class="tk-btn" style="min-height:52px; min-width:56px">{ico("plus")}</button></span></div>')
    return '<div class="dk-lines" style="flex:none">' + ''.join(h) + '</div>'


@frame('ReturnItemSheet', group=F, state='waiting', title='Return an item from a paid bill · one approval on the manager’s phone')
def return_sheet():
    new_total = c.bill_total(4260, 'cash')
    back = 6624 - new_total
    body = (f'<p class="muted" style="margin:0; font-size:17px">{t("ret.sub")}</p>'
            + f'<div class="row" style="justify-content:space-between"><b style="font-size:18px">{t("ret.what")}</b><button class="tk-btn">{ico("undo")}{t("ret.whole")}</button></div>'
            + ret_rows()
            + f'<div class="dk-fld"><label>{t("disc.reason")}</label>{c.reasons(["ret.r.cold", "ret.r.wrong", "ret.r.quality", "ret.r.late", "ret.r.other"], "ret.r.cold", cols=5)}</div>'
            + f'<div class="dk-kv dk-kv--b">{t("ret.back")} <small>· {t("ret.how_back")}</small>{money(back)}</div>'
            + f'<div class="dk-wait"><span class="dk-wait__ring num">1′</span><div><b>{t("disc.sent", n=num(1))}</b><small>{t("disc.needs")}</small></div><button class="tk-btn">{t("disc.withdraw")}</button></div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.close")}</button><button class="tk-btn tk-btn--xl tk-btn--primary" aria-disabled="true">{ico("clock")}{t("desk.badge.waiting")}</button>'
    rail = c.rail(seg_sel='paid', body=ff.paid_rows())
    bill = c.bill_col(method='cash', acts=False, head_chip=chip(t('done.paid', n=rs(6624)), 'ok', 'check'))
    sheet = c.sheet(t('ret.title', n='<span class="mono" dir="ltr">AC1-S000419</span>'), c.ident_title(B['T7']) + ' · ' + t('pay.cash') + ' ' + rs(6624), body, foot, width=980, top=60)
    return c.page('ReturnItemSheet', base(rail=rail, bill=bill, pay=ff.paid_panel(), extra=c.scrim() + sheet, top=dict(req=1)))


def return_give():
    new_total = c.bill_total(4260, 'cash')
    back = 6624 - new_total
    body = (f'<div class="dk-why" style="color:var(--ok)">{ico("checkc")}{t("ret.approved", n=c.nm("Imran"))} · {tm("2:09 PM")}</div>'
            + f'<div class="dk-kv">{t("ret.new_total")}{money(new_total)}</div><div class="dk-kv">{t("ret.paid")}{money(6624)}</div>'
            + f'<div class="tk-change tk-change--short" style="padding:18px"><span>{t("reopen.give_back")}</span>{money(back)}</div>'
            + f'<div class="dk-give" style="color:var(--danger)">{t("pay.notes")} {"".join(c.breakdown(back))}</div>'
            + f'<dl class="dk-facts"><dt>{t("done.invoice")}</dt><dd><span class="mono" dir="ltr">AC1-C000031</span> {chip("credit note", "warn")}</dd>'
            + f'<dt>{t("trail.col.ok")}</dt><dd>{c.nm("Imran")} · Imran’s phone · {tm("2:09 PM")}</dd><dt>{t("disc.reason")}</dt><dd>{t("ret.r.cold")} · 1 × {c.iname("Paye")}</dd></dl>')
    foot = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--danger dk-paid">{ico("cash")}{t("ret.give_btn", n=rs(back))} {kbd("Enter")}</button>'
    lines = [(1, 'Chicken Karahi · Full', 2200, None), (1, 'Seekh Kabab ×6', 900, None), (6, 'Naan', 360, None), (2, 'Raita', 240, None),
             (1, 'Paye', 1450, None, True), (4, 'Soft drink', 560, None)]
    bill = c.bill_col(method='cash', lines=lines, sub=4260, acts=False, head_chip=chip(t('trail.f.returns'), 'warn', 'undo'), count=14)
    rail = c.rail(seg_sel='paid', body=ff.paid_rows())
    return base(rail=rail, bill=bill, pay=c.pay_shell(body, foot))


@frame('ReturnGiveBack', group=F, state='normal', title='Return approved · give the money back · credit note prints')
def return_give_back():
    return c.page('ReturnGiveBack', return_give())


@frame('ReturnGiveBackUrdu', lang='ur', group=F, state='urdu', title='Return give back · Urdu RTL')
def return_give_back_ur():
    return c.page('ReturnGiveBackUrdu', return_give())


# ------------------------------------------------------------------ U4 phone search (last 4, 03xx, +92)
B57 = dict(id='57', type='takeaway', n='57', who='Saima', age=2, kind='counter', amt=c.bill_total(845, 'cash'))
L57 = [(1, 'Chicken Tikka', 495, None), (2, 'Naan', 120, None), (1, 'Lassi', 230, None)]


@frame('DeskSearchPhone', group=F, state='normal', title='Search by phone: last 4 digits find the open bill and today’s paid one')
def desk_search_phone():
    ph = chip('•••• 8812', '', 'phone')
    body = (c.sec('phone', t('desk.found_phone', n=num('8812')), 2)
            + c.row(B57, sel=True, extra_chip=ph)
            + c.sec('checkc', t('desk.paid_today'), 1, 'ok')
            + c.row(dict(id='48', type='takeaway', n='48', who='Saima', age=0, kind='open', amt=1210), quiet=True, extra_chip=chip(t('pay.card') + ' · 2:02', 'info', 'card'))
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{t("desk.phone_hint")}</div>')
    rail = c.rail(q='8812', body=body)
    bill = c.bill_col(B57, lines=L57, sub=845)
    return c.page('DeskSearchPhone', base(rail=rail, bill=bill, pay=c.pay_pick(cash=c.bill_total(845, 'cash'), card=c.bill_total(845, 'card'))))


# ------------------------------------------------------------------ U6 desk-guard: strict advances (DG-1..DG-4)
def adv_people(sel='Ali'):
    out = []
    for n in ['Ali', 'Nadia', 'Kamran', 'Usman']:
        out.append(f'<button class="{"is-sel" if n == sel else ""}">{c.nm(n)}</button>')
    out.append(f'<button aria-disabled="true">{c.nm("Sana")}<small style="display:block; font-size:14px; font-weight:700">{t("adv.self")}</small></button>')
    return '<div class="dk-reasons" style="grid-template-columns:repeat(5,1fr)">' + ''.join(out) + '</div>'


@frame('PettyAdvance', group=F, state='normal', title='Staff advance: never to yourself · always a manager · daily cap per person')
def petty_advance():
    used, amt = 1000, 2000
    left = c.ADV_CAP - used
    body = (ff.seg_local([('out', t('petty.out')), ('in', t('petty.in')), ('adv', t('petty.adv'))], 'adv')
            + f'<div class="dk-fld"><label>{t("adv.to")}</label>{adv_people()}</div>'
            + f'<div class="dk-fld"><label>{t("petty.amount")}</label><div class="dk-in is-focus">{ico("cash")}{money(amt)}</div></div>'
            + f'<div class="dk-why" style="color:var(--ok)">{ico("checkc")}{t("adv.today", n=c.nm("Ali"), m=rs(used), c=rs(c.ADV_CAP), l=rs(left))}</div>'
            + f'<div class="dk-fld"><label>{t("common.note")}</label><div class="dk-in"><span dir="auto">Rickshaw fare, back tomorrow</span></div></div>'
            + f'<div class="dk-wait"><span class="dk-wait__ring">{ico("shield")}</span><div><b>{t("adv.always")}</b><small>{t("mgr.answer_phone")}</small></div></div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--xl tk-btn--primary">{ico("shield")}{t("adv.ask", n=rs(amt), m=c.nm("Ali"))}</button>'
    return c.page('PettyAdvance', base(extra=c.scrim() + c.sheet(t('petty.title'), t('shift.since', t=tm('12:45 PM'), n=rs(5000)), body, foot, width=900)))


@frame('AdvanceSettle', group=F, state='waiting', title='Settle an advance · manager says yes on the phone')
def advance_settle():
    body = (f'<p class="muted" style="margin:0; font-size:17px">{t("adv.settle_p", n=c.nm("Ali"), m=rs(1000), t=tm("1:10 PM"))}</p>'
            + f'<div class="dk-grid2" style="gap:16px"><div class="dk-fld"><label>{t("adv.returned")}</label><div class="dk-in is-focus">{ico("cash")}{money(300)}</div></div>'
            + f'<div class="dk-fld"><label>{t("adv.spent")}</label><div class="dk-in">{ico("bill")}{money(700)}</div></div></div>'
            + f'<div class="dk-fld"><label>{t("common.note")}</label><div class="dk-in"><span dir="auto">Rickshaw + lunch, 300 returned</span></div></div>'
            + f'<div class="dk-wait"><span class="dk-wait__ring num">1′</span><div><b>{t("disc.sent", n=num(1))}</b><small>{t("disc.needs")}</small></div><button class="tk-btn">{t("disc.withdraw")}</button></div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.close")}</button><button class="tk-btn tk-btn--xl tk-btn--primary" aria-disabled="true">{ico("clock")}{t("desk.badge.waiting")}</button>'
    return c.page('AdvanceSettle', base(extra=c.scrim() + c.sheet(t('adv.settle_t'), t('adv.open') + ' · ' + c.nm('Ali') + ' ' + rs(1000), body, foot, width=820)))


# ------------------------------------------------------------------ DG-8 cash given far above the bill
@frame('DeskCashConfirm', group=F, state='error', title='Cash given 10× the bill → “Is that right?” before Paid')
def desk_cash_confirm():
    due, gave = 6624, 66240
    d = c.dlg(t('cashok.title'), t('cashok.p', g=rs(gave), d=rs(due), c=rs(gave - due)), '',
              f'<button class="tk-btn tk-btn--lg tk-btn--primary">{ico("edit")}{t("cashok.fix")}</button><button class="tk-btn tk-btn--lg">{t("cashok.yes", c=rs(gave - due))}</button>', width=720)
    return c.page('DeskCashConfirm', base(bill=c.bill_col(method='cash'), pay=c.pay_cash(gave=gave, sel=None, round_hint=False), extra=c.scrim() + d))


# ------------------------------------------------------------------ DG-6 drawer held by another person's shift
@frame('DeskDrawerOther', group=F, state='error', title='Drawer is in Ali’s shift → cash off here, card / QR fine')
def desk_drawer_other():
    pre = f'<div class="tk-banner tk-banner--warn">{ico("drawer")}<span>{t("drawerof.banner", n=c.nm("Ali"))}</span><button class="tk-btn">{ico("switch")}{t("drawerof.handover", n=c.nm("Ali"))}</button></div>'
    pay = c.pay_pick()
    i = pay.index('<button class="dk-method"')
    pay = pay[:i] + '<button class="dk-method" aria-disabled="true"' + pay[i + len('<button class="dk-method"'):]
    cash_sub = t('pay.cash_sub', n=num(str(c.TAX['cash']) + '%'))
    pay = pay.replace(f'<small>{cash_sub}</small>', f'<small style="color:var(--danger)">{t("drawerof.cash_off")}</small>', 1)
    return c.page('DeskDrawerOther', base(pre=pre, pay=pay))


# ------------------------------------------------------------------ DG-13 count and close asks first
@frame('ShiftCloseConfirm', group=F, state='waiting', title='Count and close asks “Close with Rs X counted?”')
def shift_close_confirm():
    total = ff.counted()
    main = (f'<div class="dk-h"><div><h1>{t("shift.close_t")}</h1><p>{t("shift.close_p")}</p></div></div>'
            + ff.count_grid() + f'<div class="dk-sum"><span>{t("shift.counted")}</span>{money(total)}</div>'
            + f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--primary">{t("shift.count_done")} {kbd("Enter")}</button>')
    d = c.dlg(t('shiftok.title', n=rs(total)), t('shiftok.p'), '',
              f'<button class="tk-btn tk-btn--lg">{t("shiftok.no")}</button><button class="tk-btn tk-btn--lg tk-btn--primary">{ico("lock")}{t("shiftok.yes")}</button>', width=680)
    return c.page('ShiftCloseConfirm', ff.shift_top() + f'<main class="dk-page"><div class="dk-main">{main}</div><div class="dk-side">{ff.shift_side()}</div></main>' + c.scrim() + d)
