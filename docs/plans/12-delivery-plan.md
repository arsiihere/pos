# 12 Delivery — build plan (tasks 1–8 before the billing gate; ⚠️ v1.5 status of tasks 9 – 11b and the e2e at the end)

**Status:** tasks 1–8 DONE; ⚠️ brought up to spec v1.5 on 2026-12-20 (step-8 review F-m12) — see "v1.5 tasks and status" at the end. *Original status: READY, 2026-12-18.* Spec: `docs/specs/12_Delivery_Spec_v1.3.md` (APPROVED; v1.3 = base sync of owner-approved v1.2). Lead answers: `docs/OPEN-QUESTIONS.md` "12/13 lanes — lead answers 2026-12-18". **Starts after** 13's batch C1 (permission keys, `AlertRaised` v10) is on `module-02b-tk`; 12 task 7b also needs 13's C3-4 exports and C4-1.

## Header

| | |
|---|---|
| Branch | `lane-05/delivery-12`, cut from `origin/module-02b-tk`. Merge `origin/module-02b-tk` before **every** push. Push only this branch; no PR / merge into others / rebase / reset / force push — the lead opens the PR when `gate.yml` and `lane-e2e.yml` are green on the pushed head. |
| Gate | `TMPDIR=/dev/shm flock /tmp/pos-gate.lock -c "pnpm -w typecheck && pnpm -w lint && pnpm -w test"` |
| Billing gate | `deps.deliveryBillingReady` stays **false**: every delivery submit answers `409 DELIVERY_DISABLED` in production; tests override it. Tasks 9–10 (05 BL-1 – BL-7: freeze, settle, short ledger, shifts, Z) are **not** in this plan — they wait for the lead to declare 05 stable (12-Q20; cut-off 31 Jan 2027). |
| Rules | TDD; one task per commit, citing the spec (`feat(delivery): dispatch a trip [12 v1.3 §6.1 #2, R-1 – R-8]`); statement counts pinned (whole-append pins = pre-08c count + 3, a new projection adds 1 and says so — CLAUDE.md); `SCREEN_KEYS.length`, never a hard-coded count; "⚠️ Changed by 12" on every row applied to another spec; never loosen an assertion or skip a test. |
| Numbers (lead 18 Dec; re-check at merge) | hub migrations after 13's `0047` (next free at merge: the `orders` rebuild, then 12's tables); cloud after 13's `0034`; spec rows take 02b v1.0.68+, 03b v1.0.49, 03c v1.0.39, 05a v1.0.15, 01d v1.3.43+, 04 v1.0.12, 01a v2.21, 05 v1.0.98 (BL-0 only), Foundation v1.22 (error codes, owner approval). |
| Hands-off | `lane-10/*` billing files (invoice numbering, `0046`); before touching any billing file run `git log origin/lane-10/*` on it. Tax rules (owner to confirm rates). |
| Reuse, never copy (lead 18 Dec) | hub: `orders/{build-submit,commands/submit-order,projection,phone-key,queries/open-orders,queries/order-contact,queries/eta-preview}.ts`, `kds/{bag-ready,kinds,order-screens}.ts`, `print/{api,bill-routes}.ts`. Turn `order_type === 'takeaway'` branches into generic ones. |
| Design | not in the repo yet; task 11 (client) is not in this plan. The 94 PROPOSED frames are not built. |
| Sizes | S ≈ 1–2 h, M ≈ 3–5 h, L ≈ 6–10 h. |

## Batch D1 — codes, roles, kinds, settings (6 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| D1-1a | §9 codes → `errors.ts`, Foundation §6.2 (v1.22), client `errors.*` | §9, §11 1a | `packages/domain/src/errors.ts`, strings | errors tests | S | — |
| D1-1b | Rider role seed (`rider` in `roles_default_key_check`, cloud migration), Cashier `dispatch-delivery` + `settle-rider-cash`, Rider idle TTL 4 h | B-1, R-1, §11 1b | `default-roles.ts`, cloud migration | 12 | M | 13 C1-d |
| D1-1c | F-1 `stream_type` `'delivery'`; ID-1 `{ kind: 'delivery', token, date }` identifier | F-1, ID-1, §11 1c | `packages/events/src/envelope.ts`, `packages/domain/src/kds.ts` | envelope / identifier tests | S | — |
| D1-1d | D-1 kinds `rider_short`, `blacklisted_cod` (05 request-kind shape) appended to `MANAGER_REQUEST_KINDS`; `AnswerRequest.decision_values`; AU-1 audit map; H-1 | D-1, AU-1, H-1, §11 1d | `apps/hub/src/delivery/kinds.ts`, `packages/domain/src/alert-constants.ts`, `apps/hub/src/delivery/audit-map.ts` | 51 | M | 13 C1-e |
| D1-2a | 01a A-1 cloud DDL (`delivery_settings`, `delivery_areas`, `delivery_charge_rules`, `tenant_id`) + `modules/delivery-settings` + hub snapshot | A-1, §11 2a | `apps/cloud/src/modules/delivery-settings/*`, cloud migration | 47 | L | D1-1a |
| D1-3 | `deliveryCharge` (pure: area + amount rules, ordered) | CR-1 – CR-5, §11 3 | `packages/domain/src/delivery/charge.ts` | unit tests | S | — |

