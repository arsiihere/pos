# 07 · Owner View · Features audit (Phase 1 a + c + d)

Read only. Nothing was designed, and no spec or code was changed.

**Versions read**
- Spec: `build/07-owner-view` @ `c6178015`: `07_Owner_View_Spec_v0.9.1.md` (READY FOR PLAN), the 8 reviews `docs/reviews/07_*.md`, and the plan `docs/plans/07-owner-view-plan.md`.
- Code: the same branch (base `main` @ `a5a2334`).
- 05-desk hand-off docs: these are not on main (only `build-shots/`), so they were read from `origin/lane-05-desk/design`.
- **Not found anywhere:** `updated-designs/` and a `01c` hand-off. `docs/plans/ui-pulse-status.md` D1 says they stayed uncommitted on the designer's machine. The built Pulse shell (`features/owner/Shell.tsx`, `packages/ui-kit`) is used as their stand-in. See d-1.

## Owner notes, 12 Dec, after Phase 1 (binding; these win)

| # | Note | Effect on this file |
|---|---|---|
| ON-1 | d-10 status read, d-12 `after_print` flag + rule → evidence pointer, d-20 clock-hour baseline, d-2 / d-3 01a Dashboard nav + landing, d-5 Free items = the desk's net figure, d-8 open-bill amount: **coming in spec 07 v0.9.2**. Design them as if they exist, marked "spec v0.9.2". | d-2, d-3, d-5, d-8, d-10, d-12, d-20 → resolved by v0.9.2 |
| ON-2 | Void is never labelled just "Voids". It is always **"Void value (not on the Z)"**, and the Total leakage help text says so. | d-4 → wording fixed. On screen the Z is called the day report (F-1). Phase 4 uses the desk's Urdu for "day report". The English label stays as the owner wrote it. |
| ON-3 | 9 AM: when today's session is new or quiet, Home shows a **"Yesterday" card** on top. Journey 1 = **1 tap**. | Journey 1 |
| ON-4 | "Open in Audit log" and hour-of-day across a range are **DEFERRED**. The evidence row (who / when / how much / reason) is the end of the drill. | d-13, d-14 → deferred. Journeys 5 and 7 end at the evidence row and per-date bars. |
| ON-5 | Reuse the desk's wording and Urdu strings wherever a figure is shared. | d-7, d-16, d-17, d-21 |
| ON-6 | There are no `updated-designs` / `01c` files: use the built Pulse shell + `packages/ui-kit` unless zips arrive. | d-1 |

Legend: **H** = hub admin page `/admin/owner/` (restaurant Wi-Fi) · **C** = owner app (cloud) · phone 390×844 · tab-P 800×1280 · tab-L 1280×800 · desk 1920×1080 (from 1366).

---

## a) Screen list from 07 §8

### a-1. Hub admin home additions (vanilla `apps/hub/src/admin/page.ts`, not the React entry)

| Item | Devices | Data source | Actions | Permission | States the spec implies |
|---|---|---|---|---|---|
| **Owner view tile** + side-nav link "Owner view" (`MODULE_PAGES` row `ownerView`, icon `chart`) | desk, phone (phone: under "Other jobs") | `ctx.links.ownerView` (`existsSync`). The row has `query: null`, so **the tile gets no status line** | Open `/admin/owner/` | `view-reports` (allowed or requires_approval) | Hidden without the permission. Hidden if the build is absent |
| **Owner sync status line** (§7.4) | desk, phone | ⚠ **No read is specified** (see d-10). It needs `owner_sync_state.status` + `status_at`, the last push time, and the count of set-aside docs (`push_error`) | — | ? (not stated) | "Up to date · 2 min ago" · "Offline since …" · "Key refused" (`unauthorized`) · "Reset required" (+ banner text from §7.2) · "N days not accepted" (set aside) · `STALE` hint "Owner sync may need Reset (was this hub restored?)" |
| **Reset owner sync** button + confirm dialog + result | desk, phone | `POST /admin/owner-sync/reset` → `{ generation }` | Reset → confirm → result | `close-business-day` (Y-2) | idle · confirming · working (up to 25 s mutex + 20 s cloud) · done · 503 "cloud unreachable, nothing changed" · 403 |

### a-2. Owner view screens (shared React, `features/owner-view/`, two adapters)

