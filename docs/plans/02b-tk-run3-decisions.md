# 02b-TK — run 3 fix decisions (binding for every run-3 fix task)

Owner-approved 2026-11-25. The eight run-3 reviews (`docs/reviews/*_hostile_run3.md` on the `lane-02b-tk/review-*` branches) found the same few problems in several specs. Each fix task edits **only its own spec** but must apply these decisions **word for word in meaning**, so the specs agree. Where a decision and a review's suggested fix differ, this file wins. Rulings R1–R9 and OR-1–OR-7 (`02b-tk-rulings.md`) still hold.

## D1 — Boost keeps the pickup time (Q-PK-9), and scheduling ignores it

- A boost ("customer is here early") keeps `EngineOrder.pickup_at_ms` and `orders.pickup_at_ms`, and sets `boosted = true`. Nothing clears the pickup.
- **Effective scheduling pickup** = `boosted ? null : pickup_at_ms`. Every planning path uses it: preview, fold, boost, requeue, priority, later additions, the PR-4 pickup floor, the R4 hold (§3.5.8) and the held-slip set. After a boost no path may put the order back on hold.
- The held-slip set = sync groups + eligible immediate groups **only while the effective pickup is non-null**. A boost resolves a drinks-only held slip; an unresolved sync group stays open; no new held-drink warning is scheduled.
- A boost also releases the order's **own unfired held FIFO bookings** and rebooks them at their earliest feasible gap. Other orders' FIFO bookings stay fixed.
- **Readiness stays whole-order, held lines included**, boosted or not. A bag is never "Ready" while one of its lines (a drink, say) is still to make. Pass and counter show Ready only when every live line of the order is done.
- PK-1's numeric guarantee ("placements differ by at most the gap") is deleted; the gap and stored-promise rule stay. Add the boundary case to 03a test 180.
- Tests that say otherwise are rewritten: 03a 186 and 191, 03b 74 and 110, 02b 67, and Foundation v1.18 §4.7 (the boost paragraph). Engine state version v6 and replay rules still hold.

## D2 — Unpaid hand-over approval covers one order and one amount (owner: A)

- An approval of `RequestUnpaidHandover` covers **only the named order**, never sibling orders of the same token (an "add items" order needs its own approval).
- It covers **only the due at approval time** (store the approved amount). The effective approval ends when the bill closes or reopens, or when the order's due rises above the approved amount before hand-over. Then a fresh approval is needed. The original event stays for replay and audit; only the projection's effective approval clears.
- The hand-over check reads the due **fresh in the same transaction** and the actor's permissions at command time, never a cached value.

## D3 — The "due" formula

