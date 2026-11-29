# 05-DESK UI — spec draft (owner 2026-11-29 DESK-UI)

> **Superseded (PHASE 2, 2026-11-29):** the text below is now in `docs/specs/05_Billing_Spec_v1.0.43.md`,
> `docs/specs/02b_Ordering_Spec_v1.0.37.md` and `docs/specs/05a_Device_Access_Screens_Spec_v1.0.11.md` (index:
> `docs/specs/README.md`); the spec files win. This draft stays as the record of how they were written.

Draft text for three spec versions — **05 v1.0.43**, 02b v1.0.37, 05a v1.0.11 (lead's assignment; 05 renumbered from v1.0.42
on 2026-11-29: v1.0.42 is `lane-05/desk-build-fix1`, row DB-37 mixed-return rounding) — kept here until
`lane-05/desk-build` (05 v1.0.41, 02b v1.0.36, 05a v1.0.10) and `lane-05/desk-build-fix1` (05 v1.0.42) are merged
into `module-02b-tk`. At that merge (lead's PHASE 2) each section below becomes the new spec file on top of desk-build's
version, folding its rows in, with the changelog line "owner 2026-11-29 DESK-UI" and 'Changed by' markers (README R34).

Source of the screens: the 81 frames the owner approved on 2026-11-29, `origin/lane-05-desk/design` @ `682b8b74`
(`docs/design/handoff/05-desk/`: README, CHANGES §0 / §0b / §1 – §5, MAPPING, TAPS, GAPS, `strings-table.md`).
Data the screens read that the hub does not give yet are 05 v1.0.41 rows DB-1 – DB-31 (GAPS G-1 – G-38); until PHASE 2
the client reads them from a **fixture adapter** in `apps/client/src/features/desk/data/` (no hub, events, domain,
packages or billing api / contract file changes in this lane).

---

## A. 05 Billing v1.0.43 — §8 UI rows for the cash desk

⚠️ Changed by v1.0.43 (owner 2026-11-29 DESK-UI). The cash-desk **screens** for the 05-DESK redesign. Rows DU-1 – DU-30
are binding over every older §8 text they name (the v1.0.x Cashier screen / Bill screen / Shift / Day close / Reports
rows); where an older §8 text disagrees, this table wins. Behaviour of the hub is unchanged (v1.0.41 rows and v1.0.42
DB-37). No new error code. Built on **v1.0.42** (which carries v1.0.41 DB-1 – DB-31 and DB-37); the spec file folds the
v1.0.42 DB-37 row in unchanged. DB-37 for the screens: every return / give-back amount the desk shows is the hub's
(ReturnFromInvoice / bill view `returns[]`); the Return sheet's live money-back figure is a preview until the hub
answers, and the hub's figure (DB-37 rounding on a mixed card + cash return) replaces it (DU-17).

| Row | Screen (frames) | Rule |
|---|---|---|
| DU-1 | **Cash desk** (`#/bills`, screen `cashier`, `take-payment`) — Main, DeskHome | One screen, three columns, no page change while paying: **rail** 540 px · **bill** (flex) · **pay** 660 px (CHANGES §1). `#/bill?…` opens the same screen with that bill picked (deep links and 01d focus keep working). The old OpenBills list and BillScreen stay reachable only through 01d links that name them; the tab opens the desk. |
| DU-2 | Rail · To pay — DeskHome, DeskRush, DeskEmpty, DeskError, DeskOffline | Groups in order: *Waiting to pay · longest first* (`asked_at` not null, oldest first — v1.0.41 DB-13 order), *Waiting for a manager* (`has_open_request`), *Still eating · no bill asked* (`asked_at` null; quiet rows, still payable). A row: type stripe + id badge (`dk-t--*`), "Table 7 · Bilal", type · age ("asked 9 min" / "at counter 8 min" / "open 34 min" / "just now"), age amber ≥ 6 min, red ≥ 10 min (not on still-eating rows), chips (Part paid, On card machine m:ss, Waiting for manager n′, Approved, Void waiting, Ready, Can't close yet — from `block_reasons`), amount = `due_minor` (Already paid under it when part paid). Rush (≥ 12 rows waiting, or the shell's Rush): dense rows, chips folded to one, "{n} more ↓". Empty: `tk-empty` "No bills waiting". Error: "Couldn't load bills" + as of + Try again. Offline: the list stays "as of {t}", money actions off. Refetch on every bill frame (`BILL_LIST_FRAMES`) and on reconnect. |
| DU-3 | Rail · search — DeskSearch, DeskSearchPhone | Search is always focused (`/` on a keyboard without numpad focuses it). Matches the row identifier (table, token, plate) and bill no. client-side; ≥ 4 digits that match no identifier also match `phone_last4` (DB-11 / G-33; "Phone ending 8812" group, masked •••• 8812, never the full number) and today's paid bills. `Enter` opens the top match, ↑ ↓ move, `Esc` clears. |
| DU-4 | Rail · Paid today — PaidToday, PaidTodaySearch | Segment "Paid today {n}" lists `bills-today?state=paid` (DB-11): invoice no., time, who, method chips, amount; search by bill / invoice no., name, phone, amount. A picked paid bill shows the paid bill and **Print again · Return an item · Reopen · Show on customer screen**. |
| DU-5 | Takings strip + dock — every desk frame | Strip: Card · my shift (Σ digital `in` of my shift), Bills · my shift (count), Still to pay (Σ `due_minor` of the rail); cash is never shown (blind count, B23). Dock: Open drawer · Petty cash · My shift. |
| DU-6 | Bill column — DeskBill, DeskServiceCharge, DeskTotalChanged, DeskBlocked | Header: id badge, title, type, "by {waiter}", Bill asked {t}, Check bill printed {t}, state chip (Reopened / Part paid / Approved). Actions **Split (S) · Discount (manager shield) · Check bill · More**. Lines with tags (comp, void waiting, new, returned struck). Totals: Items, discount, **one-tap service charge row** on every open dine-in bill ("＋ Add service charge 5 %" / "Service charge 5 % · × Remove · Rs n", `SetServiceCharge`, DB-6; toast "written in the money trail"), then — before a method is picked — "Tax depends on how they pay" with the rates; after — the method's tax line (paisa), rounding (paisa), Already paid, **Total for cash / card / QR**. Fiscal line (PRA ready / waiting n). A total that changed while paying (`BILL_TOTAL_CHANGED`) shows the red banner with the new total and re-reads (DeskTotalChanged). Blocks (`blocks[]`) show "Can't close yet" with the reason and its fix, Paid off (DeskBlocked). |
| DU-7 | Idle bill column — DeskHome | "Tap a bill, or type its number" + the key card. |
| DU-8 | Pay · pick — DeskBill | Three method buttons (**Cash `/` · Card `*` · QR / wallet `−`**), each with its own total and tax rate read from `totals_by_mode` (DB-2; never a constant); no big amount before a method (D-4); "Paid · pick a method first" off. |
| DU-9 | Pay · cash — DeskPayCash, DeskPayCashShort, DeskCashConfirm | Compact methods; To pay; Exact + up to 3 smart notes; Customer gave (typed / pad); **change live while typing** in notes (5,000 … 1); "Check the 5,000 note" chip when a Rs 5,000 note is given (D-27); the change-rounding helper "Round the change: take Rs a more → give back Rs b. Only if the customer wants." with "Customer gave Rs c" (R2-6, never a tip); Short by → Paid off "Short by Rs n". **Paid · print receipt** = `AddPayment` + `CloseSplit` with the same command ids on retry. Change above Rs 5,000 asks "Is that right?" first, safe button "No, fix the amount" (DG-8, `tender_confirmed`). |
| DU-10 | Pay · card — DeskPayCard, DeskCardBadCode, DeskCardBusy, CardDeclinedCheck | "On the card machine m:ss" lane; approval code 6 characters A–Z 0–9 typed big (pad with an A–Z key; upper-cased; checked against the mode's `reference_pattern`, DB-3) — wrong shape: "Code is 6 letters or numbers" and Paid off; the machine is one per desk (client-local, G-8 later): a second card bill reads "Machine with T9 · 1:20" with Cash / Wait; "Card declined" first asks "Did the slip say APPROVED?" (CardDeclinedCheck). |
| DU-11 | Pay · QR / wallet — DeskPayQR, DeskPayQRUrdu | App choice from the active `static_qr` modes (Easypaisa · JazzCash · Bank / Raast, DB-1 `GET /queries/payment-modes`); the customer display shows that mode's QR and the exact amount (05a v1.0.11 CD-2); reference **required**; Paid files the payment in To verify ("goes to To verify"). |
| DU-12 | Paid — DeskPaid, DeskPrintFailed, DeskPaidElsewhere | Hero "Paid Rs n · method", **change huge** (the hub's `change_minor`) in notes, facts (invoice no., PRA no., method / code, receipt printed or failed + Print on…); next bill = top of the queue on **Enter** — never by itself while change is due, after 3 s for exact / card. Already paid elsewhere: "Already paid by {name} at {t} — nothing was taken here" (G-16). |
| DU-13 | Desk guards — DeskNoShift, DeskNoDay, DeskDrawerOther, DeskCashDrop, DeskScanOpened | No shift: the desk is the open-shift card (Starting cash chips "Drawer is empty / Rs 5,000 / Rs 10,000", pad, Open shift). No day: the shell banner; pay off. Drawer of another person (`drawer_held_by`, DB-20): banner, Cash off "Cash off · not your drawer", card / QR on. `drop_prompt` (DB-9): banner "Cash drop karein" + Cash drop sheet. A `POSB:` scan anywhere opens that bill with a flash (DB-14 `bill-by-code`). |
| DU-14 | Keys (kiosk, numpad first; CHANGES §2, OA-3) | Digits type into search, `Enter` opens the top match; then `/` cash · `*` card · `−` QR / wallet · digits = customer gave · `Enter` = Paid (and next bill on the Paid screen) · `S` split · `R` round-off (asks a manager) · `P` print again · `Esc` clears search. A USB scanner's `POSB:` + code + Enter opens that bill anywhere. Every key is ignored for 600 ms after a bill opens. |
| DU-15 | Split — SplitSheet, SplitItems, SplitPay, SplitUrdu | Sheet: Equal (chips 2 – 6) · By items (a person number per line, unpaid units only, DG-10) · By amount; then person cards in turn with their own method and Paid, "{n} people left · Rs x". Amounts from the hub. |
| DU-16 | Discount — DiscountSheet, DiscountWaiting, DiscountApproved, DiscountUrdu | Round-off preset on top ("Round down to Rs x · Rs y off"), amount / percent, reason chips, new total; **every discount asks a manager (OA-7)**; the bill steps aside into *Waiting for a manager*; on approval it returns to the top with "Approved" and a toast. |
| DU-17 | Reopen / return — ReopenSheet, ReopenGiveBack, ReturnItemSheet, ReturnGiveBack, ReturnGiveBackUrdu | Reopen (reason, waits for a manager) keeps payments; a lower total shows **Give back Rs x** in notes. Return an item (DB-12): steppers per line (start 0), Whole bill, reason chips, money back live, one approval; then "Gave back · print credit note". |
| DU-18 | Payments on a bill — MixedPay, FixCardCode | List above the pay panel on a part-paid bill: own cash < 2 min "Undo · m:ss left" (`undo_until`, DB-19); others shield → manager (DG-5). Fix code = remove + add through a manager. |
| DU-19 | Petty / drawer / advance / drop — PettySheet, PettyWaiting, PettyAdvance, AdvanceSettle, DrawerOpen, CashDropSheet | Limits from the shift view `limits` (DB-20), never a constant; advance never to yourself, cap line live (`advances-today`, DB-18); every advance / settle / drop waits for a manager. Open drawer with reason (G-17). |
| DU-20 | Shift — ShiftClose, ShiftCloseConfirm, ShiftCloseResult, ShiftHandover, ShiftCloseUrdu | Notes count (Rs 5,000 … 10, coins) with steppers → `notes` (DB-10); confirm "Close your shift with Rs x counted?" (DG-13); result shows the Cash difference, a reason is required above the threshold, sign-off on a manager's phone; handover the same plus the next cashier. |
| DU-21 | Manager tools — ManagerHome, ManagerHomeUrdu, ManagerOffline | KPIs, tools (Today so far · Money trail · Shifts · Closed days · Activity log · Devices), requests waiting ("approve on your own phone"), red **End of day** zone with Close the day… |
| DU-22 | Today so far / Closed days — TodaySoFar, ClosedDays | X / Z renamed; Today so far lists every open bill (DG-12). |
| DU-23 | Money trail / To verify — MoneyTrail, ToVerify | Filters by kind (incl. Service charge, Flags `money-flags` DB-15); To verify list (DB-4) with Verified / Not received. |
| DU-24 | Close the day — DayCloseChecklist, DayCloseReady, DayCloseDone, DayCloseUrdu | Every blocker at once with its fix in place; card settlement row per machine (DB-5 / DB-28); type CLOSE. |
| DU-25 | Phone approvals — PhoneApprove, PhoneApprovePin, PhoneVariance, PhoneToVerify, PhoneApproveUrdu | The approver's own phone: bill, before → after, reason, % of the bill, who asked from which device, Approve + PIN. |
| DU-26 | Tablet — TabletDesk, TabletPayAtTable | Rail 430 px + bill; pay as a full column only when paying at the table; no dock / takings strip. |
| DU-27 | States (CHANGES §4) | Every screen draws empty / normal / rush / offline / error / waiting / Urdu as the frames do; offline: money actions off, nothing queued (B12), lists "as of". |
| DU-28 | Plain words | No "X / Z / tender / variance / float" on staff screens: Today so far · Closed days · Customer gave · Cash difference · Starting cash. |
| DU-29 | Strings | Every string by key, en + ur from `strings-table.md`; gaps in `docs/plans/05-urdu-todo.md` (urdu-todo). Item names stay English (owner data). |
| DU-30 | Not in the pilot | RiderSettle (LATER, R2-13); HostileReview (a review sheet); thermal slips (desk-build R14). |

### urdu-todo (05 v1.0.43)

Rows for any desk string without an Urdu text in `strings-table.md` go to `docs/plans/05-urdu-todo.md` under
"05-DESK UI (owner 2026-11-29 DESK-UI)". Every one of the 527 hand-off keys has en + ur. Texts the screens need that
the hand-off has no key for (to add, en + ur, at PHASE 2):

| Where | Text | Note |
|---|---|---|
| Return / credit note (U2) | "credit note" (chip by the credit-note number) | — |
| Petty cash · Cash in (U2) | "Put in {n}" (the Cash in button) | — |
| Fix card code (U2) | "card code {old} → {new}" | the RemovePayment note to the hub, never on screen |
| Day-close checklist (U3) | "wallet payments: none left" sub-line | — |
| Today so far (U3) | durations "34 min" | today via `durationText` |
| Closed days (U3) | "…" while a report prints | — |
| Reused 05 keys without Urdu (U3) | `billing.shift.confirm_handover`, `confirm_handover_yes`, `pick_receiver`, `skip_what`, `skipped`; `billing.dayclose.reason.customer_will_pay_later`, `reason.other`, `blocked_generic`, `not_open`, `opened_recently`; `billing.sheet.note`, `write_why`; `billing.report.older`, `older_z`, `printed`, `not_printed`, `print_no_day` | Urdu in `docs/plans/05-urdu-todo.md` |
| Hand-off strings with an example value inside (U1) | `card.code_bad` ("you typed 5"), `shift.this_drawer` / `done.receipt` ("Counter 1"), `disc.sent` / `disc.approved` ("Imran") | should take `{n}` / `{name}` slots; the client fills the live value |

### Open questions for the owner / desk-build (raised by the sub-lanes)

1. Reason for a cash difference **after** the count (G-13, DB-10): CountShift closes the shift before the difference shows, but ShiftCloseResult asks a reason and "send to manager" — which command carries it?
2. `shift.handover_p` says "The shift stays open"; DG-7 closes the giver's shift.
3. Card settlement with a difference needs a note (DB-28); the checklist row draws no note field.
4. Shifts tool (Manager tools) has no list screen of its own; it opens Close the day for now.
5. G-4 money-trail read has no DB row yet.
6. Manager tools context with no open day: no key for the sub-line.
7. Where AdvanceSettle starts from (no frame draws the entry; built as "Open advances · Settle" on the advance tab).
8. Printing a credit note needs its `invoice_id`; DB-12 `returns[]` gives `credit_invoice_ref` only.
9. Payment time on the payments-on-a-bill list (DB-19 gives `undo_until`, not `recorded_at`; UI gap U-7).
10. G-17 OpenCashDrawer and G-18 bill on the customer screen have no 05 / 05a row.

## B. 02b Ordering v1.0.37 — shell

⚠️ Changed by v1.0.37 (owner 2026-11-29 DESK-UI). Built on v1.0.36.

| Row | Rule |
|---|---|
| SH-1 | **Cash desk tab count**: the Cash desk tab carries the number of bills waiting to pay (rail *Waiting to pay* + *Waiting for a manager*) as a `tk-count`, shown while another tab is current (never on the desk itself). |
| SH-2 | **Banners on every tab**: the day / shift banners (TK-SH03) show under the top bar on every screen tab (Takeaway, Parking, Dine in, Cash desk, Manager tools, Pass), not only the takeaway routes; never on the inbox / requests (TK-SH03 unchanged there). The Hub offline banner of the cash desk is the desk's own (05 v1.0.43 DU-27). |
| SH-4 | **Day banner wording on the Cash desk**: "Day not started — bills can’t be paid" (`shell.day.closed` of the 05-DESK table); the takeaway screens keep theirs. |
| SH-3 | **Context slot on the desk**: "Cash desk · Shift since {t} · drawer" (or "No shift open"); Manager tools: "Manager tools · Day {d} · open". |

## C. 05a Device access & screens v1.0.11 — customer display

⚠️ Changed by v1.0.11 (owner 2026-11-29 DESK-UI). Built on v1.0.10 (CD-1 `pay_qr` message).

| Row | Rule |
|---|---|
| CD-2 | **pay_qr screen** (frame CustomerDisplayQR): on `pay_qr { bill_ref, mode_id, amount_minor }` the display shows that mode's QR image, its name, "Scan and pay" and the exact amount large; cleared on Paid or cancel. |
| CD-3 | **"Shukriya"** (frame CustomerDisplayThanks): after the bill closes the display shows "Shukriya ✓" with the paid amount for a few seconds, then returns to idle. |
