# 08e Phase 8: screens that need pictures for the owner's approval

> **Out of date where it differs.** Written for v0.1. The approved pictures 48 – 62 (`docs/design/08e/phase-8/`) and spec 15 v0.3 hold. Not as below: "a difference of Rs 550", never "more to pay"; no "Approve" button, an approver uses the three ways to send, and "Decline"; Reduce says what was sent back and asks nothing; weights first, the bill after them; "Undo this join" instead of "Open the join".
>
> Added by the second review (state texts, no change of layout):
>
> | Where | English | Urdu |
> |---|---|---|
> | beside "On the way" | 24 kg waits for approval (Hamza, 16:00) | 24 کلو منظوری کے انتظار میں (حمزہ، 16:00) |
> | changing a sent order above the limit | This order is above the limit. Ask somebody who may approve it. | یہ آرڈر حد سے اوپر ہے۔ جو منظوری دے سکتا ہے، اس سے کہیں۔ |
> | day not closed for long | Monday's day is still open. Close it first, or check these numbers. | پیر کا دن ابھی کھلا ہے۔ پہلے اسے بند کریں، یا یہ گنتی دیکھ لیں۔ |

Every name, date and amount is invented. Suppliers: Karim Traders, Bilal Foods, Naveed Store. People: Hamza, Sana. Day: Monday 28 Dec, buying for Tuesday 29 Dec. `{…}` is filled in. Each device screen in three sizes (phone, tablet, counter), English and Urdu, right to left; the owner app on phone and wide. Urdu to be confirmed by the owner. Item names come from the restaurant's own list; the ones here are only example data.

**13 screens: 7 for 8A (P8-1 to P8-7), 6 for 8B (P8-8 to P8-13).** Where states are listed, each state is one more picture.

---

## Part 8A

### P8-1 Inventory → "Order" (new; phone, tablet)

Data: chicken: needed 40 kg, 4 kg safety, 20 there, 0 on the way → 24. Garam masala: 4 there, 6 on the way → 0. Tissue: no count. Two dishes left out.

| Place | English | Urdu |
|---|---|---|
| tile / title | Order goods | مال منگوائیں |
| top, due today | Order 39, Naveed Store: comes today. | آرڈر 39، Naveed Store: آج آنا ہے۔ |
| buttons | It came · Comes on another day · Will not come | آ گیا · کسی اور دن آئے گا · نہیں آئے گا |
| late (red) | Order 37 was due on 27 Dec. Did it come? | آرڈر 37 کو 27 دسمبر کو آنا تھا۔ آیا یا نہیں؟ |
| day | Buy for: until Tuesday 29 Dec | کب تک کا مال: منگل 29 دسمبر تک |
| plates, head | How much will sell? | کتنا بکے گا؟ |
| plates, help | Copied from last Tuesday, 22 Dec. Change what will be different. | پچھلے منگل، 22 دسمبر سے لیا ہے۔ جو الگ ہوگا وہ بدلیں۔ |
| rest of today | Still today: 25 | آج ابھی باقی: 25 |
| no sale | No sale to copy. Write the number yourself. | پچھلی سیل نہیں ملی۔ تعداد خود لکھیں۔ |
| left out (amber) | Not included, no recipe: Seekh platter (12), Lassi (30) | شامل نہیں، ریسیپی نہیں لکھی: Seekh platter (12)، Lassi (30) |
| incomplete | Not complete, recipe has gaps: Mutton karahi (18) | پورا نہیں، ریسیپی ادھوری ہے: Mutton karahi (18) |
| columns | Needed · There now · On the way · Order | ضرورت · ابھی ہے · راستے میں · منگوائیں |
| age of count | counted 9 days ago | گنتی 9 دن پرانی |
| not known | Not known. How much is there? | معلوم نہیں۔ ابھی کتنا ہے؟ |
| zero | Enough. Nothing to order. | کافی ہے۔ منگوانے کی ضرورت نہیں۔ |
| add | Add an item | آئٹم شامل کریں |
| next | See the orders | آرڈر دیکھیں |

