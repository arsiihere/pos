# DRAFT — 03b KDS + Pass v1.0.24 (+ one 03c companion row) (02a-dine: U3, DN-G11 party label)

> **Superseded 3 Dec (lane `lane-05/dine-specs`): ready-to-apply text is `03b-v1.0.24-ready.md` (apply on top of v1.0.23), `ready_lines` reader only — the party label and the 03c row are post-pilot (owner 3 Dec Q-B1, GAPS DN-G11b). Kept for history.**

**Status: DRAFT, not applied.** Docs only. Apply **after** the fix lane merges (it takes 03b v1.0.23 and 03c v1.0.19; their D1-2 / D1-4 rows change the same identifier text — re-check before applying). Needed because one GAPS row of ours needs 03b: **DN-G11, the party label** on the KDS / Pass card (and the 03c ticket) for food of a party that is no longer on the table.

Why it is still needed after the fix lane: D1-2 stops the order taker cleaning a table with food in the kitchen, but a **manager** may still approve it (ruling C-3), and a new party can then sit at T7. 03b §3.1 names a dine-in line by its **current tables** (`currentTableOf`); for an order whose seating is CLOSED that is the old table name, so the new party's T7 and the old party's T7 read the same on the card (QA D1).

Marker: **"⚠️ Changed by v1.0.24 (owner 2026-11-30 DINE / owner 2026-12-03 rulings, DN-G11)"**.

## A. Changelog row

```
| v1.0.24 | **Owner 2026-11-30 DINE + 2026-12-03 rulings (02a-dine, DN-G11, DN-G3), on v1.0.23.** 03b registers a 02a tile-mark reader for `ready_lines` (§E, 1 statement). §3.1 Identifier: a dine-in order whose seating is no longer open, or is not the table's current open seating, is named "<tables> · <h:mm PM>" (the seating's `opened_at`, hub-local), e.g. "T7 · 8:05 PM"; the current party's lines keep "T7". Same rule in the 03c kitchen ticket header (03c v1.0.20 companion row). No new event, no new statement (the seating's `opened_at` rides the existing `currentTableOf` read). |
```

## B. Text — §3.1 Words and identity, **Identifier** bullet, append

> ⚠️ Changed by v1.0.24 (owner 2026-11-30 DINE, DN-G11): **party label.** For a dine-in order whose seating is CLOSED (cleaned with a manager's approval while food was pending, 02a v1.1.13 D1-2 — **depends on v1.1.13 §x for the exact state name**), the identifier is the seating's last tables **plus its opened time**: "T7 · 8:05 PM". While that seating was still the table's current one, the plain "T7" is used. The label is fixed when the seating closes and follows D1-4's move rule (v1.0.23) before that. `currentTableOf` returns the seating's `opened_at` and `closed: boolean` with the tables (same statement) — **a 02a contract change, made in the 02a v1.1.14 draft §C4b [R-10]**. The Pass card, the KDS line, the late / ready alerts (01d display `table_code`) and the Handover card use the same string.

## C. 03c companion row (03c v1.0.20, same lane)

> ⚠️ Changed by 03c v1.0.20 (owner 2026-11-30 DINE, DN-G11): the kitchen ticket header prints the 03b identifier, so a ticket fired for a closed party reads **"TABLE 7 · 8:05 PM"**; a reprint uses the label at reprint time. ASCII only (PC437 rule), no Urdu.

## D. `ready_lines` for the floor tile (02a v1.1.14 DN-G3) — **[R-12]**

> ⚠️ Changed by v1.0.24 (owner 2026-11-30 DINE, DN-G3): 03b registers a **tile-mark reader** with 02a (`registerTileMarks`, 02a §4.2, the 05 T-4 pattern): asked once with every open seating id, it returns per seating **`ready_lines`** = lines of the seating's orders in an open Ready (`pass_ready_lines` unsettled ⋈ `pass_orders` open ⋈ 02a `seating_orders`), not served. **1 statement.** Ready only under the fix lane's Pass rule (D1-13). 02a never reads 03b's tables.

## E. Tests

1. DN-K1 Order on T7 (seating A, opened 8:05 PM) cooking; A cleaned with manager approval; party B sits at T7 → A's lines read "T7 · 8:05 PM" on KDS and Pass; B's lines read "T7".
2. DN-K2 Before A closes, A's lines read "T7" (no time).
3. DN-K3 A moved T7 → T9 then closed → "T9 · 8:05 PM" (D1-4 follow rule first).
4. DN-K4 Merged A "T5 + T6" closed → "T5 + T6 · 8:05 PM".
5. DN-K5 03c: ticket fired for A after close prints "TABLE 7 · 8:05 PM"; ASCII only.
6. DN-K6 Statement budgets of `point_view`, `kds_station`, `MarkReadyToServe` unchanged.
7. DN-K7 01d `ready_to_serve` for A's lines: display `table_code` = "T7 · 8:05 PM".
8. DN-K8 Tile reader: two seatings, one with 3 lines in an open Ready, one served → `ready_lines` 3 / 0; one statement for 80 seatings.