- **Due of an order / bill = Σ over its open splits of that split's balance** (the split's total − that split's net payments, the existing `balance_minor`). Closed splits contribute 0. Never "open total − bill-wide payments".
- Test: two Rs 500 splits, the first paid and closed, the second untouched → due Rs 500 (05 #60e). Also partial payment: one Rs 1,000 split with Rs 600 paid → due Rs 400.
- The check-bill paper and result show the **gross total** and the **remaining payable** as two separate fields.

## D4 — 05c is out of the pilot

- Nothing in the pilot depends on 05c: not its approval, its build, `when_none`, the `payment_*` alert kinds or `manage-payment-providers`. 01d defines a **pilot slice** that is approvable and buildable without 05c; the parked parts are moved to a "Parked with 05c" section, out of the version's acceptance and build lists.
- Specs that depend on 01d (02b TK-12, 01b B-5) depend on that pilot slice. 02b's migration note drops any 05c slot.

## D5 — Event versions for widened enums (D46)

- Adding `hand-over-unpaid` to the persisted permission enum carried by `AlertRaised` (and any other persisted enum a fix widens) is a **new event version with an identity upcaster**, registered in the event registry, with a replay test of the old version. 01b, 01d and 02b state the same version.
- Any new event (`CartCheckBillPrinted`, a point re-route event) is registered; a billing-audience event with no live recipient is registered with an always-false predicate and listed in 05 #91b.

## D6 — Migration numbers

- No reserved numbers. A migration takes the **next free contiguous number on `module-02b-tk` when its PR merges** (the runners refuse gaps). Today: cloud last 0021 → next 0022; hub last 0027 → next 0028. Specs name migrations `NNNN_<name>.sql`. Remove every `0130`–`0133`-style reservation.

## D7 — Archiving a Pass point re-routes its work (owner: B)

- A Pass point may be archived at any time. At archive, its **outstanding and returned lines move** to the point the normal routing would pick now among active points (order type, most specific wins, then fallback), in the same transaction, as a replay-safe event.
- The receiving Pass shows those lines marked "moved from <old point>".
- If no active point would receive them, the archive is refused with a validation error (an existing Foundation §6.2 code, unless none fits) telling the admin to activate another point first.
- Archive and routing edits bump the optimistic-lock version, and connected Pass screens learn the new routing (refetch) without a reconnect.

## D8 — Multi-point bag and the counter alert

- When a bag becomes incomplete again (undo, return or remake at any point), its counter "ready" alert closes and the R8 amber clock stops; both start again only when the **whole** order is ready. The amber clock never starts on a partial bag.

## D9 — Check bill before Send (cart / Due)

- One wire contract in 02b and 05: `PrintCartCheckBill { draft: { …, adds_to_order_id? }, printer_id? }`.
- An addition (`adds_to_order_id` set) uses the same guards as Send (type, business date, not cancelled; 404 unknown, 422 `CONFIG_REFERENCE_INVALID` with field `adds_to_order_id`) and applies `billAccess` to the referenced order. A plain draft stays scope-free.
- Effects on success: one print job, one `CartCheckBillPrinted` event (D5), one audit row. SQL budgets: copy 05's bounds into 02b TK-15 (routed ≤ 5, explicit printer ≤ 4, no route ≤ 2, addition + ≤ 5).

## How each fix task works

- Fix every BLOCKER and MAJOR of your spec's run-3 review, and the MINORs that are one-line wording fixes. Where a finding asks a change in another spec, write only your side and list the other side under "Needs in other specs" in your report.
- Keep the version number. Add a "Hostile run 3 fixes" table like the run-2 one: finding id → what changed → §. Mark each edit "⚠️ Changed by run 3 (<finding id>)".
- Do not edit code, plans or other specs. Do not run tests.

## QA round 1 rulings (owner, 2026-11-28 02:38 PKT, "Haan")

Binding. From the Chrome QA report and the design audit of 28 Nov 2026. Each lane writes its spec side with a version bump citing "owner 2026-11-28".

| # | Ruling | Spec to change |
|---|---|---|
| Q1 | **Split rounding (BUG-1):** a split bill is rounded once; equal shares in whole rounding steps, the last split takes the remainder; Σ splits = the bill at every class. An unrounded class may show a ±0.0n rounding line on one split. | 05 v1.0.36 (done, PR #553) |
| Q2 | **Pickup promise (BUG-5):** the kitchen targets pickup − padding, so the shown promise = the pickup time when the kitchen can make it (`T_L = max(pickup − padding, land)`, promise = `T_L + padding`). When it can't, the cart says so before sending ("Kitchen can make it by X, not Y"); the order keeps the asked pickup (PQ-1). | 03a PK-2, test 178; 02b |
| Q3 | **Cart time refresh (BUG-6):** the cart's ready-time preview re-asks on the kitchen-load events the menu tiles use, plus every 30 s while the cart has items. | 02b §8 |
| Q4 | **One clock in the cart (BUG-7):** part rows, line badge and "All ready by" all show the customer time (kitchen + padding). | 02b (tests 41, 57) |
| Q5 | **KDS late (BUG-25):** a line is late only after its engine-planned ready time, zero-cook lines included. | 03b §3.3 |
| Q6 | **Pass bag = token (BUG-8):** one Pass card per takeaway token; actions apply to all its orders. Parking stays per order. | 03b v1.0.17 (done, PR #554) |
| Q7 | **Customer is here:** the default Cashier role gets `boost-order`. | 01b |
| Q8 | **Idle sign-out:** any user input (tap, key) on the device counts as activity for the idle timer; passive watching does not. | HPA / 01b idle rules |
| Q9 | **Shared bill request:** when several orders share one open bill, one unpaid-handover request covers that bill's whole due and all its orders (Approval A reads "one bill, one amount"). | 02b / 01d request |
| Q10 | **Manager card:** the request shows "(addition)" for an addition order and, when closed, the reason. 01d §6.8 "find a manager" wording fixed for one-step requests. | 01d, 02b |
| Q11 | **Cook:** the Takeaway tab is hidden for roles without `take-order`. | 02b §8 |
| Q12 | **Food photos:** menu tiles use a category colour + icon placeholder for the pilot; real photos after the pilot (needs a menu photo field). | 02b §8 (client) |

## QA round 2 rulings — lane r2-kiosk (owner, 2026-11-28 "QA-R2", build bc0854f8)

Recorded in 02b v1.0.30 rows QK-1 – QK-10, 05 v1.0.38 QB-1, 01a v2.12 QS-1 – QS-3, 01b v1.14 QR-1.

| Bug | Ruling (short) | Spec |
|---|---|---|
| BUG-5 | Never show masked contact to a user who may see it; missing → re-read; session ended → "You were signed out" | 02b QK-1 |
| BUG-15 | Kiosk layout works from 1366 px (and the 1280 tablet) | 02b QK-2 |
| BUG-16 | Urdu chips / lock text; person-menu language switch, per device | 02b QK-3 |
| BUG-17 | A past pickup: "That time has passed"; the cart keeps its times | 02b QK-4 |
| BUG-21 | "/" focuses item search from anywhere on the order screen | 02b QK-5 |
| BUG-23 | Rail header counts what it lists; Cash desk "Open" minutes not reset by a check bill | 02b QK-6, 05 QB-1 |
| BUG-24 | Bidi isolation of names; 40-char counter; "Max 99" | 02b QK-7 |
| BUG-26 | One sign-in summary toast | 02b QK-8 |
| BUG-8 | Points page tie / gap / same-position warnings | 01a QS-1 |
| BUG-19 / BUG-22 | No autofill in staff search / New PIN; hub admin PIN pad keys | 01b QR-1, 01a QS-3 |
| UX | Open shift returns; no text selection on button double-click; owner app remembers the branch | 02b QK-9, QK-10; 01a QS-2 |

## QA round 2–3 rulings (owner, 2026-11-28)

| # | Ruling | Spec |
|---|---|---|
| R2-1 | Every payment carries the due the cashier saw; if the bill changed, the hub refuses (`BILL_DUE_CHANGED`) and the panel shows the new amount. | 05 v1.0.37 |
| R2-2 | A queued order is never dropped; refused for a closed day → waits visibly, sends when a day opens. | 02b v1.0.28 |
| R3-1 | …including across a page reload (auto-send after sign-in); the kiosk boots from a local cache when the hub is unreachable and says the orders are safe. | lane r3-offline |
| QM-3 | A handed-over-unpaid order is listed and carried at every close until paid, even a second close on the same date — replaces part of R-86 (05 v1.0.25). Confirmed 2026-11-28 22:16 PKT. | 05 v1.0.39 |

## QA round 3 rulings — lane r3-ui (owner, 2026-11-28 "QA-R3", build 97d5e267)

Recorded in 02b v1.0.33 rows QR3-1 – QR3-7, 03b v1.0.21 P3-1 – P3-3, 01d v1.3.10, 05a v1.0.8.

| Bug | Ruling (short) | Spec |
|---|---|---|
| BUG-5 | The Pass shows a boosted bag's "Ready ~{new}" with the promise struck, on every filter (BR-1) | 03b P3-1, 02b QR3-1 |
| BUG-4 | Manager tools → Devices in the staff look; sized icons; the list scrolls | 05a v1.0.8 |
| BUG-7 / BUG-8 | Nothing clipped on the takeaway screen at 1280–1920; pickup chips whole ("+" kept in Urdu); leftover English → Urdu | 02b QR3-3 |
| BUG-21 / BUG-24 | "/" in the phone field focuses item search; "Max 99" for any quantity over 99 | 02b QR3-4 |
| UX | Running late banner: token, items, how late, never over search / categories; invalid pickup text; 5th wrong PIN locks at once; typed cart quantity | 02b QR3-5 |
| UX | Takeaway bag Hand over: small icon, off until the bag is ready; KDS Done double tap within 3 s counts | 03b P3-2, P3-3 |
| UX | Manager phone: banners in the page flow, never over Close shift / row actions | 01d v1.3.10 |

## QA round 4 rulings (owner 2026-11-29 "QA-R4", lane r4-polish)

Recorded in 02b v1.0.34 rows QR4-1 – QR4-9, 03b v1.0.22 P4-1 – P4-6, 01b v1.15 R4-1 – R4-2, 01d v1.3.11. Changelog "owner 2026-11-29 QA-R4".

| # | Ruling (short) | Spec |
|---|---|---|
| R4-1 | A Pass person is never signed out by idle while the Pass has an open bag (waiting, cooking or ready, not handed); with none, the Pass role's idle time (default 30 min, owner can change it) counts from the last bag. Hub-side hold (every idle check + the sweeper); the client lock follows. Cloud 0025 moves 5-minute default Pass roles to 30 min. | 01b v1.15 §6.3a, §6.15; 03b v1.0.22 §3.4a P4-1 |
| A-1 | Test hygiene: the e2e drivers' JSON files are written whole (temp file + rename) and read only when whole (retry on partial JSON). | test only |
| A-2 | Test hygiene: kiosk and tablet-landscape in one Playwright run — the kitchen pull helpers clear the Dessert station (finish its leftover Now lines) before they pull, so lines of one project never block the other's pull. | test only |
| BUG-1 | A day close's cancel of an open unpaid hand-over request applies live on the Pass and the counter (`BusinessDayClosed`, the request's `alert_closed`). | 02b QR4-1, 03b P4-4 |
| BUG-2 | A line's quantity is 1–99 everywhere (tile merge, "Nn", +, typed box, sheets, add-to-token); over → 99 and "Max 99" by the line for 3 s. | 02b QR4-2 |
| BUG-3 | Urdu: the top-bar screen tabs follow the language. | 02b QR4-3 |
| UX-6 | KDS "Done already?": pointer-up taps, a second tap within 3 s confirms (also after the answer); the load notice only when another card changed. | 03b P4-2 |
| UX-7 | Give me more: a boosted order's line in Next is always pullable, first. | 03b P4-3 (03a `pullEarly` side to record) |
| UX-8 | Running late: items grouped "4× Naan"; one banner visible + "n more"; never over the takeaway tiles or the Switch user name tiles. | 02b QR4-7, 01d v1.3.11 |
| UX-9 | Manager phone: toasts in the page flow, never over "Close this shift" / "Carry over N". | 01d v1.3.11 |
| UX-10 | A Due Ready tile shows the name (as a paid tile does) and the amount; a lone tablet Ready tile ≤ 260 px wide. | 02b QR4-4 |
| UX-11 | The queued "Takeaway sent · N" card hides after 8 s and sits where the takeaway toast sits (never over Send). | 02b QR4-5 |
| UX-12 | Close-day not-paid rows: name (masked without `view-customer-contact`), Due / Udhaar, "from {date}" for a carried bill. | 02b QR4-6 (05 §8 side to record) |
| UX-13 | The owner app opens on the remembered branch when it is still valid (no "Which branch?"). | 01b v1.15 R4-2 (01a QS-2 side) |
| B12 | Cash desk: a keyboard Send (F8 / F9) clears and leaves the item search, so the next "/" focuses it; five keyboard orders in a row → five tokens. | 02b QR4-10 |

## Cash desk QA rulings (2026-11-29)

Owner rulings "owner 2026-11-29 DESK-QA" on the Chrome QA of the cash desk (build `ba2bced9`), lane `lane-05/desk-guard`. Rules and logic are hub-enforced; the client gets only the minimal UI to show the new states (the cash desk is redesigned later). Recorded in 05 v1.0.40 rows DG-1 – DG-16, 02b v1.0.35 DO-1 – DO-3, 01d v1.3.12 DN-1 – DN-3, 01b v1.16 DB-1 – DB-3.

| # | Ruling | Spec |
|---|---|---|
| D-1 | **Advances (strict):** no advance to yourself (recipient ≠ the person recording); every advance **and** every settle / spent / write-off needs manager approval (01d request, answered on the manager's own device); a per-person daily advance cap (branch setting, default Rs 5,000 total per recipient per business day, counting all entries — not per entry). | 05 DG-1 – DG-4, 01d DN-1, 01b DB-1 |
| D-2 | **Remove payment** needs manager approval, except a cash payment the same person added on a bill that is not yet closed, within the last 2 minutes (an undo). Card / other methods and anything on a closed or reopened bill always need approval. | 05 DG-5, 01b DB-2 |
| D-3 | **No shift, no money:** a payment is accepted only into the drawer / shift of the person taking it; a user with no open shift is refused everywhere (kiosk, tablet, :3007), never booked into someone else's shift. Handover records WHO takes over; after handover the receiver's payments go to the receiver. | 05 DG-6, DG-7, 02b DO-2, 01b DB-3 |

| Bug | Ruling (short) | Spec |
|---|---|---|
| B1 (BLOCKER) | Self-advance, double record, settle / spent — all without approval → D-1 | 05 DG-1 – DG-4 |
| B2 (BLOCKER) | Arif (no shift) took Rs 40 cash on #6 into Usman's shift, also on :3007 → D-3 | 05 DG-6 |
| B3 | Cash on G2 and card on reopened #9 removed instantly → D-2 | 05 DG-5 |
| B4 / B5 | Cash given far above due → confirm (change > Rs 5,000, the largest note); fields reset after Remove payment | 05 DG-8, DG-9 |
| B6 | Split by items: no phantom rows, true line count, only unpaid units splittable | 05 DG-10 |
| B7 | One open / approved discount request per bill; the form shows "Approved ✓" | 05 DG-11 |
| B8 | Phone saved on every cart send path (F9); search by last 4, local and +92 forms; phone icon | 02b DO-1 |
| B10 | X "Open now" from the one open-bills source | 05 DG-12 |
| B15 / B16 | Count and close asks to confirm; a handover shortage goes for sign-off like a close shortage | 05 DG-13, DG-7 |
| B22 / B23 | Request cards: reason label, bill total and %, bill / token number; "Escalated" only after the escalation time | 05 DG-14, 01d DN-2 |

## Cash desk build rulings (2026-11-29)

Owner rulings "owner 2026-11-29 DESK-BUILD" for the cash-desk **backend** build (lane `lane-05/desk-build`, on `lane-05/desk-guard` @ `25db0cd4`). Design hand-off `docs/design/handoff/05-desk` on `origin/lane-05-desk/design` @ `99a7d32f` (`CHANGES.md` §0b, `GAPS.md` G-30 – G-38, `slips/`). Hub, events, domain, API contracts, client api / contract layer, printing and owner-app data fields only; staff screens are built after the owner approves the frames.

| # | Ruling | Spec |
|---|---|---|
| R1 | **Payment methods (pilot):** Cash; Card (counter machine, reference required); Easypaisa; JazzCash; Bank transfer / Raast — all manual with a required reference. Each non-cash method can carry a static QR image uploaded by the owner (owner app → payment methods); when the cashier picks that method the QR is on the customer display (big) and the cashier screen (small). Replaces "Raast parked" for manual static QR only; Paymob SoftPOS and integrated Raast stay parked. | 05 DB-1, 01a BD-1 / BD-2, 05a CD-1 / CD-2 |
| R2 | **To verify:** every Easypaisa / JazzCash / bank / Raast payment lands in "to verify" (reference, amount, who, when); a manager ticks each verified or flags it; shift close / day close show unverified ones. Without R2, R1 must not ship. | 05 DB-4 |
| R3 | **Card settlement:** once a day per card machine at day close — POS card total vs the machine's settlement total typed by the manager; difference flagged. | 05 DB-5, 01a BD-3 |
| R4 | **Service charge:** optional; the cashier adds / removes it with one tap on a dine-in bill (no approval), always logged with who. | 05 DB-6 |
| R5 | **Discounts:** cashier allowance zero — every discount needs a manager; preset reasons kept; the manager's card shows bill total, discount amount and % (alert schema version bump). | 05 DB-7, 01d DN-4 |
| R6 | No tips feature. Every bill prints (no "receipt chahiye?"). | 05 DB-8 |
| R7 | **Cash drop to safe:** petty kind `drop` on the cashier's own shift, counted in expected drawer; branch drawer limit (default Rs 100,000) → "Cash drop karein" prompt flag, no amount shown. | 05 DB-9 |
| R8 | **Shift close blind count by notes** (5000, 1000, 500, 100, 50, 20, 10, coins) before the expected amount; difference after submit; sign-off rules unchanged. | 05 DB-10 |
| R9 | **Paid-today list + search** (bill no., invoice no., table, token, customer name, phone last 4 / 0300… / +92…, plate, amount); reprint / reopen / refund start from it; reprints counted, printed `DUPLICATE #n`, logged with who. | 05 DB-11, DB-16 |
| R10 | **Refund / void from a closed bill** — void an item / the whole bill or refund part, with manager approval, producing a credit note; the bill returns to a correct state. Follow 04 / 05; extend only where missing. | 05 DB-12 |
| R11 | **Bill-request queue:** tablet "Bill" → top of the desk queue with the time asked; pre-checked (totals, tax, fiscal readiness); open bills returns requested-at, sorted waiting longest first. | 05 DB-13, 02a BR-1 |
| R12 | **Scan-to-open:** token slips and check bills carry a short bill code as QR; an endpoint resolves a scanned code (USB scanner types code + Enter). | 05 DB-14, 03c SL-6 / SL-7 |
| R13 | **Money trail flags:** discount / void / reopen / remove-payment after the bill was printed, many reopens by one person in a day, large "cash given" overrides — computed and listed. | 05 DB-15 |
| R14 | **Slips:** text-mode ESC/POS per the golden renders (exact); top feed fixed (+ printer top-margin note), `TAKEA"AY` glyph bug (code page), whole rupees, Cash given / Change, PRA invoice + QR, restaurant details from receipt settings, kitchen inverse order-type bar + double-size items + ready-by, token huge number. | 05 DB-17, 03c SL-1 – SL-9 |
| R2-1 | Payment buttons are 3: Cash · Card · QR / wallet; inside QR / wallet the app is picked; the customer display shows that app's QR; reference required; goes to To verify. | 05 DB-1, DB-4, 05a CD-1 |
| R2-2 | Service charge one tap = R4; retires the `remove_service_charge` approval (05 R-58 – R-61). | 05 DB-6 |
| R2-3 | Return / refund from a closed bill (lines or whole bill) with ONE manager approval = R10; reopen only for "the bill itself was wrong". | 05 DB-12 |
| R2-4 | Remove payment = DG-5 as built; the UI shows the own-cash undo as a countdown. | 05 DB-19 |
| R2-5 | Phone masked everywhere on the desk (•••• 8812); the full number never goes to the desk. | 05 DB-11, 02b DO-4 |
| R2-6 | No tips; "take Rs 24 more" only rounds change (a bigger tendered). | 05 DB-8 |
| R2-7 | Petty out / in limit = one setting `petty_cash_limit_minor`. | 05 DB-20 |
| R2-8 | Advances = DG-1 – DG-4 as built; the UI needs the G-37 read. | 05 DB-18 |
| R2-9 | The token slip never prints the customer's phone — restaurant phone only. | 03c SL-7, 02b DO-5 |
| R2-10 | Card approval code exactly 6 characters, A–Z 0–9. | 05 DB-3 |
| R2-11 | Tax per payment method is an owner setting, never hard-coded (TAX RULE). | 05 DB-2, 01a BD-1 |
| R2-12 | Cash drop with manager confirm — kept as drawn. | 05 DB-9 |
| R2-13 | Rider settlement / delivery is LATER — not in this lane. | 05 DB-21 |
| TAX RULE | Rate per payment mode (`tax_rate_bp` on the mode); the hub computes every total; the bill view returns `totals_by_mode[]`; invoices carry the method's rate; a mixed payment is taxed pro rata per part; a mode with no rate cannot take payment (`409 PAYMENT_MODE_TAX_NOT_SET`). Pilot: Cash 16 %, Card 5 %, wallets 5 % until the accountant confirms. | 05 DB-2 |
| REFUND RULE | A return on a card / wallet bill is refunded in the same method (payment out, reference required); a cash bill gets cash back; every refund is a money-trail row. | 05 DB-12, DB-15 |

**Lead decisions taken while writing the rows (owner may overrule):**

- **DB-2 rate scope:** the mode's rate replaces the rate of the **first tax of every taxed profile**; a profile whose rate row for that class is 0 stays exempt; compound taxes (seq ≥ 2, none in Pakistan) keep their rows. One rate per method, as ruled.
- **DB-2 pro rata:** a "paid fraction" model — each payment pays `amount / T(its rate)` of the split; dues per method are the unpaid fraction of that method's total; at close the bases are apportioned over the methods by fraction and each part is taxed at its own rate. A single-method bill gives exactly today's numbers.
- **DB-4 / DB-5:** unverified payments and missing / differing card settlements are **shown, not blocking** shift or day close (the rulings say "shows" / "flagged"). Automatic reopen on "Not received" (G-23) is Later.
- **DB-6:** the old `RemoveServiceCharge` / `ApplyServiceCharge` commands stay as aliases of the new one-tap rule; dine-in bills start with the charge **off** unless the branch sets `service_charge_default: 'on_dine_in'`.
- **DB-12:** the return is two steps — the approval issues the credit note; the cashier then records the money given back (`RecordReturnRefund`) from their own shift, so a card / wallet reversal can carry its reference. The bill stays CLOSED.
- **DB-14:** the bill code is derived from the seating / root-order id (no new table): `POSB:S…` / `POSB:K…`.
- **DB-15:** flag thresholds are constants for now (3 reopens, 10× tender, the DG-8 largest note).

**Lead answers to the build decisions (2026-11-29, binding; 05 v1.0.41 DB-25 – DB-31):**

1. Reopen after a return: returned units stay out — shown struck, not billable, not voidable; a reopen never brings them back (DB-25).
2. Two digital methods with different rates: the invoice-tax projection is keyed per payment mode; migration 0033 (DB-26).
3. The tax rate is frozen on each payment; a rate change affects only later payments (DB-27).
4. Unverified wallet payments warn, never block, carry to the next day. Card settlement IS a day-close blocker for every active machine; a difference needs a reason, not zero. "Not received" raises the reopen request with reason `payment_not_received` (DB-28).
5. Golden rule "date and time when they fit" confirmed; goldens fixed on `origin/lane-05-desk/design` @ `9dc3139d` (DB-29).
6. `VALIDATION_FAILED` is 400; the cash drop is its own event `PettyCashDropped` (DB-30).

**Lead rulings on the integration decisions (2026-11-29 12:25; 05 v1.0.41 DB-32 – DB-36, 01d v1.3.13 DN-6):**

1. Golden 58 mm: the rule is right; the generator is fixed at `682b8b74`; all 30 goldens match exactly (DB-32).
2. Reopen after a rate change: taken payments keep their frozen rate; new payments after the reopen use the current rate (DB-33).
3. Refund rate: a refund takes the ORIGINAL payment's frozen rate, never today's; split over several payments, each one's own rate (DB-34).
4. Invoice-tax key with `rate_bp`: accepted (DB-35).
5. Settlement blocker only for branches with an active card method: accepted (DB-35).
6. Optional `holders` flag in `alerts.raise`: accepted, with its 01d row and an alerts-suite test (DB-36, 01d DN-6).

Spec fold (lead, same date): 01b v1.17 = v1.16 + v1.15 QA-R4; 01d v1.3.13 = v1.3.12 + v1.3.11 QA-R4 + DN-4 – DN-6; 02b v1.0.36 = v1.0.35 + v1.0.34 QA-R4 + DO-4, DO-5.

**Lead rulings on DESK-BUILD fix 2 (2026-11-29; 05 v1.0.44 DB-40, DB-41; lane `lane-05/desk-build-fix2`):**

1. A waiting void does not lower the total (DB-41): the open-bills row and the bill are the same number while a void waits. The order is **void requested → approved → money paid back → close** (`AddPayment` `out` writes `BillClosedEmpty`, no request `alert_id`). This **supersedes 05 H7-3 (v0.6.1) and test #44k's old "natural order"** (pay back before the approval).
2. The merged-table identifier keeps the spaces, "T4 + T5" (DB-40): it matches the slips (03c SL-8 "TABLE 4 + 5") and the kitchen bar.

**DESK QA round 1 — lead + owner rulings (2026-11-29; 05 v1.0.47, 01d v1.3.15 DN-8; lane `lane-05/desk-qa1-fix`; report `docs/reviews/05-desk-qa1.md`):**

- **R-Q1.** Every payment method's total is rounded to whole rupees with the bill's frozen rounding rule, like cash. No paisa in any total, any due, the card / wallet amount sent, the settlement or the report. (F2, F53, F11)
- **R-Q2.** Service charge: adding it stays one tap. REMOVING it after the check bill was printed needs a manager (the `remove_service_charge` request comes back for that case only). (F15)
- **R-Q3.** A wallet reference can't repeat for the same mode on the same business day: `409 PAYMENT_REFERENCE_DUPLICATE`. (F26)
- **R-Q4.** "Not received" asks to confirm with a reason, writes a money-trail row, and the bill goes back to To pay; the wallet amount leaves every total. (F27, F28, F33, F48)
- **R-Q5.** Nobody approves a request where they are the requester OR the recipient (advance, settle, any money to a person). Hub-enforced, 01d (v1.3.15 DN-8). (F30)

**DESK QA round 2 — lead rulings (2026-11-30; 05 v1.0.48, 01d v1.3.16 DN-9; lane `lane-05/desk-qa2-fix`; report `docs/reviews/05-desk-qa2.md`):**

- **R2-Q1 (R2-1, R2-12, R2-3).** One bill, one card machine, hub-enforced. While a bill has card_on_machine, any payment on it from another device → `409 CARD_ON_MACHINE { device_name, since }`; the desk shows "This bill is on Counter 2's card machine since 2:50" and blocks Paid. The open-bills row carries card_on_machine (the tag survives reloads and shows on every counter, with the card price). The machine lock ends when the bill closes, when its card payment is added, or on CancelCardPayment; a manager can release a stuck machine; the picker comes back. "Yes, it was charged" on a bill already paid or closed never fails silently: the card payment is recorded as money in and an urgent manager alert "Card charged on a paid bill: refund Rs X" is raised. A Paid press that does nothing is a bug everywhere.
- **R2-Q2 (R2-2, R2-7).** Returns: the amount shown before asking, on the manager card and on the give-back is the same number, from the hub's one computation. A mixed bill refunds by its original modes (DB-12 apportion). The give-back asks each non-cash refund's reference in a real field; Enter / Esc work. Today so far doesn't move until the refund is recorded.
- **R2-Q3 (R2-5).** Wallet references are normalised before the duplicate check: upper-case, separators and spaces removed (tx-10007 = TX10007).
- **R2-Q4 (R2-10).** The "Is that right?" confirm fires whenever change > the largest note (Rs 5,000), on every path including typed amounts (DG-8 / F3 regression).

## DESK QA round 2 follow-up (owner 2026-11-30, after #585; 05 v1.0.49 QC-1 – QC-5)

- QC-1 (R2-15): a part-paid bill shows what is left per method, labelled ("Left: Rs 5,100 cash or Rs 6,079 card"); never a bare sum.
- QC-2 (R2-29): money staying LTR in Urdu is the rule. The bugs were the title under "Customer screen" and the clipped last rail row; fixed en + ur at 1456 and 1920 px.
- QC-3: Manager tools → Card machines → Release on a locked machine (bill, device, who, since); the hub's existing release; a `card_machine_released` trail row with who.
- QC-4: "Send now" stays the Paid choice only; a standalone "Send to kitchen" waits for the dine-in redesign.
- QC-5: every check bill print (desk, tablet auto-print, reprint) is recorded with its total, so the QB-14 "total changed" banner sees it; the tablet path is tested.

## DESK simplify + QA round 3 (owner 2026-11-30; 05 v1.0.50, lane lane-05/desk-qa3-fix)

Principle (owner): "This is a generic POS. Remove anything that only solved one restaurant's problem, or that costs more complexity than it saves." The owner's FINAL instructions replace every earlier message about QA round 3, R3-Q1, card machines, the hold and service charge.

- **S1 Card machines are not a product concept.** Removed: card-machine entity / config, picker, device default, StartCardPayment / CancelCardPayment / card_on_machine / CARD_ON_MACHINE / CARD_LOCK_LOST, Release + its trail kind, "Was the card charged?", "card charged on a paid bill" + its refund request, refunds_open, per-machine settlement. A card is a payment method like a wallet (several, named by bank, e.g. "Card · HBL"); its reference rule and tax rate are settings of the method. Day-close card check: branch setting "check card totals at day close" (default ON), one typed total per card method, a difference needs a reason, blocks close until typed, saves on blur / Tab + Save button (R3-10). Card → code → Paid.
- **S2 One bill, one counter (bill hold).** StartPaying when a cashier starts paying (Cash / Card / QR, split / mixed); viewing never holds. Ends on Paid / close, cancel / leaving, sign-out, or 60 s without heartbeat. Others see it frozen: "Counter 1 (Sana) is taking payment · 0:42" + "I'll take it" (confirm "… If they already charged a card on the machine, ask them first."); the old device freezes live: "Taken over by Ali at 10:21. Don't take money for this bill."; trail row. The hub enforces it: 409 BILL_HELD_ELSEWHERE { device_name, staff_name, since } on AddPayment / CloseSplit / set-splits / discount / remove-payment from a non-holder. A race: first wins; second "Sana paid this at 10:14 PM. If you charged a card, void it on the machine now." Paid / changed bills update every open panel live (R3-5, R3-22, R3-30). The customer display follows the holder (R3-26).
- **S3 No 2-minute undo.** Timer, undo_until, countdown removed. While a bill is open its holder may remove their own part payment with one tap (trail row); anyone else's / a closed bill → manager request / reopen as today. Replaces R3-2.
- **S4** Round-the-change helper removed.
- **S5 Not received never reopens a bill.** Marks the wallet payment not_received and books a shortage on the shift that took it (shift close "Wallet not received Rs 1,680", day report, counted in the cash-difference sign-off). The bill stays closed; Bills paid / average unchanged; one trail row. Auto reopen request, payment_not_received reopen reason and its count logic removed.
- **S6 Unsent items.** The Send now / Void / Pack choice and unsent_items refusals removed. Paid on a dine-in / parking bill fires every unsent line at once; its ticket says "PAID". Paid-first unchanged; a void stays the normal void before payment.
- **S7 Service charge (final).** One branch setting "service charge": ON → the hub applies it to every bill at the branch's rate; OFF → no bill gets it; no per-order-type rule. The cashier can never add or remove it. Removing it from one bill is a manager request like a discount (reason, approved on the manager's own device, that bill only, trail row with who asked / approved / amount). Changing the setting affects bills opened after the change; open bills keep theirs. One-tap add / remove, the after-print special case and its flags removed.
- **S8 Returns.** Money always back as cash from the holder's drawer; the credit note mirrors the original invoice's tax by method (DB-12 recompute unchanged). Per-mode refund apportion and non-cash refund references removed. One hub figure everywhere (R3-12, R3-37).
- **S9 Check bill.** Scan-time "total changed" comparison removed. Kept: after any change to a bill whose check bill was printed, "Print the new check bill" until reprinted; never on a paid bill or after a split part (R3-23).
- QA round 3 fixes still needed: R3-3, R3-4 (petty per shift total + trail rows), R3-7, R3-9 / F10, R3-11 / F45 (no Z / X), cash drop always reachable, regressions F17 / R2-13, F24 / R2-24, F32, F39 / R3-14, F43, F49 / F50 / R3-28, R2-15, R2-17 (R2-20 superseded by S7), minors R3-13, R3-15 – R3-17, R3-19 – R3-21, R3-24, R3-25, R3-29, R3-31 – R3-33, R3-35 – R3-37; R3-18 kept (cross-app references allowed).
- Superseded by S1 – S9 (each covered by the new rule's test): R3-1, R3-2, R3-6, R3-8, R3-10, R3-22, R3-26, R3-27, R3-30, R3-34, R3-37, R2-1, R2-3, R2-12, R2-20, R2-34, F13, F15, F16, F27, F33, F40, F53.
- R3-35 (lead, within the owner's "within the session rules"): the phone keeps its staff session in sessionStorage (tab-scoped), phones only, verified with the hub on boot (the admin pages' M79 rule).

## (superseded by the section above) DESK QA round 3 (lead 2026-11-30; 05 v1.0.50, lane lane-05/desk-qa3-fix)

- **R3-Q1 (R3-1, R3-6, R3-8).** Release can never cause a double charge: confirm + reason (counter dead / customer left / wrong machine / other) + trail row; the holding counter is told live ("Released by Imran at 10:21. Don't charge this card.") and its Paid refused; a card code for a bill no longer locked to this device → 409 CARD_LOCK_LOST, never recorded on its own; "card charged on a paid bill" only after the explicit "Yes, the card was charged" (urgent refund request); a busy machine is refused (409 CARD_MACHINE_BUSY), shown busy in the picker, the default never switches silently; open customer refunds block day close (409 DAY_CLOSE_BLOCKED refunds_open) with Refund / Mark refunded on the checklist.
- **R3-Q2 (R3-4).** The petty limit counts the cashier's shift total of unapproved cash out, not each entry (5,000 + 5,000 → the second asks); every petty entry is a trail row.
- **R3-Q3 (R3-5, R3-22, R3-30).** Paid elsewhere closes the open pay panel live ("Sana paid this at 10:14 PM", no Paid / change); changed → "The bill changed: Rs 1,810 → Rs 2,564" and amounts refresh; Esc stops the next-bill auto-open; a paid bill never shows a pay panel.
- **R3-Q4.** Cash to safe is always reachable (dock + My shift), CashDropSheet frame, manager confirm stays.
- **R3-Q5 (R3-11, F45).** No "Z" / "X" anywhere: "Day report no. 1" / "DR-0001"; "Today so far".
- R3-18: cross-app wallet references stay allowed (dedupe per app). R3-34: a service-charge change after a printed check bill is flagged "after bill printed" whatever the approval path (the flag is about paper).

## DESK QA3 follow-up (owner 2026-12-01; 05 v1.0.51, lane lane-05/desk-qa3-fix2)

- **R3-16 (QE-1).** On the cashier desk the alert cards never float over content: a one-line strip at the top of the rail ("2 requests · Open") opens the cards in a sheet; urgent ones make the strip red; nothing else moves. Manager tools and the phone keep their current stack.
- **QE-2.** The "advances capped per day" e2e gives each project its own recipients so a local run of both projects passes; the assertions are unchanged.
