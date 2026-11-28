# 05-DESK · Cash desk — Phase 1 audit (what exists)

Read only. Code read on `lane-02b-tk/qa1-final-flat` @ `291f2ccf` (contains `module-02b-tk` @ `4096a0cd` + qa-pass-2 / client-6a; PR #560's state could not be checked from this session, so the flat branch was read as the newest). Specs: **05 v1.0.36**, 05a v1.0.7, 01d v1.3.8, 03c v1.0.16, 04 v1.0.9, 05c v0.2, 02b v1.0.27. Designs: `handoff/05` (95 frames), `handoff/02b-tk` (frames + `build-shots/`).

Paths below are relative to `apps/client/src/features/` unless they start with `apps/` or `packages/`.

## a) Feature inventory

| # | Feature | Built? (code) | In spec? | In 05 design? | How it behaves today |
|---|---|---|---|---|---|
| 1 | Cash desk tab | ✅ `staff/shell/screens.ts` (`cashier` → `/bills`, label "Cash desk") | 05a §3.6 | `OpenBills*` | Tab shows only with `take-payment`. Opens the open-bills list as a full page. |
| 2 | Open bills list | ✅ `billing/OpenBills.tsx`, hub `billing/queries/open-bills.ts` | 05 §6.2 | `OpenBills`, `-Empty`, `-Offline`, `-Fiscal`, `-Tablet`, `-Urdu` | One table: identifier · type · badges (check printed, partly paid, waiting, open too long) · open minutes · open total (+ Paid/Left). **Sort: newest check bill first, then oldest open** (`open-bills.ts:336`). No search, no floor filter (design had one), no count of money due. Live refetch on bill frames. Empty-state copy is good. |
| 3 | Bill page | ✅ `billing/BillScreen.tsx` (1,150 lines) | 05 §6.1 | `Bill*` (17 frames) | Separate page (`/bill?…`), back arrow to list. **Design's 3-column rail (D-1) not built** — every bill is list → bill → list. Lines, split tabs, totals table with **two columns "if cash / by card"**, dues pair, pay pad, blocks, buyer banner, print rows. |
| 4 | Cash vs card totals | ✅ hub computes (§3.5 (7)); client `duesOf` | 05 §3.5–3.6 | `BillMixed`, `BillPadCash` | PK-PB: cash 16 %, card 5 % → **two different totals** for the same bill; the cashier must know the method before telling the amount. |
| 5 | Pay — cash | ✅ BillScreen pad | 05 §6.9 | `BillPadCash` | Mode → amount pre-filled → type "Cash given" → **Add payment** → change appears (server, Q-3) → **Close bill** → done page → **Next bill**. No quick-note buttons (design had 5,000 / 10,000 / Exact; not built). No Enter-to-close. |
| 6 | Pay — card + reference | ✅ BillScreen pad | 05 §6.9, 05c parked | `BillPadCard` | Card mode (owner-configured, `reference_required`) → type ref (1–60 chars, counter) → Add → Close. No "machine busy / waiting for slip" state; ref stored hub-only, never shown again. |
| 7 | Pay — takeaway panel | ✅ `staff/orders/takeaway/PayPanel.tsx` | 02b-TK C3-1 | 02b-tk `PayCash/Card/Done` | **Much better than #5**: Exact + 3 smart notes, live change / "Short by", one **Paid · print receipt** (= AddPayment + CloseSplit), Enter = Paid, Enter = Next customer. Two pay UIs for the same money today. |
| 8 | Mixed payment on one split | ✅ (several AddPayment, then Close) | 05 §3.7 | `BillMixed` | Works; each payment its own Add. |
| 9 | Split equal / items / amount | ✅ `billing/SplitEditor.tsx`, `SetSplits` | 05 §3.8 (v1.0.36 rounding) | `Split*` (6) | Sheet: mode → plan → Save. Then each split paid + closed one by one; the next open split is auto-picked. **Change of a middle split shows only in a toast.** |
| 10 | Discount (whole bill) + approval | ✅ `BillSheets.tsx DiscountSheet`, `ApplyDiscount` | 05 §6.6, §3.14 | `Discount*` | Amount/percent, value, reason chip, note → "Ask for approval" (Cashier = `requires_approval`). Waiting card + Withdraw. Close blocked while pending (`DISCOUNT_PENDING`). Before the first split close only. |
| 11 | Service charge remove / re-add | ✅ `ServiceChargeSheet` | 05 §6.8, B8 | `ServiceCharge*` | Sticky: applied once by rule, removed with reason (+approval), **stays removed on reopen** — fixes the Mutfak "re-applied every reopen" pain. Pilot seeds 0 bp on every type. |
| 12 | Tax per line | ✅ hub (jurisdiction + tax profile per item) | 05 §3.4, J-1/J-2 | — | Automatic from the item's tax category; nothing to remove by hand (fixes the Mutfak pain). `tax_unresolved` blocks close instead of billing untaxed. |
| 13 | Comp on bill | ✅ via 02b `CompLine` (order screen) | 02b, 05 §6.14 | `RemoveComp*` | Comp is done on the order, not the bill. **`RemoveComp` hub-only — no client button.** |
| 14 | Void on a bill | ✅ via 04 `VoidItems` | 04, 05 B15 | `BillCloseBlocked` | Pending void blocks close. On a **closed** bill: refused (`ORDER_BILLED`) → must reopen first. |
| 15 | Reopen | ✅ `ReopenSheet`, `ReopenBill` | 05 §3.10, §6.13 | `Reopen*` | Reason + approval; credit note per closed split; full edit or corrections-only. **Only reachable while the closed bill is still on screen** (done page / partly-paid bill). |
| 16 | Refund | ⚠️ only reopen + pay-out (`direction: 'out'`) | 05 §3.7, Q8 (standalone refund out of scope) | `BillRefund` | After a reopen lowers the total, the pad offers "Give back". |
| 17 | Remove payment | ✅ `RemovePaymentSheet` | 05 §6.10 | `RemovePayment*` | On an open split; reason chips; another person's payment needs `close-shift-for-others`. |
| 18 | Buyer details (CNIC/NTN) | ✅ `BuyerSheet`, `WaiveBuyerId` | 05 B19 | `Buyer*` | Above the jurisdiction threshold; waiver approvable. |
| 19 | Fiscal line / status | ✅ `billing/FiscalLine.tsx`, `/queries/fiscal-status`, `RetryFiscalNow` | 05 §3.15, §6.27 | `OpenBillsFiscal` | Shown only when adapter ≠ none. **PRA adapter NOT built: only `noneAdapter` is registered** (`apps/hub/src/billing/index.ts:96`; `fiscal/` has no PRA file; App. P "STOP at build"). Fiscal number / QR on the receipt cannot happen yet. |
| 20 | Check bill | ✅ `CheckBillButton`, `PrintCheckBill`; cart `PrintCartCheckBill` | 05 §6.3/6.3a, OR-5 | `PrintStatus` | Paper only. No on-screen check bill, no table QR bill. |
| 21 | Receipt print / reprint / Print to | ✅ `PrintStatus.tsx` (`PrintBillDocument`, `RetargetBillPrint`) | 05 §6.22–6.23, 03c | `PrintStatus`, `PrintTo` | Receipt prints at close by default. **Reprint needs the invoice id → only while that bill is open on screen.** No "no paper" (print-on-ask) option. |
| 22 | Paid / closed bills today | ❌ | ❌ (no query) | ❌ | Not possible. |
| 23 | Search (table / token / plate / bill no.) | ❌ on cash desk (TK queue search is client-side on its own list) | ❌ | ❌ | Eyes only. |
| 24 | Takings strip | ❌ on cash desk | partly (shift view, X) | ❌ | Own shift view lists takings **but cash amounts are blind until counted (B23)**. |
| 25 | Shift open | ✅ `ShiftScreen.tsx OpenForm`, `OpenShift` | 05 §3.11, §6.15 | `ShiftOpen*` | Float field + quick 0 / 5,000 / 10,000 (two "0" keys look alike), "use this drawer", big "Why first?" card. |
| 26 | Shift state in shell | ⚠️ `ShellBanners` only on **takeaway routes** (`StaffApp.tsx:1420`) | 02b-TK TK-SH01/03 | — | On `/bills` there is **no day/shift banner**; My shift is in the person menu / an unlabeled icon. |
| 27 | Shift close (blind count) | ✅ `CountShift`, `CloseShift{skip_count}` | 05 §3.11, §6.17–18 | `ShiftClose`, `-CountResult`, `-Skip` | One "counted" amount (no notes count). Expected + difference only after the count. Over threshold → sign-off request to holders of `close-shift-for-others`. Note optional. |
| 28 | Handover count | ✅ `HandoverCount` | 05 §6.19 | `ShiftHandover*` | Drawer shift stays open; next person's payments land in it by `taken_by`. |
| 29 | Petty cash / advances | ✅ `PettySheets.tsx`, `RecordPettyCash`, `SettlePettyAdvance` | 05 §3.12 | `Petty*` | **Only from the My shift screen.** Over limit or `requires_approval` → request. |
| 30 | No-sale drawer open | ⚠️ hub `OpenCashDrawer` only | 05 §6.21 | `Drawer` | **No client button.** |
| 31 | Day close | ✅ `DayCloseScreen.tsx`, `CloseBusinessDay`, `CarryOverOrders` | 05 §3.13, §6.24–25 | `DayClose*` | Manager tools → Close day. Blockers one at a time: void → open shift → variance pending → unbilled orders. Z issued + printed. |
| 32 | "Today so far" (X) / "Closed days" (Z list) | ✅ `ReportsScreen.tsx`, `/queries/x-report`, `/queries/z-reports` | 05 §3.11, §6.26 | `XReport`, `ZReport`, `ZList`, `ReportsTablet` | Jargon names, no back, Z panel overflow (audit). Discounts carry `entries[{requester, approver, method, value}]` — **no bill, time, reason or device per entry**. |
| 33 | Approvals (requester side) | ✅ waiting cards in each sheet, `WithdrawRequest` | 01d, 05a §3.3a/§3.9 | `*Waiting`, `Answer*` | On an `everyone` kiosk money grants downgrade to "Confirm on your phone"; answers only on approver's **listed** device (`needs_pin: 'always'`). |
| 34 | Approvals (approver side) | ✅ 01d inbox / phone | 01d | `AnswerPhone05` etc. | Audit: filed as INFO under "Today", tap does nothing, no badge. |
| 35 | Who gave which discount | ⚠️ X/Z entries (staff ids) + audit log (`view-audit-log`, **listed-only**) | 05 §3.11, 04 | — | No per-bill trail on any staff screen. |
| 36 | Delivery orders + rider cash | ❌ | ❌ — 05 §1.3 out of scope ("delivery charge and rider cash P2"); 02b refuses `order_type: delivery` (400) | ❌ | Only `POINT_ORDER_TYPES` (KDS) knows the word. |
| 37 | Parking bills | ✅ (bill per `bill_key`, plate as identifier) | 05 §3.1 | `OpenBills` row | Same as takeaway. |
| 38 | Unpaid hand-over request | ✅ `RequestUnpaidHandover` (02b-TK) | 02b §3.7a, Q9 | 02b-tk | One request per bill (Q9). |
| 39 | Customer display | ✅ (02b-TK `CustomerDisplay`) | 02b-TK | 02b-tk | Usable later for "show the bill / QR on screen". |
| 40 | Owner billing settings | ✅ `owner/billing/*` (jurisdiction, tax categories, modes, receipt, service charge per type) | 01a, 05 | — | Only **Cash** is seeded; the card mode is added by the owner. |
| 41 | Urdu | ⚠️ `i18n/ur.ts` has **105 of 627** `billing.*` keys | 05 §8 | 7 Urdu frames | Most cash-desk text falls back to English. |

## b) Cashier journeys as built (kiosk, touch; typing counted apart)

| # | Journey | Taps | Typing | Screens | Notes |
|---|---|---|---|---|---|
| 1 | Dine-in table pays cash (customer at counter: "table 7") | **7**: Cash desk tab · find + tap row · Cash · tap Cash given · Add payment · Close bill · Next bill | ~4 digits | 3 (list → bill → done → list) | Change appears only after Add; no Exact/notes. |
| 2 | Takeaway pay-at-pickup, card + ref | **Cash desk route 7**: tab · row · Card · tap ref · Add · Close · Next. **Takeaway route 4**: Due tile · Card · Paid · Next | ref chars | 3 / 0 | Same money, two flows. |
| 3 | Table splits 3 ways, cash + card + cash | **≈19**: tab · row · Split · Equal · + (2→3) · Save · [Cash · Cash given · Add · Close] · [Card · ref · Add · Close] · [Cash · Cash given · Add · Close] · Next | 2× digits + ref | 4 | Change of splits 1–2 only in a toast. |
| 4 | Discount needing manager approval | Cashier **≈5** (Discount · field · reason · Ask · …wait) then pay as #1. Manager **≈3 + PIN** on own phone (notification · open · Approve · PIN) | digits | sheet → waiting card | Cashier can't close meanwhile; inbox finding makes the manager side unreliable. |
| 5 | Shift close with a cash difference | **≈4**: person menu / icon · My shift · tap counted · Count and close (+ note optional) → result; sign-off goes to managers (**≈3 + PIN** each) | total in one number | 2 | No note count; reason not required. |
| S | Start of day: open day + open shift | Takeaway route: Start day banner **1** + Open shift banner **1** · float · Open **1** = **≈3**. Cash desk route: **no banner** — must find My shift (≈2) or nothing tells you | float digits | 1–2 | You can work with no shift: `AddPayment` then fails `SHIFT_NOT_OPEN`. |
| E | End of day: day close + Z | Manager tools · Close day · Close day = **3** if clean; typical: + carry-over sheet (pick orders · reason · Carry) **≈3** + Close again **1** ≈ **7**; each blocker found one at a time | — | 2–3 | Z prints by itself; X/Z names are jargon. |

## c) Data available vs missing

| Need | Today |
|---|---|
| Open bills with due, paid, age, check-printed, request waiting | ✅ `GET /queries/open-bills` |
| "Waiting to pay since" (bill asked) | ⚠️ `seatings.bill_requested_at` is read by the query but **not returned** on `OpenBillRow`; takeaway/parking have no "customer at counter" signal |
| Paid / closed bills today, reprint from a list | ❌ no query |
| Search by bill / invoice no., token, plate | ❌ (identifier only, client-side on open bills) |
| Takings by method (cash / card / due) | ⚠️ X report (`view-reports`); own shift view has card amounts, **cash blind until counted (B23)**; due = Σ open-bills `due_minor` (client) |
| Drawer expected cash | ❌ by rule (blind count) — only after the count, or on X for managers |
| Who discounted / comped / reopened, from which device | ⚠️ X/Z `discounts.entries`, `reopens.entries` (requester, approver, method, value — no bill, time, reason, device); audit log is listed-only |
| Delivery orders, rider, rider cash | ❌ (no order type, no spec) |
| Fiscal number / QR on receipt | ❌ (no PRA adapter) |
| Card machine state (one machine) | ❌ |
| Payment modes, rounding, cash/card dues | ✅ settings snapshot + bill view |
| Approval state per bill | ✅ `open_requests` / `has_open_request` |

## d) Pain points

From the Gulberg UI audit (confirmed in code where noted):
1. Shift state behind an unlabeled header icon; no day/shift banner on the cash desk — **confirmed: `ShellBanners` renders only on takeaway routes** (`StaffApp.tsx:1420`).
2. Cash desk = open bills only: no paid list, no search, no reprint, no takings — **confirmed: no query exists for closed bills.**
3. Open shift: two look-alike "0" keys; "Why first?" card takes half the screen — confirmed (`ShiftScreen.tsx:31`, `:346`).
4. Manager tools = lone buttons; Close day sits under Reports — confirmed (`ManagerScreen.tsx`).
5. Reports: no back, X/Z jargon, tiny "No day is open", Z panel overflow, tab bar jumps ~6 px.
6. Inbox approvals as INFO under Today, no action, no badge.
7. Keep: the empty-state copy pattern.

Found in this read:
8. **Two pay flows** for the same money: TK PayPanel (Exact/notes, live change, one Paid, Enter) vs BillScreen (no notes, Add then Close, change after Add, done page, Next bill).
9. **Queue order is wrong for a rush**: newest check bill first; nothing says who has waited longest to pay; `bill_requested_at` not exposed.
10. **Back to the list after every bill** (rail not built): +1 screen change and a re-scan per bill.
11. **Cash and card totals differ (16 % vs 5 %)** — correct, but the screen shows both until a mode is picked; the cashier must ask "cash or card?" before saying an amount.
12. **Change misread risk**: change shows only after Add; a middle split's change is a disappearing toast.
13. **One card machine, no state**: nothing shows "card in progress on bill X"; a wrong reference is fixed only by Remove payment (+reason, maybe a manager).
14. **Reprint / reopen / refund unreachable** once you leave a closed bill.
15. **No no-sale drawer button; petty cash buried** in My shift (buying ice = 4+ taps deep).
16. **RemoveComp** has no client.
17. **Owner can't see who discounted what** per bill on any screen (only staff-id totals on X/Z; audit log needs a listed device).
18. **PRA adapter not built** → fiscal number/QR cannot print on day 1 (pilot requirement).
19. **Delivery + rider cash** have no spec, no order type, no data.
20. **Urdu**: ~17 % of billing strings translated.
21. Blind count (B23) means a live "drawer expected" figure on the cashier screen would break an approved owner rule — needs a decision, not a design.

## Hub API the cash desk uses today (exact names)

Queries: `GET /queries/open-bills?floor_id=` · `GET /queries/bill?bill_id=|seating_id=|order_id=` · `GET /queries/bill-printers` · `GET /queries/shift?shift_id=` · `GET /queries/x-report` · `GET /queries/z-reports?limit=&cursor=` / `?business_date=` · `GET /queries/fiscal-status`. Internal: `keyBalances()` (feeds 02b `open-orders`).

Commands (05): `PrintCheckBill` · `PrintCartCheckBill` · `SetSplits` · `AddPayment` · `RemovePayment` · `CloseSplit` · `ReopenBill` · `ApplyDiscount` · `RemoveDiscount` · `RemoveServiceCharge` · `ApplyServiceCharge` · `RemoveComp` (no client) · `WaiveBuyerId` · `RetargetBillPrint` · `PrintBillDocument` · `PrintReport` · `OpenShift` · `CountShift` · `CloseShift` · `HandoverCount` · `RecordPettyCash` · `SettlePettyAdvance` · `OpenCashDrawer` (no client) · `CarryOverOrders` · `RetryFiscalNow` · `SetFiscalToken` (admin). Others used: `CloseBusinessDay`, `OpenBusinessDay` (01a) · `RequestBill` (02a) · `RequestUnpaidHandover`, `BoostOrder`, `CompLine`, `VoidItems` (02b / 04) · `AnswerRequest`, `WithdrawRequest`, `MarkAlertsSeen` (01d).
