# Attack on PO-11, PO-12, PO-13 (08e Phase 8C)

2026-12-29, against branch `purchase-8b`. Read, not run. Every name and amount is invented. "Rule" = what the draft (`spec-8c-draft.md`) decides; O- numbers above 37 are its rows.

**Arithmetic of the stories: right, with one word to fix.** C: 4 kg × 1,700 = 6,800; ÷ 3 good kg = 2,266.67 → Rs 2,267. Mutton: 60 ÷ 6 = 10 days; 60 − 3 × 6 = 42; 42 × 2,000 = Rs 84,000. But "Aaya 4 kg" of C is not the system's "arrived", which is 3 (O-26). "Came" in the table must be good + bad that was paid for, or 6,800 ÷ 1,700 does not come back to the number shown.

## What reaches the cloud today

| Fact | Hub | Cloud |
|---|---|---|
| Delivery line: amount, good quantity, date, supplier | `inventory_moves`, `inventory_receipts`, `supplier_bills` | only the **newest line per item and the one before it**, only in the newest day's document (`apps/hub/src/owner-view/deliveries.ts:28-35, 64-68`; `inputs.ts:353`) |
| Supplier of a delivery | id, as it stands now | the **name only**, no id (`packages/events/src/owner-view/owner-day.ts:86-94`) |
| Bad, charged | `refused` in the event, `charged_qty` on the line | `billed_qty` on those two lines |
| Bad, not charged | `refused` in the event only, in no table (`apps/hub/src/purchase/reads.ts:74`) | nothing |
| Bill reduced | `supplier_bills.reduced_minor`, `sent_back_minor`; per **bill**, never per item | the khata line: bill, amount, reason; no item (`packages/events/src/suppliers/push.ts:16-48`) |
| Order, its lines, its days, why closed, what filled it | `purchase_orders`, `purchase_order_lines`, `purchase_fills`, events | **nothing** but two counts a day, `purchases { received, without_order }` |
| What is there now, daily use | worked out on request (`queries/order-needs.ts:337`) | **nothing** |
| Limits, packs, safety | from the snapshot | `stock_item_ordering`: `min_qty`, `max_qty`, `safety_bp`. **No limit in days exists anywhere** (`0041_ordering.sql:12-23`) |

So the cloud cannot work out any of PO-11 or PO-12. The hub does, over its own 30 days, and sends the answer.

## PO-11, the comparison

