# 13 Customers — build plan (pilot slice, gate-free)

**Status: READY, 2026-12-18.** Spec: `docs/specs/13_Customers_Spec_v1.0.md` (APPROVED; v1.0 = base sync of owner-approved v0.9). Lead answers: `docs/OPEN-QUESTIONS.md` "12/13 lanes — lead answers 2026-12-18". 13 is built **before** 12: 12 consumes 13's permission keys (task 1d), `AlertRaised` v10 (1e) and exports (8, 9).

## Header

| | |
|---|---|
| Branch | `lane-05/customers-13`, cut from `origin/module-02b-tk` (wait for the lead's "tk synced"). Merge `origin/module-02b-tk` into the lane before **every** push. Push only this branch: no PR, merge into others, rebase, reset or force push — the lead opens the PR once `gate.yml` and `lane-e2e.yml` are green on the pushed head. |
| Gate (every task, before every push) | `TMPDIR=/dev/shm flock /tmp/pos-gate.lock -c "pnpm -w typecheck && pnpm -w lint && pnpm -w test"` |
| Rules | TDD (failing test first, then code); one task per commit; commit cites the spec, e.g. `feat(customers): find-or-create at submit [13 v1.0 §3.4, row Q-2]`; fixed statement counts pinned in tests (no N+1); never loosen an assertion or skip a test; "⚠️ Changed by 13" markers on every row applied to another spec. |
| Numbers (lead, 18 Dec; re-check at merge) | hub migration `0047`, cloud migration `0034`; spec bumps 02b v1.0.68, 01d v1.3.43, 01b v1.20, 04 v1.0.12, 05a v1.0.15, 00 HPA v1.23, Foundation v1.22 (error codes — owner approval). |
| Hands-off | invoice numbering / `lane-10/*` files; tax rules (owner to confirm rates). |
| Never in CI | `pnpm test:perf`. |
| Not in this plan | task 12 (02b Q-3 `customer-orders` — 02b never built the query; it waits for its own 02b row), task 13 (client — waits for the design handoff in `docs/design/handoff/12-delivery/`), task 14 (L). |
| Sizes | S ≈ 1–2 h, M ≈ 3–5 h, L ≈ 6–10 h. |

## Batch C1 — foundations (6 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| C1-a | HPA H-1: request-log URL redaction of `phone`, `q` | §4.3 H-1, §11 1a | `apps/hub/src/server.ts`, `apps/hub/test/log-redaction.int.test.ts` | 13 | S | — |
| C1-b | F-1: `stream_type` `'customer'` | §4.3 F-1, §11 1b | `packages/events/src/envelope.ts` | envelope tests | S | — |
| C1-c | §9 error codes → `@pos/domain/src/errors.ts`, Foundation §6.2 list (v1.22 row), client `errors.*` en + ur | §9, §11 1c | `packages/domain/src/errors.ts`, `errors.test.ts`, client strings | errors tests | S | — |
| C1-d | B-1: permissions `edit-customer`, `blacklist-customer`, `view-customer-contact` + 12's `dispatch-delivery`, `deliver-orders`, `settle-rider-cash`; defaults; `MANAGER_EXCLUDED` + `deliver-orders` (Owner keeps all; `default-roles.test.ts:147` list gains it); cloud migration `0034` backfill + `directory_version`; 05a L-1 listed-only | §4.3 B-1, L-1, §11 1d | `packages/domain/src/permissions.ts`, `apps/cloud/src/modules/staff-roles/default-roles.ts`, `apps/cloud/src/db/migrations/0034_*.sql`, client `perm.*` | `[05 #90]`, default-roles tests, 13 B-1 tests | M | C1-c |
| C1-e | D-1: `AlertRaised` v10 + frozen `ALERT_RAISED_PERMISSIONS_V6_V9` and `_V10` lists + readers + upcaster + `packages/events/src/index.ts` re-export | §4.3 D-1, §11 1e | `packages/events/src/events/alert/AlertRaised.v10.ts`, `fixtures/AlertRaised.v10.json`, `packages/events/src/alerts.ts`, `apps/hub/src/alerts/{raise,targets}.ts`, `apps/hub/src/projections/alerts.ts` | 26 | M | C1-d |
| C1-f | Q-1: `phoneKey` + `parsePhone` in `packages/domain/src/phone.ts`; AU-1 audit actions | §4.3 Q-1, AU-1, §11 1f | `packages/domain/src/phone.ts`, `packages/domain/src/audit.ts` | phone unit tests | S | — |

Gate. ≈ 14 h.

## Batch C2 — data (3 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| C2-1 | Event schemas (P and L) + fixtures; `fixtures.test.ts` count | §6, §11 2 | `packages/events/src/events/customer/*.v1.ts`, fixtures | fixtures | M | C1-b |
| C2-2 | Hub migration `0047`: projections + `customer_texts` + `customer_backfill` (seeded row); projection registered after `orders` | §5, §11 3 | `apps/hub/src/db/migrations/0047_customers.sql`, `apps/hub/src/customers/projection.ts` | 11, 35 | M | C2-1 |
| C2-3 | Audit map (statically imported) before the commands | §4.3 AU-1, §11 4 | `apps/hub/src/customers/audit-map.ts` | audit map test | S | C2-2 |

Gate. ≈ 9 h.

## Batch C3 — commands (4 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| C3-1 | Commands 1–5 + `visibility.ts` (contact visible, masking V-1, V-2) | §6.1 #1–#5, §3.5, §11 5 | `apps/hub/src/customers/commands/*`, `apps/hub/src/customers/visibility.ts` | 1–6, 12, 25, 27–29, 31 | L | C2-3 |
| C3-2 | Commands 6–8 (addresses: add, replace, remove; limit 5) | §6.1 #6–#8, §3.3, §11 6 | commands | 7, 8 | M | C3-1 |
| C3-3 | Commands 9–10 (blacklist add, lift; listed device) | §6.1 #9–#10, §3.6, §11 7 | commands | 9, 10 | M | C3-1 |
| C3-4 | Exports: `customerOfPhone` (`{ customer_id, name }`), `linkCustomerAtSubmit({ known })`, `savedAddress`, `addressDrafts` (`skipped: 'limit'`), `writeCustomerTexts`, `blacklistState`, `blacklistDrafts`, `addressUsedDrafts`, `contactVisible`, `maskCard` | §4.2, §11 8 | `apps/hub/src/customers/exports.ts` | 21 | M | C3-2, C3-3 |

Gate. ≈ 18 h.

## Batch C4 — wiring and reads (3 tasks)

| ID | Task | Spec § | Files | Tests | Size | Depends on |
|---|---|---|---|---|---|---|
| C4-1 | **Cross 02b** Q-2: drafts spread into `SubmitOrder`'s events right after `OrderContactSet`, before `ctx.tx.append` (`submit-order.ts:347` / `:364`); 02b v1.0.68 row | §3.4, §4.3 Q-2, §11 9 | `apps/hub/src/orders/commands/submit-order.ts`, 02b spec bump | 14, 15 | M | C3-4 |
| C4-2 | Queries Q1–Q3 (search, sheet, picker) with masking | §6.2, §11 10 | `apps/hub/src/customers/queries/*` | 16–20, 24, 30, 32–34 | L | C3-4 |
| C4-3 | `BackfillCustomers` + HPA H-2 admin page | §6.1a, §4.3 H-2, §11 11 | `apps/hub/src/customers/backfill.ts`, `apps/hub/src/admin/*` | 22 | M | C4-1 |

Gate. ≈ 16 h. **Lane done** = batches C1–C4 merged; 12's lane may start its task 1 after C1-d / C1-e are on `module-02b-tk`.

## Waiting (not in this lane)

| Task | Waits for |
|---|---|
| 13 task 12 (02b Q-3 `customer-orders`) | a 02b row for the query (02b §6.18b was never built — lead 18 Dec) |
| 13 task 13 (client: Manager tools → Customers, sheet, masked, blacklist, buyer ID) | design handoff committed (`CustomerSearch`, `CustomerSheet`, `CustomerMasked`, `BlacklistAdd`, `BuyerId`; `Insight` is PROPOSED) |
| 13 task 14 (L: tags, notes, archive + 12's erase) | after the pilot |
