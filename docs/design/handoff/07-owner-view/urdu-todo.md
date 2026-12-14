# 07 Owner View · Urdu for native review

There are **190 new keys**. Every Urdu text below is a draft by the designer and needs a native reader before launch.

Keys from the desk (`desk` / `app` in strings-table.md) are not listed here: they already passed the desk rounds.

Check these points in particular:
- the tab names (خلاصہ / فروخت / نقصان);
- "Leakage" as نقصان;
- "Needs your eye" as توجہ طلب;
- "Owner sync" as مالک سے ہم آہنگی;
- the one-line templates, which must read naturally with the numbers kept LTR.

| Key | English | Urdu draft |
|---|---|---|
| `owner_view.nav.group` | Business | کاروبار |
| `owner_view.nav.dashboard` | Dashboard | ڈیش بورڈ |
| `owner_view.nav.all_branches` | All branches | تمام برانچیں |
| `owner_view.brand_sub` | Owner app | مالک کی ایپ |
| `owner_view.tab.home` | Home | خلاصہ |
| `owner_view.tab.sales` | Sales | فروخت |
| `owner_view.tab.leakage` | Leakage | نقصان |
| `owner_view.session.today` | Today | آج |
| `owner_view.session.yesterday` | Yesterday | کل |
| `owner_view.live` | Live | لائیو |
| `owner_view.as_of` | as of {t} | {t} تک |
| `owner_view.as_of_stamp` | {b} · {d} · as of {t} | {b} · {d} · {t} تک |
| `owner_view.not_live.offline` | Not live · hub offline since {t} | لائیو نہیں · ہب {t} سے بند |
| `owner_view.not_live.delayed` | Not live · data delayed since {t} | لائیو نہیں · ڈیٹا {t} سے رکا ہوا |
| `owner_view.not_live.body` | Figures are as of {t}, not now. They update by themselves when the branch’s hub is back online. | اعداد {t} تک کے ہیں، ابھی کے نہیں۔ برانچ کا ہب واپس آن لائن ہوتے ہی خود اپڈیٹ ہوں گے۔ |
| `owner_view.not_live.short` | Not live | لائیو نہیں |
| `owner_view.clock_off` | Hub clock off by {n} min | ہب کی گھڑی {n} منٹ غلط |
| `owner_view.cloud_down` | Your phone can’t reach the internet. Showing what you saw at {t}. | آپ کا فون انٹرنیٹ سے نہیں جڑ رہا۔ {t} والا منظر دکھایا جا رہا ہے۔ |
| `owner_view.retry` | Try again | دوبارہ کوشش |
| `owner_view.earlier_hub` | From an earlier hub | پچھلے ہب سے |
| `owner_view.earlier_hub_body` | This day was recorded by the branch’s earlier hub, before it was replaced. It never closed there, so these are its figures up to {t}. | یہ دن برانچ کے پچھلے ہب نے درج کیا تھا، اسے بدلنے سے پہلے۔ وہاں یہ بند نہیں ہوا، اس لیے یہ {t} تک کے اعداد ہیں۔ |
| `owner_view.branch` | Branch | برانچ |
| `owner_view.line.live` | {rs} so far · {cmp} · {eye} | آج اب تک {rs} · {cmp} · {eye} |
| `owner_view.line.closed` | {d} closed · {rs} · {cmp} · {eye} | {d} بند ہوا · {rs} · {cmp} · {eye} |
| `owner_view.line.up` | {p}% above a usual {wd} | عام {wd} سے {p}% زیادہ |
| `owner_view.line.down` | {p}% below a usual {wd} | عام {wd} سے {p}% کم |
| `owner_view.line.same` | the same as a usual {wd} | عام {wd} جتنا |
| `owner_view.line.first` | first {wd} here · no comparison yet | یہاں پہلا {wd} · ابھی موازنہ نہیں |
| `owner_view.line.eye_n` | {n} things to look at | {n} چیزیں دیکھنی ہیں |
| `owner_view.line.eye_1` | 1 thing to look at | 1 چیز دیکھنی ہے |
| `owner_view.line.eye_0` | all clear | سب ٹھیک |
| `owner_view.line.stale` | Up to {t}: {rs} · branch not live | {t} تک: {rs} · برانچ لائیو نہیں |
| `owner_view.line.empty` | Day started {t} · no bills yet | دن {t} پر شروع ہوا · ابھی کوئی بل نہیں |
| `owner_view.line.sub_live` | Sales after returns, compared at the same time of day. | واپسی کے بعد فروخت، دن کے اسی وقت سے موازنہ۔ |
| `owner_view.kpi.leakage` | Total leakage | کل نقصان |
| `owner_view.delta.up` | {p}% above | {p}% زیادہ |
| `owner_view.delta.down` | {p}% below | {p}% کم |
| `owner_view.delta.same` | Same as usual | معمول جتنا |
| `owner_view.delta.times` | {x}× usual | معمول سے {x} گنا |
| `owner_view.vs_time` | vs a usual {wd} by {t} | عام {wd} کے {t} تک سے |
| `owner_view.vs_day` | vs a usual whole {wd} | پورے عام {wd} سے |
| `owner_view.usual_dates` | Usual = {dates} | معمول = {dates} |
| `owner_view.no_history` | Not enough history yet | ابھی کافی پرانا ریکارڈ نہیں |
| `owner_view.no_history_n` | {have} of 2 past {wd}s so far · comparison starts {d} | اب تک {have} پچھلے {wd} · موازنہ {d} سے شروع |
| `owner_view.avg_note` | net sales ÷ bills | خالص فروخت ÷ بل |
| `owner_view.sales_help` | Includes tax and service charge. Before returns, sales had tax {tax} and service charge {sc}. (final kit) | ٹیکس اور سروس چارج شامل ہیں۔ واپسی سے پہلے، فروخت میں ٹیکس {tax} اور سروس چارج {sc} تھا۔ |
| `owner_view.unrefunded` | {rs} of returns not yet refunded; Sales will drop by this at close. | {rs} کی واپسی ابھی لوٹائی نہیں گئی؛ دن بند ہونے پر فروخت اتنی کم ہو جائے گی۔ |
| `owner_view.leak_whole_day` | so far, vs a usual whole {wd} | اب تک، پورے عام {wd} سے |
| `owner_view.eye.title` | Needs your eye | توجہ طلب |
| `owner_view.eye.high` | Urgent | فوری |
| `owner_view.eye.med` | Check | دیکھیں |
| `owner_view.eye.clear` | All clear so far | اب تک سب ٹھیک ہے |
| `owner_view.eye.more` | {n} more | {n} اور |
| `owner_view.e1` | Cash short {rs} | کیش {rs} کم |
| `owner_view.e1_s` | {who} shift · counted {t} · {why} | {who} کی شفٹ · {t} پر گنا · {why} |
| `owner_view.e2` | {n} payments to check | {n} ادائیگیاں تصدیق باقی |
| `owner_view.e2_s` | Wallet / bank · oldest waiting {d} | والٹ / بینک · سب سے پرانی {d} سے |
| `owner_view.e3_s` | {n} payment · marked by {who} | {n} ادائیگی · {who} نے نشان لگایا |
| `owner_view.e4` | Discounts {x}× a usual {wd} | رعایتیں عام {wd} سے {x} گنا |
| `owner_view.e4_s` | {rs} so far · usual whole day {u} | اب تک {rs} · عام پورا دن {u} |
| `owner_view.e6_void` | Void after the bill printed | بل پرنٹ کے بعد وائیڈ |
| `owner_view.e6_reopen` | Bill reopened | بل دوبارہ کھولا |
| `owner_view.e6_s` | {label} · {item} · {who} | {label} · {item} · {who} |
| `owner_view.e7_s` | {label} · open {m} min | {label} · {m} منٹ سے کھلا |
| `owner_view.e10` | PRA refused {n} invoices | PRA نے {n} انوائس رد کیں |
| `owner_view.e10_s` | Fix on the hub’s Fiscal page | ہب کے فسکل صفحے پر ٹھیک کریں |
| `owner_view.chart.so_far` | Sales so far vs usual | اب تک کی فروخت بمقابلہ معمول |
| `owner_view.chart.today` | Today | آج |
| `owner_view.chart.usual` | Usual {wd} | عام {wd} |
| `owner_view.chart.now` | Now | ابھی |
| `owner_view.take.ahead` | Ahead of a usual {wd} since {t}. | {t} سے عام {wd} سے آگے۔ |
| `owner_view.order_type` | Order type | آرڈر کی قسم |
| `owner_view.order_type_take` | Dine in brought {p}% of sales. | فروخت کا {p}% ڈائن اِن سے آیا۔ |
| `owner_view.pay_take` | Cash is {p}% of money taken. | لی گئی رقم میں کیش {p}% ہے۔ |
| `owner_view.open_now` | Open now | ابھی کھلے |
| `owner_view.open_long_n` | {n} open too long | {n} بہت دیر سے کھلے |
| `owner_view.yday.title` | Yesterday · {d} | کل · {d} |
| `owner_view.yday.open` | Open yesterday | کل کا دن کھولیں |
| `owner_view.yday.why` | Shown while today is just starting. | جب تک آج کا دن ابھی شروع ہو رہا ہے، یہ دکھایا جاتا ہے۔ |
| `owner_view.night.title` | Day closed · {t} | دن بند · {t} |
| `owner_view.night.cash` | Cash short {rs} on {n} shift | {n} شفٹ میں کیش {rs} کم |
| `owner_view.days_so_far` | This branch’s days so far | اس برانچ کے اب تک کے دن |
| `owner_view.new_branch` | New branch: comparisons start after 2 of each weekday. | نئی برانچ: ہر دن کے 2 ہفتے بعد موازنہ شروع ہوگا۔ |
| `owner_view.empty_day` | No bills yet today. The first paid bill shows here within a minute. | آج ابھی کوئی بل نہیں۔ پہلا ادا شدہ بل ایک منٹ میں یہاں نظر آئے گا۔ |
| `owner_view.building` | Preparing older days ({n} left) | پرانے دن تیار ہو رہے ہیں ({n} باقی) |
| `owner_view.building_body` | The branch’s hub prepares one past day a minute. This one will be ready in about {n} min. Nothing is lost. | برانچ کا ہب ہر منٹ ایک پرانا دن تیار کرتا ہے۔ یہ دن تقریباً {n} منٹ میں تیار ہوگا۔ کچھ ضائع نہیں ہوا۔ |
| `owner_view.picker.title` | Pick a day | دن چنیں |
| `owner_view.picker.close` | Close | بند کریں |
| `owner_view.picker.live` | live | لائیو |
| `owner_view.picker.second` | 2nd day on this date | اس تاریخ کا دوسرا دن |
| `owner_view.picker.preparing` | Preparing… | تیار ہو رہا ہے… |
| `owner_view.range.today` | Today | آج |
| `owner_view.range.yesterday` | Yesterday | کل |
| `owner_view.range.7` | 7 days | 7 دن |
| `owner_view.range.28` | 28 days | 28 دن |
| `owner_view.range.custom` | Pick dates | تاریخیں چنیں |
| `owner_view.range.max` | Up to 31 days at a time. | ایک وقت میں 31 دن تک۔ |
| `owner_view.by_hour` | Sales by hour | گھنٹہ وار فروخت |
| `owner_view.by_day` | Sales by day | روزانہ فروخت |
| `owner_view.take.busiest` | Busiest hour so far: {h}, {rs} (usual {u}). | اب تک سب سے مصروف گھنٹہ: {h}، {rs} (معمول {u})۔ |
| `owner_view.take.range` | {n} days: {rs} · best day {d}, {b}. | {n} دن: {rs} · بہترین دن {d}، {b}۔ |
| `owner_view.avg_days` | average across days | دنوں کی اوسط |
| `owner_view.so_far_bar` | So far | اب تک |
| `owner_view.usual_mark` | Usual for that weekday | اس دن کا معمول |
| `owner_view.takings` | Payments taken by staff | عملے نے کتنی ادائیگیاں لیں |
| `owner_view.takings_note` | In name order. Who took the money, not who sold. | نام کی ترتیب میں۔ کس نے پیسے لیے، یہ نہیں کہ کس نے بیچا۔ |
| `owner_view.tax` | Tax by class | ٹیکس، قسم کے حساب سے |
| `owner_view.tax_note` | As the day report shows it. | جیسے دن کی رپورٹ میں ہے۔ |
| `owner_view.items` | Item sales (by order day, before tax) | آئٹم فروخت (آرڈر کے دن کے حساب سے، ٹیکس سے پہلے) |
| `owner_view.items_help` | Sales counts what customers paid on this day, including tax and service charge, and returns on the day they happen. Item sales count food ordered on this day, before tax, including later returns on it. Orders carried to the next day and returns of earlier days’ food make the two differ. | فروخت وہ رقم ہے جو گاہکوں نے اس دن ادا کی، ٹیکس اور سروس چارج سمیت، اور واپسی اسی دن گنی جاتی ہے جس دن ہو۔ آئٹم فروخت اس دن آرڈر ہوا کھانا ہے، ٹیکس سے پہلے، بعد کی واپسی سمیت۔ اگلے دن تک چلنے والے آرڈر اور پچھلے دنوں کے کھانے کی واپسی دونوں میں فرق لاتے ہیں۔ |
| `owner_view.items.col.item` | Item | آئٹم |
| `owner_view.items.col.units` | Sold | بکے |
| `owner_view.items.col.sales` | Item sales | آئٹم فروخت |
| `owner_view.items.col.cost` | Menu cost | مینو لاگت |
| `owner_view.items.col.margin` | Margin | منافع |
| `owner_view.items.no_cost` | {n} not costed | {n} کی لاگت نہیں |
| `owner_view.items.all` | All {n} items | تمام {n} آئٹم |
| `owner_view.categories` | Categories | کیٹیگریز |
| `owner_view.items_none` | No item sales on this day. | اس دن کوئی آئٹم فروخت نہیں۔ |
| `owner_view.range_err` | Pick 31 days or fewer. | 31 یا کم دن چنیں۔ |
| `owner_view.leak.help` | All the kinds below added up. Void value is food voided before the bill was paid, including food voided after the bill was printed: it is not on the day report, so this total is more than the day report’s losses. (reworded v0.9.5 §19) | نیچے کی تمام اقسام کا جوڑ۔ وائیڈ کی مالیت وہ کھانا ہے جو بل کی ادائیگی سے پہلے وائیڈ ہوا، بل پرنٹ ہونے کے بعد وائیڈ ہوا کھانا بھی: یہ دن کی رپورٹ میں نہیں، اس لیے یہ جوڑ دن کی رپورٹ کے نقصان سے زیادہ ہے۔ |
| `owner_view.void_help` | Approved voids, plus items removed after the check bill was printed, at their menu price. Items removed before any print and cancelled orders are not counted. It is not on the day report, so the desk’s “Voids” line shows less. (final kit) | منظور شدہ وائیڈ، اور چیک بل پرنٹ ہونے کے بعد ہٹائے گئے آئٹم، مینو قیمت پر۔ پرنٹ سے پہلے ہٹائے گئے آئٹم اور منسوخ آرڈر شامل نہیں۔ یہ دن کی رپورٹ میں نہیں، اس لیے ڈیسک کی "وائیڈ" لائن کم دکھاتی ہے۔ |
| `owner_view.k.return` | Returns | واپسی |
| `owner_view.k.void` | Void value (not on the day report) | وائیڈ کی مالیت (دن کی رپورٹ میں نہیں) |
| `owner_view.k.unpaid` | Handed over unpaid | بغیر ادائیگی حوالے |
| `owner_view.k.cash_short` | Cash short | کیش کم |
| `owner_view.k.waste` | Waste | ضائع |
| `owner_view.k.n` | {n} times | {n} بار |
| `owner_view.k.none` | None | کوئی نہیں |
| `owner_view.reasons` | Reasons | وجوہات |
| `owner_view.other` | Other (no name recorded) | دیگر (نام درج نہیں) |
| `owner_view.median` | team median {rs} | ٹیم کا درمیانہ {rs} |
| `owner_view.name_order` | In name order, never ranked. The line is the team median. | نام کی ترتیب میں، درجہ بندی نہیں۔ لکیر ٹیم کا درمیانہ ہے۔ |
| `owner_view.evidence` | Every one, newest first | ہر ایک، تازہ ترین پہلے |
| `owner_view.evidence_cap` | Showing the {n} newest of {m}. The rest are in the desk’s Money trail. | {m} میں سے تازہ ترین {n}۔ باقی ڈیسک کے "پیسوں کا ریکارڈ" میں ہیں۔ |
| `owner_view.self_ok` | Self-approved | خود منظور کیا |
| `owner_view.no_ok` | No approver | کسی نے منظور نہیں کیا |
| `owner_view.landed` | Opened from Needs your eye: the marked row. | توجہ طلب سے کھولا: نشان والی قطار۔ |
| `owner_view.who_line` | Asked by {a} · approved by {b} | {a} نے مانگا · {b} نے منظور کیا |
| `owner_view.cash_shifts` | Cash per shift | شفٹ وار کیش |
| `owner_view.shift_line` | {range} · expected {e} · counted {c} | {range} · ہونا چاہیے {e} · گنا {c} |
| `owner_view.shift_open` | Still open since {t} | {t} سے ابھی کھلی |
| `owner_view.exact` | Exact | پورا |
| `owner_view.signoff_wait` | Sign-off waiting | منظوری باقی |
| `owner_view.signed_off` | Signed off | منظور شدہ |
| `owner_view.verify_live` | {n} payments · {rs} · oldest {t} | {n} ادائیگیاں · {rs} · سب سے پرانی {t} |
| `owner_view.verify_n` | {n} payments · oldest since {t} | {n} ادائیگیاں · سب سے پرانی {t} سے |
| `owner_view.verify_closed` | — only for the open day | — صرف کھلے دن کے لیے |
| `owner_view.waste_items` | Waste by stock item | اسٹاک آئٹم کے حساب سے ضائع |
| `owner_view.back_leak` | Leakage | نقصان |
| `owner_view.all.title` | All branches | تمام برانچیں |
| `owner_view.all.line` | {n} branches · {rs} so far · {eye} · {nl} | {n} برانچیں · اب تک {rs} · {eye} · {nl} |
| `owner_view.all.nl_n` | {n} not live | {n} لائیو نہیں |
| `owner_view.all.nl_0` | all live | سب لائیو |
| `owner_view.all.total` | All {n} branches together | تمام {n} برانچیں مل کر |
| `owner_view.all.order` | Your branch order. Not ranked. | آپ کی برانچوں کی ترتیب۔ درجہ بندی نہیں۔ |
| `owner_view.all.things` | {n} to look at | {n} دیکھنی ہیں |
| `owner_view.all.date` | Fri 11 Dec · today | جمعہ 11 دسمبر · آج |
| `admin.nav_owner_view` | Owner view | مالک کا منظر |
| `admin.owner_view_sub` | Sales, leakage and cash, as the owner sees them | فروخت، نقصان اور کیش، جیسے مالک دیکھتا ہے |
| `admin.owner_sync` | Owner sync | مالک سے ہم آہنگی |
| `admin.owner_sync.ok` | Up to date · {n} min ago | تازہ ترین · {n} منٹ پہلے |
| `admin.owner_sync.offline` | Offline since {t} | {t} سے آف لائن |
| `admin.owner_sync.offline_b` | The internet is down or the cloud is unreachable. Days wait here and go when it is back. | انٹرنیٹ بند ہے یا کلاؤڈ تک رسائی نہیں۔ دن یہاں رکے ہیں اور واپسی پر جائیں گے۔ |
| `admin.owner_sync.unauthorized` | Key refused | چابی رد ہو گئی |
| `admin.owner_sync.unauthorized_b` | The cloud refused this hub’s key. Ask support to check the branch key. | کلاؤڈ نے اس ہب کی چابی رد کر دی۔ سپورٹ سے برانچ کی چابی چیک کروائیں۔ |
| `admin.owner_sync.reset_required` | Reset required | ری سیٹ ضروری |
| `admin.owner_sync.reset_required_b` | Owner sync was reset by another hub or a restore. Press Reset if this is the branch’s hub. | مالک کی ہم آہنگی کسی اور ہب یا بیک اپ بحالی نے ری سیٹ کی۔ اگر یہی برانچ کا ہب ہے تو ری سیٹ دبائیں۔ |
| `admin.owner_sync.not_accepted` | {n} days not accepted | {n} دن قبول نہیں ہوئے |
| `admin.owner_sync.not_accepted_one` | 1 day not accepted | 1 دن قبول نہیں ہوا |
| `admin.owner_sync.reset_banner` | Owner sync was reset by another hub or a restore. Press Reset if this is the branch's hub. | مالک کی ہم آہنگی کسی دوسرے ہب یا بحالی سے ری سیٹ ہوئی۔ اگر یہی برانچ کا ہب ہے تو ری سیٹ دبائیں۔ |
| `admin.owner_sync.not_accepted_b` | They are retried every 24 h and when the hub restarts. | انہیں ہر 24 گھنٹے اور ہب دوبارہ چلنے پر پھر بھیجا جاتا ہے۔ |
| `admin.owner_sync.stale` | Owner sync may need Reset (was this hub restored?) | شاید ری سیٹ کی ضرورت ہے (کیا یہ ہب بیک اپ سے بحال ہوا؟) |
| `admin.owner_sync.ok_b` | The owner app has every day up to now. | مالک کی ایپ کے پاس اب تک کا ہر دن ہے۔ |
| `admin.owner_sync.reset` | Reset owner sync… | مالک سے ہم آہنگی ری سیٹ کریں… |
| `admin.owner_sync.confirm_t` | Reset owner sync? | ہم آہنگی ری سیٹ کریں؟ |
| `admin.owner_sync.confirm_b` | Do this only after this hub was restored from a backup or replaced. The owner app will treat this hub’s days as the current ones. Older days stay visible, marked “From an earlier hub”. | یہ صرف تب کریں جب یہ ہب بیک اپ سے بحال ہوا ہو یا بدلا گیا ہو۔ مالک کی ایپ اسی ہب کے دنوں کو موجودہ مانے گی۔ پرانے دن نظر آتے رہیں گے، "پچھلے ہب سے" کے نشان کے ساتھ۔ |
| `admin.owner_sync.confirm_keep` | Don’t reset | ری سیٹ نہ کریں |
| `admin.owner_sync.confirm_go` | Reset owner sync | ہم آہنگی ری سیٹ کریں |
| `admin.owner_sync.confirm_note` | Needs the internet. Takes up to a minute. It is written in the activity log. | انٹرنیٹ چاہیے۔ ایک منٹ تک لگ سکتا ہے۔ سرگرمی لاگ میں لکھا جائے گا۔ |
| `admin.owner_sync.working` | Resetting… waiting for the cloud | ری سیٹ ہو رہا ہے… کلاؤڈ کا انتظار |
| `admin.owner_sync.done` | Owner sync reset. The owner app catches up within a few minutes. | ہم آہنگی ری سیٹ ہو گئی۔ مالک کی ایپ چند منٹ میں برابر ہو جائے گی۔ |
| `admin.owner_sync.failed` | Couldn’t reach the cloud. Nothing changed. Try again when the internet is back. | کلاؤڈ تک نہیں پہنچ سکے۔ کچھ نہیں بدلا۔ انٹرنیٹ واپس آنے پر دوبارہ کوشش کریں۔ |
| `admin.owner_sync.reset_off_net` | Needs the internet; nothing to reset while offline. | انٹرنیٹ چاہیے؛ آف لائن میں ری سیٹ نہیں ہو سکتا۔ |
| `admin.owner_sync.reset_off_key` | A reset can’t fix a refused key. | ری سیٹ رد شدہ چابی ٹھیک نہیں کر سکتا۔ |
| `admin.owner_sync.no_perm` | Only someone who can close the business day can reset. | صرف وہی ری سیٹ کر سکتا ہے جو کاروباری دن بند کر سکے۔ |
| `admin.owner.back` | Hub admin | ہب ایڈمن |
| `admin.owner.no_perm` | You can’t see the owner view | آپ مالک کا منظر نہیں دیکھ سکتے |
| `admin.owner.no_perm_b` | It needs the “View reports” permission. Ask the owner to add it to your role. | اس کے لیے "رپورٹس دیکھیں" کی اجازت چاہیے۔ مالک سے اپنے رول میں شامل کروائیں۔ |
| `admin.owner.same` | The owner sees these same figures on the owner app. | مالک ایپ پر یہی اعداد دیکھتا ہے۔ |

