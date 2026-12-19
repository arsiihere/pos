# Module 12 · Delivery: "Taking a call" and "Tablets" pages, gaps

**Source:** the owner's design canvas "Delivery and Customers" (version `1797720096-8e50`, 2026-12-13).

**Frames covered:**
- **Taking a call:** Main, OrderNew, OrderRegular, OrderNewCustomer, OrderAlreadyOpen, OrderPayFirst, OrderPermitWait, OrderRush, OrderOffline, OrderEnglish, OrderHeld, OrderSent, TakeawayStrip, StripSend.
- **Tablets:** OrderReadBack_1280, OrderMasked_1280, OrderRegular_800, OrderCart_800, and the Urdu twins OrderReadBack_1920_ur and OrderRegular_800_ur.

**Specs checked:**
- 12 Delivery v1.4 (lane-local).
- 13 Customers v1.1.
- 02b Ordering v1.0.69, including its 02b-TK rows.

**Code checked:** the hub (`apps/hub/src`) and the takeaway client (`apps/client/src/features/staff/orders/*`) at `lane-05/delivery-12` `b5562bd7`.

**Rules:**
- Per CLAUDE.md, every GAP row is **spec-first**: bump the named spec, then the plan, then the code.
- A *client-only* row needs no hub change, only a note in the spec's client contract (§8).
- 12 §8 says the PROPOSED frames are **not built until a spec row carries them**. These rows are those spec rows.

**Owner addition (2026-12-20):** the design is close to the takeaway screen, so the **Reuse** column names what the takeaway build already has. 12 §8 already requires that delivery "reuses the generic order screen … and turns takeaway-only branches into generic ones — never a copy".

## Rows

**Legend:** E = exists (spec and hub); C = client-only; **G** = gap.

