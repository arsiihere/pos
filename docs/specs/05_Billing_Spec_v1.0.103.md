# 05 Billing — v1.0.103

## Final with PRA / Final bill — build details (lane FB2, coordinator 2026-12-20)

**v1.0.103 — DRAFT (build detail of the APPROVED v1.0.101 rows, written spec-first at the coordinator's order 2026-12-20; the owner approves the version).** On **v1.0.101** (rows FB-1 – FB-11), which stays in force unchanged. v1.0.102 is left to the parallel `qa-money` lane, and the number is fixed at merge. Markers "⚠️ Changed by 05 v1.0.103 (row FB-n)". Tax rules are **unchanged**.

| Row | Change |
|---|---|
| **FB-12** client read (FB-8) | `GET /queries/fiscal-status` (§6.27) gains **`final_choice: { available, authority, by_order_type, override, no_code_mode_ids }`**, read from the applied config and the caller's grant with **no new statement** (still 3). The fields: **`available`** = FB-1's (adapter ≠ `none` ∧ after `switched_at`). **`authority`** = the uppercased adapter key (v1.0.101 "PRA" rule), `null` when the adapter is `none`. **`by_order_type`** = R-46's default per order type (`fiscalize_by_order_type` ∧ `available`). **`override`** = the caller's grant of `close-bill-system-only` (`'allowed' \| 'requires_approval' \| 'not_granted'`). **`no_code_mode_ids`** = the active modes with no authority code for the adapter (empty when not available). The client's buttons, on desk PayCol, takeaway PayPanel, BillScreen and RiderSettle (12 FB-D1), follow FB-8. When not available: one **"Final bill"** button, which sends no `fiscalize`. When available, the order type's default is the **primary** button. Default "Final with {AUTHORITY}": that is the primary, and it sends `fiscalize: true`; the secondary "Final bill" sends `fiscalize: false` and is shown only when `override ≠ 'not_granted'`. Default "Final bill": that is the primary, and it sends `fiscalize: false`; the secondary "Final with {AUTHORITY}" sends `fiscalize: true` and is always shown. **05-Q4:** "Final with {AUTHORITY}" is **greyed**, with the line "This payment has no {AUTHORITY} code", while the split holds a live payment (or the cashier's chosen method) in a mode of `no_code_mode_ids`. An older hub (no `final_choice`) → one "Final bill" button that sends no `fiscalize` (today's close). Test FB-t7 (client) + FB-t12 (the read). |

### Tests

| Test | What |
|---|---|
| FB-t12 | `fiscal-status.final_choice`: adapter `none` → `{ available: false, authority: null, by_order_type all false, no_code_mode_ids: [] }`; FAKE after `switched_at` → `authority: 'FAKE'`, the defaults, `no_code_mode_ids: ['voucher']`; the cashier `not_granted`, the manager `allowed`; statements still 3. |
