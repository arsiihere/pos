# 07 · Owner View · Creative features (Phase 3) — for your pick

Rules for this list:
- Every idea uses only data already in the `OwnerDay` doc or the reads (v0.9.1 plus the v0.9.2 rows A1–A6), unless the "Spec change" column says otherwise.
- **⚑ = touches a §0 ruling or a §12.3 deferred item: needs your explicit OK.**
- Seconds and taps are estimates against the spec-as-written screens in FEATURES-AUDIT (c).

## Ranked list

| Rank | Idea | Who it helps | How much faster / better | UI-only or spec change | Effort | When |
|---|---|---|---|---|---|---|
| **1** | **Today in one line**, at the top of Home in the device's language. Examples: "Aaj ab tak Rs 182,400 · aam Friday se 12% zyada · 2 cheezein dekhni hain". Closed day: "12 Dec band hua · Rs 1.82 million · aam se 4% kam · sab theek". It handles not enough history ("pehla Friday — muqabla 26 Feb se"), Not live ("9:12 PM tak ka hisaab · hub offline"), and an empty day. Built only from fixed templates + compose output: no free text, no names. | Owner (W-1, W-3, father PA-1) | The car glance drops from ~8–10 s of reading 4 KPIs to **~3 s**. It is the yes/no answer. It also screenshots as one line (W-7) | **UI-only** (templates on compose output) | S | **Launch** |
| **2** | **Yesterday card** on top of Home while today is new or quiet (ON-3). It is one tap to yesterday's full Home | Owner at 9 AM (W-5) | Journey 1: 2–3 taps → **1** | v0.9.2 (owner-ruled) | S | **Launch** |
| **3** | **Needs your eye → the exact evidence row.** Tap a row: Leakage opens on that kind with the row highlighted, scrolled into view, and its after-print / reason chips shown | Owner (W-6), manager | Journeys 3–5: **1 tap to the who / when / how much / reason**, no scanning 50 rows (≈ 15–30 s saved) | v0.9.2 A2 (`rule.ref`, `after_print`) | S | **Launch** |
| **4** | **Stale looks stale.** When Not live, every figure dims, the one line says "9:12 PM tak", and each card carries "As of 9:12 PM". It never zeros. The cloud-unreachable banner (the phone's internet) is kept separate from Not live (the hub's) | Owner at night (W-3, W-12) | Prevents the worst misread: a dead-looking dinner that is really a power cut. A decision saved, not seconds | UI-only (spec E15′ already gives the state) | S | **Launch** |
| **5** | **"Usual" says what it is** (PA-4). Under every delta: "vs 4 Fridays · 19 Feb – 12 Mar · 3 in Ramadan". Eid dates get a chip. Tapping it lists the 4 dates with their Sales | Owner after Eid, accountant-minded son | The Ramadan / Eid swings become explainable in **1 tap**, instead of the owner distrusting the app for 4 weeks after Eid | **Spec change:** 07 §3.6 compose output gains `baseline.dates[]`; a Ramadan / Eid date list (domain constant per Hijri year, with a ±1-day note, since moon sighting decides; an owner setting later in 07c). ⚑ **touches OQ-4 display (maths unchanged)**, which you approved in PA-4 | M | **Launch** |
| **6** | **Smart empty states for a new branch.** "Not enough history yet — 1 of 2 Fridays so far; comparison starts Fri 26 Feb". Meanwhile Home shows the branch's **own days so far** as a small line ("Day 1 → Day 6") instead of a blank delta | Owner opening a branch (W-11); all of Arif Chatkhara at launch (Ramadan + no history) | Every first-2-weeks glance has an answer instead of "—". It is the **default state of the whole pilot for its first ~10 days** | UI-only: the count comes from `owner-days` / `days`; days-so-far from the same list's Sales | S | **Launch** |
| **7** | **Screenshot-ready cards.** Every card a screenshot could crop carries branch · date / DR · "As of" in its own corner (small, LTR) | Owner → WhatsApp (W-7) | A screenshot sent the next morning is still unambiguous; no "kaunsa din?" call | UI-only | S | **Launch** |
| **8** | **Send to manager** (WhatsApp image). On an evidence row, a kind card or the one line: "Send" makes a PNG **drawn from the same fields** (not a DOM screenshot), then opens the phone's share sheet. The image carries: branch, date / DR, As of, the figure, who / approver / reason / label, and a short line "Rs 2,400 kam — Ali shift, 11 Dec". Never a plate, phone, customer name or note: impossible by construction (OQ-6 fields only) | Owner (W-6, W-7) | Screenshot + crop + send ≈ 20–25 s → **~5 s**; no wrong crop that hides the date | UI-only for data. ⚑ **New distribution channel** for staff names (OQ-6 allows them to the cloud, not to WhatsApp). Needs your OK + one privacy row in 07 §7.5 ("share images use the same fields") | M | **Launch** if OK'd; else later |
| **9** | **Person sheet, no ranking.** Tap any staff name in Leakage → a sheet for that person over the current range: discounts asked / approved, free items, voids, reopens, cash per shift (each shift: date, Rs short / over, reason), beside the **team median**. Never a sorted list of people; entered only from a name | Owner: "Ali ka kya chakkar hai?" (W-6) | "Story per staff over 7 days": today it is 7 day-switches × scans ≈ 2 min → **2 taps, ~10 s** | UI-only with the range read (merged `by_requester` / `by_approver` + concatenated `cash.shifts` + evidence, capped 50 / kind / day). ⚑ **touches "No staff ranking" and the People tab (07k)**: designed to stay inside "figures beside the team median at most" | M | **Launch** if OK'd; else 07k |
| **10** | **Self-approved / no-approver chip** on evidence rows: "approved by himself" (requester = approver), "no approver" (a discount without one breaks OA-7) | Owner, son (W-6) | The pattern the owner actually distrusts, marked without reading the IDs | UI-only (`requester_id`, `approver_id`) | S | **Launch** |
| **11** | **Night summary card.** After day close, Home's top card: "Closed 12:41 AM · DR-0214 · Rs 1.82 million · 4% below usual Saturday · 2 things · cash short Rs 500 (1 shift)". The same card becomes the 07d push later | Owner in bed (W-4) | The night check is 1 card instead of 3 tabs | UI-only in-app; push = 07d | S | **Launch** (in-app) |
| **12** | **Instant last view.** The phone keeps the last loaded Home per branch (cleared on sign-out) and shows it at once with its "As of" while it reloads | Owner on patchy 4G (W-1) | Time-to-first-number ~2–4 s → **< 0.5 s**; it works in a dead zone | UI-only (local storage on the owner's own phone; wrapped in try / catch). Privacy: the same figures already on screen | S | **Launch** |
| **13** | **All branches total in one line** ("3 branches · Rs 5.4 million · 2 Not live · 5 things"), cards in fixed config order, no ranking | Owner with 3 branches | Journey 6 answer without reading 3 cards | UI-only | S | **Launch** |
| 14 | **What changed since you last looked**: "Since 1:30 PM: + Rs 42,000 · 1 new thing" (per-device last-seen) | Owner checking between prayers (W-2) | Skips re-reading the whole Home | UI-only | M | Later |
| 15 | **Top 3 items today on Home** ("Aaj sab se zyada: Paye, Nihari, Naan"), labelled by order day | Owner | 1 tab + scroll saved | UI-only, but adds an item block to Home (PROPOSED §8 row) | S | Later |
| 16 | **Week view card** ("Is hafte vs pichle hafte") on Sales | Son | 1 tap | UI-only with the range read | S | Later |
| — | Branch league / ranking, menu engineering, guest unhappiness, by-hour across a range, Audit log link, push alerts | — | — | ⚑ §12.3 deferred / ON-4 / 07d | — | **Not proposed** |

## Recommended launch set

**1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13** (all S, except 5 = M), plus **8 and 9 if you OK them**.

**Why this set:**
- **The first 10 days of the pilot have no history and fall in Ramadan.** So 1, 5 and 6 decide whether the owner trusts the app at all.
- **3, 4 and 7 turn the spec's figures into answers** without new data.
- **8 and 9 are the big "wow" for a desi owner** ("kisne diya?" → name → send to the manager), but they widen where staff names go and how close the app comes to ranking. That is your call.

**Size:** about 2 tasks of batch 6, plus 1 task for idea 5's spec row (compose `baseline.dates` + the Ramadan / Eid constant). Ideas 8 + 9 add ~2 tasks.

## Need your explicit OK

| Idea | Touches | What I'd keep it inside |
|---|---|---|
| 5 | OQ-4 (display only; you approved the direction in PA-4) | The maths unchanged; only the dates shown and marked |
| 8 | OQ-6: where staff names may go | The same fields as the doc; no free text; a privacy row in §7.5 |
| 9 | "No staff ranking"; People tab = 07k | Entered from one name only; median beside; no list of people sorted by anything |