| # | Need (frames) | Kind | Today | Change | Spec(s) | Size | Reuse |
|---|---|---|---|---|---|---|---|
| G-C1 | Order-type tabs Takeaway / Parking / Dine in / **Delivery**, plus Cash desk and Manager tools in the top bar; "Live" / "Hub offline" pill; clock; signed-in person (all) | E | 05a S-1 screen key `delivery` (8th) offered on cashier kiosks and tablets. Hidden in the staff shell until task 11 | Unhide the tab when task 11 lands. No hub change | 05a S-1 (built), 12 §8 | S | `features/staff` shell tabs; `ServeChoice`-style top bar of `OrderScreen.tsx`; the hub-state pill the takeaway screen already shows |
| G-C2 | Phone first, then a customer chip: name, **"14 orders"**, red Pay first badge with dates and reasons (OrderNew, OrderRegular, OrderPayFirst, OrderMasked) | **G** (count only) | 13 Q1 `customer-by-phone` returns `CustomerCard` (name, masked phones, addresses, blacklist entries with dates and reasons). **No order count.** Q2 `customer-view` has `totals.orders_count` but needs `view-customer-contact` | Q1 adds `orders_count` (a COUNT in statement (1) over `customer_orders`, same statements) | 13 §6.2 Q1, §8 phone field | S | `order-screen/CustomerRow.tsx` (name + phone row, +92 mask, `contact.ts` `phoneBad`) gets a delivery arm: phone first, the chip below. New hook `useCustomerByPhone` (300 ms debounce, 13 §8). No client calls `customer-by-phone` yet |
| G-C3 | "Ordered before": the last 2 orders with lines, total, date, **Repeat** (OrderRegular, OrderAlreadyOpen, OrderRegular_800) | E-spec / not built | 02b v1.0.25 §6.18b `customer-orders` (02b-TK G-4) and 12 row Q-3 ("reads the customer link … 2 statements") are specified. **The hub query is not registered**, so no client uses it | Build 02b §6.18b with 12 Q-3 (the customer link). No new spec row | 02b §6.18b; 12 annex Q-3 | M (build) | new `RepeatList` in the order screen; the cart's add-line path (`cart.ts`) for each repeated line; menu-gone lines flagged per 02b m-3 |
| G-C4 | **"D12 is already open for this caller"**: with Owais · left 1:05 PM · at the door by 1:35 PM · Open D12 (OrderAlreadyOpen) | **G** | Neither Q1 nor `delivery-board` (no phone; 12 §3.11) links an open delivery to the caller | Q1 adds `open_deliveries: [{ order_id, token_label, state, rider_name?, dispatched_at?, promised_at }]` (≤ 3; one more statement over `customer_orders ⨝ delivery_keys` open). Only for `take-order` holders, as the board already shows the same fields. **Owner question CQ-1** | 13 §6.2 Q1; 12 §6.3 | S–M | new banner above the address picker; "Open" goes to the One-delivery view (board page, lane 2) |
| G-C5 | Saved addresses: "Deliver to" list (area, house, landmark), "New address" (OrderRegular, Main, OrderReadBack_1280) | E | Q1 `addresses[]` with `area_name`, `address_text`, `landmark`, `last_used_at`. #1 `delivery.address_id` xor `address_text` | — | 13 §3.5, §6.2; 12 §6.1 #1 | — | new `AddressPicker` (radio list); no takeaway equivalent |
| G-C6 | Masked caller: "S•••", addresses "•••••" with **Last used 3 Dec**, "You can pick it. The address stays hidden." (OrderMasked_1280) | E | 13 V-1 / V-2 masking on the hub; `last_used_at` in the card; owner 13-Q3 (masked picker = label + area + last used) | — | 13 §3.7, §8 | — | `AddressPicker` masked arm; `takeaway/mask.ts` `hideName` for the header chip |
| G-C7 | New customer: Name, Area (searchable), House and street, How to find it, **Save for next time**, "Saved when you send the order" (OrderNewCustomer, OrderOffline, OrderEnglish) | E | #1 payload (`customer_name`, `area_id`, `address_text`, `landmark`, `save_address`). 13 find-or-create at submit (§3.4); result `address_saved`; 5-address cap message (12 §8) | — | 12 §6.1 #1, §8; 13 §3.4, §3.5 | — | `CustomerRow` delivery arm plus a new `NewAddressForm`; the "5 already, ask a manager" string from 12 §8 |
| G-C8 | **Area found by a nickname**: typed "Clock Tower" finds **Old Town** "also called Clock Tower" (OrderNewCustomer) | **G** | Areas have `name`, `travel_ms`, `min_order_minor`, `is_active`, `sort`. No other names | Area `aliases: string[]` (≤ 5, each ≤ 40) in the owner Areas page, cloud 0035 / `delivery_areas`, the snapshot `delivery.areas[]`; the client search matches name or alias. **Cloud migration 0035 is unmerged** (lane-local), so it can take the column without a new migration | 12 §5 A-1 / 01a A-1, owner page (task 2b), `config-delivery.ts` | S | owner `DeliveryView.tsx` areas part (new field); client area search new, fed from the branch-config snapshot |
| G-C9 | Area row shows "**15 min ride, Rs 100**"; totals Items / **Delivery Rs 100** / total; min-order warning (Main, OrderOffline, OrderPayFirst) | E | Snapshot `areas[].travel_ms`, `charge_rules`, `default_charge_minor`; `deliveryCharge` in `@pos/domain`; the hub re-prices at submit | — | 12 CR-1 – CR-5, §8 | — | `packages/domain/src/delivery/charge.ts` (also used by the owner page "Try it"); `Cart.tsx` totals block gets a Delivery line |
| G-C10 | Pay plan **Cash at the door / Pay first** (COD pre-selected); Pay first → "**Send and take payment**" (Main, OrderPayFirst) | E | #1 `pay_plan`; prepaid → desk pay panel; not offered at a branch that cannot credit (`branchCanCredit`, 05 BL-0) | Client: hide Pay first when the snapshot says the branch cannot credit | 12 §8; 05 BL-0 | — | `takeaway/PayPanel.tsx` (same pay panel, the delivery bill by `order_id`); the "Send · pay now" button of `Cart.tsx` |
| G-C11 | Blacklisted: **Pay first forced**, reasons with dates (Refused at the door 3 Dec, Not found 20 Nov), "**Ask a manager to allow cash**" (OrderPayFirst) | E | Q1 `blacklist.entries`; #7 `RequestBlacklistedCod`; SubmitOrder checks `delivery_permits` (12 §3.3) | — | 12 §6.1 #7; 13 §3.6 | — | new `PayFirstBanner`; request sender as the 01d manager-request cards (`features/alerts`) |
| G-C12 | Permit pending: "**Waiting for Imran** · Keep taking the order. Cash turns on when they say yes." · **Take back** (OrderPermitWait) | E | #7 result `sent_to` (the manager's name); 01d `WithdrawRequest`; the requester gets the answer frame (01d) | Client: on approve, switch the pay plan to cash and keep the cart; Take back = `WithdrawRequest` | 12 §6.1 #7; 01d | — | `features/alerts/store.ts` answer frames (already used by void / discount requests) |
| G-C13 | Deliver time: **Soonest / +30 min / +1 hour / Time…** (all) | E | #1 `deliver_at_ms` (12 §3.5; too early → `PICKUP_TIME_INVALID`); eta-preview pickup bounds for delivery (built) | Client: the takeaway chips are Now / +15 / +30 / +45; delivery uses +30 / +1 hour (a prop) | 12 §6.1 #1, §8 "deliver at" | — | `order-screen/PickupRow.tsx` with a `presets` prop (delivery arm); `pickup.ts`; bounds from `preview.ts` |
| G-C14 | Live promise: "at the door by 2:07 PM · Kitchen 22 + ride 15 min" (Main, OrderRush, OrderReadBack) | E | eta-preview groups; `promised_at = promise + area.travel_ms` (12 §3.5) | Client sums the preview's promise and the area's `travel_ms` | 12 §3.5; 02b §6.14 | — | `order-screen/preview.ts` (eta-preview hook, 250 ms debounce); `send/sent-times.ts` for the final times |
| G-C15 | "**Longer than usual. Tell them before you send.**" (OrderRush, OrderPayFirst) | **G** (rule) | No baseline for "usual"; 02b rush is a UI mode on a count | Client rule with a branch setting: warn when the kitchen part of the promise is > `delivery_slow_kitchen_ms` (01a, default 25 min) **or** rush is on. **Owner question CQ-2** | 01a settings (new key), 12 §8 | S | `takeaway/rush.ts` (`rushOn`) |
| G-C16 | Rush header "**Rush · 25**" and longer tile times (OrderRush) | C | 02b-TK rush (R9): UI only, trigger `rush_open_orders` (01a), `top-items` built | Spec note: in Delivery the count is distinct open delivery keys (from `delivery-board`) | 02b §8 rush; 12 §8 | S | `takeaway/rush.ts` with a count source; `orders/queries/top-items.ts` (hub) as-is |
| G-C17 | **Cash change**: "They'll give **Exact / 5,000** → **Bring change Rs 2,790**" (Main, OrderRush, OrderReadBack) | **G** | No tender on a delivery. The rider float comes from the desk at dispatch (R-4) without a per-order amount | #1 `delivery.customer_tender_minor?` (≥ the order total, cash at the door only) → `delivery_texts` or a `delivery_keys` column, shown on the rider slip ("Bring change Rs 2,790") and in the dispatch float hint. Needs a hub migration column (`0049`), or a text row with no migration. **Owner question CQ-3** | 12 §6.1 #1, R-4, §5; 03c P-1 (b) rider slip | M | the takeaway cash notes keypad in `PayPanel.tsx` (Exact / note buttons); `print/render/rider-slip.ts` (hub) |
| G-C18 | **Read-back line**: "Sara, Garden Block, 41-B, Street 6, Opposite the school, green gate. Rs 2,210 cash, at the door by 2:07 PM." (Main, OrderReadBack, OrderPayFirst, Urdu twin) | C | Data all on screen | Spec note in 12 §8 (12 §8 lists "read-back line" as PROPOSED) | 12 §8 | S | new `ReadBack` component; strings en + ur |
| G-C19 | **Urdu address blocked**: "Write this in English letters. Paper can't print Urdu yet." (OrderEnglish) | **G** (small) | `address_text` / `landmark` take any text; the 03c printer path prints ASCII; an Urdu address prints as `?` | Client check plus hub check: `address_text`, `landmark` and the new-customer name must be printable by 03c (Latin script and digits) → `400 VALIDATION_FAILED path delivery.address_text message 'not_printable'` | 12 §6.1 #1, #5; 03c (printable set) | S | the same check for #5 `SetDeliveryAddress`; `contact.ts` style validator |
| G-C20 | Hold **F4** / Send **F9** / Board **F3**; "/ add 4 fries"; Enter = next field (all kiosk frames) | C | 02b-TK keyboard mode (A2 item 2) and Hold F4 / Send F9 built for takeaway | Spec note: F3 opens the board; Enter steps phone → address → items | 12 §8 | S | `order-screen/keyboard.ts`, the F-key handling in `Cart.tsx` / `OrderScreen.tsx` |
| G-C21 | **Held order** in the cart: "On hold · Yusuf · 2 items · Open" (OrderHeld) | C | 02b held device drafts (IndexedDB), counter-shared (02b-TK G-6, R3) | Spec note: a delivery draft keeps the phone, address choice, pay plan and time | 02b §8 Held; 12 §8 | S | `order-screen/Held.tsx`, `held-list.ts`, `drafts/idb-drafts.ts`, `drafts/hold-left.ts`; the draft's cart gains a `delivery` block |
| G-C22 | **Sent**: "D40 sent · Sara · at the door by 2:07 PM · **Open**" (OrderSent); "Number after Send" (all) | E | #1 result `delivery { token_label, charge_minor, promised_at, address_saved }` | — | 12 §6.1 #1 | — | `send/SendDialog.tsx` big-token arm (takeaway) with the D-label and door time |
| G-C23 | **Hub offline**: "Customer info unavailable · Type the address. The order waits here and goes when the hub is back." (OrderOffline) | **G** (conflict) | 12 §3 / submit code: a **queued delivery submit is refused on replay** (`VALIDATION_FAILED not_queueable`, 12 table row "Queued delivery submit refused on replay → §8 Not sent"). 13 §8 says "the order still queues (02b)" for the phone chip. The frame promises the order goes later | Either (a) **keep the rule**: the frame changes to "Can't send a delivery while the hub is offline" and Hold instead; or (b) **allow it**: replay runs #1's checks at replay time (area, blacklist, permit, charge), and a refusal shows the 02b "Not sent" card. Option (b) needs 12 §3.3, §6.1 #1 and `submit-order.ts` changes plus a test. **Owner question CQ-4** | 12 §3.3, §6.1 #1, §8; 13 §8 | S (a) / M (b) | (b): `queue/enqueue.ts`, `queue/queue.ts`, `queue/QueuedSentCard.tsx` (the "57 · Takeaway sent · Queued at…" card gets a D-label arm) |
| G-C24 | **Delivery side rail on the order screen**: Ready to go (by area, "Pick 3"), Came back, late, Riders (Main, OrderNew…OrderSent) | **G** (fields) | `delivery-board`: `token_label`, `state`, `area_name`, `pay_plan`, `paid`, `cash_due_minor`, `promised_at`, `late`, `ready`, `rider`, `came_back_reason`; riders = only those **out** (`out_deliveries`, `out_since`). The rail needs more fields (next five rows) | Shared with the board page (lane 2). The rows below are the call-page part | 12 §6.3 Q1 | — | `takeaway/QueueRail.tsx` (`RailVariant 'column' \| 'strip' \| 'tab'`, `useHubNow`, `ReadyTime`, `LATE_TICK_MS`) generalised with a delivery model; `takeaway/queue-model.ts` pattern for a `delivery-model.ts` |
| G-C25 | Rail row shows the **customer's first name and "3 items"** (Nadia · 3 items · Rs 2,310) | **G** | The board has no name or item count (12 §3.11 kept the board to non-contact fields) | Board row adds `customer_first_name` (13 V-1 rules: masked below `branch`) and `items_count`. One more batch statement, or joined into statement (1). **Owner question CQ-5** (name on a shared screen) | 12 §6.3 Q1, §3.11; 13 §3.7 | S | `takeaway/mask.ts` `hideName` |
| G-C26 | Came back row: "**Back for 12 min**", reason, Rs (Main…) | **G** | `came_back_reason` only, no time | Board adds `came_back_at` (from `DeliveryCameBack`, in `delivery_keys` or the outcome row) | 12 §6.3 Q1 | S | — |
| G-C27 | Riders strip: **"In since 1:12 PM"** (free riders), **"Should be back 14 min ago"**, **"Back about 1:46 PM"**, **"Has Rs 7,450 to hand in"** (Main…, TakeawayStrip "In: Asad") | **G** | Board `riders[]` lists only riders out now. No checked-in free riders, no expected-back time, no cash to hand in (the board excludes float by 12 §3.11) | Board `riders[]` covers every **checked-in** rider (role with `deliver-orders`, an open attendance or session today) with `state: 'in' \| 'out' \| 'back'`, `in_since`, `expected_back_at` (latest `promised_at` of the trip + the area `travel_ms`), and `to_hand_in_minor` (cash due collected plus float, DELIVERED not settled). The last one is money, so it goes only to `dispatch-delivery` / `settle-rider-cash` holders. **Owner question CQ-6** (show rider cash on the order screen?) | 12 §6.3 Q1, §3.11, R-1; 01b attendance | M | — |
| G-C28 | **Delivery strip on the Takeaway screen**: "Delivery 5 ready · 4 late · In: Asad · **Send bags**" (TakeawayStrip) | **G** (spec row) | 12 §8 lists the "delivery strip on Takeaway / Cash desk" as PROPOSED, so a spec row is needed. Data comes from `delivery-board`, with G-C27 for "In:" | 12 §8 row: on Takeaway (and the cash desk), devices holding the `delivery` screen key show the strip. The board's audience must then include those devices (`delivery_board_changed` goes to `delivery`-screen devices today, 12 K-1 / board frames) | 12 §8, §6.3; 05a S-1 audience | S | `takeaway/QueueRail.tsx` `stripCounts` and the `'strip'` variant |
| G-C29 | **Send bags from the strip without leaving the takeaway order**: pick 3, "To collect Rs 3,000", "**Send 3 bags with Asad**", "D22 for Garden Block is ready in 4 min" (StripSend) | **G** (small) | #2 `DispatchTrip` exists. A pick total is client-side from `cash_due_minor`. "**Ready in 4 min**" needs a ready estimate per delivery; the board's `ready` is a count of points only | Board row adds `ready_eta_ms` (latest live line promise from the engine, already read for `ready`) | 12 §6.1 #2, §6.3 Q1 | S | the takeaway cart stays mounted (TakeawayHome layout); a new `SendBagsSheet` shared with the board page |
| G-C30 | **Tablet portrait two-step**: "Add items · **Check and send**" (OrderRegular_800, OrderCart_800, Urdu twin) | C | 02b-TK phone / tablet layouts (Menu / Cart / Queue tabs) built | Spec note | 12 §8 | S | `OrderScreen.tsx` tablet / phone layout; `takeaway/TakeawayHome.tsx` tab logic |
| G-C31 | Menu tiles with kitchen times ("28 min", "Now", "Sold out") and quantity badges (all) | E | 02b `stations-live` + eta-preview + stock, as takeaway | — | 02b §6.14, §8 | — | `order-screen/MenuTiles.tsx`, `MenuRail.tsx`, `sheets/*` as-is |
| G-C32 | Gating hints: "**Add the phone first**", "**Add the address first**", "Ask who is calling · Type the number, then tap or type the items." (OrderNew, OrderNewCustomer, OrderHeld) | C | — | Spec note: Send waits for phone + area + address (12 §8) | 12 §8 | S | the Send-disabled reason in `Cart.tsx` (same as "Enter 10 digits after +92") |
| G-C33 | Urdu twins (OrderReadBack_1920_ur, OrderRegular_800_ur): RTL, Urdu strings, digits LTR | C | D12 every tenant language; `dir="ltr"` numbers as the takeaway build | Strings `delivery.*`, `cust.*` en + ur | 12 §8; 13 §8 | S | existing i18n (`en.ts`, `ur.ts`), logical CSS of the takeaway screen |

