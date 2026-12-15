# 07 · Owner View · Gaps: proposed spec rows

These frames use data that spec 07 v0.9.1 does not give. Each such use is listed here as a proposed row.

- Rows **G-1 to G-7** are the owner's v0.9.2 items (A1–A7). The frames are marked **"spec v0.9.2"** through their `data-src` stickies (`… (v0.9.2 A#)`).
- Rows **G-8 onward** are new: the design found them. They are **PROPOSED** until spec 07 takes them.
- Nothing here reopens a §0 ruling.

## Owner decisions on these rows (12 Dec, 03:00; binding)

| Row | Decision | Effort | Result |
|---|---|---|---|
| G-1 to G-7 | v0.9.2 (A1–A7) | — | **TAKEN** |
| G-3 | Rule as proposed: whole clock hours + the current hour pro rata; label rounded down to :00 / :30 | — | **TAKEN** (goes into v0.9.2 A3) |
| G-8 | Home read carries yesterday's closed-day summary | S | **TAKEN** |
| G-9 | Cloud day list carries Sales | S | **TAKEN** |
| G-10 | Per-kind usual in `.leaks` (same docs, compose arithmetic, no new statement) | S | **TAKEN** (rule: take if S) |
| G-11 | `live.fiscal.acked` (one field the 05 report already has) | S | **TAKEN** (rule: take if S) |
| G-12 | Tax authority name from config | M (05 config + desk strings) | **DEFERRED**. The pilot keeps "PRA" (desk key `today.fiscal`) |
| G-13 | `/admin/owner/` back link to Hub admin | S (UI) | **TAKEN** (rule: take if S) |
| G-14 | Reset disabled with a reason while offline / key refused | S (UI) | **TAKEN** (rule: take if S) |
| Urdu | The 190 drafts are reviewed by the owner; `urdu-todo.md` is the checklist | — | Owner |

## Coming in v0.9.2 (owner-approved, 12 Dec)