Gate. ≈ 18 h. (D1-2b owner pages are client work — after the design handoff.)

## Batch D2 — events, orders rebuild, projection (4 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| D2-4 | P event schemas + fixtures; 02b `LinePriceSet` | §6.1, Q-1 (f), §11 4 | `packages/events/src/events/delivery/*.v1.ts`, `LinePriceSet.v1.ts` | fixtures | M | D1-1c |
| D2-5 | 02b Q-1 (a), (b): `orders` table rebuild (CHECK + `delivery`, every column through `0045`) + per-type tokens; `OrderType` + `'delivery'` (`contracts.ts:10`) | Q-1 a, b, §11 5 | hub migration, `orders/contracts.ts`, token code | rebuild / token tests | L | D2-4 |
| D2-6 | Hub migration for 12's tables (`delivery_*`, `rider_*`, `delivery_bills`, `delivery_invoices`, `delivery_texts`) + `delivery` projection + `eraseCustomerDeliveryTexts` export | §5, §3.2, §4.2, §11 6 | hub migration, `apps/hub/src/delivery/projection.ts`, `exports.ts` | 23 | L | D2-5 |
| D2-7a | 05 BL-0 pre-gate reads: `BillOrderType` + `'delivery'`, `keyCashDue`, `deliveryChargeLocked`, `closeBlockers`, `branchCanCredit`, `WaiveBuyerId.order_id` (05 v1.0.98 row) | BL-0, §11 7a | `billing/commands/ensure-bill.ts`, `billing/queries/*`, `billing/commands/waive-buyer-id.ts` | 19c | M | D2-6 |

Gate. ≈ 24 h.

