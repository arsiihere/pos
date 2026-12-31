# 01d — Urdu still to translate

Keys in `apps/client/src/i18n/en.ts` added for 01d (task 39: §3.12 labels, §8.1 texts, the hand-off CHANGES §5 keys and the brief §6 error texts) with no entry in `ur.ts`. They show in English on an Urdu page until translated (01a S49 fallback). Task 39 filled `ur.ts` from the 01d Urdu frames (`design/AnswerUrdu`, `BannerUrdu`, `CardsUrdu`, `InboxUrdu`); the keys below have no Urdu on those frames, or the frame's Urdu says something the English key does not (noted). `apps/client/src/features/alerts/labels.test.ts` checks that every 01d key is either in `ur.ts` or listed here.

Needs native review as well: every 01d entry in `ur.ts` (frame drafts), and `alerts.months` (only نومبر is on a frame).

134 keys.

| Key | English | Note |
|---|---|---|
| `alerts.amount` | Rs {amount} |  |
| `answer.waiting_for` | Waiting for {name} or a manager. |  |
| `answer.ro_removed` | You can’t approve this any more. |  |
| `notice.pin_failed_title` | Your PIN was entered on {device} and the answer failed |  |
| `lock.title` | Alerts |  |
| `lock.sign_in` | Sign in to see details |  |
| `receipts.hidden_seat` | Hidden (answering seat) |  |
| `admin.stuck` | Stuck alerts: {n} — an alert stopped sending reminders. It can still be answered. |  |

## v1.3 deep links — Urdu drafted, to check

01d v1.3 §3.13.2 rules 2 and 6, §3.13.6 n4 (dl cs2). These keys **have** a draft in `ur.ts` (the spec gives `alerts.target_closed`; the rest are drafts). A native speaker checks each line; `{name}` is the table chip or item name the screen shows and stays as is. `apps/client/src/i18n/i18n.test.ts` (test 93) checks every line below matches `en.ts` and `ur.ts`.

| Key | English | Urdu draft |
|---|---|---|
| `alerts.target_closed` | This item is no longer open. | یہ آئٹم اب کھلا نہیں ہے۔ |
| `alerts.back` | Back | واپس |
| `alerts.opened.table` | Opened table {name} | ٹیبل {name} کھولی گئی |
| `alerts.opened.order` | Opened order {name} | آرڈر {name} کھولا گیا |
| `alerts.opened.line` | Opened item {name} | آئٹم {name} کھولا گیا |
| `alerts.opened.late` | Opened late order {name} | تاخیر والا آرڈر {name} کھولا گیا |
| `alerts.opened.zone_item` | Opened stock row {name} | اسٹاک {name} کھولا گیا |
| `alerts.opened.pass` | Opened Pass card {name} | پاس کارڈ {name} کھولا گیا |
| `alerts.opened.inbox` | Opened alert {name} | الرٹ {name} کھولا گیا |

## 05a client (task 35) — no Urdu yet

05a §8 (D-2, M-11): the answer sheet without "Approve here", the everyone-device money card, the requester text, the error texts and the deep-link fallback. No entry in `ur.ts`; they show in English until a native speaker translates them. `answer.here`, `answer.who`, `answer.their_pin` and `answer.here_help` are gone (the in-person path is removed).

| Key | English | Note |
|---|---|---|
| `answer.confirm_on_phone` | Confirm on your phone | downgraded request, named to its requester |

## 05a client (task 25, carry-over from the task 26 review) — `device_waiting`, no Urdu yet

05a §3.10 (row D-3): the `device_waiting` kind's labels. No spec wording: proposed at the task 26 review (the owner may change them). No entry in `ur.ts`; they show in English until a native speaker translates them.

| Key | English | Note |
|---|---|---|
