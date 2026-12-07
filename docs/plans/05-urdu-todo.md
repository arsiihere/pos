# 05 cash desk build — Urdu to confirm

Draft Urdu added by the 05 v1.0.41 DESK-BUILD lanes (owner 2026-11-29). Each key is in `apps/client/src/i18n/en.ts` and, as a draft, in `ur.ts`; the owner / translator confirms or replaces the Urdu.

## Lane A1 — payment modes, static QR, To verify, card settlement (05 v1.0.41 DB-1, DB-3, DB-4, DB-5; 05a v1.0.10 CD-1)

| Key | English | Urdu (draft) |
|---|---|---|
| `errors.PAYMENT_REFERENCE_INVALID` | That reference doesn't look right — check it | یہ ریفرنس درست نہیں لگتا — دوبارہ دیکھیں |
| `errors.PAYMENT_REFERENCE_INVALID_card` | The card code is 6 letters or digits | کارڈ کوڈ 6 حروف یا ہندسوں کا ہوتا ہے |
| `errors.PAYMENT_NOT_VERIFIABLE.removed` | This payment was removed | یہ ادائیگی ہٹا دی گئی تھی |
| `errors.PAYMENT_NOT_VERIFIABLE.not_to_verify` | Only QR / wallet payments are checked here | یہاں صرف QR / والیٹ ادائیگیاں چیک ہوتی ہیں |
| `errors.PERMISSION_DENIED.own_payment` | Someone else must check your own payment | اپنی ادائیگی کوئی اور چیک کرے |
| `billing.pay.card_machine_pick` | Pick the card machine | کارڈ مشین چنیں |
| `billing.pay.card_machine_unknown` | This card machine is not set up | یہ کارڈ مشین سیٹ نہیں ہے |
| `billing.pay.qr_wallet` | QR / wallet | QR / والیٹ |
| `billing.wallet.easypaisa` | Easypaisa | ایزی پیسہ |
| `billing.wallet.jazzcash` | JazzCash | جاز کیش |
| `billing.wallet.bank_raast` | Bank / Raast | بینک / راست |
| `billing.verify.title` | To verify | تصدیق باقی |
| `billing.verify.unverified` | Not checked yet | ابھی چیک نہیں ہوئی |
| `billing.verify.flagged` | Flagged | مشکوک |
| `billing.verify.verified` | Verified | تصدیق شدہ |
| `billing.verify.count` | {count} not checked · {amount} | {count} چیک نہیں ہوئیں · {amount} |
| `billing.card_settlement.title` | Card machine total | کارڈ مشین کا ٹوٹل |
| `billing.card_settlement.not_entered` | Not entered | درج نہیں |
| `billing.card_settlement.difference` | Card difference | کارڈ کا فرق |
| `cd.pay_qr` | Scan to pay | ادائیگی کے لیے اسکین کریں |
| `audit.action.payment_verified` | QR payment checked | QR ادائیگی چیک ہوئی |
| `audit.action.card_settlement_recorded` | Card machine total entered | کارڈ مشین کا ٹوٹل درج ہوا |
| `billing.card_rule` | Code: 6 letters or digits | کوڈ: 6 حروف یا ہندسے |
| `billing.qr_mode_name` | QR / wallet method | QR / والیٹ طریقہ |
| `billing.qr_wallet` | App | ایپ |
| `billing.qr_on` | {name} on | {name} آن |
| `billing.qr_add` | Add {name} (QR / wallet) | {name} شامل کریں (QR / والیٹ) |
| `billing.qr_save_first` | Save first, then add its QR image | پہلے محفوظ کریں، پھر اس کی QR تصویر لگائیں |
| `billing.qr_image` | QR image | QR تصویر |
| `billing.qr_none` | No QR image yet | ابھی کوئی QR تصویر نہیں |
| `billing.qr_upload` | Upload the QR image of {name} | {name} کی QR تصویر اپ لوڈ کریں |
| `billing.qr_remove` | Remove QR image | QR تصویر ہٹائیں |
| `billing.card_machines` | Card machines | کارڈ مشینیں |
| `billing.card_machines_help` | The counter card machines. None listed = one "Card machine". | کاؤنٹر کی کارڈ مشینیں۔ کوئی نہ ہو تو ایک "کارڈ مشین"۔ |
| `billing.card_machine_name` | Machine name | مشین کا نام |
| `billing.card_machine_add` | Add card machine | کارڈ مشین شامل کریں |
| `billing.field.qr_modes` | QR / wallet methods | QR / والیٹ طریقے |
| `billing.field.machines` | Card machines | کارڈ مشینیں |

## Lane A1 round 2 — card settlement blocks the day close, "Not received" (05 v1.0.41 DB-28)

