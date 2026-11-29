"""05-DESK thermal slips — golden renders (text + PNG) and paper length, before vs after.

TEXT mode only (ESC/POS): bold (ESC E), size (GS ! n, width/height 1-4), inverse (GS B), native QR (GS ( k),
printer-stored logo (FS p / GS ( L, optional), line spacing (ESC 3 n), cut (GS V 66 0). No raster, no emoji.
80 mm = 48 columns (Font A, 576 dots), 58 mm = 32 columns (384 dots). Every slip below is data → three renders:
  golden/<slip>.<80|58>.txt   column-exact text with a 4-char attribute gutter (see ../README.md)
  png/<slip>.<80|58>.png      thermal-paper look (Playwright + Chrome)
  paper length in mm          → ../README.md table
Run: python3 slips/gen/slips.py   (from docs/design/handoff/05-desk)"""
import os, sys, html, json
import qrcode

QR_DOTS = {48: 4, 32: 3}  # GS ( k module size: 0.5 mm / 0.375 mm modules, phone-scannable, ~15 mm square
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# ------------------------------------------------------------------ ops
# ('t', text, dict(align, bold, w, h, inv, pad))   text line(s) — wraps at cols // w
# ('kv', left, right, dict(...))                   left text, right text on one line (right-aligned), wraps left if long
# ('rule', ch)  ('feed', n)  ('qr', payload)  ('logo',)  ('blank', n) = literal empty text lines (the "before" bug)


def T(text, align='left', bold=False, w=1, h=1, inv=False, full=False):
    text = text.replace(' · ', ' - ')  # PC437 has no middle dot (03c maps it to a space): paper uses '-'
    return ('t', text, dict(align=align, bold=bold, w=w, h=h, inv=inv, full=full))


def KV(left, right, bold=False, w=1, h=1):
    left, right = left.replace(' · ', ' - '), right.replace(' · ', ' - ')
    return ('kv', left, right, dict(bold=bold, w=w, h=h))


def BAR(text, w=2, h=2):
    """inverse bar across the whole width: the text is padded with spaces so the bar is full width (GS B inverts spaces too)"""
    return T(text, align='center', bold=True, w=w, h=h, inv=True, full=True)


RULE = ('rule', '-')
DRULE = ('rule', '=')


def wrap(s, n):
    out, cur = [], ''
    for word in s.split(' '):
        if cur == '':
            cur = word
        elif len(cur) + 1 + len(word) <= n:
            cur += ' ' + word
        else:
            out.append(cur)
            cur = word
        while len(cur) > n:
            out.append(cur[:n]); cur = cur[n:]
    out.append(cur)
    return out


