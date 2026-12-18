# 08d u2 — Urdu to do (Close on the Inventory screen, last-14 sheet list)

Every 08d Close-section string (08 v1.4 Part D §8.2, S13, S14, S18; Dp-4 leftover prompt, Dp-7 no re-close, Dp-9 the last 14 sheets on the Close screen, Dp-17 "Staff meal (voided)"; plan row u2). No Urdu frame exists for 08d; `ur.ts` has a draft Urdu text for each key below, marked "Urdu to confirm". `inventory.sheet.none` ("—") is the same in both languages and falls back to English. Money ("Rs 1,530"), quantities and percents stay Latin and LTR (02b §8 R20). Each still needs the native read.

| Key | English | Draft Urdu |
|---|---|---|
| `inventory.close.title` | Close the daily sheet | روزانہ شیٹ بند کریں |
| `inventory.close.missing` | Counts missing: {names} | گنتی باقی: {names} |
| `inventory.close.after_row` | {name} — entered after the count — recount? | {name} — گنتی کے بعد درج — دوبارہ گنیں؟ |
| `inventory.close.confirm_after` | Close without a recount (those items are marked unreliable) | دوبارہ گنے بغیر بند کریں (یہ اشیاء ناقابلِ اعتبار لکھی جائیں گی) |
| `inventory.close.action` | Close sheet | شیٹ بند کریں |
| `inventory.close.closed` | Sheet closed | شیٹ بند ہو گئی |
| `inventory.close.err.count_missing` | Count these first: {names} | پہلے انہیں گنیں: {names} |
| `inventory.close.err.moves_after_count` | Entered after the count: {names} — recount, or close without a recount | گنتی کے بعد درج: {names} — دوبارہ گنیں، یا دوبارہ گنے بغیر بند کریں |
| `inventory.close.err.not_closed` | Close the business day first | پہلے کاروباری دن بند کریں |
| `inventory.close.err.has_sheet` | This day already has a sheet | اس دن کی شیٹ پہلے سے بند ہے |
| `inventory.close.err.later_sheet` | A later day already has a sheet | بعد کے دن کی شیٹ پہلے سے بند ہے |
| `inventory.close.err.no_day` | No business day to close — start and close a day first | بند کرنے کو کوئی کاروباری دن نہیں — پہلے دن شروع اور بند کریں |
| `inventory.close.err.sheet_not_found` | No sheet for this day | اس دن کی کوئی شیٹ نہیں |
| `inventory.leftover.action` | Leftover thrown away | بچا ہوا پھینکا |
| `inventory.leftover.title` | {name}: cooked leftover thrown away | {name}: پکا ہوا بچا کھانا پھینکا |
| `inventory.leftover.help` | Enter what was thrown away — the count becomes what is left | جتنا پھینکا وہ لکھیں — گنتی باقی بچے کے برابر ہو جائے گی |
| `inventory.leftover.qty` | Thrown away ({unit}) | پھینکا ({unit}) |
| `inventory.leftover.recount` | Count becomes {qty} | گنتی ہو جائے گی {qty} |
| `inventory.leftover.more_than_count` | More than the count ({qty}) | گنتی ({qty}) سے زیادہ |
| `inventory.leftover.save` | Save waste and recount | ضائع اور دوبارہ گنتی محفوظ کریں |
| `inventory.close.last_night` | Close last night's sheet ({date}) | گزشتہ رات کی شیٹ بند کریں ({date}) |
| `inventory.close.reopened` | If the day was reopened, count again before closing | اگر دن دوبارہ کھولا گیا تھا تو بند کرنے سے پہلے دوبارہ گنیں |
| `inventory.leftover.whole_only` | Enter whole {unit} only | صرف پورے {unit} لکھیں |
| `inventory.leftover.saved_title` | The waste is saved | ضائع محفوظ ہو گیا |
| `inventory.leftover.saved_body` | The count still needs the recount — retry it now, or close and recount this item | گنتی کو ابھی دوبارہ گنتی چاہیے — ابھی دوبارہ کوشش کریں، یا بند کر کے یہ چیز دوبارہ گنیں |
| `inventory.leftover.retry` | Retry the recount | دوبارہ گنتی پھر بھیجیں |
| `inventory.leftover.close_anyway` | Close anyway | پھر بھی بند کریں |
| `inventory.sheet.opening` | Opening | شروع |
| `inventory.sheet.closing` | Closing | آخر |
| `inventory.sheet.actual` | Used | استعمال |
| `inventory.sheet.sold` | Sold | فروخت |
| `inventory.sheet.comp` | Comp | مفت |
| `inventory.sheet.void_waste` | Voided (waste) | منسوخ (ضائع) |
| `inventory.sheet.staff_meal` | Staff meal (voided) | اسٹاف کھانا (منسوخ) |
| `inventory.sheet.theoretical` | Should have used | استعمال ہونا چاہیے تھا |
| `inventory.sheet.variance` | Difference | فرق |
| `inventory.sheet.flag.over` | Over | زیادہ |
| `inventory.sheet.flag.under` | Under | کم |
| `inventory.sheet.flag.ok` | OK | ٹھیک |
| `inventory.sheet.flag.unreliable` | Unreliable | ناقابلِ اعتبار |
| `inventory.sheet.no_flag` | No flag | کوئی نشان نہیں |
| `inventory.sheet.at_todays_cost` | {money} at today's cost | {money} آج کی لاگت پر |
| `inventory.sheet.at_menu_cost` | {money} at menu cost | {money} مینو لاگت پر |
| `inventory.sheet.no_cost` | No cost | لاگت نہیں |
| `inventory.why.baseline` | First sheet — no opening yet | پہلی شیٹ — ابھی شروع کی گنتی نہیں |
| `inventory.why.coverage` | Some sales could not be costed | کچھ فروخت کی لاگت نہیں نکل سکی |
| `inventory.why.estimated` | Count estimated | گنتی اندازہ ہے |
| `inventory.why.no_cost` | No cost | لاگت نہیں |
| `inventory.why.cooked_excluded` | A cooked item is no longer counted | ایک پکی ہوئی چیز اب گنی نہیں جاتی |
| `inventory.why.cooked_partial` | A cooked item's recipe is incomplete | ایک پکی ہوئی چیز کی ترکیب نامکمل ہے |
| `inventory.why.usage_partial` | A recipe is incomplete | ایک ترکیب نامکمل ہے |
| `inventory.why.moves_after_count` | Entered after the count | گنتی کے بعد درج |
| `inventory.why.sales_after_count` | ≈ {qty} {name} sold after the count — recount after service next time | گنتی کے بعد ≈ {qty} {name} فروخت ہوا — اگلی بار سروس کے بعد گنیں |
| `inventory.sheets.show` | Daily sheets | روزانہ شیٹیں |
| `inventory.sheets.hide` | Hide daily sheets | روزانہ شیٹیں چھپائیں |
| `inventory.sheets.title` | Daily sheets — last 14 | روزانہ شیٹیں — آخری 14 |
| `inventory.sheets.loading` | Loading sheets… | شیٹیں لوڈ ہو رہی ہیں… |
| `inventory.sheets.empty` | No sheets yet | ابھی کوئی شیٹ نہیں |
| `inventory.sheets.summary` | Over {over} · Under {under} · Unreliable {unreliable} · OK {ok} | زیادہ {over} · کم {under} · ناقابلِ اعتبار {unreliable} · ٹھیک {ok} |
| `inventory.sheets.out_of_date` | Out of date | پرانی |
| `inventory.sheets.day` | Sheet {date} · closed by {name} at {time} | شیٹ {date} · {name} نے {time} پر بند کی |
| `inventory.sheets.day_noname` | Sheet {date} · closed at {time} | شیٹ {date} · {time} پر بند ہوئی |
| `inventory.sheets.back` | Back to the list | فہرست پر واپس |
| `inventory.sheet.none` | — | — |
