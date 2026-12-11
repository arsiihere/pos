# 07 · Owner View · Design changes note

This note is about looks and behaviour on screen. Where the design needs data that spec 07 v0.9.1 doesn't give, the row is in `GAPS.md`:
- G-1 to G-7 are the owner's v0.9.2 items, marked "spec v0.9.2" on the frames;
- G-8 onward are PROPOSED.

**Product stance (owner, 12 Dec):** a standard owner view for **any** restaurant, from a single café to a 15-branch chain, dine-in only or takeaway only. Arif Chatkhara is only the first pilot. Pulse is the default skin. Every colour is a semantic token, and `HomeBrand__390x844__en` shows another brand dropped in with no layout change. Sample data is neutral: Main Boulevard / City Centre / Riverside, generic dishes, 1 / 3 / 15 branches, 7 to 2,046 bills a day.

## 0. Owner decisions, 12 Dec (binding)

| # | Decision | Where in the frames |
|---|---|---|
| A1 | Hub owner-sync status read feeds the status line | HubHome (tile chip + Owner sync row), HubSyncStates |
| A2 | Void evidence `after_print`; every rule points to its evidence row; tap = land on it | LeakageVoid, LeakageCash, LeakageDiscount ("Opened from Needs your eye: the marked row") |
| A3 | "Usual at the same hour" = clock time | Home KPI "vs a usual Friday by 2:30 PM", Sales by hour, HomeNotLive "by 9:12 PM" |
| A4 | Dashboard in the owner nav; 1 branch → Dashboard, several → All branches → Dashboard | OwnerNav, Home L, AllBranches* |
| A5 | Free items = the desk's net figure | Leakage "Free items" |
| A6 | Open bills carry an amount | Home "Open now · Still open Rs 22,086", E7 rows |
| A7 | The card names the dates "usual" used; no season or holiday logic | Every delta: "Usual = 13, 20, 27 Nov, 4 Dec" |
| Picks | Launch set = ideas 1–7 and 10–13. 8 (send image) and 9 (person sheet) deferred | §3 below |
| Words | "Void value (not on the day report)"; no "Z" on any owner screen; the desk's words and Urdu wherever a figure is shared | strings-table.md (source `desk`) |

## 1. Information architecture

**Landing:**
- **1 branch** → Dashboard · Home.
- **Several branches** → All branches (one line, combined total, cards in your branch order, no ranking) → tap a card → that branch's Dashboard.
- The branch picker stays for the config pages (01a).

**Tabs:** Home · Sales · Leakage. They are one `pos-seg--block` strip, sticky under the context bar, like the People tabs. There is no bottom tab bar: the built shell uses the side nav / phone drawer.

**Always visible, on every tab:**
- the branch (pill on the phone; `BranchSelect` on tablet and desk);
- the day (`ov-session`: "Today · 11 Dec", "Fri 11 Dec · DR-0342", "5 Dec · DR-0337");
- freshness ("● Live · as of 2:31 PM", or the red "Not live · hub offline since 9:12 PM");
- the "From an earlier hub" chip, when it applies.

**One primary action per screen:**

| Screen | Primary action |
|---|---|
| Home | tap a Needs-your-eye row |
| Sales | the range chip |
| Leakage | open a kind |
| All branches | open a branch |
| Hub home | Reset owner sync, and only when "Reset required" (otherwise it is a quiet button) |

**Drill depth:** at most **2 taps to evidence**. Home → rule row → the marked evidence row is **1**. Home → Leakage → kind → row is **2**. The evidence row (who / when / how much / reason / approver) is the end; there is no Audit-log link (ON-4).

**Hub page vs owner app:**
- **Hub page only:** the "← Hub admin" back link, "The owner sees these same figures on the owner app", the sync status, and Reset.
- **Owner app only:** All branches and Not live.
- Everything else is the same screens, from the same compose (R5).

**Rotation and switches** keep the tab, the range, the open kind, the highlighted row and the scroll position. Branch and date live in the route (`#/dashboard?branch=…&day=…&tab=…&kind=…`), and the scroll position is kept per route key.

## 2. Decisions per screen