**Counts:** 33 rows: 13 exist (E, including G-C3, which is specified but not built), 7 client-only (C), 13 gaps (**G**; G-C24 is the umbrella for G-C25 – G-C29).

## Owner questions

- **CQ-1:** When the caller already has an open delivery (G-C4), may a cashier see its rider and times? The board already shows them, so the proposed answer is yes. Should the screen just warn, or also offer "add to D12" (an addition goes only to an unpaid WAITING key, 12 §3)?
- **CQ-2:** What counts as "longer than usual" (G-C15)? Proposed: kitchen time over 25 min (a branch setting), or rush mode on.
- **CQ-3:** Should the cashier record "they'll give Rs 5,000" (G-C17)? If yes, the rider slip prints "Bring change Rs 2,790", and dispatch suggests the float from the trip's change needs.
- **CQ-4:** Hub offline (G-C23). Today's spec refuses a delivery sent while offline. Should delivery orders queue like takeaway (checks at replay; a refused one shows "Not sent"), or stay blocked offline?
- **CQ-5:** Should the customer's first name show on the board and rail rows (G-C25)? It is masked for roles below `branch`.
- **CQ-6:** Riders strip (G-C27). Should free (checked-in) riders show, plus "has Rs X to hand in" for cashiers on the order screen? Rider cash is money, so the proposal shows it only to dispatch / settle holders.

