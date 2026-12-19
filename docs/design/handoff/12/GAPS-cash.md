# Module 12 Delivery · Rider cash, Manager and customers, Phones and paper: gaps

This file is the gap list for three pages of the owner's canvas "Delivery and Customers" (31 frames):

- **Rider cash:** RiderReturn*, Settle*, DebtRepay, BuyerId.
- **Manager and customers:** DayClose, Insight, CustomerSheet, CustomerSearch, BlacklistAdd, Backfill, CustomerMasked.
- **Phones and paper:** Approve*, Rider*, Slips; the tablet RiderReturnFix_1280; the Urdu twins.

It uses the format of `docs/design/handoff/02b-tk/GAPS.md`. It was checked against:

- `12_Delivery_Spec_v1.4.md`, `13_Customers_Spec_v1.1.md`, `05_Billing_Spec_v1.0.99.md`, `03c_Printing_Spec_v1.0.39.md`;
- the hub (`apps/hub/src`) and the client (`apps/client/src`) on `lane-05/delivery-12` @ `b5562bd7`.

**CLAUDE.md:** every row is spec-first. Bump the named spec, then the plan, then the code.

**How each row is marked:**
- **exists:** built, with the command or query named.
- **spec'd, not built:** spec'd in 12 v1.4 but not built in the hub yet. Task 10 is #8 – #10, Q2 `rider-cash`, the settlement slip, BL-4 and the shift / Z rows. Task 12 is the rider app (L).
- **client-only:** no hub change, but a spec note in 12 §8, because 12 §8 says PROPOSED frames wait for a spec row.
- **GAP:** needs a spec change and usually a hub change.

**Reuse column:** the built client or hub code to reuse (path), or "new". The owner noted on 2026-12-20 that this design is close to the takeaway screen and the 05 desk.

**PROPOSED frames in this set:**
- SettleExact (note-by-note counting);
- SettleDoneBack (send the came-back bag again from the done card);
- Insight;
- Slips;
- RiderStop, RiderWhy, RiderList, RiderEnd (all "PROPOSED, LATER").

12 §8 already names "note-by-note counting", "one-screen rider return", "bring change" and "rider app" as PROPOSED.

## Conflicts with owner rulings (fix the frames first)

| # | Frame | Design says | Ruling | Fix |
|---|---|---|---|---|
| **C-1** | SettleShort_1920_en, SettleShort_1920_ur, ApproveShort_390_en (the "Short today Rs 150" fact) | "Faisal is Rs 150 short today. **Over Rs 100, a manager decides.**" Under the limit the cashier would settle alone. | **12-Q37 (owner 2026-12-19):** every short of any amount above 0 goes to a manager. There is no threshold, and the `short_threshold_minor` setting is removed (12 v1.4 S-6). | Change the copy to "Every short goes to a manager." "Short today" may stay as a fact on the card: Q2 has `short_today_minor`. |
| **C-2** | SettleShort_1920_en | The title says "Rs 150 short: over the day limit". | Same as C-1. | Retitle the frame, e.g. "Rs 150 short: a manager decides". |

## Gaps

