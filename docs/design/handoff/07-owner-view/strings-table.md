# 07 Owner View · strings (en + ur)

Generated from `gen/strings.py` (`python3 gen/docs.py`). **Source:**
- `desk` = an existing key in `features/desk/strings.gen.ts`; reuse it as built (ON-5).
- `app` = an existing owner-app / hub key.
- `new` = add it: `owner_view.*` and `errors.*` to `apps/client/src/i18n/{en,ur}.ts`, `admin.*` to `apps/hub/src/lib/strings.ts`.

| Key | Source | English | Urdu |
|---|---|---|---|
| `today.net` | desk | Sales after returns | واپسی کے بعد فروخت |
| `today.bills` | desk | Bills paid | ادا شدہ بل |
| `today.avg` | desk | Average bill | اوسط بل |
| `today.open` | desk | Still open | ابھی کھلے |
| `today.by_how` | desk | Money by how it was paid | ادائیگی کے طریقے سے رقم |
| `today.disc` | desk | Discounts | رعایتیں |
| `today.free` | desk | Free items | مفت آئٹم |
| `today.reopens` | desk | Bills reopened | دوبارہ کھلے بل |
| `today.open_long` | desk | Open too long | بہت دیر سے کھلا |
| `today.fiscal` | desk | PRA | PRA |
| `today.fiscal_v` | desk | {a} sent · {p} waiting · {r} refused | {a} بھیجے · {p} باقی · {r} رد |
| `today.closed` | desk | Closed · {d} · {n} · nothing can change | بند · {d} · {n} · اب کچھ نہیں بدلے گا |
| `mgr.verify` | desk | To verify | تصدیق باقی |
| `mgr.bills_n` | desk | {n} bills | {n} بل |
| `shift.diff` | desk | Cash difference | کیش کا فرق |
| `shift.short` | desk | Short | کم |
| `shift.over` | desk | Extra | زیادہ |
| `shift.r.unknown` | desk | Don’t know | معلوم نہیں |
| `shift.r.change` | desk | Wrong change given | غلط بقایا دیا |
| `trail.col.asked` | desk | Asked by | کس نے مانگا |
| `trail.col.ok` | desk | Approved by | کس نے منظور کیا |
| `trail.col.reason` | desk | Reason | وجہ |
| `trail.f.after_print` | desk | after bill printed | بل پرنٹ کے بعد |
| `trail.f.returns` | desk | Returns | واپسی |
| `trail.self` | desk | no approval needed | منظوری کی ضرورت نہیں |
| `desk.s5.wallet_not_received` | app | Wallet not received | والٹ کی رقم نہیں ملی |
| `shell.tab.dine_in` | desk | Dine in | ڈائن اِن |
| `shell.tab.takeaway` | desk | Takeaway | ٹیک اوے |
| `shell.tab.parking` | desk | Parking | پارکنگ |
| `pay.cash` | desk | Cash | کیش |
| `pay.card` | desk | Card | کارڈ |
| `bill.table` | desk | Table {n} | میز {n} |
| `disc.r.regular` | desk | Regular customer | پرانا گاہک |
| `disc.r.staff` | desk | Staff | عملہ |
| `disc.r.owner` | desk | Owner guest | مالک کا مہمان |
| `disc.r.complaint` | desk | Complaint | شکایت |
| `disc.r.round` | desk | Round off | راؤنڈ آف |
| `admin.title` | app | Hub admin | ہب ایڈمن |
| `admin.nav_other` | app | Other jobs | دوسرے کام |
| `admin.nav_food_cost` | app | Food cost | کھانے کی لاگت |
| `owner_view.nav.group` | new | Business | کاروبار |
| `owner_view.nav.dashboard` | new | Dashboard | ڈیش بورڈ |
| `owner_view.nav.all_branches` | new | All branches | تمام برانچیں |
| `owner_view.brand_sub` | new | Owner app | مالک کی ایپ |
| `owner_view.tab.home` | new | Home | خلاصہ |
| `owner_view.tab.sales` | new | Sales | فروخت |
| `owner_view.tab.leakage` | new | Leakage | نقصان |
| `owner_view.session.today` | new | Today | آج |
| `owner_view.session.yesterday` | new | Yesterday | کل |
| `owner_view.live` | new | Live | لائیو |
| `owner_view.as_of` | new | as of {t} | {t} تک |
| `owner_view.as_of_stamp` | new | {b} · {d} · as of {t} | {b} · {d} · {t} تک |
| `owner_view.not_live.offline` | new | Not live · hub offline since {t} | لائیو نہیں · ہب {t} سے بند |
| `owner_view.not_live.delayed` | new | Not live · data delayed since {t} | لائیو نہیں · ڈیٹا {t} سے رکا ہوا |
| `owner_view.not_live.body` | new | Figures are as of {t}, not now. They update by themselves when the branch’s hub is back online. | اعداد {t} تک کے ہیں، ابھی کے نہیں۔ برانچ کا ہب واپس آن لائن ہوتے ہی خود اپڈیٹ ہوں گے۔ |
| `owner_view.not_live.short` | new | Not live | لائیو نہیں |
| `owner_view.clock_off` | new | Hub clock off by {n} min | ہب کی گھڑی {n} منٹ غلط |
| `owner_view.cloud_down` | new | Your phone can’t reach the internet. Showing what you saw at {t}. | آپ کا فون انٹرنیٹ سے نہیں جڑ رہا۔ {t} والا منظر دکھایا جا رہا ہے۔ |
| `owner_view.retry` | new | Try again | دوبارہ کوشش |
| `owner_view.earlier_hub` | new | From an earlier hub | پچھلے ہب سے |
| `owner_view.earlier_hub_body` | new | This day was recorded by the branch’s earlier hub, before it was replaced. It never closed there, so these are its figures up to {t}. | یہ دن برانچ کے پچھلے ہب نے درج کیا تھا، اسے بدلنے سے پہلے۔ وہاں یہ بند نہیں ہوا، اس لیے یہ {t} تک کے اعداد ہیں۔ |
| `owner_view.branch` | new | Branch | برانچ |
| `owner_view.line.live` | new | {rs} so far · {cmp} · {eye} | آج اب تک {rs} · {cmp} · {eye} |
| `owner_view.line.closed` | new | {d} closed · {rs} · {cmp} · {eye} | {d} بند ہوا · {rs} · {cmp} · {eye} |
| `owner_view.line.up` | new | {p}% above a usual {wd} | عام {wd} سے {p}% زیادہ |
| `owner_view.line.down` | new | {p}% below a usual {wd} | عام {wd} سے {p}% کم |
| `owner_view.line.same` | new | the same as a usual {wd} | عام {wd} جتنا |
| `owner_view.line.first` | new | first {wd} here · no comparison yet | یہاں پہلا {wd} · ابھی موازنہ نہیں |
| `owner_view.line.eye_n` | new | {n} things to look at | {n} چیزیں دیکھنی ہیں |
| `owner_view.line.eye_1` | new | 1 thing to look at | 1 چیز دیکھنی ہے |
| `owner_view.line.eye_0` | new | all clear | سب ٹھیک |
| `owner_view.line.stale` | new | Up to {t}: {rs} · branch not live | {t} تک: {rs} · برانچ لائیو نہیں |
| `owner_view.line.empty` | new | Day started {t} · no bills yet | دن {t} پر شروع ہوا · ابھی کوئی بل نہیں |
| `owner_view.line.sub_live` | new | Sales after returns, compared at the same time of day. | واپسی کے بعد فروخت، دن کے اسی وقت سے موازنہ۔ |
| `owner_view.kpi.leakage` | new | Total leakage | کل نقصان |
| `owner_view.delta.up` | new | {p}% above | {p}% زیادہ |
| `owner_view.delta.down` | new | {p}% below | {p}% کم |
| `owner_view.delta.same` | new | Same as usual | معمول جتنا |
| `owner_view.delta.times` | new | {x}× usual | معمول سے {x} گنا |
| `owner_view.vs_time` | new | vs a usual {wd} by {t} | عام {wd} کے {t} تک سے |
| `owner_view.vs_day` | new | vs a usual whole {wd} | پورے عام {wd} سے |
| `owner_view.usual_dates` | new | Usual = {dates} | معمول = {dates} |
| `owner_view.no_history` | new | Not enough history yet | ابھی کافی پرانا ریکارڈ نہیں |
| `owner_view.no_history_n` | new | {have} of 2 past {wd}s so far · comparison starts {d} | اب تک {have} پچھلے {wd} · موازنہ {d} سے شروع |
| `owner_view.avg_note` | new | net sales ÷ bills | خالص فروخت ÷ بل |
| `owner_view.sales_help` | new | Includes tax and service charge. Before returns, sales had tax {tax} and service charge {sc}. | ٹیکس اور سروس چارج شامل ہیں۔ واپسی سے پہلے، فروخت میں ٹیکس {tax} اور سروس چارج {sc} تھا۔ |
| `owner_view.unrefunded` | new | {rs} of returns not yet refunded; Sales will drop by this at close. | {rs} کی واپسی ابھی لوٹائی نہیں گئی؛ دن بند ہونے پر فروخت اتنی کم ہو جائے گی۔ |
| `owner_view.leak_whole_day` | new | so far, vs a usual whole {wd} | اب تک، پورے عام {wd} سے |
| `owner_view.eye.title` | new | Needs your eye | توجہ طلب |
| `owner_view.eye.high` | new | Urgent | فوری |
| `owner_view.eye.med` | new | Check | دیکھیں |
| `owner_view.eye.clear` | new | All clear so far | اب تک سب ٹھیک ہے |
| `owner_view.eye.more` | new | {n} more | {n} اور |
| `owner_view.e1` | new | Cash short {rs} | کیش {rs} کم |
| `owner_view.e1_s` | new | {who} shift · counted {t} · {why} | {who} کی شفٹ · {t} پر گنا · {why} |
| `owner_view.e2` | new | {n} payments to check | {n} ادائیگیاں تصدیق باقی |
| `owner_view.e2_s` | new | Wallet / bank · oldest waiting {d} | والٹ / بینک · سب سے پرانی {d} سے |
| `owner_view.e3_s` | new | {n} payment · marked by {who} | {n} ادائیگی · {who} نے نشان لگایا |
| `owner_view.e4` | new | Discounts {x}× a usual {wd} | رعایتیں عام {wd} سے {x} گنا |
| `owner_view.e4_s` | new | {rs} so far · usual whole day {u} | اب تک {rs} · عام پورا دن {u} |
| `owner_view.e6_void` | new | Void after the bill printed | بل پرنٹ کے بعد وائیڈ |
| `owner_view.e6_reopen` | new | Bill reopened | بل دوبارہ کھولا |
| `owner_view.e6_s` | new | {label} · {item} · {who} | {label} · {item} · {who} |
| `owner_view.e7_s` | new | {label} · open {m} min | {label} · {m} منٹ سے کھلا |
| `owner_view.e10` | new | PRA refused {n} invoices | PRA نے {n} انوائس رد کیں |
| `owner_view.e10_s` | new | Fix on the hub’s Fiscal page | ہب کے فسکل صفحے پر ٹھیک کریں |
| `owner_view.chart.so_far` | new | Sales so far vs usual | اب تک کی فروخت بمقابلہ معمول |
| `owner_view.chart.today` | new | Today | آج |
| `owner_view.chart.usual` | new | Usual {wd} | عام {wd} |
| `owner_view.chart.now` | new | Now | ابھی |
| `owner_view.take.ahead` | new | Ahead of a usual {wd} since {t}. | {t} سے عام {wd} سے آگے۔ |
| `owner_view.order_type` | new | Order type | آرڈر کی قسم |
| `owner_view.order_type_take` | new | Dine in brought {p}% of sales. | فروخت کا {p}% ڈائن اِن سے آیا۔ |
| `owner_view.pay_take` | new | Cash is {p}% of money taken. | لی گئی رقم میں کیش {p}% ہے۔ |
| `owner_view.open_now` | new | Open now | ابھی کھلے |
| `owner_view.open_long_n` | new | {n} open too long | {n} بہت دیر سے کھلے |
| `owner_view.yday.title` | new | Yesterday · {d} | کل · {d} |
| `owner_view.yday.open` | new | Open yesterday | کل کا دن کھولیں |
| `owner_view.yday.why` | new | Shown while today is just starting. | جب تک آج کا دن ابھی شروع ہو رہا ہے، یہ دکھایا جاتا ہے۔ |
| `owner_view.night.title` | new | Day closed · {t} | دن بند · {t} |
| `owner_view.night.cash` | new | Cash short {rs} on {n} shift | {n} شفٹ میں کیش {rs} کم |
| `owner_view.days_so_far` | new | This branch’s days so far | اس برانچ کے اب تک کے دن |
| `owner_view.new_branch` | new | New branch: comparisons start after 2 of each weekday. | نئی برانچ: ہر دن کے 2 ہفتے بعد موازنہ شروع ہوگا۔ |
| `owner_view.empty_day` | new | No bills yet today. The first paid bill shows here within a minute. | آج ابھی کوئی بل نہیں۔ پہلا ادا شدہ بل ایک منٹ میں یہاں نظر آئے گا۔ |
| `owner_view.building` | new | Preparing older days ({n} left) | پرانے دن تیار ہو رہے ہیں ({n} باقی) |
| `owner_view.building_body` | new | The branch’s hub prepares one past day a minute. This one will be ready in about {n} min. Nothing is lost. | برانچ کا ہب ہر منٹ ایک پرانا دن تیار کرتا ہے۔ یہ دن تقریباً {n} منٹ میں تیار ہوگا۔ کچھ ضائع نہیں ہوا۔ |
| `owner_view.picker.title` | new | Pick a day | دن چنیں |
| `owner_view.picker.close` | new | Close | بند کریں |
| `owner_view.picker.live` | new | live | لائیو |
| `owner_view.picker.second` | new | 2nd day on this date | اس تاریخ کا دوسرا دن |
| `owner_view.picker.preparing` | new | Preparing… | تیار ہو رہا ہے… |
| `owner_view.range.today` | new | Today | آج |
| `owner_view.range.yesterday` | new | Yesterday | کل |
| `owner_view.range.7` | new | 7 days | 7 دن |
| `owner_view.range.28` | new | 28 days | 28 دن |
| `owner_view.range.custom` | new | Pick dates | تاریخیں چنیں |
| `owner_view.range.max` | new | Up to 31 days at a time. | ایک وقت میں 31 دن تک۔ |
| `owner_view.by_hour` | new | Sales by hour | گھنٹہ وار فروخت |
| `owner_view.by_day` | new | Sales by day | روزانہ فروخت |
| `owner_view.take.busiest` | new | Busiest hour so far: {h}, {rs} (usual {u}). | اب تک سب سے مصروف گھنٹہ: {h}، {rs} (معمول {u})۔ |
| `owner_view.take.range` | new | {n} days: {rs} · best day {d}, {b}. | {n} دن: {rs} · بہترین دن {d}، {b}۔ |
| `owner_view.avg_days` | new | average across days | دنوں کی اوسط |
| `owner_view.so_far_bar` | new | So far | اب تک |
| `owner_view.usual_mark` | new | Usual for that weekday | اس دن کا معمول |
| `owner_view.takings` | new | Payments taken by staff | عملے نے کتنی ادائیگیاں لیں |
| `owner_view.takings_note` | new | In name order. Who took the money, not who sold. | نام کی ترتیب میں۔ کس نے پیسے لیے، یہ نہیں کہ کس نے بیچا۔ |
| `owner_view.tax` | new | Tax by class | ٹیکس، قسم کے حساب سے |
| `owner_view.tax_note` | new | As the day report shows it. | جیسے دن کی رپورٹ میں ہے۔ |
| `owner_view.items` | new | Item sales (by order day, before tax) | آئٹم فروخت (آرڈر کے دن کے حساب سے، ٹیکس سے پہلے) |
| `owner_view.items_help` | new | Sales counts what customers paid on this day, including tax and service charge, and returns on the day they happen. Item sales count food ordered on this day, before tax, including later returns on it. Orders carried to the next day and returns of earlier days’ food make the two differ. | فروخت وہ رقم ہے جو گاہکوں نے اس دن ادا کی، ٹیکس اور سروس چارج سمیت، اور واپسی اسی دن گنی جاتی ہے جس دن ہو۔ آئٹم فروخت اس دن آرڈر ہوا کھانا ہے، ٹیکس سے پہلے، بعد کی واپسی سمیت۔ اگلے دن تک چلنے والے آرڈر اور پچھلے دنوں کے کھانے کی واپسی دونوں میں فرق لاتے ہیں۔ |
| `owner_view.items.col.item` | new | Item | آئٹم |
| `owner_view.items.col.units` | new | Sold | بکے |
| `owner_view.items.col.sales` | new | Item sales | آئٹم فروخت |
| `owner_view.items.col.cost` | new | Menu cost | مینو لاگت |
| `owner_view.items.col.margin` | new | Margin | منافع |
| `owner_view.items.no_cost` | new | {n} not costed | {n} کی لاگت نہیں |
| `owner_view.items.all` | new | All {n} items | تمام {n} آئٹم |
| `owner_view.categories` | new | Categories | کیٹیگریز |
| `owner_view.items_none` | new | No item sales on this day. | اس دن کوئی آئٹم فروخت نہیں۔ |
| `owner_view.range_err` | new | Pick 31 days or fewer. | 31 یا کم دن چنیں۔ |
| `owner_view.leak.help` | new | All the kinds below added up. Void value is food voided before the bill was paid, including food voided after the bill was printed: it is not on the day report, so this total is more than the day report’s losses. | نیچے کی تمام اقسام کا جوڑ۔ وائیڈ کی مالیت وہ کھانا ہے جو بل کی ادائیگی سے پہلے وائیڈ ہوا، بل پرنٹ ہونے کے بعد وائیڈ ہوا کھانا بھی: یہ دن کی رپورٹ میں نہیں، اس لیے یہ جوڑ دن کی رپورٹ کے نقصان سے زیادہ ہے۔ |
| `owner_view.void_help` | new | Approved voids, plus items removed after the check bill was printed, at their menu price. Items removed before any print and cancelled orders are not counted. It is not on the day report, so the desk’s “Voids” line shows less. | منظور شدہ وائیڈ، اور چیک بل پرنٹ ہونے کے بعد ہٹائے گئے آئٹم، مینو قیمت پر۔ پرنٹ سے پہلے ہٹائے گئے آئٹم اور منسوخ آرڈر شامل نہیں۔ یہ دن کی رپورٹ میں نہیں، اس لیے ڈیسک کی "وائیڈ" لائن کم دکھاتی ہے۔ |
| `owner_view.k.return` | new | Returns | واپسی |
| `owner_view.k.void` | new | Void value (not on the day report) | وائیڈ کی مالیت (دن کی رپورٹ میں نہیں) |
| `owner_view.k.unpaid` | new | Handed over unpaid | بغیر ادائیگی حوالے |
| `owner_view.k.cash_short` | new | Cash short | کیش کم |
| `owner_view.k.waste` | new | Waste | ضائع |
| `owner_view.k.n` | new | {n} times | {n} بار |
| `owner_view.k.none` | new | None | کوئی نہیں |
| `owner_view.reasons` | new | Reasons | وجوہات |
| `owner_view.other` | new | Other (no name recorded) | دیگر (نام درج نہیں) |
| `owner_view.median` | new | team median {rs} | ٹیم کا درمیانہ {rs} |
| `owner_view.name_order` | new | In name order, never ranked. The line is the team median. | نام کی ترتیب میں، درجہ بندی نہیں۔ لکیر ٹیم کا درمیانہ ہے۔ |
| `owner_view.evidence` | new | Every one, newest first | ہر ایک، تازہ ترین پہلے |
| `owner_view.evidence_cap` | new | Showing the {n} newest of {m}. The rest are in the desk’s Money trail. | {m} میں سے تازہ ترین {n}۔ باقی ڈیسک کے "پیسوں کا ریکارڈ" میں ہیں۔ |
| `owner_view.self_ok` | new | Self-approved | خود منظور کیا |
| `owner_view.no_ok` | new | No approver | کسی نے منظور نہیں کیا |
| `owner_view.landed` | new | Opened from Needs your eye: the marked row. | توجہ طلب سے کھولا: نشان والی قطار۔ |
| `owner_view.who_line` | new | Asked by {a} · approved by {b} | {a} نے مانگا · {b} نے منظور کیا |
| `owner_view.cash_shifts` | new | Cash per shift | شفٹ وار کیش |
| `owner_view.shift_line` | new | {range} · expected {e} · counted {c} | {range} · ہونا چاہیے {e} · گنا {c} |
| `owner_view.shift_open` | new | Still open since {t} | {t} سے ابھی کھلی |
| `owner_view.shift_still_open` | new | Still open | ابھی کھلی |
| `owner_view.weighed` | new | weighed | وزن سے |
| `owner_view.exact` | new | Exact | پورا |
| `owner_view.signoff_wait` | new | Sign-off waiting | منظوری باقی |
| `owner_view.signed_off` | new | Signed off | منظور شدہ |
| `owner_view.verify_live` | new | {n} payments · {rs} · oldest {t} | {n} ادائیگیاں · {rs} · سب سے پرانی {t} |
| `owner_view.verify_n` | new | {n} payments · oldest since {t} | {n} ادائیگیاں · سب سے پرانی {t} سے |
| `owner_view.verify_closed` | new | — only for the open day | — صرف کھلے دن کے لیے |
| `owner_view.waste_items` | new | Waste by stock item | اسٹاک آئٹم کے حساب سے ضائع |
| `owner_view.back_leak` | new | Leakage | نقصان |
| `owner_view.all.title` | new | All branches | تمام برانچیں |
| `owner_view.all.line` | new | {n} branches · {rs} so far · {eye} · {nl} | {n} برانچیں · اب تک {rs} · {eye} · {nl} |
| `owner_view.all.nl_n` | new | {n} not live | {n} لائیو نہیں |
| `owner_view.all.nl_0` | new | all live | سب لائیو |
| `owner_view.all.total` | new | All {n} branches together | تمام {n} برانچیں مل کر |
| `owner_view.all.order` | new | Your branch order. Not ranked. | آپ کی برانچوں کی ترتیب۔ درجہ بندی نہیں۔ |
| `owner_view.all.things` | new | {n} to look at | {n} دیکھنی ہیں |
| `owner_view.all.date` | new | Fri 11 Dec · today | جمعہ 11 دسمبر · آج |
| `admin.nav_owner_view` | new | Owner view | مالک کا منظر |
| `admin.owner_view_sub` | new | Sales, leakage and cash, as the owner sees them | فروخت، نقصان اور کیش، جیسے مالک دیکھتا ہے |
| `admin.owner_sync` | new | Owner sync | مالک سے ہم آہنگی |
| `admin.owner_sync.ok` | new | Up to date · {n} min ago | تازہ ترین · {n} منٹ پہلے |
| `admin.owner_sync.offline` | new | Offline since {t} | {t} سے آف لائن |
| `admin.owner_sync.offline_b` | new | The internet is down or the cloud is unreachable. Days wait here and go when it is back. | انٹرنیٹ بند ہے یا کلاؤڈ تک رسائی نہیں۔ دن یہاں رکے ہیں اور واپسی پر جائیں گے۔ |
| `admin.owner_sync.unauthorized` | new | Key refused | چابی رد ہو گئی |
| `admin.owner_sync.unauthorized_b` | new | The cloud refused this hub’s key. Ask support to check the branch key. | کلاؤڈ نے اس ہب کی چابی رد کر دی۔ سپورٹ سے برانچ کی چابی چیک کروائیں۔ |
| `admin.owner_sync.reset_required` | new | Reset required | ری سیٹ ضروری |
| `admin.owner_sync.reset_required_b` | new | Owner sync was reset by another hub or a restore. Press Reset if this is the branch’s hub. | مالک کی ہم آہنگی کسی اور ہب یا بیک اپ بحالی نے ری سیٹ کی۔ اگر یہی برانچ کا ہب ہے تو ری سیٹ دبائیں۔ |
| `admin.owner_sync.not_accepted` | new | {n} days not accepted | {n} دن قبول نہیں ہوئے |
| `admin.owner_sync.not_accepted_b` | new | They are retried every 24 h and when the hub restarts. | انہیں ہر 24 گھنٹے اور ہب دوبارہ چلنے پر پھر بھیجا جاتا ہے۔ |
| `admin.owner_sync.stale` | new | Owner sync may need Reset (was this hub restored?) | شاید ری سیٹ کی ضرورت ہے (کیا یہ ہب بیک اپ سے بحال ہوا؟) |
| `admin.owner_sync.ok_b` | new | The owner app has every day up to now. | مالک کی ایپ کے پاس اب تک کا ہر دن ہے۔ |
| `admin.owner_sync.reset` | new | Reset owner sync… | مالک سے ہم آہنگی ری سیٹ کریں… |
| `admin.owner_sync.confirm_t` | new | Reset owner sync? | ہم آہنگی ری سیٹ کریں؟ |
| `admin.owner_sync.confirm_b` | new | Do this only after this hub was restored from a backup or replaced. The owner app will treat this hub’s days as the current ones. Older days stay visible, marked “From an earlier hub”. | یہ صرف تب کریں جب یہ ہب بیک اپ سے بحال ہوا ہو یا بدلا گیا ہو۔ مالک کی ایپ اسی ہب کے دنوں کو موجودہ مانے گی۔ پرانے دن نظر آتے رہیں گے، "پچھلے ہب سے" کے نشان کے ساتھ۔ |
| `admin.owner_sync.confirm_keep` | new | Don’t reset | ری سیٹ نہ کریں |
| `admin.owner_sync.confirm_go` | new | Reset owner sync | ہم آہنگی ری سیٹ کریں |
| `admin.owner_sync.confirm_note` | new | Needs the internet. Takes up to a minute. It is written in the activity log. | انٹرنیٹ چاہیے۔ ایک منٹ تک لگ سکتا ہے۔ سرگرمی لاگ میں لکھا جائے گا۔ |
| `admin.owner_sync.working` | new | Resetting… waiting for the cloud | ری سیٹ ہو رہا ہے… کلاؤڈ کا انتظار |
| `admin.owner_sync.done` | new | Owner sync reset. The owner app catches up within a few minutes. | ہم آہنگی ری سیٹ ہو گئی۔ مالک کی ایپ چند منٹ میں برابر ہو جائے گی۔ |
| `admin.owner_sync.failed` | new | Couldn’t reach the cloud. Nothing changed. Try again when the internet is back. | کلاؤڈ تک نہیں پہنچ سکے۔ کچھ نہیں بدلا۔ انٹرنیٹ واپس آنے پر دوبارہ کوشش کریں۔ |
| `admin.owner_sync.reset_off_net` | new | Needs the internet; nothing to reset while offline. | انٹرنیٹ چاہیے؛ آف لائن میں ری سیٹ نہیں ہو سکتا۔ |
| `admin.owner_sync.reset_off_key` | new | A reset can’t fix a refused key. | ری سیٹ رد شدہ چابی ٹھیک نہیں کر سکتا۔ |
| `admin.owner_sync.no_perm` | new | Only someone who can close the business day can reset. | صرف وہی ری سیٹ کر سکتا ہے جو کاروباری دن بند کر سکے۔ |
| `admin.owner.back` | new | Hub admin | ہب ایڈمن |
| `admin.owner.no_perm` | new | You can’t see the owner view | آپ مالک کا منظر نہیں دیکھ سکتے |
| `admin.owner.no_perm_b` | new | It needs the “View reports” permission. Ask the owner to add it to your role. | اس کے لیے "رپورٹس دیکھیں" کی اجازت چاہیے۔ مالک سے اپنے رول میں شامل کروائیں۔ |
| `admin.owner.same` | new | The owner sees these same figures on the owner app. | مالک ایپ پر یہی اعداد دیکھتا ہے۔ |