States: day open · day closed ("rest of today" absent) · nothing needed · hub away: "No connection. What you wrote is kept on this device." / "رابطہ نہیں۔ جو لکھا ہے وہ اس آلے پر محفوظ ہے۔"

### P8-2 One item (new sheet over P8-1)

Data: chicken 24 kg; split 12 / 12 with a 5 kg pack at the second.

| Place | English | Urdu |
|---|---|---|
| head | Chicken: order 24 kg | Chicken: 24 کلو منگوائیں |
| the sum | Needed 40 kg + 4 kg safety − 20 kg there − 0 on the way | ضرورت 40 کلو + 4 کلو احتیاط − 20 کلو موجود − 0 راستے میں |
| there now | Counted Sunday 50 kg, came 0, used 30 kg | اتوار کی گنتی 50 کلو، آیا 0، لگا 30 کلو |
| marinated | 10 kg marinated is not included: counted on another day. | 10 کلو مرینیٹ کیا ہوا شامل نہیں: گنتی دوسرے دن کی ہے۔ |
| limits item | At least 5 kg, at most 20 kg | کم سے کم 5 کلو، زیادہ سے زیادہ 20 کلو |
| on the way | 6 kg, order 40, Naveed Store, Wednesday, Hamza | 6 کلو، آرڈر 40، Naveed Store، بدھ، Hamza |
| supplier line | Karim Traders · Rs 1,700 per kg on 24 Dec | Karim Traders · 24 دسمبر کو 1,700 روپے فی کلو |
| no rate | No rate yet | ابھی ریٹ نہیں |
| pack | 5 kg packs: 15 kg | 5 کلو کے پیکٹ: 15 کلو |
| keep | Keep 12 kg | 12 کلو ہی رکھیں |
| over | 3 kg more than needed | ضرورت سے 3 کلو زیادہ |
| above most | 4 kg above the most | حد سے 4 کلو اوپر |
| split | Take a part from another supplier | کچھ دوسرے سپلائر سے لیں |

### P8-3 Orders by supplier, and sending (new)

Data: Karim Traders 12 kg × 1,700 = 20,400; Bilal Foods 8 kg × 1,800 = 14,400; together **Rs 34,800**.

| Place | English | Urdu |
|---|---|---|
| title | 2 orders, Rs 34,800 | 2 آرڈر، 34,800 روپے |
| card | Karim Traders · Rs 20,400 | Karim Traders · 20,400 روپے |
| line | Chicken 12 kg · proposed 24 kg | Chicken 12 کلو · حساب سے 24 کلو |
| no rate | + 1 item without a rate | + 1 آئٹم کا ریٹ نہیں |
| day | Needed on Tuesday 29 Dec | منگل 29 دسمبر کو چاہیے |
| no supplier | Tissue: choose a supplier | Tissue: سپلائر چنیں |
| ways | Print · Copy for WhatsApp · Told by phone | پرنٹ · واٹس ایپ کے لیے کاپی · فون پر بتا دیا |
| after | Order 41 is on the way. | آرڈر 41 راستے میں ہے۔ |
| not yet sent | Not sent yet. Only on this device. | ابھی نہیں بھیجا۔ صرف اس آلے پر ہے۔ |
| somebody else | Hamza ordered 24 kg of chicken at 4:02 pm (order 40). Send yours too? | Hamza نے 4:02 بجے 24 کلو chicken منگوا لی ہے (آرڈر 40)۔ آپ کا بھی بھیجیں؟ |
| buttons | See the sum again · Send too | حساب دوبارہ دیکھیں · یہ بھی بھیجیں |
| approval | Above Rs 50,000: this will wait for approval. | 50,000 روپے سے اوپر: منظوری کا انتظار ہوگا۔ |

States: ordinary · somebody ordered already · waits for approval · copy refused by the browser (text stands selected).

### P8-4 Orders list and one order (new)

