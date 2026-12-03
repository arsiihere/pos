"""Rotation proofs (3) and the hostile review sheet. Rotation frames embed the PNGs of the portrait / landscape frames,
so build.py renders these last."""
import dine as d
from dine import s, ico, money, tm, num, code
from frames_dine import one


def rot(left, right, cap, sub, keep):
    li = ''.join(f'<li style="margin:6px 0">{k}</li>' for k in keep)
    return d.page('Rotate', f'''
<div class="dn-rot__dev"><div class="dn-rot__cap">{cap}<small>{sub}</small></div>
<div class="dn-rot__img" style="width:788px"><img src="screens/{left}__800x1280__en.png" width="760" height="1216"></div></div>
<div class="dn-rot__dev" style="align-self:center">{ico("rotate", "ico", "width:120px;height:120px;color:#6E140E")}<ul style="font:600 18px/1.4 var(--font-sans); color:#2B130E; max-width:300px; padding-inline-start:20px">{li}</ul></div>
<div class="dn-rot__dev" style="align-self:center"><div class="dn-rot__img" style="width:1308px"><img src="screens/{right}__1280x800__en.png" width="1280" height="800"></div></div>''', 'rot')


one('RotateCart', 'rot', 'Rotation', 'normal', 'Rotate mid-cart: same table, same 15 items, same category, Send stays in reach')(lambda: rot(
    'OrderNew', 'OrderNew', 'Mid-cart · portrait → landscape', 'One screen, one draft (02b device draft keyed by the seating). Rotation re-lays out; it never re-mounts the cart.',
    ['Same table G5 in the bar', 'Same 15 items, same steppers', 'Same category (Top now) and scroll', 'Drinks first? choice kept', 'Send to G5: bottom-right in both']))
one('RotateSheet', 'rot', 'Rotation', 'normal', 'Rotate with the table sheet open: bottom sheet ↔ side pane, same table, same slots')(lambda: rot(
    'SheetCooking', 'SheetCooking', 'Open table sheet · portrait → landscape', 'The route (#/tables/G1?seating=…) holds the sheet; the map keeps its floor filter.',
    ['Same table G1, same seating', 'Same 4 slots in the same order', 'Floor filter kept (All floors)', 'Map scroll kept behind it']))
one('RotatePay', 'rot', 'Rotation', 'normal', 'Rotate with the bill sheet open: same table, totals re-read, no second ask or print')(lambda: rot(
    'SheetBill', 'SheetBill', 'Bill sheet · portrait → landscape', 'Pilot: the guest pays at the counter. The sheet keeps its table and its scroll; the cash / card totals are re-read from the hub, never recomputed.',
    ['Same table G4, same seating', 'Cash and card totals re-read', 'No second ask on rotate', 'Nothing prints on rotate']))


@one('HostileReview', 'sheet', 'Review', 'review', 'Hostile review: 9 PM, 8 tables, one hand, portrait — every risk, before → after')
def review():
    rows = [
        ('Order to the wrong table', 'Order screen said only “Order · Round 1”; no table, no Back (QA D7). A hand-over mid-cart greyed Send and lost the cart (D3).',
         'Table code in the bar, the cart head and the button (“Send to G5”). If the table moved or was given away, the hub refuses and the cart is kept (OrderRefused). Rotation never re-mounts the cart.'),
        ('Ghost or double seating', '“Take order” opened the seating on the first tap (D2); leaving left a seated table.',
         'The seating opens with the first Send, or an explicit “Seat now”. Two takers on one free table: the second Send gets “Owais just seated G3” and the cart is kept (GAPS DN-G2).'),
        ('Food served to the wrong table', 'Kitchen tickets by table code only; a cleaned table’s unserved karahi showed under the next party (D1). No ready signal, so food waited at the pass.',
         'Clean warns when the party has unserved food (CleanWarn). The ticket names the party (“G7 · party of 8:05 PM”). Serve says the table: “Served all 3 to G2”, and records who.'),
        ('Bill paid twice / wrong drawer', 'No pay at the table; walking to the desk with no record of what the guest gave.',
         'Pilot: the guest pays at the counter; the tablet books no money and only shows the cash and card totals. Only the desk’s Paid takes money, into the cashier’s own shift (DG-6); a second Paid gets “Already paid by Sana” (05 DB-39). Collect and carry is post-pilot.'),
        ('Wrong amount said at the table', 'One total before the method (cash 16 % vs card 5 %).',
         'Cash and card totals side by side on the bill sheet and on the method buttons (05 D-4); the card total keeps paisa when it has it (QA F2).'),
        ('Cancelling someone else’s table', 'Cancel table offered on Owais’s table, “Remove 2” live (D4).',
         'Cancel only on your own table, red, and always through a manager (SheetMore).'),
        ('Offline: the wrong drawer', 'Tapping T1+T3 opened T10’s old drawer with a live Mark clean (D5).',
         'The sheet says “G1 as of 9:02”, hub-only actions are off, a queued action is pinned to that seating and a dropped one is shown (SheetOffline).'),
        ('Misreads at 9 PM', 'Tiny 13 px labels, one-letter avatars, a ring with no legend, “No zone” headings, buttons that move by owner.',
         '≥ 14 px, the name spelled (“You” / “Owais”), one number per tile with its label, floor names as headings, the same 4 slots on every table, banners in a reserved row.'),
        ('One more chai drops the bill', 'Adding to a bill-asked table cleared the ask; the table fell out of the cash queue (D14).',
         'The ask stays and the desk row keeps its asked time (GAPS DN-G5). Asking never prints (R7-4); “Print check bill” prints the updated bill at the counter printer.'),
    ]
    cards = ''.join(f'<div class="dn-rev__c"><h3>{i}. {t}</h3><p><span class="b">Before:</span> {b}</p><p><span class="a">After:</span> {a}</p></div>' for i, (t, b, a) in enumerate(rows, 1))
    head = f'<h1 style="margin:0;font:800 40px/1.1 var(--font-display)">Hostile review · order taker at 9 PM, 8 tables, tablet in one hand (portrait)</h1><p style="margin:0;font-size:18px;color:var(--ink-muted)">Every place an order, food or money could go wrong, before (as built + Chrome QA 30 Nov) and after (these frames). Tap counts: TAPS.md.</p>'
    return d.page('HostileReview', head + f'<div class="dn-rev">{cards}</div>', 'sheet')