def layout(ops, cols):
    """→ list of rows: dict(kind, cells[str], w, h, bold, inv, start) ; cells are printer characters, start = column offset"""
    rows = []
    for op in ops:
        k = op[0]
        if k == 't':
            _, text, a = op
            w, h = a['w'], a['h']
            n = cols // w
            for line in (wrap(text, n) if text else ['']):
                if a['full']:
                    line = line.center(n)
                free = n - len(line)
                start = {'left': 0, 'center': free // 2, 'right': free}[a['align']] * w
                rows.append(dict(kind='text', text=line, w=w, h=h, bold=a['bold'], inv=a['inv'], start=start))
        elif k == 'kv':
            _, l, r, a = op
            w, h = a['w'], a['h']
            n = cols // w
            if len(l) + 1 + len(r) <= n:
                rows.append(dict(kind='text', text=l + ' ' * (n - len(l) - len(r)) + r, w=w, h=h, bold=a['bold'], inv=False, start=0))
            else:
                ls = wrap(l, n - len(r) - 1)
                for i, part in enumerate(ls):
                    txt = part + (' ' * (n - len(part) - len(r)) + r if i == len(ls) - 1 else '')
                    rows.append(dict(kind='text', text=txt, w=w, h=h, bold=a['bold'], inv=False, start=0))
        elif k == 'rule':
            rows.append(dict(kind='text', text=op[1] * cols, w=1, h=1, bold=False, inv=False, start=0))
        elif k in ('feed', 'blank'):
            for _ in range(op[1]):
                rows.append(dict(kind='feed', text='', w=1, h=1, bold=False, inv=False, start=0))
        elif k == 'qr':
            rows.append(dict(kind='qr', text=op[1], w=1, h=1, bold=False, inv=False, start=0))
        elif k == 'logo':
            rows.append(dict(kind='logo', text='', w=1, h=1, bold=False, inv=False, start=0))
    return rows


# ------------------------------------------------------------------ golden text
FW = {c: chr(0xFF01 + ord(c) - 0x21) for c in map(chr, range(0x21, 0x7F))}
BIG = {  # 3x5 bitmaps for the 4x token number
    '0': ['###', '#.#', '#.#', '#.#', '###'], '1': ['.#.', '##.', '.#.', '.#.', '###'], '2': ['###', '..#', '###', '#..', '###'],
    '3': ['###', '..#', '.##', '..#', '###'], '4': ['#.#', '#.#', '###', '..#', '..#'], '5': ['###', '#..', '###', '..#', '###'],
    '6': ['###', '#..', '###', '#.#', '###'], '7': ['###', '..#', '.#.', '.#.', '.#.'], '8': ['###', '#.#', '###', '#.#', '###'],
    '9': ['###', '#.#', '###', '..#', '###'], ' ': ['...'] * 5,
}


def qr_matrix(payload):
    q = qrcode.QRCode(border=0, error_correction=qrcode.constants.ERROR_CORRECT_M)
    q.add_data(payload); q.make(fit=True)
    return q.get_matrix()


def text_render(ops, cols, title):
    out = [f'# {title} · {cols} columns · gutter: B=bold, size WxH, I=inverse', '     +' + '-' * cols + '+']
    for r in layout(ops, cols):
        if r['kind'] == 'feed':
            out.append('     |' + ' ' * cols + '|'); continue
        if r['kind'] == 'logo':
            s = '[ printer logo · NV image 1 ]'.center(cols)
            out.append(' L   |' + s + '|'); continue
        if r['kind'] == 'qr':
            m = qr_matrix(r['text'])
            n = len(m)
            for y in range(0, n, 2):
                line = ''
                for x in range(n):
                    top = m[y][x]; bot = m[y + 1][x] if y + 1 < n else False
                    line += '█' if top and bot else ('▀' if top else ('▄' if bot else ' '))
                out.append(' Q   |' + line.center(cols) + '|')
            continue
        w, h = r['w'], r['h']
        g = ('B' if r['bold'] else '.') + (f'{w}{h}' if (w, h) != (1, 1) else '..') + ('I' if r['inv'] else '.')
        if w >= 3:  # big digits, w x h cells per char
            glyphs = [BIG.get(ch, BIG[' ']) for ch in r['text']]
            rows_px = h * 2
            for yy in range(h):
                line = ''
                for gl in glyphs:
                    for xx in range(w):
                        def px(py):
                            sy = min(4, py * 5 // rows_px); sx = min(2, xx * 3 // (w - 1)) if xx < w - 1 else None
                            return sx is not None and gl[sy][sx] == '#'
                        a, b = px(yy * 2), px(yy * 2 + 1)
                        line += '█' if a and b else ('▀' if a else ('▄' if b else ' '))
                pad = r['start']
                body = (' ' * pad + line).ljust(cols)[:cols]
                out.append(f' {g}|' + body + '|')
            continue
        txt = r['text']
        if r['inv']:
            txt = txt.replace(' ', '▓')
        cells = txt
        if w == 2:
            cells = ''.join(FW.get(c, ('▓▓' if c == '▓' else '  ' if c == ' ' else c + ' ')) for c in txt)
        vis = ' ' * r['start'] + cells
        width = r['start'] + len(txt) * w
        out.append(f' {g}|' + vis + ' ' * (cols - width) + '|')
    out.append('     +' + '-' * cols + '+')
    out.append('     ✂ cut (GS V 66 0)')
    return '\n'.join(out) + '\n'


# ------------------------------------------------------------------ paper length (dots @ 203 dpi ≈ 8 dots / mm)
def paper_mm(ops, cols, line_dots, top_blank_lines=0, end_feed=0):
    dots = 0
    for r in layout(ops, cols):
        if r['kind'] == 'feed':
            dots += line_dots
        elif r['kind'] == 'logo':
            dots += 160
        elif r['kind'] == 'qr':
            n = len(qr_matrix(r['text']))
            dots += n * QR_DOTS[cols] + 16
        else:
            dots += max(line_dots, 24 * r['h'] + 4)
    dots += (top_blank_lines + end_feed) * line_dots
    return round(dots / 8)


# ------------------------------------------------------------------ PNG (thermal look)
def html_render(ops, cols, title, line_dots):
    cw = 12  # 1 dot = 1 px; Font A = 12 x 24 dots
    rows = []
    for r in layout(ops, cols):
        if r['kind'] == 'feed':
            rows.append(f'<div class="row" style="height:{line_dots}px"></div>'); continue
        if r['kind'] == 'logo':
            rows.append('<div class="row logo" style="height:160px"><div>printer logo<br><small>NV image 1 · optional</small></div></div>'); continue
        if r['kind'] == 'qr':
            m = qr_matrix(r['text']); n = len(m); s = QR_DOTS[cols]
            cells = ''.join(f'<rect x="{x}" y="{y}" width="1" height="1"/>' for y in range(n) for x in range(n) if m[y][x])
            rows.append(f'<div class="row" style="height:{n * s + 16}px; justify-content:center"><svg width="{n * s}" height="{n * s}" viewBox="0 0 {n} {n}" shape-rendering="crispEdges"><g fill="#141414">{cells}</g></svg></div>'); continue
        w, h = r['w'], r['h']
        hgt = max(line_dots, 24 * h + 4)
        chars = ''.join(f'<i>{html.escape(c) if c != " " else "&nbsp;"}</i>' for c in r['text'])
        cls = 'b' if r['bold'] else ''
        inv = ' inv' if r['inv'] else ''
        rows.append(f'<div class="row" style="height:{hgt}px"><span class="ln {cls}{inv}" style="left:{r["start"] * cw}px; transform:scale({w},{h})">{chars}</span></div>')
    width = cols * cw
    return f'''<!doctype html><html><head><meta charset="utf-8"><style>
body{{margin:0;background:#e9e4dc;font-family:"DejaVu Sans Mono",monospace}}
.wrap{{padding:20px 24px 28px; display:inline-block}}
h3{{margin:0 0 10px;font:600 14px/1.3 system-ui;color:#5a4a40}}
.paper{{background:#fdfcf8;width:{width + 32}px;padding:10px 16px 16px;box-shadow:0 2px 10px #0003;position:relative}}
.paper:after{{content:"";position:absolute;left:0;right:0;bottom:-8px;height:8px;background:linear-gradient(-45deg,transparent 6px,#fdfcf8 0) 0 0/12px 8px repeat-x}}
.row{{position:relative;display:flex;align-items:flex-start}}
.ln{{position:absolute;top:2px;transform-origin:0 0;white-space:nowrap;color:#1b1b1b;font-size:19px;line-height:24px;font-weight:500}}
.ln i{{display:inline-block;width:{cw}px;text-align:center;font-style:normal}}
.ln.b{{font-weight:800;color:#000}}
.ln.inv{{background:#151515;color:#fdfcf8}}
.logo{{justify-content:center;align-items:center;color:#9a8f86;font:600 15px/1.3 system-ui;text-align:center;border:1.5px dashed #cfc6bd;margin:6px 120px;box-sizing:border-box}}
.cut{{margin-top:16px;font:600 12px system-ui;color:#8b7d72}}
</style></head><body><div class="wrap"><h3>{html.escape(title)} · {"80" if cols == 48 else "58"} mm · {cols} cols</h3><div class="paper">{"".join(rows)}</div><div class="cut">✂ cut</div></div></body></html>'''


# ------------------------------------------------------------------ the slips (data: an ordinary desi restaurant; settings-driven)
NAME, ADDR, PHONE = 'ARIF CHATKHARA', 'Main Blvd, Lake City, Lahore', '042 3500 0000'
NTN = 'NTN 0000000-0   PRA 0000000-0'
PRA_NO, PRA_QR = '1A2B3C4D5E6F0419', 'https://e.pra.punjab.gov.pk/v/1A2B3C4D5E6F0419'
FOOT = 'Shukriya! Phir aaiye · Thank you'


def money(n):
    return f'{n:,}'


def items_block(lines, cols):
    out = []
    for q, name, amt in lines:
        out.append(KV(f'{q:>2} {name}', money(amt)))
    return out


T7 = [(1, 'Chicken Karahi Full', 2200), (1, 'Seekh Kabab (6)', 900), (6, 'Naan', 360), (2, 'Raita', 240), (1, 'Paye', 1450), (4, 'Soft drink', 560)]
TK = [(1, 'Chicken Biryani', 650), (4, 'Naan', 240), (2, 'Kulcha', 200), (1, 'Raita', 120)]


def receipt_cash(cols, logo=False):
    return [
        *([('logo',)] if logo else []),
        T(NAME, 'center', True, 2, 2),
        T(ADDR, 'center'), T(f'{PHONE}', 'center'), T(NTN, 'center'),
        RULE,
        KV('TABLE 7', '28 Nov 2026  2:04 PM', bold=True),
        KV('Bill AC1-S000419', 'Bilal · Sana'),
        RULE,
        *items_block(T7, cols),
        RULE,
        KV('Items', '5,710'),
        KV('Sales tax 16% (cash)', '913.60'),
        KV('Rounding', '+0.40'),
        KV('TOTAL', 'Rs 6,624', bold=True, w=2, h=2),
        RULE,
        KV('Cash given', '10,000'),
        KV('Change', '3,376', bold=True),
        RULE,
        KV('PRA invoice', PRA_NO, bold=True) if cols == 48 else T('PRA invoice', bold=True),
        *([] if cols == 48 else [T(PRA_NO, 'center', True)]),
        ('qr', PRA_QR),
        T('Scan to verify on PRA', 'center'),
        T(FOOT, 'center'),
    ]


def receipt_card_takeaway(cols):
    return [
        T(NAME, 'center', True, 2, 2),
        T(ADDR, 'center'), T(PHONE, 'center'), T(NTN, 'center'),
        BAR('TOKEN 57 · PAID', 2, 2) if cols == 48 else BAR('#57 PAID', 2, 2),
        T('Ready ~2:20 PM · show this at pickup', 'center', True),
        RULE,
        KV('TAKEAWAY #57', '28 Nov 2026  2:04 PM' if cols == 48 else '2:04 PM', bold=True),
        KV('Bill AC1-S000420', 'Sana'),
        RULE,
        *items_block(TK, cols),
        RULE,
        KV('Items', '1,210'),
        KV('Sales tax 5% (card)', '60.50'),
        KV('Rounding', '-0.50'),
        KV('TOTAL', 'Rs 1,270', bold=True, w=2, h=2),
        RULE,
        KV('Card', '1,270'),
        KV('Approval code', '482913'),
        RULE,
        KV('PRA invoice', PRA_NO, bold=True) if cols == 48 else T('PRA invoice', bold=True),
        *([] if cols == 48 else [T(PRA_NO, 'center', True)]),
        ('qr', PRA_QR),
        T(FOOT, 'center'),
    ]


def receipt_pending(cols):
    base = receipt_cash(cols)
    i = next(k for k, op in enumerate(base) if op[0] == 'kv' and op[1] == 'PRA invoice' or (op[0] == 't' and op[1] == 'PRA invoice'))
    tail = [BAR('PRA NUMBER PENDING', 1, 1), T('Sent to PRA when the link is back.', 'center'), T('Ask for a reprint to get the number', 'center'), T('and QR. This bill is valid.', 'center'), T(FOOT, 'center')]
    return [b for b in base[:i] if b != ('logo',)] + tail


def reprint(ops):
    return [BAR('DUPLICATE #2', 2, 2), T('Reprinted by Sana - 2:31 PM', 'center', True)] + ops


TB = [(1, 'Chicken Biryani', 650), (4, 'Naan', 240), (2, 'Kulcha', 200), (1, 'Raita', 120), (1, 'Mutton Karahi Half', 1550)]


def receipt_takeaway_cash(cols):
    return [
        T(NAME, 'center', True, 2, 2),
        T(ADDR, 'center'), T(PHONE, 'center'), T(NTN, 'center'),
        BAR('TOKEN 13 · PAID', 2, 2) if cols == 48 else BAR('#13 PAID', 2, 2),
        T('Ready ~2:16 PM - show this at pickup', 'center', True),
        RULE,
        KV('TAKEAWAY #13', '28 Nov 2026  1:22 PM', bold=True) if cols == 48 else KV('TAKEAWAY #13', '1:22 PM', bold=True),
        KV('Bill AC1-S000007', 'Sana'),
        RULE,
        *items_block(TB, cols),
        RULE,
        KV('TOTAL', 'Rs 2,760', bold=True, w=2, h=2),
        KV('incl. sales tax 16% (cash)', '380.69'),
        RULE,
        KV('Cash given', '4,000'),
        KV('Change', '1,240', bold=True),
        RULE,
        KV('PRA invoice', PRA_NO, bold=True) if cols == 48 else T('PRA invoice', bold=True),
        *([] if cols == 48 else [T(PRA_NO, 'center', True)]),
        ('qr', PRA_QR),
        T(FOOT, 'center'),
    ]


def check_bill(cols):
    return [
        T(NAME, 'center', True, 2, 1),
        BAR('CHECK BILL · NOT A RECEIPT', 1, 1),
        KV('TABLE 7', '2:01 PM', bold=True, w=2, h=2) if cols == 48 else KV('TABLE 7', '2:01 PM', bold=True, h=2),
        T('Bilal · 4 guests', 'left'),
        RULE,
        *items_block(T7, cols),
        RULE,
        KV('Items', '5,710'),
        KV('Sales tax 16% (cash)', '913.60'),
        KV('CASH', 'Rs 6,624', bold=True, w=2, h=2),
        KV('By card (tax 5%)', 'Rs 5,996', bold=True),
        RULE,
        ('qr', 'POSB:7F3K21Q9'),
        T('Pay at the counter: show this to scan', 'center', True),
    ]


def token_counter(cols):
    return [
        T(NAME, 'center', True),
        T(PHONE, 'center'),          # restaurant phone only - never the customer's (QA ruling 29 Nov)
        T('Ali', 'center'),
        BAR('TAKEAWAY · PAY AT COUNTER', 1, 2),
        T('TOKEN', 'center', True),
        T('57', 'center', True, 6, 6) if cols == 48 else T('57', 'center', True, 5, 5),
        T('Ready ~2:20 PM', 'center', True, 2, 2) if cols == 48 else T('Ready ~2:20 PM', 'center', True, 1, 2),
        T('4 items · Rs 1,210 · 2:04 PM', 'center'),
        ('qr', 'POSB:9KD24M7A'),
        T('Pay at the counter: show this to scan', 'center'),
    ]


def token_paid(cols):
    ops = token_counter(cols)
    ops[3] = BAR('TAKEAWAY · PAID', 2, 2)
    ops[-3] = T('4 items · paid by card · 2:04 PM', 'center')
    ops[-1] = T('Show this slip at the pickup window.', 'center')
    return ops


def kitchen(cols, bar, station, fired, ready, who, items, note=None, first=None):
    big = (2, 2) if cols == 48 else (1, 2)
    ops = [BAR(bar, 2, 2)]
    if first:
        ops.append(BAR(first, 1, 1))
    ops += [KV(station, fired, bold=True), KV('READY BY', ready, bold=True, h=2)]
    if who:
        ops.append(T(who))
    ops.append(DRULE)
    for q, name, mods in items:
        ops.append(T(f'{q} x {name}', bold=True, w=big[0], h=big[1]))
        for m in mods:
            ops.append(T(f'  » {m}', bold=True))
    if note:
        ops += [RULE, T(f'NOTE: {note}', bold=True)]
    return ops


def k_takeaway(cols):
    return kitchen(cols, 'TAKEAWAY #57', 'TANDOOR', '2:04 PM', '2:16 PM', 'Ali · counter', [(4, 'NAAN', ['kam ghee']), (2, 'KULCHA', ['extra makhan'])])


def k_dine(cols):
    return kitchen(cols, 'TABLE 7', 'KARAHI', '1:31 PM', '1:52 PM', 'Bilal · 4 guests', [(1, 'CHICKEN KARAHI', ['full', 'kam mirch', 'desi ghee']), (1, 'PAYE', ['extra nalli'])],
                   note='birthday table, serve together', first=None)


def k_dine_first(cols):
    return kitchen(cols, 'TABLE 7', 'TANDOOR', '1:58 PM', '2:00 PM', 'Bilal', [(6, 'NAAN', [])], first='FIRST · TABLE 7 IS EATING')


def k_parking(cols):
    return kitchen(cols, 'PARKING LEA-4471', 'BREAKFAST', '8:12 AM', '8:20 AM', 'White Corolla · runner Asad', [(2, 'HALWA PURI', ['aloo alag']), (2, 'CHANAY', ['no onion'])])


def k_delivery(cols):
    return kitchen(cols, 'DELIVERY D12', 'BIRYANI', '2:10 PM', '2:25 PM', 'Rider Faisal · out by 2:30 PM', [(2, 'CHICKEN BIRYANI', ['raita alag']), (1, 'ZARDA', [])])


def test_slip(cols):
    az = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    ruler = ''.join(str(i % 10) for i in range(1, cols + 1))
    return [
        T('PRINTER TEST · run once at setup', 'center', True),
        T(ruler), T(az[:cols]), T(az[:cols // 2], w=2, h=1), T(az[:cols // 2], w=1, h=2), T(az[:cols // 2], w=2, h=2),
        T('TAKEAWAY WWW MWM', w=2, h=2), BAR('INVERSE BAR', 2, 1), T('0123', 'center', True, 6, 6) if cols == 48 else T('0123', 'center', True, 5, 5),
        T('» ½ ° · characters this printer must have', 'left'),
        ('qr', 'https://example.com/printer-test'),
        T('Top gap: measure blank paper above line 1', 'left'),
    ]


# ------------------------------------------------------------------ "before" (build 97d5e267, from the code + the owner's paper)
def before_receipt(cols):
    d = '28 Nov 2026 2:04 PM'
    return [('blank', 5),
            T(d), KV('Order', '#13'), KV('Bill', '#13'), KV('Closed by', 'Sana'),
            KV('Invoice', 'S000007', bold=True), RULE,
            KV('Chicken Biryani', '650.00'), KV('Naan', '240.00'), T('  4 x 60.00'), KV('Kulcha', '200.00'), T('  2 x 100.00'),
            KV('Raita', '120.00'), KV('Mutton Karahi Half', '1,550.00'), RULE,
            KV('Subtotal', '2,760.00'), KV('TOTAL PKR', '2,760.00', bold=True),
            T('Tax included in prices'), KV('  Sales tax 16% cash', '380.69'), RULE,
            KV('Cash', '2,760.00'), KV('Change', '1,240.00'), RULE,
            T('Chicken Biryani ready 2:16 PM', bold=True), T('Naan ready 2:12 PM', bold=True), T('Kulcha ready 2:12 PM', bold=True), RULE,
            ('feed', 3)]


def before_kitchen(cols):
    return [('blank', 5), KV('TANDOOR', '1:22 PM', bold=True), T('=' * cols), T('#13', 'center', True, 2, 2),
            T('TAKEAWAY  Ali  #YSNGBN'), RULE, T('4 x Naan', bold=True), T('    + kam ghee'), T('2 x Kulcha', bold=True), T('    + extra makhan')]


def before_token(cols):
    return [('blank', 5), T('Arif Chatkhara', 'center', True), T('TAKEA"AY', 'center', True, 2, 2), T('=' * cols, 'center'), T('TOKEN', 'center', True),
            T('13', 'center', True, 2, 2), T('Aap ka token: 13', 'center'), T('Ready around 1:40 PM', 'center', True), RULE,
            T('PAY AT THE COUNTER', 'center', True), T('Paise counter par dein', 'center'), RULE, T('#13  1:22 PM  28 Nov 2026', 'center'), ('feed', 1)]


def before_check(cols):
    return [('blank', 5), T('PROVISIONAL - NOT A TAX INVOICE', 'center', True), KV('T7', '28 Nov 2026 2:01 PM'), RULE,
            KV('Chicken Karahi Full', '2,200.00'), KV('Seekh Kabab (6)', '900.00'), KV('Naan', '360.00'), T('  6 x 60.00'), KV('Raita', '240.00'),
            T('  2 x 120.00'), KV('Paye', '1,450.00'), KV('Soft drink', '560.00'), T('  4 x 140.00'), RULE,
            KV('Subtotal', '5,710.00'), KV('Sales tax 16% cash', '913.60'), KV('Rounding adjustment', '0.40'), KV('Total if paid in cash', '6,624.00', bold=True),
            KV('Total if paid by card', '5,996.00'), RULE, ('feed', 3)]


SLIPS = [
    # name, builder, title, kind ('before' | 'after')
    ('before-receipt', before_receipt, 'BEFORE · receipt (takeaway, cash)', 'before'),
    ('before-check-bill', before_check, 'BEFORE · check bill (T7)', 'before'),
    ('before-token', before_token, 'BEFORE · token slip', 'before'),
    ('before-kitchen', before_kitchen, 'BEFORE · kitchen ticket (takeaway #13)', 'before'),
    ('receipt-takeaway-cash', receipt_takeaway_cash, 'Receipt · takeaway paid first, cash (same order as BEFORE; token on top = one slip)', 'after'),
    ('receipt-with-logo', lambda c: receipt_cash(c, logo=True), 'Receipt · with the optional printer-stored logo', 'after'),
    ('receipt-cash-dine-in', receipt_cash, 'Receipt · dine-in, cash, PRA number + QR', 'after'),
    ('receipt-card-takeaway', receipt_card_takeaway, 'Receipt · takeaway paid first, card (token on top, one slip)', 'after'),
    ('receipt-pra-pending', receipt_pending, 'Receipt · PRA number pending', 'after'),
    ('receipt-duplicate', lambda c: reprint(receipt_cash(c)), 'Receipt · reprint = DUPLICATE #n with who and when', 'after'),
    ('check-bill', check_bill, 'Check bill · T7 (cash and card totals)', 'after'),
    ('token-pay-at-counter', token_counter, 'Token slip · pay at counter', 'after'),
    ('token-paid', token_paid, 'Token slip · paid', 'after'),
    ('kitchen-takeaway', k_takeaway, 'Kitchen ticket · takeaway', 'after'),
    ('kitchen-dine-in', k_dine, 'Kitchen ticket · dine-in', 'after'),
    ('kitchen-dine-in-first', k_dine_first, 'Kitchen ticket · FIRST (table eating)', 'after'),
    ('kitchen-parking', k_parking, 'Kitchen ticket · parking', 'after'),
    ('kitchen-delivery', k_delivery, 'Kitchen ticket · delivery', 'after'),
    ('printer-test', test_slip, 'Printer test slip (setup / diagnosis)', 'after'),
]

if __name__ == '__main__':
    os.makedirs(os.path.join(ROOT, 'golden'), exist_ok=True)
    os.makedirs(os.path.join(ROOT, 'png'), exist_ok=True)
    os.makedirs(os.path.join(ROOT, 'html'), exist_ok=True)
    report = []
    for name, fn, title, kind in SLIPS:
        for cols in (48, 32):
            ops = fn(cols)
            mm = '80' if cols == 48 else '58'
            open(os.path.join(ROOT, 'golden', f'{name}.{mm}.txt'), 'w').write(text_render(ops, cols, title))
            ld = 34 if kind == 'before' else 28
            open(os.path.join(ROOT, 'html', f'{name}.{mm}.html'), 'w').write(html_render(ops, cols, title, ld))
            report.append(dict(name=name, mm=mm, kind=kind, title=title, paper_mm=paper_mm(ops, cols, ld)))
    json.dump(report, open(os.path.join(ROOT, 'paper.json'), 'w'), indent=1)
    if '--png' in sys.argv:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            pg = b.new_page(viewport={'width': 700, 'height': 600}, device_scale_factor=1)
            for name, fn, title, kind in SLIPS:
                for mm in ('80', '58'):
                    pg.goto('file://' + os.path.join(ROOT, 'html', f'{name}.{mm}.html'))
                    pg.wait_for_timeout(80)
                    pg.query_selector('.wrap').screenshot(path=os.path.join(ROOT, 'png', f'{name}.{mm}.png'))
            b.close()
    for r in report:
        print(r['kind'], r['name'], r['mm'], r['paper_mm'], 'mm')