| # | Severity | Attack | Rule |
|---|---|---|---|
| A-1 | BLOCKER | **C's Rs 2,267 stays although the money came back later.** 1 kg bad was charged; a week later the bill is reduced by Rs 1,700, "sent back". The story's column says "paisay wapas **nahi**", so now it must read 0 kg and Rs 1,700. Nothing joins the reduction to the goods: it is per bill. | "Sent back" money of a delivery first pays the bad goods charged on **that** delivery, shared by their worth (O-40). 1,700 back → 5,100 ÷ 3 = Rs 1,700. 850 back → 5,950 ÷ 3 = Rs 1,983 |
| A-2 | BLOCKER | **"Sent back" taken off the amount alone makes a supplier look cheap.** 10 kg, Rs 22,000. 1 kg goes back the next day, bill − 2,200, the goods leave as waste without a link to the delivery. 19,800 ÷ 10 = Rs 1,980; true is 2,200. | Beyond A-1, "sent back" money changes nothing in the rate: the goods went with it. 22,000 ÷ 10 = 19,800 ÷ 9 |
| A-3 | MAJOR | "Price let off" does lower the real rate, but a bill has several items: Rs 550 off a bill of chicken and tomatoes belongs to which? By share, tomatoes get cheaper by a discount on chicken. | Taken off only when the bill has one item. Else not, and the page says so once. No guess |
| A-4 | MAJOR | R15 says "money given". A bill not paid yet, half paid, or paid from petty cash would give 0, half or nothing. | "Paid" = what the bill asks for the line, whether it is paid yet or not |
| A-5 | none | **Is a bad kilo counted twice when a delivery has two lines of one item?** `charged_qty` adds the bad goods to every line of the item (`apps/hub/src/purchase/charged.ts:4`). | Cannot happen: a delivery has one line per item, for goods and for bad goods (`onePerItem`, `packages/events/src/inventory/wire.ts:33, 106-107, 259-260`). `charged_qty` is safe to use. T-21 pins the refusal, because O-40 leans on it |
| A-6 | MAJOR | An amount written later, changed, or taken away. | As it stands now. A line without an amount is outside with its money **and** its quantity, and is counted beside the row: "1 delivery has no amount and is not in the rate" |
| A-7 | MAJOR | A bill total for many items while a line has none. | Only line amounts count, as for cost (08). The total is never spread |
| A-8 | MAJOR | Undone, corrected, moved to another supplier. | Read as they stand: `reversed = 0`, `gone = 0`, the bill's supplier now, `undone = 0` fills. Nothing is stored |
| A-9 | MAJOR | **One delivery each.** A 1, C 1 on another day; a ranking on that is noise. | The number of deliveries stands in each row, "Only 1 delivery" in words. No winner, no "cheapest" badge, no colour. Sorted by real rate, which says nothing more than the numbers |
| A-10 | MAJOR | **A price change inside the 30 days.** A came on the 1st at 1,500, C on the 29th at 1,700 when everybody asked 1,700. A looks better and is not. | The average is weighted by quantity, and each row shows that supplier's **last** rate with its day. No correction for the market |
| A-11 | MAJOR | R16 against the comparison: a screen that puts 1,800 beside 1,700 invites "dearer". | "Dearer / cheaper" stays on the changes list of 08 E6-12, same supplier only. Here only "real rate" |
| A-12 | MINOR | Packs and units: 5 kg packets beside loose. | Everything is in the stock unit. Lines in a unit the item no longer has are left out, as in 08 G-7 |
| A-13 | MINOR | Deliveries without a supplier, or with a name only typed. | Not in a row; their number stands under the item |
| A-14 | MINOR | Deliveries without an order, or from before 8A / 8B. | In the rate: it needs no order. Not in "short / late" |
| A-15 | MINOR | Renamed supplier: two rows? Two suppliers with one name? | By id; the cloud puts today's name to it. Two ids stay two rows; nothing is merged (14 P-3), the Suppliers page already says "Two suppliers have this name". The document's name-only lines are not used here |
| A-16 | MINOR | Two branches with their own supplier lists. | One branch at a time. An all-branch table would add up unrelated ids |
| A-17 | MINOR | All of a delivery bad and charged: it is a typed bill (14 P-15), without an item. | Not in the rate; its order, closed "It was bad", counts as came short. Said under Not built |
| A-18 | MINOR | Goods found bad in the kitchen and thrown away, no money back. | No link to a supplier; not counted. Not built |
| A-19 | MINOR | Bad goods **not** charged are nowhere in the story's table, yet "saaf maal" (point 6) asks for them. | One small line, "1 kg more was bad and went back, not paid for". Outside the rate |

## PO-11, "short" and "late"

| # | Severity | Attack | Rule |
|---|---|---|---|
| B-1 | BLOCKER | **`first_due_date` is the wrong day.** A changed order may get another day; the update leaves `first_due_date` as it was (`apps/hub/src/purchase/projection.ts:11-15`). Order for Tuesday, we change it to Thursday before anything comes, it comes Thursday: "late" by two days, our doing. `due_date` is wrong too: "Comes on another day" moves it, so a late order would never be late. | The day of the **last version sent** (the last `PurchaseOrderSent`), the one the supplier was told. A move does not change it |
| B-2 | MAJOR | "Short" on the day and "rest came tomorrow" is that short or late? Twice punished for one event? | One class per order and item. Short = closed and more than 2 % never came. Late = not short, and by its day more than 2 % was missing |
| B-3 | MAJOR | Reasons. "Not needed" closed by us before the day is no fault of the supplier; neither is "Bought elsewhere" at 11:00 for a delivery due at 17:00. "It came" means nobody knows when. | Not counted: waiting, declined, `came`, made afterwards (R20), and `elsewhere` / `not_needed` when nothing had come and its day was not over |
| B-4 | MAJOR | "2 times late" of how many? | Always with the number of orders: "3 orders: 1 came short, 1 came late" |
| B-5 | MAJOR | The 2 % rule: 11.8 of 12 is enough, 11.7 is not. A later 200 g must not make a complete order late. | The same `arrivedEnough` (`packages/domain/src/purchase/fill.ts`), measured at the end of the day asked for |
| B-6 | MINOR | Goods came Monday, written Tuesday. After midnight with the day still open. | The delivery's business date. The help line says "by the day it was written in" |
| B-7 | MINOR | An order due today counts as late at noon. | Judged only when its day is over, or when it is complete or closed before |
| B-8 | MINOR | A supplier with three orders who never brought anything has no delivery and vanishes. | He has a row: no rate, "3 orders: 3 came short" |

## PO-12, money in stock

