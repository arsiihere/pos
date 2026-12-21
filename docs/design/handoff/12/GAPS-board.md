# Module 12 · Delivery — gaps, part B: the board, one delivery, tablets (what the design needs that the hub / specs don't give today)

Source: the owner's canvas "Delivery and Customers" (pages *The board*, *One delivery*, *Tablets*, plus `Board_1920_ur` and `KitchenPaid_1280_en`), 26 frames, read 2026-12-20 against **12 v1.4** (lane `lane-05/delivery-12` @ `b5562bd7`), **13 v1.1**, **03b v1.0.49**, **03c v1.0.39** and the hub (`apps/hub/src/delivery/**`, `delivery/queries/board.ts`, `orders/queries/*`, `kds/`, `print/`). 22 of the 26 frames carry the blue **PROPOSED** tag (the whole frame). 12 §8 says no PROPOSED frame is built until a spec row carries it.

Per CLAUDE.md, every row is **spec-first**: bump the named spec, then the plan, then the code. Rows marked *client-only* need no hub change, only a spec note (12 §8). "Reuse" names the built piece the row starts from. The design is drawn in the takeaway kit (`.tk-top`, `.tk-tabs`, `.tk-chip`, `.tk-live`, the drawer and the sheet), so most of the frame is the 02b-TK client with a `delivery` arm (owner 2026-12-20: reuse the takeaway screen wherever it fits; 12 §8: "turns takeaway-only branches into generic ones — never a copy").

Statuses: **exists** = spec + hub command / query today (named); **client-only** = no hub change; **GAP** = spec change + hub change.

## Exists (no row needed)

| What (frames) | Spec / hub | Reuse |
|---|---|---|
| Board sections In the kitchen · Ready to go · Came back · On the road; D-token, area, state, Paid / Not paid, cash to collect, door time ("by 1:52 PM"), Late (Board*, BoardRush, tablets) | 12 Q1 `GET /queries/delivery-board` (`delivery/queries/board.ts`, 4 statements): `token_label, state, area_name, pay_plan, paid, cash_due_minor, promised_at, late, ready, rider, trip_id, came_back_reason` | data hook as `takeaway/queue-model.ts`; refetch on `delivery_board_changed` (`delivery/board-frames.ts`) as `orders/lists/OpenOrders.tsx` |
| "1 of 2 ready" | Q1 `ready: { points_ready, points }` (03b K-1 `allPointsReady`) | `pass/cards/readiness.ts` |
| Area groups with "15 min ride" (Ready to go) | Q1 `area_name` + snapshot `delivery.areas[].travel_ms` | `takeaway/QueueRail.tsx` grouping |
| "To collect Rs 3,000" for the picked bags | Σ Q1 `cash_due_minor` | `staff/orders/money.ts` |
| Send N bags with a rider; Change money ±500 ("+ Change money Rs 1,000 · Brings back Rs 4,000") (BoardPicked, LoadCheck*, tablets) | 12 #2 `DispatchTrip { trip_id, rider_staff_id, order_ids, float_minor }` (R-1 … R-6), refusals per order (R-2 reasons) | `send/send.ts` command path; `takeaway/PayPanel.tsx` step buttons (100 / 500 / 1 000) for the float |
| Delivered / Came back with a reason; note for Other (DeliveryOut, CameBackWhy) | 12 #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` (D-4 reasons `customer_not_found`, `refused`, `wrong_address`, `customer_cancelled`, `other`) | `orders/sheets/TkSheetParts.tsx` (reason chips), `orders/sheets/NoteSheet.tsx` |
| Change address: area, house and street, landmark, Save for next time (ChangeAddress) | 12 #5 `SetDeliveryAddress` (D-7; charge re-run when unpaid, promise re-stored) | `order-screen/CustomerRow.tsx` + the intake address picker (part A) |
| Delivery charge, manager only; Free / amount + Why (DeliveryCharge) | 12 #6 `SetDeliveryCharge` (CH-2; `DELIVERY_BILL_FROZEN`, `DELIVERY_CHARGE_LOCKED`; 12-Q39) | `orders/sheets/OptionStepper.tsx`, `NoteSheet.tsx` |
| Cancel: "2 items are cooked. A manager has to say yes" + Thrown away / Back to the kitchen / Staff meal (CancelDelivery) | 12 D-5 (unpaid: one 04 void request per order, dispositions `wastage` / `moved` / `staff_meal`; charge line `none`, V-1); D-6 (paid: `ReturnFromInvoice`, task 9, waits for lane-10) | `orders/unpaid/AskManager.tsx`, `orders/unpaid/requests.ts`, `takeaway/TkRemove.tsx` |
| Add items to a waiting, unpaid delivery | 02b `adds_to_order_id` (12 test 59; `DELIVERY_NOT_EDITABLE` otherwise) | `takeaway/TokenView.tsx` "Add items" |
| Item lines with prices + the delivery charge line (Delivery* drawer) | 05 bill view (`billing` `open-order-bill` / `useBillRead`) | `orders/unpaid/useBillRead.ts`, `orders/view/OrderView.tsx` |
| Send again after Came back (CameBack) | #2 from CAME_BACK (12 §3 state table) | same as Send |
| Kitchen ticket and Pass bag PAID / NOT PAID (KitchenPaid) | 12 P-2, 03c v1.0.39, 03b v1.0.49 (hub sends the paid flag) | `pass/cards/PassCard.tsx`, `pass/cards/marks.ts` |