| Key | English | Urdu (draft) |
|---|---|---|
| `errors.DAY_CLOSE_BLOCKED.card_settlement_missing` | {count} card machines have no total entered — enter them first | {count} کارڈ مشینوں کا ٹوٹل درج نہیں — پہلے درج کریں |
| `errors.DAY_CLOSE_BLOCKED.card_settlement_missing_one` | 1 card machine has no total entered — enter it first | 1 کارڈ مشین کا ٹوٹل درج نہیں — پہلے درج کریں |
| `billing.card_settlement.note_required` | Write why the card total is different | لکھیں کہ کارڈ کا ٹوٹل کیوں مختلف ہے |
| `billing.report.credit_reason.payment_not_received` | Payment not received | ادائیگی نہیں ملی |

Each lane appends its own section. Urdu texts are drafts until reviewed.

## Lane A2 — tax rule (05 v1.0.41 DB-2, 01a v2.13 BD-1)

| Key | English | Urdu draft |
|-----|---------|------------|
| `errors.PAYMENT_MODE_TAX_NOT_SET` | This payment type has no tax rate yet — ask the owner to set it, or pick another | اس ادائیگی کے طریقے کا ٹیکس ریٹ ابھی نہیں لگا — مالک سے لگوائیں، یا کوئی اور طریقہ چنیں |
| `billing.mode_tax_rate` | Tax rate % | ٹیکس ریٹ % |
| `billing.mode_tax_rate_unset` | Set the tax rate — this payment type cannot take payments until it has one. | ٹیکس ریٹ لگائیں — اس کے بغیر یہ طریقہ ادائیگی نہیں لے سکتا۔ |
| `billing.err.tax_rate` | Type a percent from 0 to 100, like 16 or 5.5. | 0 سے 100 تک فیصد لکھیں، جیسے 16 یا 5.5۔ |
| `billing.field.tax_rates` | Tax rate of a payment type | ادائیگی کے طریقے کا ٹیکس ریٹ |

Each lane appends its own section. Urdu texts are drafts in `apps/client/src/i18n/ur.ts` until a reviewer confirms them.

## Lane D1 (05 v1.0.41 DB-6, DB-7, DB-15, DB-22)

| Key | English | Urdu draft |
|---|---|---|
| `audit.action.service_charge` | Service charge on / off | سروس چارج آن / آف |
| `alert.details.discount_of_total` | Rs {amount} off Rs {total} ({percent}%) | Rs {total} میں سے Rs {amount} کی چھوٹ ({percent}%) |
| `errors.VALIDATION_FAILED.not_dine_in` | Service charge is only for dine-in bills. | سروس چارج صرف ڈائن اِن بل پر لگتا ہے۔ |

## Lane D2 — return / refund from a closed bill (05 v1.0.41 DB-12, DB-22)

| Key | English | Urdu draft |
|---|---|---|
| `audit.action.bill_items_returned` | Items returned from a paid bill | ادا شدہ بل سے اشیاء واپس |
| `errors.RETURN_PENDING` | A manager is already asked about a return on this bill | اس بل کی واپسی پر مینیجر سے پہلے ہی پوچھا جا چکا ہے |
| `errors.RETURN_UNITS_EXCEEDED` | Only {units} of this item can be returned | اس آئٹم کے صرف {units} واپس ہو سکتے ہیں |
| `errors.INVOICE_NOT_RETURNABLE.credited` | This bill was already credited — there is nothing to return | اس بل کا کریڈٹ پہلے ہی ہو چکا ہے — واپس کرنے کو کچھ نہیں |
| `errors.INVOICE_NOT_RETURNABLE.bill_open` | This bill is not paid yet — change the items on the bill instead | یہ بل ابھی ادا نہیں ہوا — بل پر ہی آئٹم بدلیں |
| `errors.INVOICE_NOT_RETURNABLE.nothing_left` | Everything on this bill was already returned | اس بل کی ہر چیز پہلے ہی واپس ہو چکی ہے |
| `errors.RETURN_REFUNDED` | The money for this return was already given back | اس واپسی کے پیسے پہلے ہی واپس دیے جا چکے ہیں |
| `errors.RETURN_NOT_FOUND` | This return can't be found — go back to the bill | یہ واپسی نہیں ملی — بل پر واپس جائیں |
| `alert.return_items.name` | Return items | اشیاء واپسی |
| `alert.return_items.card` | Return · {identifier} · give back {amount} · {reason} | واپسی · {identifier} · {amount} واپس · {reason} |
| `alert.return_items.lock` | {table} · Return items · {requester} | {table} · اشیاء واپسی · {requester} |
| `billing.return_reason.cold` | Cold | ٹھنڈا |
| `billing.return_reason.wrong_item` | Wrong item | غلط آئٹم |
| `billing.return_reason.quality` | Quality | معیار |
| `billing.return_reason.late` | Late | دیر سے |
| `billing.return_reason.other` | Other | دیگر |

