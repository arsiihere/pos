# 07 · Owner View · Inherited rules (Phase 1 b)

These are the rules that the specs, the hand-offs and the built screens already decided, and what each one forces on the owner view. This file is read only: no spec or code was changed.

**Sources:**
- spec 07 v0.9.1 §0;
- 05-desk CHANGES (`origin/lane-05-desk/design`);
- 02a-dine INHERITED (S-, O-, M-, T- rows);
- 02b-tk CHANGES;
- 01a design + `ui-pulse-status.md`;
- the built code.

Legend for "Touches?": **Yes** = changes an owner-view screen · **Shell** = shared chrome · **Data** = what a figure means · **No** = listed so it isn't reinvented.

## 1. Owner rulings in spec 07 (final)

| # | Ruling | Source | Touches? | What it forces here |
|---|---|---|---|---|
| OQ-2 | Hub: `view-reports`. Cloud: owner users, only their `allowed_branch_ids` | 07 §0 | Yes | A branch manager sees one branch on the hub page and never All branches. The owner app lists only the allowed branches |
| OQ-3 | Thresholds are constants until 07c | 07 §0 | Yes | No settings UI. A row may say "Rs 500 or more" as a fact, never offer to change it |
| OQ-4 | Baseline = the previous 4 closed same weekdays; below 2 → "Not enough history yet" | 07 §0, §3.6 | Yes | Every delta carries "vs usual Friday (4 Fridays)" or the empty-history line, never "0 %" |
| OQ-5 | Push every 60 s; heartbeat otherwise | 07 §0 | Yes | "As of 22:31" is always shown; Home re-reads every 60 s while visible (00 §8.7) |
| OQ-6 | May leave the hub: staff names, table codes, item names, Rs. Never: buyer IDs, fiscal tokens, payment refs, phones, plates, customer names, free text | 07 §0, §7.5 | Yes | Labels only from the 5 templates. No note column anywhere. The share image (Phase 3) is built from the same fields only |
| — | No staff ranking | 07 §0 | Yes | No sorted-by-person lists of leakage. A per-person split is shown in a fixed order (name A–Z or config order), with the team median at most |
| B-2 | Sales = Z `net_after_credits_minor` | 07 §0, R2 | Data | The owner's Sales equals the desk's "Sales after returns" and the day report, to the rupee |
| Split | Kitchen / People / on-time / covers = 07k | 07 §0, §12.4 | Yes | No kitchen or people tab, and no placeholder tabs at launch |
| R3-M-7 | Earlier hubs' dates stay visible; the current hub wins a shared date | 07 §0, §5.4 | Yes | "From an earlier hub" chip on those dates, in the picker and on range bars |
| Y-2 | Reset owner sync needs `close-business-day` | 07 §0 | Yes | The button is hidden for a `view-reports`-only manager |
| Y-3 | Closed days refresh by themselves for the last 14 business dates | 07 §0 | Data | An older closed day can change only after the runbook step. The frames never say "final" for a day < 14 dates old |
| Y-4 | 05 gets additive report fields (attribution, `shift_id`, `reason_code`, `returns_by_reason`, `open_bill_rows`) | 07 §4.3 | Data | Discount / reopen / return / cash-short rows have who, approver, reason and bill |
| Y-5 | 8 rules: E1 E2 E3 E4 E6 E7 E10 E15′ | 07 §0, §3.6 | Yes | Needs your eye shows exactly these, sorted by severity then Rs, at most 12 |
| R2 / R3 | Sales from the report; Item sales = Food cost, "by order day, before tax" | 07 §1.4 | Data | Two different "sales" on screen → each always carries its full label and the §3.3 help text |
| R5 | Same compose on hub and cloud | 07 §1.4 | Yes | Hub page and owner app are the same screens; the differences are only Not live (cloud), All branches (cloud), Reset + status line (hub) |
| §8 | Each chart has one sentence; "—" with a reason; never colour alone; plain words; freshness always visible | 07 §8 UX rules | Yes | Every frame carries these |

## 2. Shell, navigation, look

