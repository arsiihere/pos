"""Flows on the desk: split, discount + approval, paid today, reopen / give back, mixed + card code fix, petty cash,
drawer, shift open / close / handover, rider cash."""
import core as c
from core import t, ico, money, rs, num, tm, chip, kbd, B
from registry import frame

F = 'Flows'


def base(pay=None, rail=None, bill=None, top=None, extra=''):
    top = top or {}
    return c.top(**top) + '<main class="dk-body">' + (rail or c.rail()) + (bill or c.bill_col()) + (pay or c.pay_pick()) + '</main>' + extra


def seg_local(items, sel):
    return '<div class="dk-seg">' + ''.join(f'<button class="{"is-sel" if k == sel else ""}">{lab}</button>' for k, lab in items) + '</div>'


# ------------------------------------------------------------------ split
@frame('SplitSheet', group=F, state='normal', title='Split: equal, one tap per count')
def split_sheet():
    people = ''.join(f'<button class="{"is-sel" if n == 3 else ""}" dir="ltr">{n}</button>' for n in (2, 3, 4, 5, 6))
    prev = ''.join(
        f'<div class="dk-person"><span class="dk-person__n" dir="ltr">{i}</span><div><b>{t("split.person", n=num(i))}</b><small>{t("pay.cash")} {rs(cash)} · {t("pay.card")} {rs(card)}</small></div>{money(cash)}</div>'
        for i, cash, card in [(1, 2208, 1998), (2, 2208, 1998), (3, 2208, 2000)])
    body = (seg_local([('eq', t('split.equal')), ('items', t('split.items')), ('amt', t('split.amount'))], 'eq')
            + f'<div class="dk-fld"><label>{t("split.people")}</label><div class="dk-chips">{people}</div></div>'
            + f'<div class="dk-people">{prev}</div>'
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{t("split.sub", n=rs(6624))}</div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--xl tk-btn--primary">{ico("split")}{t("split.go", n=num(3))} {kbd("Enter")}</button>'
    return c.page('SplitSheet', base(extra=c.scrim() + c.sheet(t('split.title'), c.ident_title(B['T7']), body, foot, width=820)))


@frame('SplitItems', group=F, state='error', title='Split by items · not all placed')
def split_items():
    rows = [('Chicken Karahi · Full', 2200, 1), ('Seekh Kabab ×6', 900, 2), ('Naan ×2', 120, 1), ('Naan ×2', 120, 2), ('Naan ×2', 120, None),
            ('Raita', 120, 1), ('Raita', 120, None), ('Paye', 1450, 3), ('Soft drink ×4', 560, 3)]
    h = []
    for name, amt, p in rows:
        chips = ''.join(f'<button class="{"is-sel" if p == i else ""}" style="min-width:64px; min-height:52px" dir="ltr">{i}</button>' for i in (1, 2, 3))
        h.append(f'<div class="dk-ln" style="grid-template-columns:1fr auto auto; min-height:64px{"; background:var(--warn-tint)" if p is None else ""}"><span class="n">{c.iname(name.split(" ×")[0])}{" ×" + name.split(" ×")[1] if " ×" in name else ""}</span>{money(amt)}<div class="dk-chips" style="gap:6px">{chips}</div></div>')
    body = (seg_local([('eq', t('split.equal')), ('items', t('split.items')), ('amt', t('split.amount'))], 'items')
            + f'<div class="tk-hint">{ico("info", "ico ico--sm")}{t("split.drag")}</div>'
            + f'<div class="dk-lines" style="flex:none">{"".join(h)}</div>'
            + f'<div class="dk-why">{ico("warn")}{t("split.unplaced", n=num(2))}</div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--xl tk-btn--primary" aria-disabled="true">{t("split.place_first")}</button>'
    return c.page('SplitItems', base(extra=c.scrim() + c.sheet(t('split.title'), c.ident_title(B['T7']), body, foot, width=900)))


def split_people(cur=2):
    ppl = [
        (1, 'done', t('split.paid_by', n=t('pay.cash')), 2208),
        (2, 'now' if cur == 2 else 'wait', t('split.now'), 1998),
        (3, 'wait', t('split.waiting'), 2208),
    ]
    out = []
    for i, st, sub, amt in ppl:
        cls = 'dk-person' + (' dk-person--done' if st == 'done' else '') + (' is-sel' if st == 'now' else '')
        mark = ico('check') if st == 'done' else num(i)
        out.append(f'<div class="{cls}"><span class="dk-person__n">{mark}</span><div><b>{t("split.person", n=num(i))}</b><small>{sub}</small></div>{money(amt)}</div>')
    return '<div class="dk-people">' + ''.join(out) + '</div>'


@frame('SplitPay', group=F, state='normal', title='Split 3 ways · person 2 by card')
def split_pay():
    body = (split_people() + c.methods('card', 2208, 1998, compact=True)
            + f'<div class="dk-lane dk-lane--on"><div class="dk-lane__h">{ico("card")}<span>{t("card.on")}</span><span class="num">0:18</span></div></div>'
            + f'<div class="dk-fld"><label>{t("card.code")}</label><div class="dk-ref"><span>{ico("card")}</span><b dir="ltr">73Q 06</b><span class="cur"></span></div></div>'
            + c.pad())
    foot = f'<div class="row" style="justify-content:space-between; font-weight:700"><span>{t("split.left", n=num(2), m=rs(4206))}</span><button class="tk-btn">{ico("split")}{t("split.undo")}</button></div><button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid">{ico("check")}{t("pay.paid")} · {t("split.person", n=num(2))} {kbd("Enter")}</button>'
    pay = c.pay_shell(body, foot)
    return c.page('SplitPay', base(pay=pay, bill=c.bill_col(method='card', head_chip=chip(t('desk.badge.partly'), 'info', 'split'))))


@frame('SplitUrdu', lang='ur', group=F, state='urdu', title='Split pay · Urdu RTL')
def split_ur():
    return split_pay().replace('SplitPay', 'SplitUrdu')


# ------------------------------------------------------------------ discount + approval
def disc_body(limit_ok=False):
    sub = t('disc.round_sub', n=rs(24)) if limit_ok else t('disc.round_sub_ask', n=rs(24))
    return (f'<div class="dk-round">{ico("percent")}<div><b>{t("disc.round", n=rs(6600))}</b><small class="muted" style="display:block; font-weight:600">{sub}</small></div><button class="tk-btn tk-btn--lg tk-btn--ok">{ico("shield")}{t("disc.ask_short")} {kbd("R")}</button></div>'
            + f'<div class="tk-sec">{t("disc.or")}</div>'
            + seg_local([('amt', t('disc.amount')), ('pct', t('disc.percent'))], 'pct')
            + f'<div class="dk-in is-focus" style="min-height:72px"><span>{t("disc.percent")}</span><b class="money" dir="ltr" style="margin-inline-start:auto; font:800 34px/1 var(--font-sans)">10 %</b><span class="muted" dir="ltr" style="font-weight:700">− Rs 571</span></div>'
            + f'<div class="dk-fld"><label>{t("disc.reason")}</label>{c.reasons(["disc.r.regular", "disc.r.staff", "disc.r.owner", "disc.r.complaint", "disc.r.round", "disc.r.other"], "disc.r.regular")}</div>'
            + f'<div class="dk-kv dk-kv--b">{t("disc.new_total")}{money(5961)}</div>')


@frame('DiscountSheet', group=F, state='normal', title='Round-off in one tap, or ask a manager')
def discount_sheet():
    foot = f'<span class="muted" style="font-weight:600; max-width:360px">{t("disc.needs")}</span><button class="tk-btn tk-btn--xl tk-btn--primary">{ico("shield")}{t("disc.ask")}</button>'
    return c.page('DiscountSheet', base(extra=c.scrim() + c.sheet(t('disc.title'), c.ident_title(B['T7']) + ' · ' + t('bill.total_cash') + ' Rs 6,624', disc_body(), foot, width=820)))


@frame('DiscountWaiting', group=F, state='waiting', title='Discount asked · bill steps aside · next bill opens')
def discount_waiting():
    t7 = dict(B['T7']); t7['waiting'] = True; t7['age'] = 1
    order = [k for k in c.ORDER if k != 'T7']
    rail = c.rail(order=order, sel='T4+T5', waiting=('F2', t7))
    bill = c.bill_col(B['T4'], lines=[(1, 'Chicken Karahi · Full', 2200, None), (6, 'Naan', 360, None), (2, 'Raita', 240, None), (1, 'Lassi', 250, None), (1, 'Mineral water', 100, None)], already=1462)
    toast = c.toast(f'{ico("shield")} {t("disc.moved", n=num("T7"))}', tone='', btn=t('disc.open'))
    return c.page('DiscountWaiting', base(rail=rail, bill=bill, pay=c.pay_pick(cash=2192, card=1846), top=dict(req=2), extra=toast))


@frame('DiscountApproved', group=F, state='normal', title='Approved on the manager’s phone · back on top')
def discount_approved():
    t7 = dict(B['T7']); t7['approved'] = True; t7['amt'] = 5961; t7['age'] = 12
    order = [t7] + [k for k in c.ORDER if k != 'T7']
    rail = c.rail(order=order, sel='T7')
    bill = c.bill_col(method=None, disc=(571, t('disc.r.regular')), head_chip=chip(t('desk.badge.approved'), 'ok', 'check'))
    toast = c.toast(f'{ico("check")} {t("disc.approved", m=c.nm("Imran"), n=rs(571), b=num("T7"))}', btn=None, style='bottom:120px; inset-inline-end:24px; width:620px;')
    return c.page('DiscountApproved', base(rail=rail, bill=bill, pay=c.pay_pick(cash=5961, card=5396), extra=toast))


@frame('DiscountUrdu', lang='ur', group=F, state='urdu', title='Discount · Urdu RTL')
def discount_ur():
    return discount_sheet().replace('DiscountSheet', 'DiscountUrdu')


# ------------------------------------------------------------------ paid today, reopen, give back
PAID = [('T7', 'dine_in', 'AC1-S000419', '2:04 PM', 'cash', 6624, 'Sana'), ('48', 'takeaway', 'AC1-S000418', '2:02 PM', 'card', 1210, 'Sana'),
        ('T10', 'dine_in', 'AC1-S000417', '2:01 PM', 'card', 3890, 'Sana'), ('LEB 118', 'parking', 'AC1-S000416', '1:58 PM', 'cash', 990, 'Sana'),
        ('47', 'takeaway', 'AC1-S000415', '1:57 PM', 'cash', 640, 'Ali'), ('T5', 'dine_in', 'AC1-S000414', '1:55 PM', 'cash', 2730, 'Ali'),
        ('T1', 'dine_in', 'AC1-S000413', '1:51 PM', 'card', 4410, 'Ali')]


def paid_rows(sel='T7', reopened=False):
    h = [c.sec('checkc', t('desk.paid_today'), 132, 'ok')]
    for i, ty, inv, tme, how, amt, who in PAID:
        plate = ty == 'parking'
        cls = f'dk-row dk-t--{ty}' + (' is-sel' if i == sel else '')
        badge = f'<span class="dk-id{" dk-id--plate" if plate else ""}" dir="ltr">{i}</span>'
        hw = chip(t('pay.cash'), '', 'cash') if how == 'cash' else chip(t('pay.card'), 'info', 'card')
        extra = chip(t('paid.reopened'), 'warn', 'undo') if (reopened and i == sel) else ''
        h.append(f'<button class="{cls}">{badge}<span class="dk-row__m"><b class="mono" dir="ltr" style="text-align:start">{inv}</b><small>{tm(tme)} · {c.nm(who)}</small></span><span class="dk-row__r">{money(amt)}<span class="row" style="gap:6px">{extra}{hw}</span></span></button>')
    return ''.join(h)


def paid_panel():
    acts = (f'<button class="tk-btn tk-btn--xl tk-btn--block">{ico("print")}{t("paid.duplicate", n=num(2))} {kbd("P")}</button>'
            f'<button class="tk-btn tk-btn--lg tk-btn--block">{ico("undo")}{t("paid.return")}<span class="tk-chip tk-chip--warn" style="height:24px; font-size:13px">{ico("shield")}</span></button>'
            f'<button class="tk-btn tk-btn--lg tk-btn--block">{ico("repeat")}{t("paid.reopen")}<span class="tk-chip tk-chip--warn" style="height:24px; font-size:13px">{ico("shield")}</span></button>'
            f'<button class="tk-btn tk-btn--lg tk-btn--block">{ico("eye")}{t("bill.more.screen")}</button>')
    facts = [(t('done.invoice'), '<span class="mono" dir="ltr">AC1-S000419</span>'), (t('done.fiscal'), '<span class="mono" dir="ltr">PRA-7F3K-2291</span> ' + chip('✓', 'ok')),
             (t('paid.col.time'), tm('2:04 PM')), (t('paid.col.by'), c.nm('Sana')),
             (t('done.method'), f'{t("pay.cash")} {rs(6624)} · {t("pay.gave")} {rs(10000)} · {t("pay.change")} {rs(3376)}'),
             (ico('print', 'ico ico--sm'), chip(t('done.receipt'), 'ok'))]
    body = f'<div class="dk-done__hero" style="padding:14px">{ico("checkc")}<b>{t("done.paid", n=rs(6624))}</b></div><dl class="dk-facts">' + ''.join(f'<dt>{a}</dt><dd>{b}</dd>' for a, b in facts) + '</dl>'
    return c.pay_shell(body, acts)


@frame('PaidToday', group=F, state='normal', title='Paid today: find, print again, reopen, return')
def paid_today():
    rail = c.rail(seg_sel='paid', body=paid_rows())
    bill = c.bill_col(method='cash', acts=False, head_chip=chip(t('done.paid', n=rs(6624)), 'ok', 'check'))
    return c.page('PaidToday', base(rail=rail, bill=bill, pay=paid_panel()))


@frame('PaidTodaySearch', group=F, state='normal', title='Paid today · search by bill no.')
def paid_search():
    body = c.sec('search', t('desk.found', n=num(1))) + ''.join(paid_rows().split('</button>')[0:1]).replace(c.sec('checkc', t('desk.paid_today'), 132, 'ok'), '') + '</button>'
    rail = c.rail(seg_sel='paid', q='419', body=body)
    bill = c.bill_col(method='cash', acts=False, head_chip=chip(t('done.paid', n=rs(6624)), 'ok', 'check'))
    return c.page('PaidTodaySearch', base(rail=rail, bill=bill, pay=paid_panel()))


@frame('ReopenSheet', group=F, state='waiting', title='Reopen: reason → manager approves on phone')
def reopen_sheet():
    rail = c.rail(seg_sel='paid', body=paid_rows())
    bill = c.bill_col(method='cash', acts=False)
    body = (f'<p class="muted" style="margin:0; font-size:17px">{t("reopen.sub")}</p>'
            + f'<div class="dk-fld"><label>{t("disc.reason")}</label>{c.reasons(["reopen.r.wrong_item", "reopen.r.wrong_mode", "reopen.r.returned", "reopen.r.price", "reopen.r.other"], "reopen.r.returned", cols=2)}</div>'
            + f'<div class="dk-fld"><label>{t("common.note")}</label><div class="dk-in"><span dir="auto">Paye returned — too cold</span></div></div>'
            + f'<div class="dk-wait"><span class="dk-wait__ring num">1′</span><div><b>{t("disc.sent", n=num(1))}</b><small>{t("disc.needs")}</small></div><button class="tk-btn">{t("disc.withdraw")}</button></div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.close")}</button><button class="tk-btn tk-btn--xl tk-btn--primary" aria-disabled="true">{ico("clock")}{t("desk.badge.waiting")}</button>'
    return c.page('ReopenSheet', base(rail=rail, bill=bill, pay=paid_panel(), extra=c.scrim() + c.sheet(t('reopen.title', n='<span class="mono" dir="ltr">AC1-S000419</span>'), c.ident_title(B['T7']), body, foot, width=820)))


@frame('ReopenGiveBack', group=F, state='normal', title='Reopened · item off · give money back')
def reopen_give_back():
    lines = [(1, 'Chicken Karahi · Full', 2200, None), (1, 'Seekh Kabab ×6', 900, None), (6, 'Naan', 360, None), (2, 'Raita', 240, None),
             (1, 'Paye', 1450, None, True), (4, 'Soft drink', 560, None)]
    bill = c.bill_col(method='cash', lines=lines, sub=4260, head_chip=chip(t('paid.reopened'), 'warn', 'undo'), count=14)
    body = (f'<div class="tk-banner tk-banner--warn" style="border-radius:14px">{ico("undo")}<span>{t("reopen.give_back_sub", n=rs(4942), m=rs(6624))}</span></div>'
            + c.methods('cash', 4942, 4473, compact=True)
            + f'<div class="tk-change tk-change--short" style="padding:18px"><span>{t("reopen.give_back")}</span>{money(1682)}</div>'
            + f'<div class="dk-give" style="color:var(--danger)">{t("pay.notes")} {"".join(c.breakdown(1682))}</div>'
            + f'<dl class="dk-facts"><dt>{t("done.invoice")}</dt><dd><span class="mono" dir="ltr">AC1-C000031</span> {chip("credit note", "warn")}</dd><dt>{t("trail.col.ok")}</dt><dd>{c.nm("Imran")} · Imran’s phone · {tm("2:09 PM")}</dd></dl>')
    foot = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--danger dk-paid">{ico("cash")}{t("reopen.give_back_btn")} {kbd("Enter")}</button>'
    rail = c.rail(seg_sel='paid', body=paid_rows(reopened=True))
    return c.page('ReopenGiveBack', base(rail=rail, bill=bill, pay=c.pay_shell(body, foot)))


# ------------------------------------------------------------------ mixed payment + card code fix
def pay_rows(card_btn=True):
    """Payments already on the bill. Own cash in the last 2 min = Undo (no manager); anything else = shield (DG-5)."""
    shield = '<span class="tk-chip tk-chip--warn" style="height:24px; font-size:13px">' + ico("shield") + '</span>'
    card = (f'<div class="dk-person dk-person--done"><span class="dk-person__n">{ico("card")}</span><div><b>{t("card.check_ref", n="<span class=mono dir=ltr>48K29</span>")}</b><small>{c.nm("Sana")} · {tm("2:05 PM")}</small></div>{money(3000)}'
            + (f'<button class="tk-btn" style="min-height:48px">{ico("edit")}{t("fixref.go")}{shield}</button>' if card_btn else '') + '</div>')
    cash = (f'<div class="dk-person dk-person--done"><span class="dk-person__n">{ico("cash")}</span><div><b>{t("pay.cash")}</b><small>{c.nm("Sana")} · {tm("2:06 PM")}</small></div>{money(1000)}'
            f'<button class="tk-btn" style="min-height:48px">{ico("undo")}{t("rm.undo", t=num("1:22"))}</button></div>')
    return (f'<div class="tk-sec">{t("rm.title")}</div>' + card + cash
            + f'<div class="tk-hint">{ico("shield", "ico ico--sm")}{t("rm.undo_note")}</div>')


def mixed_pay():
    body = (pay_rows()
            + c.methods('cash', 2310, 2091, compact=True, qramt=2091)
            + f'<div class="dk-due"><span>{t("pay.to_pay")}</span>{money(2310)}</div>' + c.notes(2310, 'exact')
            + f'<div class="tk-tendered"><span>{t("pay.gave")}</span>{money(2310)}</div><div class="tk-change"><span>{t("pay.change")}</span>{money(0)}</div>')
    foot = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid">{ico("check")}{t("pay.paid")} {kbd("Enter")}</button>'
    return c.pay_shell(body, foot)


@frame('MixedPay', group=F, state='normal', title='Part card, part cash · own cash undo 2 min, card change needs a manager')
def mixed():
    return c.page('MixedPay', base(pay=mixed_pay(), bill=c.bill_col(method='cash', already=None, head_chip=chip(t('desk.badge.partly'), 'info', 'split'))))


@frame('FixCardCode', group=F, state='waiting', title='Fix a wrong card code · manager approves on phone')
def fix_code():
    body = (f'<div class="dk-fld"><label>{t("fixref.was")}</label><div class="dk-ref dk-ref--err"><span>{ico("card")}</span><b dir="ltr">48K29</b></div></div>'
            + f'<div class="dk-fld"><label>{t("fixref.now")}</label><div class="dk-ref"><span>{ico("card")}</span><b dir="ltr">{c.CARD_CODE}</b><span class="cur"></span></div><small class="muted" style="font-size:15px; font-weight:600">{t("card.code_hint")}</small></div>'
            + f'<div class="dk-wait"><span class="dk-wait__ring">{ico("phone")}</span><div><b>{t("disc.needs")}</b></div></div>')
    d = c.dlg(t('fixref.title'), t('fixref.sub', n=rs(3000)), body,
              f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--lg tk-btn--primary">{ico("shield")}{t("rm.ask")}</button>', width=680)
    return c.page('FixCardCode', base(pay=mixed_pay(), bill=c.bill_col(method='cash'), extra=c.scrim() + d))


# ------------------------------------------------------------------ petty cash, drawer
def petty_body(amount=400, over=False, cat='petty.c.ice', to='Ice factory boy'):
    cats = ''.join(f'<button class="{"is-sel" if k == cat else ""}">{t(k)}</button>' for k in ['petty.c.ice', 'petty.c.supplies', 'petty.c.gas', 'petty.c.transport', 'petty.c.utilities', 'petty.c.other'])
    lim = (f'<div class="dk-why">{ico("shield")}{t("petty.limit_over", n=rs(c.PETTY_LIMIT))}</div>' if over else f'<div class="dk-why" style="color:var(--ok)">{ico("checkc")}{t("petty.limit_ok", n=rs(c.PETTY_LIMIT))}</div>')
    return (seg_local([('out', t('petty.out')), ('in', t('petty.in')), ('adv', t('petty.adv'))], 'out')
            + f'<div class="dk-fld"><label>{t("petty.what")}</label><div class="dk-reasons">{cats}</div></div>'
            + f'<div class="dk-fld"><label>{t("petty.amount")}</label><div class="dk-in is-focus">{ico("cash")}{money(amount)}</div></div>'
            + f'<div class="dk-fld"><label>{t("petty.to")}</label><div class="dk-in"><span dir="auto">{to}</span></div></div>' + lim)


@frame('PettySheet', group=F, state='normal', title='Petty cash: ice in 3 taps (limit = one branch setting)')
def petty():
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--xl tk-btn--primary">{ico("drawer")}{t("petty.save", n=rs(400))}</button>'
    return c.page('PettySheet', base(extra=c.scrim() + c.sheet(t('petty.title'), t('shift.since', t=tm('12:45 PM'), n=rs(5000)), petty_body(), foot, width=820)))


@frame('PettyWaiting', group=F, state='waiting', title='Petty over the limit · manager approves')
def petty_wait():
    body = petty_body(6500, over=True, cat='petty.c.gas', to='Gas agency') + f'<div class="dk-wait"><span class="dk-wait__ring num">2′</span><div><b>{t("disc.sent", n=num(2))}</b><small>{t("disc.needs")}</small></div><button class="tk-btn">{t("disc.withdraw")}</button></div>'
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.close")}</button><button class="tk-btn tk-btn--xl tk-btn--primary" aria-disabled="true">{ico("clock")}{t("desk.badge.waiting")}</button>'
    return c.page('PettyWaiting', base(extra=c.scrim() + c.sheet(t('petty.title'), t('shift.since', t=tm('12:45 PM'), n=rs(5000)), body, foot, width=820)))


@frame('DrawerOpen', group=F, state='normal', title='Open drawer without a sale')
def drawer():
    d = c.dlg(t('drawer.title'), t('drawer.p'), c.reasons(['drawer.r.change', 'drawer.r.check', 'drawer.r.other'], 'drawer.r.change'),
              f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--lg tk-btn--primary">{ico("drawer")}{t("drawer.go")}</button>', width=680)
    return c.page('DrawerOpen', base(extra=c.scrim() + d))


# ------------------------------------------------------------------ shift: close (note count), result, handover
NOTES = [(5000, 4), (1000, 23), (500, 11), (100, 47), (50, 18), (20, 12), (10, 9)]


def count_grid(sel=100):
    rows = ''.join(
        f'<div class="dk-cnt{" is-sel" if v == sel else ""}"><span class="note" dir="ltr">Rs {v:,}</span><button>{ico("minus")}</button><span class="n" dir="ltr">{n}</span><button>{ico("plus")}</button>{money(v * n)}</div>'
        for v, n in NOTES)
    rows += f'<div class="dk-cnt"><span class="note">{t("shift.coins")}</span><span></span><span class="n" dir="ltr" style="font-size:20px">Rs 70</span><span></span>{money(70)}</div>'
    return f'<div class="dk-count">{rows}</div>'


def counted():
    return sum(v * n for v, n in NOTES) + 70


def shift_side(show_cash=False):
    rows = [(t('shift.card'), money(48200)), (t('shift.cash'), money(counted() + 550) if show_cash else f'<span class="muted" style="margin-inline-start:auto; font-weight:700">{t("desk.take.cash_hidden")}</span>'),
            (t('shift.petty'), money(-400)), (t('shift.advances'), money(1000)),
            (t('ver.shift'), chip(t('ver.total', n=num(3), m=rs(8420)), 'warn', 'qr'))]
    return f'<div class="dk-card"><h2>{ico("cash")}{t("shift.takings")}</h2>' + ''.join(f'<div class="dk-kv">{a}{b}</div>' for a, b in rows) + '</div>'


def shift_top():
    return c.top(ctx=('user', t('shift.mine'), t('shell.ctx.shift', t=tm('12:45 PM'))))


@frame('ShiftClose', group=F, state='normal', title='Close shift: count by note, blind')
def shift_close():
    total = counted()
    main = (f'<div class="dk-h"><div><h1>{t("shift.close_t")}</h1><p>{t("shift.close_p")}</p></div><button class="tk-btn tk-btn--lg">{ico("user")}{t("shift.handover")}</button></div>'
            + count_grid() + f'<div class="dk-sum"><span>{t("shift.counted")}</span>{money(total)}</div>'
            + f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--primary">{t("shift.count_done")} {kbd("Enter")}</button>')
    side = shift_side() + f'<div class="dk-card"><h2>{ico("info")}{t("shift.mine")}</h2><p>{t("shift.since", t=tm("12:45 PM"), n=rs(5000))}</p></div>'
    return c.page('ShiftClose', shift_top() + f'<main class="dk-page"><div class="dk-main">{main}</div><div class="dk-side">{side}</div></main>')


@frame('ShiftCloseResult', group=F, state='error', title='Cash difference · reason required')
def shift_result():
    total = counted()
    exp = total + 550
    diff = (f'<div class="dk-diff"><div><small>{t("shift.counted")}</small>{money(total)}</div><div><small>{t("shift.expected")}</small>{money(exp)}</div>'
            f'<div class="is-short"><small>{t("shift.diff")} · {t("shift.short")}</small>{money(-550)}</div></div>')
    main = (f'<div class="dk-h"><div><h1>{t("shift.diff")}</h1><p>{t("shift.signoff")}</p></div></div>' + diff
            + f'<div class="dk-fld"><label>{t("shift.why", n=rs(500))}</label>{c.reasons(["shift.r.change", "shift.r.petty", "shift.r.card_as_cash", "shift.r.unknown", "shift.r.count_again"], "shift.r.change")}</div>'
            + f'<div class="dk-fld"><label>{t("common.note")}</label><div class="dk-in"><span dir="auto">Gave 1000 instead of 500 at T6, I think</span></div></div>'
            + f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--primary">{ico("shield")}{t("shift.close_btn")}</button>')
    side = shift_side(show_cash=True)
    return c.page('ShiftCloseResult', shift_top() + f'<main class="dk-page"><div class="dk-main">{main}</div><div class="dk-side">{side}</div></main>')


@frame('ShiftCloseUrdu', lang='ur', group=F, state='urdu', title='Close shift · Urdu RTL')
def shift_close_ur():
    return shift_close().replace('ShiftClose', 'ShiftCloseUrdu')


@frame('ShiftHandover', group=F, state='normal', title='Hand over the drawer mid-rush')
def shift_handover():
    ppl = ''.join(f'<button class="{"is-sel" if n == "Ali" else ""}">{c.nm(n)}</button>' for n in ['Ali', 'Nadia', 'Kamran'])
    main = (f'<div class="dk-h"><div><h1>{t("shift.handover_t")}</h1><p>{t("shift.handover_p")}</p></div></div>'
            + f'<div class="dk-fld"><label>{t("shift.handover_to")}</label><div class="dk-reasons">{ppl}</div></div>'
            + count_grid(sel=1000) + f'<div class="dk-sum"><span>{t("shift.counted")}</span>{money(counted())}</div>'
            + f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--primary">{ico("switch")}{t("shift.handover_btn", n=c.nm("Ali"))}</button>')
    return c.page('ShiftHandover', shift_top() + f'<main class="dk-page"><div class="dk-main">{main}</div><div class="dk-side">{shift_side()}</div></main>')


# ------------------------------------------------------------------ rider cash (delivery, design-ahead: GAPS G-14)
RIDER_ORDERS = [('D12', 'Model Town · H 41', 'cod', 1320, True), ('D14', 'Lake City · B-112', 'cod', 2480, True), ('D15', 'Lake City · C-7', 'prepaid', 0, True),
                ('D17', 'Raiwind Rd · Plot 9', 'cod', 1650, True), ('D18', 'Lake City · A-203', 'cod', 960, True), ('D19', 'DHA Ph 6 · 88-B', 'returned', 0, False)]


def rider_rail():
    rows = []
    for name, n, amt, since, sel in [('Faisal', 6, 6410, '1:10 PM', True), ('Owais', 2, 1870, '1:40 PM', False), ('Asad', 1, 740, '1:52 PM', False)]:
        cls = 'dk-row dk-t--delivery' + (' is-sel' if sel else '')
        rows.append(f'<button class="{cls}"><span class="dk-id">{ico("bike", "ico ico--lg")}</span><span class="dk-row__m"><b>{c.nm(name)}</b><small>{t("rider.orders", n=num(n))} · {t("rider.out", t=tm(since))}</small></span><span class="dk-row__r">{money(amt)}</span></button>')
    return c.sec('bike', t('desk.riders'), 3, 'ok') + ''.join(rows)


def rider_bill():
    h = []
    for i, addr, kind, amt, ok in RIDER_ORDERS:
        ch = {'cod': chip(t('rider.cod'), 'warn', 'cash'), 'prepaid': chip(t('rider.prepaid'), 'ok', 'check'), 'returned': chip(t('rider.returned'), 'danger', 'undo')}[kind]
        mark = ico('checkc') if ok else ico('x')
        h.append(f'<div class="dk-ln" style="grid-template-columns:40px 90px 1fr auto auto; min-height:64px"><span style="color:{"var(--ok)" if ok else "var(--danger)"}">{mark}</span><span class="mono" dir="ltr" style="font-weight:800">{i}</span><span class="n">{addr}</span>{ch}{money(amt)}</div>')
    return (f'<section class="dk-bill"><div class="dk-bh dk-t--delivery"><span class="dk-id">{ico("bike", "ico ico--lg")}</span><div><h1>{c.nm("Faisal")}</h1><div class="dk-bh__m"><span>{t("rider.sub", n=num(6), m=rs(6410))}</span><span>{ico("clock")}{t("rider.out", t=tm("1:10 PM"))}</span></div></div></div>'
            f'<div class="dk-lines"><div class="dk-lines__h"><span>{t("rider.title")}</span><span>{t("rider.orders", n=num(6))}</span></div>{"".join(h)}</div>'
            f'<div class="dk-fisc dk-fisc--warn">{ico("info")}{t("rider.later")}</div></section>')


@frame('RiderSettle', group=F, state='later', title='LATER (not pilot) · Rider back with cash for 6 orders')
def rider():
    body = (f'<div class="dk-due"><span>{t("rider.should")}</span>{money(6410)}</div>' + c.notes(6410, 6400)
            + f'<div class="tk-tendered"><span>{t("rider.brought")}</span>{money(6400)}</div>'
            + f'<div class="tk-change tk-change--short"><span>{t("pay.short")}</span>{money(10)}</div>'
            + f'<div class="dk-why">{ico("warn")}{t("rider.short", n=rs(10))}</div>' + c.pad())
    foot = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid">{ico("check")}{t("rider.settle", n=num(5), m=rs(6400))} {kbd("Enter")}</button>'
    rail = c.rail(seg_sel='riders', riders=3, body=rider_rail())
    return c.page('RiderSettle', c.top() + '<main class="dk-body">' + rail + rider_bill() + c.pay_shell(body, foot) + '</main>'
                  + c.sticky('LATER — not in the pilot set. Design ahead of spec: delivery order type, rider, address and rider settlement have no spec today (05 §1.3 out of scope). GAPS G-14.', 'bottom:60px; inset-inline-start:580px'))


@frame('CardDeclinedCheck', group=F, state='error', title='“Declined” asks about the slip first')
def card_declined():
    d = c.dlg(t('card.failed') + '?', t('card.declined_q'), '',
              f'<button class="tk-btn tk-btn--lg">{ico("x")}{t("card.failed")}</button><button class="tk-btn tk-btn--lg tk-btn--primary">{ico("check")}{t("card.code")}</button>', width=700)
    return c.page('CardDeclinedCheck', base(pay=c.pay_card(), bill=c.bill_col(method='card'), extra=c.scrim() + d))


@frame('DeskPaidElsewhere', group=F, state='error', title='Another desk already took this bill')
def paid_elsewhere():
    err = t('desk.paid_elsewhere', n=c.nm('Ali'), t=tm('2:05 PM'))
    return c.page('DeskPaidElsewhere', base(pay=c.pay_cash(err=err, round_hint=False, done_disabled=True), bill=c.bill_col(method='cash', head_chip=chip(t('done.paid', n=rs(6624)), 'ok', 'check'))))