Draft Urdu for the cash-desk backend lanes' new user-visible strings. Each lane appends its own section. The English
is in `apps/client/src/i18n/en.ts`, the draft in `apps/client/src/i18n/ur.ts`; a native reader checks each line.

## Lane B — lookup (bills-today, desk queue, scan-to-open, phone key)

| Key | English | Urdu draft |
|---|---|---|
| `errors.BILL_CODE_NOT_FOUND` | No bill for this code — scan again or search | اس کوڈ کا کوئی بل نہیں ملا — دوبارہ اسکین کریں یا تلاش کریں |
| `billing.precheck.void_pending` | Void waiting for approval | ووئڈ منظوری کا انتظار |
| `billing.precheck.weight_pending` | Weight needed | وزن درکار |
| `billing.precheck.tax_unresolved` | Tax not set — ask the owner | ٹیکس مقرر نہیں — مالک سے پوچھیں |
| `billing.precheck.mode_tax_not_set` | Cash tax rate not set — ask the owner | نقد کا ٹیکس ریٹ مقرر نہیں — مالک سے پوچھیں |
| `billing.precheck.fiscal_not_ready` | Tax office link not ready — ask the owner | ٹیکس دفتر سے رابطہ تیار نہیں — مالک سے پوچھیں |
| `billing.phone_last4` | •••• {last4} | •••• {last4} |

Each lane appends its own section. Drafts are in `apps/client/src/i18n/ur.ts`; the owner's reviewer confirms or corrects them.

## Lane C — drawer (DB-9, DB-10, DB-18, DB-20; 01a BD-3)

| Key | English | Urdu draft |
|---|---|---|
| `billing.petty.kind_drop` | Cash to safe | سیف میں نقد |
| `billing.drop.title` | Cash to safe | سیف میں نقد |
| `billing.drop.bag_no` | Bag no. | بیگ نمبر |
| `billing.drop.prompt` | Drawer is full — drop cash to the safe | دراز بھر گیا ہے — کیش ڈراپ کریں |
| `billing.drop.waiting` | Sent — waiting for a manager to confirm the drop | بھیج دیا — مینیجر کی تصدیق کا انتظار ہے |
| `billing.shift.cash_to_safe` | Cash to safe | سیف میں نقد |
| `billing.shift.drawer_held_by` | This drawer is in {name}'s shift | یہ دراز {name} کی شفٹ میں ہے |
| `billing.count.by_notes` | Count by notes | نوٹ گن کر |
| `billing.count.note_value` | Rs {value} | Rs {value} |
| `billing.count.coins` | Coins | سکے |
| `billing.advances.left_today` | {left} left today of {cap} | آج {cap} میں سے {left} باقی |
| `errors.VALIDATION_FAILED.counted_minor` | The notes don't add up to the amount typed — count again | نوٹوں کا جوڑ لکھی ہوئی رقم سے مختلف ہے — دوبارہ گنیں |
| `billing.drawer_drop` | Drawer limit for a cash drop | کیش ڈراپ کے لیے دراز کی حد |
| `billing.drawer_drop_help` | Above this the cashier is asked to drop cash to the safe. Leave blank for Rs 100,000. Every drop needs a manager. | اس سے زیادہ ہونے پر کیشیئر سے سیف میں نقد رکھنے کو کہا جاتا ہے۔ خالی چھوڑیں تو Rs 100,000۔ ہر ڈراپ کے لیے مینیجر کی منظوری چاہیے۔ |

## Lane C — round 2 (DB-31)

| Key | English | Urdu draft |
|---|---|---|
| `alert.petty_cash.reason.drop` | Cash to safe | سیف میں نقد |

Urdu drafts added by the 05 desk-build lanes (owner 2026-11-29 DESK-BUILD). Each lane appends its own heading; a native
reader checks each draft before the pilot.

## Lane E — slips (03c v1.0.17 SL-2)

| Key | English | Urdu draft |
|---|---|---|
| `printers.top_margin_help` | Blank paper above the first line? Turn on the printer's top-margin reduction (auto back-feed) once in its setup tool. Epson: memory switch 'paper reduction: upper margin'. The test print shows what is left. | پہلی لائن سے اوپر خالی کاغذ؟ پرنٹر کے سیٹ اپ ٹول میں ایک بار ٹاپ مارجن کم کرنے (آٹو بیک فیڈ) کی سیٹنگ آن کریں۔ Epson: memory switch "paper reduction: upper margin"۔ ٹیسٹ پرنٹ دکھاتا ہے کتنا بچا۔ |

## 05-DESK UI (owner 2026-11-29 DESK-UI) — 05 v1.0.43 DU-29

Every one of the 527 hand-off keys (`strings-table.md`, `apps/client/src/features/desk/strings.gen.ts`) has en + ur. The
desk screens need these texts that have no hand-off key yet (Urdu to write with the owner / translator):

