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
