# 05-DESK Cash desk — design changes note

Look only: nothing here changes a spec. Where the design needs something the hub doesn't give, it is in `GAPS.md`. Pilot set = the owner's pick "recommended set" (brief, Phase 3): ranks 1–10, 13–15, 17, 18 + 5, 11, 12; 13b / 19 / 20 behind settings at today's defaults; delivery (21) designed ahead of its spec.

## 0. Owner rulings, 29 Nov 2026 (binding)

OA-1 static QR yes **only** with the To verify list (manual static-QR payments only; SoftPOS and integrated Raast stay parked — replaces 02b-TK OR-3 for this case) · OA-2 card settlement once a day per machine at day close · OA-3 numpad `/` cash, `*` card, method first · OA-4 no marketing QR on the fiscal receipt · OA-5 owner live view / summary later (cloud) · OA-6 no tips · OA-7 cashier discount limit **zero** (round-off is a preset that a manager approves) · OA-8 every bill prints in the pilot · OA-9 pilot set approved. Full text: `brief/desk-brief.md` → "Owner answers". Thermal slips joined the scope the same day: `slips/README.md`.

## 1. Information architecture

**Cash desk tab** (`/bills`, screen key `cashier`, needs `take-payment`) — one screen, three columns, no page changes while paying:

| Column | What | Always visible |
|---|---|---|
| **Rail** (540 px) | Search (always focused, `/`), segments **To pay · Paid today · Riders** (Riders only when delivery is on). To pay is grouped: *Waiting to pay · longest first* → *Waiting for a manager* → *Still eating · no bill asked*. | Takings strip (card · my shift, bills · my shift, still to pay; cash hidden — blind count) and the tools dock (**Open drawer · Petty cash · My shift**). |
| **Bill** (flex) | Identifier badge (T7 / 57 / plate / D12, type colour), who, asked-at, check-bill time; actions **Split · Discount · Check bill · More** (service charge, CNIC/NTN, customer screen, undo free item); lines with tags; totals for the picked method; fiscal line. Idle: "Tap a bill, or type its number" + keys. | — |
| **Pay** (660 px) | One primary per state: *pick cash / card* → *Paid · print receipt* → *Next bill*. | The two method totals once a bill is open. |

- **Shell** = 02b-TK as built (`build-shots/ShellAnatomy`): context slot reads **"Cash desk · Shift since 12:45 PM · drawer"** (or "No shift open"); tabs Takeaway · Parking · Dine in · **Cash desk (count of bills waiting, shown on other tabs)** · Manager tools; Live / Rush / Hub offline; requests shield; inbox; person chip. The day / shift banners now show on **every** route (today: takeaway routes only).
- **My shift** opens from the dock and from the person menu (same screen). **Petty cash** and **Open drawer** are dock sheets on the desk.
- **Manager tools tab**: KPIs, tools (Today so far · Money trail · Shifts · Closed days · Activity log · Devices), requests waiting (with "approve on your own phone"), and a **separate red "End of day" zone** at the bottom with **Close the day…** — never next to Reports.
- Renames on staff screens: X report → **Today so far**; Z reports → **Closed days** (one **day report** each); variance → **Cash difference**; float → **Starting cash**; tender → **Customer gave**.

## 2. Rules (same as 02b-TK)

- One selected style (`.is-sel` accent ring), one empty style (`.tk-empty`), one badge style (`.tk-chip`); order-type colour only on the rail stripe and the id badge (`dk-t--*`, all from tokens).
- ≥ 14 px for anything staff read; 56–72 px touch; keypad keys 60 px.
- Money always LTR, comma-grouped, "Rs"; totals in Figtree tabular, never wrapping; tax and rounding lines show paisa, everything else whole rupees (PKR exponent 2 kept by the hub).
- Plain words: no "X", "Z", "tender", "variance", "float" on staff screens.
- New CSS only in `design/pulse-desk.css` (`dk-` prefix, no new tokens); `pulse-tk.css` and `ds/` are byte-identical copies.
- Keys (kiosk, numpad-first, OA-3): digits type a table / token / plate into search, `Enter` opens the top match · then **`/` cash · `*` card · `−` QR / wallet** · digits = customer gave · `Enter` = Paid (and next bill) · `S` split · `R` round-off (asks a manager) · `P` print again · `Esc` clear search. A USB 2D scanner works anywhere: a `POSB:` scan opens that bill.

## 3. Decisions per screen