## Helper strings added in the build (lane D, batch 6)

These **51 keys** are not in strings-table.md: the screens needed them (weekday names, error and loading states,
range input, chips and notes). The English and the Urdu are both drafts by the developer, so they need the same
native review as the table above. Money, times, names and day-report numbers stay LTR inside each sentence.

| Key | English | Urdu draft |
|---|---|---|
| `admin.owner.sign_in` | Sign in to see the owner view | مالک کا منظر دیکھنے کے لیے سائن ان کریں |
| `owner_view.wd.0` | Sunday | اتوار |
| `owner_view.wd.1` | Monday | پیر |
| `owner_view.wd.2` | Tuesday | منگل |
| `owner_view.wd.3` | Wednesday | بدھ |
| `owner_view.wd.4` | Thursday | جمعرات |
| `owner_view.wd.5` | Friday | جمعہ |
| `owner_view.wd.6` | Saturday | ہفتہ |
| `owner_view.title` | Owner view | مالک کا منظر |
| `owner_view.so_far` | so far | اب تک |
| `owner_view.up_to` | up to {t} | {t} تک |
| `owner_view.this_day` | this day | یہ دن |
| `owner_view.kpi.open_n` | {n} still open | {n} ابھی کھلے |
| `owner_view.error.title` | Couldn’t load this day | یہ دن لوڈ نہیں ہو سکا |
| `owner_view.error.body_cloud` | Your phone couldn’t reach the owner app. Nothing is lost at the branch. | آپ کا فون مالک کی ایپ تک نہیں پہنچ سکا۔ برانچ میں کچھ ضائع نہیں ہوا۔ |
| `owner_view.error.body_hub` | This page couldn’t reach the hub. Nothing is lost. | یہ صفحہ ہب تک نہیں پہنچ سکا۔ کچھ ضائع نہیں ہوا۔ |
| `owner_view.error.no_access` | You can’t see this branch’s figures. | آپ اس برانچ کے اعداد نہیں دیکھ سکتے۔ |
| `owner_view.older_rows` | Older than the newest 50 rows | تازہ ترین 50 قطاروں سے پرانی |
| `owner_view.missing_old` | — not in this day’s record (an older hub version) | — اس دن کے ریکارڈ میں نہیں (ہب کا پرانا ورژن) |
| `owner_view.no_cmp_unclosed` | no comparison for an unclosed day | نامکمل دن کا موازنہ نہیں |
| `owner_view.waste_unvalued` | Plus {n} cooked waste entries, not valued here (see Daily sheets on the hub). | اس کے علاوہ پکے کھانے کے {n} ضائع اندراج، یہاں قیمت نہیں لگی (ہب پر روزانہ شیٹس دیکھیں)۔ |
| `owner_view.day2_body` | The first day on {d} is {dr}. These figures are for this day only. Pick the first day from the day list. | {d} کا پہلا دن {dr} ہے۔ یہ اعداد صرف اس دن کے ہیں۔ پہلا دن دنوں کی فہرست سے چنیں۔ |
| `owner_view.k.after_print_n` | {n} after bill printed | {n} بل پرنٹ کے بعد |
| `owner_view.cat.deals` | Deals | ڈیلز |
| `owner_view.cat.none` | No category | کوئی کیٹیگری نہیں |
| `owner_view.range.from` | From | سے |
| `owner_view.range.to` | To | تک |
| `owner_view.range.show` | Show | دکھائیں |
| `owner_view.range_err_n` | Pick 31 days or fewer. These are {n} days. | 31 یا کم دن چنیں۔ یہ {n} دن ہیں۔ |
| `owner_view.leak.none_today` | None today | آج کوئی نہیں |
| `owner_view.e3` | Wallet not received {rs} | والٹ کی رقم نہیں ملی {rs} |
| `owner_view.e7` | Open too long · {rs} due | بہت دیر سے کھلا · {rs} باقی |
| `owner_view.e10_pending` | {n} waiting | {n} باقی |
| `owner_view.e15_offline` | Hub offline | ہب بند ہے |
| `owner_view.e15_delayed` | Data delayed | ڈیٹا رکا ہوا ہے |
| `owner_view.open_due` | Still open {rs} due · {n} bills | ابھی کھلے {rs} باقی · {n} بل |
| `owner_view.no_usual` | no usual yet | ابھی معمول نہیں |
| `owner_view.loading` | Loading… | لوڈ ہو رہا ہے… |
| `owner_view.picker.open` | Pick a day | دن چنیں |
| `owner_view.shift_of` | {who} shift | {who} کی شفٹ |
| `owner_view.shift_closed_at` | closed {t} | {t} پر بند |
| `owner_view.dash_only_open` | — only for the open day | — صرف کھلے دن کے لیے |
| `owner_view.reason_other` | Other | دیگر |
| `owner_view.by_requester` | Who asked | کس نے مانگا |
| `owner_view.by_approver` | Who approved | کس نے منظور کیا |
| `owner_view.leak_open` | Open {kind} | {kind} کھولیں |
| `owner_view.all.open` | Open {b} | {b} کھولیں |
| `owner_view.tax_total` | Total tax | کل ٹیکس |
| `owner_view.no_data` | No data from this branch yet | اس برانچ سے ابھی کوئی ڈیٹا نہیں آیا |
| `owner_view.no_data_body` | Figures show here once the branch’s hub sends its first day. | برانچ کا ہب پہلا دن بھیجے گا تو اعداد یہاں نظر آئیں گے۔ |
| `owner_view.all.no_day` | No day open on this date | اس تاریخ کو کوئی دن نہیں کھلا |

