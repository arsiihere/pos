# 05 DESK QA round 7 — screens lane (`lane-05/qa7-screens`) report

Lane B of `docs/reviews/05-desk-qa7.md` (rulings and process binding). Lane A owns money, sign-offs, phone card
texts, cash drops, Day 2 and the golden-day file; this lane touched none of them.

- **02b v1.0.41** is written (`docs/specs/02b_Ordering_Spec_v1.0.41.md`, README row updated).
- **05 v1.0.60** goes on top of lane A's v1.0.59. Until the lead says "A is merged", its text lives here (below). On
  "A is merged": merge `origin/module-02b-tk` (never rebase), write `05_Billing_Spec_v1.0.60.md` from this text on
  top of v1.0.59, update the README row, keep the golden day green, push.

Every finding is replayed through the UI in `apps/client/e2e/05-qa7-screens.spec.ts` (fixture tables
`QA7-{K,L}-*` in `e2e/t1-fixture.ts`). Each e2e was run on the old code first and failed, except where noted.

## R7 → fix

| R7 | Fixed | Test (e2e `05-qa7-screens` + unit) | Places swept |
|---|---|---|---|
| R7-2 | yes | QA7-2 (Token 7 after LEB 118, the re-close after a reopen, sign-out → Welcome); `02b-tk-display` rewritten; `customer-display/display-qa7.test.tsx` | desk (`DeskScreen` derives the message from the live hold), takeaway pay panel (`OrderScreen` / `PayPanel` `onPaying`), the display itself; old cart / lines / ready-time code and their tests deleted |
| R7-6 | yes | QA7-6 ("AB-", "AB/", "AB*" in the T11 card code keep Card); QA7-6b ("0300/123" in the takeaway phone field stays there, the search does not open; failed first); `keymap.test`, `takeaway-keys.test` QA7-6b; `02b-tk-qa3` QR3-4 test now asserts the new rule | desk card code and wallet reference (`keymap.ts`); takeaway phone field and quantity box (`OrderScreen.tsx`: the digits-only "/" exception of QR3-4 removed, lead ruling 2). Swept every global key handler in `apps/client`: PIN pad, sheets, token view, pay panel, shift count, fix-reference dialog all skip text boxes or have none. Kept: "/" in the EMPTY item search types nothing (QR4-10, nothing fires — the focus is already there); F2/F4/F8/F9 and Esc are not typed characters |
| R7-7 | yes | QA7-7 (Tablet 1, T2 after "Start a new bill": "1 order", new total); `current-bill-qa7.test.ts` | `seating-orders` + `billed_at` (additive), `OrdersPart` |
| R7-13 | yes | QA7-13 (T11 offline round refused, gone once a new bill starts, not back on reload); `refused-qa7.test.ts` | `QueuedPaidNotice` |
| R7-9 | yes | QA7-9 (Start day on the takeaway screen, Send works without reload); `day-started-qa7.test.ts` | day watch, Send block, eta preview |
| R7-15 | yes | GUARD (desk 1456/1920: split card bill, refused key, offline, back online — nothing moves); QA7-15/QA7-20 (Tablet 1: offline / back — buttons and orders stay) | desk pay panel (already fixed slot), table panel (`TableSheet` offline slot, act hub mark in the corner) |
| R7-16 | yes | GUARD (a shell toast covers no split row, method, code box, Paid; stays out of the pay column) | shell toast on the desk at every width (rail 540/440/430, pay 660/520/460) |
| R7-20 | yes | QA7-15/QA7-20 (confirm spans the row, text ≤ 2 lines, orders don't move) | `AskBill` + `.tv__acts > .confirm` |
| R7-23 | yes | QA7-23 (T4 + T5 asked → one line, count = rows; paid → still one) ; `filters.test.ts` | taker, cashier and waiter lists |
| R7-24 | not an app bug (lead: agreed, the kit changes its seed names) | — | "Wallet customer" is the customer name the QA kit types (`qa-local` on `origin/lane-05/qa-local-setup`: `key(label, lines, { name: 'Wallet customer' })`) and the golden day (lane A, lines 630/633). The app shows the name as entered; no code invents it. |
| R7-25 | yes | QA7-25 (takeaway Card: "Approval code from the slip", 4417 / "AB-" refused, QA1234 paid); `pay-panel.test.tsx`; `BillScreen.test` QA7-25 (failed first) | takeaway pay panel; the `#/bill` screen (lead ruling 3: it is still linked — takeaway "Open the bill" after a close error, the token view's fallback, Day close's open orders — so it stays and its Card in asks for the same code, hint and check; card refunds unchanged) |
| R7-26 | yes | QA7-26 (T paid at 12 min, new round → desk row "just now", failed first with "open 12 min"); `bill-query.int` | open-bills projected row and the new bill row |
| R7-27a | yes | QA7-27a (a check bill printed elsewhere shows on top, no reload); `AuditLog.test` | activity log |
| R7-27b | yes | QA7-27b ("Parking · LEC 2210"); `labels-qa7.test.ts` ("1 × Seekh Kabab ×6", never "×6 ×1") | activity log target column |
| R7-27c | yes | QA7-27c (manager's phone, discount on T4 + T5 reads "T4 + T5"); `waive-buyer-id.int` | discount, service charge, return, buyer-ID waiver, reopen, remove payment, remove comp, comp (02b). Not changed: 04 void cards (their details already carry "T4 + T5"), 02a call-waiter |
| R7-27d | yes | QA7-27d (no word split at 1456 / 1920; failed first at 1920: "landsc-ape") | `.mi--tk .mi__name` at every width |
| R7-27e | yes | QA7-27e ("Not found · POSB:…"); `desk-screen.test` | desk search Enter / scanner |
| R7-28 | yes | `BillingView.test` (unit only; lead: OK) | owner billing Save banner (other owner pages already said "within about a minute") |

## Lead rulings on the open points (2026-12-03) and what was done

1. R7-24: not an app bug; no change in the app or the golden day. The kit gets real-looking names (lead).
2. "/" in the takeaway phone field: R7-6 wins everywhere → done (02b v1.0.41 QA7-6b, supersedes QR3-4; unit + e2e).
3. `#/bill`: still linked → kept, Card takes the desk's 6-character code (05 v1.0.60 QA7-25; unit test). Not deleted.
4. "T4 + T5" on 04 void and 02a call-waiter cards: left (dine-in lane D1-11).
5. R7-28 unit test only: OK.
6. Tablet table panel "Open N min": left (the new dine-in screens replace it).
7. `DeskScreen.tsx.orig`: deleted in its own chore commit.

Still open: nothing in this lane, apart from writing `05_Billing_Spec_v1.0.60.md` once the lead says "A is merged".

---

## 05 v1.0.60 text (on top of v1.0.59; to be written into `05_Billing_Spec_v1.0.60.md` once A is merged)

## Lead rulings QA7 (DESK QA round 7, screens lane `lane-05/qa7-screens`) — v1.0.60

⚠️ Changed by v1.0.60 (lead 2026-12-03, `docs/reviews/05-desk-qa7.md`, rulings binding). On v1.0.59 (lane A), with
02b v1.0.41. No new error code, no new event, no migration, no statement budget changed.

| Row | Rule | Tests |
|---|---|---|
| QA7-2 | **The customer display shows ONE thing** (R7-2, lead "simplify"): the bill the counter is paying now — its total at the picked method (the hub's due at that method), the method's name, and for a wallet with a QR its QR — else the idle welcome. No bill lines, no rows, no ready time. On Paid: "Thank you · Rs X" (the money that close took) for 5 s, then idle. On sign-out, Esc, or no method / nothing due: idle. The sender (desk or takeaway pay panel) derives the message from its live hold on every render, never from a cached bill. Channel messages: `idle`, `pay { mode_name, amount_minor, qr_url }`, `paid { amount_minor }`; a display that opens late asks with the hello and gets the last message. Supersedes 05a CD-1's cart and 02b-TK BUG-11's cart mirror. | e2e QA7-2, `02b-tk-display`; `display-qa7.test.tsx` |
| QA7-6 | **No shortcut fires while a text box has focus** (R7-6; lead: everywhere): in the card code and the wallet reference, `/ * -` and any other non-alphanumeric key are refused characters ("Only letters and digits"), never method keys; Esc leaves the box first. On the takeaway screen (02b v1.0.41 QA7-6b, supersedes 02b QR3-4) "/" in the phone field or a quantity box is a typed character, never the item search. | e2e QA7-6, QA7-6b; `keymap.test`, `takeaway-keys.test` |
| QA7-15 | **Nothing moves under the finger** (R7-15): the offline banner and a refused key leave every pay-panel target (methods, split rows, code box, Paid) where it was, at 1456 and 1920. | e2e GUARD |
| QA7-16 | **No toast covers the pay panel** (R7-16): the shell's toast on the desk stands over the bill column (between the rail and the pay column) at every width; the desk's own toasts stay in the rail strip (QA4-11). | e2e GUARD |
| QA7-25 | **Card asks for the same code everywhere** (R7-25): the takeaway pay panel's Card asks "Approval code from the slip" — the mode's `reference_pattern`, a card's default `^[A-Z0-9]{6}$`, 6 characters, upper-cased as typed, a refused character says "Only letters and digits" — and Paid waits for a valid code (DB-3, as the desk). The `#/bill` screen (still linked from the takeaway "Open the bill", the token view and Day close) asks the same for a card taken in: the same label, hint, refusal and check; "Add payment" waits for a valid code. | e2e QA7-25; `pay-panel.test`, `BillScreen.test` QA7-25 |
| QA7-26 | **A new bill shows its own age** (R7-26): §6.2 open-bills — a seating whose earlier orders are billed (its bill was paid) is open since the first order of the new bill, not since the seating opened; the projected row and the new bill row both (`since = min(bill.opened_at, that time)`). Same statement. | e2e QA7-26; `bill-query.int` QA7-26 |
| QA7-27 | **Labels and live lists** (R7-27): (a) the activity log is live — a hub event (or the socket back, the screen shown again) reads the first page again (debounced) and puts new rows on top, no loading state; (b) the log names a parking bill "Parking · LEC 2210" (never "PARKING LEC 2210 SEDAN") and an item whose name ends in a count "1 × Seekh Kabab ×6" (never "×6 ×1"); (c) a joined table's request card names all its tables, lock-safe ("T4 + T5"): discount, service charge, return, buyer-ID waiver, reopen, remove payment, remove comp (and 02b comp), read in each command's own statement; (d) see 02b v1.0.41 (menu names); (e) a POSB code that matches no bill says "Not found · POSB:…". | e2e QA7-27a–e; `AuditLog.test`, `labels-qa7.test`, `waive-buyer-id.int`, `desk-screen.test` |
| QA7-28 | **A setting reaches the counters within a minute; the owner app says so after Save** (R7-28): "Billing settings saved. Reaches the counters within a minute." | `BillingView.test` |
| QA7-24 | Not an app rule: "Wallet customer" is seed data (QA kit, golden day). | — |

### Changelog v1.0.60 (QA7 screens lane)
- R7-2 → QA7-2: client `staff/orders/customer-display/{channel.ts,CustomerDisplay.tsx}`, `desk/devices/display.ts`, `desk/DeskScreen.tsx`, `desk/DeskRoute.tsx`, `desk/data/{types,live}.ts`, `takeaway/{OrderScreen,PayPanel}.tsx`; i18n `cd.to_pay`, `cd.thank_you` (− `cd.row.*`, `cd.order`, `cd.change`).
- R7-6 → QA7-6: client `desk/keymap.ts`.
- R7-15, R7-16 → QA7-15, QA7-16: `staff-05-desk-qa7.css`.
- R7-25 → QA7-25: client `billing/reference.ts`, `takeaway/PayPanel.tsx`, `billing/BillScreen.tsx`.
- R7-26 → QA7-26: hub `billing/queries/open-bills.ts`.
- R7-27 → QA7-27: client `audit/{AuditLog,labels}.tsx`, `desk/DeskScreen.tsx`, i18n `billing.desk.scan_none`; hub `billing/identifier.ts` (`seatingCode`), `billing/commands/{discount,service-charge,return-items,waive-buyer-id,reopen-bill,payments,remove-comp}.ts`.
- R7-28 → QA7-28: i18n `billing.saved`.
- Chore: the stray `desk/DeskScreen.tsx.orig` (a merge leftover) removed.
