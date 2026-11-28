# 05-DESK string keys (en + ur)

Generated from `gen/strings.py`. Numbers, money, times, tokens, plates and bill numbers are never inside a string: they fill `{n}`-style slots and render LTR. `shell.*` keys marked in `strings.py` with `+` are new; the other `shell.*` keys exist in 02b-TK.

| Key | English | Urdu |
|---|---|---|
| `shell.tab.takeaway` | Takeaway | ٹیک اوے |
| `shell.tab.parking` | Parking | پارکنگ |
| `shell.tab.dine_in` | Dine in | ڈائن اِن |
| `shell.tab.cashier` | Cash desk | کیش ڈیسک |
| `shell.tab.manager` | Manager tools | مینیجر ٹولز |
| `shell.live` | Live | لائیو |
| `shell.offline` | Hub offline | ہب بند ہے |
| `shell.rush` | Rush | رش |
| `shell.requests` | Requests | درخواستیں |
| `shell.inbox` | Inbox | اِن باکس |
| `shell.ctx.desk` | Cash desk | کیش ڈیسک |
| `shell.ctx.shift` | Shift since {t} · drawer | شفٹ {t} سے · دراز |
| `shell.ctx.no_shift` | No shift open | شفٹ نہیں کھلی |
| `shell.ctx.manager` | Manager tools | مینیجر ٹولز |
| `shell.ctx.manager_sub` | Day {d} · open | دن {d} · کھلا |
| `shell.day.closed` | Day not started — bills can’t be paid | دن شروع نہیں ہوا — بل ادا نہیں ہو سکتے |
| `shell.day.start` | Start day | دن شروع کریں |
| `shell.day.ask` | Ask a manager to start the day | مینیجر سے دن شروع کروائیں |
| `shell.shift.closed` | No shift open — cash can’t be taken | شفٹ نہیں کھلی — کیش نہیں لے سکتے |
| `shell.shift.open` | Open my shift | میری شفٹ کھولیں |
| `shell.offline.banner` | Hub offline — no money can be taken. Bills show as of {t}. | ہب بند ہے — کوئی پیسہ نہیں لیا جا سکتا۔ بل {t} تک کے ہیں۔ |
| `shell.offline.do` | Tell the customer to wait a minute. Nothing is lost. | گاہک کو ایک منٹ رُکنے کا کہیں۔ کچھ ضائع نہیں ہوا۔ |
| `desk.search` | Table, token, plate, bill no. or phone | میز، ٹوکن، پلیٹ، بل نمبر یا فون |
| `desk.to_pay` | To pay | ادائیگی باقی |
| `desk.paid_today` | Paid today | آج ادا شدہ |
| `desk.riders` | Riders | رائیڈر |
| `desk.g.asked` | Waiting to pay · longest first | ادائیگی کے انتظار میں · پہلے سب سے پرانا |
| `desk.g.manager` | Waiting for a manager | مینیجر کا انتظار |
| `desk.g.not_asked` | Still eating · no bill asked | ابھی کھا رہے ہیں · بل نہیں مانگا |
| `desk.g.more` | {n} more | {n} اور |
| `desk.asked` | asked {n} min | {n} منٹ پہلے مانگا |
| `desk.at_counter` | at counter {n} min | کاؤنٹر پر {n} منٹ |
| `desk.just_now` | just now | ابھی |
| `desk.open_for` | open {n} min | {n} منٹ سے کھلا |
| `desk.type.dine_in` | Dine in | ڈائن اِن |
| `desk.type.takeaway` | Takeaway | ٹیک اوے |
| `desk.type.parking` | Parking | پارکنگ |
| `desk.type.delivery` | Delivery | ڈیلیوری |
| `desk.badge.partly` | Part paid | جزوی ادا |
| `desk.badge.card` | On card machine | کارڈ مشین پر |
| `desk.badge.waiting` | Waiting for manager | مینیجر کا انتظار |
| `desk.badge.approved` | Approved | منظور |
| `desk.badge.ready` | Ready | تیار |
| `desk.badge.blocked` | Can’t close yet | ابھی بند نہیں ہو سکتا |
| `desk.badge.void` | Void waiting | وائیڈ کا انتظار |
| `desk.left` | left {n} | باقی {n} |
| `desk.take.card` | Card · my shift | کارڈ · میری شفٹ |
| `desk.take.bills` | Bills · my shift | بل · میری شفٹ |
| `desk.take.due` | Still to pay | ابھی باقی |
| `desk.take.cash` | Cash in drawer | دراز میں کیش |
| `desk.take.cash_hidden` | counted at close | بند کرتے وقت گنیں |
| `desk.tool.drawer` | Open drawer | دراز کھولیں |
| `desk.tool.petty` | Petty cash | چھوٹا خرچ |
| `desk.tool.shift` | My shift | میری شفٹ |
| `desk.empty_t` | No bills to pay | کوئی بل باقی نہیں |
| `desk.empty_p` | Bills show here as soon as a table orders or a takeaway is placed. | جیسے ہی کوئی میز آرڈر کرے یا ٹیک اوے لگے، بل یہاں آ جائیں گے۔ |
| `desk.idle_t` | Tap a bill, or type its number | بل پر ٹیپ کریں، یا اس کا نمبر لکھیں |
| `desk.idle_p` | The bill waiting longest is at the top. Enter opens it. | سب سے زیادہ انتظار والا بل سب سے اوپر ہے۔ Enter دبائیں تو کھل جائے گا۔ |
| `desk.keys.find` | find a table, token or plate | میز، ٹوکن یا پلیٹ ڈھونڈیں |
| `desk.keys.open` | open the top bill | سب سے اوپر والا بل کھولیں |
| `desk.keys.method` | cash · card | کیش · کارڈ |
| `desk.keys.paid` | Paid · print receipt | ادا ہو گیا · رسید پرنٹ |
| `desk.keys.split` | split | تقسیم |
| `desk.keys.next` | next bill | اگلا بل |
| `desk.found` | {n} found | {n} ملے |
| `desk.nothing` | Nothing matches. Try the bill number from the receipt. | کچھ نہیں ملا۔ رسید والا بل نمبر لکھ کر دیکھیں۔ |
| `desk.failed` | Bills didn’t load | بل لوڈ نہیں ہوئے |
| `desk.retry` | Try again | دوبارہ کوشش کریں |
| `desk.as_of` | as of {t} | {t} تک |
| `bill.table` | Table {n} | میز {n} |
| `bill.token` | Token {n} | ٹوکن {n} |
| `bill.car` | Car {n} | گاڑی {n} |
| `bill.waiter` | by {n} | {n} نے لیا |
| `bill.asked_at` | Bill asked {t} | بل {t} پر مانگا |
| `bill.guests` | {n} guests | {n} مہمان |
| `bill.act.split` | Split | تقسیم |
| `bill.act.discount` | Discount | رعایت |
| `bill.act.check` | Check bill | چیک بل |
| `bill.act.more` | More | مزید |
| `bill.on_bill` | On the bill | بل پر |
| `bill.items` | {n} items | {n} آئٹم |
| `bill.subtotal` | Items | آئٹم |
| `bill.discount` | Discount · {r} | رعایت · {r} |
| `bill.service` | Service charge | سروس چارج |
| `bill.tax_cash` | Sales tax · cash {n} | سیلز ٹیکس · کیش {n} |
| `bill.tax_card` | Sales tax · card {n} | سیلز ٹیکس · کارڈ {n} |
| `bill.tax_pick` | Sales tax · pick cash or card | سیلز ٹیکس · کیش یا کارڈ چنیں |
| `bill.round` | Rounding | راؤنڈنگ |
| `bill.total` | Total | کل |
| `bill.total_cash` | Total in cash | کیش میں کل |
| `bill.total_card` | Total by card | کارڈ سے کل |
| `bill.paid_part` | Already paid | پہلے ادا شدہ |
| `bill.fiscal_ok` | PRA connected · invoice number prints on the receipt | PRA جڑا ہوا ہے · رسید پر انوائس نمبر آئے گا |
| `bill.fiscal_wait` | PRA slow · {n} invoices waiting to send — paying still works | PRA سست ہے · {n} انوائس بھیجنے باقی — ادائیگی چلتی رہے گی |
| `bill.tag.comp` | Free | مفت |
| `bill.tag.void` | Void waiting | وائیڈ کا انتظار |
| `bill.tag.new` | New | نیا |
| `bill.check_printed` | Check bill printed {t} | چیک بل {t} پر پرنٹ ہوا |
| `bill.more.service` | Service charge on / off | سروس چارج لگائیں / ہٹائیں |
| `bill.more.buyer` | Customer CNIC / NTN | گاہک کا شناختی کارڈ / این ٹی این |
| `bill.more.screen` | Show bill on customer screen | بل گاہک کی اسکرین پر دکھائیں |
| `bill.more.comp` | Undo a free item | مفت آئٹم واپس لیں |
| `pay.how` | How are they paying? | گاہک کیسے ادا کر رہا ہے؟ |
| `pay.cash` | Cash | کیش |
| `pay.card` | Card | کارڈ |
| `pay.cash_sub` | tax {n} | ٹیکس {n} |
| `pay.card_sub` | tax {n} · card machine | ٹیکس {n} · کارڈ مشین |
| `pay.say` | Say this amount to the customer | گاہک کو یہ رقم بتائیں |
| `pay.to_pay` | To pay | ادا کرنا ہے |
| `pay.gave` | Customer gave | گاہک نے دیے |
| `pay.exact` | Exact | پوری رقم |
| `pay.change` | Give change | بقایا دیں |
| `pay.short` | Short by | کم ہیں |
| `pay.notes` | Give: | دیں: |
| `pay.round_change` | Round the change: take {n} more → give back {m}. Only if the customer wants. | بقایا پورا کریں: {n} اور لیں → {m} واپس دیں۔ صرف اگر گاہک چاہے۔ |
| `pay.round_use` | Customer gave {n} | گاہک نے {n} دیے |
| `pay.paid` | Paid · print receipt | ادا ہو گیا · رسید پرنٹ |
| `pay.paid_noprint` | Paid | ادا ہو گیا |
| `pay.short_btn` | Short by {n} | {n} کم ہیں |
| `pay.change_method` | Change cash / card | کیش / کارڈ بدلیں |
| `pay.mixed` | Part cash, part card | کچھ کیش، کچھ کارڈ |
| `pay.pick_first` | Pick cash, card or QR first | پہلے کیش، کارڈ یا کیو آر چنیں |
| `pay.why.void` | Can’t close yet: 1 void is waiting for a manager | ابھی بند نہیں: ایک وائیڈ مینیجر کی منظوری کا منتظر ہے |
| `pay.why.discount` | Can’t close yet: discount waiting for a manager | ابھی بند نہیں: رعایت مینیجر کی منظوری کی منتظر ہے |
| `pay.why.offline` | Hub offline — payments are off until it’s back | ہب بند ہے — واپس آنے تک ادائیگی بند ہے |
| `pay.why.shift` | Open your shift to take money | پیسے لینے کے لیے اپنی شفٹ کھولیں |
| `pay.total_changed` | The bill changed while you were here (a void was approved). New total {n}. Check with the customer. | آپ کے سامنے بل بدل گیا (ایک وائیڈ منظور ہوا)۔ نیا کل {n}۔ گاہک سے تصدیق کریں۔ |
| `pay.err.title` | Not paid — nothing was taken | ادا نہیں ہوا — کوئی پیسہ نہیں لیا گیا |
| `pay.err.retry` | Try again (same payment, never twice) | دوبارہ کوشش (وہی ادائیگی، دو بار نہیں) |
| `card.send` | Customer paying by card | گاہک کارڈ سے دے رہا ہے |
| `card.on` | On the card machine | کارڈ مشین پر |
| `card.on_p` | Waiting for the slip. You can take other bills meanwhile. | سلپ کا انتظار ہے۔ اس دوران دوسرے بل لے سکتے ہیں۔ |
| `card.code` | Approval code from the slip | سلپ پر منظوری کوڈ |
| `card.code_hint` | 6 letters or numbers, printed as “AUTH” or “APPR” | 6 حروف یا ہندسے، سلپ پر “AUTH” یا “APPR” لکھا ہوتا ہے |
| `card.code_bad` | 6 characters needed — you typed 5 | 6 حروف یا ہندسے چاہئیں — آپ نے 5 لکھے |
| `card.failed` | Card declined | کارڈ نہیں چلا |
| `card.busy` | Card machine is with {n} · {t} | کارڈ مشین {n} کے پاس ہے · {t} |
| `card.busy_p` | Take cash from this customer, or let them wait for the machine. | اس گاہک سے کیش لیں، یا مشین کا انتظار کروائیں۔ |
| `card.wait_q` | Wait for the machine | مشین کا انتظار |
| `card.free` | Machine free | مشین فارغ |
| `card.check_ref` | Card · code {n} | کارڈ · کوڈ {n} |
| `done.paid` | Paid · {n} | ادا ہو گیا · {n} |
| `done.receipt` | Receipt printing on Counter 1 | رسید کاؤنٹر 1 پر پرنٹ ہو رہی ہے |
| `done.receipt_failed` | Receipt didn’t print — printer out of paper | رسید پرنٹ نہیں ہوئی — پرنٹر میں کاغذ ختم |
| `done.print_to` | Print on… | اس پر پرنٹ کریں… |
| `done.invoice` | Bill no. | بل نمبر |
| `done.fiscal` | PRA invoice | PRA انوائس |
| `done.fiscal_wait` | sending… | بھیجا جا رہا ہے… |
| `done.method` | Paid by | ادائیگی |
| `done.next` | Next bill: {n} | اگلا بل: {n} |
| `done.next_sub` | opens in {n} s, or press Enter | {n} سیکنڈ میں کھلے گا، یا Enter دبائیں |
| `done.next_change` | press Enter when the change is in their hand | بقایا گاہک کے ہاتھ میں دے کر Enter دبائیں |
| `done.stay` | Stay here | یہیں رہیں |
| `done.reprint` | Print again | دوبارہ پرنٹ |
| `split.title` | Split the bill | بل تقسیم کریں |
| `split.sub` | {n} total in cash. Each person can pay cash or card. | کیش میں کل {n}۔ ہر شخص کیش یا کارڈ سے دے سکتا ہے۔ |
| `split.equal` | Equal shares | برابر حصے |
| `split.items` | By items | آئٹم کے حساب سے |
| `split.amount` | By amount | رقم کے حساب سے |
| `split.people` | people | افراد |
| `split.each` | {n} each | ہر ایک {n} |
| `split.last` | last pays {n} | آخری {n} دے گا |
| `split.go` | Split into {n} | {n} حصوں میں تقسیم |
| `split.person` | Person {n} | فرد {n} |
| `split.paid_by` | paid · {n} | ادا · {n} |
| `split.now` | paying now | ابھی ادا کر رہا ہے |
| `split.waiting` | waiting | انتظار |
| `split.left` | {n} people left · {m} | {n} افراد باقی · {m} |
| `split.undo` | Change split | تقسیم بدلیں |
| `split.drag` | Tap items to put them on a person | آئٹم پر ٹیپ کر کے کسی فرد کو دیں |
| `split.unplaced` | {n} items not placed yet | {n} آئٹم ابھی کسی کو نہیں دیے |
| `split.place_first` | Place all items first | پہلے سب آئٹم تقسیم کریں |
| `disc.title` | Discount | رعایت |
| `disc.round` | Round down to {n} | {n} تک کم کریں |
| `disc.round_sub` | {n} off · within your limit, no manager needed | {n} کم · آپ کی حد میں، مینیجر کی ضرورت نہیں |
| `disc.round_sub_ask` | {n} off · a manager approves every discount | {n} کم · ہر رعایت مینیجر منظور کرتا ہے |
| `disc.or` | or a bigger discount | یا بڑی رعایت |
| `disc.amount` | Amount | رقم |
| `disc.percent` | Percent | فیصد |
| `disc.reason` | Why? | کیوں؟ |
| `disc.r.regular` | Regular customer | پرانا گاہک |
| `disc.r.staff` | Staff | عملہ |
| `disc.r.owner` | Owner guest | مالک کا مہمان |
| `disc.r.complaint` | Complaint | شکایت |
| `disc.r.round` | Round off | راؤنڈ آف |
| `disc.r.other` | Other | دیگر |
| `disc.new_total` | New total in cash | کیش میں نیا کل |
| `disc.ask` | Ask a manager | مینیجر سے منظوری لیں |
| `disc.apply` | Apply | لاگو کریں |
| `disc.needs` | A manager approves on their own phone. You can take other bills meanwhile. | مینیجر اپنے فون پر منظور کرے گا۔ اس دوران دوسرے بل لے سکتے ہیں۔ |
| `disc.sent` | Sent to Imran (manager) · {n} min | عمران (مینیجر) کو بھیجا · {n} منٹ |
| `disc.withdraw` | Take back | واپس لیں |
| `disc.moved` | {n} moved to “Waiting for a manager”. Next bill opened. | {n} “مینیجر کا انتظار” میں چلا گیا۔ اگلا بل کھل گیا۔ |
| `disc.approved` | Imran approved {n} off on {b} — it’s back at the top | عمران نے {b} پر {n} کی رعایت منظور کی — بل واپس سب سے اوپر |
| `disc.open` | Open | کھولیں |
| `paid.col.bill` | Bill no. | بل نمبر |
| `paid.col.who` | Table / token | میز / ٹوکن |
| `paid.col.time` | Paid at | وقت |
| `paid.col.how` | How | کیسے |
| `paid.col.amount` | Amount | رقم |
| `paid.col.by` | Taken by | لینے والا |
| `paid.reprint` | Print again | دوبارہ پرنٹ |
| `paid.reopen` | Reopen | دوبارہ کھولیں |
| `paid.return` | Return an item | آئٹم واپس |
| `paid.show` | Show | دیکھیں |
| `paid.reopened` | Reopened | دوبارہ کھلا |
| `paid.sel_h` | Paid · {t} · {who} | ادا · {t} · {who} |
| `reopen.title` | Reopen bill {n} | بل {n} دوبارہ کھولیں |
| `reopen.sub` | The paid bill is cancelled with a credit note. Payments stay on the bill — nothing is paid twice. | ادا شدہ بل کریڈٹ نوٹ سے منسوخ ہوگا۔ ادائیگیاں بل پر رہیں گی — کچھ دو بار ادا نہیں ہوگا۔ |
| `reopen.r.wrong_item` | Wrong item billed | غلط آئٹم بل ہوا |
| `reopen.r.wrong_mode` | Wrong cash / card | کیش / کارڈ غلط |
| `reopen.r.returned` | Customer returned an item | گاہک نے آئٹم واپس کیا |
| `reopen.r.price` | Price wrong | قیمت غلط |
| `reopen.r.other` | Other | دیگر |
| `reopen.ask` | Ask a manager to reopen | دوبارہ کھولنے کے لیے مینیجر سے پوچھیں |
| `reopen.give_back` | Give back | واپس دیں |
| `reopen.give_back_sub` | New total {n} · already paid {m} | نیا کل {n} · پہلے ادا {m} |
| `reopen.give_back_btn` | Gave back · print | واپس دے دیے · پرنٹ |
| `fixref.title` | Fix the card code | کارڈ کوڈ درست کریں |
| `fixref.sub` | Changing a card payment of {n} needs a manager. The payment stays on the bill until they say yes. | {n} کی کارڈ ادائیگی بدلنے کے لیے مینیجر چاہیے۔ ان کی منظوری تک ادائیگی بل پر رہے گی۔ |
| `fixref.was` | Typed | لکھا گیا |
| `fixref.now` | Correct code | درست کوڈ |
| `fixref.go` | Fix code | کوڈ درست کریں |
| `shift.open_t` | Open your shift to start taking money | پیسے لینے کے لیے اپنی شفٹ کھولیں |
| `shift.open_p` | Count the cash already in the drawer. Every payment you take goes into this shift. | دراز میں پہلے سے موجود کیش گنیں۔ آپ کی ہر ادائیگی اسی شفٹ میں جائے گی۔ |
| `shift.start_cash` | Starting cash in the drawer | دراز میں شروع کا کیش |
| `shift.empty_drawer` | Drawer is empty | دراز خالی ہے |
| `shift.this_drawer` | Use this drawer (Counter 1) | یہ دراز استعمال کریں (کاؤنٹر 1) |
| `shift.open_btn` | Open shift with {n} | {n} کے ساتھ شفٹ کھولیں |
| `shift.mine` | My shift | میری شفٹ |
| `shift.since` | Since {t} · Counter 1 drawer · started with {n} | {t} سے · کاؤنٹر 1 دراز · {n} سے شروع |
| `shift.close_t` | Count the drawer | دراز گنیں |
| `shift.close_p` | Count every note. The expected amount shows only after you finish — count honestly. | ہر نوٹ گنیں۔ متوقع رقم گنتی کے بعد ہی دکھے گی — ایمانداری سے گنیں۔ |
| `shift.coins` | Coins | سکے |
| `shift.counted` | Counted | گنا گیا |
| `shift.count_done` | Count done — show the difference | گنتی مکمل — فرق دکھائیں |
| `shift.handover` | Hand over to next cashier | اگلے کیشیئر کو دیں |
| `shift.expected` | Should be | ہونا چاہیے |
| `shift.diff` | Cash difference | کیش کا فرق |
| `shift.short` | Short | کم |
| `shift.over` | Extra | زیادہ |
| `shift.why` | Why is cash short? (needed above {n}) | کیش کیوں کم ہے؟ ({n} سے زیادہ پر ضروری) |
| `shift.r.change` | Wrong change given | غلط بقایا دیا |
| `shift.r.petty` | Petty cash not written | چھوٹا خرچ درج نہیں ہوا |
| `shift.r.card_as_cash` | Card entered as cash | کارڈ کیش میں درج ہوا |
| `shift.r.unknown` | Don’t know | معلوم نہیں |
| `shift.r.count_again` | Count again | دوبارہ گنیں |
| `shift.close_btn` | Close shift · send to manager | شفٹ بند کریں · مینیجر کو بھیجیں |
| `shift.signoff` | A manager signs off this difference on their phone. | مینیجر اپنے فون پر یہ فرق منظور کرے گا۔ |
| `shift.takings` | This shift | یہ شفٹ |
| `shift.card` | Card | کارڈ |
| `shift.cash` | Cash | کیش |
| `shift.petty` | Petty cash out | چھوٹا خرچ |
| `shift.advances` | Advances not settled | ایڈوانس باقی |
| `shift.handover_t` | Hand over the drawer | دراز حوالے کریں |
| `shift.handover_p` | Count with the next cashier. The shift stays open; their payments show by name. | اگلے کیشیئر کے ساتھ گنیں۔ شفٹ کھلی رہے گی؛ ان کی ادائیگیاں نام سے دکھیں گی۔ |
| `shift.handover_to` | Next cashier | اگلا کیشیئر |
| `shift.handover_btn` | Hand over to {n} | {n} کو حوالے کریں |
| `petty.title` | Petty cash | چھوٹا خرچ |
| `petty.out` | Cash out | کیش نکالا |
| `petty.in` | Cash in | کیش ڈالا |
| `petty.adv` | Staff advance | عملے کو ایڈوانس |
| `petty.what` | What for? | کس لیے؟ |
| `petty.c.ice` | Ice | برف |
| `petty.c.supplies` | Supplies | سامان |
| `petty.c.gas` | Gas cylinder | گیس سلنڈر |
| `petty.c.transport` | Rickshaw / fuel | رکشہ / پیٹرول |
| `petty.c.utilities` | Bills | یوٹیلیٹی بل |
| `petty.c.other` | Other | دیگر |
| `petty.amount` | Amount | رقم |
| `petty.to` | Paid to (optional) | کس کو دیا (اختیاری) |
| `petty.limit_ok` | Up to {n} is recorded at once (branch setting) | {n} تک فوراً درج ہوتا ہے (برانچ سیٹنگ) |
| `petty.limit_over` | Over {n} — a manager approves it | {n} سے زیادہ — مینیجر منظور کرے گا |
| `petty.save` | Take out {n} · open drawer | {n} نکالیں · دراز کھولیں |
| `drawer.title` | Open the drawer without a sale | بغیر فروخت دراز کھولیں |
| `drawer.p` | Every opening is recorded with your name and the reason. | ہر بار دراز کھلنا آپ کے نام اور وجہ کے ساتھ درج ہوتا ہے۔ |
| `drawer.r.change` | Change for a note | نوٹ کا کھلا |
| `drawer.r.check` | Check the drawer | دراز چیک کریں |
| `drawer.r.other` | Other | دیگر |
| `drawer.go` | Open drawer | دراز کھولیں |
| `rider.title` | Rider cash | رائیڈر کیش |
| `rider.sub` | {n} orders out · {m} to collect | {n} آرڈر باہر · {m} وصول کرنا ہے |
| `rider.out` | Out since {t} | {t} سے باہر |
| `rider.orders` | {n} orders | {n} آرڈر |
| `rider.delivered` | Delivered | پہنچ گیا |
| `rider.cod` | Cash on delivery | نقد پر ڈیلیوری |
| `rider.prepaid` | Paid already | پہلے ادا |
| `rider.returned` | Came back | واپس آیا |
| `rider.should` | Should bring | لانا چاہیے |
| `rider.brought` | Rider gave | رائیڈر نے دیے |
| `rider.settle` | Settle {n} orders · {m} | {n} آرڈر نمٹائیں · {m} |
| `rider.short` | {n} short — note it on the rider | {n} کم — رائیڈر کے نام درج کریں |
| `rider.done` | {n} settled · {m} orders closed | {n} نمٹ گئے · {m} آرڈر بند |
| `rider.later` | Delivery needs its own spec before it can be built (GAPS G-14). | ڈیلیوری بنانے سے پہلے اس کی اپنی اسپیک چاہیے (GAPS G-14)۔ |
| `mgr.title` | Manager tools | مینیجر ٹولز |
| `mgr.today` | Today so far | آج اب تک |
| `mgr.today_sub` | Sales, cash, card, discounts — live | فروخت، کیش، کارڈ، رعایتیں — لائیو |
| `mgr.trail` | Money trail | پیسوں کا ریکارڈ |
| `mgr.trail_sub` | Who gave every discount, free item, void and refund | ہر رعایت، مفت آئٹم، وائیڈ اور واپسی کس نے دی |
| `mgr.shifts` | Shifts | شفٹیں |
| `mgr.shifts_sub` | {n} open · close someone’s shift | {n} کھلی · کسی کی شفٹ بند کریں |
| `mgr.days` | Closed days | بند دن |
| `mgr.days_sub` | Every closed day’s report, print again | ہر بند دن کی رپورٹ، دوبارہ پرنٹ |
| `mgr.audit` | Activity log | سرگرمی لاگ |
| `mgr.devices` | Devices | ڈیوائسز |
| `mgr.answer_phone` | Approve on your own phone — this kiosk is shared, so it can’t approve money. | اپنے فون پر منظور کریں — یہ کیوسک سب کا ہے، اس لیے یہاں پیسوں کی منظوری نہیں ہو سکتی۔ |
| `mgr.open_n` | {n} open | {n} کھلی |
| `mgr.bills_n` | {n} bills | {n} بل |
| `mgr.zone` | End of day | دن کا اختتام |
| `mgr.zone_p` | Closing the day can’t be undone. It prints the day report and starts a new day number. | دن بند کرنا واپس نہیں ہو سکتا۔ دن کی رپورٹ پرنٹ ہوگی اور نیا دن نمبر شروع ہوگا۔ |
| `mgr.close_day` | Close the day… | دن بند کریں… |
| `mgr.blockers` | {n} things to finish first | پہلے {n} کام ختم کریں |
| `today.title` | Today so far | آج اب تک |
| `today.sub` | Day {d} · live · nothing is closed yet | دن {d} · لائیو · ابھی کچھ بند نہیں |
| `today.net` | Sales after returns | واپسی کے بعد فروخت |
| `today.bills` | Bills paid | ادا شدہ بل |
| `today.avg` | Average bill | اوسط بل |
| `today.open` | Still open | ابھی کھلے |
| `today.by_how` | Money by how it was paid | ادائیگی کے طریقے سے رقم |
| `today.change` | change given | بقایا دیا |
| `today.disc` | Discounts | رعایتیں |
| `today.free` | Free items | مفت آئٹم |
| `today.voids` | Voids | وائیڈ |
| `today.reopens` | Bills reopened | دوبارہ کھلے بل |
| `today.petty` | Petty cash | چھوٹا خرچ |
| `today.shifts` | Shifts | شفٹیں |
| `today.fiscal` | PRA | PRA |
| `today.fiscal_v` | {a} sent · {p} waiting · {r} refused | {a} بھیجے · {p} باقی · {r} رد |
| `today.see_trail` | See who gave them | کس نے دیں، دیکھیں |
| `today.print` | Print | پرنٹ |
| `days.title` | Closed days | بند دن |
| `days.sub` | One report per closed day. Tap to see it or print it again. | ہر بند دن کی ایک رپورٹ۔ دیکھنے یا دوبارہ پرنٹ کے لیے ٹیپ کریں۔ |
| `days.col.day` | Day | دن |
| `days.col.no` | Report no. | رپورٹ نمبر |
| `days.col.net` | Sales | فروخت |
| `days.col.cash` | Cash | کیش |
| `days.col.card` | Card | کارڈ |
| `days.col.diff` | Cash difference | کیش کا فرق |
| `days.col.by` | Closed by | بند کرنے والا |
| `days.col.print` | Printed | پرنٹ |
| `trail.title` | Money trail | پیسوں کا ریکارڈ |
| `trail.sub` | Every money change today: what, on which bill, who asked, who approved, from which device. | آج ہر پیسوں کی تبدیلی: کیا، کس بل پر، کس نے مانگی، کس نے منظور کی، کس ڈیوائس سے۔ |
| `trail.all` | All | سب |
| `trail.col.time` | Time | وقت |
| `trail.col.what` | What | کیا |
| `trail.col.bill` | Bill | بل |
| `trail.col.amount` | Amount | رقم |
| `trail.col.reason` | Reason | وجہ |
| `trail.col.asked` | Asked by | کس نے مانگا |
| `trail.col.ok` | Approved by | کس نے منظور کیا |
| `trail.k.discount` | Discount | رعایت |
| `trail.k.free` | Free item | مفت آئٹم |
| `trail.k.void` | Void | وائیڈ |
| `trail.k.reopen` | Reopen | دوبارہ کھولا |
| `trail.k.payment` | Payment removed | ادائیگی ہٹائی |
| `trail.k.service` | Service charge off | سروس چارج ہٹا |
| `trail.k.diff` | Cash difference | کیش کا فرق |
| `trail.k.drawer` | Drawer opened | دراز کھلی |
| `trail.self` | no approval needed | منظوری کی ضرورت نہیں |
| `trail.by_person` | By person | فرد کے حساب سے |
| `close.title` | Close the day | دن بند کریں |
| `close.sub` | Everything below must be green. Fix each one here — the day closes only when all are done. | نیچے سب ہرا ہونا چاہیے۔ ہر کام یہیں ٹھیک کریں — سب مکمل ہونے پر ہی دن بند ہوگا۔ |
| `close.voids` | Void requests | وائیڈ درخواستیں |
| `close.voids_ok` | None waiting | کوئی باقی نہیں |
| `close.voids_bad` | {n} waiting for a manager | {n} مینیجر کی منتظر |
| `close.shifts` | Open shifts | کھلی شفٹیں |
| `close.shifts_bad` | {n} still open — each person counts their drawer | {n} ابھی کھلی — ہر شخص اپنی دراز گنے |
| `close.shifts_ok` | All counted | سب گنی گئیں |
| `close.diffs` | Cash differences to sign off | منظور کرنے والے کیش فرق |
| `close.diffs_bad` | {n} waiting | {n} باقی |
| `close.diffs_ok` | All signed off | سب منظور |
| `close.unbilled` | Orders not paid | غیر ادا شدہ آرڈر |
| `close.unbilled_bad` | {n} still open | {n} ابھی کھلے |
| `close.unbilled_ok` | All paid or carried to tomorrow | سب ادا یا کل پر منتقل |
| `close.fiscal` | PRA invoices | PRA انوائس |
| `close.fiscal_ok` | All sent | سب بھیج دیے |
| `close.fiscal_warn` | {n} still sending — they go after the close too | {n} ابھی جا رہے ہیں — بند ہونے کے بعد بھی جائیں گے |
| `close.fix.close_shift` | Close this shift | یہ شفٹ بند کریں |
| `close.fix.open` | Open | کھولیں |
| `close.fix.carry` | Carry to tomorrow | کل پر منتقل کریں |
| `close.fix.remind` | Remind | یاد دلائیں |
| `close.fix.answer` | Answer | جواب دیں |
| `close.btn_off` | Close the day · {n} to fix | دن بند کریں · {n} ٹھیک کرنا باقی |
| `close.btn` | Close day {d} · print day report | دن {d} بند کریں · رپورٹ پرنٹ |
| `close.confirm` | Type CLOSE to confirm | تصدیق کے لیے CLOSE لکھیں |
| `close.done_t` | Day {d} closed | دن {d} بند ہو گیا |
| `close.done_p` | Day report no. {n} is printing. Tomorrow starts when someone starts the day. | دن کی رپورٹ نمبر {n} پرنٹ ہو رہی ہے۔ کل کا دن تب شروع ہوگا جب کوئی دن شروع کرے گا۔ |
| `close.carry_t` | Carry {n} orders to tomorrow | {n} آرڈر کل پر منتقل کریں |
| `close.carry_r` | Still eating | ابھی کھا رہے ہیں |
| `appr.title` | Requests | درخواستیں |
| `appr.discount` | Discount on {n} | {n} پر رعایت |
| `appr.asked_by` | {n} asks · Counter 1 kiosk · {t} | {n} پوچھ رہا ہے · کاؤنٹر 1 کیوسک · {t} |
| `appr.bill_total` | Bill {n} → {m} | بل {n} → {m} |
| `appr.reason` | Reason | وجہ |
| `appr.history` | {n}’s discounts today: {m} | {n} کی آج کی رعایتیں: {m} |
| `appr.approve` | Approve | منظور کریں |
| `appr.reject` | Say no | انکار |
| `appr.pin` | Your PIN to approve | منظوری کے لیے اپنا PIN |
| `appr.variance` | Cash difference · {n} | کیش کا فرق · {n} |
| `appr.variance_sub` | {n} closed her shift {m} short | {n} نے شفٹ {m} کم پر بند کی |
| `appr.signoff` | Sign off | منظور کریں |
| `appr.dispute` | Dispute | اعتراض |
| `appr.waiting_n` | {n} waiting | {n} باقی |
| `pay.qr` | QR / wallet | کیو آر / والیٹ |
| `pay.qr_sub` | tax {n} · scan | ٹیکس {n} · اسکین |
| `qr.on_screen` | {n} QR on the customer screen | {n} کیو آر گاہک کی اسکرین پر |
| `qr.on_screen_p` | Customer scans and pays {n}. Ask to see their app’s “Paid” screen. | گاہک اسکین کر کے {n} ادا کرے۔ ان کی ایپ پر “Paid” اسکرین دیکھیں۔ |
| `qr.wallet` | Which app? (shows its QR) | کون سی ایپ؟ (اس کا کیو آر دکھے گا) |
| `qr.w.easypaisa` | Easypaisa | ایزی پیسہ |
| `qr.w.jazzcash` | JazzCash | جاز کیش |
| `qr.w.bank` | Bank / Raast | بینک / راست |
| `qr.w.raast` | Raast | راست |
| `qr.ref` | Reference on their screen (TID) · required | ان کی اسکرین پر حوالہ نمبر (TID) · ضروری |
| `qr.verify_note` | Goes to “To verify”. A manager matches it with the app or bank SMS at shift end. | “تصدیق باقی” میں جائے گا۔ مینیجر شفٹ کے آخر میں ایپ یا بینک SMS سے ملائے گا۔ |
| `qr.paid` | Paid · to verify · print receipt | ادا · تصدیق باقی · رسید پرنٹ |
| `cd.scan` | Scan karein · Scan to pay | اسکین کریں · Scan to pay |
| `cd.any` | Open Easypaisa and scan | ایزی پیسہ کھولیں اور اسکین کریں |
| `cd.exact` | Pay exactly this amount | بالکل یہی رقم ادا کریں |
| `cd.thanks` | Shukriya! | شکریہ! |
| `cd.thanks_p` | Payment received · Your receipt is printing | ادائیگی مل گئی · رسید پرنٹ ہو رہی ہے |
| `ver.title` | To verify | تصدیق باقی |
| `ver.sub` | Wallet and bank payments taken on the QR. Match each with the app or bank SMS, then tick it. | کیو آر پر لی گئی والیٹ اور بینک ادائیگیاں۔ ہر ایک کو ایپ یا بینک SMS سے ملا کر ٹک کریں۔ |
| `ver.col.wallet` | Wallet | والیٹ |
| `ver.col.ref` | Reference | حوالہ |
| `ver.col.state` | State | حالت |
| `ver.waiting` | To verify | تصدیق باقی |
| `ver.matched` | Matched | مل گیا |
| `ver.not` | Not received | نہیں ملا |
| `ver.tick` | Matched | مل گیا |
| `ver.not_btn` | Not received | نہیں ملا |
| `ver.total` | {n} to verify · {m} | {n} باقی · {m} |
| `ver.carry` | Not ticked by day close → carried to tomorrow’s list, never dropped. | دن بند ہونے تک ٹک نہ ہو → کل کی فہرست میں، کبھی ختم نہیں۔ |
| `ver.shift` | Wallet payments to verify | تصدیق باقی والیٹ ادائیگیاں |
| `scan.opened` | Scanned · {n} opened | اسکین ہوا · {n} کھل گیا |
| `drop.banner` | Drawer is above the limit — do a cash drop to the safe | دراز حد سے اوپر ہے — سیف میں کیش ڈراپ کریں |
| `drop.btn` | Cash drop | کیش ڈراپ |
| `drop.title` | Cash drop to the safe | سیف میں کیش ڈراپ |
| `drop.p` | Count the notes you take out, put them in a bag, write the bag number. A manager confirms on their phone. | نکالے گئے نوٹ گنیں، تھیلے میں ڈالیں، تھیلے کا نمبر لکھیں۔ مینیجر فون پر تصدیق کرے گا۔ |
| `drop.amount` | Taking out | نکال رہے ہیں |
| `drop.bag` | Bag / slip no. | تھیلا / پرچی نمبر |
| `drop.go` | Drop {n} · open drawer | {n} ڈراپ کریں · دراز کھولیں |
| `close.card` | Card machine settlement | کارڈ مشین سیٹلمنٹ |
| `close.card_bad` | Type the machine’s settlement total | مشین کا سیٹلمنٹ کل لکھیں |
| `close.card_pos` | POS card total | پی او ایس کارڈ کل |
| `close.card_machine` | Machine total | مشین کا کل |
| `close.verify` | Wallet payments to verify | تصدیق باقی والیٹ ادائیگیاں |
| `close.verify_warn` | {n} not ticked — they carry to tomorrow | {n} ٹک نہیں — کل کی فہرست میں جائیں گی |
| `trail.flags` | Flags | نشان |
| `trail.f.after_print` | after bill printed | بل پرنٹ کے بعد |
| `trail.f.reopens` | 3rd reopen today | آج تیسری بار کھولا |
| `trail.f.removed` | payment removed | ادائیگی ہٹائی |
| `trail.f.big_given` | cash given 10× the bill | بل سے 10 گنا کیش |
| `pay.big_note` | Check the 5,000 note | 5,000 کا نوٹ چیک کریں |
| `desk.keys.type` | type a table, token or plate | میز، ٹوکن یا پلیٹ لکھیں |
| `desk.keys.method3` | cash · card · QR | کیش · کارڈ · کیو آر |
| `desk.keys.given` | digits = customer gave | ہندسے = گاہک نے دیے |
| `desk.keys.scan` | scan a check bill or token slip | چیک بل یا ٹوکن پرچی اسکین کریں |
| `mgr.verify` | To verify | تصدیق باقی |
| `mgr.verify_sub` | Wallet / bank payments to match | والیٹ / بینک ادائیگیاں ملانی ہیں |
| `paid.duplicate` | Print again (DUPLICATE #{n}) | دوبارہ پرنٹ (DUPLICATE #{n}) |
| `disc.ask_short` | Ask | منظوری لیں |
| `bill.tax_qr` | Sales tax · QR / wallet {n} | سیلز ٹیکس · کیو آر / والیٹ {n} |
| `bill.total_qr` | Total · QR / wallet | کل · کیو آر / والیٹ |
| `bill.service_pct` | Service charge {n} | سروس چارج {n} |
| `bill.svc_add` | Add service charge {n} | سروس چارج {n} لگائیں |
| `bill.svc_remove` | Remove | ہٹائیں |
| `svc.added` | Service charge added to {n} · written in the money trail | {n} پر سروس چارج لگ گیا · منی ٹریل میں درج |
| `trail.f.service` | Service charge | سروس چارج |
| `trail.f.returns` | Returns | واپسی |
| `trail.f.advances` | Advances | ایڈوانس |
| `desk.found_phone` | Phone ending {n} | فون کے آخری ہندسے {n} |
| `desk.phone_hint` | Last 4 digits, 03xx… or +92… all work | آخری 4 ہندسے، 03xx… یا +92… سب چلتے ہیں |
| `ret.title` | Return from bill {n} | بل {n} سے واپسی |
| `ret.sub` | Pick what came back. A manager says yes on their phone, then you give the money back and a credit note prints. | جو واپس آیا وہ چنیں۔ مینیجر فون پر منظور کرے گا، پھر پیسے واپس دیں اور کریڈٹ نوٹ پرنٹ ہوگا۔ |
| `ret.what` | What came back? | کیا واپس آیا؟ |
| `ret.whole` | Whole bill (refund all) | پورا بل (سب واپس) |
| `ret.r.cold` | Cold / not fresh | ٹھنڈا / تازہ نہیں |
| `ret.r.wrong` | Wrong item served | غلط آئٹم دیا |
| `ret.r.quality` | Taste / quality | ذائقہ / معیار |
| `ret.r.late` | Took too long | بہت دیر ہو گئی |
| `ret.r.other` | Other | دیگر |
| `ret.back` | Money back | واپس دینے ہیں |
| `ret.how_back` | Paid by cash → give back cash | کیش سے ادا ہوا → کیش واپس |
| `ret.ask` | Ask a manager | مینیجر سے منظوری لیں |
| `ret.approved` | Approved by {n} on their phone | {n} نے فون پر منظور کیا |
| `ret.give_btn` | Gave back {n} · print credit note | {n} واپس دیے · کریڈٹ نوٹ پرنٹ |
| `ret.new_total` | Bill now | بل اب |
| `ret.paid` | Customer paid | گاہک نے ادا کیے |
| `rm.title` | Payments on this bill | اس بل کی ادائیگیاں |
| `rm.undo` | Undo · {t} left | واپس · {t} باقی |
| `rm.undo_note` | Your own cash payment in the last 2 minutes undoes at once. Anything else needs a manager. | آپ کی اپنی کیش ادائیگی 2 منٹ کے اندر فوراً واپس ہو سکتی ہے۔ باقی سب کے لیے مینیجر۔ |
| `rm.ask` | Ask a manager to change it | بدلنے کے لیے مینیجر سے پوچھیں |
| `adv.to` | Give to | کس کو دینا ہے |
| `adv.self` | Not to yourself | اپنے آپ کو نہیں |
| `adv.today` | {n} today: {m} of {c} · {l} left | {n} آج: {c} میں سے {m} · {l} باقی |
| `adv.always` | Every advance needs a manager, on their own phone. | ہر ایڈوانس کے لیے مینیجر کی منظوری، ان کے اپنے فون پر۔ |
| `adv.ask` | Ask a manager · {n} to {m} | مینیجر سے پوچھیں · {m} کو {n} |
| `adv.cap_over` | Over the daily limit: {n} can get {l} more today | روزانہ حد سے زیادہ: {n} کو آج صرف {l} اور مل سکتے ہیں |
| `adv.settle_t` | Settle an advance | ایڈوانس کا حساب |
| `adv.settle_p` | {n} took {m} at {t}. Write what came back and what was spent. A manager says yes. | {n} نے {t} پر {m} لیے۔ لکھیں کتنا واپس آیا اور کتنا خرچ ہوا۔ مینیجر منظور کرے گا۔ |
| `adv.returned` | Came back in cash | کیش میں واپس آیا |
| `adv.spent` | Spent | خرچ ہوا |
| `adv.settle_btn` | Ask a manager to settle | حساب کے لیے مینیجر سے پوچھیں |
| `adv.open` | Open advances | باقی ایڈوانس |
| `adv.settle` | Settle | حساب |
| `cashok.title` | Is that right? | کیا یہ درست ہے؟ |
| `cashok.p` | Customer gave {g} for {d} — change {c}. That is more change than the biggest note. | گاہک نے {d} کے لیے {g} دیے — بقایا {c}۔ یہ سب سے بڑے نوٹ سے زیادہ بقایا ہے۔ |
| `cashok.fix` | No, fix the amount | نہیں، رقم درست کریں |
| `cashok.yes` | Yes, give {c} change | ہاں، {c} بقایا دیں |
| `drawerof.banner` | This drawer is in {n}’s shift. Cash would go into {n}’s drawer, so cash is off here. Card and QR still work. | یہ دراز {n} کی شفٹ میں ہے۔ کیش {n} کی دراز میں جاتا، اس لیے یہاں کیش بند ہے۔ کارڈ اور کیو آر چلتے ہیں۔ |
| `drawerof.handover` | Ask {n} to hand over | {n} سے حوالگی کا کہیں |
| `drawerof.cash_off` | Cash off · not your drawer | کیش بند · آپ کی دراز نہیں |
| `shiftok.title` | Close your shift with {n} counted? | {n} گن کر شفٹ بند کریں؟ |
| `shiftok.p` | After this you can’t take money until you open a new shift. | اس کے بعد نئی شفٹ کھولے بغیر پیسے نہیں لے سکتے۔ |
| `shiftok.no` | Count again | دوبارہ گنیں |
| `shiftok.yes` | Yes, close shift | ہاں، شفٹ بند کریں |
| `today.open_list` | Open now | ابھی کھلے |
| `today.open_long` | Open too long | بہت دیر سے کھلا |
| `req.total_pct` | {p} of {n} | {n} کا {p} |
| `later.tag` | LATER · not in the pilot | بعد میں · پائلٹ میں نہیں |
| `desk.paid_elsewhere` | Already paid by {n} at {t} — nothing was taken here | {n} نے {t} پر ادا کر دیا — یہاں کچھ نہیں لیا گیا |
| `card.declined_q` | Did the slip say APPROVED? If yes, don’t charge again — type the code. | کیا سلپ پر APPROVED لکھا ہے؟ اگر ہاں، دوبارہ کارڈ نہ چلائیں — کوڈ لکھیں۔ |
| `pay.already_in` | Payment already taken · close the bill | ادائیگی پہلے ہی ہو چکی · بل بند کریں |
| `common.cancel` | Cancel | منسوخ |
| `common.close` | Close | بند کریں |
| `common.back` | Back | واپس |
| `common.note` | Note (optional) | نوٹ (اختیاری) |