| # | Decision | Why |
|---|---|---|
| D-1 | **The one line** opens Home: "Rs 207,640 so far · 10% above a usual Friday · 5 things to look at". It is built only from fixed templates and compose output, never from free text or names. Variants: closed day, first weekday, not live ("Up to 9:12 PM: …"), empty day, all branches. | Car glance (WORK W-1): the answer in 3 s, in Urdu on an Urdu phone (PA-1). |
| D-2 | **KPI order on the phone** is by priority: Sales after returns (full width), Total leakage (full width), then Bills paid · Average bill. On tablet and desk the 4 KPIs sit in one row in the spec order. | The fold: the line, Sales and Leakage sit above it on 390×844 (TAPS). |
| D-3 | **Desk words for shared figures:** "Sales after returns", "Bills paid", "Average bill" (whole Rs), "Money by how it was paid", "Free items", "Bills reopened", "Open too long", "To verify", "Cash difference", "Short / Extra", reason chips, "after bill printed". The days read "Fri 11 Dec · DR-0342" and "5 Dec · DR-0337". | ON-5: the owner and the manager must read the same thing. |
| D-4 | **Every delta = arrow + signed % + word + tone, plus what it compares with and the dates.** Sales compares at the same clock time ("by 2:30 PM"); leakage compares "so far, vs a usual whole Friday" and is flagged at ≥ 1.2×. Below 2 dates it reads "Not enough history yet", never 0 %. | 07 §8 (every number has context); never colour alone; A3, A7. |
| D-5 | **Needs your eye:** severity is shown as an icon + the word "Urgent" or "Check" (not "high / medium"), then a title, a line of facts, and Rs. Rows are ≥ 64 px. There are at most 12 rows + "N more", and "All clear so far" when there are none. Sorting is by severity, then Rs (spec). | Plain words; one-hand taps. |
| D-6 | **Not live:** a red banner on every tab, every figure dimmed (never zeroed), every card stamped with its time, and the one line rewritten. It is separate from the phone's own "no internet" banner, which keeps the last view (idea 12). | Hostile review: a stale 9 PM figure looked like a dead dinner. |
| D-7 | **Screenshot-ready:** every card that can be cropped carries "Branch · date · as of" in its corner (idea 7). | WhatsApp is the share channel today (W-7). |
| D-8 | **Yesterday card** on top while today is new or quiet (ON-3, G-8), with "Open yesterday". After day close, the **night card** replaces the one line. | Journey 1 = 0–1 tap; idea 11. |
| D-9 | **New branch:** "Not enough history yet · 0 of 2 past Fridays so far · comparison starts Fri 25 Dec", plus a strip of the branch's own days so far. | Idea 6; the default state of any new site for 2 weeks. |
| D-10 | **Two sessions on one date:** each picker row carries its day report number. The 2nd gets the chip "2nd day on this date", the 1st reads "1st day on this date · closed 3:12 PM". The header uses the desk's `dayHeader`. | Hostile review. |
| D-11 | **Earlier hub:** a chip in the header and the picker. "Not closed (earlier hub)" adds one sentence with the last time. On range bars, earlier-hub dates use the info fill + a legend entry. | R3-M-7; it must never look current. |
| D-12 | **Item sales** always carry the full label "(by order day, before tax)". The §3.3 help text sits right above the table. Sales and Item sales are never side by side as KPIs. On the phone the table has 3 columns (item · item sales · margin with menu cost under it). | Hostile review: two "sales". |
| D-13 | **Leakage total** carries the help text "… Void value is food voided before it was billed: it is not on the day report …". The void kind has its own help, naming the desk's "Voids" line. | Owner wording, 12 Dec. |
| D-14 | **Per-person splits** (asked by / approved by) are in **name order**, with a **team median** mark and the note "In name order, never ranked". Payments taken by staff are in name order too, with "Who took the money, not who sold". | §0 no ranking; the person sheet is deferred to 07k. |
| D-15 | **Evidence chips:** "after bill printed" (danger), "Self-approved" (warn: asked = approved), "No approver" (danger: every discount needs one, OA-7). | Idea 10: the pattern the owner distrusts, without reading IDs. |
| D-16 | **All branches:** the one line + the combined total (Sales in short form, "Rs 5.25 million") + cards in **your branch order**. Each card has: Sales, delta, Total leakage, "N to look at" / "all clear", freshness. A Not-live card gets a red border and dimmed figures. There is no sorting control. | D22; no league (§12.3). |
| D-17 | **Money format:** international grouping everywhere (Rs 182,400). Short forms (the one line, totals, chart axes) use K / million ("Rs 1.45 million", "1.45 ملین"). **No lakh.** | PA-2. |
| D-18 | **Hub admin home:** the Owner view tile under Other jobs, with a status chip (A1). An "Owner sync" row on home has the line, one sentence, and "Reset owner sync…" (`close-business-day` only). "Reset required" adds a danger banner on top with the action. Reset is disabled with a reason while offline or the key is refused (G-14). | §7.4; the button only where it can work. |
| D-19 | **Reset confirm:** the safe answer "Don't reset" is primary; "Reset owner sync" is the danger button. The body says when to do it and what happens to older days. A note says it needs the internet and is written in the activity log. The working state lasts ≤ 45 s (25 s lock + 20 s cloud). Failure: "Couldn't reach the cloud. Nothing changed." | 05-desk D-33 pattern; T26. |
| D-20 | **Dark theme** works from the tokens (`HomeNight`): the owner at night or at a wedding. | WORK W-3. |

