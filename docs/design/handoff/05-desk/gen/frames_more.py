"""29 Nov 2026 additions (owner answers OA-1…OA-9): QR / wallet pay + customer display, To verify, scan-to-open,
cash drop, phone verify."""
import core as c
from core import t, ico, money, rs, num, tm, chip, kbd, B
from registry import frame

F = 'Owner pilot additions'


def base(pay=None, rail=None, bill=None, top=None, extra='', pre=''):
    top = top or {}
    return c.top(**top) + pre + '<main class="dk-body">' + (rail or c.rail()) + (bill or c.bill_col()) + (pay or c.pay_pick()) + '</main>' + extra


WALLETS = ['qr.w.easypaisa', 'qr.w.jazzcash', 'qr.w.bank']   # each method has its own owner-uploaded static QR


def pay_qr(ref='TID 7041 3392 18', wallet='qr.w.easypaisa'):
    """Option A (owner 29 Nov): one QR / wallet button; the app is picked here and the customer screen shows THAT
    method's uploaded QR. Reference is required; the payment goes to To verify."""
    amt = c.bill_total(5710, 'qr')
    wallets = ''.join(f'<button class="{"is-sel" if k == wallet else ""}" style="gap:8px">{ico("qr", "ico ico--sm")}{t(k)}</button>' for k in WALLETS)
    body = (c.methods('qr', 6624, 5996, compact=True, qramt=amt)
            + f'<div class="dk-due"><span>{t("pay.to_pay")}<small>{t("pay.say")}</small></span>{money(amt)}</div>'
            + f'<div class="dk-fld"><label>{t("qr.wallet")}</label><div class="dk-reasons" style="grid-template-columns:repeat(3,1fr)">{wallets}</div></div>'
            + f'<div class="dk-qrbox"><span class="qr">{c.qr_svg("static-qr-easypaisa-of-the-restaurant", 112)}</span><div><b>{ico("tv", "ico ico--sm")} {t("qr.on_screen", n=t(wallet))}</b>{money(amt)}<small>{t("qr.on_screen_p", n=rs(amt))}</small></div></div>'
            + f'<div class="dk-fld"><label>{t("qr.ref")}</label><div class="dk-ref"><span>{ico("qr")}</span><b dir="ltr" style="font-size:28px; letter-spacing:.06em">{ref}</b><span class="cur"></span></div></div>'
            + f'<div class="tk-hint">{ico("shield", "ico ico--sm")}{t("qr.verify_note")}</div>')
    foot = f'<button class="tk-btn tk-btn--xl tk-btn--block tk-btn--ok dk-paid">{ico("check")}{t("qr.paid")} {kbd("Enter")}</button>'
    return c.pay_shell(body, foot)


@frame('DeskPayQR', group=F, state='normal', title='QR / wallet: pick the app → its QR on the customer screen → To verify')
def desk_pay_qr():
    return c.page('DeskPayQR', base(pay=pay_qr(), bill=c.bill_col(method='qr'), top=dict(req=1)))


@frame('DeskPayQRUrdu', lang='ur', group=F, state='urdu', title='QR / wallet · Urdu RTL')
def desk_pay_qr_ur():
    return c.page('DeskPayQRUrdu', base(pay=pay_qr(), bill=c.bill_col(method='qr'), top=dict(req=1)))


LINES_CD = [(1, 'Chicken Karahi Full · چکن کڑاہی فُل', 2200), (1, 'Seekh Kabab (6) · سیخ کباب', 900), (6, 'Naan · نان', 360), (2, 'Raita · رائتہ', 240), (1, 'Paye · پائے', 1450), (4, 'Soft drink · سافٹ ڈرنک', 560)]


def cd_left():
    rows = ''.join(f'<div class="cd-row"><span class="q num">{q}×</span><span>{n}</span>{money(p)}</div>' for q, n, p in LINES_CD)
    return f'<div class="cd-l"><h2>Table 7 · میز 7</h2>{rows}</div>'