| # | Owner item | Target | Proposed row (what the frames assume) | Frames |
|---|---|---|---|---|
| G-1 | A1 | 07 §6.1, §7.4, §8 hub wiring | `GET /admin/queries/owner-sync-status` (`requireViewReports`; ≤ 2 statements) → `{ status: 'ok'\|'offline'\|'unauthorized'\|'reset_required', status_at, last_pushed_at, set_aside: n, stale_hint: bool }`. It is the `MODULE_PAGES` row's `query` for `ownerView`, so the tile shows the status chip through the existing tile mechanism. The same answer feeds the "Owner sync" row on home. | HubHome*, HubSyncStates, HubHome__390 |
| G-2 | A2 | 07 §5.3 `evidence`, §3.6 rules | `evidence.void[]` gains `after_print: boolean`; every rule row gains `ref: { kind, ref }` (a leak kind + an evidence `ref`, or `shift:<id>` for E1, `bill:<id>` for E7, `none` for E10 / E15′). Tap = open Leakage on that kind, scroll to the row with that `ref`, highlight it. If the row fell outside the newest 50, show the kind with the note "older than the newest 50". | LeakageVoid, LeakageCash, LeakageDiscount, Home (rows) |
| G-3 | A3 | 07 §3.2 hourly, §3.6 baseline | `hours[]` bucket by **clock hour** in the branch's time zone (not hours since open). "Usual by HH:MM" = Σ the baseline's whole clock hours before HH, plus the current hour's baseline × minutes / 60. **The label rounds down to :00 / :30** ("by 2:30 PM" at 2:31 PM), so it never claims minute precision. A session that runs past midnight keeps its hours as 24, 25, … (ordering), and the axis shows 12 AM, 1 AM. | Home chart + KPI, Sales by hour, HomeNotLive ("by 9:12 PM") |
| G-4 | A4 | 01a §8.1 (handoff row), 07 §8 | **Nav:** a first group "Business" with one entry, **Dashboard** (`#/dashboard`, icon `chart`). **Landing:** 1 allowed branch → `#/dashboard`; ≥ 2 → `#/dashboard` opens All branches, and a card opens that branch's Dashboard. The remembered branch (01b R4-2) still applies to the config pages. The brand sub `owner.title` changes from "Restaurant setup" to **"Owner app"** (en + ur). | OwnerNav, Home__1280x800 (side nav), AllBranches* |
| G-5 | A5 | 07 §3.4 comp | comp value = report `comps.value_minor − comps.removals.value_minor` (the desk's "Free items" figure, 05 QA17-14). Its count = comps − removals. | Leakage* |
| G-6 | A6 | 07 §5.3 `live.open_bills` | `live.open_bills[]` gains `due_minor` (05 §6.2's due). Home shows "Still open Rs Σ due · N bills · N open too long", and E7 rows show the bill's due. | Home ("Open now"), E7 rows |
| G-7 | A7 | 07 §3.6 baseline, §6.1, §6.3 | The compose output gains `baseline: { weekday, dates: [business_date…], n }` on `.home`, `.leaks` and each All-branches card. Every "vs usual" line shows "Usual = 13, 20, 27 Nov, 4 Dec". **No season or holiday logic** (owner, 12 Dec). | every delta |

## New: found while designing (decided 12 Dec; see the table at the top)

| # | Need | Target | Proposed row | Frames | If not taken |
|---|---|---|---|---|---|
| G-8 · **TAKEN** | **Yesterday card** (ON-3): Home needs yesterday's summary while today is new or quiet | 07 §6.1 / §6.3 `owner-home` / `home` | When the read's session is the open one, and either it opened < 60 min ago or it has < 10 bills, `.home` also carries `yesterday: { business_day_id, business_date, z_no, sales_minor, delta, leak_minor, rules_n, bills }` from the previous closed session (the same 2 statements: it is already in the baseline docs' read). | HomeYesterday, HomeEmpty | The client makes a second `home` read for the previous session (+1 request) |
| G-9 · **TAKEN** | **Cloud day list needs Sales** for the picker and "days so far" | 07 §6.3 `/days` | `/days` rows carry `sales_minor`, `bills`, `z_no`, `closed`, `earlier_hub`, `building`, as hub `owner-days` already does | SessionPicker, HomeNewBranch | Picker rows without Rs; no days-so-far strip |
| G-10 · **TAKEN** | **Per-kind usual** ("vs a usual whole Friday · Rs 2,900" on each kind) | 07 §3.6 baseline | Baseline whole-day mean per leak kind in `.leaks` (the same docs; no new statement) | LeakageVoid, LeakageDiscount | Only the Total and Discounts (E4) get a usual |
| G-11 · **TAKEN** | **PRA "sent" count** | 07 §5.3 `live.fiscal` | `live.fiscal` gains `acked` (05's `fiscal.acked`), to match the desk's "N sent · N waiting · N refused" | Home "Open now" | Show "N waiting · N refused" only |
| G-12 · **DEFERRED** | **Tax authority name** is "PRA" in the desk strings; any restaurant needs its own (FBR, SRB, KRA, …) | 05 + 07 (config) | The fiscal adapter's display name comes from branch fiscal config; `today.fiscal` becomes "{name}" | Home, E10 | "PRA" stays (Pakistan-Punjab only) |
| G-13 · **TAKEN** | **Hub page back link** | 07 §8 hub wiring | `/admin/owner/` app bar starts with "← Hub admin" (the Food cost entry has none today; same fix there) | HubOwner* | No way back except the browser |
| G-14 · **TAKEN** | **Reset off when it can't work** | 07 §8 (UI) | With status `offline` or `unauthorized`, the Reset button shows disabled with the reason ("Needs the internet" / "A reset can't fix a refused key"). It re-enables on the next status read. The route itself is unchanged (still 503 / 401). | HubSyncStates | Users press it and get a 503 |

## Deferred (shown nowhere in the launch set)

| # | Item | Why | Trigger to bring it back |
|---|---|---|---|
| D-1 | "Send to manager" image (idea 8) | Owner, 12 Dec: no for launch; screenshot-ready cards (idea 7) cover it | Owner asks after the pilot; needs an OQ-6 row (staff names via WhatsApp) |
| D-2 | Person sheet (idea 9) | Owner, 12 Dec: belongs to 07k People | 07k spec |
| D-3 | "Open in Audit log" deep link | ON-4: the evidence row is the end of the drill | 04 gets a row link with filters |
| D-4 | By-hour across a multi-day range | ON-4: ranges are per-date bars only | Owner asks |
| D-5 | Ideas 14 (what changed since you last looked), 15 (top 3 items on Home), 16 (week card) | Later | After pilot feedback |
| D-6 | Ramadan / Eid / season marking | Owner, 12 Dec (A7): no season or holiday logic | — (closed) |
| D-8 | Tax authority name from config (G-12) | Owner, 12 Dec: the pilot keeps "PRA" | A branch outside Punjab, or a second fiscal adapter |
| D-7 | Everything in 07 §12.3 (league ranking, menu engineering, guest unhappiness, E5 / E11 / E12, last backup time…) | Spec | Spec triggers |
