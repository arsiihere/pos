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