Data: 41 sent; 37 late; 42 waits; 38 with version 2.

| Place | English | Urdu |
|---|---|---|
| tabs | On the way · Late · Waiting · Done | راستے میں · لیٹ · منظوری باقی · مکمل |
| row | Order 41 · Karim Traders · Tuesday · Rs 20,400 | آرڈر 41 · Karim Traders · منگل · 20,400 روپے |
| late | Late: 1 day | لیٹ: 1 دن |
| who | Sent by Hamza, 4:02 pm, by phone | Hamza نے 4:02 بجے فون پر بتایا |
| version | Changed at 5:10 pm. See the earlier one. | 5:10 بجے بدلا گیا۔ پہلے والا دیکھیں۔ |
| actions | Change the order · Change the day · Close what is left | آرڈر بدلیں · دن بدلیں · باقی بند کریں |
| cannot change | 7 kg already came. Change the day or close what is left. | 7 کلو آ چکا ہے۔ دن بدلیں یا باقی بند کریں۔ |
| close, head | 2 kg will not come. Why? | 2 کلو نہیں آئے گا۔ کیوں؟ |
| reasons | The supplier had none · Bought elsewhere · Not needed any more · It was bad · It came, written without this order | سپلائر کے پاس نہیں تھا · دوسری جگہ سے لے لیا · اب ضرورت نہیں · خراب تھا · آ گیا تھا، اس آرڈر کے بغیر لکھا گیا |
| approval | Approve · Decline | منظور کریں · منظور نہیں |

### P8-5 Paper and WhatsApp text (new; 80 mm English, 80 mm Urdu, WhatsApp Urdu)

English:

```
{restaurant's own line}
Order 41
Karim Traders
Needed on: Tuesday 29 Dec

Chicken      12 kg    Rs 1,700 per kg
Tissue       2 packs (20 pcs)

Total Rs 20,400 + 1 item without a rate
Replaces the order of 4:02 pm
```

Urdu:

```
{ریستوران کی اپنی لائن}
آرڈر 41
Karim Traders
کب چاہیے: منگل 29 دسمبر

Chicken — 12 کلو — 1,700 روپے فی کلو
Tissue — 2 پیکٹ (20 عدد)

ٹوٹل 20,400 روپے + 1 آئٹم کا ریٹ نہیں
4:02 بجے والے آرڈر کی جگہ
```

### P8-6 Count (changed)

| Place | English | Urdu |
|---|---|---|
| group under the daily items, only on its day | Also count today (once a week) | آج یہ بھی گنیں (ہفتے میں ایک بار) |
| row | Rice · last counted 21 Dec: 50 kg | Rice · پچھلی گنتی 21 دسمبر: 50 کلو |
| link on other days | Count another weekly item | ہفتے والا کوئی اور آئٹم گنیں |

### P8-7 Owner app: a stock item, branch settings (changed; two pictures)

| Place | English | Urdu |
|---|---|---|
| Count | How often is it counted? Every day · Once a week · Not counted | کتنی بار گنا جائے؟ روز · ہفتے میں ایک بار · نہیں |
| weekday | On: Monday | کس دن: پیر |
| suppliers | Who do we buy it from? First choice at the top. | یہ کس سے لیتے ہیں؟ پہلی پسند سب سے اوپر۔ |
| per supplier | Pack 5 kg · comes after 1 day · last rate Rs 1,700, 24 Dec | پیکٹ 5 کلو · 1 دن بعد آتا ہے · پچھلا ریٹ 1,700 روپے، 24 دسمبر |
| limits | At least · At most | کم سے کم · زیادہ سے زیادہ |
| limits help | When it falls to 5 kg, we order up to 20 kg. | 5 کلو رہ جائے تو 20 کلو تک منگواتے ہیں۔ |
| safety | Extra for safety: 10 % | احتیاط کے لیے زیادہ: 10٪ |
| unit changed | The unit has changed. Enter the limits again. | یونٹ بدل گیا ہے۔ حدیں دوبارہ لکھیں۔ |
| branch setting | Big orders wait for approval: off | بڑے آرڈر منظوری کا انتظار کریں: بند |
| amount | Above Rs 50,000 | 50,000 روپے سے اوپر |