| # | Severity | Attack | Rule |
|---|---|---|---|
| C-1 | BLOCKER | **"Hadd 3 din ki" does not exist in the data.** Only "at most" in kg, and setting that switches the item from recipe to limits (O-5, `need.ts`), so the owner who only wants to see money would change how it is ordered. | One new owner field per item, "Enough for how many days?" (`keep_days`). It lives in the cloud only and touches no order. An item with "At most" uses that instead |
| C-2 | BLOCKER | **What when no limit is set?** 3 days for all calls rice bought once a month a mistake: 100 kg, 5 a day, Rs 300: "85 kg too much, Rs 25,500". | Question 1. Draft: no limit, no judgement; days, quantity and rupees are shown apart, with "Set a limit" |
| C-3 | MAJOR | **A dish without a recipe uses goods nobody sees.** Use too small → days too many → a false Rs 84,000. | The number of such dishes stands at the top; an item O-6 calls "about" says "about" |
| C-4 | MAJOR | No count, a count older than 14 days, another unit, less than nothing. | O-6's own rules. Under "Not known" with the reason, never 0, never in the sum |
| C-5 | MAJOR | **Items no recipe uses flicker.** O-6 knows them only on the day of their count (`apps/hub/src/purchase/queries/order-needs.ts:451`): 30 kg of charcoal is there at night and "not known" next morning. | Here the figure is the count itself, with its day: "counted 24 Dec: 30 kg". No days of use; judged against "At most" only |
| C-6 | MAJOR | "Roz 6 kg": which days? One wedding, a closed Friday, Ramzan. | The last 14 calendar dates before today, only dates that are closed and sold something; two whole weeks, so weekdays weigh the same. Under 7 such dates: use not known yet |
| C-7 | MAJOR | **Which rate?** The average cost exists only for items counted daily (`apps/hub/src/inventory/cost.ts:102`), so rice has none; C's Rs 2,267 on one bad delivery would inflate 60 kg. | The item's last priced delivery, what was asked per kg. It is in the same document already. No delivery → "No rate yet", no rupees, not in the sum |
| C-8 | MINOR | Nothing used in 14 days: division by zero; and it is the very goods the owner looks for. | "Not used in the last 14 days"; with days set, all of it is above the limit |
| C-9 | MINOR | Prepared goods from the same mutton. | O-6 has their raw part in when counted the same day |
| C-10 | MINOR | "Order 0 rahe". | True by O-5 (3 days × 6 + 10 % − 60 < 0), a test, nothing new. A person may still order; the tablet is not told of `keep_days` |
| C-11 | MINOR | Working "there now" out at every push, each minute, up to 200 ms while the hub answers nobody. | At most once an hour, and after a count, a day's opening or closing, or a new config |

## PO-13, the urgent order

| # | Severity | Attack | Rule |
|---|---|---|---|
| D-1 | MAJOR | **Three taps is not true today: six** (Order goods, Add, item, Done, See the orders, way), and the cards of every other proposed item come along. | An own way in: "Order one thing now", the item, how the supplier is told. One page after the item |
| D-2 | MAJOR | **It stays three only with a supplier and a quantity.** A supplier is required (O-9). | Supplier: as in 8A, the first active of the owner's list, visible and changeable; the comparison never plays a part. The number: 8A's own sum when above 0. Else it is typed, else a supplier is chosen: one step more, and the spec says so |
| D-3 | MAJOR | "Kisi aur ne aaj mangwa li": shown before, not after the tap. | From the open orders that the page has read already, late and waiting ones too. No question and no extra tap (R10) |
| D-4 | MAJOR | Two tablets at one moment. | The hub answers the second with `PURCHASE_ORDER_CHANGED` and who ordered what (`apps/hub/src/purchase/commands/orders.ts:62-71`); "Send anyway". Nothing new |
| D-5 | MAJOR | The big order lies half typed on the same tablet. | An own draft key. Afterwards the big one asks once, "Chicken 6 kg is ordered already", and that is right |
| D-6 | MINOR | The preset day is today + lead time, so "urgent" comes tomorrow. | Preset today, changeable |
| D-7 | MINOR | Above the approval limit nobody is told. | O-10 unchanged: "Order 47 waits for approval. The supplier is not told yet." |
| D-8 | MINOR | No internet, no hub, no open day. | O-16 unchanged: all on the hub; hub away → the same order goes again |
| D-9 | MINOR | "20 minute pehle", the existing text says a clock time. | Minutes up to 59, then the time, then the day |

## The rules

| Rule | Verdict |
|---|---|
| R10 | Holds; D-3 |
| R15 | Needs words: "paid" = asked (A-4), "usable" = good at the door (A-18) |
| R16 | Holds; A-11 |
| R20 | Holds for short / late; the rate does use such deliveries |
| R22 | Not touched: a join changes who was paid from what, never the amount asked |

**Also seen:** `08e-status.md` still puts 8C "after the trial", `08e-loop.md` §1 builds it beside the QA; the loop is newer. Spec 15 §1 says "part C; no field for them" and must change with v0.4.