| # | Decision | Why |
|---|---|---|
| D-1 | **Queue sorted by longest waiting to pay** (asked-at for dine-in, at-counter for takeaway / parking), not "newest check bill first". Age turns amber at 6 min, red at 10. | The rush problem is the person waiting longest. Needs `asked_at` on the row (GAPS G-1). |
| D-2 | **Bills waiting for a manager step aside** into their own group; the cashier takes the next bill. On approval the bill jumps back to the top with "Approved" and a toast. | 0 idle time per approval (DiscountWaiting → DiscountApproved). |
| D-3 | **"Still eating" bills** are listed but collapsed and quiet; they can still be paid. | A table can pay before asking; the queue stays about who is waiting. |
| D-4 | **Cash or card first.** No big amount shows until a method is picked; each method button carries its own total. | Cash and card totals differ (16 % vs 5 % in PK-PB); saying the wrong one shorts the drawer. |
| D-5 | **One pay panel** = the 02b-TK takeaway pay panel: Exact + up to 3 smart notes, **change live while typing** (client), in notes, "ask for Rs 24 more → change is Rs 3,400", one **Paid · print receipt** (AddPayment + CloseSplit). The hub's `change_due_minor` is what the Paid screen shows. | Reverses 05 design Q-3 ("change only after Add") — the takeaway panel already shows it live and the hub still decides. |
| D-6 | **Paid screen keeps the change huge** and the next bill (top of the queue) opens on **Enter** — never by itself while change is due; for exact / card it opens after 3 s. Keys are ignored for 600 ms after a bill opens. | The change must be in the customer's hand before the screen moves. |
| D-7 | **Card machine lane.** Card puts the bill "On the card machine" with a timer; a second card bill says "Machine with T9 · 1:20" and offers cash or wait. The approval code (6 digits by default) is typed big; "Card declined" first asks whether the slip said APPROVED. | One machine; the card bill must not stall the cash queue, and a charged card must never end as "unpaid". |
| D-8 | **Split in one tap**: Equal (chips 2–6) · By items (tap a person number per line) · By amount. Then **person cards** in turn, each with its own cash / card, "N people left · Rs X". Amounts come from the hub (v1.0.36 rounding: last person takes the remainder). | 3-way mixed 19 → 12 taps; no toast-only change. |
| D-9 | **Discount sheet**: a **round-off preset** on top ("Round down to Rs 6,600 · Rs 24 off"), then amount / percent + reason chips + new total. **Every discount goes to a manager (OA-7)**, the round-off preset included. | Most "thora discount" is rounding: one tap to ask; the bill steps aside while the manager answers (D-2). |
| D-10 | **Paid today** is a rail segment: invoice no., time, who, method, amount; search by bill no. Selecting one shows the paid bill and **Print again · Return an item · Reopen · Show on customer screen**. | Reprint and reopen are reachable after leaving a bill. GAPS G-3. |
| D-11 | **Reopen** keeps payments; a lower new total shows **Give back Rs X** (red, notes breakdown) with the credit-note number and who approved, from which device. | Spec §3.7 / §3.10 pay-out; nothing is paid twice. |
| D-12 | **No shift → the desk itself becomes the open-shift card** (starting cash, "Drawer is empty / Rs 5,000 / Rs 10,000" chips — one zero only, no "Why first?" card). No day → the banner on every tab. | Audit: you could work with no shift and see nothing. |
| D-13 | **Shift close counts notes** (Rs 5,000 … Rs 10, coins) with steppers / typing; the sum is the blind count. The difference shows after; **a reason is required above the threshold**; the sign-off goes to a manager's phone. Handover uses the same pad plus "next cashier". | No calculator; the owner sees a reason. |
| D-14 | **Day close is a checklist**: every blocker at once (voids, open shifts, cash differences, unpaid orders, PRA sending), each with its fix button in place; **Close the day** turns on only when all are green, then asks to type CLOSE. | Today: one blocker at a time, retry. GAPS G-5. |
| D-15 | **Money trail** (Manager tools): time · what · bill · amount · reason · asked by (device) · approved by (device); filters by kind; totals by person. | "Who gave which discount" for the owner. Built on `GET /queries/audit-log` + fields in GAPS G-4. |
| D-16 | **Approvals on the approver's own phone** (05a listed devices): card shows bill, before → after, reason, who asked from which device, that person's discounts today, Approve + PIN. Manager tools on the shared kiosk lists requests but says "approve on your own phone". | 05a §3.3a: money actions on an `everyone` kiosk downgrade. |
| D-17 | **Tablet** (manager / order taker): rail + bill; pay as a full column only when paying at the table (`TabletPayAtTable`, keypad hidden — the tablet keyboard pops). | Order taker holds `take-payment` with `own_tables`. |
| D-18 | **Rider cash** (design ahead of spec): rider list with orders out and cash to collect; the rider's orders with COD / paid / came back; "Rider gave" with Short / Extra; settle all in one Paid. Yellow sticky marks it as not specced. | GAPS G-14. |
| D-19 | **Customer screen**: "Show bill on customer screen" in More / Paid today, replacing a paper check bill when the customer only wants to see the total. | Paper cost; GAPS G-18. |
| D-21 | **Third method: QR / wallet (OA-1)**. Picking it shows the owner's static QR and the exact amount on the customer display; the cashier picks the wallet (Easypaisa · JazzCash · Bank · Raast) and types the reference from the customer's phone; **Paid** closes the bill and files the payment in **To verify**. | Money taken on a static QR is a claim until a manager matches it with the app / bank SMS. |
| D-22 | **To verify** list (Manager tools, shift close, day-close checklist): reference, wallet, amount, bill, who took it, time; tick = matched, "Not received" = raises a request to reopen. Unverified items carry over, never vanish. | OA-1. |
| D-23 | **Scan-to-open** (O1): the check bill and token slip carry a bill QR; a USB 2D scanner "types" it; the desk catches the `POSB:` prefix wherever focus is and opens that bill with a beep. | Fastest lookup in a rush; no tap. |
| D-24 | **Cash-drop prompt** (O13): when the drawer passes the limit, the desk shows "Cash drop karein" (amount not shown — blind count stays) with a Safe drop sheet: counted amount, bag / slip no., the manager confirms on the phone. | Less cash at risk; logged. |
| D-25 | **Card machine settlement** (OA-2): a day-close row per machine: POS card total vs the machine's settlement total typed in; a difference needs a reason. | Catches wrong codes and card bills keyed as cash. |
| D-26 | **Money trail flags** (O15): rows flagged "after the bill was printed", "3rd reopen today by Sana", "payment removed", "cash given 10× the bill"; a Flags filter. | Owner sees theft patterns without reading every row. |
| D-27 | **Big-note hint** (O3): "Check the 5,000 note" under the change when a 5,000 note is given. | Fake notes. |
| D-20 | Spec notes on frames are **yellow stickies** (as 05 D-15), not UI. | |

