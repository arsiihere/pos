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