| Key | English | Urdu (draft) |
|---|---|---|
| (none — Return) | credit note | — |
| (none — Petty cash · Cash in) | Put in {n} | — |
| (none — Day-close checklist) | wallet payments: none left | — |
| (none — Today so far) | {n} min (durations) | — |
| (none — Closed days) | … (a report still printing) | — |
| `card.code_bad` | 6 characters needed — you typed 5 | the number "5" should be a `{n}` slot |
| `shift.this_drawer`, `done.receipt` | … Counter 1 … | the drawer / printer name should be a `{name}` slot |
| `disc.sent`, `disc.approved` | … Imran … | the manager's name should be a `{name}` slot |
| `appr.asked_by` | … Counter 1 kiosk … | the requester's device should be a `{d}` slot (G-4) |
| `cd.any` | … Easypaisa … | the wallet should be a `{n}` slot |
| (none — CustomerDisplayThanks) | شکریہ! دوبارہ تشریف لائیں | the frame's second Urdu line has no key |
| reused 05 keys without Urdu | `billing.shift.confirm_handover`, `confirm_handover_yes`, `pick_receiver`, `skip_what`, `skipped`; `billing.dayclose.reason.customer_will_pay_later`, `reason.other`, `blocked_generic`, `not_open`, `opened_recently`; `billing.sheet.note`, `write_why`; `billing.report.older`, `older_z`, `printed`, `not_printed`, `print_no_day` | — |

## Lane P2C — petty cash request card (05 v1.0.41 DB-31)

Words from the 05-DESK hand-off strings table (`petty.title` "Petty cash" → چھوٹا خرچ). Note: `billing.petty.title` in ur.ts still reads پیٹی کیش — the reviewer picks one. `alert.petty_cash.lock` is not drafted here: it feeds the tablet's generated `lock-strings.json` (05b M-9) and stays in `docs/design/handoff/05/urdu-todo.md` until the tablet file is regenerated with it.

| Key | English | Urdu draft |
|---|---|---|
| `alert.petty_cash.name` | Petty cash | چھوٹا خرچ |
| `alert.petty_cash.card` | Petty cash · {amount} · {reason} | چھوٹا خرچ · {amount} · {reason} |

## DESK-BUILD fix 2 — paid elsewhere (05 v1.0.44 DB-39)

| Key | English | Urdu (draft) |
|---|---|---|
| `errors.BILL_NOT_OPEN_paid_by` | {name} paid this at {time} on {device} | {name} نے یہ بل {time} پر {device} سے ادا کر دیا |

## DESK-UI round 2 — returned units (05 v1.0.45 DU-37)

| Key | English | Urdu (draft) |
|---|---|---|
| `billing.desk.returned_units` | {n} returned | {n} واپس |

## DESK fix 3 — Money trail reason labels (05 v1.0.46 DU-43)

| Key | English | Urdu (draft) |
|---|---|---|
| `billing.comp_remove.reason.comped_by_mistake` | Comped by mistake | غلطی سے مفت کیا |
| `billing.comp_remove.reason.wrong_line` | Wrong line | غلط آئٹم |
| `billing.comp_remove.reason.other` | Other | دیگر |
| `billing.pay_remove.reason.wrong_mode` | Wrong payment type | غلط ادائیگی کی قسم |
| `billing.pay_remove.reason.wrong_amount` | Wrong amount | غلط رقم |
| `billing.pay_remove.reason.customer_changed` | Customer changed their mind | گاہک نے ارادہ بدل لیا |
| `billing.pay_remove.reason.other` | Other | دیگر |
| `billing.report.credit_reason.wrong_item_billed` | Wrong item billed | غلط آئٹم بل میں |
| `billing.report.credit_reason.wrong_payment_mode` | Wrong payment type | غلط ادائیگی کی قسم |
| `billing.report.credit_reason.customer_returned_item` | Customer returned an item | گاہک نے آئٹم واپس کیا |
| `billing.report.credit_reason.price_error` | Price error | قیمت غلط |
| `billing.report.credit_reason.other` | Other | دیگر |
| `billing.sc.reason.customer_request` | Customer asked | گاہک نے کہا |
| `billing.sc.reason.service_complaint` | Service complaint | سروس کی شکایت |
| `billing.sc.reason.staff_meal` | Staff meal | عملے کا کھانا |
| `billing.sc.reason.other` | Other | دیگر |
| `audit.action.shift_difference_explained` | Shift difference explained | شفٹ کے فرق کی وجہ بتائی گئی |
| `desk.nr.title` | Not received — {amount} by {wallet}? | وصول نہیں ہوا — {wallet} سے {amount}؟ |
| `desk.nr.what` | The payment comes off the bill and the bill goes back to To pay. | ادائیگی بل سے ہٹ جائے گی اور بل واپس "ادا کرنا ہے" میں چلا جائے گا۔ |
| `desk.nr.why` | Why was it not received? | کیوں وصول نہیں ہوا؟ |
| `desk.nr.reason.not_in_account` | Not in the account | اکاؤنٹ میں نہیں آیا |
| `desk.nr.reason.wrong_amount` | Wrong amount | غلط رقم |
| `desk.nr.reason.other` | Other | دیگر |
| `desk.card.whole_rupees` | Whole rupees only — no paisa | صرف پورے روپے — پیسے نہیں |
| `desk.fiscal.not_needed` | Not needed | ضرورت نہیں |
| `desk.fiscal.not_needed_n` | {n} not needed | {n} کی ضرورت نہیں |
| `alert.petty_cash.advance_card` | Advance · {name} · {amount} | ایڈوانس · {name} · {amount} |
| `alert.petty_cash.reason.advance` | Advance | ایڈوانس |
| `alerts.amount_short` | Short {amount} | کم {amount} |
| `alerts.amount_over` | Over {amount} | زیادہ {amount} |
| `shell.me.shift_open` | Opened {time} · starting cash {money} | {time} پر کھلی · شروع کی رقم {money} |
| `alert.shift_variance.name` | Cash difference | کیش کا فرق |
| `alert.shift_variance.card` | Cash difference · {requester} · {amount} | کیش کا فرق · {requester} · {amount} |
| `alert.shift_variance.lock` | Cash difference · {requester} | کیش کا فرق · {requester} |
| `audit.action.payment_not_received` | Payment not received | ادائیگی وصول نہیں ہوئی |