## Gaps

| # | Need (frames) | Today | Change | Spec(s) | Size | Reuse |
|---|---|---|---|---|---|---|
| **G-B1** | Customer first name and items count on every bag ("Nadia · 3 items") (Board*, BoardPicked, LoadCheck*, tablets) | Q1 has no name and no line count (§3.11: no address, phone, float or short) | Q1 row + `customer_name` (first name only, the placer / `take-order` audience as 02b `OrderContactSet`), `items_count` (Σ live quantity of the key's non-charge lines). Same 4 statements (join in statement 1) | 12 §6.3 Q1, §3.11; 13 V-1 | S | `takeaway/mask.ts` (name masking), `queue-model.ts` |
| **G-B2** | "Back for 12 min" on a came-back bag (Board*, CameBack) | Q1 has `came_back_reason` only | Q1 + `came_back_at` (from `DeliveryCameBack`, already folded on `delivery_keys`? — add the column if not) | 12 §6.3 Q1, §5 `delivery_keys` | S | `orders/late/late-groups.ts` timer |
| **G-B3** | "D22 for Garden Block is ready in 4 min" hint while picking a trip (BoardPicked, LoadCheck*) | Q1 says how many points are ready, not when | Q1 + `ready_eta_ms` per not-ready delivery (max kitchen promise of its live lines; the engine plan already has it) | 12 §6.3 Q1; 03b K-1 | S | `pass/takeaway-promises.ts` |
| **G-B4** | **Who is in today**: every rider on shift, "In since 1:12 PM", "Free to go", Kashif shown as not in (Board*, RidersToday, BoardEmpty, BoardRoad_800) | Q1 `riders` lists only riders **out now** | Q1 `riders` = every staff member who is a rider (R-1) **and checked in today** (05a check-in), with `checked_in_at`, `state: 'free' \| 'out'`, plus not-checked-in riders in a short list. +1 statement (5) | 12 §6.3 Q1, R-1; 05a check-in read | M | `queries/staff-roster.ts` |
| **G-B5** | Rider lane timeline: left at, stops in order, "Back about 1:46 PM", "Should be back 14 min ago" (Board*, BoardRoad_800, StripSend) | Q1 riders: `out_deliveries`, `out_since` only | Q1 rider + `trip: { dispatched_at, stops: [{ order_id, token_label, promised_at, state }], back_by }`; `back_by` = latest stop's `promised_at` + the area's `travel_ms` (way back = way out) — **owner question O-B2** | 12 §6.3 Q1, new rule R-7 (return estimate) | M | `pass/layout.ts` (timeline layout), `late-groups.ts` |
| **G-B6** | "Has Rs 7,450 to hand in · Count" on a rider who is back (Board*) | That figure is Q2 `rider-cash` (`settle-rider-cash`), task 10, not built; Q1 carries no money of riders (§3.11) | Either show it only to `settle-rider-cash` holders by reading Q2 (no Q1 change), or Q1 + `to_hand_in_minor` for that permission. Prefer Q2 — **owner question O-B3** | 12 §6.3 Q1 / Q2, §3.11 | S (after task 10) | desk rail Riders (task 10/11) |
| **G-B7** | Find a delivery by phone ("•••• 9999" → D12, Omar, rider, left, at the door by) (BoardFind) | Q1 has no phone or customer; 13 `customer-by-phone` finds the customer, not the open delivery | `GET /queries/delivery-find?phone=` (`take-order` or `dispatch-delivery`; `phone` redacted in logs, 13 H-1): 13 phone key → customer → open delivery keys of that customer (≤ 5), Q1 row shape + `customer_name`. 2 statements | 12 new §6.3 Q4; 13 H-1 | S | `takeaway/QueueRail.tsx` search box (takeaway searches by last 4) |
| **G-B8** | The drawer shows address, landmark, phone; "Opening this is logged" (DeliveryReady*, DeliveryOut, DeliveryNotPaid, CameBack) | Only the rider slip prints them (R-6). `order-contact` (02b) has no delivery texts | `GET /queries/delivery-contact?order_id=` (`take-order` or `dispatch-delivery`): `delivery_texts` (address, landmark, note) + the order's phone, masked by 13 V-1 for the caller; each read writes an `contact_viewed` audit row as `order-contact`. 2 statements | 12 new §6.3 Q5, §3.11; 13 V-1; 00 audit | S–M | `orders/queries/order-contact.ts` (hub), `takeaway/mask.ts` |
| **G-B9** | "Taken by Bina at 1:05 PM" in the drawer (Delivery*) | Placer id is on the order; no name / time on Q1 | Q5 (G-B8) + `placed_by_name`, `placed_at` | 12 Q5 | S | `orders/view/parts.ts` |
| **G-B10** | "Pays with Rs 2,000, bring Rs 260"; "2 customers pay with a bigger note" suggests the change float (DeliveryReady*, LoadCheck*) | No tender field at intake | `SubmitOrder.delivery.pays_with_minor?` (COD only, ≥ total), kept in `delivery_texts`-style hub state (not an event amount); rider slip prints "Bring change for Rs 2,000"; Q1 `change_needed_minor`. The float suggestion = Σ (pays_with − cash_due) rounded up to 500 — **owner question O-B4** | 12 §6.1 #1, R-6, Q1; 03c P-1 (b) | M | `takeaway/PayPanel.tsx` (note buttons) |
| **G-B11** | Print slip again (Delivery*, CameBack, DeliveryNotPaid) | Test 22 names "reprint needs `dispatch-delivery`", but no command or row defines it | `ReprintRiderSlip { order_id }` (`dispatch-delivery`), OUT keys only (a waiting delivery has no slip until dispatch — design shows it on Ready: **owner question O-B5**), 03c reprint job `is_reprint: true` | 12 §6.1 new #12, R-6; 03c P-1 | S | `takeaway/PrintSlip.tsx`, `takeaway/slips.ts` |
| **G-B12** | "Collect at the door instead" on a prepaid, unpaid delivery (DeliveryNotPaid) | `pay_plan` is set at submit only | `SetDeliveryPayPlan { order_id, pay_plan: 'cod' }` (`take-order`), WAITING / CAME_BACK, not billed; blacklisted customer → needs the `blacklisted_cod` permit as at submit (#7). Event `DeliveryPayPlanSet` | 12 §6.1 new #13, D-1 | S–M | `unpaid/AskManager.tsx` (permit wait) |
| **G-B13** | Pause an area until a time ("Old Town · Paused until 2:30 PM") (AreasPause) | Areas are cloud config (01 v2.21); no pause | Hub-local `SetAreaPause { area_id, until_ms \| null }` (`dispatch-delivery` or manager?), hub state; intake refuses a paused area (`422 DELIVERY_AREA_PAUSED { until }`) and the area list greys it — **owner question O-B1** | 12 new §3.x rule, §6.1 #1, §9 code; 01 (none — hub-only) | M | `live/availability.ts` (item 86'd pattern) |
| **G-B14** | Kitchen / Pass bag shows three states: **Paid**, **Not paid** (prepaid not yet paid), **Cash at the door** (COD) (KitchenPaid) | P-2: PAID / NOT PAID only | P-2 + the COD wording: unpaid COD → "CASH AT DOOR", unpaid prepaid → "NOT PAID". Needs `pay_plan` with the paid flag on the ticket and the Pass frame (0 extra statements: `delivery_keys` join already there) | 12 P-2; 03c P-1 (a) golden; 03b Pass | S | `pass/cards/marks.ts`, `print/render/kitchen-ticket.ts` |
| **G-B15** | "Ask a manager to blacklist this number" as a **tick** on the came-back sheet (CameBackWhy) | 13 B-1 / 13-Q12: a cashier only sees the text "Ask a manager"; no request kind | If the tick should reach a manager: a `blacklist_suggest` alert (no block) to `blacklist-customer` holders. If it is only the text: *client-only*. **Owner question O-B6** | 13 B-1; 01d (kind) | S | `unpaid/requests.ts` |

## Client-only (spec note in 12 §8, no hub change)

| # | Need (frames) | Note | Reuse |
|---|---|---|---|
| **G-B16** | Send with **5 s Undo**: "4 · Asad goes with D16 D18 D20 · Slips print in 4 s · Undo" (SendUndo) | The client waits 5 s before `DispatchTrip`; Undo = never sent; page hide sends at once (the takeaway hand-over rule, 02b-TK G-16). The trip id is minted at the tap, so a resend is idempotent (TRIP_ALREADY_EXISTS / `changed: false`) | `takeaway/handover.ts` (`UNDO_MS`, `flush`, `attach`) — generalise to a "delayed command" helper |
| **G-B17** | Multi-pick bags, per-area "Pick", the picked bar (N picked · To collect · Clear), every free rider becomes a Send button (BoardPicked*) | Selection state on the client from Q1 | new `delivery/board/pick.ts` |
| **G-B18** | Load check sheet: read each number, "D17 for Lake View is late and still here · Add", "2 areas on one trip" warning (LoadCheck*, LoadCheckMixed) | From Q1 (late, area, state) | `orders/send/SendDialog.tsx` (confirm sheet shape) |
| **G-B19** | "Later today" section (D25, 7:30 PM) | Q1 `promised_at` well after now (deliver-later, `deliver_at_ms`) grouped apart; threshold = kitchen not started | `order-screen/pickup.ts` |
| **G-B20** | Rush pill "Rush · 25" and the dense layout (BoardRush) | Same trigger as takeaway (`rush_open_orders`) counted on open deliveries — owner question O-B7 on the number | `takeaway/rush.ts` |
| **G-B21** | Empty board "No deliveries yet … New order" (BoardEmpty) | — | `takeaway/TakeawayHome.tsx` empty state |
| **G-B22** | What can't be done says why: "Not while it's out" on Add items / Change address / Cancel (DeliveryOut) | From Q1 state; the hub refusals stay the guard | `orders/view/LineActions.tsx` disabled-with-reason |
| **G-B23** | Change address preview: "New charge Rs 120, at the door by 1:51 PM" before Save (ChangeAddress) | `deliveryCharge` (`@pos/domain`, pure) + `travel_ms`; the hub's #5 result is the truth | `order-screen/preview.ts` |
| **G-B24** | Delivery charge preset buttons Free · 50 · 100 · 150 (DeliveryCharge) | Fixed client presets — owner question O-B8 (fixed or from the charge rules) | `OptionStepper.tsx` |
| **G-B25** | Tablet landscape (1280) and portrait (800) layouts, tabs Kitchen · Ready · Road (Board_1280, LoadCheck_1280, Board_800, BoardRoad_800, BoardPicked_800, DeliveryReady_800) | Layout only | `takeaway/styles.ts`, shell `.tk-tabs` |
| **G-B26** | Urdu board (Board_1920_ur): RTL, Urdu digits rule as takeaway | Strings `delivery.*` in `en.ts` / `ur.ts` | takeaway i18n pattern |
| **G-B27** | Screen tabs Takeaway · Parking · Dine in · **Delivery** · Cash desk · Manager tools; New order F2 | 05a S-1 `delivery` screen key (built, hidden until task 11) | `staff/shell/*`, `StaffApp.tsx` |

## Owner questions

| # | Question | Frames |
|---|---|---|
| O-B1 | Pausing an area: who may (cashier with `dispatch-delivery`, or manager only)? Does it refuse new orders for that area, or only warn? Hub-only (this branch) or cloud config? | AreasPause |
| O-B2 | "Back about": way back = way out (the area's ride time), or a branch setting? When is a rider "should be back … ago" — at `back_by`, or after a grace? | Board*, RidersToday |
| O-B3 | Who sees "Has Rs 7,450 to hand in" on the board: everyone on the Delivery screen, or only those who can settle rider cash (today the rule says no rider money on the board)? | Board* |
| O-B4 | "Pays with" note at intake: always asked, or optional? Should the change float be suggested from it automatically? | DeliveryReady, LoadCheck |
| O-B5 | Print slip again before the rider is sent (Ready state)? Today a slip prints only at dispatch. | DeliveryReady |
| O-B6 | "Ask a manager to blacklist": a real request to the manager, or only the words (13-Q12 says words)? | CameBackWhy |
| O-B7 | Rush on the delivery board: same 15 open as takeaway, or its own number? | BoardRush |
| O-B8 | Charge presets 50 / 100 / 150: fixed, or taken from the branch's charge rules? | DeliveryCharge |
| O-B9 | First name of the customer on the board for every cashier (not just the placer)? Today 13 V-1 shows a name only to the placer or `branch` scope. | Board* (G-B1) |

## Mapping (frame → screen / component → data)

| Frame(s) | Screen / component | Data |
|---|---|---|
| Board_1920_en, Board_1280_en, Board_800_en, Board_1920_ur, BoardRush_1920_en, BoardEmpty_1920_en | Delivery board: shell + sections (kitchen, later today, ready by area, came back) + riders lanes | Q1 (+ G-B1 … G-B5); `delivery_board_changed`; snapshot areas |
| BoardRoad_800_en, RidersToday_1920_en | Riders lanes / who-is-in sheet | Q1 riders (G-B4, G-B5) |
| BoardPicked_1920_en, BoardPicked_800_en | Pick bar + rider Send buttons | Q1; client selection |
| LoadCheck_1920_en, LoadCheck_1280_en, LoadCheckMixed_1920_en | Load check sheet | Q1; #2 `DispatchTrip` with `float_minor`; G-B10 |
| SendUndo_1920_en | Undo toast | delayed #2 (G-B16) |
| BoardFind_1920_en | Find by phone | G-B7 |
| AreasPause_1920_en | Areas sheet | snapshot areas; G-B13 |
| DeliveryReady_1920_en, DeliveryReady_800_en, DeliveryOut_1920_en, DeliveryNotPaid_1920_en, CameBack_1920_en | Delivery drawer | Q1 row; G-B8/G-B9 contact; 05 bill read; #3 / #4 / #5 / #6; G-B11, G-B12 |
| CameBackWhy_1920_en | Came-back reason sheet | #4 (+ G-B15) |
| ChangeAddress_1920_en | Change address sheet | #5; 13 saved addresses; `deliveryCharge` preview |
| CancelDelivery_1920_en | Cancel sheet | 02b `RemoveItems` / 04 void request (D-5); `ReturnFromInvoice` (D-6) |
| DeliveryCharge_1920_en | Charge sheet | #6 |
| KitchenPaid_1280_en | Pass bag / kitchen ticket mark | P-2 (+ G-B14) |

## Reuse plan

- **Shared as is:** the shell and screen tabs (`staff/shell/*`, `.tk-top` / `.tk-tabs` / `.tk-live`), sheets and steppers (`orders/sheets/*`), reason chips and notes, the bill read and order view (`unpaid/useBillRead.ts`, `orders/view/*`), manager-request flow (`unpaid/AskManager.tsx`, `unpaid/requests.ts`), Pass cards and readiness (`pass/cards/*`), money formatting (`orders/money.ts`), the late timer (`orders/late/*`), the command queue / send path (`orders/send/*`).
- **Needs a delivery arm (a prop or an `order_type` case, not a copy):** `takeaway/queue-model.ts` + `QueueRail.tsx` (grouping by area, the D-token, Q1 as the source), `takeaway/handover.ts` (generalise the 5 s undo to any delayed command — G-B16), `takeaway/rush.ts` (count deliveries), `takeaway/mask.ts` (customer name on the board), `takeaway/PrintSlip.tsx` / `slips.ts` (rider slip reprint), `takeaway/PayPanel.tsx` step buttons (change float), `takeaway/TokenView.tsx` → the delivery drawer (items, Add items, actions with reasons), `pass/cards/marks.ts` (three-state mark, G-B14), `pass/order-filter.ts` (delivery counted as takeaway today → its own chip).
- **New:** `features/staff/orders/delivery/` — board layout with the rider lanes timeline, pick bar, load-check sheet, find-by-phone, areas sheet, change-address sheet, came-back sheet; hub Q4 `delivery-find`, Q5 `delivery-contact`, #12 reprint, #13 pay plan, area pause.