---

## Part 8B

### P8-8 Receive with the order (changed)

Data: order 41, 12 kg at Rs 1,700; 11 kg came at Rs 1,750 (Rs 19,250). Second picture: 7 of 12 came.

| Place | English | Urdu |
|---|---|---|
| top | Which order is it? | یہ کون سا آرڈر ہے؟ |
| choice | Order 41 · 12 kg chicken · today | آرڈر 41 · 12 کلو chicken · آج |
| none | Without an order | آرڈر کے بغیر |
| help | Write only what is different. | صرف جو الگ ہے وہ لکھیں۔ |
| difference | 1 kg less · Rs 50 per kg more · **Rs 550 more to pay** | 1 کلو کم · ریٹ 50 روپے زیادہ · **550 روپے زیادہ** |
| more | 1 kg more than ordered | منگوائے سے 1 کلو زیادہ |
| not ordered | Not in the order | آرڈر میں نہیں تھا |
| the rest | 5 kg left. Comes on: Tuesday 29 Dec | 5 کلو باقی۔ کب آئے گا: منگل 29 دسمبر |
| rest never | It will not come | نہیں آئے گا |
| saved, no order | Saved. Order 43 was made afterwards. | محفوظ ہو گیا۔ آرڈر 43 بعد میں بنا۔ |
| badge | Made afterwards | بعد میں بنا |

States: ordinary with differences · part delivery · not picked: "Karim Traders has order 41 with chicken. Is this it?" / "Karim Traders کا آرڈر 41 ہے جس میں chicken ہے۔ کیا یہ وہی ہے؟" with "Yes, order 41" / "جی، آرڈر 41" and "No, it is separate" / "نہیں، یہ الگ ہے" · somebody was first: "Hamza wrote 12 kg of order 41 at 11:05 am. Nothing of yours is saved." / "Hamza نے 11:05 بجے آرڈر 41 کا 12 کلو لکھ دیا ہے۔ آپ کا کچھ محفوظ نہیں ہوا۔"

### P8-9 Bad goods (new sheet in Receive)

Data: 4 kg came, 1 kg bad, Rs 1,700 per kg.

| Place | English | Urdu |
|---|---|---|
| button on the line | Some is bad | کچھ خراب ہے |
| how much | Bad, sent back: 1 kg | خراب، واپس کیا: 1 کلو |
| result | 3 kg goes into the stock. | 3 کلو اسٹاک میں جائے گا۔ |
| money | Did they take money for the bad goods? No, Rs 5,100 · Yes, Rs 6,800 | خراب مال کے پیسے لیے؟ نہیں، 5,100 روپے · جی، 6,800 روپے |
| when yes | The good goods really cost Rs 2,267 per kg. | صحیح مال اصل میں 2,267 روپے فی کلو پڑا۔ |
| all bad | Nothing good came, so there is nothing to receive. Order again for another day, or close it. | صحیح مال کچھ نہیں آیا، اس لیے وصول کچھ نہیں۔ دوسرا دن لکھیں یا آرڈر بند کریں۔ |
| in "Reduce the bill" | 1 kg was sent back at the door. The amount is already without it. Reduce more? | 1 کلو دروازے سے واپس گیا تھا۔ رقم میں سے پہلے ہی نکلا ہوا ہے۔ اور کم کریں؟ |

### P8-10 "Ordered, did not come" (new; in the orders list)

Data: Karim Traders, ordered 12, came 10, did not come 2, 29 Dec, had none; Naveed Store, order 37, 6 kg, late.

