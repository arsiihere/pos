# Canvas generator (direction C). It wrote the canvas artboards; design-c/canvas/*.dc.html is now the source. Kept as a record.
import re, sys
sys.path.insert(0, '/home/claude/pos/docs/design/handoff/07-owner-view/gen')
import strings as s
U = lambda k: s.S[k][1]
L = lambda t: f'<span class="l">{t}</span>'

COMMON = {
 'Branch': 'برانچ', 'Home': 'خلاصہ', 'Sales': U('owner_view.tab.sales'), 'Leakage': U('owner_view.tab.leakage'),
 'Today': 'آج', 'Yesterday': 'کل', '7 days': '7 دن', '28 days': '28 دن', 'Today · 11 Dec': f'آج · {L("11")} دسمبر',
 'Live · 2:31 PM': f'لائیو · {L("2:31 PM")}', 'Main Boulevard ': L('Main Boulevard') + ' ',
}
SALES = {
 'Sales · today': 'فروخت · آج', 'Sales after returns · Fri 11 Dec so far': f'واپسی کے بعد فروخت · جمعہ {L("11")} دسمبر، اب تک',
 'Includes tax Rs 25,610 and service charge Rs 6,420.': f'ٹیکس {L("Rs 25,610")} اور سروس چارج {L("Rs 6,420")} شامل ہیں۔',
 'Bills paid': U('today.bills'), 'Average bill': U('today.avg'), 'Sales by hour': U('owner_view.by_hour'),
 'This hour so far': 'یہ گھنٹہ، اب تک', 'Usual Friday (13, 20, 27 Nov, 4 Dec)': f'عام جمعہ ({L("13, 20, 27")} نومبر، {L("4")} دسمبر)',
 'Busiest so far: 1–2 PM, Rs 78,600 ': f'اب تک سب سے مصروف: {L("1–2 PM")}، {L("Rs 78,600")} ',
 '(usual Rs 69,300)': f'<span style="white-space: nowrap">· معمول {L("Rs 69,300")}</span>',
 'Money by how it was paid': U('today.by_how'), 'Cash ': 'کیش ', 'Card ': 'کارڈ ', 'QR wallet ': 'QR والٹ ', 'Bank transfer ': 'بینک ٹرانسفر ',
 'Payments taken by staff': U('owner_view.takings'), 'In name order. Who took the money, not who sold.': U('owner_view.takings_note'),
 'Tax by class': U('owner_view.tax'), 'as the day report shows it': 'جیسے دن کی رپورٹ میں ہے', 'Total tax': 'کل ٹیکس',
 'Standard · 16%': f'معیاری · {L("16%")}', 'Drinks · 16%': f'مشروبات · {L("16%")}', 'Card rate · 5%': f'کارڈ ریٹ · {L("5%")}',
 'Item sales': 'آئٹم فروخت', 'by order day, before tax': 'آرڈر کے دن کے حساب سے، ٹیکس سے پہلے', 'Item': 'آئٹم', 'Margin': 'منافع', 'No cost': 'لاگت نہیں',
 'Burgers · 86 sold': f'برگر · {L("86")} بکے', 'Rice · 41 sold': f'چاول · {L("41")} بکے', 'Sides · 97 sold': f'سائیڈز · {L("97")} بکے',
 'Sandwiches · 38 sold': f'سینڈوچ · {L("38")} بکے', 'Mains · 22 sold · recipe missing': f'مین کورس · {L("22")} بکے · ترکیب نہیں',
 'All 48 items · Rs 171,280': f'تمام {L("48")} آئٹم · {L("Rs 171,280")}',
 'Chicken burger': 'چکن برگر', 'Chicken biryani': 'چکن بریانی', 'Masala fries': 'مصالحہ فرائز', 'Club sandwich': 'کلب سینڈوچ', 'Daal': 'دال',
 'Sales counts what customers paid today, with tax and service charge. Item sales count food ordered today, before tax. Carried orders and returns of earlier days make the two differ.':
   'فروخت وہ رقم ہے جو گاہکوں نے آج ادا کی، ٹیکس اور سروس چارج سمیت۔ آئٹم فروخت آج آرڈر ہوا کھانا ہے، ٹیکس سے پہلے۔ اگلے دن تک چلنے والے آرڈر اور پچھلے دنوں کی واپسی دونوں میں فرق لاتے ہیں۔',
}
LEAK = {
 'Leakage · today': 'نقصان · آج', 'Total leakage · so far': 'کل نقصان · اب تک', 'as of 2:31 PM': f'{L("2:31 PM")} تک',
 '↑ 1.6× usual': f'{L("↑ 1.6×")} معمول', 'a usual whole Friday is Rs 14,700': f'عام پورا جمعہ {L("Rs 14,700")} ہے',
 'All the kinds below added up. Void value is food voided before it was billed. It isn’t on the day report, so this total is more than the day report’s losses.': U('owner_view.leak.help'),
 'Discounts': U('today.disc'), 'Free items': U('today.free'), 'Bills reopened': U('today.reopens'), 'Returns': U('owner_view.k.return'),
 'Void value ': 'وائیڈ کی مالیت ', '(not on the day report)': '(دن کی رپورٹ میں نہیں)', 'Cash short': U('owner_view.k.cash_short'), 'Waste': U('owner_view.k.waste'),
 '14 times · 1.6× usual': f'{L("14")} بار · {L("1.6×")} معمول', '1 time': f'{L("1")} بار', '2 times': f'{L("2")} بار', '3 times': f'{L("3")} بار', '4 times': f'{L("4")} بار',
 '5 times · 1 after bill printed': f'{L("5")} بار · {L("1")} بل پرنٹ کے بعد', '1 shift · Bilal A.': f'{L("1")} شفٹ · {L("Bilal A.")}',
 'Cash per shift': U('owner_view.cash_shifts'), 'cash difference': 'کیش کا فرق', 'Short Rs 2,400': f'کم {L("Rs 2,400")}', '✓ Exact': '✓ پورا',
 '9:00 AM – 1:05 PM · expected Rs 64,820 · counted Rs 62,420 · reason: don’t know · sign-off waiting':
   f'{L("9:00 AM – 1:05 PM")} · ہونا چاہیے {L("Rs 64,820")} · گنا {L("Rs 62,420")} · وجہ: معلوم نہیں · منظوری باقی',
 '9:00 AM – 12:00 PM · Rs 18,300': f'{L("9:00 AM – 12:00 PM")} · {L("Rs 18,300")}', 'Still open': U('today.open'),
 'Sana K. · Zara M.': L('Sana K. · Zara M.'), 'Since 1:05 PM and 12:00 PM': f'{L("1:05 PM")} اور {L("12:00 PM")} سے',
 'Handed over unpaid · Wallet not received': f'{U("owner_view.k.unpaid")} · {U("desk.s5.wallet_not_received")}', 'None today': 'آج کوئی نہیں',
 'To verify': U('mgr.verify'), '2 wallet payments · oldest since 1:51 PM': f'{L("2")} والٹ ادائیگیاں · سب سے پرانی {L("1:51 PM")} سے',
 'Waste by stock item': U('owner_view.waste_items'), 'Chicken': 'چکن', 'Bread buns': 'بن', 'Milk': 'دودھ',
}
NU = "'Noto Nastaliq Urdu', 'Plus Jakarta Sans', serif"