## 05 v1.0.47 DESK QA round 1 — hub approvals sub-lane (R-Q3, R-Q4)

| Key | English | Urdu (draft) |
|---|---|---|
| `errors.PAYMENT_REFERENCE_DUPLICATE` | This reference was already used today — check it | یہ ریفرنس آج پہلے ہی استعمال ہو چکا ہے — دوبارہ دیکھیں |
| `errors.CARD_ON_MACHINE` | This bill is on another counter's card machine | یہ بل دوسرے کاؤنٹر کی کارڈ مشین پر ہے |
| `audit.action.payment_not_received` | Payment not received | ادائیگی موصول نہیں ہوئی |
| `audit.action.stray_card_charge` | Card charged on a paid bill | ادا شدہ بل پر کارڈ چارج ہوا |
| `audit.action.unsent_packed` | Paid before the kitchen got it · pack | کچن کو جانے سے پہلے ادائیگی · پیک |
| `billing.blocks.unsent_items` | {n} items not sent to the kitchen yet: {items} | {n} آئٹم ابھی کچن کو نہیں بھیجے گئے: {items} |
| `alert.stray_card_charge.name` | Card charged on a paid bill | ادا شدہ بل پر کارڈ چارج |
| `alert.stray_card_charge.card` | Card charged on a paid bill: refund {amount} · {identifier} | ادا شدہ بل پر کارڈ چارج ہوا: {amount} واپس کریں · {identifier} |
| `alert.stray_card_charge.lock` | {table} · Card charged on a paid bill · {requester} | {table} · ادا شدہ بل پر کارڈ چارج · {requester} |

## DESK QA round 1 — the cash desk (05 v1.0.47 QA-20 – QA-29, lane-05/qa1-client-desk)

