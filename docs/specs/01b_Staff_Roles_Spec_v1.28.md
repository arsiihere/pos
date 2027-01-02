# 01b Staff and Roles — Module Spec v1.28

## Changing an order: its type, a dish, pack (21 v0.5 §7) — v1.28

**v1.28 — READY (2027-01-02, with 21 v0.5 READY; "Order changes", step 2).** On v1.27. The rules and their reasons are in [21](21_Order_Type_Change_Spec_v0.5.md); where a row here and an older rule below differ, the row counts.

| Row | Change |
|---|---|
| CO-1 | **New permission `change-order`**, derived from the device's screens (21 R-23, the way of 08 S1b-1): Dine-in, Takeaway, Parking, Delivery and Cashier give it. No role can give it or need it, and the roles page does not list it; a person's "Never allow" still takes it away. |
| CO-2 | Who may say yes to a change that needs an OK: the roles of the branch's setting; with none set, whoever holds `approve-void` (21 R-23a). |

## Skipping the buyer's details (05 v1.0.114 BD-3) — v1.27

**v1.27 — READY (2026-12-31, owner, with 05 v1.0.114).** On v1.26.

| Row | Change |
|---|---|
| R-1 | §6.15 defaults: `close-without-buyer-id` is allowed (branch) for Cashier (was: requires approval by Manager) and for Order taker (was: none). Active default roles of existing tenants by cloud migration 0048. |

## Orders to suppliers (15 v0.3 §4) — v1.26

**v1.26 — READY (2026-12-29, with 15 v0.3; 08e Phase 8A, N-6 and N-7).** On v1.25. The rules are in [15](15_Purchase_Orders_Spec_v0.3.md); markers "⚠️ 15 v0.3 (row X)" stand in the code.

| Row | Change |
|---|---|
| R-1 | A new permission `order-stock` ("Order goods from suppliers"), given by the device screen `inventory`, which gives six now; granted to the active default Owner and Manager roles (cloud migration 0041); "Never allow" keeps one person out (15 O-36). |

## Suppliers and khata (14 v0.3 §4) — v1.25

**v1.25 — READY (2026-12-28, with 14 v0.3; 08e Phase 7A, N-3).** On v1.24. The rules are in [14](14_Suppliers_Khata_Spec_v0.3.md); markers "⚠️ 14 v0.3 (row X)" stand in the code.

| Row | Change |
|---|---|
| R-1 | A new permission `manage-suppliers` ("Suppliers: what we owe, bills, payments"), given by the device screen `suppliers`; "Never allow" keeps one person out (14 P-43). |

## The count reminder's setting (08 v1.4.7 A-2, E4-12) — v1.24

**v1.24 — READY (2026-12-27, with 08 v1.4.7; 08e Phase 4, S-4).** On v1.23.

| Row | Change |
|---|---|
| B-4 | §6.10: the branch settings' PATCH input, `BranchEngineSettings` and `BRANCH_ENGINE_SETTING_KEYS` gain `inventory_count_at_close` (`off` \| `warn`, hub default `warn`). Owner app, branch settings: the section "Count at day close" with Remind and Off. |

## The Inventory screen gives the right (08 v1.4.5 S1b-1, S1b-4) — v1.23

**v1.23 — READY (2026-12-27, with 08 v1.4.5; 08e Phase 2, S-1b; owner ruling R4).** On v1.22.

| Row | Change |
|---|---|
| I-1 | On a device session `receive-stock`, `record-waste`, `count-inventory`, `close-daily-sheet` and `reverse-inventory-entry` come from the device's Inventory screen (05a v1.0.16), not from the role. A denial on a person wins. Stored grants stay; admin sessions keep using them. |
| I-2 | Roles editor: the five are text rows "Given by the Inventory screen"; no auto-tick; saved unchanged. "Undo own entries" is now "Undo stock entries". |

## Final with PRA / Final bill (05 v1.0.101) — v1.22

**v1.22 — APPROVED (owner 2026-12-20, with 05 v1.0.101: the five points "Final with PRA / Final bill").** On v1.21. Markers "⚠️ Changed by 05 v1.0.101 (row FB-P1)" go in the code and in every section the row names.

| Row | Change |
|---|---|
| FB-P1 | New permission **`close-bill-system-only`**: close a bill as "Final bill" (recorded, not sent to the authority) where the order type's default is "Final with {AUTHORITY}" (05 FB-1 (b)). Group `bills`, scope branch, **approvable** (⚠️ 05-Q2, owner 2026-12-20: the owner sets allowed or "ask a manager"; the request kind is 05 FB-5's `close_system_only`). Default roles: **Owner, Manager**. Catalogue entry in `@pos/domain` `PERMISSION_CATALOGUE`, label `perm.close-bill-system-only` (en / ur). Cloud grant in `0035` (lane-local; the same block as `pause-delivery-area`). The older cloud migration tests' bump counts move as for 12 DR-5. |
| FB-P2 | ⚠️ 05-Q1 (owner 2026-12-20): new permission **`fiscalize-invoice-later`**: send a closed "Final bill" invoice to the authority later (05 FB-10 `FiscalizeLater`). Group `bills`, scope branch, approvable, default roles **Owner** and **Manager**; cloud grant in `0035` with FB-P1. |


## 12 Delivery rows (12 v1.5 §4.3a) — v1.21

**v1.21 — APPROVED (owner 2026-12-20, with 12 Delivery v1.5; design round answers 12-Q40 – Q44).** On v1.20. Markers "⚠️ Changed by 12 v1.5 (row DR-n)" go in the code and in every section a row names.

| Row | Change |
|---|---|
| DR-5 | New permission **`pause-delivery-area`** (orders, `branch`, allowed-only, not money). Default grants: Owner (every permission), Manager. Not Cashier, not Rider. Appended to the catalogue and `default-roles.ts`; `directory_version` bump on seed. |


## 12 Delivery rows (12 v1.3 §4.3) — v1.20

**v1.20 — APPROVED (owner, with 12 Delivery v1.2 on 2026-12-08; carried by 12 v1.3, base sync 2026-12-18).** Applied by lane `lane-05/delivery-12`. Markers "⚠️ Changed by 12 v1.3 (row X)" sit in the code and in every section a row names.

| Row | Change |
|---|---|
| B-1 | `dispatch-delivery` (orders, `branch`, allowed-only); `deliver-orders` (orders, `branch`, allowed-only); `settle-rider-cash` (bills, `branch`, allowed-only, not money) — the three keys land in **13's task 1d** (frozen v10 list). **Owner keeps every permission** (`PERMISSIONS.map(allowed)`, test `[05 #90]` stays green; its hard-coded Manager exclusion list (`apps/cloud/test/default-roles.test.ts:147`) gains `deliver-orders` (D5-m7)); **`MANAGER_EXCLUDED` gains `deliver-orders`** in the same commit (`default-roles.ts:31`); the rider picker excludes anyone holding `dispatch-delivery` (R-1). **Rider role:** `roles_default_key_check` widened with `rider` (cloud, `0022` pattern), `DefaultRole.name` + seed "Rider" (`deliver-orders` only; idle TTL 4 h = the cloud CHECK cap); backfill + `directory_version`. Defaults: owner (all), manager and cashier `dispatch-delivery`, `settle-rider-cash` (owner 12-Q26, D4-M7). |

## 13 Customers rows (13 v1.0 §4.3) — v1.20

**v1.20 — APPROVED (owner 2026-12-08, with 13 Customers v0.9; carried by 13 v1.0, base sync 2026-12-18).** Applied by lane `lane-05/customers-13`. Markers "⚠️ Changed by 13 v1.0 (row X)" sit in the code and in every section a row names.

| Row | Change |
|---|---|
| B-1 | `edit-customer` (group `orders`, scope `branch`, allowed only, not listed-only, not money); `blacklist-customer` (group `orders`, scope `branch`, allowed only, **listed-only**, not money). Defaults (`apps/cloud/src/modules/staff-roles/default-roles.ts`): owner, manager both; cashier `edit-customer`; order_taker, waiter, cook, pass none; rider (12's role, after 12's task 1b) none. Cloud backfill migration + `tenants.directory_version` bump (`0022` pattern). Client strings `perm.edit-customer`, `perm.blacklist-customer` (en, ur). **`MANAGER_EXCLUDED` gains `deliver-orders`** in the same commit; Owner keeps every permission (`[05 #90]` stays green; its hard-coded Manager exclusion list in `apps/cloud/test/default-roles.test.ts:147` gains `deliver-orders`; 12-Q26). **Also adds 12's three keys to the catalogue** (`dispatch-delivery`, `deliver-orders`, `settle-rider-cash`; their scopes per 12 B-1; from this commit Owner holds all three and Manager holds `dispatch-delivery` and `settle-rider-cash` through the existing rules — harmless, no command uses them yet; Cashier and Rider defaults land in 12's task 1b) so the frozen v10 list is real (C3-8). |

## Pass late and buzz settings on the settings wire (03b v1.0.46) — v1.19

**v1.19 — APPROVED (owner, 2026-12-15, with 03b v1.0.46).** One row, applied by lane `lane-05/pass-r3b`.

| Row | Change | Where |
|---|---|---|
| B-3 | The branch settings wire (`BranchEngineSettings`, `GET` / `PATCH` of the branch settings) carries **`dish_late_pct`** (integer 110–400; the 0031 CHECK), **`pass_vibrate`** and **`pass_sound`** (booleans), with the other engine settings (01a A-4). The `PATCH` takes any of them (the body is `BranchEngineSettings.partial()`), writes an audit row as every settings write, and bumps `config_version`. | `@pos/events` `admin/staff.ts`; cloud `modules/staff-roles` (keys from `BRANCH_ENGINE_SETTING_KEYS`) |

## 08c chip kinds on the settings wire (owner 2026-12-08) — v1.18

**v1.18 — APPROVED (owner 2026-12-08 04:56 PKT, "approve"; with module 08 v1.4 (08c v1.1 = Part C, 08d v1.0.1 = Part D)).** Applies the module-08 §4.5 rows below (08 v1.4 Part C §4.5 / Part D §4.5; reviews `docs/reviews/08c_*`, `08d_v1.0_hostile_recheck.md`, `08_v1.4_*`). Markers "⚠️ Changed by 08c v1.1 (row X)" / "⚠️ Changed by 08d v1.0.1 (row X)" sit in every section a row names. **Final sync (lead 2026-12-09, AD-47):** built on the module's newest **v1.17**, whose text and "Changed by" markers all stand; 08c's delta (the rows below and their markers) re-applied on it, plus the 08 v1.4.1 as-built notes. The module still had v1.17 as its newest, so 08c keeps v1.18. v1.17 is kept as history.

- **Row B-1** (**01b v1.17 → next**, §6.10 (its PATCH statement line), `packages/events/src/admin/staff.ts` `BranchEngineSettings`): `comp_reason_chip_kinds: z.array(z.enum(COMP_CATEGORIES))`. Chips are matched by `trim(lower(label))`, first match (C9). Three PATCH shapes (run 4 m-10): **chips + kinds** → taken as sent, lengths must match; **chips alone** → the stored row is read (+1 read), unchanged labels keep their kinds, new labels get `'other'`; **kinds alone** → length checked against the stored chips (the same +1 read). A length mismatch → `400 VALIDATION_FAILED { issues: [{ path: 'comp_reason_chip_kinds' }] }`. The generic settings PATCH (`staff-roles/repository.ts:807`, `SET ${assignments}` over `BRANCH_ENGINE_SETTING_KEYS`) follows the same rules; **§6.10's statement line gains + 1**. The fixture `apps/cloud/test/config-sync/snapshot-v4.int.test.ts:145` (2 chips) also sets 2 categories (run 2 n-10, run 4 M-5) (why: C9)

**As built (08 v1.4.1 §E, applied at the final sync):**

- ⚠️ Changed by 08 v1.4.1 (AD-27) — §6.10 PATCH statement line (text): **(board)** "+1" → "**+0** (the locked branch row read carries the stored chips); pinned at 7."
- ⚠️ Changed by 08 v1.4.1 (AD-34) — B-1 wire (text): "`BranchEngineSettings.comp_reason_chip_kinds` is **required** on the branch read wire (PATCH stays partial); `staff-roles/service.ts` no longer defaults it."
- ⚠️ Changed by 08 v1.4.1 (AD-20) — B-1 (text): "The branch-settings version hash includes the kinds → one `CONFIG_STALE` per open owner app at deploy."
- ⚠️ Changed by 08 v1.4.1 (AD-29) — B-1 as-built (board) (text): cross-reference to 00 §6.19 `no_pin_staff`.
- ⚠️ Changed by 08 v1.4.1 (AD-9) — §6.8 / `AuditEntity` (text (note)): "`AuditEntity` gains `'meal_person'`; it still lacks `recipe` / `recipe_version` (pre-existing, not 08c's)."

## v1.17 — fold (owner 2026-11-29 DESK-BUILD; lane `lane-05/desk-build`)

⚠️ Changed by v1.17: v1.16 (DESK-QA, rows DB-1 – DB-3) **plus** the QA-R4 rows of **v1.15** (R4-1, R4-2, tests R4-T1 – R4-T4, lane r4-polish), which v1.16 was written beside and never folded. No new rule; both sections below are unchanged text.

| Version | Change |
|---|---|
| v1.17 | Fold: v1.16 + v1.15's QA-R4 rows R4-1, R4-2 (and every in-body "⚠️ Changed by v1.15" marker). Checked by a diff of v1.14 → v1.15 against v1.17. |

## Owner rulings 2026-11-29 DESK-QA — v1.16

⚠️ Changed by v1.16 (owner 2026-11-29 DESK-QA; Chrome QA of the cash desk, build ba2bced9; lane `lane-05/desk-guard`). On v1.14 (v1.15 is a parallel lane; the reviewer stacks them). Documentation of the grants only; no permission, scope, role default, wire or code change in 01b.

| Row | Ruling | Change | Where |
|---|---|---|---|
| DB-1 | D-1: every advance and every settle needs manager approval. | `record-petty-cash` `allowed` no longer records an **advance** or a **settle** directly: 05 v1.0.40 DG-2 / DG-3 always raise a request (answered by holders of `close-shift-for-others`, on their own device). `out` / `in` keep the grant + `petty_cash_limit_minor` rule. The role editor's text for the permission says so ("Advances and settles always need a manager"). | §3.3 catalogue note, §8 role editor |
| DB-2 | D-2: Remove payment needs approval except a 2-minute cash undo. | `take-payment` (allowed-only, unchanged) covers `RemovePayment` only for the undo of 05 DG-5; every other removal raises 05's `remove_payment` request (holders of `close-shift-for-others`). The role editor's text for `take-payment` says so. | §3.3 catalogue note, §8 role editor |
| DB-3 | D-3: no shift, no money. | `take-payment` and `record-petty-cash` act only on the caller's **own** open shift (05 DG-6); the permission alone never books money. | §3.3 catalogue note |

## Owner rulings 2026-11-29 QA-R4 — v1.15

⚠️ Changed by v1.15 (owner 2026-11-29 QA-R4; QA round 4, lane r4-polish). Binding; wins over anything below it contradicts.

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| R4-1 | **Owner ruling R4-1 (Pass sign-out):** "A Pass person is never signed out by idle while the Pass has any open bag (cooking or ready, not handed); with no open bag the Pass idle time is 30 min (default for the Pass role; owner can still change it). Hub-side so it can't be bypassed." | **§6.3a Idle hold (new, extends B13 and 00 M46 / M5):** a staff session the hub holds is not idle, whatever its role's idle time: every idle check (guarded request, command, query, socket auth, sign-in) and the sweeper honour the hold, and the sweeper moves a held session's activity to now on each run, so the idle time counts from the hold's end. The one hold is 03b v1.0.22 §3.4a (a session on a Pass device whose point has an open bag). **§6.15:** the default **Pass** role's idle is **30 min** (was 5); the owner can still set 1–240 min on the role (B13). **Cloud migration `0025_pass_role_idle.sql`:** an active default Pass role (`default_key = 'pass'`) still at 5 min moves to 30 min; any other value (the owner's) is kept; a tenant that changed bumps `directory_version` once. | §6.3a, §6.15, §5.1 | R4-T1, R4-T2, R4-T3 |
| R4-2 | UX: "Owner app remembers the chosen branch (don't ask 'Which branch?' each sign-in when only the last one is valid)." | Owner app sign-in (§8, with 01a v2.12 QS-2's remembered branch): when the remembered branch is still one of the user's branches, the sign-in opens on it (Floors, as the picker's Continue does) and never shows "Which branch are you setting up?"; with no valid remembered branch the picker shows as before (one branch → Menu, S52). The picker stays reachable from the side nav. | §8 | R4-T4 |

| Test | Row | Case |
|---|---|---|
| R4-T1 | R4-1 | Default roles: Pass `session_idle_ttl_ms` 1 800 000; seed-tenant writes 30 min (`default-roles.test.ts`, `seed-tenant.int.test.ts`) |
| R4-T2 | R4-1 | 0025 on a 0024 database: a 5-minute default Pass → 30 min, an owner's 10 min kept, archived and key-less roles untouched; `directory_version` +1 only where changed (`pass-role-idle-migration.int.test.ts`) |
| R4-T3 | R4-1 | The hold (03b v1.0.22 P4-T1) |
| R4-T4 | R4-2 | Two branches, the remembered one valid → after sign-in the app is on #/floors, no picker; the remembered one no longer allowed → the picker |

| Version | Change |
|---|---|
| v1.15 | Owner 2026-11-29 QA-R4, rows R4-1 (owner ruling R4-1) and R4-2. Marked "⚠️ Changed by v1.15 (owner 2026-11-29 QA-R4)". Cloud migration 0025; tests R4-T1 – R4-T4. |

## Owner rulings 2026-11-28 QA-R2 — v1.14

⚠️ Changed by v1.14 (owner 2026-11-28 QA-R2; QA round 2, build bc0854f8, BUG-19; lane r2-kiosk). Client only.

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| QR-1 | BUG-19: "Owner app: no autofill into staff search or New PIN (autocomplete='off' fails → new-password / one-time-code + name randomisation)." | The staff list search is `autocomplete="off"` with a per-mount random `name` (browsers key saved values on the name); the Reset PIN dialog's **New PIN** and **Again** are `autocomplete="new-password"` (never the saved sign-in password) with per-mount random names, and the page's sign-in username is never offered there. | §8 Staff list, D01 Reset PIN | QR-T1 |

| Version | Change |
|---|---|
| v1.14 | Owner 2026-11-28 QA-R2, row QR-1 (BUG-19). Marked "⚠️ Changed by v1.14 (owner 2026-11-28 QA-R2)". Test QR-T1 (client). |


**v1.13 — 2026-11-28, owner 2026-11-28 Q7 and Q8 (QA round 1 rulings, `docs/plans/02b-tk-run3-decisions.md`); v1.12 approved with the 02b-TK pilot package (owner 2026-11-26).** (Q7) The default **Cashier** role gains **`boost-order`** (`allowed`, `branch`), so the counter's "Customer is here — cook now" (02b §6.6, 03a PK-5) works for the person at the kiosk; tenants seeded before it get it from cloud migration **`0024_cashier_boost_order.sql`** (the 0020 pattern: active `default_key = 'cashier'` roles only, `ON CONFLICT DO NOTHING`, `directory_version` + 1 once per tenant that gained a row). (Q8) The idle rule (§6.15 `session_idle_ttl_ms`) now reads: the role's idle time counts from the person's **last input on the device** (a tap or a key) or their last command; passive watching (a screen that only receives live frames) is not activity. The device reports input with the activity signal of 00 HPA v1.14 M101 (`GET /queries/activity`, at most once per 60 s). Markers "⚠️ Changed by 01b v1.13 (owner 2026-11-28 Q7 / Q8)".

**v1.12 — DRAFT (pending hostile review + owner), 2026-11-24, with 01a v2.11 (DRAFT; `docs/specs/01_Restaurant_Setup_Spec_v2.11.md`, "Changes to other specs" rows B-1, B-2) and 01c v1.5; 02b-TK Takeaway Part B (`docs/plans/02b-tk-rulings.md` R9; 03c v1.0.16 §3.11 / D-6; 02b v1.0.25 row TK-8); markers "⚠️ Changed by 01a v2.11 (B-n)".** (B-1) The §6.10 settings wire (`BranchEngineSettings`, `BRANCH_ENGINE_SETTING_KEYS`, `packages/events/src/admin/staff.ts`) gains **`rush_open_orders`** (a whole number 5–100, default 15; the takeaway rush-mode threshold, client only, R9) and **`takeaway_slip_on_send`** (boolean, default true; the hub's 03c ~~`PrintTakeawaySlip` on Send~~ (⚠️ Changed by v1.12 (integration, 02b-TK): token slip on Send — the `SubmitOrder` hook — and `PrintTakeawaySlip { reason: 'pay_later' }`), 03c v1.0.16 §3.11 / D-6, default = 01a OD-9; R6 names no switch), both stored in 01a's `branch_engine_settings` (01a v2.11 RO-1, TS-1); and the **branch** field **`business_day_end_local_ms`** (~~integer 0–86 399 999 ms~~ whole minutes: 0–86 340 000 ms, a multiple of 60 000, after local midnight (⚠️ Changed by v1.12 hostile run 2 (01a run 2 OWNER default)); default 14 400 000 = 04:00; 02b's latest pickup time, 02b v1.0.25 TK-8 / TK-Q2), stored on `branches` beside `day_stale_after_hours` (01a v2.11 BD-1). One cloud migration, numbered at merge (01a). (B-2) Tests 116, 117. **Depends on 01a v2.11 owner decisions OD-6 (`rush_open_orders` without "Off": `NOT NULL`, wire `number`), OD-9 (slip default, with 03c D-6) and OD-10 (= 02b TK-Q2, the business-day end), ~~all open; v1.12 is approved only with them~~ **accepted as recommended (owner review 2026-11-24, `docs/plans/02b-tk-rulings.md` "Owner review"; 01a OD-1 – OD-10 all accepted)** (hostile run 1 M-3). ~~No route, permission, migration of 01b's, error code or statement-count change~~ + permission `hand-over-unpaid` (B-5), default role Pass (B-4), cloud migration §5.1c `NNNN_takeaway_role_grants.sql`; no route, error code or statement-count change (⚠️ Changed by v1.12 hostile run 2 (R2-m-1)); the §4.4 row 6 sync bounds do not move. Not yet built. v1.11 kept as history (unchanged).

### Hostile run 1 fixes (docs/reviews/01c_v1.5_01b_v1.12_hostile_run1.md)

| Finding | Resolution |
|---|---|
| **M-3** open decisions stated as settled; R6 cited for a switch | Header: depends on 01a OD-6, OD-9, OD-10; the slip switch cites 03c v1.0.16 §3.11 / D-6 |
| m-11 | `400 VALIDATION_FAILED` written with `issues[0].path = '<field>'`, not `{ field }` (B-1, tests 116, 117) |
| m-12 | Test 116 adds the boundaries 5 / 100 and the settings `version` assertion; B-1 names the stale-tab banner after the release |
| m-13 | Version row lists v1.12; tests 116, 117 in §11 step 9 and §12.2 row 6.10 |
| 02b v1.0.25 TK-8 | New branch field `business_day_end_local_ms` (B-1, test 117) |

### Integration pass (02b-TK cross-spec rows)

⚠️ Changed by v1.12 (integration, 02b-TK), 2026-11-24; still DRAFT.

| Source row | Change here |
|---|---|
| 03c v1.0.16 B-TK-1 | Carried by B-1 (`takeaway_slip_on_send: boolean` on the owner settings wire, test 116); the slip paths it feeds are named as 03c's after its run 1 (submit hook, `pay_later`) |
| 01a v2.11 B-1, B-2; 02b v1.0.25 TK-8 | Checked: field names, types, ranges, defaults and `issues[0].path` refusals equal 01a RO-2, TS-2, BD-2 |
| 05c v0.2 R-1 (`manage-payment-providers`) | ⚠️ Changed by run 3 (R3-M-5): parked with all of 05c under D4. Pilot approval and build exclude 05c, `when_none`, the `payment_*` alert kinds and `manage-payment-providers`. |

### Owner review of the 02b-TK Part B package (24 Nov 2026)

⚠️ Changed by v1.12 owner review, 2026-11-24; still DRAFT (hostile run 2 owed). 01b had no owner decision of its own; its dependencies 01a OD-6, OD-9, OD-10 were **accepted** as recommended. ~~One row is added~~ Two rows are added (B-3 is unused; 02b, 03b and 05a cite B-4 / B-5, so the ids stay; ⚠️ Changed by v1.12 hostile run 2 (R2-m-1)):

| Row | Owner answer | Change here | Where |
|---|---|---|---|
| **B-4** (OR-2; 03b v1.0.16 §3.4 "Handed to customer"; **owner correction 2026-11-24**) | ~~"Give the Pass role `mark-served`" read as the Cook role~~ → the Pass point is run by a **dedicated person**, not the chef: a **new default role "Pass"**; Cook is unchanged | New default role **Pass** (`default_key` **`pass`**, idle TTL 5 min as Cook): **`run-pass`, `mark-served`, `reprint-ticket`** (all `allowed`, `branch`). `DEFAULT_KEYS` and the `roles.default_key` CHECK gain `pass` (B17's list grows; 00 M29 is already overridden by B17). New tenants through `default-roles.ts` / `seed-tenant`; **existing tenants** through the same cloud backfill **`NNNN_takeaway_role_grants.sql`** (§5.1c: widen the CHECK and insert the Pass role and its three grants. ⚠️ Changed by run 3 (R3-m-2): the Pass insert preserves existing grants. B-5 adds only the Owner and Manager rows to existing roles). **Cook keeps exactly `run-pass` + `reprint-ticket`** (no `mark-served`). **Effects of `mark-served` (`branch`)** (⚠️ Changed by run 3 (R3-M-4)): a person with an open staff session qualifies as a Pass→staff receiver only when `mark-served` resolves to `allowed` and covers the order (§3.3, including denials; 03b §3.5 step 2, §6.11). The Pass client must hide only the caller’s own receiver tile (03b test 121). Pass→staff uses `Handover`. “Handed to customer” uses `MarkServed` and is shown to staff holding both `run-pass` and `mark-served` (03b §3.4). An effective branch-wide `mark-served` grant also permits `ReleaseItems` and marking dine-in lines served branch-wide (02b §3.14). | §3.1 B17, §4.2, §5.1c, §6.15, tests 20, 118, §11 step 11 |
| **B-5** (OR-7; 02b v1.0.25 §3.7a) | ⚠️ Changed by run 3 (R3-M-5): the unpaid hand-over approval uses the **01d v1.3.7 pilot slice** (D4), with a `holders` right and `needs_pin: 'always'` on listed devices | New permission **`hand-over-unpaid`** (group `orders`, scope `branch` only, ⚠️ Changed by run 3 (R3-M-3): owner-client dictionary key `perm.hand-over-unpaid` (English “Approve handing over an unpaid order”)); in **`ALLOWED_ONLY_PERMISSIONS`** (an answer right: `requires_approval` makes no sense, `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }` as today); listed-only on the device (05a v1.0.7 row L-1). Default holders are **Owner** and **Manager** through `default-roles.ts` (see §6.15 for the Manager exclusions). Running tenants get it from the **same** backfill as B-4 (§5.1c `NNNN_takeaway_role_grants.sql`). ⚠️ Changed by run 3 (R3-B-1): 01d and 02b require `AlertRaised` **v6** before this request can be enabled (§4.2, D5). ⚠️ Changed by run 3 (R3-M-5): the 02b approval covers only the named order and the stored due at approval time (D2). Effective approval clears when the bill closes or reopens, or when that order’s due rises above the approved amount before hand-over. A fresh approval is then required. The original approval event remains for replay and audit. At hand-over, read the actor’s current permissions and recompute the due in the same transaction. Due is the sum of open splits’ `balance_minor` (D3). Closed splits contribute zero. | §3.3, §4.2, §5.1c, §6.15, test 119, §11 step 11 |

### Hostile run 3 fixes

| Finding ID | What changed | § |
|---|---|---|
| R3-B-1 | ⚠️ Changed by run 3 (R3-B-1): requires `AlertRaised` v6, frozen v1–v5 enums, a registered identity upcaster and replay coverage (D5). | B-5, §4.2, §11 step 11 |
| R3-M-1 | ⚠️ Changed by run 3 (R3-M-1): records landed cloud migrations and assigns the next contiguous number at merge (D6). | §5.1c |
| R3-M-2 | ⚠️ Changed by run 3 (R3-M-2): sets the hub rollout order and recovery for a dropped grant, with a rollout regression case. | §4.2, §5.1c, test 119 |
| R3-M-3 | ⚠️ Changed by run 3 (R3-M-3): requires a full owner-app reload, protects grant replacement and verifies preservation after reload. | B-5, §5.1c, test 119 |
| R3-M-4 | ⚠️ Changed by run 3 (R3-M-4): states effective receiver eligibility, the client’s own-tile filter and the distinct staff and customer commands. | B-4, §6.15 |
| R3-M-5 | ⚠️ Changed by run 3 (R3-M-5): depends on the 01d pilot slice and parks all of 05c (D4). Records the 02b order, amount and due boundary (D2–D3). | v1.12 carry table, B-5 |
| R3-m-1 | ⚠️ Changed by run 3 (R3-m-1): test 20 uses the existing Order taker and Waiter grants. | Test 20 |
| R3-m-2 | ⚠️ Changed by run 3 (R3-m-2): scopes grant preservation to B-4 and makes the existing rerun assertions exercise the migration SQL. | B-4, §5.1c, tests 118–119 |
| R3-m-3 | ⚠️ Changed by run 3 (R3-m-3): permits the migration’s display-name collision check. Test 55 keeps its six legacy names because a bare `Pass` literal also names UI screens and Pass points (`apps/client/src/i18n/en.ts:2764`; `apps/cloud/src/modules/restaurant/repository.ts:635`). | §3.8 |
| R3-m-4 | ⚠️ Changed by run 3 (R3-m-4): test 119 names POST and PATCH for the existing refusals and cites 05a’s listed-device case. | Test 119 |

### Hostile run 2 fixes (docs/reviews/01b_v1.12_hostile_run2.md)

⚠️ Changed by v1.12 hostile run 2 (R2-M-1 – R2-M-3, R2-m-1 – R2-m-12), 2026-11-24; still DRAFT (narrow re-review owed: §5.1c, tests 118 / 119, §3.3 / §4.2).

| Finding | Resolution |
|---|---|
| **R2-M-1** `directory_version` "once" vs "by 2" | §5.1c: the B-4 and B-5 writes are **one** chained statement (`new_roles` → `pass_grants` → `hou_grants`) ending in one `UPDATE tenants` over the union, so each changed tenant bumps **exactly once**; the "by 2" parenthesis is deleted |
| **R2-M-2** test 118 asserts byte-identical other roles and +1 against a +2 file | Test 118: other roles unchanged **except** Owner's and Manager's new `hand-over-unpaid` row; one bump per file; new case "Pass role and both rows already present → nothing written, no bump" |
| **R2-M-3** canonical lists miss `hand-over-unpaid` | §3.3 "Allowed-only permissions" and §4.2 `PERMISSION_CATALOGUE` (group `orders`) / `ALLOWED_ONLY_PERMISSIONS` rows append it; `LISTED_ONLY_PERMISSIONS` noted as 05a's (L-1) |
| R2-m-1 | Header: permission, default role and migration named; "Two rows", B-3 noted unused |
| R2-m-2 | Test 20 rewritten: seven roles, Pass 5 and its grants, `default_key` `pass` |
| R2-m-3 | §11 step 11 names `default-roles.test.ts` (`holders('run-pass')`, `holders('reprint-ticket')`, `holders('mark-served')` gain `pass`) and `seed-tenant.int.test.ts` (six → seven roles) |
| R2-m-4 | §5.1c keeps `gen_random_uuid()::text` as a named departure: role ids are opaque everywhere (Zod `z.string()` / `min(1)` in `packages/events/src/{directory,admin/staff}.ts`; never parsed); ULIDs are app-minted (`seed-tenant.ts` `ulidGen`) and SQL has none; the only effect is the tie order of `ORDER BY lower(name), role_id` and the `role_id` lock order, neither of which needs time order |
| R2-m-5 | §5.1c: a `DO` block first raises a clear exception naming the tenants that hold active roles named both "Pass" and "Pass point" (0005 N6 pattern, fixed by hand then re-run) |
| R2-m-6 | B17 addition and §6.15 Pass row: Pass is a **sign-in** role (the person needs a PIN), defaults only; "like Cook" dropped |
| R2-m-7 | **OWNER (default written)**: B-4 row states the `mark-served` effects (Handover receiver, own tile hidden by the client, `ReleaseItems`, dine-in serve); 03b §3.5 note is 03b's (reported) |
| R2-m-8 | §6.15 Owner / Manager rows marked; closing paragraph names §5.1c |
| R2-m-9 | §11 step 11 adds `@pos/domain` `PERMISSIONS`, `GROUPS`, `ALLOWED_ONLY_PERMISSIONS`, `DEFAULT_KEYS` and test 119; §12.2 rows 6.6 / 6.7 cite 119, row 6.15 cites 118, 119 |
| R2-m-10 | Test 119: `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.scope', reason: 'scope_not_allowed' }` (`staff-roles/service.ts:775`) |
| R2-m-11 | §5.1c: merge order and independence of the two 02b-TK cloud files stated; the README list is the coordinator's |
| R2-m-12 | §5.1c release notes: pre-v1.12 hubs skip `hand-over-unpaid` as `unknown permission` until upgraded; an open roles tab gets `409 CONFIG_STALE` on Owner / Manager |
| Owner acceptance | Header: 01a OD-6, OD-9, OD-10 (with OD-1 – OD-10) **accepted** 2026-11-24 |
| 01a run 2 (coordinator) | `business_day_end_local_ms` is whole minutes 0–86 340 000, a multiple of 60 000 (01a OWNER default): header B-1 and test 117 boundaries moved; §5.1c "`0020` today" replaced by the merge order |


**v1.11 — APPROVED (owner 2026-11-24 00:23 PKT, with 08d v1.0; `docs/specs/08_Inventory_Costing_Spec_v1.2.md` Part D §4.5 rows B-1, B-2; markers "⚠️ Changed by 08d v1.0 (B-n)").** (B-1) five permissions in group `menu_stock`, scope `branch`: `receive-stock`, `record-waste`, `count-inventory`, `close-daily-sheet`, `reverse-inventory-entry` (labelled "Undo own entries"; the roles editor shows it under the three recording keys and ticks it together with the first of them, the owner may untick it); all five in `ALLOWED_ONLY_PERMISSIONS`; defaults Owner + Manager in the seed and, for running tenants, through cloud migration `0020_inventory_receiving.sql` by `default_key`. (B-2) the §6.10 settings wire takes `inventory_variance_pct_bp` and `inventory_variance_value_minor`. Not yet built (08d plan). v1.10.4 kept as history.


**v1.10.4 — APPROVED (owner 2026-11-24, with 08b v1.0; `docs/specs/08_Inventory_Costing_Spec_v1.1.md` Part B §4.5 row B-x; marker "⚠️ Changed by 08b v1.0 (B-x)").** §4.4 row 6: `GET /v1/sync/config` `200` with the directory ≤ 35 → **≤ 40** (the `inventory` key's builder reads; written by 01a v2.9 A-4). No other change. v1.10.3 kept as history.


**v1.10.3 (2026-11-23, APPROVED (owner 2026-11-23, "all recommendation", on `docs/reviews/stab-6-7_rereview.md` flags F-1 and F-2; reviews `stab-6-7_hostile_review` + `stab-6-7_rereview`; with 01a v2.7.5 MD-2′, MD-4′ and 03a v1.2.9)): patch, one field's range and status.** The settings `PATCH` field **`max_delay_default_ms`** takes a whole ms value **60 000–1 800 000** (30 min; was 60 000–7 200 000) or `null`, so the branch default is never later than "No limit" (prioritised at 30 min, 03a v1.2.9 PR-1); a value out of range is **`400 VALIDATION_FAILED { field: 'max_delay_default_ms' }`** (foundation v1.15 §6.2: `VALIDATION_FAILED` is 400; the other range errors on this `PATCH` are 400 too), not `422`. No route, permission, migration, wire key, error code or statement-count change. Test 115 changed. Marker "⚠️ Changed by 01a v2.7.5 (01b v1.10.3, owner 2026-11-23, re-review F-1, F-2)". v1.10.2 kept as approved history (not edited; re-review m-9).

> Note (owner 2026-11-23, final check `docs/reviews/stab-6-7_final_check.md` flag FL-1, answer "haa!" = yes): the owner confirms the 60 000–1 800 000 (1–30 min) range on `max_delay_default_ms`. No rule text changes (no new patch version).

**v1.10.2 (2026-11-23, APPROVED (owner 2026-11-23, "sab recommendations", on `docs/reviews/stab-6-7_hostile_review.md` M-9 and the spec writer's decision 4)): patch, one wire field.** The owner settings wire **`BranchEngineSettings`** and **`BRANCH_ENGINE_SETTING_KEYS`** (`@pos/events`, `packages/events/src/admin/staff.ts`; read by `apps/cloud/src/modules/staff-roles/versions.ts`) gain **`max_delay_default_ms: number | null`** (01a v2.7.4 row MD-2, STAB-7; 03a v1.2.8 §3.5.7): the branch default max delay, a whole ms value **60 000–7 200 000**, or `null` = "No limit" (the engine then prioritises at 30 min, 03a PR-1); default 300 000. §6.10 accepts it on the settings `PATCH` and returns it on the `GET`, written and audited like `slip_threshold_ms` (S26 no-op). No route, permission, migration (the column is 01a's cloud `0017_max_delay.sql`), error code or statement-count change. Test 115. Marker "⚠️ Changed by 01a v2.7.4 MD-2 (01b v1.10.2, owner 2026-11-23, STAB-7 review M-9)". v1.10.1 kept as history.

**v1.10.1 (2026-11-20, APPROVED (owner ruling R-32 of 2026-11-19, 01a v2.7 §4.3 / §6.1 / changes row A-1 (6); owner-ruled text only, no re-review)): patch, one recorded bound.** §4.4 row 6: `GET /v1/sync/config` `200` with the directory **34 → 35** statements. Cause: 01a v2.7 R-32, the snapshot builder runs **23** fixed statements (was 22; the snapshot `billing` key, built by 05 task P0.9b), one more on the `200` path. 01a states that "the bound is 01b's" and that 01b records 35 at its next bump; this is that record. No rule, permission, route, migration or test-number change. Marker "⚠️ Changed by 05 (row A-1, R-32)". v1.10 kept as history.

**v1.10 (2026-11-19, APPROVED (Owner, 2026-11-18 16:33 PKT, with 05 Billing v1.0, and the P0.G gap ruling R-6 of 2026-11-19; applied by 05 phase 0 task P0.2d / spec task 0; code in 05 tasks P0.7 and P0.8)): changes driven by 05 Billing** (`docs/specs/05_Billing_Spec_v1.0.1.md` §4.5 rows B-1, B-2; row B-3 was dropped in 05 v0.3, H1-1: 01d's holders right resolves the approvers): eleven new permissions in group `bills` (`take-payment`, `manage-own-shift`, `close-shift-for-others`, `skip-blind-count`, `record-petty-cash`, `remove-service-charge`, `close-business-day`, `open-cash-drawer`, `remove-comp`, `close-without-buyer-id`, `manage-fiscal-settings`), `ALLOWED_ONLY_PERMISSIONS` grows from one to eight entries, a `checkGrants` refusal of `close-shift-for-others` without `manage-own-shift`, default grants for Owner, Manager, Cashier and Order taker, and cloud migration `0015_billing_defaults_backfill.sql` for existing tenants (§3.3, §4.2, §5.1b, §6.6, §6.15, §10). See §1.14. v1.9.1 kept as history. Migration number `0015`: `docs/plans/05-gaps.md` R-6 (owner, 2026-11-19; row B-2 of 05 v1.0.1 reads `0017`, renumbered to `0015`).

**v1.9.1 (2026-11-17, APPROVED (Owner, 2026-11-17, 04 Z3a)): reconcile of main v1.8.1 and module-04 v1.9; no rule changes.** Written by the `module-04` → `main` merge (04 task Z3, plan row Z3a). Both were built on v1.8: v1.9 (module-04) gives Cashier and Order taker `void-item` (requires approval by Manager) and `move-item-to-stock` (allowed-only), cloud `0013_void_defaults_backfill.sql`; v1.8.1 (main) gives Cashier `mark-served` (`branch`), with its backfill migration still to be written (`0015_cashier_mark_served.sql`, as named in v1.8.1; it does not collide with module-04's cloud `0013`). The §6.15 Cashier row carries both grants and both markers. v1.9 and v1.8.1 kept as history.

**v1.9 (2026-11-12, APPROVED (owner, 2026-11-12, with 04 v1.0, 11:58 PKT, and the 04 gap rulings, 13:17; applied by 04 phase 0 task P0.2 / spec task 0; code in 04 tasks P0.6 and u9)): changes driven by 04 Voids + Audit v1.0** (`docs/specs/04_Voids_Audit_Spec_v1.0.1.md` §4.5 rows B-1, B-2; gap rulings G-19, G-20): Cashier and Order taker defaults `void-item` requires approval by Manager and `move-item-to-stock` allowed, with cloud migration `0013_void_defaults_backfill.sql` for existing tenants (§6.15, §5.1a); `move-item-to-stock` is **allowed-only** (`ALLOWED_ONLY_PERMISSIONS`, `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }`, checked first in `checkGrants`; §3.3, §4.2, §6.6, §8). See §1.13.

**v1.8.1 (2026-11-12, APPROVED (owner, 2026-11-12, 02b client gap ruling Q-23 = Rec, with 02b v1.0.11)): patch, one default grant.** Cashier (`default_key` `cashier`) gains **`mark-served`** (`allowed`, `branch`) so the kiosk can serve its counter takeaways (02b G2b-15); **not** `boost-order`. Append to `default-roles.ts` (new tenants, `seed-tenant`); existing tenants get it from an idempotent cloud backfill migration (`0015_cashier_mark_served.sql`: by `default_key` `cashier`, active roles only, `ON CONFLICT DO NOTHING`, `directory_version` +1 per changed tenant; module-04 `0013_void_defaults_backfill.sql` pattern), because `seed-tenant` never updates an existing tenant (owner Q-34, Rec, pending owner OK; this overrides B6's "no migration rewrites role grants" for this one grant). Marker "⚠️ Changed by 01b v1.8.1 (owner ruling 2026-11-12, Q-23)" in §6.15. v1.8 kept as history. Module-04 holds a v1.9 built on v1.8 (its Cashier row has no `mark-served`): whichever of `module-02-hub-gaps` / the client branches and `module-04` reaches `main` second folds the other's bumps: 02b (v1.0.11 ↔ v1.0.10), 00 (v1.9.1 → v1.10), 01a (v2.4.4 → v2.5), 01b (v1.8.1 → v1.9; module-04's Cashier row has no `mark-served`), their README rows, and the code files `apps/hub/src/orders/exports.ts` (H2 `LINE_COLUMNS` / `toLine` vs 04's `readOrder`) and `apps/hub/src/orders/commands/comp-line.ts` (H6 pending result vs 04's `applyComp` line guard); trial merge before the module → main PR (OPEN-QUESTIONS §9 02-F1).

**v1.8 (2026-11-11, APPROVED (owner, 2026-11-11, with 03b v1.0.1 and 03c v1.0.1; applied by 03b phase 0 task P0.13 / 0d)): changes driven by 03b KDS + Pass v1.0.1** (`docs/specs/03b_KDS_Pass_Spec_v1.0.1.md` §4.5 rows B-1, B-2; gap rulings G-5, G-6): permission **`run-pass`** (group `kitchen`, scope `branch`); default grants by `default_key` — Owner, Manager (through "every permission" / "all but `manage-roles`") and **Cook: `run-pass` + `reprint-ticket`** (overrides B17 / 00 M29 "Cook has no permissions"); no migration (no CHECK on permission names exists, hub or cloud; hub grants come only from directory sync), dev / pilot tenants re-seeded (R29); the owner settings wire takes `served_estimate_ms`, `ready_window_ms`, `kds_offline_ms` (01a v2.4 A-1). Markers "⚠️ Changed by 03b v1.0.1 (B-n)".

**v1.7 (2026-11-07, developer as the owner's proxy): changes driven by 02b Ordering v1.0** (`docs/specs/02b_Ordering_Spec_v1.0.md` §4.5 rows B-1–B-5; APPROVED with 02b v1.0; §1.12): permissions `set-line-weight`, `manage-zone-stock`, `view-customer-contact`; scope `my_zones`; `own_tables` offered also by `take-order`, `boost-order`, `mark-item-returned`; non-table orders under `own_tables` / `my_floors`; default grants for Cashier and Order taker; the branch settings endpoint takes 01a v2.3's new settings. Re-seed before the pilot (R29). Not yet built: **built in 02p** (02p §11 tasks 2, 8, 9). *(02p task 0, m-8: was "Not yet built.")*

**v1.6 (2026-11-07, developer as the owner's proxy): changes driven by 02a Tables v1.0** (`docs/specs/02a_Tables_Spec_v1.0.md` §4.5 rows B-1–B-3; APPROVED with 02a v1.0; §1.11): permissions `take-order` and `clean-table`; per-branch **assigned zones and tables** on the staff form and in the directory (one person per zone and per table; owner Q1, 02-g0 §5.4); `own_tables` defined. Not yet built: **built in 02p** (02p §11 tasks 2, 7–10). *(02p task 0, m-8: was "built with 02a".)* Markers "⚠️ Changed by 02a v1.0 (B-n)".

**v1.5 (2026-11-03, developer as the owner's proxy): changes driven by 03a Timing Engine v1.0** (`docs/specs/03a_Timing_Engine_Spec_v1.0.md` §4.5 "01b v1.4.1 → v1.5", rows B-1–B-8; APPROVED with 03a v1.0; §1.10): permissions `manage-stations` and `mark-served`, `mark-item-returned` defaults, responsibility kind `run_station`, the sync bound ≤ 32 / ≤ 27, and the branch settings endpoint gaining the engine settings. **Built by the 03a build** (merged to main in `3f78a44`). *(02p task 0, m-8: was "Not yet built (the 03a build implements it).")*

**v1.4.1 (2026-11-02, developer): as-built patch from 01d v1.1** (`docs/specs/01d_Notifications_Requests_Spec_v1.1.md` §1 "Contract changes other modules read", §4.5 "As built against C-01b"; APPROVED by the developer 2026-11-02): a duplicate `no_pin_staff` entry is skipped (AD-32); `leadOf` is defined for `staff` entries, a no-PIN entry's lead is read through `noPinStaff()` (AD-33); the B-5 sync bound (≤ 27) is met as built. See §1.9. Each place carries a "Changed by 01d v1.1" marker.

## §1. Header

| Field | Value |
|-------|-------|
| Module | 01b Staff and Roles: cloud staff and role admin, PINs, teams (reports to) and the team tree, stock-counting responsibilities, branch name and settings, owner change password and lockout notice |
| Version | **v1.15 (owner 2026-11-29 QA-R4), 2026-11-29** — see "Owner rulings 2026-11-29 QA-R4 — v1.15" at the top. ⚠️ Changed by v1.15: was **v1.14 (owner 2026-11-28 QA-R2), 2026-11-28** — see "Owner rulings 2026-11-28 QA-R2 — v1.14" at the top; the rest is v1.13. ⚠️ Changed by v1.14: was⚠️ Changed by 01a v2.11 (B-1): **v1.12 — DRAFT (pending hostile review + owner)** 2026-11-24 with 01a v2.11 and 01c v1.5 (changelog at the top). **v1.11 — APPROVED** (owner 2026-11-24, with 08d v1.0, rows B-1, B-2). **v1.10.1 — APPROVED** 2026-11-20 (owner ruling R-32 of 2026-11-19, with 01a v2.7; patch: the sync `200` bound with the directory 34 → 35, §4.4 row 6; "⚠️ Changed by 05 (row A-1, R-32)" marker); v1.10 kept as history. **v1.10 — APPROVED** 2026-11-19 (Owner, 2026-11-18 16:33 PKT, with 05 Billing v1.0; P0.2d of the 05 Billing build) with 05 Billing v1.0.1 (05 §4.5 rows B-1, B-2; §1.14; "⚠️ Changed by 05 (row B-n)" markers); v1.9.1 kept as history. **v1.9.1 — APPROVED** 2026-11-17 (Owner, 04 Z3a): reconcile of main v1.8.1 and module-04 v1.9; no rule changes. **v1.9 — APPROVED** 2026-11-12 (owner) with 04 Voids + Audit v1.0 and its gap rulings (04 §4.5 rows B-1, B-2; §1.13; "⚠️ Changed by 04 (row B-n)" markers). v1.8 — APPROVED 2026-11-11 (owner) with 03b / 03c v1.0.1. **v1.7 — APPROVED** 2026-11-07 (developer as the owner's proxy) with 02b Ordering v1.0 (02b §4.5 rows B-1–B-5; §1.12; "⚠️ Changed by 02b v1.0 (B-n)" markers); not yet built: built in 02p *(02p task 0, m-8)*. **v1.6 — APPROVED** 2026-11-07 (developer as the owner's proxy) with 02a Tables v1.0 (02a §4.5 rows B-1–B-3; §1.11; "⚠️ Changed by 02a v1.0 (B-n)" markers); not yet built: built in 02p *(02p task 0, m-8)*. **v1.5 — APPROVED** 2026-11-03 (developer as the owner's proxy) with 03a Timing Engine v1.0 (03a §4.5 rows B-1–B-8; §1.10; "⚠️ Changed by 03a v1.0 (B-n)" markers); built by the 03a build (`3f78a44`; 02p task 0, m-8: was "not yet built (the 03a build implements it) … stays the implemented baseline until then"); v1.4.1 kept as history. **v1.4.1 — APPROVED** 2026-11-02 (developer): as-built patch from 01d v1.1 (§1.9; AD-32, AD-33, the B-5 bound as built; "Changed by 01d v1.1" markers); implemented by the 01d build; v1.4 kept as history. **v1.4 — APPROVED** 2026-11-01 (developer) with 01d Notifications and requests v1.0 (01d §4.5 C-01b rows B-1, B-3–B-6; §1.8): additive `no_pin_staff` in the directory, `teamOf({ includeNoPin })` and `noPinStaff()`, a note that the answer right for `requires_approval` kinds is 01d's, sync `200` bound with the directory ≤ 26 → ≤ 27, and a lead naming a `no_pin_staff` person is kept. Not yet built (the 01d build implements it); v1.3 kept as history. **v1.3 — APPROVED** 2026-10-30 (developer; designer decision Q8 of 2026-10-30, `docs/design/open-questions/01c-menu-variants.md`, 01c-B03): one stale-save pattern for every module, shared with 01c (01c v1.1 §8 "Versions"). **P1** §8 row "Edit forms (staff, role, stock counting)" (B23): on `409 CONFIG_STALE` a warn banner "Changed elsewhere" with **Reload**; the draft stays editable and copyable until Reload; never auto-retry; Reload loads the current version and discards the draft; key `errors.CONFIG_STALE` text replaced. **P2** §8 error mapping: `CONFIG_STALE` points at the P1 banner. Client only: server behaviour (B23, §9 `CONFIG_STALE`) unchanged, still `409` with nothing written; the client must not resend the kept draft with the old version. Edits marked "v1.3 (01c-B03, P1)". Also recorded: §4.4 row 6's `200` bound as carried by 01c v1.1 §4.5 B4 (AD-16; ≤ 26 with the directory). No migration, event or error code. **v1.2 — APPROVED** 2026-10-29 with 01c Menu v1.0 (01c §4.5 B1–B3; §1.7): the `my_stations` stock scope uses the stock item's station; audit CHECKs widened again by 01c's `0006`; stock-scope test re-keyed. No 01b code changes with this bump; the 01c build implements it. **v1.1 — APPROVED** 2026-10-28 as-built, review `docs/reviews/01b_v1.1_asbuilt_review.md` applied (README R27). (2026-10-28, as-built clarifications; human rulings on the 01b auto-decisions, recorded in README R27): the behaviour the merged 01b code ships where v1.0.1 left a gap, from AD-2, 4, 9, 11, 11-sup, 13, 14, 15, 18, 19, 21, 22, 23, 28 (contract level, so a minor bump) and AD-20, 26, 27, 31, 32, 33; §4.4 points at 01a v1.3.1. No migration, event schema version or error code is added. Two parts that contradicted v1.0.1 text were held back: D-16 is now closed as as-built (§6.4); D-17 stays open, verified harmless (§1.6, §12.3). Each edit carries an "As built, v1.1 (AD-n)" marker. **v1.0.1 — APPROVED** (auto-patch AD-25, 2026-10-28: test #97 states B as a branch Y is not assigned to, since `staff_permission_denials` has no branch column; no behaviour change). **v1.0** approved by the owner (2026-10-27): the approved text of v0.5, renumbered v1.0 at approval as every spec is (00 §12.1, 01a v0.7.1 → v1.0); no content change from v0.5. Approved together with 00 v1.5 and 01a v1.3 (which supersede 00 v1.4 and 01a v1.2). Owner visit answers Q3, Q7, Q8, Q11, Q12 applied in the approved text. **v0.5 over v0.4:** hostile review 2 (`docs/reviews/01b_spec_review_2.md`, 4 majors, 6 minors, FIX THEN APPROVE) applied: N1–N6 and N9 fixed, N7, N8, N10 deferred (§1.5, §12.4); judgment calls logged in §1.4. **v0.4 over v0.3:** every finding of hostile review 1 (`docs/reviews/01b_spec_review_1.md`, 9 majors, 12 minors) applied, with the developer's decisions: single owner in P1 (M8 / Q10 option a), 24 h temporary password (M3), `roles.default_key` with a backfill (M5) (§1.3). Developer decisions D-10 to D-14 applied the same day (§1.4). Next: owner reading, then approval of the package. **v0.3 over v0.2:** decisions D-6 to D-9, owner answers Q1, Q2, the `owner_users.staff_id` fail-safe, the `link-owner-staff` CLI and the B22 analysis (§1.2). **v0.2 over v0.1:** fixes the G2 gate check of v0.1 (§1.1); developer decisions D-1 (own-admin guard), Cook role, team tree; owner answers Q4, Q5, Q6, Q9 confirmed. |
| Depends on | Foundation v1.8 (APPROVED; v1.7 until 01d v1.0); 00 Hub Platform & Access v1.5 (APPROVED, implemented); 01a Restaurant Setup v1.3.1 (APPROVED, implemented) |
| Inherits | **Shared Standards from Foundation v1.7 §6**, unchanged. Overrides are named in §3.1 (B-rows) with the section they override |
| Changes other specs | **00 → v1.5:** §3.1 M10, M29, M52, M57, M73 (and new M93 recording the package); §3.6; §4.2 (`StaffDirectory`, `applyStaffDirectory`, `StaffDirectoryApplied`); §5.1 (hub migration `0005`); §5.2 (`staff`, `owner_users`, `roles`, `role_permissions`); §6.5 (directory shape); §6.19; §6.20; §6.22; §6.23; §6.24a (new: JWT guard); §6.26; §6.27; §6.33 (note only); §7.2; §7.10. **01a → v1.3:** §3.1 S8, S26 (and new S60 recording the package); §4.4 (01b row); §5.2 (`branches` CHECKs and name index, `config_audit`); §6 shared failures and §6.0; §6.1; §6.7; §6.7b; §6.17; §6.17a; §6.18; §6.18a; §6.18b; §6.19; §8.2; §12.5; §3.4 (poll interval constant, D-11); §7.8 (roll-forward-only release step, review 2 N5; optional `VITE_SUPPORT_PHONE` build value, Q3). Every change is a row in §4.3 (00) or §4.4 (01a), and each target section carries a "Changed by 01b" marker. 00 v1.5 and 01a v1.3 are approved together with 01b (2026-10-27) and supersede 00 v1.4 / 01a v1.2 |
| Tier | T2 Production (foundation §1) |
| Milestone | A (pilot). Build order R27 (e), overriding R21: **01b → 01c → 01d → 03a → 02 → 04** (01d before 02 and 04) |
| Inputs | Design hand-off `pos-design-01b-handoff/01b` (`01b-design.md`, 30 frames); `docs/design/open-questions/01b-staff-roles.md` Q1–Q21; README R5, R14, R18, R21–R25; brainstorming decisions of 2026-10-27 (B1–B8); developer decisions of 2026-10-27 after the gate check (B7 own-admin guard, B17 Cook role, team tree §6.12); owner confirmations Q4, Q5, Q6, Q9 (2026-10-27) |

### 1.1 Changes in v0.2 (gate check G2 on v0.1)

| Gate item | Change | Where |
|---|---|---|
| 1, 4 | Every change to 00 listed in one table, each with a B-row | §4.3, B2–B5, B7, B10, B17, B18 |
| 2, 4 | Every change to 01a listed in one table, including the `PASSWORD_CHANGE_REQUIRED` guard per route and S26 | §4.4, B5, B11, B13, B16, B19–B21 |
| 3 | 00 M29 overridden by name: Cook and Waiter are team-membership roles; M30 unchanged | B17 |
| 4 | §5.1 is "Expand + contract, coordinated"; contract steps named and the F §6.8 override recorded; hub migration SQL added | §5.1, §5.2, B22 |
| 5 | Team tree implemented (E6-TEAM AC4) | §6.12, §8, test 61 |
| 6 | New tests 57–67; R3 row; tests 55, 56 in build steps | §10, §11 |
| 7, c, d | Story and carried-row test references corrected | §1 |
| 8, g | Reasons `wrong_branch`, `one_lead_per_branch` added; `role_archived` produced by §3.2 rule 2 | §3.2, §9 |
| 9, e, f | Guard list and dangling reference fixed | §3.4 |
| 10, h | Statement counts | §6.1, §6.5 |
| 11, i | change-password counts the per-IP failure | §6.11 |
| 12, j | B15 audit row named | B15, §5.1 |
| 13, 14, k, l | Endpoint count and checklist include CLIs, team tree and changed routes; 00's split rule checked | §6.16, §12.2 |
| 15 | [ASSUMPTION] tags inline; confirmed answers untagged | throughout, visit list |
| 16 | Why change-password does not trigger 00's split rule | §6.16 |
| 17 | D-1 decided: own admin role removal is blocked | B7, §3.4, `OWN_ADMIN_ACCESS` |
| a, b | Changes-to-other-specs lists complete | header, §4.3, §4.4 |

### 1.2 Changes in v0.3

| Item | Change | Where |
|---|---|---|
| D-6 | `OpenBusinessDay` and `CloseBusinessDay` need `manage-stock` with scope `branch`; a `my_stations` holder gets `403 PERMISSION_DENIED { reason: 'outside_scope', required_scope: 'branch' }` (the existing `outside_scope` reason, B20). The stock query tells the page the scope, so it hides the day actions | B20, §4.4 rows 12–13, tests 68, 71 |
| D-7 | Team tree is `GET /v1/admin/branches/:branch_id/team-tree` | §4.2, §6.12, §12.2, test 61 |
| D-8 | Team-membership roles are defaults only; no code branches on a role name | B17, §3.8 |
| Q1, Q2 | Confirmed by the owner: discount approver Manager; Waiter and Cook start with no permissions | §6.15, B17, visit list |
| `staff_id` null | The own-admin guard fails safe: with no link, a write that takes `access-hub-admin` from anyone is refused | B7, §3.4, §9, test 69 |
| B22 | Rewritten with the write paths checked in code; a test that no existing row breaks a new CHECK | B22, test 70 |
| D-9 | Decided: no client-version gate or clamp now; "never block the queue on a rejected value" is a requirement carried to 06, listed in §4.5 and in the README's carried-requirements table | B22, §4.5 |
| `link-owner-staff` | New support CLI sets `owner_users.staff_id`, so an `owner_not_linked` owner can be fixed without re-seeding | §6.15a, §7.5, §8, §9, test 72 |

### 1.3 Changes in v0.4 (hostile review 1, `docs/reviews/01b_spec_review_1.md`)

| Finding | Change | Where | Test |
|---|---|---|---|
| M1 | The JWT guard reads the owner row on every owner request: a token issued before the last password change or reset (compared by `iat_ms`, D-10) → `401 JWT_INVALID`; `must_change_password` is read from the row, not from a claim. The `pwc` claim is dropped *(v0.5: compared by `credential_version`, §1.5 N1)* | B5, §3.7, §6.13, §4.3 rows 11, 12, 18, §4.4 row 1 | 41, 42, 65, 73, 91 |
| M2 | Refresh locks the owner row `FOR SHARE` before the token row and rejects a token created before `password_changed_at`; change-password and `reset-owner-password` update the owner row before revoking. **Corrected from the review's wording**, whose `created_at` check alone misses one interleaving (§6.13) *(v0.5: `FOR NO KEY UPDATE` and `credential_version`, §1.5 N1, N2)* | B5, §3.7, §6.13, §6.14, §4.3 row 12 | 74 |
| M3 | Temporary password expires after 24 h (`temp_password_expires_at`); runbook: run the CLI in a shell with no session logging | B5, §3.7, §5.1, §6.13, §6.14, §7.5, §4.3 rows 2, 11 | 75 |
| M4 | A qualifying admin holds `access-hub-admin` **and** `manage-devices`, both `allowed`; both guards use it | B7, §3.4, §9 | 76 |
| M5 | `roles.default_key` (replaces `is_default`), set by `seed-tenant`, backfilled by the migration; §2 and §3.8 name `0003`'s role-name match; test 55 has an exact scope | B6, B17, §2, §3.8, §4.2, §5.1, §6.15, §4.3 rows 3, 14 | 20, 55, 77 |
| M6 | Directory v2 is additive: `approver_role_id` is still sent, so hubs not yet upgraded keep applying; §7.4 and test 24 rewritten; B19 records the last poll and the last poll that found the hub up to date (`hub_synced_at`) | B18, B19, §4.2, §4.3.1, §7.4, §4.4 rows 6, 7 | 24, 67, 78 |
| M7 | `pin_hash` nullable is a contract step: the cloud rolls forward only; `role_permissions.approver_role_id` is dual-written and its CHECK kept, so a rolled-back cloud still sends valid approvers | B22, §5.1, §7.4 | 79 |
| M8 | Single owner in P1: B8 is "the owner covers every branch"; per-person coverage, `can_edit`, `can_edit_roles` and `staff_outside_branches` removed; B7 copy "Call support"; multi-owner deferred (§12.4). Finding m8 is moot | B7, B8, §5.3, §6.1–§6.5, §8, §9, §12.4 | 8, 17, 48, 63 |
| M9 | Optimistic concurrency: staff and role `PATCH` and the responsibilities `PUT` carry `expected_version`; a stale one → `409 CONFIG_STALE` | B23, §5.3, §6.1, §6.4–§6.8, §9 | 80 |
| m1 | Refresh also returns and clears the lockout notice | §3.7, §6.13, §4.3 rows 12, 13 | 81 |
| m2 | The merged row of a staff `PATCH` is validated in the service: an active person keeps at least one active role | §3.2 rule 1, B14, §6.4 | 82 |
| m3 | The directory's role set includes approver roles read from `role_permission_approvers` | §4.3 row 5, §4.3.1 | 83 |
| m4 | The hub drops an unknown approver id and skips a grant left with none | B18, §4.3 row 8 | 84 |
| m5 | Directory writes take `tenants … FOR NO KEY UPDATE`; the lock analysis counts FK-implied locks | B11, §4.4 row 4 | 85 |
| m6 | `issue-registration-code` assigns only active staff without a denial of `access-hub-admin`, takes the tenant lock and bumps the directory | §4.3 row 19 | 86 |
| m7 | `staff_branches` is diffed, never replaced, so leads and floors at kept branches survive | §5.1 notes, §6.4 | 87 |
| m8 | Moot: one owner covers every branch (M8) | — | — |
| m9 | Branch rename is its own script (no bump); a unique index on `(tenant_id, lower(name))` serialises concurrent renames | §5.1, §6.9, §4.4 row 3 | 88 |
| m10 | `roles_idle` requires whole minutes; the migration aborts on names over the limits (no clamp) | §5.1, B22 | 89 |
| m11 | Change-password writes with `WHERE password_hash = $verified`; zero rows → `401 PASSWORD_INVALID` | §6.11 | 90 |
| m12 | Test 55 greps an exact file set; `0003` and `0005` exempted by name | §3.8, test 55 | 55 |

### 1.4 Decisions D-10 to D-15, follow-up answers, and v0.5 judgment calls (2026-10-27)

| Decision | Change | Where | Test |
|---|---|---|---|
| D-10 | JWT claim `iat_ms`; guard and refresh compare with `password_changed_at` in ms, strict `<` *(superseded in v0.5 by `credential_version`, §1.5 N1)* | B5, §3.7, §6.11, §6.13; 00 §6.22, §6.24a | 91 |
| D-11 | Warning threshold `3 × CONFIG_POLL_INTERVAL_MS`, sent as `hub_stale_after_ms`; shared constant confirmed, per-hub interval deferred (answer 2) | B19, §8, §12.4; 01a §3.4, §6.7b; §4.4 rows 7, 14 | 78, 92 |
| D-12 | `order_taker` key; Order taker and Waiter separate default roles; both roles for both jobs, no mode; carried row for 02; Order taker idle 15 min (answer 3; confirmed by the owner, Q12); hub fixtures keep the display name, renamed-roles hub test (answer 4) | B17, §4.2, §4.5, §5.1, §6.15, §11 steps 11, 14, owner Q12; 00 M29, §6.26; README R21 | 20, 77, 96 |
| D-13 | Own-admin removal blocked by design; runbook; no support override; `link-owner-staff` re-links only to a qualifying admin, audited (answer 1) | B7, §6.15a, §7.5 | 72, 95 |
| D-15 | Re-link target must be a qualifying admin at every branch where the old row is one; refusal lists the missing branches *(superseded in v0.5: every branch of the tenant, §1.5 N3)* | B7, §6.15a, §7.5, §12.2 | 97 |
| D-14 | New branch gets qualifying admins only; duplicate names refused, listed, never auto-renamed | §4.3 row 19; 00 M57, §6.27 | 93, 94 |

**Judgment calls made while applying review 2 (v0.5; the safer option in each case):**

| # | Call | Why it is the safer option | Where |
|---|---|---|---|
| J-1 | A failed JWT guard read answers `503 SERVICE_UNAVAILABLE` (existing code), not `500` | The client already treats 503 as "cloud unreachable, retry" (01a S53) and never as a sign-out | §6.13, 00 §6.24a, test 107 |
| J-2 | `link-owner-staff` refuses a tenant with no branch | "Qualifying admin at every branch" is vacuously true with no branches and would accept any row; `seed-tenant` links the owner at creation anyway | §6.15a step 8, test 72 |
| J-3 | `--confirm-name` is compared byte for byte (case, spaces, punctuation; no trimming) | A looser match could accept the wrong "Ali" | §6.15a step 7, test 100 |
| J-4 | The PIN fields leave the staff version input **and** the PIN route returns the version | Either alone fixes the false `409`; both also keep the client's held version exact | B23, §5.3, §6.3, test 102 |
| J-5 | Every directory write returns `changed_versions` for records changed by cascade | Without it a role archive or a leaver's B15 move would make other open forms stale through the owner's own action | §6 write script, test 102 |
| J-6 | A new code `STAFF_LINKED_TO_OWNER` (409), not a reason on `OWN_ADMIN_ACCESS` | It also covers a linked row that is not a qualifying admin, which `OWN_ADMIN_ACCESS` never fires for, and gives the clear message asked for | §6.4, §9, test 101 |
| J-7 | A JWT without `cv` counts as version 0; refresh-token rows get `DEFAULT 0` | Tokens issued before the release keep working until the first change or reset, then stop; no forced sign-out at release | §6.13, §5.1, test 91 |
| J-8 | `iat_ms` removed; `password_changed_at` kept for audit and display only | Nothing else reads `iat_ms`; one comparison rule instead of two | §6.13, D-10 note |
| J-9 | Only the cloud runner changes for N5 | The hub runner already refuses a database ahead of its files (`apps/hub/src/db/migrate.ts`, `user_version`) | B22, §4.3 row 20 |
| J-10 | Change-password and the reset CLI take an explicit `SELECT … FOR NO KEY UPDATE` before their `UPDATE` | One lock mode, taken first, on every path that touches the owner row | §6.11, §6.14 |
| J-11 | The "never redeploy older than 01b" step goes into 01a §7.8 (the existing release procedure), not a new runbook file | The release procedure already lives there; a second place would drift | §7.4, 01a §7.8, §4.4 row 15 |
| J-13 | The optional support number is a build-time value `VITE_SUPPORT_PHONE` (owner answer Q3) | The owner app has no runtime config and no route serves settings; a build value needs no new route, table or dependency | §8, 01a §7.8, §4.4 row 16 |
| J-12 | The N6 check covers the four keys every v1.4 seed created (`owner`, `manager`, `cashier`, `order_taker`) | `waiter` and `cook` do not exist before 01b (B6), so requiring them would abort every existing database | §5.1, test 106 |

### 1.5 Changes in v0.5 (hostile review 2, `docs/reviews/01b_spec_review_2.md`)

| Finding | Severity | Status | Where | Test |
|---|---|---|---|---|
| M7 partial / N5 | minor | Fixed: cloud runner refuses unknown applied versions; release step | B22, §7.4, §4.3 row 20, §4.4 row 15 | 105 |
| M9 partial / N4 | major | Fixed: version inputs, one builder, canonicalisation, PIN route and responsibilities PUT return versions, `changed_versions`, active-station set | B23, §5.3, §6, §6.3, §6.8, §8 | 102, 103, 104 |
| N1 | major | Fixed: `credential_version`, claim `cv`, equality; `iat_ms` removed | B5, §3.7, §5.1, §6.11, §6.13, §6.14, §4.3 rows 2, 11, 12, 18 | 74, 91 |
| N2 | major | Fixed: `FOR NO KEY UPDATE` on the owner row everywhere | B5, §6.11, §6.13, §6.14 | 98 |
| N3 | major | Fixed: every-branch target, tenant lock, `--confirm-name`, linked row cannot leave | B7, §6.4, §6.15a, §7.5, §9 | 72, 95, 97, 99, 100, 101 |
| N6 | minor | Fixed: backfill aborts on a gap | §5.1 | 106 |
| N7 | minor | Deferred with trigger | §12.4 | — |
| N8 | minor | Deferred with trigger | §12.4 | — |
| N9 | minor | Fixed: guard read failure → 503 | §6.13, §4.3 row 18, §4.4 row 1 | 107 |
| N10 | minor | Deferred with trigger | §12.4 | — |

### 1.6 Changes in v1.1 (as-built clarifications, 2026-10-28)

Source: `docs/reviews/01b-auto-decisions.md`. Each row documents behaviour the merged code already ships; the code and its tests are the evidence (files in the AD row). Conventions that every later module follows went to README "Carried conventions" C1–C9, not here.

| AD | Clarification | Where |
|---|---|---|
| 2 | Group of every permission in `PERMISSION_CATALOGUE` | §4.2 |
| 4 | `issue-registration-code --branch-id` (reissue) takes the tenant lock but does not bump `directory_version` | §4.3 row 19 |
| 9 | `id` / `reason` strings of `StaffDirectoryApplied.skipped` entries | B18 |
| 11 | Repeated ids in a list are dropped (lists are sets, C1); `field` paths for `wrong_branch` on `reports_to` / `floors`; an unknown floor → `reason: 'not_found'` | §3.2 rules 2, 5, 6 |
| 11-sup | A foreign or unknown `?branch_id` → `404 BRANCH_NOT_FOUND`, before any statement | §6.1 |
| 13 | `field` paths with no `reason` for "one grant per permission" and "approvers non-empty iff `requires_approval`"; roles ordered `lower(name)`, `role_id`; repeated approver ids dropped | §6.5, §6.6 |
| 14 | Which rules re-run on a staff PATCH: role-archived on the merged row, B12 on a rename or an added branch, leads and floors at a removed branch dropped. Unsent fields are trusted: held back at first, then **closed as as-built** (§12.3 D-16, README R27) | §6.4 |
| 15 | A leaver's sent `reports_to` is ignored; one audit row for the person (`left` / `returned` / `update`); each `reports_to_reassigned` row carries its branch; one `responsibility` / `update` row per branch whose active set a cascade changed. **Not applied:** listing branches whose set version did not change in `changed_versions.responsibilities` (contradicts the "whose version the write changed" rule; verified harmless, still open, §12.3 D-17) | §6, §6.4 |
| 18 | Role PATCH runs the §3.4 guards on every non-no-op write; `used_by` checks staff before role; archive writes the role row plus one staff row per former holder; a role that approves its own grant does not block its archive | §3.4, §6.7 |
| 19 | Two entries for one station → `422` with `field`, no reason, unless the entries merge to the stored set (then the no-op `200`); unknown station or role → `not_found`; unknown or foreign staff → `not_at_branch`; GET checks the path branch without a statement | §3.6, §6.8 |
| 20 | Correction, not a gap fill: test #63's leaving case brought in line with J-6, §6.4 and #101 (`409 STAFF_LINKED_TO_OWNER`) | §10 #63 |
| 21 | Where the `my_stations` check sits and what `item_ids` lists | §4.4 row 9 |
| 22 | Branch rename audit `before`/`after`; a case-only rename is a rename | §6.9 |
| 23 | `manage_stock_scope` on every stock query answer | §4.4 row 13 |
| 26 | `link-owner-staff` step 4 does not count the acting owner's own row | §6.15a |
| 27 | After a password change the client stores the new pair and clears `must_change_password` | §8 |
| 28 | Team tree: a person whose lead is not active at the branch is a root | §6.12 |
| 31 | Owner nav counts and foot name (the phone part is 01a v1.3.1 S50 a) | §8 |
| 32 | Branches page: hub-away notice | §8 |
| 33 | Stock page under `my_stations`: no-day banner, counter note, `outside_scope` banner. The v1.0 "Counts stock" sign-in label is not built (plan task T62) | §8 |

### 1.7 Changes in v1.2 (01c Menu v1.0, 2026-10-29)

01c v1.0 changes this spec as listed in 01c §4.5 rows B1–B3 (R26). Each changed section carries a "Changed by 01c v1.0" marker; where a marker and the text under it differ, the marker and 01c v1.0 win.

| # | 01b section | Change |
|---|---|---|
| B1 | B20, §4.4 rows 9–11 | `my_stations` on the stock page and the stock commands uses the **stock item's** station at this branch (`stock_item_branches.station_id`); `SetItemAvailability` keeps the item's route station |
| B2 | §5.1 audit CHECKs | Widened again by 01c's migration `0006_menu_variants.sql` (entities and actions, 01c §4.2) |
| B3 | §10 tests | Re-keyed to stock items. 01c v1.0 §4.5 named tests 9, 10 and 11 (corrected to 34 in 01c v1.0.1); those numbers are this spec's staff tests (leaver, bring back, last-admin race), so the re-key applies to test **34**, the stock-scope test (`apps/hub/test/commands/stock-scope.int.test.ts`); tests 9–11 are unchanged |

### 1.8 Changes in v1.4 (01d Notifications and requests v1.0, 2026-11-01)

01d v1.0 changes this spec as listed in 01d §4.5 C-01b (R26). Each changed section carries a "Changed by 01d v1.0" marker; where a marker and the text under it differ, the marker and 01d v1.0 win. B-2 (`pager_ids`) moved to 01e's 01b bump (01d v0.3 #11) and is not in this bump.

| # | 01b section | Change |
|---|---|---|
| B-1 | §4.3.1, §5.2, B3 | Directory v2 gains additive `no_pin_staff: [{ staff_id, display_name, lead_staff_id }]` (active staff at the branch without a PIN; no roles, no permissions, never on rosters); a `staff_id` is in exactly one of `staff` / `no_pin_staff`; setting a PIN moves the person in the same directory version; older hubs ignore it (B18 a). Hub cache table `no_pin_staff` (created in 01d's `0006`), replaced whole by `applyStaffDirectory`; `StaffDirectory.load` 9 → 10 statements. B3 text narrowed to the `staff` list |
| B-3 | §4.2 | `StaffDirectory.teamOf(staffId, { includeNoPin: true })` and `noPinStaff()` |
| B-4 | §3.3 | Note: the answer right for `requires_approval` kinds is 01d §3.3 rule 6 (G1-23) |
| B-5 | §4.4 row 6, README R32 c | Cloud `loadDirectory` gains one statement (active staff with `pin_hash IS NULL`, with `lead_staff_id`); `GET /v1/sync/config` `200` with the directory ≤ 26 → **≤ 27**; directory-only ≤ 17 unchanged (measured 10 → 11); config-only ≤ 22 and `304` unchanged |
| B-6 | B18 (b) | A `lead_staff_id` naming a person in `no_pin_staff` is kept; only a lead naming someone in neither list is skipped |

Tests: 01d #31 (`no_pin_staff` applied, `teamOf({ includeNoPin })`, PIN set moves lists, older hub applies) and #48 (sync ≤ 27; lead in `no_pin_staff` kept).

### 1.9 Changes in v1.4.1 (as-built patch from 01d v1.1, developer, 2026-11-02)

| # | 01b section | Change | AD (01d v1.1) |
|---|---|---|---|
| 1 | B18, §4.3.1 | A `no_pin_staff` entry whose `staff_id` is already in `staff`, or that appears twice, is **skipped** with skip reason `{ kind: 'staff', reason: 'duplicate staff' }`, as the existing repeated-`staff` skip (one bad entry does not block the apply; no event-schema change) | AD-32 |
| 2 | §4.2 | `leadOf` is defined for `staff` entries; a no-PIN entry's lead is read through `noPinStaff()` (nothing in 01d walks upward from a no-PIN person) | AD-33 |
| 3 | §4.4 row 6 | The B-5 bound (`200` with the directory ≤ 27) is met as measured; unchanged | task 11 |

No endpoint, error code, event or migration change.

### 1.14 Changes in v1.10 (05 Billing v1.0.1, P0.2d, 2026-11-19)

**v1.10 — 2026-11-19 — 05 Billing rows B-1, B-2 (05 v1.0.1 §4.5; spec bump P0.2d; B-3 dropped).** Each changed place carries a "⚠️ Changed by 05 (row B-n)" marker.

| Row (05) | Where | Change |
|---|---|---|
| B-1 | §3.3, §4.2, §6.6, §10 | Eleven permissions in group `bills`: `take-payment` (scopes `branch`, `my_floors`, `own_tables`), `manage-own-shift`, `close-shift-for-others`, `skip-blind-count`, `record-petty-cash`, `remove-service-charge`, `close-business-day`, `open-cash-drawer`, `remove-comp`, `close-without-buyer-id`, `manage-fiscal-settings` (all others `branch`). `ALLOWED_ONLY_PERMISSIONS` += `take-payment`, `manage-own-shift`, `close-shift-for-others`, `skip-blind-count`, `close-business-day`, `open-cash-drawer`, `manage-fiscal-settings`. Approvable: `apply-discount`, `remove-service-charge`, `reopen-bill`, `remove-comp`, `close-without-buyer-id`, `record-petty-cash`. Cloud `checkGrants` refuses a role granting `close-shift-for-others` without `manage-own-shift` (`422 CONFIG_REFERENCE_INVALID { field: 'grants.N.permission' }`). `apply-refund` stays, unused in the pilot (05 Q8). |
| B-2 | §5.1b, §6.15, §10 | Default roles: Owner every new permission `allowed`; Manager every new permission `allowed` except `skip-blind-count` and `manage-fiscal-settings` (Owner only); Cashier and Order taker grants as in §6.15. New tenants through `seed-tenant` (`default-roles.ts`); existing tenants through cloud migration **`0015_billing_defaults_backfill.sql`** (by `default_key`, active roles only, approver rows, `directory_version` bump). |

### 1.13 Changes in v1.9 (04 Voids + Audit v1.0, owner, 2026-11-12)

**v1.9 — 2026-11-12 — 04 §4.5 rows B-1, B-2 (with gap rows G-19, G-20), approved with 04 v1.0 (owner 2026-11-12 11:58 PKT) and gap rulings (13:17).** Each changed place carries a "⚠️ Changed by 04 (row B-n)" marker.

| Row (04) | Where | Change |
|---|---|---|
| B-1 (+ G-20) | §6.15, §5.1a, B6 | Cashier and Order taker defaults: `void-item` **requires approval by Manager**, `move-item-to-stock` **allowed** (both scope `branch`); Owner / Manager unchanged. New tenants through `seed-tenant` (`default-roles.ts`); existing tenants through cloud migration **`0013_void_defaults_backfill.sql`**, whose inserts touch only roles with `archived_at IS NULL` — the grantee **and** the manager approver (G-20). |
| B-2 (+ G-19) | §3.3, §4.2, §6.6, §6.7, §8, §10 | `ALLOWED_ONLY_PERMISSIONS = ['move-item-to-stock']` (`@pos/domain/src/permissions.ts`): a grant of it with `requires_approval` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }`; this check runs **first** in `checkGrants`, before the approver check, so the field is always `grants.N.grant_type` (G-19). The roles editor does not offer "Requires approval" for it. Hub: `resolve` unchanged; 04 rule 7 accepts only `allowed`. |

### 1.12 Changes in v1.7 (02b Ordering v1.0, developer as the owner's proxy, 2026-11-07)

| Row (02b) | 01b section | Change |
|---|---|---|
| B-1 | §3.3, `PERMISSION_CATALOGUE`, §6.15 | Permission **`set-line-weight`** (group `orders`; scope `branch`; default Owner, Manager, Cashier) — enter or correct a weighed line's weight (02b §3.6) |
| B-2 | §3.3, `PERMISSION_CATALOGUE`, §6.15 | Permission **`manage-zone-stock`** (group `orders`; scopes `branch`, `my_zones`; default Owner, Manager only — the restaurant grants it to whoever refills, 02b owner Q5 (b)); its holders also receive the zone low / out alerts (01d `permission` target) |
| B-3 | §3.3, `Scope`, §5.1, §5.2 | Scope **`my_zones`** = the zones assigned to the person **or to their lead** (`lead_staff_id`) at the branch (data of 02a v1.0 B-2, `assigned_zone_ids`); CHECK expand migration on both `scope` columns |
| B-4 | §3.3 | **`own_tables`** is also offered by `take-order`, `boost-order` and `mark-item-returned` (an option; defaults stay `branch`). For an order with no table (takeaway, parking) `own_tables` and `my_floors` mean **placed by the person**; `branch` means any |
| B-5 | §3.3, `PERMISSION_CATALOGUE`, §6.15 | Permission **`view-customer-contact`** (group `orders`; scopes `branch`, `my_floors`, `own_tables`; default Owner, Manager, Cashier at `branch`, Order taker at `own_tables`; not Waiter) — read a takeaway / parking customer's name and phone (02b §6.18, logged) |
| — | §6.15 | Defaults (02b §3.14; `mark-served` stays `branch`, 03a AD-32): Cashier adds `set-line-weight`, `apply-comp` (requires approval by Manager), `view-customer-contact`; Order taker adds `boost-order` (`branch`), `apply-comp` (requires approval by Manager), `view-customer-contact` (`own_tables`). By `default_key`; no backfill, re-seed before the pilot (R29) |
| — | §6.10 | The settings `PATCH` / `GET` take 01a v2.3's new `branch_engine_settings` fields (`queue_auto_send_max_ms`, `zone_undo_ms`, `slow_item_threshold_ms`, `served_estimate_ms`, `comp_reason_chips`), same ranges and defaults (as B-6 of v1.5) |

No endpoint or error code change; one CHECK expand migration (`my_zones`).

### 1.11 Changes in v1.6 (02a Tables v1.0, developer as the owner's proxy, 2026-11-07)

| Row (02a) | 01b section | Change |
|---|---|---|
| B-1 | §3.3 scopes, `PERMISSION_CATALOGUE`, §6.15 | Permissions **`take-order`** (group `orders`; scopes `branch`, `my_floors`; default Owner, Manager, Order taker, Cashier — **not** Waiter, D-12) and **`clean-table`** (group `orders`; scope `branch`; default Owner, Manager, Order taker, Waiter, Cashier). By `default_key` (B17); no backfill: seeded tenants are re-seeded before the pilot (R29), as B-2 of v1.5 |
| B-2 | §3.2 rule 7, §4.2 `StaffDirectory`, §4.3.1 directory, §5.1, §5.2, §6 staff routes, `StaffWire` | Staff gain per branch **`assigned_zone_ids[]`** and **`assigned_table_ids[]`** (02a §3.6: the person's tables as order taker). At most one person per zone and per table at a branch → `422 CONFIG_REFERENCE_INVALID { field: 'assignments', reason: 'already_assigned', staff_id }`. Directory v3, **additive** (M6). Hub `StaffDirectory.assignedOrderTaker(table_id)` (in memory): the staff whose `assigned_table_ids` holds the table, else whose `assigned_zone_ids` holds its zone (01a v2.2), else none; only staff holding `take-order` at the branch count. Cloud migration `NNNN_assignments.sql` and hub migration `NNNN_assignments.sql`: next free numbers at build time. The directory read grows by **1 statement** (assignments), and 01a v2.2 adds 1 for zones, on the sync bound of §4.4 row 6 |
| B-3 | §3.3 | **`own_tables`** = the seatings whose 02a holder is the person (02a T8); offered by `mark-served`. The v0.3 sentence "offered by no permission" is replaced; D-2 closed |


### 1.10 Changes in v1.5 (03a Timing Engine v1.0, developer as the owner's proxy, 2026-11-03)

| Row (03a) | 01b section | Change |
|---|---|---|
| B-1 | §3.3 scopes, `PERMISSION_CATALOGUE`, §6.15 | Permission `manage-stations` (group `kitchen`; scopes `branch`, `my_stations`; default **Manager**, and Owner holds every permission): live capacity, lane Off / On, station pause (03a §6.6) |
| B-2 | §3.3, `PERMISSION_CATALOGUE`, §6.15 | Permission `mark-served` (group `orders`; scopes `branch`, `own_tables`, `my_floors`; default Owner, Manager, Order taker, Waiter); 02 uses it. **No backfill migration**: `DEFAULT_ROLES` seeds new tenants only, no tenant runs live before the pilot (R29), and the dev and pilot tenants are re-seeded with this release (release note). If a tenant set up for the pilot exists when v1.5 ships, the `0003_manage_stock_backfill.sql` pattern applies |
| B-3 | `default-roles.ts`, roles editor catalogue | Both permissions added; directory statement count unchanged (rows, not statements) |
| B-4 | §3.6, §4.2, §5.1, §5.2, §5.3 | Responsibility kind **`run_station`**, assignable per station like `count_stock`; `my_stations` for `manage-stations` resolves through `stationsOf(staff, 'run_station')`; `stationsOf`'s `responsibility` parameter widens to `'count_stock' \| 'run_station'`; carried in the existing `responsibilities` rows (no new statement) |
| B-5 | §6.15 | `mark-item-returned` (exists) default grants: Owner, Manager, **Order taker** (03a D28 return to kitchen); no backfill, as B-2 |
| B-6 | §6.10 | `GET` / `PATCH /v1/admin/branches/:branch_id/settings` gains the `branch_engine_settings` fields of 01a v2.1 A-12 (same ranges and defaults; written in the same transaction as the branch settings, one audit row; `expected_version` as B23). No new endpoint |
| B-7 | — | `boost-order` default Owner, Manager: no change (as built) |
| B-8 | §4.4 row 6 | `GET /v1/sync/config` `200` with the directory ≤ 27 → **≤ 32**; config-only ≤ 22 → **≤ 27**; directory-only ≤ 17 and `304` unchanged. Cause: 01a snapshot schema 3 adds 5 builder statements. The bound test is re-baselined |

No error code or event change. Migrations: the `responsibilities` CHECK widens on both sides (B-4, §5.1 cloud, §5.2 hub).

### Stories covered

| Story | ACs | Where |
|---|---|---|
| E6 Custom roles and permissions | 1–7 and both edge cases | §3, §6.4–§6.7; tests 1, 5, 11–18, 20, 60, 63 |
| E0 PIN login | 4 (idle per role, editable), 7 (PIN set/reset; **D40 overridden**, B9) | §6.3, §6.7; tests 3, 6, 18, 58 |
| E0 PIN | 1 dropped (00 M27: duplicate PINs allowed) | — |
| R3 | staff ↔ branch assignment | §6.1–§6.2, §6.4; tests 2, 8, 30 |
| E6-TEAM (draft story, R24) | 1–5: one lead per branch, no loops, leaver re-parenting, team tree, no permission from a line | §3.5, §6.12; tests 26–31, 57, 61, 62 |
| 01a S38 | assignable responsibility "count stock" per station | §3.6, §6.8; tests 32–36 |
| 00 M73 (carried 01 / 07) | owner told about a lock | §6.13; test 4 |
| Q9 (owner answer) | owner change password; forgot password through support | §6.11, §6.14; tests 37–44 |
| 01a §6.7, §12.5 | branch settings endpoint | §6.10; tests 45, 46, 59 |

### Carried into 01b (README "Requirements carried to other modules")

| Row (README) | Requirement | How 01b meets it | Test |
|---|---|---|---|
| 01 (00 §4.2, M31) | `registerStationValidator` | done by 01a | — (01a) |
| 01 (00 §4.2, M29) | append new permissions with default grants to `default-roles.ts` | 01b adds no permission; defaults rewritten (§6.15) | 20 |
| 01 (00 M29, M51) | bump `tenants.directory_version` on every staff/role change, strictly upward | B11 | 2 |
| 01 (00 M57) | no `is_admin_role`; the admin guard checks `access-hub-admin` | B7, §3.4 | 1, 11, 63 |
| 01 (00 M69) | cloud `idempotency_keys` (built by 01a) used on creates | §6.2, §6.6 | 56, 60 |
| 01 / 07 (00 M73) | tell the owner about a locked login | §3.7, §6.13 | 4 |
| 01b (01a §4.4, §12.5) | permission scopes | B2, §3.3 | 12, 14, 19 |
| 01b (01a S38) | assignable responsibilities | §3.6, §6.8 | 32–36 |
| 01b (R5) | no role-named behaviour | §3.3, §4.2, B17 | 55 |
| 01b (01a §12.5) | idle TTL defaults editable by the owner | B13 (per role; departs from "restaurant settings", §4.4 row 5) | 18 |
| 01b (01a §6.7, S34) | branch settings endpoint | §6.10 | 45, 46, 59 |
| 01b (01a §12.5, S42) | audit staff removals and PIN resets for the restore runbook | §6.3, §6.4 | 9, 58 |
| 01b (01a §12.5) | PIN hashed on the cloud, recorded as a named decision overriding D40 | B9 | 3 |
| 01b (01a §12.5) | owner cannot remove their own admin access | B7 | 63 |
| 01b (R21) | several approvers; staff without a PIN; defaults; lockout 10; tax off; day ranges | B10, B3, B6, §3.7, B16 | 13, 6, 20, 4, 46 |
| 01b (R24) | Reports to | §3.5, §6.12 | 26–31, 57, 61 |
| 01b (R25) | main/secondary role, capacity | deferred (B1, §12.4) | — |

### In scope
- Cloud routes for staff, roles, PINs, responsibilities, the team tree, branch name and settings (§6).
- Owner change password, support password reset CLI, lockout notice on login.
- The staff directory contract change and its hub side (00 v1.5, §4.3).
- Scope data on grants and the facts a scope uses (floors, lead, stations) (B2), and the one scope enforced in v0.3, `my_stations` on the 01a stock page (B20).
- New default roles in `seed-tenant`, including Waiter and Cook (B6, B17, Q13).
- Owner app views for the design hand-off screens, plus the team tree (§8).

### Out of scope
- **Main and secondary roles, capacity** (R25, Q20, Q21): the module that first reads them adds them (B1).
- **Enforcing the other scopes** in ordering, tables and approvals: 02 and 04 (this module stores and delivers them).
- Notifications and requests (01d), table handover (02, R23), approval flow (04).
- A cloud login for managers (Q1: owner only in P1).
- A second owner login, e.g. a partner who owns some branches (Q10 decided: one owner per tenant in P1; §12.4).
- Self-service forgot password by e-mail (no sender exists).
- An audit viewer (Q5: module 07).
- Pushing a branch rename to the hub (§12.4).

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| Cloud owns roles, staff, PIN hashes; hub caches them read-only and never creates a hash | F §3.1, D40 (hashing place overridden by B9, not the authority) |
| Effective permission: denial wins, else allowed > requires_approval > not_granted, approvers = union | 00 M10, §3.6 (shape extended by B2, B10; the precedence is unchanged) |
| Idle TTL of a multi-role person = the longest of their roles | 00 M11 |
| Directory versions only move forward; bad rows skipped; skipped staff keep their previous row | 00 M51, M52, M75 |
| PIN hash change ends sessions; removed staff: sessions end, owned phones revoked | 00 M50, M38 |
| No `is_admin_role`; admin = the `access-hub-admin` permission | 00 M57 |
| Station sessions for kitchen screens: no PIN, no idle timeout (cooks work through them) | 00 M30 (unchanged by B17) |
| A staff id not in the hub directory answers `404 STAFF_NOT_FOUND` at PIN sign-in, not counted as a failure | 00 §3.5 step 4 |
| Directory travels in 01a's config poll (`GET /v1/sync/config`), built by `loadDirectory` | 01a S6, §6.1 |
| Cloud write script, `withIdempotency`, `config_audit` insert-only, no-op writes nothing, owner allowed branches read from `owner_users` at write time | 01a §6, S7, S8, S26 |
| Tenant guard, `TenantScopedRepository` / `TenantLevelRepository`, route-inventory and cross-tenant tests | F §3.4, D54, 00 M16 |
| Owner login, refresh rotation, lockout at 10 failures in 15 min, locked account answers like a wrong password | 00 §6.22–§6.24, M64, M73 (the JWT guard gains one owner-row read, B5, §4.3 row 18) |
| Owner app: one Vite app, entry `owner`, hash routes, UI kit only, closed dependency list | 01a S35 |
| Permission catalogue in `@pos/domain/src/permissions.ts`; later modules append | 00 §3.6 |
| Event payloads change only through `schema_version` and an upcaster | F §4 (D46) |

**Code checked (2026-10-27):** `apps/cloud/src/modules/hub-registration/repository.ts` (`loadDirectory`, 5 statements), `apps/hub/src/auth/{apply-directory,staff-directory}.ts`, `apps/hub/src/queries/{session,staff-roster}.ts`, `apps/cloud/src/modules/{owner-auth,staff-roles}/`, `apps/cloud/src/cli/seed-tenant.ts`, `packages/events/src/directory.ts`, cloud migrations `0001`–`0004`, hub migrations `0001`–`0004`. Cloud routes in code: 24, none under `/v1/owner/*`. **Re-checked for v0.4 (review 1):** `apps/cloud/src/plugins/{jwt,tenant-scope}.ts`, `apps/cloud/src/cli/issue-registration-code.ts`, `apps/hub/src/sync/config-poller.ts`, `packages/events/src/{directory,config}.ts`. **Drift found:** the merged cloud migration `0003_manage_stock_backfill.sql` (01a S18) selects roles **by name** (`WHERE r.name IN ('Owner', 'Manager')`). It is merged and is not edited; §3.8 names it as the one historical exception and `default_key` (B17) removes the need for any later one. No other drift from 00 in the parts 01b touches.

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Why | Overrides |
|---|---|---|---|
| B1 | **v0.3 includes Reports to (Q17–Q19) and the team tree, and leaves main role and capacity (Q20, Q21) to the module that first reads them.** | YAGNI: nothing reads main role or capacity until P2 stats; both are additive columns later. 01d reads the lead line right after 01b. | — |
| B2 | **A scope belongs to the role's grant; the person supplies the facts it uses.** `scope ∈ branch, own_tables, my_floors, my_team, my_stations`. Each permission lists the scopes it accepts (§3.3); `branch` is the default and the only scope for the rest. Facts: the person's floors per branch (`my_floors`), their lead per branch (`my_team`), their stations from responsibilities (`my_stations`). `resolve` returns the winning scope (§3.3). | One field per permission for 02, 04 and the stock page to read; the person form stays short. | 00 M10 / §3.6 `resolve` return shape (adds `scope`); 00 §6.20 session response (§4.3 rows 6, 10) |
| B3 | **A person with no PIN is left out of the hub directory's `staff` list** (no sign-in, no approval, no phone) until a PIN is set; they are listed in `no_pin_staff` for targeting only (01d; v1.4, 01d B-1). | Without a PIN they cannot sign in, approve or own a phone; a PIN can only be set, never cleared, so nobody goes from listed to absent by this rule. No hub change. | 00 §5.2 `staff.pin_hash NOT NULL` (cloud column becomes nullable) |
| B4 | **Responsibilities travel in the staff directory**, not the branch config snapshot. | A person and their jobs arrive together, so a leaver never leaves a job behind; the stock sign-in roster already reads the directory. | 00 §6.5 directory shape, §6.19 roster response (§4.3 rows 5, 9) |
| B5 | **Owner password: forgot password = support CLI `reset-owner-password`** (temporary password valid **24 h**, `must_change_password`, confirmed by the owner, Q4), no sign-in link. **Change password** is `POST /v1/auth/change-password`, specified and counted here (§6.11), coded in 00's `owner-auth` folder. **Credential version (review 2 N1):** `owner_users.credential_version` is an integer that change-password and the reset CLI increment by 1 in the same transaction that changes the password, while they hold the owner row lock. Login and refresh read it while they hold the owner row lock and write it into the JWT (claim `cv`) and onto the refresh-token row (`owner_refresh_tokens.credential_version`). **The JWT guard reads the owner row on every owner request** (one statement by primary key, 00 §6.24a): `cv` ≠ `owner_users.credential_version` → `401 JWT_INVALID`; a failed read → `503 SERVICE_UNAVAILABLE`, never `401` (review 2 N9); while `must_change_password` is set, every `/v1/admin/*` route answers `403 PASSWORD_CHANGE_REQUIRED`. Refresh refuses a refresh token whose `credential_version` ≠ the owner's. **One lock mode on the owner row (review 2 N2):** login, refresh, change-password and the reset CLI each take `owner_users … FOR NO KEY UPDATE` before touching tokens (refresh: before its token row), so one owner's logins, refreshes and changes run one at a time and no transaction upgrades a shared lock (§6.13). Login and refresh return the lockout notice (M73). | No e-mail sender exists; a link needs a page, a token table and expiry for the same result. A forced change stops a password read out on the phone from staying in use, and the 24 h expiry stops an unused one from staying valid (review 1 M3). A claim in the token cannot reflect a reset made after it was issued (review 1 M1). A timestamp comparison fails when the change takes its timestamp before it gets the lock, or when the CLI host's clock differs (review 2 N1); a counter changed under the row lock has neither problem. A shared lock that the same transaction later upgrades deadlocks two concurrent logins (review 2 N2). | 00 §5.2 `owner_users`, `owner_refresh_tokens`; §6.22 login; §6.23 refresh; §6.24a JWT guard (new); §7.2 redaction; §7.10 folders; M73 "out of band" met here; 01a §6 shared failures (§4.3 rows 2, 11–13, 15–18; §4.4 row 1) |
| B6 | **No running tenants (owner, 2026-10-27): new defaults go into `seed-tenant`; dev and test data are re-seeded; no migration rewrites role grants.** The one role-data step in `0005` is the `default_key` backfill (B17, review 1 M5): it labels existing default roles and changes no grant. ⚠️ Changed by 04 (row B-1): a second, owner-approved exception — `0013_void_defaults_backfill.sql` (§5.1a) adds the 04 void defaults to existing **pilot** tenants (pre-live, so no owner choice is overridden), by `default_key` and on active roles only (G-20), and turns any `move-item-to-stock` `requires_approval` grant into `allowed` (B-2). | Nothing to migrate. Later default changes never overwrite owner-edited roles either. | 00 §6.26 default roles table (Q13) |
| B7 | **Two admin guards over "qualifying admins".** A **qualifying admin** at a branch is an active staff member assigned to it, with a PIN, whose effective `access-hub-admin` **and** `manage-devices` are both `allowed` (review 1 M4). **(a) Last admin:** each branch keeps at least one qualifying admin (`409 LAST_ADMIN_REQUIRED`, E6 AC7). **(b) Own admin role:** the owner cannot make the staff row linked to their own login stop being a qualifying admin at any branch where it is one, by any write (roles, denials, branches, leaving, or a role edit): `409 OWN_ADMIN_ACCESS`, shown as "You can't remove your own admin access. Call support." The link is the new `owner_users.staff_id` (nullable), set by `seed-tenant` for the owner's staff row. **An owner with no linked staff row fails safe:** the guard cannot tell which row is theirs, so any write that makes any staff member stop being a qualifying admin at a branch is refused (`409 OWN_ADMIN_ACCESS { reason: 'owner_not_linked' }`). Tenants seeded before this change are re-seeded (B6), which sets the link; support can also set it with the `link-owner-staff` CLI (§6.15a). | (a) Pairing, pair-request approval and device revoke need `manage-devices` (00 §6.7, M44); a branch with no such admin cannot replace a tablet or revoke a lost phone (R14), and while the cloud is unreachable nobody can fix the roles. `access-hub-admin` alone is not enough: stock counters hold it (D-3). (b) E6 edge case (developer decision D-1, 2026-10-27): the owner cannot lock themselves out of the hub by mistake; with one owner per tenant (B8) the owner's row is the only guaranteed admin, so the block is by design and support has no override (D-13, runbook §7.5). `link-owner-staff` (first link and corrective re-link) accepts only a row that is a qualifying admin at **every branch of the tenant**, under the tenant lock, and only after support types the row's exact display name (review 2 N3, replacing D-15's superset rule); the owner's own row always meets this (B8, 00 §6.27), and the linked row can never be marked as left (`409 STAFF_LINKED_TO_OWNER`), so the guard always protects a real admin at every branch (§6.15a). | 00 §5.2 `owner_users` (adds `staff_id`), §6.26 (links it) (§4.3 rows 2, 14) |
| B8 | **One owner per tenant in P1, and the owner covers every branch** (Q10 decided 2026-10-27 on review 1 M8, option a). Every 01b write checks, at write time, that the acting owner's `owner_users.allowed_branch_ids` holds every branch of the tenant (01a S8's tenant-wide check, `coversEveryBranch`); otherwise `403 PERMISSION_DENIED { reason: 'tenant_wide_write' }`. There is no per-person or per-branch coverage rule, no `can_edit` and no read-only roles view. Branch paths still answer `404 BRANCH_NOT_FOUND` for a branch that is not the tenant's. Owner-only in P1 (Q1). | Only `seed-tenant` creates an owner login, and `issue-registration-code` adds every new branch to it (00 M57), so a partner owner with some branches cannot occur; rules for one would be untestable without hand-built rows. The write-time check stays as a guard against a hand-edited `owner_users` row. A second owner is deferred (§12.4). | — |
| B9 | **PINs are hashed on the cloud** (argon2id, 00 M8 parameters `m=19456, t=2, p=1` or stronger), sent over HTTPS from the owner app. Never logged, never in an audit row, never in a response. | The setting device is a browser; argon2id there needs a WASM library outside the closed dependency list (01a S35), and 19 MB of memory per hash on a cheap phone. TLS protects the transfer. Recorded as required by 01a §12.5. | **F §3.1 "Staff PINs" row, D40, E0 PIN AC7** ("hashed on the setting device") |
| B10 | **Several approver roles per grant** (`approver_role_ids[]`, Q11). The answer is given on the approver's own device (01d, 04); 01b only stores the list. | Owner answer R21 (1). | 00 §5.1, §5.2 `approver_role_id` (single); §6.5 directory shape; §4.2 `applyStaffDirectory` (§4.3 rows 3–5) |
| B11 | **Every write that changes directory data bumps `tenants.directory_version` by 1** in the same transaction, after taking `SELECT … FROM tenants WHERE tenant_id = $1 FOR NO KEY UPDATE` **first** (review 1 m5). Lock order for directory writes: tenants row → target rows (`staff` / `roles`) in id order. Floors, stations and roles named as references are read without a lock; directory writes never take an explicit lock on `branches`. The `issue-registration-code` CLI, which writes `staff_branches`, takes the same tenant lock first (§4.3 row 19). | 00 M51 (forward-only); taking the tenant row first serialises all staff and role writes of a tenant, which the admin guards (B7) need. **FK-implied locks counted:** inserts into tables that reference `tenants` (01a's tax classes, categories, menu items, availability windows) take `FOR KEY SHARE` on the tenant row, which conflicts with `FOR UPDATE` but **not** with `FOR NO KEY UPDATE`, so a directory write and a menu write never wait on each other at the tenant row. Inserts into `staff_branches` take `FOR KEY SHARE` on a `branches` row; they wait behind a config write that holds that row `FOR UPDATE`, but that config write never waits on anything a directory write holds (it takes no lock on `tenants` stronger than `KEY SHARE`, and reads directory tables without a lock), so no cycle forms. A floor or station archived concurrently is left out by `loadDirectory` (§3.2 rule 6, §3.6). | 01a S8 lock order (adds the directory-write order and corrects "config writes never lock `tenants`", §4.4 row 4) |
| B12 | **Display names are unique among active staff (with or without a PIN) at each branch they work at** (case-insensitive, trimmed; Q7 of the design, confirmed by the owner as visit Q9). | Two "Ali" tiles on one sign-in screen cause wrong sign-ins and lockouts. | — |
| B13 | **Idle limit per role, 1–240 minutes** (240 confirmed as the longest, owner answer Q8), edited on the role (design Q8); stored as `session_idle_ttl_ms` (unchanged column). | Satisfies the carried "idle TTL defaults editable by the owner" (01a §12.5) without a new settings table. **This departs from the carried row's "stored in restaurant settings"**: per-role values already exist (00 M11) and a second, restaurant-level default would need a precedence rule nobody asked for. | 01a §4.4 01b row, §12.5 "stored in restaurant settings" (§4.4 row 5) |
| B14 | **Archiving a role removes it from every staff member who has it**, in the same transaction; refused if any active staff member would be left with no role, if the role is an approver on another active role's grant, or if B7 would fail. A person who has left may be left with no role; bringing them back then needs `role_ids` in the same `PATCH` (§3.2 rule 1, review 1 m2). | E6 AC7; a role with holders and no clear outcome would leave people with no permissions silently. | — |
| B15 | **A leaver's direct reports move to the leaver's own lead** (or to no lead) at each branch, in the same transaction (confirmed by the owner, Q5). Each moved person gets one `config_audit` row: entity `staff`, action `reports_to_reassigned`, `before`/`after` = `{ branch_id, lead_staff_id }`. The response lists them. | E6-TEAM AC3: the team is never left without a line; the owner sees who moved and can change it. | — |
| B16 | **Branch day settings ranges 1–48 h and 0–12 h** (Q16), and tax default off (Q15, as built). | Owner answers R21 (5), (6). | 01a §5.2 CHECKs 1–72 and 0–24 (tightened by migration), §6.7 CLI ranges (§4.4 row 3) |
| B17 | **Override 00 M29 (role list); M30 unchanged.** Default roles are Owner, Manager, Cashier, **Order taker**, **Waiter** and **Cook** (D-12). **Order taker and Waiter are different jobs:** an order taker takes orders; a waiter (helper) serves. They are separate default roles with separate keys, and 02 grants each its own ordering permissions (README carried row). **A person who covers both jobs simply holds both roles** (multi-role, 00 M10, M11): during a rush an order taker who also serves is given the Waiter role as well; there is no special mode, rush toggle or role switch, and nothing in code treats the pair specially. Order taker has no grants (02 appends) and an idle limit of **15 min**, the same as Cashier, since both are counter roles (confirmed by the owner, Q12). Waiter and Cook are **team-membership roles**, not sign-in roles: they exist so the owner can place people in a team (Reports to, E6-TEAM), and they carry no permissions by default (confirmed by the owner, Q2). **They are defaults only (D-8):** a person seeded or created with them has no PIN (B3) and no permissions, and nothing else about them is special. A cook keeps working through station sessions (00 M30). They never get name-based behaviour (§3.8): an owner who gives a Cook a PIN or permissions gets a person who signs in and acts like anyone else with those grants. **Each default role carries a stable `default_key`** (`owner`, `manager`, `cashier`, `order_taker`, `waiter`, `cook`; unique per tenant when set; null for roles the owner creates), set by `seed-tenant` and kept when the owner renames the role (review 1 M5). A later module that appends a default grant to existing tenants (02 for Order taker and Waiter, each decided separately; 03b for Cook; 05 for Cashier) finds the role by `default_key`, never by name; `is_default` on the wire is `default_key IS NOT NULL`. | Owner answer Q13 asks for a Cook role; M29's "no Kitchen staff role" was about sign-in, which M30 still covers. Teams need the kitchen staff to exist as people. Without a stable key, the only way to reach "the Waiter role" of a running tenant is its name, which the owner may change and R5 forbids. | **00 M29** role list, §6.26 table (§4.3 rows 3, 14)  ⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24): the list adds **Pass** (`default_key` `pass`), ~~a team-membership role~~ a **sign-in** role for the dedicated Pass person (the person needs a PIN; the Pass tablet runs under a staff session, 03b test 114); defaults only (D-8) (row B-4; ⚠️ Changed by v1.12 hostile run 2 (R2-m-6)). |
| B18 | **Directory v2 is additive, and its skip kinds grow.** (a) Every v1 field is still sent with its v1 meaning: each grant keeps `approver_role_id` (the first of the sorted `approver_role_ids`, or null), next to the new `approver_role_ids` and `scope`; staff and roles only gain keys. A hub on v1.4 code drops the keys it does not know (its schemas are not `.strict()`) and keeps applying with v1 semantics: scoped grants act branch-wide and only the first approver is known, until that hub is upgraded (review 1 M6). (b) A lead or responsibility naming someone not in the directory is skipped (M52 pattern). *v1.4 (01d B-6):* a `lead_staff_id` (of a `staff` or `no_pin_staff` entry) naming a person in `no_pin_staff` is **kept** (that person is present in the directory); only a lead naming someone in neither list is skipped. (c) An approver id naming a role not in the directory is dropped from that grant's list (kind `'approver'`); a `requires_approval` grant left with no approver is skipped (kind `'approver'`, review 1 m4). (d) `StaffDirectoryApplied` moves to `schema_version: 2`, whose `skipped.kind` adds `'lead'` and `'responsibility'`; the v1 → v2 upcaster is the identity (every v1 payload is a valid v2 payload). *As built, v1.1 (AD-9):* `skipped` strings (free text, no schema change): a dropped approver `id` = `role:permission:approver`, `reason` = `unknown approver`; a skipped grant `id` = `role:permission`, `reason` = `unknown approver` (or `no approver` for an empty list, 00 #103); a lead `staff:lead` / `unknown staff`; a responsibility `responsibility:station:staff` / `unknown staff`; a responsibility naming a role the hub does not hold is kept (no FK, nobody holds it). | The directory travels inside the config poll envelope; a v1 hub that failed to parse a non-additive v2 directory would reject the **whole** poll (menu, prices and staff removals, `config-poller.ts` envelope parse), so one failed hub upgrade would freeze a branch. Without the skip, a lead with no PIN (B3) would block the whole apply; F D46 requires a new schema version for a payload change. | 00 §4.2 `StaffDirectoryApplied` payload, M52 skip list (§4.3 rows 5, 8) |
| B19 | **The cloud records two hub times per branch, both set by the config poll:** `branches.hub_last_seen_at` on every poll, and `branches.hub_synced_at` on a poll answered `304` (the hub reported the cloud's current `config_version` and `directory_version`, so it has applied everything). The branches list shows both (review 1 M6) and warns when they are more than **3 × the hub poll interval** apart; the interval is the shared constant `CONFIG_POLL_INTERVAL_MS` (`@pos/events`, used by the hub poller) and the cloud sends the threshold with the list (D-11). A **per-hub** poll interval is deferred (§12.4); if one is ever needed, the hub reports its interval on each poll and the cloud derives that branch's threshold from it. | Design S06 shows "Hub checked in 2 min ago"; the poll already reaches the cloud every minute, so no new route is needed. A hub that checks in but keeps rejecting what it receives gets `200` on every poll, never `304`: "checked in" alone would show it as healthy while it is frozen. | 01a §6.1 (adds a write after the read), §6.7b response (§4.4 rows 6, 7) |
| B20 | **`manage-stock` with scope `my_stations` limits the 01a stock page and its item commands to the person's stations** (confirmed by the owner, Q6). Scope `branch` behaves as today. | A stock counter must not change another station's counts. **Day open and close act on the whole branch, so they need scope `branch`** (D-6): a `my_stations` holder gets `403 PERMISSION_DENIED { permission: 'manage-stock', reason: 'outside_scope', required_scope: 'branch' }`. The existing reason `outside_scope` is reused; `required_scope` tells the page why. | 01a §6.17, §6.17a, §6.18, §6.18a, §6.18b, §6.19, §8.2 (§4.4 rows 9–13) |
| B21 | **`config_audit` gains 01b's entities and actions**, and `actor_kind 'cli'` is also used by `reset-owner-password` and `link-owner-staff` (the values `owner`, `cli` are unchanged). | T2 audit trail for staff, role and owner-account changes (E6 AC5, 01a S42). | 01a S26 lists, §5.2 `config_audit` CHECKs (§4.4 row 2) |
| B22 | **Cloud migration `0005_staff_roles.sql` carries its contract steps in the same release** (the day-setting clamp and tightened CHECKs; new CHECKs on existing `staff`, `roles` and `branches` columns; the unique branch-name index; and **`staff.pin_hash` becoming nullable**, §5.1), instead of a later release. **The cloud rolls forward only once `0005` is applied** (review 1 M7): v1.4 code selects `pin_hash` unfiltered, so after the first person saved without a PIN its directory would fail every hub's parse; a bad 01b release is fixed by a new release, never by redeploying v1.4 (§7.4). **Enforced from this release (review 2 N5):** the cloud migrations runner (`apps/cloud/src/db/migrate.ts`, 00 §5.2, §4.3 row 20) refuses to start when `schema_migrations` holds a version this build has no file for, so no later build can boot on a newer database. v1.4 itself cannot be changed, so the cloud release procedure (01a §7.8, §7.4) forbids redeploying any build older than 01b. The approver move does not break a rollback: `role_permissions.approver_role_id` is dual-written (§5.1) and its CHECK is kept. Names over the new limits are **not** clamped: the migration aborts with nothing applied (test 89), so a long name is fixed by hand before the release. | Safe for three reasons, checked against the code on 2026-10-27. **(1) Existing rows:** the migration's `UPDATE` clamp runs first, in the same transaction, and dev data is re-seeded (B6); test 70 proves no row breaks a new CHECK. **(2) No queued or offline writer reaches these columns:** they are written only by the owner app's online routes (§6.2, §6.4, §6.6, §6.7, §6.9, §6.10), whose Zod ranges equal the CHECKs, so an out-of-range value is a `400` before any SQL, and by the `set-branch-settings` CLI (01a §6.7), which checks the same ranges. The owner app never re-sends a failed write on its own (01a S53). Hubs and devices do not write them: the cloud's only hub routes are `POST /v1/hubs/register`, `POST /v1/hubs/confirm` and `GET /v1/sync/config` (a read); device command queues go to the hub, whose tables have no copy of these CHECKs. So no sync queue can hold such a value, and no CHECK violation can block one. **(3) Old hubs read the new values:** the hub's `BranchConfigSnapshotSchemaV1` still accepts 1–72 and 0–24 (not tightened), so 1–48 and 0–12 parse on every hub version. A client-version gate and a server-side clamp on sync are not added (§12.3 D-9): no route receives these values from a queue. **06 carried requirement:** when 06 adds hub-to-cloud ingest, a payload that fails a cloud CHECK must never block the queue behind it. | **F §6.8** "every migration must stay compatible with the previous app version" (for these steps only; `approver_role_id` stays dual-written until a later release drops it, §12.4); 06 inherits the carried "never block the queue" rule |
| B23 | **Optimistic concurrency on whole-value writes** (review 1 M9; made precise by review 2 N4). Staff `PATCH`, role `PATCH` and responsibilities `PUT` require `expected_version`; inside the transaction, after the target is locked (the responsibility set: after the tenant lock), the service builds the stored version and compares; a mismatch → `409 CONFIG_STALE { entity, id }`, nothing written. **The version covers only what the write replaces** (its *version input*, §5.3): staff `{ staff_id, display_name, role_ids, branch_ids, denied_permissions, reports_to, floors, is_active }` (not `has_pin`, `pin_set_at`, `left_at`); role `{ role_id, name, idle_minutes, archived, grants }` (`archived` = `archived_at IS NOT NULL`; not `is_default`, `staff_count`); responsibility set `{ branch_id, responsibilities }` over **active stations only**, the same rows the GET returns. **One builder:** `apps/cloud/src/modules/staff-roles/versions.ts` exports `toStaffWire`, `toRoleWire`, `toResponsibilitySet` and `staffVersion`, `roleVersion`, `responsibilitySetVersion`; every `GET`, every in-transaction compare and every write response uses them, and no other code computes a version. Canonicalisation rules: §5.3. **Every write returns the new version** of its target, and `changed_versions` for every other covered record it changed by cascade (§6, directory write script). | The tenant lock (B11) serialises writes but cannot tell that a client edited a stale copy; a whole-list save from an old tab would re-grant a permission revoked since, or undo a denial, with an ordinary audit row. A hash needs no new column. Hashing fields the write does not replace (the PIN) gave a false `409` after the owner's own PIN reset; two builders that order arrays or type `BIGINT`s differently would give a permanent `409` (review 2 N4). | — |

> ⚠️ Changed by 01c v1.0 (B1): B20's `my_stations` check on the stock page, the stock query and the stock commands uses the **stock item's** station at this branch (`stock_item_branches.station_id`, 01c V3, §6.9); `SetItemAvailability` keeps the item's route station. See 01c §4.5.

> ⚠️ Changed by 01d v1.0 (B-1, B-6): B3 — no-PIN people are left out of the `staff` list only and listed in `no_pin_staff`; B18 (b) — a lead in `no_pin_staff` is kept. See 01d §4.5 C-01b.
> ⚠️ Changed by 01d v1.1 (AD-32): B18 — a `no_pin_staff` entry whose `staff_id` is already in `staff`, or that appears twice, is skipped with skip reason `{ kind: 'staff', reason: 'duplicate staff' }`, as the repeated-`staff` skip. See 01d v1.1 §4.5 C-01b.

### 3.2 Staff member

```
               POST /staff                      PUT /staff/:id/pin
  (none) ───────────────────────► ACTIVE, no PIN ─────────────────────► ACTIVE, PIN set
                                    │  (not in directory, B3)              │  (in the directory of each of their branches)
                                    │                                      │
                                    └──────── PATCH is_active:false ───────┴──► LEFT (left_at set; out of every directory;
                                                                                 hub ends sessions, revokes owned phones, 00 M38)
                         LEFT ── PATCH is_active:true ──► ACTIVE (PIN kept, B15 not reversed)
```

Rules:
1. At least one role and at least one branch while active. A list sent empty → `400 VALIDATION_FAILED` (Zod). The **merged** row is also checked in the service (review 1 m2): an active person whose stored roles are all gone (B14 archived them while they had left) and who is brought back without `role_ids` → `422 CONFIG_REFERENCE_INVALID { field: 'role_ids', reason: 'role_archived' }`, nothing written.
2. Roles must be of the tenant and active: an unknown or foreign role → `422 CONFIG_REFERENCE_INVALID { field: 'role_ids.N', reason: 'not_found' }`; an archived role → `reason: 'role_archived'`. Branches must be the tenant's (`404 BRANCH_NOT_FOUND`, §6.2 rule 1). *As built, v1.1 (AD-11):* a repeated id in `role_ids`, `branch_ids` or `denied_permissions` is dropped, not refused (lists are sets, README C1).
3. Denied permissions: any catalogue permission (owner only, E6 AC3).
4. A PIN is 4–6 ASCII digits. Duplicates allowed (00 M27).
5. Reports to: per branch, at most one lead (Q18): two entries for one branch → `422 CONFIG_REFERENCE_INVALID { field: 'reports_to', reason: 'one_lead_per_branch' }`. The lead is active and works at that branch (`reason: 'not_at_branch'`), and there is no loop at that branch (`reason: 'loop'`, §3.5). A branch not in the person's `branch_ids` → `reason: 'wrong_branch'`. *As built, v1.1 (AD-11):* its `field` is `reports_to.N.branch_id` (N indexes the list as sent).
6. Floors: per branch, floors of that branch that are not archived at write time (another branch's floor → `reason: 'wrong_branch'`; archived → `reason: 'archived'`; *As built, v1.1 (AD-11):* an unknown floor id → `reason: 'not_found'`; `field` is `floors.N.branch_id` for a branch outside `branch_ids` and `floors.N.floor_ids.M` for a floor, N and M indexing the lists as sent); only meaningful when a role uses `my_floors`, but stored regardless. A floor archived later keeps its rows; `loadDirectory` leaves archived floors out (01a's floor archive is not touched).
7. ⚠️ Changed by 02a v1.0 (B-2): **Assignments:** per branch, `zone_ids` must be active zones of that branch (01a v2.2) and `table_ids` active tables of that branch (else `reason: 'wrong_branch'` / `'archived'`, field `assignments`); a zone or table already assigned to another active person at that branch → `422 CONFIG_REFERENCE_INVALID { field: 'assignments', reason: 'already_assigned', staff_id }` (checked against the stored rows under the same lock as the write). A zone archived later drops out of the directory (01a v2.2 §6.6b); a person who leaves (`left_at`) frees their assignments. Assigning someone without `take-order` is allowed (the hub ignores it, 02a §3.6).

   > *As built, 02p task 7 (owner rulings 2026-11-08, AD-21–AD-27):* (a) wire names: `StaffWire.assignments` and the §6.2 / §6.4 input use `{ branch_id, zone_ids, table_ids }`; the directory staff entry uses `assigned_zone_ids`, `assigned_table_ids` (§4.3.1) (AD-21). (b) `assignments` is part of the staff **version input** (§5.3), so a stale save is refused `409 CONFIG_STALE` like any staff field (AD-22). (c) PATCH: each sent entry replaces that branch's zones and tables; branches not sent keep theirs; `[]` lists clear a branch; two entries for one branch → `400 VALIDATION_FAILED` (AD-23). (d) A table archived later keeps its rows; `loadDirectory` leaves archived tables out (same statement), so a restored table gets its assignee back. A table may be assigned to another person than its zone; the table wins (02a §3.6) (AD-24). (e) The hub's `assignedOrderTaker(table_id)` reads the table's zone through an injected `zoneOfTable(table_id)` reader from the branch config holder (always current after a config apply) (AD-25). (f) Reasons: an unknown zone or table id → `reason: 'not_found'`; an entry for a branch outside the person's `branch_ids` → `'wrong_branch'`; `field` stays `'assignments'`; `already_assigned`'s `staff_id` is the current holder (AD-26). (g) Statement counts: `GET /v1/admin/staff` 6 → **7**; hub `StaffDirectory.load` 10 → **11** (AD-27). (h) A person who has left holds no assignments: a PATCH on a left person ignores sent `assignments` (as the leaving PATCH does), and the holder check counts active staff only (AD-29). (i) `assignedOrderTaker` counts only people with an **`allowed`** `take-order` grant at this branch (not `requires_approval`) (AD-30). (j) An archived zone or table the person already holds at that branch may be re-sent and is kept; only a newly added archived id → `reason: 'archived'` (AD-31). (k) *Reversed by the owner 2026-11-09 (AD-32 (b)):* table archive and restore bump `tenants.directory_version` in the same transaction, exactly like zones (01a AD-28), because `loadDirectory` filters archived tables: the hub's table → assignee map follows within one poll, and a restored table gets its assignee back at once. Was: no bump. (l) §4.4 row 6's sync bound is now ≤ **34** with the directory (01a #187 "+2"). A unique-index conflict on `staff_assignments_one_person` answers `422 … already_assigned`, never 500.

### 3.3 Grants, scopes and the effective permission

> ⚠️ Changed by v1.23 (08 v1.4.5 S1b-1, S1b-4; owner R4): on a device the five inventory permissions come from the device's Inventory screen (05a v1.0.16 §3.6), not from the role; a person's denial still wins; admin sessions keep the role's grant. The roles editor shows them as "Given by the Inventory screen", without a control, and saves the stored grants unchanged; no auto-tick.
>
> ⚠️ Changed by 08d v1.0 (row B-1): the catalogue gains `receive-stock` (`ReceiveGoods`, `ReceiveTransfer`), `record-waste` (`RecordWaste`), `count-inventory` (`RecordCount`), `close-daily-sheet` (`CloseDailySheet`, corrections, recount / reversal on a sheeted day, the daily-sheet report) and `reverse-inventory-entry` (`ReverseInventoryEntry`; the handler narrows it to the actor's own entry unless the actor holds `close-daily-sheet`, 08 Part D S19) — group `menu_stock`, scope `branch` only; all five are allowed-only (a `requires_approval` grant → `422`, as 04 B-2). Roles editor: "Undo own entries" (`reverse-inventory-entry`) sits under the three recording keys and is ticked together with the first of them; the owner may untick it. Defaults: Owner and Manager (none is in `MANAGER_EXCLUDED`); running tenants get them from `0020_inventory_receiving.sql` by `default_key` (0015 pattern).

Grant on a role, per permission: `grant_type ∈ allowed, requires_approval` (absent = `not_granted`, as today), `approver_role_ids` (non-empty iff `requires_approval`, active roles of the tenant, may include the role itself), `scope`.

**Scopes each permission accepts (`PERMISSION_SCOPES` in `@pos/domain`, B2)** (confirmed by the owner, Q11):

| Permission | Scopes | Who enforces |
|---|---|---|
| `take-order-anywhere` | `branch`, `my_floors` | 02 |
| `hand-over-unpaid` (⚠️ Changed by v1.12 owner review (B-5, OR-7)) | `branch` | 02b (§3.7a request answer right; allowed-only; listed-only, 05a) |
| `force-release-table-lock` | `branch`, `my_floors` | 02 |
| `take-order` | `branch`, `my_floors`, `own_tables` | 02a, 02b (⚠️ Changed by 02a v1.0, B-1; 02b v1.0, B-4) |
| `clean-table` | `branch` | 02a (⚠️ Changed by 02a v1.0, B-1) |
| `approve-void` | `branch`, `my_team` | 04 |
| `void-item`, `move-item-to-stock` | `branch` | 04; `move-item-to-stock` is **allowed-only** (no `requires_approval`, §3.3 below) ⚠️ Changed by 04 (row B-2) |
| `manage-stock` | `branch`, `my_stations` | 01a stock page (B20, §4.4) |
| `manage-stations` | `branch`, `my_stations` (through `stationsOf(staff, 'run_station')`) | 03a `SetStationCapacity`, `SetStationPause` (⚠️ Changed by 03a v1.0, B-1, B-4) |
| `mark-served` | `branch`, `own_tables`, `my_floors` | 02 (⚠️ Changed by 03a v1.0, B-2) |
| `boost-order`, `mark-item-returned` | `branch`, `own_tables`, `my_floors` | 02b (⚠️ Changed by 02b v1.0, B-4) |
| `set-line-weight` | `branch` | 02b (⚠️ Changed by 02b v1.0, B-1) |
| `manage-zone-stock` | `branch`, `my_zones` | 02b (⚠️ Changed by 02b v1.0, B-2, B-3) |
| `view-customer-contact` | `branch`, `my_floors`, `own_tables` | 02b (⚠️ Changed by 02b v1.0, B-5) |
| `run-pass` | `branch` | 03b (⚠️ Changed by 03b v1.0.1, B-1: group `kitchen`; label `perm.run-pass`) |
| `take-payment` | `branch`, `my_floors`, `own_tables` | 05 (⚠️ Changed by 05 (row B-1): group `bills`; the other ten new `bills` permissions of row B-1 take `branch` only, through the "every other permission" row) |
| every other permission | `branch` | — |

`own_tables` = the seatings whose holder (02a) is the person: tables they opened or took over, never after a handover or a force move (02a T8). Offered by `mark-served`. ⚠️ Changed by 02b v1.0 (B-3, B-4): also offered by `take-order`, `boost-order`, `mark-item-returned`, `view-customer-contact`; for an order with no table, `own_tables` and `my_floors` mean the orders the person placed (`placed_by`). **`my_zones`** = the zones assigned at the branch to the person or to their lead (`lead_staff_id`), from 02a's B-2 data; used by `manage-zone-stock`. ⚠️ Changed by 02a v1.0 (B-3): was "`own_tables` is defined in the enum and offered by no permission in v0.3: today 'tables they open' is what a person without `take-order-anywhere` gets (D5). …"

**Effective permission (00 M10, extended by B2 and B10):**

```
resolve(staff, permission):
  denied        → { grant: 'denied' }
  winning type  = allowed if any role grants allowed, else requires_approval if any, else not_granted
  approver_role_ids = sorted union over the roles granting requires_approval   (only when the winner is requires_approval)
  scope         = the widest scope among the roles granting the winning type
                  order: branch > my_floors = my_team = my_stations = my_zones > own_tables   (⚠️ Changed by 02b v1.0, B-3: my_zones)
                  (two different middle scopes cannot occur on one permission, §3.3 table)
  → { grant, approver_role_ids?, scope }        (scope absent for denied and not_granted)
```

A role that grants `requires_approval` with a wider scope than another role's `allowed` does not widen the `allowed` grant (test 12).

**Allowed-only permissions** ⚠️ Changed by 04 (row B-2; G-19): `ALLOWED_ONLY_PERMISSIONS = ['move-item-to-stock']` (`@pos/domain/src/permissions.ts`) ⚠️ Changed by 05 (row B-1): `ALLOWED_ONLY_PERMISSIONS` += `take-payment`, `manage-own-shift`, `close-shift-for-others`, `skip-blind-count`, `close-business-day`, `open-cash-drawer`, `manage-fiscal-settings` ⚠️ Changed by v1.12 owner review (B-5, OR-7): `ALLOWED_ONLY_PERMISSIONS` += `hand-over-unpaid` (⚠️ Changed by v1.12 hostile run 2 (R2-M-3)); the approvable permissions of the `bills` group are `apply-discount`, `remove-service-charge`, `reopen-bill`, `remove-comp`, `close-without-buyer-id`, `record-petty-cash`; `apply-refund` stays, unused in the pilot. Such a permission is granted `allowed` or not at all: a grant with `requires_approval` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }` on role create / edit (§6.6, §6.7), checked **first** in `checkGrants` (before the `approver_role_ids` ⇔ `requires_approval` check), so the field is the same whether or not approvers were sent. Why: `move-item-to-stock` is the right to choose the `moved` disposition of a void, never a way past `void-item`'s approval (04 V4, owner OQ-A). `resolve` is unchanged; on the hub 04 rule 7 accepts only `allowed`, so a stray `requires_approval` reads as not granted. Scope facts are not part of `resolve`; the hub exposes them separately (§4.2).

**Answering a `requires_approval` request (v1.4, 01d B-4):** who may answer is 01d §3.3 rule 6 (G1-23): the answerer holds a role in the requester's `approver_role_ids` read at answer time, and, for a permission with a `range_permission` (voids: `approve-void`), its scope must cover the requester.

> ⚠️ Changed by 01d v1.0 (B-4). See 01d §4.5 C-01b.

### 3.4 Admin guards (B7)

Both guards run inside the transaction, after the tenant row lock (B11). Each is computed once before the write and once after it, with one SQL statement per computation (a join of `staff`, `staff_branches`, `staff_roles`, `role_permissions` and `staff_permission_denials`, evaluating §3.3 for `access-hub-admin` and `manage-devices` in SQL):

- **Qualifying admin (review 1 M4):** active, `pin_hash IS NOT NULL`, assigned to the branch, effective `access-hub-admin` = `allowed` **and** effective `manage-devices` = `allowed`. A stock counter who holds `access-hub-admin` only for the stock page (D-3) is not one.
- **Own-admin guard (checked first):** `O_before` / `O_after` = the branches where the staff row in the acting owner's `owner_users.staff_id` is a qualifying admin. `O_before \ O_after` not empty → roll back, `409 OWN_ADMIN_ACCESS { branch_ids }`. **When `owner_users.staff_id` is null (fail safe):** any staff member who is a qualifying admin at a branch before the write and not after it → roll back, `409 OWN_ADMIN_ACCESS { branch_ids, reason: 'owner_not_linked' }`. The fix is `link-owner-staff` (§6.15a).
- **Last-admin guard:** `A_before` / `A_after` = the tenant's branches with at least one qualifying admin. `A_before \ A_after` not empty → roll back, `409 LAST_ADMIN_REQUIRED { branch_ids }`. Branches that had no admin before (a new branch, a new tenant before PINs) are not blocked.

Writes that run both guards: staff PATCH (roles, branches, denials, `is_active`) and role PATCH (grants, archive). *As built, v1.1 (AD-18):* the role PATCH runs them on every write that is not a no-op; a rename or idle edit cannot change the result. Staff create, PIN set and responsibility writes never remove an admin, so they run neither guard.

### 3.5 Reports to and the team tree (E6-TEAM, B1, B15)

- Stored per `(branch_id, staff_id) → lead_staff_id`.
- Loop check at write time: walk from the new lead upward at that branch (≤ number of active staff at the branch); reaching the person → `422 CONFIG_REFERENCE_INVALID { field: 'reports_to.N.lead_staff_id', reason: 'loop' }`.
- A lead must be active and work at that branch (`reason: 'not_at_branch'`).
- Leaving (`is_active: false`): B15 re-parents direct reports; their rows change to the leaver's lead at that branch (or are deleted when the leaver had none). The leaver's own row is deleted.
- A person removed from a branch: their row at that branch is deleted, and their reports there move up the same way (B15).
- A reporting line grants nothing (R5). The hub gives later modules `leadOf(staff)` and `teamOf(staff)` (direct reports only; 01d decides whether to walk further).
- People without a PIN (B3, e.g. cooks, B17) are not in the hub directory, so the hub's `teamOf` lists only members with a PIN. The **cloud team tree** (§6.12) lists everyone, with `has_pin`.

### 3.6 Responsibilities (S38, B4)

- One kind in v0.3: `count_stock` (Q4 of the design). Per branch, per station: a list of staff and a list of roles. Who counts which station at the pilot is setup data. **Both ways the owner assigns counting are covered (owner answer Q7):** a specific person (the station's `staff_ids`), or whoever handles that station (a role in the station's `role_ids`, e.g. a "Grill cook" role: every holder of it at that branch counts that station). Assignment by today's duty or shift is deferred (§12.4).
- A person's stations at a branch = stations where they are listed, or one of their roles is listed.
- Stations must be the branch's (`reason: 'wrong_branch'`) and active (`reason: 'archived'`); staff must work at the branch (`reason: 'not_at_branch'`); roles must be active (`reason: 'role_archived'`); all `422 CONFIG_REFERENCE_INVALID`. *As built, v1.1 (AD-19):* an unknown station or role id → `reason: 'not_found'`; an unknown or foreign staff id → `reason: 'not_at_branch'`; repeated ids inside `staff_ids` or `role_ids` are dropped (README C1); two entries naming one station → `field: 'responsibilities.N.station_id'` with no `reason` (README C3; a divergence from C6, which refuses at the schema), except that the no-op runs first: when the entries merge to the stored set (the repeat adds nobody, e.g. `[{S,[A]},{S,[]}]` over a stored S = {A}) the PUT answers the no-op `200`. Repeats are dropped inside one entry only, so the same person in both entries does not merge to the stored set and is refused (test `[01b §6.8, AD-19]`).
- Archiving a role, or a person leaving or being removed from the branch, removes their entries in the same transaction. An **archived station keeps its rows** (restoring it brings them back); `loadDirectory` and the GET leave out archived stations, so 01a's station archive is not touched and keeps its lock order (01a S8, B11).
- ⚠️ Changed by 03a v1.0 (B-4): a second kind, **`run_station`**, is assigned per station in the same way (staff or roles). `manage-stations` with scope `my_stations` resolves through `stationsOf(staff, 'run_station')`, as `manage-stock` does through `count_stock`. `StaffDirectory.stationsOf`'s `responsibility` parameter widens to `'count_stock' | 'run_station'` (`apps/hub/src/auth/staff-directory.ts:289`). The directory carries the rows in the existing `responsibilities` table (no new statement).
- On the hub: `manage-stock` with scope `my_stations` limits the stock page rows and the stock item commands to the person's stations (B20, §4.4). The person still opens the page through 00's admin sign-in, so their role also needs `access-hub-admin` (§12.3 D-3).

### 3.7 Owner password and lockout notice

| Rule | Value |
|---|---|
| New password | 10–200 characters [ASSUMPTION: developer default for the minimum, not an owner question], no other rule; must differ from the current one (`422 PASSWORD_UNCHANGED`) |
| Wrong current password | counts toward the 00 M64/M73 account lock (10 in 15 min) and the per-IP limit; a locked account answers `401 PASSWORD_INVALID` without checking (equal timing, M73) |
| On success | new hash written only if the stored hash is still the one verified (review 1 m11); `credential_version` + 1 and `password_changed_at = now` (audit and display only) in the same `UPDATE`, under the owner row lock; every refresh token of the user revoked; a fresh token pair carrying the new `credential_version` returned to the caller. Every other access token and refresh token stops working at once, including one issued by a login or refresh that held the owner row while the change waited (review 2 N1): it carries the old version |
| `must_change_password` | set by `reset-owner-password`; read from `owner_users` by the JWT guard on every owner request (no token claim for it, review 1 M1); every `/v1/admin/*` route answers `403 PASSWORD_CHANGE_REQUIRED` while set; `change-password`, `refresh` and `logout` stay open; cleared by a successful change |
| Temporary password | set by `reset-owner-password` with `temp_password_expires_at = now + 86 400 000` (24 h, review 1 M3). Login with it after that instant: the hash is verified as usual (equal timing); a match counts as a failure (account counter and per-IP) and answers `401 LOGIN_INVALID`; the owner calls support again. Cleared (null) by a successful change |
| Lock notice | when a login or change-password failure sets `login_locked_until`, the same `UPDATE` sets `lock_notice_at = now`. The next successful login **or rotating refresh** (review 1 m1) returns `lockout_notice { locked_at, failed_count: 10 }` and clears it in the same transaction (shown once); a refresh inside the 30 s grace window (M49) writes nothing and returns `null` |

### 3.8 Role names carry no behaviour (R5, D-8)

**No code may branch on a role's name.** What a person may do comes only from grants, denials, scopes and responsibilities; a role's name is a label for people. Lookups go by `role_id`, or by `default_key` (B17) when a seed or migration needs a default role. The only source files that contain default role names are:
- `apps/cloud/src/modules/staff-roles/default-roles.ts` (the default role data, with each role's `default_key`);
- `apps/cloud/src/db/migrations/0003_manage_stock_backfill.sql`: **merged before this rule existed** (01a S18); it selects `WHERE r.name IN ('Owner', 'Manager')` and is not edited (F §6.8);
- `apps/cloud/src/db/migrations/0005_staff_roles.sql`: the one-time `default_key` backfill (§5.1), the last migration that identifies an existing default role by name.
- ⚠️ Changed by run 3 (R3-m-3): §5.1c `NNNN_takeaway_role_grants.sql` may compare active display names to choose a collision-free label for the new Pass role. It uses `default_key` for role identity and grant targets.

`seed-tenant` looks roles up by `default_key`. Test 55 has the exact scope (§10.9a).

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| Foundation | §6 standards, envelopes, catalogue rule; D46 schema versioning |
| 00 cloud | tenant guard, repositories, `loadDirectory` (changed, §4.3), `owner-credentials`, JWT plugin, argon2 (`@node-rs/argon2` 2.2.2, M8 parameters), `SystemContext` CLIs, login and refresh services |
| 00 hub | `applyStaffDirectory`, `StaffDirectory`, `GET /queries/session`, `GET /queries/staff-roster`, M38 phone revoke, §3.5 PIN checks |
| 01a cloud | `withIdempotency`, `writeConfigAudit`, `bumpConfigVersion`, `coversEveryBranch`, common write script, `GET /v1/sync/config`, `GET /v1/admin/branches` |
| 01a hub | `SetPrecookedStock`, `AddPrecookedStock`, `SetItemAvailability`, `GET /admin/queries/stock` (scope hook, §4.4) |
| 01a client | owner shell, `PinPad`, `StaffTiles`, `ulid.ts`, i18n, `BlockedDialog`, cloud client |

### 4.2 Exposes (later modules may rely only on these)

| Export | Shape | Used by |
|---|---|---|
| `PERMISSION_CATALOGUE` (`@pos/domain`, browser-safe) | `[{ key, group, scopes }]`, group ∈ `orders, kitchen, bills, menu_stock, people, reports`; labels are client strings `perm.<key>`. *As built, v1.1 (AD-2):* grouped by where the action happens in the restaurant: orders = `void-item`, `take-order-anywhere`, `boost-order`, `approve-void`, `force-release-table-lock`; kitchen = `move-item-to-stock`, `mark-item-returned`, `reprint-ticket`; bills = `apply-discount`, `apply-refund`, `apply-comp`, `reopen-bill` (⚠️ Changed by 05 (row B-1): plus `take-payment`, `manage-own-shift`, `close-shift-for-others`, `skip-blind-count`, `record-petty-cash`, `remove-service-charge`, `close-business-day`, `open-cash-drawer`, `remove-comp`, `close-without-buyer-id`, `manage-fiscal-settings`); menu_stock = `edit-menu`, `manage-stock`; people = `manage-roles`, `manage-staff`, `manage-devices`, `access-hub-admin`; reports = `view-reports`, `view-audit-log`. A later module appends its permission to the group where its action happens ⚠️ Changed by 08d v1.0 (row B-1): five inventory keys in `menu_stock` (§3.3) ⚠️ Changed by v1.12 owner review (B-5, OR-7): `hand-over-unpaid` in `orders` (⚠️ Changed by v1.12 hostile run 2 (R2-M-3)) | 01b UI; later modules append rows |
| `PERMISSION_SCOPES`, `Scope` | §3.3 table as data | 02, 04 |
| `ALLOWED_ONLY_PERMISSIONS` (`@pos/domain`, browser-safe) | `readonly ['move-item-to-stock']` (§3.3) ⚠️ Changed by 04 (row B-2); ⚠️ Changed by 05 (row B-1): also `take-payment`, `manage-own-shift`, `close-shift-for-others`, `skip-blind-count`, `close-business-day`, `open-cash-drawer`, `manage-fiscal-settings` ⚠️ Changed by 08d v1.0 (row B-1): also `receive-stock`, `record-waste`, `count-inventory`, `close-daily-sheet`, `reverse-inventory-entry` ⚠️ Changed by v1.12 owner review (B-5, OR-7): also `hand-over-unpaid` (⚠️ Changed by v1.12 hostile run 2 (R2-M-3)). `LISTED_ONLY_PERMISSIONS` (which also gains `hand-over-unpaid`) is 05a's export (05a v1.0.7 row L-1), not 01b's | cloud `checkGrants`, roles editor, 04 |
| Hub `StaffDirectory.resolve` | adds `scope` and `approver_role_ids[]` (§3.3) | 02, 04, 01a stock |
| Hub `StaffDirectory.floorsOf(staffId)`, `leadOf(staffId)`, `teamOf(staffId)`, `stationsOf(staffId, responsibility)`, `responsibilityHolders(stationId, responsibility)` | ids for this hub's branch | 01d, 02, 04, 01a stock |
| Hub `StaffDirectory.assignedOrderTaker(table_id) → staff_id \| null` (in memory; table assignment, else zone assignment, else none; only `take-order` holders) — ⚠️ Changed by 02a v1.0 (B-2) | 02a §3.6 |
| Hub `StaffDirectory.zonesOf(staffId) → zone_id[]` (in memory, like `stationsOf`: the zones assigned to the person **∪ those assigned to their lead** at this hub's branch, B-3; no assignment or a leaver → empty) — ⚠️ Changed by 02b v1.0 (B-3); export line added by 02p task 0 (02p M-3), no rule change | 02b (`manage-zone-stock` scope `my_zones`) |
| Hub `StaffDirectory.teamOf(staffId, { includeNoPin: true })`, `noPinStaff()` | v1.4 (01d B-3): the team including people in `no_pin_staff` (by `lead_staff_id`); the `no_pin_staff` list `{ staff_id, display_name, lead_staff_id }[]` | 01d targets |
| `GET /queries/session` | `permissions[p] = { grant, approver_role_ids?, scope? }` (additive `scope`) | clients |
| `GET /queries/staff-roster` | adds `responsibilities: string[]` per person (e.g. `['count_stock']`) | 01a stock sign-in (01a Q11), 02 |
| `StaffDirectoryApplied` v2 | `skipped.kind` adds `'lead'`, `'responsibility'` (B18) | 06 |
| Cloud tables | `staff_leads`, `staff_floors`, `responsibilities`, `branches.hub_last_seen_at`, `branches.hub_synced_at` (§5) | 07 (stats, R25) |
| `roles.default_key` | `owner \| manager \| cashier \| order_taker \| waiter \| cook \| pass \| null` (⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24)), unique per tenant when set (B17) | 02, 03b, 05 migrations that append default grants to running tenants |
| Cloud `GET /v1/admin/branches/:branch_id/team-tree` | §6.12 | 01d owner views, 07 |
| `config_audit` entities | `staff`, `role`, `responsibility`, `branch`, `owner_user` (§5) | 06 restore runbook (01a S42), 07 |
| Directory change rule | a directory shape change is **additive** (B18 a): every field an older hub reads is still sent with its old meaning, so the cloud can be released before the hubs and a hub whose upgrade fails keeps applying. Removing a field waits until every hub reads its replacement. ⚠️ Changed by run 3 (R3-M-2): for B-5, deploy the permission catalogue to pilot hubs before the grant backfill and follow §5.1c to recover any skipped grants. | 01d, 06 |
| `AlertRaised` v6 (01d pilot slice, 02b §6.12a) | ⚠️ Changed by run 3 reconcile (AlertRaised v6): **defined once in 01d v1.3.7 §5.4** (all three persisted permission fields, including the permission target arm); this row only says why 01b needs it. ⚠️ Changed by run 3 (R3-B-1): `hand-over-unpaid` widens the persisted request permission enum (D5, Foundation D46). Freeze the v1–v5 `request` permission enums at their pre-B-5 values. Register v6 with the widened enum and an identity v5→v6 upcaster before enabling `hand_over_unpaid`. The `holders` right stores the key in `request.base_permission`. Update the writer and readers to the v6 payload, add a v6 fixture and replay older events and the new request. | 01d, 02b, shared contracts |

> ⚠️ Changed by 02b v1.0 (B-1, B-2, B-5): `PERMISSION_CATALOGUE` adds `set-line-weight`, `manage-zone-stock`, `view-customer-contact` to group `orders`; `Scope` adds `my_zones` (B-3). See 02b §3.14.

> ⚠️ Changed by 01d v1.0 (B-3): `teamOf({ includeNoPin })` and `noPinStaff()`. See 01d §4.5 C-01b.
> ⚠️ Changed by 01d v1.1 (AD-33): `leadOf` is defined for `staff` entries; a no-PIN entry's lead is read through `noPinStaff()`. See 01d v1.1 §4.5 C-01b.

### 4.3 Changes to 00 (→ v1.5)

Each row is applied to `00_Hub_Platform_Access_Spec_v1.5.md` with a "Changed by 01b" marker at the target section. "Lands in" is the 01b build step (§11) that implements it.

| # | Target § | What changes | Why (01b ref) | Lands in |
|---|---|---|---|---|
| 1 | §5.2 `staff` | `pin_hash` NOT NULL → nullable; adds `pin_set_at`, `left_at` (CHECK `is_active = (left_at IS NULL)`), name length CHECK | B3, §3.2 | step 1 (cloud `0005`) |
| 2 | §5.2 `owner_users`, `owner_refresh_tokens` | `owner_users` adds `must_change_password`, `lock_notice_at`, `password_changed_at` (audit and display), `temp_password_expires_at` (M3), `credential_version INT NOT NULL DEFAULT 0` (review 2 N1), `staff_id` (nullable link to the owner's staff row); `owner_refresh_tokens` adds `credential_version INT NOT NULL DEFAULT 0` (N1) | B5, B7 | step 1 |
| 3 | §5.2 `roles`, `role_permissions` | `roles` adds `default_key` (unique per tenant when set, backfilled, M5), `archived_at`, idle (whole minutes, m10) and name CHECKs, active-name unique index; `role_permissions` adds `scope`; new `role_permission_approvers`; `approver_role_id` is **dual-written** with the first approver and its CHECK is kept (M7) | B2, B10, B13, B14, B17, B22 | step 1 |
| 4 | §5.1 hub | new hub migration `0005_directory_v2.sql` (§5.2 here): `role_permissions` rebuilt with `scope`, approvers in their own table, `staff.lead_staff_id`, `staff_floors`, `responsibilities`; `StaffDirectory.load` reads 9 fixed statements instead of 6 | B1, B2, B4, B10 | step 5 |
| 5 | §6.5 response `directory`; §4.2 `applyStaffDirectory` | directory shape v2 (§4.3.1 below), **additive** (M6): `approver_role_ids[]` and `scope` next to the kept `approver_role_id`, `lead_staff_id`, `floor_ids`, `responsibilities`; staff with no PIN not sent; the role set includes every approver role read from `role_permission_approvers` (m3); `loadDirectory` 5 → 8 statements | B3, B4, B10, B18 | steps 3–5 |
| 6 | §3.1 M10, §3.6 `resolve` | returns `scope`; approvers read from the list table (the union rule is unchanged) | B2, B10 | step 5 |
| 7 | §4.2 `StaffDirectory` | adds `floorsOf`, `leadOf`, `teamOf`, `stationsOf`, `responsibilityHolders` | B1, B2, B4 | step 5 |
| 8 | §4.2 `StaffDirectoryApplied`, §3.1 M52 | payload `schema_version 2`: `skipped.kind` adds `'lead'`, `'responsibility'`; identity upcaster v1 → v2; M52's skip list adds a lead or responsibility naming an absent person, drops an unknown approver id from a grant's list and skips a `requires_approval` grant left with none (m4) | B18 | step 5 |
| 9 | §6.19 `GET /queries/staff-roster` | staff rows add `responsibilities: string[]` (from memory; query count unchanged) | B4 | step 5 |
| 10 | §6.20 `GET /queries/session` | `permissions[p]` adds `scope` (absent for `denied` / `not_granted`) | B2 | step 5 |
| 11 | §6.22 `POST /v1/auth/login` (and the JWT the change and refresh issue) | success: `user.must_change_password`, `data.lockout_notice`, read and clear `lock_notice_at`; failure: the `UPDATE` that sets `login_locked_until` also sets `lock_notice_at`; a matching temporary password past `temp_password_expires_at` counts as a failure → `401 LOGIN_INVALID` (M3); the success transaction first takes the owner row `WHERE password_hash = $verified FOR NO KEY UPDATE` (review 2 N2), no row → `401 LOGIN_INVALID` (M2, login path); the JWT gains claim `cv` = `credential_version` read under that lock, and the refresh-token row stores it (review 2 N1). No `iat_ms`, no `pwc` | B5 (M73) | step 10 |
| 12 | §6.23 `POST /v1/auth/refresh` | lock order: token looked up unlocked, then `owner_users … FOR NO KEY UPDATE` (review 2 N2; reads `must_change_password`, `credential_version`, `lock_notice_at`), then the token row `FOR UPDATE`; a token whose `credential_version` ≠ the owner's → `401 REFRESH_TOKEN_INVALID`, nothing revoked (review 2 N1, §6.13 here); successor row and JWT carry the current `credential_version`; the rotating path returns and clears `lockout_notice`, the grace path returns `null` (m1); response `user.must_change_password` | B5 | step 10 |
| 13 | §3.1 M73 | "told out of band (requirement on 01/07)" is met by the notice on the next login or rotating refresh (§6.13 here) | B5 | step 10 |
| 14 | §3.1 M29, §6.26 | default roles Owner 60, Manager 60, Cashier 15, Order taker 15 (Q12), Waiter 5, Cook 5 (Order taker kept as its own role, D-12), each with its `default_key`; roles looked up by `default_key`; `owner_users.staff_id` set to the owner's staff row | B6, B7, B17 | step 11 |
| 15 | §6.33 endpoint count | note: `POST /v1/auth/change-password` is specified and counted in 01b (§6.16 here); 00 stays at 30 | B5 | — |
| 16 | §7.2 redaction | body fields `current_password`, `new_password` | B5 | step 10 |
| 17 | §7.10 folders | `modules/owner-auth/` also holds change-password (01b); `cli/reset-owner-password.ts`, `cli/link-owner-staff.ts` | B5, B7 | step 10 |
| 18 | §6.24a (new), JWT tenant guard | after the signature check, one statement `SELECT must_change_password, credential_version FROM owner_users WHERE tenant_id = $1 AND user_id = $2` (JWT `sub`): no row, or claim `cv` (missing = 0) ≠ `credential_version` → `401 JWT_INVALID` (review 2 N1); the read fails (connection, timeout, any database error) → `503 SERVICE_UNAVAILABLE`, never `401` (review 2 N9); `must_change_password` on a `/v1/admin/*` route → `403 PASSWORD_CHANGE_REQUIRED`. Applies to every `tenantScope: 'jwt'` route, including logout (M1) | B5 | step 10 |
| 19 | §3.1 M57, §6.27 `issue-registration-code` | a new branch gets only **qualifying admins** (B7: active, with a PIN, effective `access-hub-admin` **and** `manage-devices` both `allowed`; m6, D-14a), so stock counters are not assigned; two of them with the same display name (case-insensitive, trimmed, B12) → exit 1 listing the duplicated names, nothing written, never auto-renamed (D-14b); the CLI takes `tenants … FOR NO KEY UPDATE` first and bumps `tenants.directory_version` (B11); *As built, v1.1 (AD-4):* the reissue path (`--branch-id`) takes the same lock but bumps nothing, because it changes no directory data; a branch name already used in the tenant (case-insensitive) → exit 1, nothing written (m9 index) | B7, B11, B12, m6, m9, D-14 | step 9 |
| 20 | §5.2 cloud migrations runner (`apps/cloud/src/db/migrate.ts`; 00 M1) | before applying anything, a `schema_migrations` row whose `version` has no file in this build → refuse to start: throw `MigrationUnknownVersionError` "database has migration NNNN (<name>) that this build does not have: this build is older than the database; deploy the current build (rollback is not supported)" and exit non-zero, nothing applied. The hub runner already refuses (`user_version` above its files, `apps/hub/src/db/migrate.ts`) and is unchanged (review 2 N5, B22) | B22 | step 1 |

Unchanged in 00: M30 (station sessions), M11, M50, M51, M75, §3.5 (a person with no PIN answers `404 STAFF_NOT_FOUND`, not counted), every hub route except rows 9 and 10.

#### 4.3.1 Directory shape v2 (`packages/events/src/directory.ts`)

Additive over v1 (B18 a, review 1 M6): a hub on v1.4 code parses it and applies it with v1 semantics. Release order in §7.4.

```json
{
  "directory_version": 42,
  "staff": [{
    "staff_id": "01JC…", "display_name": "Bilal", "pin_hash": "$argon2id$v=19$m=19456,t=2,p=1$…",
    "role_ids": ["01JC…waiter"], "denied_permissions": [],
    "lead_staff_id": "01JC…hamza", "floor_ids": ["01JC…ground"], "assigned_zone_ids": ["01JC…ground-left"], "assigned_table_ids": []
    // ⚠️ Changed by 02a v1.0 (B-2): directory v3, additive: assigned_zone_ids, assigned_table_ids (sorted, B-rule 3)
  }],
  "roles": [{
    "role_id": "01JC…waiter", "name": "Waiter", "session_idle_ttl_ms": 300000,
    "permissions": [
      { "permission": "take-order-anywhere", "grant_type": "allowed", "approver_role_id": null, "approver_role_ids": [], "scope": "my_floors" },
      { "permission": "apply-discount", "grant_type": "requires_approval", "approver_role_id": "01JC…manager", "approver_role_ids": ["01JC…manager", "01JC…owner"], "scope": "branch" }
    ]
  }],
  "responsibilities": [{ "responsibility": "count_stock", "station_id": "01JC…grill", "staff_ids": ["01JC…usman"], "role_ids": [] }]
}
```

- `approver_role_ids` (B10) is new; `approver_role_id` is **kept** and equals `role_permissions.approver_role_id`, the first of the sorted list (null for `allowed`), so v1.4 hubs keep their single approver. `lead_staff_id`, `floor_ids`, `scope`, `responsibilities` new. The staff list is per branch, so `lead_staff_id` and `floor_ids` are that branch's.
- The `roles` list holds every role held by a person sent **and** every role named in `role_permission_approvers` by those roles' grants (review 1 m3), so an approver role nobody holds at this branch (e.g. Manager at a branch with no manager) is still sent and Cashier's `apply-discount` is not skipped.
- v2 hubs read `approver_role_ids` and ignore `approver_role_id`.
- Staff with `pin_hash IS NULL` are not sent (B3); a `lead_staff_id` or responsibility naming someone not sent is **skipped** on the hub (B18), so the reference reads as none.
- M50 (PIN change ends sessions) and M38 (removed owner's phone revoked) unchanged; a lead or floor change ends nothing.
- **v1.4 (01d B-1): `no_pin_staff: [{ staff_id, display_name, lead_staff_id }]`**, additive: every active staff member at the branch without a PIN; no roles, no permissions; never on rosters (01d G1-17, G1-17d). A `staff_id` is in exactly one of `staff` / `no_pin_staff`; setting a PIN moves the person in the same directory version. Older hubs ignore the key (B18 a). The cloud's `loadDirectory` reads it with one more statement (§4.4 row 6, B-5).

> ⚠️ Changed by 01d v1.0 (B-1). See 01d §4.5 C-01b.

### 4.4 Changes to 01a (→ v1.3)

Each row is applied to `01_Restaurant_Setup_Spec_v1.3.1.md` (renamed from v1.3 by the S50 a amendment) with a "Changed by 01b" marker at the target section.

| # | Target § | What changes | Why (01b ref) | Lands in |
|---|---|---|---|---|
| 1 | §6 shared failures, §6.0 | `403 PASSWORD_CHANGE_REQUIRED` on every JWT owner route while `must_change_password` is set, `401 JWT_INVALID` for a token issued before the owner's last password change or reset (credential version, review 2 N1), and `503 SERVICE_UNAVAILABLE` when the guard cannot read the owner row (never `401`, review 2 N9); both decided by 00's JWT guard (00 §6.24a, §4.3 row 18), which reads the owner row once per request; that statement belongs to the guard and is not counted in a route's statement count (as the branch-key lookup of §6.1 is not). 01a routes: `GET …/branches/:b/floors` (6.2), `POST …/floors` (6.3), `PATCH …/floors/:id` (6.4), `POST …/tables` (6.5), `PATCH …/tables/:id` (6.6), `GET /v1/admin/branches` (6.7b), `GET …/stations` (6.8), `POST …/stations` and `PATCH …/stations/:id` (6.9), `POST …/programs` and `PATCH …/programs/:id` (6.10), `GET /v1/admin/menu` (6.11), `POST` and `PATCH /v1/admin/tax-classes` (6.12), `POST` and `PATCH /v1/admin/categories` (6.13), `POST /v1/admin/menu-items` (6.14), `PATCH /v1/admin/menu-items/:id` (6.15), `PUT …/routes/:branch_id` (6.16): **19 routes**. `GET /v1/sync/config` (branch key) is not affected | B5 | step 10 |
| 2 | §3.1 S26, §5.2 `config_audit` | `entity` adds `staff`, `role`, `responsibility`, `branch`, `owner_user`; `action` adds `pin_set`, `left`, `returned`, `reports_to_reassigned`, `password_change`, `password_reset`; `actor_kind` values unchanged (`owner`, `cli`), and `cli` is also written by `reset-owner-password` and `link-owner-staff` (S26 named only `set-branch-settings`) | B21 | step 1 |
| 3 | §5.2 `branches` CHECKs and indexes, §6.7 CLI | `day_stale_after_hours` 1–48 (was 1–72), `day_min_gap_hours` 0–12 (was 0–24); existing rows clamped first (§5.1); `set-branch-settings` accepts the same ranges; name length 1–60 CHECK and unique index `branches_name` on `(tenant_id, lower(name))` (m9; no clamp, the migration aborts on a violation); new columns `hub_last_seen_at`, `hub_synced_at` | B16, B19, B22 | steps 1, 9 |
| 4 | §3.1 S8 lock order | adds: directory writes (01b) take `tenants … FOR NO KEY UPDATE` first, then their target rows in id order, and read reference rows (floors, stations, roles) without a lock; they take no explicit lock on `branches`. **Corrects** "config writes never lock `tenants`": config inserts into tables referencing `tenants` take the FK's `FOR KEY SHARE` on it, which does not conflict with `FOR NO KEY UPDATE`; the no-cycle argument is B11's (m5) | B11 | step 6 |
| 5 | §4.4 01b row, §12.5 | "session idle TTL defaults stored in restaurant settings" → **per role** (`roles.session_idle_ttl_ms`, 1–240 min, edited on the role). This **departs from the carried row** | B13 | step 7 |
| 6 | §6.1 `GET /v1/sync/config` | after the read transaction, one statement: on `304`, `UPDATE branches SET hub_last_seen_at = $now, hub_synced_at = $now WHERE tenant_id = $1 AND branch_id = $2`; on `200`, the same `UPDATE` setting `hub_last_seen_at` only (M6). The directory part is 00 v1.5's additive shape (8 statements). Queries: 2 (`304`), ≤ 17 (`200`). *Changed by 01c v1.1 (§4.5 B4, AD-16), recorded in v1.3:* `200` ≤ 26 with the directory (the 01c builder adds 9 statements; measured 26, at the bound); `304` unchanged. *Changed by 01d v1.0 (B-5, README R32 c):* `loadDirectory` gains one statement (active staff at the branch with `pin_hash IS NULL`, with their `lead_staff_id`): `200` with the directory **≤ 27**; directory-only ≤ 17 unchanged (measured 10 → 11); config-only ≤ 22 and `304` unchanged | B19, B10, B18 | steps 4, 9 |
| 7 | §6.7b `GET /v1/admin/branches` | rows add `hub_last_seen_at` and `hub_synced_at` (both nullable); the response adds `hub_stale_after_ms = 3 × CONFIG_POLL_INTERVAL_MS` (D-11); still 1 statement | B19 | step 9 |
| 8 | §6.7 | the owner endpoint `PATCH /v1/admin/branches/:branch_id/settings` and its `GET` exist (01b §6.10) | B16 | step 9 |
| 9 | §6.17 `SetPrecookedStock`, §6.17a `AddPrecookedStock`, §6.18 `SetItemAvailability` | with the session's `manage-stock` scope `my_stations`, an entry (or the item) not routed at this branch to one of `stationsOf(staff, 'count_stock')` → `403 PERMISSION_DENIED { permission: 'manage-stock', reason: 'outside_scope', item_ids }`, nothing written. Scope `branch` unchanged. *As built, v1.1 (AD-21):* the scope check runs after 01a's own checks (config present, day open, item found, stock-tracked), so `404` / `409` / `422` keep their 01a meaning (README C8); `item_ids` lists every in-config entry outside the person's stations, in request order; a holder with no stations changes nothing | B20 | step 8 |
| 10 | §6.19 `GET /admin/queries/stock` | with scope `my_stations`, `items_meta` and `items` hold only items routed to the person's stations; statement count unchanged | B20 | step 8 |
| 11 | §8.2 `/admin/stock` page | shows only the rows the query returns; no client-side filtering of scope | B20 | step 8 |
| 12 | §6.18a `OpenBusinessDay`, §6.18b `CloseBusinessDay` | need `manage-stock` with scope `branch`; under `my_stations` → `403 PERMISSION_DENIED { permission: 'manage-stock', reason: 'outside_scope', required_scope: 'branch' }`, no event (checked after the `manage-stock` step) | B20 (D-6) | step 8 |
| 13 | §6.19 response, §8.2 page | the stock query adds `manage_stock_scope: 'branch' \| 'my_stations'` (the session's, from memory; *As built, v1.1 (AD-23):* required, on every answer including `unchanged`; `my_stations` only when the resolved `manage-stock` grant has that scope, else `branch`); under `my_stations` the page hides **Start day**, **Close day** and the stale-day prompt, and a `409 BUSINESS_DAY_NOT_OPEN` shows "The day hasn't been started. Ask someone who can start the day." | B20 (D-6) | steps 8, 13 |
| 14 | §3.4 config poll | the 60 000 ms interval becomes the shared constant `CONFIG_POLL_INTERVAL_MS` exported from `packages/events/src/config.ts`; the hub poller imports it (value unchanged) and the cloud derives `hub_stale_after_ms` from it (row 7) | B19, D-11 | step 9 |
| 15 | §7.8 cloud release | adds the step "never redeploy a cloud build older than 01b once `0005_staff_roles.sql` is applied; undo a release by deploying a newer fixed build" (v1.4 builds cannot refuse by themselves; later builds do, 00 §5.2 runner, §4.3 row 20) | B22 (review 2 N5) | step 1 |
| 16 | §7.8 build | the owner entry reads the optional build value `VITE_SUPPORT_PHONE`; unset → support texts end "Call support." with no number (owner answer Q3, 01b §8) | §8 (Q3) | step 13 |

Unchanged in 01a: the snapshot (§4.3), every other route, every event, the common write script, the branch-config hub side.

> ⚠️ Changed by 01c v1.0 (B1): rows 9–11: for `SetPrecookedStock`, `AddPrecookedStock`, the stock query and the stock page, an entry is in scope when its **stock item** is counted at one of `stationsOf(staff, 'count_stock')` at this branch (`stock_item_branches.station_id`); entries and `item_ids` become `stock_item_ids` (01c §6.18, §6.19, §6.21). `SetItemAvailability` (row 9) keeps the item's route station. "Unchanged in 01a" above no longer holds for the snapshot and the stock events (01a v2.0). See 01c §4.5.

> ⚠️ Changed by 01d v1.1 (B-5 as built, task 11): row 6's `200` bound with the directory (≤ 27) is met as measured; no change. See 01d v1.1 §4.5 C-01b.
>
> ⚠️ Changed by 03a v1.0 (B-8, README R32 c): row 6's bounds become `200` with the directory **≤ 32** (was ≤ 27) and config-only **≤ 27** (was ≤ 22); directory-only ≤ 17 and `304` unchanged. Cause: 01a snapshot schema 3 (v2.1) adds 5 builder statements (points, alternates, carry times, engine settings, goes-with). The bound test is re-baselined with it.
>
> ⚠️ Changed by 08b v1.0 (B-x): row 6's `200` bound with the directory becomes **≤ 40** (01a v2.9 A-4).
>
> ⚠️ Changed by 05 (row A-1, R-32): row 6's `200` bound with the directory becomes **≤ 35** (was 34 as measured by the builds since B-8; this section last stated ≤ 32, and the measured values 33 and 34 that followed were not recorded here). Cause: 01a v2.7 R-32 — with the snapshot `billing` key the snapshot builder runs **23** fixed statements (was 22), **+1** on the `200` path; `tax_classes.fiscal_category` rides the existing tax-class statement. Measured by 05 task P0.9b (01a v2.7 §6.1 note). The bound is 01b's (README R32 b, as with 03a B-8); 01a says 01b records 35 at its next bump. This entry changes only that one bound; the `304`, directory-only and config-only numbers are not touched by it. The bound test is re-baselined with the build.

### 4.5 Requirements carried to other modules

Also listed in the README's "Requirements carried to other modules" table, so the receiving spec's gate check finds them.

| To | Requirement | From |
|---|---|---|
| 06 | **A rejected value never blocks the sync queue.** When 06 adds hub-to-cloud ingest (or any queued write to the cloud), a payload that fails a cloud CHECK or validation must be set aside (recorded, with the reason) so the items queued behind it keep syncing; decide then whether that needs a minimum client version, a server-side clamp with an audit row, or both. Not needed before 06: today no queue writes to the cloud (B22). | 01b B22, D-9 |
| 02, 03b, 05 | **Default grants reach running tenants by `default_key`, never by name** (`order_taker` and `waiter` for 02, `cook` for 03b, `cashier` for 05): append to `default-roles.ts` and, for seeded tenants, a migration `WHERE default_key = '<key>'` | 01b B17, §3.8 (review 1 M5) |
| 02 | **Order taker and Waiter are different jobs (D-12):** when 02 grants ordering permissions it decides them **separately per `default_key`** (`order_taker` takes orders; `waiter` serves) and must not assume the two roles are the same or give them the same grants by default. A person doing both holds both roles; 02 adds no mode or toggle for it | 01b B17, D-12 |
| 01d | **Cross-team requests (owner answer Q11):** when a person's own team is unavailable, they can send a task request (e.g. "serve table 5") to staff outside their team, such as others on the same floor. Example: an order taker's two waiters are busy, so they notify another order taker's waiters on the same floor. This is a request the receiver accepts, never a permission: it grants no authority over the other team (R5, E6-TEAM AC5) | 01b §3.3, §3.5 (Q11) |
| 01d, 06 | **Directory changes stay additive** (B18 a): old fields keep their meaning; removal only after every hub reads the replacement | 01b B18 (review 1 M6) |

---

## §5. Data model and migrations

### 5.1 Cloud — `0005_staff_roles.sql`

**Expand + contract, roll forward only** (F §6.8, overridden for the named steps by B22). Most steps expand (nullable or defaulted columns, new tables, a backfill). The **contract steps** are named below; they are safe because (1) the clamp runs first, in the same transaction, so no existing row can fail the tightened CHECKs; (2) there are no running tenants and dev data is re-seeded (B6), so the new CHECKs on names and idle times meet only seeded rows, and any violation aborts the whole migration with nothing applied; (3) the cloud rolls forward only once this migration is applied (B22, §7.4), so no app version older than 01b writes after it runs (an old `set-branch-settings` would be refused by the database, never silently stored). Name CHECKs and the unique branch-name index are not clamped: a violating row aborts the migration with nothing applied (test 89). Times `BIGINT` Unix ms. Tenant-level tables use `TenantLevelRepository` (M16); branch-level use `TenantScopedRepository`. Every index leads with `tenant_id`.

```sql
-- staff (B3, B12, §3.2)
ALTER TABLE staff ALTER COLUMN pin_hash DROP NOT NULL;                       -- contract for rollback (B22): v1.4 code cannot read a NULL. B3
ALTER TABLE staff ADD COLUMN pin_set_at BIGINT;                              -- expand. "Set on 12 Oct"
ALTER TABLE staff ADD COLUMN left_at BIGINT;                                 -- expand
ALTER TABLE staff ADD CONSTRAINT staff_left CHECK (is_active = (left_at IS NULL));            -- contract (new CHECK on existing rows; all active)
ALTER TABLE staff ADD CONSTRAINT staff_name_len CHECK (char_length(display_name) BETWEEN 1 AND 40);  -- contract
CREATE INDEX staff_active ON staff (tenant_id, is_active, display_name);    -- §6.1 list by status, ordered by name

-- names unique per branch among active staff (B12): checked in the write (§6.2 rule 4), not by index,
-- because uniqueness spans staff × staff_branches; the tenants row lock (B11) serialises the check.

-- owner link and password state (B5, B7)
ALTER TABLE owner_users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false;  -- expand
ALTER TABLE owner_users ADD COLUMN lock_notice_at BIGINT;                                -- expand
ALTER TABLE owner_users ADD COLUMN password_changed_at BIGINT;                           -- expand. JWT guard, refresh check (B5)
ALTER TABLE owner_users ADD COLUMN temp_password_expires_at BIGINT;                      -- expand. 24 h temporary password (B5)
ALTER TABLE owner_users ADD CONSTRAINT owner_users_temp_password
  CHECK (temp_password_expires_at IS NULL OR must_change_password);                     -- a temporary password is always a forced change
ALTER TABLE owner_users ADD COLUMN credential_version INT NOT NULL DEFAULT 0;            -- expand. B5 (review 2 N1): +1 on every change or reset
ALTER TABLE owner_refresh_tokens ADD COLUMN credential_version INT NOT NULL DEFAULT 0;   -- expand. N1: the owner's version when the token was issued
ALTER TABLE owner_users ADD COLUMN staff_id TEXT;                                        -- expand. B7 own-admin guard
ALTER TABLE owner_users ADD CONSTRAINT owner_users_staff
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, staff_id);
CREATE UNIQUE INDEX owner_users_staff_once ON owner_users (tenant_id, staff_id)
  WHERE staff_id IS NOT NULL;                                                         -- one owner login per staff row (§6.15a)

-- roles (B13, B14, B17)
ALTER TABLE roles ADD COLUMN default_key TEXT
  CHECK (default_key IN ('owner','manager','cashier','order_taker','waiter','cook'));       -- expand. B17: stable handle; is_default = (default_key IS NOT NULL)
CREATE UNIQUE INDEX roles_default_key ON roles (tenant_id, default_key)
  WHERE default_key IS NOT NULL;                                             -- one role per key per tenant; later default-grant migrations look up by it
-- one-time backfill (review 1 M5), the last role-name match allowed (§3.8): per tenant and name, the oldest
-- role (smallest ULID role_id). 'Order taker' gets 'order_taker' (D-12). Waiter and Cook do not exist
-- before 01b and are not created here (B6: re-seeded). No grant changes.
UPDATE roles r SET default_key = m.default_key
  FROM (SELECT DISTINCT ON (tenant_id, name) tenant_id, role_id,
               CASE name WHEN 'Owner' THEN 'owner' WHEN 'Manager' THEN 'manager' WHEN 'Cashier' THEN 'cashier'
                         WHEN 'Order taker' THEN 'order_taker' END AS default_key
          FROM roles WHERE name IN ('Owner','Manager','Cashier','Order taker')
         ORDER BY tenant_id, name, role_id) m
 WHERE r.tenant_id = m.tenant_id AND r.role_id = m.role_id;
-- review 2 N6: abort loudly if any tenant would lack one of the four keys every v1.4 seed created
-- (e.g. the owner renamed "Manager" before this release). Fixed by hand, then the migration is re-run.
DO $$
DECLARE missing TEXT;
BEGIN
  SELECT string_agg(t.tenant_id || ': ' || k.key, ', ' ORDER BY t.tenant_id, k.key) INTO missing
    FROM tenants t
   CROSS JOIN (VALUES ('owner'), ('manager'), ('cashier'), ('order_taker')) AS k(key)
   WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.default_key = k.key);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'default_key backfill incomplete (tenant: missing key): %', missing;
  END IF;
END $$;
ALTER TABLE roles ADD COLUMN archived_at BIGINT;                             -- expand
ALTER TABLE roles ADD CONSTRAINT roles_idle CHECK (session_idle_ttl_ms BETWEEN 60000 AND 14400000
                                                   AND session_idle_ttl_ms % 60000 = 0);  -- contract (whole minutes, m10)
ALTER TABLE roles ADD CONSTRAINT roles_name_len CHECK (char_length(name) BETWEEN 1 AND 40);          -- contract
CREATE UNIQUE INDEX roles_active_name ON roles (tenant_id, lower(name)) WHERE archived_at IS NULL;   -- CONFIG_NAME_TAKEN

-- grants (B2, B10): the approver list gets its own table. approver_role_id is dual-written with the first
-- approver (sorted) and its requires_approval ⇔ approver CHECK (role_permissions_check) is kept, so a
-- rolled-back v1.4 cloud still sends a valid approver (B22, review 1 M7). Dropped in a later release (§12.4).
ALTER TABLE role_permissions ADD COLUMN scope TEXT NOT NULL DEFAULT 'branch'
  CHECK (scope IN ('branch','own_tables','my_floors','my_team','my_stations'));          -- expand
-- ⚠️ Changed by 02b v1.0 (B-3): a later expand migration widens this CHECK with 'my_zones'.
CREATE TABLE role_permission_approvers (
  tenant_id TEXT NOT NULL, role_id TEXT NOT NULL, permission TEXT NOT NULL, approver_role_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, role_id, permission, approver_role_id),
  FOREIGN KEY (tenant_id, role_id, permission) REFERENCES role_permissions ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, approver_role_id) REFERENCES roles (tenant_id, role_id));
CREATE INDEX role_permission_approvers_approver
  ON role_permission_approvers (tenant_id, approver_role_id);                -- B14: "is this role an approver?"
INSERT INTO role_permission_approvers (tenant_id, role_id, permission, approver_role_id)
  SELECT tenant_id, role_id, permission, approver_role_id FROM role_permissions
   WHERE approver_role_id IS NOT NULL;                                        -- backfill (dev data only, B6)

-- teams (§3.5)
CREATE TABLE staff_leads (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, staff_id TEXT NOT NULL, lead_staff_id TEXT NOT NULL,
  CHECK (staff_id <> lead_staff_id),
  PRIMARY KEY (tenant_id, branch_id, staff_id),                              -- one lead per branch (Q18)
  FOREIGN KEY (tenant_id, branch_id, staff_id) REFERENCES staff_branches (tenant_id, branch_id, staff_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, branch_id, lead_staff_id) REFERENCES staff_branches (tenant_id, branch_id, staff_id));
CREATE INDEX staff_leads_lead ON staff_leads (tenant_id, branch_id, lead_staff_id);  -- B15 re-parent, loop walk

-- floors per person (B2)
CREATE TABLE staff_floors (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, staff_id TEXT NOT NULL, floor_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, staff_id, floor_id),
  FOREIGN KEY (tenant_id, branch_id, staff_id) REFERENCES staff_branches (tenant_id, branch_id, staff_id) ON DELETE CASCADE);

-- ⚠️ Changed by 02a v1.0 (B-2): order-taker assignments (02a §3.6). Migration NNNN_assignments.sql, next free number at build time.
CREATE TABLE staff_assignments (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, staff_id TEXT NOT NULL,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('zone','table')), subject_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, staff_id, subject_kind, subject_id),
  FOREIGN KEY (tenant_id, branch_id, staff_id) REFERENCES staff_branches (tenant_id, branch_id, staff_id) ON DELETE CASCADE);
CREATE UNIQUE INDEX staff_assignments_one_person ON staff_assignments (tenant_id, branch_id, subject_kind, subject_id);
  -- one person per zone and per table (rows of people who left are deleted with left_at)

-- responsibilities (§3.6)
CREATE TABLE responsibilities (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  responsibility TEXT NOT NULL CHECK (responsibility IN ('count_stock', 'run_station')),  -- ⚠️ Changed by 03a v1.0 (B-4): was ('count_stock'); widened by a forward migration on each side
  station_id TEXT NOT NULL,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('staff','role')),
  subject_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, responsibility, station_id, subject_kind, subject_id));
CREATE INDEX responsibilities_subject ON responsibilities (tenant_id, subject_kind, subject_id);  -- leaver / role archive cleanup

-- branches (B16, B19, §6.9)
ALTER TABLE branches ADD COLUMN hub_last_seen_at BIGINT;                     -- expand. B19: every poll
ALTER TABLE branches ADD COLUMN hub_synced_at BIGINT;                        -- expand. B19: last 304 poll (hub up to date)
ALTER TABLE branches ADD CONSTRAINT branches_name_len CHECK (char_length(name) BETWEEN 1 AND 60);   -- contract
CREATE UNIQUE INDEX branches_name ON branches (tenant_id, lower(name));     -- contract (m9): §6.9 rename, issue-registration-code
UPDATE branches SET day_stale_after_hours = LEAST(day_stale_after_hours, 48),
                    day_min_gap_hours = LEAST(day_min_gap_hours, 12);        -- contract: clamp, runs first
ALTER TABLE branches DROP CONSTRAINT branches_day_stale_after_hours_check;
ALTER TABLE branches ADD CONSTRAINT branches_day_stale CHECK (day_stale_after_hours BETWEEN 1 AND 48);  -- contract
ALTER TABLE branches DROP CONSTRAINT branches_day_min_gap_hours_check;
ALTER TABLE branches ADD CONSTRAINT branches_day_gap CHECK (day_min_gap_hours BETWEEN 0 AND 12);        -- contract
-- branches_day_settings (stale > gap, 01a S33) is kept. The clamp keeps it true: before it, stale > gap;
-- if stale > 48 it becomes 48 and gap ≤ 12 < 48; if only gap > 12 it becomes 12 and stale > old gap > 12.

-- audit (01a S26 table, new entities and actions, B21)
ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user'));                    -- expand (widens)
ALTER TABLE config_audit DROP CONSTRAINT config_audit_action_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_action_check CHECK (action IN (
  'create','update','archive','restore','route_set','route_removed',
  'pin_set','left','returned','reports_to_reassigned','password_change','password_reset'));  -- expand (widens)
```

Notes:
- Constraint names above follow PostgreSQL's generated names (`<table>_<column>_check` for a column CHECK, `<table>_check` for an unnamed table CHECK); build step 1 reads the real names from `0001`/`0002` first (§12.3 D-5).
- `role_permissions.approver_role_id` is dual-written: on every grant write it holds the first of the sorted `approver_role_ids` for `requires_approval`, null for `allowed` (the kept CHECK enforces it). `role_permission_approvers` is the source of truth; a later release drops the column (§12.4).
- `staff_leads` and `staff_floors` cascade from `staff_branches`, so removing a person from a branch removes their line and floors there (B15 re-parenting runs first, in the service). **A `branch_ids` change is applied as a diff** (review 1 m7): delete only the removed `staff_branches` rows and insert only the added ones; never delete-and-reinsert, which would cascade away the person's leads and floors at the branches they keep.
- The `staff_left` CHECK, the name CHECKs and `branches_name` are checked against existing rows by test 70 (no violation on seeded data) and test 89 (a violation aborts the migration, nothing applied).
- `pin_hash` never appears in `config_audit` `before`/`after` (§5.3 shapes exclude it).

> ⚠️ Changed by 01c v1.0 (B2): the `config_audit` entity and action CHECKs are widened again by 01c's `0006_menu_variants.sql`: entities add `variant_group`, `stock_item`, `stock_item_branch`, `modifier_group`, `deal`, `deal_branch`; actions add `branch_set`, `branch_removed` (01c §4.2). `0005` is merged and unchanged. See 01c §4.5.

### 5.1a Cloud — `0013_void_defaults_backfill.sql` ⚠️ Changed by 04 (row B-1; G-20)

One forward-only data migration for tenants seeded before 04 (precedent `0003_manage_stock_backfill.sql`; by `default_key`, never by name, §3.8). Steps 1–2 touch only roles with **`archived_at IS NULL`** — both the grantee role and the tenant's manager role (a migration bypasses `checkGrants`' archived-approver rule, G-20); a tenant whose manager role is archived gets no `void-item` grant.

1. Insert `role_permissions` rows for the roles with `default_key IN ('cashier', 'order_taker')`: `void-item` `requires_approval` with the dual-written `approver_role_id` = that tenant's active `default_key = 'manager'` role, and `move-item-to-stock` `allowed` with `approver_role_id = NULL` (the CHECK `(grant_type = 'requires_approval') = (approver_role_id IS NOT NULL)`, `0001_platform.sql:41`); `scope 'branch'`; `ON CONFLICT DO NOTHING RETURNING`.
2. Insert `role_permission_approvers` for exactly the returned `void-item` rows (approver = that manager role).
3. Turn any existing `move-item-to-stock` `requires_approval` grant into `allowed` with `approver_role_id = NULL` in the **same** `UPDATE`, and delete its `role_permission_approvers` rows (B-2).
4. Bump `tenants.directory_version` **once** per tenant that changed in steps 1–3.

Idempotent (a second run changes nothing and bumps nothing). Pilot tenants are pre-live, so it overrides no owner choice.

### 5.1b Cloud — `0015_billing_defaults_backfill.sql` ⚠️ Changed by 05 (row B-2)

One forward-only, **idempotent** data migration for tenants seeded before 05 (precedent `0013_void_defaults_backfill.sql`, §5.1a; by `default_key`, never by name, §3.8; active roles only, `archived_at IS NULL`, for the grantee and the approver role alike). It writes the §6.15 default grants of the new `bills` permissions: Owner, Manager (without `skip-blind-count` and `manage-fiscal-settings`), Cashier and Order taker, with `ON CONFLICT DO NOTHING` (`apply-discount` already exists on Cashier and is kept, `docs/plans/05-gaps.md` G-27), `role_permission_approvers` rows for the `requires_approval` grants (approver = that tenant's active `default_key = 'manager'` role) with the dual-written `approver_role_id`, and one `tenants.directory_version` bump per tenant that changed. A second run changes nothing and bumps nothing.

### 5.1c Cloud — `NNNN_takeaway_role_grants.sql` ⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24); ⚠️ Changed by v1.12 owner review (B-5, OR-7)

⚠️ Changed by run 3 (R3-M-1): the cloud runner requires contiguous versions (D6). `0020_cashier_mark_served.sql` and `0021_takeaway_menu.sql` have landed on `module-02b-tk` in that order, after `0019_recipes.sql`. `NNNN_takeaway_role_grants.sql` takes the next free contiguous cloud number on `module-02b-tk` when its PR merges (`0022` on the reviewed base), followed by `NNNN_point_order_types.sql` at its next free contiguous number. Preserve the filenames and checksums of landed files. The merge order is a numbering rule. The menu and role migrations have independent data writes. The `default_key` CHECK of `0005` is an unnamed column check, so Postgres names it `roles_default_key_check`; confirm the constraint name before writing the migration.

⚠️ Changed by v1.12 hostile run 2 (R2-M-1): the B-4 and B-5 data writes are **one** statement, so each changed tenant's `directory_version` rises **exactly once** for the file. ⚠️ Changed by v1.12 hostile run 2 (R2-m-5): a guard runs first.

```sql
-- 01b v1.12 B-4 (owner review OR-2, owner correction 2026-11-24; 03b v1.0.16 §3.4): a new default role "Pass" for the
-- dedicated person who runs the Pass point. ⚠️ Changed by run 3 (R3-m-2): the Pass insert preserves all existing grants.
-- Only B-5 adds grants to existing roles (Owner and Manager). Cook keeps run-pass + reprint-ticket.
-- 01b v1.12 B-5 (owner review OR-7, 02b v1.0.25 §3.7a): Owner and Manager may approve handing over an unpaid order.
ALTER TABLE roles DROP CONSTRAINT roles_default_key_check;
ALTER TABLE roles ADD CONSTRAINT roles_default_key_check
  CHECK (default_key IN ('owner','manager','cashier','order_taker','waiter','cook','pass'));

-- Guard (0005 N6 pattern): a tenant with no Pass role whose active roles already use both "Pass" and "Pass point"
-- (roles_active_name, case-insensitive) is fixed by hand, then the migration is re-run.
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(t.tenant_id, ', ' ORDER BY t.tenant_id) INTO bad
    FROM tenants t
   WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.default_key = 'pass')
     AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.archived_at IS NULL AND lower(r.name) = 'pass')
     AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.archived_at IS NULL AND lower(r.name) = 'pass point');
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'takeaway_role_grants: tenants % have active roles named both "Pass" and "Pass point"; rename one by hand, then re-run', bad;
  END IF;
END $$;

-- One Pass role per tenant that has none (roles_default_key keeps it unique). A tenant that already has an active role
-- named "Pass" gets the name "Pass point" instead (the guard above makes that name free).
-- role_id: an opaque string (named departure, R2-m-4): ULIDs are minted by app code and SQL has none.
WITH new_roles AS (
  INSERT INTO roles (tenant_id, role_id, name, session_idle_ttl_ms, default_key)
  SELECT t.tenant_id, gen_random_uuid()::text,
         CASE WHEN EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.archived_at IS NULL
                                                   AND lower(r.name) = 'pass')
              THEN 'Pass point' ELSE 'Pass' END,
         300000, 'pass'
    FROM tenants t
   WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.tenant_id AND r.default_key = 'pass')
  RETURNING tenant_id, role_id),
pass_grants AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT n.tenant_id, n.role_id, p.permission, 'allowed', NULL, 'branch'
    FROM new_roles n CROSS JOIN (VALUES ('run-pass'), ('mark-served'), ('reprint-ticket')) AS p(permission)
  RETURNING tenant_id),
hou_grants AS (
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, 'hand-over-unpaid', 'allowed', NULL, 'branch'
    FROM roles
   WHERE default_key IN ('owner', 'manager') AND archived_at IS NULL
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id)
UPDATE tenants SET directory_version = directory_version + 1
 WHERE tenant_id IN (SELECT tenant_id FROM pass_grants UNION SELECT tenant_id FROM hou_grants);
```

The data-modifying CTEs all run against the same snapshot (Postgres; `0015` uses the same shape), so `hou_grants` never sees the new Pass role, which takes no `hand-over-unpaid` anyway. The `UPDATE` touches each tenant at most once (an `IN` over the union), whether it gained the Pass role, the Owner / Manager rows or both; a tenant that already has both gains nothing and is not bumped.

The role has no staff; the owner assigns the Pass person to it in the owner app. Columns not listed (`archived_at`, the other `0005` columns) take their defaults; the build checks `roles`' NOT NULL columns against `0005` / later migrations and fills any without a default exactly as `seed-tenant` does for Cook.

**`role_id` (named departure, ⚠️ Changed by v1.12 hostile run 2 (R2-m-4)).** Every other `role_id` is a ULID minted by app code (`seed-tenant.ts` `ulidGen`, the role `POST`); SQL has no ULID function, so this file uses `gen_random_uuid()::text`. Role ids are opaque everywhere (`z.string()` / `z.string().min(1)` in `packages/events/src/directory.ts` and `admin/staff.ts`; no code parses or orders them by time), so the only effect is where a UUID falls in the `role_id` tie-break of `ORDER BY lower(name), role_id` and in the `ORDER BY role_id FOR UPDATE` lock order, neither of which needs creation order.

**Hub rollout.** ⚠️ Changed by run 3 (R3-M-2): deploy the new permission catalogue to hubs that will use OR-7 before they receive the backfill directory. An older hub can discard `hand-over-unpaid` as `unknown permission` while storing the new `directory_version` (`apply-directory.ts`, B18), so updating only the binary leaves the grant absent at that same version. If this happened, after the affected hubs are upgraded bump the affected tenant’s directory version in a separate recovery operation. Confirm that the hubs apply the newer directory and a Manager on a listed device resolves the grant before enabling OR-7. The migration itself still bumps each changed tenant once.

**Owner-app rollout.** ⚠️ Changed by run 3 (R3-M-3): publish the updated owner bundle before the grant backfill. Require a full application reload of open role editors onto the new bundle before resuming role-grant edits. Adding the grant changes the Owner and Manager role versions (B23), so writes using the earlier version receive `409 CONFIG_STALE`. Across this release the stale banner must reload the application so the editor gets both the new bundle and fresh roles. A refetch in the old bundle can pick up the new version while silently omitting the new grant from a replacement list. An editor that receives a grant it cannot round-trip must block grant replacement and prompt for a full reload.

### 5.2 Hub — `0005_directory_v2.sql`

Forward-only; `role_permissions` uses the table-rebuild pattern (F §6.8: the runner sets `PRAGMA foreign_keys = OFF` before the transaction and runs `PRAGMA foreign_key_check` before commit). All these tables are a cache replaced whole by `applyStaffDirectory` (00 §5.1), so the copy only keeps the hub working until the first v2 apply.

```sql
CREATE TABLE role_permissions_v2 (
  role_id    TEXT NOT NULL REFERENCES roles(role_id),
  permission TEXT NOT NULL,
  grant_type TEXT NOT NULL CHECK (grant_type IN ('allowed','requires_approval')),
  scope      TEXT NOT NULL DEFAULT 'branch'
             CHECK (scope IN ('branch','own_tables','my_floors','my_team','my_stations')),  -- ⚠️ Changed by 02b v1.0 (B-3): + 'my_zones' (expand migration)
  PRIMARY KEY (role_id, permission));
INSERT INTO role_permissions_v2 (role_id, permission, grant_type)
  SELECT role_id, permission, grant_type FROM role_permissions;
CREATE TABLE role_permission_approvers (
  role_id TEXT NOT NULL, permission TEXT NOT NULL,
  approver_role_id TEXT NOT NULL REFERENCES roles(role_id),
  PRIMARY KEY (role_id, permission, approver_role_id),
  FOREIGN KEY (role_id, permission) REFERENCES role_permissions_v2(role_id, permission));
INSERT INTO role_permission_approvers (role_id, permission, approver_role_id)
  SELECT role_id, permission, approver_role_id FROM role_permissions WHERE approver_role_id IS NOT NULL;
DROP TABLE role_permissions;
ALTER TABLE role_permissions_v2 RENAME TO role_permissions;   -- also renames the approvers' foreign-key target

ALTER TABLE staff ADD COLUMN lead_staff_id TEXT;               -- no FK: a skipped lead reads as none (B18)
CREATE TABLE staff_floors (
  staff_id TEXT NOT NULL REFERENCES staff(staff_id), floor_id TEXT NOT NULL,
  PRIMARY KEY (staff_id, floor_id));
-- ⚠️ Changed by 02a v1.0 (B-2): hub copy of the assignments (directory v3).
CREATE TABLE staff_assignments (
  staff_id TEXT NOT NULL REFERENCES staff(staff_id),
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('zone','table')), subject_id TEXT NOT NULL,
  PRIMARY KEY (subject_kind, subject_id));
CREATE TABLE responsibilities (
  responsibility TEXT NOT NULL CHECK (responsibility IN ('count_stock', 'run_station')),  -- ⚠️ Changed by 03a v1.0 (B-4): was ('count_stock'); widened by a forward migration on each side
  station_id     TEXT NOT NULL,
  subject_kind   TEXT NOT NULL CHECK (subject_kind IN ('staff','role')),
  subject_id     TEXT NOT NULL,
  PRIMARY KEY (responsibility, station_id, subject_kind, subject_id));
```

`StaffDirectory.load` reads 9 fixed statements (staff, roles, role_permissions, role_permission_approvers, staff_roles, staff_permission_denials, staff_floors, responsibilities, staff_directory_meta) — **10 from v1.4** with `no_pin_staff` (01d B-1: hub cache table `no_pin_staff (staff_id PRIMARY KEY, display_name, lead_staff_id)` with index `no_pin_staff_lead`, created in 01d's `0006_alerts.sql`, replaced whole by `applyStaffDirectory`); still read whole at boot and after apply, so no secondary indexes (00 §5.1). `applyStaffDirectory` deletes children before parents (approvers, floors, responsibilities, then the 00 order). The hub reads `approver_role_ids` from the wire and ignores the kept `approver_role_id` (B18 a). The first line of the file is `-- migrate:foreign-keys-off`, which makes the hub runner (`apps/hub/src/db/migrate.ts`) turn foreign keys off for the rebuild and run `foreign_key_check` before commit.

> ⚠️ Changed by 01d v1.0 (B-1): hub cache `no_pin_staff`; 10 statements. See 01d §4.5 C-01b.

### 5.3 Wire shapes (Zod in `packages/events/src/admin/staff.ts`, 01a D5)

```ts
StaffWire = { staff_id, display_name, role_ids: string[], branch_ids: string[],
              denied_permissions: Permission[], has_pin: boolean, pin_set_at: number | null,
              is_active: boolean, left_at: number | null,
              reports_to: { branch_id, lead_staff_id }[], floors: { branch_id, floor_ids: string[] }[],
              assignments: { branch_id, zone_ids: string[], table_ids: string[] }[],   // ⚠️ Changed by 02a v1.0 (B-2)
              version: string }                                      // B23; not in audit rows
RoleWire  = { role_id, name, is_default: boolean,                     // default_key IS NOT NULL (B17)
              archived_at: number | null, idle_minutes: number,
              staff_count: number,                                   // active staff, read only; not hashed
              grants: { permission, grant_type: 'allowed' | 'requires_approval',
                        approver_role_ids: string[], scope: Scope }[],
              version: string }                                      // B23; not in audit rows
ResponsibilityWire = { responsibility: 'count_stock' | 'run_station', station_id,  // ⚠️ Changed by 03a v1.0 (B-4)
                        staff_ids: string[], role_ids: string[] }
BranchWire = { branch_id, name, status, hub_last_seen_at: number | null, hub_synced_at: number | null,
               tax_enabled, day_stale_after_hours, day_min_gap_hours }
// version: B23, rules below.
TeamNode   = { staff_id, display_name, has_pin: boolean, role_ids: string[], members: TeamNode[] }
```

**Version inputs and canonicalisation (B23, review 2 N4).** One module, `apps/cloud/src/modules/staff-roles/versions.ts`, builds every wire (`toStaffWire`, `toRoleWire`, `toResponsibilitySet`) and every version (`staffVersion`, `roleVersion`, `responsibilitySetVersion`). `GET`s, in-transaction compares and write responses all call it; no other code builds a wire or a version.

| Entity | Version input (exactly these keys) |
|---|---|
| Staff | `staff_id`, `display_name`, `role_ids`, `branch_ids`, `denied_permissions`, `reports_to`, `floors`, `is_active` |
| Role | `role_id`, `name`, `idle_minutes`, `archived` (boolean, `archived_at IS NOT NULL`), `grants` (each `{ permission, grant_type, approver_role_ids, scope }`) |
| Responsibility set | `branch_id`, `responsibilities` (the branch's `ResponsibilityWire[]` for **active** stations only) |

1. **Hash:** `version = sha256hex(canonicalJson(input))` with `@pos/domain/hash` (01a S27), lowercase hex.
2. **Keys:** `canonicalJson` sorts object keys; the input has exactly the keys above, no more.
3. **Arrays are sorted by the builder** (and returned in the same order on the wire), by JavaScript string comparison (`a < b`, UTF-16 code units, no locale): `role_ids`, `branch_ids`, `denied_permissions`, `approver_role_ids`, `floor_ids`, and a responsibility's `staff_ids` and `role_ids` by value; `reports_to` and `floors` by `branch_id`; `grants` by `permission`; `responsibilities` by `station_id`, then `responsibility`. An array is never left in database order.
4. **Null and absence:** every key is always present. A nullable value is `null`, never `undefined` and never omitted; an empty list is `[]`. (`canonicalJson` throws on `undefined`, so a missing value fails in tests instead of hashing differently.)
5. **Numbers:** every `INT`/`BIGINT` column is converted with `Number()` in the repository, before any builder sees it (`pg` returns `BIGINT` as a string). `idle_minutes = session_idle_ttl_ms / 60000`, an integer by the `roles_idle` CHECK. Booleans stay booleans.
6. **Strings** are hashed as stored (`display_name` and `name` are trimmed at write time, §6.2, §6.6).

---

## §6. Endpoints

All under `/v1`, JWT, tenant guard (with 00 §6.24a's owner-row read, B5), owner account. Shared failures, not repeated: `400 VALIDATION_FAILED`, `401 JWT_INVALID` (including a token issued before the last password change or reset), `403 PASSWORD_CHANGE_REQUIRED` (§3.7; every route except §6.11), `403 PERMISSION_DENIED { reason: 'tenant_wide_write' }` (every write, B8), `422 IDEMPOTENCY_KEY_MISMATCH` (creating `POST`s). Statement counts below exclude the guard's read.

**Directory write script** (staff, roles, responsibilities): validate (Zod) → `BEGIN` → [creating `POST`: idempotency key first, 01a S7] → `SELECT … FROM tenants WHERE tenant_id = $1 FOR NO KEY UPDATE` (B11) → read the owner's `allowed_branch_ids` and `staff_id` from `owner_users`; the owner must cover every branch of the tenant (`coversEveryBranch`), else `403 tenant_wide_write` (B8, B7) → load and lock the target row(s) `FOR UPDATE` in id order (`404` if absent) → [`PATCH` / `PUT`: build the stored wire; `expected_version` ≠ its `version` → `409 CONFIG_STALE`, B23] → [guards: before, §3.4] → rule checks (§3.2–§3.6, on the **merged** row; reference rows read without a lock, B11) → write → [guards: after] → `writeConfigAudit` (one row per changed entity; `before`/`after` in wire shape without `pin_hash`, `version`, `staff_count`; *As built, v1.1 (AD-15):* a cascade that changes a branch's active responsibility set writes one `responsibility` / `update` row with that `branch_id`, `before`/`after` = the active set in GET wire shape; a branch that lost only rows at archived stations gets no row) → `UPDATE tenants SET directory_version = directory_version + 1` → [store response on key] → `COMMIT` → respond → [prune keys]. A no-op (merged state equals stored) writes nothing and answers `200` with the stored entity (01a S26 v1.0.2 rule); the version check runs first, so a stale no-op is still `409`. **Every directory write response** (review 2 N4) carries its target with the new `version` and `changed_versions: { staff: { staff_id, version }[], roles: { role_id, version }[], responsibilities: { branch_id, version }[] }`, listing every **other** covered record whose version the write changed by cascade (a B15 move, a role archive removing the role from its holders, responsibility entries deleted with a leaver, a removed branch or an archived role); each list is `[]` when none. The client replaces the version it holds for each listed record, so its own previous action never makes its next save stale.

### Batch 1 — staff and PINs

#### 6.1 `GET /v1/admin/staff`

| | |
|---|---|
| Query | `status=active|left` (default `active`), `branch_id?` (people working at that branch). *As built, v1.1 (AD-11-sup):* a `branch_id` outside the owner's allowed branches (foreign, unknown or not allowed) → `404 BRANCH_NOT_FOUND { branch_id }`, checked with `assertBranchAllowed` before any statement (README C2) |
| Who sees whom | every staff member of the tenant (one owner, who covers every branch, B8) |
| Script | read-only; **6 statements**: staff (filtered by status and, with `branch_id`, by a join on `staff_branches`; ordered `lower(display_name)`, `staff_id`), `staff_branches`, `staff_roles`, `staff_permission_denials`, `staff_leads`, `staff_floors`, the last five `WHERE tenant_id = $1 AND staff_id = ANY($2)`; each person's `version` is computed in memory (B23) |
| Size | bounded (a 3-branch restaurant; design size 500 staff [ASSUMPTION: developer sizing]), no pagination; search `q` is client-side |
| Response | `200 { data: { staff: StaffWire[] } }` |
| Errors | `404 BRANCH_NOT_FOUND` (v1.1, AD-11-sup) |

#### 6.2 `POST /v1/admin/staff` (Idempotency-Key)

| | |
|---|---|
| Input | `{ display_name: string(1–40, trimmed), role_ids: string[] (≥1), branch_ids: string[] (≥1), denied_permissions?: Permission[], reports_to?: { branch_id, lead_staff_id }[], floors?: { branch_id, floor_ids }[] }` |
| Input (⚠️ 02a v1.0, B-2) | adds `assignments?: { branch_id, zone_ids: string[], table_ids: string[] }[]` (sets, C1; one entry per branch), checked by §3.2 rule 7; the PATCH replaces a branch's entry as a whole |
| Script | directory write script. Rules: (1) every `branch_ids` entry is a branch of the tenant, else `404 BRANCH_NOT_FOUND`; (2) roles per §3.2 rule 2; (3) `reports_to` / `floors` per §3.2 rules 5–6; (4) name unique among active staff at each of `branch_ids` (B12) → `409 STAFF_NAME_TAKEN { display_name, branch_id }` (first clash by branch id); (5) insert `staff` (`pin_hash NULL`), `staff_branches`, `staff_roles`, denials, leads, floors; audit `staff` / `create`. No guard (adds only). The person is not in any directory yet (B3), but the version bump is harmless and keeps one rule |
| Response | `200 { data: { staff: StaffWire, changed_versions } }` (`StaffWire.version` is the new version; `changed_versions` lists are empty) |
| Errors | `403 PERMISSION_DENIED`, `404 BRANCH_NOT_FOUND`, `409 STAFF_NAME_TAKEN`, `422 CONFIG_REFERENCE_INVALID` |

#### 6.3 `PUT /v1/admin/staff/:staff_id/pin`

| | |
|---|---|
| Input | `{ pin: /^\d{4,6}$/ }` |
| Script | hash first, outside the transaction (argon2id, M8 parameters; the cloud's argon2 runs on the libuv pool, 1 concurrent hash per request is fine at pilot scale); then directory write script (no `expected_version`: a PIN is set, never edited from a copy): person active (else `404 STAFF_NOT_FOUND`); set `pin_hash`, `pin_set_at`; audit `staff` / `pin_set` (`before`/`after` = `{ has_pin, pin_set_at }` only). No guard (§3.4). The PIN is not part of the staff version input (B23), so the version is unchanged; the response still returns it. Not a no-op even for the same PIN (a new salt): the hub ends sessions (M50), which is what a reset means |
| Idempotency | a retry hashes again and ends sessions again; harmless, no key needed |
| Response | `200 { data: { staff: StaffWire, changed_versions } }` (review 2 N4: the full person with `pin_set_at` and the current `version`, built by `toStaffWire`; `changed_versions` empty) |
| Never logged | `pin`, `pin_hash` (request body redacted in the logger, §7.2) |
| Errors | `404 STAFF_NOT_FOUND`, `403 PERMISSION_DENIED` |

#### 6.4 `PATCH /v1/admin/staff/:staff_id`

| | |
|---|---|
| Input | `expected_version: string` (required, B23) and any of `display_name`, `role_ids`, `branch_ids`, `denied_permissions`, `reports_to`, `floors` (each whole), `is_active` |
| Script | directory write script; stale `expected_version` → `409 CONFIG_STALE { entity: 'staff', id }`; rules as §6.2 on the merged row (§3.2 rule 1); *As built, v1.1 (AD-14; D-16 closed):* the §6.2 rules run on the **sent** fields; unsent fields are trusted, because they passed when written and stay valid (B15 moves the reports of a lead who leaves or is removed from a branch, a role archive deletes its `staff_roles` rows, and a floor archived later keeps its rows, §3.2 rule 6), except these merged-row rules: an active merged row whose roles are all archived → `field: 'role_ids'`, `reason: 'role_archived'`; B12 (name unique at each branch) re-runs when the name changes or a branch is added, as well as on `is_active: true`; stored leads and floors at a removed branch drop out of the merged row; a merged row equal to the stored one is the no-op, decided after the version compare and before any rule; `branch_ids` applied as a diff (§5.1 notes); removed branches: B15 re-parent at that branch, delete the person's leads, floors and staff responsibilities there; `is_active: false`: **if any `owner_users.staff_id` points at this row → `409 STAFF_LINKED_TO_OWNER { staff_id }`, nothing written** (review 2 N3; checked before the guards, with a clear message: "This profile is linked to the owner login and can't be marked as left."); else set `left_at`, B15 at every branch, delete staff responsibilities, audit `left` (*As built, v1.1 (AD-15):* a `reports_to` sent on the PATCH that marks the person as left is ignored, because the leaver's lead rows are deleted, §3.5); `is_active: true`: clear `left_at`, re-check B12, audit `returned`; each B15 move writes `staff` / `reports_to_reassigned` for the moved person; guards (§3.4). *As built, v1.1 (AD-15):* the person gets one audit row: `left` or `returned` when `is_active` changes, else `update`, also when other fields change in the same PATCH; each `reports_to_reassigned` row carries the branch of its move |
| Response | `200 { data: { staff: StaffWire, moved_reports: { staff_id, branch_id, lead_staff_id \| null }[], changed_versions } }` (moved people's new versions are in `changed_versions.staff`) |
| Errors | `404 STAFF_NOT_FOUND`, `403 PERMISSION_DENIED`, `409 CONFIG_STALE`, `409 STAFF_LINKED_TO_OWNER`, `409 STAFF_NAME_TAKEN`, `409 OWN_ADMIN_ACCESS`, `409 LAST_ADMIN_REQUIRED`, `422 CONFIG_REFERENCE_INVALID` |
| Concurrency | the tenant row lock serialises every directory write of the tenant (B11): the guards and the name check see committed state; `expected_version` refuses an edit made from a stale copy (B23) |

### Batch 2 — roles

#### 6.5 `GET /v1/admin/roles`

`?archived=false|true` (default false); *As built, v1.1 (AD-13):* ordered by `lower(name)`, `role_id` (README C3). **4 statements**: roles, `role_permissions`, `role_permission_approvers`, one `COUNT … GROUP BY role_id` over active staff; each role's `version` computed in memory (B23). Bounded (no pagination). `200 { data: { roles: RoleWire[] } }`. (`can_edit_roles` is removed: the one owner covers every branch, B8.)

#### 6.6 `POST /v1/admin/roles` (Idempotency-Key)

| | |
|---|---|
| Input | `{ name: string(1–40), idle_minutes: int(1–240), grants: Grant[] }`; `Grant = { permission, grant_type, approver_role_ids, scope? = 'branch' }` |
| Script | directory write script (B8 check included); rules: permission in catalogue, one grant per permission, **an allowed-only permission (§3.3) only with `allowed`** → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }`, checked first in `checkGrants` ⚠️ Changed by 04 (row B-2; G-19), `approver_role_ids` non-empty iff `requires_approval` (*As built, v1.1 (AD-13):* these two answer `422 CONFIG_REFERENCE_INVALID` with `field` `grants.N.permission` / `grants.N.approver_role_ids` and no `reason`, README C3; repeated approver ids are dropped, C1), approvers active roles of the tenant (`reason: 'not_found'` / `'role_archived'`; may include itself, resolved after insert), scope allowed (§3.3); ⚠️ Changed by 05 (row B-1): a role granting `close-shift-for-others` without `manage-own-shift` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.permission' }`, because the shift commands' registry permission is `manage-own-shift`; unique active name → `409 CONFIG_NAME_TAKEN { entity: 'role', name }`; insert role (`default_key` null), grants (with `approver_role_id` = first sorted approver, §5.1), approvers; audit `role` / `create` |
| Response | `200 { data: { role: RoleWire, changed_versions } }` (lists empty) |
| Errors | `403 PERMISSION_DENIED`, `409 CONFIG_NAME_TAKEN`, `422 CONFIG_REFERENCE_INVALID` |

#### 6.7 `PATCH /v1/admin/roles/:role_id`

| | |
|---|---|
| Input | `expected_version: string` (required, B23) and any of `name`, `idle_minutes`, `grants` (whole list, replaces), `archived: boolean` |
| Script | directory write script (B8 check included); stale `expected_version` → `409 CONFIG_STALE { entity: 'role', id }`; rules as §6.6; `default_key` is never changed by this route (a renamed default role keeps its key, B17); `archived: true` per B14: refuse with `409 CONFIG_IN_USE { entity: 'role', id, used_by: { entity: 'staff' \| 'role', ids } }` if any active staff would have no role left, or another active role lists it as approver (*As built, v1.1 (AD-18):* `staff` is checked first, so it wins when both apply; a role listed only as its own approver does not block); else delete its `staff_roles` rows and role responsibilities, set `archived_at`; `archived: false` clears it (name uniqueness re-checked); guards (§3.4); audit `role` / `update` or `archive` / `restore` with grants in `before`/`after` (E6 AC5); *As built, v1.1 (AD-18):* `archive` / `restore` when `archived` changes, else `update`; an archive also writes one `staff` / `update` row per former holder (`role_ids` with and without the role), as the directory write script's one-row-per-entity rule says |
| Response | `200 { data: { role: RoleWire, changed_versions } }` (an archive lists its former holders in `changed_versions.staff` and the branches whose responsibility set lost the role in `changed_versions.responsibilities`) |
| Errors | `404 ROLE_NOT_FOUND`, `403 PERMISSION_DENIED`, `409 CONFIG_STALE`, `409 CONFIG_NAME_TAKEN`, `409 CONFIG_IN_USE`, `409 OWN_ADMIN_ACCESS`, `409 LAST_ADMIN_REQUIRED`, `422 CONFIG_REFERENCE_INVALID` |
| Note | the inline idle edit on the Roles list (S08) sends `{ expected_version, idle_minutes }` |

### Batch 3 — branches, responsibilities, team tree

#### 6.8 `GET` / `PUT /v1/admin/branches/:branch_id/responsibilities`

| | |
|---|---|
| GET | *As built, v1.1 (AD-19):* the path branch is checked against the owner's allowed branches without a statement (`assertBranchAllowed`, `404 BRANCH_NOT_FOUND`); the PUT reads it inside the transaction. 1 statement (rows of the branch joined to its **active** stations; archived stations' rows left out); `200 { data: { responsibilities: ResponsibilityWire[], version: string } }` built by `toResponsibilitySet` (stations with nobody are absent; the page shows them from the stations list; `version` per B23) |
| PUT input | `{ expected_version: string, responsibilities: ResponsibilityWire[] }`, the whole set for the branch (≤ one entry per station; *As built, v1.1 (AD-19):* a second entry for one station → `422 CONFIG_REFERENCE_INVALID { field: 'responsibilities.N.station_id' }`, no `reason`, checked after the no-op compare, so entries that merge to the stored set answer the no-op `200`, §3.6) |
| PUT script | directory write script; branch of the tenant (`404 BRANCH_NOT_FOUND`); after the tenant lock (B11 serialises it; no row lock needed), the stored set is read with **the GET's statement** (active stations only) and compared with `expected_version` → stale → `409 CONFIG_STALE { entity: 'responsibility', id: branch_id }`; rules §3.6 (every entry names an active station of the branch); **replace only the rows of the branch's active stations** (`DELETE … WHERE tenant_id = $1 AND branch_id = $2 AND station_id IN (<active stations of the branch>)`, then insert); rows of archived stations are never read for the compare and never deleted, so restoring a station brings its rows back (§3.6) and an archived station can never make the set permanently stale (review 2 N4); one audit row `responsibility` / `update` with the active set `before`/`after`; no-op rule applies |
| PUT response | `200 { data: { responsibilities: ResponsibilityWire[], version: string, changed_versions } }` (the stored active set and its new version, built as the GET; `changed_versions` lists empty) |
| Errors | `404 BRANCH_NOT_FOUND`, `409 CONFIG_STALE`, `422 CONFIG_REFERENCE_INVALID` |

#### 6.9 `PATCH /v1/admin/branches/:branch_id`

| | |
|---|---|
| Input | `{ name: string(1–60, trimmed) }` |
| Script | **its own script** (neither 01a's common write script, which always ends with `bumpConfigVersion`, nor the directory one; review 1 m9): `BEGIN` → B8 check → `SELECT … FROM branches WHERE tenant_id = $1 AND branch_id = $2 FOR UPDATE` (`404 BRANCH_NOT_FOUND`) → no-op rule → `UPDATE branches SET name` → a unique violation on `branches_name` (`(tenant_id, lower(name))`, §5.1) → `409 CONFIG_NAME_TAKEN { entity: 'branch', name }` → audit `branch` / `update` (*As built, v1.1 (AD-22):* `before`/`after` = `{ name }`; a change of letter case only is a rename, not a no-op) → `COMMIT`. No version bump (the hub shows its provisioned name, §12.4). Two concurrent renames to one name: the index lets one commit and the other gets `409` |
| Response | `200 { data: { branch: BranchWire } }` |
| Errors | `403 PERMISSION_DENIED`, `404 BRANCH_NOT_FOUND`, `409 CONFIG_NAME_TAKEN { entity: 'branch', name }` |

#### 6.10 `GET` / `PATCH /v1/admin/branches/:branch_id/settings`

> ⚠️ Changed by 08c v1.1 (row B-1): `comp_reason_chip_kinds: z.array(z.enum(COMP_CATEGORIES))`; three PATCH shapes — chips + kinds as sent (lengths match), chips alone (stored row read: unchanged labels keep their kinds, new labels `'other'`), kinds alone (length checked against the stored chips); mismatch → `400 VALIDATION_FAILED` path `comp_reason_chip_kinds`. The generic settings PATCH (`staff-roles/repository.ts:807`) follows the same rules. **This section's PATCH statement line gains + 1.**


> ⚠️ Changed by 08d v1.0 (row B-2): the engine settings of the PATCH input and of `BranchEngineSettings` / `BRANCH_ENGINE_SETTING_KEYS` (`packages/events/src/admin/staff.ts`) gain `inventory_variance_pct_bp` (int 1–10 000, hub default 300) and `inventory_variance_value_minor` (int 0–100 000 000, hub default 50 000), stored in 01a's `branch_engine_settings` (01a v2.10 A-1); the bump and no-op rules are unchanged.

> ⚠️ Changed by 01a v2.11 (B-1): the engine settings of the PATCH input, `BranchEngineSettings` and `BRANCH_ENGINE_SETTING_KEYS` also gain **`rush_open_orders`** (`z.number().int().min(5).max(100)`, default 15; else `400 VALIDATION_FAILED` with `issues[0].path = 'rush_open_orders'`; `null` refused) and **`takeaway_slip_on_send`** (`z.boolean()`, default true; else `400 VALIDATION_FAILED` with `issues[0].path = 'takeaway_slip_on_send'`), stored in 01a's `branch_engine_settings` (01a v2.11 §5.2c). The `GET` and `GET /v1/admin/branches` (`BranchWire` spreads the keys) return them. Written in the same transaction and the same `branch_settings` / `update` audit row as the other engine settings (`before` / `after` carry them), `config_version` + 1 for this branch; a PATCH that changes nothing writes nothing (S26). Delivered as optional snapshot `engine_settings` keys (01a v2.11 §4.3). No statement added: the fields ride the existing settings row, its read and its update. ⚠️ Changed by 01a v2.11 (B-1; 02b v1.0.25 TK-8): the **branch** fields of the PATCH input (beside `day_stale_after_hours`, not the engine settings) and `BranchWire` also gain **`business_day_end_local_ms`** (`z.number().int().min(0).max(86_399_999)`, default 14 400 000 = 04:00; else `400 VALIDATION_FAILED` with `issues[0].path = 'business_day_end_local_ms'`; `null` refused), stored on 01a's `branches` (01a v2.11 BD-1), in the `BranchSettings` version input (`staff-roles/versions.ts`), the same transaction and audit row; it has no merged-row rule with `day_stale_after_hours` / `day_min_gap_hours` (01a §3.3). **Settings version at the release (m-12):** the version input is every settings key, so the release changes every branch's settings `version`; an owner tab open across the deploy gets `409 CONFIG_STALE` on its next save and the 01b v1.3 stale banner (reload, no data loss).

| | |
|---|---|
| GET | branch of the tenant (`404 BRANCH_NOT_FOUND`); 1 statement; `200 { data: { branch: BranchWire } }` |
| PATCH input | `{ tax_enabled?, day_stale_after_hours?: int(1–48), day_min_gap_hours?: int(0–12), …engine settings? }`, at least one (⚠️ Changed by 02b v1.0: the engine settings include 01a v2.3's `queue_auto_send_max_ms`, `zone_undo_ms`, `slow_item_threshold_ms`, `served_estimate_ms`, `comp_reason_chips`) (⚠️ Changed by 03a v1.0, B-6: the `branch_engine_settings` fields of 01a v2.1 A-12, each optional, same ranges and defaults; the row lives in 01a's table and is written in the same transaction, with the same one audit row; `expected_version` as B23; the `GET` returns them with the branch); merged row must keep `day_stale_after_hours > day_min_gap_hours` (`400 VALIDATION_FAILED`, issue on `day_min_gap_hours`) |
| PATCH script | 01a common write script plus the B8 check: lock the branch row, update, audit `branch_settings` / `update` (`actor_kind 'owner'`), `bumpConfigVersion` for this branch (01a §6.7, S34); no-op rule applies |
| Response | `200 { data: { branch: BranchWire } }` |
| Errors | `403 PERMISSION_DENIED`, `404 BRANCH_NOT_FOUND` |

> *As built, 02p task 9 (owner ruling 2026-11-08, 01a AD-20):* `served_estimate_ms` is not part of the owner settings wire yet: the `PATCH` does not accept it (alone → `400 VALIDATION_FAILED`; beside other fields it is dropped, like any unknown key) and the `GET` does not return it; it stays null and is delivered as null in snapshot V4 until 03b gives it a range. `comp_reason_chips` refuses case-insensitive duplicates (AD-19).

> ⚠️ Changed by 03b v1.0.1 (B-2): the settings `PATCH` takes `served_estimate_ms` (60 000–1 800 000 or `null` = off), `ready_window_ms` (15 000–300 000) and `kds_offline_ms` (10 000–300 000), and `GET` returns them (`packages/events/src/admin/staff.ts` `BranchEngineSettings`); the AD-20 read-only rule above ends with 03b.
>
> ⚠️ Changed by 03b v1.0.46 (row B-3): and `dish_late_pct` (110–400), `pass_vibrate`, `pass_sound` (booleans).

> ⚠️ Changed by 01a v2.7.4 MD-2 (01b v1.10.2, owner 2026-11-23, STAB-7 review M-9): the settings `PATCH` also takes **`max_delay_default_ms`** (an integer 60 000–7 200 000, or `null` = no limit; else `422 VALIDATION_FAILED { field: 'max_delay_default_ms' }`, as 01a MD-4's item field; review M-7) and the `GET` returns it; `BranchEngineSettings` and `BRANCH_ENGINE_SETTING_KEYS` list it, so the audit `before` / `after` and the settings version include it. An explicit `null` is stored and returned as `null`, never replaced by the 300 000 default (01a MD-5, review M-8). Written in the same transaction and audit row as the other engine settings; a PATCH that changes nothing writes nothing (S26). Test 115. ⚠️ Changed by 01a v2.7.5 (01b v1.10.3, owner 2026-11-23, re-review F-1, F-2): the range is **60 000–1 800 000**, and a value out of range (or not an integer) is **`400 VALIDATION_FAILED { field: 'max_delay_default_ms' }`**, like this `PATCH`'s other range errors (test 46) and the foundation §6.2 status. Was (v1.10.2): "an integer 60 000–7 200 000 … else `422 VALIDATION_FAILED`".

#### 6.11 `POST /v1/auth/change-password` (JWT; not idempotent by key)

| | |
|---|---|
| Input | `{ current_password: string(1–200), new_password: string(10–200) }` |
| Script | (0) Per-IP limit, as 00 §6.22 step 1 (M64) → `429 IP_LOCKED_OUT`. (1) `new_password === current_password` → `422 PASSWORD_UNCHANGED` (before any hash work). (2) Read the user (`TenantLevelRepository`, JWT `sub`), including `password_hash`. (3) Locked (`login_locked_until > now`) → dummy verify, **count the IP failure**, `401 PASSWORD_INVALID`, account counter unchanged (M73, as 00 §6.22 step 4). (4) Verify argon2id against the hash read in (2); mismatch → the login counter `UPDATE … RETURNING` (sets `lock_notice_at` with the lock, §3.7), **count the IP failure**, `401 PASSWORD_INVALID` (as 00 §6.22 step 5). (5) Match → one transaction: **(a) `SELECT credential_version FROM owner_users WHERE tenant_id = $1 AND user_id = $2 AND password_hash = $verified FOR NO KEY UPDATE`** (review 1 m11, review 2 N2); **no row** (a concurrent change or a support reset committed after (2)) → `ROLLBACK`, `401 PASSWORD_INVALID`, nothing counted (not a guess). **(b)** `UPDATE owner_users SET password_hash = $new, credential_version = credential_version + 1, must_change_password = false, temp_password_expires_at = NULL, password_changed_at = $now, <counter reset> … RETURNING credential_version` (review 2 N1). **(c)** Revoke every refresh token of the user; issue a new pair carrying the new `credential_version` (JWT claim `cv`, refresh-token row column); audit `owner_user` / `password_change` (no password fields; `before`/`after` = `{ credential_version, password_changed_at }`) |
| Response | `200 { data: { access_token, access_expires_at, refresh_token, refresh_expires_at } }` |
| Retry | a retry after success fails with `401 JWT_INVALID` (its token predates the change) or `401 PASSWORD_INVALID`; the client keeps the first response. Acceptable: the form shows "Password changed" from the first answer. A double-tap sent at once: one `200`, one `401`, and the first response's tokens stay valid (test 90) |
| Never logged | both passwords, tokens |
| Errors | `401 PASSWORD_INVALID`, `422 PASSWORD_UNCHANGED`, `429 IP_LOCKED_OUT` |

#### 6.12 `GET /v1/admin/branches/:branch_id/team-tree` (E6-TEAM AC4)

| | |
|---|---|
| Path | `branch_id` |
| Auth | owner; path `branch_id` a branch of the tenant in the JWT's `allowed_branch_ids` (as 01a's branch paths; the one owner holds every branch, B8), else `404 BRANCH_NOT_FOUND` |
| Script | read-only; **3 statements**: active staff at the branch with `has_pin` (`staff ⋈ staff_branches`), `staff_leads` of the branch, `staff_roles` of those staff (`= ANY($ids)`); the tree is built in memory |
| Response | `200 { data: { branch_id, roots: TeamNode[] } }`: `roots` = active staff at the branch with no lead there, ordered by `lower(display_name)` (*As built, v1.1 (AD-28):* a person whose `staff_leads` row names someone who is not an active member at the branch is also a root, so nobody active is hidden); each node's `members` = its direct reports, same order. People without a PIN are included (`has_pin: false`, e.g. cooks, B17). Depth is bounded because loops are refused (§3.5) |
| Size | bounded (the branch's staff), no pagination |
| Errors | `404 BRANCH_NOT_FOUND` |

### Batch 4 — owner account and CLIs

#### 6.13 `POST /v1/auth/login`, `POST /v1/auth/refresh` and the JWT guard — changes in 00 (§6.22, §6.23, §6.24a; M73 carried)

**Login (00 §6.22):** success response `user` gains `must_change_password: boolean`; `data` gains `lockout_notice: { locked_at, failed_count } | null`. Failure paths: the `UPDATE` that sets `login_locked_until` also sets `lock_notice_at = now`. **Success transaction (review 2 N1, N2):** (a) `SELECT must_change_password, temp_password_expires_at, credential_version, lock_notice_at FROM owner_users WHERE tenant_id = $1 AND user_id = $2 AND password_hash = $verified FOR NO KEY UPDATE`; no row (a change or reset committed after the verify) → `ROLLBACK`, `401 LOGIN_INVALID`, nothing counted. (b) **Expired temporary password (M3):** `must_change_password AND temp_password_expires_at <= now` on that row → `ROLLBACK`, then the failure path (account counter, per-IP failure), `401 LOGIN_INVALID`. (c) Reset the counter, read and clear `lock_notice_at`, insert the refresh token with `credential_version` from (a), sign the JWT with claim **`cv`** = that `credential_version`. Every statement of the transaction runs under the one `FOR NO KEY UPDATE` lock taken in (a), so nothing is upgraded. JWT claims: `sub, tenant_id, allowed_branch_ids, iat, exp` unchanged, plus `cv`; no `pwc`, no `iat_ms` (v0.4's D-10 is superseded).

**Refresh (00 §6.23), lock order (M2, review 2 N1, N2):** (1) look the token up by hash **without** a lock, to learn its user (missing → `401 REFRESH_TOKEN_INVALID`); (2) `SELECT must_change_password, credential_version, lock_notice_at, … FROM owner_users WHERE tenant_id = $1 AND user_id = $2 FOR NO KEY UPDATE`; (3) lock the token row `FOR UPDATE` and run 00's checks; (4) the token row's `credential_version` ≠ the owner's → `401 REFRESH_TOKEN_INVALID`, nothing revoked. The successor row and the new JWT carry the owner's current `credential_version`. Response `user.must_change_password` as login; **`lockout_notice` as login on the rotating path** (read and clear `lock_notice_at` under the same lock, m1); the 30 s grace path writes nothing and returns `lockout_notice: null`. Refresh keeps sharing login's response schema.

**Why this is closed (review 2 N1):** change-password and the reset CLI increment `credential_version` while they hold the owner row lock. A login or refresh that held the lock first issued its tokens with the old version, so once the change commits those tokens, access **and** refresh, no longer match and are refused; a login or refresh that waits for the change reads the new version, and its old refresh token (or old password, for login) is refused. No clock is compared, so the order in which each transaction read the clock, and the CLI host's clock, do not matter. **Why no deadlock (review 2 N2):** every path takes the owner row in one mode, `FOR NO KEY UPDATE`, before any token row, and never upgrades it; inserts into `owner_refresh_tokens` and `config_audit` take the FK's `KEY SHARE` on the owner row, which `NO KEY UPDATE` allows. With one owner, serialising that owner's logins and refreshes costs nothing.

**JWT guard (00 §6.24a, new):** after the signature and expiry checks, one statement by primary key reads `must_change_password, credential_version` for the JWT's `sub`. No row → `401 JWT_INVALID`. Claim `cv` (missing = 0, which covers tokens issued before the release while the column is still at its default 0) ≠ `credential_version` → `401 JWT_INVALID`. **The read fails** (connection refused, timeout, any database error) → **`503 SERVICE_UNAVAILABLE`**, never `401`, so a slow or unreachable database never signs the owner out (review 2 N9); the owner app shows its existing cloud-unreachable state (01a S53). `must_change_password` on a `/v1/admin/*` route → `403 PASSWORD_CHANGE_REQUIRED`. Every `tenantScope: 'jwt'` route goes through it, including change-password and logout. The read runs outside the route's transaction, so a request that passed the guard just before a change committed completes; that is accepted (it was authorised when it started).

#### 6.14 CLI `pnpm --filter cloud reset-owner-password --email <email>`

`SystemContext` (M56), one transaction: user by `lower(email)` (unknown → exit 1); temporary password = 4 groups of 4 Crockford base32 chars from `secrets` (80 bits, e.g. `K7QM-2XRA-9TVD-H4PE`); argon2id hash; `SELECT … FROM owner_users … FOR NO KEY UPDATE` (review 2 N2); then `must_change_password = true`, **`temp_password_expires_at = now + 86 400 000`** (24 h, M3), **`credential_version = credential_version + 1`** (every existing access token and refresh token stops working, review 2 N1; the CLI host's clock plays no part), `password_changed_at = now` (audit and display), counters and lock cleared, `lock_notice_at = NULL` (N10 deferred, §12.4); revoke every refresh token; audit `owner_user` / `password_reset` (`actor_kind 'cli'`, B21; `before`/`after` = `{ credential_version, password_changed_at, temp_password_expires_at }`). Prints the temporary password and its expiry time once to stdout; the application never logs it. Support runs the CLI only in a shell with no session logging (no SSM session logging, no `script`, no terminal recorder; runbook §7.5), and reads the password to the owner on the phone after checking it is them (confirmed by the owner, Q4). An expired temporary password is replaced by running the CLI again.

#### 6.15 CLI `seed-tenant` — default roles (B6, B17, Q13)

| Role | `default_key` | Idle | Grants (00 catalogue + 01a `manage-stock`) |
|---|---|---|---|
| Owner | `owner` | 60 min | every permission `allowed`, scope `branch` (⚠️ Changed by 05 (row B-2): every new `bills` permission of row B-1 `allowed`) ⚠️ v1.12 (B-5): includes `hand-over-unpaid` (⚠️ Changed by v1.12 hostile run 2 (R2-m-8)) |
| Manager | `manager` | 60 min | every permission except `manage-roles`, `allowed` (so `manage-stations`, `mark-served`, `mark-item-returned`, `boost-order`, `take-order`, `clean-table` too; ⚠️ Changed by 03a v1.0, B-1, B-2, B-5, B-7; 02a v1.0, B-1; ⚠️ Changed by 05 (row B-2): every new `bills` permission `allowed` except `skip-blind-count` and `manage-fiscal-settings` (**Owner only** by default, 05 OQ-3), because `default-roles.ts` builds Manager as "every permission but `manage-roles`" and that filter now also excludes both) ⚠️ v1.12 (B-5): includes `hand-over-unpaid` (⚠️ Changed by v1.12 hostile run 2 (R2-m-8)) |
| Cashier | `cashier` | 15 min | `apply-discount` requires approval by Manager (owner, Q1); `reprint-ticket` allowed; `take-order` (`branch`), `clean-table` allowed (⚠️ Changed by 02a v1.0, B-1); `set-line-weight`, `view-customer-contact` (`branch`) allowed, `apply-comp` requires approval by Manager (⚠️ Changed by 02b v1.0, B-1, B-5); `void-item` **requires approval by Manager**, `move-item-to-stock` **allowed** (`branch`) (⚠️ Changed by 04, row B-1); `mark-served` (`branch`) allowed (⚠️ Changed by 01b v1.8.1 (owner ruling 2026-11-12, Q-23): was not granted; ~~`boost-order` still not~~ ⚠️ Changed by 01b v1.13 (owner 2026-11-28 Q7): **`boost-order` (`branch`) allowed**, the counter's "Customer is here — cook now"; existing tenants by `0024_cashier_boost_order.sql`); ⚠️ Changed by 05 (row B-2): `take-payment` (`branch`), `manage-own-shift`, `open-cash-drawer`, `record-petty-cash` (`allowed`; the limit still applies); `apply-discount`, `remove-service-charge`, `reopen-bill`, `remove-comp`, `close-without-buyer-id` each `requires_approval` by Manager |
| Order taker | `order_taker` | 15 min (owner, Q12) | `mark-served`, `mark-item-returned` (⚠️ Changed by 03a v1.0, B-2, B-5); `take-order` (`branch`), `clean-table` (⚠️ Changed by 02a v1.0, B-1); `boost-order` (`branch`), `view-customer-contact` (`own_tables`), `apply-comp` requires approval by Manager (⚠️ Changed by 02b v1.0, B-5); `void-item` **requires approval by Manager**, `move-item-to-stock` **allowed** (`branch`) (⚠️ Changed by 04, row B-1); ⚠️ Changed by 05 (row B-2): `take-payment` (`own_tables`), `manage-own-shift`; 02 appends the rest, separately from Waiter (D-12); takes orders; a counter role like Cashier |
| Waiter | `waiter` | 5 min | `mark-served` (⚠️ Changed by 03a v1.0, B-2); `clean-table` (⚠️ Changed by 02a v1.0, B-1; **not** `take-order`, D-12); 02 appends the rest (owner, Q2); team-membership role, defaults only (B17) |
| Cook | `cook` | 5 min | ⚠️ Changed by 03b v1.0.1 (B-1): **`run-pass`, `reprint-ticket`** (`allowed`, `branch`; the Pass card reprint, 03c R-6); was "none (03b appends; owner, Q2)"; team-membership role, defaults only, station sessions (B17, 00 M30) ; ⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24): **unchanged — no `mark-served`** (the Pass person has the Pass role below) |
| **Pass** (⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24)) | `pass` | ~~5 min~~ **30 min** (⚠️ Changed by v1.15 (owner 2026-11-29 QA-R4, R4-1); never idle while the Pass has an open bag, §6.3a) | **`run-pass`, `mark-served`, `reprint-ticket`** (`allowed`, `branch`): the dedicated person at the Pass point; "Handed to customer" (03b v1.0.16 §3.4) needs `run-pass` **and** `mark-served`; ~~team-membership role like Cook (B17)~~ a **sign-in** role (the person needs a PIN), defaults only (B17, D-8) (⚠️ Changed by v1.12 hostile run 2 (R2-m-6)); added to existing tenants by §5.1c. ⚠️ Changed by run 3 (R3-M-4): B-4 governs receiver eligibility through the effective grant and an open session. |

Each role is inserted with its `default_key` (so `is_default` is true on the wire); `seed-tenant` looks roles up by `default_key` (the Owner role for the owner's staff row, Manager as Cashier's approver), not by name (§3.8). The owner staff row gets the Owner role and a PIN, as today, and `owner_users.staff_id` is set to it (B7). `default-roles.ts` gains a `default_key` per role; a later module appending a default grant to running tenants does so in a migration that selects `WHERE default_key = '<key>'`. ⚠️ Changed by 04 (row B-1): `seed-tenant` already writes `role_permission_approvers`, so the new `void-item` grants of Cashier and Order taker get Manager as their approver there; existing tenants get them from `0013_void_defaults_backfill.sql` (§5.1a). ⚠️ Changed by 05 (row B-2): `close-business-day` is granted to Owner and Manager only; new tenants get the grants of the 05 rows above through `seed-tenant`, existing tenants through `0015_billing_defaults_backfill.sql` (§5.1b). ⚠️ Changed by v1.12 owner review (B-4, B-5): the Pass role and Owner's / Manager's `hand-over-unpaid` reach existing tenants through §5.1c `NNNN_takeaway_role_grants.sql` (⚠️ Changed by v1.12 hostile run 2 (R2-m-8)).

#### 6.15a CLI `pnpm --filter cloud link-owner-staff --owner <owner_user_id> --staff <staff_id> --confirm-name "<display name>"` (B7; rewritten in v0.5, review 2 N3)

`SystemContext` (M56), `apps/cloud/src/cli/link-owner-staff.ts`. The same rules apply to a **first link** (`staff_id` null) and to a **corrective re-link**. One transaction, in the B11 lock order (tenant → `owner_users` → `staff`):
1. `SELECT tenant_id FROM owner_users WHERE user_id = $1` (no lock, to learn the tenant); none → exit 1 "unknown owner", nothing written.
2. `SELECT … FROM tenants WHERE tenant_id = $t FOR NO KEY UPDATE` (B11): every directory write of the tenant now waits, so the target's admin status cannot change under the CLI.
3. `SELECT … FROM owner_users WHERE tenant_id = $t AND user_id = $1 FOR NO KEY UPDATE`.
4. `SELECT … FROM staff WHERE tenant_id = $t AND staff_id = $2`; none → exit 1 "staff not in this owner's tenant". The row is active, else exit 1 "staff has left". Another owner already linked to it → exit 1 "already linked to <user_id>" (also `owner_users_staff_once`). *As built, v1.1 (AD-26):* the acting owner's own link to this row does not count here; it is step 6's no-op.
5. **Print the target**: display name, role names and the branches where it works, so support can check it with the owner.
6. Same `staff_id` already set → prints "already linked", exit 0, nothing written (no-op rule, 01a S26).
7. **`--confirm-name` must equal the target's `display_name` exactly** (byte for byte: case, spaces and punctuation; no trimming). Missing or different → exit 1 "confirm-name does not match the staff member's name (printed above)", nothing written.
8. **The tenant must have at least one branch**, else exit 1 "the tenant has no branch yet; seed-tenant links the owner" (a vacuous "every branch" would accept any row).
9. **The target must be a qualifying admin at every branch of the tenant** (B7: assigned to it, active, `pin_hash IS NOT NULL`, effective `access-hub-admin` **and** `manage-devices` both `allowed`). One statement, §3.4's qualifying-admin SQL for the target, gives `Q`; `branches(tenant) \ Q` not empty → exit 1 "link refused: <display name> is not a qualifying admin at <branch name> (<branch_id>), …", listing every such branch, nothing written.
10. `UPDATE owner_users SET staff_id = $2`; one `config_audit` row: entity `owner_user`, action `update`, `actor_kind 'cli'`, `before`/`after` = `{ staff_id }` (B21): `{ staff_id: null }` → `{ staff_id: <new> }` for a first link, `{ staff_id: <old> }` → `{ staff_id: <new> }` for a re-link. No directory bump: `owner_users` is not directory data.
11. Prints the owner's e-mail and the old and new link.

**Why a link is never an override (D-13, review 2 N3):** the linked row is a qualifying admin at every branch when it is linked; from then on the own-admin guard (B7 b) refuses any write that would make it stop being one at a branch, and the row cannot be marked as left (`409 STAFF_LINKED_TO_OWNER`, §6.4). `issue-registration-code` assigns qualifying admins to a new branch (00 §6.27), so the owner's row covers new branches too. So whichever row support links, the owner keeps a real admin at every branch, and support cannot use the CLI to leave the owner without one. What the CLI cannot check is **whose** row it is: linking another person's admin row makes that person impossible to mark as left and protects their admin access instead of the owner's. The printed summary, `--confirm-name` and the runbook identity check (§7.5) are the defence. Used by support for the `owner_not_linked` message (§8) and to correct a wrong link; never to grant or remove anyone's access.

#### 6.16 Endpoint count

- **New routes: 14** — §6.1–§6.7 (7); §6.8 `GET`, `PUT` (2); §6.9 (1); §6.10 `GET`, `PATCH` (2); §6.11 (1); §6.12 (1).
- **Changed routes in other specs: 12** — 00: `POST /v1/auth/login`, `POST /v1/auth/refresh`, hub `GET /queries/session`, hub `GET /queries/staff-roster`; 01a: `GET /v1/sync/config`, `GET /v1/admin/branches`, `SetPrecookedStock`, `AddPrecookedStock`, `SetItemAvailability`, `OpenBusinessDay`, `CloseBusinessDay`, `GET /admin/queries/stock`. They stay in their own specs' counts (00 §6.33: 30; 01a §6.24: 28); none is added.
- **Guard only, not counted (v0.4):** 00's JWT guard (§6.24a, a guard, not a route) gives every `tenantScope: 'jwt'` route `401 JWT_INVALID` for a token older than the last password change; besides that, the 19 01a owner routes of §4.4 row 1 gain `403 PASSWORD_CHANGE_REQUIRED`, and 00's `POST /v1/auth/logout` gains nothing else. 20 routes, none counted.
- **CLIs (not endpoints, as in 00 §6.33 and 01a §6.24): 4** — `reset-owner-password` (new), `link-owner-staff` (new), `seed-tenant` (changed), `issue-registration-code` (changed, §4.3 row 19).
- **Total:** this spec's own budget is its **14 new routes** (inside the README 10–25 target; unchanged in v0.4); with the 12 changed routes it touches 26, and 30 counting the four CLIs. The ~30 split threshold applies to a spec's own routes, which are 14.
- **00's split rule:** 00 §6.33 counts **30** endpoints (hub 6.1–6.4, 6.6–6.21, 6.29–6.32 = 24; cloud 6.5, 6.22–6.25, 6.28 = 6) and says "any further endpoint splits the cloud access part into its own spec". `POST /v1/auth/change-password` is **specified and counted in 01b** (here), not added to 00's §6; its code sits in the `owner-auth` folder only by folder placement (00 §7.10). 00 v1.5 adds no route and stays at 30, so its split rule is not triggered. Rows 11–12 of §4.3 change existing 00 routes, which the rule does not count.

---

## §7. Cross-cutting

### 7.1 Rate limits
None new. `change-password` reuses the account counter (M73) and the per-IP limiter of login (30 failures / 15 min; both failure paths count, §6.11) — a stolen JWT cannot brute-force the current password faster than login could.

### 7.2 Logging and redaction
Add `body.current_password`, `body.new_password` to the cloud logger's redact paths (00 §7.2 pattern; `pin` is already a redacted body field there). `pin_hash` is never selected into a response or audit row (§5.3 shapes).

### 7.3 Performance
Directory build: 5 → 8 fixed statements (`loadDirectory`: + leads, floors (active floors only), responsibilities (active stations only); approvers join into the permissions statement, and the role statement's approver subquery reads `role_permission_approvers`, m3). A PIN hash costs ~50 ms on the cloud instance; one per request. The config poll adds one `UPDATE` by primary key per hub per minute (B19). The JWT guard adds one primary-key read of `owner_users` per owner request (B5, M1): a single owner, a few requests a minute at most. B23's `version` is a SHA-256 over a row the write already builds for the no-op rule.

### 7.4 Release and rollback (B18, B19, B22, §4.3.1; rewritten in v0.4, review 1 M6, M7)
**Order.** The cloud (with `0005_staff_roles.sql`) ships first, outside service hours (01a §7.8); each hub (with `0005_directory_v2.sql` and `StaffDirectoryApplied` v2) follows, one at a time, also outside service hours. No lockstep is needed:
- **A hub still on v1.4** receives the additive v2 directory inside the same poll envelope as before. Its schemas are not `.strict()`, so it drops the new keys, parses the envelope, and applies **both** parts: config (menu, prices, availability) and directory (staff removals, PIN resets, M38 revokes) keep flowing. It applies v1 semantics (B18 a): scoped grants act branch-wide (the only enforced scope, `my_stations` on the stock page, is a v2 hub feature anyway), only the first approver is known, and no-PIN staff are absent, as they would be on v2.
- **A hub whose upgrade fails** therefore stays on v1.4 and keeps working; nothing freezes. The branches page shows it: its `hub_synced_at` keeps up with `hub_last_seen_at` (it is applying), and the hub's own config status shows its version.
- **A hub that rejects what it receives** for any reason (S43) keeps polling, gets `200` every minute and never `304`, so `hub_synced_at` stops moving while `hub_last_seen_at` keeps moving; the owner app shows both (§8).

**Rollback.** The hubs can be rolled back by restoring the pre-migration backup (00, `pre-migrate-backup.ts`). **The cloud rolls forward only once `0005` is applied (B22):** v1.4 code selects `staff.pin_hash` without a filter, and after the first person is saved without a PIN, its directory fails every hub's parse. A bad 01b cloud release is fixed by a new release. `role_permissions.approver_role_id` stays dual-written (§5.1), so the approver move is not what blocks a rollback. **Enforcement (review 2 N5):** from this release, the cloud migrations runner refuses to start when the database holds a migration this build has no file for (00 §5.2, §4.3 row 20), so any build released after 01b that is redeployed onto a newer database stops at boot with a clear error instead of running. v1.4 has no such check and cannot be changed, so the cloud release procedure (01a §7.8, §4.4 row 15) adds the step: **"Never redeploy a cloud build older than 01b once `0005_staff_roles.sql` is applied; to undo a release, deploy a newer fixed build."** The hub runner already refuses a database ahead of its files (`user_version`).

### 7.5 Support runbook (B5)
`docs/runbooks/owner-password-reset.md` (new): identity check questions; **run the CLI only in a shell with no session logging** (not through an AWS SSM session with session logging on, not inside `script`, `asciinema` or a terminal recorder; clear the scrollback afterwards), because the temporary password is printed to stdout (M3); read the password once on the phone, never send it in writing; tell the owner it expires in 24 h. It also has a section **"Owner login not linked"**: when the owner reports "Your owner login isn't linked to your staff profile", find the staff row **the owner signs in with on the hub** (ask the owner to read the name on their own sign-in tile), run `link-owner-staff` with that row and `--confirm-name` set to the exact name the CLI prints (§6.15a). The row must be a qualifying admin at every branch; if the CLI lists branches where it is not, the owner gives it admin access there in the owner app, then support runs the CLI again. **Never link another person's row:** that person could then never be marked as left, and their admin access, not the owner's, would be protected. A section **"Own admin access"** (D-13): when the owner calls about "You can't remove your own admin access" (B7), support checks it is them and explains that this is **blocked by design**: with one owner per restaurant (B8), the owner's own staff row is the only admin that is guaranteed to exist, so removing it could leave every branch without anyone who can pair or revoke devices. If the owner wants someone else to run the hub, the owner gives that person admin access (a role with `access-hub-admin` and `manage-devices`) in the owner app; the owner's own access stays. **Support has no override:** no CLI or SQL removes the owner's admin access, and support never edits staff or roles for the owner. A section **"Correcting a wrong owner link"**: if support linked the owner's login to the wrong staff row, `link-owner-staff` re-links it under the same rules as a first link: the owner's real row, the exact `--confirm-name`, and a target that is a qualifying admin (active, with a PIN, `access-hub-admin` and `manage-devices`) at **every branch of the restaurant**. This is not an override: the linked row is a qualifying admin at every branch before and after, so the own-admin guard still holds everywhere; the re-link is audited with the old and new `staff_id`. If the CLI refuses, it lists the branches where the right row does not qualify; support tells the owner to give that row admin access there in the owner app, then runs the CLI again. The owner app shows no support number unless `VITE_SUPPORT_PHONE` is set at build time (§8, owner answer Q3).

### 7.6 Folder placement (F §6.9)
Cloud `apps/cloud/src/modules/staff-roles/` (routes, service, repository, schemas, team tree; existing folder), `owner-auth/` (change password, login and refresh changes), `plugins/tenant-scope.ts` (JWT guard owner-row read, 00 §6.24a), `cli/reset-owner-password.ts`, `cli/link-owner-staff.ts`, `cli/issue-registration-code.ts` (changed). Shared `packages/events/src/admin/staff.ts`, `packages/events/src/directory.ts` (v2), `packages/domain/src/permissions.ts` (catalogue, scopes). Hub `auth/apply-directory.ts`, `auth/staff-directory.ts`, `db/migrations/0005_directory_v2.sql`. Client `apps/client/src/features/owner/{staff,roles,teams,branches,account}/`.

---

## §8. Client contract (owner app, entry `owner`, 01a S35 rules)

| View | Screen IDs (design) | Calls |
|---|---|---|
| `#/staff` | 01b-S01, B02 | §6.1; branch filter, Working here / Left, client search |
| `#/staff/new`, `#/staff/:id` | S02, C02, D02 | §6.2, §6.4; C02 computed client-side with the §3.3 rule from §6.5's roles (no endpoint); "Floors they work on" shown only when one of the person's roles has a `my_floors` grant; **Reports to** select per branch (new, not in the frames, B1) |
| PIN dialog / phone hand-over | D01 | §6.3; two masked fields (laptop) or the kit PIN pad twice (phone); the PIN lives only in component state and is cleared after the request |
| `#/roles`, `#/roles/:id` | S03, S04, S08, C01, D03 | §6.5–§6.7 (no read-only variant: one owner, B8); **Approved by** is a multi-select of role chips; **Where** select from `PERMISSION_SCOPES`, with "My team" (Q19); for a permission in `ALLOWED_ONLY_PERMISSIONS` the grant row (`GrantRow`) does **not** offer "Requires approval" (only Not granted / Allowed) ⚠️ Changed by 04 (row B-2) |
| `#/teams` (new, not in the frames) | — | §6.12; branch picker (01a S52), an indented list of leads and their members (name, role names, "No PIN" chip when `has_pin` is false); each name opens `#/staff/:id`; read-only (lines are edited on the person) |
| `#/stock-counting` | S05 | §6.8 + 01a stations list |
| `#/branches`, `#/branches/:id/settings` | S06, S07 | 01a §6.7b (with `hub_last_seen_at` and `hub_synced_at`), §6.9, §6.10. Each branch shows "Hub checked in {time} ago" and "Up to date {time} ago" (B19); the second is shown as a warning when `hub_last_seen_at − hub_synced_at > hub_stale_after_ms`, where **`hub_stale_after_ms = 3 × CONFIG_POLL_INTERVAL_MS`** (180 000 ms today) comes in the `GET /v1/admin/branches` response; the page hardcodes no threshold (D-11). *As built, v1.1 (AD-32):* when `now − hub_last_seen_at > hub_stale_after_ms` the branch also shows "{branch} hub last checked {time}." with "It gets the change when it is back online." above the "Up to date" line, which keeps its own warning |
| Edit forms (staff, role, stock counting) | S02, S04, S05 | keep the `version` of the loaded entity and send it as `expected_version`; after every write, replace the held version with the one in the response, and with each entry of `changed_versions` (review 2 N4), so the owner's own PIN reset or a cascade never makes the next save stale; (B23) *v1.3 (01c-B03, P1)* (v1.2 text, replaced: "Someone changed this since you opened it" with Reload): on `409 CONFIG_STALE` show a warn banner at the top of the form (on the row for the roles idle row): title "Changed elsewhere", body "Someone saved this after you opened it. What you typed is still here — copy it, then reload.", button **Reload** (primary). The draft stays editable and copyable until Reload; never auto-retry; Reload loads the current version and discards the draft. Key `errors.CONFIG_STALE` (text replaced). Server behaviour is unchanged (B23, §9 `CONFIG_STALE`: still `409`, nothing written); the client must not resend the kept draft with the old version. One stale-save pattern across modules: 00, 01a, 01b and 01c use this banner (01c v1.1 §8 "Versions") |
| `#/account/password` | S09 | §6.11; forced view while `must_change_password` (every other view redirects); *As built, v1.1 (AD-27):* on `200` the client stores the returned token pair and sets the stored user's `must_change_password` to false (every older token stops working, review 2 N1); caption "Forgot your password? Call support." and, only when the optional build value `VITE_SUPPORT_PHONE` is set (§8 note), "Forgot your password? Call support on {phone}." (owner answer Q3) |
| Lockout banner | B01 | from §6.13 `lockout_notice`; "{n} times" uses `failed_count` (design Q14) |
| Shell (side menu) | design README §9 | *As built, v1.1 (AD-31):* the side menu shows counts next to Staff, Roles and Branches, taken from the lists the views already load (Branches: the allowed branches; no extra request); the foot shows the signed-in `display_name`, since the login response carries no e-mail. Phone: 01a v1.3.1 S50 a |

**Support number (owner answer Q3):** an optional build-time value `VITE_SUPPORT_PHONE` (Vite's built-in `import.meta.env`, no new dependency, set when the cloud build runs, 01a §7.8). Unset or empty → every support text ends with "Call support." and shows no number; set → the number is appended (" on {phone}"). No route serves it; changing it means a rebuild.

Error mapping: `STAFF_NAME_TAKEN` → name field; `STAFF_LINKED_TO_OWNER` → the Left switch: "This profile is linked to the owner login and can't be marked as left."; `SERVICE_UNAVAILABLE` from any owner route → the existing cloud-unreachable state (01a S53), never the sign-in page; `OWN_ADMIN_ACCESS` → roles field: "You can't remove your own admin access. Call support." (with " on {phone}" before the full stop only when `VITE_SUPPORT_PHONE` is set; owner answer Q3); `CONFIG_STALE` → the reload message above (*v1.3 (01c-B03, P2):* the P1 "Changed elsewhere" banner of the "Edit forms" row); `JWT_INVALID` after a refresh that also fails → sign-in page; with `reason: 'owner_not_linked'`: "Your owner login isn't linked to your staff profile yet, so admin access can't be removed. Call support to link it."; `LAST_ADMIN_REQUIRED` → roles field or blocked dialog naming the branches; `CONFIG_IN_USE` (role) → D03 blocked variant; `PASSWORD_INVALID` / `PASSWORD_UNCHANGED` → field errors; `PASSWORD_CHANGE_REQUIRED` → redirect to S09. Strings in English and Urdu (`staff.*`, `roles.*`, `teams.*`, `perm.<key>`, `errors.<CODE>`); missing Urdu goes to `docs/design/handoff/01b/urdu-todo.md`. Copy fixes from R21: the role editor's approval help text says "The request goes to people with these roles. They approve on their own device with their PIN."; the lockout banner shows `{n}` (10).

Hub pages: the stock page lists only the person's stations' rows under `my_stations` and hides the day actions (B20, §4.4 rows 11, 13); the staff roster shows `responsibilities` so the stock sign-in can show "Counts stock" (01a Q11). **Not built yet → plan task T62** (v1.1: the hub roster carries `responsibilities`, `apps/hub/src/queries/staff-roster.ts`; the client sign-in does not show the label; design `docs/design/handoff/01b/screens/StockRosterCounts.html`). *As built, v1.1 (AD-33):* under `my_stations` with no day open, a warning banner "The day hasn't been started. Ask someone who can start the day." sits above the rows (no Start day); the rows and the Selling switch stay usable (01a §6.18 needs no open day); a count save or Add answered `409 BUSINESS_DAY_NOT_OPEN` shows the same sentence as a banner and keeps the counts; with a day open a note explains the page shows the person's stations; `403 PERMISSION_DENIED { reason: 'outside_scope' }` shows "You can only change items for your stations." and refreshes the query. Not shown on the stock page: names of starters or stations (the stock query carries none).

---

## §9. Error catalogue additions

Appended to F §6.2 and `@pos/domain/src/errors.ts` in the build change (CLAUDE.md engineering rules).

| Code | Status | `details` | Returned when |
|---|---|---|---|
| `ROLE_NOT_FOUND` | 404 | `{ role_id }` | PATCH on an unknown or foreign role |
| `STAFF_NAME_TAKEN` | 409 | `{ display_name, branch_id }` | Another active staff member at that branch has the name (B12) |
| `LAST_ADMIN_REQUIRED` | 409 | `{ branch_ids }` | The write leaves a branch that had a qualifying admin (`access-hub-admin` and `manage-devices` both `allowed`, B7) with none (B7 a) |
| `OWN_ADMIN_ACCESS` | 409 | `{ branch_ids, reason?: 'owner_not_linked' }` | The write makes the acting owner's own staff row stop being a qualifying admin at those branches (B7 b); with `reason: 'owner_not_linked'`, the owner has no linked staff row and the write does so to anyone (fail safe); fixed by the `link-owner-staff` CLI (§6.15a, runbook §7.5) |
| `STAFF_LINKED_TO_OWNER` | 409 | `{ staff_id }` | `PATCH /v1/admin/staff/:id` with `is_active: false` on a row an `owner_users.staff_id` points at (review 2 N3) |
| `CONFIG_STALE` | 409 | `{ entity: 'staff' \| 'role' \| 'responsibility', id }` | `expected_version` differs from the stored entity's `version` (B23): the client edited a stale copy; nothing written |
| `PASSWORD_INVALID` | 401 | `{}` | Wrong current password, or the account is locked (M73) |
| `PASSWORD_UNCHANGED` | 422 | `{}` | New password equals the current one |
| `PASSWORD_CHANGE_REQUIRED` | 403 | `{}` | `must_change_password` is set (read from `owner_users` by the JWT guard, 00 §6.24a) and the route is a `/v1/admin/*` route |

Reused: `STAFF_NOT_FOUND` (00), `BRANCH_NOT_FOUND`, `CONFIG_NAME_TAKEN`, `CONFIG_IN_USE`, `CONFIG_REFERENCE_INVALID` (01a), `PERMISSION_DENIED`.

`CONFIG_REFERENCE_INVALID` `reason` values used by 01b: `archived` (01a's), and new `not_found` (§3.2 rule 2, §6.6), `role_archived` (§3.2 rule 2, §3.6, §6.6), `wrong_branch` (§3.2 rules 5–6, §3.6), `not_at_branch` (§3.2 rule 5, §3.5, §3.6), `loop` (§3.5), `one_lead_per_branch` (§3.2 rule 5), `scope_not_allowed` (§3.3). `PERMISSION_DENIED` `reason` gains `outside_scope` (§4.4 row 9) and reuses 01a's `tenant_wide_write` for every 01b write (B8); v0.3's `staff_outside_branches` is removed (single owner, review 1 M8). `LOGIN_INVALID`, `REFRESH_TOKEN_INVALID` and `JWT_INVALID` (00) gain the conditions of §6.13; `SERVICE_UNAVAILABLE` (503, existing) is reused for a failed JWT guard read (review 2 N9). `PASSWORD_TOO_SHORT` is not a code: a short password is `400 VALIDATION_FAILED` on `new_password`.

---

## §10. Tests

Numbering: 01b #1–#5 are reserved by 01a §12.5 for the carried items; the rest follow. Cloud tests in `apps/cloud/test/staff-roles/*.int.test.ts` and `apps/cloud/test/owner-auth/*.int.test.ts`; hub tests in `apps/hub/test/auth/*.int.test.ts`; names cite `[01b #N]`.

### 10.1 Carried (reserved numbers)
1. Role create, edit and archive from the catalogue; archiving or editing the last role that gives a branch its admin → `409 LAST_ADMIN_REQUIRED`, nothing written (01a §12.5, E6 AC7, M57).
2. Staff create and edit with branch assignment bump `tenants.directory_version` by exactly 1 per write; a no-op PATCH bumps nothing (M51, carried "01"; R3).
3. PIN set produces a hash with M8 parameters that 00's `applyStaffDirectory` accepts (not skipped under M52), and a PIN reset ends that person's sessions on the next apply (M50).
4. After 10 wrong passwords lock the account, the next successful login returns `lockout_notice { locked_at, failed_count: 10 }`; the login after that returns `null` (M73, carried "01 / 07").
5. Every role create, edit, archive, grant change and role assignment writes exactly one `config_audit` row per changed entity in the same transaction, with actor, before and after; a rolled-back write leaves none (E6 AC5).

### 10.2 Staff and PINs
6. Create without a PIN: `has_pin false`; not in `loadDirectory` for its branches (B3).
7. Name taken by an active person at a shared branch → `409 STAFF_NAME_TAKEN { branch_id }`; the same name at another branch only → `200`; a person who left does not block.
8. The owner edits a person who works at two branches → `200`; `GET /v1/admin/staff?branch_id=B` lists only people working at B; an `owner_users` row hand-edited to miss one branch → every 01b write `403 tenant_wide_write`, reads `200` (B8 single owner; R3).
9. Mark as left: `left_at` set, out of the directory, audit `left`; on the hub the person's sessions end `staff_removed` and their phone is revoked `owner_removed` (00 M38, end to end through the poll).
10. Bring back: `left_at` cleared, PIN kept, back in the directory with the same hash (no `credentials_changed`).
11. Two concurrent PATCHes each removing one of the last two qualifying admins at one branch (neither the acting owner's own row): one `200`, one `409 LAST_ADMIN_REQUIRED` (B11 serialisation).

### 10.3 Roles, grants, scopes
12. `resolve`: A allows with `my_floors`, B requires approval with `branch` → `allowed`, scope `my_floors`; A and B both allow, `my_floors` and `branch` → `branch`; denial wins over both (§3.3).
13. Approver union across roles is sorted and deduplicated; an `allowed` grant with approvers → `422`.
14. Scope not in the permission's row → `422 scope_not_allowed`.
15. Role name unique among active roles, case-insensitive → `409 CONFIG_NAME_TAKEN { entity: 'role' }`; an archived role's name is free.
16. Archive a role that a person holds with another role: removed from them, `200`; held as the only role by an active person → `409 CONFIG_IN_USE { used_by: { entity: 'staff' } }`; listed as approver elsewhere → `409 CONFIG_IN_USE { used_by: { entity: 'role' } }`.
17. With an `owner_users` row hand-edited to miss one branch: `POST /roles` and `PATCH /roles/:id` → `403 tenant_wide_write`, nothing written; `GET /roles` → `200` with no `can_edit_roles` field (B8 single owner).
18. `idle_minutes` 0 or 241 → `400`; a person with Waiter (5) and Manager (60) gets `ttlFor` 3 600 000 on the hub (M11).
19. Hub `GET /queries/session` returns `scope` and `approver_role_ids` per permission.
20. `seed-tenant` creates ~~six~~ **seven** roles, Owner 60, Manager 60, Cashier 15, Order taker 15, Waiter 5, Cook 5, **Pass 5**, with the §6.15 grants (⚠️ Changed by run 3 (R3-m-1): assert the grants there for Order taker and Waiter; Cook: `run-pass`, `reprint-ticket`; **Pass: `run-pass`, `mark-served`, `reprint-ticket`**) and `default_key`s `owner`, `manager`, `cashier`, `order_taker`, `waiter`, `cook`, **`pass`**; Order taker and Waiter are distinct `role_id`s; a staff member given both roles signs in once and `resolve` returns the union (no mode) (all `is_default` on the wire), and links `owner_users.staff_id`; renaming "Waiter" to "Bera" keeps `default_key 'waiter'` (B6, B7, B17). ⚠️ Changed by 03b v1.0.1 (B-1): Cook now gets `run-pass` and `reprint-ticket` (03b test 60). ⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24): seven roles with Pass (test 118) (⚠️ Changed by v1.12 hostile run 2 (R2-m-2)).

### 10.4 Directory contract (00 v1.5)
21. `loadDirectory` returns the §4.3.1 shape in 8 statements, whatever the staff count (query-count assertion).
22. Hub apply of a directory with `approver_role_ids` and `scope` round-trips through `StaffDirectory.load` after restart (migration `0005` rebuild keeps existing rows).
23. A `lead_staff_id` or responsibility naming someone absent is skipped and listed in `StaffDirectoryApplied.skipped` (`kind 'lead'` / `'responsibility'`); the rest applies.
24. **Rewritten in v0.4 (M6):** a hub on v1.4 code (the v1.4 `SyncConfigEnvelopeSchema` and `DirectorySchema`, kept as a test fixture) receives a `200` poll whose directory is the v2 shape and whose config part is a new snapshot: the envelope parses, **both** parts apply (`applied`, no `rejected`), a person marked as left is removed with their sessions ended (M38), and a `requires_approval` grant resolves with the first approver (`approver_role_id`); a scoped grant resolves as allowed branch-wide (§7.4).
25. PIN body never appears in logs (redaction test over the request logger).

### 10.5 Teams
26. Lead must work at that branch → `422 not_at_branch`.
27. A → B → A at a branch → `422 loop`; a chain of 5 is accepted.
28. Leaver with 2 reports and a lead: reports move to the leaver's lead; `moved_reports` lists them; one `staff` / `reports_to_reassigned` audit row each (B15).
29. Leaver with no lead: reports end with no lead.
30. Removing a person from a branch moves their reports there and deletes their floors and lead there (R3).
31. Hub `leadOf` / `teamOf` return the branch's line; a reporting line changes no `resolve` result (R5).

### 10.6 Responsibilities and the stock page
32. PUT replaces the branch's set; a station of another branch → `422 wrong_branch`; GET returns it.
33. A role listed on a station gives every holder at that branch the station (`stationsOf`).
34. Hub: `manage-stock` with `my_stations` lists only those stations' items in `GET /admin/queries/stock`; `SetPrecookedStock`, `AddPrecookedStock` and `SetItemAvailability` with an outside item → `403 outside_scope`, nothing appended; scope `branch` unchanged (01a tests stay green).

> ⚠️ Changed by 01c v1.0 (B3): test 34 is re-keyed to stock items: `my_stations` lists only the stock items counted at the person's stations (with their menu items under them), and `SetPrecookedStock` / `AddPrecookedStock` with an outside `stock_item_id` → `403 outside_scope`, nothing appended; `SetItemAvailability` still checks the item's route station. 01c §4.5 B3 names tests 9, 10, 11, which are staff tests; the stock-scope test is 34 (§1.7). See 01c §4.5.

35. An archived station's responsibilities are left out of `loadDirectory` and the GET; restoring the station brings them back (§3.6).
36. Staff roster query lists `responsibilities: ['count_stock']` for a counter.

### 10.7 Owner password
37. Change password happy path: new pair returned, every old refresh token revoked, audit row without password fields.
38. Wrong current → `401 PASSWORD_INVALID`, account counter +1 and per-IP failure counted; the 10th sets the lock and `lock_notice_at`.
39. Locked account → `401 PASSWORD_INVALID` even with the right password, account counter unchanged, per-IP failure counted (M73).
40. New = current → `422 PASSWORD_UNCHANGED`; 9 characters → `400 VALIDATION_FAILED` on `new_password`.
41. `reset-owner-password`: prints a 19-character temporary password and its expiry once, sets `must_change_password` and `temp_password_expires_at = now + 24 h`, revokes tokens; login with it → `200` with `user.must_change_password true` and a JWT with no `pwc` claim; `GET /v1/admin/staff` → `403 PASSWORD_CHANGE_REQUIRED`; change password clears both fields; the same token then gets `401 JWT_INVALID` (it predates the change) and the change's returned token gets `200`.
42. Refresh while `must_change_password` is set → `200` with `user.must_change_password true`; `/v1/admin/*` with the new access token still `403 PASSWORD_CHANGE_REQUIRED` (read from the row, not the token).
43. Concurrent change-password and login with the old password: the login after commit fails (hash read in its own statement).
44. `body.current_password` and `body.new_password` redacted in logs.

### 10.8 Branches
45. Settings PATCH writes `branch_settings` audit with `actor_kind 'owner'` and bumps that branch's `config_version` only.
46. `day_stale_after_hours` 49 or `day_min_gap_hours` 13 → `400`; a merged row with stale ≤ gap → `400 VALIDATION_FAILED` on `day_min_gap_hours`; a new branch starts with tax off (Q15).
47. Rename: unique among the tenant's branches; no version bump; `GET /v1/admin/branches` shows the new name and `hub_last_seen_at`.
48. `PATCH /v1/admin/branches/:b` and `…/settings` with a branch of another tenant or an unknown id → `404 BRANCH_NOT_FOUND`, nothing written (B8 single owner; cross-tenant per D54).

### 10.9 Pages (pipeline step 9, Playwright, 1440×900 and 390×844, English and Urdu)
49. Flow 1 new waiter (S01 → S02 → D01 → B02). 50. Flow 2 rush PIN reset on a phone ≤ 8 taps + digits. 51. Flow 3 leaver: hub device list shows the phone Removed. 52. Flow 4 new role "Shift lead" assigned to Imran. 53. Flow 5 last-admin guard dialog. 54. Forced change password after reset.

### 10.9a Extra
55. **Exact scope (v0.4, m12):** the test lists every file matching `apps/*/src/**/*.{ts,tsx,sql}` and `packages/*/src/**/*.{ts,tsx}`, excluding `**/*.test.ts`, `**/*.test.tsx` and anything under `apps/*/test/`, and greps each for the quoted literals `'Owner'`, `'Manager'`, `'Cashier'`, `'Order taker'`, `'Waiter'`, `'Cook'` (single or double quotes, case-sensitive). Allowed by name, and only these: `apps/cloud/src/modules/staff-roles/default-roles.ts`, `apps/cloud/src/db/migrations/0003_manage_stock_backfill.sql` (merged before R5, §3.8), `apps/cloud/src/db/migrations/0005_staff_roles.sql` (the `default_key` backfill). Any other hit fails the test with the file and line (R5). `cli/seed-tenant.ts` is not allowed: it looks up by `default_key`.
56. `POST /v1/admin/staff` replayed with the same `Idempotency-Key` returns the same body with `Idempotent-Replay: true` and creates one person (01a S7).

### 10.10 Added in v0.2
57. `reports_to` with two entries for one branch → `422 CONFIG_REFERENCE_INVALID { reason: 'one_lead_per_branch' }`, nothing written (E6-TEAM AC1).
58. PIN set and PIN reset each write exactly one `config_audit` row `staff` / `pin_set` with `before`/`after` = `{ has_pin, pin_set_at }`; no row contains `pin` or `pin_hash` (01a S42 carried row).
59. `GET /v1/admin/branches/:b/settings` returns the branch's `tax_enabled` and day settings in 1 statement; a branch outside the owner's list → `404 BRANCH_NOT_FOUND`.
60. `POST /v1/admin/roles` replayed with the same `Idempotency-Key` and body → same body, `Idempotent-Replay: true`, one role, one audit row; same key with another body → `422 IDEMPOTENCY_KEY_MISMATCH` (01a S7).
61. Team tree (`GET /v1/admin/branches/:b/team-tree`): Hamza leads Bilal and Usman (Cook, no PIN), Bilal leads Ali → `roots` lists Hamza (and anyone with no lead) with the nested members, `has_pin false` on Usman; a leaver is absent; 3 statements whatever the staff count; branch outside the owner's list → `404` (E6-TEAM AC4).
62. Cook (B17): a staff member with only the Cook role and no PIN can be saved with `reports_to` a lead (`200`) and appears in the team tree; on the hub they are absent from `GET /queries/staff-roster`, and `POST /auth/pin` with their `staff_id` → `404 STAFF_NOT_FOUND`, not counted as a PIN failure (00 §3.5 step 4).
63. Own admin role (B7 b): the owner removes the Owner role from their own linked staff row while another qualifying admin exists → `409 OWN_ADMIN_ACCESS { branch_ids }`, nothing written; the same edit on another person → `200`; a role PATCH removing `access-hub-admin` (or `manage-devices`) from the only role that gives it to the owner's row → `409 OWN_ADMIN_ACCESS`; marking themselves as left → `409 STAFF_LINKED_TO_OWNER { staff_id }`, nothing written (*As built, v1.1 (AD-20):* J-6, §6.4 and #101; v1.0.1 said `OWN_ADMIN_ACCESS`); the client's `errors.OWN_ADMIN_ACCESS` string is "You can't remove your own admin access. Call support…" in English and Urdu (E6 edge case; single owner, so no "another owner").
64. `StaffDirectoryApplied` v1 → v2 upcaster: a stored v1 payload upcasts to an equal v2 payload (fixture test, F D46, B18).
65. `PASSWORD_CHANGE_REQUIRED`: with `must_change_password` set on the row, every route in the route inventory under `/v1/admin/*` (01a's 19 and 01b's 13) answers `403`, including with an access token issued **after** the reset (the guard reads the row); `change-password`, `refresh` and `logout` answer normally.
66. Migration `0005` on a branch row with `day_stale_after_hours 72`, `day_min_gap_hours 24` reads 48 and 12 afterwards, `branches_day_settings` still holds; `set-branch-settings --day-stale-after-hours 49` exits 1, nothing written (B16).
67. `GET /v1/sync/config` sets `hub_last_seen_at` on both `304` and `200`, and `hub_synced_at` on `304` only; a hub that keeps reporting an old `config_version` (it rejects what it gets) moves `hub_last_seen_at` every poll and leaves `hub_synced_at` unchanged; `GET /v1/admin/branches` returns both; query counts 2 and ≤ 17 (B19, M6).

### 10.10a Added in v0.3
68. Day open and close (D-6): a session whose `manage-stock` scope is `my_stations` sends `OpenBusinessDay` and `CloseBusinessDay` → `403 PERMISSION_DENIED { permission: 'manage-stock', reason: 'outside_scope', required_scope: 'branch' }`, no event appended; the same commands with scope `branch` behave as 01a's tests (unchanged).
69. Own-admin fail safe (B7): an owner with `owner_users.staff_id` null removes the Manager role from another qualifying admin → `409 OWN_ADMIN_ACCESS { reason: 'owner_not_linked' }`, nothing written; a write that changes no one's `access-hub-admin` (a rename, a floor change) → `200`; after `seed-tenant` the link is set and the normal guard applies.
70. Migration `0005` on a database seeded by the v1.4 `seed-tenant` plus rows at the old limits (`day_stale_after_hours 72`, `day_min_gap_hours 24`, a 40-character name, idle 3 600 000): it commits, and afterwards a query per new CHECK and index (`staff_left`, `staff_name_len`, `roles_idle`, `roles_name_len`, `branches_name_len`, `branches_name`, `branches_day_stale`, `branches_day_gap`, `branches_day_settings`, `owner_users_temp_password`, `roles_default_key`, and the kept `role_permissions_check`) finds no violating row (B22).
71. `GET /admin/queries/stock` returns `manage_stock_scope` (`branch` or `my_stations`) for the session; the page hides **Start day**, **Close day** and the stale-day prompt for `my_stations` (page part, cited `[01b #71 page part]`).
72. **`link-owner-staff` first link (§6.15a, review 2 N3).** Owner with `staff_id` null, tenant with branches A and B. Link to the owner's row Y (a qualifying admin at A and B) with `--confirm-name` equal to Y's name → exit 0, `owner_users.staff_id = Y`, one `config_audit` row `owner_user` / `update`, `actor_kind 'cli'`, `before { staff_id: null }`, `after { staff_id: Y }`; test 69's write then gets the normal own-admin guard. **First link to a non-admin** (a Cook with no PIN; a cashier with a PIN but no `access-hub-admin`) → exit 1, link unchanged, no audit row. Unknown owner, a staff id of another tenant, a staff member who left, a row linked to another owner, a tenant with no branch → exit 1, nothing written. The same link again → exit 0, no audit row.

### 10.10b Added in v0.4 (hostile review 1)
73. **JWT guard (M1).** An access token issued before `reset-owner-password` → `401 JWT_INVALID` on `GET /v1/admin/staff`, `PATCH /v1/admin/staff/:id` and `POST /v1/auth/logout`; an access token issued before a change-password on another device → `401 JWT_INVALID`; the token returned by that change → `200`; a token whose `sub` has no `owner_users` row → `401 JWT_INVALID`. The guard adds exactly one statement to a request (query-count assertion on `GET /v1/admin/branches`: 1 route statement + 1 guard statement).
74. **Refresh and login racing a change or reset (M2, review 2 N1).** With a test barrier: (a) a rotating refresh holds the owner row (`FOR NO KEY UPDATE`) and has issued its successor and access token while change-password waits; after both commit, **the access token the refresh issued → `401 JWT_INVALID`** on `GET /v1/admin/staff`, and its successor refresh token → `401 REFRESH_TOKEN_INVALID`; (b) change-password holds the owner row while a refresh waits: the refresh → `401 REFRESH_TOKEN_INVALID`, no token issued; (c) (a) and (b) with `reset-owner-password` instead of change-password, also with the CLI's clock set 5 minutes ahead and 5 minutes behind the API's (no effect: no clock is compared); (d) a login that verified the old password and holds the owner row while a reset waits: after both commit, **its access token → `401 JWT_INVALID`** and its refresh token → `401 REFRESH_TOKEN_INVALID`; a login that verified the old password and waits behind the reset → `401 LOGIN_INVALID`, no refresh token inserted, account counter unchanged; (e) no deadlock in 50 interleaved runs of refresh against change-password.
75. **Temporary password expiry (M3).** Login with the temporary password at `+24 h − 1 ms` → `200`; at `+24 h` → `401 LOGIN_INVALID`, account counter +1 and per-IP failure counted; the CHECK `owner_users_temp_password` refuses `temp_password_expires_at` without `must_change_password`; a successful change sets `temp_password_expires_at` to null.
76. **Qualifying admin (M4).** (a) Branch A has the owner's linked row and a stock counter (`access-hub-admin` + `manage-stock` only): a role PATCH removing `manage-devices` from the Owner role → `409 OWN_ADMIN_ACCESS { branch_ids: [A] }`. (b) The same with `owner_users.staff_id` null → `409 OWN_ADMIN_ACCESS { reason: 'owner_not_linked' }`. (c) Branch C, where the owner's row does not work, has one manager and the stock counter: denying `manage-devices` to the manager → `409 LAST_ADMIN_REQUIRED { branch_ids: [C] }`, although the stock counter still holds `access-hub-admin`. (d) Adding a second manager at C first, then the same denial → `200`.
77. **`default_key` (M5).** Migration `0005` on a tenant seeded by the v1.4 `seed-tenant`: Owner, Manager, Cashier, Order taker get `owner`, `manager`, `cashier`, `order_taker`; no Waiter or Cook role is created; a tenant with two roles named "Manager" keys the smaller `role_id` only; no grant changes (row-by-row comparison of `role_permissions` before and after, ignoring the new `scope` column). A second role with the same `default_key` in one tenant → unique violation.
78. **B19 on the owner page (M6, page part).** `#/branches` shows "Hub checked in" and "Up to date"; with a response `hub_stale_after_ms` of 180 000, a gap of 180 001 ms shows the warning and 180 000 ms does not; with a fixture `hub_stale_after_ms` of 60 000, a gap of 90 000 ms warns (the page uses the response value, not a constant) (page test, both languages).
79. **Dual-written approver (M7).** A role created with `approver_role_ids [B, A]` stores `approver_role_id = A` (the first sorted); updated to `[C]` → `C`; changed to `allowed` → null; v1.4's `loadDirectory` SQL (kept as a fixture) run over these rows returns a directory the v1.4 `DirectorySchema` parses, with each `requires_approval` grant's single approver present (rollback of the approver move is safe; the `pin_hash` one is not, §7.4).
80. **Stale writes (M9).** Two tabs load the Cashier role; tab 1 removes `apply-refund` (`200`); tab 2 saves its whole grant list with its old `expected_version` → `409 CONFIG_STALE { entity: 'role', id }`, `apply-refund` still absent, no audit row. Same for a staff PATCH of `denied_permissions` and a responsibilities PUT. A person moved by B15 (another person left) has a new `version`, so a form opened before the move → `409`. A stale no-op body → `409`, not `200`.
81. **Lockout notice on refresh (m1).** After a lock, the owner's next rotating refresh returns `lockout_notice { locked_at, failed_count: 10 }` and clears it; the following refresh and the next login return `null`; a grace-window refresh (M49) returns `null` and clears nothing.
82. **Returning with no role (m2).** A person who left held only "Shift lead"; the role is archived (`200`, no active holder); `PATCH { expected_version, is_active: true }` → `422 CONFIG_REFERENCE_INVALID { field: 'role_ids', reason: 'role_archived' }`, nothing written; the same PATCH with `role_ids: [cashier]` → `200`.
83. **Approver roles in the directory (m3).** Branch B has cashiers and no manager; `loadDirectory(B)` includes the Manager role (named only as the Cashier grant's approver); on the hub, a cashier's `apply-discount` resolves `requires_approval` with `approver_role_ids [manager]`, not skipped.
84. **Approver skips on the hub (m4).** A grant with approvers `[known, unknown]` keeps `[known]` and lists `{ kind: 'approver' }` for the unknown one; a grant whose approvers are all unknown, or an empty list, is skipped with `{ kind: 'approver' }`; the rest of the directory applies.
85. **Lock modes (m5).** A directory write holding `tenants … FOR NO KEY UPDATE` (barrier) and a concurrent `POST /v1/admin/menu-items`: the menu create commits without waiting (asserted via `pg_locks` / a 1 s timeout); two directory writes still serialise (test 11).
86. **`issue-registration-code` (m6).** A new branch gets an active manager; not a manager who has left, not one with a denial of `access-hub-admin` or of `manage-devices`; `tenants.directory_version` +1; the CLI waits on a directory write holding the tenant lock; `--branch-name` equal to an existing branch name (other case) → exit 1, nothing written.
87. **`branch_ids` diff (m7).** A person at A and B with a lead and floors at A; `PATCH { branch_ids: [A] }` keeps the lead and floors at A, removes those at B, and leaves the `staff_branches` row for A untouched (same `ctid` before and after).
88. **Rename (m9).** Two concurrent renames of branches A and B to "Gulberg": one `200`, one `409 CONFIG_NAME_TAKEN { entity: 'branch' }`; a rename bumps neither `config_version` nor `directory_version` and writes one `branch` / `update` audit row; "gulberg" after "Gulberg" → `409`.
89. **Migration aborts loudly (m10).** `0005` on a database with a 41-character staff name, a 41-character role name, a 61-character branch name, two branches named "A" and "a" in one tenant, or a role idle of 90 000 ms: each case fails with the constraint's name, and nothing of `0005` is applied (`schema_migrations` unchanged, no new column).
90. **Concurrent change-password (m11).** Two identical change-password requests released together: one `200`, one `401 PASSWORD_INVALID`; the `200`'s tokens work; the stored hash verifies the new password; one audit row. A change-password that verified before a `reset-owner-password` committed → `401 PASSWORD_INVALID`, `must_change_password` stays true and the temporary password still works.

### 10.10c Added for decisions D-10 to D-14 (still v0.4)
91. **Credential version (review 2 N1, replaces v0.4's millisecond test).** A new owner has `credential_version 0`; login → JWT `cv: 0`, refresh-token row `0`. Change-password → `credential_version 1`; the returned pair has `cv: 1` and works; any token with `cv: 0` → `401 JWT_INVALID`, any refresh token with `0` → `401 REFRESH_TOKEN_INVALID`. A JWT with no `cv` claim (issued before the release) → `200` while the version is 0, `401 JWT_INVALID` after the first change. Reset → `2`. Two changes in the same millisecond still give two different versions.
92. **Threshold from the poll interval (D-11).** `GET /v1/admin/branches` returns `hub_stale_after_ms === 3 * CONFIG_POLL_INTERVAL_MS` (the test imports the constant from `@pos/events`); the hub poller schedules polls with `CONFIG_POLL_INTERVAL_MS` (fake timers: a poll at `t` and the next at `t + CONFIG_POLL_INTERVAL_MS`), and `apps/hub/src/sync/config-poller.ts` no longer declares its own interval constant (source check).
93. **New branch gets qualifying admins only (D-14a).** Tenant with the owner (Owner role), a manager (Manager role), a stock counter (`access-hub-admin` + `manage-stock`), a manager with a denial of `manage-devices`, a manager with no PIN and a manager who has left: `issue-registration-code --branch-name C` assigns the owner and the first manager only; `GET /v1/admin/staff?branch_id=C` lists those two.
94. **Duplicate names refused (D-14b).** Two qualifying admins named "Ali" and "ali " at other branches: `issue-registration-code --branch-name C` exits 1 and prints `Ali` with both `staff_id`s; no branch row, no registration code, no `staff_branches` row, `directory_version` unchanged, no name changed. After one is renamed in the owner app to "Ali R.", the same command exits 0 and assigns both. Three or more duplicates across two names: every duplicated name is listed.

### 10.10d Added for the answers to the D-decision questions (still v0.4)
95. **Corrective re-link (§6.15a, review 2 N3).** Owner linked to X (a qualifying admin at every branch): re-link to Y, also a qualifying admin at every branch, with the right `--confirm-name` → exit 0, `staff_id = Y`, one audit row `before { staff_id: X }`, `after { staff_id: Y }`, `actor_kind 'cli'`; afterwards removing Y's Owner role → `409 OWN_ADMIN_ACCESS`. **Re-link from a row that qualifies nowhere to a non-admin** (X lost its admin access by hand-edited data; target a Cook with no PIN) → exit 1, link unchanged, no audit row (the vacuous case of v0.4). Re-link to a row with no PIN, without `manage-devices`, with a denial of `access-hub-admin`, or that has left → exit 1.
96. **Renamed default roles change nothing on the hub (R5).** The hub fixture is applied twice, once as is and once with every role renamed (e.g. "Order taker" → "Bera", "Owner" → "Malik", "Manager" → "Incharge"; same `role_id`s and grants). For every staff member, `resolve` over every permission, `ttlFor`, `adminPermissions`, `GET /queries/session` permissions, the admin login roster membership, and the outcome of one command per permission class (allowed, `requires_approval`, `not_granted`, `denied`) are identical; only `role_names` display strings differ.
97. **Link target must qualify at every branch of the tenant (review 2 N3, replaces D-15's superset test).** Tenant with branches A, B, C; Y is a qualifying admin at A only (at B and C it is not assigned; denials are per person, not per branch, so a denial cannot make Y fail at B alone): first link and re-link to Y both exit 1 and the message lists B and C (names and ids), not A; nothing written. After Y is made a qualifying admin at B and C, the link exits 0 and is audited.

### 10.10e Added in v0.5 (hostile review 2)
98. **No deadlock on the owner row (N2).** Two logins of the owner released together → both `200`, no `40P01`, one counter reset each; two rotating refreshes of two different refresh tokens released together while `lock_notice_at` is set → both `200`, exactly one returns `lockout_notice`, no `40P01`; a login and a rotating refresh released together → both `200`. Each case 50 runs.
99. **`link-owner-staff` takes the tenant lock (N3).** (a) A staff `PATCH` that removes Y's `manage-devices` holds the tenant lock (barrier); the CLI linking Y waits; after the PATCH commits, the CLI exits 1 listing the branch. (b) The CLI holds the tenant lock having verified Y; the same PATCH waits; after the link commits, the PATCH → `409 OWN_ADMIN_ACCESS`.
100. **`--confirm-name` (N3).** Y is "Ali Raza": the flag missing → exit 1; `"ali raza"`, `"Ali  Raza"`, `"Ali Raza "` → exit 1, and the output shows Y's display name, role names and branches; `"Ali Raza"` → exit 0. Nothing written on any exit 1.
101. **Linked row cannot be marked as left (N3).** `PATCH { expected_version, is_active: false }` on the owner's linked row → `409 STAFF_LINKED_TO_OWNER { staff_id }`, nothing written, no audit row (also with `owner_users.staff_id` pointing at a row that is not a qualifying admin, built by hand); the same PATCH on any other person → `200`.
102. **No false `CONFIG_STALE` after the owner's own action (N4).** Open a person (`GET /v1/admin/staff`), set their PIN (`PUT …/pin` → `200 { staff }` whose `version` equals the GET's), then save a role change with the GET's version → `200`. Archive a role held by two people: the response's `changed_versions.staff` lists both with new versions; a save of either person with the listed version → `200`, with the old version → `409`. A leaver PATCH that moves two reports returns their new versions in `changed_versions.staff`.
103. **Archived station never makes the set stale (N4).** Station S has responsibilities; archive S (01a §6.9); `GET …/responsibilities` → set without S and a version; `PUT` with that version → `200 { responsibilities, version, changed_versions }`; S's rows are still in the table; restore S → the GET shows them again. A second PUT with the version from the first PUT's response → `200`.
104. **One builder, one hash (N4).** For a staff member, a role and a responsibility set, the `version` from the list `GET`, from the in-transaction compare (captured with a test hook) and from the write response are byte-identical; the builder gives the same version for rows whose `BIGINT`s come as strings (`"1730000000000"`) or numbers, whose arrays come in reverse order, and whose nullable values are `null`; it throws (test fails) on an `undefined` value. A source check finds no `sha256hex(canonicalJson(` call for these entities outside `versions.ts`.
105. **Roll-forward only is enforced (N5).** On a database whose `schema_migrations` holds `0005` and an extra row `0006_future.sql` that the build does not have, `migrate()` throws `MigrationUnknownVersionError` naming `0006_future.sql`, applies nothing, and the cloud process exits non-zero before listening; with the extra row removed, boot succeeds.
106. **`default_key` backfill aborts loudly (N6).** `0005` on a v1.4-seeded tenant whose "Manager" role was renamed "Incharge" → the migration fails with `default_key backfill incomplete (tenant: missing key): <tenant_id>: manager`, nothing of `0005` applied; a database with no tenants, or with every tenant intact, → commits.
107. **Guard read failure is never a sign-out (N9).** With the guard's `owner_users` read forced to fail (connection error, statement timeout): `GET /v1/admin/staff` and `POST /v1/auth/logout` → `503 SERVICE_UNAVAILABLE`, never `401`; the route handler is not called; once the read works again the same token → `200`. The owner app keeps the session and shows the cloud-unreachable state (page part).

### 10.10f Added in v1.9 (04 rows B-1, B-2) ⚠️ Changed by 04 (rows B-1, B-2)

108. **Void defaults on a new tenant (B-1).** `seed-tenant` → Cashier and Order taker have `void-item` `requires_approval` with approver Manager (`role_permission_approvers` row present) and `move-item-to-stock` `allowed`, scope `branch`; Owner and Manager unchanged; `default-roles.test.ts` lists follow (04 #32 seed half).
109. **Backfill `0013` (B-1; G-20).** On a tenant seeded without them: rows inserted as 108, approver rows present, `directory_version` +1 exactly once; a second run changes nothing; an archived `cashier` role gets nothing; with the manager role archived no `void-item` row is written; an existing `move-item-to-stock` `requires_approval` grant becomes `allowed` with no approver rows (04 #32 backfill half).
110. **Allowed-only (B-2; G-19).** `POST /roles` and `PATCH /roles/:id` with `move-item-to-stock` `requires_approval` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }`, nothing written — with approvers sent **and** with none (the allowed-only check runs before the approver check); `allowed` → 200.
111. **Editor (B-2).** The role editor's grant row for `move-item-to-stock` offers Not granted and Allowed only.
112. **Billing defaults on a new tenant (05 row B-2).** ⚠️ Changed by 05 (row B-2): `seed-tenant` → Owner holds every new `bills` permission `allowed`; Manager the same except `skip-blind-count` and `manage-fiscal-settings`; Cashier and Order taker as §6.15; `close-business-day` only Owner and Manager; `default-roles.test.ts` lists follow.
113. **Backfill `0015` (05 row B-2).** ⚠️ Changed by 05 (row B-2): on a tenant seeded without them: rows inserted as 112, approver rows present for the `requires_approval` grants, `directory_version` +1 exactly once; a second run changes nothing (the existing Cashier `apply-discount` is kept); an archived role gets nothing; every grant state tested (04 G1-7 pattern): `allowed`; `requires_approval` with its approver row; not granted (no row).
114. **Billing allowed-only permissions (05 row B-1).** ⚠️ Changed by 05 (row B-1): `POST /roles` and `PATCH /roles/:id` with any of the seven new allowed-only permissions `requires_approval` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }`, nothing written; `allowed` → 200; a role granting `close-shift-for-others` without `manage-own-shift` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.permission' }`; `take-payment` accepts `branch`, `my_floors`, `own_tables`.

### 10.10g Added in v1.10.2 (01a v2.7.4 MD-2) ⚠️ Changed by 01a v2.7.4 MD-2 (01b v1.10.2, owner 2026-11-23, STAB-7 review M-9)

115. **Default max delay on the owner settings wire (MD-2).** `PATCH /v1/admin/branches/:b/settings { max_delay_default_ms: 600000 }` → `200`, the `GET` returns `600000`, one `branch_settings` / `update` audit row whose `before` / `after` carry the field, `config_version` + 1; `{ max_delay_default_ms: null }` → stored `null` (no limit) and returned `null`, not `300000`; `0`, `59999`, `1800001`, `7200000` and `1.5` → **`400 VALIDATION_FAILED { field: 'max_delay_default_ms' }`** (⚠️ Changed by 01a v2.7.5 (01b v1.10.3, re-review F-1, F-2): fails on the v1.10.2 `422` and range; `1800000` → `200`; was (v1.10.2): "`0`, `59999`, `7200001` and `1.5` → `422 VALIDATION_FAILED …` (the code 01a MD-4 uses for the item field, owner 2026-11-23, review M-7)"), nothing written; the same value again → no-op (no audit row, no bump, S26); `BRANCH_ENGINE_SETTING_KEYS` lists the key, so the settings version / diff (`apps/cloud/src/modules/staff-roles/versions.ts`) changes when only it changes.

### 10.10h Added in v1.12 (⚠️ Changed by 01a v2.11 (B-2))

116. **Takeaway-counter settings on the owner settings wire (B-1).** `PATCH /v1/admin/branches/:b/settings { rush_open_orders: 30 }` → `200`, the `GET` and `GET /v1/admin/branches` return `30`, one `branch_settings` / `update` audit row whose `before` / `after` carry the field, `config_version` + 1; `4`, `101`, `15.5`, `null` → `400 VALIDATION_FAILED` with `issues[0].path = 'rush_open_orders'`; `{ takeaway_slip_on_send: false }` → stored, returned, audited, bumped; `"no"`, `null` → `400 VALIDATION_FAILED` with `issues[0].path = 'takeaway_slip_on_send'`; `5` and `100` → `200`; the settings `version` changes when only one of the new keys changes (as test 115); a new branch returns `15` / `true`; the same values again → `200`, no audit row, no bump. (01a v2.11 tests 215, 217 cover the snapshot side.)

117. **Business-day end on the owner settings wire (B-1; 02b v1.0.25 TK-8).** `PATCH /v1/admin/branches/:b/settings { business_day_end_local_ms: 12600000 }` → `200`, the `GET` and `GET /v1/admin/branches` return it, one `branch_settings` / `update` audit row carrying it, `config_version` + 1, the settings `version` changes; `0` and ~~`86399999`~~ `86340000` → `200`; `-1`, ~~`86400000`~~ `86340001`, `86399999`, `86400000`, `12630000` (not a multiple of 60 000), `1.5`, `null` → `400 VALIDATION_FAILED` with `issues[0].path = 'business_day_end_local_ms'` (⚠️ Changed by v1.12 hostile run 2 (01a run 2 OWNER default)); together with `day_stale_after_hours` in one PATCH → both written, one audit row; a new branch returns `14400000`; the same value again → no audit row, no bump. (01a v2.11 test 218 covers the snapshot side.)
118. **Pass default role (⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24)).** `seed-tenant` creates the Pass role (`default_key` `pass`, 5 min) with exactly `run-pass`, `mark-served`, `reprint-ticket` (`allowed`, `branch`); Cook keeps exactly `run-pass` + `reprint-ticket`. The §5.1c backfill on a tenant without a Pass role → one role, three grants, `directory_version` ~~+ 1~~ **+ 1 for the whole file** (also when the same run adds Owner's and Manager's `hand-over-unpaid`), and **every other role's `role_permissions` rows are ~~byte-identical~~ unchanged before and after, except the Owner's and Manager's new `hand-over-unpaid` row (test 119)**; a tenant that already has a Pass role and both `hand-over-unpaid` rows → nothing written, no bump; a tenant with an active custom role named "pass" gets "Pass point"; a tenant with active roles named both "Pass" and "Pass point" → the migration aborts with the guard's message naming the tenant, nothing applied; ⚠️ Changed by run 3 (R3-m-2): execute the migration SQL again in a separate transaction, bypassing the runner’s recorded-version skip → no data row written, no version change; the widened CHECK accepts `pass` and still refuses an unknown key; a hub directory apply then resolves `mark-served` `allowed` / `branch` for a Pass person and `not_granted` for a Cook.
119. **`hand-over-unpaid` (⚠️ Changed by v1.12 owner review (B-5, OR-7)).** In `PERMISSION_CATALOGUE` (group `orders`, scopes `['branch']`) and `ALLOWED_ONLY_PERMISSIONS`; ⚠️ Changed by run 3 (R3-m-4): on both role POST and PATCH, `requires_approval` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.grant_type' }`. An `allowed` grant with scope `my_floors` → `422 CONFIG_REFERENCE_INVALID { field: 'grants.N.scope', reason: 'scope_not_allowed' }` (⚠️ Changed by v1.12 hostile run 2 (R2-m-10)); `seed-tenant` gives it to Owner and Manager only; the §5.1c backfill on a tenant without it (and with a Pass role) → Owner and Manager rows, `directory_version` + 1, archived roles skipped; ⚠️ Changed by run 3 (R3-m-2): re-execute the SQL as in test 118 and assert the grant rows and version stay the same. The hub directory resolves it `allowed` / `branch` for a Manager. ⚠️ Changed by run 3 (R3-m-4): 05a test 52 covers listed-device masking and answering. ⚠️ Changed by run 3 (R3-M-2): an old hub applies the backfill directory and skips the unknown grant; after upgrade, polling the same version leaves it absent; the separate recovery bump reloads the directory and a listed Manager resolves it `allowed` / `branch`. ⚠️ Changed by run 3 (R3-M-3): a stale Owner / Manager version gets `409 CONFIG_STALE`; a same-bundle refetch that surfaces an unknown grant must never allow grant replacement, and after a full app reload an edit to another grant preserves `hand-over-unpaid`.

### 10.11 Acceptance table

| AC | Test |
|---|---|
| E6 AC1 create roles | 1, 15 |
| E6 AC2 catalogue | 1, 14 |
| E6 AC3 three grants + approver; denial per person | 12, 13 |
| E6 AC4 multi-role most generous | 12, 18 |
| E6 AC5 logged | 5, 58 |
| E6 AC6 default set; owner can modify or replace | 20, 16 |
| E6 AC7 last admin | 1, 11 |
| E6 edge: allowed + requires_approval → allowed | 12 |
| E6 edge: own admin role → blocked with a clear message | 63 |
| E0 PIN AC4 idle per role | 18 |
| E0 PIN AC7 PIN set/reset, internet | 3, 6, 58 |
| R3 staff ↔ branch | 2, 8, 30 |
| E6-TEAM AC1 one lead per branch | 57 |
| E6-TEAM AC2 no loops | 27 |
| E6-TEAM AC3 leaver's team moves up | 28, 29 |
| E6-TEAM AC4 team tree visible | 61 |
| E6-TEAM AC5 no permission from a line | 31 |
| B17 Cook team member without PIN | 62 |
| S38 responsibilities | 32–36 |
| M73 owner notice | 4 |
| Q9 change / forgot password | 37–44, 65 |
| 01a §6.7 settings endpoint | 45, 46, 59 |
| D-6 day open and close need branch scope | 68, 71 |
| B7 fail safe with no owner link, and its fix (`link-owner-staff`: first link or corrective re-link, only to a qualifying admin at every branch of the tenant, §6.15a) | 69, 72 |
| B22 no existing row breaks a new CHECK | 66, 70, 89 |
| Review 1 M1 tokens older than a password change refused | 41, 65, 73 |
| Review 1 M2 no session survives a change or reset | 43, 74 |
| Review 1 M3 temporary password expires | 75 |
| Review 1 M4 qualifying admin needs `manage-devices` | 76 |
| Review 1 M5 default roles found by `default_key` | 20, 55, 77 |
| Review 1 M6 additive directory, hub sync visible | 24, 67, 78 |
| Review 1 M7 approver move rollback-safe | 79 |
| Review 1 M8 single owner | 8, 17, 48, 63 |
| Review 1 M9 stale writes refused | 80 |
| Review 1 m1–m11 | 81–90 (m8 moot) |
| D-10 / N1 credential version | 74, 91 |
| D-11 staleness threshold from the poll interval | 78, 92 |
| D-12 Order taker and Waiter separate | 20, 77 |
| D-13 no support override; link and re-link only to a qualifying admin at every branch of the tenant (review 2 N3, replacing D-15) | 72, 95, 97 |
| D-14 new branch: qualifying admins, no duplicate names | 93, 94 |
| R5 no hub behaviour from role names | 55, 96 |
| Review 2 N1 credential version, access token from a racing login or refresh refused | 74, 91 |
| Review 2 N2 no owner-row deadlock | 74, 98 |
| Review 2 N3 link target qualifies at every branch, tenant lock, confirm-name, linked row cannot leave | 72, 95, 97, 99, 100, 101 |
| Review 2 N4 versions: PIN, cascades, archived stations, one builder | 102, 103, 104 |
| Review 2 N5 roll-forward enforced | 105 |
| Review 2 N6 backfill aborts on a gap | 106 |
| Review 2 N9 guard read failure is 503 | 107 |
| 04 B-1 void defaults, backfill; B-2 allowed-only ⚠️ Changed by 04 (rows B-1, B-2) | 108, 109, 110, 111 |

---

## §11. Build order

1. Cloud migration `0005_staff_roles.sql` (§5.1): read the real constraint names from `0001`/`0002` first. Tests 66 (migration part), 70, 77, 89, 106; and 00's cloud migrations runner refuses unknown applied versions (00 §5.2, §4.3 row 20): test 105.
2. `@pos/domain`: `PERMISSION_CATALOGUE`, `PERMISSION_SCOPES`, `Scope`, error codes (§9), F §6.2 rows appended. Tests 13, 14 (unit part).
3. `@pos/events`: directory schema v2 (§4.3.1), `StaffDirectoryApplied` v2 and its upcaster (B18), `admin/staff.ts` wire schemas (§5.3, with `version`). Test 64.
4. Cloud `loadDirectory` v2 (§4.3.1, §7.3), additive (keeps `approver_role_id`), approver roles from the list table. Tests 6, 21, 79 (directory part), 83.
5. Hub migration `0005_directory_v2.sql` (§5.2), `applyStaffDirectory` and `StaffDirectory` v2 (`resolve` scope, `floorsOf`, `leadOf`, `teamOf`, `stationsOf`), session and roster queries; approver drop/skip (B18 c). Tests 3, 12, 19, 22, 23, 24, 31, 36, 84.
6. Cloud staff routes §6.1–§6.4 with the directory write script (`FOR NO KEY UPDATE`, B8 check, `expected_version`), guards with the M4 qualifying-admin SQL (§3.4), B15, merged-row check and `branch_ids` diff. Tests 2, 7–11, 25–30, 56, 57, 58, 62 (cloud part), 63, 69, 76, 80 (staff part), 82, 85, 87, 101, 102, 104 (staff part). The version builder `versions.ts` (§5.3) comes first in this step.
7. Cloud role routes §6.5–§6.7, with the dual-written `approver_role_id`. Tests 1, 5, 15–18, 60, 79 (write part), 80 (role part), 104 (role part).
8. Responsibilities §6.8 and the 01a stock hook (§4.4 rows 9–13). Tests 32–35, 68, 71 (server part), 80 (responsibility part), 103, 104 (responsibility part).
9. Branches §6.9 (own script), §6.10, 01a §4.4 rows 3, 6–8, 14 (`hub_synced_at`, `hub_stale_after_ms`, `CONFIG_POLL_INTERVAL_MS`); `issue-registration-code` (§4.3 row 19). Tests 45–48, 59, 66 (CLI part), 67, 86, 88, 92, 93, 94; ⚠️ Changed by 01a v2.11 (B-2): 116, 117 (with the 01a v2.11 batch).
10. Owner auth: `credential_version` on `owner_users` and `owner_refresh_tokens`, claim `cv`, `FOR NO KEY UPDATE` on the owner row in login, refresh, change-password and reset, guard `503` on a failed read (review 2 N1, N2, N9); §6.11 (with the hash compare-and-set), §6.13 (login re-check, refresh lock order and notice, JWT guard owner-row read, 00 §6.24a, §4.4 row 1), §6.14 and §6.15a CLIs, runbook, redaction. Tests 4, 37–44, 65, 72, 73, 74, 75, 81, 90, 91, 95, 97, 98, 99, 100, 107.
11. `seed-tenant` defaults §6.15 with `default_key`, lookups by key; re-seed dev data. Existing tests that find a default role **by name** move to `default_key`: `apps/cloud/test/default-roles.test.ts` (`grants('Order taker')` and the others) and `apps/cloud/test/cli/seed-tenant.int.test.ts` (the expected role list and `byRole.get('Order taker')`), which also expect the six roles. The hub fixtures (`apps/hub/test/helpers/fixtures.ts`, `apps/hub/test/queries/admin-lists.int.test.ts`) keep "Order taker" only as a display name: the hub directory carries no `default_key`, and no hub code compares it. Tests 20, 62 (hub part). ⚠️ Changed by v1.12 owner review (B-4, OR-2; owner correction 2026-11-24): the Pass default role (`DEFAULT_KEYS` + `pass`, `default-roles.ts`) and the §5.1c backfill, tests 20, 118. ⚠️ Changed by v1.12 hostile run 2 (R2-m-3, R2-m-9): `@pos/domain/src/permissions.ts` `PERMISSIONS`, `GROUPS` (`hand-over-unpaid` → `orders`), `PERMISSION_SCOPES`, `ALLOWED_ONLY_PERMISSIONS`, `DEFAULT_KEYS` (+ `pass`); test 119. Existing tests re-baselined: `apps/cloud/test/default-roles.test.ts` (`holders('run-pass')`, `holders('reprint-ticket')` and `holders('mark-served')` gain `pass`) and `apps/cloud/test/cli/seed-tenant.int.test.ts` ("six default roles" → seven, the expected role list and name loop gain Pass). ⚠️ Changed by run 3 (R3-B-1): land the §4.2 `AlertRaised` v6 registry, upcaster, fixture and replay work with the shared permission contract before enabling the 02b request.
12. Team tree §6.12. Test 61.
13. Owner app views (§8), strings, Urdu todo; the 01a stock page's day actions under `my_stations` (§4.4 row 13). Tests 49–54, 71 (page part), 78.
14. Repository-wide checks: the role-name grep (R5), the renamed-roles hub run (R5), and the route-inventory / cross-tenant tests over the 14 new routes (D54). Tests 55 (exact scope, §10.9a), 96.

---

## §12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done
- Every numbered test 1–107 has one matching test; all pass in CI.
- 00 v1.5 and 01a v1.3 approved in the same change set as 01b; README updated.
- Release done in the §7.4 order (cloud first, then each hub); every branch shows "Up to date" afterwards (B19).
- No route returns `pin_hash`; redaction tests pass.
- Route-inventory and cross-tenant tests cover the 14 new routes (D54).

### 12.2 Endpoint checklist

| § | Route / CLI | Auth | Idempotency | Audit | Bumps | Tests |
|---|---|---|---|---|---|---|
| 6.1 | `GET /v1/admin/staff` | owner (JWT guard, §6.13) | — | — | — | 8, 73 |
| 6.2 | `POST /v1/admin/staff` | owner covering every branch (B8) | key | `staff/create` | directory | 2, 6, 7, 56, 57, 62 |
| 6.3 | `PUT /v1/admin/staff/:id/pin` | owner covering every branch (B8) | retry-safe; returns `StaffWire` with `version` | `staff/pin_set` | directory | 3, 25, 58, 102 |
| 6.4 | `PATCH /v1/admin/staff/:id` | owner covering every branch (B8) | no-op rule; `expected_version` (B23) | `staff/update, left, returned, reports_to_reassigned` | directory | 2, 7–11, 26–30, 63, 76, 80, 82, 85, 87, 101, 102, 104 |
| 6.5 | `GET /v1/admin/roles` | owner | — | — | — | 17, 80 |
| 6.6 | `POST /v1/admin/roles` | owner covering every branch | key | `role/create` | directory | 1, 13–15, 17, 60, 79, 119 (⚠️ Changed by v1.12 hostile run 2 (R2-m-9)) |
| 6.7 | `PATCH /v1/admin/roles/:id` | owner covering every branch | no-op rule; `expected_version` (B23) | `role/update, archive, restore` | directory | 1, 5, 11, 16, 18, 63, 76, 79, 80, 102, 104, 119 (⚠️ Changed by v1.12 hostile run 2 (R2-m-9)) |
| 6.8 | `GET`/`PUT …/branches/:b/responsibilities` | owner covering every branch | PUT whole active-station set; `expected_version` (B23); returns `{ responsibilities, version }` | `responsibility/update` | directory | 32, 33, 35, 80, 103, 104 |
| 6.9 | `PATCH /v1/admin/branches/:b` | owner covering every branch | no-op rule; unique index | `branch/update` | — | 47, 48, 88 |
| 6.10 | `GET`/`PATCH …/branches/:b/settings` | owner covering every branch | no-op rule | `branch_settings/update` | that branch's config | 45, 46, 48, 59, 115 (v1.10.2; v1.10.3), 116, 117 (⚠️ 01a v2.11 B-2) |
| 6.11 | `POST /v1/auth/change-password` | JWT (guard, §6.13) | hash compare-and-set under `FOR NO KEY UPDATE`; `credential_version` + 1 (§6.11) | `owner_user/password_change` | — | 37–40, 43, 44, 74, 90, 91 |
| 6.12 | `GET /v1/admin/branches/:b/team-tree` | owner, branch of the tenant | — | — | — | 61, 62 |
| 6.13 | `POST /v1/auth/login` (00, changed) | allowlist | — | — | — | 4, 41, 74, 75, 91, 98 |
| 6.13 | `POST /v1/auth/refresh` (00, changed) | allowlist | M49; owner row `FOR NO KEY UPDATE` first; `credential_version` equality | — | — | 42, 74, 81, 91, 98 |
| 6.13 | JWT guard (00 §6.24a, new; not a route) and `POST /v1/auth/logout` (00, guard only) | JWT | — | — | — | 65, 73, 91, 107 |
| §4.3 | hub `GET /queries/session` (00, changed) | device + session | — | — | — | 19 |
| §4.3 | hub `GET /queries/staff-roster` (00, changed) | device | — | — | — | 36, 62 |
| §4.4 | `GET /v1/sync/config` (01a, changed) | branch key | read | — | — | 21, 24, 67, 83 |
| §4.4 | `GET /v1/admin/branches` (01a, changed) | owner | — | — | — | 47, 67, 78, 92 |
| §4.4 | `OpenBusinessDay`, `CloseBusinessDay` (01a, changed) | admin session, `manage-stock` scope `branch` | `command_id` | — | — | 68 |
| §4.4 | `SetPrecookedStock`, `AddPrecookedStock`, `SetItemAvailability` (01a, changed) | admin session, `manage-stock` | `command_id` | — | — | 34 |
| §4.4 | `GET /admin/queries/stock` (01a, changed) | admin session, `manage-stock` | — | — | — | 34, 71 |
| 6.14 | CLI `reset-owner-password` (new) | shell (no session logging) + `SystemContext` | rerun issues a new password; `credential_version` + 1 | `owner_user/password_reset` (`cli`) | — | 41, 74, 75, 90, 91 |
| 6.15a | CLI `link-owner-staff` (new) | shell + `SystemContext`; tenant lock; `--confirm-name` exact | same link → no-op; first link and re-link only to a qualifying admin at every branch of the tenant, else exit 1 listing the branches (review 2 N3) | `owner_user/update` (`cli`, old and new `staff_id`) | — | 72, 95, 97, 99, 100 |
| 6.15 | CLI `seed-tenant` (00, changed) | shell + `SystemContext` | refuses duplicate | — | — | 20, 118, 119 (⚠️ Changed by v1.12 hostile run 2 (R2-m-9)) |
| §4.3 row 19 | CLI `issue-registration-code` (00, changed) | shell + `SystemContext` | reissue rules unchanged | — | directory | 86, 93, 94 |
| §4.3 row 20 | cloud migrations runner (00, changed; boot, not a route) | — | refuses unknown applied versions | — | — | 105 |

### 12.3 Open questions (developer)
- **D-1** *Decided 2026-10-27:* blocked (B7 b, test 63). *v0.4:* the message is "You can't remove your own admin access. Call support." (single owner, review 1 M8).
- ~~**D-2** `own_tables` is in the scope enum but on no permission~~ — closed by 02a v1.0 (B-3): defined as the seatings the person holds, offered by `mark-served`.
- **D-3** A stock counter must also hold `access-hub-admin` to open the stock page (00 M42). The hub admin home shows only what their other permissions allow (00 M89), so this gives no device or staff power, but the word "admin" may confuse owners. Alternative: a stock-only sign-in in 02's staff login. Review should decide.
- **D-4** Scope with mixed grant types (§3.3, test 12): the `requires_approval` role's wider scope does not apply "with approval" outside the `allowed` scope. 04 may want that; then `resolve` returns two scopes.
- **D-5** `config_audit`, `branches` and `role_permissions` constraint names in §5.1 follow PostgreSQL's naming rule; build step 1 verifies them against the database.
- **D-6** *Decided 2026-10-27:* day open and close need scope `branch`; `403 outside_scope` with `required_scope: 'branch'` (B20, §4.4 rows 12–13, tests 68, 71).
- **D-7** *Decided 2026-10-27:* `GET /v1/admin/branches/:branch_id/team-tree` (§6.12).
- **D-8** *Decided 2026-10-27:* team-membership roles are defaults only (no PIN, no permissions); no code branches on a role name (B17, §3.8).
- **D-9** *Decided 2026-10-27:* no client-version gate or clamp now; carried to 06 as "a rejected value never blocks the sync queue" (B22, §4.5, README carried-requirements table).
- **D-10** *Decided 2026-10-27:* the JWT carries `iat_ms` (Unix ms). The guard and refresh compare against `password_changed_at` in milliseconds with strict `<`: the guard compares `iat_ms`, refresh compares the refresh token's `created_at`. The token pair the change issues has both equal to `password_changed_at` and works; a token issued 1 ms earlier, even in the same second, is refused (§6.13, test 91). *Superseded in v0.5 (review 2 N1):* the comparison is an integer `credential_version` (claim `cv`, refresh-token column), equality, changed under the owner row lock; `iat_ms` is removed.
- **D-11** *Decided 2026-10-27:* the warning threshold is `3 × CONFIG_POLL_INTERVAL_MS` (shared constant in `@pos/events`, used by the hub poller; 180 000 ms today), sent by the cloud as `hub_stale_after_ms` (§8, B19, 01a §3.4, §6.7b; tests 78, 92).
- **D-12** *Decided 2026-10-27:* Order taker and Waiter are different jobs. `order_taker` joins the key set; the backfill keys the existing "Order taker"; `seed-tenant` creates Order taker and Waiter separately; a person doing both holds both roles, no mode (B17, §5.1, §6.15, README carried row for 02; tests 20, 77).
- **D-13** *Decided 2026-10-27:* own-admin removal is blocked by design; support explains it and tells the owner to give admin access to someone else if needed; **support has no override**. Runbook section written (§7.5). *Answered 2026-10-27:* `link-owner-staff` may re-link only to a row that is itself a qualifying admin, audited with the old and new `staff_id` (§6.15a, B7, tests 72, 95).
- **D-14** *Decided 2026-10-27:* (a) a new branch gets only qualifying admins (`access-hub-admin` and `manage-devices`, B7); stock counters are not assigned (test 93). (b) The CLI refuses when two assigned people share a name, listing the duplicates; the owner renames one and re-runs; no auto-rename (test 94). 00 §3.1 M57, §6.27; §4.3 row 19.
- **D-15** *Decided 2026-10-27:* a corrective re-link needs the new row to be a qualifying admin at every branch where the old row is one (a superset); otherwise exit 1, nothing written, the missing branches listed (§6.15a, B7, §7.5, test 97). *Superseded in v0.5 (review 2 N3):* the target must be a qualifying admin at every branch of the tenant (first link and re-link), under the tenant lock, with `--confirm-name`; test 97 rewritten.
- **D-16** *Closed 2026-10-28 as as-built (v1.1, AD-14; README R27):* §6.4 said "rules as §6.2 on the merged row"; the built PATCH checks **sent** fields as §6.2 does and trusts unsent ones, plus the merged-row rules §6.4 names (role-archived, B12, leads and floors at a removed branch). The two readings differ on no reachable stored state: a lead who leaves or is removed from a branch has their reports moved by B15 at that branch, so no stored lead row names a leaver; a role archive deletes its `staff_roles` rows; and a floor archived after it was assigned keeps its rows by v1.0 §3.2 rule 6. §6.4 states the built rule; README C4 carries it for new modules.
- **D-17** *Open (v1.1, AD-15):* the directory write script says `changed_versions` lists records "whose version the write changed by cascade"; the built leaver, branch-removal and role-archive paths list in `changed_versions.responsibilities` **every** branch where the person's rows were deleted, including a branch that lost only rows at archived stations, whose set version is unchanged (the client stores the same value, so it is harmless). *Verified 2026-10-28:* the listed version is built by the same builder as the §6.8 GET over active stations only (`ChangedVersionsCollector.resolve`, `write.ts`), so it equals the GET's version before and after the write, and no `responsibility` audit row is written (test `[01b §6, D-17]` in `apps/cloud/test/staff-roles/leaving.int.test.ts`). Not a bug; the wording ruling stays open. Either amend the rule to "may list a record whose version is unchanged" or change the code to list only changed sets.

- **D-18** *Known limitation, accepted for the pilot (owner 2026-11-09, 02p AD-34):* a lead without a PIN adds no zones to `my_zones` (the hub directory holds only staff with a PIN); give floor leads a PIN.

### 12.4 Deferred until needed

| Item | Trigger |
|---|---|
| Main and secondary role, capacity per role and person (Q20, Q21, R25) | The first module that reads them (02 stats or 07, P2) |
| Branch rename reaching the hub (hub shows its provisioned name) | An owner reports the old name on a hub screen; add `branch_name` to the snapshot (01a S28 c, optional field) |
| "Made by Arif" on a role (design S03) | Owner asks; read from `config_audit` |
| Manager cloud login with `manage-staff` | P2 (Q1) |
| E-mail password reset | An e-mail sender exists |
| Dropping `role_permissions.approver_role_id` and the wire's `approver_role_id` (dual-written in v0.4, B18 a, M7) | Every hub runs v2 code **and** the cloud no longer needs to roll back past 01b (it already cannot, B22); one release drops the column, its CHECK and the wire field |
| A second owner login (partner owners with some branches; per-person and per-branch coverage, `can_edit`, read-only views, owner selection in `issue-registration-code`, "Ask another owner") | The owner asks for a second login, or a partner joins (Q10 decided for P1: one owner, review 1 M8). Review 1 m8 (B15 moves people another owner may not cover) must be decided then |
| Audit viewer | 07 (Q5) |
| Pagination of the staff list | > 500 staff in a tenant |
| Per-hub config poll interval (today the shared constant `CONFIG_POLL_INTERVAL_MS`, B19, D-11) | A hub needs a different interval; then the hub reports its interval on each poll and the cloud computes that branch's `hub_stale_after_ms` from it |
| **Review 2 N7:** the cloud cannot see which hubs run directory v2 (a v1.4 hub applies the additive directory, gets `304` and shows "Up to date" while it does not enforce `my_stations`, D-6 or multi-approvers) | Before the first release that relies on a v2-only hub behaviour across branches (02 enforcing scopes, or 04 approvals with several approvers), **or** before the §12.4 drop of `approver_role_id`, whichever comes first. Fix then: the hub sends its directory schema version on the poll (one header), the cloud stores it on `branches`, S06 shows "Hub needs update" below 2 |
| **Review 2 N8:** "Up to date" warns during long editing sessions (`hub_synced_at` moves only on `304`) | The owner reports the warning on a healthy hub, or 07 turns the B19 warning into an alert. Fix then: also set `hub_synced_at` when a poll reports the versions the cloud sent in its previous `200` (store the sent pair, two columns); extend test 67 |
| **Review 2 N10:** `reset-owner-password` clears `lock_notice_at`, so a lock that happened before a reset is never shown | 07 adds owner security notifications, or the owner asks why they were not told about failed sign-ins. Fix then: the reset clears the counters and the lock but keeps `lock_notice_at` |
| Assign stock counting by today's duty/shift (whoever is on that station this shift), owner answer Q7 | A shift/duty-roster module exists |
| Editing reporting lines from the team tree (drag and drop) | The owner asks; v0.3 edits lines on the person |

---

## Owner questions for the visit

Plain language. All answered at the owner visit (2026-10-27); no [ASSUMPTION] tags remain for them.

**Still open**

None.

**Confirmed by the owner (2026-10-27), no longer assumptions**

1. When a cashier gives a discount, the manager approves it by default (§6.15).
2. A new Waiter and a new Cook start with no permissions; the ordering and kitchen modules add them (§6.15, B17).
4. Support reads the temporary password to you on a phone call, and you change it at first sign-in (B5, §6.14).
5. When a team lead leaves, their people automatically report to the lead's own boss, and you can change it afterwards (B15).
6. A stock counter changes stock only for their own station (B20, §3.6).
9. Two people at the same branch never share a name on the sign-in screen ("Ali R." / "Ali K.") (B12).
3. No support phone number for now: the owner app says "Call support." with no number; a number can be added later as an optional setting (§8).
7. Stock counting is assigned to a specific person or to whoever handles the station (a role on the station); by today's shift is for later (§3.6, §12.4).
8. 4 hours (240 minutes) is the longest anyone stays signed in while idle (B13).
11. Scopes as listed: their floors for taking orders anywhere and freeing a locked table, their team for approving voids, their stations for stock (§3.3). Asking staff outside your team for help (e.g. another order taker's waiters on the same floor) is a request they accept, not a permission (01d, §4.5).
12. An order taker is signed out after 15 minutes idle, the same as a cashier (B17, §6.15).

**Decided 2026-10-27 (review 1)**

10. One owner login per restaurant in P1; a partner owner who owns only some branches is deferred until one is needed (B8, §12.4).
13. Order takers take orders; waiters (helpers) serve. They are separate roles; someone who does both during a rush has both roles (B17, D-12).

---

## Applied in v1.3

The proposals of 2026-10-30 (designer decision Q8, `docs/design/open-questions/01c-menu-variants.md`, 01c-B03), approved by the developer, are applied in this version; their proposal text stays in v1.2.

| # | Applied in | What |
|---|---|---|
| P1 | §8 row "Edit forms (staff, role, stock counting)" (B23) | The stale-save warn banner ("Changed elsewhere", body text, **Reload**); the draft stays editable and copyable until Reload; never auto-retry; Reload discards the draft; key `errors.CONFIG_STALE` text replaced. Server behaviour unchanged; the client never resends the kept draft with the old version. One pattern shared with 01c (01c v1.1 §8) |
| P2 | §8 error mapping | `CONFIG_STALE` → the P1 banner (wording otherwise unchanged) |