@frame('CustomerDisplayQR', group=F, state='waiting', title='Customer screen: static QR + exact amount')
def cd_qr():
    r = (f'<div class="cd-r"><div style="font-size:30px; font-weight:800">{ico("qr")} Easypaisa · ایزی پیسہ</div><div style="font-size:26px; font-weight:700">{c.tr("cd.scan", "en")}</div>'
         f'<div class="tk-qr-img" style="width:420px;height:420px; background:#fff; border-radius:24px; display:grid; place-items:center">{c.qr_svg("static-qr-easypaisa-of-the-restaurant", 360)}</div>'
         f'<div class="big" dir="ltr">Rs {c.bill_total(5710, "qr"):,}</div><div style="font-size:24px; font-weight:700">{c.tr("cd.exact", "en")} · بالکل یہی رقم ادا کریں</div>'
         f'<div style="font-size:22px">{c.tr("cd.any", "en")} · ایزی پیسہ کھولیں اور اسکین کریں</div></div>')
    return c.page('CustomerDisplayQR', f'<div class="cd">{cd_left()}{r}</div>')


@frame('CustomerDisplayThanks', group=F, state='normal', title='Customer screen after Paid')
def cd_thanks():
    r = (f'<div class="cd-r"><div style="width:180px;height:180px;border-radius:50%;background:var(--ok-fill);display:grid;place-items:center">{ico("check", "ico", "width:110px;height:110px;color:#fff")}</div>'
         f'<div class="big">Shukriya!</div><div class="ur">شکریہ! دوبارہ تشریف لائیں</div><div style="font-size:26px; font-weight:700">{c.tr("cd.thanks_p", "en")}</div></div>')
    return c.page('CustomerDisplayThanks', f'<div class="cd">{cd_left()}{r}</div>')


VER = [('2:06 PM', 'T7', 'qr.w.easypaisa', 'TID 7041 3392 18', 5996, 'Sana', 'wait'), ('1:58 PM', '#55', 'qr.w.jazzcash', '0094 1173 22', 1270, 'Sana', 'wait'),
       ('1:41 PM', 'T12', 'qr.w.raast', 'RAAST 88214 5521', 1154, 'Sana', 'wait'), ('1:20 PM', 'T3', 'qr.w.bank', 'MBL 30019284', 3380, 'Ali', 'matched'),
       ('12:52 PM', '#41', 'qr.w.easypaisa', 'TID 6901 2283 04', 860, 'Ali', 'matched'), ('12:10 PM', 'LEA 220', 'qr.w.jazzcash', '0093 8812 07', 1540, 'Ali', 'not')]


@frame('ToVerify', group=F, state='waiting', title='To verify: wallet / bank payments matched by a manager')
def to_verify():
    head = ''.join(f'<th>{t(k)}</th>' for k in ['trail.col.time', 'trail.col.bill', 'ver.col.wallet', 'ver.col.ref', 'paid.col.amount', 'paid.col.by', 'ver.col.state', 'trail.col.what'])
    trs = []
    for tt, bill, w, ref, amt, who, st in VER:
        state = {'wait': chip(t('ver.waiting'), 'warn', 'clock'), 'matched': chip(t('ver.matched'), 'ok', 'check'), 'not': chip(t('ver.not'), 'danger', 'x')}[st]
        acts = (f'<span class="row" style="gap:8px"><button class="tk-btn tk-btn--ok" style="min-height:48px">{ico("check")}{t("ver.tick")}</button><button class="tk-btn" style="min-height:48px">{t("ver.not_btn")}</button></span>'
                if st == 'wait' else '')
        trs.append(f'<tr{" class=\"is-sel\"" if bill == "T7" else ""}><td>{tm(tt)}</td><td dir="ltr"><b>{bill}</b></td><td>{t(w)}</td><td class="mono" dir="ltr">{ref}</td><td>{money(amt)}</td><td>{c.nm(who)}</td><td>{state}</td><td>{acts}</td></tr>')
    side = (f'<div class="dk-card"><h2>{ico("qr")}{t("ver.title")}</h2><div class="dk-kv">{t("qr.w.easypaisa")}<small>· 1</small>{money(5996)}</div>'
            f'<div class="dk-kv">{t("qr.w.jazzcash")}<small>· 1</small>{money(1270)}</div><div class="dk-kv">{t("qr.w.raast")}<small>· 1</small>{money(1154)}</div>'
            f'<div class="dk-kv dk-kv--b">{t("ver.total", n=num(3), m="")}{money(8420)}</div><p>{t("ver.carry")}</p></div>')
    body = (f'<main class="dk-page"><div class="dk-main"><div class="dk-h"><button class="tk-btn tk-btn--lg">{ico("back", "ico flip")}{t("mgr.title")}</button><div><h1>{t("ver.title")}</h1><p>{t("ver.sub")}</p></div></div>'
            f'<table class="dk-tbl"><thead><tr>{head}</tr></thead><tbody>{"".join(trs)}</tbody></table></div><div class="dk-side" style="width:440px; padding-top:96px">{side}</div></main>')
    return c.page('ToVerify', c.top(tab='manager', ctx=c.ctx_mgr(), me='Imran') + body)


