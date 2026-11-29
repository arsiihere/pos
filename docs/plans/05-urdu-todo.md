# 05 cash-desk build — Urdu to-do (drafts in `apps/client/src/i18n/ur.ts`, to review)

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