## Mapping (frame → screen / component → data)

| Frame | Screen / component | Data |
|---|---|---|
| OrderNew, OrderHeld, OrderSent | Delivery order screen (empty), Held drawer, Sent card | branch-config snapshot; device drafts; #1 result |
| OrderRegular, OrderRegular_800 (+ur) | Customer chip, AddressPicker, RepeatList | 13 Q1 `customer-by-phone` (+ `orders_count`); 02b §6.18b `customer-orders` |
| OrderNewCustomer, OrderEnglish | NewAddressForm, area search | snapshot `delivery.areas` (+ aliases); printable check |
| OrderAlreadyOpen | Open-delivery banner | 13 Q1 `open_deliveries` (new) |
| OrderPayFirst, OrderPermitWait | PayFirstBanner, permit waiting | Q1 blacklist entries; #7; 01d answers / `WithdrawRequest` |
| Main, OrderReadBack_1280 (+ur), OrderRush | Cart: pay plan, time, change, read-back, totals | eta-preview; `deliveryCharge`; rush count |
| OrderOffline | Offline order | device queue (CQ-4) |
| OrderMasked_1280 | Masked AddressPicker | Q1 masked card |
| OrderCart_800 | Tablet portrait cart | as Main |
| Side rail (all call frames) | Delivery rail | `delivery-board` (+ G-C25 – G-C27, G-C29 fields) |
| TakeawayStrip, StripSend | Takeaway screen + delivery strip, SendBagsSheet | `delivery-board`; #2 `DispatchTrip` |