| Key | English | Urdu (draft) |
|---|---|---|
| `billing.desk.take_wallets` | Wallets · my shift | والٹ · میری شفٹ |
| `billing.desk.take_to_verify` | {amount} to verify ({n}) | {amount} چیک کرنا باقی ({n}) |
| `billing.desk.card_charged_q` | Was the card charged? | کیا کارڈ سے پیسے کٹ گئے؟ |
| `billing.desk.card_charged_p` | {name} put this bill on the card machine at {time}. Look at the machine or the slip before you do anything else. | {name} نے یہ بل {time} پر کارڈ مشین پر ڈالا۔ کچھ اور کرنے سے پہلے مشین یا سلپ دیکھیں۔ |
| `billing.desk.card_charged_p_anon` | This bill went on the card machine at {time}. Look at the machine or the slip before you do anything else. | یہ بل {time} پر کارڈ مشین پر گیا۔ کچھ اور کرنے سے پہلے مشین یا سلپ دیکھیں۔ |
| `billing.desk.card_charged_yes` | Yes, it was charged | ہاں، پیسے کٹ گئے |
| `billing.desk.card_charged_no` | No, not charged | نہیں، نہیں کٹے |
| `billing.desk.mixed_first` | First, this part by | پہلے یہ حصہ |
| `billing.desk.mixed_amount` | Amount of this part | اس حصے کی رقم |
| `billing.desk.mixed_of` | of {amount} by {method} | {method} سے {amount} میں سے |
| `billing.desk.mixed_then` | Then the rest by | پھر باقی |
| `billing.desk.mixed_rest` | The rest is worked out at its own tax once this part is in. | یہ حصہ آنے کے بعد باقی رقم اپنے ٹیکس پر بنے گی۔ |
| `billing.desk.mixed_next` | Take {amount} by {method} first | پہلے {amount} {method} سے لیں |
| `billing.desk.mixed_part_paid` | Paid {amount} · then the rest by {method} | {amount} ادا · پھر باقی {method} سے |
| `void.pending.still_counted` | {amount} void waiting · still on the bill until a manager approves | {amount} ووئڈ زیرِ التوا · منیجر کی منظوری تک بل میں شامل |
| `billing.desk.use_drawer` | Use this drawer ({name}) | یہ دراز استعمال کریں ({name}) |
| `billing.desk.use_drawer_here` | Use this device’s drawer | اس ڈیوائس کا دراز استعمال کریں |
| `billing.desk.shift_already_open` | {name}’s shift is open on this drawer | اس دراز پر {name} کی شفٹ کھلی ہے |
| `billing.desk.shift_already_open_anon` | Another shift is open on this drawer | اس دراز پر ایک اور شفٹ کھلی ہے |
| `billing.desk.last_counted` | Last counted {amount} | آخری گنتی {amount} |
| `billing.desk.paid_my_shift` | Paid · my shift | ادا · میری شفٹ |
| `billing.desk.my_requests` | Your requests waiting | آپ کی درخواستیں منتظر |
| `billing.desk.my_request_wait` | waiting {n} min | {n} منٹ سے منتظر |
| `billing.desk.take_back` | Take back | واپس لیں |
| `billing.desk.r_miscounted` | I may have miscounted | شاید گنتی میں غلطی ہوئی |
| `alerts.result_by` | by {name} | از {name} |

## DESK QA round 2 — manager tools, phone, activity log (05 v1.0.48 QB-1, QB-7, QB-10, lane-05/qa2-client-manager)

| Key | English | Urdu (draft) |
|---|---|---|
| `desk.trail.sc_on` | Service charge on | سروس چارج لگایا |
| `desk.trail.stray_card` | Card charged on a paid bill | ادا شدہ بل پر کارڈ چارج |
| `audit.action.stray_card_charge` | Card charged on a paid bill | ادا شدہ بل پر کارڈ چارج |
| `desk.today.advances` | Staff advances | عملے کے ایڈوانس |
| `desk.sent_to` | Sent to {names} · {n} min | {names} کو بھیجا · {n} منٹ |
## DESK QA round 2 — the cash desk (05 v1.0.48 QB-1 – QB-17, lane-05/qa2-client-desk)

| Key | English | Urdu (draft) |
|---|---|---|
| `billing.desk.card_on_row` | On {device}’s card machine | {device} کی کارڈ مشین پر |
| `billing.desk.left` | Left: | باقی: |
| `billing.desk.left_or` | or | یا |
| `billing.desk.left_cash` | cash | کیش |
| `billing.desk.left_card` | card | کارڈ |
| `billing.desk.machines` | Card machines | کارڈ مشینیں |
| `billing.desk.machines_free` | Free | خالی |
| `billing.desk.machines_held` | {bill} · {device} · {who} · since {time} | {bill} · {device} · {who} · {time} سے |
| `billing.desk.machines_release` | Release | آزاد کریں |
| `billing.desk.card_on_unnamed` | another counter | دوسرا کاؤنٹر |
| `billing.desk.card_on_other` | This bill is on {device}’s card machine since {time} | یہ بل {time} سے {device} کی کارڈ مشین پر ہے |
| `billing.desk.stray_recorded` | Card charge of {amount} recorded on a bill that was already paid. A manager was alerted to refund it. | پہلے سے ادا شدہ بل پر {amount} کا کارڈ چارج درج ہو گیا۔ منیجر کو واپس کرنے کی اطلاع دے دی گئی۔ |
| `billing.desk.credit_issued_give` | Credit note issued · give back | کریڈٹ نوٹ جاری · واپس دیں |
| `billing.desk.refund_cash` | Cash {amount} | نقد {amount} |
| `billing.desk.refund_err_title` | Credit note issued — the money is not given back yet | کریڈٹ نوٹ جاری ہو گیا — رقم ابھی واپس نہیں ہوئی |
| `cd.open_scan` | Open {name} and scan | {name} کھولیں اور اسکین کریں |
| `billing.desk.pra_not_needed` | PRA invoice: Not needed | PRA انوائس: ضرورت نہیں |
| `billing.desk.pra_offline` | Hub offline · PRA status not known | ہب بند ہے · PRA کی صورتحال معلوم نہیں |
| `billing.desk.check_reprint_p` | The total changed after the check bill was printed. | چیک بل پرنٹ ہونے کے بعد کل رقم بدل گئی۔ |
| `billing.desk.check_reprint` | Print the new check bill | نیا چیک بل پرنٹ کریں |
| `billing.desk.ctx_shift` | Shift since {t} · {drawer} drawer | شفٹ {t} سے · {drawer} دراز |
| `billing.desk.shift_since` | Since {t} · {drawer} drawer · started with {n} | {t} سے · {drawer} دراز · {n} سے شروع |
| `billing.desk.shift_since_anon` | Since {t} · started with {n} | {t} سے · {n} سے شروع |
| `billing.desk.receipt_on` | Receipt printing on {printer} | رسید {printer} پر پرنٹ ہو رہی ہے |
| `billing.desk.receipt_printing` | Receipt printing | رسید پرنٹ ہو رہی ہے |
| `billing.desk.mixed_rest_live` | Then about {amount} by {method} | پھر تقریباً {amount} {method} سے |

