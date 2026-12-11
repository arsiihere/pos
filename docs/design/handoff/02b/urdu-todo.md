# 02b — Urdu still to translate

Keys in `apps/client/src/i18n/en.ts` added for 02b by the client task W0.3 (handoff `CHANGES.md` §4 + §6, the toast frame, the stage words (frame `Stages`)) with no entry in `ur.ts`. They show in English on an Urdu page until translated (01a S49 fallback). W0.3 filled `ur.ts` from the Urdu frames (`OrderUrdu`, `TableViewUrdu`). `apps/client/src/i18n/i18n.test.ts` checks that every 02b key is either in `ur.ts` or listed here. A lane that appends a 02b key without Urdu lists it here too.

Needs native review as well: the 02b entries of `ur.ts` that are not on a frame (below the table).

14 keys. ⚠️ QA21-23 (02a v1.1.29 DN-88): the dine screens' keys left this list with draft Urdu in `ur.ts` (native review pending); `i18n/dine-urdu.test.ts` fails on a dine-screen key with no Urdu.

| Key | English | Note |
|---|---|---|
| `tv.progress` | Kitchen progress updated {time} |  |
| `tv.refresh` | Refresh |  |
| `stage.badge.sent_back` | Sent back |  |
| `stage.badge.from_counter` | From the counter |  |
| `stage.badge.billed` | Billed |  |
| `comp.takeaway_card` | Comp · Takeaway order |  |
| `held.only_you` | Only {name} sees these. They don't keep the table locked. |  |
| `zone.alert_low` | A zone item is running low |  |
| `zone.empty_sent` | Zone empty — {item} sent to the {place} |  |
| `zone.place.kitchen` | kitchen |  |
| `zone.place.counter` | counter |  |
| `idle.title` | Signed out after {n} min idle |  |
| `idle.sub` | Your order is kept. {n} waiting item was sent first. |  |
| `idle.sub_none` | Your order is kept. |  |

## In `ur.ts` but not on a frame (needs native review)

- `alert.comp.card`
- `alert.comp.lock`
- `alert.slip_warning.card`
- `alert.slip_warning.lock`
- `alert.zone_stock_low.card`
- `alert.zone_stock_low.lock`
- `alert.zone_stock_out.card`
- `alert.zone_stock_out.lock`
- `comp.who_ate` (08c O-2)
- `comp.optional` (08c O-2)
- `comp.who_ate_search` (08c O-2)
- `comp.who_ate_none` (08c O-2)
- `comp.who_ate_gone` (08c O-2)
- `comp.who_ate_changed` (08c O-2: "This reason changed — check and send again")