## Reuse plan

**Shared as-is:**
- `MenuTiles`, `MenuRail`, `sheets/*` (options, deals, notes, weight).
- `CartLine`, `cart.ts` money.
- `preview.ts` (eta-preview).
- `keyboard.ts`.
- `send/sent-times.ts`.
- The F-key bar.
- `takeaway/rush.ts`.
- `takeaway/mask.ts`.
- The `useHubNow` / `ReadyTime` / `LATE_TICK_MS` helpers of `QueueRail.tsx`.
- On the hub, unchanged: `top-items`, `stations-live`, `DispatchTrip`, the 01d request / withdraw flow, `PayPanel`'s bill read.

**Need a delivery arm (a prop or an `order_type === 'delivery'` branch, turning takeaway-only branches generic as 12 §8 asks, never a copy):**
- `OrderScreen.tsx`: layout with the delivery rail; tablet / phone tabs.
- `TakeawayHome.tsx` → a generic home for the takeaway and delivery types.
- `Cart.tsx`: Delivery total line, pay plan, change, read-back slot, Send reasons.
- `CustomerRow.tsx`: phone first, then the chip.
- `PickupRow.tsx`: delivery presets.
- `Held.tsx` / drafts: a delivery block in the draft.
- `SendDialog.tsx` and `queue/QueuedSentCard.tsx`: the D-label.
- `PayPanel.tsx`: the delivery bill, plus the cash notes keypad reused for G-C17.
- `QueueRail.tsx`: a delivery model behind the same rail variants, and the strip for G-C28.

**New:**
- `useCustomerByPhone`.
- `AddressPicker` (with the masked arm).
- `NewAddressForm` + area search.
- `RepeatList` (needs the hub `customer-orders` build).
- `PayFirstBanner` / permit wait.
- `ReadBack`.
- `OpenDeliveryBanner`.
- `SendBagsSheet`, shared with the board page.
- `delivery-model.ts`, next to `queue-model.ts`.