## DESK QA2 follow-up — hub (05 v1.0.49 QC-3, lane-05/qa2-fix2-hub)

| Key | English | Urdu draft |
|---|---|---|
| `audit.action.card_machine_released` | Card machine released | کارڈ مشین آزاد کی گئی |

## DESK QA round 3 — manager lane (05 v1.0.50 QD-1, QD-8, QD-9, QD-10, QD-13; lane-05/qa3-manager)

| Key | English | Urdu draft |
|---|---|---|
| `desk.card.save` | Save | محفوظ کریں |
| `desk.trail.advance_to` | To {name} | {name} کو |
| `alerts.counted_expected` | Counted {counted} · Should be {expected} | گنا {counted} · ہونا چاہیے {expected} |

## DESK simplify S1 + QD-4 (05 v1.0.50, lane-05/simplify-s1)

Removed with the card machines (no longer in en.ts / ur.ts): `audit.action.stray_card_charge`, `audit.action.card_machine_released`, `alert.stray_card_charge.{name,card,lock}`, `billing.desk.card_charged_{q,p,p_anon,yes,no}`, `billing.desk.card_on_row`, `billing.desk.machines{,_free,_held,_release}`, `billing.desk.card_on_unnamed`, `billing.desk.card_on_other`, `billing.desk.stray_recorded`, `billing.pay.card_machine_pick`, `billing.pay.card_machine_unknown`, `billing.card_rule`, `billing.card_machines{,_help}`, `billing.card_machine_name`, `billing.card_machine_add`, `billing.field.machines`, `errors.CARD_ON_MACHINE`, `desk.trail.stray_card`.

Changed (Urdu redrafted): `billing.card_settlement.title` Card total · کارڈ کا ٹوٹل; `audit.action.card_settlement_recorded` Card total entered · کارڈ کا ٹوٹل درج ہوا; `errors.DAY_CLOSE_BLOCKED.card_settlement_missing(_one)` "card methods" · کارڈ طریقوں / کارڈ طریقے.

| Key | English | Urdu draft |
|---|---|---|
| `billing.card_method.pick` | Which card? | کون سا کارڈ؟ |
| `billing.card_method.code_bad` | This code does not match the {name} rule | یہ کوڈ {name} کے اصول سے نہیں ملتا |
| `billing.card_methods` | Card methods | کارڈ کے طریقے |
| `billing.card_methods_help` | One per bank you take cards with ("Card · HBL", "Card · Meezan"). Each has its own approval-code rule and tax rate. | ہر اُس بینک کے لیے ایک جس سے آپ کارڈ لیتے ہیں ("Card · HBL"، "Card · Meezan")۔ ہر ایک کا اپنا منظوری کوڈ کا اصول اور ٹیکس ریٹ۔ |
| `billing.card_method_name` | Card method | کارڈ کا طریقہ |
| `billing.card_method_new` | Card | کارڈ |
| `billing.card_method_pattern` | Approval-code rule | منظوری کوڈ کا اصول |
| `billing.card_method_pattern_help` | Blank = 6 letters or digits | خالی = 6 حروف یا ہندسے |
| `billing.card_method_add` | Add card method | کارڈ کا طریقہ شامل کریں |
| `billing.card_check_setting` | Check card totals at day close | دن بند کرتے وقت کارڈ کے ٹوٹل چیک کریں |
| `billing.card_check_setting_help` | Before the day closes, the manager types each card method’s total from the bank slip. | دن بند ہونے سے پہلے مینیجر ہر کارڈ طریقے کا ٹوٹل بینک سلپ سے لکھتا ہے۔ |
| `billing.card_check.title` | Card totals | کارڈ کے ٹوٹل |
| `billing.card_check.bad` | Type the total of each card method | ہر کارڈ طریقے کا ٹوٹل لکھیں |
| `billing.card_check.ok` | All card totals entered | سب کارڈ ٹوٹل درج ہو گئے |
| `billing.card_check.pos` | POS total | پی او ایس ٹوٹل |
| `billing.card_check.typed` | Slip total | سلپ کا ٹوٹل |
| `billing.card_check.save` | Save | محفوظ کریں |
| `billing.card_check.match` | Matches | مل گیا |
| `billing.shift.wallets` | Wallets | والیٹ |

