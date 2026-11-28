"""Cash desk home: rail · bill · pay, in every state."""
import core as c
from core import t, ico, money, rs, num, tm, chip, kbd, B
from registry import frame

D = 'Desk'


def desk(body, **top):
    return c.top(**top) + body


@frame('DeskEmpty', group=D, state='empty', title='Nothing to pay')
def desk_empty():
    body = '<main class="dk-body">' + c.rail('empty', n_pay=0) + c.idle_col() + c.pay_pick(disabled=True) + '</main>'
    return c.page('DeskEmpty', desk(body, desk_count=0))


@frame('DeskHome', group=D, state='normal', title='Queue, no bill picked')
def desk_home():
    body = '<main class="dk-body">' + c.rail(sel=None) + c.idle_col() + c.pay_pick(disabled=True) + '</main>'
    return c.page('DeskHome', desk(body, req=1))


@frame('DeskBill', group=D, state='normal', title='Bill open · cash or card?')
def desk_bill():
    body = '<main class="dk-body">' + c.rail() + c.bill_col() + c.pay_pick() + '</main>'
    return c.page('DeskBill', desk(body, req=1))


@frame('DeskPayCash', group=D, state='normal', title='Cash · notes · live change')
def desk_pay_cash():
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='cash') + c.pay_cash() + '</main>'
    return c.page('DeskPayCash', desk(body, req=1))


@frame('DeskPayCashShort', group=D, state='error', title='Customer gave too little')
def desk_pay_short():
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='cash') + c.pay_cash(gave=6000, sel=None, round_hint=False) + '</main>'
    return c.page('DeskPayCashShort', desk(body, req=1))


@frame('DeskPaid', group=D, state='normal', title='Paid · change to give · next bill')
def desk_paid():
    order = [k for k in c.ORDER if k != 'T7']
    body = '<main class="dk-body">' + c.rail(order=order, sel=None) + c.bill_col(method='cash', acts=False, head_chip=chip(t('done.paid', n=rs(6624)), 'ok', 'check')) + c.pay_done() + '</main>'
    return c.page('DeskPaid', desk(body, req=1, desk_count=7))


@frame('DeskPrintFailed', group=D, state='error', title='Paid, receipt did not print')
def desk_print_failed():
    order = [k for k in c.ORDER if k != 'T7']
    body = '<main class="dk-body">' + c.rail(order=order, sel=None) + c.bill_col(method='cash', acts=False) + c.pay_done(printed='failed') + '</main>'
    return c.page('DeskPrintFailed', desk(body, desk_count=7))


@frame('DeskPayCard', group=D, state='normal', title='Card · on the machine · approval code')
def desk_pay_card():
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='card') + c.pay_card() + '</main>'
    return c.page('DeskPayCard', desk(body, req=1))


@frame('DeskCardBadCode', group=D, state='error', title='Approval code too short')
def desk_card_bad():
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='card') + c.pay_card(code='48291', err=True) + '</main>'
    return c.page('DeskCardBadCode', desk(body, req=1))


@frame('DeskCardBusy', group=D, state='waiting', title='One card machine, already with T9')
def desk_card_busy():
    b = B['T11']
    lines = [(1, 'Chicken Tikka', 1150, None), (4, 'Naan', 240, None), (2, 'Lassi', 500, None), (1, 'Raita', 120, None)]
    body = '<main class="dk-body">' + c.rail(sel='T11') + c.bill_col(b, method='card', lines=lines) + c.pay_card('busy', due=2111, cash=2436) + '</main>'
    return c.page('DeskCardBusy', desk(body, req=1))


@frame('DeskBlocked', group=D, state='error', title='Can’t close: void waiting')
def desk_blocked():
    b = B['T2']
    lines = [(1, 'Chicken Karahi · Full', 2200, None), (8, 'Naan', 480, None), (1, 'Seekh Kabab ×6', 900, 'void'), (2, 'Soft drink', 280, None)]
    body = '<main class="dk-body">' + c.rail(sel='T2') + c.bill_col(b, method='cash', lines=lines) + c.pay_cash(due=4280, gave=5000, sel=5000, round_hint=False, why='pay.why.void', card=3875) + '</main>'
    return c.page('DeskBlocked', desk(body, req=1))


@frame('DeskTotalChanged', group=D, state='error', title='Bill changed while paying')
def desk_total_changed():
    err = t('pay.total_changed', n=rs(5680))
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='cash') + c.pay_cash(err=err, gave=10000, round_hint=False, done_disabled=True) + '</main>'
    return c.page('DeskTotalChanged', desk(body, req=1))


@frame('DeskRush', group=D, state='rush', title='25 bills waiting · dense rail')
def desk_rush():
    body = '<main class="dk-body">' + c.rail('rush', sel='T4+T5', n_pay=25) + c.bill_col(B['T4'], method='cash', already=1462,
           lines=[(1, 'Chicken Karahi · Full', 2200, None), (6, 'Naan', 360, None), (2, 'Raita', 240, None), (1, 'Lassi', 250, None), (1, 'Mineral water', 100, None)], acts=True) + \
        c.pay_cash(due=2192, gave=2500, sel=2500, round_hint=False, card=1846) + '</main>'
    return c.page('DeskRush', desk(body, req=3, rush_n=25))