| # | Need (frames) | Today | Change | Spec(s) | Size | Reuse |
|---|---|---|---|---|---|---|
| **G-M1** | **Desk rail "Riders" list**, one row per rider (RiderReturn*, Settle*, DebtRepay, BuyerId, SettleDone*, RiderReturnFix_1280). Each row shows the name, the number of orders, the amount to hand in, and either "is back", "Left 12:18 PM", "Should be back 14 min ago" or "Back about 1:46 PM". | **spec'd, not built (task 10):** Q2 `rider-cash` gives `out_since`, `out_now`, `deliveries`, `should_bring_minor`, `floats`. There is no expected-return time and no "is back" state. | **GAP:** Q2 per rider gains `expected_back_at` = the latest `promised_at` of the trip's keys + that area's `travel_ms` (memory, 0 statements). The client draws "Should be back n min ago" when the time is past. "Is back" is the client's own selection (the rider is in front of the cashier); no hub state. | 12 §6.3 Q2 | S | Rail: `features/desk/Rail.tsx` (`TYPE_ICON.delivery = 'bike'` exists) + `desk/parts.tsx` (`Money`, `Chip`, `Sec`). Clock: `desk/format.ts` `clockText`. **Variant** of the rail. |
| **G-M2** | **One-screen return**, "Only tap what went wrong" (RiderReturn, RiderReturnFix, RiderReturnBack, RiderReturnFix_1280). Each order defaults to Delivered. Taps: Came back + reason chips, Paid another way (Wallet / Bank transfer + transaction number), Refused an item, Buyer ID. A row still OUT reads "Still marked out. Settling marks it delivered." | **Spec'd.** #8 step 2 marks OUT keys delivered. #8 `door_paid[]` (S-12), `buyers[]` (D4-M1). Refused item → comp request (CH-5). Came back is #4 `MarkDeliveryCameBack` (**exists**), but S-2 refuses a came-back key in #8. 12 §8 lists "one-screen rider return" as PROPOSED. | **client-only + spec note:** a Came-back tap sends #4 first (`came_back_id` minted on tap). Settle then sends #8 without that order (S-2). No hub change. The chip set is the 12 came-back reasons (built in #4). | 12 §8 RiderSettle row (note) | S | #4 is built (`apps/hub/src/delivery/commands/mark.ts`). The reason chips follow the came-back reasons of `mark.ts`. The buyer sheet is `features/billing/BillSheets.tsx` `BuyerSheet` + `acceptedBuyerTypes` (as-is, `onUse` feeds `buyers[]`). **New** row component. |
| **G-M3** | **Paid another way**: wallet or bank transfer, with the transaction number (RiderReturnFix, RiderReturnFix_1280: "Paid another way · TX 48K291"). | **spec'd, not built:** S-12 `door_paid?: [{ order_id, mode_id, reference }]`, wallet modes only. | "**Bank transfer**" must be a branch payment mode that S-12 accepts. **Owner question OQ-M1.** | 12 S-12 | — | The mode list as in `features/desk/flows/Payments.tsx`. |
| **G-M4** | **Change money given at 12:18 PM Rs 2,000** (every settle frame). | **spec'd, not built:** Q2 `floats: [{ trip_id, float_minor, dispatched_at }]`. The float is part of `should_bring`. | — | 12 §6.3 Q2, S-3 | — | new |
| **G-M5** | **"Faisal owes Rs 150 from 8 Dec · Repay"** strip, and **pays back** with Takes now / Still owes (DebtRepay). | **spec'd, not built:** Q2 `receivables` + #9 `RepayRiderShort` (partial allowed). #10 Write off is not drawn. | Add a Write off button for `close-shift-for-others` holders (12 §8 asks "Repay / Write off"). Design-only fix. | 12 #9, #10, §8 | — | Amount pad: `features/desk/flows/Petty.tsx` (cash in / out sheet) **variant**. |
| **G-M6** | **Count notes / Type amount** toggle. Rows 5,000 … 10 + Coins, Rider gave, Left to count, Exact Rs 0, Short by (RiderReturn*, SettleExact **PROPOSED**, SettleShort …). | Not spec'd: 12 §8 lists "note-by-note counting" as PROPOSED. #8 takes `given_minor` only. | **client-only + spec note:** the counts stay on the device. Only `given_minor` is sent, and no note counts are stored (unlike 05 shift notes). Owner may want them on the settlement slip (OQ-M2). | 12 §8 | S | `features/desk/shift/ShiftClose.tsx` note pad (`COUNT_NOTES`, `NOTE_KEY`, counts state) + `desk/format.ts` `COUNT_NOTES`. **Extract** a shared `NoteCount` component (today it is inside ShiftClose). |
| **G-M7** | **Short-reason chips:** Counted wrong / Gave wrong change / Lost it / Other, then **Ask a manager** (SettleShort, SettleShort_ur). | **spec'd, not built:** `short_reason_code` ∈ `counted_wrong`, `change_given`, `lost`, `other`, plus a note (S-6). | Copy only (and C-1). | 12 S-6 | — | `features/desk/reason-note.tsx` (as-is). |
| **G-M8** | **Waiting for Imran 0:24**, "Give the cash back to Faisal until the answer comes", Take back and count again (SettleWaiting). | **spec'd, not built:** #8 returns `{ pending }`; the cashier can withdraw the request (12-Q28); the rider keeps the cash (owner 12-Q17). | — | 12 S-6, §3.9 | — | `features/alerts/waiting-for.ts`, `features/alerts/request-stack.ts` (the requester side of 05 discount / void requests): **as-is**. |
| **G-M9** | **Answered: "Imran says: Faisal owes Rs 150 · Now take the cash and settle"** (SettleApproved). | **spec'd, not built:** S-7 `RiderShortApproved` with `book_as_owed`. A second #8 with `short_approval_alert_id`. | — | 12 S-7 | — | The requester's answered state: as 05 discount `request-stack.ts`. |
| **G-M10** | **Refused item: waiting for Imran** on the row; Settle waits (SettleRefused). | **Spec'd:** CH-5 comp request; S-5 pre-check `comp_pending` refuses. Lane C built CompLine on DELIVERED (task 9). | — | 12 CH-5, S-5 | — | 05 comp request client in `features/desk/DeskScreen.tsx` (the Undo-a-free-item / comp request path): **variant** (from a delivery row). |
| **G-M11** | **Settled · 4 orders closed · Rs 7,450 in the drawer · Next: Naveed** (SettleDone). | **spec'd, not built:** #8 result. | client-only | 12 §8 | — | `features/desk/flows/Paid.tsx` (done card): **variant**. |
| **G-M12** | **Settled, and the bag that came back goes straight out again** (SettleDoneBack **PROPOSED**): D6 Came back · Wrong address · New address / Open. | #5 `SetDeliveryAddress` **exists**; a came-back key can be dispatched again (R-2). | **client-only + spec note:** links to the board's Change address and Send. | 12 §8 | S | #5 is built. The client is the board's Change address frame (other gaps file). |
| **G-M13** | **Buyer ID needed: D4 is over the limit…**, Buyer ID field, "Customer won't give it, ask a manager" (BuyerId). | **Spec'd:** S-5 pre-check `BUYER_ID_REQUIRED`, #8 `buyers[]`. `WaiveBuyerId` with `{order_id}` **exists** (lane C). | — | 12 S-5, #8; 05 BL-0 | — | `features/billing/BillSheets.tsx` `BuyerSheet` (+ `acceptedBuyerTypes`, `BuyerOutcome` waived): **as-is**, with the order as `billRef`. |
| **G-M14** | **Day close: what delivery still owes** (DayClose). The rows are listed below the table. | **Spec'd** §3.9: <br>• not settled → 05 `unbilled_orders` + `CarryOverOrders` (**exists**); <br>• cancelled waiting / `rider_short` → 05 `requests_open` (**exists** in 05; the kinds are in `MANAGER_REQUEST_KINDS`); <br>• open float and refund owed → warnings **spec'd, not built (task 10)**. <br>Lane C left 18b's day-close warning (lane-10 file). | The row grouping "Riders" with rider names is new. The 05 unbilled list has no rider name: either add `rider_name` to 05's unbilled rows for delivery keys (S), or the client reads Q1 / Q2 (owner pick; OQ-M3). | 12 §3.9; 05 day-close checklist | S | `features/desk/manager/DayClose.tsx`, `manager/day-check.ts` (`heldText`, `heldRefusal`): **variant** (delivery rows). |
| **G-M15** | **Delivery, last 7 days / 30 days** (Insight **PROPOSED**): orders, trips, orders per trip, late % (72 / 512), rider short, still owes, late by area, why orders came back, short by rider. | Nothing. No "late" definition is stored. `delivered_at` comes from #3 / #8 (set at settle when nobody tapped Delivered), so "late" would be wrong for every untapped delivery. | **GAP:** a new query `delivery-insight?days=7\|30` (`blacklist-customer`? or a manager permission; **owner question OQ-M4**). It needs 1 aggregate per block over `delivery_keys`, `delivery_trips`, the came-back reasons and the short ledger, plus an index on `delivery_keys(business_date)`. Or an **owner-view (07)** page from the cloud copy instead. **Owner question OQ-M5**: what "late" means (`delivered_at > promised_at` when tapped, else unknown?). | new 12 §6.3 Q3 (or 07) | M | **new** (owner-view tiles: `features/owner-view/*` if 07). |
| **G-M16** | **The customer, full view on the order screen** (CustomerSheet_en / _ur). <br>• Deliver to: saved addresses with landmark, New address. <br>• **Ordered before**: amount, date, items, **Repeat**. <br>• Menu with per-item wait. | 13 Q1 `customer-by-phone` **exists** (card, addresses, newest 5 open blacklist entries). <br>13 Q2 `customer-view` `last_orders` gives `{ order_id, order_type, token, placed_at }` only: **no lines and no amount**. <br>02b `customer-orders` (02b-TK G-4) is spec'd but **not built** (only its projection columns exist). | **GAP** (or wait for 02b G-4): build 02b `customer-orders` (last 3 with lines and total, flags for items gone from the menu), readable with `take-order` for the phone typed. 13 row Q-3 already points there. | 02b §6.18b (G-4), 13 Q-3 | M | Order screen: `features/staff/orders/order-screen/*`. Phone field: `CustomerRow.tsx` (**variant**: delivery adds addresses). Menu + waits: as takeaway (`orders/takeaway/TakeawayHome.tsx`, `stations-live`). **Repeat is new** (no client Repeat today). |
| **G-M17** | **Manager tools → Customers**: search list with **order count** and a **Pay first** tag; the sheet with phones (Main / Make main / Remove / Add phone), addresses (Edit / Add), the blacklist history with dates and reasons, last orders with items, **Lift the blacklist** (CustomerSearch, BlacklistAdd). | **Exists** in the hub: Q3 `customer-search` → `{ customer_id, name, primary_phone, blacklisted, open_entries }` (**no orders_count**). Q2 `customer-view`. Commands #3 `AddCustomerPhone`, #4 `RemoveCustomerPhone`, #5 `SetPrimaryCustomerPhone`, #6 / #7 / #8 addresses, #10 `LiftCustomerBlacklist`. **No client screen.** | **GAP (S):** Q3 items gain `orders_count` (the same `customer_orders` count as Q2's window), 1 more join in the page `IN`. The last orders' **items**: as G-M16 (`customer-orders`), or drop the items from the frame. | 13 §6.2 Q3, Q2 | S | **New** client screens under `features/desk/manager/` (ManagerHome tab "Customers", `ManagerHome.tsx`). Masks: `features/staff/orders/takeaway/mask.ts` (phone mask; 13 V-2 shape differs, `0300•••••34`; `maskCard` in `@pos/domain` is the source). |
| **G-M18** | **Blacklist this number**: reasons Refused at the door / Not found / Fake order / Other; "They can still order, but they pay first." (BlacklistAdd). | **Exists:** #9 `BlacklistCustomer` (reasons `refused`, `not_found`, `wrong_address`, `fake_order`, `other`). The frame lacks Wrong address (design fix). Pay-first on blacklist is 12 (COD needs a permit, #7, **exists**). | — | 13 #9, B-1 | — | `features/desk/reason-note.tsx` (as-is). |
| **G-M19** | **Backfill customers**: Customers made 353, Orders linked 1,302, orders left 1,798, Start (Backfill). | **Exists:** `BackfillCustomers` (`apps/hub/src/customers/backfill.ts`) and the admin page `features/admin/customers/Backfill.tsx` (H-2). | — | 13 #11, H-2 | — | `features/admin/customers/Backfill.tsx` **as-is** (check copy against the frame). |
| **G-M20** | **The same customer, hidden for the role** (CustomerMasked_1280): name `S•••`, phones `0300•••••34` "Hidden for your role", addresses area + `•••••` + **Last used 3 Dec**, "You can pick it. The address stays hidden." | **Exists:** 13 V-1 / V-2 `maskCard`. Addresses carry `last_used_at` (`customer-queries.ts:73`). Picking a masked address is 12 #1 `address_id` (**exists**). | — | 13 V-1, V-2; 12 #1 | — | `maskCard` (`@pos/domain`); order screen as G-M16. |
| **G-M21** | **Manager's phone: rider short card**: Should bring / Rider gave / Short by / Short today, the reason, the cashier's note in quotes, then **Faisal owes it / Approve as a loss / Reject** (ApproveShort_en / _ur). | **Spec'd:** 01d answer card `rider_short` (12 §8, P task 11): Approve as loss / as owed → `decision_values.book_as_owed`; `note_now` shown (H4-m15). The kind is in `kinds.ts`; `AnswerRequest.decision_values` **exists** (task 1d, test 51). | Client: add `rider_short` to `FACT_KINDS` and facts. | 12 §8, D-1 | S | `features/alerts/AnswerSheet.tsx` + `request-facts.tsx` (`FACT_KINDS`, `factsOf`, `factsLine`): **variant** (a 3-button answer; today Approve / Reject). |
| **G-M22** | **PIN on the manager's own phone** (ApprovePin). | **Exists:** `REQUEST_PIN_REQUIRED` → `PinStep`. | — | 01d | — | `features/alerts/PinStep.tsx` `PinStep` / `PinKeys`: **as-is**. |
| **G-M23** | **Allow cash once for a blacklisted number**: "Allow cash for D•••?" with the dates and reasons, "For this order only, until today's close", Allow once / Reject (ApproveCash). | **Exists:** #7 `RequestBlacklistedCod` + `BlacklistedCodApproved` and the SubmitOrder permit check (lane A, test 24). The alert carries the masked name, the open count and the newest reason. | The frame shows **two** dated reasons; the alert carries only the newest. Either widen the alert to the newest 2 `{reason, at}` (S), or show one. **OQ-M6.** "Until today's close" matches the permit's expiry (reason `expired`). | 12 #7 | S | `AnswerSheet.tsx` + `request-facts.tsx`: **variant** (`blacklisted_cod` facts). |
| **G-M24** | **Rider slip** (Slips **PROPOSED**). The frame shows: <br>• "by 1:45 PM"; <br>• the customer **name** Rania; <br>• `NOTE: Call at the gate`; <br>• **Delivery charge Rs 100**; <br>• COLLECT CASH + Wallet; <br>• "**THEY GIVE 2,000 - BRING CHANGE 260**"; <br>• "Rider Asad · **1 of 3 bags**". | **Exists** (03c P-1 b, golden `rider-slip-collect`): area + dispatch time, address, landmark, phone, items, COLLECT with door prices. It is by rule: **no customer name**, **no charge line**, no rider, no bag count. | **GAP (S–M):** <br>(a) promised time instead of / beside the dispatch time; <br>(b) the order note; <br>(c) the rider's first name and "n of m" bags of the trip; <br>(d) the charge line. <br>(a)–(d) are a 03c P-1 (b) change + goldens. <br>(e) **Bring change**: a new `SubmitOrder.delivery.tender_minor?` ("they give 2,000"), on the board and the slip (12 §8 lists "bring change" as PROPOSED). That is 12 #1 + D-texts or the payload, and 02b. **Owner questions OQ-M7** (name on the slip; the charge line on the slip). | 03c P-1 (b); 12 #1, R-6 | S + M | `apps/hub/src/print/render/rider-slip.ts` `buildRiderSlipDoc`, `collectLines`: **variant**. Goldens `apps/hub/test/print/golden/rider-slip-*.txt`. |
| **G-M25** | **Settlement slip "RIDER CASH"** (Slips): rider, time, per order amount (D5 paid 0), change money, SHOULD BRING, RIDER GAVE, SHORT - RIDER OWES, Counted by, Approved by. | **spec'd, not built (task 10):** 12 P-1 "settlement slip docs + goldens", test 25. | Fill the 03c doc from the frame (fields match `RiderSettled` + the approval). | 03c P-1; 12 #8 | — | New 03c doc; render helpers as `rider-slip.ts`. Client reprint: `features/print/*`. |
| **G-M26** | **Rider phone: next stop** (RiderStop, PROPOSED LATER): "At the door by 1:35 PM", D12, name, items count, area, address, landmark, Collect Rs 2,840, **Give back Rs 160**, Call, Couldn't deliver / Delivered. | **spec'd, not built (task 12, L):** §6.4 `my-trips`, #3 / #4 by the rider, door payments §6.5. | **Give back** needs G-M24 (e) tender. **Call** needs the rider to see the phone (12 contact audience: rider = OUT keys of own trip; check §3.11). | 12 §6.4, §3.11 | L | new (`apps/tablet` / rider app shell) |
| **G-M27** | **Couldn't deliver: what happened?** (RiderWhy, LATER): Not found / Refused at the door / Wrong address / Changed their mind / Other. | **spec'd, not built (L):** #4 by the rider (`checked-in-handler`). The reasons match the built #4. | — | 12 #4, §6.4 | — | Chips as G-M2 |
| **G-M28** | **What's left, without signal**: "No signal. Taps are saved and sent at the restaurant.", Paid D10 "Saved on this phone" (RiderList, LATER). | **spec'd, not built (L):** rider commands queueable (§6.4, `RecordDoorPayment` queueable). The Android command queue moves to 06 (CLAUDE.md stack). | Depends on 06's Android queue. | 12 §6.4; 06 | L | Command queue: `features/staff/offline/*` (the Windows IndexedDB queue, D56) as the model. |
| **G-M29** | **Trip finished: what to hand in**: Rs 5,520 = cash from customers Rs 4,520 + change money Rs 1,000; bags to bring back 0 (RiderEnd, LATER). | **spec'd, not built (L):** Q2's `should_bring` per rider; `my-trips` per trip. "Bags to bring back" = came-back keys of the trip. | — | 12 §6.4 | — | new |
| **G-M30** | **Settle on a tablet** (RiderReturnFix_1280). | #8 needs `settle-rider-cash` + `take-payment` and the caller's **own open drawer shift** (S-1). The desk rail Riders is a cashier-kiosk desk part (12 §8). | **OQ-M8:** is settling on a tablet in scope? If yes, it needs a tablet with a drawer shift (05 already allows shifts per device) and the desk Riders part on the tablet layout. | 12 S-1, §8; 05a S-1 | S | Desk tablet layout, if 05 desk has one (`features/desk/devices/*`). |