| Screen | Devices | Read + fields | Actions | Permissions | States |
|---|---|---|---|---|---|
| **App landing** (C only) | phone, tab-P, tab-L | `allowed_branch_ids.length` | — | owner JWT | 1 branch → Home. Several → All branches |
| **All branches** (C only) | phone, tab-P, tab-L | `/v1/admin/owner-view/branches?business_date` → one card per allowed branch: Sales vs usual, Total leakage, Needs-your-eye count, Not-live state; **plus a combined total** | Pick date · open a branch's Home | owner JWT, own branches only | normal · one branch Not live · one branch with no history ("Not enough history yet") · one branch building · no ranking · **no session picker** (date only, d-27) |
| **Header** (on all 3 tabs) | all | H: `owner-days` (newest 62 sessions: status, Sales, bills, push state, `building`). C: `/days` (newest 62 visible sessions + `earlier_hub`). "As of": H `owner_days.built_at`; C `owner_days.as_of`, `branch_owner_sync.last_push_at / last_hub_time / open_as_of`, `branches.hub_last_seen_at` | Branch (C, several branches) · session picker · back to All branches | — | open vs closed session · **Day 2** on one date · **From an earlier hub** chip · "Not closed (earlier hub)" · **Not live**: "Hub offline" / "Data delayed" (C only) · "Hub clock off by N min" (C) · building |
| **Home tab** | all | `owner-home?business_day_id` / `/home` → `.home` = `composeOwnerView(…)`. Fields: `money.sales_minor`, `sale_tax_minor`, `sale_service_charge_minor`, `unrefunded_credits_minor`, `bills`, `bills_average_minor`, `hours[]`, `h_over`, `order_type`, `by_mode[]`; Σ `leaks[kind].value_minor`; rules output (E-rows); baseline (≤ 4 same weekdays); `live.open_bills`, `live.flag_minutes`, `live.to_verify`, `live.fiscal` | Tap a Needs-your-eye row → its evidence · tap a KPI → its tab | — | **building** "Preparing older days (N left)" (`200 { building: true, left }`) · **not enough history** (< 2 baseline dates) · Not live · earlier hub · Day 2 · **empty day** (0 bills) · open (delta at the same elapsed hour) vs closed (whole day) · "All clear so far" · > 12 rows → "N more" · the open-session note "Rs N of returns not yet refunded; Sales will drop by this at close" · 404 `BUSINESS_DAY_NOT_FOUND` · read error |
| **Sales tab** | all | `owner-sales?from&to` / `/sales` → `.sales`. Fields: `money.*` merged, `hours[]` (one date) or per-date bars (range), `order_type`, `by_mode[]`, `takings[]` (payments by staff), `taxes[]`, `items[]` (`units`, `sales_minor`, `cost_minor`, `uncosted_units`), categories (from `items.category_id` + `names.categories`) | Range chips: Today · Yesterday · 7 days · 28 days · custom ≤ 31 | — | one date (hourly) · range (per date; average labelled "average across days") · **> 31 dates → 400 `VALIDATION_FAILED {field:'to'}`** · items empty (`dayRows` empty) · older `schema_version` doc → "—" per missing section · range with an earlier-hub date |
| **Leakage tab** | all | `owner-leaks?from&to` / `/leaks` → `.leaks`. Fields: `leaks[kind]` {`value_minor`, `count`, `by_requester`, `by_approver`, `by_reason`, `unattributed_minor`}; `evidence[kind][]` ≤ 50 {`at`, `ref`, `label`, `value_minor`, `requester_id`, `approver_id`, `reason_code`}; `cash.shifts[]`; `live.to_verify`; `waste.by_reason`, `waste.by_item` | Open a kind → its split + evidence · (H only?) open in Audit log (d-13) | — | 9 kinds: discount · comp · reopen · return · void "not on the Z" · unpaid handover · cash short · not received · waste · "Other" (unattributed) · **≤ 50 newest + count** · view cap 200 rows on merge · payments to check: live only (closed day → "—, only for the open day") · empty kind |
| **Session picker** (sheet) | all | same as the header list | Pick a session | — | 62 newest · Day 2 rows · open / closed · earlier hub · building · pushed state (H) |

### a-3. States the spec implies, cross-checked

