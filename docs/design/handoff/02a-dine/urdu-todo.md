# 02a-DINE — Urdu to check (native speaker)

| Key | English | Urdu drafted | Doubt |
|---|---|---|---|
| `shell.tab.dine_in` / `ctx.dine` | Dine in | ڈائن اِن | Staff may say "ہال" or "ٹیبل"; kept as 05-DESK. |
| `st.ordered` | Cooking | بن رہا ہے | Fine for food; for a drinks-only table maybe "آرڈر ہو گیا". |
| `st.seated` | Seated | بیٹھے ہیں | — |
| `ny.naan` | Naan waiting for you | نان آپ کے کہنے پر | Literal "naan on your word"; check it's natural. |
| `seat.note` | Nothing is booked until you send… | بھیجنے یا ‘ابھی بٹھائیں’ تک کچھ بُک نہیں ہوتا… | "بُک" is English; staff use it. |
| `cl.take` / `cl.go` | Take Rs 10,000 to the counter | … کاؤنٹر پر لے جائیں | — |
| `mo.release` | Guests left — free the table | مہمان چلے گئے — میز خالی کریں | — |
| `c.items` | {n} items | {n} آئٹم | In the bottom bar "15 آئٹم" mixes with "Rs 6,220": wrap the number and money in separate isolates (frame OrderNew P ur). |
| item names | Seekh kabab ×6 | (English) | "×6" wraps onto its own line in RTL tiles: keep "×6" with the name in one LTR isolate. |
| `dn.ctx.dine_sub` (U1a, no frame text) | {floor} · your {n} tables | {floor} · آپ کی {n} میزیں | Built from `ctx.dine_sub` with the floor in front. |
| `dn.ctx.kiosk_sub` (U1a, no frame text) | {floor} · {n} tables · {m} seated | {floor} · {n} میزیں · {m} پر لوگ | "پر لوگ" for "seated" (people at them); check. |
| `dn.f.dense` (U1a, no frame text) | Dense tiles | چھوٹی ٹائلیں | The density button's name (icon only on screen). |
| `dn.seat.pick` (U1a, no frame text) | Pick a free table | خالی میز چنیں | Seat a table picker's sub line. |
| `dn.seat.none` (U1a, no frame text) | No free table right now | ابھی کوئی میز خالی نہیں | — |
| `dn.t.for` / `dn.t.for_you` (U1a, Q-25, no frame text) | for {name} / for you | {name} کے لیے / آپ کے لیے | A free table's assignee, muted. |
| `dn.t.printed` / `dn.t.reopened` (U1a tile marks; 05's `tables.mark.*` have no Urdu) | Check bill printed / Reopened | چیک بل پرنٹ / دوبارہ کھلا | "Printed" follows `cb.printed` (پرنٹ). |
| `dn.c.why_first` (U4, 02b v1.0.44 DN-B34, no frame text) | the karahi round was not sent | کڑاہی والا آرڈر نہیں گیا | After `dn.c.not_sent` ("نہیں گیا · {why}"); "آرڈر" for "round" as the floor says it; check. |