**No gap (already available):**
- Came back with a reason (#4) and the address change (#5): `delivery/commands/mark.ts`, `address.ts`.
- `WaiveBuyerId` for a delivery order (lane C).
- The `blacklisted_cod` permit and its expiry.
- Customer phone lookup (13 Q1).
- Masked cards (13 V-2).
- The Backfill page.
- PIN answers on the manager's phone.
- Carry over at day close (05).
- Audit labels for `rider_short_*` and `blacklisted_cod_*` (`features/audit/labels.ts`).

## Owner questions

| # | Question | Frames |
|---|---|---|
| OQ-M1 | Is "Bank transfer" a branch payment mode that a rider's customer can pay at the door (S-12 allows wallet modes only)? | RiderReturnFix |
| OQ-M2 | Should the note-by-note count be printed on the settlement slip or kept? Today nothing is stored; only the total is sent. | SettleExact, Slips |
| OQ-M3 | Day close "Riders" group: show the rider's name on each unsettled delivery? It needs a field on 05's unbilled list, or the screen reads the delivery queries. | DayClose |
| OQ-M4 | Who sees "Delivery, last 7 days": the shift manager on the hub (Manager tools), or the owner in the owner view (cloud)? | Insight |
| OQ-M5 | What counts as **late**: delivered after the promised time, using the Delivered tap? An untapped order only gets its time at settle, so its lateness is unknown. Measure from dispatch, or drop "late" until the rider app sends the real time? | Insight |
| OQ-M6 | The cash-once card shows two past reasons with dates; the request carries the newest only. Show one, or carry the newest two? | ApproveCash |
| OQ-M7 | Rider slip: print the customer's first name (03c keeps names off it today) and the delivery charge line? Add "they give 2,000, bring change 260" (needs the cashier to type what the customer will pay with)? | Slips, RiderStop |
| OQ-M8 | Settle riders on a tablet too, or only at the cash desk? | RiderReturnFix_1280 |

## Mapping (frame → screen / component → data)

| Frame | Screen / component | Data |
|---|---|---|
| RiderReturn, RiderReturnFix(_1280), RiderReturnBack | Desk → Riders rail → RiderSettle (one-screen return) | Q2 `rider-cash`; #4 `MarkDeliveryCameBack`; #8 `SettleRider` (`door_paid`, `buyers`) |
| SettleExact, SettleShort(_ur) | RiderSettle count pad + short block | Q2 `should_bring_minor`, `short_today_minor`; #8 `given_minor`, `short_reason_code` |
| SettleWaiting, SettleApproved | RiderSettle pending / answered | #8 `{ pending }`; 01d alert state; `RiderShortApproved` |
| SettleRefused | RiderSettle row blocker | Q2 `blocker`; 05 comp request |
| SettleDone, SettleDoneBack | Done card | #8 result; Q2 `came_back`; #5 |
| DebtRepay | Repay sheet | Q2 `receivables`; #9 (#10 Write off) |
| BuyerId | BuyerSheet | S-5 `BUYER_ID_REQUIRED`; #8 `buyers`; `WaiveBuyerId` |
| DayClose | Manager → Close the day (delivery rows) | 05 day-close checks (`unbilled_orders`, `requests_open`), 12 §3.9 warnings |
| Insight | Manager / owner view (OQ-M4) | new `delivery-insight` (G-M15) |
| CustomerSheet(_ur), CustomerMasked | Delivery order screen, customer panel | 13 Q1 `customer-by-phone`; 02b `customer-orders` (G-M16); `maskCard` |
| CustomerSearch, BlacklistAdd | Manager → Customers list + sheet | 13 Q3 `customer-search`, Q2 `customer-view`; #3 – #10 |
| Backfill | Hub admin → Backfill customers | 13 #11 `BackfillCustomers` |
| ApproveShort(_ur), ApprovePin, ApproveCash | Phone answer card | 01d `AnswerRequest` (+ `decision_values`), PIN step; kinds `rider_short`, `blacklisted_cod` |
| RiderStop, RiderWhy, RiderList, RiderEnd | Rider app (L) | 12 §6.4 `my-trips`, #3 / #4, §6.5 `RecordDoorPayment` |
| Slips | 03c docs | rider slip (`rider-slip.ts`), settlement slip (task 10) |

## Reuse plan

**Shared as-is:**
- `PinStep` / `PinKeys` (`features/alerts/PinStep.tsx`);
- `BuyerSheet` + `acceptedBuyerTypes` (`features/billing/BillSheets.tsx`);
- `reason-note.tsx` (short reasons, blacklist reasons, came-back "other" note);
- `waiting-for.ts` / `request-stack.ts` (the pending / answered requester state);
- desk `parts.tsx` (`Money`, `Rs`, `Chip`, `Sec`, `Kbd`) and `format.ts`;
- the Backfill admin page;
- audit labels;
- `maskCard` (`@pos/domain`).

**Needs a delivery variant (a prop or an arm):**
- `desk/Rail.tsx`: a Riders section; the type icon exists.
- `desk/shift/ShiftClose.tsx` note pad: **extract** `NoteCount` and use it in both ShiftClose and RiderSettle.
- `desk/flows/Paid.tsx`: the done card.
- `desk/flows/Petty.tsx`: the amount sheet, used for Repay and Write off.
- `desk/manager/DayClose.tsx` + `day-check.ts`: delivery rows.
- `alerts/AnswerSheet.tsx` + `request-facts.tsx`: the `rider_short` (3 answers) and `blacklisted_cod` facts.
- The 05 comp request from a delivery row.
- The takeaway order screen and `CustomerRow.tsx`: the delivery customer panel and addresses (other gaps file).
- `print/render/rider-slip.ts`: the G-M24 fields.

**New:**
- RiderSettle one-screen return (the row component with the "what went wrong" taps);
- Manager → Customers list and sheet;
- Repeat an old order (needs 02b `customer-orders`);
- the Insight page;
- the settlement slip doc;
- the rider app (L).
