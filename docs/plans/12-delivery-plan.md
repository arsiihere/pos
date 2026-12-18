# 12 Delivery — build plan (tasks 1–8, before the billing gate)

**Status: READY, 2026-12-18.** Spec: `docs/specs/12_Delivery_Spec_v1.3.md` (APPROVED; v1.3 = base sync of owner-approved v1.2). Lead answers: `docs/OPEN-QUESTIONS.md` "12/13 lanes — lead answers 2026-12-18". **Starts after** 13's batch C1 (permission keys, `AlertRaised` v10) is on `module-02b-tk`; 12 task 7b also needs 13's C3-4 exports and C4-1.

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

## After this plan

| Task | Waits for |
|---|---|
| 12 tasks 9–10 (freeze, settle, short ledger, shifts, Z, paid at door, flip the gate) | lead declares 05 stable (12-Q20) |
| 12 task 11 (client: Delivery screen, board, RiderSettle, desk Riders, owner pages) | design handoff in `docs/design/handoff/12-delivery/`; the screens built only for spec rows |
| 12 task 12 (L: rider app) | after the pilot; its own spec round |
