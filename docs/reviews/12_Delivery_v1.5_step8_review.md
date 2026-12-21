# Review: 12 Delivery v1.5, pipeline step 8 (endpoint checklist + Definition of Done)

Branch `lane-05/delivery-12` @ `94493d15`. Reviewed read-only. To settle the doubts below I ran small probe tests from `/dev/shm/probe12/*.test.ts`, which sit outside the repo and use the repo's fixtures, under `TMPDIR=/dev/shm flock /tmp/pos-gate.lock`. I did not run the full suite.

Marks: **T** = built + tested · **W** = built, but the test is missing or weak · **B** = not built: known blocked (lane-10 `close-split.ts`: #8, settle slip, day-close warnings, Z rows, D-6/BL-3, gate flip) or deferred (task 12 L, Insight) · **D** = diverges from the spec · **S** = split: the P part is built and tested, the rest is blocked.

## Summary (counts)

| Area | T | W | B | D | S | Total |
|---|---|---|---|---|---|---|
| Commands #1 – #15 | 7 (#1, #3, #5, #7, #12, #13, #15) | 1 (#2) | 2 (#8, #11 L) | 5 (#4, #6, #9, #10, #14) | – | 15 |
| Queries | 3 (Q1, Q2, 02b `customer-orders`) | – | 1 (Q3 L) | – | – | 4 |
| Events (P) | 17 | – | 2 (RiderSettled, RiderShortBooked: schema and fold exist, the writer #8 is blocked) | – | – | 19 |
| Migrations (hub 0047–0049, cloud 0035) | 4 | – | – | – | – | 4 |
| Error codes (§9 + reused PAYMENT_MODE_INVALID) | 28 | 1 (PAYMENT_MODE_INVALID has no client string) | – | – | – | 29 |
| Permissions (`dispatch-delivery`, `deliver-orders`, `settle-rider-cash`, `pause-delivery-area`, #13 `any-staff`) | 5 | – | – | – | – | 5 |
| Audit actions (AU-1 + v1.5) | 12 | – | 3 (`rider_settled`, `rider_short_booked`, `delivery_marked_by_desk` L) | 1 (`blacklist_request` pair names) | – | 16 |
| §10 tests (91 rows) | 48 | 15 | 18 | 2 (67, 80) | 6 (28, 42, 46, 54, 57, 58) | 89 + 2 notes* |

\*Tests 22 and 36 are counted under T. Test 22 carries a spec-inconsistency note (`printed`: 0 or false).

## §6.1 Commands / §12.1a endpoint checklist

| # | Command | Code | Tests | Mark | Notes |
|---|---|---|---|---|---|
| 1 | SubmitOrder (delivery) | `orders/delivery-submit.ts`, `orders/commands/submit-order.ts` | `test/delivery/submit.int.test.ts` (1, 2, 4, 4b, 5, 6, 7, 36), `design.int.test.ts` (63, 65, 70) | T | Handler pin D3-m32 missing (F-3). The DR-10 400s come after the 422 area check (`delivery-submit.ts:111-113`); §3.3 puts payload refusals before identity checks (nit). |
| 2 | DispatchTrip | `delivery/commands/dispatch-trip.ts` | `dispatch.int.test.ts` (8 – 13), `design.int.test.ts` (79b) | W | N+1 `blacklistState` (F-4); test 32 pins missing (F-3); result `printed: boolean` (F-m3). |
| 3 | MarkDeliveryDelivered | `delivery/commands/mark.ts:62-77` | `outcomes.int.test.ts` (14) | T | — |
| 4 | MarkDeliveryCameBack | `mark.ts:99-150` | `outcomes.int.test.ts` (14, 16, 80) | D | A reused `came_back_id` gives 500. A second came-back id on the same trip gives `DELIVERY_NOT_OUT` where D-3 expects `changed:false` (F-2). The DR-16 approval fails for reason `other` (F-1). |
| 5 | SetDeliveryAddress | `delivery/commands/address.ts` | `outcomes.int.test.ts` (17, 20 part), `design.int.test.ts` (65, 70) | T | Texts take 3 statements against the spec's "≤ 2" (F-m15). |
| 6 | SetDeliveryCharge | `delivery/commands/charge.ts` | `manager-tools.int.test.ts` (21, CH-2, 12-Q39) | D | A reused `note_id` gives 500 (F-2); `CHARGE_LOCKED` details carry an extra `state` (F-m4). |
| 7 | RequestBlacklistedCod | `delivery/commands/blacklisted-cod.ts` | `manager-tools.int.test.ts` (24, 73) | T | — |
| 8 | SettleRider | — | — | B | Blocked on lane-10. |
| 9 | RepayRiderShort | `delivery/commands/rider-shorts.ts:66-84` | `rider-shorts.int.test.ts` (28 part, 42 part) | D | A reused `repayment_id` gives 500 (F-2). |
| 10 | WriteOffRiderShort | `rider-shorts.ts:86-100` | same | D | A reused `write_off_id` gives 500 (F-2). |
| 11 | RecordDoorPayment | — | — | B | L. |
| 12 | SetDeliveryAreaPause | `delivery/commands/pause.ts` | `design.int.test.ts` (65) | T | — |
| 13 | ReprintRiderSlip (`any-staff`) | `delivery/commands/reprint.ts` | `manager-tools.int.test.ts` (66, 12-Q46) | T | The same `reprint_id` on another order prints again (F-m6). |
| 14 | SetDeliveryPayPlan | `delivery/commands/pay-plan.ts` | `manager-tools.int.test.ts` (67) | D | No permit gives `PREPAID_ONLY`; test 67 says `PERMIT_INVALID` (F-m2, the spec is inconsistent). |
| 15 | SetRiderAttendance | `delivery/commands/attendance.ts` | `design.int.test.ts` (79, 79b, 79c) | T | `attendance_id` is never checked (F-m6). |

## §6.3 Queries

| Q | Code | Tests | Mark | Notes |
|---|---|---|---|---|
| Q1 `delivery-board` | `delivery/queries/board.ts` | `board.int.test.ts` (34 — 6 statements at 150, truncation; 61; 62; 46) | T | The DR-1 fields are gated on the `delivery` screen (`board.ts:194-208, 267`), but `riders[].to_hand_in_minor` is not gated (F-m1). No N+1: 6 statements, and riders are built in memory. |
| Q2 `rider-cash` | `delivery/queries/rider-cash.ts` | `rider-cash.int.test.ts` (35, 5 statements) | T | The ≤ 60 bound counts came-back rows too (F-m16). |
| Q3 `my-trips` | — | — | B | L. |
| 02b `customer-orders` (DR-12) | `orders/queries/customer-orders.ts` | `test/orders/customer-orders-lines.test.ts` (72) | T | — |
| 13 Q1 / Q3 + DR-11 | `customers/queries/customer-queries.ts:115-145, 264` | `manager-tools.int.test.ts` (71), `customers/queries.int.test.ts` (4 reads) | T | — |

## Events, migrations, audiences

| Item | Mark | Evidence |
|---|---|---|
| DeliveryDetailsSet, DeliveryAddressSet, TripDispatched, DeliveryDelivered, DeliveryCameBack, BlacklistedCodApproved / Used, RiderShortApproved, RiderShortRepaid, RiderShortWrittenOff, DeliveryAreaPauseSet, RiderSlipReprinted, DeliveryPayPlanSet, RiderMarkedIn / Out, 02b LinePriceSet, 13 CustomerAddressUsed, 01d `blacklist_request` AlertRaised | T | Folds in `delivery/projection.ts`; replay identity in `projection.int.test.ts` (23, v1.5 block). |
| RiderSettled, RiderShortBooked | B | Fold `projection.ts:230-252`; the writer is #8. |
| Hub `0047_orders_delivery`, `0048_delivery` (matches §5 DDL), `0049_delivery_design` (matches §5 v1.5) | T | `test/db/orders-delivery-migration.int.test.ts`; projection tests. On this lane `0046` is 13's, not 10's as §2 says; the files say "renumber at merge" (note). |
| Cloud `0035_delivery_config` (A-1 + DR-4 aliases + DR-14 columns + `pause-delivery-area` grants) | T | `apps/cloud/test/delivery-settings/delivery-settings.int.test.ts` (47, 64, 74, 2). |
| Audiences | T | Delivery-stream events have no audience except rider money (`billing/index.ts:407-408`: shift audience and `forOthers`). `delivery_board_changed` carries `bill_keys` only and goes only to devices whose profile has `delivery` (`board-frames.ts:36-43`). OrderContactSet reaches the placer only (`submit.int.test.ts:240-268`). Money audiences: `money-audience.int.test.ts`. No phone, address or note leaks in frames. |

## Audit (AU-1, 04 v1.0.13)

T: `delivery_came_back`, `delivery_address_changed`, `delivery_charge_set`, `rider_short_repaid`, `rider_short_written_off`, `delivery_area_paused` / `_resumed`, `rider_slip_reprinted`, `delivery_pay_plan_changed`, `rider_marked_in` / `_out`, request pairs `blacklisted_cod`, `rider_short` (money pair) and `blacklist_request` (`delivery/audit-map.ts`).
D: AU-1 names the pair `blacklist_request_approved` / `_rejected`, while DR-16 and the code use `blacklist_request_answered` (`audit-map.ts:25`). The spec contradicts itself (F-m8).
B: `rider_settled`, `rider_short_booked`, `delivery_marked_by_desk` (L).

## Strings

All 28 §9 codes have `errors.<CODE>` in `en.ts` with an Urdu entry. All 597 `dl.* dn.* dd.* dc.* rp.*` keys and the `alert.blacklist_request|blacklisted_cod|rider_short.*` / `perm.*` keys have Urdu. I checked this with a jiti script against `apps/client/src/i18n/{en,ur}.ts`. Only gap: `PAYMENT_MODE_INVALID` has no `errors.*` key in either language (F-m10).

## §10 tests by section

| Tests | Mark | Evidence / gap |
|---|---|---|
| 1, 2, 2b, 4, 4b, 5, 6, 7 | T | `submit.int.test.ts`; 2b `test/owner-view/items-delivery.test.ts`; cloud 2. |
| 3, 59 | T | `manager-tools.int.test.ts:167-215`. |
| 8 | W | Not Ready is tested. Missing: lines with no point do not block; an `is_counter` drink is Ready at fire (H4-m17). |
| 9 | T | `dispatch.int.test.ts:150`. |
| 9b | W | Only prepaid is tested. A COD key paid at the desk while WAITING → SETTLED via `prepaid` is not tested. |
| 10 | W | Untested: `cod_blacklisted`, `partly_returned`, `cancel_pending` from `remove_payment` / `reopen_bill`, and `close_without_buyer_id` not blocking. |
| 11, 12, 13, 14, 16, 17 | T | `dispatch`, `ready-alert`, `outcomes` tests. |
| 15, 56, L1–L5 | B | L / task 12. |
| 18 | W | Hub voids incl. the charge line `none` are tested (`voids.int.test.ts:102`). Not tested: one tap raising one request per order, all approved together. The client cancel passes the root only (F-6). |
| 18b | W | The voids → negative balance → `out` per mode part (task 8) has no test. |
| 19, 19b, 25, 26, 27, 29, 30, 31, 33, 41, 45, 49, 50, 52, 55 | B | #8 / BL-3 / day close / Z. |
| 19c, 23 | T | `projection.int.test.ts`. |
| 20 | W | OUT → NOT_EDITABLE and a paid key kept are tested. "WAITING unpaid → re-priced" is covered only via CAME_BACK. |
| 21, 53, 44 | T | `billing.int.test.ts`, `manager-tools.int.test.ts`, `billing/service-charge.int.test.ts`. |
| 22 | T | `dispatch.int.test.ts:189-237` + goldens. Note F-m3. "Reprint needs `dispatch-delivery`" is superseded by 12-Q46. |
| 24, 73 | T | `manager-tools.int.test.ts:217-291` (all four PERMIT_INVALID reasons). |
| 28, 42, 46, 54, 57, 58 | S | Repay / write-off / own_request / ORDER_NOT_DELIVERY / >30 / `blacklisted_cod` day-close block / slip and Q2 door dues / OUT comp refusal are tested; the settle parts are blocked. |
| 32 | W | No #2 pin at n = 1 / 3 / 10 (F-3). |
| 34, 35, 36, 38, 39, 47, 48, 51 | T | — |
| 37 | W | Only `trip_id` reuse is tested. note_id / came_back_id / repayment_id / write_off_id reuse gives 500 (F-2). |
| 40 | W | Not built (retransmit #1 – #10 with different free text). |
| 43 | W | Tested: discount, comp, desk payment, RemovePayment, SetSplits, VoidItems, apply-time refusal. RemoveComp and ReopenBill are not frozen in code (F-5). Return and CloseSplit are blocked. |
| 60, 64, 65, 66, 68, 69, 70, 71, 72, 74, 79, 79b, 79c, 81 | T | `design`, `manager-tools`, `outcomes` tests, cloud tests, `print/slips-golden.test.ts`. |
| 61 | W | The masked-device check leaves out `came_back_at`, `placed_at` and `riders[]` (`board.int.test.ts:229`). |
| 62 | W | Only the OUT rider is checked. "Free after a trip" is not asserted. |
| 63 | W | "An addition keeps `pays_with`; the slip change follows the new due" is not tested. |
| 67 | D | F-m2. |
| 80 | D | Approval fails for reason `other` (F-1). |
| 75, 76, 77 | T | Client unit tests under `features/staff/orders/delivery/{board,intake}`. |
| 78, E1 | W | `12-delivery-{a,b}.spec.ts` run `?lang=en` only (`12-delivery-shared.ts:309`, `b.spec.ts:156`) and have no cancel step. Test 78 asks for "→ cancel (kiosk, en + ur)". |

## Definition of Done (§12.1)

- Every §10 test passes with its number: **no** (15 W, 2 D).
- Handler counts pinned: **no** (F-3).
- Fixtures and goldens: yes.
- Strings: yes, except `PAYMENT_MODE_INVALID`.
- 12-Q21 (PRA) answer recorded: **no**, still open (`docs/OPEN-QUESTIONS.md:190`).
- Design round signed off: yes (v1.5).
- Owner dry run: not possible yet (settle is blocked).
- Plan for tasks 9 – 11b: **missing**. `docs/plans/12-delivery-plan.md` still names spec v1.3, tasks 1 – 8 (F-m12).

## Findings (by severity)

**Blockers:** none. The gate stays off: `submit-order.ts:674` defaults `deliveryBillingReady` to false.

**Major**

1. **F-1 — DR-16 approval fails for came-back reason `other`.**
   - `delivery/kinds.ts:126-130` calls `blacklistDrafts(..., note: null, ...)`, and `customers/commands/blacklist-commands.ts:40` throws `VALIDATION_FAILED {path:'note'}` when `reason === 'other' && note === null`.
   - D-4 maps `other` → `other` and the came-back note is required for `other`. So every such ask can never be approved.
   - Probe: `AnswerRequest` approve → 400; the alert stays `open`; 0 entries.
   - Rows DR-16, D-4; test 80 only uses `refused`. Tied to 12-Q48: the note cannot be copied in a read-only apply.
2. **F-2 — Client ids reused under a new `command_id` crash with 500 INTERNAL_ERROR.** §6.1 common says "same subject → `{changed:false}`, another → `…_ALREADY_EXISTS`". Confirmed by probe (500 each time; the transaction rolls back, so no money moves):
   - #6 `note_id`: `charge.ts:54` plain INSERT into `delivery_texts` PK.
   - #4 `came_back_id` on another order: `mark.ts:126`.
   - #9 `repayment_id`: `projection.ts:256` INSERT into `rider_receivable_moves` PK.
   - #10 `write_off_id`: `rider-shorts.ts:94` and `projection.ts:269`.
   - Also: a second came-back with a new `came_back_id` on the same trip → `409 DELIVERY_NOT_OUT` (`mark.ts:108-109`, `outcomeGate`), where D-3 says "same state on the same trip → `{changed:false}`".
   - Test 37 covers only `trip_id`.
3. **F-3 — No handler statement pins for any 12 command.** This misses DoD "handler counts pinned": test 32 (#2 = 10 + 2n at n = 1/3/10), #1 D3-m32, #5 "4 + ≤ 2", #9 "3", #10 "2", DR-5 "2 + 1", DR-6 "3", DR-7 "3 + permit", DR-15 "3 (+1)". `test/inventory/fixtures/meters.ts` `meterCommand` exists but is unused in `test/delivery/**`. Probe numbers (no printer paired):
   - #2: 6 statements at n = 1, 3, 10.
   - #5: 6.
   - #6: 3.
   - #13: 4.
   - #15 mark-out: 2.
4. **F-4 — DispatchTrip has an N+1.** `dispatch-trip.ts:153` calls `blacklistState(ctx, k.customer_id)` once per came-back unpaid COD key, up to 30 statements. R-8 specifies a "`blacklistState` batch for came-back COD keys" (one read). The v1.5 `isMarkedIn` read (`:130`) also adds +1 that R-8's "10 + 2n" does not show.
5. **F-5 — CH-5 / V-1 freeze is missing on RemoveComp and ReopenBill.**
   - `billing/commands/remove-comp.ts` and `reopen-bill.ts` never call `requireDeliveryNotFrozen` (grep: only discount, payments, set-splits, comp-line, void-items and voids/kind are frozen).
   - V-1: "`VoidItems`, `RemoveComp` refuse with `DELIVERY_BILL_FROZEN`"; CH-5 lists "comp removal" and "`ReopenBill`".
   - `reopen-bill.ts` is touched by `origin/lane-10/invoice-floors` (`f56eedae`), so it may belong to the blocked set. `remove-comp.ts` is not; lead to confirm.
6. **F-6 — Client cancel ignores additions.** `DeliveryDrawer.tsx:461-464` opens `TkRemove` with `orders={[lineOrder]}` (root only), although the additions are loaded at `:125-131`. D-5 / §8 require "one Cancel tap raises one request per order"; a key with an addition is left `partly_cancelled`. Test 18 is not built.
7. **F-7 — Missing tests in the race / idempotency set.**
   - Test 40 (retransmit #1 – #10 with different free text): absent.
   - Test 10 (`cod_blacklisted`, `partly_returned`, `remove_payment` / `reopen_bill` → `cancel_pending`, `close_without_buyer_id` does not block): untested.
   - Test 8 (`is_counter`, no-point lines): untested.
   - Test 43 (freeze: RemoveComp, ReopenBill): incomplete.

**Minor**

8. **F-m1 — Rider cash on Q1 is not gated by the Delivery screen.** `riders[].to_hand_in_minor` and `riders[]` (`board.ts:213-251`) go to every `take-order` / `dispatch-delivery` caller, whatever the device. Only the DR-1 fields check `full`. DR-2 / 12-Q40 (9) say rider cash shows "on the Delivery screen to whoever uses it". Ask whether a non-delivery device (e.g. a waiter tablet) should get it.
9. **F-m2 — #14 refusal code for a blacklisted customer without a permit.** It gives `409 DELIVERY_PREPAID_ONLY` (`pay-plan.ts:49`). Test 67 says `DELIVERY_PERMIT_INVALID`, while DR-7 says "exactly as #1", and #1 gives `PREPAID_ONLY`. The spec contradicts itself; fix the test 67 text or the code.
10. **F-m3 — #2 `printed` type.** #2 returns `printed: boolean` (`dispatch-trip.ts:109, 203`). §6.1 #2 says `printed: number` and test 22 says `printed: 0`, but R-6 says `printed: false`. Fix the spec.
11. **F-m4 — Extra field in `DELIVERY_CHARGE_LOCKED`.** `charge.ts:50-52` sends `{ order_id, state }`; §9 says `{ order_id }`.
12. **F-m5 — `ask_blacklist` from a holder.** It is accepted from a caller who holds `blacklist-customer` (`mark.ts:136`). DR-16: "for a caller **without** `blacklist-customer`".
13. **F-m6 — Two ids unchecked.**
    - #13: the same `reprint_id` on a different order prints again (`reprint.ts:26, 60`: the check is scoped to that order's stream).
    - #15: `attendance_id` is never read (`attendance.ts:43-60`).
    - §6.1 common says "another subject → `…_ALREADY_EXISTS`".
14. **F-m7 — DR-10 does not cover two texts that print.**
    - The order `note`, which DR-9 now prints on the rider slip (12-Q44).
    - A known customer's typed `customer_name` (`delivery-submit.ts:117`).
    - Either can be Urdu → unprintable slip. This is a spec gap; raise it.
15. **F-m8 — Audit pair names.** AU-1 (`blacklist_request_approved` / `_rejected`) contradicts DR-16 and the code (`blacklist_request_answered`, `audit-map.ts:25`).
16. **F-m9 — §5 statement-pin text is stale.** §5 says "the two new projections add 2" to the whole-append pins. The code folds `delivery_area_pauses` and `rider_attendance` inside the existing `delivery` projection (`projection.ts:59-62, 305-322`), so the pin is unchanged (`inventory/z1-gaps-submit.int.test.ts:46`). Fix the spec text.
17. **F-m10 — `PAYMENT_MODE_INVALID` (returned by #9) has no `errors.*` string** in en or ur.
18. **F-m11 — §4.2 `deliveryStateOf(tx, order_ids)` is not built** (`delivery/exports.ts:3`).
19. **F-m12 — The plan is stale.** `docs/plans/12-delivery-plan.md` covers spec v1.3, tasks 1 – 8 only. There is no plan rows for tasks 9, 10 (#9 / #10 / Q2 / shifts fold built anyway), 11a or 11b (CLAUDE.md pipeline step 5, "spec → plan → code").
20. **F-m13 — E2E gaps.** `12-delivery-{a,b}` are English only with no cancel step; test 78 / E1 need en + ur and cancel.
21. **F-m14 — DoD item open:** 12-Q21 (PRA invoice-at-settle) is still unanswered.
22. **F-m15 — #5 text statements.** #5 writes texts in 3 statements (`address.ts:106-108`: DELETE + 2 INSERT) where the spec says "≤ 2 texts"; the whole handler measures 6.
23. **F-m16 — Q2 bound.** Q2's `LIMIT 61` counts came-back rows (`rider-cash.ts:27-29`); §6.3 bounds "OUT / DELIVERED keys (≤ 60)".
24. **F-m17 — Q1 shows only one open trip per rider.** `trip` is the rider's latest open trip only (`board.ts:228`); a rider with two open trips loses the first trip's stops and back-by.

**Checked and found clean:**
- CH-2 lock order (`charge.ts:49-53`: frozen → settled/cancelled → billed/payment → comped).
- Every command re-reads state inside the single writer, so dispatch vs #5 vs cancel are serialised. Dispatch refuses `cancel_pending` / `partly_cancelled`; #5 refuses OUT; voids are frozen while OUT.
- `trip_id` reuse matches the spec (`dispatch-trip.ts:121-127`).
- No address, phone or note in any event payload or WS frame.
- No `contact_viewed` rows for Q1.
- Q1 = 6 and Q2 = 5 statements, both pinned.