| State | Where it comes from | Screens |
|---|---|---|
| Building "Preparing older days (N left)" | `owner-home` 200 `{ building, left }`; worker backfills one closed session per tick | Home, picker rows |
| Not enough history yet | OQ-4: fewer than 2 same-weekday closed dates | Home deltas, All branches card, Sales baseline line |
| Not live / Hub offline / Data delayed | E15′ (cloud only); `hub_last_seen_at` picks the wording | header badge + a Needs-your-eye row (high) |
| From an earlier hub | R3-M-7 visibility; `earlier_hub` flag | header chip, picker rows, range bars |
| Not closed (earlier hub) | compose, for an earlier-hub session that never closed | Home |
| Day 2 session | two `BusinessDayOpened` on one date (05 R-85) | picker, header, the hourly series joined by offset hours |
| Reset required | `owner_sync_state.status` | hub status line + banner |
| Hub offline (hub page) | `status = 'offline'` | hub status line "Offline since …" |
| Empty day | 0 bills | Home, Sales |
| 31-day range | `to − from` ≤ 31 dates | Sales, Leakage chips |
| Open vs closed session | `meta.closed`; `live` only on open | everywhere; "Payments to check", E2, E7, E10 pending: open only |
| "—" with a reason | older `schema_version`; a missing section; `live` absent | every figure |

---

## c) The 8 owner journeys, as the spec defines them

Assumptions:
- The owner app opens on Home (1 branch) or All branches (several).
- A Home read with no `business_day_id` gives the newest session.
- "Tap" = one deliberate touch. Scrolling is counted separately.

| # | Journey | Steps (spec-as-written) | Taps (1 branch / 3 branches) | Hub desk | Holes |
|---|---|---|---|---|---|
| 1 | **9 AM: how did yesterday go?** | Open → (3 br: All branches, date → yesterday shows the 3 cards + total) → open branch → Home shows today's open session (breakfast since 07:00) → session picker → yesterday → KPIs (Sales vs usual, Bills, Avg, Total leakage) + Needs your eye | **2 / 3** (picker + pick; + a branch card) | 2 | At 9 AM, Home shows *today* (2 h old), not yesterday. The answer to "how did yesterday go" is one sheet away |
| 2 | **1:30 PM: is today normal?** | Open → Home (today) → Sales vs usual Friday at the same elapsed hour + one sentence; E7 rows "Table 4 · open 52 min" | **0 / 1** | 0 | "Same elapsed hour" counts from the **session open**, not the clock (d-20) |
| 3 | **Cashier Rs 2 400 short (E1)** | Home → E1 row (high, ≥ Rs 2 000) → Leakage, cash per shift: "<staff> shift", expected, counted, difference, sign-off state, `reason_code` | **1 / 2** + scroll | 1 | Works. The reason is a code from the 05 patch; it needs the desk's `shift.r.*` words |
| 4 | **Discounts 1.5× usual (E4)** | Home → E4 row → Leakage discount card: by requester, by approver, by reason → its evidence list (bills, ≤ 50) | **2 / 3** (row + "See bills") | 2 | Evidence = label, Rs, who, approver, reason. Fine |
| 5 | **Void after the check was printed (E6)** | Home → E6 row → Leakage void (or reopen) card → evidence → **(hub only) open in Audit log** | **2 / 3**, but it **can't land on the exact row** | 2 + ? | ⚠ The evidence rows carry no "after print" flag, and rule rows carry no `ref` (d-12). ⚠ There is no route from `/admin/owner/` to the Audit log (d-13) |
| 6 | **3 branches: compare today, open the weak one** | Landing = All branches (cards + total, fixed order, no ranking) → tap the weak card → Home | **– / 1** | n/a (hub = one branch) | Cards in a fixed order; the owner scans 3 cards. Fine at 3 |
| 7 | **Last 7 days: by hour, method, items, tax** | Home → Sales tab → "7 days" → per-**date** bars, payment methods, items, tax by class | **2 / 3** + scroll | 2 | ⚠ "By hour" across 7 days doesn't exist: a range shows per-date bars only (d-14) |
| 8 | **Hub went offline / was restored** | C: header "Not live" badge + E15′ row appear by themselves; earlier dates show "From an earlier hub". Hub: admin home status line → **Reset owner sync** → confirm → result | C **0**; Hub reset **2** | 2 | ⚠ The status line has no read (d-10) |