@frame('PhoneToVerify', device='phone', group='Devices', state='waiting', title='Manager ticks wallet payments on the phone')
def phone_verify():
    cards = ''
    for tt, bill, w, ref, amt, who, st in VER[:3]:
        cards += (f'<div class="ph-card" style="gap:8px"><div class="row">{chip(t(w), "brand", "qr")}<span class="muted" style="margin-inline-start:auto">{tm(tt)}</span></div>'
                  f'<div class="row"><b dir="ltr" style="font-size:20px">{bill}</b><span class="ph-amt" dir="ltr" style="font-size:30px; margin-inline-start:auto">Rs {amt:,}</span></div>'
                  f'<span class="mono" dir="ltr" style="font-size:16px">{ref}</span>'
                  f'<div class="ph-acts"><button class="tk-btn">{t("ver.not_btn")}</button><button class="tk-btn tk-btn--ok">{ico("check")}{t("ver.tick")}</button></div></div>')
    top = f'<header class="ph-top2"><div><b>{t("ver.title")}</b><small>{t("ver.total", n=num(3), m=rs(8420))}</small></div><button class="tk-ibtn">{ico("tray")}</button></header>'
    return c.page('PhoneToVerify', top + f'<div class="ph-b">{cards}</div>', kind='phone')


@frame('DeskScanOpened', group=F, state='normal', title='Scan-to-open: check bill scanned → bill open')
def desk_scan():
    flash = f'<div class="dk-scanflash">{ico("qr")}{t("scan.opened", n=num("T7"))}</div>'
    return c.page('DeskScanOpened', base(top=dict(req=1), extra=flash))


@frame('DeskCashDrop', group=F, state='waiting', title='Drawer over the limit → cash drop (amount not shown)')
def desk_drop():
    pre = f'<div class="tk-banner tk-banner--warn">{ico("drawer")}<span>{t("drop.banner")}</span><button class="tk-btn tk-btn--primary">{ico("lock")}{t("drop.btn")}</button></div>'
    return c.page('DeskCashDrop', base(pre=pre, pay=c.pay_pick(), top=dict(req=1)))


@frame('CashDropSheet', group=F, state='waiting', title='Cash drop: count, bag no., manager confirms')
def drop_sheet():
    pre = f'<div class="tk-banner tk-banner--warn">{ico("drawer")}<span>{t("drop.banner")}</span></div>'
    body = (f'<p class="muted" style="margin:0; font-size:17px">{t("drop.p")}</p>'
            f'<div class="dk-fld"><label>{t("drop.amount")}</label><div class="dk-in is-focus">{ico("cash")}{money(50000)}</div></div>'
            f'<div class="dk-chips"><button dir="ltr">Rs 20,000</button><button class="is-sel" dir="ltr">Rs 50,000</button><button dir="ltr">Rs 80,000</button></div>'
            f'<div class="dk-fld"><label>{t("drop.bag")}</label><div class="dk-in"><b class="mono" dir="ltr">BAG-0412</b></div></div>'
            f'<div class="dk-wait"><span class="dk-wait__ring">{ico("phone")}</span><div><b>{t("disc.needs")}</b></div></div>')
    foot = f'<button class="tk-btn tk-btn--lg">{t("common.cancel")}</button><button class="tk-btn tk-btn--xl tk-btn--primary">{ico("drawer")}{t("drop.go", n=rs(50000))}</button>'
    return c.page('CashDropSheet', base(pre=pre, extra=c.scrim() + c.sheet(t('drop.title'), t('shift.since', t=tm('12:45 PM'), n=rs(5000)), body, foot, width=780)))
