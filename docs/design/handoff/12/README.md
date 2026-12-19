# Module 12 Delivery (+ 13 Customers) · design hand-off

Source: the owner's design canvas "Delivery and Customers" (claude.ai artifact, 77 frames, 8 pages, 2026-12-13) and its clickable twin. Given to the lane by the owner on 2026-12-20 to start 12 §11 task 11 (client).

The canvas tags 41 frames **PROPOSED**: they need a spec row first. No GAPS list came with the canvas, so the lane wrote one per canvas page group, against 12 v1.4, 13, 02b, 03b, 03c, 05 v1.0.99 and the hub code at `lane-05/delivery-12` @ `b5562bd7`:

| File | Canvas pages | Row prefix |
|---|---|---|
| `GAPS-call.md` | Taking a call, Tablets (order side) | G-C |
| `GAPS-board.md` | The board, One delivery, Tablets (board side), Kitchen paid | G-B |
| `GAPS-cash.md` | Rider cash, Manager and customers, Phones and paper | G-M |

Each row says **exists**, **spec'd, not built**, **client-only** (a spec note, no hub change) or **GAP** (a spec change first), and has a **Reuse** column (owner 2026-12-20: reuse the takeaway and desk client wherever it fits). Each file ends with a mapping and a reuse plan.

Per CLAUDE.md, no PROPOSED screen is built before its GAP rows are ruled by the owner and the named specs are bumped. Owner questions are collected in `docs/OPEN-QUESTIONS.md` once asked.

Conflicts with owner rulings found: SettleShort (en, ur) says "over Rs 100 / over the day limit"; 12-Q37 (2026-12-19) sends every short to a manager. Offline order frame queues a delivery; 12 v1.4 refuses a queued delivery (`not_queueable`).

## Spec (2026-12-20)

The ruled gaps are 12 v1.5 rows DR-1 – DR-14 (§4.3a; the gap → row map is §12.15), with 13 v1.2, 03c v1.0.40, 03b v1.0.50, 01a v2.22, 01b v1.21 and 04 v1.0.13. All DRAFT until the owner approves 12 v1.5. Open: 12-Q41 – 12-Q44.

## Frames that need a design fix (no spec change)

| Frame | Fix | Why |
|---|---|---|
| SettleShort_1920_en, SettleShort_1920_ur | Drop "Over Rs 100, a manager decides" / "over the day limit": every short goes to a manager | owner 12-Q37 (2026-12-19), 12-Q40 (16) |
| BlacklistAdd_1920_en | Add the reason "Wrong address" | 13 #9 has it; owner 12-Q40 (21) |
| DebtRepay_1920_en | Add **Write off** (manager, `close-shift-for-others`) beside Repay | 12 #10, §8; owner 12-Q40 (22) |
| OrderOffline_1920_en | Dropped: a delivery is not taken while the hub is down (12 v1.4 `not_queueable` stays) | owner 12-Q40 (5) |
| DeliveryReady*, DeliveryOut, DeliveryNotPaid, CameBack | Drop "Opening this is logged": the Delivery screen shows address and phone to everyone using it | owner 12-Q40 (7), 12 v1.5 DR-1 |
| KitchenPaid_1280_en | Three marks: PAID / NOT PAID / CASH AT DOOR | owner 12-Q40 (13), DR-8 |
| RiderStop, RiderWhy, RiderList, RiderEnd (390) | Not built now | owner 2026-12-20: no rider app now (task 12) |
| RiderReturnFix_1280_en | Not built now (settle on a tablet later) | owner 12-Q40 (19) |