def urdu(src, table, title, h):
    t = {**COMMON, **table}
    miss = set()
    def rep(m):
        txt = m.group(1)
        if txt in t: return '>' + t[txt] + '<'
        if re.search(r'[A-Za-z]', txt): miss.add(txt); return '>' + L(txt) + '<'
        if re.search(r'\d', txt): return '>' + L(txt) + '<'
        return m.group(0)
    body = src.split('<x-dc>', 1)[1].split('</x-dc>', 1)[0]
    hel, rest = body.split('</helmet>', 1)
    out = hel + '</helmet>' + re.sub(r'>([^<>]*\S[^<>]*)<', rep, rest)
    out = out.replace("'Plus Jakarta Sans', system-ui, sans-serif", NU).replace("'Plus Jakarta Sans', sans-serif", NU)
    out = out.replace('<helmet>', '<helmet>', 1)
    out = re.sub(r'<div style="width: 390px; height: \d+px', f'<div dir="rtl" style="width: 390px; height: {h}px', out, count=1)
    out = out.replace('family=Plus+Jakarta+Sans:wght@400;500;600;700;800&', 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Nastaliq+Urdu:wght@400;600;700&')
    out = out.replace('.n{font-variant-numeric:tabular-nums}', ".n{font-variant-numeric:tabular-nums;font-family:'Plus Jakarta Sans',sans-serif !important;direction:ltr;unicode-bidi:isolate}\n.l{direction:ltr;unicode-bidi:isolate;font-family:'Plus Jakarta Sans',sans-serif}")
    # charts and axis rows stay left-to-right
    out = out.replace('<svg viewBox', '<svg dir="ltr" viewBox')
    head, tail = src.split('<x-dc>', 1)[0], src.split('</x-dc>', 1)[1]
    head = head.replace('<html lang="en">', '<html lang="ur">')
    head = re.sub(r'<title>[^<]*</title>', f'<title>{title}</title>', head)
    tail = re.sub(r'"height":\d+', f'"height":{h}', tail, count=1)
    return head + '<x-dc>' + out + '</x-dc>' + tail, miss

P = 'project/'
for name, tab, h in (('CF-Sales', SALES, 2800), ('CF-Leakage', LEAK, 1940)):
    src = open(P + name + '.dc.html').read()
    u, miss = urdu(src, tab, name.split('-')[1] + ' · Urdu', h)
    open(P + name + 'Urdu.dc.html', 'w').write(u)
    print(name, 'unmapped:', sorted(miss))

f = P + 'CF-SalesUrdu.dc.html'; t = open(f).read()
t = t.replace('<div style="display: flex; justify-content: space-between; font: 600 11px \'Noto Nastaliq Urdu\'', '<div dir="ltr" style="display: flex; justify-content: space-between; font: 600 11px \'Noto Nastaliq Urdu\'', 1)
open(f, 'w').write(t)