## 4. States drawn

| Screen | empty | normal | rush | offline | error | waiting | Urdu |
|---|---|---|---|---|---|---|---|
| Desk home / bill / pay | DeskEmpty, DeskNoShift, DeskNoDay | DeskHome, DeskBill, DeskPayCash, DeskPayCard, DeskPaid, DeskSearch | DeskRush | DeskOffline | DeskError, DeskPayCashShort, DeskCardBadCode, DeskBlocked, DeskTotalChanged, DeskPrintFailed, DeskPaidElsewhere, CardDeclinedCheck | DeskCardBusy | DeskUrdu, DeskRushUrdu, DeskCardUrdu |
| Split | — | SplitSheet, SplitPay | (DeskRush shows part-paid) | (desk) | SplitItems | — | SplitUrdu |
| Discount + approval | — | DiscountSheet, DiscountApproved | — | (desk) | — | DiscountWaiting | DiscountUrdu |
| Paid today / reopen / give back | — | PaidToday, PaidTodaySearch, ReopenGiveBack | — | (desk) | — | ReopenSheet | — |
| Mixed / card code | — | MixedPay | — | — | FixCardCode | — | — |
| Petty / drawer | — | PettySheet, DrawerOpen | — | — | — | PettyWaiting | — |
| Shift | DeskNoShift | ShiftClose, ShiftHandover | — | — | ShiftCloseResult | (sign-off on phone) | ShiftCloseUrdu |
| Rider cash | — | RiderSettle | — | — | (short shown) | — | — |
| Manager tools | — | ManagerHome, TodaySoFar, ClosedDays, MoneyTrail, DayCloseReady, DayCloseDone | — | ManagerOffline | DayCloseChecklist | (requests card) | ManagerHomeUrdu, DayCloseUrdu |
| Phone approvals | — | — | — | — | — | PhoneApprove, PhoneApprovePin, PhoneVariance | PhoneApproveUrdu |
| Tablet | — | TabletDesk, TabletPayAtTable | — | — | — | — | — |
| QR / wallet + customer screen (OA-1) | — | DeskPayQR, CustomerDisplayThanks | — | (desk) | — | CustomerDisplayQR | DeskPayQRUrdu |
| To verify (OA-1) | — | — | — | — | — | ToVerify, PhoneToVerify | — |
| Scan-to-open, cash drop | — | DeskScanOpened | — | — | — | DeskCashDrop, CashDropSheet | — |
| Thermal slips | — | `slips/` (17 slips × 80 / 58 mm, golden text + PNG) | — | — | receipt-pra-pending | — | — (no Urdu on paper, R6) |