| # | Ruling | Source | Touches? | What it forces here |
|---|---|---|---|---|
| S-1 | Owner shell: side nav on laptop / tablet; on a phone the same nav as an overlay drawer from the app bar's Menu button (focus rules, Escape, scrim) | `Shell.tsx`; 01a S50 a v1.3.1; Pulse `OwnerMenuPhoneNav` | Shell | The owner view lives inside this shell (no bottom tab bar). Home / Sales / Leakage are a `pos-seg` tab strip in the page, as the People tabs are (owner decision 2026-10-30) |
| S-2 | One nav entry with tabs for a family of pages (People) | ui-pulse O1 | Shell | One nav entry "Dashboard" with Home · Sales · Leakage tabs, not three entries |
| S-3 | Branch select in the app bar (`BranchSelect`), shown only with ≥ 2 branches; a change goes through the discard guard | 01a S52; `Shell.tsx` | Shell | The owner view reuses it. Switching keeps the tab, range and open drill-down (prompt rule) |
| S-4 | Branch names from `GET /v1/admin/branches`; ID tail until it answers; names in `<bdi>` | 01a S58 | Yes | All branches cards and the header use the same names |
| S-5 | Cloud-unreachable banner (S53) and owner lock notice (01b B01) on top of the content | `Page` in `Shell.tsx` | Shell | Distinct from "Not live": the banner says *the phone can't reach the cloud*, "Not live" says *the hub isn't reaching the cloud*. Both can show; the frames separate them |
| S-6 | Hub admin: side nav (desk / tablet), phone app bar with back; tiles on home; "Other jobs" group | `admin/page.ts`; 00-S16–S20 | Yes | The Owner view tile sits under "Other jobs" with Food cost; the status line and Reset sit on home |
| S-7 | A hub client entry page = `AppBar` + `pos-content pos-admin__content`, `AdminSignIn`, a no-permission banner | `features/admin/food-cost` | Yes | `/admin/owner/` copies this pattern (sign-in, no-permission, load-failed) |
| S-8 | One selected style, one empty style, one badge style; counts only as count chips | 02b-tk CHANGES §2; 05-desk §2; 02a-dine S-5 | Yes | Range chips, session picker rows, rule rows and kind cards use only these |
| S-9 | ≥ 14 px for anything read; touch 56 / 64 / 72 (`--touch-min: 56px`) | 05-desk §2; tokens | Yes | Needs-your-eye rows and range chips are ≥ 56 px tall on the phone |
| S-10 | Money, times, tokens, phones, table codes LTR (`dir="ltr"`, `unicode-bidi: isolate`); "Rs 1,190" never wraps | 02a-dine S-7; desk `Money` / `Rs` / `Tm` | Yes | Every Rs, %, time and "#23" in Urdu frames stays LTR |
| S-11 | Never colour alone (icon + word + colour) | 02b-tk §2; 07 §8 | Yes | Severity = icon + word ("High") + colour; deltas = arrow + sign + word |
| S-12 | New CSS only in its own prefixed file, tokens only, no new tokens; no inline `style` (lint #79) | 05-desk §2; ui-pulse D3 | Yes | `pulse-07-owner.css`, prefix `ov-`. Charts draw with token colours |
| S-13 | Pulse tokens: saffron `--brand-primary` (action), maroon `--brand-secondary` (chrome), cream `--surface`; white-label via the brand tokens | `packages/ui-kit/tokens.css` | Yes | Use semantic tokens only (`--action`, `--chrome`, `--ok/warn/danger/info`), so another brand recolours it |
| S-14 | Urdu: RTL layout, Noto Nastaliq; item names stay English until the menu has Urdu names | 02a-dine S-13; 05-desk §7 | Yes | Item tables in Urdu frames show English item names |
| S-15 | Spec notes on frames are yellow stickies, not UI | 05-desk D-20 | Yes | Same in 07 frames (source field per number goes on stickies) |
| S-16 | Kiosk works from 1366 px; nothing clipped 1280–1920 | 02b QK-2 | Yes | The hub page at 1366 and 1920 |

## 3. Figures the desk already shows (the owner view must read the same)

| # | Ruling | Source | Touches? | What it forces here |
|---|---|---|---|---|
| F-1 | Renames: X → **Today so far**; Z → **Closed days**, one **day report** each ("DR-0214"; no "Z" on screen); variance → **Cash difference**; float → **Starting cash** | 05-desk §1; 05 QD-13 | Yes | Owner view words: "Today so far", "day report DR-0214", "Cash difference" |
| F-2 | Sales KPI = "**Sales after returns**" = `net_after_credits_minor` | `TodaySoFar.tsx`, `manager-live.ts:82` | Data | Same number and same name (d-7) |
| F-3 | Average bill in **whole rupees** | 05 QB-11 | Data | Round the same (d-6) |
| F-4 | Money by method: net = in − out (in already net of change) | 05 QA-1; 07 C-1 | Data | Σ methods = the desk's Total |
| F-5 | "Discounts · Free items · Voids · Bills reopened" with "See who gave them" → Money trail | `TodaySoFar.tsx`; 05-desk D-15 | Yes | The Leakage kinds use these names; "comp" never shows. Void and free-item Rs differ (d-4, d-5) |
| F-6 | Money trail columns: time · what · bill · amount · reason · asked by (device) · approved by (device); flags "after bill printed", "3rd reopen today", "payment removed" | 05-desk D-15, D-26 | Yes | Evidence rows use the same column order (no device: not in the doc) |
| F-7 | Open bills: every open bill with its open time, "Open too long" | 05 DG-12 | Yes | E7 rows read "Open too long" with the same threshold (`flag_minutes` = 05's) |
| F-8 | Shifts: name, times, "short Rs X" (danger) / "over Rs X" (warn), wallet not received on its own line | `TodaySoFar.tsx`; 05 R5-39 | Yes | Cash per shift reuses these chips |
| F-9 | To verify: wallet payments a manager must match; carried across days, never vanish | 05-desk OA-1, D-22 | Yes | "Payments to check" = count + Rs + oldest. Never the reference (private) |
| F-10 | Day 2 header "8 Dec · DR-0002"; between days "Closed · 10 Dec · DR-0001 · nothing can change" | 05 QA14-21, QA21-F2a | Yes | Session picker and header use the same text (d-15) |
| F-11 | PRA line: "N sent · N waiting · N refused", "Not needed" | `today.fiscal_v` | Yes | E10 and the fiscal line reuse it |
| F-12 | Offline everywhere: lists marked "as of", no money actions | 05-desk §4 | Yes | The owner view has no actions, so "As of" + Not live is the whole rule |
| F-13 | Every discount needs a manager (cashier limit 0) | 05-desk OA-7 | Data | Discounts always have an approver; "no approver" on a discount is a red flag, not a normal state |
| F-14 | Approvals happen on the approver's own phone | 05-desk D-16 | Data | "Approved by" is a real person, never a kiosk |

## 4. Not for the owner view (listed so they aren't copied)

- **Print buttons.** The desk prints the X / Z; the owner view is read-only (AC 4).
- **Close the day, Shifts close, Day-close checklist.** These stay as desk / Manager tools only.
- **Requests / approvals.** These are 01d / 05a; 07 is read-only. Push alerts are 07d.
- **Device names in the trail.** These are not in the doc (OQ-6 doesn't list them).
- **Customer screen, scan-to-open, cash drop, card settlement.** These are desk only.