Totals (spec-as-written): **9 taps** for 1 branch (7 journeys; #6 needs ≥ 2 branches) and **16 taps** for 3 branches (8 journeys), plus 2 on the hub reset. Phase 4 will set a ≤ 2-taps-to-evidence target per journey and recount on tablet and desk.

---

## d) Conflicts and holes between spec 07 and what is built

Severity: **B** = blocks a correct screen · **M** = a number would disagree with the desk or be misread · **m** = minor / naming.

| # | Sev | Conflict / hole | Spec 07 says | Built today | Proposed handling |
|---|---|---|---|---|---|
| d-1 | M | **Pulse hand-offs `updated-designs/` and `01c` are not in the repo** | "Match 00, 01a, 01b, 01c and updated-designs/" | Only `00`, `01a`, `01b` (pre-Pulse frames; the 01a phone frame still draws a bottom tab bar) + the built Pulse shell | Design against the **built** shell (`Shell.tsx`: side nav / phone drawer, `AppBar`, `BranchSelect`) and `packages/ui-kit`. Please attach the zips if they differ |
| d-2 | B | **Owner app landing** | §8: 1 branch → Dashboard; several → All branches → Dashboard. "Handoff row for 01a §8.1" | `App.tsx`: 1 branch → `#/menu`; several → the picker, or `#/floors` when a branch is remembered (01b R4-2) | Needs the 01a row named in §8. GAPS row: landing + where the picker goes |
| d-3 | B | **No place for the Dashboard in the owner shell** | Tabs Home · Sales · Leakage | The side nav has only "Menu" and "Restaurant" groups; the brand says "Restaurant setup" (`owner.title`) | GAPS: a top "Business" group (Dashboard, All branches) above "Menu"; brand sub becomes the app name. 01a/01b nav row |
| d-4 | **M** | **"Voids" Rs differ from the desk** | Void = `refund_minor`, else units × `unit_price` (read 9), labelled "Void value (not on the Z)"; read 9 has no `held_removed` | Z/X `voids[].value_minor` = Σ `refund_minor` only ("a void without refund is worth 0", `report.ts:316`); the desk adds `held_removed` under Voids | Same word, different number. The owner view must never say just "Voids": use "Value of voided food (not on the day report)". GAPS: should `held_removed` be a leak kind? |
| d-5 | **M** | **"Free items" Rs differ** | comp = report `comps.value_minor` (gross) | The desk shows `comps.value_minor − comps.removals.value_minor` ("Charge it again" nets out, 05 QA17-14) | GAPS to 07 §3.4: comp = net of removals, as the desk; else the owner sees a bigger figure than the manager |
| d-6 | M | **Average bill rounding** | `bills_average_minor` (paisa) | The desk shows whole rupees (05 QB-11) | UI-only: round as the desk does (`minorOf(majorOf())`) |
| d-7 | m | **Sales label** | "Sales" + help line | The desk says "Sales after returns" (`today.net`) | Use the desk's words for the same figure: "Sales after returns" (UI-only); keep 07's help line under it |
| d-8 | M | **Open bills: no Rs** | `live.open_bills` = kind, label, `opened_at`; E7 only | The desk shows "Still open Rs 22 086 · 6 bills" (§6.2 due) | The owner can't see money still on tables. GAPS: add `due_minor` to `live.open_bills` (05 §6.2 already has it) |
| d-9 | m | **Open bill labels differ by design** | Templates: "Table 4", "#23", "Parking SEDAN" | The desk shows the identifier with the plate ("LEA 4471") and "T4 + T5" | Intended (OQ-6). Frames add a one-line note so a manager doesn't report it as a bug. "+N joined tables" was cut (run 5 row 8) |
| d-10 | **B** | **Hub status line has no data** | §7.4 lists the 5 texts on the admin home | No §6.1 read returns `owner_sync_state` or set-aside counts; the `MODULE_PAGES` row has `query: null` | GAPS to 07 §6.1: an `owner-sync` status query (1 statement) used as the tile's `query`, so the status line rides the existing tile mechanism |
| d-11 | m | **Payment methods: no kind, no change** | `by_mode [{mode_name, net_minor}]`; `change_minor` cut (N-8) | The desk translates "Card", names the bank ("Card · Meezan"), shows wallets' to-verify and change given | The owner view shows `mode_name` as configured (no translation). Change is dropped. Accept, or GAPS: `kind` per mode |
| d-12 | **M** | **E6 can't drill to the exact row** | E6 fires per session; the evidence row has no "after print" field; rules output has no `ref` | The desk's Money trail flags "after bill printed" per row (D-26) | GAPS to 07 §5.3 / §3.6: `evidence[].flags: ['after_print']` and `rule.ref` → the drill highlights the row |
| d-13 | M | **"Open in Audit log" has no route** | Not in 07 at all | The Audit log is a staff-app screen (`#/audit`, `view-audit-log`); filters by date / staff / action, with no row link | GAPS (07 §8 + 04 §8): a link with the filters prefilled (date, staff, action); hub only, shown with `view-audit-log`. Or drop it from journey 5 |
| d-14 | m | **No hour-of-day across a range** | "Ranges show per-date bars" | — | AC 1 "hour" holds per date only. GAPS (PROPOSED): a summed hour profile for a range ("7 Fridays by hour") from `hours[]`, merged by offset hour |
| d-15 | m | **Day 2 naming** | "Day 2" | The desk says "8 Dec · DR-0002" (`dayHeader`) and "Closed · 10 Dec · DR-0001" | UI-only: reuse `dayHeader` / `reportLabel`. An open Day 2 takes the previous session's `z_no` + 1 from the session list |
| d-16 | M | **Vocabulary** | "comp", "X", "Z", "variance", "unpaid handover" | Desk plain words: "Free items", "Today so far", "day report", "Cash difference", no X / Z on screen | All labels use the desk words. New `owner_view.*` keys only where the desk has none |
| d-17 | M | **Urdu coverage** | "Urdu RTL everywhere" | The owner app has 923 keys without Urdu (ui-pulse-status); the desk's `strings.gen.ts` has en + ur for every `today.*`, `trail.*`, `shift.r.*` | Reuse the desk's Urdu for shared figures. Every new `owner_view.*` key ships en + ur, with native review |
| d-18 | m | **Two style layers** | "kit parts" | The desk uses `dk-` / `tk-` (`staff-05-desk*.css`); the owner app and admin pages use `pos-` (`bundle.css`) | The owner view uses `pos-` + one new prefixed file (`pulse-07-owner.css`, `ov-`) that borrows the desk's KPI / card look with tokens only |
| d-19 | m | **Item sales wording differs from Food cost** | "Item sales (by order day, before tax)" + the §3.3 help text | The Food cost page says "Sales (by order day)" with a different note (`food_cost.sales_note`) | Two explanations of one difference. Phase 4 uses 07's text; GAPS row to 08 to align |
| d-20 | m | **Baseline hour is from the session open** | `floor((t − opened_at)/1 h)` | — | "Usual Friday by 1:30 PM" is really "by 6 h 30 min after open". If open times differ by an hour, the delta misleads. Frames say "after opening"; GAPS: compare by clock hour |
| d-21 | m | **Reason words** | `reason_code` raw | The desk has `shift.r.*`, `disc.r.*`, `reopen.r.*`, `ret.r.*`, `audit.reason.*` keys (en + ur) | Reuse the desk's reason maps (`REASON_PREFIX`, `MSG_PREFIX` in `manager-live.ts`) |
| d-22 | m | **No way back from the hub page** | `/admin/owner/` is a new entry | The Food cost entry (same pattern) has an `AppBar` with no link back to `/admin/` | Add a back link to the hub admin home (UI-only) |
| d-23 | m | **"Last backup time" (D22)** | Deferred to 06 (§12.3) | — | Not in the launch frames |
| d-24 | m | **The OA-5 promise** | 07 is that promise | 05-desk CHANGES OA-5: "owner live view / summary later (cloud)" | Covered by 07; nothing to add |
| d-25 | m | **`CLAUDE.md` names foundation v1.15** | 07 inherits v1.18 (§12.5 note 1) | — | Owner note only |
| d-26 | m | **A second "Not live" signal** | E15′ is a high rule **and** the header badge | — | One signal, two places. The rule row links to the header explanation; it doesn't count toward "N things to look at" |
| d-27 | m | **All branches has no session picker** | `/branches?business_date` | — | A date holding two sessions combines them per branch. Fine; the frame says "both days of 8 Dec" |