@frame('DeskSearch', group=D, state='normal', title='Type to find: “7”')
def desk_search():
    body = '<main class="dk-body">' + c.rail('search', q='7') + c.bill_col() + c.pay_pick() + '</main>'
    return c.page('DeskSearch', desk(body))


@frame('DeskOffline', group=D, state='offline', title='Hub offline · no money taken')
def desk_offline():
    body = c.banner('offline') + '<main class="dk-body">' + c.rail('offline') + c.bill_col(acts_disabled=True) + c.pay_pick(disabled=True, why='pay.why.offline') + '</main>'
    return c.page('DeskOffline', desk(body, live='off'))


@frame('DeskError', group=D, state='error', title='Bills didn’t load · payment refused')
def desk_error():
    body = '<main class="dk-body">' + c.rail('error', n_pay=0) + c.bill_col() + c.pay_cash(err=t('pay.err.title') + ' · ' + t('pay.err.retry'), round_hint=False) + '</main>'
    return c.page('DeskError', desk(body))


@frame('DeskNoShift', group=D, state='empty', title='No shift: the desk opens it')
def desk_no_shift():
    card = (f'<section class="dk-pay"><div class="dk-pay__b"><h2 class="dk-q">{t("shift.open_t")}</h2><p class="muted" style="margin:0; font-size:17px">{t("shift.open_p")}</p>'
            f'<div class="dk-fld"><label>{t("shift.start_cash")}</label><div class="dk-in is-focus">{ico("cash")}{money(5000)}</div></div>'
            f'<div class="dk-chips"><button>{t("shift.empty_drawer")}</button><button class="is-sel" dir="ltr">Rs 5,000</button><button dir="ltr">Rs 10,000</button></div>'
            f'<label class="row" style="font-weight:700; font-size:17px; min-height:56px">{ico("checkc")} {t("shift.this_drawer")}</label>{c.pad()}</div>'
            f'<div class="dk-pay__f"><button class="tk-btn tk-btn--xl tk-btn--block tk-btn--primary">{ico("cash")}{t("shift.open_btn", n=rs(5000))} {kbd("Enter")}</button></div></section>')
    body = c.banner('shift') + '<main class="dk-body">' + c.rail() + c.bill_col() + card + '</main>'
    return c.page('DeskNoShift', desk(body, ctx=c.ctx_noshift()))


@frame('DeskNoDay', group=D, state='empty', title='Day not started')
def desk_no_day():
    body = c.banner('day') + '<main class="dk-body">' + c.rail('empty', n_pay=0) + c.idle_col() + c.pay_pick(disabled=True) + '</main>'
    return c.page('DeskNoDay', desk(body, desk_count=0, ctx=c.ctx_noshift()))


@frame('DeskUrdu', lang='ur', group=D, state='urdu', title='Cash pay · Urdu RTL')
def desk_urdu():
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='cash') + c.pay_cash() + '</main>'
    return c.page('DeskUrdu', desk(body, req=1))


@frame('DeskRushUrdu', lang='ur', group=D, state='urdu', title='Rush · Urdu RTL')
def desk_rush_ur():
    return desk_rush().replace('DeskRush', 'DeskRushUrdu')


@frame('DeskCardUrdu', lang='ur', group=D, state='urdu', title='Card · Urdu RTL')
def desk_card_ur():
    body = '<main class="dk-body">' + c.rail() + c.bill_col(method='card') + c.pay_card() + '</main>'
    return c.page('DeskCardUrdu', desk(body, req=1))


# ------------------------------------------------------------------ tablet (manager / order taker) and phone
@frame('TabletDesk', device='tablet', group='Devices', state='normal', title='Tablet: queue + bill, pay as a sheet')
def tablet_desk():
    tabs = [('dine_in', 'tables', 'shell.tab.dine_in'), ('cashier', 'bill', 'shell.tab.cashier')]
    bar = f'<div style="flex:none; padding:0 0 12px"><button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok">{ico("cash")}{t("pay.how")} · {money(6624)} / {money(5996)}</button></div>'
    body = '<main class="dk-body">' + c.rail(sel='T7') + c.bill_col(method=None, acts=True).replace('</section>', bar + '</section>') + '</main>'
    return c.page('TabletDesk', c.top(tabs=tabs, ctx=('bill', t('shell.ctx.desk'), nm_short()), clock='2:04') + body, kind='tablet')


def nm_short():
    return t('shell.ctx.shift', t=tm('12:45'))


@frame('TabletPayAtTable', device='tablet', group='Devices', state='normal', title='Order taker pays T7 at the table')
def tablet_pay():
    tabs = [('dine_in', 'tables', 'shell.tab.dine_in'), ('cashier', 'bill', 'shell.tab.cashier')]
    body = '<main class="dk-body">' + c.bill_col(method='cash', acts=True) + c.pay_cash(show_pad=False) + '</main>'
    return c.page('TabletPayAtTable', c.top(tabs=tabs, ctx=('bill', t('bill.table', n=num(7)), t('shell.ctx.shift', t=tm('12:45'))), clock='2:04', me='Bilal') + body, kind='tablet')