## DESK simplify S5 – S9 (05 v1.0.50, lane-05/simplify-s5)

Removed keys (features removed): `billing.desk.unsent`, `billing.desk.unsent_badge`, `billing.desk.unsent_title`, `billing.desk.unsent_send`, `billing.desk.unsent_void`, `billing.desk.unsent_cancel`, `billing.desk.unsent_pack`, `billing.precheck.unsent_items` (S6); `billing.service_default`, `billing.service_default_off`, `billing.service_default_on`, `billing.service_default_help`, `billing.sc.add_back`, `billing.sc.confirm` (S7); `billing.desk.refund_mode`, `billing.desk.refund_ref`, `billing.desk.refund_ref_needed` (S8); `billing.desk.check_changed` (S9).

| Key | English | Urdu draft |
|---|---|---|
| `desk.s5.wallet_not_received` | Wallet not received | والٹ کی رقم نہیں ملی |
| `desk.s7.remove_service` | Remove service charge (manager) | سروس چارج ہٹائیں (منیجر) |
| `billing.s7.service_on` | Service charge on every bill | ہر بل پر سروس چارج |
| `billing.s7.service_rate` | Service charge rate (%) | سروس چارج کی شرح (%) |
| `billing.verify.not_received` | Not received | موصول نہیں ہوئی |
| `billing.service_help` (text changed) | When on, every bill gets this percentage (0 to 30). A change applies to bills opened after it. Only a manager can take it off one bill. | (en only; no Urdu draft yet) |

## Lane simplify-s2 — bill hold, no 2-minute undo, no round-the-change (05 v1.0.50 S2, S3, S4)

| Key | English | Urdu (draft) |
|---|---|---|
| `audit.action.bill_taken_over` | Bill taken over | بل دوسرے کاؤنٹر نے لے لیا |
| `errors.BILL_HELD_ELSEWHERE` | {name} is taking payment for this bill on another counter | {name} دوسرے کاؤنٹر پر اس بل کی ادائیگی لے رہے ہیں |
| `billing.desk.hold.taking` | {device} ({name}) is taking payment · {time} | {device} ({name}) ادائیگی لے رہا ہے · {time} |
| `billing.desk.hold.take` | I'll take it | میں لے لوں گا |
| `billing.desk.hold.confirm_title` | Take this bill over? | یہ بل لے لیں؟ |
| `billing.desk.hold.confirm` | {name}'s counter has this bill open. If they already charged a card on the machine, ask them first. | {name} کے کاؤنٹر پر یہ بل کھلا ہے۔ اگر انہوں نے مشین پر کارڈ چارج کر لیا ہے تو پہلے ان سے پوچھیں۔ |
| `billing.desk.hold.taken` | Taken over by {name} at {time}. Don't take money for this bill. | {name} نے {time} پر یہ بل لے لیا۔ اس بل کے پیسے نہ لیں۔ |
| `billing.desk.paid_elsewhere` | {name} paid this at {time}. If you charged a card, void it on the machine now. | {name} نے یہ بل {time} پر ادا کر دیا۔ اگر آپ نے کارڈ چارج کیا ہے تو ابھی مشین پر اسے منسوخ کریں۔ |
| `billing.desk.bill_changed` | The bill changed: {from} → {to} | بل بدل گیا: {from} → {to} |
| `billing.desk.rm.remove` | Remove | ہٹائیں |
| `billing.desk.rm.note` | Your own payment on this open bill is removed at once. Anyone else's needs a manager. | اس کھلے بل پر آپ کی اپنی ادائیگی فوراً ہٹ جاتی ہے۔ کسی اور کی ادائیگی کے لیے مینیجر۔ |

Removed with S3 / S4 (05-DESK hand-off keys in `strings.gen.ts`): `rm.undo`, `rm.undo_note`, `pay.round_change`, `pay.round_use`.

## 05 v1.0.51 QE-1 — the cashier desk's alert strip

| Key | English | Urdu (draft) |
|---|---|---|
| `alerts.strip.n` | {n} requests | {n} درخواستیں |
| `alerts.strip.one` | 1 request | 1 درخواست |
| `alerts.strip.none` | No new requests | کوئی نئی درخواست نہیں |
| `alerts.strip.n_title` | {n} requests | {n} درخواستیں |
| `alerts.strip.one_title` | 1 request | 1 درخواست |
| `alerts.strip.close` | Close | بند کریں |