## Batch D3 — submit and commands (5 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| D3-7b | 02b Q-1 (c)–(m): delivery submit behind the gate (customer link, address texts, charge line, promise, additions only to an unpaid WAITING key) | §3.3, Q-1, §11 7b | `orders/build-submit.ts`, `orders/commands/submit-order.ts`, `orders/projection.ts:253, 284`, `orders/queries/open-orders.ts` | 1, 2 (not 2b), 4, 4b, 5, 6, 7, 36 (not shift audience) | L | D2-7a, 13 C4-1 |
| D3-8a | #2 `DispatchTrip` (readiness, float, served drafts, rider slip with door prices) + 03c P-1 / P-2 | §6.1 #2, R-1 – R-8, P-1, P-2 | `apps/hub/src/delivery/commands/dispatch-trip.ts`, `print/*` | 8–13, 22, 48, 37 | L | D3-7b |
| D3-8b | #3 / #4 delivered / came back; #5 address change; D-4 reason mapping | §6.1 #3 – #5, D-3, D-4, D-7 | commands | 14, 16, 17, 20, 60 | M | D3-8a |
| D3-8c | #6 charge, #7 blacklisted COD permit; unpaid cancel paths (D-5, voids first) | §6.1 #6, #7, D-5 | commands | 18, 18b (voids part), 21 (unbilled part), 24, 38, 59 | M | D3-8b |
| D3-8d | K-1 (Ready alert `counter_screen: 'delivery'`, bag-ready token join + type in bag key + charge line out of cards) + 05a S-1 (`SCREEN_KEYS` + `delivery`) + 04 V-1 + Q1 `delivery-board` | K-1, S-1, V-1, §6.2 Q1 | `kds/bag-ready.ts`, `kds/kinds.ts`, `kds/order-screens.ts`, `packages/domain/src/screens.ts`, `apps/hub/src/delivery/queries/board.ts` | 3, 13, 34, 46 (excl. #8), 54 (`blacklisted_cod` part) | L | D3-8a |

Gate. ≈ 34 h. **Lane done** = batches D1–D3 merged, the gate still off.

## After this plan (as of 2026-12-18, kept for history)

| Task | Waits for |
|---|---|
| 12 tasks 9–10 (freeze, settle, short ledger, shifts, Z, paid at door, flip the gate) | lead declares 05 stable (12-Q20) — **done 2026-12-19, owner: billing complete, gate ON** |
| 12 task 11 (client) | design handoff — **given by the owner 2026-12-20** (canvas "Delivery and Customers"; gaps `docs/design/handoff/12/`) |
| 12 task 12 (L: rider app) | **owner 2026-12-20: not now** |

## ⚠️ v1.5 tasks and status (2026-12-20)

Spec `docs/specs/12_Delivery_Spec_v1.5.md` (APPROVED, owner 2026-12-20, 12-Q40 – Q47). Status: **built** = merged on `lane-05/delivery-12` with tests; **blocked (lane-10)** = needs lane-10's `close-split.ts` changes (owner chose 2026-12-20 that lane-10 makes them; request note given to the owner); **deferred (owner)**.

### Task 9 — 05 delivery money rows (05 v1.0.99)

| ID | Task | Spec § | Status | Commits |
|---|---|---|---|---|
| D9-1 | BL-1 freeze (discount, comp, desk pay, remove pay, SetSplits; CompLine on OUT), charge line undiscountable, `DELIVERY D12` labels; BL-6 charge item out of item sales; BL-2 `collected_by_staff_id`; BL-5 fiscalize default | BL-1, BL-2, BL-5, BL-6, CH-3, 02b Q-1 (n) | built | aac4aad0, 43f31e89, 685082e1, b2745e44 |
| D9-2 | V-1 void freeze + charge line disposition `none` | V-1, CH-4, CH-5, D-5 | built | a888bde3 |
| D9-3 | `CloseSplit` freeze, zero-due close | BL-1, BL-4, CH-5, test 43 | **blocked (lane-10)** | — |
| D9-4 | `ReopenBill` / `ReturnFromInvoice` freeze; BL-3 delivery returns + paid cancel (D-6); RemoveComp freeze | BL-3, CH-5, D-6, tests 19, 19b, 54 | **blocked (lane-10)** for reopen / return / day close; RemoveComp freeze open (review F-5) | — |

### Task 10 — rider cash (05 v1.0.100)

| ID | Task | Spec § | Status | Commits |
|---|---|---|---|---|
| D10-1 | BL-7 no rule service charge on delivery | BL-7, test 44 | built | 4d23bbb0 |
| D10-2 | BL-4 (a) shifts fold: float out, settle, repay | BL-4, S-4, S-8, tests 25, 28 | built (fold) | 448d22aa, 9a298f92 |
| D10-3 | #9 `RepayRiderShort`, #10 `WriteOffRiderShort` | §6.1 #9, #10, S-8 | built | e6545ecb |
| D10-4 | Q2 `rider-cash`; rider money shift audience | §6.3 Q2, §3.11, tests 35, 36 | built | f7cb5e63, 9a24b199 |
| D10-5 | #8 `SettleRider` (S-1 – S-12), settlement slip (03c P-1 (c) slip), `note_now` (D-1), day-close delivery warnings (test 33), shift paper / X / Z rider rows (test 45), **flip the gate default** | §6.1 #8, S-*, BL-4, D-1 | **blocked (lane-10)** — `CloseSplit` `print_receipt: false` + settle path without the desk hold | — |
| D10-6 | `deliveryStateOf` export | §4.2 | deferred: no built consumer; lands with the Z sections of D10-5 (review F-m11) | — |

### Task 11a — hub side of the design round (DR-1 – DR-16)

| ID | Task | Spec § | Status | Commits |
|---|---|---|---|---|
| D11a-1 | v1.5 events, hub `0049`, folds | §5, DR-3, DR-5, DR-15 | built | d71b9140, 36c66e90 |
| D11a-2 | permission `pause-delivery-area` + cloud grant, v1.5 error codes, 12-Q45 | DR-5, §9 | built | ce530330, 53905a96 |
| D11a-3 | #12 area pause, #15 rider attendance + `RIDER_NOT_IN`, tender, printable texts (DR-10), audit maps | DR-3, DR-5, DR-10, DR-15 | built | ec04180a |
| D11a-4 | rider slip and kitchen ticket fields (DR-8, DR-9) | 03c v1.0.40, 03b v1.0.50 | built | 915ac724 |
| D11a-5 | #13 `ReprintRiderSlip`, #14 `SetDeliveryPayPlan` | DR-6, DR-7 | built | e4cc3abf |
| D11a-6 | #13 for anyone signed in (`any-staff`, 00 HPA v1.24 H-A1, 12-Q46) | DR-6 | built | 64a1ebf8, 070a3662, e6d0e28d |
| D11a-7 | Q1 widened (customer fields on the Delivery screen, riders of the day, trips, back-by, cash, pauses) | DR-1, DR-2 | built | 2d8de1f3 |
| D11a-8 | cloud area aliases, slow-kitchen and delivery-rush settings | DR-4, DR-14 | built | 47968f16 |
| D11a-9 | customer card order count + open deliveries | DR-11 (13 v1.2) | built | 8982cd29 |
| D11a-10 | `customer-orders` (Repeat), no amount (12-Q47) | DR-12 | built | 292c5bad, 80c53e68, 46806dee |
| D11a-11 | `AlertRaised` v11 `details.entries` (2 newest blacklist entries) | DR-13 (01d v1.3.45) | built | 50b774b8, 354a10a0 |
| D11a-12 | `blacklist_request` kind, `ask_blacklist` on #4 | DR-16 | built; approval with reason `other` fails (review F-1, open) | 44d4c790 |

### Task 11b — client (design canvas, `docs/design/handoff/12/`)

| ID | Task | Status | Commits |
|---|---|---|---|
| D11b-1 | design gaps + reuse plan; owner answers 12-Q40 | built | 998cbcb5, 98756259, cd25432a |
| D11b-2 | order screen delivery arm (intake, lookup, permit wait, Send, sent card) | built | 4a5c0060, 202949b7, 7797c190, 76ee94ac, eeb80387, 358f235c, 2650ce16 |
| D11b-3 | order screen v1.5 (order count, open-delivery banner, tender, nicknames, English letters, longer than usual, read-back, Hold, refusal texts) | built | e50946de, 9e8f2062, 94b0f311 |
| D11b-4 | Repeat an old order (delivery + takeaway) | built | 6a942b81 |
| D11b-5 | one delivery drawer (+ v1.5 contact, pays with, reprint, collect at the door) | built | 8bd6b862, f573760b, 7371837a |
| D11b-6 | Pass PAID / NOT PAID / CASH AT DOOR | built | 90567b4b, 3d988fba |
| D11b-7 | board (pick, load check, undo, rush, tabs), v1.5 (customer, riders of the day, attendance, pause, find), the Takeaway strip, one board contract, the Delivery screen page | built | 57489752, 04973292, ca421679, ff3d05e3, 85fa629e, cb35d195, a4b5ce8a, 4c910a37 |
| D11b-8 | rider-lane time axis | built | bf1b2a5e |
| D11b-9 | cash-once answer at once (alert_closed → permit wait) | built | 5ccfb13b, 30b84ab5 |
| D11b-10 | desk Riders section + rider-debt sheet (Repay, Write off) | built | 98d98bad, 46f12b0a |
| D11b-11 | client cancel of a delivery with additions (all its orders) | open (review F-6) | — |
| D11b-12 | settle screens (SettleExact … Done), NoteCount extraction | **blocked (lane-10)** — need #8 | — |
| D11b-13 | rider phone screens, settle on a tablet, Insight | **deferred (owner)**: rider app not now; tablet settle later (12-Q40 (19)); Insight later, required (12-Q42) | — |

### E2E (CLAUDE.md pipeline 9)

| ID | Task | Status | Commits |
|---|---|---|---|
| DE-1 | `12-delivery-a` (kiosk: call, new customer, cash-once permit), `12-delivery-b` (tablet: board, came back, blacklist tick, Takeaway strip); `12-` in the lane pre-push set; CI timings | built (green on CI ce834b1c) | 3627aef3, 6843655b, 6ae21106, 65676349, a789dedf |
| DE-2 | Urdu run and a cancel step (test 78 / E1) | open (review F-m13) | — |

### Open for the owner

- **12-Q21:** does PRA accept a COD delivery's invoice issued at settle, hours after the food reached the customer? Still unanswered; it is a Definition-of-Done item (review F-m14).
