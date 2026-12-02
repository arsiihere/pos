# 05 Cash desk — QA round 6, screens lane report (lane-05/qa6-screens)

Lane B ("qa6-screens"), on `module-02b-tk` @ 71913205 (05 v1.0.56). Source: `docs/reviews/05-desk-qa6.md` (lead triage
binding). Lane A ("qa6-money") owns money figures, footers, done screens, the Paid list, slips, the day report and the
golden-day e2e — none touched here except where noted (the Paid list's "n found" count, one line).

**Spec:** 05 v1.0.58 is written ON TOP of lane A's v1.0.57. A is not merged yet, so the spec text is held in this report
(section 3). When the lead says "A is merged": `git merge origin/module-02b-tk`, then this text becomes
`docs/specs/05_Billing_Spec_v1.0.58.md` + the README row.

New e2e: `apps/client/e2e/05-desk-qa6-screens.spec.ts` (13 tests, kiosk) and `apps/client/e2e/05-desk-qa6-phone.spec.ts`
(the phone guard, en + ur). Both match the lane-e2e `05-` prefix, so lane-e2e runs them.

## 1. Findings → fix, test, places swept

| R6 | Sev | Fixed | Test | Places swept |
|---|---|---|---|---|
| R6-7 | MAJOR | yes | e2e `QA6-7 R6-7` (S key + Split button: 0 StartPaying, no split sheet, reason on the bill, Counter 2 not frozen, hub `hold` null) — fails on old code (4 StartPaying) | `actOn('split')` (button, S key, the tablet's Split); `pickMethod` (QA5-8, unchanged); Part cash part card (already off) |
| R6-12 | MAJOR | yes | e2e `QA6-12 R6-12` (two counters + phone); hub `desk-qa5-leftovers.int.test.ts` QA6-12 ×2 | dialog sub-line (`RemoveReasonDialog` → `rmSubText`: real method + payer, never "a card payment"); the cashier's waiting list (`undoPayment` → `reqBill` "Token 7" + `loadMine` at once; the service-charge request now also "Token 7"); hub removal card `details.identifier` on every bill kind (token, car, merged tables — was a seating's table only); `GET /queries/request-note` + `payment { mode, payer, amount, taken_at }` (additive); phone card `[data-payment-of]` line |
| R6-17 | MAJOR | yes | e2e `QA6-17 R6-17` (wallet paid → My shift "1 to verify" → verified via the Manager → "0 to verify", no reload) | redrawn My shift (`ShiftClose` subscribes to `SHIFT_LIVE_FRAMES` + 15 s re-read); classic My shift on phone / portrait (`ShiftScreen` SHIFT_FRAMES → SHIFT_LIVE_FRAMES); desk rail takings (already live, R4-18) |
| R6-19 | MINOR | yes | e2e `QA6-19 R6-19` (strip = bell, +2, sheet open ≠ lower, withdraw → −1 both); unit `alerts/requests-qa6.test.tsx` | desk strip (`DeskAlertStrip count`), top-bar bell (`requests=`), one `requestCount`; requests-to-answer re-read every 10 s |
| R6-20 | MINOR | yes | e2e GUARD `QA6-20 R6-20` at 1456 and 1920 (method tiles' top, Paid, bill actions, rail rows, dock, pay panel — before/after a method pick and a desk banner); fails on old code (tiles 136 → 174); unit `desk/model-qa6.test.ts` (stableOrder) | the pick screen's question in the fixed 64 px slot (`PayPick`); bill banners (held round, reprint check) and the desk-wide banner (offline, drawer in use, Cash to safe) BELOW the bill's actions (`BillCol`, `IdleCol`); rail order stable (`stableOrder`, the open row pinned) |
| R6-21 | MINOR | yes | e2e `QA6-21 R6-21` (Esc right after `*` `/` `-`, Esc from the search box, Esc on a split's people) — fails on old code | `startPay` (a StartPaying answer after Esc releases the hold), `search_clear` with a pay state, `pay_back` (unchanged) |
| R6-22 | MINOR | yes | e2e `QA6-22 R6-22` (Counter 2's page clock paused past 60 s = a sleeping tab; on wake its panel closes, no StartPaying) — fails on old code | idle on the page clock (not 1 s ticks), lost-heartbeat close, heartbeat only on a live hold |
| R6-23 | MINOR | yes | e2e `QA6-23 R6-23`; unit `bestMatch` (5 cases) | Enter on To pay, Enter on Paid, Enter from the search box; "n found" on To pay (rail) and on Paid (PaidList, +open hits) |
| R6-24 | MINOR | yes | e2e `QA6-24 R6-24`; QA5-41 e2e still green | desk card code, desk wallet reference, fix-code dialog |
| R6-27 | MINOR | yes | e2e `QA6-27 R6-27` (display shows the ready time; hub bill view `ready_at_ms` not null); unit `devices/display-qa6.test.ts` | bill view `ready_at_ms` (hub, additive, 0 statements); `pickMethod` → `showPayAmount` rows + ready time; `withDisplay`; customer display `cart` (rows, ready time) |
| R6-28 | MINOR | yes | e2e `QA6-28 R6-28` (no "offline" for 12 s online; "offline" ≤ 10 s after the cut; hub clock run in step); QA5-15 e2e still green | heartbeat 3 s, frozen re-read 2 s, offline after 8 s |
| R6-29 | MINOR | 2 of 3 | unit `table-view/Round.test.tsx` (QA6-29 ×3), `alerts/counter-ready.test.tsx` (plate) | "Food is late": tablet round (`Round` → `noEta`: all lines ready / served, or billed); parking Ready: the chip names the car (`tableOf`: banner, inbox, sheet). **T4+T5 twice: not reproduced** (§4) |
| R6-32 | MINOR | partly | e2e `QA6-32 R6-32` (hub admin signed into in a second tab: the counter stays signed in) | see §4: the same-tab case is QD-13 (a kiosk keeps no sign-in over a page load) — a lead ruling |
| R6-33 | MINOR | yes | unit `desk/desk-qa6.test.tsx` (code back + notice after a remount); e2e `QA6-33` (a network drop keeps the code) | desk card code (`TYPED_CODES`, notice `billing.desk.code_back`) |

**NITs (mine)**

| NIT | Fixed | Test / where |
|---|---|---|
| "1 people left", "1 orders" | yes | `fill` + desk `DtText` / `TText` singular for a count of 1 (people, orders, items, bills, lines, payments, requests, shifts, tables, days, drops, entries, tokens, returns, discounts, voids, notes, minutes; "are" → "is"); unit `i18n/singular-qa6.test.ts` |
| "×6 ×1" | yes | `itemQty` ("1 × Seekh Kabab ×6"): phone card, alert detail line, alert labels; unit in `labels.test.ts` |
| "Token after sending" on dine-in | yes | `SendDialog`: takeaway only (`send.not_yet_sub_no_token`) |
| "Cash to safe · 0" | yes | My shift: the count only when > 0 |
| "DUPLICATE #" no number | yes | Paid panel: a row with no count is #1 |
| "Discounts (2)" after a replacement | **not found on my screens** | the hub counts discounts per invoice (1); the remaining "Discounts · {count}" is the day report's — lane A |
| "Rules in force since 0001-01-01" | yes | owner billing → "From the start" |
| customer name as typed ("QA Test" → "QA") | **no — spec conflict** | 02b DO-5 / 03c SL-8: first name only, no phone (privacy). Needs a ruling (§4) |
| "Wallet" as customer name | **not reproduced** | no code path writes a method into `customer_name`; autofill off on the takeaway sheet's name / phone boxes (the order screen's had it) |
| cash-in reasons | yes | Petty → Cash in hides the hand-off's spending categories (`categoriesFor`); unit `flows/petty-qa6.test.ts`. A real in / out direction is a settings (01) field |
| clock vs banner times | yes | the shell clock also turns on each minute boundary (was 15 s) |
| styled inputs | yes | `staff-05-desk-qa6.css` zero-specificity base for bare boxes; the phone guard fails on any box in the browser's inset style |
| "All paid this at…", "-na" file name | lane A | not in my list |

## 2. Phone check (390 × 844, en + ur)

`e2e/05-desk-qa6-phone.spec.ts`: the Manager's phone, every route of the shell, size audit (text ≥ 14 px, target ≥ 56
px), Urdu overlap audit, no floating card on the money / manager routes, no bare input. Routes checked (each loads its
own hash, en and ur): `/approve`, `/requests`, `/to-verify`, `/inbox`, `/day-close` (incl. Urdu), `/trail`, `/days`,
`/reports`, `/manager`, `/shift`, `/bills`, `/audit`, `/devices`, `/test-alert`, `/tables`, `/takeaway`, `/orders`.
Found and fixed (`staff-05-qa6-phone.css`): the "Info" family chip 12 px (en + ur), the round stage "Ready 2/2" 13 px,
the classic My shift label 13 px and its box 38 px tall, "Starting cash" in English on the Urdu phone, the audit
header "What" × "Who" and a row title over the avatar. Both languages green.

## 3. Spec text — 05 v1.0.58 (to apply on top of v1.0.57 when A is merged)

```
## Lead rulings 2026-12-02 DESK QA round 6 — screens (lane `lane-05/qa6-screens`) — v1.0.58

⚠️ Changed by v1.0.58 (lead 2026-12-02, DESK QA round 6, `docs/reviews/05-desk-qa6.md` — its "Lead triage" is binding).
On v1.0.57 (lane `lane-05/qa6-money`). Client screens and two additive hub reads. Binding over every older row it names
(QA5-12 "the strip's sheet"/bell sets, QA4-24 "30 s", S2 (1) "every 20 s / every 10 s", QA5-11 (a) for the pick screen,
DO-5 unchanged). **No new error code. No event. No migration.** **Additive fields (R29):** `GET /queries/request-note`
`payment` (a removal only); bill view `ready_at_ms`; customer display `cart.rows`.

| Row | Finding | Rule | Tests |
|---|---|---|---|
| QA6-7 | R6-7 (MAJOR) | Split (button, S key) is a payment start: on a bill with a discount or a void waiting it takes NO hold (no StartPaying), opens no split sheet, freezes no other counter; the reason is on the bill (QA5-8). | e2e 05-desk-qa6-screens |
| QA6-12 | R6-12 (MAJOR) | Removing someone else's payment: the dialog names the payment as it is — "Cash · Rs 500 · taken by Ali. A manager has to say yes; …" (never "a card payment"). The request is in the cashier's waiting list at once, named by its bill ("Token 7 · Remove payment · Sana"). The hub's removal card carries `details.identifier` for every bill kind (token, car, tables). `GET /queries/request-note` adds, for `remove_payment` only, `payment { mode_id, mode_name, mode_kind, wallet, amount_minor, taken_by_name, taken_at }` (+1 statement, 1 – 3). The phone card shows the bill, the payment line ("Cash · taken by Ali at 1:47 PM"), the amount and the note. | e2e; hub desk-qa5-leftovers QA6-12 |
| QA6-17 | R6-17 (MAJOR) | My shift (redrawn and classic) is live: read again on the bill and shift frames (`SHIFT_LIVE_FRAMES`) and every 15 s; typed counts stay. | e2e |
| QA6-19 | R6-19 | ONE number for the desk strip and the top bar's bell: the open manager requests (`MANAGER_REQUEST_KINDS`) the device holds plus those the person may answer, each once, seen or not; a request the hub lists as answered never counts. The bell shows whenever that number is > 0. Requests-to-answer is read every 10 s besides its frames. | e2e; alerts/requests-qa6 |
| QA6-20 | R6-20 | Nothing moves under the finger: the pick screen's question sits in the pay screens' fixed 64 px message slot (the method tiles keep their top when a method is picked); every banner of the bill and of the desk (held round, new check bill, Cash to safe, offline, drawer in use) shows BELOW the bill's actions, never above the desk; a rail row keeps its place (its first sort facts while its group stays; the open row keeps its place even when paying moves it to "asked"). Guard: e2e measures every target before / after a method pick and a banner, 1456 and 1920. | e2e GUARD; desk/model-qa6 |
| QA6-21 | R6-21 | Esc with nothing typed leaves the pay screen from anywhere (a method, the part-cash panel, a split's people, the focus in the search box) and the hold ends; a StartPaying answer that comes after the cashier left releases the hold at once. | e2e |
| QA6-22 | R6-22 | Idle is counted on the page clock (never 1 s ticks): 60 s with no key / tap, or 60 s since this counter's last heartbeat the hub took, closes the pay panel; no heartbeat revives a dropped hold — so a sleeping / background holder never shows a live panel beside another counter's. | e2e (paused page clock) |
| QA6-23 | R6-23 | Search Enter opens the best match across both tabs: an exact name wins wherever it is (the tab shown on a tie), else the tab shown's first, else the other tab's; "n found" counts every listed result (both tabs). | e2e; bestMatch |
| QA6-24 | R6-24 | A refused key empties the code / reference box and drops the rest of that burst (keys < 80 ms apart): no tail; the next keystroke clears "Only letters and digits" and types. Desk card code, wallet reference, fix-code dialog. | e2e |
| QA6-27 | R6-27 | The customer display (cart) shows the hub summary's discount, service charge, tax (per rate) and rounding rows at the method picked (never computed there), and a token's ready time: the bill view's `ready_at_ms` (the token's stored time, 03c RT-2 `tokenReadyOf`; null on dine-in / parking). | e2e; display-qa6 |
| QA6-28 | R6-28 | "· offline" within 10 s: heartbeat every 3 s (one in flight), a frozen counter reads the bill every 2 s, offline after 8 s with no heartbeat (supersedes QA4-24's 20 s / 30 s). | e2e |
| QA6-29 | R6-29 | A round whose lines are all ready or served, or that is billed, shows no ready time (never "Food is late"). A parking Ready card's chip names the car (the card's identifier; a lock view keeps "PARKING"). | Round.test; counter-ready.test |
| QA6-32 | R6-32 | Hub admin in another tab of a counter's browser never signs the counter out (admin sessions are their own kind). The same tab leaving /staff is QD-13 — see the lead's ruling. | e2e |
| QA6-33 | R6-33 | A card code typed and not paid is kept for the page's life per bill: a desk mounted again (hub restart, session re-read) gives it back on that bill's Card with "The code typed before the hub came back is shown — check it, or type the code again." | desk-qa6.test |
| QA6-N | NITs | singular for a count of 1 in `fill` / desk strings; "1 × Name ×6"; "Token after sending" on takeaway only; no "Cash to safe · 0"; DUPLICATE #n always numbered; "From the start" for the built-in rule date; Cash in without spending reasons; the shell clock turns on the minute; bare text boxes styled. | unit tests listed |
| QA6-P | phone check | Every phone route at 390 × 844, en + ur: sizes, Urdu overlaps, no floating card, no bare input. | e2e 05-desk-qa6-phone |

Cross-spec rows (references only, not bumped here): 01d (QA6-19 the strip / bell count; QA6-29 the counter Ready chip),
02b (QA6-29 Round; the SendDialog sentence), 03c (none: DO-5 / SL-8 unchanged pending the ruling below).
```

## 4. Lead rulings 2026-12-02 and what is left

1. **R6-32:** QD-13 stays — no kept sign-in on a shared kiosk tab; hub admin opens in its own tab or window (e2e
   `QA6-32` covers that). The same tab asking for the PIN again is not a bug.
2. **Customer name:** first name only stays (02b DO-5 / 03c SL-8). The QA nit is withdrawn.
3. **"T4+T5 twice on the tablet" and "Wallet as the customer name":** parked; QA7 re-checks with exact steps.
4. **Cash-drop dialog:** lane A's (R6-13: the cashier never sees the drawer amount). Not touched here.
5. **Shared-hub tests:** each test creates and cleans up its own requests / orders — QA6-7, QA6-19 and QA6-12 withdraw
   the requests they raised (by alert id, as the requester), QA6-12 finds its phone card by its alert id, QA5-1 pays
   the bill its "Start a new bill" opened.

Still open:
- **"Discounts (2)" after a replacement** — not on this lane's screens (the hub counts discounts per invoice); if it is
  the day report's "Discounts · {count}", it is lane A's.
- **Cash-in reasons** — fixed on the client by hiding the known spending categories; a real in / out field on petty
  categories is a settings (01) change for later.
- **R6-33 hub restart** — the fix covers a desk remount (unit test) and a network drop (e2e); a page reload asks for
  the PIN (QD-13) and the code goes with it.
- **R6-27 field names** — `displayRows` reads v1.0.54's summary row kinds (discount / service / tax / rounding); to be
  checked against lane A's v1.0.57 at the merge.

## 5. Found while making the lane e2e green (fixed)

- The rail reordered while paying for two more reasons: the hub's row for a key bill can carry only its new bill id
  once payment starts (the desk now pins the row by both ids), and bills with equal times swapped places (the hub
  lists bill and projected rows apart; a pinned test clock gives many equal times) — equal times now keep the order the
  desk first listed them in. While the cashier is on a pay screen no known row moves at all.
- The phone's discount card said "Discount on #181" — now "Token 181" (QA5-18 sweep); the QA6-12 e2e fails on any
  "#n" on the phone.
- The bell shows only for a person who answers requests (it opens "Requests to answer"), with the strip's number; the
  top bar keeps the desk title whole at 1456 px with it (QC-2).
- The waiter tablet's "Yours · 1 min ago" sub-line was 13 px (QA5 size guard): 14 px.