### Hub admin tile (`apps/hub/src/lib/strings.ts`): 4 keys

| Key | English | Urdu draft |
|---|---|---|
| `admin.owner_sync.may_need_reset` | Owner sync may need Reset (was this hub restored?) | مالک کی ہم آہنگی کو شاید ری سیٹ چاہیے (کیا یہ ہب بیک اپ سے بحال ہوا؟) |
| `admin.owner_sync.starting` | Starting | شروع ہو رہا ہے |
| `admin.owner_sync.last_sent` | last sent {t} | آخری بار {t} پر بھیجا |
| `admin.owner_sync.session_gone` | Your sign-in ended, so nothing was reset. Sign in, then press Reset again. | آپ کا سائن اِن ختم ہو گیا، اس لیے کچھ ری سیٹ نہیں ہوا۔ سائن اِن کریں، پھر دوبارہ ری سیٹ دبائیں۔ |

## Helper strings added in QA round 1 (client)

| Key | English | Urdu draft |
|---|---|---|
| `owner_view.session.whole_date` | {d} · whole date ({list}) | {d} · پوری تاریخ ({list}) |
| `owner_view.fresh.closed_range` | Closed · as of {t} | بند · {t} تک |
| `owner_view.leak.none` | None | کوئی نہیں |
| `owner_view.all.date_today` | {d} · today | {d} · آج |
| `owner_view.items_open_units` | Includes {n} on open bills (not yet charged) | کھلے بلوں پر {n} شامل ہیں (ابھی وصول نہیں ہوئے) |
| `owner_view.signoff_disputed` | Disputed | اختلاف |
| `owner_view.vs_range` | vs usual for these {n} days | ان {n} دنوں کے عام سے |
| `owner_view.eye.clear_closed` | All clear | سب ٹھیک رہا |
| `owner_view.take.busiest_closed` | Busiest hour: {h}, {rs} (usual {u}). | سب سے مصروف گھنٹہ: {h}، {rs} (معمول {u})۔ |
| `owner_view.e4_s_closed` | {rs} · usual whole day {u} | {rs} · عام پورا دن {u} |
| `owner_view.all.line_past` | {n} branches · {rs} · {eye} | {n} برانچیں · {rs} · {eye} |
| `owner_view.not_live.reset` | Not live · The branch hub needs a Reset (was it restored?) | لائیو نہیں · برانچ کے ہب کو ری سیٹ چاہیے (کیا بیک اپ سے بحال ہوا؟) |
| `owner_view.not_live.body_reset` | Figures are as of {t}, not now. They update once someone at the branch resets owner sync on the hub. | اعداد {t} تک کے ہیں، ابھی کے نہیں۔ برانچ پر ہب میں مالک سے ہم آہنگی ری سیٹ ہوتے ہی اپڈیٹ ہوں گے۔ |
| `owner_view.e15_reset` | Needs a Reset | ری سیٹ چاہیے |
| `owner_view.e15_sheet.what` | The owner app has no fresh figures from this branch’s hub. What you see is as of {t}. Nothing is lost at the branch. | مالک کی ایپ کو اس برانچ کے ہب سے تازہ اعداد نہیں ملے۔ جو آپ دیکھ رہے ہیں وہ {t} تک کا ہے۔ برانچ پر کچھ ضائع نہیں ہوا۔ |
| `owner_view.e15_sheet.since` | Since {t} | {t} سے |
| `owner_view.e15_sheet.do_offline` | The hub is offline. Check that the branch’s hub is switched on and has internet; the figures catch up by themselves. | ہب آف لائن ہے۔ دیکھیں کہ برانچ کا ہب آن ہے اور انٹرنیٹ ہے؛ اعداد خود برابر ہو جائیں گے۔ |
| `owner_view.e15_sheet.do_delayed` | The hub is on but its figures are late. Ask the branch to check the internet; the figures catch up by themselves. | ہب آن ہے مگر اعداد دیر سے آ رہے ہیں۔ برانچ سے انٹرنیٹ چیک کروائیں؛ اعداد خود برابر ہو جائیں گے۔ |
| `owner_view.e15_sheet.do_reset` | The branch hub needs a Reset (was it restored?). Someone at the branch who can close the business day presses Reset on the hub’s Owner sync tile. | برانچ کے ہب کو ری سیٹ چاہیے (کیا بیک اپ سے بحال ہوا؟)۔ برانچ پر جو کاروباری دن بند کر سکتا ہے وہ ہب کے "مالک سے ہم آہنگی" ٹائل پر ری سیٹ دبائے۔ |
| `owner_view.all.not_live_since` | Not live · since {t} | لائیو نہیں · {t} سے |
| `owner_view.no_usual_session` | No usual for one session of a two-session date | دو سیشن والی تاریخ کے ایک سیشن کا کوئی معمول نہیں |
| `owner_view.no_usual_session_s` | no usual for one session of a two-session date | دو سیشن والی تاریخ کے ایک سیشن کا کوئی معمول نہیں |
| `owner_view.not_synced` | Not synced yet | ابھی ہم آہنگ نہیں ہوا |
| `owner_view.eye.and_more` | and {n} more | اور {n} مزید |
| `owner_view.items.orders_n` | {n} orders | {n} آرڈر |
| `owner_view.whole_date_note` | Whole date: {list} | پوری تاریخ: {list} |
| `owner_view.earlier_not_closed` | From an earlier hub · not closed | پچھلے ہب سے · بند نہیں ہوا |
| `owner_view.line.earlier` | {d} · From an earlier hub · not closed · {rs} | {d} · پچھلے ہب سے · بند نہیں ہوا · {rs} |
| `owner_view.day_missing` | This day isn’t available | یہ دن دستیاب نہیں |
| `owner_view.day_missing_body` | It may have been replaced or removed at the branch. Nothing is lost. | ہو سکتا ہے برانچ پر یہ بدل دیا گیا یا ہٹا دیا گیا ہو۔ کچھ ضائع نہیں ہوا۔ |
| `owner_view.day_missing_open` | Open the newest day | تازہ ترین دن کھولیں |
| `owner_view.all.closed_n` | {n} days closed | {n} دن بند |
| `owner_view.e15_sheet.do_offline_key` | If the hub is on and has internet, the hub’s key may be refused or it may need a Reset: check the hub admin page. | اگر ہب آن ہے اور انٹرنیٹ ہے تو ہو سکتا ہے ہب کی کلید رد ہو رہی ہو یا اسے ری سیٹ چاہیے: ہب ایڈمن صفحہ دیکھیں۔ |
| `owner_view.not_live.replaced` | Not live · The branch hub needs a Reset (was it replaced?) | لائیو نہیں · برانچ کے ہب کو ری سیٹ چاہیے (کیا ہب بدلا گیا؟) |
| `owner_view.e15_sheet.do_replaced` | The branch hub needs a Reset (was it replaced?). An older hub is still sending. … presses Reset on the Owner sync tile of the hub that should run the branch. | برانچ کے ہب کو ری سیٹ چاہیے (کیا ہب بدلا گیا؟)۔ ایک پرانا ہب ابھی بھی بھیج رہا ہے۔ … |
| `owner_view.as_of_stamp_hub` | {d} · as of {t} | {d} · {t} تک |
| `owner_view.sales_help_tax` | Includes tax. Before returns, sales had tax {tax}. (final kit) | ٹیکس شامل ہے۔ واپسی سے پہلے، فروخت میں ٹیکس {tax} تھا۔ |
| `owner_view.line.sub` | Sales after returns. | واپسی کے بعد فروخت۔ |
| `owner_view.all.dates_differ` | Each branch on its own business date | ہر برانچ اپنی کاروباری تاریخ پر |
| `owner_view.no_days_heard` | No days yet · hub connected, last heard {t} | ابھی کوئی دن نہیں · ہب جڑا ہے، آخری رابطہ {t} |
| `owner_view.e1_over` | Extra cash {rs} | کیش {rs} زیادہ |
| `owner_view.usual_zero` | a usual {wd} has no sales by {t} | عام {wd} کو {t} تک کوئی فروخت نہیں |
| `owner_view.usual_zero_day` | a usual whole {wd} has no sales | پورے عام {wd} کو کوئی فروخت نہیں |
| `owner_view.avg_none` | no bills | کوئی بل نہیں |
| `owner_view.no_sales` | No sales yet | ابھی کوئی فروخت نہیں |
| `owner_view.all.all_closed` | All days closed | تمام دن بند |
| `owner_view.not_live.body_delayed` | Figures are as of {t}, not now. The hub is on but its figures are late; they catch up by themselves. | اعداد {t} تک کے ہیں، ابھی کے نہیں۔ ہب آن ہے مگر اعداد دیر سے آ رہے ہیں؛ یہ خود ہی پورے ہو جائیں گے۔ |
| `owner_view.no_sales_day` | No sales on this day | اس دن کوئی فروخت نہیں |
| `owner_view.shift_still_open` | Still open (one shift; final kit Q07-103) | ابھی کھلی |
| `food_cost.status.no_recipe` | No recipe (07 margin column; final kit Q07-102) | ترکیب نہیں |
| `food_cost.status.partial` | Partial (07 margin column) | جزوی |
| `owner_view.weighed` | weighed (a weighed void / comp row; final kit Q07-100) | وزن سے |