Offline rule everywhere: money actions off, nothing queued (05 B12), lists marked "as of".

## 5. Settings (product defaults; any restaurant)

| Setting | Default | Where |
|---|---|---|
| Cashier discount limit without a manager | **0, fixed by the owner (OA-7)** | — |
| Receipt print | **always** (OA-8); `ask` later, once PRA's rule is confirmed | branch, GAPS G-10 (later) |
| Drawer expected on the cashier screen | **hidden** (blind count, B23) | branch, GAPS G-11 |
| Card approval-code rule | 6 digits per card mode | payment mode, GAPS G-7 |
| Delivery | **off** until its spec exists | GAPS G-14 |

## 6. Hostile review (cashier at 2 PM, 8 bills waiting, one card machine)

Frame `HostileReview`. Each risk → what stops it:

1. **Paid tapped twice / lost reply** → the billing api keeps the command id until the hub answers (as today); if a payment is already on the split, the button reads "Payment already taken · close the bill" and only closes.
2. **Told the card total, paid cash** → no big amount before a method; Paid is off while "Short by" shows.
3. **Change misread** → live change in notes while typing; the Paid screen shows the hub's change huge; no auto-advance while change is due.
4. **Next bill opens under the cashier's fingers** → opens with no method; keys ignored 600 ms; header flash.
5. **Second card bill while the machine is out** → lane busy, Paid off, offer cash / wait.
6. **"Declined" tapped though APPROVED** → the question first (CardDeclinedCheck).
7. **Wrong code** → 6-digit rule; code shown big; "Fix code" while the bill is open (MixedPay → FixCardCode); after close = reopen (spec) until GAPS G-7b.
8. **Two desks, one bill** → hub single writer; the second gets "Already paid by Ali at 2:05 — nothing was taken here" (DeskPaidElsewhere, GAPS G-16).
9. **Bill changed while paying** → Paid sends the shown total (rule 7); `BILL_TOTAL_CHANGED` → red banner with the new total (DeskTotalChanged).
10. **Reopen after payment** → payments stay; give-back shows new total vs paid; the reopened bill sits on top with "Reopened".
11. **Discount approved while elsewhere** → bill back on top with "Approved"; totals re-read.
12. **Hub offline** → payments off; nothing queued.
13. **Void waiting** → the row says so before opening; Paid off with the reason (DeskBlocked).
14. **Drawer short** → note count, required reason, money trail of drawer opens and petty cash.

Tap counts before / after: `TAPS.md`.

## 7. Strings

All keys with en + ur: `strings-table.md` (from `gen/strings.py`). New namespaces: `desk.*`, `bill.*`, `pay.*`, `card.*`, `done.*`, `split.*`, `disc.*`, `paid.*`, `reopen.*`, `fixref.*`, `shift.*`, `petty.*`, `drawer.*`, `rider.*`, `mgr.*`, `today.*`, `days.*`, `trail.*`, `close.*`, `appr.*`. Reused 02b-TK `shell.*` keys keep their text except `shell.tab.dine_in` ("Dine in", as built) and `shell.day.closed` (desk wording). Item names stay English on screen until the menu has Urdu names (owner data, as 02b-TK).

## 8. Open items

- **PRA adapter** is not built; frames show a connected PRA line and a PRA invoice number as the target state (GAPS G-15).
- The receipt layout is unchanged (03c); English prints.
- `Shifts` (open shifts list / close someone's shift) reuses today's ShiftScreen with `shift_id` (05 design `ShiftOther`); not redrawn.
- Buyer CNIC / NTN sheet, Print to, service-charge removal: today's 05 frames (`Buyer*`, `PrintTo`, `ServiceCharge*`) inside the new shell; not redrawn.
- Customer screen during payment (D-19) needs a display hint for bills (GAPS G-18).
- Delivery (D-18) needs its own spec before any build.