## 3. Launch-set ideas: where they are

| Idea | Frames |
|---|---|
| 1 Today in one line | every Home, All branches |
| 2 Yesterday card | HomeYesterday, HomeEmpty |
| 3 Rule → exact evidence row | LeakageVoid, LeakageCash, LeakageDiscount |
| 4 Stale looks stale | HomeNotLive en / ur, AllBranches15 (2 Not live) |
| 5 "Usual" names its dates (generic, A7) | every delta |
| 6 Smart empty states | HomeNewBranch, HomeEmpty, HomeBuilding |
| 7 Screenshot-ready cards | the stamps on every card |
| 10 Self-approved / no-approver chips | LeakageDiscount, LeakageVoid |
| 11 Night summary card | HomeNight, HomeClosed |
| 12 Instant last view | HomeError (and the behaviour note in §1) |
| 13 All branches in one line | AllBranches* |

## 4. States drawn

| Screen | empty | normal | busy (2,000 bills, 9 kinds, 12+ rules) | building | no history | not live | earlier hub | 2 sessions | error | Urdu |
|---|---|---|---|---|---|---|---|---|---|---|
| Home | HomeEmpty | Home Ph / P / L | HomeBusy | HomeBuilding | HomeNewBranch | HomeNotLive | HomeEarlierHub | HomeDay2 | HomeError | Home Ph / L ur, HomeNotLive ur |
| Sales | (items none: text) | Sales Ph / L, SalesRange Ph / L | (as normal) | (Home's) | (deltas read "Not enough history yet") | (header) | (bar legend) | (merged per D-10) | SalesCustom (> 31) | Sales ur |
| Leakage | kinds at Rs 0 ("None") | Leakage Ph / L, drills | LeakageBusy | — | — | (header) | — | — | — | Leakage ur |
| All branches | — | AllBranches Ph | AllBranches15 Ph / P / L | (card) | Riverside card | Mall Road, North Park | — | — | — | AllBranches ur |
| Session picker | — | SessionPicker | — | "Preparing…" row | — | — | (chip) | DR-0336 / DR-0337 | — | SessionPicker ur |
| Hub home + reset | — | HubHome K / Ph | — | — | — | HubHome Ph (offline) | — | — | HubResetFailed | HubHome ur |
| Hub owner page | — | HubOwner K / Ph, HubOwnerLeakage | — | — | — | — | — | — | HubOwnerNoPermission | HubOwner ur |

**White label:** HomeBrand. **Dark:** HomeNight. **Sources:** HomeSources, SalesSources, LeakageSources, AllBranchesSources, HubHomeSources.

## 5. Strings

- **All keys with en + ur:** `strings-table.md`, generated from `gen/strings.py`.
  - 230 keys in all.
  - 40 are reused from the desk / app as built (source `desk` / `app`).
  - 190 are new:
    - `owner_view.*` goes to `apps/client/src/i18n/{en,ur}.ts`;
    - `admin.*` goes to `apps/hub/src/lib/strings.ts`.
- **New Urdu** is a draft for native review: `urdu-todo.md`.
- **New `errors.*` keys:** none. 07 adds no client-visible error code; `PAYLOAD_TOO_LARGE` is hub ↔ cloud only. The 400 on > 31 dates uses `owner_view.range_err`.
- **Item, staff and branch names** stay as configured (English until the menu has Urdu names), inside `<bdi>`.

## 6. Hostile review (frame `HostileReview`)

Before → after, from the owner at a wedding (20 s, one hand) and the manager on the hub at 11 PM. Every finding here was **found in this design's own first render and fixed** (before / after in the frame):
- **Not live:** the comparison said "by 2:30 PM" on 9:12 PM figures. It now compares at 9:12 PM.
- **Closed day:** the one line said 1 % while the KPI said 2 %. Both now come from one computed figure.
- **Void:** the void card reused the Total help. It now has its own.
- **Reset:** it was offered while offline. It is now disabled with a reason.
- **Fold:** Total leakage was below the fold. The phone header and the KPI order were changed.
- **Picker:** the sheet sat under the sticky tabs. The z-order is fixed.
- **Evidence note:** it pointed to the day report. It now points to the desk's Money trail.

Tap counts before and after are in `TAPS.md`: 9 / 16 → 6 / 13.

## 7. Open items (after the owner's 12 Dec decisions)

- **Urdu:** the owner reviews the 190 new keys himself; `urdu-todo.md` is the checklist.
- **Spec 07 v0.9.2** must carry A1–A7 plus the taken rows G-8, G-9, G-10, G-11, G-13 and G-14. G-3's clock rule is approved as proposed.
- **G-12 is deferred:** the pilot keeps "PRA".
- **Inline styles:** the frames' inline widths become CSS custom properties in code (MAPPING note).

## 8. Look: direction C (owner, 12 Dec)

- **The owner's feedback on v1:** the information was right, but the screens did not feel good to use ("design how it feels to someone isn't good").
- **What was done:** three directions were drawn on a design canvas:
  - A: Ledger;
  - B: Night;
  - C: Soft cards.
- **The owner picked C.** C is now the look for every screen. The files are in `design-c/`:
  - the token table and the frame list are in `design-c/README.md`;
  - the 40 frames are in `design-c/INDEX.html`. Every v1 state is redrawn in C (empty, busy, 2nd day, error, > 31 days, white label, sources, reset failed, no permission included).
- **What C changes:**
  - cards, radii and shadows;
  - a maroon hero for the big number, with a saffron line against a dashed usual line;
  - pill tabs;
  - neutral icon tiles for Needs your eye. Red is used only for urgent rows;
  - a dark Leakage hero;
  - Plus Jakarta Sans (Latin) and Noto Nastaliq Urdu (Urdu) in the frames. In code, Pulse's fonts are used (owner rule below).
- **What C keeps:** all the content, rules, wording, states, taps and data mapping in this folder.
- **New in C:** the `--ov-*` tokens, each defined from a Pulse theme token, with no raw colour and no new font (owner rules, 12 Dec; `design-c/README.md`). Plus Jakarta Sans is not added to `packages/ui-kit/fonts`.
- **Checked on the C frames:**
  - no "Z" anywhere and no bare "Voids";
  - no lakh;
  - money grouping;
  - deltas recomputed (Rs 207,640 vs Rs 188,877 = ↑ 10%; not live Rs 468,200 vs Rs 499,360 = ↓ 6%; closed Rs 612,480 vs Rs 602,800 = ↑ 2%);
  - no frame overflows its height (`gen/export_c.py` measures this);
  - contrast is 5.5:1 or better.
- **Owner fixes (12 Dec, spec 07 v0.9.2 §3.4, §3.6):**
  - Leakage shows 9 kinds. Handed over unpaid and Wallet not received are now separate in every C Leakage frame: normal, night, Urdu, busy and the new 1280 frame.
  - E3 opens the Wallet not received card on its shift (new CF-LeakageNotReceived).
  - Busy Home shows 12 rows + "3 more", sorted by severity, then Rs.