| Place | English | Urdu |
|---|---|---|
| tab | Did not come | نہیں آیا |
| row | Ordered 12 · came 10 · did not come 2 | منگوایا 12 · آیا 10 · نہیں آیا 2 |
| reason | The supplier had none | سپلائر کے پاس نہیں تھا |
| still open | Late, not closed yet | لیٹ، ابھی بند نہیں کیا |
| empty | Everything ordered came. | جو منگوایا سب آ گیا۔ |

### P8-11 Suppliers → "Join petty cash" (new; list and join, two pictures)

Data: advance Rs 3,000 to Sana, spent 2,600, 400 back; tomatoes 1,000 and garlic 1,600.

| Place | English | Urdu |
|---|---|---|
| title | Petty cash and goods | پیٹی کیش اور مال |
| list 1 | Petty cash for goods, not joined (2) | مال کا پیٹی کیش، جو جڑا نہیں (2) |
| list 2 | Deliveries, payment not known (3) | ڈیلیوری، پیسے کہاں سے گئے معلوم نہیں (3) |
| row | 28 Dec · Sana · spent Rs 2,600 of 3,000 | 28 دسمبر · Sana · 3,000 میں سے 2,600 خرچ |
| join, head | What was bought with Rs 2,600? | 2,600 روپے کا کیا آیا؟ |
| parts | Order 43, tomatoes 5 kg: Rs 1,000 · Order 44, garlic 4 kg: Rs 1,600 | آرڈر 43، ٹماٹر 5 کلو: 1,000 روپے · آرڈر 44، لہسن 4 کلو: 1,600 روپے |
| nothing left | Nothing left to join. | جوڑنے کو کچھ باقی نہیں۔ |
| left | Rs 100 is left | 100 روپے باقی |
| not goods | The rest is not goods | باقی مال کا نہیں |
| drawer | The drawer does not change. This money went out already. | دراز نہیں بدلتا۔ یہ پیسے پہلے ہی نکل چکے ہیں۔ |
| button | Join | جوڑیں |
| already | Hamza joined this at 11:20 am. | Hamza نے 11:20 بجے یہ جوڑ دیا ہے۔ |
| advance open | This advance is not settled yet. Settle it first. | اس ایڈوانس کا حساب ابھی نہیں ہوا۔ پہلے حساب کریں۔ |
| amount missing | Write the amount of the delivery first. | پہلے ڈیلیوری کی رقم لکھیں۔ |

### P8-12 Joined: on the supplier's page, and opening it (changed)

Data: Karim Traders, delivery Rs 10,000, petty cash Rs 4,000.

| Place | English | Urdu |
|---|---|---|
| line | Paid from petty cash, 28 Dec: debt down Rs 4,000 | پیٹی کیش سے دیے، 28 دسمبر: ادھار 4,000 روپے کم ہوا |
| balance | We owe Rs 6,000 | ہم نے 6,000 روپے دینے ہیں |
| button | Open the join | جوڑ کھولیں |
| reason | Why? | کیوں؟ |
| after | Opened by Hamza, 29 Dec: wrong delivery | Hamza نے 29 دسمبر کو کھولا: غلط ڈیلیوری |
| wrong choice | Not paid from petty cash: pay later | پیٹی کیش سے نہیں دیے: بعد میں دیں گے |

### P8-13 Owner app: deliveries, petty cash category (changed; two pictures)

| Place | English | Urdu |
|---|---|---|
| deliveries page | Last 7 days: 50 deliveries, 12 without an order before | پچھلے 7 دن: 50 ڈیلیوری، 12 پہلے آرڈر کے بغیر |
| help | An order written after the goods came counts here. | جو آرڈر مال آنے کے بعد لکھا گیا وہ یہاں گنا جاتا ہے۔ |
| "Debt lowered" list | Joined to petty cash | پیٹی کیش سے جوڑا گیا |
| category tick | This is money for goods | یہ مال کے پیسے ہیں |
| tick help | Entries of this kind wait in the list until they are joined to a delivery. | اس قسم کے اندراج لسٹ میں رہتے ہیں جب تک کسی ڈیلیوری سے نہ جڑیں۔ |
