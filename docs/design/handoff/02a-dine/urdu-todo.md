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
| `dn.mo.*` (U4, 02a v1.1.16 DN-23; frame SheetMore, `mo.*` drafts) | More for {c} · seated {m} min · no order yet · {n} orders · Move to another table · same party, bigger / quieter table · Join a table · push two tables together · same floor · Split the party · move orders to another table · needs an order to split · split it first · Give the table to… · another order taker takes it over · Call a helper · water, plates, clean-up · Guests left — free the table · only when nothing was ordered · Cancel this table’s order · your table only · a manager approves · Let go of the table · Release {name}’s lock · {name}’s table | {c} کیلئے مزید · {m} منٹ سے بیٹھے · ابھی آرڈر نہیں · {n} آرڈر · دوسری میز پر منتقل · وہی لوگ، بڑی میز · میز جوڑیں · دو میزیں ملائیں · ایک ہی فلور · لوگ الگ کریں · آرڈر دوسری میز پر بھیجیں · الگ کرنے کیلئے آرڈر چاہیے · پہلے الگ کریں · میز کسی اور کو دیں · دوسرا آرڈر لینے والا سنبھالے · مددگار بلائیں · پانی، پلیٹیں، صفائی · مہمان چلے گئے — میز خالی کریں · صرف جب کچھ آرڈر نہ ہوا · اس میز کا آرڈر منسوخ · صرف آپ کی میز · مینیجر منظور کرے · میز چھوڑ دیں · {name} کا لاک کھولیں · {name} کی میز | New (no frame text): `dn.mo.split_live`, `dn.mo.split_first`, `dn.mo.let_go`, `dn.mo.release_other`, `dn.mo.theirs`, `dn.mo.seated`. "لاک" is English; "میز چھوڑ دیں" for "let go" — check. |
| `dn.mv.*`, `dn.jn.*` (U4, 02a v1.1.16 DN-24, DN-25; frames MovePick, JoinPick, `mv.*` / `jn.*` drafts) | Move {c} to… · pick a table · Free tables · {g} guests need {g} seats · Free tables · {n} seats · too small · Move to {t} · Join to {c} · Join a free table to {c} · same floor only · {n} seats together · yours · seated / cooking / eating / bill asked · Join {c} + {t} · {n} seats · Tables on other floors can’t be joined. · {t} is on another floor — tables on other floors can’t be joined. | {c} کو منتقل کریں… · میز چنیں · خالی میزیں · {g} مہمانوں کو {g} نشستیں · خالی میزیں · {n} نشستیں · چھوٹی · {t} پر منتقل کریں · {c} سے جوڑیں · {c} کے ساتھ خالی میز جوڑیں · صرف یہی فلور · ملا کر {n} نشستیں · آپ کی · بیٹھے ہیں / بن رہا ہے / کھا رہے / بل مانگا · {c} + {t} جوڑیں · {n} نشستیں · دوسرے فلور کی میزیں نہیں جُڑ سکتیں۔ · {t} دوسرے فلور پر ہے — … | New (no frame text): `dn.mv.lead_free`, `dn.mv.seats`, `dn.jn.yours`, `dn.jn.st.*`, `dn.jn.other_floor_err`. "چھوٹی" alone for "too small" — check. |
