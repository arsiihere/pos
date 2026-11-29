# 05 v1.0.41 DESK-BUILD — Urdu to-do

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
